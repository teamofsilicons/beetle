// Who may use Beetle: the age step, what they agreed to and when, and whether they were stopped. The rules behind it, and
// what each app has to show: docs/trust.md.
//
//   data/trust/people/<uuid>.json   { uuid, id,
//       age: { ok: true, at, by: 'accounts' | 'date' | 'signal', from },            never a date of birth, nor an age
//       birthday: '03-04',          the day and the month of somebody of 18 and over, to wish them well. Never the year.
//                                   null: they turned birthdays off, and it isn't written again
//       agreed: [{ what: 'terms' | 'rules' | 'ai', version, at, on: { platform, app } }],   every yes they gave, the newest last
//       seen: { coming: { terms: '2027-03-01' }, remind: when } }
//   data/trust/away.json    { "<hash>": { until, by } }     who was turned away, by a keyed hash of their account: no id, no name, no age
//   data/trust/begun.json   { at, ids }             who was here before there was a step
//   data/trust/key          what the hashes and the signed answers here are made with
//
// The date of birth is Silicon Accounts' to ask for, as somebody signs up or in. Where it says that one was really given, that
// decides (`told`) and nobody is asked here. The step below is for whose date it doesn't know, or doesn't tell.
//
// index.js hands every request of somebody signed in to `pass` before anything else happens.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import * as auth from './auth.js';
import * as carbons from './carbons.js';
import { config } from './config.js';
import * as feed from './feed.js';
import { orgOf } from './orgs.js';
import { everybody } from './people.js';
import * as records from './records.js';
import { accountsSupport, contacts } from './trust-company.js';
import * as docs from './trust-docs.js';
import * as limits from './trust-limits.js';
import * as words from './trust-words.js';
import { HttpError, bad, now, readJson, readText, writeJson, writeText } from './util.js';

const DAY = 86400e3;
const ADULT = 18;
const AWAY_ACCOUNT = 365 * DAY;            // how long an account that was turned away stays so, unless we lift it (believe)
const AWAY_DEVICE = 30 * DAY;              // and the device: shorter, as others in the family may share it
const REMIND = 90 * DAY;                   // India's rules want a reminder at least every three months
export const dir = path.join(config.dataDir, 'trust');
const fileOf = (uuid) => path.join(dir, 'people', `${uuid}.json`);
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

// ---------- a key of its own ----------

let secret = '';
function key() {
  if (secret) return secret;
  secret = readText(path.join(dir, 'key'), '').trim();
  if (!/^[a-f0-9]{64}$/.test(secret)) { secret = crypto.randomBytes(32).toString('hex'); writeText(path.join(dir, 'key'), `${secret}\n`, 0o600); }
  return secret;
}
const mac = (text) => crypto.createHmac('sha256', key()).update(text).digest('base64url');
// Something Beetle hands out and wants back as it was: a report as it was shown, a device that was turned away.
export function seal(what, data) { const body = Buffer.from(JSON.stringify(data)).toString('base64url'); return `${body}.${mac(`${what}|${body}`)}`; }
export function unseal(what, text) {
  const [body, given] = String(text || '').split('.');
  const want = body ? mac(`${what}|${body}`) : '';
  if (!given || given.length !== want.length || !crypto.timingSafeEqual(Buffer.from(given), Buffer.from(want))) return null;
  try { return JSON.parse(Buffer.from(body, 'base64url').toString('utf8')); } catch { return null; }
}

// ---------- people ----------

