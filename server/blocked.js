// Whether a silicon can think right now. It can't when every account of its Home that could run
// the model this chat uses is signed out, or has used up its limit. The chat then says so where
// the silicon's "Thinking…" would be, instead of leaving a message unanswered with no reason.
//
// What tells: the Home's accounts as the Home page shows them (home.view: `connected`, and each
// usage window's `used` and `resetAt`), and a turn that just failed with the provider's own
// sign-in or limit error, which is known before the accounts say it. One usable account is
// enough to say nothing.
//
// What a chat is told, absent when all is well:
//   blocked: { reason: 'signed_out' | 'limit', providers: ['Claude'], resets?: ISO time, canFix, custodian? }
import { config } from './config.js';
import * as homes from './home.js';
import * as omni from './omni.js';
import * as rights from './may.js';
import * as records from './records.js';
import * as sup from './supervisor.js';

const { homeKey } = records;

// ---------- the judgement itself (no clock, no network: tested in test/blocked.test.js) ----------

// When an account's used-up windows are all back, in ms: 0 when none is used up. A window whose
// reset time has passed is not used up any more, whatever the last reading says.
export function usedUpUntil(account, now) {
  let until = 0;
  for (const m of account.meters || []) {
    if (!(m.used >= 1 || m.remaining === 0)) continue;
    const at = Date.parse(m.resetAt || '');
    if (Number.isFinite(at) && at <= now) continue;
    until = Math.max(until, Number.isFinite(at) ? at : Infinity);
  }
  return until;
}

// A failed turn's error, as the provider or omni worded it: 'signed_out', 'limit' or null. Only
// wordings that mean one thing are taken: omni sorts provider errors by these same words (401,
// unauthorized, authentication / 429, rate limit, quota), and the rest are the providers' own lines
// ("Please run /login", "You've hit your usage limit"). Anything else is no reason to say either.
const SIGN_IN = [/\b401\b/, /\bauthentication[_ ]error\b/i, /\bunauthori[sz]ed\b/i, /\bunauthenticated\b/i, /\bnot (?:logged|signed) in\b/i, /\bno longer signed in\b/i,
  /\b(?:log|sign) in again\b/i, /\brun \/login\b/i, /\boauth token (?:has )?expired\b/i, /\binvalid api key\b/i, /\btoken (?:has been |was )?revoked\b/i];
const LIMIT = [/\b429\b/, /\brate[ _-]?limit(?:ed|s)?\b/i, /\busage limit\b/i, /\bhit your (?:usage )?limit\b/i, /\blimit reached\b/i, /\bquota\b/i, /\bresource[_ ]exhausted\b/i];
export function classify(error) {
  const text = String(error || '');
  if (!text) return null;
  if (LIMIT.some((re) => re.test(text))) return 'limit';
  if (SIGN_IN.some((re) => re.test(text))) return 'signed_out';
  return null;
}

// accounts: the ones that could run the model, each { id, provider, connected, meters, healthy?,
// failed?: { reason, until } }. `healthy` is omni's own word on whether the account can run this
// model now, when it gave one: a window used up for another model then doesn't count.
// Answers null when one of them can run it, or when there is none to judge by.
export function judge(accounts, { now = Date.now(), more = false } = {}) {
  if (!accounts?.length) return null;
  const out = [];
  for (const a of accounts) {
    const failed = a.failed && (!a.failed.until || a.failed.until > now) ? a.failed : null;
    if (!a.connected || failed?.reason === 'signed_out') { out.push({ a, reason: 'signed_out' }); continue; }
    const until = a.healthy === true && failed?.reason !== 'limit' ? 0 : usedUpUntil(a, now);
    if (until) { out.push({ a, reason: 'limit', until }); continue; }
    if (failed?.reason === 'limit') { out.push({ a, reason: 'limit', until: failed.until || Infinity }); continue; }
    return null;
  }
  // Signed out comes first: it is the one a person can do something about.
  const reason = out.some((x) => x.reason === 'signed_out') ? 'signed_out' : 'limit';
  const mine = out.filter((x) => x.reason === reason);
  const found = { reason, providers: [...new Set(mine.map((x) => x.a.provider).filter(Boolean))], more: !!more };
  if (reason === 'limit') {
    const first = Math.min(...mine.map((x) => x.until));
    if (Number.isFinite(first)) found.resets = new Date(first).toISOString();
  }
  return found;
}

// The same for the person looking: the custodian can sign it in again (or, at a limit, connect
// another provider when there is one to connect); someone it is shared with can only ask them.
export function shownTo(found, spec, account) {
  if (!found) return null;
  // An organization's: whoever may change its Home. The others are told that its admins are the ones to ask.
  const org = rights.isOrg(spec.owner);
  const mine = org ? rights.may(account, 'configure') && !!rights.why(account, spec) && rights.keyFor(account.id) === spec.owner : spec.owner === account?.id;
  const out = { reason: found.reason, providers: found.providers, ...(found.resets ? { resets: found.resets } : {}), canFix: mine && (found.reason === 'signed_out' || !!found.more) };
  if (!mine) out.custodian = org ? `${rights.nameOfHome(spec.owner)}’s admins` : names.get(spec.owner) || String(spec.owner || '').replace(/^c:/, '');
  return out;
}

