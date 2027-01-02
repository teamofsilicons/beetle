// Who is counted, and how each account stands to it: data/records/people/<uuid>.json. It stays on this server. PostHog is
// given the uuid and nothing else of it.
//
//   uuid, id   whose it is: the admin panel puts a name to a uuid with this (idOf), also for guests, who have no Home
//   since      when they first signed in here; null for those who were here before this was written down
//   door, came how they came in, and that first sign-in while it waits to be said (measure.js, arrived)
//   told       which notice about counting they were shown, and when. Nothing is sent about them before.
//   off        since when they don't want it; nothing but uuid, id, since and this is kept then
//   org        the organization's uuid, for a work account
//   sent       something was sent about them, so there is something to delete
//   marks      what was said already of what is said only once; answered: a silicon answered them, ever
//   again      how often they began anew: turned it back on, or came back after a year
//   seen       the last day they were here
//
// organizations.json beside them: those that turned it off for everyone in them. before.json: who was here when this began.
import fs from 'node:fs';
import path from 'node:path';
import * as auth from './auth.js';
import * as carbons from './carbons.js';
import { config } from './config.js';
import * as records from './records.js';
import { now, readJson, writeJson } from './util.js';

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
export const isUuid = (v) => UUID.test(String(v ?? ''));
const dir = path.join(config.dataDir, 'records', 'people');
const fileOf = (uuid) => path.join(dir, `${uuid}.json`);

// ---------- whose an account is ----------

// THE ONE FUNCTION that says what kind of account this is, which organization it belongs to and whether it is one of
// ours. The organizations' work fills it in; until then there are individuals and guests.
//   account  'individual', 'work' (a member of an organization) or 'guest' (came to somebody's silicon, has no Home)
//   org      the organization's uuid, for a work account and a guest of an organization; else null
//   who      'team' for Beetle's own people: this host's owners, and the members of BEETLE_ADMIN_ORG
export function whose(account) {
  const guest = !auth.isMember(account) || (get(account.uuid)?.door === 'invite' && !records.home(account.id));
  return { account: guest ? 'guest' : 'individual', org: null, who: auth.isOwner(account) ? 'team' : 'person' };
}
// And whose a silicon is, seen from an account: 'own', 'organization' (their organization's) or 'shared' with them.
export const siliconIs = (spec, account) => (spec?.owner === account?.id ? 'own' : 'shared');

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

// ---------- organizations that don't want it ----------

const orgsFile = path.join(dir, 'organizations.json');
let orgs = null;
const orgsOff = () => (orgs ||= readJson(orgsFile, {}));
export const orgIsOff = (org) => !!org && !!orgsOff()[org]?.off;
export function setOrg(org, off) {
  if (off) orgsOff()[org] = { off: now() }; else delete orgsOff()[org];
  writeJson(orgsFile, orgsOff());
}