const people = new Map();
export function get(uuid) {
  if (!UUID.test(String(uuid))) return null;
  if (!people.has(uuid)) { const p = readJson(fileOf(uuid), null); if (!p) return TRYING ? passedAlready(uuid) : null; people.set(uuid, p); }
  return people.get(uuid);
}
// Dev mode and beside the stand-ins (npm run dev, dev:orgs): everybody passed the steps long ago, so that nothing stands in
// the way of trying the rest, until POST /api/dev/trust puts them somewhere else (`pretend`).
const TRYING = config.dev || config.standin;
const passedAlready = (uuid) => ({ uuid, id: null, age: { ok: true, at: now(), by: 'date' }, agreed: [...docs.AGREED.map((d) => ({ what: d, version: docs.current(d).version, at: now(), on: { platform: 'web' } })), { what: 'ai', version: String(words.AI), at: now(), on: { platform: 'web' } }], seen: { remind: now() } });
// '03-04', or null: for wishing them a happy birthday, and for themself to see (my-data.js). Nobody else is told: no other
// person, no organization, not the admin panel and not the analytics.
export const birthdayOf = (account) => get(account?.uuid)?.birthday || null;
// For the switch in Settings. Off: the day goes at once, only the "off" stays, and what Silicon Accounts says with the next
// sign-in doesn't bring it back. On again: the next date from there counts, or they give the day themself ('03-04').
export const celebrates = (account) => get(account?.uuid)?.birthday !== null;
export function celebrate(account, on) {
  if (celebrates(account) === !!on) return;
  change(account, (x) => { if (on) delete x.birthday; else x.birthday = null; });
  feed.tell(account.id, { type: 'my_data' });
}
export function setBirthday(account, day) {
  if (!passed(account)) throw new HttpError(409, 'age_first', 'First say when you were born.');
  if (!/^\d\d-\d\d$/.test(day) || ageOn(`2000-${day}`) === null) throw bad('A birthday is a month and a day, like 03-04.');
  change(account, (x) => { x.birthday = day; });
  feed.tell(account.id, { type: 'my_data' });
}
const keyOf = (account) => (UUID.test(String(account?.uuid)) ? account.uuid : null);
function change(account, fn) {
  const uuid = keyOf(account);
  if (!uuid) throw new HttpError(409, 'no_account', 'Silicon Accounts didn’t say who you are.', 'Sign out and in again.');
  const p = get(uuid) || { uuid, id: account.id, agreed: [], seen: {} };
  p.id = account.id || p.id;
  fn(p);
  people.set(uuid, p);
  writeJson(fileOf(uuid), p);
  return p;
}
export const idOf = (uuid) => get(uuid)?.id || null;
// Everything about them here goes (trust-leave.js).
export function forget(uuid, id = idOf(uuid)) {
  people.delete(uuid);
  if (UUID.test(String(uuid))) fs.rmSync(fileOf(uuid), { force: true });
  if (id && before?.delete(id)) writeJson(begunFile, { ...readJson(begunFile, {}), ids: [...before] });
}

// Whoever had a sign-in, a Home or a silicon shared with them before the step began: written down once, as Beetle first
// runs with it. They see it at their next visit, but an older app of theirs, which can't show it, goes on until BEETLE_TERMS_BY.
let before = null;
const begunFile = path.join(dir, 'begun.json');
export function begin() {
  const file = begunFile;
  const had = readJson(file, null);
  if (!had) writeJson(file, { at: now(), ids: [...new Set([...carbons.all(), ...auth.carbonsSignedIn(), ...everybody(), ...records.handles().flatMap((h) => records.spec(h)?.guests || [])])].filter((x) => typeof x === 'string') });
  before = new Set((had || readJson(file, { ids: [] })).ids);
}
const wasHere = (account) => { if (!before) begin(); return before.has(account.id); };

// ---------- turned away ----------

const awayFile = path.join(dir, 'away.json');
let away = null;
const aways = () => (away ||= readJson(awayFile, {}) || {});
const hashes = (account) => [account?.uuid, account?.id].filter(Boolean).map((x) => mac(`away|${String(x).toLowerCase()}`));
const markOf = (account) => hashes(account).map((h) => aways()[h]).find((m) => m?.until > Date.now()) || null;
export const isAway = (account) => !!markOf(account);      // whoever keeps names asks this first: none of theirs may be kept
// `by`: who said so, 'date' (they did, here), 'signal' or 'accounts'.
function turnAway(account, by) {
  const until = Date.now() + AWAY_ACCOUNT;
  away = Object.fromEntries(Object.entries(aways()).filter(([, m]) => m.until > Date.now()));
  for (const h of hashes(account)) away[h] = { until, by };
  writeJson(awayFile, away);
}
// Somebody wrote to us that their date was a slip: they get the step again. `who`: their id or uuid.
// What was going to be deleted because of it stays (trust-leave.js sets `believed`).
let believed = () => false;
export const onBelieve = (fn) => { believed = fn; };
export function believe(who) {
  const which = String(who).trim().toLowerCase();
  const until = aways()[mac(`away|${which}`)]?.until;
  const stays = believed(which);
  if (!until) return stays;
  away = Object.fromEntries(Object.entries(aways()).filter(([, m]) => m.until !== until));          // the two hashes of one account were written at once
  writeJson(awayFile, away);
  return true;
}
// A device says so itself: a cookie in a browser, and in an app the `keep` it was given, sent back as Beetle-Age.
const COOKIE = /(?:^|;\s*)beetle_age=([\w.-]{20,300})/;
const deviceIsAway = (req) => {
  const told = req?.headers?.['beetle-age'] || COOKIE.exec(req?.headers?.cookie || '')?.[1];
  return !!told && unseal('age', told)?.until > Date.now();
};

