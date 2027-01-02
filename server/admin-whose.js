// Whose Home it is. The admin panel looks after Homes, and a Home belongs to somebody: a person ("c:ana"), a work account
// ("c:ana.tos"), or an organization ("o:tos"). This file is the one place in the panel that tells them apart, puts a name
// to an id, and finds them; everything else there takes an id from here and asks nothing more about it.
//
// A name is known from the sign-ins there are now, and from what was written down when they were last here
// (admin-watch.js keeps that).
import * as auth from './auth.js';
import * as records from './records.js';
import * as silicons from './silicons.js';
import { line } from './admin-safe.js';

export const ID = /^(c|o):[\w.-]{1,78}$/;
export const kindOf = (id) => (String(id).startsWith('o:') ? 'organization' : 'person');

let book = () => ({});                     // id -> { uuid, name, here } (admin-watch.js)
export const bookIs = (fn) => { book = fn; };

// Everybody Beetle has something of: a Home, a silicon, a sign-in. id -> { id, uuid, name, kind, home, silicons, signIns }
export function everyone() {
  const all = new Map();
  const at = (id) => {
    if (!ID.test(String(id))) return null;
    if (!all.has(id)) all.set(id, { id, kind: kindOf(id), uuid: null, name: '', home: null, silicons: [], signIns: [] });
    return all.get(id);
  };
  for (const h of records.homes()) { const p = at(h.carbon); if (p) p.home = h; }
  for (const s of silicons.all()) { const p = at(s.owner); if (p) { p.silicons.push(s); p.uuid ||= s.ownerUuid || null; } }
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
    p.name = line(p.name || k?.name || p.home?.org?.name || p.id.replace(/^\w:/, ''), 80);
    p.here = k?.here || null;
  }
  return all;
}
export const one = (id) => everyone().get(id) || null;

// Whose a uuid is: PostHog knows nothing else of an account. From what was written down when they were here, so also of a
// guest, who has no Home. (server/measure-people.js is to keep that for everybody: then this asks there.)
export function named(uuid) {
  for (const [id, k] of Object.entries(book())) if (k.uuid && k.uuid === uuid) return { id, name: line(k.name || id.slice(2), 80) };
  return null;
}
// The same for an organization: { id: 'o:tos', name, members }, members being how many belong to it. Beetle has no
// organizations of its own yet; who adds them fills this in.
export const organization = () => null;

// What somebody typed, in the order it is most likely meant: an id or uuid, then names that begin with it, then the rest.
export function found(p, q) {
  const text = String(q || '').trim().toLowerCase();
  if (!text) return 1;
  const id = p.id.toLowerCase();
  const bare = id.slice(2);
  const name = p.name.toLowerCase();
  if (text === id || text === bare || text === String(p.uuid || '').toLowerCase()) return 5;
  if (name.startsWith(text) || bare.startsWith(text)) return 4;
  if (name.split(/\s+/).some((w) => w.startsWith(text))) return 3;
  if (name.includes(text) || bare.includes(text)) return 2;
  if (text.length > 5 && String(p.uuid || '').toLowerCase().startsWith(text)) return 2;
  // By one of their silicons: "si:pebble" is often all somebody writes.
  if (p.silicons.some((s) => s.id.toLowerCase() === text || s.handle === text || s.handle.startsWith(text) || String(s.displayName || '').toLowerCase().startsWith(text))) return 1;
  return 0;
}
