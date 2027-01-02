// The parts every page of the panel is made of. Nothing is ever put in as HTML: a name or a reason is text, whatever is
// in it (the page's rules forbid the other way too).
import { siliconLook } from '/shared/avatar.js';
import { ask, Trouble } from './ask.js';

// ---------- elements ----------

const SVG = 'http://www.w3.org/2000/svg';
function fill(node, props, kids) {
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'on') for (const [name, fn] of Object.entries(v)) node.addEventListener(name, fn);
    else if (k === 'size') for (const [name, x] of Object.entries(v)) node.style.setProperty(name, x);
    else if (k === 'value' || k === 'checked' || k === 'disabled') node[k] = v;
    else node.setAttribute(k, v === true ? '' : v);
  }
  node.append(...kids.flat(5).filter((x) => x != null && x !== false && x !== ''));
  return node;
}
export const el = (tag, props, ...kids) => fill(document.createElement(tag), props, kids);
export const svg = (tag, props, ...kids) => fill(document.createElementNS(SVG, tag), props, kids);
export const ic = (name, { solid = false, cls = '' } = {}) => el('i', { class: `ic ${solid ? 'ph-fill' : 'ph'} ph-${name} ${cls}`.trim(), 'aria-hidden': 'true' });
export const button = (label, { icon, kind = '', key, ...props } = {}) => el('button', { type: 'button', class: `btn ${kind}`.trim(), 'data-key': key, ...props }, icon && ic(icon), label);
// A button that is only a picture has its name for those who don't see it, and for the pointer.
export const iconButton = (label, icon, { kind = 'ghost sm', key, ...props } = {}) => el('button', { type: 'button', class: `btn icon ${kind}`, 'aria-label': label, title: label, 'data-key': key, ...props }, ic(icon));

// ---------- saying something ----------

const said = () => document.getElementById('said');
// For a screen reader: what changed on the page without being looked at.
export function say(text) { const s = said(); if (s) { s.textContent = ''; setTimeout(() => { s.textContent = text; }, 30); } }

let note = null;
export function toast(text, { level = 'good' } = {}) {
  note?.remove();
  const mine = el('div', { class: `toast ${level}` }, ic(level === 'good' ? 'check' : 'warning', {}), el('div', { class: 'toast-text' }, text));
  note = mine;
  document.body.append(mine);
  say(text);
  setTimeout(() => { mine.classList.add('leaving'); setTimeout(() => mine.remove(), 200); }, 5000);
}
export async function copy(text, what) {
  try { await navigator.clipboard.writeText(text); toast(`${what} copied.`); } catch { toast('Your browser did not let it be copied.', { level: 'bad' }); }
}
export const copier = (text, what, label = `Copy ${what.toLowerCase()}`) => iconButton(label, 'copy', { kind: 'ghost sm copy', key: `copy-${what}-${text}`.slice(0, 80), on: { click: () => copy(text, what) } });

// ---------- time, sizes, counts ----------

