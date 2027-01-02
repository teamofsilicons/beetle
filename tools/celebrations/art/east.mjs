// Festivals of East and Southeast Asia: China, Korea, Vietnam, Japan, and Vesak. No writing on anything, and no image of the
// Buddha: lanterns, flowers and food.
import { charm, garland, scene } from './pen.mjs';
import { C, around, at, blossom, box, branch, daisy, dot, el, flame, g, glint, lantern, leaf, line, lotus, oval, path, poly, put, scaled } from './things.mjs';

const plum = (r) => blossom(r, '#f48fb1', '#f9bdd1', C.gold); const apricot = (r) => blossom(r, '#ffcf3f', '#ffe27d', '#e08a2c'); const red = { body: '#dc3b3b', rib: '#b92c31' };
// A knot of cord with a tassel below.
const knot = (s, c = C.red) => g(`scale(${s})`, line('M0 0V3', c, 1), line('M0 3L5 8L0 13L-5 8ZM-3 3.500L7 13M3 3.500L-7 13', c, 1.7), line('M0 13V16', c, 1), path('M-1.800 16H1.800L2.600 25H-2.600Z', c));
const purse = (w, body, top, mark = null) => g({}, path(`M${-w * 0.2} ${w * 0.16}C${-w * 0.66} ${w * 0.4} ${-w * 0.6} ${w * 0.98} 0 ${w}C${w * 0.6} ${w * 0.98} ${w * 0.66} ${w * 0.4} ${w * 0.2} ${w * 0.16}Z`, body), path(`M${-w * 0.2} ${w * 0.16}L${-w * 0.34} ${-w * 0.14}L${-w * 0.17} ${-w * 0.04}L0 ${-w * 0.18}L${w * 0.17} ${-w * 0.04}L${w * 0.34} ${-w * 0.14}L${w * 0.2} ${w * 0.16}Z`, top, { stroke: top, 'stroke-width': w * 0.03, 'stroke-linejoin': 'round' }), box(-w * 0.24, w * 0.12, w * 0.48, w * 0.08, w * 0.04, C.gold), mark);

// ---------- Lunar New Year ----------

const lunar = {
  id: 'lunar-new-year', alt: 'Red lanterns under a branch of plum blossom', wash: { light: '#fdf6f4', dark: '#221817' }, opening: { moves: 'fall', shapes: ['petal', 'dot'], colours: ['#f48fb1', '#dc3b3b', C.gold, '#f9bdd1'] },
  pieces: {
    garland: garland({ seed: 'lunar', string: '#c9a557', gap: 20, drop: [3, 4.6], sway: 5, over: () => at(0, 0.6, plum(3)), things: [() => lantern(9, 10.5, { ...red, string: 1 }), () => at(0, 4, plum(4.2))] }),
    charm: charm(line('M31 17V20', '#c9a557', 0.9), at(31, 19.6, lantern(11.5, 11, red))),
    scene: scene(
      branch('M14 48C42 54 70 30 112 34S190 18 232 30S286 24 306 15M70 41C84 54 98 58 116 60M206 25C220 14 236 8 254 6', [], () => null, 4.6), branch('M116 60C124 62 130 66 136 72M254 6C262 5 268 2 274 -2', [], () => null, 2.6),
      at(100, 34, lantern(56, 62, { ...red, string: 15 })), at(214, 26, lantern(66, 74, { ...red, string: 18 })), at(160, 24, lantern(34, 38, { ...red, string: 12 })),
      [[20, 47, 9], [44, 43, 11], [66, 32, 8], [88, 52, 9], [118, 62, 10], [136, 73, 7], [134, 27, 10], [180, 22, 8], [246, 22, 11], [256, 6, 9], [276, 22, 9], [298, 18, 11], [30, 60, 6]].map(([x, y, r], i) => put(x, y, 1, i * 31, plum(r))),
      [[36, 96, 24], [62, 138, -30], [150, 132, 60], [266, 112, 10], [292, 76, -50], [284, 156, 32]].map(([x, y, d]) => put(x, y, 1, d, oval(0, 0, 4.4, 2.8, '#f48fb1')))),
  },
};

