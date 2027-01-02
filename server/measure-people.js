// Who is counted, and how each account stands to it: data/records/people/<uuid>.json. It stays on this server. PostHog is
// given the uuid and nothing else of it.
//
//   uuid, id   whose it is: the admin panel puts a name to a uuid with this (idOf), also for guests, who have no Home
//   since      when they first signed in here; null for those who were here before this was written down
//   door, came how they came in, and that first sign-in while it waits to be said (measure.js, arrived)
//   first      whether they have to say yes before anything is counted: what their last page or app said of where they are
//   shown      which words the card had that they were shown, when, and on what
//   answer     yes or no, to which words, when, on what, and whether they were asked first, told, or said it on our site.
//              Older ones: answers.
//              After a no nothing is kept but this, uuid, id and since.
//   visitors   the ids they had on our site before they signed in, which PostHog has joined to them
//   org        the organization's uuid, for a work account
//   sent       something was sent about them, so there is something to delete
//   marks      what was said already of what is said only once
//   answered   a silicon answered them, ever. Where a yes comes first, the card that asks is shown from then on
//   again      how often they began anew: after a no or a deletion, or a year away
//   seen       the last day they were here
//
// Beside them: orgs.json, the uuid of each organization; organizations.json, those that turned it off for everyone in them;
// before.json, who was here when this began.
// visitors/2027-01.txt: the ids of visitors of our site who were here in that month and are nobody's account, a line for each,
// to have them deleted after a year.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import * as auth from './auth.js';
import * as carbons from './carbons.js';
import { config } from './config.js';
import * as may from './may.js';
import * as records from './records.js';
import { now, readJson, writeJson } from './util.js';

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
export const isUuid = (v) => UUID.test(String(v ?? ''));
const dir = path.join(config.dataDir, 'records', 'people');
const fileOf = (uuid) => path.join(dir, `${uuid}.json`);

// ---------- whose an account is ----------

// THE ONE FUNCTION that says what kind of account this is, which organization it belongs to and whether it is one of ours.
// What organizations know of it is given by measure-hooks.js, with whoseIs((account) => ({ account: 'work', org, role })) or null.
//   account  'individual', 'work' (a member of an organization) or 'guest' (came to somebody's silicon, has no Home)
//   org      the organization's uuid, for a work account; else null
//   role     what they are in it: 'owner', 'admin', 'team_admin' or 'member'
//   who      'team' for Beetle's own people: this host's owners, and the members of BEETLE_ADMIN_ORG
let more = () => null;
export function whoseIs(fn) { more = fn; }
export function whose(account) {
  const guest = !auth.isMember(account) || (get(account.uuid)?.door === 'invite' && !records.home(account.id));
  return { account: guest ? 'guest' : 'individual', org: null, who: auth.isOwner(account) ? 'team' : 'person', ...more(account) };
}
// THE OTHER ONE: whether somebody passed the age step (18 or older). Whoever keeps that gives the way to ask; until then
// nobody has passed it, and nothing is said about anybody.
let passed = () => false;
export function ageIs(fn) { passed = fn; }
export const ofAge = (account) => passed(account) === true;
// And whose a silicon is, seen from an account: 'own', 'organization' (their organization's) or 'shared' with them.
export function siliconIs(spec, account) {
  if (!spec?.owner || !account?.id) return 'shared';
  return may.isCustodian(spec, account.id) ? 'own' : may.isOrg(spec.owner) && may.keyFor(account.id) === spec.owner ? 'organization' : 'shared';
}

// ---------- the records ----------

const people = new Map();                  // uuid -> record, all that were read or made
const byId = new Map();                    // c:… -> uuid
const faces = new Map();                   // c:… -> their account as a sign-in has it, in memory only
const dirty = new Set();
let timer = null;

function keep(p) { people.set(p.uuid, p); if (p.id) byId.set(p.id, p.uuid); return p; }
export function get(uuid) {
  if (!isUuid(uuid)) return null;
  const p = people.get(uuid) || readJson(fileOf(uuid), null);
  return p && (people.has(uuid) ? p : keep(p));
}
export function save(p, { now: atOnce = false } = {}) {
  keep(p);
  if (atOnce) { dirty.delete(p); writeJson(fileOf(p.uuid), p); return p; }
  dirty.add(p);
  if (!timer) { timer = setTimeout(flush, 10000); timer.unref?.(); }
  return p;
}
export function flush() {
  clearTimeout(timer);
  timer = null;
  for (const p of dirty) writeJson(fileOf(p.uuid), p);
  dirty.clear();
}
// Their record. One that is made here and not by a first sign-in (meet) is somebody we missed the beginning of.
export function of(account) {
  const p = get(account.uuid) || save({ uuid: account.uuid, id: account.id, since: null });
  if (account.id && p.id !== account.id) { byId.delete(p.id); p.id = account.id; save(p); }
  return p;
}
// A sign-in that ended well: their record, and whether it is their first here.
export function meet(account, door) {
  const had = get(account.uuid);
  if (had) return { p: of(account), first: false };
  if (before().has(account.id)) return { p: of(account), first: false };
  return { p: save({ uuid: account.uuid, id: account.id, since: now(), door }, { now: true }), first: true };
}
export const idOf = (uuid) => get(uuid)?.id || null;
export const all = () => [...people.values()];

