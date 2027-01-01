// Which group a call was placed in, so that those of it who aren't on the call see that one is going on there, and
// can join it (ringing.js). Ring knows people and calls, not groups. Kept over a restart, for a day.
import path from 'node:path';
import { config } from './config.js';
import { readJson, writeJson } from './util.js';

const DAY = 86400000;
const file = () => path.join(config.dataDir, 'group-calls.json');
let calls = null;                          // ringid -> { cid, ids, at }
const all = () => (calls ||= new Map(Object.entries(readJson(file(), {}) || {})));

// `ids`: who was in the group as it was called. Nobody else is ever told which group it is.
export function placed(ringid, cid, ids) {
  if (!ringid || !cid) return;
  all().set(ringid, { cid, ids, at: Date.now() });
  for (const [k, c] of calls) if (Date.now() - c.at > DAY) calls.delete(k);
  writeJson(file(), Object.fromEntries(calls));
}
export function groupOf(ringid, carbon) {
  const c = all().get(ringid);
  return c?.ids.includes(carbon) ? c.cid : null;
}
