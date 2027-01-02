// Festivals of India, and of Nepal. No gods, nobody's holy signs: what people hang up, light, fly, tie and eat.
import { charm, garland, scatter, scene } from './pen.mjs';
import { C, apple, around, at, bloom, box, candle, dot, el, flame, g, leaf, line, marigold, oval, path, poly, put, star } from './things.mjs';

const GOLD = '#d9a53a'; const BRASS = '#e3b04b'; const BRASS2 = '#c48f2e';
const mari = (i, r = 4.1) => marigold(r, i % 2 ? C.gold : C.orange, i % 2 ? '#f9c64f' : '#f7a23b', i % 2 ? C.yellow : C.gold);

// ---------- Holi: colour ----------

const POWDER = ['#ee4f8b', '#ffc83d', '#4bb56a', '#3f8fe0', '#9159d1', '#f5803a'];
const puff = (c, r, seed) => g({}, [[0, 0, 1], [-0.72, 0.16, 0.62], [0.74, 0.1, 0.66], [-0.34, -0.56, 0.62], [0.42, -0.54, 0.58], [0.05, 0.5, 0.66], [-1.16, -0.3, 0.2], [1.18, -0.44, 0.16], [0.2, -1.26, 0.15], [-0.8, -0.98, 0.12], [1.02, 0.72, 0.14]].map(([x, y, s], i) => dot(x * r + ((seed * i) % 3) - 1, y * r, s * r, c)));
const heap = (x, y, w, c, top) => at(x, y, path(`M${-w / 2} 0C${-w * 0.36} ${-w * 0.1} ${-w * 0.16} ${-w * 0.52} 0 ${-w * 0.54}C${w * 0.16} ${-w * 0.52} ${w * 0.36} ${-w * 0.1} ${w / 2} 0Z`, c), path(`M${-w * 0.14} ${-w * 0.44}C${-w * 0.06} ${-w * 0.56} ${w * 0.06} ${-w * 0.56} ${w * 0.14} ${-w * 0.44}C${w * 0.06} ${-w * 0.38} ${-w * 0.06} ${-w * 0.38} ${-w * 0.14} ${-w * 0.44}Z`, top));
const pom = (c) => () => g({}, line('M0 0V3.4', '#b9b1a6', 0.9), dot(0, 7.4, 4, c), around(9, () => dot(0, -4, 1.3, c)).map((x) => at(0, 7.4, x)));
const holi = {
  id: 'holi', alt: 'A plate with heaps of coloured powder, and clouds of colour above it', wash: { light: '#fdf7f9', dark: '#211a1f' }, opening: { moves: 'burst', shapes: ['dot', 'glow'], colours: POWDER },
  pieces: {
    garland: garland({ seed: 'holi', things: POWDER.map(pom), gap: 15, drop: [4, 6] }),
    charm: charm([[31, 9, 3.6, 0], [35.4, 13.6, 1.7, 1], [26.6, 6.2, 1.6, 2], [7.6, 30.6, 3, 3], [5, 25.6, 1.4, 4], [12.4, 34.6, 1.5, 5]].map(([x, y, r, i]) => dot(x, y, r, POWDER[i]))),
    scene: scene(
      put(84, 66, 1, 0, puff(POWDER[0], 27, 2)), put(236, 64, 1, 0, puff(POWDER[3], 27, 4)), put(128, 46, 1, 0, puff(POWDER[1], 23, 5)), put(194, 44, 1, 0, puff(POWDER[2], 22, 7)), put(161, 62, 1, 0, puff(POWDER[4], 21, 1)),
      oval(160, 150, 112, 21, BRASS2), oval(160, 146, 112, 21, BRASS), oval(160, 145, 99, 16, '#f2cf7d'),
      heap(102, 149, 48, POWDER[2], '#7acb92'), heap(218, 149, 48, POWDER[1], '#ffe08a'), heap(160, 144, 46, POWDER[4], '#b48ae2'), heap(130, 156, 50, POWDER[0], '#f88bb3'), heap(191, 156, 50, POWDER[3], '#7db6ee')),
  },
};

// ---------- Makar Sankranti and Pongal: kites, and the pot that boils over ----------

