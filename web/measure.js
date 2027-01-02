// What a page has to do with counting (docs/analytics.md, "What each app needs"): the card that asks, and telling Beetle's
// server how the page is used, by names from server/measure-names.json. For the app, and for the pages of our site.
//
//   app:    measure.start({ busy: () => onACall })   once somebody is signed in
//           measure.card()                           the card's place, always the same element: put it above the foot bar
//           measure.screen('chats')                  a screen is open
//           <button data-count="composer.send">      a control: counted by that name when it is pressed, never by its words
//           measure.feature('file', { result: 'done', ms, size })      measure.setting('look', 'dark')
//           measure.time('start', ms)                or: const done = measure.clock('open_chat'); … done();
//           measure.notification('message', 'opened')                  measure.call({ call: 'audio', ms, quality, ended })
//           measure.step('connect')                  a step of setting up is on screen
//           measure.leave()                          right before another account takes the page over, while requests still name
//                                                    the one before. Then measure.read(), and say the screen that is open again
//   site:   measure.site()                           the card in a corner, the page that is open, and "Privacy choices" at the
//                                                    end of the page's <footer>, which opens the card again
//
// The server decides whether a card is shown, which one, and its words, and whether anything may be told (`counting`). Where a
// yes has to come first, the card only comes once a silicon has answered them, so it is asked about again when they come back
// to the page. Until something may be told, nothing is kept here and nothing is sent. Nothing is ever written to this device from here.
//
// Of an error only the place goes out: one of our own files and the line. Never its words, which can hold a name.

const EVERY = 60;                           // seconds between two sendings
const MOST = 200;                           // records in one of them
const ERRORS = 5;                           // errors told by one page
let looked = 4;                             // seconds the card that tells is in front of them before it counts as shown
let busy = () => false;
let onSite = false;
let state = null;
let early = [];                             // what happened in the moment before the server said how it stands
let did = [];
let front = 0;                              // seconds in front since the last sending
let build = '';                             // the Beetle this page began with
let screen_ = null;
let step_ = null;
let clock_ = 0;
let turn_ = 0;                              // goes up as another account takes the page over
let session = crypto.randomUUID?.();
const broken = new Set();

// ---------- what this device is like ----------

const ua = navigator.userAgent;
const zone = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { return undefined; } })();
const iPad = /iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
const first = (list) => list.find(([, re]) => re.test(ua))?.[0] || 'other';
const system = iPad ? 'ipados' : first([['ios', /iPhone|iPod/], ['android', /Android/], ['windows', /Windows/], ['chromeos', /CrOS/], ['macos', /Macintosh/], ['linux', /Linux/]]);
// Macs and Windows say an old version whatever they have: left out.
const version = /(?:Android |OS )(\d+(?:[._]\d+)?)/.exec(system === 'android' || system === 'ios' || /iPad/.test(ua) ? ua : '')?.[1].replace('_', '.');
function about() {
  const net = navigator.connection;
  const wide = window.innerWidth;
  return {
    device: iPad || (system === 'android' && !/Mobile/.test(ua)) ? 'tablet' : system === 'ios' || system === 'android' ? 'phone' : system === 'other' ? 'other' : 'computer',
    system, system_version: version, browser: first([['edge', /Edg/], ['samsung', /SamsungBrowser/], ['firefox', /Firefox|FxiOS/], ['chrome', /Chrome|CriOS/], ['safari', /Safari/]]),
    language: navigator.language, zone, window: wide < 600 ? 'compact' : wide < 1024 ? 'medium' : 'wide',
    connection: !net ? undefined : /2g/.test(net.effectiveType || '') ? 'slow' : { wifi: 'wifi', cellular: 'cellular', ethernet: 'wired' }[net.type],
    look: matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light',
  };
}

// ---------- asking the server ----------

// Not api() of ui.js: a page that can't count says nothing about it, and nobody is signed out or held up by it.
let asked = 0;
// Somebody who may be asked later: no card and no yes yet, and nothing that settles it. Or the server could not be asked.
const waits = () => !onSite && (!state || (!state.settled && !state.card && !state.on));
// What was asked for before another account took the page over is not answered any more, as in api() of ui.js: neither how
// it stands for the one before, nor what could not be sent, may end up with the next.
const never = new Promise(() => {});
async function ask(...what) {
  const mine = turn_;
  try { const a = await answerTo(...what); return mine === turn_ ? a : never; } catch (e) { if (mine !== turn_) return never; throw e; }
}
async function answerTo(method, body, { quietly = true } = {}) {
  asked = Date.now();
  const res = await fetch(method === 'GET' || method === 'DELETE' ? `/api/measure?zone=${encodeURIComponent(zone || '')}` : '/api/measure', { method, keepalive: method === 'POST', headers: body ? { 'Content-Type': 'application/json' } : {}, body: body && JSON.stringify(body) });
  build ||= res.headers.get('x-beetle-build') || '';
  if (res.ok) return res.json();
  if (quietly) return null;
  throw new Error((await res.json().catch(() => null))?.error?.message || 'That didn’t work. Try again.');
}
function took(next) {
  if (!next) return state;
  const was = state;
  state = next;
  // From now on. What they did before is not told, only where they are.
  if (state.counting && !was?.counting) { did = [...(was ? [screen_ && { screen: screen_ }, step_ && { step: step_ }].filter(Boolean) : early), ...(onSite ? [{ page: location.pathname }] : [])]; front = 0; if (onSite) send(); }
  if (!state.counting) did = [];
  early = [];
  choices();
  draw();
  return state;
}

