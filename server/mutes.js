// Muted chats. Silicon DM has no mute, so Beetle keeps it: per carbon, per item of their list of
// chats (rail.js), by the item's key: "s:<handle>" for a silicon here, "c:<conversation id>" for
// any other chat. A muted chat is silent everywhere: its messages are not pushed to the carbon's
// phones (phone.js), a silicon's work in it is not followed on a lock screen (live.js), and the
// pages and apps, told by `muted: true` on its item, show no notification, play no sound and leave
// it out of what they count as unread. Its messages still arrive, and are marked delivered and read,
// as in any chat. Calls still ring.
//
//   data/mutes/<carbon id>.json   { version: 1, keys: { "<key>": "<when it was muted>" } }
import path from 'node:path';
import { config } from './config.js';
import { safe } from './records.js';
import { now, readJson, writeJson } from './util.js';

const dir = path.join(config.dataDir, 'mutes');
const fileOf = (carbon) => path.join(dir, `${safe(carbon)}.json`);
const KEY = /^(s|c):.{1,400}$/s;
const MOST = 5000;

const files = new Map();                  // carbon id -> { "<key>": at }
function stored(carbon) {
  if (!files.has(carbon)) {
    const d = readJson(fileOf(carbon), null);
    const keys = d?.keys && typeof d.keys === 'object' && !Array.isArray(d.keys) ? d.keys : {};
    files.set(carbon, new Map(Object.entries(keys).filter(([k]) => KEY.test(k))));
  }
  return files.get(carbon);
}
function store(carbon, keys) {
  while (keys.size > MOST) keys.delete(keys.keys().next().value);
  writeJson(fileOf(carbon), { version: 1, keys: Object.fromEntries(keys) });
}

// Whether the carbon muted the item of their list with this key.
export const muted = (carbon, key) => !!carbon && typeof key === 'string' && stored(carbon).has(key);

// Mutes it, or lets it be heard again. True when that changed anything.
export function set(carbon, key, on) {
  if (!KEY.test(String(key || ''))) return false;
  const keys = stored(carbon);
  if (keys.has(key) === !!on) return false;
  if (on) keys.set(key, now()); else keys.delete(key);
  store(carbon, keys);
  return true;
}

// A chat whose key changed (a direct chat's address is made of the two ids in it) stays muted.
export function move(carbon, from, to) {
  const keys = stored(carbon);
  if (!keys.has(from) || from === to) return;
  const at = keys.get(from);
  keys.delete(from);
  keys.set(to, at);
  store(carbon, keys);
}

// Nothing of theirs stays in memory: read from the file the next time.
export const forgetAccount = (carbon) => files.delete(carbon);

// Every key the carbon muted.
export const all = (carbon) => [...stored(carbon).keys()];

// Tests: as if Beetle had just started, so the next read is from the file.
export function forgetForTests() { files.clear(); }
