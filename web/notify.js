// Notifications from the browser, for a carbon who turned them on here: a new message, or a call
// coming in, while Beetle is open in a tab they are not looking at. Kept per browser, as the
// browser's own permission is. A closed Beetle says nothing: the phone app is for that.
import * as prefs from './prefs.js';
import { account } from './whose.js';
import * as measure from './measure.js';

const KEY = 'beetle.notify';
const mine = new Map();                     // what this page is showing: "c:alex s:pebble" (the account, and the key) -> Notification

// Android's browsers only take notifications from a service worker, and there is an app for it.
export const supported = () => 'Notification' in window && !/Android/i.test(navigator.userAgent);
export const isOn = () => supported() && Notification.permission === 'granted' && localStorage.getItem(KEY) === '1';

// 'on', or why not: 'blocked' (the browser was told no, and won't ask again) or 'dismissed'.
export async function turnOn() {
  if (!supported()) return 'blocked';
  let p = Notification.permission;
  if (p === 'default') { try { p = await Notification.requestPermission(); } catch { p = 'default'; } }
  if (p !== 'granted') return p === 'denied' ? 'blocked' : 'dismissed';
  localStorage.setItem(KEY, '1');
  return 'on';
}
export function turnOff() {
  localStorage.removeItem(KEY);
  clearAll();
}

// How this page notifies, as Beetle says for each account (`attention` in the feed): aloud, quiet (without sound), or
// not at all: another place is where they are, or an app of Beetle's on a computer shows it already, or the account is muted.
const USUAL = { how: 'aloud', rings: true };   // `rings`: whether a call sounds here
const hows = new Map();                     // account -> that
const as = (of) => hows.get(of) || USUAL;
export const setHow = (v, of = account()) => { hows.set(of, { how: ['aloud', 'quiet', 'not'].includes(v?.how) ? v.how : 'aloud', rings: v?.rings !== false }); };
export const mayRing = (of = account()) => as(of).rings && prefs.ofAccount(of).rings;
// Which account something is for is said while there is more than one in this browser: "Pebble · Acme". Told by app.js.
let placeOf = () => '';
export const places = (fn) => { placeOf = fn; };

// Several at once make one sound.
let sounded = 0;
function first() {
  if (Date.now() - sounded < 3000) return false;
  sounded = Date.now();
  return true;
}
// Beetle is in front of them, on another chat: two soft notes, as nothing else tells them. (Their phones wait.)
function ping(mind) {
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx || !mind.sound || navigator.userActivation?.hasBeenActive === false || !first()) return;
  const ctx = new Ctx();
  for (const [f, at] of [[783.99, 0], [1046.5, 0.09]]) {
    const o = ctx.createOscillator(); const g = ctx.createGain(); const t = ctx.currentTime + 0.01 + at;
    o.type = 'sine'; o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.035, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
    o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + 0.4);
  }
  setTimeout(() => ctx.close().catch(() => {}), 900);
}

const away = () => document.hidden || !document.hasFocus();

// `key` says what it is about: a later one about the same thing takes its place. `id` tells one
// from the next, and is the same in every tab of this browser, so two open tabs show one. `of`: the account it is for.
export function show(key, { id = '', title, body = '', icon = null, sticky = false, call = false, kind = call ? 'call' : 'other', of = account(), onOpen } = {}) {
  const { how } = as(of);
  const mind = prefs.ofAccount(of);
  const message = !call && !sticky;         // what only tells; a call, and a silicon that waits for an answer, come through at any hour
  if (message && prefs.stillNow(mind)) return;
  if (!away()) { if (message && how === 'aloud') ping(mind); return; }
  if (!isOn()) return;
  if (call ? !mayRing(of) : how === 'not') return;
  if (message && !mind.words) body = 'New message';
  clear(key, of);
  const place = placeOf(of);
  const at = `${of} ${key}`;
  let n;
  try {
    n = new Notification(place ? `${title} · ${place}` : title, { body, tag: `beetle:${at}:${id}`, icon: icon || '/beetle-192.png', requireInteraction: sticky, silent: call ? false : how !== 'aloud' || !mind.sound || !first() });    // said either way: Safari takes no word for quiet
  } catch { return; }
  mine.set(at, n);
  const count = of === account();                   // for another account it is not theirs to be counted
  if (count) measure.notification(kind, 'shown');
  n.onclick = () => { if (count) measure.notification(kind, 'opened'); window.focus(); drop(at); onOpen?.(); };
  n.onclose = () => { if (mine.get(at) === n) mine.delete(at); };
}
function drop(at) {
  const n = mine.get(at);
  if (!n) return;
  mine.delete(at);
  n.close();
}
export const clear = (key, of = account()) => drop(`${of} ${key}`);
// All of them, or an account's: those about its chats alone with `chats` (they were read on another device).
export function clearAll(of = null, { chats = false } = {}) {
  for (const at of [...mine.keys()]) if ((!of || at.startsWith(`${of} `)) && (!chats || /^\S+ [cs]:/.test(at))) drop(at);
}

// Back on the page: what it said is on screen now.
const back = () => { if (!away()) clearAll(); };
window.addEventListener('focus', back);
document.addEventListener('visibilitychange', back);
