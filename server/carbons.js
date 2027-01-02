// Who uses this Beetle: the carbons who have a Home here, who are signed in here now, or whose phone
// has Beetle's app. A chat from one of them is listed without being added (rail.js, requests).
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import * as auth from './auth.js';
import * as records from './records.js';

const TTL = 30000;
let known = { at: 0, ids: new Set() };

function read() {
  const ids = new Set();
  for (const h of records.homes()) if (/^c:/.test(String(h.carbon || ''))) ids.add(h.carbon);      // an organization's Home is nobody's alone
  for (const id of auth.carbonsSignedIn()) ids.add(id);
  // A phone's record is named after its carbon (records.safe): c_<handle> is c:<handle>.
  try {
    for (const f of fs.readdirSync(path.join(config.dataDir, 'records', 'phones'))) {
      const m = /^c_([\w.-]{1,78})\.json$/.exec(f);
      if (m) ids.add(`c:${m[1]}`);
    }
  } catch { /* no phone has the app yet */ }
  return ids;
}

// Whether the account `id` is a person who uses this Beetle. Read again every half minute.
export function uses(id) {
  if (!/^c:/.test(String(id || ''))) return false;
  if (Date.now() - known.at > TTL) known = { at: Date.now(), ids: read() };
  return known.ids.has(id);
}

// All of them.
export const all = () => [...read()];

// What is known is read again at the next ask (a test, or someone who just signed in).
export function refresh() { known = { at: 0, ids: new Set() }; }
