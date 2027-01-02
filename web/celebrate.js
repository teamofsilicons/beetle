// What Beetle wears on a day that is celebrated (server/celebrations.js says what and when, docs/celebrations.md how it looks):
// a garland along the top of the list, something on the beetle, a soft colour for the ground, and a picture in one place: the
// page that shows while nothing is open, or the top of the list on a narrow screen.
//
// Nothing here covers, delays or moves what somebody works with. All of it is still, but for a moment the first time it is
// opened that day; a list is never pushed down or up while it is looked at. What the page doesn't know, it doesn't show.
import { api, h, icon } from './ui.js';

const KINDS = ['celebration', 'birthday'];
let now = null;                            // the last answer of GET /api/today, for `of`
let of = null;                             // the account it is for
let side = null;
let does = { narrow: () => false, go: () => {}, redraw: () => {} };
let timer = 0;
let row = null;                            // at the top of the list, on a narrow screen
const heads = new Set();                   // the pages that have the picture

const zone = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch { return ''; } };
const dayHere = () => new Date().toLocaleDateString('en-CA');
const remembered = () => { try { const k = JSON.parse(localStorage.getItem('beetle:today')); return k?.of === of && k.on === dayHere() ? k.now : null; } catch { return null; } };
const remember = () => { try { localStorage.setItem('beetle:today', JSON.stringify({ of, on: dayHere(), now })); } catch { /* full, or private mode: asked each time */ } };
const pictureOf = (p, attrs = {}) => h('img', { src: p.svg, width: p.width, height: p.height, draggable: 'false', ...attrs });
const thing = () => now?.place?.find((x) => KINDS.includes(x.kind)) || null;

// Somebody is known, and nothing is drawn yet: what this browser saw last today is there at once, the rest is asked for.
export function know(account) {
  side = null; row = null;
  if (of !== account.id) { of = account.id; now = remembered(); }
  ask();
}
// The list is there, just drawn.
export function start(box, can) { side = box; does = can; wear(); open(); }

export async function ask() {
  clearTimeout(timer);
  if (document.hidden || !of) { timer = 0; return; }        // asked when somebody looks again
  const who = of;
  try {
    const got = await api(`/api/today?zone=${encodeURIComponent(zone())}`);
    if (who !== of) return;
    timer = setTimeout(ask, Math.min(got.again_in * 1000 + 500, 2 ** 31 - 1));
    if (JSON.stringify(got.look) !== JSON.stringify(now?.look) || JSON.stringify(got.place) !== JSON.stringify(now?.place)) { now = got; wear(); } else now = got;
    remember();
    open();
  } catch { timer = setTimeout(ask, 60000); }               // not reached: Beetle looks as it did
}
let hiddenAt = 0;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { hiddenAt = Date.now(); rest(); return; }
  if (of && (!timer || Date.now() - hiddenAt > 600000 || now?.day !== dayHere())) ask();
});

// ---------- what it wears ----------

function wear() {
  if (!side) return;
  const look = now?.look;
  side.querySelector('.worn')?.remove();
  side.toggleAttribute('data-festive', !!look);
  if (look) {
    side.style.setProperty('--canvas', look.wash.light);
    const title = look.title || '';
    side.querySelector('.side-top').prepend(h('div', { class: 'worn' },
      look.pictures.garland ? h('i', { class: 'worn-garland', style: `background-image:url("${look.pictures.garland.svg}")` }) : null,
      look.pictures.charm ? h('a', { class: 'worn-charm', href: '#/today', title, 'aria-label': title, onclick: toPicture }, pictureOf(look.pictures.charm, { alt: '' })) : null));
  } else side.style.removeProperty('--canvas');
  for (const head of heads) head.fill();
  if (!showing()) rest();
}
// On a narrow screen the picture is at the top of the list, which is on screen already.
function toPicture(e) {
  if (!does.narrow()) return;
  e.preventDefault();
  side.querySelector('.side-scroll')?.scrollTo({ top: 0, behavior: 'smooth' });
}

// ---------- the picture ----------

