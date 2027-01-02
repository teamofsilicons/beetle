// The people of Beetle's site. A silicon is a creature of squares (web/avatar.js); a person is printed in dots.
// Each is a few shapes on a sheet of 100 by 100, sampled into a grid of dots, with eyes and a mouth that move.
import { hash } from './print.js';

const N = 34;                        // dots across
const oval = (x, y, rx, ry = rx) => `M${x - rx} ${y}a${rx} ${ry} 0 1 0 ${rx * 2} 0a${rx} ${ry} 0 1 0 ${-rx * 2} 0z`;
const BODY = 'M6 101C6 86 22 80 37 76.500L50 80 63 76.500C78 80 94 86 94 101z';
const NECK = 'M42 58h16v17l-8 7-8-7z';
const HEAD = 'M31 41c0-15 8-22 19-22s19 7 19 22c0 7-1 13-4.500 18-3.500 5-9 8.500-14.500 8.500S39 64 35.500 59C32 54 31 48 31 41z';
const EARS = oval(31, 46, 3.4, 4.6) + oval(69, 46, 3.4, 4.6);
const CREW = 'M37 76.500 50 80l13-3.500-2.500 5C57 85 54 86 50 86s-7-1-10.500-4.500z';

// back: behind the head. front: over it. Later shapes lie over earlier ones.
const PEOPLE = {
  ana: { ground: '#d9f2cd', skin: '#f0bd98', back: [[oval(50, 12, 10, 9), '#2b2422'], [oval(50, 38, 23, 25), '#2b2422']], top: '#fff8ea', collar: '#efe3cb', front: [['M30 42c-1-16 8-25 20-25s21 9 20 25c-3-5-5-11-7-15-8 4-20 4-26 0-2 4-4 10-7 15z', '#2b2422'], ['M44 14h12v6H44z', '#e8453c']] },
  ivy: { ground: '#ffe1c7', skin: '#7a4a35', back: [[oval(50, 32, 24, 23), '#1d1716']], top: '#7b4fd6', collar: '#ffffff', front: [['M31 38c0-13 8-20 19-20s19 7 19 20c-3-6-7-9-10-10-6 2-12 2-18 0-3 1-7 4-10 10z', '#1d1716'], [oval(30, 54, 2.4), '#ffc72e'], [oval(70, 54, 2.4), '#ffc72e']] },
  jon: { ground: '#d6e8fb', skin: '#f4c6a5', back: [], top: '#ef6a2f', collar: '#c94f1a', front: [['M31 50c2 2 4 3 6 2 4-3 8-4 13-4s9 1 13 4c2 1 4 0 6-2 0 8-2 13-5 17-4 5-9 7-14 7s-10-2-14-7c-3-4-5-9-5-17z', '#c8622a'], [oval(50, 58.5, 6, 2.8), '#f4c6a5'], ['M30 40c-2-16 8-24 21-24 14 0 20 9 19 24-3-4-4-8-5-12-6 1-10 0-14-2-4 3-10 4-16 3-2 3-3 7-5 11z', '#c8622a']], glasses: '#1d1d1c' },
  bo: { ground: '#fff0bd', skin: '#dfa67a', back: [], top: '#1f4f8f', collar: '#173d70', front: [['M30 41c-3-17 7-27 22-27 13 0 20 9 18 27-3-4-4-9-5-13-10 2-19 1-27-4-3 5-5 11-8 17z', '#191a1f']] },
  noor: { ground: '#fbdde6', skin: '#d9a27c', back: [[oval(50, 43, 27, 31), '#1f7a6d'], ['M25 50h50l8 51H17z', '#1f7a6d']], top: '#1f7a6d', collar: '#186357', front: [['M27 44c0-19 9-28 23-28s23 9 23 28c0 9-2 17-6 22 0-4 1-10 1-20 0-13-7-20-18-20s-18 7-18 20c0 10 1 16 1 20-4-5-6-13-6-22z', '#1f7a6d'], ['M34 62c5 6 10 8 16 8s11-2 16-8l6 22H28z', '#2a9485']] },
  leo: { ground: '#e7defd', skin: '#5b382b', back: [], top: '#ffc72e', collar: '#5b382b', stripes: '#e8453c', front: [['M32 36V17c6-4 30-4 36 0v19c-2-4-4-6-6-7-8 1-16 1-24 0-2 1-4 3-6 7z', '#15110f'], ['M36 58c3 2 8-1 14-1s11 3 14 1c-3 6-8 9-14 9s-11-3-14-9z', '#2a1a14'], [oval(50, 59.5, 5, 2), '#5b382b']] },
  rosa: { ground: '#d3f1ee', skin: '#f3c9ae', back: [[oval(50, 42, 27, 28), '#d9d3c7'], [oval(28, 60, 9, 13), '#d9d3c7'], [oval(72, 60, 9, 13), '#d9d3c7']], top: '#c2366b', collar: '#f3c9ae', front: [['M29 46c-3-19 8-29 23-29 14 0 21 11 19 29-4-5-6-11-8-17-9 5-18 6-27 4-2 4-4 9-7 13z', '#e9e4da']] },
  theo: { ground: '#ffd9cf', skin: '#f2c4a0', back: [[oval(50, 42, 24, 20), '#a8692f']], top: '#3b3b39', collar: '#2a2a28', front: [[oval(35, 33, 5) + oval(44, 31, 5) + oval(55, 31, 5) + oval(65, 33, 5), '#a8692f'], [oval(50, 27, 33, 6), '#3a2c22'], ['M32 27c0-15 6-20 18-20s18 5 18 20z', '#4a382b'], ['M32 22h36v5H32z', '#e8453c']] },
  maya: { ground: '#dcefff', skin: '#c98d63', back: [[oval(50, 40, 25, 26), '#4a2a1c'], ['M25 42h50l4 44H21z', '#4a2a1c']], top: '#3c8a45', collar: '#c98d63', front: [['M30 46c-3-18 7-29 20-29s23 11 20 29c-4-6-6-13-14-20-7 8-18 11-26 20z', '#4a2a1c']] },
  sam: { ground: '#eaf7e1', skin: '#eab68f', back: [], top: '#33405e', collar: '#ffffff', front: [['M30 42c-2-17 7-25 21-25 13 0 20 8 19 25-3-4-4-8-5-12-12 1-20-1-25-5-4 4-7 10-10 17z', '#3a2a20'], ['M47 82h6l2 19H45z', '#e8453c']] },
};
// And one guest who is not a person (desk.js, room).
PEOPLE.fernando = { beast: true, ground: '#bfe3a4', skin: '#f6efe2', top: '#efe7d8', back: [['M40 27C37 12 27 4 15 7c9 4 14 11 17 25z', '#8a7459'], ['M60 27c3-15 13-23 25-20-9 4-14 11-17 25z', '#8a7459'], ['M34 34C23 27 8 30 3 41c9 8 23 6 31 2z', '#e2d6c2'], ['M66 34c11-7 26-4 31 7-9 8-23 6-31 2z', '#e2d6c2'], ['M30 37c-7-3-15-2-20 3 6 4 14 4 20 2zM70 37c7-3 15-2 20 3-6 4-14 4-20 2z', '#f0b8a8']],
  front: [['M35 70h30l12 32H23z', '#efe7d8'], ['M31 36c1-12 9-16 19-16s18 4 19 16c1 10-3 20-5 28-2 10-5 19-14 19s-12-9-14-19c-2-8-6-18-5-28z', '#f8f2e7'], ['M31 36c1-9 5-13 11-15 4 8 4 19 0 27-3 4-7 4-9 2-1-5-2-9-2-14z', '#b0713a'], [oval(50, 22, 9, 6), '#e2d6c2'], [oval(50, 71, 12, 11), '#f3cdbc'], ['M44 82h12l-3 13-3 5-3-5z', '#e2d6c2'], ['M30 88h40v6H30z', '#e8453c'], [oval(50, 95, 5), '#ffc72e']] };
