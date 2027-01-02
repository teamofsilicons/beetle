// Leaving Beetle: somebody deletes their account here, or Silicon Accounts says it is gone, or our team closed it, or its
// person turned out to be under 18. Until the day comes everything is kept and nothing runs; then all of it goes.
//
//   data/trust/leaving/<uuid>.json   { uuid, id, why: 'asked' | 'closed' | 'age' | 'accounts', at, on, silicons: 'keep' | 'delete', tries }
//   data/trust/gone/<uuid>.json      { uuid, id, at, why, agreed }    that they were here, for 180 days: India's rules ask for it
//   data/trust/holds.json            { "<uuid>": { at, by, words, until } }   an authority asked us to delete nothing of theirs
//
// What goes, file by file: `gone` below. What other modules keep about somebody they let go of themselves, with `also`.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import * as accounts from './accounts.js';
import * as attention from './attention.js';
import * as auth from './auth.js';
import * as calllog from './calllog.js';
import * as chats from './chats.js';
import { config } from './config.js';
import * as dm from './dm.js';
import * as feed from './feed.js';
import * as home from './home.js';
import * as may from './may.js';
import * as mutes from './mutes.js';
import * as notify from './notify.js';
import * as people from './people.js';
import * as phone from './phone.js';
import * as rail from './rail.js';
import * as records from './records.js';
import * as reports from './reports.js';
import * as sandbox from './sandbox.js';
import * as siliconRequests from './silicon-requests.js';
import * as silicons from './silicons.js';
import * as social from './social.js';
import * as sup from './supervisor.js';
import * as acts from './trust-acts.js';
import * as blocks from './trust-blocks.js';
import { DATA, LEAVING } from './trust-words.js';
import * as trust from './trust.js';
import { HttpError, bad, now, readJson, writeJson } from './util.js';

const DAY = 86400e3;
// How long somebody has to change their mind. Silicon Accounts gives ten days for the whole account; Beetle fourteen for its part.
export const DAYS = 14;
const GONE = 180 * DAY;
const dir = path.join(config.dataDir, 'trust', 'leaving');
const goneDir = path.join(config.dataDir, 'trust', 'gone');
const fileOf = (uuid) => path.join(dir, `${uuid}.json`);
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

let all = null;
function leavings() {
  if (all) return all;
  all = new Map();
  let names = [];
  try { names = fs.readdirSync(dir); } catch { /* nobody yet */ }
  for (const n of names) { const l = readJson(path.join(dir, n), null); if (UUID.test(l?.uuid)) all.set(l.uuid, l); }
  return all;
}
const of = (account) => leavings().get(account?.uuid) || [...leavings().values()].find((l) => l.id === account?.id) || null;
function keep(l) { leavings().set(l.uuid, l); writeJson(fileOf(l.uuid), l); return l; }
function drop(l) { leavings().delete(l.uuid); fs.rmSync(fileOf(l.uuid), { force: true }); }
// `closed` and `paused` say more than this, and are asked first (trust.js).
trust.ask('leaving', (account) => { const l = of(account); return l ? { on: l.on, why: l.why } : null; });

// ---------- asking for it ----------

// What stands in the way, said by who knows: fn(session) -> { code, message, hint } or null. Organizations say here that
// their only owner has to hand it on first, and that a work account leaves by leaving the organization.
const guards = [];
export const guard = (fn) => { guards.push(fn); };
// What becomes of their organizations, for the page: fn(session) -> [{ org_id, name, … }] (docs/organizations.md, onLeaving).
let orgsOf = async () => [];
export const organizations = (fn) => { orgsOf = fn; };
const inTheWay = async (session) => { for (const fn of guards) { const no = await fn(session); if (no) return no; } return null; };
const mySilicons = (id) => silicons.all().filter((s) => may.isCustodian(s, id));
// The day it all goes. Of an account our team closed it moves: an objection stops the clock (trust-acts.js), null until we answered.
const dayOf = (l) => { const on = l.why === 'closed' ? acts.closesOn(l) : undefined; return on === undefined ? l.on : on; };
const shown = (l) => (l ? { at: l.at, on: dayOf(l), why: l.why, silicons: l.silicons, keep: l.why === 'asked' } : null);