const MIN = 60e3;
const HOUR = 3600e3;
const DAY = 24 * HOUR;
const many = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;
export { many };
export const span = (ms) => (ms < 45e3 ? 'a moment' : ms < 90 * MIN ? many(Math.max(1, Math.round(ms / MIN)), 'minute') : ms < 36 * HOUR ? many(Math.round(ms / HOUR), 'hour') : many(Math.round(ms / DAY), 'day'));
const SAME_YEAR = { day: 'numeric', month: 'short' };
export const dateOf = (at) => { const d = new Date(at); return d.toLocaleDateString(undefined, d.getFullYear() === new Date().getFullYear() ? SAME_YEAR : { ...SAME_YEAR, year: 'numeric' }); };
export const moment = (at) => new Date(at).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
export const clock = (at) => new Date(at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
export function ago(at) {
  const ms = Date.now() - Date.parse(at);
  return ms > 30 * DAY ? dateOf(at) : `${span(Math.max(0, ms))} ago`;
}
export const until = (at) => { const ms = Date.parse(at) - Date.now(); return ms <= 0 ? 'now' : `in ${span(ms)}`; };
// A time in words, and exactly for the pointer and for machines. `how`: ago, until, dateOf or clock.
export const when = (at, how = ago) => (at ? el('time', { datetime: at, title: moment(at) }, how(at)) : null);
// A day without an hour ("2027-01-02"), as PostHog counts them.
export function dayOf(day, { year = false } = {}) {
  const d = new Date(`${day}T12:00:00Z`);
  return d.toLocaleDateString(undefined, { ...SAME_YEAR, timeZone: 'UTC', ...(year ? { year: 'numeric' } : {}) });
}
export function daysAgo(day) {
  if (!day) return 'never';
  const n = Math.round((Date.parse(new Date().toISOString().slice(0, 10)) - Date.parse(day)) / DAY);
  return n <= 0 ? 'today' : n === 1 ? 'yesterday' : n <= 30 ? `${n} days ago` : dayOf(day);
}
export const size = (b) => { if (b == null) return ''; for (const [unit, n] of [['TB', 1e12], ['GB', 1e9], ['MB', 1e6], ['KB', 1e3]]) if (b >= n) return `${(b / n).toFixed(b / n < 10 ? 1 : 0)} ${unit}`; return many(b, 'byte'); };
export const count = (n) => Number(n || 0).toLocaleString();
export const short = (n) => (n < 1e4 ? count(n) : new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 }).format(n));
export const percent = (share) => `${Math.round(share * 100)}%`;

// ---------- small things ----------

const LEVEL = { bad: ['warning-circle', 'bad', 'Trouble'], warn: ['warning', 'warn', 'Look at it'], note: ['info', 'calm', 'Good to know'], well: ['check-circle', 'good', 'Well'] };
export const levelIcon = (level, as) => { const [icon, cls, words] = LEVEL[level] || LEVEL.note; return el('span', { class: `level ${cls}` }, ic(as || icon, { solid: true }), el('span', { class: 'unseen' }, `${words}: `)); };
export const badge = (text, tone = '', icon = '') => el('span', { class: `badge ${tone}`.trim() }, icon && ic(icon, { solid: true }), text);
export const dot = (tone) => el('i', { class: `dot ${tone}`, 'aria-hidden': 'true' });

export const HOME = { running: ['Running', 'good'], stopped: ['Stopped', ''], paused: ['Paused by us', 'bad'], none: ['No Home yet', ''] };
export const homeBadge = (state) => badge(HOME[state]?.[0] || state, HOME[state]?.[1]);
// How an account stands with us. Who may not read decisions hears "Stopped", whatever it is.
const STANDS = { paused: ['Account paused', 'bad'], closed: ['Account closed', 'bad'], leaving: ['Leaving', 'warn'], stopped: ['Stopped', ''] };
export const standsBadge = (state) => state && badge(...STANDS[state]);

const TONES = ['blue', 'violet', 'green', 'amber', 'orange', 'coral', 'rose'];
// Somebody's letters in a colour that is always theirs. No picture is fetched from anywhere.
export function face(person, cls = '') {
  const letters = (person.name || person.id).replace(/^(c|org):/, '').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => [...w][0].toUpperCase()).join('');
  const n = [...person.id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
  return el('span', { class: `face ${TONES[n % TONES.length]} ${person.kind === 'organization' ? 'org' : ''} ${cls}`.trim(), 'aria-hidden': 'true' }, person.kind === 'organization' ? ic('buildings', { solid: true }) : letters);
}
export const creature = (s, cls = '') => el('img', { class: `creature ${cls}`.trim(), src: siliconLook(s.seed || s.uuid || s.id || s.handle).src, alt: '', width: 32, height: 32 });