// ---------- Tết ----------

// Bánh chưng: a square of rice wrapped in green leaves and tied with strips of bamboo.
const banh = (w) => g({}, box(-w / 2, -w / 2, w, w, w * 0.07, '#3f8f58'), line(`M${-w * 0.5} ${-w * 0.18}H${w * 0.5}M${-w * 0.18} ${-w * 0.5}V${w * 0.5}`, '#35794a', w * 0.04), line(`M${-w * 0.5} ${-w * 0.25}H${w * 0.5}M${-w * 0.5} ${w * 0.25}H${w * 0.5}M${-w * 0.25} ${-w * 0.5}V${w * 0.5}M${w * 0.25} ${-w * 0.5}V${w * 0.5}`, '#ecd9a4', w * 0.045), dot(0, 0, w * 0.0, '#000'));
const envelope = (w, h) => g({}, box(-w / 2, 0, w, h, w * 0.08, C.red), path(`M${-w / 2} ${h * 0.06}L0 ${h * 0.3}L${w / 2} ${h * 0.06}V${w * 0.05}Q${w / 2} 0 ${w * 0.45} 0H${-w * 0.45}Q${-w / 2} 0 ${-w / 2} ${w * 0.05}Z`, '#c93a3f'), at(0, h * 0.6, apricot(w * 0.26)));
const tet = {
  id: 'tet', alt: 'Branches of yellow and pink blossom, rice cakes in green leaves, and a red envelope', wash: { light: '#fdf9ec', dark: '#201d13' }, opening: { moves: 'fall', shapes: ['petal', 'dot'], colours: ['#ffcf3f', '#f48fb1', C.red, '#ffe27d'] },
  pieces: {
    garland: garland({ seed: 'tet', string: C.leaf, gap: 14, drop: [3.4, 5], over: () => at(0, 0.6, apricot(3)), things: [() => at(0, 3, apricot(4.6)), () => envelope(6.6, 10.5), () => at(0, 3, plum(4.4)), () => leaf(9, C.leaf)] }),
    charm: charm(at(30.4, 30.4, apricot(7.4)), at(24.6, 36, apricot(3.6))),
    scene: scene(
      branch('M66 172C70 140 50 120 54 92S36 54 42 26M55 104C74 92 84 74 84 54M52 78C36 70 26 60 20 46', [[42, 26, 1], [47, 50, 1.15], [20, 46, 1], [30, 66, 0.8], [56, 80, 1], [84, 54, 1.15], [78, 76, 0.9], [66, 98, 1.1], [36, 84, 0.7], [58, 124, 0.9], [64, 30, 0.6], [100, 42, 0.6]], () => apricot(11), 4),
      branch('M254 172C250 140 270 120 266 92S284 54 278 26M265 104C246 92 236 74 236 54M268 78C284 70 294 60 300 46', [[278, 26, 1], [273, 50, 1.15], [300, 46, 1], [290, 66, 0.8], [264, 80, 1], [236, 54, 1.15], [242, 76, 0.9], [254, 98, 1.1], [284, 84, 0.7], [262, 124, 0.9], [256, 30, 0.6], [220, 42, 0.6]], () => plum(11), 4),
      put(132, 140, 1, 0, banh(50)), put(186, 142, 1, 0, banh(46)), put(160, 92, 1, 0, banh(46)), put(212, 130, 1, 14, envelope(26, 42)), put(108, 140, 1, -12, envelope(24, 38)),
      [[130, 30], [160, 40], [190, 28], [150, 54]].map(([x, y], i) => put(x, y, 1, i * 50, oval(0, 0, 4, 2.6, i % 2 ? '#f48fb1' : '#ffcf3f')))),
  },
};

// ---------- Seollal ----------

