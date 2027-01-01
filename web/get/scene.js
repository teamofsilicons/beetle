// What the download page shows: how Beetle comes onto a computer, on Beetle's press (web/site/print.js). Night; the
// file lands, the beetle comes out of it and walks into Applications (on a Mac; elsewhere it walks to the middle),
// and the sun comes up. The steps written below light up with it. Nobody can see how far a browser's download is,
// so it says nothing of that.
//
//   const s = await scene(canvas, { folder: true, step: (i) => {} })
//   s.wait()   before anything is asked: the beetle stands there, and breathes
//   s.go()     the whole way, over and over. With reduced motion: one picture of the middle of it
import { clamp, createPress, hash, ink, mix, noise, smooth, tone } from '../site/print.js';
import { createBeetle } from '../site/beetle.js';
import { calm, stars, starsFor, sun } from '../site/scenes.js';
import { siliconCells } from '../avatar.js';

// From the sun outwards, as in the disk's window (apps/macos/tools/disk).
const SKY = ['#ffffff', '#ffe9c9', '#ffc08f', '#f58a83', '#a8539c', '#473a93', '#1a2260', '#0d1338', '#080c24'].map(ink);
const GROUND = ['#1f6a49', '#2c7f55', '#35895d', '#43996a'].map(ink);
const FOLDER = ['#8fdcff', '#5cc3f5', '#35a5e6', '#1f86cc'].map(ink);
const BACK = ink('#1b76b8');
const SUN = ['#ffe071', '#ff9f1c', '#f4472f'].map(ink);
const SHADE = ink('#123f30');
const LIGHT = ink('#ffe071');
const TILE = ['#1a2260', '#0d1338'].map(ink);
const LAP = 10.5;
const LOOKING = [['pebble', .02, 1], ['scout', .46, 2], ['mochi', .885, 2]];

