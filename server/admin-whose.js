// Whose Home it is. The admin panel looks after Homes, and a Home belongs to somebody: a person ("c:ana"), or an
// organization ("org:acme", and "org:acme/<room>" for one it keeps apart). This file is the one place in the panel that
// tells them apart, puts a name to an id, and finds them; everything else there takes an id from here and asks nothing more
// about it.
//
// Somebody with a work account ("c:alex.acme") has no Home of their own: their silicons are in their organization's.
//
// A name is known from the sign-ins there are now, and from what was written down when they were last here
// (admin-watch.js keeps that); an organization's from what its people see of it (orgs.js).
import * as auth from './auth.js';
import * as records from './records.js';
import * as silicons from './silicons.js';
import { line } from './admin-safe.js';

// Organizations (orgs.js) and the analytics (measure-people.js) are made beside this panel. Until they are here it does
// without what only they know; then these become two plain imports.
const later = (file) => import(file).catch((e) => { if (e.code !== 'ERR_MODULE_NOT_FOUND') throw e; return null; });
const [orgs, counted] = await Promise.all([later('./orgs.js'), later('./measure-people.js')]);

export const ID = /^(c:[\w.-]{1,78}|org:[a-z0-9_-]{3,30}(\/[a-z0-9]{1,16})?)$/;
export const kindOf = (id) => (String(id).startsWith('org:') ? 'organization' : 'person');
const bare = (id) => String(id).replace(/^(c|org):/, '');
// The organization whose work account this is: "org:acme" for c:alex.acme, null for c:alex.
const worksIn = (id) => { const m = /^c:[^.]+\.([a-z0-9_-]{3,30})$/i.exec(id); return m && `org:${m[1].toLowerCase()}`; };
const lookOf = (id) => orgs?.look(bare(id).split('/')[0]) || null;
function orgName(id) {
  const name = lookOf(id)?.name;
  const room = bare(id).split('/')[1];
  return name && room ? `${name}, ${room}` : name;
}
// How many belong to an organization, when somebody who sees them all was here; else null.
const membersOf = (id) => { const l = lookOf(id); return l?.full_at ? Object.values(l.people).filter((m) => m.kind !== 'silicon').length : null; };
// What somebody is in their organization, as far as it is known.
export const roleOf = (p) => { const m = p.works && lookOf(p.works)?.people?.[p.uuid]; return !m ? null : m.owner ? 'owner' : m.admin ? 'admin' : 'member'; };
// The Home a silicon runs in (records.js).
const homeKey = (spec) => records.homeKey?.(spec) ?? spec.owner;

let book = () => ({});                     // id -> { uuid, name, here } (admin-watch.js)
export const bookIs = (fn) => { book = fn; };

// Everybody Beetle has something of: a Home, a silicon, a sign-in. id -> { id, uuid, name, kind, home, silicons, signIns },
// with `works` (the organization whose Home they use) for a work account, and `people` and `members` for an organization.
export function everyone() {
  const all = new Map();
  const at = (id) => {
    if (!ID.test(String(id))) return null;
    if (!all.has(id)) all.set(id, { id, kind: kindOf(id), uuid: null, name: '', home: null, silicons: [], signIns: [], works: null, people: [] });
    return all.get(id);
  };
  for (const h of records.homes()) { const p = at(h.carbon); if (p) p.home = h; }
  for (const s of silicons.all()) { const p = at(homeKey(s)); if (p) { p.silicons.push(s); p.uuid ||= s.ownerUuid || null; } }
  for (const s of auth.signIns()) {
    const p = at(s.account.id);
    if (!p) continue;
    p.signIns.push(s);
    p.uuid = s.account.uuid || p.uuid;
    if (s.account.display_name) p.name = s.account.display_name;
  }
  const known = book();
  for (const p of all.values()) {
    const k = known[p.id];
    p.uuid ||= k?.uuid || null;
    p.name = line(p.name || (p.kind === 'organization' && orgName(p.id)) || k?.name || bare(p.id), 80);
    p.here = k?.here || null;
    if (p.kind === 'organization') p.members = membersOf(p.id);
    const org = worksIn(p.id);
    if (all.has(org)) { p.works = org; all.get(org).people.push(p); }
  }
  return all;
}
export const one = (id) => everyone().get(id) || null;

// Whose a uuid is: PostHog knows nothing else of an account. The analytics keep that for everybody they count, guests too;
// else it is in what was written down when they were here.
export function named(uuid) {
  const known = book();
  const id = counted?.idOf(uuid) || Object.keys(known).find((x) => uuid && known[x].uuid === uuid);
  return id ? { id, name: line(known[id]?.name || bare(id), 80) } : null;
}
// The same for an organization: whoever of it is counted says which it is.
export function organization(uuid) {
  const id = worksIn(counted?.all().find((p) => uuid && p.org === uuid && worksIn(p.id))?.id || '');
  return id ? { id, name: line(orgName(id) || book()[id]?.name || bare(id), 80), members: membersOf(id) } : null;
}

// What somebody typed, in the order it is most likely meant: an id or uuid, then names that begin with it, then the rest.
export function found(p, q) {
  const text = String(q || '').trim().toLowerCase();
  if (!text) return 1;
  const id = p.id.toLowerCase();
  const short = bare(id);
  const name = p.name.toLowerCase();
  if (text === id || text === short || text === String(p.uuid || '').toLowerCase()) return 5;
  if (name.startsWith(text) || short.startsWith(text)) return 4;
  if (name.split(/\s+/).some((w) => w.startsWith(text))) return 3;
  if (name.includes(text) || short.includes(text)) return 2;
  if (text.length > 5 && String(p.uuid || '').toLowerCase().startsWith(text)) return 2;
  // By one of their silicons: "si:pebble" is often all somebody writes.
  if (p.silicons.some((s) => s.id.toLowerCase() === text || s.handle === text || s.handle.startsWith(text) || String(s.displayName || '').toLowerCase().startsWith(text))) return 1;
  return 0;
}
