// A silicon's pixel avatar, the same one Silicon Accounts draws: a creature of mosaic pixels on a
// 16 by 16 grid, chosen from the silicon's uuid so it never changes. Ported from Silicon
// Accounts (web/lib/silicon-avatar.ts, MIT, Team of Silicons). The colours are part of the
// picture, not Beetle's palette.

const SIZE = 16;

const FORMS = {
  walker: ['#.#######..', '#########..', '#########..', '###########', '#EE#EE#####', '##########.', '#########..', '.########..', '.##.##.##..', '.##.##.##..', '.##.##.###.', '.##.##..##.'],
  cloud: ['..##.oooo...', '.#########..', '###########o', '#EE#EE#####o', '############', '.##########o', '..########o.', '...######...', '....###.....', '.....oo.....'],
  spark: ['....o#o....', '....##o....', '..#######o.', '.########o.', 'o#EE#EE###o', 'o#########o', 'o#########o', 'o########o.', '.o######o..', '...o##o....', '....##.....', '....#o.....', '....o......'],
  ghost: ['...####...', '.########.', '##########', '##EE##EE##', '##########', '##########', '##########', '##########', '##.####.##', '#...##...#'],
  drop: ['....##....', '....##....', '...####...', '..######..', '.########.', '##########', '##EE##EE##', '##########', '##########', '.########.', '..######..'],
  sprout: ['....##.##...', '.....###....', '......#.....', '...######...', '..########..', '.##########.', '.##EE##EE##.', '.##########.', '.##########.', '..########..', '...######...'],
  crystal: ['...######...', '..########..', '.##########.', '############', '###EE##EE###', '.##########.', '..########..', '...######...', '....####....', '.....##.....'],
  bot: ['....oo....', '.....#....', '.....#....', '.########.', '.########.', '.#EE##EE#.', '.########.', '##########', '.########.', '.########.', '..##..##..', '..##..##..'],
};

// Stops are [h, s, l]; the angle is the gradient's direction (0 left to right, 90 top to bottom).
const PALETTES = {
  bloom: { angle: 45, stops: [[80, 68, 50], [330, 80, 66], [205, 75, 62]] },
  reef: { angle: 30, stops: [[205, 72, 56], [82, 65, 52], [355, 80, 62], [330, 80, 74]] },
  ember: { angle: 30, stops: [[195, 65, 52], [78, 62, 50], [20, 85, 58], [355, 85, 60], [330, 80, 76]] },
  sunset: { angle: 315, stops: [[44, 92, 55], [26, 92, 55], [325, 75, 68], [158, 72, 50]] },
  aurora: { angle: 60, stops: [[168, 70, 48], [215, 75, 62], [278, 62, 66], [322, 75, 70]] },
  candy: { angle: 90, stops: [[330, 85, 74], [18, 90, 72], [52, 90, 64], [150, 58, 62]] },
  orange: { angle: 45, stops: [[42, 95, 58], [25, 92, 56], [12, 85, 58]] },
  blue: { angle: 45, stops: [[196, 80, 60], [214, 78, 58], [234, 68, 66]] },
  green: { angle: 45, stops: [[86, 66, 50], [118, 48, 52], [150, 55, 46]] },
  pink: { angle: 45, stops: [[348, 82, 72], [326, 75, 66], [304, 58, 66]] },
  violet: { angle: 45, stops: [[252, 70, 72], [272, 60, 64], [292, 55, 64]] },
  teal: { angle: 45, stops: [[166, 64, 48], [180, 60, 44], [196, 68, 52]] },
  yellow: { angle: 45, stops: [[56, 92, 60], [46, 96, 55], [36, 96, 55]] },
  red: { angle: 45, stops: [[12, 82, 60], [356, 78, 57], [342, 72, 56]] },
  mono: { angle: 45, stops: [[220, 8, 62], [220, 8, 46], [220, 10, 32]] },
};

