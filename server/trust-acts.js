// What Beetle's team can do about somebody who breaks the rules, and what that person gets for it: what was done, which
// rule, why in words, until when, and a way to say we are wrong. A person decides each of them; nothing here is automatic.
//
//   data/trust/acts/<id>.json   { id, at, what, whom: { uuid, id }, about: { type, id, name }, rule, words, until, by: { id, name },
//                                 report, state: 'on' | 'over', over: { at, words, by }, object: { at, words, by, answer: { at, kept, words, by } },
//                                 gone: when the things of a closed account were deleted }
//
// `whom` is a person, or an organization by its Home's key (org:acme): then its owners and admins read it and may answer.
//
// The admin panel calls `act`, `lift`, `answer` and the looks at the end (docs/trust.md, "For the admin panel"). What it asks
// for first (a reason, a confirmation, its own log) is the panel's.
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import * as feed from './feed.js';
import * as groupLinks from './group-links.js';
import * as logbook from './logbook.js';
import * as may from './may.js';
import * as records from './records.js';
import * as silicons from './silicons.js';
import * as social from './social.js';
import * as sup from './supervisor.js';
import * as limits from './trust-limits.js';
import * as trust from './trust.js';
import { ACTS, OBJECT, OVER, RULES } from './trust-words.js';
import { HttpError, bad, id, notFound, now, readJson, writeJson } from './util.js';

// Beetle's team, where a module asks whose sign-in it is: there is none.
const US = { account: { id: '', uuid: '', display_name: 'Beetle’s team' }, old: false };

const DAY = 86400e3;
const OBJECT_DAYS = 183;                   // six months, as the EU's rules have it
const CLOSED_DAYS = 30;                    // after an account was closed: to get a copy, and for us to be wrong
const AFTER_ANSWER = 7;                    // and at least so many after we answered an objection
const dir = path.join(config.dataDir, 'trust', 'acts');
const ID = /^a_[a-f0-9]{16}$/;

let all = null;
function acts() {
  if (all) return all;
  all = new Map();
  let names = [];
  try { names = fs.readdirSync(dir).filter((n) => ID.test(n.slice(0, -5))); } catch { /* none yet */ }
  for (const n of names) { const a = readJson(path.join(dir, n), null); if (a?.id) all.set(a.id, a); }
  return all;
}
const keep = (a) => { acts().set(a.id, a); writeJson(path.join(dir, `${a.id}.json`), a); return a; };
const on = (a, at = Date.now()) => a.state === 'on' && !(a.until && Date.parse(a.until) <= at);
const same = (whom, account) => !!account && ((!!whom.uuid && whom.uuid === account.uuid) || whom.id === account.id);
// Whose decision it is to read and to answer: theirs, or for an organization whoever may change its settings.
const concerns = (whom, account) => same(whom, account) || (may.isOrg(whom.id) && !!account && may.keyFor(account.id) === whom.id && may.may(account, 'settings'));
const readers = (whom) => (may.isOrg(whom.id) ? may.homeAudience(whom.id, 'settings') : [whom.id]);
const newest = (list) => list.sort((a, b) => b.at.localeCompare(a.at));

// ---------- what holds now ----------

