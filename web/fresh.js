// A new Beetle: every answer of the host names its build, and once that is not the one this page began
// with, one quiet bar offers to refresh. Nothing is lost by it: what is written in a chat is kept as it is
// typed, changes on their way are waited for, and it asks first when something typed on a page is not
// saved. It never comes up over a call.
import { h, icon, confirmBox } from './ui.js';

let mine = null;                            // the build this page began with
let newest = null;
let passed = null;                          // the one whose bar was closed: not offered again here
let bar = null;
let busy = () => false;
let going = 0;                              // changes on their way to the host
let typed = null;                           // the field last typed into, outside the chats

export function saw(build) {
  if (!build) return;
  mine ||= build;
  newest = build;
  show();
}
// Told by app.js: `busy()` says a call is on.
export function start(fn) { busy = fn; setInterval(show, 5000); }
export const sending = (work) => { going += 1; return work.finally(() => { going -= 1; }); };

function show() {
  const want = !!newest && newest !== mine && newest !== passed && !busy();
  if (!want) { bar?.remove(); bar = null; return; }
  if (bar?.isConnected || !document.body) return;
  bar = h('div', { class: 'fresh', role: 'status' }, icon('arrow-clockwise'), h('span', {}, 'A new version is ready.'),
    h('button', { class: 'btn sm primary', type: 'button', onclick: refresh }, 'Refresh'),
    h('button', { class: 'btn sm icon ghost', type: 'button', 'aria-label': 'Later', onclick: () => { passed = newest; show(); } }, icon('x')));
  document.body.prepend(bar);
}

document.addEventListener('input', (e) => { if (e.target instanceof Element && e.target.matches('input:not([type=search]):not([type=checkbox]):not([type=radio]), textarea') && !e.target.closest('.side')) typed = e.target; }, true);
// For Settings: whether this page is behind, and the same step.
export const behind = () => !!newest && newest !== mine;
export async function refresh() {
  if (typed?.isConnected && typed.value) {
    typed.blur();                          // a field that saves itself when it is left does so now
    if (typed.closest('.modal, form, .create') && !await confirmBox({ title: 'Refresh now?', text: 'What you typed here isn’t saved yet and would be lost.', keep: 'Keep writing', action: 'Refresh' })) return;
  }
  const until = Date.now() + 8000;
  while (going && Date.now() < until) await new Promise((r) => { setTimeout(r, 50); });
  try { sessionStorage.setItem('beetle:stay', location.href); } catch { /* it starts at the list then */ }      // a start of our own: they stay where they were
  location.reload();
}