function picture(x) {
  const img = pictureOf(x.picture, { class: 'today-scene', alt: x.alt });
  if (!x.press) return img;
  const b = h('button', { class: 'today-press', type: 'button', title: x.press.label, 'aria-label': `${x.alt}. ${x.press.label}`, onclick: () => {
    img.src = x.press.picture.svg; img.alt = x.press.alt;
    b.disabled = true; b.title = ''; b.setAttribute('aria-label', x.press.alt);
  } }, img);
  new Image().src = x.press.picture.svg;                    // here before it is wanted
  return b;
}
const closer = (x) => h('button', { class: 'btn ghost icon sm today-close', type: 'button', title: 'Close', 'aria-label': `Close: ${x.title}`, onclick: () => close(x) }, icon('x'));
// Away with it, on all their devices.
async function close(x) {
  now = { ...now, look: null, place: [] };
  wear(); dropRow(); remember();
  try { await api(`/api/today/close?zone=${encodeURIComponent(zone())}`, { method: 'POST', body: { id: x.id } }); } catch { ask(); }
}

// For the page that shows while nothing is open: the picture with its greeting, or `usual` on all other days. It follows by
// itself as the day changes, and what is below it never moves.
export function head(...usual) {
  const box = h('div', { class: 'today' });
  box.fill = () => {
    if (box.drawn && !box.isConnected) { heads.delete(box); return; }
    const x = does.narrow() ? null : thing();
    const sig = x ? x.id + x.title : '';
    if (box.drawn && box.sig === sig) return;
    box.sig = sig; box.drawn = true;
    box.classList.toggle('on', !!x);
    box.replaceChildren(...(x ? [h('div', { class: 'today-in' }, picture(x), closer(x)), h('h1', {}, x.title)] : usual));
  };
  box.fill();
  heads.add(box);
  return box;
}

// For the top of the list on a narrow screen, first of all its rows: an element, or null. Room is made or taken away only
// while nobody looks at the list (rest).
const showing = () => !document.hidden && side?.offsetParent !== null && !!side?.querySelector('.chat-row');
export function top() {
  if (!does.narrow() || !side) { row = null; return null; }
  const x = thing();
  if (row && row.sig === x?.id) return row.node;
  if (row && !x) { row.node.classList.add('over'); return row.node; }             // gone at once, its room when they look away
  if (showing()) return row?.node || null;
  return make(x);
}
function make(x) {
  row = x ? { sig: x.id, node: h('div', { class: 'today-row', 'data-key': 'today' }, h('div', { class: 'today-in' }, picture(x)), h('b', {}, x.title), closer(x)) } : null;
  return row?.node || null;
}
function rest() {
  if (!does.narrow()) return;
  const x = thing();
  if ((row?.sig || '') === (x?.id || '')) return;
  make(x);
  does.redraw();
}
function dropRow() { if (row) { row = null; does.redraw(); } }

// ---------- the opening ----------

// Once a day on this device: the garland comes down, the beetle puts on what it wears, and for a few seconds the greeting
// stands where the name of Beetle is.
function open() {
  const look = now?.look;
  if (!look?.opening || !side || document.hidden || side.offsetParent === null) return;
  const mark = `${of} ${now.day}`;
  try { if (localStorage.getItem('beetle:opened') === mark) return; localStorage.setItem('beetle:opened', mark); } catch { return; }
  const box = side.querySelector('.side-top');
  const { words, moves, shapes, colours } = look.opening;
  const hello = row?.sig ? null : h('div', { class: 'worn-words', role: 'status' }, words);      // said already, at the top of the list
  if (hello) box.append(hello);
  side.setAttribute('data-opening', hello ? 'words' : '');
  const few = ['fall', 'rise', 'burst'].includes(moves) && !matchMedia('(prefers-reduced-motion: reduce)').matches ? bits(moves, shapes, colours) : null;
  if (few) box.append(few);
  setTimeout(() => { side?.removeAttribute('data-opening'); hello?.classList.add('out'); few?.remove(); setTimeout(() => hello?.remove(), 400); }, 5200);
}
const SHAPES = new Set(['paper', 'streamer', 'dot', 'spark', 'glow', 'petal', 'leaf', 'flake', 'heart']);
function bits(moves, shapes, colours) {
  const known = shapes.filter((s) => SHAPES.has(s));
  const count = moves === 'burst' ? 12 : 16;
  return h('div', { class: `worn-bits ${moves}`, 'aria-hidden': 'true' }, Array.from({ length: known.length ? count : 0 }, (_, i) => {
    const spread = (i + 0.5) / count;
    return h('i', { class: known[i % known.length], style: `--c:${colours[i % colours.length]};--x:${Math.round(spread * 100)}%;--a:${Math.round(spread * 360)}deg;--t:${(i * 7) % 11};--s:${0.8 + ((i * 5) % 7) / 12}` });
  }));
}