const HARD = { account_closed: 2, account_paused: 1, silicon_closed: 2, silicon_paused: 1 };
const hardest = (list) => list.filter((a) => on(a)).sort((a, b) => HARD[b.what] - HARD[a.what])[0] || null;
export function accountIs(account) {
  const a = hardest([...acts().values()].filter((x) => x.what.startsWith('account_') && same(x.whom, account)));
  if (!a) return null;
  const closed = a.what === 'account_closed';
  return { state: closed ? 'closed' : 'paused', act: a.id, on: closed ? leaveOn(a) : a.until || null, ...(closed ? { waits: waits(a), gone: !!a.gone } : {}) };
}
// When what a closed account has here is deleted, or was. null: not while somebody waits for our answer to an objection.
const waits = (a) => !a.gone && !!a.object && !a.object.answer;
const leaveOn = (a) => a.gone || (waits(a) ? null : new Date(Math.max(Date.parse(a.at) + CLOSED_DAYS * DAY, a.object ? Date.parse(a.object.answer.at) + AFTER_ANSWER * DAY : 0)).toISOString());
const closedOne = (account) => hardest([...acts().values()].filter((x) => x.what === 'account_closed' && same(x.whom, account)));
// The same day for trust-leave.js, which deletes: undefined when nothing closed this account.
export const closesOn = (account) => { const a = closedOne(account); return a ? leaveOn(a) : undefined; };
export const emptied = (account) => { const a = closedOne(account); if (a) keep({ ...a, gone: now() }); };
const siliconIs = (spec) => hardest([...acts().values()].filter((x) => x.what.startsWith('silicon_') && x.about.id === spec.id && (!x.about.uuid || x.about.uuid === spec.uuid)));
trust.ask('stopped', accountIs);
// Asked before a silicon starts (supervisor.js). Throws when it, or whose it is, was stopped by our team.
export function mayRun(spec) {
  if (siliconIs(spec)) throw new HttpError(409, 'silicon_stopped', `Beetle’s team stopped ${spec.displayName || spec.id}.`, 'Settings → Your data and rules says why, and there you can tell us if we’re wrong.');
  const s = trust.rests({ id: spec.owner, uuid: spec.ownerUuid });
  if (s) throw new HttpError(409, 'account_stopped', s === 'leaving' ? 'The account this silicon belongs to is being deleted.' : may.isOrg(spec.owner) ? `Beetle’s team stopped the silicons of ${may.nameOfHome(spec.owner)}.` : 'Beetle’s team stopped the account this silicon belongs to.');
}

// ---------- doing it ----------

const words = (v, least, name) => { const s = String(v ?? '').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, ' ').trim().slice(0, 2000); if (s.length < least) throw bad(`Say ${name}.`); return s; };
const spec = (handle) => { const h = String(handle || '').replace(/^si:/, ''); if (!records.has(h)) throw notFound('There is no such silicon here.'); return silicons.load(h); };
const say = (a) => { for (const who of readers(a.whom)) { feed.tell(who, { type: 'act', act: shown(a) }); feed.tell(who, { type: 'trust' }); } };
export async function still(owner) {
  for (const s of silicons.all().filter((x) => may.isIn(x, owner) && x.stage === 'deployed')) await sup.stop(s.handle).catch(() => {});
}
export function wake(owner) {
  for (const s of silicons.all().filter((x) => may.isIn(x, owner) && x.stage === 'deployed' && x.desired === 'running')) { try { sup.start(s.handle); } catch { /* it says why itself */ } }
}
// Each: what it is about, made from what the panel named, and what is done. `whom` is who gets the reason.
const DO = {
  warned: { about: ({ account }) => ({ type: 'person', id: account.id, uuid: account.uuid, name: account.name || account.id }), run: async () => {} },
  account_paused: { about: ({ account }) => ({ type: 'person', id: account.id, uuid: account.uuid, name: account.name || account.id }), run: async (a) => still(a.whom.id) },
  account_closed: { about: ({ account }) => ({ type: 'person', id: account.id, uuid: account.uuid, name: account.name || account.id }), run: async (a) => still(a.whom.id) },
  silicon_paused: { about: ({ silicon }) => { const s = spec(silicon); return { type: 'silicon', id: s.id, uuid: s.uuid || null, name: s.displayName || s.id }; }, run: async (a) => stopOne(a, 'Beetle’s team stopped it.') },
  silicon_closed: { about: ({ silicon }) => { const s = spec(silicon); return { type: 'silicon', id: s.id, uuid: s.uuid || null, name: s.displayName || s.id }; }, run: async (a) => stopOne(a, 'Beetle’s team closed it.') },
  // `link`: { kind: 'silicon', handle, invite? } for a silicon's links (all of them unless one is named), or { kind: 'group', cid, title? }.
  link_removed: {
    about: ({ link }) => (link?.kind === 'silicon' ? { type: 'link', id: spec(link.handle).id, name: spec(link.handle).displayName, link: { kind: 'silicon', handle: spec(link.handle).handle, ...(link.invite ? { invite: String(link.invite) } : {}) } }
      : link?.kind === 'group' && /^g:/.test(String(link.cid)) ? { type: 'link', id: String(link.cid), name: String(link.title || 'A group').slice(0, 120), link: { kind: 'group', cid: String(link.cid) } } : (() => { throw bad('Which link? Name its silicon or its group.'); })()),
    run: async (a) => {
      const { link } = a.about;
      if (link.kind === 'group') groupLinks.over(link.cid);
      else if (link.invite) social.removeInvite(US, spec(link.handle), link.invite, '');
      else for (const i of (await social.shareState(US, spec(link.handle), '').catch(() => ({ invites: [] }))).invites) social.removeInvite(US, spec(link.handle), i.id, '');
    },
  },
};
async function stopOne(a, line) {
  const s = spec(a.about.id);
  logbook.append(s.handle, { at: now(), level: 'stop', line });
  await sup.stop(s.handle);
}

