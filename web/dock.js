// The side window: things opened inside Beetle (a file, a Briefcase folder, a Write document, a Calc
// sheet) sit beside the chat, in the viewer page (/open/, web/open), or over it at full size. It
// stays as chats change; an item kept with a chat shows only with that chat. An item can go into a
// window of its own, which can attach itself back. What is open is remembered across a reload.
// See docs/open-natively.md.
import * as measure from './measure.js';
import { api, h, icon, menu, modal, toast } from './ui.js';
import * as whose from './whose.js';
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
let full = false;                          // over the chat, at full size
const names = new Map();                   // a link -> what its card in a chat called it
const unsaved = new Set();                 // items with something typed that isn't saved yet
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
const itemNow = () => { const at = chatNow(); return at ? (on.items?.() || []).find((it) => it.href === at || (it.cid && at === `#/c/${enc(it.cid)}`) || (it.handle && at === `#/s/${enc(it.handle)}`)) : null; };
const visible = () => state.items.filter((i) => !i.pin || i.pin === chatNow());
const narrow = () => document.documentElement.classList.contains('narrow');
// No room beside a chat: it takes the window, and "Chat" is the way back.
const alone = () => narrow() || window.innerWidth <= 980;

function frameFor(item) {
  if (!frames.has(item.id)) {
    const f = h('iframe', { class: 'dock-frame', title: item.title || 'Preview', allow: 'fullscreen; clipboard-read; clipboard-write; microphone', src: `${whose.as('/open/')}#${item.hash}&id=${enc(item.id)}${item.pick ? '&pick=1' : ''}${/^u=/.test(item.hash) && item.title ? `&n=${enc(item.title)}` : ''}${item.fresh ? '&new=1' : ''}` });
    f.addEventListener('load', measure.clock('open_file'), { once: true });
    item.fresh = false;
    frames.set(item.id, f);
    refs.body.append(f);
  }
  return frames.get(item.id);
}
function drop(id) {
  frames.get(id)?.remove();
  frames.delete(id);
  unsaved.delete(id);
  state.items = state.items.filter((i) => i.id !== id);
  if (picking?.id === id) { picking.done(null); picking = null; }
}

