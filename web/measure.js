// What this page has to do with counting (docs/analytics.md): it shows the notice about it once, and tells Beetle's server the
// two things only a page knows: how far somebody got with setting up, and that the page broke.
//
// The server counts nothing about anybody before they were shown the notice, so "shown" is said only when it really was in
// front of them for a few seconds. It also says whether this page may tell it anything (`window`): not before the notice,
// not once it is turned off, and not in Europe. Then nothing is asked or sent from here at all.
//
// Of an error only the place goes out: one of our own files and the line. Never its words, which can hold a name.
import { api, h, icon, oops, toast } from './ui.js';

const LOOKED = 4;                           // seconds the notice is in front of them before it counts as shown
const MOST = 5;                             // errors told by one page
let state = null;
let bar = null;
let build = '';                             // the Beetle this page began with
let busy = () => false;
let early = [];                             // what happened before the server said whether it may be told
let step_ = null;
const said = new Set();

// Not api(): a page that can't count says nothing about it, and nobody is signed out or held up by it.
async function ask(method, body) {
  const res = await fetch('/api/measure', { method, keepalive: method === 'POST', headers: body ? { 'Content-Type': 'application/json' } : {}, body: body && JSON.stringify(body) });
  build ||= res.headers.get('x-beetle-build') || '';
  return res.ok ? res.json() : null;
}
const tell = (event) => { ask('POST', event).catch(() => {}); };
function took(next) {
  if (!next) return;
  const could = state?.window;
  state = next;
  if (state.window) { for (const e of early) tell(e()); if (!could && step_) sayStep(step_); }
  early = [];
  show();
}

// ---------- the notice ----------

// It stays until they close it: to have been shown something is not to have read it. On their next page it is gone.
const needed = () => !!state && state.counts && state.on && !state.told;
const day = (at) => new Date(at).toLocaleDateString([], { day: 'numeric', month: 'long' });
let up = false;
let closed = false;
let clock = 0;
let seconds = 0;
let telling = false;
function show() {
  if (needed()) up = true;
  if (!state?.on || closed) up = false;
  if (!up || busy()) { bar?.remove(); bar = null; } else if (!bar?.isConnected) document.body.prepend(bar = drawn());
  const more = up || needed();
  if (more && !clock) clock = setInterval(look, 1000);
  if (!more) { clearInterval(clock); clock = 0; }
}
const drawn = () => h('div', { class: 'fresh counted', role: 'status' }, icon('info'),
  h('span', {}, `${state.from ? `From ${day(state.from)} on, Beetle counts` : 'Beetle counts'} how it is used, never what you write. `, h('a', { href: '/privacy', target: '_blank' }, 'What is counted')),
  h('button', { class: 'btn sm', type: 'button', onclick: no }, 'Turn off'),
  h('button', { class: 'btn sm primary', type: 'button', onclick: () => { closed = true; show(); shown(); } }, 'OK'));
function look() {
  show();
  if (bar && document.visibilityState === 'visible') seconds += 1;
  if (closed || seconds >= LOOKED) shown();
}
async function shown() {
  if (telling || !needed()) return;
  telling = true;
  try { took(await ask('PUT', { shown: state.notice })); } catch { /* again in a second */ } finally { telling = false; }
}
async function no() {
  try { await turn(false); toast('Beetle no longer counts how you use it. The switch is in Settings.'); } catch (e) { oops(e); }
}

// ---------- for the rest of the page ----------

// Once somebody is signed in. `busy()` says a call is on: the notice is never put over one.
export function start(fn = busy) { busy = fn; return ask('GET').then(took, () => {}); }
// For Settings: how it stands, and the switch. What can't be saved throws, as everywhere in Settings.
export const now = () => state;
export async function read() { took(await api('/api/measure')); return state; }
export async function turn(on) { took(await api('/api/measure', { method: 'PUT', body: { on } })); return state; }

// A step of setting up is on screen: 'welcome', 'connect', 'new_silicon', 'first_chat'.
export function step(name) { step_ = name; if (state?.window) sayStep(name); }
function sayStep(name) { if (said.has(name)) return; said.add(name); tell({ event: 'setup_step_seen', step: name }); }

// ---------- when the page breaks ----------

// The first of our own files in an error, and its line: "open/links.js:12". Nothing when it was not ours.
export function placeOf(text, origin = location.origin) {
  for (const [, at, line] of String(text || '').matchAll(/(https?:\/\/[^\s()]+?\.js)(?:\?[^\s:()]*)?:(\d+)/g)) {
    try { const url = new URL(at); if (url.origin === origin) return `${url.pathname.slice(1)}:${line}`; } catch { /* not an address */ }
  }
  return null;
}
function broke(place) {
  if (!place || said.has(place) || said.size > 20 || [...said].filter((x) => x.includes('.js:')).length >= MOST) return;
  said.add(place);
  const event = () => ({ event: 'app_broke', kind: 'error', place, ...(build ? { build } : {}) });
  if (!state) early.push(event); else if (state.window) tell(event());
}
window.addEventListener('error', (e) => { if (e.filename) broke(placeOf(`${e.filename}:${e.lineno}`)); });
window.addEventListener('unhandledrejection', (e) => broke(placeOf(e.reason?.stack)));
