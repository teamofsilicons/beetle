// The viewer page (/open/): one thing opened inside Beetle. See docs/open-natively.md.
//
// What to open is in the address after the #:
//   u=<link>&n=&new=1        any link Beetle understands (links.js): a Briefcase file or folder, a
//                            Write document, a Calc sheet, a file on the web; its name if it is
//                            known; new=1: just made, so it starts at its title
//   m=<ref>&n=&t=&s=         a file sent in a chat (the sealed name /api/media takes), with its
//                            name, type and size
//   browse=1                 Briefcase, from the top;  pick=1  …to choose a file to send
//   bare=1                   no bar of its own: the phone app's sheet draws one (see the bridge below)
//   theme=light|dark|auto    auto follows the device; the web app is light
//   win=1                    a window of its own, with "Attach back";  id=<n>  the side window's name for it
//
// The bridge, for whatever holds this page (the side window, a phone's web view):
//   page -> holder   { beetleOpen: 1, type, … }   ready and title { title, sub, icon, kind, web, site,
//                                                   download, depth, actions: [{ id, label, icon, primary?, disabled? }] }
//                                                 link { href }   close { why?, link?, title? }
//                                                 share { link, title }  picked { link, name }
//                                                 external { url }       save { url, name }
//                                                 ask { link, title, what: 'open' | 'edit' }   unsaved { on }
//     to window.parent (same origin only), webkit.messageHandlers.beetleOpen, and BeetleOpen.postMessage(json)
//   holder -> page   window.beetleOpen.act('download' | 'external' | 'share' | 'back' | 'do:<an action's id>' | 'theme:dark' …)
import * as whose from '../whose.js';        // first: ?as= in the address says whose account this is opened for
import { classify, sitesFrom, SITE_NAMES, opensAs } from './links.js';
import { kindOf, sizeText } from './kinds.js';
import { suiteView, canRun, APPS } from './suite-view.js';
import { accessCard } from './access-view.js';
import { files, answerPart, warmKind, sparing, WARM_MOST } from './files.js';
import '../tab/float.js';                  // where everything that floats goes: always whole in the window

const float = globalThis.beetleFloat;
const root = document.getElementById('open');
const params = new URLSearchParams(location.hash.slice(1));
const bare = params.get('bare') === '1';
const own = params.get('win') === '1';
const framed = window.parent !== window;
const theme = ['dark', 'light', 'auto'].includes(params.get('theme')) ? params.get('theme') : bare ? 'auto' : 'light';
document.documentElement.dataset.theme = theme;
document.documentElement.classList.toggle('bare', bare);
document.documentElement.classList.toggle('framed', framed);

// ---------- small things ----------
function el(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  if (tag === 'textarea' || tag === 'input') n.setAttribute('autocorrect', 'off'); // words stay as typed
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') n.className = v;
    else if (k.startsWith('on') && typeof v === 'function') n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v === true ? '' : String(v));
  }
  for (const kid of kids.flat(Infinity)) if (kid !== null && kid !== undefined && kid !== false) n.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  return n;
}
const ic = (name) => el('i', { class: `ph ph-${name}`, 'aria-hidden': 'true' });
const btn = (icon, label, onclick, more = {}) => el('button', { type: 'button', class: 'op-btn', title: label, 'aria-label': label, onclick, ...more }, ic(icon));
const textBtn = (label, onclick, cls = '', icon = '') => el('button', { type: 'button', class: `op-text-btn ${cls}`.trim(), onclick }, icon ? ic(icon) : null, label);
const enc = encodeURIComponent;

class ApiError extends Error {
  constructor(status, data) { super(data?.error?.message || 'Beetle could not be reached.'); this.status = status; this.code = data?.error?.code || ''; this.hint = data?.error?.hint || ''; this.details = data?.error?.details || null; }
}
async function api(path, { method = 'GET', body } = {}) {
  let res;
  try { res = await fetch(path, { method, headers: body !== undefined ? { 'Content-Type': 'application/json' } : {}, body: body !== undefined ? JSON.stringify(body) : undefined, credentials: 'same-origin' }); } catch { throw new ApiError(0); }
  let data = null;
  try { data = await res.json(); } catch { /* not JSON */ }
  if (!res.ok) throw new ApiError(res.status, data);
  return data;
}
let toastTimer = 0;
function toast(text) {
  document.querySelector('.op-toast')?.remove();
  const t = el('div', { class: 'op-toast', role: 'status' }, text);
  float(t, null, { side: 'bottom', edge: 16, from: 64 });
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.remove(), 2600);
}
async function copy(text, said = 'Link copied') {
  try { await navigator.clipboard.writeText(text); toast(said); } catch { tell('copy', { text }); toast(said); }
}

