// The pictures of Beetle's site. One story: a beetle carries the sun through the night, so there is a
// morning. The sun is printed in dots, the way Team of Silicons draws carbons; the beetle in squares, the
// way it draws silicons. Each scene is painted on a press (print.js).
import { clamp, createPress, hash, ink, mix, noise, order, smooth, tone } from './print.js';
import { createBeetle } from './beetle.js';
import { calm } from './calm.js';
export { calm };

const SUN = ['#ffe071', '#ffc72e', '#ff9f1c', '#ff7426', '#f4472f', '#cf2b4a'].map(ink);
// From paper, through dusk, to the middle of the night.
const SKY = ['#ffffff', '#ffe9c9', '#ffc08f', '#f58a83', '#a8539c', '#473a93', '#1a2260', '#0d1338', '#080c24'].map(ink);
// The same way down for the landing page's night, in the beetle's greens.
export const GREEN_SKY = ['#ffffff', '#fff3cf', '#ffdc96', '#eeb765', '#8f9a45', '#2f6138', '#143a28', '#0b251a', '#071a12'].map(ink);
const STAR = ['#ffffff', '#ffe9c0', '#bcd0ff', '#ffc6d6'].map(ink);
const EMBER = ['#ffd45e', '#ff9f1c', '#f4552f'].map(ink);

// ---------- the sun ----------

// `near`: how warm a cell is, 0 to 1 (a pointer over it). `show`: how much of it is printed yet.
export function sun(f, X, Y, R, { roll = 0, time = 0, show = 1, near = null, halo = .35 } = {}) {
  const reach = R * (1 + halo);
  const c = Math.cos(roll); const s = Math.sin(roll);
  const top = Math.max(0, Math.floor(Y - reach)); const bottom = Math.min(f.rows, Y + reach);
  const left = Math.max(0, Math.floor(X - reach)); const right = Math.min(f.cols, X + reach);
  for (let y = top; y < bottom; y++) {
    for (let x = left; x < right; x++) {
      const dx = (x + .5 - X) / R; const dy = (y + .5 - Y) / R;
      const r = Math.hypot(dx, dy);
      if (r > 1 + halo || (show < 1 && hash(x, y, 7) > show)) continue;
      const warm = near ? near(x, y) : 0;
      if (r < 1) {                                               // a ball: its spots turn over the top as it rolls
        const z = Math.sqrt(1 - r * r);
        const v = dy * c - z * s; const w = dy * s + z * c;
        const n = noise(dx * 3.1 + 9, v * 3.1 + 4, w * 3.1) * .65 + noise(dx * 7, v * 7, w * 7 + 20) * .35;
        const at = .1 + (dy * .5 + .5) * .62 + (n - .5) * .75 + r * r * .12 - warm * .5;
        f.dot(x, y, tone(SUN, at, x, y), clamp(.97 - Math.pow(r, 9) * .34 - (n > .66 ? .08 : 0) + .05 * Math.sin(time * 1.4 + n * 20) - warm * .18, .2, 1));
      } else {                                                   // what comes off it
        const g = (r - 1) / halo;
        const p = noise(x * .23, y * .23, time * .25) - g * 1.05 + .1 + warm * .4;
        if (p > 0 && hash(x, y, 3) < .75) f.dot(x, y, tone(SUN, .25 + g * .5, x, y), clamp(p * 1.5, 0, .62));
      }
    }
  }
}

// ---------- the sky ----------

// `dark`: 0 is paper, 1 is the middle of the night. The top of the sky goes first and the horizon last.
// `rise`: how much of its top is still the page it comes out of, 0 to 1.
export function sky(f, dark, { low = .36, rise = 0, colours = SKY } = {}) {
  if (dark <= 0) return;
  for (let y = 0; y < f.rows; y++) {
    const at = (dark * (1 + low) - (y / f.rows) * low) * mix(1, smooth(y / f.rows, .02, .72), rise);
    if (at <= 0) continue;
    for (let x = 0; x < f.cols; x++) f.ground(x, y, tone(colours, at, x, y));
  }
}