const FORM_NAMES = Object.keys(FORMS);
const PALETTE_NAMES = Object.keys(PALETTES);
const BLEND = 0.12;
const GRAIN = 10;
const EDGE = 0.55;
const HALO = 0.35;
const WHITE = [255, 255, 255];
const INK = [12, 12, 12];

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
function hash(r, c, s) { const x = Math.sin(r * 12.9898 + c * 78.233 + s * 37.719) * 43758.5453; return x - Math.floor(x); }
function hslToRgb(h, s, l) {
  h = ((h % 360) + 360) % 360; s /= 100; l /= 100;
  const k = (n) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [f(0) * 255, f(8) * 255, f(4) * 255];
}
const toHex = (rgb) => `#${rgb.map((v) => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, '0')).join('')}`;
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

function sampleStops(stops, t) {
  if (stops.length === 1) return [...stops[0]];
  const x = clamp(t, 0, 1) * (stops.length - 1);
  const i = Math.min(Math.floor(x), stops.length - 2);
  const f = x - i;
  const A = stops[i];
  const B = stops[i + 1];
  const dh = ((B[0] - A[0] + 540) % 360) - 180;
  return [A[0] + dh * f, A[1] + (B[1] - A[1]) * f, A[2] + (B[2] - A[2]) * f];
}

// A small seeded random source (mulberry32) from a string, so a uuid always gives the same look.
function randomFrom(seed) {
  let state = 0;
  for (const char of seed) state = (Math.imul(state, 31) + char.charCodeAt(0)) >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function choiceFrom(seed) {
  const rnd = randomFrom(String(seed));
  const pick = (list) => list[Math.floor(rnd() * list.length)];
  return { form: pick(FORM_NAMES), palette: pick(PALETTE_NAMES), eyes: pick(['right', 'left', 'inward']), mirror: rnd() < 0.3, seed: Math.round(rnd() * 999) + 1 };
}

function cellsOf(choice) {
  const palette = PALETTES[choice.palette];
  const form = FORMS[choice.form];
  const width = Math.max(...form.map((row) => row.length));
  let mask = form.map((row) => row.padEnd(width, '.'));
  if (choice.mirror) mask = mask.map((row) => [...row].reverse().join(''));
  const height = mask.length;
  const r0 = Math.floor((SIZE - height) / 2);
  const c0 = Math.floor((SIZE - width) / 2);
  const at = (r, c) => (r >= 0 && r < height && c >= 0 && c < width ? mask[r][c] : '.');
  const empty = (r, c) => at(r, c) === '.';
  const rad = (palette.angle * Math.PI) / 180;
  const dx = Math.cos(rad);
  const dy = Math.sin(rad);
  const filled = [];
  for (let r = 0; r < height; r++) for (let c = 0; c < width; c++) if (!empty(r, c)) filled.push([r, c, at(r, c)]);
  const project = (r, c) => (c + 0.5 - width / 2) * dx + (r + 0.5 - height / 2) * dy;
  let low = Infinity;
  let high = -Infinity;
  for (const [r, c] of filled) { const p = project(r, c); low = Math.min(low, p); high = Math.max(high, p); }
  const sd = choice.seed;
  const colourAt = (r, c) => {
    const t = (project(r, c) - low) / (high - low || 1) + (hash(r, c, sd + 1) - 0.5) * BLEND * 2;
    let [h, s, l] = sampleStops(palette.stops, t);
    h += (hash(r, c, sd + 7) - 0.5) * 8;
    l += (hash(r, c, sd + 3) - 0.5) * GRAIN * 2;
    return hslToRgb(h, s, clamp(l, 18, 90));
  };
  const cells = new Map();
  const put = (r, c, rgb) => cells.set(`${r},${c}`, { r: r0 + r, c: c0 + c, color: toHex(rgb) });
  for (const [r, c, ch] of filled) {
    if (ch === 'E') continue;
    const edge = empty(r - 1, c) || empty(r + 1, c) || empty(r, c - 1) || empty(r, c + 1);
    const white = ch === 'o' ? 0.5 + 0.35 * hash(r, c, sd + 19) : edge ? EDGE * (0.1 + 0.6 * hash(r, c, sd + 17)) : 0;
    put(r, c, mix(colourAt(r, c), WHITE, white));
  }
  for (let r = -1; r <= height; r++) for (let c = -1; c <= width; c++) {
    if (!empty(r, c)) continue;
    const touches = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([p, q]) => !empty(r + p, c + q) && at(r + p, c + q) !== 'E');
    if (touches && hash(r, c, sd + 23) < HALO * 0.55) put(r, c, mix(colourAt(r, c), WHITE, 0.72 + 0.2 * hash(r, c, sd + 29)));
  }
  const look = { right: [[0, 1], [0, 1]], left: [[1, 0], [1, 0]], inward: [[0, 1], [1, 0]] }[choice.eyes];
  let eye = 0;
  for (let r = 0; r < height; r++) for (let c = 0; c < width; c++) {
    if (at(r, c) === 'E' && at(r, c + 1) === 'E') {
      const pattern = look[Math.min(eye, 1)];
      put(r, c, pattern[0] ? INK : WHITE);
      put(r, c + 1, pattern[1] ? INK : WHITE);
      eye++; c++;
    }
  }
  return [...cells.values()];
}