export const PERSONS = Object.keys(PEOPLE);

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const printed = new Map();
function print(who) {
  if (printed.has(who)) return printed.get(who);
  const p = PEOPLE[who];
  const shade = rgb(p.skin).map((v) => Math.round(v * .86));
  const build = p.beast ? [] : [[BODY, p.top], [EARS, p.skin], [NECK, shade], [CREW, p.collar], [HEAD, p.skin]];
  const layers = [...p.back, ...build, ...p.front].map(([d, c]) => [new Path2D(d), typeof c === 'string' ? rgb(c) : c]);
  const test = document.createElement('canvas').getContext('2d');
  const body = layers.find(([, c], i) => i === p.back.length)[0];
  const dots = [];
  for (let r = 0; r < N; r++) {
    for (let c = 0; c < N; c++) {
      const x = ((c + .5) / N) * 100; const y = ((r + .5) / N) * 100;
      let on = null;
      for (const [path, colour] of layers) if (test.isPointInPath(path, x, y)) on = path === body && p.stripes && Math.floor(y / 6) % 2 ? rgb(p.stripes) : colour;
      if (!on) continue;
      const light = 1 + (50 - x) * .0016 + (46 - y) * .0006 + (hash(c, r, who.length) - .5) * .11;     // lit from the left, and no two dots the same
      dots.push([c + .5, r + .5, `rgb(${on.map((v) => Math.max(0, Math.min(255, Math.round(v * light + (light - 1) * 26)))).join()})`]);
    }
  }
  const it = { ...p, dots, shade: `rgb(${rgb(p.skin).map((v) => Math.round(v * .5)).join()})` };
  printed.set(who, it);
  return it;
}

