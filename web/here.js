// Whether the carbon is using this page, said to Beetle every half minute while they are and as soon
// as that changes. Beetle picks the one place that makes the noise (server/attention.js) and answers
// with `attention` in the feed: how this page notifies from now on (notify.how).
//
// "Using it" is input on this page in the last two minutes (ten with Beetle in front), or the computer's own word where the
// browser gives it (Chrome's idle detection, for who allowed it: it holds with Beetle in a tab behind).
import * as notify from './notify.js';

const EVERY = 30000;
const RECENT = 120000;
const LOOKING = 600000;                     // with Beetle in front of them: they may be watching a silicon work
const SEEN = 45000;                         // touched this recently, they see what comes in the chat on screen (server/attention.js too)
let say = null;                             // (what) => tells Beetle
let told = '';
let lastInput = Date.now();
let system = null;                          // null: not known; else { user: 'active' | 'idle', screen: 'unlocked' | 'locked' }
let detector = null;

export const canAskSystem = () => 'IdleDetector' in window;

const front = () => !document.hidden && document.hasFocus();
const left = () => !!system && (system.user !== 'active' || system.screen === 'locked');
// A page nobody has clicked yet may not make a sound.
const voice = () => navigator.userActivation?.hasBeenActive !== false;
// Whether they surely have Beetle in front of them now.
export const looking = () => front() && !left() && Date.now() - lastInput < SEEN;
function now() {
  const idle = Date.now() - lastInput;
  const away = left();
  const atIt = !!system && !away;
  return {
    // A page left in front of an empty chair is not them; nor is one behind others that can't tell.
    here: !away && (atIt || idle < (front() ? LOOKING : RECENT)),
    idle: Math.round((atIt ? Math.min(idle, RECENT / 4) : idle) / 1000),
    // `idle` is a guess then: the browser only says there was input in the last two minutes.
    ...(atIt && idle > RECENT / 4 ? { known: Math.round(Math.min(idle, RECENT) / 1000) } : {}),
    // Looking at Beetle, they hear what comes in its list; elsewhere it takes a notification.
    speaks: front() ? voice() : notify.isOn(),
    front: front(),
  };
}

function tick(beat = false) {
  const n = now();
  const is = `${n.here} ${n.speaks} ${n.front}`;
  if (is === told && !(beat === true && n.here)) return true;
  told = is;
  // Not heard: the next beat says it again.
  return Promise.resolve(say?.(n)).then(() => true, () => { if (told === is) told = ''; return false; });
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
// 'on', 'ask' (the browser could say so, and was not asked), or 'none'.
export async function systemState() {
  if (!canAskSystem()) return 'none';
  if (detector) return 'on';
  try { return (await navigator.permissions.query({ name: 'idle-detection' })).state === 'granted' ? 'on' : 'ask'; } catch { return 'none'; }
}
// From a click: asks the browser to say when they are at the computer. False when it won't.
export async function askSystem() {
  if (!canAskSystem()) return false;
  try { if ((await window.IdleDetector.requestPermission()) !== 'granted') return false; } catch { return false; }
  const ok = await watchSystem();
  tick();
  return ok;
}

// The feed opened anew: it knows nothing of this page yet. Answers when Beetle has heard (or won't).
export async function again() {
  for (let i = 0; i < 4; i++) {
    told = '';
    if (await tick()) return;
    await new Promise((r) => { setTimeout(r, 1500 * (i + 1)); });
  }
}
// Notifications were turned on or off here.
export const changed = () => tick();

// `tell(what)` posts it to Beetle, { here, idle, known, speaks, front }, and answers when that is done (it throws when not).
export function start(tell) {
  say = tell;
  // Back after a while: said at once, so this page is the place that speaks from the first touch.
  let spoke = voice();
  const used = () => {
    const was = Date.now() - lastInput;
    lastInput = Date.now();
    if (was > 10000 || spoke !== voice()) { spoke = voice(); tick(true); }
  };
  for (const name of ['pointerdown', 'pointermove', 'keydown', 'wheel']) window.addEventListener(name, used, { passive: true, capture: true });
  // The chat, and what is open beside it, are frames: input in them never reaches this window. They say so
  // themselves (tab/tab.js, open/open.js), and a click or a key in any of them shows here as activation.
  window.addEventListener('message', (e) => {
    if (e.data?.beetle === 1 && e.data.used === true && front() && [...document.querySelectorAll('iframe')].some((f) => f.contentWindow === e.source)) used();
  });
  setInterval(() => { if (navigator.userActivation?.isActive && front()) used(); }, 1000);
  window.addEventListener('focus', () => { lastInput = Date.now(); tick(true); });
  window.addEventListener('blur', () => { tick(); });
  document.addEventListener('visibilitychange', () => tick());
  setInterval(() => tick(true), EVERY);
  watchSystem().then(() => tick());
}