// An account by what the server has at hand: a sign-in, an account, or only an id. Its time zone is known while it is
// signed in somewhere.
export function accountOf(who) {
  const a = who?.account || who;
  if (a?.uuid) { if (faces.size > 20000) faces.clear(); faces.set(a.id, a); return a; }
  const id = typeof a === 'string' ? a : a?.id;
  if (!id) return null;
  if (!faces.has(id)) { const s = auth.signIns().find((x) => x.account.id === id); if (s) faces.set(id, s.account); }
  const uuid = byId.get(id);
  return faces.get(id) || (uuid ? { uuid, id } : null);
}

// Read once, in the background, when Beetle starts.
export async function load() {
  let names = [];
  try { names = await fs.promises.readdir(dir); } catch { return; }
  for (const name of names) {
    const uuid = name.slice(0, -5);
    if (!isUuid(uuid) || people.has(uuid)) continue;
    try { const p = JSON.parse(await fs.promises.readFile(path.join(dir, name), 'utf8')); if (!people.has(uuid)) keep(p); } catch { /* half a file: made again when they come */ }
  }
}

// ---------- who was here before ----------

// Written down once, the first time this Beetle runs: their sign-in of today must not look like their first.
const beforeFile = path.join(dir, 'before.json');
let here = null;
function before() {
  if (here) return here;
  let list = readJson(beforeFile, null)?.ids;
  if (!list) {
    const guests = records.handles().flatMap((h) => records.spec(h)?.guests || []);
    list = [...new Set([...carbons.all(), ...guests])].filter((x) => typeof x === 'string');
    writeJson(beforeFile, { at: now(), ids: list });
  }
  return (here = new Set(list));
}
export const seed = () => { before(); };
function change(fn) { if ((here || fs.existsSync(beforeFile)) && fn(before())) writeJson(beforeFile, { at: readJson(beforeFile, null)?.at || now(), ids: [...here] }); }

// ---------- another id, and gone ----------

// They have another handle now, and may have been here before this began.
export function renamed(was, id) {
  const p = people.get(byId.get(was));
  if (p) { p.id = id; save(p); }
  byId.delete(was);
  faces.delete(was);
  change((ids) => ids.delete(was) && ids.add(id));
}
// An account that is gone for good, or may not be here: nothing of it stays.
export function remove(uuid, id) {
  const p = get(uuid);
  for (const x of [id, p?.id]) if (x) { byId.delete(x); faces.delete(x); }
  people.delete(uuid);
  dirty.delete(p);
  if (isUuid(uuid)) fs.rmSync(fileOf(uuid), { force: true });
  change((ids) => [id, p?.id].map((x) => ids.delete(x)).some(Boolean));
}

// ---------- visitors of our site ----------

const visitorsDir = path.join(dir, 'visitors');
let month = { name: '', ids: new Set() };
// A visitor is here (once for each month), or is somebody's account from now on and no visitor any more: `joined`.
export function visitor(id, { joined = false } = {}) {
  const name = now().slice(0, 7);
  if (month.name !== name) month = { name, ids: new Set() };
  const line = `${joined ? '-' : ''}${id}`;
  if (month.ids.has(line)) return;
  month.ids.add(line);
  fs.mkdirSync(visitorsDir, { recursive: true, mode: 0o700 });
  fs.appendFile(path.join(visitorsDir, `${name}.txt`), `${line}\n`, { mode: 0o600 }, () => {});
}
// Those who were last here more than a year ago. Asked once a day; they are named only once.
export function oldVisitors() {
  let files = [];
  try { files = fs.readdirSync(visitorsDir).filter((f) => /^\d{4}-\d\d\.txt$/.test(f)).sort(); } catch { return []; }
  const edge = new Date(Date.now() - 396 * 24 * 3600e3).toISOString().slice(0, 7);      // a month is over before its year is
  const old = files.filter((f) => f.slice(0, 7) <= edge);
  if (!old.length) return [];
  const lines = (list) => list.flatMap((f) => fs.readFileSync(path.join(visitorsDir, f), 'utf8').split('\n'));
  const bare = (line) => line.replace(/^-/, '');
  const seen = lines(old);
  const stay = new Set([...seen.filter((x) => x.startsWith('-')), ...lines(files.filter((f) => !old.includes(f)))].map(bare));
  for (const f of old) fs.rmSync(path.join(visitorsDir, f));
  return [...new Set(seen.filter((id) => isUuid(id) && !stay.has(id)))];
}

// ---------- organizations ----------

// Silicon Organizations names an organization by words its owner chose ("acme"). What goes to PostHog is a uuid made here for it,
// which means nothing anywhere else. orgs.json: { <its id>: uuid }.
const idsFile = path.join(dir, 'orgs.json');
let ids = null;
export function orgUuid(org, { make = true } = {}) {
  ids ||= new Map(Object.entries(readJson(idsFile, {})));
  if (!ids.has(org) && make) { ids.set(org, crypto.randomUUID()); writeJson(idsFile, Object.fromEntries(ids)); }
  return ids.get(org) || null;
}

// Those that don't want it.

const orgsFile = path.join(dir, 'organizations.json');
let orgs = null;
const orgsOff = () => (orgs ||= readJson(orgsFile, {}));
export const orgIsOff = (org) => !!org && !!orgsOff()[org]?.off;
export function setOrg(org, off) {
  if (off) orgsOff()[org] = { off: now() }; else delete orgsOff()[org];
  writeJson(orgsFile, orgsOff());
}