export async function look(session) {
  const { id } = session.account;
  const w = DATA.leave;
  return {
    leaving: shown(of(session.account)),
    leave: { days: DAYS, confirm: id, words: { ...w, text: w.text.replace('{days}', DAYS), confirm: w.confirm.replace('{id}', id) }, silicons: mySilicons(id).map((s) => ({ id: s.id, name: s.displayName || s.id })), blocked: await inTheWay(session).catch(() => null), orgs: await orgsOf(session).catch(() => []) },
  };
}
// { confirm: 'c:alex', silicons: 'keep' | 'delete' }
export async function leave(session, body) {
  const { account } = session;
  if (body.confirm !== account.id) throw bad(`To delete it, confirm with your id: ${account.id}.`);
  const what = body.silicons === undefined ? 'keep' : body.silicons;
  if (!['keep', 'delete'].includes(what)) throw bad('Silicons are kept or deleted.');
  const had = of(account);
  if (had) return look(session);
  const no = await inTheWay(session);
  if (no) throw new HttpError(409, no.code, no.message, no.hint);
  if (what === 'delete' && mySilicons(account.id).some((s) => s.uuid)) await accounts.listSilicons(session);      // may this sign-in do so? It says now, not in two weeks
  await begin(account, 'asked', Date.now() + DAYS * DAY, what);
  return look(session);
}
export async function begin(account, why, on, what = 'keep') {
  if (!UUID.test(String(account.uuid))) throw new HttpError(409, 'no_account', 'Silicon Accounts didn’t say who you are.', 'Sign out and in again.');
  const l = keep({ uuid: account.uuid, id: account.id, why, at: now(), on: new Date(on).toISOString(), silicons: what, tries: 0 });
  await acts.still(account.id);
  feed.tell(account.id, { type: 'trust' });
  feed.tell(account.id, { type: 'my_data' });
  return l;
}
export async function stay(session) {
  const l = of(session.account);
  if (!l) return look(session);
  if (l.why !== 'asked' || l.going) throw new HttpError(409, 'not_yours_to_keep', 'This can’t be taken back here.', 'Write to us if you think it is wrong.');
  back(l);
  return { ...await look(session), said: LEAVING.back };
}
function back(l) { drop(l); if (!trust.rests({ id: l.id, uuid: l.uuid })) acts.wake(l.id); feed.tell(l.id, { type: 'trust' }); feed.tell(l.id, { type: 'my_data' }); }

// Our team closed an account: it goes after a while, unless that is taken back.
acts.onClosed(
  (a, on) => { if (UUID.test(String(a.whom.uuid))) begin(a.whom, 'closed', Date.parse(on)).catch((e) => console.error(`[beetle] A closed account could not be set to leave: ${e.message}`)); },
  (a) => { const l = of(a.whom); if (l?.why === 'closed') back(l); },
);
// Under 18, and was here before: two weeks to get what is theirs. Somebody who has nothing here yet goes at once.
trust.onAway(async (session) => {
  const { account } = session;
  if (!UUID.test(String(account.uuid))) return null;
  const has = mySilicons(account.id).length || rail.recordsOf(account.id).length;
  const l = await begin(account, 'age', Date.now() + (has ? DAYS * DAY : 0));
  if (has) return l.on;
  setTimeout(() => sweep(), 1000).unref();                                  // once their answer is out, and they are signed out
  return null;
});
// Their date was a slip after all, and our team believes them (trust.js, `believe`): what they have here stays.
trust.onBelieve((who) => { const l = [...leavings().values()].find((x) => x.why === 'age' && !x.going && (x.uuid === who || x.id === who)); if (l) back(l); return !!l; });
// Silicon Accounts deleted the account (trust-hook.js): there is no more of it to come back to.
export async function accountGone(uuid, id) {
  const known = trust.idOf(uuid) || id || auth.signIns().find((s) => s.account.uuid === uuid)?.account.id || silicons.all().find((s) => s.ownerUuid === uuid)?.owner || records.homes().find((h) => h.uuid === uuid)?.carbon;
  if (!known) return false;                                                // never was here
  await begin({ uuid, id: known }, 'accounts', Date.now());
  setTimeout(() => sweep(), 1000).unref();
  return true;
}