function draw() {
  if (!box) return;
  const shown = visible();
  if (!shown.some((i) => i.id === state.active)) state.active = shown[shown.length - 1]?.id || '';
  const active = shown.find((i) => i.id === state.active);
  // "Chat" (the way back where it fills the window) puts it out of sight until something is opened.
  box.hidden = !active || (!!state.closed && alone());
  if (box.hidden || alone()) full = false;
  document.documentElement.classList.toggle('docked', !box.hidden);
  document.documentElement.classList.toggle('dock-full', full);
  on.resizeSide();
  if (!active) return;
  const one = shown.length === 1;
  // While its name is being typed the row stays as it is.
  if (!naming) refs.tabs.replaceChildren(...shown.map((i) => h('div', { class: `dock-tab${i.id === state.active ? ' on' : ''}${one ? ' one' : ''}`, role: 'tab', 'aria-selected': String(i.id === state.active), tabindex: '0', title: i.title || '',
    onclick: (e) => { if (i.id === state.active && i.rename && e.target.closest('.dock-tab-name')) { nameIt(i); return; } state.active = i.id; save(); draw(); }, onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); state.active = i.id; save(); draw(); } },
    ondblclick: () => setFull(!full), onauxclick: (e) => { if (e.button === 1) close(i.id); } },
  icon(i.icon || 'file'), h('span', { class: `dock-tab-name${i.rename && i.id === state.active ? ' can' : ''}`, title: i.rename && i.id === state.active ? 'Rename' : null }, i.title || 'Opening…'), i.pin ? icon('push-pin', 'dock-tab-pin') : null,
  one ? null : h('button', { class: 'dock-tab-x', type: 'button', title: 'Close', 'aria-label': `Close ${i.title || 'this'}`, onclick: (e) => { e.stopPropagation(); close(i.id); } }, icon('x')))));
  refs.more.hidden = !!active.pick || alone();
  refs.full.hidden = alone();
  refs.full.title = full ? 'Beside the chat' : 'Full size';
  refs.full.setAttribute('aria-label', refs.full.title);
  refs.full.replaceChildren(icon(full ? 'arrows-in-simple' : 'arrows-out-simple'));
  for (const [id, f] of frames) f.hidden = id !== active.id;
  frameFor(active).hidden = false;
  // Frames out of sight are let go past a few, oldest first: each holds a whole file. Never one with something unsaved.
  const idle = [...frames.keys()].filter((id) => id !== active.id && !unsaved.has(id));
  for (const id of idle.slice(0, Math.max(0, idle.length - 3))) { frames.get(id).remove(); frames.delete(id); }
  box.style.width = state.width && !narrow() && !full ? `${state.width}px` : '';
}
// A sheet's name is over it: a press on it changes it in place.
let naming = false;
function nameIt(item) {
  const at = refs.tabs.querySelector('.dock-tab.on .dock-tab-name');
  if (naming || !at || !item.rename) return;
  naming = true;
  const done = (keep) => {
    if (!naming) return;
    naming = false;
    const name = field.value.trim();
    if (keep && name && name !== item.title) { try { frames.get(item.id).contentWindow.beetleOpen.rename(name); item.title = name; save(); renamed(item); } catch { /* gone */ } }
    draw();
  };
  // The keyboard goes back to the cells: the browser took it out of them for the name, and doesn't put it back itself.
  const back = () => frames.get(item.id)?.contentDocument?.querySelector('.op-suite-frame')?.contentDocument?.querySelector('[data-testid="cell-input"]')?.focus();
  const field = h('input', { class: 'dock-name', value: item.title, 'aria-label': 'Name', maxlength: '200', spellcheck: 'false', onclick: (e) => e.stopPropagation(), ondblclick: (e) => e.stopPropagation(), onblur: () => done(true),
    onkeydown: (e) => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); done(true); back(); } if (e.key === 'Escape') { e.preventDefault(); done(false); back(); } } });
  at.replaceWith(field);
  field.focus();
  field.select();
}
// Full size keeps the list of chats and lies over the chat, which stays as it was under it.
function setFull(to) { full = to && !alone(); draw(); }
// Whether it lies over the chat. Esc: from there it goes beside it again, and from beside it the one in front closes as its × does.
export const covers = () => !!box && !box.hidden && (full || alone());
export function escape() {
  if (!box || box.hidden) return false;
  if (full) setFull(false);
  else if (alone()) { state.closed = true; draw(); }
  else close(state.active);
  return true;
}

// A document is itself whatever part of it a link points at.
const docOf = (hash) => { const c = /^u=/.test(hash) ? classify(new URLSearchParams(hash).get('u') || '', sites) : null; return c && ['write', 'calc'].includes(c.kind) && c.what === 'doc' ? `${c.kind} ${c.id} ${c.copy || ''}` : hash; };
function add(hash, { title = '', icon: ic = 'file', pick = false, fresh = false } = {}) {
  const same = state.items.find((i) => docOf(i.hash) === docOf(hash) && !i.pick && !pick && (!i.pin || i.pin === chatNow()));
  if (same) {
    // The same document, at another place in it (a tab, a comment): it goes there.
    if (same.hash !== hash && /%3F/i.test(hash) && !unsaved.has(same.id)) { same.hash = hash; frames.get(same.id)?.remove(); frames.delete(same.id); }
    state.active = same.id; state.closed = false; save(); draw(); return same;
  }
  const item = { id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, hash, title, icon: ic, pin: null, pick, fresh };
  const shown = visible().filter((i) => !i.pick);
  if (state.items.length >= MAX_ITEMS) drop((shown.find((i) => !unsaved.has(i.id)) || shown[0] || state.items[0]).id);
  state.items.push(item);
  state.active = item.id;
  state.closed = false;
  save();
  draw();
  return item;
}
// Closed at once. What was typed a moment ago is still on its way to being saved: the page stays, out of
// sight, until it is, and comes back if it can't be.
function close(id) {
  const item = state.items.find((i) => i.id === id);
  const frame = frames.get(id);
  try { frame?.contentWindow.beetleOpen?.act('flush'); } catch { /* not up yet */ }      // a cell still being typed in is kept
  if (!item || !frame || !unsaved.has(id)) { drop(id); save(); draw(); return; }
  frame.hidden = true;
  frames.delete(id);
  state.items = state.items.filter((i) => i !== item);
  save();
  draw();
  const t0 = Date.now();
  const wait = setInterval(() => {
    if (!unsaved.has(id)) { clearInterval(wait); frame.remove(); return; }
    if (Date.now() - t0 < 6000) return;
    clearInterval(wait);
    frames.set(id, frame);
    state.items.push(item);
    state.active = id;
    state.closed = false;
    save();
    draw();
    toast(`“${item.title}” has changes that aren’t saved yet.`, 'bad', { action: { label: 'Close anyway', run: () => { unsaved.delete(id); close(id); } } });
  }, 100);
}

