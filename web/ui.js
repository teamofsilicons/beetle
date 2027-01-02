// Small pieces the rest of the shell is built from.
import * as whose from './whose.js';         // first of all: from here on every request names the account this page is for
import { siliconLook } from './avatar.js';
import './tab/float.js';

// Where everything that floats goes, so that nothing is ever cut off (web/tab/float.js).
export const float = globalThis.beetleFloat;

// replaceChildren prints a null or a false as text. Pages here build their children with "x ? node : null"
// all the time, so in the shell it drops those and takes lists, the way h() does.
const replaceKids = Element.prototype.replaceChildren;
Element.prototype.replaceChildren = function replaceChildren(...kids) {
  return replaceKids.apply(this, kids.flat(Infinity).filter((k) => k != null && k !== false));
};

// The account can't go on for now, until something is settled first (trust.js shows what).
const WAITS = new Set(['agree_first', 'too_young', 'account_paused', 'account_closed', 'account_leaving']);
// What a failed request says: Beetle's own words when it gave some, else a plain sentence. Never a
// bare status code: a deploy answers 502 for a moment, and that is not the carbon's problem.
// Status 0 is a request that never got an answer.
export class ApiError extends Error {
  constructor(status, body) {
    super(body?.error?.message || (!status ? 'We can’t reach Beetle. Is your internet on?'
      : status >= 502 && status <= 504 ? 'Beetle isn’t answering right now. That’s on our side. Please try again in a moment.'
        : `That didn’t work${status >= 500 ? ', and it’s on our side' : ''}. Please try again. (${status})`));
    this.status = status;
    this.code = body?.error?.code;
    this.hint = body?.error?.hint;
    this.details = body?.error?.details;     // more about it, when the service behind Beetle said more (Ring's `state`)
  }
}

// When the host says the carbon has to approve something first, the shell shows that step and the
// request is tried once more. app.js sets how the step is shown.
let approver = null;
export const setApprover = (fn) => { approver = fn; };
let approving = null;
// The same step for a request sent without api() (a photo upload), in the same one dialog. True once approved.
export const askApproval = (error) => {
  if (!approver) return Promise.resolve(false);
  approving ||= approver(error).finally(() => { approving = null; });
  return approving;
};

let sawBuild = null;                        // fresh.js: each answer names the host's build
let whileSending = (work) => work;
let asked = null;                           // counted.js: what a request that changes something came to
export const onAsked = (fn) => { asked = fn; };
export const onBuild = (saw, sending) => { sawBuild = saw; whileSending = sending; };
// What was asked for before another account took the page over is not answered any more: whoever waited for it was busy
// with the account before, and goes no further. `device`: what is about all accounts of this browser is answered all the
// same. `as` names another account than the page's own, for what its menu does to one.
const never = new Promise(() => {});
export async function api(path, { method = 'GET', body, again = false, keepalive = false, device = false, as = '' } = {}) {
  const turn = whose.turn();
  const over = () => !device && turn !== whose.turn();
  let res;
  let text;
  const began = performance.now();
  const told = (status, data) => { if (method !== 'GET' && !again) try { asked?.({ method, path, body, status, code: data?.error?.code, ms: performance.now() - began, mine: !device && (!as || as === whose.account()) }); } catch (e) { console.error(e); } };
  try {
    const sent = (work) => (method === 'GET' ? work : whileSending(work));
    res = await sent(fetch(path, { method, headers: { ...(body !== undefined ? { 'Content-Type': body instanceof Blob ? body.type : 'application/json' } : {}), ...(as ? { 'Beetle-Account': as } : {}) }, body: body === undefined || body instanceof Blob ? body : JSON.stringify(body), credentials: 'same-origin', keepalive }));
    text = await res.text();
  } catch {
    if (over()) return never;
    told(0);
    throw new ApiError(0);
  }
  if (over()) return never;
  sawBuild?.(res.headers.get('x-beetle-build'));
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* not JSON */ }
  told(res.status, data);
  if (!res.ok) {
    if (data?.error?.code === 'needs_account_approval' && approver && !again) {
      approving ||= approver(data.error).finally(() => { approving = null; });   // one dialog, however many requests wait on it
      if (await approving) return api(path, { method, body, again: true, as });
    }
    if (res.status === 401 && path !== '/api/me' && !as && !device) window.dispatchEvent(new Event('beetle:signed-out'));
    // Its organization doesn't allow an app Beetle needs: the account waits, as when the live stream says it.
    if (res.status === 403 && path !== '/api/me' && !as && !device && data?.error?.code === 'organization_blocks_app') window.dispatchEvent(new Event('beetle:signed-out'));
    if (res.status === 403 && !as && !device && WAITS.has(data?.error?.code)) window.dispatchEvent(new Event('beetle:waits'));
    throw new ApiError(res.status, data);
  }
  return data;
}