// ---------- the bridge ----------
// Someone is at it: Beetle's page hears no input inside a frame (web/here.js), nor this one what its stage hears.
let usedAt = 0;
const used = () => { if (!framed || Date.now() - usedAt < 5000) return; usedAt = Date.now(); window.parent.postMessage({ beetle: 1, used: true }, '*'); };
for (const name of ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart']) window.addEventListener(name, used, { passive: true, capture: true });
function tell(type, more = {}) {
  const msg = { beetleOpen: 1, type, id: params.get('id') || '', ...more };
  if (framed) { try { window.parent.postMessage(msg, location.origin); } catch { /* not ours */ } return; }
  // A phone app hears only this page, the web view's main frame; the stage (stage.html), where a
  // file is read, never speaks to the app and has no need to.
  try { window.webkit?.messageHandlers?.beetleOpen?.postMessage(msg); } catch { /* not in an iPhone app */ }
  try { window.BeetleOpen?.postMessage(JSON.stringify(msg)); } catch { /* not in an Android app */ }
}
const held = framed || bare || !!window.BeetleOpen || !!window.webkit?.messageHandlers?.beetleOpen;
const channel = 'BroadcastChannel' in window ? new BroadcastChannel('beetle-open') : null;

// A link inside something shown: the holder decides (Beetle may open it natively); alone, a new tab.
function follow(href) {
  if (!/^(https?:|mailto:)/i.test(href)) return;
  if (framed || bare) tell('link', { href });
  else if (/^https?:/i.test(href) && opensAs(classify(href, sites)) === 'viewer') go({ u: href });
  else window.open(href, '_blank', 'noopener,noreferrer');
}
function external(url) {
  if (bare) tell('external', { url });
  else window.open(url, '_blank', 'noopener,noreferrer');
}
function save(url, name) {
  if (bare) { tell('save', { url: new URL(url, location.origin).href, name }); return; }
  const a = el('a', { href: url, download: name || '' });
  document.body.append(a);
  a.click();
  a.remove();
}

// ---------- the frame of the page: a bar, and views one over another ----------
let sites = sitesFrom();
let may = {};                              // what this sign-in may use: app -> 'allowed' | 'not_asked' | 'denied'
const stack = [];                          // views: { title, sub, icon, node, actions, web, site, download, onShow }
const head = el('header', { class: 'op-head' });
const body = el('main', { class: 'op-body' });
root.append(head, body);

function draw() {
  const v = stack[stack.length - 1];
  if (!v) return;
  const acts = [];
  if (v.actions) acts.push(...v.actions());
  if (own && !v.noAttach) acts.push(btn('arrow-square-in', 'Attach back to Beetle', attachBack));
  // One bar: a front end that draws its own keeps it, and only these buttons go over its end.
  head.classList.toggle('over', !!v.over);
  head.replaceChildren(...(v.over ? [el('div', { class: 'op-acts' }, stack.length > 1 ? btn('caret-left', 'Back', back) : null, acts)] : [
    stack.length > 1 ? btn('caret-left', 'Back', back) : null,
    el('span', { class: 'op-icon' }, ic(v.icon || 'file')),
    el('div', { class: 'op-name' }, el('strong', { title: v.title || '' }, v.title || ''), v.sub ? el('span', {}, v.sub) : null),
    el('div', { class: 'op-acts' }, acts),
  ].filter(Boolean)));
  // A view under the one on top stays in the page, hidden: a frame taken out of the page comes
  // back empty, so going back to an archive's list or a document would show nothing.
  const kept = new Set(stack.map((s) => s.node));
  for (const n of [...body.children]) if (!kept.has(n)) n.remove();
  for (const s of stack) s.node.hidden = s !== v;
  if (v.node.parentNode !== body) body.append(v.node);
  document.title = v.title ? `${v.title} · Beetle` : 'Beetle';
  say();
  v.onShow?.();
}
// What the bar offers beyond what the bridge already carries (download, share, open in…, back):
// { id, label, icon, primary, disabled, run }. A holder that draws its own bar shows these and
// presses one with act('do:<id>').
const moreOf = (v) => (v?.more?.() || []).flat(Infinity).filter(Boolean);
let saidActions = '';
function say() {
  const v = stack[stack.length - 1];
  if (!v) return;
  const actions = moreOf(v).map((a) => ({ id: a.id, label: a.label, icon: a.icon, ...(a.primary ? { primary: true } : {}), ...(a.disabled ? { disabled: true } : {}) }));
  const key = JSON.stringify(actions);
  // `ready` the first time, and again whenever the actions are not what was last said.
  const type = (stack.length === 1 && !v.told) || key !== saidActions ? 'ready' : 'title';
  saidActions = key;
  tell(type, { title: v.title || '', sub: v.sub || '', icon: v.icon || 'file', kind: v.kind || '', web: v.web || '', site: v.site || '', download: v.download ? new URL(v.download, location.origin).href : '', depth: stack.length, actions, ...(v.rename ? { rename: true } : {}) });
  v.told = true;
}
const accessAct = (link, title) => ({ id: 'access', label: 'Who can open this', icon: 'users', run: () => accessSheet(link, title) });
function push(view) { stack.push(view); draw(); return view; }
function back() {
  if (stack.length < 2) { tell('close'); if (own) window.close(); return; }
  const gone = stack.pop();
  gone.onGone?.();
  draw();
}
function retitle(view, more) { Object.assign(view, more); if (stack[stack.length - 1] === view) { view.told = true; draw(); } }
// Everything is replaced: another thing is opened in this same page.
function go(target) {
  for (const n of document.querySelectorAll('.op-sheet-back, .op-menu')) n.remove();      // what was open over the last thing
  for (const v of stack.splice(0)) v.onGone?.();
  open(target);
}

// What the usual actions are for a thing with an address: save it, share it, open it where it lives.
function usual({ download, keep = null, name, web, site, share = true, access = false, title = '' }) {
  return () => [
    download ? btn('download-simple', 'Download', keep || (() => save(download, name))) : null,
    access ? btn('users', 'Who can open this', () => accessSheet(web, title || name)) : null,
    share && web ? btn('share-network', 'Share', (e) => shareMenu(e.currentTarget, web, title || name)) : null,
    web ? btn('arrow-square-out', site ? `Open in ${site}` : 'Open in your browser', () => external(web)) : null,
  ];
}

// A plain message in the middle: what went wrong, or what can't be shown, and what to do instead.
function card({ icon = 'file', title, text = '', hint = '', buttons = [], picture = '' }) {
  const mark = el('span', { class: 'op-card-icon' }, ic(icon));
  // What Briefcase drew of a file that can't be shown whole.
  return el('div', { class: 'op-card' }, picture ? el('img', { class: 'op-card-pic', alt: '', src: picture, onerror: (e) => e.target.replaceWith(mark) }) : mark, el('h2', {}, title), text ? el('p', {}, text) : null, hint ? el('p', { class: 'op-dim' }, hint) : null, buttons.length ? el('div', { class: 'op-card-btns' }, buttons) : null);
}
const waiting = (word = '') => el('div', { class: 'op-wait', role: 'status' }, el('span', { class: 'op-spin' }), word ? el('span', { class: 'op-wait-word' }, word) : null);
function failure(e, { web, site, retry } = {}) {
  // An app this sign-in can't use says which of the reasons it is: never asked, refused, not answering.
  if (e?.details?.app && e.details.state) return accessCard(access, e.details.app, e.details.state, { web, retry });
  const again = retry && (!e?.status || e.status >= 500);
  return card({
    icon: e?.status === 404 ? 'question' : 'warning-circle',
    title: e?.status === 404 ? 'Not found' : 'That didn’t open',
    text: e?.message || 'Something went wrong.', hint: e?.hint || '',
    buttons: [again ? textBtn('Try again', retry, 'primary', 'arrow-clockwise') : null, web ? textBtn(site ? `Open in ${site}` : 'Open in your browser', () => external(web), again ? '' : 'primary', 'arrow-square-out') : null],
  });
}
const access = { card, textBtn, external, framed, bare, tell };
// How much of a file has arrived: a bar when its size is known, a turning ring only when it isn't.
// Nothing is drawn for the first moment, so what opens at once opens without a flicker.
function loading(size = 0) {
  const fill = el('span', { class: 'op-load-fill' });
  const word = el('span', { class: 'op-wait-word' }, size ? sizeText(size) : '');
  const track = el('span', { class: 'op-load-bar', role: 'progressbar', 'aria-label': 'Opening', 'aria-valuemin': '0', 'aria-valuemax': '100' }, fill);
  const ring = el('span', { class: 'op-spin' });
  const node = el('div', { class: 'op-wait op-load', role: 'status' }, size ? track : ring, word);
  return {
    node,
    // `got` of `total` bytes are here.
    at(got, total) {
      if (total && !track.isConnected) ring.replaceWith(track);
      const part = total ? Math.min(1, got / total) : 0;
      fill.style.transform = `scaleX(${part})`;
      track.setAttribute('aria-valuenow', String(Math.round(part * 100)));
      word.textContent = total ? (got >= total ? sizeText(total) : `${sizeText(got)} of ${sizeText(total)}`) : got ? sizeText(got) : '';
    },
    say(text) { word.textContent = text; },
  };
}

// ---------- menus and sheets ----------
function menu(anchor, items) {
  document.querySelector('.op-menu')?.remove();
  const box = el('div', { class: 'op-menu', role: 'menu' });
  for (const it of items.filter(Boolean)) box.append(it === 'line' ? el('hr') : el('button', { type: 'button', role: 'menuitem', class: 'op-menu-item', onclick: () => { box.remove(); it.run(); } }, ic(it.icon), it.label));
  float(box, anchor, { align: 'end', gap: 4 });
  const shut = (e) => {
    if (e.type !== 'blur' && box.contains(e.target)) return;
    box.remove();
    document.removeEventListener('pointerdown', shut, true);
    window.removeEventListener('blur', shut);
  };
  document.addEventListener('pointerdown', shut, true);
  window.addEventListener('blur', shut);
}
function shareMenu(anchor, link, title) {
  menu(anchor, [
    held || channel ? { icon: 'chat-circle', label: 'Send in a chat', run: () => { if (framed || bare) tell('share', { link, title }); else channel?.postMessage({ type: 'share', as: whose.account(), link, title }); if (!framed && !bare) toast('Pick the chat in Beetle'); } } : null,
    { icon: 'link', label: 'Copy link', run: () => copy(link) },
  ]);
}
function sheet(title, node) {
  document.querySelector('.op-sheet-back')?.remove();
  const shut = () => backdrop.remove();
  const box = el('section', { class: 'op-sheet', role: 'dialog', 'aria-label': title }, el('header', {}, el('strong', {}, title), btn('x', 'Close', shut)), node);
  const backdrop = el('div', { class: 'op-sheet-back', onpointerdown: (e) => { if (e.target === backdrop) shut(); } }, box);
  document.body.append(backdrop);
  // In the middle, or at the foot of a narrow window.
  float(box, null, { get side() { return innerWidth <= 620 ? 'bottom' : 'center'; }, get edge() { return innerWidth <= 620 ? 0 : 16; } });
  backdrop.addEventListener('keydown', (e) => { if (e.key === 'Escape') shut(); });
  return { shut };
}

// Who can open it: the people it is shared with, adding one, and "anyone with the link". `more`: what
// only the document's own app offers (Write's and Calc's own sharing sheet).
const LEVEL_WORDS = { view: 'Can view', edit: 'Can edit', add: 'Can add', full: 'Can edit and add', viewer: 'Can view', commenter: 'Can comment', editor: 'Can edit' };
let knownPeople = null;
const everyone = () => (knownPeople ||= api('/api/people/mentions?q=').then((r) => r?.items || [], () => { knownPeople = null; return []; }));
// Whoever the chat beside this is with (dock.js): most likely who it is for.
const beside = () => { try { return (framed && window.parent.beetleHere?.()) || null; } catch { return null; } };
let avatar = null;                         // the face Beetle draws of someone (ui.js), once it is asked for
const face = (p) => (p.kind === 'email' ? el('span', { class: 'op-avatar' }, ic('envelope-simple')) : avatar({ id: p.id, uuid: p.uuid, displayName: p.name || p.id, pfp: p.pfp, seed: p.seed }));
function accessSheet(link, title, more = null) {
  const box = el('div', { class: 'op-access' }, waiting());
  const { shut } = sheet(title ? `Share “${title}”` : 'Share', box);
  const levelPick = (levels, at, onchange) => el('select', { class: 'op-select', 'aria-label': 'Access', onchange: (e) => onchange(e.target.value) }, levels.map((l) => el('option', { value: l, selected: l === at }, LEVEL_WORDS[l] || l)));
  const foot = (url) => el('div', { class: 'op-row op-foot' }, textBtn('Copy link', () => copy(url), '', 'link'), more ? textBtn('More options', () => { shut(); more(); }, 'plain') : null);
  let level = '';
  const load = async (focus = true) => {
    let a;
    try { a = await api(`/api/open/access?u=${enc(link)}`); } catch (e) { box.replaceChildren(el('p', { class: 'op-dim op-pad' }, e.status === 403 || e.status === 404 ? 'Only people who manage this can see who it is shared with.' : e.message), foot(link)); return; }
    const [all] = await Promise.all([everyone(), avatar || import('../ui.js').then((m) => { avatar = m.avatar; })]);
    const known = new Map(all.map((p) => [p.id, p]));
    const called = (who) => known.get(who.id)?.name || who.name || who.id;
    const busy = async (work) => { box.classList.add('busy'); try { await work(); await load(); } catch (e) { toast(e.message || 'That didn’t work.'); box.classList.remove('busy'); } };
    // Write and Calc are for working in together: Can edit is offered first there.
    level ||= a.levels.includes('editor') ? 'editor' : a.levels[0];
    const share = (who) => busy(async () => { await api('/api/open/access', { method: 'POST', body: { u: link, to: who, level } }); toast(`Shared with ${known.get(who)?.name || who}`); });
    const have = new Set([a.owner?.id, ...a.shares.map((s) => s.who.id)]);
    const with_ = beside();
    const others = [...(with_ ? [known.get(with_.id) || with_] : []), ...all.filter((p) => p.id !== with_?.id)].filter((p) => !have.has(p.id));
    const list = el('div', { class: 'op-suggest', role: 'listbox', 'aria-label': 'People you know' });
    const idLike = (t) => /^(?:c|si):\S+$|^\S+@\S+\.\S+$/i.test(t);
    let found = [];
    const offer = () => {
      const t = to.value.trim().toLowerCase();
      found = others.filter((p) => !t || `${p.name} ${p.id}`.toLowerCase().includes(t)).slice(0, t ? 5 : 3);
      list.replaceChildren(...found.map((p) => el('button', { type: 'button', role: 'option', class: 'op-entry', onclick: () => share(p.id) }, face(p), el('span', { class: 'op-entry-name' }, el('strong', {}, p.name || p.id), el('span', {}, p.id)), el('span', { class: 'op-suggest-do' }, 'Share'))));
      list.hidden = !found.length;
    };
    const to = el('input', { class: 'op-input', type: 'text', placeholder: 'Name, id or email', 'aria-label': 'Who to share with', autocapitalize: 'off', autocomplete: 'off', spellcheck: 'false', oninput: offer });
    const add = () => { const who = to.value.trim(); if (!who) return; if (idLike(who)) share(who); else if (found.length) share(found[0].id); else toast('Nobody you know by that name. Use their id or email.'); };
    to.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } });
    offer();
    const row = (s) => el('div', { class: 'op-row' }, face({ ...known.get(s.who.id), id: s.who.id, name: called(s.who), kind: s.who.kind }),
      el('div', { class: 'op-row-name' }, el('strong', {}, called(s.who)), el('span', {}, [called(s.who) !== s.who.id ? s.who.id : '', s.pending ? 'Invited' : '', s.inherited ? 'From its folder' : ''].filter(Boolean).join(' · '))),
      s.owner ? el('span', { class: 'op-dim' }, 'Owner') : s.inherited ? el('span', { class: 'op-dim' }, LEVEL_WORDS[s.level] || s.level) : levelPick(a.levels.includes(s.level) ? a.levels : [s.level, ...a.levels], s.level, (lv) => busy(() => api('/api/open/access', { method: 'POST', body: { u: link, grant: s.id, to: s.who.id, level: lv } }))),
      s.inherited || s.owner ? null : btn('x', `Remove ${called(s.who)}`, () => busy(() => api('/api/open/access', { method: 'DELETE', body: { u: link, grant: s.id } }))));
    const people = [a.owner?.id ? { who: a.owner, owner: true } : null, ...a.shares].filter(Boolean);
    const sw = el('button', { type: 'button', class: 'op-switch', role: 'switch', 'aria-checked': String(!!a.link.on), 'aria-label': 'Anyone with the link', disabled: a.link.canManage === false, onclick: () => busy(() => api('/api/open/link', { method: 'PUT', body: { u: link, on: !a.link.on, level: a.link.level } })) });
    box.classList.remove('busy');
    box.replaceChildren(
      el('div', { class: 'op-add' }, to, levelPick(a.levels, level, (lv) => { level = lv; }), textBtn('Share', add, 'primary')),
      list,
      el('div', { class: 'op-people' }, people.length ? people.map(row) : el('p', { class: 'op-dim op-pad' }, 'Only you so far.')),
      el('div', { class: 'op-row op-link-row' }, el('span', { class: 'op-avatar' }, ic('globe-simple')),
        el('div', { class: 'op-row-name' }, el('strong', {}, 'Anyone with the link'), el('span', {}, a.link.on ? (a.link.inherited ? 'On, from its folder' : LEVEL_WORDS[a.link.level] || 'Can view') : a.link.inherited ? 'On, from its folder' : 'Off')),
        a.link.on && a.linkLevels.length > 1 ? levelPick(a.linkLevels, a.link.level, (lv) => busy(() => api('/api/open/link', { method: 'PUT', body: { u: link, on: true, level: lv } }))) : null, sw),
      foot(a.link.url || link),
    );
    if (focus && matchMedia('(pointer: fine)').matches) to.focus();
  };
  load();
}

