// A new Beetle: these pages have a build (pages/serve.js), and once the newest is not the one this page began with,
// one quiet bar offers to refresh. It is asked for now and then, and as soon as the server, whose every answer names
// a build of its own, is a new one: the two are mostly renewed together. Nothing is lost by it: what is written in a chat is kept as it is
// typed, changes on their way are waited for, and it asks first when something typed on a page is not
// saved. It never comes up over a call.
import { build as mine } from './backend.js';
import { h, icon, confirmBox } from './ui.js';

let server = null;                          // the server's build, as it last said
let newest = null;
let passed = null;                          // the one whose bar was closed: not offered again here
let bar = null;
let busy = () => false;
let going = 0;                              // changes on their way to the host
let typed = null;                           // the field last typed into, outside the chats

export function saw(build) {
  if (!build || build === server) return;
  const first = !server;
  server = build;
  if (!first) for (const wait of [2000, 60000, 300000]) setTimeout(look, wait);      // the pages may be put in place a little later
}
async function look() {
  try {
    const res = await fetch('/build.json', { cache: 'no-store' });
    if (res.ok) newest = (await res.json()).build;
    show();
  } catch { /* the next time */ }
}
// Told by app.js: `busy()` says a call is on.
export function start(fn) { busy = fn; setInterval(show, 5000); setInterval(look, 600000); }
export const sending = (work) => { going += 1; return work.finally(() => { going -= 1; }); };

function show() {
  const want = !!newest && !!mine && newest !== mine && newest !== passed && !busy();
  if (!want) { bar?.remove(); bar = null; return; }
  if (bar?.isConnected || !document.body) return;
  bar = h('div', { class: 'fresh', role: 'status' }, icon('arrow-clockwise'), h('span', {}, 'A new version is ready.'),
    h('button', { class: 'btn sm primary', type: 'button', onclick: refresh }, 'Refresh'),
    h('button', { class: 'btn sm icon ghost', type: 'button', 'aria-label': 'Later', onclick: () => { passed = newest; show(); } }, icon('x')));
  document.body.prepend(bar);
}

document.addEventListener('input', (e) => { if (e.target instanceof Element && e.target.matches('input:not([type=search]):not([type=checkbox]):not([type=radio]), textarea') && !e.target.closest('.side')) typed = e.target; }, true);
async function refresh() {
  if (typed?.isConnected && typed.value) {
    typed.blur();                          // a field that saves itself when it is left does so now
    if (typed.closest('.modal, form, .create') && !await confirmBox({ title: 'Refresh now?', text: 'What you typed here isn’t saved yet.', action: 'Refresh' })) return;
  }
  const until = Date.now() + 8000;
  while (going && Date.now() < until) await new Promise((r) => { setTimeout(r, 50); });
  location.reload();
}