// The same for something that belongs to the account of now (an open chat): once another has the page, it asks nothing more.
export const apiOfNow = () => { const turn = whose.turn(); return (path, how) => (turn === whose.turn() ? api(path, how) : never); };

export function h(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  if (tag === 'textarea' || tag === 'input') n.setAttribute('autocorrect', 'off'); // words stay as typed
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') n.className = v;
    else if (k === 'html') n.innerHTML = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(n.style, v);
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (k === 'value') n.value = v;
    else if (k === 'checked' || k === 'disabled' || k === 'selected') n[k] = !!v;
    else n.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat(Infinity)) if (kid != null && kid !== false) n.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  return n;
}

// Icons are Phosphor (web/vendor/phosphor). `icon('gear')` takes any Phosphor name; the short names
// older code used are kept. `icon('heart', 'fill')` draws the filled weight.
const PH = { back: 'caret-left', server: 'hard-drives', search: 'magnifying-glass', mic: 'microphone', ext: 'arrow-square-out', restart: 'arrow-clockwise', file: 'file-text', out: 'sign-out', grid: 'squares-four', updown: 'caret-up-down' };
export const icon = (name, cls = '') => {
  const fill = /\bfill\b/.test(cls);
  return h('i', { class: `ic ${fill ? 'ph-fill' : 'ph'} ph-${PH[name] || name} ${cls.replace(/\bfill\b/, '')}`.trim(), 'aria-hidden': 'true' });
};

export const initials = (name) => String(name || '?').replace(/^(si|c|g):/, '').split(/[\s_-]+/).filter(Boolean).slice(0, 2).map((w) => [...w][0].toUpperCase()).join('') || '?';

const isSilicon = (s) => !!s.handle || /^si:/.test(s.id || '');

// What a silicon looks like: its photo if it has one, else its pixel avatar, and its colours.
export function lookOf(s) {
  // `seed`: the creature a silicon made here was given, which is its photo everywhere. Otherwise the
  // creature of its account's uuid, as Silicon Accounts draws one with no photo.
  const look = siliconLook(s.seed || s.uuid || s.id || s.handle);
  return { src: s.pfp || look.src, photo: !!s.pfp, colors: look.colors, fallback: look.src };
}
// Sets a silicon's colours on a node, so washes and rings inside it take them.
export function tint(node, s) {
  const { colors } = lookOf(s);
  colors.forEach((c, i) => node.style.setProperty(`--av-${i + 1}`, c));
  return node;
}

// Everyone without a photo gets a colour of their own, the same one everywhere they appear.
const TONES = ['blue', 'violet', 'green', 'orange', 'rose', 'amber', 'coral'];
export function toneOf(key) {
  let n = 0;
  for (const c of String(key || '')) n = (n * 31 + c.codePointAt(0)) >>> 0;
  return TONES[n % TONES.length];
}

// A picture of a silicon (its pixel avatar on a wash of its own colours, or its photo) or of a
// person (their photo, or their initials on their colour).
export function avatar(s, size = '') {
  if (isSilicon(s)) {
    const look = lookOf(s);
    const img = h('img', { src: look.src, alt: '', decoding: 'async', referrerpolicy: 'no-referrer' });
    const box = tint(h('span', { class: `avatar ${look.photo ? '' : 'mark'} ${size}`, 'aria-hidden': 'true' }, img), s);
    // A photo that can't be loaded falls back to the silicon's own avatar.
    if (look.photo) img.addEventListener('error', () => { img.src = look.fallback; box.classList.add('mark'); }, { once: true });
    return box;
  }
  const name = s.displayName || s.name || s.id;
  const box = h('span', { class: `avatar ${size}`, 'aria-hidden': 'true', 'data-tone': s.pfp ? null : toneOf(s.uuid || s.id || name) }, s.pfp ? null : initials(name));
  if (s.pfp) {
    const img = h('img', { src: s.pfp, alt: '', decoding: 'async', referrerpolicy: 'no-referrer' });
    img.addEventListener('error', () => { box.dataset.tone = toneOf(s.uuid || s.id || name); box.replaceChildren(initials(name)); }, { once: true });
    box.append(img);
  }
  return box;
}