// ---------- a file ----------
// `f`: { name, mime, size, src } and, when it has an address, { web, site, canShare }. Or bytes
// already here (a file found inside another): { name, mime, buffer }.
function fileView(f) {
  const kind = kindOf(f.name, f.mime);
  const blobUrl = f.buffer ? URL.createObjectURL(new Blob([f.buffer], { type: 'application/octet-stream' })) : '';
  const download = f.buffer ? blobUrl : f.src ? `${f.src}${f.src.includes('?') ? '&' : '?'}download=1` : '';
  // Fetched once: the viewer, its Download button and the chat's card share one Load (files.js).
  const load = f.buffer || !f.src || kind.where === 'none' || kind.kind === 'video' || kind.kind === 'audio' ? null : files.get(f.src, { size: f.size || 0, most: kind.max });
  // What is already here is saved from here. A phone app saves by itself, from the address.
  const keep = () => {
    if (bare || !load?.done) { save(download, f.name); return; }
    const url = URL.createObjectURL(new Blob([load.buf], { type: 'application/octet-stream' }));
    save(url, f.name);
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  };
  const node = el('div', { class: `op-file op-kind-${kind.kind}` });
  const sub = () => [kind.word, sizeText(f.size ?? f.buffer?.byteLength)].filter(Boolean).join(' · ');
  const view = {
    title: f.name || 'File', sub: sub(), icon: kind.icon, kind: kind.kind, node, web: f.web || '', site: f.site || '', download, keep,
    actions: usual({ download, keep, name: f.name, web: f.web, site: f.site, share: !!f.web, access: !!f.manage, title: f.name }),
    more: () => [f.manage && f.web ? accessAct(f.web, f.name) : null],
    onGone: () => { if (blobUrl) URL.revokeObjectURL(blobUrl); },
  };
  const cant = (title, text) => node.replaceChildren(card({
    icon: kind.icon, title, text, hint: sub(), picture: f.thumb || '',
    buttons: [download ? textBtn('Download', keep, 'primary', 'download-simple') : null, f.web ? textBtn(f.site ? `Open in ${f.site}` : 'Open in your browser', () => external(f.web), '', 'arrow-square-out') : null],
  }));
  const size = f.size ?? f.buffer?.byteLength ?? null;

  if (kind.where === 'none') cant('No preview for this kind of file', 'Download it to open it on your device.');
  else if (size !== null && size > kind.max) cant('Too big to preview', `Beetle previews ${kind.word.toLowerCase()} files up to ${sizeText(kind.max)}.`);
  else if (kind.where === 'native') native(f, kind, node, cant, view, load);
  else staged(f, kind, node, cant, view, load);
  return view;
}