// ---------- a hold ----------

const holdsFile = path.join(config.dataDir, 'trust', 'holds.json');
export const holds = () => readJson(holdsFile, {}) || {};
const isHeld = (uuid) => { const h = holds()[uuid]; return !!h && (!h.until || Date.parse(h.until) > Date.now()); };
// For the admin panel: { on, words, until?, by: { id, name } }.
export function hold(uuid, { on = true, words = '', until = null, by }) {
  if (!UUID.test(String(uuid))) throw bad('Whose? Name the account by its uuid.');
  if (on && String(words).trim().length < 10) throw bad('Say who asked for it, and the number of their letter.');
  const d = holds();
  if (on) d[uuid] = { at: now(), by: { id: by.id, name: by.name || by.id }, words: String(words).trim().slice(0, 2000), until: until ? new Date(until).toISOString() : null }; else delete d[uuid];
  writeJson(holdsFile, d);
  return d[uuid] || null;
}

// ---------- the day ----------

const others = [];
// fn({ uuid, id, why }): what another module keeps about somebody goes (the analytics, organizations). `why` as in leaving/<uuid>.json:
// of somebody under 18 ('age') nothing may stay anywhere, not even what an organization's log keeps of everybody else who left.
export const also = (fn) => { others.push(fn); };
const trashDir = path.join(config.dataDir, 'trash');
const names = (folder) => { try { return fs.readdirSync(folder); } catch { return []; } };
const rm = (...parts) => fs.rmSync(path.join(config.dataDir, ...parts), { recursive: true, force: true });

