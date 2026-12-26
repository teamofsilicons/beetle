// Your Home on its own page (web/home.html), for Beetle's phone apps: the web app's Home page
// (home.js) in a web view, with nothing around it and no way into the rest of the web app.
//
// The app signs the web view in with a ticket: POST /api/open/ticket { "to": "home" } answers
// { path }, and loading that path lands here (server/routes-open.js). The address may carry, after
// the #: expired=1 (the ticket was used or too old: the app asks for another).
//
// The bridge is the viewer's (docs/open-natively.md), with only what a Home needs:
//   page -> app   { beetleOpen: 1, type, … } through webkit.messageHandlers.beetleOpen (iPhone)
//                 and BeetleOpen.postMessage(json) (Android)
//     ready     { title: 'Home', sub, icon, kind: 'home', actions: [], depth: 1 }   the page is drawn
//     external  { url }    open this in the system browser: a provider's own sign-in page
//     copy      { text }   put this on the clipboard (only when the web view would not let the page)
//     changed   {}         an account was connected, signed in again, renamed or removed
//     close     {}         the person pressed Done
//   app -> page   window.beetleOpen.act('back') closes the dialog on top (canGoBack() says whether
//                 there is one); act('refresh') reads the Home again, as when the app comes back
//                 from the browser.
import { addresses } from './backend.js';
import { api, h, icon, spinner } from './ui.js';
import { homePage } from './home.js';

const box = document.getElementById('home');
const params = new URLSearchParams(location.hash.slice(1));

function tell(type, more = {}) {
  const msg = { beetleOpen: 1, type, ...more };
  try { window.webkit?.messageHandlers?.beetleOpen?.postMessage(msg); } catch { /* not in an iPhone app */ }
  try { window.BeetleOpen?.postMessage(JSON.stringify(msg)); } catch { /* not in an Android app */ }
}

const card = (ic, title, text, button = null) => box.replaceChildren(h('div', { class: 'welcome' }, h('div', { class: 'welcome-in' },
  h('span', { class: 'home-bare-ic' }, icon(ic)), h('h1', {}, title), text ? h('p', {}, text) : null, button)));
const again = () => h('div', { class: 'row' }, h('button', { class: 'btn', type: 'button', onclick: () => tell('close') }, 'Close'));

// Anything that leaves Beetle (a provider's sign-in page) is the system browser's: the web view
// stays on this page, where the code is pasted back or the sign-in is waited for.
document.addEventListener('click', (e) => {
  const a = e.target.closest?.('a[href]');
  if (!a) return;
  let url;
  try { url = new URL(a.getAttribute('href'), location.href); } catch { return; }
  e.preventDefault();
  if (![location.origin, addresses.beetle.backend].includes(url.origin) && /^https?:$/.test(url.protocol)) tell('external', { url: url.href });
});

// A web view may refuse the page its clipboard: the app is asked to copy instead.
const clip = navigator.clipboard;
const write = clip?.writeText?.bind(clip);
const viaApp = async (text) => { try { if (!write) throw new Error('no clipboard'); await write(text); } catch { tell('copy', { text: String(text) }); } };
try {
  if (clip) clip.writeText = viaApp;
  else Object.defineProperty(navigator, 'clipboard', { value: { writeText: viaApp }, configurable: true });
} catch { /* the page's own "Select the code and copy it" stays */ }

const topDialog = () => { const all = document.querySelectorAll('.modal-back:not(.closing)'); return all[all.length - 1] || null; };
let reload = () => {};
window.beetleOpen = {
  canGoBack: () => !!topDialog() || !!document.querySelector('.menu'),
  act(what) {
    if (what === 'back') {
      const open = document.querySelector('.menu') || topDialog();
      if (open) document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); else tell('close');
    } else if (what === 'refresh') reload();
  },
};
// Back from the browser (or the app came to the front): what changed meanwhile shows.
document.addEventListener('visibilitychange', () => { if (!document.hidden) reload(); });

async function start() {
  if (params.get('expired') === '1') { card('clock-countdown', 'That link expired', 'Open your Home again from the app.', again()); return; }
  box.replaceChildren(h('div', { class: 'page' }, h('div', { class: 'page-in wide' }, spinner('Opening your Home…'))));
  let me;
  let silicons = [];
  try {
    me = await api('/api/me');
  } catch (e) {
    card('wifi-slash', 'Beetle can’t be reached', e.message, h('div', { class: 'row' }, h('button', { class: 'btn', type: 'button', onclick: start }, 'Try again')));
    return;
  }
  if (!me.account) { card('lock-key', 'Sign in to Beetle first', 'Open your Home again from the app.', again()); return; }
  if (!me.member) { card('house-simple', 'No Home here', 'A Home is for the people who make silicons on this Beetle.', again()); return; }
  let last = '';
  const leave = [];
  const cleanup = () => { for (const fn of leave.splice(0)) fn(); reload = () => {}; };
  window.addEventListener('beetle:signed-out', cleanup, { once: true });
  window.addEventListener('pagehide', (e) => { if (!e.persisted) cleanup(); }, { once: true });
  api('/api/silicons').then((r) => { silicons = r.items || []; }).catch(() => {});
  const ctx = {
    me, get silicons() { return silicons; }, bare: true,
    go: () => tell('close'),                                  // Done, Continue: back to the app
    onLeave: (fn) => leave.push(fn),
    // The app reads usage and accounts again when what the Home holds changed.
    homeChanged(view) {
      const now = JSON.stringify((view.providers || []).map((p) => (p.accounts || []).map((a) => [a.id, a.name, a.connected])));
      if (last && now !== last) tell('changed');
      last = now;
    },
    reloader: (fn) => { reload = fn; },
  };
  await homePage(ctx, box);
  tell('ready', { title: 'Home', sub: '', icon: 'house-simple', kind: 'home', actions: [], depth: 1 });
}
window.addEventListener('beetle:signed-out', () => card('lock-key', 'Sign in to Beetle first', 'Open your Home again from the app.', again()));
// A press shows on an iPhone only where a touch listener exists.
document.addEventListener('touchstart', () => {}, { passive: true });
start();