// Pictures, video and sound are the browser's own to draw.
function native(f, kind, node, cant, view, load) {
  const typed = (type) => (f.buffer ? URL.createObjectURL(new Blob([f.buffer], { type })) : '');
  if (kind.kind === 'video' || kind.kind === 'audio') {
    const type = /^(video|audio)\//.test(f.mime || '') ? f.mime : '';
    const m = el(kind.kind, { class: 'op-media', controls: true, playsinline: true, preload: 'metadata', poster: kind.kind === 'video' && f.thumb ? f.thumb : null, src: f.buffer ? typed(type || `${kind.kind}/mp4`) : f.src });
    m.addEventListener('error', () => cant('This can’t be played here', 'Download it to play it on your device.'));
    node.replaceChildren(kind.kind === 'audio' ? el('div', { class: 'op-audio' }, el('span', { class: 'op-card-icon' }, ic('music-notes')), el('strong', {}, f.name), m) : m);
    return;
  }
  const img = el('img', { class: 'op-pic', alt: f.name || 'Picture', draggable: 'false' });
  const box = el('div', { class: 'op-pic-box' }, img);
  const pct = el('button', { type: 'button', class: 'op-chip', title: 'Fit' });
  let zoom = 0;                            // 0 fits the window; else times the picture's own size
  const fit = () => Math.min(1, (box.clientWidth - 24) / (img.naturalWidth || 1), (box.clientHeight - 24) / (img.naturalHeight || 1));
  const apply = () => {
    const z = zoom || fit();
    img.style.width = `${Math.max(1, Math.round((img.naturalWidth || 1) * z))}px`;
    pct.textContent = `${Math.round(z * 100)}%`;
    box.classList.toggle('zoomed', !!zoom && z > fit());
  };
  const set = (z) => { zoom = z ? Math.max(0.05, Math.min(16, z)) : 0; apply(); };
  pct.addEventListener('click', () => set(0));
  let real = '';                           // the picture's own address, once all of it is here
  img.addEventListener('load', () => { node.replaceChildren(box, el('div', { class: 'op-bar', role: 'toolbar' }, btn('minus', 'Smaller', () => set((zoom || fit()) / 1.3)), pct, btn('plus', 'Bigger', () => set((zoom || fit()) * 1.3)))); apply(); });
  // One this browser can't draw (HEIC, outside Safari): Briefcase's small picture of it is better than none.
  img.addEventListener('error', () => {
    if (f.thumb && img.src !== new URL(f.thumb, location.href).href) { img.src = f.thumb; toast('A small picture of it: this browser can’t draw the whole one.'); return; }
    cant('This picture can’t be shown here', 'Download it to open it on your device.');
  });
  img.addEventListener('dblclick', () => set(zoom ? 0 : 1));
  box.addEventListener('wheel', (e) => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); set((zoom || fit()) * (e.deltaY < 0 ? 1.15 : 1 / 1.15)); } }, { passive: false });
  new ResizeObserver(() => { if (!zoom) apply(); }).observe(box);
  // Bigger than the window: it is moved by dragging it. Two fingers on it make it bigger or smaller.
  const down = new Map();
  let apart = 0;
  const far = () => { const [a, b] = [...down.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
  box.addEventListener('pointerdown', (e) => {
    down.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (down.size === 2) apart = far();
    if (e.pointerType === 'mouse' && box.classList.contains('zoomed')) { box.setPointerCapture(e.pointerId); box.classList.add('held'); }
  });
  box.addEventListener('pointermove', (e) => {
    const was = down.get(e.pointerId);
    if (!was) return;
    if (e.pointerType === 'mouse') { if (box.classList.contains('held')) { box.scrollLeft -= e.clientX - was.x; box.scrollTop -= e.clientY - was.y; } }
    down.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (down.size !== 2 || !apart) return;
    const now = far();
    const [a, b] = [...down.values()];
    const r = box.getBoundingClientRect();
    const at = { x: (a.x + b.x) / 2 - r.left, y: (a.y + b.y) / 2 - r.top };
    const old = zoom || fit();
    set(old * now / apart);
    // What is under the fingers stays under them.
    const k = (zoom || fit()) / old;
    box.scrollLeft = (box.scrollLeft + at.x) * k - at.x;
    box.scrollTop = (box.scrollTop + at.y) * k - at.y;
    apart = now;
  });
  for (const type of ['pointerup', 'pointercancel']) box.addEventListener(type, (e) => { down.delete(e.pointerId); apart = 0; box.classList.remove('held'); });
  box.addEventListener('touchmove', (e) => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });
  // A drawing (SVG) is only ever shown as a picture, which runs nothing in it.
  const type = kind.ext === 'svg' ? 'image/svg+xml' : f.mime && /^image\//.test(f.mime) ? f.mime : `image/${kind.ext === 'jpg' ? 'jpeg' : kind.ext || 'png'}`;
  const show = (bytes) => { real = URL.createObjectURL(new Blob([bytes], { type })); img.src = real; };
  view.onGone = ((was) => () => { was?.(); if (real) URL.revokeObjectURL(real); })(view.onGone);
  if (f.buffer) { node.replaceChildren(waiting()); show(f.buffer); return; }
  // The small one the card already had stands in for it while the rest arrives.
  const bar = loading(f.size);
  node.replaceChildren(bar.node);
  // Of a picture that isn't big the small one may be the picture itself: only shown if the browser has it already.
  if (f.thumb && f.thumb !== f.src && kind.ext !== 'svg' && !load.done) {
    fetch(f.thumb, { credentials: 'same-origin', mode: 'same-origin', cache: f.size > 3 * 1048576 ? 'default' : 'only-if-cached' }).then((r) => (r.ok ? r.blob() : null)).then((b) => {
      if (!b || !bar.node.isConnected) return;
      const url = URL.createObjectURL(b);
      node.prepend(el('img', { class: 'op-pic-soon', alt: '', src: url, onload: () => URL.revokeObjectURL(url) }));
      bar.node.classList.add('low');
    }).catch(() => {});
  }
  fetched(load, bar, view).then(show, (e) => { if (e.gone) return; if (e.tooBig) cant('Too big to preview', ''); else node.replaceChildren(failure(e, { web: f.web, site: f.site, retry: () => native(f, kind, node, cant, view, load) })); });
}
// All of a file, with `bar` saying how much of it is here.
async function fetched(load, bar, view) {
  const stop = load.watch(() => bar?.at(load.got, load.total));
  const left = new AbortController();
  view.onGone = ((was) => () => { was?.(); left.abort(); stop(); })(view.onGone);
  if (load.got) bar?.at(load.got, load.total);
  try { return await load.all(left.signal); } finally { stop(); }
}

// Everything else is drawn in the stage: a frame with no origin, which can reach nothing of Beetle's.
function stageFrame(node, onMessage) {
  const frame = document.createElement('iframe');
  frame.className = 'op-stage';
  frame.setAttribute('sandbox', 'allow-scripts');
  frame.setAttribute('referrerpolicy', 'no-referrer');
  frame.setAttribute('title', 'Preview');
  frame.setAttribute('allow', 'fullscreen');
  const hear = (e) => {
    if (e.source !== frame.contentWindow || e.data?.beetleStage !== 1) return;
    if (e.data.type === 'used') used(); else if (e.data.type === 'part') answerPart(frame, e.data); else onMessage(e.data);
  };
  window.addEventListener('message', hear);
  frame.src = '/open/stage.html';
  node.append(frame);
  return { frame, send: (msg, transfer = []) => frame.contentWindow?.postMessage({ beetleStage: 1, ...msg }, '*', transfer), end: () => window.removeEventListener('message', hear) };
}
// Up to this much of a PDF is read through while its first pages are drawn; of a bigger one only the
// parts that are looked at are fetched.
const READ_THROUGH = 24e6;
function staged(f, kind, node, cant, view, load, data = null) {
  const bar = loading(f.size || f.buffer?.byteLength || 0);
  node.replaceChildren(bar.node);
  // The frame, and the library that draws this kind, get ready while the file is on its way.
  const thin = el('span', { class: 'op-thin', 'aria-hidden': 'true' });
  let shown = false;
  let over = false;
  let ready = null;
  const up = new Promise((ok) => { ready = ok; });
  const file = { kind: kind.kind, name: f.name, ext: kind.ext, mime: f.mime || '' };
  const feeding = kind.kind === 'pdf' && load && !load.done && load.total > 0;
  const lost = (e) => {
    if (over) return;
    over = true;
    stage.end();
    if (e.tooBig) cant('Too big to preview', `Beetle previews ${kind.word.toLowerCase()} files up to ${sizeText(kind.max)}.`);
    else node.replaceChildren(failure(e, { web: f.web, site: f.site, retry: () => staged(f, kind, node, cant, view, load, data) }));
  };
  const stage = stageFrame(node, (msg) => {
    if (msg.type === 'ready') ready();
    else if (msg.type === 'shown') { shown = true; bar.node.remove(); stage.frame.classList.add('on'); if (feeding && !load.done && whole) node.append(thin); }
    else if (msg.type === 'failed') { over = true; stage.end(); cant('This file can’t be shown', msg.message || ''); }
    else if (msg.type === 'link') follow(String(msg.href || ''));
    else if (msg.type === 'inner' && msg.buffer instanceof ArrayBuffer) push(fileView({ name: String(msg.name || 'file').slice(0, 200), mime: String(msg.mime || ''), buffer: msg.buffer }));
    else if (msg.type === 'want' && feeding && msg.from >= 0 && msg.to > msg.from && msg.to <= load.total + 262144) {
      load.range(msg.from, msg.to).then((part) => { const buffer = part.slice().buffer; stage.send({ type: 'bytes', from: msg.from, buffer }, [buffer]); }, lost);
    }
  });
  view.act = (what) => stage.send({ type: 'act', what });
  up.then(() => stage.send({ type: 'prepare', kind: kind.kind }));
  const slow = setTimeout(() => { if (!shown && !over && (!load || load.done)) bar.say('Still opening…'); }, 12000);
  view.onGone = ((was) => () => { was?.(); over = true; clearTimeout(slow); stage.end(); })(view.onGone);
  const whole = feeding && load.total <= READ_THROUGH;

  if (feeding) {
    let sent = 0;
    const length = load.total;
    const more = () => {
      // It was replaced since its card was made: half of one and half of the other is no PDF.
      if (load.total !== length) { stop(); lost(Object.assign(new Error('That file changed a moment ago.'), { status: 409, hint: 'Close it and open it again.' })); return; }
      if (!shown) bar.at(load.held, load.total);
      if (!whole || over) return;
      thin.style.transform = `scaleX(${load.got / load.total})`;
      if (load.got > sent) { const buffer = load.buf.slice(sent, load.got).buffer; sent = load.got; stage.send({ type: 'more', buffer }, [buffer]); }
      if (load.done) { stop(); stage.send({ type: 'end' }); thin.remove(); }
    };
    const stop = load.watch(() => up.then(more));
    const left = new AbortController();
    view.onGone = ((was) => () => { was?.(); left.abort(); stop(); })(view.onGone);
    if (whole) load.all(left.signal).then(() => up.then(more), lost);
    up.then(() => { stage.send({ type: 'show', file, theme, feed: { length, whole } }); more(); });
    return;
  }
  (data ? Promise.resolve(new ArrayBuffer(0)) : f.buffer ? Promise.resolve(f.buffer) : fetched(load, bar, view)).then(async (got) => {
    await up;
    if (over) return;
    // A copy: what is kept stays kept.
    const buffer = got instanceof ArrayBuffer ? got.slice(0) : got.slice().buffer;
    stage.send({ type: 'show', file, buffer, theme, data }, [buffer]);
  }, lost);
}