const made = new Map();

// The creature for a seed as it is drawn: its cells, the square they sit in (in cells), and the
// three colours of its palette as hex (first, middle, last).
function drawn(key) {
  const choice = choiceFrom(key);
  const cells = cellsOf(choice);
  const rows = cells.map((x) => x.r);
  const cols = cells.map((x) => x.c);
  const top = Math.min(...rows);
  const bottom = Math.max(...rows) + 1;
  const left = Math.min(...cols);
  const right = Math.max(...cols) + 1;
  const size = Math.max(bottom - top, right - left);
  const stops = PALETTES[choice.palette].stops;
  return {
    cells, size, x: left - (size - (right - left)) / 2, y: top - (size - (bottom - top)) / 2, palette: choice.palette,
    stops: [stops[0], stops[Math.floor(stops.length / 2)], stops[stops.length - 1]],
  };
}

// What a silicon looks like: `src` is a still picture cropped to the creature, `colors` are the
// three colours of its palette (first, middle, last) for surfaces that blend with it.
export function siliconLook(seed) {
  const key = String(seed || 'silicon');
  let look = made.get(key);
  if (look) return look;
  const d = drawn(key);
  const rects = d.cells.map((cell) => `<rect x="${cell.c}" y="${cell.r}" width="1" height="1" fill="${cell.color}"/>`).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${d.x} ${d.y} ${d.size} ${d.size}" shape-rendering="crispEdges">${rects}</svg>`;
  look = { src: `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`, colors: d.stops.map(([h, s, l]) => `hsl(${Math.round(h)} ${s}% ${l}%)`) };
  made.set(key, look);
  return look;
}

// The same creature for whoever paints it themselves (Beetle's server makes a new silicon's photo
// from it): { cells: [{ r, c, color }], x, y, size, colors } with every colour as hex.
export function siliconCells(seed) {
  const d = drawn(String(seed || 'silicon'));
  return { cells: d.cells, x: d.x, y: d.y, size: d.size, colors: d.stops.map(([h, s, l]) => toHex(hslToRgb(h, s, l))) };
}

// A seed for a new silicon's creature: a random uuid, and never one of the grey palette, so every
// new silicon comes in colour.
export const isColourful = (seed) => choiceFrom(String(seed)).palette !== 'mono';
export function newSeed(uuid) {
  for (;;) { const s = uuid(); if (isColourful(s)) return s; }
}
// What one is picked by: the colours it may have (never the grey one) and its shapes. And a seed's own.
export const COLOURS = PALETTE_NAMES.filter((name) => name !== 'mono');
export const SHAPES = FORM_NAMES;
export const coloursOf = (seed) => { const { palette, form } = choiceFrom(String(seed)); return { colours: palette, shape: form }; };
