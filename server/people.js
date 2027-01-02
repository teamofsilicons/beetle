// Who has used Beetle: how each person started here, and which files hold what Beetle keeps for them.
//
//   data/people.json   { "<uuid>": { id, file, chose, at } }   `file` only for a work account; the key is the account's id where
//                                                              Beetle never heard its uuid (somebody from before this file)
//
// `chose`: how they said they use Beetle: 'individual', 'organization', 'guest' (they came by a link to one silicon and were not
// asked yet), or null (not asked yet). Written once for everybody who was here before this was asked, so nobody of them is.
//
// Files for a person (phones, lists, mutes, chats) are named by their id (records.js, safe). An individual's id is theirs for
// good. In an organization a handle can change, and be given to somebody else later: so a work account's files go by its uuid. A
// person who gets another handle keeps them, and who gets the old one starts with none.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import * as auth from './auth.js';
import { config } from './config.js';
import * as orgs from './orgs.js';
import * as records from './records.js';
import { now, readJson, writeJson } from './util.js';

const file = path.join(config.dataDir, 'people.json');
let kept = null;
let byId = new Map();                      // a work account's id -> what is kept of who has it now
const index = () => { byId = new Map(Object.entries(kept).filter(([, p]) => orgs.orgOf(p?.id)).map(([uuid, p]) => [p.id, { uuid, ...p }])); };
function all() {
  if (kept) return kept;
  const had = readJson(file, null);
  kept = had && typeof had === 'object' && !Array.isArray(had) ? had : before();
  index();
  if (kept !== had) save();
  return kept;
}
const save = () => { index(); writeJson(file, kept); };

// Everybody Beetle knows as this file is made: a sign-in, a Home, a silicon or a phone here. They use Beetle already.
function before() {
  const out = {};
  const add = (id, uuid) => { if (/^c:[\w-]+$/.test(String(id || '')) && !out[uuid || id] && !Object.values(out).some((p) => p.id === id)) out[uuid || id] = { id, chose: 'individual', at: now() }; };
  for (const s of config.dev ? [] : auth.signIns()) add(s.account.id, s.account.uuid);
  for (const h of records.handles()) { const s = records.spec(h); add(s?.owner, s?.ownerUuid); for (const g of s?.guests || []) add(g); }
  for (const h of records.homes()) add(h.carbon);
  let phones = [];
  try { phones = fs.readdirSync(path.join(config.dataDir, 'phones')); } catch { /* none yet */ }
  for (const f of phones) if (/^c_[\w-]+\.json$/.test(f)) add(`c:${f.slice(2, -5)}`);
  return out;
}

// The ids of everybody who ever used this Beetle.
export const everybody = () => Object.values(all()).map((p) => p.id).filter(Boolean);

// What is kept of an account, under its uuid from now on.
function of(account) {
  const people = all();
  const { uuid, id } = account;
  if (uuid && !people[uuid] && people[id]) { people[uuid] = people[id]; delete people[id]; save(); }
  return people[uuid || id] || null;
}

// ---------- files ----------

const nameFor = (id, uuid) => `x_${crypto.createHash('sha256').update(`${id}|${uuid}`).digest('hex').slice(0, 40)}`;
const taken = (name, but) => Object.entries(all()).some(([uuid, p]) => uuid !== but && p.file === name);
// The name of a work account's files. Somebody Beetle hasn't met has the one of their id, unless that is another person's.
records.filedBy((id) => {
  all();
  const p = byId.get(id);
  if (p) return p.file;
  const own = `c_${id.slice(2)}`;
  return taken(own) ? nameFor(id, '') : own;
});

const listeners = [new Set(), new Set()];
// fn({ uuid, was, id }): a person has another id than before. What is kept in memory by the old one is theirs under the new one.
// `first`: what puts that right (renames.js), before whoever goes on with the new id.
export const watch = (fn, { first = false } = {}) => { listeners[first ? 0 : 1].add(fn); };

// An account asks something here. Only a work account's first time, and a change of its id, write anything.
export function meet(account) {
  if (!account?.uuid || !orgs.orgOf(account.id)) return;
  const people = all();
  const had = people[account.uuid];
  if (had?.id === account.id) return;
  for (const p of Object.values(people)) if (p !== had && p.id === account.id) p.id = null;            // it was somebody else's
  const own = `c_${account.id.slice(2)}`;
  people[account.uuid] = had ? { ...had, id: account.id } : { id: account.id, file: taken(own, account.uuid) ? nameFor(account.id, account.uuid) : own, chose: 'organization', at: now() };
  save();
  if (!had?.id) return;
  for (const fn of listeners.flatMap((l) => [...l])) { try { fn({ uuid: account.uuid, was: had.id, id: account.id }); } catch (e) { console.error('[beetle] a new id:', e); } }
}
// Organizations says what a person's id is now.
orgs.watch(({ change, uuid, id }) => { if (change === 'id' && uuid && id) { auth.renamed(uuid, id); meet({ uuid, id }); } });

// ---------- how they use Beetle ----------

// What a person sees first: 'choose' (Individual or Organization), 'later' (they came by a link to one silicon: asked once they
// want a Home or a silicon), or null. A work account isn't asked, nor anybody who may not have a Home on this host.
export function start(session) {
  if (config.dev && !config.standin) return null;
  const { account } = session;
  if (orgs.orgOf(account.id) || !auth.isMember(account)) return null;
  const chose = of(account)?.chose;
  return chose === 'guest' ? 'later' : chose ? null : 'choose';
}
// `as`: 'individual', 'organization' or 'guest'. Who uses Beetle as an individual goes on doing so, whatever they add.
export function choose(account, as) {
  if (orgs.orgOf(account.id)) return;
  const had = of(account);
  if (had?.chose === as || had?.chose === 'individual' || (as === 'guest' && had?.chose)) return;
  all()[account.uuid || account.id] = { ...had, id: account.id, chose: as, at: had?.at || now() };
  save();
}
// It left Beetle: nothing says any more that it was here.
export function forgetAccount({ uuid, id }) { const people = all(); for (const k of Object.keys(people)) if (k === uuid || k === id || people[k].id === id) delete people[k]; save(); }
// For trying the first time out beside the stand-ins (dev-orgs.js).
export function startOver(account, chose = null) { if (config.standin) { all()[account.uuid] = { ...of(account), id: account.id, chose, at: now() }; save(); } }
export const choseOf = (account) => of(account)?.chose || null;
// Once, as Beetle starts: everybody who is here already is written down.
export const begin = () => { all(); };