// ---------- Briefcase ----------
const when = (iso) => { try { return iso ? new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : ''; } catch { return ''; } };
function entryRow(e, onOpen, extra = '') {
  const k = e.type === 'folder' ? { icon: 'folder', word: 'Folder' } : kindOf(e.name, e.mime);
  // A pointer resting on a file: it starts to load, so the press finds it here.
  let rest = 0;
  const warm = { onpointerenter: (ev) => {
    if (e.type === 'folder' || picking || ev.pointerType !== 'mouse' || sparing()) return;
    rest = setTimeout(() => { warmKind(k.kind); if (e.size && e.size <= WARM_MOST && e.size <= k.max && !['video', 'audio', 'unknown'].includes(k.kind)) files.warm(srcOf(e, e.web), { size: e.size, most: k.max }); }, 120);
  }, onpointerleave: () => clearTimeout(rest) };
  return el('button', { type: 'button', class: `op-entry${e.type === 'folder' ? ' folder' : ''}`, onclick: () => onOpen(e), ...warm },
    el('span', { class: 'op-entry-icon' }, ic(k.icon)),
    el('span', { class: 'op-entry-name' }, el('strong', {}, e.name), el('span', {}, [extra, e.type === 'folder' ? '' : sizeText(e.size), when(e.updated)].filter(Boolean).join(' · '))),
    e.type === 'folder' ? ic('caret-right') : null);
}
const picking = params.get('pick') === '1';
const srcOf = (e, link) => `/api/open/file?u=${enc(link)}${e.v ? `&v=${enc(e.v)}` : ''}`;
function openEntry(e) {
  if (!e.web) return;
  if (e.type === 'folder') { push(folderView(e.web, e)); return; }
  if (picking) { tell('picked', { link: e.web, name: e.name }); return; }
  push(fileView({ name: e.name, mime: e.mime, size: e.size, src: srcOf(e, e.web), web: e.web, site: 'Briefcase', manage: e.can?.manage }));
}
function folderView(link, known = null) {
  const list = el('div', { class: 'op-list' }, waiting());
  const node = el('div', { class: 'op-folder' }, list);
  const view = { title: known?.name || 'Briefcase', sub: 'Folder', icon: 'folder', kind: 'folder', node, web: link, site: 'Briefcase', actions: () => usual({ web: view.web, site: 'Briefcase', access: !!view.manage, title: view.title })(), more: () => [view.manage ? accessAct(view.web, view.title) : null] };
  const load = async (cursor = '') => {
    try {
      const got = await api(`/api/open/briefcase?u=${enc(link)}${cursor ? `&cursor=${enc(cursor)}` : ''}`);
      if (got.entry.type !== 'folder') { stack.splice(stack.indexOf(view), 1, fileView({ name: got.entry.name, mime: got.entry.mime, size: got.entry.size, src: srcOf(got.entry, link), web: got.entry.web || link, site: 'Briefcase', manage: got.entry.can?.manage })); draw(); return; }
      if (!cursor) { list.replaceChildren(); retitle(view, { title: got.entry.path ? got.entry.name : got.entry.owner ? `${got.entry.owner}’s Briefcase` : got.entry.name, web: got.entry.web || link, manage: got.entry.can?.manage && !!got.entry.path }); }
      list.querySelector('.op-more')?.remove();
      const items = [...got.items].sort((a, b) => (a.type === b.type ? 0 : a.type === 'folder' ? -1 : 1));
      for (const e of items) list.append(entryRow(e, openEntry));
      if (!cursor && !items.length) list.append(el('p', { class: 'op-dim op-pad' }, 'Nothing in here.'));
      if (got.next) list.append(el('button', { type: 'button', class: 'op-more', onclick: (ev) => { ev.currentTarget.disabled = true; load(got.next); } }, 'Show more'));
    } catch (e) { list.replaceChildren(failure(e, { web: link, site: 'Briefcase' })); }
  };
  load();
  return view;
}
function briefcaseHome() {
  const list = el('div', { class: 'op-list' }, waiting());
  const find = el('input', { class: 'op-input op-search', type: 'search', placeholder: 'Search Briefcase', 'aria-label': 'Search Briefcase' });
  const node = el('div', { class: 'op-folder' }, el('div', { class: 'op-search-row' }, find), list);
  const view = { title: picking ? 'Choose from Briefcase' : 'Briefcase', sub: '', icon: 'briefcase', kind: 'folder', node, web: sites.briefcase, site: 'Briefcase', noAttach: picking, actions: () => [btn('arrow-square-out', 'Open in Briefcase', () => external(sites.briefcase))] };
  let home = null;
  const showHome = () => {
    if (!home) return;
    if (!home.signedIn) { api('/api/access').then((got) => got.apps?.briefcase?.state, () => 'unavailable').then((state) => list.replaceChildren(accessCard(access, 'briefcase', !state || state === 'allowed' ? 'unavailable' : state, { web: sites.briefcase, retry: load }))); return; }
    list.replaceChildren(...[
      ...home.drives.map((d) => el('button', { type: 'button', class: 'op-entry folder', onclick: () => push(folderView(d.web, { name: d.relation === 'own' ? 'My Briefcase' : `${d.owner.name}’s Briefcase` })) },
        el('span', { class: 'op-entry-icon' }, ic(d.relation === 'own' ? 'briefcase' : 'robot')), el('span', { class: 'op-entry-name' }, el('strong', {}, d.relation === 'own' ? 'My Briefcase' : `${d.owner.name}’s Briefcase`), el('span', {}, d.owner.id)), ic('caret-right'))),
      home.shared.length ? el('h3', { class: 'op-list-head' }, 'Shared with you') : null,
      ...home.shared.map((e) => entryRow(e, openEntry, e.from)),
    ].filter(Boolean));
  };
  let turn = 0;
  let timer = 0;
  find.addEventListener('input', () => {
    clearTimeout(timer);
    const q = find.value.trim();
    const mine = ++turn;
    if (!q) { showHome(); return; }
    timer = setTimeout(async () => {
      try {
        const got = await api(`/api/open/briefcase/search?q=${enc(q)}`);
        if (mine !== turn) return;
        list.replaceChildren(...(got.items.length ? got.items.map((e) => entryRow(e, openEntry, e.path ? e.path.split('/').slice(0, -1).join('/') : '')) : [el('p', { class: 'op-dim op-pad' }, 'Nothing found.')]));
      } catch (e) { if (mine === turn) list.replaceChildren(failure(e)); }
    }, 250);
  });
  function load() {
    list.replaceChildren(waiting());
    api('/api/open/briefcase/home').then((got) => { home = got; if (!find.value.trim()) showHome(); }).catch((e) => list.replaceChildren(failure(e, { web: sites.briefcase, site: 'Briefcase', retry: load })));
  }
  load();
  return view;
}

