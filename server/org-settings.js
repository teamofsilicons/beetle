// What an organization decides for itself in Beetle, and nowhere else: who its silicons are for, who may see and change its
// Home, who may bring guests in. Who is in it, their role and their teams are Silicon Organizations' (orgs.js).
//
//   data/orgs/<org_id>.json   { v, org_id, use, guests, rights, at, by }, written once something differs from how it starts
//
//   use       who its silicons are for unless one says otherwise: 'everyone' or 'chosen' (only whom a silicon names)
//   guests    who may let guests in to a silicon: 'admins', 'managers' (whoever manages that silicon) or 'everyone' (who may use it)
//   rights    { home, usage, configure, make }: each { teams: [id], people: [uuid] }, and `make` also `by`: whose sign-in makes
//             their silicons, by team or person: { "<id>": { uuid, id, name } }
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import { ORG_ID } from './orgs.js';
import { bad, now, readJson, writeJson } from './util.js';

export const RIGHTS = ['home', 'usage', 'configure', 'make'];
const file = (org) => path.join(config.dataDir, 'orgs', `${org}.json`);
const seen = new Map();                    // org -> { at (mtime), value }
const ids = (v) => (Array.isArray(v) ? [...new Set(v.filter((x) => typeof x === 'string' && x && x.length <= 80))].slice(0, 2000) : []);
const list = (v) => ({ teams: ids(v?.teams), people: ids(v?.people) });

export function get(org) {
  if (!ORG_ID.test(String(org))) throw bad('That is not an organization.');
  let at = 0;
  try { at = fs.statSync(file(org)).mtimeMs; } catch { /* as it starts */ }
  const had = seen.get(org);
  if (had && had.at === at) return had.value;
  const d = at ? readJson(file(org), {}) || {} : {};
  const value = {
    org_id: org,
    use: d.use === 'chosen' ? 'chosen' : 'everyone',
    guests: ['managers', 'everyone'].includes(d.guests) ? d.guests : 'admins',
    rights: Object.fromEntries(RIGHTS.map((r) => [r, { ...list(d.rights?.[r]), ...(r === 'make' ? { by: d.rights?.make?.by && typeof d.rights.make.by === 'object' ? d.rights.make.by : {} } : {}) }])),
  };
  seen.set(org, { at, value });
  return value;
}

// What is given changes; a right given takes the place of the one there. `who` gives it ({ uuid, id, name }).
export function change(org, patch, who) {
  const cur = structuredClone(get(org));
  if (patch.use !== undefined) {
    if (!['everyone', 'chosen'].includes(patch.use)) throw bad('New silicons are for everyone, or only for whom you choose.');
    cur.use = patch.use;
  }
  if (patch.guests !== undefined) {
    if (!['admins', 'managers', 'everyone'].includes(patch.guests)) throw bad('Say who may let guests in: admins, managers or everyone.');
    cur.guests = patch.guests;
  }
  if (patch.rights !== undefined) {
    if (!patch.rights || typeof patch.rights !== 'object' || Object.keys(patch.rights).some((r) => !RIGHTS.includes(r))) throw bad('That is not a right Beetle knows.');
    for (const [r, v] of Object.entries(patch.rights)) {
      const next = list(v);
      if (r === 'make') {
        const by = {};
        for (const k of [...next.teams, ...next.people]) by[k] = cur.rights.make.by[k] || { uuid: who.uuid, id: who.id, name: who.name || who.id };
        next.by = by;
      }
      cur.rights[r] = next;
    }
  }
  return put(org, cur, who);
}
function put(org, value, who) {
  writeJson(file(org), { v: 1, ...value, at: now(), by: who ? { uuid: who.uuid, id: who.id } : null });
  seen.delete(org);
  return get(org);
}
// Somebody of whom nothing may stay, in any organization (org-forget.js): not in the rights, nor as who gave one. Whoever has a right to
// make silicons from them goes on having it, and owners and admins are asked until one of them gives it again.
export function forgetPerson(uuid) {
  let files = [];
  try { files = fs.readdirSync(path.join(config.dataDir, 'orgs')).filter((f) => f.endsWith('.json')); } catch { return; }
  for (const f of files) {
    const org = f.slice(0, -5);
    if (!ORG_ID.test(org)) continue;
    forget(org, uuid);
    const cur = structuredClone(get(org));
    const given = Object.entries(cur.rights.make.by).filter(([, by]) => by?.uuid === uuid);
    for (const [k] of given) delete cur.rights.make.by[k];
    if (given.length || readJson(file(org), {})?.by?.uuid === uuid) put(org, cur, null);
  }
}
// A team or a person that is gone is nowhere in the rights any more.
export function forget(org, which) {
  const cur = structuredClone(get(org));
  let had = false;
  for (const r of Object.values(cur.rights)) {
    for (const k of ['teams', 'people']) if (r[k].includes(which)) { r[k] = r[k].filter((x) => x !== which); had = true; }
    if (r.by?.[which]) { delete r.by[which]; had = true; }
  }
  if (had) put(org, cur, null);
  return had;
}
