// The side window: things opened inside Beetle (a file, a Briefcase folder, a Write document) sit
// beside the chat, in the viewer page (/open/, web/open). It stays as chats change; an item pinned
// to a chat shows only with that chat. An item can be popped out into a window of its own, which
// can attach itself back. Calc sheets and Present decks open as windows from the start: they are
// wide. What is open is remembered across a reload. See docs/open-natively.md.
import { api, h, icon, modal, toast } from './ui.js';
import { classify, sitesFrom, opensAs } from './open/links.js';

const MAX_ITEMS = 8;
const enc = encodeURIComponent;
let on = null;                             // what app.js handed over: { root, items, picOf, go, me }
let sites = sitesFrom({ beetle: location.origin });
let state = { items: [], active: '', width: 0 };       // items: { id, hash, title, icon, pin }
let box = null;
let refs = {};
const frames = new Map();                  // item id -> its iframe
let picking = null;                        // someone is choosing a Briefcase file: { id, done }
let states = {};                           // what this sign-in may use: app -> 'allowed' | 'not_asked' | 'denied'
let known = Promise.resolve();
const channel = 'BroadcastChannel' in window ? new BroadcastChannel('beetle-open') : null;

const storeKey = () => `beetle:dock:${on?.me?.()?.id || 'me'}`;
function save() {
  try { localStorage.setItem(storeKey(), JSON.stringify({ items: state.items.filter((i) => !i.pick).map(({ id, hash, title, icon: ic, pin }) => ({ id, hash, title, icon: ic, pin })), active: state.active, width: state.width })); } catch { /* private window: not remembered */ }
}
function load() {
  try {
    const got = JSON.parse(localStorage.getItem(storeKey()) || 'null');
    if (!got || !Array.isArray(got.items)) return;
    state.items = got.items.filter((i) => i && typeof i.id === 'string' && typeof i.hash === 'string' && /^(u|m|browse)=/.test(i.hash)).slice(0, MAX_ITEMS)
      .map((i) => ({ id: i.id, hash: i.hash, title: String(i.title || '').slice(0, 200), icon: /^[a-z0-9-]{1,40}$/.test(i.icon || '') ? i.icon : 'file', pin: typeof i.pin === 'string' && /^#\/(c|s)\//.test(i.pin) ? i.pin : null }));
    state.active = String(got.active || '');
    state.width = Number(got.width) || 0;
  } catch { /* nothing remembered */ }
}

// The chat on screen, as a pin remembers it: "#/c/<id>" or "#/s/<handle>".
const chatNow = () => (/^#\/(c|s)\/[^/]+/.exec(location.hash) || [''])[0];
const visible = () => state.items.filter((i) => !i.pin || i.pin === chatNow());
const narrow = () => document.documentElement.classList.contains('narrow');

function frameFor(item) {
  if (!frames.has(item.id)) {
    const f = h('iframe', { class: 'dock-frame', title: item.title || 'Preview', allow: 'fullscreen; clipboard-write', src: `/open/#${item.hash}&id=${enc(item.id)}${item.pick ? '&pick=1' : ''}` });
    frames.set(item.id, f);
    refs.body.append(f);
  }
  return frames.get(item.id);
}
function drop(id) {
  frames.get(id)?.remove();
  frames.delete(id);
  state.items = state.items.filter((i) => i.id !== id);
  if (picking?.id === id) { picking.done(null); picking = null; }
}

function draw() {
  if (!box) return;
  const shown = visible();
  if (!shown.some((i) => i.id === state.active)) state.active = shown[shown.length - 1]?.id || '';
  const active = shown.find((i) => i.id === state.active);
  // "Chat" (the way back where it fills the window) puts it out of sight until something is opened.
  box.hidden = !active || (!!state.closed && (narrow() || window.innerWidth <= 980));
  document.documentElement.classList.toggle('docked', !box.hidden);
  on.resizeSide();
  if (!active) return;
  refs.tabs.replaceChildren(...shown.map((i) => h('div', { class: `dock-tab${i.id === state.active ? ' on' : ''}`, role: 'tab', 'aria-selected': String(i.id === state.active), tabindex: '0', title: i.title || '',
    onclick: () => { state.active = i.id; save(); draw(); }, onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); state.active = i.id; save(); draw(); } },
    onauxclick: (e) => { if (e.button === 1) close(i.id); } },
  icon(i.icon || 'file'), h('span', { class: 'dock-tab-name' }, i.title || 'Opening…'), i.pin ? icon('push-pin', 'dock-tab-pin') : null,
  h('button', { class: 'dock-tab-x', type: 'button', title: 'Close', 'aria-label': `Close ${i.title || 'this'}`, onclick: (e) => { e.stopPropagation(); close(i.id); } }, icon('x')))));
  const here = chatNow();
  refs.pin.hidden = !!active.pick || (!here && !active.pin);
  refs.pin.setAttribute('aria-pressed', String(!!active.pin));
  refs.pin.title = active.pin ? 'Kept with this chat. Press to show it in every chat.' : 'Keep with this chat';
  refs.pin.setAttribute('aria-label', refs.pin.title);
  refs.out.hidden = !!active.pick;
  for (const [id, f] of frames) f.hidden = id !== active.id;
  frameFor(active).hidden = false;
  // Frames out of sight are let go past a few, oldest first: each holds a whole file.
  const idle = [...frames.keys()].filter((id) => id !== active.id);
  for (const id of idle.slice(0, Math.max(0, idle.length - 3))) { frames.get(id).remove(); frames.delete(id); }
  if (state.width && !narrow()) box.style.width = `${state.width}px`;
}

function add(hash, { title = '', icon: ic = 'file', pick = false } = {}) {
  const same = state.items.find((i) => i.hash === hash && !i.pick && !pick && (!i.pin || i.pin === chatNow()));
  if (same) { state.active = same.id; state.closed = false; save(); draw(); return same; }
  const item = { id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, hash, title, icon: ic, pin: null, pick };
  const shown = visible().filter((i) => !i.pick);
  if (state.items.length >= MAX_ITEMS) drop((shown[0] || state.items[0]).id);
  state.items.push(item);
  state.active = item.id;
  state.closed = false;
  save();
  draw();
  return item;
}
function close(id) { drop(id); save(); draw(); }

// A window of its own. Answers false when the browser would not open one.
function popOut(hash, id = '') {
  const w = Math.min(1280, Math.max(720, Math.round(screen.availWidth * 0.7)));
  const hgt = Math.min(900, Math.max(520, Math.round(screen.availHeight * 0.8)));
  const win = window.open(`/open/#${hash}&win=1`, `beetle-open-${id || Date.now().toString(36)}`, `popup,width=${w},height=${hgt}`);
  return !!win;
}

// ---------- what opens where ----------
const hashOf = (link) => `u=${enc(link)}`;
// Opens `what` inside Beetle if Beetle can: a link (string), or a file sent in a chat
// ({ media: '/api/media?u=…', name, mime, size }). Answers whether it did.
//
// An app the carbon said no to isn't offered here: its links open its own website. One Beetle never
// asked for opens beside the chat with the way to add it (web/open/access-view.js).
const stateOf = (app) => states[app] || 'allowed';
export const appStates = () => known.then(() => states);
export function open(what) {
  if (!box) return false;
  if (what && typeof what === 'object') {
    const ref = /^\/api\/media\?u=([\w.%~-]+)$/.exec(String(what.media || ''));
    if (!ref) return false;
    const name = String(what.name || 'File').slice(0, 200);
    add(`m=${ref[1]}&n=${enc(name)}&t=${enc(String(what.mime || '').slice(0, 100))}&s=${Number.isFinite(what.size) ? what.size : ''}`, { title: name });
    return true;
  }
  const c = classify(String(what || ''), sites);
  if (c && stateOf(c.kind) === 'denied') return false;
  const how = c && stateOf(c.kind) === 'not_asked' ? 'viewer' : opensAs(c);
  if (how === 'viewer') { add(hashOf(c.web), { title: c.name || '', icon: c.kind === 'briefcase' ? 'briefcase' : c.kind === 'write' ? 'pencil-simple-line' : 'file' }); return true; }
  if (how === 'window') { if (!popOut(hashOf(c.web))) add(hashOf(c.web), { title: c.name || '', icon: c.kind === 'calc' ? 'table' : 'presentation-chart' }); return true; }
  if (how === 'chat') {
    if (c.kind === 'beetle') { location.hash = c.hash; return true; }
    // A Silicon DM chat is the same chat here, when this Beetle has it.
    const it = (on.items?.() || []).find((x) => (c.what === 'chat' ? x.cid === c.id : c.what === 'person' && (x.id === c.id || x.peer === c.id)));
    if (it) { on.go(it.cid ? `#/c/${enc(it.cid)}` : `#/s/${enc(it.handle)}`); return true; }
    return false;
  }
  return false;
}
// Briefcase from the top.
export function browse() { if (box) add('browse=1', { title: 'Briefcase', icon: 'briefcase' }); }
// Choose a Briefcase file: answers its link, or null when the carbon closed it instead.
export function pick() {
  if (!box || stateOf('briefcase') === 'denied') return Promise.resolve(null);
  if (picking) { picking.done(null); drop(picking.id); }
  const item = add('browse=1', { title: 'Choose from Briefcase', icon: 'briefcase', pick: true });
  return new Promise((done) => { picking = { id: item.id, done }; });
}

// Sends a link into chats the carbon picks.
function shareTo(link, title) {
  const picked = new Set();
  const all = (on.items?.() || []).filter((it) => (it.handle ? !it.stage || it.stage === 'deployed' : !!it.cid));
  const list = h('div', { class: 'pick-list', role: 'listbox', 'aria-multiselectable': 'true', 'aria-label': 'Chats' });
  const paint = (q = '') => {
    const words = q.trim().toLowerCase();
    const shown = words ? all.filter((it) => `${it.title} ${it.id || ''}`.toLowerCase().includes(words)) : all;
    list.replaceChildren(...(shown.length ? shown.map((it) => h('button', {
      class: 'pick-row', type: 'button', role: 'option', 'aria-selected': String(picked.has(it.key)),
      onclick: (e) => { if (picked.has(it.key)) picked.delete(it.key); else picked.add(it.key); e.currentTarget.setAttribute('aria-selected', String(picked.has(it.key))); },
    }, on.picOf(it), h('span', { class: 'pick-name' }, it.title), h('span', { class: 'pick-mark', 'aria-hidden': 'true' }, icon('check')))) : [h('p', { class: 'pick-none' }, 'No chat by that name.')]));
  };
  paint();
  const search = h('input', { class: 'input', type: 'search', placeholder: 'Search', 'aria-label': 'Search chats', autocomplete: 'off', oninput: (e) => paint(e.target.value) });
  return modal({
    title: title ? `Send “${title.length > 40 ? `${title.slice(0, 39)}…` : title}”` : 'Send in a chat',
    body: h('div', { class: 'pick' }, all.length > 8 ? search : null, list),
    actions: [{ label: 'Cancel' }, { label: 'Send', kind: 'primary', run: async () => {
      const to = all.filter((it) => picked.has(it.key));
      if (!to.length) { toast('Choose a chat first.'); return false; }
      const sent = await Promise.allSettled(to.map((it) => api(it.handle ? `/api/silicons/${enc(it.handle)}/chat` : `/api/chats/${enc(it.cid)}/chat`, { method: 'POST', body: { text: link, ...(it.handle ? { model: '' } : {}), attachments: [] } })));
      const failed = sent.filter((s) => s.status === 'rejected');
      if (failed.length) toast(`Sent to ${to.length - failed.length} of ${to.length} chats. ${failed[0].reason?.message || ''}`, 'bad');
      else toast(to.length > 1 ? `Sent to ${to.length} chats` : 'Sent', 'good');
      return true;
    } }],
  });
}

// ---------- what the viewer pages say ----------
function heard(e) {
  if (e.origin !== location.origin || e.data?.beetleOpen !== 1) return;
  const item = state.items.find((i) => frames.get(i.id)?.contentWindow === e.source);
  if (!item) return;
  const m = e.data;
  if (m.type === 'ready' || m.type === 'title') {
    const title = String(m.title || '').slice(0, 200);
    const ic = /^[a-z0-9-]{1,40}$/.test(m.icon || '') ? m.icon : item.icon;
    if (m.depth > 1 || (title === item.title && ic === item.icon)) return;      // a thing opened inside it: the tab keeps its own name
    item.title = title; item.icon = ic;
    frames.get(item.id).title = title || 'Preview';
    save(); draw();
  } else if (m.type === 'link') {
    const href = String(m.href || '');
    if (/^https?:\/\//i.test(href) && !open(href)) window.open(href, '_blank', 'noopener,noreferrer');
    else if (/^mailto:/i.test(href)) window.open(href, '_blank', 'noopener,noreferrer');
  } else if (m.type === 'share') shareTo(String(m.link || ''), String(m.title || ''));
  else if (m.type === 'picked' && picking?.id === item.id) { const p = picking; picking = null; p.done(String(m.link || '') || null); close(item.id); }
  else if (m.type === 'close') close(item.id);
}

// ---------- the box ----------
function build() {
  refs.tabs = h('div', { class: 'dock-tabs', role: 'tablist', 'aria-label': 'Open here' });
  refs.pin = h('button', { class: 'btn ghost icon sm', type: 'button', 'aria-pressed': 'false', onclick: () => {
    const item = state.items.find((i) => i.id === state.active);
    if (!item) return;
    item.pin = item.pin ? null : chatNow() || null;
    save(); draw();
  } }, icon('push-pin'));
  refs.out = h('button', { class: 'btn ghost icon sm', type: 'button', title: 'Open in its own window', 'aria-label': 'Open in its own window', onclick: () => {
    const item = state.items.find((i) => i.id === state.active);
    if (!item) return;
    if (popOut(item.hash, item.id)) close(item.id); else toast('Your browser stopped the window from opening.');
  } }, icon('app-window'));
  refs.shut = h('button', { class: 'btn ghost icon sm', type: 'button', title: 'Close the side window', 'aria-label': 'Close the side window', onclick: () => { for (const i of visible()) drop(i.id); save(); draw(); } }, icon('x'));
  refs.back = h('button', { class: 'btn ghost sm dock-back', type: 'button', onclick: () => { state.closed = true; draw(); } }, icon('caret-left'), 'Chat');
  refs.body = h('div', { class: 'dock-body' });
  const grip = h('div', { class: 'dock-grip', role: 'separator', 'aria-orientation': 'vertical', 'aria-label': 'Resize the side window' });
  grip.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    grip.setPointerCapture(e.pointerId);
    box.classList.add('sizing');
    const move = (ev) => { state.width = Math.max(320, Math.min(window.innerWidth - on.root.querySelector('.side').offsetWidth - 320, window.innerWidth - ev.clientX)); box.style.width = `${state.width}px`; };
    const end = () => { grip.removeEventListener('pointermove', move); box.classList.remove('sizing'); save(); };
    grip.addEventListener('pointermove', move);
    grip.addEventListener('pointerup', end, { once: true });
    grip.addEventListener('pointercancel', end, { once: true });
  });
  box = h('aside', { class: 'dock', 'aria-label': 'Side window', hidden: true }, grip,
    h('header', { class: 'dock-head' }, refs.back, refs.tabs, h('div', { class: 'dock-acts' }, refs.pin, refs.out, refs.shut)), refs.body);
}