export async function scene(canvas, { folder = true, step = () => {} } = {}) {
  const beetle = await createBeetle();
  const silicons = LOOKING.map(([seed, x, up]) => { const d = siliconCells(seed); return { cells: d.cells.map((c) => ({ c: c.c - d.x, r: c.r - d.y, ink: ink(c.color) })), x, up }; });
  let list = [];
  let from = null;            // when the way began; null while nothing is asked
  let told = -1;

  // The file: a little tile with the sun on it, as the disk has.
  function parcel(f, x, y, show) {
    const r = 7;
    for (let j = -r; j < r; j++) {
      for (let i = -r; i < r; i++) {
        const edge = Math.max(Math.abs(i + .5), Math.abs(j + .5));
        if (edge > 6.4 && Math.min(Math.abs(i + .5), Math.abs(j + .5)) > 4.8) continue;
        const X = Math.round(x) + i; const Y = Math.round(y) + j;
        if (show < 1 && hash(X, Y, 21) > show) continue;
        const d = Math.hypot(i + .5, j + 1.5);
        f.ground(X, Y, tone(TILE, clamp((d - 3) / 7), X, Y));
        f.dot(X, Y, tone(SUN, clamp((j + 5) / 8), X, Y), d < 3.9 ? .95 : 0);
      }
    }
  }

  // A cell of ground is as dark as the shell at night: the sun is on the beetle a little.
  const shine = (x, y, r) => (cx, cy, colour) => { const near = clamp(1.25 - Math.hypot(cx - x, cy - y) / (r * 4.2)) * .55; return { ink: colour.map((v, i) => mix(v, LIGHT[i], near * (.35 + .65 * (v / 255)))), size: 1 }; };

  // Two halves: what is behind the beetle as it goes in, and the front it disappears behind.
  const box = (f) => ({ x: Math.round(f.cols * .76), y: Math.round(f.rows * .6), w: 13, h: 9 });
  function behind(f) {
    const b = box(f);
    for (let y = b.y - b.h - 3; y < b.y + b.h; y++) for (let x = b.x - b.w; x < b.x + b.w; x++) if (y >= b.y - b.h || x < b.x - 2) { f.ground(x, y, BACK); f.dot(x, y, BACK, 0); }
  }
  function front(f, bump) {
    const b = box(f);
    for (let y = b.y - b.h + 2; y < b.y + b.h; y++) {
      for (let x = b.x - b.w; x < b.x + b.w; x++) {
        const Y = y + bump;
        f.ground(x, Y, tone(FOLDER, (y - b.y + b.h) / (b.h * 2.6) + (y === b.y - b.h + 2 ? -.4 : 0), x, Y));
        f.dot(x, Y, BACK, 0);
      }
    }
    // The A of Applications, in three strokes.
    const a = FOLDER[3];
    for (let i = 0; i < 8; i++) for (const k of [0, 1]) { const l = Math.round(i * .5); f.ground(b.x - 1 - l + k, b.y - 3 + i + bump, a); f.ground(b.x + l + k, b.y - 3 + i + bump, a); }
    for (let x = -4; x <= 5; x++) f.ground(b.x + x - 1, b.y + 2 + bump, a);
  }

  const press = createPress(canvas, {
    pitch: 5,
    resized(f) { list = starsFor(f.cols, f.rows, 5, 1.1); },
    paint(f, now) {
      const t = from === null ? 0 : calm() ? 4.3 : (now - from) % LAP;
      const waits = from === null;
      const morning = waits ? 0 : calm() ? .45 : smooth(t, 6, 7.6) * (1 - smooth(t, LAP - .7, LAP));
      const land = Math.round(f.rows * .62);
      const b = box(f);
      const sx = folder ? b.x : f.cols * .5;
      const r = f.rows * .34;
      const sy = land - mix(.05, .8, morning) * r;
      // Night, and warmer the nearer the sun; in the morning that reaches the whole sky.
      for (let y = 0; y < land + 3; y++) {
        for (let x = 0; x < f.cols; x++) {
          const far = Math.max(0, Math.hypot((x - sx) / 1.3, y - sy) - r);
          f.ground(x, y, tone(SKY, mix(.36, .24, morning) + Math.pow(clamp(far / mix(50, 120, morning)), .72) * .62, x, y));
        }
      }
      stars(f, list.filter((s) => Math.hypot((s.x - sx) / 1.3, s.y - sy) > r * 2.5), { time: now, show: 1 - morning, floor: .6 });
      sun(f, sx, sy, r, { roll: morning * 1.2, time: now, halo: .5 });
      for (let y = land - 3; y < f.rows; y++) {
        for (let x = 0; x < f.cols; x++) {
          if (y < land - 1.6 * Math.sin(x * .045 + .8)) continue;
          const g = noise(x * .11, y * .3);
          f.ground(x, y, tone(GROUND, g * .5 + morning * .42, x, y));
          f.dot(x, y, GROUND[0], 0);
        }
      }
      // Two silicons look on, and hop when the sun is up.
      silicons.forEach((s, i) => {
        const hop = morning > .6 && !calm() ? Math.round(Math.abs(Math.sin(now * 5 + i * 1.7)) * 2) : 0;
        for (const c of s.cells) f.square(Math.round(f.cols * s.x) + c.c, f.rows - s.up - 12 + c.r - hop, c.ink, 1);
      });
      const start = f.cols * .2; const end = folder ? b.x : f.cols * .5;
      const line = b.y + 1;
      if (folder) behind(f);
      // Its shade on the grass, so the shell stands off it.
      const shade = (x) => { for (let j = -7; j <= 7; j++) for (let i = -14; i <= 14; i++) if ((i / 14) ** 2 + (j / 7) ** 2 < 1 - hash(i, j, 3) * .3 && line + j > land) f.ground(Math.round(x) + i - 1, line + j + 1, SHADE); };
      if (waits) { shade(start); beetle.draw(f, { x: start, y: line, span: 24, turn: Math.PI / 2, mark: shine(sx, sy, r), walk: Math.sin(now * 1.6) * .5 }); }
      if (!waits) {
        const fall = clamp((t - .15) / .75);
        const over = t > .9 ? Math.abs(Math.sin((t - .9) * 7)) * 5 * Math.max(0, 1 - (t - .9) * 1.6) : 0;
        if (t < 2.5) parcel(f, start, mix(-9, line, fall * fall) - over, 1 - smooth(t, 1.9, 2.5));
        const way = clamp((t - 2.7) / 2.9);
        const gone = folder && way >= 1;
        if (t > 2.3 && !gone && way < .97 && (folder || t < 6.8)) shade(mix(start, end, way));
        if (t > 1.9 && !gone) beetle.draw(f, { x: mix(start, end, way), y: line, span: 24, turn: Math.PI / 2, mark: shine(sx, sy, r), walk: way * 26, show: smooth(t, 1.9, 2.5) * (folder ? 1 : 1 - smooth(t, LAP - .7, LAP - .1)), ...(folder ? {} : { open: smooth(t, 7, 7.5), beat: Math.sin(t * 30) * .1 }) });
      }
      if (folder) front(f, t > 5.5 && t < 5.75 ? 1 : 0);
      // And out it comes: open, in the morning.
      const up = smooth(t, 6.9, 8.2);
      if (folder && up > 0 && !calm()) beetle.draw(f, { x: mix(b.x, f.cols * .47, up), y: mix(b.y - 4, f.rows * .36, up) + Math.sin(t * 2.4) * 1.2, span: mix(12, 21, up), turn: -.35 + Math.sin(t * 1.7) * .1, open: smooth(t, 6.9, 7.3), beat: Math.sin(t * 34) * .12, show: 1 - smooth(t, LAP - .7, LAP - .1) });
      const at = waits ? -1 : calm() ? -1 : t < 2.6 ? 0 : t < 6 ? 1 : 2;
      if (at !== told) { told = at; step(at); }
    },
  });
  const run = () => (calm() ? press.still() : press.play());
  return {
    wait() { from = null; run(); },
    go() { from = performance.now() / 1000; run(); },
    end: () => press.end(),
  };
}