// A group: its picture, or its colour with people on it.
export function groupAvatar(g, size = '') {
  const box = h('span', { class: `avatar ${size}`, 'aria-hidden': 'true', 'data-tone': g.pfp ? null : toneOf(g.id || g.title) }, g.pfp ? null : icon('users-three', 'fill'));
  if (g.pfp) {
    // One that can't be loaded (a link only its own site opens) is the group's colour again.
    const img = h('img', { src: g.pfp, alt: '', decoding: 'async', referrerpolicy: 'no-referrer' });
    img.addEventListener('error', () => { box.dataset.tone = toneOf(g.id || g.title); box.replaceChildren(icon('users-three', 'fill')); }, { once: true });
    box.append(img);
  }
  return box;
}

// An organization: its picture, or its first letter on its colour.
export function orgAvatar(o, size = '') {
  const first = () => [...String(o.name || o.org_id || '?').trim()][0]?.toUpperCase() || '?';
  const box = h('span', { class: `avatar org ${size}`, 'aria-hidden': 'true', 'data-tone': o.logo_url ? null : toneOf(o.org_id || o.name) }, o.logo_url ? null : first());
  if (o.logo_url) {
    const img = h('img', { src: o.logo_url, alt: '', decoding: 'async', referrerpolicy: 'no-referrer' });
    img.addEventListener('error', () => { box.dataset.tone = toneOf(o.org_id || o.name); box.replaceChildren(first()); }, { once: true });
    box.append(img);
  }
  return box;
}

// When something happened, as a list of chats shows it: the time today, then the day, then the date.
export function when(iso) {
  const d = new Date(iso);
  if (Number.isNaN(+d)) return '';
  const now = new Date();
  const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((day(now) - day(d)) / 86400000);
  if (days <= 0) return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  if (days === 1) return 'Yesterday';
  if (days < 7) return d.toLocaleDateString([], { weekday: 'long' });
  return d.toLocaleDateString([], { day: 'numeric', month: 'numeric', year: '2-digit' });
}

// Gives the focus back to what had it before a menu, a dialog or a call took it, if that is still
// there and can be used. A chat's frame lost its own focus while the page was out of reach, so on a
// computer it is told to hand the caret back to its message box, as when the chat is opened.
const finePointer = matchMedia('(pointer: fine)');
export const refocus = (el) => {
  if (!el || el === document.body || !el.isConnected || el.closest?.('[inert]')) return;
  el.focus?.({ preventScroll: true });
  if (el.tagName === 'IFRAME' && document.activeElement === el && finePointer.matches) el.contentWindow?.postMessage({ beetle: 1, event: { type: 'focus' } }, '*');
};

