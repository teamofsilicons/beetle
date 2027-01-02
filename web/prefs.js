// How a person likes Beetle in this browser: the size of the words in chats, whether Return sends, what
// makes a sound, and the hours it stays still. Kept here and nowhere else, as each app keeps its own, for each account
// apart. Settings (hub.js) changes them; notify.js and the chats (tabhost.js) go by them.

const OLD = 'beetle.prefs';                  // the one name there was while a browser had one account
let KEY = OLD;
export const USUAL = {
  text: 15,                                  // px, of the words in a chat
  enter: true,                               // Return sends; off, it starts a new line and Cmd or Ctrl with it sends
  sound: true, words: true, rings: true,
  still: false, stillFrom: '22:00', stillTo: '07:00',
};
export const SIZES = [[13.5, 'Small'], [15, 'Usual'], [17, 'Large'], [19, 'Larger']];

// A value someone else's hands put there (another version of Beetle, the browser's own tools) is the usual one.
const fits = {
  text: (v) => SIZES.some(([px]) => px === v), stillFrom: (v) => minutes(v) != null, stillTo: (v) => minutes(v) != null,
};
export function read(raw) {
  let got = {};
  try { got = JSON.parse(raw || '{}') || {}; } catch { /* the usual ones */ }
  return Object.fromEntries(Object.entries(USUAL).map(([k, usual]) => [k, typeof got[k] === typeof usual && (fits[k]?.(got[k]) ?? true) ? got[k] : usual]));
}

let now = null;
const watchers = new Set();
const load = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
export const all = () => (now ||= read(load()));
export const get = (key) => all()[key];
export function set(change) {
  now = { ...all(), ...change };
  const kept = Object.fromEntries(Object.entries(now).filter(([k, v]) => v !== USUAL[k]));
  try { if (Object.keys(kept).length) localStorage.setItem(KEY, JSON.stringify(kept)); else localStorage.removeItem(KEY); } catch { /* private window: it holds while the page is open */ }
  tell();
}
// Whose they are from now on. What was chosen before there were several accounts is the person's own one's.
export function of(id, own = true) {
  const key = id ? `${OLD}:${id}` : OLD;
  if (key === KEY) return;
  KEY = key;
  try {
    if (own && localStorage.getItem(KEY) === null && localStorage.getItem(OLD)) { localStorage.setItem(KEY, localStorage.getItem(OLD)); localStorage.removeItem(OLD); }
  } catch { /* private window */ }
  now = read(load());
  tell();
}
const tell = () => { for (const fn of [...watchers]) { try { fn(now); } catch (e) { console.error(e); } } };
export const onChange = (fn) => { watchers.add(fn); return () => watchers.delete(fn); };
// What another account that is signed in here has chosen in this browser.
export function ofAccount(id) { if (`${OLD}:${id}` === KEY) return all(); try { return read(localStorage.getItem(`${OLD}:${id}`)); } catch { return read(''); } }
// Changed in another tab of this browser: this one follows.
globalThis.addEventListener?.('storage', (e) => { if (e.key === KEY) { now = read(e.newValue); tell(); } });

// ---------- the hours it stays still ----------

// "22:30" as minutes of the day, or null.
export function minutes(hhmm) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || ''));
  const n = m ? Number(m[1]) * 60 + Number(m[2]) : NaN;
  return m && Number(m[1]) < 24 && Number(m[2]) < 60 ? n : null;
}
// Whether a time of the day is between two others. From 22:00 to 07:00 goes over midnight; the same twice is the whole day.
export function within(from, to, at) {
  const [a, b] = [minutes(from), minutes(to)];
  if (a == null || b == null) return false;
  if (a === b) return true;
  return a < b ? at >= a && at < b : at >= a || at < b;
}
export const stillNow = (p = all(), d = new Date()) => p.still && within(p.stillFrom, p.stillTo, d.getHours() * 60 + d.getMinutes());

// What a chat's own page needs to know (tab/tab.js).
export const chatLook = (p = all()) => ({ text: p.text, enter: p.enter });