async function removeSilicon(spec, session, l) {
  await sup.stop(spec.handle);
  if (l.silicons === 'delete' && spec.uuid && session) await accounts.deleteSilicon(session, spec.uuid, spec.id).catch((e) => { if (e.status !== 404 && e.status !== 410) console.error(`[beetle] si:${spec.handle}: its account stays at Silicon Accounts (${e.code || e.message}).`); });
  await sup.stop(spec.handle);
  await silicons.trash(spec);
  sup.forget(spec.handle);
  feed.forget(spec.handle);
  siliconRequests.forget(spec);
  social.forget(spec.handle);
  for (const f of names(path.join(config.dataDir, 'pfp'))) if (new RegExp(`^${spec.handle}-[0-9a-f]{10}\\.(png|jpg|webp|gif)$`).test(f)) rm('pfp', f);
}
// What of theirs is in the trash, from now and from before: known by the record that lies beside each.
function emptyTrash(l) {
  const list = names(trashDir);
  for (const r of list) {
    const [, handle, at] = /^(.+)-(\d{13})-record$/.exec(r) || [];
    if (!handle) continue;
    const spec = readJson(path.join(trashDir, r, 'spec.json'), null);
    if (!spec || (!may.isCustodian(spec, l.id) && spec.ownerUuid !== l.uuid)) continue;
    for (const n of list) {
      const [, h, t] = /^(.+?)-(\d{13})(?:-(?:record|chats|custom|logs))?$/.exec(n) || [];
      if (h === handle && Math.abs(Number(t) - Number(at)) < 600e3) rm('trash', n);
    }
  }
}
// The Home's folder belongs to a Linux user of its own: the root helper removes both (deploy/beetle-home, `remove`).
async function emptyHome(l) {
  if (!records.home(l.id) && !fs.existsSync(sandbox.homeDirOf(l.id))) return;
  for (const a of (await home.view(l.id, { force: true }).catch(() => null))?.connected || []) await home.remove(l.id, a.id).catch(() => {});
  await sandbox.remove(l.id, l.uuid);
}
// Links to groups that they made, and their place in other groups' waiting lists.
function groupLinks(l) {
  const file = path.join(config.dataDir, 'group-links.json');
  const d = readJson(file, null);
  if (!d) return;
  const is = (x) => x?.uuid === l.uuid || x?.id === l.id;
  for (const [cid, link] of Object.entries(d.links || {})) if (is(link.by)) delete d.links[cid];
  for (const [cid, list] of Object.entries(d.asked || {})) d.asked[cid] = list.filter((r) => !is(r.who));
  writeJson(file, d);
}
// What they started to write and didn't send is kept by Silicon DM, with their account there. Beetle clears it while it can still
// speak for them: on the day, or before they sign out of the last place where they are signed in (index.js asks `signingOut`). Not
// when they ask to leave: until the day everything is still there. A chat that fails holds nothing up.
async function clearDrafts(session) {
  const begun = [];
  for (let cursor = '', i = 0; i < 50; i += 1) {
    const page = await dm.request(session, 'GET', `/conversations?limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`);
    begun.push(...(page.items || []).filter((c) => c.draft_version));
    cursor = page.next_cursor || '';
    if (!cursor) break;
  }
  let stay = 0;
  const clear = async ({ id }) => {
    const ask = (body) => chats.syncDraft(session, id, `chat:${id}`, body, () => {});
    const d = await ask(null);
    if (d.draft && (await ask({ change: crypto.randomUUID(), version: d.version, draft: null })).draft) throw new Error('written in meanwhile');
  };
  for (let i = 0; i < begun.length; i += 6) await Promise.all(begun.slice(i, i + 6).map((c) => clear(c).catch(() => { stay += 1; })));
  if (stay) console.error(`[beetle] Of an account that leaves, ${stay} unsent messages could not be cleared at Silicon DM.`);
}
const signInsOf = (l) => auth.signIns().filter((s) => s.account.uuid === l.uuid && auth.hasApp(s, 'dm')).reverse();
// Before these sign-ins end: somebody who leaves, and isn't signed in anywhere else, has nobody to clear their drafts on the day.
export async function signingOut(sessions) {
  const last = sessions.filter((s) => { const l = s?.sid && of(s.account); return l && !l.going && signInsOf(l).every((x) => x.sid === s.sid); });
  if (last.length) await Promise.race([Promise.allSettled(last.map(clearDrafts)), new Promise((r) => { setTimeout(r, 5000).unref(); })]);      // the page isn't kept waiting for long
}
const STEPS = [
  ['drafts', async (l) => {
    if (l.why === 'accounts') return;                                       // no sign-in of theirs is good any more, and Silicon DM deletes them itself then
    for (const s of signInsOf(l)) { try { await clearDrafts(s); return; } catch { /* another sign-in of theirs may still work */ } }
  }],
  ['silicons', async (l, session) => { for (const s of mySilicons(l.id)) await removeSilicon(s, session, l); emptyTrash(l); }],
  ['home', emptyHome],
  ['others', async (l) => { for (const fn of others) await fn({ uuid: l.uuid, id: l.id, why: l.why }); }],
  ['sign-ins', async (l) => {
    for (const s of auth.signIns().filter((x) => x.account.uuid === l.uuid || x.account.id === l.id)) if (!config.dev) auth.logout({ headers: { cookie: `beetle_sid=${s.sid}` } }, { setHeader() {} });
    for (const d of Object.keys(phone.peek(l.id).devices || {})) phone.unregister({ sid: '', account: { id: l.id, uuid: l.uuid } }, d);      // and Google and Apple are asked nothing more about it
  }],
  ['shared', async (l) => {
    const self = { account: { id: l.id, uuid: l.uuid, display_name: l.id }, old: false };
    for (const s of silicons.all()) if (silicons.isGuest(s, self)) social.removeGuest(self, silicons.load(s.handle), l.id, '');
    groupLinks(l);
  }],
  ['files', async (l) => {
    const me = records.safe(l.id);
    for (const part of ['phones', 'computers', 'actions']) { rm('records', part, me); rm('records', part, `${me}.json`); }
    for (const part of ['rail', 'mutes', 'attention', 'notify', 'call-log', 'silicon-requests']) rm(part, `${me}.json`);
    for (const h of names(path.join(config.dataDir, 'chats'))) for (const f of names(path.join(config.dataDir, 'chats', h))) if (f === `${me}.jsonl` || f.startsWith(`${me}.`)) rm('chats', h, f);
    for (const h of names(path.join(config.dataDir, 'custom'))) { rm('custom', h, `${me}.json`); rm('custom', h, '.versions', me); }
    rm('records', 'homes', `${me}.json`);
    // What is still in memory: each module's own way to forget, where it has one.
    mutes.forgetForTests(); calllog.forgetAccount(l.id); rail.forgetAccount(l.id); attention.forgetAccount(l.id); notify.forgetAccount(l.id); people.forgetAccount(l);
  }],
  ['trust', async (l) => {
    // Of somebody under 18 nothing stays but the mark that stops a second try (trust.js).
    if (l.why !== 'age') writeJson(path.join(goneDir, `${l.uuid}.json`), { uuid: l.uuid, id: l.id, at: now(), why: l.why, agreed: trust.get(l.uuid)?.agreed || [] });
    trust.forget(l.uuid, l.id);
    blocks.forget(l.id);
    reports.unname(l);
    rm('trust', 'copies', `${l.uuid}.json`); rm('trust', 'copies', `${l.uuid}.zip`);
  }],
];
async function go(l) {
  keep({ ...l, on: dayOf(l) || l.on, going: true, tries: (l.tries || 0) + 1, last: now() });
  const session = auth.signIns().filter((s) => s.account.uuid === l.uuid).at(-1) || null;
  for (const [name, step] of STEPS) {
    try { await step(l, session); } catch (e) { keep({ ...leavings().get(l.uuid), stuck: name }); throw new Error(`${name}: ${e.message}`); }
  }
  if (l.why === 'closed') acts.emptied(l);
  drop(l);
}
let busy = null;
// Everybody whose day has come, one after the other. What fails is tried again with the next round (trust-clean.js, each hour).
export function sweep(at = Date.now()) {
  busy ||= (async () => {
    const done = { gone: 0, waits: 0 };
    for (const l of [...leavings().values()].filter((x) => dayOf(x) && Date.parse(dayOf(x)) <= at && !isHeld(x.uuid))) {
      try { await go(l); done.gone += 1; } catch (e) { done.waits += 1; console.error(`[beetle] An account that leaves is not all gone yet (${e.message}). Tried again in an hour.`); }
    }
    for (const f of names(goneDir)) { const g = readJson(path.join(goneDir, f), null); if (!g?.at || Date.parse(g.at) + GONE < at) fs.rmSync(path.join(goneDir, f), { force: true }); }
    return done;
  })().finally(() => { busy = null; });
  return busy;
}
// For the admin panel: who leaves, why and when, and what is stuck.
export const list = () => [...leavings().values()].map((l) => ({ uuid: l.uuid, id: l.id, why: l.why, at: l.at, on: dayOf(l), held: isHeld(l.uuid), tries: l.tries || 0, stuck: l.stuck || null }));
export function forgetForTests(account) { const l = account && of(account); if (l) drop(l); else if (!account) all = null; }