// ---------- Write, Calc ----------
const docApi = (link, more = '') => `/api/open/doc?u=${enc(link)}${more}`;
const assetUrl = (link, name) => `/api/open/doc/asset?u=${enc(link)}&a=${enc(name)}`;
const EXPORT_WORDS = { pdf: 'PDF', docx: 'Word', md: 'Markdown', xlsx: 'Excel', csv: 'CSV', html: 'a web page' };
const exportWord = (f) => EXPORT_WORDS[f] || String(f).toUpperCase();
// Write's own "Download as": its names, in its order (silicon-write web/components/doc/top-bar.tsx).
const WRITE_FORMATS = { docx: ['Word (.docx)', 'file-doc'], doc: ['Word 97–2003 (.doc)', 'file-doc'], pdf: ['PDF (.pdf)', 'file-pdf'], md: ['Markdown (.md)', 'file-md'], odt: ['OpenDocument (.odt)', 'file-text'], rtf: ['Rich text (.rtf)', 'file-text'], html: ['Web page (.html)', 'file-html'], txt: ['Plain text (.txt)', 'file-text'] };
// What the page's own small tools are, for the parts loaded when asked for (write-edit.js, write-pdf.js).
const kit = () => ({ el, ic, btn, textBtn, menu, sheet, toast, api, assetUrl, external, follow, bare });
// What a document or a sheet can be saved as: { id, label, icon, run }, and 'line' where
// a line is drawn. `view.beforeExport()` may save what is being edited first (false: don't).
function exportItems(view, link) {
  const formats = (view.doc?.exports || []).filter((f) => /^[a-z0-9]{1,12}$/.test(f));
  const get = (f) => async () => { if (await view.beforeExport?.() === false) return; save(assetUrl(link, `export:${f}`), ''); };
  if (view.kind !== 'write') return formats.map((f) => ({ id: `export-${f}`, icon: 'download-simple', label: f === 'html' ? 'Web page' : exportWord(f), run: get(f) }));
  // The pretty one is made with this browser's own "Save as PDF" (write-pdf.js): not in a phone's sheet, which can't print.
  const pretty = !bare && !view.doc.pdf && formats.includes('html');
  return [
    pretty ? { id: 'export-beautiful', icon: 'sparkle', label: 'Beautiful PDF…', run: () => import('./write-pdf.js').then((m) => m.prettyPdf({ link, title: view.title, kit: kit(), before: view.beforeExport })).catch(() => toast('That didn’t open.')) } : null,
    pretty ? 'line' : null,
    ...formats.map((f) => ({ id: `export-${f}`, icon: WRITE_FORMATS[f]?.[1] || 'download-simple', label: WRITE_FORMATS[f]?.[0] || exportWord(f), run: get(f) })),
  ].filter(Boolean);
}
// "Download as", as a sheet of its own: for a holder that draws the bar itself (a phone).
function exportSheet(view, link) {
  const box = el('div', { class: 'op-formats' });
  const s = sheet('Download as', box);
  for (const it of exportItems(view, link)) box.append(it === 'line' ? el('hr') : el('button', { type: 'button', class: 'op-menu-item', onclick: () => { s.shut(); it.run(); } }, ic(it.icon), it.label));
}
function suiteActions(view, link, site) {
  return () => [
    view.extra?.(),
    view.doc?.exports?.length ? btn('download-simple', view.kind === 'write' ? 'Download as' : 'Download', (e) => menu(e.currentTarget, exportItems(view, link))) : null,
    view.doc?.can?.share ? btn('users', 'Who can open this', () => accessSheet(link, view.title)) : null,
    btn('share-network', 'Share', (e) => shareMenu(e.currentTarget, link, view.title)),
    btn('arrow-square-out', `Open in ${site}`, () => external(view.web || link)),
  ].flat();
}
const suiteMore = (view, link) => () => [
  view.extraActs?.(),
  // Write has many formats: one action that opens the list. Calc: one action each.
  view.kind === 'write' ? (view.doc?.exports?.length ? { id: 'export', label: 'Download as…', icon: 'download-simple', run: () => exportSheet(view, link) } : null)
    : exportItems(view, link).map((it) => ({ ...it, label: `Download as ${it.label}` })),
  view.doc?.can?.share ? accessAct(link, view.title) : null,
];

// A Write document, drawn the way Write draws it (write-edit.js: Write's own kind of editor, built
// from Write's own shape of the document), first only to read. Whoever may edit gets the same page
// with Write's bar over it, and saves through Write, which merges it with what others typed
// meanwhile. Should that not open (a document with something it doesn't know, a part that didn't
// load), the document is read as Markdown in the stage, and its Markdown can be edited instead.
function writeView(link) {
  const node = el('div', { class: 'op-file op-kind-document' }, waiting());
  const view = { title: 'Document', sub: 'Write', icon: 'pencil-simple-line', kind: 'write', node, web: link, site: 'Write' };
  view.actions = suiteActions(view, link, 'Write');
  view.more = suiteMore(view, link);
  const cant = (title, text) => node.replaceChildren(card({ icon: 'pencil-simple-line', title, text, buttons: [textBtn('Open in Write', () => external(link), 'primary', 'arrow-square-out')] }));
  // Pictures kept in Write are fetched as the carbon and handed to the stage inside the text.
  const withPictures = async (markdown) => {
    const found = [...new Set([...markdown.matchAll(/\((?:https?:\/\/[^)\s]*?)?\/(?:v1\/)?assets\/(a_[A-Za-z0-9_-]{4,80})\)/g)].map((m) => m[0]))].slice(0, 16);
    let out = markdown;
    await Promise.all(found.map(async (whole) => {
      try {
        const id = /(a_[A-Za-z0-9_-]+)\)$/.exec(whole)[1];
        const res = await fetch(assetUrl(link, `asset:${id}`), { credentials: 'same-origin' });
        if (!res.ok || Number(res.headers.get('content-length')) > 6e6) return;
        const blob = await res.blob();
        const data = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = no; r.readAsDataURL(blob); });
        out = out.split(whole).join(`(${data})`);
      } catch { /* its place says "Picture" */ }
    }));
    return out;
  };
  let editing = null;                        // the editor, while it is open
  let reading = null;                        // the same page, only to read
  let opening = false;
  const stopEditing = () => { editing?.destroy(); editing = null; reading?.destroy(); reading = null; view.beforeExport = null; };
  view.onGone = stopEditing;
  const show = async () => {
    const d = view.doc;
    stopEditing();
    view.extra = () => (d.can.edit && !d.pdf ? btn('pencil-simple', 'Edit', edit) : null);
    view.extraActs = () => (d.can.edit && !d.pdf ? { id: 'edit', label: 'Edit', icon: 'pencil-simple', run: edit } : null);
    retitle(view, { title: d.title, sub: ['Write', d.owner?.name].filter(Boolean).join(' · ') });
    if (d.pdf) { staged({ name: `${d.title}.pdf`, mime: 'application/pdf', src: assetUrl(link, 'original'), web: link, site: 'Write' }, kindOf('x.pdf'), node, cant, view, files.get(assetUrl(link, 'original'), { most: kindOf('x.pdf').max })); return; }
    if (!d.markdown.trim()) { node.replaceChildren(card({ icon: 'pencil-simple-line', title: 'Nothing written yet', buttons: [d.can.edit ? textBtn('Write something', edit, 'primary', 'pencil-simple') : null] })); return; }
    if (!node.querySelector('.we')) node.replaceChildren(waiting());
    try {
      const [mod, pm] = await Promise.all([import('./write-edit.js'), api(docApi(link, `&as=prosemirror&seq=${enc(d.seq)}`))]);
      const page = await mod.startEditor({ link, d, pm, kit: kit(), readOnly: true });
      if (view.doc !== d || editing || opening || !stack.includes(view)) { page.destroy(); return; }
      reading?.destroy();
      reading = page;
      node.replaceChildren(page.node);
    } catch {
      if (view.doc !== d || editing || opening || !stack.includes(view)) return;
      staged({ name: d.title }, { kind: 'document', ext: 'md', word: 'Document', max: Infinity }, node, cant, view, null, { markdown: await withPictures(d.markdown) });
    }
  };
  async function edit() {
    if (editing || opening) return;
    opening = true;
    const d = view.doc;
    // In the same turn as the press (or the holder's act('do:edit')): a web view raises the
    // keyboard only for a focus it takes to be the person's own. The editor arrives a moment
    // later and takes the focus over, and the keyboard stays.
    const hold = el('div', { class: 'we-hold', contenteditable: 'true', autocorrect: 'off', role: 'textbox', 'aria-label': 'The document', style: 'position:absolute;left:0;top:0;width:1px;height:1px;opacity:0;overflow:hidden;outline:none' });
    node.append(hold);
    hold.focus({ preventScroll: true });
    const refreshBar = () => { view.title = d.title; if (stack[stack.length - 1] === view) { view.told = true; draw(); } };
    try {
      const [mod, pm] = await Promise.all([import('./write-edit.js'), api(docApi(link, `&as=prosemirror&seq=${enc(d.seq)}`))]);
      editing = await mod.startEditor({ link, d, pm, kit: kit(), onState: refreshBar });
    } catch {
      opening = false;
      hold.remove();
      if (stack.includes(view)) plainEdit();
      return;
    }
    opening = false;
    if (!stack.includes(view)) { stopEditing(); return; }
    const ed = editing;
    const leave = () => { ed.discard(); show(); };
    const done = () => {
      if (!ed.dirty()) { leave(); return; }
      const s = sheet('Save your changes?', el('div', { class: 'op-row', style: 'justify-content:flex-end;gap:8px;padding:14px 16px 16px' },
        textBtn('Discard', () => { s.shut(); leave(); }), textBtn('Save', async () => { s.shut(); if (await ed.save()) leave(); }, 'primary')));
    };
    view.extra = () => { const b = textBtn(ed.saving() ? 'Saving…' : 'Save', () => ed.save(), 'primary'); b.disabled = ed.saving() || !ed.dirty(); return [textBtn('Done', done), b]; };
    view.extraActs = () => [{ id: 'done', label: 'Done', icon: 'x', run: done }, { id: 'save', label: 'Save', icon: 'check', primary: true, disabled: ed.saving() || !ed.dirty(), run: () => ed.save() }];
    // What is downloaded is what Write holds: what was typed here is saved first.
    view.beforeExport = async () => (ed.dirty() ? ed.save() : true);
    reading?.destroy();
    reading = null;
    node.replaceChildren(ed.node);
    retitle(view, { title: d.title });
    ed.focus();
  }
  // The Markdown itself, in a plain box: what the editor falls back to.
  function plainEdit() {
    const d = view.doc;
    toast('Editing as Markdown: the editor couldn’t open this one.');
    const area = el('textarea', { class: 'op-editor', spellcheck: 'true', 'aria-label': 'The document, as Markdown' });
    area.value = d.markdown;
    const saveBtn = textBtn('Save', async () => {
      saveBtn.disabled = true;
      say();
      try {
        const got = await api('/api/open/doc', { method: 'POST', body: { u: link, markdown: area.value, seq: d.seq } });
        d.markdown = got.markdown; d.seq = got.seq;
        toast(got.suggested ? 'Saved as a suggestion' : got.conflicts ? 'Saved. Some changes clashed with someone else’s and were kept as suggestions.' : 'Saved');
        view.extra = null; show();
      } catch (e) { toast(e.message || 'That didn’t save.'); saveBtn.disabled = false; say(); }
    }, 'primary');
    const cancel = () => { view.extra = null; show(); };
    view.extra = () => [textBtn('Cancel', cancel), saveBtn];
    view.extraActs = () => [{ id: 'cancel', label: 'Cancel', icon: 'x', run: cancel }, { id: 'save', label: 'Save', icon: 'check', primary: true, disabled: saveBtn.disabled, run: () => saveBtn.click() }];
    node.replaceChildren(area);
    draw();
    area.focus();
  }
  api(docApi(link)).then((d) => { view.doc = d; show(); }).catch((e) => node.replaceChildren(failure(e, { web: link, site: 'Write' })));
  return view;
}

