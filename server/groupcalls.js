// Which group a call was placed in, so that those of it who aren't on the call see that one is going on there and
// can join it (ringing.js), and find it in that group's chat afterwards (calllog.js). Ring knows people and calls,
// not groups. Kept for as long as the chat: data/group-calls/<group>.json, { cid, calls: { ringid: { ids, at } } }.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import { readJson, writeJson } from './util.js';

const dir = path.join(config.dataDir, 'group-calls');
const before = `${dir}.json`;              // where a Beetle from before kept a day of them: { ringid: { cid, ids, at } }
const MOST = 5000;                         // of one group: the oldest go first
const fileOf = (cid) => path.join(dir, `${crypto.createHash('sha256').update(cid).digest('hex').slice(0, 40)}.json`);
let calls = null;                          // ringid -> { cid, ids, at }
let groups = null;                         // cid -> Set of ringids, oldest first

function all() {
  if (calls) return calls;
  calls = new Map();
  groups = new Map();
  let names = [];
  try { names = fs.readdirSync(dir).filter((n) => n.endsWith('.json')); } catch { /* none yet */ }
  for (const name of names) {
    const d = readJson(path.join(dir, name), null);
    if (typeof d?.cid === 'string') for (const [ringid, c] of Object.entries(d.calls || {})) add(ringid, d.cid, c);
  }
  const old = Object.entries(readJson(before, {}) || {}).filter(([ringid, c]) => c?.cid && !calls.has(ringid));
  for (const [ringid, c] of old) add(ringid, c.cid, c);
  for (const cid of new Set(old.map(([, c]) => c.cid))) save(cid);
  fs.rmSync(before, { force: true });
  return calls;
}
function add(ringid, cid, { ids, at }) {
  if (!Array.isArray(ids)) return;
  calls.set(ringid, { cid, ids, at });
  if (!groups.has(cid)) groups.set(cid, new Set());
  groups.get(cid).add(ringid);
}
function save(cid) {
  const on = groups.get(cid);
  for (const ringid of on) { if (on.size <= MOST) break; on.delete(ringid); calls.delete(ringid); }
  writeJson(fileOf(cid), { cid, calls: Object.fromEntries([...on].map((ringid) => { const { ids, at } = calls.get(ringid); return [ringid, { ids, at }]; })) });
}

// `ids`: who was in the group as it was called. Nobody else is ever told which group it is.
export function placed(ringid, cid, ids) {
  if (!ringid || !cid) return;
  all();
  add(ringid, cid, { ids, at: Date.now() });
  save(cid);
}
export function groupOf(ringid, carbon) {
  const c = all().get(ringid);
  return c?.ids.includes(carbon) ? c.cid : null;
}
// The calls placed in a group while the carbon was in it, in a stretch of time (ms), oldest first.
export function placedIn(cid, carbon, from, to) {
  all();
  return [...groups.get(cid) || []].filter((id) => { const c = calls.get(id); return c.ids.includes(carbon) && c.at >= from && c.at < to; });
}