// ---------- what the Home and omni say ----------

// People's names, as they signed in with them: a guest is told whom to ask.
const names = new Map();
const met = (account) => { if (account?.id && account.display_name && account.display_name !== account.id) names.set(account.id, account.display_name); };

// A Home's accounts are read from Omni, so a reading is
// kept: five minutes while all is well, and read again at once when a turn fails, when the Home's
// accounts change, and every so often while a chat on screen is blocked.
const LOOK_MS = 5 * 60000;
const AGAIN_MS = 20000;
const looks = new Map();                  // carbon -> { at, p }
function accountsOf(carbon, maxAge) {
  const hit = looks.get(carbon);
  if (hit && Date.now() - hit.at < maxAge) return hit.p;
  // An account that was started and never signed in is not one that was signed out.
  const unfinished = new Set(records.home(carbon)?.unfinished || []);
  const p = homes.view(carbon, { maxAge }).then((v) => ({
    accounts: v.providers.flatMap((x) => x.accounts.filter((a) => a.connected || !unfinished.has(a.id)).map((a) => ({ id: a.id, provider: x.name, connected: !!a.connected, meters: a.meters || [] }))),
    // Another provider that could be connected: at a limit, that is what a custodian can do.
    more: v.providers.some((x) => x.ready && !x.accounts.some((a) => a.connected)),
  })).catch(() => null);
  looks.set(carbon, { at: Date.now(), p });
  return p;
}

// What a failed turn said about the account it ran on: Home's carbon -> account id -> { reason, until }.
// It holds until the Home's accounts change, a turn on that account works, or it is old.
const failures = new Map();
const FAILED_MS = { signed_out: 15 * 60000, limit: 5 * 60000 };

// The model a chat runs on is the one last picked in it, else the silicon's own.
const chosen = new Map();                 // `${handle}|${carbon}` -> model name
const late = (ms) => new Promise((r) => { setTimeout(r, ms, null).unref?.(); });

// The accounts omni would run this model on, in its order: null when that isn't known, and then
// every account of the Home is one that could.
async function runners(spec, model) {
  if (config.fakeOmni) return null;
  const st = sup.status(spec.handle);
  const live = st.state === 'running' && st.models && Object.keys(st.models).length ? st.models : null;
  const own = Object.fromEntries((spec.omni?.models || []).map((m) => [m.name, [m.address]]));
  const dflt = live && [].concat(st.default || []).length ? [].concat(st.default) : own[spec.omni?.default] || Object.values(own)[0] || null;
  const route = (model && (live?.[model] || own[model])) || dflt;
  if (!route?.length) return null;
  const got = await Promise.race([omni.resolve(homes.omniHome(homeKey(spec)), route.map(String)).catch(() => null), late(4000)]);
  return Array.isArray(got?.candidates) && got.candidates.length ? got.candidates.map((c) => ({ id: c.accountId, healthy: c.healthy })) : null;
}

const known = new Map();                  // `${handle}|${model}` -> { found, at, owner }: what was last found
const knownOf = (spec, model) => { const k = known.get(`${spec.handle}|${model || ''}`); return k && Date.now() - k.at < LOOK_MS ? k.found : null; };
export async function of(spec, model = '', { maxAge = LOOK_MS } = {}) {
  // A silicon that isn't running says so itself, and its Home's omni is not woken to be asked.
  if (!config.fakeOmni && sup.status(spec.handle).state !== 'running') return null;
  const [home, which] = await Promise.all([accountsOf(homeKey(spec), maxAge), runners(spec, model).catch(() => null)]);
  if (!home) return knownOf(spec, model);                              // the Home didn't answer: what was known stands
  let accounts = home.accounts;
  if (which) {
    const narrowed = which.map((w) => { const a = accounts.find((x) => x.id === w.id); return a && { ...a, healthy: w.healthy }; }).filter(Boolean);
    if (narrowed.length) accounts = narrowed;
  }
  // A failed turn of one of its chats that didn't name its account is that account's when only one is signed in to have run it.
  const failed = failures.get(homeKey(spec));
  const lone = accounts.filter((a) => a.connected).length === 1;
  accounts = accounts.map((a) => ({ ...a, failed: failed?.get(a.id) || (lone && a.connected ? failed?.get(`*${spec.handle}`) : undefined) }));
  const found = judge(accounts, { more: home.more });
  if (found) known.set(`${spec.handle}|${model}`, { found, at: Date.now(), owner: homeKey(spec) }); else known.delete(`${spec.handle}|${model}`);
  return found;
}

// What the chat's first page says: the last thing known, so opening a chat never waits for omni.
// The chat's stream (watch) reads it properly and says what it found.
export function last(spec, session) {
  met(session.account);
  return shownTo(knownOf(spec, chosen.get(`${spec.handle}|${session.account.id}`)), spec, session.account);
}