// ---------- the card ----------

const make = (tag, attrs, ...kids) => { const el = document.createElement(tag); for (const [k, v] of Object.entries(attrs)) if (k === 'onclick') el.addEventListener('click', v); else if (v !== undefined) el.setAttribute(k, v); el.append(...kids.filter(Boolean)); return el; };
const box = make('div', {});
// What is said after an answer, in the card's place for a moment. A screen reader reads it out; the focus stays where it is.
const line = make('p', { class: 'count-said', role: 'status' });
const place = make('div', { class: 'count-place' }, box, line);
const SAID = 7000;
let saying = 0;
let seen = 0;
let telling = false;
let link = null;                            // "Privacy choices", on our site
let open = false;                           // the card was opened from there
// The card's place: always this one element, empty while there is no card.
export const card = () => place;
function say(text) { clearTimeout(saying); line.textContent = text; if (text) saying = setTimeout(say, SAID, ''); }
function draw() {
  const again = open ? state?.text.choices : null;
  const words = again ? again.card : state?.text.card;
  link?.setAttribute('aria-expanded', String(!!again));
  if (!words && !again) { box.replaceChildren(); delete place.dataset.card; return; }
  const which = again ? `again ${again.now}` : state.card;
  if (place.dataset.card === which) return;
  place.dataset.card = which;
  say('');
  const button = (answer) => make('button', { type: 'button', 'aria-label': words.spoken[answer], onclick: () => press(answer, words) }, words[answer]);
  const here = box.contains(document.activeElement);
  box.replaceChildren(make('section', { class: 'count-card', tabindex: '-1', ...(words ? { 'aria-labelledby': 'count-title' } : { 'aria-label': again.title }) },
    words && make('h2', { id: 'count-title' }, words.title),
    words && make('p', {}, words.text, ' ', make('a', { href: words.more.link, 'aria-label': words.spoken.more, ...(onSite ? {} : { target: '_blank' }) }, words.more.text)),
    again && make('p', { class: 'count-now' }, again.now),
    make('div', { class: 'count-do' }, ...(words ? [button('no'), button('yes')] : [make('button', { type: 'button', onclick: shut }, again.close)]))));
  if (again && here) box.firstElementChild.focus();
}
async function press(answer, words) {
  for (const b of box.querySelectorAll('button')) b.disabled = true;
  try { await put({ answer }); } catch { for (const b of box.querySelectorAll('button')) b.disabled = false; return; }
  shut();
  // A yes to words that have changed meanwhile is none: the new card is up instead.
  if (answer === 'no' || state.on) say(words.said[answer]);
}
const put = async (body) => took(await ask('PUT', { ...body, ...(body.answer && { words: state.words }), zone }, { quietly: false }));
// "Privacy choices": the card once more, whatever was answered, with how it stands now.
function choices() {
  const title = state?.text.choices?.title;
  const foot = document.querySelector('footer');
  if (link || !title || !foot) return;
  link = make('button', { type: 'button', class: 'count-choices', 'aria-expanded': 'false', onclick: () => { if (open) { shut(); return; } open = true; draw(); box.firstElementChild?.focus(); } }, title);
  foot.append(make('p', {}, link));
}
function shut() {
  const was = open;
  open = false;
  draw();
  if (was) link.focus();
}
// Whether the card is really in front of them: on the page, on screen, and not under something else.
function inFront() {
  const at = box.firstElementChild?.getBoundingClientRect();
  if (!at?.width || !at.height || document.visibilityState !== 'visible' || busy()) return false;
  const [x, y] = [at.left + at.width / 2, at.top + at.height / 2];
  return x > 0 && y > 0 && x < window.innerWidth && y < window.innerHeight && place.contains(document.elementFromPoint(x, y));
}

// ---------- telling ----------