const kite = (w, a, b, tail = C.coral) => { const h = w * 0.62; return g({}, line(`M0 ${h}C${w * 0.16} ${h + w * 0.3} ${-w * 0.16} ${h + w * 0.5} 0 ${h + w * 0.84}`, '#a79f94', Math.max(0.6, w * 0.03)), poly([[0, -h], [w * 0.5, 0], [0, h], [-w * 0.5, 0]], a), poly([[0, -h], [w * 0.5, 0], [0, h]], b), line(`M0 ${-h}V${h}M${-w * 0.5} 0Q0 ${-w * 0.36} ${w * 0.5} 0`, '#8a5536', Math.max(0.5, w * 0.022)), poly([[0, h * 0.86], [w * 0.15, h * 1.2], [-w * 0.15, h * 1.2]], tail)); };
const cane = (x, y, deg, h) => put(x, y, 1, deg, Array.from({ length: 6 }, (_, i) => box(-3.6, -h + (h / 6) * i, 7.2, h / 6 - 1.3, 2, i % 2 ? '#8a5a86' : '#9d6c98')), [-46, -18, 14, 44, 70].map((d, i) => put(0, -h + 3, 1, d, path(`M0 0C${5 - i} -16 ${3 + i} -34 ${i % 2 ? 12 : -10} -44C2 -34 -5 -14 0 0Z`, i % 2 ? C.green : C.leaf))));
const sankranti = {
  id: 'sankranti', alt: 'A pot of Pongal that boils over between two stalks of sugar cane, and paper kites', wash: { light: '#fbfaf1', dark: '#1e1d16' }, opening: { moves: 'rise', shapes: ['paper', 'dot'], colours: [C.coral, C.gold, C.teal, C.purple, C.green] },
  pieces: {
    garland: garland({ seed: 'sankranti', gap: 18, drop: [3, 5], sway: 9, things: [[C.coral, C.gold], [C.teal, C.sky], [C.purple, C.pink], [C.green, C.yellow]].map(([a, b]) => () => at(0, 5.6, poly([[0, -5.8], [4.7, 0], [0, 5.8], [-4.7, 0]], a), poly([[0, -5.8], [4.7, 0], [0, 5.8]], b), poly([[0, 5], [1.5, 8], [-1.5, 8]], a))) }),
    charm: charm(line('M25 21C30 20 31 15 32 11', '#a79f94', 0.8), put(32, 8.4, 0.86, 18, kite(13, C.coral, C.gold, C.teal))),
    scene: scene(
      line('M56 106C74 140 96 158 118 166M262 96C250 136 232 154 206 166', '#b9b1a6', 1.1),
      put(52, 60, 1, -16, kite(52, C.coral, C.gold, C.purple)), put(266, 54, 1, 15, kite(50, C.teal, C.sky, C.coral)), put(98, 30, 1, 10, kite(24, C.purple, C.pink, C.gold)), put(222, 24, 1, -12, kite(22, C.green, C.yellow, C.coral)),
      cane(120, 166, -7, 92), cane(200, 166, 7, 92),
      // The pot, tied with turmeric leaves, and the milk that runs over its rim.
      path('M118 128C118 110 132 102 160 102S202 110 202 128C202 152 186 166 160 166S118 152 118 128Z', C.clay), path('M118 128C118 124 119 120 121 117C140 126 180 126 199 117C201 120 202 124 202 128C202 131 201.600 134 201 137C180 146 140 146 119 137C118.400 134 118 131 118 128Z', '#cf6f43'),
      [-30, -18, -6, 6, 18, 30].map((x) => dot(160 + x, 133.6 - Math.abs(x) * 0.1, 2.3, C.cream)),
      path('M129 103H191L187 92H133Z', '#a84f2b'), oval(160, 92, 30, 6.4, '#cf6f43'),
      path('M134 91C132 82 142 80 145 76C149 70 158 72 161 74C166 69 177 71 178 78C186 79 189 85 186 91C190 96 188 108 184 108S180 98 176 98S172 116 167 116S162 100 157 100S152 112 148 112S144 98 140 98S133 98 134 91Z', '#fff6e2', { stroke: '#e9dcbd', 'stroke-width': 1 }),
      [[150, 84], [162, 81], [171, 86], [157, 90]].map(([x, y]) => dot(x, y, 1.5, C.gold)), put(122, 106, 1, 62, leaf(24, C.green)), put(199, 106, 1, -62, leaf(24, C.green)), mariAt(160, 103, 6)),
  },
};
function mariAt(x, y, r) { return at(x, y, marigold(r)); }

// ---------- Raksha Bandhan: the band a sister ties ----------

