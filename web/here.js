// Whether the carbon is at this computer, said to Beetle every half minute while they are and this
// browser shows them Beetle's notifications: their phone then stays quiet about a message, which
// reaches it only if it is still unread when they leave (server/feed.js, here).
//
// "At this computer" is the computer's own word where the browser gives it (Chrome's idle
// detection, once allowed: it holds with Beetle in a background tab). Elsewhere it is this page
// used in the last two minutes.
import * as notify from './notify.js';

const KEY = 'beetle.quiet';                 // '0': the phone is told of everything, as before
const EVERY = 30000;
const RECENT = 120000;
let say = null;                             // (here) => tells Beetle
let told = false;
let lastInput = Date.now();
let system = null;                          // null: not known; else { user: 'active' | 'idle', screen: 'unlocked' | 'locked' }
let detector = null;

export const isOn = () => localStorage.getItem(KEY) !== '0';
export const canAskSystem = () => 'IdleDetector' in window;

const here = () => {
  if (!notify.isOn() || !isOn()) return false;
  if (system) return system.user === 'active' && system.screen !== 'locked';
  return Date.now() - lastInput < RECENT;       // a page left in front of an empty chair is not them
};

function tick() {
  const now = here();
  if (!now && !told) return;
  told = now;
  say?.(now);
}

async function watchSystem() {
  if (detector || !canAskSystem()) return !!detector;
  try {
    if ((await navigator.permissions.query({ name: 'idle-detection' })).state !== 'granted') return false;
    const d = new window.IdleDetector();
    d.addEventListener('change', () => { system = { user: d.userState, screen: d.screenState }; tick(); });
    await d.start({ threshold: RECENT });
    detector = d;
    system = { user: d.userState || 'active', screen: d.screenState || 'unlocked' };
    return true;
  } catch { return false; }
}
// Whether the computer itself says when they are at it. 'ask': it would, once allowed.
export async function systemState() {
  if (!canAskSystem()) return 'none';
  if (detector) return 'on';
  try { return (await navigator.permissions.query({ name: 'idle-detection' })).state === 'granted' ? 'on' : 'ask'; } catch { return 'none'; }
}
// From a click: asks the browser to say when they are at the computer.
export async function askSystem() {
  if (!canAskSystem()) return false;
  try { if ((await window.IdleDetector.requestPermission()) !== 'granted') return false; } catch { return false; }
  const ok = await watchSystem();
  tick();
  return ok;
}

// The feed opened anew: its page is said again.
export const again = () => { told = false; tick(); };

export function set(on) {
  if (on) localStorage.removeItem(KEY); else localStorage.setItem(KEY, '0');
  tick();
}

// `tell(here)` posts it to Beetle; called on every change and, while they are here, every half minute.
export function start(tell) {
  say = tell;
  const used = () => { const was = Date.now() - lastInput; lastInput = Date.now(); if (was > 5000 && !told) tick(); };
  for (const name of ['pointerdown', 'pointermove', 'keydown', 'wheel']) window.addEventListener(name, used, { passive: true, capture: true });
  window.addEventListener('focus', () => { lastInput = Date.now(); tick(); });
  window.addEventListener('blur', () => { lastInput = Date.now(); });
  document.addEventListener('visibilitychange', tick);
  window.addEventListener('pagehide', () => { if (told) { told = false; say?.(false); } });
  setInterval(tick, EVERY);
  watchSystem().then(tick);
}