const STRIPES = [C.red, C.gold, '#3d77d3', '#f5ead2', '#45a865'];
// A shield kite with the round hole in its middle.
const shield = (w) => g({}, box(-w * 0.4, -w * 0.52, w * 0.8, w * 1.04, w * 0.03, '#f7ecd6', { stroke: '#d8c6a0', 'stroke-width': 1 }), path(`M${-w * 0.4} ${-w * 0.52}H${w * 0.4}V${-w * 0.2}Q0 ${-w * 0.42} ${-w * 0.4} ${-w * 0.2}Z`, C.red), path(`M${-w * 0.4} ${w * 0.52}H${w * 0.4}V${w * 0.2}Q0 ${w * 0.42} ${-w * 0.4} ${w * 0.2}Z`, '#3d77d3'), line(`M${-w * 0.4} ${-w * 0.52}L${w * 0.4} ${w * 0.52}M${w * 0.4} ${-w * 0.52}L${-w * 0.4} ${w * 0.52}`, '#b58d52', w * 0.014), dot(0, 0, w * 0.15, '#d8c6a0'), dot(0, 0, w * 0.115, '#a8d3ee'));
const soup = (w) => g({}, path(`M${-w / 2} 0C${-w * 0.46} ${w * 0.34} ${-w * 0.2} ${w * 0.4} 0 ${w * 0.4}S${w * 0.46} ${w * 0.34} ${w / 2} 0Z`, '#7f9fa8'), box(-w * 0.2, w * 0.38, w * 0.4, w * 0.05, w * 0.02, '#6a8a93'), oval(0, 0, w / 2, w * 0.14, '#9dbcc4'), oval(0, w * 0.004, w * 0.44, w * 0.11, '#f3e6c4'), [[-0.26, -0.02], [-0.08, 0.035], [0.12, -0.03], [0.28, 0.02], [-0.02, -0.055], [0.06, 0.055]].map(([x, y]) => oval(w * x, w * y, w * 0.075, w * 0.032, '#fffaf0', { stroke: '#e3d3a8', 'stroke-width': 0.8 })), [[-0.17, 0.01], [0.2, 0.05], [0.02, 0]].map(([x, y], i) => box(w * x - 4, w * y - 1.2, 8, 2.4, 1, [C.green, C.gold, '#34495a'][i])), line(`M${-w * 0.12} ${-w * 0.14}C${-w * 0.17} ${-w * 0.22} ${-w * 0.07} ${-w * 0.26} ${-w * 0.12} ${-w * 0.34}M${w * 0.1} ${-w * 0.14}C${w * 0.05} ${-w * 0.22} ${w * 0.15} ${-w * 0.26} ${w * 0.1} ${-w * 0.34}`, '#c3bdb2', 2));
const seollal = {
  id: 'seollal', alt: 'A bowl of rice cake soup, lucky pouches and a shield kite', wash: { light: '#fbf8f4', dark: '#1e1b1a' }, opening: { moves: 'fall', shapes: ['paper', 'dot'], colours: [C.red, C.gold, '#3d77d3', '#45a865', C.pink] },
  pieces: {
    garland: garland({ seed: 'seollal', string: '#c05a5a', gap: 16, drop: [3.4, 4.8], things: [() => at(0, 2, purse(9, C.red, '#c93a3f')), () => scaled(0.58, knot(1, C.gold)), () => at(0, 2, purse(9, '#3d77d3', '#2f63b8')), () => scaled(0.58, knot(1, C.green))] }),
    charm: charm(line('M28.500 23.500L30.500 27', '#c05a5a', 1), at(31, 27.4, purse(11, C.red, '#c93a3f'))),
    scene: scene(
      line('M244 84C236 120 214 140 196 150', '#b9b1a6', 1.1), put(250, 56, 1, 9, shield(74)),
      at(72, 20, line('M0 -20V0', C.red, 1.6), knot(1.5)), at(72, 62, purse(66, C.red, '#c93a3f', at(0, 40, blossom(13, C.gold, '#ffe08a', C.coral)))), at(125, 52, line('M0 -52V-6', '#3d77d3', 1.4), purse(40, '#3d77d3', '#2f63b8', at(0, 24, blossom(8, '#a8d3ee', '#d4ebf9', C.gold)))),
      Array.from({ length: 15 }, (_, i) => box(86 + i * 10, 160, 10, 8, 0, STRIPES[i % 5])), at(160, 118, soup(104))),
  },
};