const rakhi = (r) => g({}, around(16, () => oval(0, -r * 0.84, r * 0.15, r * 0.2, GOLD)), dot(0, 0, r * 0.8, C.red), around(12, () => path(`M0 ${-r * 0.3}C${r * 0.13} ${-r * 0.45} ${r * 0.1} ${-r * 0.64} 0 ${-r * 0.74}C${-r * 0.1} ${-r * 0.64} ${-r * 0.13} ${-r * 0.45} 0 ${-r * 0.3}Z`, C.gold)), around(12, () => dot(0, -r * 0.68, r * 0.045, C.cream), 15), dot(0, 0, r * 0.38, C.teal), around(10, () => dot(0, -r * 0.3, r * 0.055, C.cream)), dot(0, 0, r * 0.2, C.pink), dot(0, 0, r * 0.09, C.cream));
const cord = (d, w) => [line(d, C.red, w), line(d, C.gold, w * 0.36, { 'stroke-dasharray': `${w * 0.9} ${w * 1.1}` })];
const tassel = (c, s = 1) => g(`scale(${s})`, dot(0, 0, 3.4, C.gold), path('M-3 3H3L5 19H-5Z', c), line('M-2.4 8L-3.2 18M0 8V18.6M2.4 8L3.2 18', '#ffffff', 0.7, { opacity: 0.5 }));
const raksha = {
  id: 'raksha-bandhan', alt: 'A rakhi: a round ornament on a twisted thread of red and gold', wash: { light: '#fdf8f3', dark: '#211b17' }, opening: { moves: 'fall', shapes: ['petal', 'dot'], colours: [C.red, C.gold, C.pink, C.teal] },
  pieces: {
    garland: garland({ seed: 'raksha', string: C.red, width: 1.8, gap: 30, drop: [5, 7], things: [() => rakhi(5.6), () => at(0, 0.6, tassel(C.red, 0.6)), () => rakhi(4.4), () => at(0, 0.6, tassel(C.teal, 0.6))] }),
    charm: charm(cord('M19.500 30.500Q24 35 30 32T38 33', 1.7), at(29.6, 30.4, rakhi(6.2))),
    scene: scene(cord('M18 78C60 52 84 112 160 92S262 54 302 84', 6.4), at(18, 80, tassel(C.red, 1.25)), at(302, 86, tassel(C.red, 1.25)), [[58.4, 75.2], [244.5, 69.3]].map(([x, y]) => at(x, y, rakhi(13))), [[41.6, 71.4], [80, 84.6], [224.2, 73.7], [272, 70.4]].map(([x, y]) => dot(x, y, 4.6, C.teal)), at(160, 92, rakhi(56)),
      [[70, 142, 0], [112, 156, 1], [208, 156, 2], [250, 142, 0], [92, 34, 1], [228, 34, 2]].map(([x, y, i]) => put(x, y, 1, i * 40, bloom(8, [C.pink, C.coral, C.rose][i], C.gold)))),
  },
};

// ---------- Ganesh Chaturthi: modak, hibiscus and grass ----------