// { what, whom: { uuid, id, name? }, silicon?, link?, rule, words, until?, by: { id, name }, report? }
export async function act(what, { whom, silicon, link, rule, words: why, until = null, by, report = null }) {
  const how = Object.hasOwn(DO, what) ? DO[what] : null;
  if (!how) throw bad(`What can be done: ${Object.keys(DO).join(', ')}.`);
  if (!Object.hasOwn(RULES, rule)) throw bad(`Which rule? One of ${Object.keys(RULES).join(', ')}.`);
  if (!by?.id) throw bad('Say who decided it.');
  if (until !== null && !(Date.parse(until) > Date.now())) throw bad('It can only end later than now.');
  const about = how.about({ account: whom, silicon, link });
  const owner = about.type === 'silicon' || (link?.kind === 'silicon') ? spec(about.type === 'silicon' ? about.id : link.handle) : null;
  const person = owner ? { id: owner.owner, uuid: owner.ownerUuid || null } : { id: whom?.id, uuid: whom?.uuid || null };
  if (!/^(c|org):/.test(String(person.id))) throw bad('Whose is it? Name the account by its id.');
  const a = keep({ id: `a_${id(8)}`, at: now(), what, whom: person, about, rule, words: words(why, 10, 'why, in words they will read'), until: until ? new Date(until).toISOString() : null, by: { id: by.id, name: by.name || by.id }, report, state: 'on', over: null, object: null });
  await how.run(a);
  if (what === 'account_closed') closed(a, leaveOn(a));
  say(a);
  return a;
}
// An account that was closed leaves after a while, unless that is taken back (trust-leave.js sets these two).
let closed = () => {};
let reopened = () => {};
export const onClosed = (fn, back) => { closed = fn; reopened = back; };
const one = (which) => { const a = ID.test(String(which)) ? acts().get(which) : null; if (!a) throw notFound('There is no such decision.'); return a; };

// Taken back, or over: what ran before runs again.
export async function lift(which, { words: why = '', by }) {
  const a = one(which);
  if (a.state === 'over') return a;
  keep({ ...a, state: 'over', over: { at: now(), words: String(why).slice(0, 2000), by: by ? { id: by.id, name: by.name || by.id } : null } });
  if (a.what === 'account_closed') reopened(a);
  if (a.what.startsWith('account_') && !accountIs(a.whom)) wake(a.whom.id);
  if (a.what.startsWith('silicon_') && records.has(a.about.id.replace(/^si:/, ''))) { const s = spec(a.about.id); if (!siliconIs(s) && s.stage === 'deployed' && s.desired === 'running') { try { sup.start(s.handle); } catch { /* it says why itself */ } } }
  say(acts().get(a.id));
  return acts().get(a.id);
}
// An answer to somebody who didn't agree. `kept`: it stays as it is; else it is taken back. Another person than who decided
// it should look: the panel says when it is the same one.
export async function answer(which, { kept, words: why, by }) {
  const a = one(which);
  if (!a.object || a.object.answer) throw new HttpError(409, 'nothing_to_answer', 'Nobody waits for an answer to this.');
  keep({ ...a, object: { ...a.object, answer: { at: now(), kept: kept === true, words: words(why, 10, 'why, in words they will read'), by: { id: by.id, name: by.name || by.id } } } });
  if (kept !== true) return lift(a.id, { words: why, by });
  say(acts().get(a.id));
  return acts().get(a.id);
}
// What was paused until a day goes on by itself when that day has come, and what is long over is forgotten (trust-clean.js).
const KEEP = 365 * DAY;
export async function sweep(at = Date.now()) {
  for (const a of [...acts().values()]) {
    if (a.state === 'on' && a.until && Date.parse(a.until) <= at) await lift(a.id, { words: 'It was until today.', by: null });
    const end = Date.parse(a.object?.answer?.at || a.object?.at || a.over?.at || a.at);
    if (at - end > KEEP && (a.state === 'over' || a.what !== 'account_closed' || at - Date.parse(a.at) > KEEP + CLOSED_DAYS * DAY)) { acts().delete(a.id); fs.rmSync(path.join(dir, `${a.id}.json`), { force: true }); }
  }
}
export const newSince = (account, at) => [...acts().values()].filter((a) => concerns(a.whom, account) && [a.at, a.over?.at, a.object?.answer?.at].some((t) => t && t > (at || ''))).length;
export function forgetForTests(account) { for (const a of [...acts().values()]) if (!account || same(a.whom, account)) { acts().delete(a.id); fs.rmSync(path.join(dir, `${a.id}.json`), { force: true }); } }