// ---------- the Mid-Autumn festival ----------

const mooncake = (r, y = 0.3) => g({}, oval(0, r * y, r, r * 0.66, '#b9722f'), around(0, () => null), oval(0, 0, r, r * 0.66, '#d9924a'), Array.from({ length: 14 }, (_, i) => { const a = (i / 14) * Math.PI * 2; return oval(Math.cos(a) * r * 0.93, Math.sin(a) * r * 0.6, r * 0.14, r * 0.11, '#d9924a'); }), oval(0, 0, r * 0.74, r * 0.48, '#e6a962'), g('scale(1 .65)', around(8, () => path(`M0 ${-r * 0.12}C${r * 0.13} ${-r * 0.3} ${r * 0.1} ${-r * 0.52} 0 ${-r * 0.62}C${-r * 0.1} ${-r * 0.52} ${-r * 0.13} ${-r * 0.3} 0 ${-r * 0.12}Z`, '#c17c38')), dot(0, 0, r * 0.15, '#c17c38')));
const rabbit = (s, c = '#f4efe6', ear = '#f3b9c6') => g(`scale(${s})`, oval(9, 0, 16, 12.500, c, { stroke: '#d9d0c0', 'stroke-width': 0.9 }), dot(25, -2, 4.4, c, { stroke: '#d9d0c0', 'stroke-width': 0.9 }), put(-10, -18, 1, -16, oval(0, -8, 3.6, 11, c, { stroke: '#d9d0c0', 'stroke-width': 0.9 }), oval(0, -8, 1.6, 7.500, ear)), put(-3, -18, 1, 12, oval(0, -8, 3.6, 11, c, { stroke: '#d9d0c0', 'stroke-width': 0.9 }), oval(0, -8, 1.6, 7.500, ear)), oval(-7, -9, 10, 9.400, c, { stroke: '#d9d0c0', 'stroke-width': 0.9 }), dot(-11, -10.500, 1.400, '#4a4038'), oval(-16.400, -7.500, 1.200, 0.900, ear), oval(-4, 10, 6.500, 3, c, { stroke: '#d9d0c0', 'stroke-width': 0.9 }));
const osmanthus = (x, y, d) => put(x, y, 1, d, leaf(20, C.leaf, C.deep), put(3, 2, 1, -70, leaf(15, C.green)), [[2, 3], [-3, 6], [5, 7], [0, 10]].map(([a, b]) => blossom(3.1, C.gold, '#ffe08a', C.orange)).map((b, i) => at([2, -4, 5, 0][i], [2, 6, 8, 12][i], b)));
const PAPER = [C.coral, C.gold, '#6bb58a', '#e889a8'];
const round = (w, c, rib) => lantern(w, w * 0.95, { body: c, rib, cap: '#a9793c', tassel: null, string: 1 });
const midautumn = {
  id: 'mid-autumn', alt: 'The full moon, a rabbit in front of it, and mooncakes', wash: { light: '#fbf8ef', dark: '#1a1b21' }, opening: { moves: 'rise', shapes: ['glow', 'dot'], colours: [C.gold, '#ffe08a', C.coral, '#6bb58a'] },
  pieces: {
    garland: garland({ seed: 'mid-autumn', gap: 19, drop: [3.4, 5], things: PAPER.map((c, i) => () => round(9.6, c, ['#d8604a', '#d99a24', '#539a71', '#cf6d8f'][i])) }),
    charm: charm(at(30.4, 31.4, mooncake(7.4))),
    scene: scene(
      dot(160, 84, 78, '#ffe7a6'), dot(160, 84, 66, '#ffdb80'), [[134, 54, 9], [182, 46, 6], [196, 92, 10], [126, 100, 7], [158, 122, 5]].map(([x, y, r]) => dot(x, y, r, '#f9cc62')),
      line('M40 0V20M280 0V20M78 0V8M242 0V8', '#b9b1a6', 1.1), at(40, 18, lantern(42, 44, { body: C.coral, rib: '#d8604a', cap: '#a9793c' })), at(280, 18, lantern(42, 44, { body: '#6bb58a', rib: '#539a71', cap: '#a9793c' })), at(78, 6, lantern(26, 28, { body: C.gold, rib: '#d99a24', cap: '#a9793c' })), at(242, 6, lantern(26, 28, { body: '#e889a8', rib: '#cf6d8f', cap: '#a9793c' })),
      oval(160, 164, 104, 11, '#8a5a38'), oval(160, 160, 104, 11, '#a8714a'), at(150, 139, rabbit(1.35)), at(90, 148, mooncake(23)), at(230, 148, mooncake(23)), osmanthus(262, 138, 34), osmanthus(58, 140, -30)),
  },
};