// How full something is. `share`: 0 to 1. The colour says how bad it is, and so do the words beside it.
export function meter(label, share, text, { warn = 0.8, bad = 0.95, foot } = {}) {
  const s = Math.min(1, Math.max(0, share || 0));
  const bar = el('i', { size: { width: `${Math.max(s * 100, s > 0 ? 1.5 : 0)}%` } });
  return el('div', { class: `meter ${s >= bad ? 'bad' : s >= warn ? 'warn' : ''}`.trim() },
    el('div', { class: 'meter-top' }, el('span', {}, label), el('span', { class: 'meter-says' }, text)),
    el('div', { class: 'meter-bar', role: 'meter', 'aria-label': label, 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': Math.round(s * 100), 'aria-valuetext': typeof text === 'string' ? text : percent(s) }, bar),
    foot && el('div', { class: 'meter-foot' }, foot));
}
// Short facts on one line, with dots between them.
export const facts = (...list) => el('div', { class: 'facts' }, list.filter(Boolean).map((x) => el('span', {}, x)));
// Facts under each other: [name, value] pairs.
export const pairs = (list) => el('dl', { class: 'pairs' }, list.filter((p) => p && p[1] != null && p[1] !== '').map(([k, v]) => el('div', {}, el('dt', {}, k), el('dd', {}, v))));

// ---------- a page's pieces ----------

export const card = (title, { side, key, id } = {}, ...kids) => {
  const name = id || `card-${String(title).toLowerCase().replace(/[^a-z]+/g, '-')}`;
  return el('section', { class: 'panel', 'aria-labelledby': name, 'data-card': key }, el('header', { class: 'panel-head' }, el('h2', { id: name }, title), side), ...kids);
};
export const empty = (icon, title, text, ...more) => el('div', { class: 'nothing' }, ic(icon), el('b', {}, title), text && el('p', {}, text), ...more);
export const loading = (rows = 4) => el('div', { class: 'wait', role: 'status' }, el('span', { class: 'unseen' }, 'Loading'), Array.from({ length: rows }, () => el('span', { class: 'bone', 'aria-hidden': 'true' })));
export const failed = (e, again) => el('div', { class: `nothing ${e.status === 403 ? '' : 'failed'}`, role: 'alert' }, ic(e.status === 403 ? 'lock-simple' : 'plugs'), el('b', {}, e.message), e.hint && el('p', {}, e.hint), again && e.status !== 403 && button('Try again', { icon: 'arrow-clockwise', kind: 'sm', on: { click: again } }));
// Buttons of which one is pressed: what a list is kept to.
export function chips(label, options, chosen, pick) {
  return el('div', { class: 'chips', role: 'group', 'aria-label': label }, options.map(([value, text, n]) => el('button', { type: 'button', class: 'chip', 'aria-pressed': String(value === chosen), 'data-key': `chip-${value}`, on: { click: () => pick(value) } }, text, n != null && el('span', { class: 'chip-count' }, count(n)))));
}
export function search(label, { value = '', placeholder = label, onType, onEnter, key = 'search' } = {}) {
  let timer = 0;
  const input = el('input', { class: 'input', type: 'search', 'aria-label': label, placeholder, value, autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', maxlength: 200, 'data-key': key, on: {
    input: () => { clearTimeout(timer); timer = setTimeout(() => onType(input.value.trim()), 140); },
    keydown: (e) => {
      if (e.key === 'Enter') { clearTimeout(timer); onEnter?.(input.value.trim()); }
      if (e.key === 'Escape' && input.value) { e.preventDefault(); input.value = ''; onType(''); }
      if (e.key === 'ArrowDown') { const first = input.closest('.sheet')?.querySelector('[data-row]'); if (first) { e.preventDefault(); first.focus(); } }
    },
  } });
  return Object.assign(el('label', { class: 'search' }, ic('magnifying-glass'), input), { input });
}
// Up and down between the rows of a list.
export function walk(e) {
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
  const all = [...e.currentTarget.querySelectorAll('[data-row]')];
  const at = all.indexOf(document.activeElement);
  if (at === -1) return;
  e.preventDefault();
  const next = all[at + (e.key === 'ArrowDown' ? 1 : -1)];
  if (next) next.focus(); else if (e.key === 'ArrowUp') e.currentTarget.closest('.sheet')?.querySelector('input[type="search"]')?.focus();
}

// Puts new content in place of the old one, and the keyboard back where it was. What somebody is marking with the
// pointer is left alone.
export function swap(into, ...kids) {
  const at = into.contains(document.activeElement) ? document.activeElement.dataset.key : null;
  into.replaceChildren(...kids.flat(5).filter(Boolean));
  if (at) [...into.querySelectorAll('[data-key]')].find((x) => x.dataset.key === at)?.focus({ preventScroll: true });
}
const marking = (into) => { const s = getSelection(); return s && !s.isCollapsed && into.contains(s.anchorNode); };

// Whether somebody is about to press something in here: they moved just now, or the pointer came to rest on a button.
const JUST = 2500;
const RESTS = 30e3;
function hand(into) {
  let at = -Infinity;
  for (const what of ['pointerdown', 'pointermove', 'pointerup', 'keydown', 'wheel', 'touchmove']) into.addEventListener(what, () => { at = performance.now(); }, { passive: true });
  return () => { const still = performance.now() - at; return still < JUST || (still < RESTS && !!into.querySelector('a:hover, button:hover, summary:hover')); };
}
// Changes what is in there, and keeps what is looked at where it is, when something comes or goes above it.
function steady(into, change) {
  const box = into.closest('main');
  if (!box?.scrollTop) { change(); return; }
  const top = box.getBoundingClientRect().top;
  const at = (x) => x.getBoundingClientRect().top;
  const seen = [...into.querySelectorAll('[data-key]')].filter((x) => at(x) >= top).map((x) => [x.dataset.key, at(x)]);
  change();
  const now = new Map([...into.querySelectorAll('[data-key]')].reverse().map((x) => [x.dataset.key, x]));
  const same = seen.find(([key]) => now.has(key));
  if (same) box.scrollTop += at(now.get(same[0])) - same[1];
}

// A part of a page that is asked for, drawn, and asked for again by itself while somebody looks (`every` 0: never by itself).
// What came by itself is drawn when nobody is about to press anything, and moves nothing that is looked at.
//   get(how) → the answer; draw(answer) → what to show; waits(answer) is told when an answer has to wait for that.
//   Answers { again(), draw(), stop(), last }
export function live(into, { get, draw, every = 20, rows = 4, stale, waits }) {
  let timer = 0;
  let going = null;
  let stopped = false;
  const me = { last: null, at: 0 };
  const trouble = el('div', { class: 'stale', role: 'status', hidden: true });
  const body = el('div', { class: 'live' });
  into.append(trouble, body);
  const show = () => { clearTimeout(held); if (!stopped && me.last) steady(body, () => swap(body, draw(me.last, me))); };
  const busy = hand(body);
  let held = 0;
  // `first`: not yet said that it waits.
  function calmly(first = true) {
    clearTimeout(held);
    if (stopped) return;
    if (!busy() && !marking(body)) { show(); return; }
    if (first) waits?.(me.last);
    held = setTimeout(calmly, 400, false);
  }
  const next = () => { clearTimeout(timer); if (every && !stopped) timer = setTimeout(tick, every * 1000); };
  function tick() { if (document.hidden || document.querySelector('dialog[open]')) { next(); return; } run(true); }
  async function run(quiet) {
    clearTimeout(timer);
    going?.abort();
    const mine = going = new AbortController();
    if (!me.last) swap(body, loading(rows));
    else if (!quiet) body.setAttribute('aria-busy', 'true');
    try {
      const answer = await get({ quiet, signal: mine.signal });
      if (stopped || going !== mine) return;
      me.last = answer;
      me.at = Date.now();
      trouble.hidden = true;
      if (quiet) calmly(); else show();
    } catch (e) {
      if (stopped || going !== mine || e?.name === 'AbortError') return;
      if (!(e instanceof Trouble)) console.error(e);
      if (me.last) { swap(trouble, ic('plugs'), el('span', {}, `${e.message} This is from ${span(Date.now() - me.at)} ago.`), button('Try again', { kind: 'sm', on: { click: () => run() } })); trouble.hidden = false; } else swap(body, failed(e, () => run()));
      stale?.(e);
    } finally { if (going === mine) { body.removeAttribute('aria-busy'); next(); } }
  }
  const back = () => { if (every && !document.hidden && me.at && Date.now() - me.at > (every || 60) * 1000) run(true); };
  document.addEventListener('visibilitychange', back);
  me.again = () => run();
  me.draw = show;
  me.stop = () => { stopped = true; clearTimeout(timer); clearTimeout(held); going?.abort(); document.removeEventListener('visibilitychange', back); };
  me.ready = run();
  return me;
}
export { ask };