// A small menu that opens at a button or at the pointer. `items` are { label, icon, run, danger },
// 'sep', or null (left out). A row can have a second line (`about`) and something at its end (`tail`). One of several to choose from has `on`: whether it is the one now, which
// shows a tick. `side`: 'below' (the default) or 'above', where it opens when there is room. Arrow keys, Home and End move through it; Escape or Tab closes it and
// gives the focus back. Choosing an item closes it first, then runs the item. Returns the function
// that closes it.
let shutMenu = null;
// A click in an embedded chat moves focus into its window without a pointer event here.
window.addEventListener('blur', () => { shutMenu?.(); dropTip(); });
//
// A menu stays joined to what it came from. `onClose` runs when it closes (the row it was opened
// for stops being lit). An item with `opens: true` opens a dialog: the menu then stays on screen
// under the dialog's shade, that row shown as chosen, until the dialog (the promise `run` answers)
// is closed, so the way there stays in sight.
export function menu(at, items, { head = null, onClose = null, side = 'below', align = 'start', label = null } = {}) {
  shutMenu?.();
  // Separators only between things: never first, last, or two in a row.
  const list = [];
  for (const it of items) if (it && !(it === 'sep' && (!list.length || list[list.length - 1] === 'sep'))) list.push(it);
  while (list[list.length - 1] === 'sep') list.pop();
  if (!list.length && !head) return () => {};
  const button = at instanceof Element ? at : null;
  const opener = button || document.activeElement;
  let open = true;
  const row = (it) => h('button', { type: 'button', role: it.on === undefined ? 'menuitem' : 'menuitemradio', 'data-count': it.count || null, 'aria-checked': it.on === undefined ? null : String(!!it.on), 'aria-label': it.says || null, 'aria-keyshortcuts': it.keys || null, 'data-key': it.key || null, class: it.danger ? 'danger' : null, onclick: (e) => pick(it, e.currentTarget) },
    it.face || (it.icon ? icon(it.icon) : null), h('span', { class: it.about ? 'menu-two' : null }, it.label, it.about ? h('small', {}, it.about) : null), it.tail || null, it.on ? icon('check', 'menu-tick') : null);
  const box = h('div', { class: 'menu', role: 'menu', 'aria-label': label, tabindex: '-1' }, head, list.map((it) => (it === 'sep' ? h('hr', { role: 'separator' }) : row(it))));
  const held = float(box, button || { x: at.x, y: at.y }, { side, align });

  function close() {
    if (!open) return;
    open = false;
    if (shutMenu === close) shutMenu = null;
    held.stop();
    box.remove();
    document.removeEventListener('pointerdown', outside, true);
    document.removeEventListener('keydown', onKey, true);
    button?.setAttribute('aria-expanded', 'false');
    try { onClose?.(); } catch { /* nothing of the menu's */ }
  }
  function pick(it, row) {
    if (it.opens && row) {
      let r;
      refocus(opener);                                     // the dialog gives the keyboard back to what opened the menu
      if (shutMenu === close) shutMenu = null;             // a dialog closes the menu that is open: not this one, it stays under it
      try { r = it.run?.(); } catch (e) { close(); oops(e); return; }
      if (r && typeof r.then === 'function') {
        // The dialog has the keys and the presses now; the menu only shows where it came from.
        row.classList.add('on');
        box.classList.add('under');
        box.inert = true;
        document.removeEventListener('pointerdown', outside, true);
        document.removeEventListener('keydown', onKey, true);
        Promise.resolve(r).catch(oops).finally(close);
        return;
      }
      close();
      return;
    }
    close();
    refocus(opener);
    try { Promise.resolve(it.run?.()).catch(oops); } catch (e) { oops(e); }
  }
  // A press anywhere else closes it. A press on the button that opened it only closes it: the click
  // that follows must not open it again.
  const outside = (e) => {
    if (box.contains(e.target)) return;
    close();
    if (button?.contains(e.target)) swallowClick(button);
  };
  const onKey = (e) => {
    if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); e.stopPropagation(); close(); refocus(opener); return; }
    const all = [...box.querySelectorAll('[role^="menuitem"]')];
    const now = all.indexOf(document.activeElement);
    const to = { ArrowDown: now + 1, ArrowUp: (now < 0 ? all.length : now) - 1, Home: 0, End: all.length - 1 }[e.key];
    if (to === undefined || !all.length) return;
    e.preventDefault();
    e.stopPropagation();
    all[(to + all.length) % all.length].focus();
  };
  shutMenu = close;
  if (button) {
    if (!button.hasAttribute('aria-haspopup')) button.setAttribute('aria-haspopup', 'menu');
    button.setAttribute('aria-expanded', 'true');
  }
  // Listening starts at once, so a quick key or a second press is never missed. The press that
  // opened it is past these listeners already (menus open on click or contextmenu).
  document.addEventListener('pointerdown', outside, true);
  document.addEventListener('keydown', onKey, true);
  (box.querySelector('[aria-checked="true"]') || box.querySelector('[role^="menuitem"]') || box).focus({ preventScroll: true });
  return close;
}
function swallowClick(button) {
  const stop = (e) => {
    if (button.contains(e.target)) { e.stopImmediatePropagation(); e.preventDefault(); }
    done();
  };
  const done = () => {
    clearTimeout(timer);
    window.removeEventListener('click', stop, true);
    window.removeEventListener('pointerdown', done, true);
  };
  // Only the click of this press: none may come (the pointer slid off), so it is not waited for long,
  // and the next press ends the wait. This press is past the window already, so it doesn't.
  const timer = setTimeout(done, 1000);
  window.addEventListener('click', stop, true);
  window.addEventListener('pointerdown', done, true);
}

