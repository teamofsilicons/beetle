// Where a carbon is, and which of their devices makes the noise.
//
// Every Beetle app and page says when the carbon is using it (POST /api/feed/:tab/here, feed.js): a
// computer's app from the whole computer (its last input, and that it isn't locked), a page or a
// phone's app from itself. The one used last is the place that speaks. The rest are told to be quiet
// (`attention` in the feed), and the phones hear nothing until the carbon leaves (phone.js), which
// also keeps macOS and Windows from showing the phone's copy beside their own.
//
// Without input for two minutes nobody may be there, or someone who watches or reads: the place still
// speaks, and what stays unread is told to the phones half a minute later (phone.js). After ten minutes,
// or a locked screen, nobody is there, and the phones speak at once.
import path from 'node:path';
import { config } from './config.js';
import { safe } from './records.js';
import { readJson, writeJson } from './util.js';

export const FRESH = 75000;                // said every half minute; one that stops saying so is gone after this
export const LEAVING = 10000;              // a page that reloads or loses its connection hasn't left yet
const BESIDE = 45000;                      // two of them used within this are one person at one desk
export const SURE = 120000;                // input this recent: they are there
export const SEEN = 45000;                 // and this recent: they see what comes in the chat on screen
const NEAR = 600000;                       // and this recent, with Beetle in front of them or on an unlocked computer: they may be