// ---------- Chuseok ----------

const persimmon = (r) => g({}, oval(0, r * 0.08, r * 1.06, r * 0.92, '#f0872f'), path(`M${-r * 0.2} ${r * 0.94}C${r * 0.6} ${r * 0.9} ${r * 1.02} ${r * 0.5} ${r * 1.04} ${r * 0.02}C${r * 1.1} ${r * 0.7} ${r * 0.5} ${r * 1.08} ${-r * 0.2} ${r * 0.94}Z`, '#d96f20'), at(0, -r * 0.72, around(4, () => path(`M0 0C${r * 0.24} ${-r * 0.1} ${r * 0.26} ${-r * 0.36} 0 ${-r * 0.48}C${-r * 0.26} ${-r * 0.36} ${-r * 0.24} ${-r * 0.1} 0 0Z`, C.leaf)).map((x) => g('scale(1.25 .62)', x))), line(`M0 ${-r * 0.74}V${-r * 1.08}`, C.bark, r * 0.14));
const songpyeon = (w, c, shade) => g({}, path(`M${-w / 2} ${w * 0.1}C${-w * 0.42} ${-w * 0.42} ${w * 0.42} ${-w * 0.42} ${w / 2} ${w * 0.1}C${w * 0.34} ${w * 0.3} ${-w * 0.34} ${w * 0.3} ${-w / 2} ${w * 0.1}Z`, c), line(`M${-w * 0.44} ${w * 0.1}C${-w * 0.2} ${w * 0.2} ${w * 0.2} ${w * 0.2} ${w * 0.44} ${w * 0.1}`, shade, w * 0.045));
const needles = (deg) => g(`rotate(${deg})`, [-26, -14, -4, 6, 16, 28].map((d) => line('M0 0V-30', C.leaf, 1.5, { transform: `rotate(${d})` })));
const reed = (x, h, bend) => g({}, line(`M${x} 172C${x} ${172 - h * 0.5} ${x + bend * 0.4} ${172 - h * 0.8} ${x + bend} ${172 - h}`, '#c9ae7c', 1.8), put(x + bend, 172 - h, 1, bend * 1.1, Array.from({ length: 9 }, (_, i) => line(`M0 ${26 - i * 3}C${i % 2 ? 6 : -6} ${20 - i * 3} ${i % 2 ? 9 : -9} ${12 - i * 3} ${i % 2 ? 8 : -8} ${6 - i * 3}`, i % 2 ? '#e2cda2' : '#d3b985', 2))));
const chuseok = {
  id: 'chuseok', alt: 'The full moon over rice cakes on pine needles, persimmons and silver grass', wash: { light: '#fcf8f0', dark: '#1f1b17' }, opening: { moves: 'fall', shapes: ['leaf', 'dot'], colours: ['#f0872f', C.gold, C.red, C.leaf] },
  pieces: {
    garland: garland({ seed: 'chuseok', string: C.bark, gap: 16, drop: [3.4, 4.8], things: [() => at(0, 6.4, persimmon(4.6)), () => leaf(10, '#d9562f', '#b5431f'), () => leaf(9, C.gold, '#d1912a')] }),
    charm: charm(at(30.6, 31.6, persimmon(6.4))),
    scene: scene(dot(160, 72, 60, '#ffe7a6'), dot(160, 72, 50, '#ffdb80'), [[140, 52, 7], [176, 46, 5], [184, 80, 8], [142, 88, 5]].map(([x, y, r]) => dot(x, y, r, '#f9cc62')),
      reed(40, 128, 18), reed(56, 104, 12), reed(28, 96, 8), reed(280, 128, -18), reed(264, 104, -12), reed(292, 96, -8),
      oval(160, 160, 82, 13, '#8f6b4c'), oval(160, 155, 82, 13, '#b08a66'), put(104, 156, 1, -62, needles(0)), put(216, 156, 1, 62, needles(0)), put(160, 158, 1, 0, needles(0)),
      [[122, 148, '#fbf3e2', '#d9cba9'], [160, 150, '#f4b6c4', '#d98ba0'], [198, 148, '#a9cf9c', '#7fae72'], [141, 134, '#a9cf9c', '#7fae72'], [179, 134, '#fbf3e2', '#d9cba9'], [160, 120, '#fbf3e2', '#d9cba9']].map(([x, y, c, s]) => at(x, y, songpyeon(36, c, s))), at(88, 156, persimmon(14)), at(234, 156, persimmon(14)), at(254, 162, persimmon(10))),
  },
};

