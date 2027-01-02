// A country's own day: bunting, paper rosettes and confetti in its colours, for each set of colours there is
// (celebrations-days.js). Never its flag: nothing is drawn in the order, the shape or with the signs of one.
import { NATION_COLOURS } from '../../../server/celebrations-days.js';
import { charm, garland, scatter, scene } from './pen.mjs';
import { around, at, box, confetti, dot, g, line, oval, path, poly, put } from './things.mjs';

// What is white or black has a soft edge, so that it is there on a white and on a dark page.
const INK = { r: ['#dc4141', '#b93237'], m: ['#8d2740', '#701d33'], o: ['#f0852d', '#d06c19'], y: ['#f7c437', '#dba41f'], g: ['#3c9a5c', '#2d7c48'], b: ['#3566bd', '#284f99'], l: ['#5fb0e5', '#4395cc'], w: ['#f7f4ec', '#dfd9ca'], k: ['#4a4a50', '#36363b'] };
const WASH = { r: '#fdf7f6', m: '#fcf7f8', o: '#fdf8f2', y: '#fdfaf0', g: '#f6faf6', b: '#f6f8fc', l: '#f5f9fc', w: '#faf9f6', k: '#f8f8f8' };
const NIGHT = { r: '#211818', m: '#20181b', o: '#211b15', y: '#201d14', g: '#171d19', b: '#171a21', l: '#171c20', w: '#1d1d1c', k: '#1c1c1d' };
const edge = (c, w = 0.8) => (c === 'w' ? { stroke: '#d8d2c3', 'stroke-width': w } : c === 'k' ? { stroke: '#6b6b72', 'stroke-width': w } : {});

// A rosette of folded paper: rings of folds, one colour in the other.
function rosette(r, colours, count = 20) {
  const ring = (k, c, n) => around(n, (i) => poly([[0, 0], [-r * k * Math.sin(Math.PI / n), -r * k * Math.cos(Math.PI / n)], [0, -r * k * 1.03], [r * k * Math.sin(Math.PI / n), -r * k * Math.cos(Math.PI / n)]], INK[c][i % 2]));
  const [a, b, c] = [colours[0], colours[1 % colours.length], colours[2 % colours.length]];
  const rim = (k, x) => (x === 'w' || x === 'k' ? dot(0, 0, r * k + 0.9, x === 'w' ? '#d8d2c3' : '#6b6b72') : null);
  return g({}, rim(1, a), ring(1, a, count), ring(0.7, b, count), colours.length > 2 ? ring(0.42, c, count - 4) : null, dot(0, 0, r * 0.15, INK[a][0], edge(a)));
}
const ribbon = (r, c) => [-1, 1].map((s) => path(`M${s * r * 0.08} 0L${s * r * 0.62} ${r * 1.75}L${s * r * 0.34} ${r * 1.55}L${s * r * 0.12} ${r * 1.85}Z`, INK[c][s > 0 ? 1 : 0], edge(c, 0.6)));
const flag = (w, h, c) => path(`M${-w / 2} 0H${w / 2}L0 ${h}Z`, INK[c][0], { 'stroke-linejoin': 'round', stroke: INK[c][0], 'stroke-width': 1, ...edge(c) });
// Two bows of bunting over the picture.
function bows(colours) {
  const q = ([a, b, c], t) => [(1 - t) ** 2 * a[0] + 2 * t * (1 - t) * b[0] + t * t * c[0], (1 - t) ** 2 * a[1] + 2 * t * (1 - t) * b[1] + t * t * c[1]];
  const bow = (p, n, size, from) => g({}, line(`M${p[0]}Q${p[1]} ${p[2]}`, '#b9b1a6', 1.3), Array.from({ length: n }, (_, i) => { const t = (i + 0.5) / n; const [x, y] = q(p, t); const [x2, y2] = q(p, t + 0.01); return put(x, y, 1, (Math.atan2(y2 - y, x2 - x) * 180) / Math.PI * 0.8, flag(size, size * 1.16, colours[(i + from) % colours.length])); }));
  return [bow([[14, 22], [90, 72], [160, 20]], 8, 14.500, 0), bow([[160, 20], [230, 72], [306, 22]], 8, 14.500, 8)];
}

export const all = NATION_COLOURS.map((letters) => {
  const c = [...letters]; const at3 = (i) => c[i % c.length]; const turn = (n) => [...c.slice(n % c.length), ...c.slice(0, n % c.length)];
  const colours = c.map((x) => (x === 'w' ? '#e9e4d6' : INK[x][0]));
  const lead = c.find((x) => !'wk'.includes(x)) || c[0];
  return {
    id: `nation-${letters}`, alt: 'Paper rosettes and bunting', wash: { light: WASH[lead], dark: NIGHT[lead] }, opening: { moves: 'fall', shapes: ['paper', 'streamer', 'dot'], colours },
    pieces: {
      garland: garland({ seed: `nation${letters.length}`, gap: 13.500, drop: [4.400, 6], sway: 3, things: c.map((x) => () => flag(10.500, 11.500, x)) }),
      charm: charm(at(30.600, 27.600, ribbon(5.200, at3(1)), rosette(6.200, c.length > 1 ? c : [c[0], 'w'], 12))),
      scene: scene(bows(c), scatter(`n${letters}`, confetti(colours), { count: 16, out: [104, 146], tall: 0.5, y: 108 }),
        at(92, 118, ribbon(22, at3(2)), rosette(28, turn(1))), at(228, 118, ribbon(22, at3(2)), rosette(28, turn(1))), at(160, 104, ribbon(34, at3(1)), rosette(42, c.length > 1 ? c : [c[0], 'w'], 24))),
    },
  };
});