const modak = (w) => g({}, path(`M${-w / 2} 0C${-w * 0.56} ${-w * 0.4} ${-w * 0.2} ${-w * 0.5} ${-w * 0.07} ${-w * 0.82}Q0 ${-w * 0.98} ${w * 0.07} ${-w * 0.82}C${w * 0.2} ${-w * 0.5} ${w * 0.56} ${-w * 0.4} ${w / 2} 0Q0 ${w * 0.16} ${-w / 2} 0Z`, '#fbe9c6'), line(`M${-w * 0.02} ${-w * 0.84}C${-w * 0.1} ${-w * 0.5} ${-w * 0.36} ${-w * 0.36} ${-w * 0.33} ${w * 0.02}M0 ${-w * 0.84}C${-w * 0.03} ${-w * 0.5} ${-w * 0.14} ${-w * 0.3} ${-w * 0.12} ${w * 0.06}M${w * 0.01} ${-w * 0.84}C${w * 0.04} ${-w * 0.5} ${w * 0.15} ${-w * 0.3} ${w * 0.12} ${w * 0.06}M${w * 0.02} ${-w * 0.84}C${w * 0.1} ${-w * 0.5} ${w * 0.36} ${-w * 0.36} ${w * 0.33} ${w * 0.02}`, '#dcb978', w * 0.032));
const hibiscus = (r) => g({}, around(5, () => path(`M0 0C${-r * 0.62} ${-r * 0.3} ${-r * 0.6} ${-r} ${-r * 0.1} ${-r}C${r * 0.1} ${-r * 0.9} ${r * 0.66} ${-r * 0.96} ${r * 0.44} ${-r * 0.42}C${r * 0.3} ${-r * 0.16} ${r * 0.1} 0 0 0Z`, C.red)), dot(0, 0, r * 0.26, '#a92c3a'), line(`M0 0C${r * 0.2} ${-r * 0.2} ${r * 0.34} ${-r * 0.5} ${r * 0.36} ${-r * 0.78}`, C.gold, r * 0.1), dot(r * 0.36, -r * 0.8, r * 0.1, C.yellow), dot(r * 0.24, -r * 0.68, r * 0.07, C.yellow));
const grass = (deg) => g(`rotate(${deg})`, path('M0 0C-3 -16 -12 -26 -22 -32C-10 -30 -2 -22 0 -8C1 -24 0 -36 -3 -46C5 -36 6 -22 4 -8C8 -20 16 -28 25 -31C15 -24 7 -12 5 0Z', C.green));
const ganesh = {
  id: 'ganesh-chaturthi', alt: 'Modak, sweet dumplings, on a banana leaf with red hibiscus flowers', wash: { light: '#fdf8f2', dark: '#211b16' }, opening: { moves: 'fall', shapes: ['petal', 'leaf'], colours: [C.red, C.orange, C.gold, C.green] },
  pieces: {
    garland: garland({ seed: 'ganesh', string: C.leaf, over: (i) => mari(i, 3.2), gap: 8, drop: [3.6, 5], sway: 3, things: [(i) => mari(0), () => mari(1), () => mari(0), () => g({}, leaf(11, C.leaf, C.deep), at(0, 1, hibiscus(5)))] }),
    charm: charm(at(29.6, 35.4, modak(14.5))),
    scene: scene(
      path('M26 150C60 118 118 114 178 122C236 128 274 136 298 148C262 168 196 176 138 172C88 170 48 164 26 150Z', C.leaf), line('M34 150C110 142 210 142 290 149', '#8fd0a4', 2.2), line('M70 147L82 130M104 145L118 124M214 144L204 126M250 146L240 131M84 149L96 166M130 147L140 170M200 146L192 170M238 147L228 165', C.deep, 1.3),
      put(70, 130, 1, -18, grass(0)), put(252, 130, 1, 20, grass(0)),
      at(160, 103, modak(42)), at(128, 128, modak(42)), at(192, 128, modak(42)), at(98, 146, modak(44)), at(160, 148, modak(46)), at(222, 146, modak(44)),
      put(62, 142, 1, -14, hibiscus(21)), put(259, 142, 1, 20, hibiscus(21)), at(82, 158, marigold(8)), at(238, 159, marigold(8)), at(160, 163, marigold(7, C.gold, '#f9c64f', C.yellow))),
  },
};

// ---------- Dussehra and Dashain: marigolds over the door, and the golden leaves of the apta tree ----------