// The Milky Way, leaning across the sky, and the stars beside it. Made once for a size.
export function starsFor(cols, rows, seed = 1, many = 1) {
  const list = [];
  const lean = -.42;
  for (let i = 0; i < cols * rows * .15 * many; i++) {
    const x = Math.floor(hash(i, 1, seed) * cols); const y = Math.floor(hash(i, 2, seed) * rows);
    const off = (y - rows * .34 - (x - cols * .5) * lean) / rows;
    const cloud = noise(x * .06, y * .06, seed * 3);
    const river = Math.exp(-off * off * 60) * (.35 + cloud * 1.1) - (Math.abs(off + .02) < .03 && cloud > .5 ? .35 : 0);
    const chance = hash(i, 3, seed);
    if (chance > .035 + river * .95) continue;
    const bright = hash(i, 4, seed);
    list.push({ x, y, size: bright > .99 ? .95 : bright > .94 ? .62 : .22 + bright * .2 + river * .1, ink: STAR[bright > .8 ? 0 : Math.floor(hash(i, 5, seed) * 4)], beat: hash(i, 6, seed) * 6.3, slow: .4 + hash(i, 8, seed) * 1.4 });
  }
  return list;
}
export function stars(f, list, { time = 0, show = 1, floor = 1 } = {}) {
  if (show <= 0) return;
  for (const s of list) {
    if (s.y > f.rows * floor || hash(s.x, s.y, 11) > show) continue;
    f.dot(s.x, s.y, s.ink, s.size * (.8 + .2 * Math.sin(time * s.slow + s.beat)));
  }
}

// What the sun does to a beetle beside it: its nearest cells take the sun's colour.
const lit = (X, Y, R, strength = 1) => (x, y) => {
  const d = Math.hypot(x - X, y - Y) - R;
  return d < R * 1.1 && (1 - d / (R * 1.1)) * .62 * strength > order(x + 5, y + 2) ? { ink: tone(EMBER, clamp(d / R), x, y) } : null;
};

// ---------- 1. the carrier: the first thing on the page ----------

// A tall sheet: the sun at the top, the beetle under it, holding it up. Scrolling rolls the sun and walks
// the beetle; a pointer warms the sun; a tap opens the wings.
export async function carrier(canvas, { place, pitch = 6 }) {
  const beetle = await createBeetle();
  const still = calm();
  const from = performance.now() / 1000;
  const pointer = { x: -999, y: -999, warm: 0, over: false };
  let wings = 0; let want = 0; let shut = 0;
  let at = null;
  const press = createPress(canvas, {
    pitch, fps: 24,
    resized(f) { at = place(f); },
    paint(f, now) {
      const age = still ? 9 : now - from;
      const up = smooth(age, 0, 1.5);
      const { x, y, r, span } = at;
      const roll = still ? 0 : now * .1 + scrollY * .0016;
      const sunY = y + (1 - up) * r * .5;
      pointer.warm = mix(pointer.warm, pointer.over ? 1 : 0, .16);
      const near = pointer.warm > .02 ? (cx, cy) => clamp(1 - Math.hypot(cx - pointer.x, cy - pointer.y) / 17) * pointer.warm : null;
      sun(f, x, sunY, r, { roll, time: now, show: smooth(age, 0, 1.1), near });
      if (want && now > shut) want = 0;
      wings = mix(wings, want, .2);
      if (wings < .004) wings = 0;
      beetle.draw(f, {
        x, y: sunY + r + span * .492, span, show: smooth(age, .25, 1.3), walk: still ? .6 : now * .9 + scrollY * .012,
        open: wings, beat: wings ? Math.sin(now * 26) * .07 * wings : 0, mark: near && ((cx, cy) => (near(cx, cy) > .25 + order(cx, cy) * .7 ? { size: .62 } : null)),
      });
    },
  });
  const seen = (e) => {
    const box = canvas.getBoundingClientRect();
    pointer.x = (e.clientX - box.left) / press.field.cell; pointer.y = (e.clientY - box.top) / press.field.cell;
    pointer.over = pointer.x > 0 && pointer.y > 0 && pointer.x < press.field.cols && pointer.y < press.field.rows;
  };
  if (still) press.still();
  else {
    press.play();
    addEventListener('pointermove', seen, { passive: true });
    canvas.addEventListener('click', () => { want = 1; shut = performance.now() / 1000 + 2.2; });
  }
  return { ...press, end() { removeEventListener('pointermove', seen); press.end(); } };
}