// ---------- the age step ----------

// How old somebody is today, where they are. null: not a day somebody alive can be born on.
export function ageOn(birth, zone = 'UTC', at = Date.now()) {
  const [, y, m, d] = (/^(\d{4})-(\d{2})-(\d{2})$/.exec(String(birth)) || []).map(Number);
  if (!y || new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10) !== birth) return null;
  let here;
  try { here = new Intl.DateTimeFormat('en-CA', { timeZone: zone || 'UTC', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(at)); } catch { here = new Date(at).toISOString().slice(0, 10); }
  const [ty, tm, td] = here.split('-').map(Number);
  const age = ty - y - (tm < m || (tm === m && td < d) ? 1 : 0);
  return birth > here || age > 120 ? null : age;
}
// What is done with somebody who turns out to be under 18 and has things here already (trust-leave.js sets it): answers the
// day they go, or null when there is nothing.
let clear = async () => null;
export const onAway = (fn) => { clear = fn; };
// fn(account, yes): what else has to know it (routes-trust.js: the analytics).
let heard = () => {};
export const onAge = (fn) => { heard = fn; };
export const passed = (account) => get(account?.uuid)?.age?.ok === true;

// `birth`: a date. Of somebody of 18 and over the day and the month are kept, the year of nobody: it is in no record, log or
// answer. Or `signal`: what the phone's own system or its
// store says of them, 'adult' or 'minor', which counts as knowing it.
export async function age({ req, res, session, body, secure }) {
  const { account } = session;
  const signal = ['adult', 'minor'].includes(body.signal) ? body.signal : null;
  if (!signal && typeof body.birth !== 'string') throw bad('Send a date of birth, like 1990-03-04.');
  const p = get(account.uuid);
  if (p?.age?.ok && signal !== 'minor') return state(session, req);
  if (isAway(account) || deviceIsAway(req)) return turnedAway(session, req, res, secure, '');
  limits.take('age_from', limits.from(req));
  let ok = signal === 'adult';
  if (!signal) {
    const years = ageOn(body.birth, account.timezone);
    if (years === null) { limits.take('age', account.uuid); throw new HttpError(400, 'bad_date', words.AGE.wrong); }
    ok = years >= ADULT;
  }
  if (!ok) return turnedAway(session, req, res, secure, signal ? 'signal' : 'date');
  change(account, (x) => {
    x.age = { ok: true, at: now(), by: signal ? 'signal' : 'date', ...(signal ? { from: String(body.from || '').replace(/[^a-z_]/g, '').slice(0, 20) } : {}) };
    if (!signal && x.birthday !== null) x.birthday = body.birth.slice(5);
  });
  feed.tell(account.id, { type: 'trust' });
  heard(account, true);
  return state(session, req);
}
// Answers the day what they have here goes, or null when there is nothing.
async function underAge(account, by) {
  const day = await clear({ account });
  if (day) change(account, (x) => { x.age = null; delete x.birthday; }); else forget(account.uuid, account.id);
  turnAway(account, by);
  heard(account, false);
  return day;
}
// What Silicon Accounts says of an account, with each sign-in and each fresh token (auth.js) and when it changed
// (trust-hook.js): `dob` counts only where `dob_given` says that somebody really gave it. Of it is kept what is kept above, and when it is corrected there, the
// birthday here follows.
export async function told(account, { dob, dob_given } = {}) {
  if (dob_given !== true || !keyOf(account)) return;
  const years = ageOn(dob, account.timezone);
  if (years === null) return;
  const mark = markOf(account);
  const p = get(account.uuid);
  if (years < ADULT) {
    if (!mark) { await underAge(account, 'accounts'); feed.tell(account.id, { type: 'trust' }); }
    return;
  }
  // Somebody who was turned away by what they said here, or their phone did, stays so: a second answer elsewhere would be the
  // second try the step is there to stop. By the date itself it goes when that is corrected, or when they are 18.
  if (mark && mark.by !== 'accounts') return;
  if (mark) believe(account.uuid);
  const birthday = p?.birthday === null ? null : dob.slice(5);
  if (p?.age?.ok && p.age.by === 'accounts') { if (p.birthday !== birthday) change(account, (x) => { x.birthday = birthday; }); return; }
  const before_ = passed(account);
  change(account, (x) => { x.age = { ok: true, at: now(), by: 'accounts' }; x.birthday = birthday; });
  feed.tell(account.id, { type: 'trust' });
  if (!before_) heard(account, true);
}
async function turnedAway(session, req, res, secure, by) {
  const { account } = session;
  const day = by ? await underAge(account, by) : null;
  return awayAnswer(session, req, res, secure, day);
}
// The page that turns them away, with the mark for this device. Who has nothing here is signed out with it.
function awayAnswer(session, req, res, secure, day) {
  const { account } = session;
  const keep = seal('age', { until: Date.now() + AWAY_DEVICE });
  const cookies = [`beetle_age=${keep}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${AWAY_DEVICE / 1000}${secure ? '; Secure' : ''}`];
  const on = day || stand(session, req).on;
  const answer = { state: 'away', next: null, must: true, on, words: awayWords(account, on), contact: contacts(), keep };
  if (!config.dev && !on) auth.logout(req, { setHeader: (_, v) => cookies.push(v) });
  res.setHeader('Set-Cookie', cookies);
  return answer;
}
const longDay = (at) => new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
// `on`: the day what they have here goes. They see it, and can get a copy, each time they come back until then.
const awayWords = (account, on) => {
  const there = markOf(account)?.by === 'accounts';
  const text = there ? words.AWAY.accounts.text : words.AWAY.text;
  const slip = there && accountsSupport() ? words.AWAY.accounts.slip : words.AWAY.slip;
  return {
    title: words.AWAY.title, text: [text, ...(on ? [words.AWAY.things.replace('{day}', longDay(on))] : [])].join(' '), slip: slip.replace('{id}', account.id),
    ...(on ? { copy: words.AWAY.copy, out: words.AWAY.out } : { button: words.AWAY.button }), links: { privacy: `mailto:${contacts().privacy}`, ...(accountsSupport() ? { support: `mailto:${accountsSupport()}` } : {}) },
  };
};
const ageWords = (account) => { const { why, ...rest } = words.AGE; return { ...rest, why: { link: why.link, text: why.text.replace('{silicons}', orgOf(account.id) ? '' : why.silicons) } }; };