// A Calc sheet: the cells Calc worked out, in a grid. Whoever may edit can change a cell.
const colName = (n) => { let s = ''; for (let i = n + 1; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s; return s; };
function calcView(link) {
  const node = el('div', { class: 'op-calc' }, waiting());
  const view = { title: 'Sheet', sub: 'Calc', icon: 'table', kind: 'calc', node, web: link, site: 'Calc' };
  view.actions = suiteActions(view, link, 'Calc');
  view.more = suiteMore(view, link);
  let picked = null;                       // the cell the bar shows: { a, td, cell }
  const load = async (tab = '') => {
    let d;
    try { d = await api(docApi(link, tab !== '' ? `&tab=${enc(tab)}` : '')); } catch (e) { if (!view.doc) node.replaceChildren(failure(e, { web: link, site: 'Calc' })); else toast(e.message); return; }
    view.doc = d;
    retitle(view, { title: d.title, sub: ['Calc', d.owner?.name].filter(Boolean).join(' · ') });
    const g = d.tab;
    if (!g) { node.replaceChildren(card({ icon: 'table', title: 'This sheet has no tabs' })); return; }
    const where = el('span', { class: 'op-calc-where' }, '');
    const input = el('input', { class: 'op-calc-input', type: 'text', 'aria-label': 'What is in the cell', spellcheck: 'false', autocapitalize: 'off', readonly: !d.can.edit, placeholder: d.can.edit ? '' : 'View only' });
    const cells = new Map(g.cells.map((x) => [`${x.r}:${x.c}`, x]));
    const skip = new Set();
    const spans = new Map();
    for (const m of g.merges) {
      const hit = /^([A-Z]+)(\d+):([A-Z]+)(\d+)$/.exec(m);
      if (!hit) continue;
      const n = (s) => [...s].reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0) - 1;
      const [c1, r1, c2, r2] = [n(hit[1]), Number(hit[2]) - 1, n(hit[3]), Number(hit[4]) - 1];
      spans.set(`${r1}:${c1}`, [r2 - r1 + 1, c2 - c1 + 1]);
      for (let r = r1; r <= r2; r += 1) for (let c = c1; c <= c2; c += 1) if (r !== r1 || c !== c1) skip.add(`${r}:${c}`);
    }
    const table = el('table', { class: 'op-grid' });
    const headRow = el('tr', {}, el('th', { class: 'corner' }));
    for (let c = 0; c < g.cols; c += 1) { const th = el('th', {}, colName(c)); const w = g.widths[colName(c)]; if (w) th.style.minWidth = `${Math.max(40, Math.min(600, w))}px`; headRow.append(th); }
    table.append(el('thead', {}, headRow));
    const tb = el('tbody');
    const pick = (a, td, cell) => {
      picked?.td.classList.remove('on');
      picked = { a, td, cell };
      td.classList.add('on');
      where.textContent = a;
      input.value = cell?.f ?? cell?.t ?? '';
    };
    for (let r = 0; r < g.rows; r += 1) {
      const tr = el('tr', {}, el('th', {}, String(r + 1)));
      for (let c = 0; c < g.cols; c += 1) {
        if (skip.has(`${r}:${c}`)) continue;
        const cell = cells.get(`${r}:${c}`);
        const td = el('td', { class: cell?.n ? 'n' : cell?.e ? 'e' : null, tabindex: '-1' }, cell?.t || '');
        const span = spans.get(`${r}:${c}`);
        if (span) { td.rowSpan = Math.min(span[0], g.rows - r); td.colSpan = Math.min(span[1], g.cols - c); }
        td.dataset.a = `${colName(c)}${r + 1}`;
        tr.append(td);
      }
      tb.append(tr);
    }
    table.append(tb);
    const keyOf = (a) => { const hit = /^([A-Z]+)(\d+)$/.exec(a); const n = [...hit[1]].reduce((x, ch) => x * 26 + ch.charCodeAt(0) - 64, 0) - 1; return `${Number(hit[2]) - 1}:${n}`; };
    table.addEventListener('click', (e) => { const td = e.target.closest('td'); if (td) pick(td.dataset.a, td, cells.get(keyOf(td.dataset.a))); });
    table.addEventListener('dblclick', () => { if (d.can.edit) input.focus(); });
    input.addEventListener('keydown', async (e) => {
      if (e.key === 'Escape' && picked) { input.value = picked.cell?.f ?? picked.cell?.t ?? ''; input.blur(); }
      if (e.key !== 'Enter' || !picked || !d.can.edit) return;
      const was = picked.cell?.f ?? picked.cell?.t ?? '';
      if (input.value === was) return;
      input.disabled = true;
      try {
        await api('/api/open/doc', { method: 'POST', body: { u: link, tab: g.id, version: d.version, cells: [{ a: picked.a, input: input.value }] } });
        const at = picked.a;
        const scroll = [wrap.scrollLeft, wrap.scrollTop];
        await load(g.id);
        const td = node.querySelector(`td[data-a="${at}"]`);
        const w = node.querySelector('.op-grid-wrap');
        if (w) { w.scrollLeft = scroll[0]; w.scrollTop = scroll[1]; }
        td?.click();
      } catch (err) { toast(err.message || 'That didn’t save.'); input.disabled = false; }
    });
    const wrap = el('div', { class: 'op-grid-wrap' }, table);
    const tabs = el('div', { class: 'op-tabs', role: 'tablist' }, d.tabs.map((t) => el('button', { type: 'button', role: 'tab', class: 'op-tab', 'aria-selected': String(t.id === g.id), onclick: () => { if (t.id !== g.id) load(t.id); } }, t.name)));
    node.replaceChildren(...[
      el('div', { class: 'op-calc-bar' }, where, input),
      wrap,
      g.cut ? el('p', { class: 'op-calc-cut' }, `Showing the first ${g.rows} rows and ${g.cols} columns. `, el('button', { type: 'button', class: 'op-linkish', onclick: () => external(link) }, 'Open in Calc'), ' for all of it.') : null,
      tabs,
    ].filter(Boolean));
    picked = null;
  };
  load();
  return view;
}

