// What Beetle wears on a day that is celebrated (server/celebrations.js says what and when, docs/celebrations.md how it looks):
// a garland along the top of the list, something on the beetle, a soft colour for the ground, and a picture in one place: the
// page that shows while nothing is open, or the top of the list on a narrow screen.
//
// Nothing here covers, delays or moves what somebody works with. All of it is still, but for a moment the first time it is
// opened that day; a list is never pushed down or up while it is looked at. What the page doesn't know, it doesn't show.
import { api, h, icon } from './ui.js';
import { onSwitch } from './whose.js';

const KINDS = ['celebration', 'birthday'];
let now = null;                            // the last answer of GET /api/today, for `of`
let of = null;                             // the account it is for
let side = null;
let does = { narrow: () => false, redraw: () => {}, work: () => false };
let timer = 0;
let row = null;                            // at the top of the list, on a narrow screen
const heads = new Set();                   // the pages that have the picture

const zone = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch { return ''; } };
const dayHere = () => new Date().toLocaleDateString('en-CA');
// For each account apart, and both go when it is signed out (app.js).
const remembered = () => { try { const k = JSON.parse(localStorage.getItem(`beetle:today:${of}`)); return k?.on === dayHere() ? k.now : null; } catch { return null; } };
const remember = () => { try { localStorage.setItem(`beetle:today:${of}`, JSON.stringify({ on: dayHere(), now })); } catch { /* full, or private mode: asked each time */ } };
const pictureOf = (p, attrs = {}) => h('img', { src: p.svg, width: p.width, height: p.height, draggable: 'false', ...attrs });
const thing = () => now?.place?.find((x) => KINDS.includes(x.kind)) || null;

// Somebody is known, and nothing is drawn yet: what this browser saw last today is there at once, the rest is asked for.
export function know(account) {
  side = null; row = null;
  if (of !== account.id) { of = account.id; now = remembered(); }
  since = performance.now();
  ask();
}
onSwitch(() => { clearTimeout(timer); of = null; now = null; side = null; row = null; heads.clear(); });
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
    const same = now && JSON.stringify([got.look, got.place]) === JSON.stringify([now.look, now.place]);
    now = got;
    if (!same) wear();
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
  if (row && row.sig !== thing()?.id) row.node.classList.add('over');           // gone at once, its room when they look away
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

// For the page that shows while nothing is open: the picture with its greeting, or what is there on all other days, which is
// Beetle's mark, or the organization's, and "Hello, Dev" below it if the page greets. What is below never moves. Beetle opens
// with this page, so nothing jumps in late: the first answer of a day is waited for, for a moment and with the room kept free,
// and one that takes longer is for the next time somebody comes to the page. After that it follows by itself, when the day ends
// or when something is switched off.
const PATIENCE = 700;
let since = 0;                             // when it was first asked
let shownLast = '';                        // it comes in softly once, not again each time the page is drawn
const sigOf = (x) => (x ? x.id + x.title : '');
export function head(mark, hello = null) {
  const box = h('div', { class: 'today', style: `--mark:${mark.classList.contains('avatar') ? 88 : 96}px` });
  const before = [...heads].find((x) => x.isConnected);      // the same page, drawn again
  const draw = (x) => {
    box.sig = sigOf(x);
    box.classList.toggle('on', !!x);
    box.classList.toggle('new', !!x && shownLast !== box.sig);
    if (x) { shownLast = box.sig; unsay(); }
    box.replaceChildren(...(x ? [h('div', { class: 'today-in' }, picture(x), closer(x)), h(hello ? 'h1' : 'p', { class: 'today-words' }, x.title)] : [mark, hello].filter(Boolean)));
  };
  const what = () => { const x = does.narrow() ? null : thing(); return x && box.without === sigOf(x) ? null : x; };
  box.fill = () => {
    if (box.drawn && !box.isConnected) { heads.delete(box); return; }
    const waited = box.waits && now;
    if (box.late && now) { box.late = false; box.without = sigOf(thing()); }
    if (waited) { box.waits = false; box.classList.remove('waits'); }
    const x = what();
    if (waited || box.sig !== sigOf(x)) draw(x);
  };
  const left = PATIENCE - (performance.now() - since);
  box.classList.toggle('greets', !!hello);
  box.without = before?.without;
  box.late = !now && (left <= 0 || !!before?.late);
  box.waits = !now && !box.late;
  box.classList.toggle('waits', box.waits);
  draw(what());
  if (box.waits) setTimeout(() => { if (box.waits) { box.waits = false; box.late = true; box.classList.remove('waits'); } }, left);
  box.drawn = true;
  heads.add(box);
  return box;
}

// For the top of the list on a narrow screen, first of all its rows: an element, or null. Room is made or taken away only
// while nobody looks at the list (rest).
// Settings and an organization's pages lie over the whole of it there.
const covered = () => does.narrow() && !!document.querySelector('.hub');
const showing = () => !document.hidden && side?.offsetParent !== null && !covered() && !!side?.querySelector('.chat-row');
export function top() {
  if (!does.narrow() || !side) { row = null; return null; }
  const x = thing();
  if (row && row.sig === x?.id) return row.node;
  if (showing()) return row?.node || null;
  return make(x);
}
function make(x) {
  if (x) unsay();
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

// Once a day on this device: the garland comes down, the beetle puts on what it wears, and where the picture isn't on
// screen the greeting stands for a few seconds in the place of Beetle's name (never of an organization's).
function open() {
  const look = now?.look;
  if (!look?.opening || !side || document.hidden || side.offsetParent === null) return;
  try { if (localStorage.getItem(`beetle:opened:${of}`) === now.day) return; localStorage.setItem(`beetle:opened:${of}`, now.day); } catch { return; }
  const box = side.querySelector('.side-top');
  const { words, moves, shapes, colours } = look.opening;
  side.setAttribute('data-opening', '');
  // A moment later, when the page beside the list is there too: where the picture is on screen, it says it already.
  setTimeout(() => {
    if (!side || does.work() || now?.look !== look || row?.sig || [...heads].some((x) => x.isConnected && (x.sig || x.waits) && x.offsetParent)) return;
    box.append(h('div', { class: 'worn-words', role: 'status' }, words));
    side.setAttribute('data-opening', 'words');
  }, 350);
  const few = ['fall', 'rise', 'burst'].includes(moves) && !matchMedia('(prefers-reduced-motion: reduce)').matches ? bits(moves, shapes, colours) : null;
  if (few) box.append(few);
  setTimeout(() => { side?.removeAttribute('data-opening'); few?.remove(); const hello = box.querySelector('.worn-words'); hello?.classList.add('out'); setTimeout(() => hello?.remove(), 400); }, 5200);
}
// Once the picture is on screen, the words go: it says the same.
function unsay() {
  const hello = side?.querySelector('.worn-words');
  if (hello) { hello.remove(); side.setAttribute('data-opening', ''); }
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