// ---------- what its person sees ----------

const until = (a) => new Date(Date.parse(a.at) + OBJECT_DAYS * DAY).toISOString();
const longDay = (at) => new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const kindOf = (a) => (may.isOrg(a.whom.id) ? a.what.replace('account_', 'home_') : a.what);
function overOf(a, fill) {
  const wrong = a.object?.answer?.kept === false;
  const title = fill(OVER[kindOf(a)]);
  return { at: a.over.at, words: a.over.words, title: wrong ? OVER.wrong.replace('{title}', title) : title, text: [wrong && OVER.sorry, a.gone && OVER.gone.replace('{day}', longDay(a.gone))].filter(Boolean).join(' ') };
}
export function shown(a) {
  const open = !a.object && a.state === 'on' && a.what !== 'warned' && Date.parse(until(a)) > Date.now();
  const org = may.orgIn(a.whom.id);
  const fill = (text) => text.replaceAll('{name}', a.about.type === 'silicon' ? a.about.name || a.about.id : org ? may.nameOfHome(a.whom.id) : a.about.name || a.about.id);
  // Until when nothing is deleted: only while they can still object, and there is something to delete.
  const ask = (a.what === 'account_closed' && !org && !a.gone && !a.object && leaveOn(a) ? OBJECT.closed : OBJECT.text).replace('{day}', longDay(until(a))).replace('{deleted_day}', () => longDay(leaveOn(a)));
  return {
    id: a.id, at: a.at, what: a.what, title: fill(ACTS[kindOf(a)].title), text: fill(ACTS[kindOf(a)].text), org: org ? { id: org, name: may.nameOfHome(a.whom.id) } : null, about: { type: a.about.type, id: a.about.id, name: a.about.name },
    rule: { id: a.rule, title: RULES[a.rule], url: `/rules#${a.rule}` }, words: a.words, until: a.until, by: 'Beetle’s team', automatic: false, reported: !!a.report,
    state: on(a) ? 'on' : 'over', over: a.over ? overOf(a, fill) : null,
    object: { open, until: until(a), text: ask, button: OBJECT.button, elsewhere: OBJECT.elsewhere, said: a.object ? { at: a.object.at, words: a.object.words, by: a.object.by?.name || null, text: a.object.answer ? null : OBJECT.sent, answer: a.object.answer ? { at: a.object.answer.at, kept: a.object.answer.kept, title: a.object.answer.kept ? OBJECT.kept : null, words: a.object.answer.words } : null } : null },
  };
}
export const mine = (account) => newest([...acts().values()].filter((a) => concerns(a.whom, account))).map(shown);
export function object(session, which, body) {
  const a = one(which);
  if (!concerns(a.whom, session.account)) throw notFound('There is no such decision.');
  if (!shown(a).object.open) throw new HttpError(409, 'not_open', a.object ? 'You have answered this already.' : 'This can’t be answered any more.');
  limits.take('objections', session.account.uuid || session.account.id);
  keep({ ...a, object: { at: now(), words: words(body.words, 3, 'why we are wrong'), by: { id: session.account.id, name: session.account.display_name || session.account.id }, answer: null } });
  for (const fn of waiting) { try { fn({ id: a.id }); } catch { /* one listener's trouble */ } }
  say(acts().get(a.id));
  return shown(acts().get(a.id));
}

// ---------- for the admin panel ----------

const waiting = new Set();
export const onObjection = (fn) => { waiting.add(fn); };      // an act's id, and nothing of what was said
export const objections = () => newest([...acts().values()].filter((a) => a.object && !a.object.answer));
export const about = (account) => newest([...acts().values()].filter((a) => same(a.whom, account)));
export const get = (which) => one(which);
export const list = ({ limit = 50, before = '' } = {}) => { const l = newest([...acts().values()]); const from = before ? l.findIndex((a) => a.id === before) + 1 : 0; return { items: l.slice(from, from + limit), more: l.length > from + limit }; };