// A person on a square sheet of `size`. look: where the eyes go, -1 to 1 each way. shut: 0 to 1. say: how open the
// mouth is. mood: glad (as they are), flat, cross, doubt, gasp or laugh. chew: -1 to 1, for who eats all day.
export function person(ctx, who, size, { look = [0, 0], shut = 0, say = 0, mood = 'glad', chew = 0, ground = true } = {}) {
  const p = print(who);
  const u = size / N; const k = size / 100;
  ctx.clearRect(0, 0, size, size);
  if (ground) { ctx.fillStyle = p.ground; ctx.fillRect(0, 0, size, size); }
  for (const [x, y, c] of p.dots) { ctx.fillStyle = c; ctx.beginPath(); ctx.arc(x * u, y * u, u * .5, 0, 7); ctx.fill(); }
  const round = (x, y, rx, ry, c) => { ctx.fillStyle = c; ctx.beginPath(); ctx.ellipse(x * k, y * k, rx * k, Math.max(.35, ry) * k, 0, 0, 7); ctx.fill(); };
  const line = (c, w, ...at) => { ctx.strokeStyle = c; ctx.lineWidth = w * k; ctx.beginPath(); at.forEach(([x, y], i) => (i ? ctx.lineTo(x * k, y * k) : ctx.moveTo(x * k, y * k))); ctx.stroke(); };
  const bow = (c, w, x, y, r, from, to) => { ctx.strokeStyle = c; ctx.lineWidth = w * k; ctx.beginPath(); ctx.arc(x * k, y * k, r * k, from, to); ctx.stroke(); };
  ctx.lineCap = ctx.lineJoin = 'round';
  if (p.beast) {                                                   // eyes at the sides with flat pupils, and a mouth that goes round
    for (const x of [37.5, 62.5]) { round(x, 42, 4.6, 4.6 * (1 - shut), '#ffe08a'); if (shut < .5) { ctx.fillStyle = '#131312'; ctx.fillRect((x + look[0] * 1.2 - 3.1) * k, (42 + look[1] - 1.15) * k, 6.2 * k, 2.3 * k); } }
    for (const x of [46, 54]) round(x + chew * .5, 68, 1.3, 1.7, '#7a4a3f');
    if (say > .08) round(50, 76, 5, 1.4 + say * 4, '#5a1f1c');
    else line('#7a4a3f', 1.6, [44.5 + chew * 2.6, 75.5], [50 + chew * 3.4, 76.5 + Math.abs(chew)], [55.5 + chew * 2.6, 75.5]);
    return;
  }
  const wide = mood === 'gasp' ? 1.28 : 1;
  if (mood === 'laugh') for (const x of [42, 58]) bow('#131312', 1.9, x, 47, 3.7, Math.PI + .25, -.25);
  else for (const x of [42, 58]) {
    round(x, 45, 3.7 * wide, 3.7 * wide * (1 - shut), '#fff');
    round(x + look[0] * 1.3, 45 + look[1] * 1.2, 2.3, 2.3 * (1 - shut), '#131312');
  }
  if (p.glasses) { for (const x of [42, 58]) bow(p.glasses, 1.5, x, 45, 6.3, 0, 7); line(p.glasses, 1.5, [48.3, 44], [51.7, 44]); }
  const brow = (l, r) => { line(p.shade, 1.7, [37.5, l[0]], [46, l[1]]); line(p.shade, 1.7, [54, r[0]], [62.5, r[1]]); };
  if (mood === 'cross') brow([37.2, 40], [40, 37.2]);
  if (mood === 'doubt') brow([39.6, 39.6], [35.2, 36.4]);
  if (mood === 'gasp') brow([36.6, 35.4], [35.4, 36.6]);
  if (say > .08) round(50, 58.5, 4.4, 1 + say * 3.4, '#5a1f1c');
  else if (mood === 'gasp') round(50, 59.5, 2.5, 3.1, '#5a1f1c');
  else if (mood === 'laugh') { ctx.fillStyle = '#5a1f1c'; ctx.beginPath(); ctx.arc(50 * k, 55.5 * k, 7 * k, 0, Math.PI); ctx.closePath(); ctx.fill(); round(50, 60.6, 3.2, 1.5, '#e9786f'); }
  else if (mood === 'flat') line(p.shade, 1.7, [45, 58.5], [55, 58.5]);
  else if (mood === 'doubt') line(p.shade, 1.7, [45, 59.3], [55, 57.3]);
  else if (mood === 'cross') bow(p.shade, 1.7, 50, 63.5, 6.2, Math.PI + .75, -.75);
  else bow(p.shade, 1.7, 50, 53.5, 6.6, .7, Math.PI - .7);
}