// A short note at the top of the window: tone '' (information), 'good' or 'bad'. `action`
// ({ label, run }) adds one button, like Undo. One at a time: a new note takes the old one's place.
let note = null;
export function toast(text, tone = '', { action = null, for: ms = 0 } = {}) {
  note?.drop(true);
  const kind = tone === 'good' || tone === 'bad' ? tone : '';
  const node = h('div', { class: kind ? `toast ${kind}` : 'toast', role: kind === 'bad' ? 'alert' : 'status' },
    icon(kind === 'good' ? 'check-circle' : kind === 'bad' ? 'warning-circle' : 'info'),
    h('span', { class: 'toast-text' }, text),
    action ? h('button', { class: 'toast-action', type: 'button', onclick: (e) => {
      e.currentTarget.disabled = true;
      let ran;
      try { ran = action.run?.(); } catch (err) { ran = Promise.reject(err); }
      me.drop(false);
      Promise.resolve(ran).catch(oops);
    } }, action.label || 'Undo') : null);
  const me = {
    timer: 0, node,
    drop(now) {
      clearTimeout(me.timer);
      if (note === me) note = null;
      if (now || !node.isConnected) { node.remove(); return; }
      // It fades out; with reduced motion there is no animation to wait for.
      node.classList.add('leaving');
      const gone = () => node.remove();
      node.addEventListener('animationend', gone, { once: true });
      setTimeout(gone, 200);
    },
  };
  note = me;
  // Under the banners of calls coming in, while any shows (tabhost.js keeps how far down they reach).
  float(node, null, { side: 'top', edge: 14, from: () => { const low = parseFloat(document.documentElement.style.getPropertyValue('--ringings-bottom')); return low ? low + 8 : 14; } });
  me.timer = setTimeout(() => me.drop(false), ms || (kind === 'bad' ? 7000 : action ? 6000 : 3600));
}
export const oops = (e) => toast(e?.hint ? `${e.message} ${e.hint}` : e?.message || String(e), 'bad');

// Dialogs and a call made whole are layers over the shell, the newest on top: a call answered while
// a dialog is open covers the dialog, and a dialog opened during a call covers the call (styles.css
// gives them the same z-index, so the newer one is drawn over the older). The one on top, if any.
export function topLayer() {
  const all = document.querySelectorAll('.modal-back:not(.closing), .call:not(.mini)');
  return all[all.length - 1] || null;
}
// While a dialog or a call is open, what is under it can't be reached: no clicks, no Tab, nothing
// for a screen reader to wander into. Only the layer on top can be; the shell (#app) can't while
// any is open. A small call leaves Beetle usable, and goes under any dialog.
export function syncInert() {
  const top = topLayer();
  const dialog = !!document.querySelector('.modal-back:not(.closing)');
  const root = document.getElementById('app');
  if (root) root.inert = !!top;
  for (const back of document.querySelectorAll('.modal-back')) back.inert = back !== top;
  for (const call of document.querySelectorAll('.call')) call.inert = call.classList.contains('mini') ? dialog : call !== top;
}

// A dialog. Resolves with what `close(value)` was called with, or undefined when dismissed.
// `top` keeps it near the top of the window, for dialogs that grow while you type in them.
// It takes the focus (the field to type in, else its main button, else itself) and gives it back
// to whatever had it when it closes.
const TYPED = new Set(['text', 'search', 'email', 'url', 'tel', 'password', 'number']);
export function modal({ title, body, wide = false, top = false, actions = [] }) {
  actions = actions.filter(Boolean);                     // "x ? { … } : null" leaves a button out
  return new Promise((resolve) => {
    shutMenu?.();
    dropTip();
    const opener = document.activeElement;
    let over = false;
    // `later`: closed by a press on the backdrop. The browser moves the focus for that press after
    // this runs, so the focus is given back after it.
    const done = (value, later = false) => {
      if (over) return;
      over = true;
      dialogs.delete(done);
      document.removeEventListener('keydown', onKey);
      back.classList.add('closing');
      // It fades out; with reduced motion there is no animation to wait for.
      const gone = () => { if (back.isConnected) { back.remove(); syncInert(); } };
      back.addEventListener('animationend', gone, { once: true });
      setTimeout(gone, 220);
      syncInert();
      if (later) setTimeout(() => refocus(opener)); else refocus(opener);
      resolve(value);
    };
    // Escape closes only the dialog on top: not one under another, or under a call.
    const onKey = (e) => {
      if (e.key !== 'Escape' || e.isComposing) return;
      if (back !== topLayer()) return;
      e.stopImmediatePropagation();
      e.preventDefault();
      done(undefined);
    };
    const box = h('div', { class: `modal${wide ? ' wide' : ''}`, role: 'dialog', 'aria-modal': 'true', 'aria-label': title, tabindex: '-1' },
      h('header', {}, h('h2', {}, title), h('button', { class: 'btn icon ghost', type: 'button', 'aria-label': 'Close', onclick: () => done(undefined) }, icon('x'))),
      body == null ? null : h('div', { class: 'modal-body' }, typeof body === 'function' ? body(done) : body),
      actions.length ? h('footer', {}, actions.map((a) => h('button', { class: `btn ${a.kind || ''}`.trim(), type: 'button', 'data-count': a.count || null, 'aria-label': a.spoken || null, onclick: async (e) => {
        if (!a.run) { done(a.value); return; }
        // The button is kept now: once the click has been handled, the event no longer knows it.
        const btn = e.currentTarget;
        btn.disabled = true;
        try { const v = await a.run(); if (v !== false) done(v ?? true); } catch (err) { oops(err); } finally { if (btn.isConnected) btn.disabled = false; }
      } }, a.label))) : null);
    const back = h('div', { class: `modal-back${top ? ' top' : ''}`, onpointerdown: (e) => { if (e.target === back) { e.preventDefault(); done(undefined, true); } } }, box);
    document.body.append(back);
    dialogs.add(done);
    // In the middle, or near the top where it has room to grow. A tall one scrolls inside.
    float(box, null, top ? { side: 'top', edge: 16, from: () => Math.min(innerHeight * 0.12, 96) } : { edge: 16 });
    document.addEventListener('keydown', onKey);
    syncInert();
    const typed = [...box.querySelectorAll('input, textarea')].find((x) => !x.disabled && !x.readOnly && (x.tagName === 'TEXTAREA' || TYPED.has(x.type)));
    const first = box.querySelector('[autofocus]') || typed || box.querySelector('footer .btn.primary') || box.querySelector('footer .btn') || box;
    first.focus({ preventScroll: true });
    if (document.activeElement !== first) box.focus({ preventScroll: true });
  });
}

