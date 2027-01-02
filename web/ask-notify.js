// Whether the browser may notify them, asked once in Beetle's own words before the browser asks: after the first answer of a
// silicon that took a while, when it is clear what it is good for. A small card above the foot of the chats, never over
// anything. A "Not now" stands: Settings → Notifications has it from then on.
import { h, toast } from './ui.js';
import * as measure from './measure.js';
import * as notify from './notify.js';
import { onSwitch } from './whose.js';

const KEY = 'beetle.notify.asked';
const LONG = 30000;                                        // an answer that took this long is worth being told of
const JUST = 15000;                                        // what it says last may come a moment after it stopped working
const place = h('div', { class: 'trust-place', role: 'region', 'aria-label': 'Notifications', hidden: true });
const began = new Map();                                   // a silicon at work → since when
const ended = new Map();                                   // one that stopped → { at, ms }
export const card = () => place;
const hide = () => { place.hidden = true; place.replaceChildren(); };
onSwitch(() => { began.clear(); ended.clear(); hide(); });

export function works(handle, on, now = Date.now()) {
  if (on) { if (!began.has(handle)) began.set(handle, now); return; }
  if (began.has(handle)) ended.set(handle, { at: now, ms: now - began.get(handle) });
  began.delete(handle);
}
export function tookLong(handle, now = Date.now()) {
  if (began.has(handle)) return now - began.get(handle) >= LONG;
  const last = ended.get(handle);
  return !!last && last.ms >= LONG && now - last.at < JUST;
}
const asked = () => { try { return !!localStorage.getItem(KEY); } catch { return true; } };
const keep = () => { try { localStorage.setItem(KEY, '1'); } catch { /* private window */ } };

// A silicon answered. `changed`: told when they said yes.
export function answered(handle, name, changed) {
  if (!place.hidden || !tookLong(handle) || !notify.supported() || Notification.permission !== 'default' || asked()) return;
  const done = async (yes) => {
    keep();
    hide();
    if (!yes) return;
    const got = await notify.turnOn();
    if (got === 'on') measure.setting('notifications', 'on');
    changed?.();
    if (got === 'blocked') toast('Your browser doesn’t let us notify you. You can change that in its settings for this site.', 'bad');
  };
  place.replaceChildren(h('section', { class: 'trust-card' }, h('h2', {}, `Want to know when ${name} answers?`),
    h('p', {}, 'We’ll notify you about messages and calls. What shows on a locked screen is up to you, in Settings.'),
    h('div', { class: 'ask-two' }, h('button', { class: 'btn sm', type: 'button', onclick: () => done(false) }, 'Not now'), h('button', { class: 'btn sm primary', type: 'button', onclick: () => done(true) }, 'Turn on'))));
  place.hidden = false;
}