// ---------- Children's Day in Japan: carp streamers ----------

const carp = (l, c, dark, belly = '#fbf3e6') => { const t = l * 0.15; return g({}, path(`M0 ${-t}C${l * 0.3} ${-t * 1.35} ${l * 0.62} ${-t * 0.9} ${l * 0.8} ${-t * 0.5}L${l} ${-t * 1.2}C${l * 0.95} ${-t * 0.3} ${l * 0.95} ${t * 0.3} ${l} ${t * 1.2}L${l * 0.8} ${t * 0.5}C${l * 0.62} ${t * 0.9} ${l * 0.3} ${t * 1.35} 0 ${t}Z`, c), path(`M0 ${t * 0.35}C${l * 0.3} ${t * 0.7} ${l * 0.6} ${t * 0.5} ${l * 0.8} ${t * 0.2}V${t * 0.5}C${l * 0.62} ${t * 0.9} ${l * 0.3} ${t * 1.35} 0 ${t}Z`, belly),
  [0.34, 0.47, 0.6].map((x, i) => [-0.5, 0.1].map((y) => line(`M${l * x} ${t * (y - 0.28)}Q${l * (x + 0.06)} ${t * y} ${l * x} ${t * (y + 0.28)}`, dark, l * 0.02))), line(`M${l * 0.235} ${-t * 1.12}Q${l * 0.3} 0 ${l * 0.235} ${t * 1.12}`, dark, l * 0.022), oval(l * 0.02, 0, l * 0.022, t * 0.98, dark), dot(l * 0.13, -t * 0.3, t * 0.36, '#fff'), dot(l * 0.135, -t * 0.3, t * 0.18, '#2b2b33')); };