// A small card that shows while the mouse rests on `node`: `content()` makes what it says each time.
// It is something to read (nothing in it can be pressed), sits above the node, and goes when the
// pointer leaves, on a press, or when the node is gone. In a window too small for it, it scrolls: the
// pointer may then go over to it.
let tipNow = null;
export function hoverTip(node, content) {
  let timer = 0;
  const hide = () => { clearTimeout(timer); if (tipNow?.node === node) dropTip(); };
  const leave = () => { clearTimeout(timer); if (tipNow?.node === node && tipNow.box.hasAttribute('data-float-tight')) timer = setTimeout(hide, 300); else hide(); };
  const show = () => {
    if (!node.isConnected) return;
    dropTip();
    const box = h('div', { class: 'tip', role: 'tooltip', onpointerenter: () => clearTimeout(timer), onpointerleave: hide }, content());
    tipNow = { node, box, held: float(box, node, { side: 'above', align: 'center', gap: 8, gone: hide }) };
  };
  node.addEventListener('pointerenter', (e) => { if (e.pointerType !== 'mouse') return; clearTimeout(timer); if (tipNow?.node !== node) timer = setTimeout(show, 120); });
  node.addEventListener('pointerleave', leave);
  node.addEventListener('pointerdown', hide);
  return node;
}
// Whatever tip is showing goes: the thing it was about is being drawn again.
export function dropTip() { tipNow?.held.stop(); tipNow?.box.remove(); tipNow = null; }

// Another account takes the page over: what lay over it was about the one before.
const dialogs = new Set();
whose.onSwitch(() => {
  shutMenu?.();
  dropTip();
  for (const close of [...dialogs]) close(undefined);
  if (note?.node.querySelector('.toast-action')) note.drop(true);
  approving = null;
});

// `keep`: what the other button says, where "Cancel" could mean two things: "Keep it", "Stay".
export function confirmBox({ title, text = '', action = 'Continue', keep = 'Cancel', danger = false, count = null }) {
  return modal({ title, body: text ? h('p', { class: 'lead' }, text) : null, actions: [{ label: keep }, { label: action, kind: danger ? 'danger' : 'primary', value: true, count }] });
}

export function debounce(fn, ms = 300) {
  let t;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}

export const field = (label, control, hint) => h('label', { class: 'field' }, h('span', { class: 'field-label' }, label), control, hint ? h('span', { class: 'field-hint' }, hint) : null);

export function spinner(text) {
  return h('div', { class: 'loading' }, h('span', { class: 'spin' }), text || '');
}

export const ago = (iso) => {
  const s = (Date.now() - Date.parse(iso)) / 1000;
  if (!Number.isFinite(s)) return '';
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(iso).toLocaleDateString([], { month: 'short', day: 'numeric' });
};