// ---------- telling the chats on screen ----------

const watchers = new Set();
async function look(w, maxAge) {
  const model = chosen.get(`${w.spec.handle}|${w.account.id}`) || '';
  const found = await of(w.spec, model, { maxAge }).catch(() => null);
  if (w.closed) return;
  const shown = shownTo(found, w.spec, w.account);
  const said = JSON.stringify(shown);
  if (said !== w.said) { w.said = said; w.send({ type: 'blocked', blocked: shown }); }
  clearTimeout(w.timer);
  // A limit lifts at a time that is known: looked at again right after it.
  const wait = shown?.resets ? Date.parse(shown.resets) - Date.now() + 1500 : 0;
  if (wait > 0 && wait < 2 ** 31) { w.timer = setTimeout(() => look(w, AGAIN_MS), wait); w.timer.unref?.(); }
}
const lookAll = (carbon, maxAge) => { for (const w of watchers) if (homeKey(w.spec) === carbon) look(w, maxAge); };
// The Home is read again for its chats on screen: once, however many of them ask in the same moment.
const again = new Map();
function lookAgain(carbon) {
  if (again.has(carbon)) return;
  const t = setTimeout(() => { again.delete(carbon); looks.delete(carbon); lookAll(carbon, LOOK_MS); }, 400);
  t.unref?.();
  again.set(carbon, t);
}

// A chat on screen: `send` gets { type: 'blocked', blocked } once at the start and whenever it
// changes after (blocked is null when the silicon can think). Answers how to stop.
export function watch(spec, session, send) {
  met(session.account);
  const w = { spec, account: session.account, send, said: undefined, closed: false, timer: 0 };
  watchers.add(w);
  const off = sup.subscribe(spec.handle, (event) => {
    if (event.type !== 'turn.end' || !event.entry) return;
    turnEnded(spec, event.entry, { chat: !!event.carbon });
    if (event.entry.error) lookAgain(homeKey(spec));
    else if (w.said && w.said !== 'null') look(w, AGAIN_MS);
  });
  look(w, LOOK_MS);
  return () => { w.closed = true; clearTimeout(w.timer); watchers.delete(w); off(); };
}
// While a chat on screen is blocked, its Home is read again every so often: a provider signed in
// from somewhere else, or a window that came back early, then clears it without a reload.
setInterval(() => { for (const w of watchers) if (w.said && w.said !== 'null') look(w, AGAIN_MS); }, 45000).unref?.();

// A turn that ended: one that failed with the provider's sign-in or limit error marks the account
// it ran on, and one that worked takes the mark away. The account is known when the turn's model
// is an address ("account/model"). A chat's turn that names none is kept for the silicon alone
// (see `of`); its work for itself (`chat` false) may run on another model, so it says nothing then.
export function turnEnded(spec, entry, { chat = true } = {}) {
  const named = String(entry?.model || '').split('/');
  const account = named.length > 1 && named[0] ? named[0] : `*${spec.handle}`;
  const marks = failures.get(homeKey(spec));
  if (!entry.error) { if ((entry.stopReason || 'end_turn') === 'end_turn') { marks?.delete(account); if (chat) marks?.delete(`*${spec.handle}`); } return; }
  const reason = classify(entry.error);
  if (!reason || (!chat && account.startsWith('*'))) return;
  if (!marks) failures.set(homeKey(spec), new Map([[account, { reason, until: Date.now() + FAILED_MS[reason] }]]));
  else marks.set(account, { reason, until: Date.now() + FAILED_MS[reason] });
}

// The Home's accounts changed (one signed in, added or removed): read again, and tell its chats.
export function changed(carbon) {
  looks.delete(carbon);
  failures.delete(carbon);
  for (const [key, k] of known) if (k.owner === carbon) known.delete(key);
  if ([...watchers].some((w) => homeKey(w.spec) === carbon)) lookAgain(carbon);
}

// The model picked for a chat's next message.
export function chose(spec, session, model) {
  met(session.account);
  const key = `${spec.handle}|${session.account.id}`;
  const name = String(model || '');
  if ((chosen.get(key) || '') === name) return;
  if (name) chosen.set(key, name); else chosen.delete(key);
  for (const w of watchers) if (w.spec.handle === spec.handle && w.account.id === session.account.id) look(w, LOOK_MS);
}

// ---------- dev only: the stand-in has no provider to refuse a message ----------
// With pretend accounts (stand-in mode) nothing ever fails by itself. So that the chat can be
// tried, a message to a silicon whose pretend accounts are all out fails as a provider's would.
if (config.fakeOmni) {
  sup.standInRefusal(async (spec, model) => {
    const found = await of(spec, model || '', { maxAge: 0 }).catch(() => null);
    if (!found) return null;
    return found.reason === 'limit' ? `(stand-in) ${found.providers.join(', ')}: 429 rate limit reached` : `(stand-in) ${found.providers.join(', ')}: 401 not signed in`;
  });
}