// ---------- agreeing ----------

const lastYes = (p, what) => (p?.agreed || []).filter((a) => a.what === what).at(-1) || null;
// Which ticks they have to give: none when what they agreed to is still what counts.
function needed(p) {
  const out = [];
  if (docs.AGREED.some((d) => !(lastYes(p, d)?.version >= docs.binding(d).version))) out.push('terms');
  if (!(Number(lastYes(p, 'ai')?.version) >= words.AI)) out.push('ai');
  return out;
}
const PLATFORM = { mac: 'macos', ios: 'ios', windows: 'windows', android: 'android' };
// Which kind of device an answer came from: what its app calls itself, never which one it is.
export function whereFrom(req) {
  const [, name, app] = /^Beetle-?(Mac|iOS|Windows|Android)\/([\d.]{1,20})/i.exec(req?.headers?.['user-agent'] || '') || [];
  return name ? { platform: PLATFORM[name.toLowerCase()], app } : { platform: /^Mozilla\//.test(req?.headers?.['user-agent'] || '') ? 'web' : 'other' };
}
export function agree({ req, session, body }) {
  const p = get(session.account.uuid);
  if (!p?.age?.ok) throw new HttpError(409, 'age_first', 'First say when you were born.');
  const due = needed(p);
  if (!due.length) return state(session, req);
  const version = docs.current('terms').version;
  if (body.version !== version) throw new HttpError(409, 'newer_terms', 'The terms have changed since you opened them.', 'Read them again.', { version });
  const ticks = Array.isArray(body.ticks) ? body.ticks : [];
  const open = due.filter((t) => !ticks.includes(t));
  if (open.length) throw new HttpError(400, 'not_ticked', words.TERMS.open, undefined, { ticks: open });
  const yes = { at: now(), on: whereFrom(req) };
  change(session.account, (x) => {
    if (due.includes('terms')) for (const d of docs.AGREED) x.agreed.push({ what: d, version: docs.current(d).version, ...yes });
    if (due.includes('ai')) x.agreed.push({ what: 'ai', version: String(words.AI), ...yes });
    x.seen = { ...x.seen, remind: yes.at };                                 // just read: the reminder counts from here
  });
  feed.tell(session.account.id, { type: 'trust' });
  return state(session, req);
}
// A work account of somebody who passed both steps on an account of their own: one person is asked once (routes-trust.js
// knows that the two belong together). `through`: the account they did it on. Their birthday comes
// along, as somebody may use only the one for work some day: there too only they see it, and nobody of the organization.
export function follow(account, other) {
  const from = get(other?.uuid);
  if (!from?.age?.ok || passed(account)) return false;
  change(account, (x) => { x.age = { ...from.age, through: other.id }; if (from.birthday !== undefined) x.birthday = from.birthday; x.agreed = [...x.agreed, ...from.agreed.map((a) => ({ ...a, through: other.id }))]; x.seen = { ...from.seen, ...x.seen }; });
  heard(account, true);
  return true;
}
// What they were told and have seen: a change that is coming, the reminder.
export function saw({ req, session, body }) {
  if (!['coming', 'remind', 'reports', 'acts'].includes(body.what)) throw bad('Seen is coming, remind, reports or acts.');
  change(session.account, (x) => {
    if (body.what !== 'coming') x.seen = { ...x.seen, [body.what]: now() };
    else x.seen = { ...x.seen, coming: { ...x.seen?.coming, ...Object.fromEntries(docs.TOLD.map((d) => [d, docs.coming(d)?.version]).filter(([, v]) => v)) } };
  });
  return state(session, req);
}

// ---------- how somebody stands ----------

// Who stopped an account and why (trust-acts.js), whether it is leaving (trust-leave.js), and what of theirs was answered
// since they last looked (routes-trust.js): each says so here.
const says = { stopped: () => null, leaving: () => null, news: () => null };
export const ask = (what, fn) => { says[what] = fn; };
// What an account has stopped for, 'paused', 'closed' or 'leaving': none of its silicons runs and none of its phones rings then.
export const rests = (account) => says.stopped(account)?.state || (says.leaving(account) ? 'leaving' : null);
const knows = (req) => /(^|[\s,])trust([\s,]|$)/.test(req?.headers?.['beetle-knows'] || '');
// Until when an older app, which has no such step, may go on for whoever was here before. No date: it isn't stopped.
const grace = () => { const by = config.termsBy; return /^\d{4}-\d{2}-\d{2}$/.test(by) ? by : null; };

function stand(session, req) {
  const { account } = session;
  const p = get(account.uuid);
  const stopped = says.stopped(account);
  if (stopped) return { state: stopped.state, next: null, act: stopped.act, on: stopped.on, ...(stopped.state === 'closed' ? { waits: stopped.waits, gone: stopped.gone } : {}) };
  const leaving = says.leaving(account);
  if (isAway(account) || (!p?.age?.ok && deviceIsAway(req))) return { state: 'away', next: null, on: Date.parse(leaving?.on) > Date.now() ? leaving.on : null };
  if (leaving) return { state: 'leaving', next: null, on: leaving.on, why: leaving.why };
  return { state: 'ok', next: !p?.age?.ok ? 'age' : needed(p).length ? 'terms' : null };
}
const graceOver = () => !!grace() && docs.today() >= grace();
const stops = (session, req, s) => s.state !== 'ok' || (!!s.next && (knows(req) || !wasHere(session.account) || graceOver()));

// In GET /api/me, so that an app that shows the steps knows with its first question.
export function brief(session, req) {
  if (!session || !knows(req)) return {};
  const s = stand(session, req);
  return { trust: { state: s.state, next: s.next, must: stops(session, req, s) } };
}

const leavingWords = (s) => { const { title, text, mind, keep, back, ...rest } = words.LEAVING; return { title: title.replace('{day}', longDay(s.on)), text: s.why === 'asked' ? `${text} ${mind}` : text, ...(s.why === 'asked' ? { keep } : {}), ...rest }; };
// GET /api/trust. Somebody Silicon Accounts' date turned away meets the page here for the first time.
export function look({ session, req, res, secure }) {
  const s = state(session, req);
  return s.state === 'away' && isAway(session.account) ? awayAnswer(session, req, res, secure, s.on) : s;
}
// Everything the steps need. One answer for all of them: an app draws `state` if it isn't "ok", else `next`, else whatever
// of `coming` and `remind` is there.
export function state(session, req) {
  const p = get(session.account.uuid);
  const s = stand(session, req);
  const out = { ...s, must: stops(session, req, s), by: s.next && wasHere(session.account) ? grace() : null, contact: contacts() };
  if (s.state === 'away') return { ...out, words: awayWords(session.account, s.on) };
  if (s.state === 'leaving') return { ...out, words: leavingWords(s) };
  if (s.state !== 'ok') {
    const { why, object, copy, out: leave } = words.STOPPED;
    const w = words.STOPPED[s.state];
    const text = s.state === 'paused' ? `${w.text} ${s.on ? w.until : w.open}` : s.gone ? w.gone : s.waits ? w.waits : w.text;
    return { ...out, words: { title: w.title, text: text.replace('{day}', s.on ? longDay(s.on) : ''), why, object, copy: s.gone ? null : copy, out: leave } };
  }
  if (s.next === 'age') return { ...out, words: ageWords(session.account) };
  const terms = docs.current('terms');
  if (s.next === 'terms') {
    const due = needed(p);
    const had = lastYes(p, 'terms');
    const changes = had && due.includes('terms') ? docs.AGREED.flatMap((d) => docs.versions(d).filter((v) => v.kind === 'substance' && v.from <= docs.today() && v.version > (lastYes(p, d)?.version || '')).flatMap((v) => v.changes)) : [];
    const head = had ? words.TERMS.again : wasHere(session.account) ? words.TERMS.since : words.TERMS.first;
    return { ...out, version: terms.version, words: { ...head, changes, ticks: words.TERMS.ticks.filter((t) => due.includes(t.id)), more: words.TERMS.more, button: words.TERMS.button, open: words.TERMS.open, data: words.TERMS.data, out: words.TERMS.out, links: words.TERMS.links } };
  }
  const news = docs.TOLD.map((d) => docs.coming(d)).filter((v) => v && p?.seen?.coming?.[v.doc] !== v.version);
  const due = Date.now() - Date.parse(p?.seen?.remind || lastYes(p, 'terms')?.at || 0) > REMIND;
  return {
    ...out, version: lastYes(p, 'terms')?.version || null, agreed: lastYes(p, 'terms')?.at || null,
    coming: news.length ? { text: words.COMING.text, after: words.COMING.after, button: words.COMING.button, read: words.COMING.read, items: news.map((v) => ({ doc: v.doc, title: words.COMING.title[v.doc].replace('{day}', longDay(v.from)), from: v.from, changes: v.changes, url: `/${v.doc}/${v.version}` })) } : null,
    remind: due ? words.REMIND : null, news: says.news(session.account, p?.seen),
  };
}

// Marks that are over (trust-clean.js).
export function sweep(at = Date.now()) {
  const left = Object.fromEntries(Object.entries(aways()).filter(([, m]) => m.until > at));
  if (Object.keys(left).length !== Object.keys(aways()).length) { away = left; writeJson(awayFile, away); }
}
// Dev mode and tests: an account as if it stood so. null: nobody knows anything of it.
export function pretend(account, p, here = false, turned = false) {
  if (!before) begin();
  forget(account.uuid, null);
  if (here) before.add(account.id); else before.delete(account.id);
  writeJson(begunFile, { ...readJson(begunFile, {}), ids: [...before] });
  if (p || TRYING) change(account, (x) => Object.assign(x, { age: null, agreed: [], seen: {} }, p));
  if (turned) turnAway(account, 'date');
}

// ---------- the door ----------

// What somebody who may not use Beetle still may: these steps, their data, leaving, reports and signing out.
const FREE = /^\/api\/(trust|my-data|reports|blocks|auth|get|apps|measure|hooks|dev)(\/|$)/;
export const free = (pathname) => FREE.test(pathname);
// And what somebody from before still has until BEETLE_TERMS_BY, though their new app shows them a step: their phones and
// computers go on hearing of messages and ringing. Only using Beetle waits.
const HEARS = /^\/api\/(feed|phone|calls|notify)(\/|$)/;
export function pass(session, req, pathname) {
  if (FREE.test(pathname)) return session;
  const s = stand(session, req);
  if (!stops(session, req, s)) return session;
  if (s.state === 'ok' && HEARS.test(pathname) && wasHere(session.account) && !graceOver()) return session;
  const url = `${config.publicUrl || ''}/`;
  if (s.state === 'away') throw new HttpError(403, 'too_young', words.AWAY.text);
  if (s.state === 'leaving') throw new HttpError(403, 'account_leaving', leavingWords(s).title, 'Open Beetle on the web to keep it.', { on: s.on, url });
  if (s.state !== 'ok') throw new HttpError(403, `account_${s.state}`, words.STOPPED[s.state].title, 'Open Beetle on the web to read why, and to answer.', { act: s.act, url });
  throw new HttpError(403, 'agree_first', 'Beetle has a question for you first.', 'Update the app, or open Beetle on the web once.', { next: s.next, url });
}