// What was left open from an app they have since said no to is not shown again.
function dropDenied() {
  const appOf = (i) => (i.hash.startsWith('browse=') ? 'briefcase' : classify(new URLSearchParams(i.hash).get('u') || '', sites)?.kind);
  const out = state.items.filter((i) => stateOf(appOf(i)) === 'denied');
  if (!out.length) return;
  for (const i of out) drop(i.id);
  save();
  draw();
}

// app.js starts it once the carbon is known: { root, items, picOf, go, me }.
export function start(given) {
  if (on) return;
  on = given;
  build();
  load();
  on.root.append(box);
  // The shell draws #app again now and then (app.js renderShell): the side window goes back in.
  new MutationObserver(() => { if (box.parentElement !== on.root || on.root.lastElementChild !== box) on.root.append(box); }).observe(on.root, { childList: true });
  window.addEventListener('message', heard);
  window.addEventListener('resize', draw);
  // Another chat: what is kept with it comes to the front.
  window.addEventListener('hashchange', () => { const kept = state.items.filter((i) => i.pin && i.pin === chatNow()).pop(); if (kept) state.active = kept.id; draw(); });
  channel?.addEventListener('message', (e) => {
    const m = e.data || {};
    if (m.type === 'attach' && typeof m.hash === 'string' && /^(u|m|browse)=/.test(m.hash)) { add(m.hash.replace(/&?(id|win)=[^&]*/g, ''), { title: String(m.title || ''), icon: /^[a-z0-9-]{1,40}$/.test(m.icon || '') ? m.icon : 'file' }); channel.postMessage({ type: 'attached' }); window.focus(); }
    if (m.type === 'share' && typeof m.link === 'string' && document.visibilityState === 'visible') shareTo(m.link, String(m.title || ''));
  });
  known = api('/api/open/sites').then((got) => { sites = sitesFrom({ ...got.sites, beetle: location.origin }); states = got.access || {}; dropDenied(); }).catch(() => {});
  draw();
}