// ---------- Write and Calc, as part of Beetle ----------
const PLAIN = { write: writeView, calc: calcView };
const refused = (kind, state, v) => ({
  title: v.title, sub: v.sub, icon: v.icon, kind, web: v.web, site: v.site,
  node: el('div', { class: 'op-file' }, accessCard(access, kind, !state || state === 'allowed' ? 'unavailable' : state, { web: v.web, retry: () => go({ u: v.web }) })),
});
function suite(link, c, known = {}) {
  // Known before anything of the app is fetched: it isn't this sign-in's to use here.
  if (may[c.kind] === 'denied' || may[c.kind] === 'not_asked') return refused(c.kind, may[c.kind], { title: APPS[c.kind].word, sub: APPS[c.kind].name, icon: APPS[c.kind].icon, web: link, site: APPS[c.kind].name });
  if (!canRun()) return PLAIN[c.kind](link, c);
  const swap = (view, next) => { const i = stack.indexOf(view); if (i < 0) return; view.onGone?.(); stack[i] = next; if (i === stack.length - 1) draw(); };
  const view = suiteView({ el, retitle, tell, follow, save, leave: back, used: () => window.dispatchEvent(new Event('wheel')), external }, link, c, {
    title: known.title, fresh: known.fresh,
    share: (v, more) => accessSheet(v.web, v.title, more),
    send: (v) => { if (framed || bare) tell('share', { link: v.web, title: v.title }); else { channel?.postMessage({ type: 'share', as: whose.account(), link: v.web, title: v.title }); toast('Pick the chat in Beetle'); } },
    // It can't be shown: why, and the one thing to do about it.
    failed: (v, why) => swap(v, { title: v.title, sub: v.sub, icon: v.icon, kind: c.kind, web: v.web, site: v.site, over: true, noAttach: true, node: el('div', { class: 'op-file' }, cantOpen(v, why)) }),
    // Beetle has no token for it, or not any more: which of the reasons it is decides what is offered.
    signin: (v) => api('/api/access').then((got) => got.apps?.[c.kind]?.state, () => 'unavailable').then((state) => swap(v, refused(c.kind, state, v))),
    // It did not start in this browser: the simple views read the same document through Beetle's server.
    plain: (v) => swap(v, PLAIN[c.kind](link, c)),
  });
  return view;
}
function cantOpen(v, { status, message, hint }) {
  if (status !== 403 && status !== 404) return failure({ status, message, hint }, { web: v.web, site: v.site, retry: () => go({ u: v.web, n: v.title }) });
  return card({
    icon: 'lock-simple', title: status === 403 ? 'This isn’t shared with you' : `You can’t open this ${APPS[v.kind].word.toLowerCase()}`,
    text: status === 403 ? 'Ask whoever shared the link to let you in.' : 'It isn’t shared with you, or it was deleted.',
    buttons: [framed ? textBtn('Ask for access', () => tell('ask', { link: v.web, title: '', what: 'open' }), 'primary') : null, textBtn(`Open in ${v.site}`, () => external(v.web), framed ? '' : 'primary', 'arrow-square-out')],
  });
}

// ---------- which of these a target is ----------
async function open(target) {
  if (target.expired) { push({ title: 'Beetle', icon: 'clock', node: card({ icon: 'clock', title: 'That link expired', text: 'Open it again from the app.' }), noAttach: true }); return; }
  if (target.m) {
    const name = target.n || 'File';
    push(fileView({ name, mime: target.t || '', size: /^\d+$/.test(target.s || '') ? Number(target.s) : null, src: `/api/media?u=${enc(target.m)}` }));
    return;
  }
  if (target.browse) { push(briefcaseHome()); return; }
  const link = target.u || '';
  const c = classify(link, sites);
  if (!c) { push({ title: 'Beetle', icon: 'link-break', node: card({ icon: 'link-break', title: 'Beetle can’t open that' }) }); return; }
  if (['write', 'calc'].includes(c.kind) && c.what === 'doc') { push(suite(c.web, c, { title: target.n || '', fresh: !!target.fresh })); return; }
  if (c.kind !== 'briefcase' && c.kind !== 'file') {
    // A Beetle page from before Present had its own website asks for a window for a deck: it goes there. Only there:
    // no link of Beetle's leads to another site by itself.
    if (own && new URL(c.web).origin === 'https://present.teamofsilicons.com') { location.replace(c.web); return; }
    // A page on the web. A phone app holding this page came here by an older rule: it hands the
    // page to the phone's browser and puts its sheet away.
    if (bare) { tell('external', { url: c.web }); tell('close'); }
    push({ title: c.name || 'Link', sub: SITE_NAMES[c.kind] || '', icon: 'link', web: c.web, node: card({ icon: 'link', title: c.name || 'Link', text: 'This opens in your browser.', buttons: [textBtn('Open', () => external(c.web), 'primary', 'arrow-square-out')] }) });
    return;
  }
  // A Briefcase address may be a folder or a file, and a file's real name and size are the
  // service's to say: the card knows.
  const node = el('div', { class: 'op-file' }, waiting());
  const first = push({ title: c.name || 'File', sub: c.kind === 'briefcase' ? 'Briefcase' : '', icon: c.kind === 'briefcase' ? 'briefcase' : 'file', node, web: c.web, site: SITE_NAMES[c.kind] || '', actions: usual({ web: c.web, site: SITE_NAMES[c.kind] || '' }) });
  let made;
  try { made = await api(`/api/open/card?u=${enc(link)}`); } catch (e) { node.replaceChildren(failure(e, { web: c.web, site: SITE_NAMES[c.kind] })); return; }
  if (stack[0] !== first) return;
  let next;
  if (made.entry?.type === 'folder') next = folderView(made.web || c.web, { name: made.title });
  else if (made.file && !made.needs && !made.missing) next = fileView({ ...made.file, thumb: made.thumb || '', web: made.web || c.web, site: made.site || '', manage: made.entry?.can?.manage });
  else {
    const e = made.access ? { details: { app: 'briefcase', state: made.access } } : { status: 404, message: 'That isn’t in Briefcase, or it wasn’t shared with you.' };
    node.replaceChildren(failure(e, { web: c.web, site: 'Briefcase', retry: () => go(target) }));
    return;
  }
  next.told = false;
  stack[0] = next;
  draw();
}

// ---------- a window of its own goes back beside the chat ----------
function attachBack() {
  if (!channel) return;
  const keep = new URLSearchParams(location.hash.slice(1));
  keep.delete('win');
  const v = stack[0];
  let heard = false;
  const hear = (e) => { if (e.data?.type === 'attached') { heard = true; window.close(); } };
  channel.addEventListener('message', hear);
  channel.postMessage({ type: 'attach', as: whose.account(), hash: keep.toString(), title: v?.title || '', icon: v?.icon || 'file' });
  setTimeout(() => { channel.removeEventListener('message', hear); if (!heard) toast('Open Beetle in a tab first, then attach this back.'); }, 700);
}

// ---------- what the holder may ask ----------
window.beetleOpen = {
  // What a front end in its frame (suite/suite.js) needs to know to start.
  suite: async (app, from) => { const v = stack.find((x) => x.frame && x.frame.contentWindow === from); const fresh = !!v?.fresh; if (v) v.fresh = false; return { me: await account(), site: sites[app], theme: document.documentElement.dataset.theme, bare, fresh, alone: !framed && !bare }; },
  // The name, changed from around it (web/dock.js).
  rename: (title) => stack[stack.length - 1]?.rename?.(String(title).slice(0, 200)),
  act(what) {
    const v = stack[stack.length - 1];
    if (what === 'back') back();
    else if (what === 'download' && v?.download) { if (v.keep) v.keep(); else save(v.download, v.title); }
    else if (what === 'external' && v?.web) external(v.web);
    else if (what === 'flush') v?.flush?.();
    else if (what === 'share' && v?.web) tell('share', { link: v.web, title: v.title });
    else if (/^do:[\w-]{1,40}$/.test(String(what))) { const a = moreOf(v).find((x) => x.id === what.slice(3)); if (a && !a.disabled) a.run(); }
    else if (/^theme:(dark|light|auto)$/.test(String(what))) { document.documentElement.dataset.theme = what.slice(6); for (const f of document.querySelectorAll('.op-suite-write .op-suite-frame')) f.contentWindow?.beetleSuiteTheme?.(what.slice(6)); for (const f of document.querySelectorAll('.op-stage')) f.contentWindow?.postMessage({ beetleStage: 1, type: 'theme', theme: what.slice(6) }, '*'); }
  },
  canGoBack: () => stack.length > 1,
};
window.addEventListener('message', (e) => {
  if (e.origin !== location.origin || e.source !== window.parent || e.data?.beetleOpen !== 1) return;
  if (e.data.type === 'act') window.beetleOpen.act(e.data.what);
});
window.addEventListener('keydown', (e) => { const v = stack[stack.length - 1]; if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'f' && v?.act && v.kind === 'pdf') { e.preventDefault(); v.act('find'); } });
window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !document.querySelector('.op-sheet-back, .op-menu') && !document.fullscreenElement) { if (stack.length > 1) back(); else if (framed) tell('escape'); } });
// Another thing asked for in this same page: its address after the # changed.
const targetOf = (q) => ({ u: q.get('u') || '', m: q.get('m') || '', n: q.get('n') || '', t: q.get('t') || '', s: q.get('s') || '', fresh: q.get('new') === '1', browse: q.get('browse') === '1' || picking, expired: q.get('expired') === '1' });
window.addEventListener('hashchange', () => go(targetOf(new URLSearchParams(location.hash.slice(1)))));

let who = null;
const account = () => (who ||= api('/api/me').then((got) => got.account || null, () => { who = null; return null; }));
api('/api/open/sites').then((got) => { sites = sitesFrom(got.sites); may = got.access || {}; }).catch((e) => { if (e.status === 401) throw e; }).then(() => {
  open(targetOf(params));
}).catch(() => {
  push({ title: 'Beetle', icon: 'lock-key', noAttach: true, node: card({ icon: 'lock-key', title: 'Sign in to Beetle first', text: bare ? 'Open this again from the app.' : '', buttons: [bare ? null : textBtn('Open Beetle', () => { location.href = '/'; }, 'primary')] }) });
});