function send() {
  if (!state?.counting || (!did.length && front < 5)) return;
  const now_ = did;
  did = [];
  ask('POST', { ...(onSite ? { came: came() } : { session }), front, about: about(), did: now_ }).then((a) => {
    if (a && !a.counting) { state = { ...state, counting: false }; ask('GET').then(took, () => {}); }
  }, () => { did = [...now_.filter((r) => !tried.has(r)), ...did].slice(0, MOST); for (const r of now_) tried.add(r); });
  front = 0;
}
const tried = new WeakSet();                // records that could not be sent once: they go along one more time
function tell(record) {
  if (!state) { if (early.length < MOST) early.push(record); return; }
  if (state.counting && did.length < MOST) did.push(record);
}
// Once a second while the page is in front: how long it was, and the card that waits to have been seen.
function tick() {
  if (document.visibilityState !== 'visible') return;
  front += 1;
  if (state?.card === 'tell' && !state.counting && !telling) {
    seen = inFront() ? seen + 1 : seen;
    if (seen >= looked) { telling = true; put({ shown: state.words }).catch(() => { seen = 0; }).finally(() => { telling = false; }); }
  }
  clock_ += 1;
  if (clock_ >= EVERY) { clock_ = 0; send(); }
}
function began() {
  if (!document.querySelector('link[href="/measure.css"]')) document.head.append(make('link', { rel: 'stylesheet', href: '/measure.css' }));
  setInterval(tick, 1000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') send(); else if (waits() && Date.now() - asked > EVERY * 1000) ask('GET').then(took, () => {}); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && open && place.contains(e.target)) shut(); });
  window.addEventListener('pagehide', send);
  // A control, by the name it has in our code.
  document.addEventListener('click', (e) => { const name = e.target instanceof Element && e.target.closest('[data-count]')?.getAttribute('data-count'); if (name) control(name); }, true);
  return ask('GET').then(took, () => null);
}

// ---------- for the app ----------

// `busy()` says a call is on: the card is then not taken to be in front of them.
export function start({ busy: fn = busy } = {}) { busy = fn; return began(); }
export function screen(name) { if (name !== screen_) { screen_ = name; tell({ screen: name }); } }
export const control = (name) => tell({ control: name });
export const feature = (name, { result = 'done', ms, size, code } = {}) => tell({ feature: name, result, ms, size, code });
export const setting = (name, value) => tell({ setting: name, value });
export const time = (name, ms) => tell({ time: name, ms: Math.round(ms) });
export const clock = (name) => { const at = performance.now(); const mine = turn_; return () => { if (mine === turn_) time(name, performance.now() - at); }; };
export const notification = (name, was) => tell({ notification: name, was });
export const call = (record) => tell(record);
export function step(name) { if (name !== step_) { step_ = name; tell({ step: name }); } }

// Another account takes the page over: what was collected goes out for the one before, and nothing of it stays. The places
// that broke are the page's own, and are still told once.
export function leave() {
  send();
  turn_ += 1;
  state = screen_ = step_ = null;
  early = [];
  did = [];
  front = clock_ = seen = asked = 0;
  telling = open = false;
  session = crypto.randomUUID?.();
  say('');
  draw();
}

// For Settings → Privacy. What can't be done throws, with words to show.
export const now = () => state;
export const read = async () => took(await ask('GET', null, { quietly: false }));
export const turn = (on) => put({ answer: on ? 'yes' : 'no' });
export const remove = async () => took(await ask('DELETE', null, { quietly: false }));
export const COPY = '/api/measure/copy';    // a link to it is enough: the browser saves the file

// ---------- for our site ----------

// The name of the site they came from, and the marks on a link of ours. Nothing else of the address.
function came() {
  let from = '';
  try { from = new URL(document.referrer).hostname; } catch { /* they came by themselves */ }
  const q = new URLSearchParams(location.search);
  return { from, marks: Object.fromEntries(['utm_source', 'utm_medium', 'utm_campaign', 'utm_content'].flatMap((k) => (q.get(k) ? [[k, q.get(k).slice(0, 60)]] : []))) };
}
export function site() {
  onSite = true;
  looked = 1;                               // people move on quickly there, and the card comes along to the next page
  place.classList.add('count-corner');
  document.body.append(place);
  return began();
}

// ---------- when the page breaks ----------

// The first of our own files in an error, and its line: "open/links.js:12". Nothing when it was not ours.
export function placeOf(text, origin = location.origin) {
  for (const [, at, line] of String(text || '').matchAll(/(https?:\/\/[^\s()]+?\.js)(?:\?[^\s:()]*)?:(\d+)/g)) {
    try { const url = new URL(at); if (url.origin === origin) return `${url.pathname.slice(1)}:${line}`; } catch { /* not an address */ }
  }
  return null;
}
function broke(at) {
  if (!at || onSite || broken.has(at) || broken.size >= ERRORS) return;
  broken.add(at);
  tell({ broke: 'error', place: at, build: build || undefined });
}
window.addEventListener('error', (e) => { if (e.filename) broke(placeOf(`${e.filename}:${e.lineno}`)); });
window.addEventListener('unhandledrejection', (e) => broke(placeOf(e.reason?.stack)));