// Where they stand: to the right on a wide page, running past its lower edge; in the middle on a phone.
export const narrow = () => innerWidth <= 860;
export const holding = () => ({
  pitch: narrow() ? 5 : 6,
  place(f) {
    if (narrow()) { const r = f.cols * .31; return { x: f.cols * .5, y: r + 7, r, span: r * 2.5 }; }
    const span = Math.min((innerHeight / f.cell) * .78, f.cols * .82, 140);
    return { x: f.cols * .56, y: span * .4 + 8, r: span * .4, span };
  },
});

// ---------- 2. the night: the page scrolls, and the sun crosses it ----------

// Where the sun is on its way, 0 to 1, when the page is at `p`.
export const across = (p) => smooth(p, .05, .95) * .55 + clamp((p - .05) / .9) * .45;
// `entered`: how much of it has scrolled in, before `progress` begins. `marks`: larger dots on its way, 0 to 1 each.
export async function night(canvas, { pitch = 6, progress, entered = () => 1, level = () => ({ from: .1, to: .9, y: .47, rise: .3 }), marks = [0, .25, .5, .75, 1], colours = SKY }) {
  const beetle = await createBeetle();
  const still = calm();
  let river = [];
  const big = new Set(marks.map((m) => Math.round(m * 96)));
  const path = (f, u) => {
    const { from, to, y, rise } = level(f);
    return { x: mix(from, to, u) * f.cols, y: (y - Math.sin(Math.PI * u) * rise) * f.rows };
  };
  const press = createPress(canvas, {
    pitch, fps: 24,
    resized(f) { river = starsFor(f.cols, f.rows, 4); },
    paint(f, now) {
      const p = clamp(progress());
      const dark = mix(clamp(entered()) * .42, 1, smooth(p, 0, .1)) * (1 - smooth(p, .76, .88) * .27) * (1 - smooth(p, .9, 1));
      const u = across(p);
      sky(f, dark, { rise: 1 - smooth(p, 0, .08), colours });
      stars(f, river, { time: now, show: smooth(dark, .6, .95), floor: .8 });
      // Its way across, one dot at a time, with a larger one for each thing done.
      if (dark > .35) {
        for (let i = 0; i <= 96; i++) {
          const a = path(f, i / 96); const hour = big.has(i);
          if ((i % 2 && !hour) || hash(i, 1, 2) > smooth(dark, .35, .8)) continue;
          f.dot(Math.round(a.x), Math.round(a.y), i / 96 < u ? EMBER[1] : STAR[2], hour ? .95 : .42);
        }
      }
      const here = path(f, u); const next = path(f, Math.min(1, u + .01)); const last = path(f, Math.max(0, u - .01));
      const way = Math.atan2(next.y - last.y, next.x - last.x);
      const small = Math.max(7.5, Math.min(f.cols, f.rows * 1.4) * .052);
      const r = small * (1 + smooth(p, .87, 1) * 1.9);
      const span = Math.min(f.cols * .3, small * 3.6);
      const roll = here.x / small;
      const gap = r + span * .49;
      beetle.draw(f, { x: here.x - Math.cos(way) * gap, y: here.y - Math.sin(way) * gap, span, turn: way + Math.PI / 2, walk: still ? .6 : roll * 2.6 + now * .8, dim: dark, mark: lit(here.x, here.y, r, dark) });
      sun(f, here.x, here.y, r, { roll, time: now, halo: .5 });
    },
  });
  if (still) press.still(); else press.play();
  return press;
}