// A window of its own. Answers false when the browser would not open one.
function popOut(hash, id = '') {
  const w = Math.min(1280, Math.max(720, Math.round(screen.availWidth * 0.7)));
  const hgt = Math.min(900, Math.max(520, Math.round(screen.availHeight * 0.8)));
  const win = window.open(`${whose.as('/open/')}#${hash}&win=1`, `beetle-open-${id || Date.now().toString(36)}`, `popup,width=${w},height=${hgt}`);
  return !!win;
}

// ---------- what opens where ----------
const hashOf = (link) => `u=${enc(link)}`;
const ICONS = { briefcase: 'briefcase', write: 'pencil-simple-line', calc: 'table' };
// What a chat's card said a link is called: it is there from the first moment it is opened.
export function named(link, title) { const c = classify(String(link || ''), sites); if (c && title && ['write', 'calc'].includes(c.kind)) names.set(c.web, String(title).slice(0, 200)); }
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
    measure.feature('open_file');
    add(`m=${ref[1]}&n=${enc(name)}&t=${enc(String(what.mime || '').slice(0, 100))}&s=${Number.isFinite(what.size) ? what.size : ''}`, { title: name });
    return true;
  }
  const c = classify(String(what || ''), sites);
  if (c && stateOf(c.kind) === 'denied') return false;
  const how = c && stateOf(c.kind) === 'not_asked' ? 'viewer' : opensAs(c);
  if (how === 'viewer') { const doc = c.kind === 'write' || c.kind === 'calc'; add(hashOf(c.web), { title: names.get(c.web) || (doc ? '' : c.name) || '', icon: ICONS[c.kind] || 'file' }); return true; }
  if (how === 'chat') {
    if (c.kind === 'beetle') { location.hash = c.hash; return true; }
    // A Silicon DM chat is the same chat here, when this Beetle has it.
    const it = (on.items?.() || []).find((x) => (c.what === 'chat' ? x.cid === c.id : c.what === 'person' && (x.id === c.id || x.peer === c.id)));
    if (it) { on.go(it.cid ? `#/c/${enc(it.cid)}` : `#/s/${enc(it.handle)}`); return true; }
    return false;
  }
  return false;
}
// A new document or sheet, open beside the chat with its name ready to be typed. Answers its link.
export async function make(kind) {
  if (!box || !['write', 'calc'].includes(kind)) return null;
  const got = await api(kind === 'write' ? '/api/open/suite/write/v1/docs' : '/api/open/suite/calc/v1/sheets', { method: 'POST', body: { title: 'Untitled' } });
  const link = `${sites[kind]}/${kind === 'write' ? 'd' : 's'}/${enc(got.id)}`;
  add(hashOf(link), { icon: ICONS[kind], fresh: true });
  return link;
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

// The chats to pick from, whoever is on screen first.
function chatPicker() {
  const picked = new Set();
  const now = itemNow();
  const all = (on.items?.() || []).filter((it) => (it.handle ? !it.stage || it.stage === 'deployed' : !!it.cid));
  if (now && all.includes(now)) { all.unshift(...all.splice(all.indexOf(now), 1)); picked.add(now.key); }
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
  return { node: h('div', { class: 'pick' }, all.length > 8 ? search : null, list), chosen: () => all.filter((it) => picked.has(it.key)) };
}
const say = (it, text) => api(it.handle ? `/api/silicons/${enc(it.handle)}/chat` : `/api/chats/${enc(it.cid)}/chat`, { method: 'POST', body: { text, ...(it.handle ? { model: '' } : {}), attachments: [] } });
async function sendAll(to, text) {
  if (!to.length) { toast('Choose a chat first.'); return false; }
  const sent = await Promise.allSettled(to.map((it) => say(it, text)));
  const failed = sent.filter((s) => s.status === 'rejected');
  if (failed.length) toast(`Sent to ${to.length - failed.length} of ${to.length} chats. ${failed[0].reason?.message || ''}`, 'bad');
  else toast(to.length > 1 ? `Sent to ${to.length} chats` : 'Sent', 'good');
  return true;
}
const short = (title) => (title.length > 40 ? `${title.slice(0, 39)}…` : title);

// ---------- who can open what is sent ----------
// A document is only for whoever it is shared with, and a link in a chat shares nothing. What is known
// of who may open `link`, when this carbon may change it and not everyone can already; else null.
async function sharingOf(link) {
  const c = classify(link, sites);
  if (!c || !['write', 'calc'].includes(c.kind) || c.what !== 'doc') return null;
  const a = await api(`/api/open/access?u=${enc(c.web)}`).catch(() => null);
  return a && a.can?.share && !a.link.on ? { link: c.web, have: new Set([a.owner?.id, ...a.shares.map((x) => x.who.id)]) } : null;
}
const letIn = (link, ids, level) => Promise.all(ids.map((to) => api('/api/open/access', { method: 'POST', body: { u: link, to, level } })));
const idsIn = async (it) => (it.id && /^(si|c):/.test(it.id) ? [it.id] : it.cid ? (await api(`/api/chats/${enc(it.cid)}`)).members.filter((m) => !m.me).map((m) => m.id) : []);
// A message just went into a chat: if it links a document they can't open, one press lets them in.
export async function sent(it, text) {
  const links = it?.id ? [...new Set(String(text || '').match(/https:\/\/[^\s<>()]+/g))] : [];
  const shut = (await Promise.all(links.map(sharingOf))).filter((s) => s && !s.have.has(it.id));
  if (!shut.length) return;
  const let_ = () => Promise.all(shut.map((s) => letIn(s.link, [it.id], 'editor'))).then(() => toast(`${it.title} can edit it now`, 'good'), (e) => toast(e.message || 'That didn’t work.', 'bad'));
  toast(`${it.title} can’t open that yet.`, '', { action: { label: 'Let them edit', run: let_ } });
}

// Sends a link into chats the carbon picks, and lets the people there open it.
function shareTo(link, title) {
  const picker = chatPicker();
  const level = h('select', { class: 'select dock-level', 'aria-label': 'What they can do' }, h('option', { value: 'editor' }, 'They can edit'), h('option', { value: 'viewer' }, 'They can view'), h('option', { value: '' }, 'Don’t change who can open it'));
  let sharing = null;
  level.hidden = true;
  sharingOf(link).then((s) => { sharing = s; level.hidden = !s; });
  return modal({
    title: title ? `Send “${short(title)}”` : 'Send in a chat',
    body: h('div', {}, picker.node, level),
    actions: [{ label: 'Cancel' }, { label: 'Send', kind: 'primary', run: async () => {
      const to = picker.chosen();
      if (to.length && sharing && level.value) {
        const ids = [...new Set((await Promise.all(to.map(idsIn))).flat())].filter((id) => !sharing.have.has(id));
        await letIn(sharing.link, ids, level.value);
      }
      return sendAll(to, link);
    } }],
  });
}
// Asks someone in a chat to share it, or to let them edit it.
function askFor(link, title, what) {
  const picker = chatPicker();
  const text = h('textarea', { class: 'textarea', rows: '2', 'aria-label': 'Message' });
  text.value = what === 'edit' ? `Could you let me edit ${title ? `“${title}”` : 'this'}?` : 'Could you share this with me?';
  return modal({
    title: what === 'edit' ? 'Ask to edit' : 'Ask for access',
    body: h('div', { class: 'dock-ask' }, text, picker.node),
    actions: [{ label: 'Cancel' }, { label: 'Send', kind: 'primary', run: () => sendAll(picker.chosen(), `${text.value.trim()}\n${link}`.trim()) }],
  });
}

// Named after its link was sent: the card in the chat asks again, once the name has been saved.
let retitled = 0;
function renamed(item) {
  const link = new URLSearchParams(item.hash).get('u');
  clearTimeout(retitled);
  if (link) retitled = setTimeout(() => { const it = itemNow(); if (it) on.renamed?.(it.key, link); }, 2000);
}

// ---------- what the viewer pages say ----------
function heard(e) {
  if (e.origin !== location.origin || e.data?.beetleOpen !== 1) return;
  const m = e.data;
  if (m.type === 'unsaved' && !m.on) unsaved.delete(m.id);        // one already closed, saved now
  const item = state.items.find((i) => frames.get(i.id)?.contentWindow === e.source);
  if (!item) return;
  if (m.type === 'ready' || m.type === 'title') {
    const title = String(m.title || '').slice(0, 200);
    const ic = /^[a-z0-9-]{1,40}$/.test(m.icon || '') ? m.icon : item.icon;
    if (m.depth > 1) return;                                       // a thing opened inside it: the tab keeps its own name
    if (title !== item.title && item.told) renamed(item);
    item.told = true;
    if (title === item.title && ic === item.icon && !!m.rename === !!item.rename) return;
    item.title = title; item.icon = ic; item.rename = !!m.rename;
    frames.get(item.id).title = title || 'Preview';
    save(); draw();
  } else if (m.type === 'link') {
    const href = String(m.href || '');
    if (/^https?:\/\//i.test(href) && !open(href)) window.open(href, '_blank', 'noopener,noreferrer');
    else if (/^mailto:/i.test(href)) window.open(href, '_blank', 'noopener,noreferrer');
  } else if (m.type === 'share') shareTo(String(m.link || ''), String(m.title || ''));
  else if (m.type === 'rename') { state.active = item.id; draw(); nameIt(item); }
  else if (m.type === 'ask') askFor(String(m.link || ''), String(m.title || ''), m.what);
  else if (m.type === 'unsaved') { if (m.on) unsaved.add(item.id); else unsaved.delete(item.id); }
  else if (m.type === 'escape') on.escape();
  else if (m.type === 'picked' && picking?.id === item.id) { const p = picking; picking = null; p.done(String(m.link || '') || null); close(item.id); }
  else if (m.type === 'close') {
    close(item.id);
    const c = m.why === 'trashed' ? classify(String(m.link || ''), sites) : null;
    if (c?.id) toast(`“${short(String(m.title || 'It'))}” is in the trash`, '', { action: { label: 'Undo', run: () => api(`/api/open/suite/${c.kind}/v1/${c.kind === 'write' ? 'docs' : 'sheets'}/${enc(c.id)}/restore`, { method: 'POST', body: {} }).then(() => open(c.web)) } });
  }
}

// ---------- the box ----------
function build() {
  refs.tabs = h('div', { class: 'dock-tabs', role: 'tablist', 'aria-label': 'Open here' });
  const active = () => state.items.find((i) => i.id === state.active);
  refs.full = h('button', { class: 'btn ghost icon sm', type: 'button', onclick: () => setFull(!full) });
  refs.more = h('button', { class: 'btn ghost icon sm', type: 'button', title: 'More', 'aria-label': 'More', 'aria-haspopup': 'menu', onclick: (e) => {
    const item = active();
    if (!item) return;
    const here = chatNow();
    menu(e.currentTarget, [
      item.pin ? { icon: 'push-pin-slash', label: 'Show with every chat', run: () => { item.pin = null; save(); draw(); } } : here ? { icon: 'push-pin', label: 'Keep with this chat', run: () => { item.pin = here; save(); draw(); } } : null,
      { icon: 'app-window', label: 'Open in its own window', run: () => { if (popOut(`${item.hash}${/^u=/.test(item.hash) && item.title ? `&n=${enc(item.title)}` : ''}`, item.id)) close(item.id); else toast('Your browser stopped the window from opening.'); } },
      visible().length > 1 ? { icon: 'x', label: 'Close all', run: () => { for (const i of visible()) close(i.id); } } : null,
    ]);
  } }, icon('dots-three'));
  refs.shut = h('button', { class: 'btn ghost icon sm', type: 'button', title: 'Close', 'aria-label': 'Close', onclick: () => { const item = active(); if (item) close(item.id); } }, icon('x'));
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
    h('header', { class: 'dock-head' }, refs.back, refs.tabs, h('div', { class: 'dock-acts' }, refs.full, refs.more, refs.shut)), refs.body);
}

// What was left open from an app they have since said no to, or what now opens on the web, is not shown again.
function dropDenied() {
  const gone = (i) => {
    if (i.hash.startsWith('browse=')) return stateOf('briefcase') === 'denied';
    if (!i.hash.startsWith('u=')) return false;
    const c = classify(new URLSearchParams(i.hash).get('u') || '', sites);
    return opensAs(c) !== 'viewer' || stateOf(c.kind) === 'denied';
  };
  const out = state.items.filter(gone);
  if (!out.length) return;
  for (const i of out) drop(i.id);
  save();
  draw();
}

function ask() { known = api('/api/open/sites').then((got) => { sites = sitesFrom({ ...got.sites, beetle: location.origin }); states = got.access || {}; dropDenied(); }).catch(() => {}); }

// Another account takes the page over: what was open beside its chats is remembered for it, and put away. A page with
// something typed that isn't saved yet stays, out of sight, until it is: it is that account's own, whoever has the window.
whose.onSwitch(() => {
  if (!on) return;
  if (picking) { picking.done(null); picking = null; }
  for (const [id, f] of frames) {
    try { f.contentWindow.beetleOpen?.act('flush'); } catch { /* not up yet */ }
    if (!unsaved.has(id)) { f.remove(); continue; }
    f.hidden = true;
    const wait = setInterval(() => { if (!unsaved.has(id)) { clearInterval(wait); f.remove(); } }, 500);
  }
  frames.clear();
  names.clear();
  states = {};
  state = { items: [], active: '', width: 0 };
  full = false;
  draw();
});

// app.js starts it once the carbon is known, and again for each account: { root, items, picOf, go, me }.
export function start(given) {
  if (on) { on = given; load(); if (alone()) state.closed = true; if (!box.isConnected) on.root.append(box); draw(); ask(); return; }
  on = given;
  build();
  load();
  if (alone()) state.closed = true;               // a phone starts with the chat, not with what was read last
  on.root.append(box);
  // The shell draws #app again now and then (app.js renderShell): the side window goes back in.
  new MutationObserver(() => { if (box.parentElement !== on.root || on.root.lastElementChild !== box) on.root.append(box); }).observe(on.root, { childList: true });
  window.addEventListener('message', heard);
  window.addEventListener('resize', draw);
  // Another chat: what is kept with it comes to the front. What lay over the chat makes way for it.
  window.addEventListener('hashchange', () => { const kept = state.items.filter((i) => i.pin && i.pin === chatNow()).pop(); if (kept) state.active = kept.id; full = false; if (alone()) state.closed = true; draw(); });
  on.root.addEventListener('click', (e) => { if (full && e.target.closest?.('.side .chat-row, .side a[href^="#/"]')) setFull(false); });
  // Who the chat beside it is with, for the sharing sheet in the viewer (open.js).
  window.beetleHere = () => { const it = itemNow(); return it?.id ? { id: it.id, uuid: it.uuid, name: it.title, pfp: it.pfp, seed: it.seed } : null; };
  channel?.addEventListener('message', (e) => {
    const m = e.data || {};
    if (m.as && m.as !== whose.account()) return;                  // from a window of another account
    if (m.type === 'attach' && typeof m.hash === 'string' && /^(u|m|browse)=/.test(m.hash)) { add(m.hash.replace(/&?(id|win)=[^&]*/g, ''), { title: String(m.title || ''), icon: /^[a-z0-9-]{1,40}$/.test(m.icon || '') ? m.icon : 'file' }); channel.postMessage({ type: 'attached' }); window.focus(); }
    if (m.type === 'share' && typeof m.link === 'string' && document.visibilityState === 'visible') shareTo(m.link, String(m.title || ''));
  });
  ask();
  draw();
}