const KINDS = [['macos', /^BeetleMac\//], ['windows', /^BeetleWindows\//], ['ios', /^BeetleiOS\//], ['android', /^BeetleAndroid\//]];
export const kindOf = (agent = '') => (KINDS.find(([, re]) => re.test(agent)) || ['web'])[0];
export const isComputer = (kind) => kind === 'macos' || kind === 'windows';
export const isHandheld = (kind) => kind === 'ios' || kind === 'android';

// What an app or page says of itself. `idle`: seconds since the last input. `speaks`: it can show them
// a notification. `front`: Beetle is what they look at. `items`: it shows what silicons send a phone. `rings`: false
// when they turned ringing off there.
export function say(stream, { here = false, idle, speaks = true, front = false, items = false, rings = true } = {}, at = Date.now()) {
  const quietFor = Math.max(0, Number(idle) || 0) * 1000;
  const on = here === true && quietFor <= (isComputer(stream.kind) || front === true ? NEAR : SURE);
  const had = stream.mind;
  stream.mind = { on, said: at, used: on || Number.isFinite(idle) ? at - quietFor : had?.used || 0, speaks: speaks !== false, front: front === true, items: items === true, rings: rings !== false };
  return on;
}
// Whether they are using it now. One that never said anything (an older app) is not known to be.
export const isHere = (stream, at = Date.now()) => !stream.sink && !stream.closed && !!stream.mind?.on && at - stream.mind.said < FRESH;
// Whether they surely are, by their last input (as last heard: a beat ago at most).
export const isSure = (stream, at = Date.now()) => at - stream.mind.used < SURE + 30000;
// Whether what it has on screen is seen: an answer that lands at a desk they just left stays unread, until
// someone touches it. A phone with its screen on is in their hand. An older app doesn't say who is there, and is
// believed; one that `says` so when it opens its feed is not, until it has.
export const sees = (stream, at = Date.now()) => (!stream.mind && !stream.says) || (isHere(stream, at) && (isHandheld(stream.kind) ? isSure(stream, at) : at - stream.mind.used < SEEN));

// Whether anybody may be watching the chat it has on screen: longer than it is `seen`, as who waits for an answer
// touches nothing. `looked`: when they last opened a chat there, which it doesn't say as input.
export const isWatched = (stream, at = Date.now()) => (!stream.mind && !stream.says) || at - (stream.looked || 0) < SURE + 30000 || (isHere(stream, at) && isSure(stream, at));

// The place that speaks, among a carbon's open streams and `left`, the ones that went a moment ago
// (`word`: having said so, not by a dropped connection). null when there is none.
const system = (agent = '') => (/Windows/.test(agent) ? 'windows' : /Macintosh/.test(agent) ? 'macos' : null);
export function place(streams, left = [], at = Date.now()) {
  const gone = left.filter((s) => at - s.gone < LEAVING && s.mind.speaks);
  let all = [...[...streams].filter((s) => isHere(s, at) && s.mind.speaks), ...gone.filter((s) => !s.word)];
  if (!all.length) all = gone;
  if (!all.length) return null;
  const used = (s) => s.mind.used + (s.mind.front ? 1 : 0);
  const first = (list) => list.reduce((a, b) => (used(b) > used(a) ? b : a));
  const last = first(all);
  if (last.kind !== 'web') return last;
  // A page and an app for its system, used side by side, are on one computer: the app speaks for it. Of two pages, the one in front does.
  const beside = all.filter((s) => last.mind.used - s.mind.used < BESIDE);
  const apps = beside.filter((s) => s.kind === system(last.agent));
  if (apps.length) return first(apps);
  const front = beside.filter((s) => s.mind.front);
  return front.length ? first(front) : last;
}

// Whether an app of Beetle's on a computer is open and shows notifications (or lost its connection just now).
export const hasApp = (streams, left = []) => [...streams].some((s) => isComputer(s.kind) && s.ready && !s.closed && s.mind?.speaks) || left.some((s) => isComputer(s.kind) && !s.word && s.mind.speaks);
// How one of them should notify: aloud, quiet (shown without sound), or not at all. `where`: the place
// that speaks; `app`: hasApp; `phones`: whether a phone hears of everything when nobody is anywhere.
export function howFor(stream, { where, app, phones }) {
  if (where && where.tab === stream.tab) return 'aloud';
  // On a computer with Beetle's app, that app shows them: a page would only be a second one. So would a second
  // tab of the browser they use. (With nobody anywhere and no phone, every one speaks: it may be the one they hear.)
  if (stream.kind === 'web' && ((app && (where || phones)) || (where?.kind === 'web' && where.install === stream.install))) return 'not';
  return where || phones ? 'quiet' : 'aloud';
}

// Whether it rings when they are called. Every app and every page does, wherever they are and whatever else rings:
// nobody has to turn it on. One computer alone rings once: a page is quiet beside an app of Beetle's on the same
// computer that rings, and beside a tab of the same browser that they use. `beside`: what is known of who shares a computer.
export function ringsFor(stream, streams = [], { beside = new Map(), left = [], at = Date.now() } = {}) {
  if (stream.kind !== 'web') return true;
  const others = [...streams].filter((s) => s.tab !== stream.tab && !s.sink && !s.closed && s.mind?.rings !== false);
  if (others.some((s) => isComputer(s.kind) && s.install === beside.get(stream.install))) return false;
  const tab = (s) => s.kind === 'web' && s.install === stream.install;
  const where = place([stream, ...others.filter(tab)], left.filter((s) => tab(s) && s.tab !== stream.tab), at);
  return !where || where.tab === stream.tab;
}

// Which browser is on the same computer as an app of Beetle's (`beside`: its install -> the app's). An app says when
// its computer was last touched, in any program: a page touched at that moment is on it, and one touched while that
// computer lay still is on another. Until it is known they count as two: a call heard twice is better than one missed.
export function learnBeside(streams, beside, at = Date.now()) {
  const all = [...streams].filter((s) => !s.sink && !s.closed && s.mind?.used);
  for (const page of all.filter((s) => s.kind === 'web' && isHere(s, at))) {
    const apart = (app) => Math.abs(app.mind.used - page.mind.used);
    const apps = all.filter((s) => isComputer(s.kind) && s.kind === system(page.agent)).sort((a, b) => apart(a) - apart(b));
    if (apps.length && apart(apps[0]) < BESIDE) { beside.set(page.install, apps[0].install); continue; }
    const had = apps.find((s) => s.install === beside.get(page.install));
    if (had && had.mind.said >= page.mind.used && had.mind.used < page.mind.used) beside.delete(page.install);
  }
}

// ---------- what waits for the carbon to leave a computer ----------
//
//   data/attention/<carbon id>.json   { version: 1, seeded, waits: { "<key>": { data, at, last, spoke?, quietly?, has?, but?, again?, tries? } },
//     last: { "<chat's key>": <time of the newest message handled> }, told: [ "<key>" ] }
//
// On disk, so a restart loses none of it: also what is on its way to Google or Apple when Beetle ends
// (`sending`, kept there among what waits). `seeded`: `last` covers every chat of the list. `told`: what a phone was notified of and wasn't told is read.
const dir = path.join(config.dataDir, 'attention');
const MOST = 2000;
const kept = new Map();
let complained = 0;
export function keptFor(carbon) {
  if (!kept.has(carbon)) {
    const d = readJson(path.join(dir, `${safe(carbon)}.json`), null);
    const map = (v) => new Map(Object.entries(v && typeof v === 'object' && !Array.isArray(v) ? v : {}));
    kept.set(carbon, { seeded: d?.seeded === true, waits: map(d?.waits), last: map(d?.last), told: new Set(Array.isArray(d?.told) ? d.told : []), sending: new Map() });
  }
  return kept.get(carbon);
}
export const forgetAccount = (carbon) => kept.delete(carbon);             // it left Beetle
export function save(carbon) {
  const k = keptFor(carbon);
  while (k.last.size > MOST) k.last.delete(k.last.keys().next().value);
  while (k.told.size > MOST) k.told.delete(k.told.keys().next().value);
  // A full disk stops nothing: it is all still in memory.
  try { writeJson(path.join(dir, `${safe(carbon)}.json`), { version: 1, seeded: k.seeded, waits: Object.fromEntries([...k.sending, ...k.waits]), last: Object.fromEntries(k.last), told: [...k.told] }); } catch (e) {
    if (Date.now() - complained > 60000) { complained = Date.now(); console.error('[beetle] What waits for the phones could not be kept on disk:', e.message); }
  }
}