// A person who is there: looks about, blinks, and talks while it has the class "talking". Whoever sets `canvas.mind` tells
// it how to feel ({ mood, look, talks }); without that it is glad, and looks where it likes.
export function alive(canvas, who = canvas.dataset.person) {
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const ctx = canvas.getContext('2d');
  const size = canvas.width = canvas.height = Math.round(Math.min(1200, Math.max(canvas.clientWidth, canvas.clientHeight, 60) * Math.min(2, devicePixelRatio)));
  const seed = [...who].reduce((n, c) => n + c.charCodeAt(0), 0);
  const { beast } = PEOPLE[who];
  let seen = false; let was = '';
  const draw = (now) => {
    const t = now / 1000 + seed;
    const beat = Math.floor(t / 2.6);
    const { mood = 'glad', look = [(hash(beat, seed) - .5) * 1.8, (hash(seed, beat) - .5) * .9], talks = false } = canvas.mind || {};
    const shut = !still && (t % 4.100) < .13 ? 1 : 0;
    const talking = !still && (talks || canvas.closest('.talking'));
    const say = talking ? Math.max(0, Math.sin(t * 17) * .5 + Math.sin(t * 11.3) * .5) : 0;
    const chew = beast && !talking ? Math.sin(t * 7).toFixed(1) : 0;
    const key = `${look}|${shut}|${say.toFixed(1)}|${mood}|${chew}`;
    if (key !== was) { was = key; person(ctx, who, size, { look, shut, say: +say.toFixed(1), mood, chew: +chew }); }
  };
  canvas.redraw = () => draw(performance.now());
  draw(0);
  if (still) return;
  let last = 0;
  const tick = (now) => { if (!seen) return; if (now - last > 80) { last = now; draw(now); } requestAnimationFrame(tick); };
  new IntersectionObserver(([e]) => { const on = e.isIntersecting; if (on && !seen) { seen = true; requestAnimationFrame(tick); } else if (!on) seen = false; }).observe(canvas);
}