const children = {
  id: 'childrens-day', alt: 'Carp streamers flying from a pole', wash: { light: '#f5f9fb', dark: '#171c20' }, opening: { moves: 'rise', shapes: ['paper', 'dot'], colours: [C.red, C.blue, C.sky, C.gold] },
  pieces: {
    garland: garland({ seed: 'children', gap: 25, drop: [3, 4.4], sway: 5, things: [['#3b4a63', '#8ea3c2'], [C.red, '#a92c3a'], [C.blue, '#2b5aa8'], [C.orange, '#c9641a']].map(([c, d]) => () => g({}, line('M0 0V4', '#b9b1a6', 0.8), at(-2, 6.6, carp(19, c, d)))) }),
    charm: charm(line('M27 26V39', '#b08a54', 1.3), at(27.4, 29.4, carp(11.5, C.red, '#a92c3a'))),
    scene: scene(box(73, 16, 5, 160, 2.5, '#b08a54'), dot(75.5, 14, 7, C.gold), around(8, () => box(-1.2, -14, 2.4, 9, 1.2, C.gold)).map((x) => at(75.5, 14, x)),
      [C.red, C.gold, C.green, C.sky, C.purple].map((c, i) => path(`M80 ${28 + i * 3.4}C120 ${20 + i * 3.4} 150 ${40 + i * 3.4} 196 ${24 + i * 4.6}L198 ${28 + i * 4.6}C150 ${44 + i * 3.4} 120 ${24 + i * 3.4} 80 ${31.400 + i * 3.4}Z`, c)),
      put(80, 70, 1, -4, carp(178, '#3b4a63', '#8ea3c2')), put(80, 114, 1, 3, carp(142, C.red, '#a92c3a')), put(80, 150, 1, -3, carp(108, C.blue, '#2b5aa8')), [[240, 30, 1], [286, 126, 0.8], [30, 60, 0.7]].map(([x, y, s]) => put(x, y, s, 0, path('M-20 6C-28 6 -28 -6 -18 -6C-16 -16 0 -18 4 -9C12 -14 22 -8 20 0C26 2 24 6 20 6Z', '#cfe3ef')))),
  },
};

// ---------- Vesak ----------

const star8 = (w, a, b) => g({}, line('M0 0V2', '#b9b1a6', 0.9), at(0, w * 0.5 + 2, poly(Array.from({ length: 8 }, (_, i) => [Math.cos(((i + 0.5) * Math.PI) / 4) * w * 0.5, Math.sin(((i + 0.5) * Math.PI) / 4) * w * 0.5]), a), poly([[0, -w * 0.34], [w * 0.34, 0], [0, w * 0.34], [-w * 0.34, 0]], b), dot(0, 0, w * 0.13, a)), [-0.26, 0, 0.26].map((x) => line(`M${w * x} ${w + 1.500}V${w * 1.42 + 1.5}`, b, Math.max(0.9, w * 0.05))));
const vesak = {
  id: 'vesak', alt: 'Lotus flowers on the water, and paper lanterns', wash: { light: '#fbf7fa', dark: '#1d1a20' }, opening: { moves: 'rise', shapes: ['petal', 'glow'], colours: ['#f08cb4', '#fbcfe0', C.gold, C.sky] },
  pieces: {
    garland: garland({ seed: 'vesak', gap: 21, drop: [2.6, 4], things: [() => star8(10.5, C.coral, '#ffe08a'), () => at(0, 9.4, lotus(13, { leafy: null })), () => star8(10.5, C.sky, '#e5f3fc'), () => star8(10.5, C.gold, '#fff0c2')] }),
    charm: charm(at(29.6, 36, lotus(17))),
    scene: scene(at(52, 0, line('M0 0V16', '#b9b1a6', 1.1), at(0, 14, star8(42, C.coral, '#ffe08a'))), at(268, 0, line('M0 0V16', '#b9b1a6', 1.1), at(0, 14, star8(42, C.sky, '#e5f3fc'))), at(104, 0, line('M0 0V4', '#b9b1a6', 1.1), at(0, 2, star8(26, C.gold, '#fff0c2'))), at(216, 0, line('M0 0V4', '#b9b1a6', 1.1), at(0, 2, star8(26, '#a98be0', '#e4d9f8'))),
      oval(160, 156, 128, 17, '#a9d6e6'), oval(160, 154, 104, 11, '#c4e5f0'), [[62, 154, 30], [258, 155, 30], [118, 163, 24], [206, 163, 26]].map(([x, y, w]) => g({}, oval(x, y, w, w * 0.22, C.leaf), path(`M${x} ${y}L${x + w * 0.9} ${y - w * 0.14}L${x + w * 0.9} ${y + w * 0.1}Z`, '#a9d6e6'))), at(78, 150, lotus(56, { leafy: null })), at(242, 150, lotus(56, { leafy: null })), at(160, 156, lotus(128, { leafy: null }))),
  },
};
export const all = [lunar, tet, seollal, midautumn, chuseok, children, vesak];