// ---------- 3. the morning: the last thing on the page ----------

// The winged sun: half a sun on the horizon, and the beetle in front of it with its wings open.
export async function dawn(canvas, { pitch = 6, progress = () => 1, size = .6, wide = .3, across = .42, lift = 0, reach = .62 }) {
  const beetle = await createBeetle();
  const still = calm();
  const press = createPress(canvas, {
    pitch, fps: 24,
    paint(f, now) {
      const p = still ? 1 : clamp(progress());
      const r = Math.min(f.cols * across, f.rows * size) * mix(.82, 1, p);
      const X = f.cols / 2; const Y = f.rows + r * mix(.5, .06 - lift, p);
      sun(f, X, Y, r, { roll: now * .05, time: now, halo: .28 });
      const open = smooth(p, .35, 1);
      const span = Math.min(f.cols * wide, r * reach);
      beetle.draw(f, { x: X, y: Y - r * 1.02 - (still ? 0 : Math.sin(now * 1.3) * 1.1 * open), span, open, beat: still ? 0 : open * Math.sin(now * 30) * .05, walk: now * .7 });
    },
  });
  if (still) press.still(); else press.play();
  return press;
}

// ---------- 4. the plate: the beetle, open, for whoever wants to see how it is made ----------

export async function plate(canvas, { pitch = 5, span = (f) => Math.min(f.rows * .72, f.cols * .5), at = (f) => ({ x: f.cols / 2, y: f.rows * .54 }), lamp = () => null }) {
  const beetle = await createBeetle();
  const still = calm();
  const from = performance.now() / 1000;
  const press = createPress(canvas, {
    pitch, fps: 24,
    paint(f, now) {
      const age = still ? 9 : now - from;
      const near = lamp(f);
      beetle.draw(f, {
        ...at(f), span: span(f), show: smooth(age, 0, .9), open: smooth(age, .6, 1.8), walk: still ? .5 : now * .5, beat: still ? 0 : Math.sin(now * 2.1) * .025,
        mark: near && ((x, y) => { const d = Math.hypot(x - near.x, y - near.y) / near.r; return d < 1 && 1 - d > order(x, y) * .9 ? { ink: tone(EMBER, d, x, y) } : null; }),
      });
    },
  });
  if (still) press.still(); else press.play();
  return press;
}

// ---------- any other sheet: the plates of the field notes (site/plates) ----------

// { dark, sun: [x, y, r], beetle: [x, y, span, turn°, open], stars, more: [[x, y, span, turn°], …] }, in shares of the sheet's height.
export async function sheet(canvas, { pitch = 6, dark = 0, sun: ball, beetle: one, stars: seed = 0, more = [], roll = 0 }) {
  const beetle = await createBeetle();
  const press = createPress(canvas, {
    pitch,
    paint(f) {
      const h = f.rows; const mid = f.cols / 2;
      sky(f, dark);
      if (seed) stars(f, starsFor(f.cols, f.rows, seed), { show: smooth(dark, .6, 1), time: 1 });
      const S = ball && { x: mid + ball[0] * h, y: ball[1] * h, r: ball[2] * h };
      if (S) sun(f, S.x, S.y, S.r, { roll, time: 2, halo: ball[3] ?? .35 });
      for (const [x, y, span, turn = 0, open = 0] of [...more, ...(one ? [one] : [])]) {
        beetle.draw(f, { x: mid + x * h, y: y * h, span: span * h, turn: (turn * Math.PI) / 180, open, walk: x * 7 + y * 3 + .6, dim: dark, mark: S && dark > .5 ? lit(S.x, S.y, S.r) : null });
      }
    },
  });
  press.still();
  return press;
}