const apta = (s, c = GOLD) => g(`scale(${s})`, path('M0 0C-5 -3 -10 -8 -9.500 -14C-9 -19 -4 -20 -1.500 -15.500Q0 -12.500 1.500 -15.500C4 -20 9 -19 9.500 -14C10 -8 5 -3 0 0Z', c), line('M0 1V-11M0 -3L-5 -12M0 -3L5 -12', '#b07f22', 0.9), line('M0 0V4', '#b07f22', 1.3));
const banana = (flip) => g(flip ? 'scale(-1 1)' : {}, path('M-5 0C-4 -40 -4 -70 -3 -96H4C4 -70 5 -40 6 0Z', '#9ccc8f'), line('M-1 -4V-90M3 -4V-90', '#7db573', 1.3), [[-58, 58, C.leaf], [-24, 62, C.green], [12, 58, C.leaf], [48, 52, C.green], [84, 44, C.leaf]].map(([d, l, c]) => put(0.5, -94, 1, d, path(`M0 0C${-l * 0.22} ${-l * 0.25} ${-l * 0.2} ${-l * 0.75} ${l * 0.06} ${-l}C${l * 0.24} ${-l * 0.72} ${l * 0.2} ${-l * 0.25} 0 0Z`, c), line(`M0 0C${l * 0.01} ${-l * 0.4} ${l * 0.02} ${-l * 0.7} ${l * 0.05} ${-l * 0.94}`, '#bfe3b4', 1.4))));
const row = (from, to, sag, count, r) => Array.from({ length: count }, (_, i) => { const t = i / (count - 1); return at(from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t + 4 * sag * t * (1 - t), mari(Math.floor(i / 2), r)); });
const dussehra = {
  id: 'dussehra', alt: 'Two banana plants with strings of marigolds between them, and golden leaves', wash: { light: '#fdf9ef', dark: '#211c13' }, opening: { moves: 'fall', shapes: ['leaf', 'petal'], colours: [GOLD, C.orange, C.gold, C.green] },
  pieces: {
    garland: garland({ seed: 'dussehra', string: C.leaf, over: (i) => mari(i, 3.2), gap: 7.6, drop: [3.4, 4.6], sway: 3, things: [() => mari(0), () => mari(1), () => g({}, line('M0 0V8', C.leaf, 0.8), at(0, 3.4, mari(0, 2.7)), at(0, 8, mari(1, 2.7)), at(0, 12.8, mari(0, 2.4))), () => mari(1), () => mari(0), () => put(0, 1, 0.5, 180, apta(1.05))] }),
    charm: charm(at(30.4, 30.6, marigold(6.6)), put(23.6, 36.2, 0.42, -60, apta(1)), put(36.4, 23.8, 0.42, 40, apta(1))),
    scene: scene(at(58, 168, banana(false)), at(262, 168, banana(true)),
      row([66, 52], [254, 52], 21, 25, 5.6), row([66, 52], [254, 52], 4, 25, 5.6), [[97, 64, 4], [128.500, 72, 5], [160, 75, 6], [191.500, 72, 5], [223, 64, 4]].map(([x, y, k]) => Array.from({ length: k }, (_, i) => at(x, y + i * 7.6, mari(i, 4.4)))),
      [[112, 158, -24, 1.5], [140, 164, 14, 1.7], [170, 161, -10, 1.7], [204, 160, 26, 1.5], [156, 150, 4, 1.5], [186, 168, 60, 1.2], [122, 171, -66, 1.2]].map(([x, y, d, s], i) => put(x, y, 1, d, apta(s, i % 2 ? GOLD : BRASS)))),
  },
};

// ---------- Guru Nanak Jayanti: candles and lights ----------

const guru = {
  id: 'guru-nanak', alt: 'Burning candles among marigolds', wash: { light: '#fdf9f0', dark: '#201c14' }, opening: { moves: 'rise', shapes: ['glow', 'dot'], colours: [C.gold, C.orange, C.yellow, C.sky] },
  pieces: {
    garland: garland({ seed: 'guru', things: [C.gold, C.orange, C.gold, C.sky].map((c, i) => () => (i === 1 ? at(0, 1, mari(0, 3.6)) : g({}, line('M0 0V3', '#b9b1a6', 0.9), dot(0, 5.2, 2.7, c), dot(-0.8, 4.3, 0.7, '#fff', { opacity: 0.7 })))), gap: 14, drop: [5, 7] }),
    charm: charm(at(31.6, 36, candle(5.4, 11, C.cream, C.orange))),
    scene: scene(
      [[52, 84, 4], [268, 84, 4], [86, 44, 3], [234, 44, 3], [124, 24, 2.6], [196, 24, 2.6]].map(([x, y, r], i) => at(x, y, dot(0, 0, r, i % 2 ? C.gold : C.orange), around(8, () => line(`M0 ${-r * 2}V${-r * 3.1}`, i % 2 ? C.gold : C.orange, r * 0.42)))),
      [[84, 152, 17, 42, '#f7b267'], [112, 156, 19, 66, C.cream], [138, 150, 17, 54, C.orange], [162, 158, 21, 88, '#fbd38a'], [188, 150, 17, 60, C.cream], [212, 156, 19, 74, C.orange], [238, 152, 17, 46, '#fbd38a']].map(([x, y, w, h, c], i) => at(x, y, candle(w, h, c, i % 2 ? C.gold : C.coral))),
      [[60, 158, 8], [76, 162, 9], [96, 162, 9.500], [122, 164, 9.500], [148, 163, 9], [176, 164, 9.500], [200, 162, 9], [226, 163, 9.500], [248, 160, 9], [264, 158, 7.500]].map(([x, y, r], i) => at(x, y, mari(i, r)))),
  },
};
export const all = [holi, sankranti, raksha, ganesh, dussehra, guru];
