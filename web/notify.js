// Notifications from the browser, for a carbon who turned them on here: a new message, or a call
// coming in, while Beetle is open in a tab they are not looking at. Kept per browser, as the
// browser's own permission is. A closed Beetle says nothing: the phone app is for that.
const KEY = 'beetle.notify';
const mine = new Map();                     // what this page is showing: key -> Notification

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
  for (const key of [...mine.keys()]) clear(key);
}

const away = () => document.hidden || !document.hasFocus();

// `key` says what it is about: a later one about the same thing takes its place. `id` tells one
// from the next, and is the same in every tab of this browser, so two open tabs show one.
export function show(key, { id = '', title, body = '', icon = null, sticky = false, onOpen } = {}) {
  if (!isOn() || !away()) return;
  clear(key);
  let n;
  try {
    n = new Notification(title, { body, tag: `beetle:${key}:${id}`, icon: icon || '/beetle-192.png', requireInteraction: sticky });
  } catch { return; }
  mine.set(key, n);
  n.onclick = () => { window.focus(); clear(key); onOpen?.(); };
  n.onclose = () => { if (mine.get(key) === n) mine.delete(key); };
}
export function clear(key) {
  const n = mine.get(key);
  if (!n) return;
  mine.delete(key);
  n.close();
}

// Back on the page: what it said is on screen now.
const back = () => { if (!away()) for (const key of [...mine.keys()]) clear(key); };
window.addEventListener('focus', back);
document.addEventListener('visibilitychange', back);
