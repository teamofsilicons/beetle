// Christmas, Easter, carnival, spring and harvest: what is celebrated in many parts of the world, and in a few countries alone.
import { charm, garland, scatter, scene } from './pen.mjs';
import { C, MIX, apple, around, at, bloom, box, branch, candle, confetti, daisy, dice, dot, el, flame, g, glint, lantern, leaf, line, oval, path, poly, pumpkin, put, scaled, star, wrapped } from './things.mjs';

const ICE = '#a9cfe8';
const flake = (r, c = ICE) => around(6, () => line(`M0 0V${-r}M0 ${-r * 0.62}L${r * 0.24} ${-r * 0.86}M0 ${-r * 0.62}L${-r * 0.24} ${-r * 0.86}`, c, r * 0.13));
const bauble = (r, c, band = '#ffffff') => g({}, box(-r * 0.24, -r * 1.32, r * 0.48, r * 0.4, r * 0.1, C.gold), dot(0, 0, r, c), path(`M${-r * 0.97} ${-r * 0.16}Q0 ${r * 0.16} ${r * 0.97} ${-r * 0.16}V${r * 0.2}Q0 ${r * 0.52} ${-r * 0.97} ${r * 0.2}Z`, band, { opacity: 0.55 }));
const hat = (s = 1) => g(`scale(${s})`, path('M-7 0C-7 -7 -2.500 -11.500 2.500 -11.500C6.500 -11.500 9.500 -8 9.800 -3.500C8 -6 6 -6.500 5.400 -5.800C6.400 -4 7 -2 7 0Z', C.red), box(-8.2, -2, 16.400, 4, 2, '#fdf3e7', { stroke: '#e3d6c6', 'stroke-width': 0.5 }), dot(9.800, -2.800, 2.3, '#fdf3e7', { stroke: '#e3d6c6', 'stroke-width': 0.5 }));

// ---------- Christmas ----------

const fir = (w, h, c, c2) => path(`M0 ${-h}C${w * 0.12} ${-h * 0.62} ${w * 0.3} ${-h * 0.3} ${w / 2} ${-h * 0.06}Q${w * 0.52} 0 ${w * 0.44} 0C${w * 0.36} ${h * 0.1} ${w * 0.26} ${h * 0.1} ${w * 0.2} ${h * 0.02}C${w * 0.12} ${h * 0.12} ${-w * 0.12} ${h * 0.12} ${-w * 0.2} ${h * 0.02}C${-w * 0.26} ${h * 0.1} ${-w * 0.36} ${h * 0.1} ${-w * 0.44} 0Q${-w * 0.52} 0 ${-w / 2} ${-h * 0.06}C${-w * 0.3} ${-h * 0.3} ${-w * 0.12} ${-h * 0.62} 0 ${-h}Z`, c);
const sprig = (i) => g({}, [-52, -26, 0, 26, 52].map((d) => line('M0 0V7.5', i % 2 ? C.green : C.leaf, 1.5, { transform: `rotate(${d})` })));
const christmas = {
  id: 'christmas', alt: 'A decorated fir tree with presents under it, and snowflakes', wash: { light: '#f8faf7', dark: '#171d19' }, opening: { moves: 'fall', shapes: ['flake', 'dot'], colours: [ICE, C.gold, '#c7e0f0', C.red] },
  pieces: {
    garland: garland({ seed: 'christmas', string: C.leaf, width: 2.2, gap: 6.4, drop: [3.4, 4.8], sway: 4, over: (i) => scaled(0.7, sprig(i)), things: [() => sprig(0), () => sprig(1), () => g({}, sprig(0), at(0, 8.400, bauble(3.3, C.red))), () => sprig(1), () => g({}, sprig(0), dot(-1, 3, 1.5, C.red), dot(1.8, 4, 1.5, C.red)), () => sprig(1), () => g({}, sprig(0), at(0, 8.400, bauble(3.3, C.gold)))] }),
    charm: charm(put(21.400, 12.400, 0.76, 8, hat())),
    scene: scene(box(152, 146, 16, 22, 2, C.bark), at(160, 148, fir(124, 62, C.deep)), at(160, 114, fir(98, 54, C.leaf)), at(160, 82, fir(70, 50, C.green)), at(160, 30, star(13, C.gold, { round: 3 })),
      line('M138 74C148 82 168 84 184 74M122 106C140 120 176 122 198 104M106 140C134 156 184 158 214 138', '#ffe08a', 2),
      [[150, 62, 5.5, C.red], [172, 88, 6.4, C.coral], [140, 96, 6.4, C.sky], [188, 122, 7, C.gold], [158, 124, 7, C.red], [126, 130, 7, C.purple], [170, 50, 4, C.sky]].map(([x, y, r, c]) => at(x, y, bauble(r, c))),
      at(92, 168, wrapped(38, 28, C.red, C.gold)), at(228, 168, wrapped(42, 32, C.blue, '#fdf3e7')), at(122, 170, wrapped(24, 17, C.gold, C.red)), at(196, 170, wrapped(22, 15, '#6bb58a', C.red)),
      [[46, 46, 13], [272, 40, 13], [84, 80, 9], [240, 84, 9], [26, 112, 8], [296, 108, 8], [102, 24, 7], [222, 22, 7]].map(([x, y, r], i) => put(x, y, 1, i * 11, flake(r)))),
  },
};

// ---------- Hanukkah ----------

const dreidel = (w, c = C.blue, c2 = '#2b5aa8') => g({}, box(-w * 0.07, -w * 0.72, w * 0.14, w * 0.34, w * 0.06, '#d9b45a'), path(`M${-w * 0.42} ${-w * 0.4}H${w * 0.42}V${w * 0.16}C${w * 0.42} ${w * 0.36} ${w * 0.1} ${w * 0.5} 0 ${w * 0.72}C${-w * 0.1} ${w * 0.5} ${-w * 0.42} ${w * 0.36} ${-w * 0.42} ${w * 0.16}Z`, c, { stroke: c, 'stroke-width': w * 0.05, 'stroke-linejoin': 'round' }), path(`M${w * 0.06} ${-w * 0.4}H${w * 0.42}V${w * 0.16}C${w * 0.42} ${w * 0.36} ${w * 0.1} ${w * 0.5} 0 ${w * 0.72}C${w * 0.04} ${w * 0.5} ${w * 0.06} ${w * 0.3} ${w * 0.06} ${w * 0.1}Z`, c2), at(-w * 0.17, -w * 0.08, glint(w * 0.17, '#ffe08a')));
const doughnut = (r) => g({}, oval(0, r * 0.2, r, r * 0.66, '#d9924a'), oval(0, 0, r, r * 0.62, '#e8ac63'), path(`M${-r * 0.8} ${-r * 0.16}C${-r * 0.6} ${-r * 0.66} ${r * 0.6} ${-r * 0.66} ${r * 0.8} ${-r * 0.16}C${r * 0.66} ${r * 0.1} ${r * 0.4} ${-r * 0.06} ${r * 0.2} ${r * 0.08}S${-r * 0.3} ${-r * 0.04} ${-r * 0.44} ${r * 0.1}S${-r * 0.76} ${r * 0.06} ${-r * 0.8} ${-r * 0.16}Z`, '#fbf3e6'), oval(0, -r * 0.3, r * 0.24, r * 0.14, C.red));
const hanukkah = {
  id: 'hanukkah', alt: 'A candlestick with nine burning candles, a spinning top and doughnuts', wash: { light: '#f6f9fc', dark: '#171b21' }, opening: { moves: 'rise', shapes: ['glow', 'spark'], colours: [C.gold, C.sky, C.blue, C.yellow] },
  pieces: {
    garland: garland({ seed: 'hanukkah', gap: 18, drop: [4, 5.6], sway: 6, things: [() => at(0, 8.6, dreidel(9.500)), () => g({}, line('M0 0V3', '#b9b1a6', 0.9), dot(0, 5.4, 2.7, C.gold)), () => at(0, 8.6, dreidel(9.500, C.sky, '#4f9fd1')), () => g({}, line('M0 0V3', '#b9b1a6', 0.9), dot(0, 5.4, 2.7, C.silver))] }),
    charm: charm(put(31, 30.4, 1, 14, dreidel(12.500))),
    scene: scene([0, 1, 2, 3].map((i) => line(`M${160 - 84 + i * 21} 82V${92}C${160 - 84 + i * 21} ${150 - i * 13} ${160 + 84 - i * 21} ${150 - i * 13} ${160 + 84 - i * 21} 92V82`, '#d1a03c', 5.4)), line('M160 66V160', '#d1a03c', 6.4), path('M124 168C130 158 148 156 152 148H168C172 156 190 158 196 168Z', '#c08f30'), dot(160, 130, 6.400, '#e6bd62'), dot(160, 112, 5, '#e6bd62'),
      Array.from({ length: 9 }, (_, i) => { const mid = i === 4; const x = 76 + i * 21; return g({}, path(`M${x - 6} ${mid ? 62 : 78}H${x + 6}L${x + 4} ${mid ? 69 : 85}H${x - 4}Z`, '#e6bd62'), at(x, mid ? 63 : 79, candle(7, mid ? 32 : 27, i % 2 ? '#f5ead2' : mid ? C.gold : '#6fa8e6'))); }),
      put(262, 142, 1, 17, dreidel(36)), at(48, 158, doughnut(19)), at(78, 164, doughnut(15)), [[30, 50, 6], [290, 46, 6], [286, 96, 4.500], [28, 104, 4.5]].map(([x, y, r], i) => at(x, y, glint(r, i % 2 ? C.gold : C.sky)))),
  },
};

// ---------- Easter ----------

const egg = (w, c, deco) => { const r = w / 2; return g({}, path(`M0 ${-r * 1.36}C${r * 0.66} ${-r * 1.36} ${r} ${-r * 0.3} ${r} ${r * 0.24}C${r} ${r * 0.82} ${r * 0.56} ${r * 1.12} 0 ${r * 1.12}S${-r} ${r * 0.82} ${-r} ${r * 0.24}C${-r} ${-r * 0.3} ${-r * 0.66} ${-r * 1.36} 0 ${-r * 1.36}Z`, c), deco(r)); };
const zig = (c) => (r) => [line(`M${-r * 0.86} ${-r * 0.3}L${-r * 0.5} ${-r * 0.02}L${-r * 0.16} ${-r * 0.3}L${r * 0.16} ${-r * 0.02}L${r * 0.5} ${-r * 0.3}L${r * 0.86} ${-r * 0.02}`, c, r * 0.14), line(`M${-r * 0.92} ${r * 0.44}H${r * 0.92}`, c, r * 0.14), [-0.5, 0, 0.5].map((x) => dot(r * x, r * 0.74, r * 0.09, c))];
const dots = (c) => (r) => [[0, -0.9], [-0.42, -0.5], [0.42, -0.5], [0, -0.16], [-0.6, 0.12], [0.6, 0.12], [-0.3, 0.5], [0.3, 0.5], [0, 0.84]].map(([x, y]) => dot(r * x, r * y, r * 0.13, c));
const bands = (c, d) => (r) => [line(`M${-r * 0.78} ${-r * 0.46}Q0 ${-r * 0.22} ${r * 0.78} ${-r * 0.46}M${-r * 0.97} ${r * 0.34}Q0 ${r * 0.62} ${r * 0.97} ${r * 0.34}`, c, r * 0.17), [-0.56, 0, 0.56].map((x) => at(r * x, r * (0.1 - Math.abs(x) * 0.12), bloom(r * 0.24, d, c)))];
const plain = (c) => (r) => at(0, -r * 0.06, around(8, () => oval(0, -r * 0.34, r * 0.09, r * 0.2, c)), dot(0, 0, r * 0.1, c));
const tulip = (x, y, h, c, c2, bend = 0) => at(x, y, line(`M0 0Q${bend} ${-h * 0.5} ${bend} ${-h}`, C.green, 3), put(0, -4, 1, -24 + bend, leaf(-h * 0.7, C.leaf)), put(0, -4, 1, 22 + bend, leaf(-h * 0.6, C.green)), at(bend, -h, path('M-10 -4C-11 -16 -9 -22 -8 -25C-4 -22 -2 -20 0 -18C2 -20 4 -22 8 -25C9 -22 11 -16 10 -4C8 4 -8 4 -10 -4Z', c), path('M0 -27C5 -20 6 -8 0 1C-6 -8 -5 -20 0 -27Z', c2)));
const daffodil = (r) => g({}, around(6, () => oval(0, -r * 0.62, r * 0.27, r * 0.42, C.yellow)), dot(0, 0, r * 0.42, C.orange), dot(0, 0, r * 0.24, '#d9731c'));
const easter = {
  id: 'easter', alt: 'Painted eggs in a nest, with tulips and daffodils', wash: { light: '#fbfbf3', dark: '#1d1e17' }, opening: { moves: 'fall', shapes: ['petal', 'dot'], colours: [C.rose, C.yellow, '#9fd3b0', C.sky] },
  pieces: {
    garland: garland({ seed: 'easter', gap: 17, drop: [3.4, 4.8], sway: 6, things: [[C.red, zig('#ffe9c9')], [C.sky, dots('#ffffff')], [C.gold, bands('#ffffff', C.coral)], [C.purple, zig('#ffe08a')], ['#6bb58a', dots('#fff4cf')]].map(([c, d]) => () => at(0, 7.8, egg(8.6, c, d)))}),
    charm: charm(put(31, 31.4, 1, 10, egg(10.500, C.coral, zig('#ffe9c9')))),
    scene: scene(tulip(66, 166, 84, C.coral, '#f79a84', -7), tulip(90, 166, 62, C.pink, '#f7a3c2', -3), tulip(254, 166, 84, C.purple, '#a98be0', 7), tulip(230, 166, 60, C.coral, '#f79a84', 3), line('M44 166Q40 134 38 118M276 166Q280 134 284 116', C.green, 3), at(37, 112, daffodil(17)), at(285, 110, daffodil(17)),
      put(126, 124, 1, -13, egg(40, C.sky, dots('#ffffff'))), put(194, 124, 1, 13, egg(40, C.gold, bands('#ffffff', C.coral))), put(160, 112, 1, 0, egg(46, C.red, zig('#ffe9c9'))), put(142, 142, 1, -6, egg(32, '#6bb58a', zig('#fff4cf'))), put(179, 142, 1, 8, egg(32, C.purple, dots('#ffe08a'))),
      path('M92 142C112 156 208 156 228 142C230 162 206 172 160 172S90 162 92 142Z', '#a9773f'), line('M94 147C116 161 204 161 226 147M98 156C120 167 200 167 222 156M108 164C130 171 190 171 212 164', '#c9975a', 2.4), line('M90 146L80 138M96 158L84 160M230 146L240 138M224 158L236 160M108 150L118 166M140 154L134 170M170 155L180 171M200 153L194 168', '#8a5f31', 2.2)),
  },
};

// ---------- carnival ----------

const feather = (deg, l, c, c2) => g(`rotate(${deg})`, path(`M0 0C${-l * 0.2} ${-l * 0.3} ${-l * 0.2} ${-l * 0.8} 0 ${-l}C${l * 0.2} ${-l * 0.8} ${l * 0.2} ${-l * 0.3} 0 0Z`, c), oval(0, -l * 0.74, l * 0.085, l * 0.13, c2), line(`M0 0V${-l * 0.56}`, c2, l * 0.025));
const carnival = {
  id: 'carnival', alt: 'A golden mask with a crown of feathers, and streamers', wash: { light: '#fcf8fb', dark: '#1e1a20' }, opening: { moves: 'fall', shapes: ['streamer', 'paper', 'dot'], colours: [C.pink, C.gold, C.teal, C.purple, C.green] },
  pieces: {
    garland: garland({ seed: 'carnival', gap: 12, drop: [3.4, 4.6], sway: 4, things: [C.pink, C.gold, C.teal, C.purple, C.green, C.coral].map((c, i) => () => (i % 2 ? line('M0 0C-3 2.400 3 4.800 0 7.200S3 12 0 14', c, 1.9) : g({}, path('M-2.400 0H2.400L4 10.500H-4Z', c), line('M-1.300 3L-2 10M1.300 3L2 10', '#ffffff', 0.7, { opacity: 0.5 })))) }),
    charm: charm(at(21.600, 12.800, feather(-32, 9.500, C.pink, C.gold), feather(34, 9.500, C.teal, C.gold), feather(0, 11.500, C.purple, C.gold), dot(0, 0, 1.700, C.gold))),
    scene: scene(at(160, 110, [-78, 78, -62, 62, -46, 46, -30, 30, -15, 15, 0].map((d, i) => feather(d, 92 - Math.abs(d) * 0.1, [C.teal, C.teal, C.green, C.green, C.pink, C.pink, C.gold, C.gold, C.purple, C.purple, C.coral][i], [C.gold, C.gold, C.yellow, C.yellow, C.gold, C.gold, C.coral, C.coral, C.gold, C.gold, C.yellow][i]))),
      path('M90 112C108 92 136 96 160 106C184 96 212 92 230 112C232 140 214 156 192 154C176 152 168 140 160 136C152 140 144 152 128 154C106 156 88 140 90 112Z', C.gold), path('M108 122C118 110 138 112 146 124C138 138 116 138 108 122ZM212 122C202 110 182 112 174 124C182 138 204 138 212 122Z', '#5b3b78'), line('M108 122C118 110 138 112 146 124C138 138 116 138 108 122ZM212 122C202 110 182 112 174 124C182 138 204 138 212 122Z', C.cream, 2), at(160, 108, star(9, C.red, { points: 8, inner: 0.7 }), dot(0, 0, 3.400, C.yellow)), [[100, 114], [116, 103], [134, 101], [186, 101], [204, 103], [220, 114]].map(([x, y], i) => dot(x, y, 2.6, i % 2 ? C.red : C.teal)),
      line('M38 42C52 48 34 62 48 70S32 86 46 94S34 110 46 118M282 42C268 48 286 62 272 70S288 86 274 94S286 110 274 118', C.pink, 4), line('M66 128C78 132 64 144 76 150S64 164 74 170M254 128C242 132 256 144 244 150S256 164 246 170', C.teal, 4), scatter('carnival', confetti([C.gold, C.pink, C.teal, C.purple, C.green]), { count: 16, out: [112, 146], tall: 0.56 })),
  },
};

// ---------- Nowruz ----------

const hyacinth = (x, y, c, c2) => at(x, y, [-28, -12, 14, 30].map((d) => put(0, 0, 1, d, leaf(-46, d % 4 ? C.green : C.leaf))), line('M0 0V-62', C.green, 4), Array.from({ length: 22 }, (_, i) => { const row = Math.floor(i / 4); return at([-9, -3, 4, 10][i % 4] * (1 - row * 0.07), -34 - row * 8.500 - (i % 2) * 3.500, bloom(5.4, i % 3 ? c : c2, '#fff3cf', { count: 5 })); }));
const nowruz = {
  id: 'nowruz', alt: 'Green wheat tied with a red ribbon, a hyacinth, apples, painted eggs and candles', wash: { light: '#f8fbf4', dark: '#191e17' }, opening: { moves: 'fall', shapes: ['petal', 'leaf'], colours: [C.rose, C.red, C.green, C.purple] },
  pieces: {
    garland: garland({ seed: 'nowruz', string: C.leaf, gap: 14, drop: [3.4, 4.8], over: () => at(0, 0.6, bloom(3, C.rose)), things: [() => at(0, 3.400, bloom(4.600, C.rose)), () => leaf(10, C.leaf, C.deep), () => g({}, line('M0 0V3', C.green, 1.1), put(0, 5.4, 0.36, 180, path('M-10 -4C-11 -16 -9 -22 -8 -25C-4 -22 -2 -20 0 -18C2 -20 4 -22 8 -25C9 -22 11 -16 10 -4C8 4 -8 4 -10 -4Z', C.red), path('M0 -27C5 -20 6 -8 0 1C-6 -8 -5 -20 0 -27Z', '#f27979'))), () => leaf(10, C.green)] }),
    charm: charm(put(31.500, 38.500, 0.46, 8, tulip(0, 0, 18, C.red, '#f27979'))),
    scene: scene(at(226, 158, candle(13, 62, C.cream, C.gold)), at(248, 160, candle(13, 44, C.rose, C.gold)), hyacinth(84, 154, C.purple, '#a98be0'), path('M64 140H104L98 166H70Z', C.teal), box(61, 136, 46, 7, 3, '#3dbdb2'),
      Array.from({ length: 44 }, (_, i) => { const roll = dice(`wheat${i}`); const x = 122 + i * 1.800; return line(`M${x} 140Q${x + roll.between(-3, 3)} ${112 - roll() * 10} ${x + (x - 161) * 0.24 + roll.between(-3, 3)} ${72 + roll() * 18 + Math.abs(x - 161) * 0.2}`, [C.green, '#6cc487', C.leaf][i % 3], 2); }), path('M118 138H204L196 162Q194 166 188 166H134Q128 166 126 162Z', '#f0e3cc'), path('M119 141H203L201 147H121Z', '#d9c6a2'), box(121, 112, 80, 9, 3, C.red), at(161, 116, oval(-11, -2, 10, 6.5, C.red, { transform: 'rotate(14)' }), oval(11, -2, 10, 6.5, C.red, { transform: 'rotate(-14)' }), path('M-2 2L-12 22L-5 20L1 6ZM2 2L12 22L5 20L-1 6Z', '#c93a3f'), dot(0, 0, 4.4, '#c93a3f')),
      at(276, 154, apple(14)), at(50, 158, apple(12)), put(210, 160, 1, -12, egg(17, C.gold, zig(C.red))), put(108, 161, 1, 10, egg(16, C.sky, dots('#ffffff'))), [[40, 60], [122, 36], [198, 34], [284, 70], [258, 84]].map(([x, y], i) => put(x, y, 1, i * 30, bloom(7.500, i % 2 ? C.rose : '#fbd0dd', C.gold)))),
  },
};

// ---------- New Year in Southeast Asia: water and flowers ----------

const frangipani = (r, tip = '#f9b7c9') => g({}, around(5, () => g('rotate(8)', path(`M0 0C${-r * 0.52} ${-r * 0.3} ${-r * 0.5} ${-r * 0.94} ${r * 0.06} ${-r}C${r * 0.46} ${-r * 0.9} ${r * 0.34} ${-r * 0.34} 0 0Z`, tip), path(`M0 0C${-r * 0.34} ${-r * 0.24} ${-r * 0.34} ${-r * 0.68} ${r * 0.03} ${-r * 0.76}C${r * 0.3} ${-r * 0.68} ${r * 0.24} ${-r * 0.26} 0 0Z`, '#ffd968'))), dot(0, 0, r * 0.14, C.orange));
const drop = (h, c = C.sky) => path(`M0 ${-h * 0.6}C${h * 0.18} ${-h * 0.28} ${h * 0.34} ${-h * 0.06} ${h * 0.34} ${h * 0.1}A${h * 0.34} ${h * 0.32} 0 0 1 ${-h * 0.34} ${h * 0.1}C${-h * 0.34} ${-h * 0.06} ${-h * 0.18} ${-h * 0.28} 0 ${-h * 0.6}Z`, c);
const songkran = {
  id: 'songkran', alt: 'A silver bowl of water with flowers in it, and splashes', wash: { light: '#f4f9fc', dark: '#161c21' }, opening: { moves: 'fall', shapes: ['dot', 'petal'], colours: [C.sky, '#9ed0f0', C.gold, C.rose] },
  pieces: {
    garland: garland({ seed: 'songkran', string: '#9cc9a8', gap: 15, drop: [3.4, 4.8], over: () => at(0, 0.6, frangipani(3.3)), things: [() => at(0, 4, frangipani(5.4)), () => at(0, 7, drop(8.4)), () => at(0, 4, frangipani(5.4, '#ffe9a8')), () => at(0, 6, drop(6.4, '#9ed0f0'))] }),
    charm: charm(at(30, 30.400, frangipani(8)), at(37, 21, drop(4.6)), at(22, 36.400, drop(4))),
    scene: scene(
      // Water that is thrown up, in bows, and falls back in drops.
      [[-1, 62, 78, 9], [1, 62, 78, 9], [-1, 40, 88, 8], [1, 40, 88, 8], [-1, 16, 76, 7], [1, 16, 76, 7]].map(([way, out, up, w], i) => [line(`M${160 + way * (10 + out * 0.5)} 98C${160 + way * (12 + out * 0.7)} ${98 - up * 0.9} ${160 + way * (out + 8)} ${98 - up * 1.12} ${160 + way * (out + 34)} ${98 - up * 0.56}`, i < 2 ? '#8fc9ec' : i < 4 ? '#a8d8f2' : '#c7e6f6', w)]),
      path('M106 98C104 84 112 78 118 86C122 70 134 68 138 82C144 62 154 60 160 76C166 60 176 62 182 82C186 68 198 70 202 86C208 78 216 84 214 98Z', '#c7e6f6'),
      path('M84 98H236C236 138 206 160 160 160S84 138 84 98Z', '#b7c3ce'), path('M84 98H236C236 106 234.800 113 232.500 119C200 128 120 128 87.500 119C85.200 113 84 106 84 98Z', '#d3dce4'), oval(160, 98, 76, 13, '#8fc9ec'), line('M84 98A76 13 0 0 0 236 98A76 13 0 0 0 84 98', '#a3b1be', 3), path('M130 158H190L198 170H122Z', '#a3b1be'), Array.from({ length: 11 }, (_, i) => path(`M${100 + i * 12} 128q6 -10 12 0q-6 9 -12 0Z`, '#eef3f7')),
      at(132, 97, frangipani(16)), at(168, 101, frangipani(17, '#ffe9a8')), at(200, 95, frangipani(14)), [[56, 72, 14], [264, 72, 14], [42, 98, 10], [278, 98, 10], [84, 36, 9], [236, 36, 9], [122, 22, 9], [198, 22, 9], [160, 34, 10], [66, 118, 8], [254, 118, 8]].map(([x, y, h], i) => at(x, y, drop(h, i % 2 ? '#9ed0f0' : C.sky))), at(48, 152, frangipani(12)), at(272, 152, frangipani(12, '#ffe9a8'))),
  },
};

// ---------- Pohela Boishakh ----------

const fan = (r, deg) => g(`rotate(${deg})`, box(-r * 0.06, r * 0.3, r * 0.12, r * 1.2, r * 0.05, '#b08a54'), dot(0, 0, r, C.red), around(24, () => path(`M${-r * 0.13} ${-r * 0.98}L0 ${-r * 1.14}L${r * 0.13} ${-r * 0.98}Z`, C.gold)), dot(0, 0, r * 0.84, '#fbf0da'), around(12, (i) => path(`M0 ${-r * 0.4}C${r * 0.13} ${-r * 0.5} ${r * 0.11} ${-r * 0.7} 0 ${-r * 0.78}C${-r * 0.11} ${-r * 0.7} ${-r * 0.13} ${-r * 0.5} 0 ${-r * 0.4}Z`, i % 2 ? C.red : C.green)), dot(0, 0, r * 0.34, C.red), around(8, () => dot(0, -r * 0.22, r * 0.055, '#fbf0da')), dot(0, 0, r * 0.1, C.gold));
const boishakh = {
  id: 'boishakh', alt: 'A painted clay pot, palm-leaf fans and a drum', wash: { light: '#fdf7f3', dark: '#211917' }, opening: { moves: 'fall', shapes: ['paper', 'petal'], colours: [C.red, C.gold, C.green, C.orange] },
  pieces: {
    garland: garland({ seed: 'boishakh', gap: 13.500, drop: [3.4, 4.8], sway: 3, things: [[C.red, '#fbf0da'], ['#fbf0da', C.red], [C.gold, C.red], [C.green, '#fbf0da']].map(([a, b]) => () => g({}, path('M-5 0H5V9L2.500 12L0 9L-2.500 12L-5 9Z', a, a === '#fbf0da' ? { stroke: '#e3d2b0', 'stroke-width': 0.6 } : {}), at(0, 4.800, around(6, () => oval(0, -2, 0.800, 1.500, b)))))}),
    charm: charm(put(31, 27.500, 1, 24, fan(6.600, 0))),
    scene: scene(put(74, 74, 1, -22, fan(42, 0)), put(246, 74, 1, 22, fan(42, 0)),
      // The pot, with its white pattern.
      path('M112 116C112 92 132 82 160 82S208 92 208 116C208 148 188 168 160 168S112 148 112 116Z', C.clay), path('M134 84H186L192 66H128Z', '#a84f2b'), oval(160, 66, 33, 7, '#cf6f43'), oval(160, 66, 24, 4.400, '#7f3d21'), line('M114 106C140 114 180 114 206 106M116 134C140 144 180 144 204 134', '#fbf0da', 2.400), Array.from({ length: 9 }, (_, i) => { const x = 124 + i * 9; return path(`M${x - 4} ${121 + 3 * Math.sin((i / 8) * Math.PI)}l4 -7l4 7l-4 7Z`, i % 2 ? C.gold : '#fbf0da'); }), line('M130 152Q145 160 160 160T190 152', C.gold, 2.400), Array.from({ length: 7 }, (_, i) => at(139 + i * 7, 96 + 1.500 * Math.sin((i / 6) * Math.PI), dot(0, 0, 2, '#fbf0da'))),
      put(252, 150, 1, -8, box(-28, -14, 56, 28, 10, '#b5652f'), line('M-26 -12L-14 12L-2 -12L10 12L24 -12', '#fbf0da', 1.800), oval(-28, 0, 6.500, 15, '#f3e3c3'), oval(28, 0, 6.500, 15, '#f3e3c3'), oval(28, 0, 3, 7, '#5f4030')), [[46, 156, 11], [72, 162, 9], [92, 152, 8]].map(([x, y, r], i) => put(x, y, 1, i * 30, bloom(r, i % 2 ? C.gold : C.red, '#fbf0da', { count: 6 })))),
  },
};

// ---------- Enkutatash: the yellow daisies that flower after the rains ----------

const adey = (r) => daisy(r, '#ffcb2e', '#c9801f', 8);
const enkutatash = {
  id: 'enkutatash', alt: 'A big bunch of yellow daisies', wash: { light: '#fcfbef', dark: '#1e1e13' }, opening: { moves: 'fall', shapes: ['petal', 'leaf'], colours: ['#ffcb2e', C.gold, C.green] },
  pieces: {
    garland: garland({ seed: 'enkutatash', string: C.leaf, width: 1.5, gap: 11, drop: [3.4, 4.8], over: () => at(0, 0.6, adey(3.3)), things: [() => at(0, 3, adey(5.2)), () => leaf(9, C.leaf), () => at(0, 3, adey(4.2)), () => leaf(7, C.green)] }),
    charm: charm(put(21.600, 10.600, 1, 0, adey(5.400)), put(27, 13.600, 1, 20, adey(3.800)), put(16.200, 13.400, 1, -20, adey(3.800))),
    scene: scene([[62, 84], [88, 52], [120, 34], [160, 24], [200, 34], [232, 52], [258, 84], [104, 86], [140, 66], [180, 66], [216, 86], [160, 98], [126, 112], [194, 112]].map(([x, y]) => line(`M${x} ${y}Q${160 + (x - 160) * 0.55} ${120} ${160 + (x - 160) * 0.1} 160`, C.leaf, 2.800)), [[80, 104, -50], [110, 62, -24], [210, 62, 24], [240, 104, 50], [146, 92, -10], [176, 92, 12], [96, 124, -58], [224, 124, 58]].map(([x, y, d], i) => put(x, y, 1, d + 180, leaf(28, i % 2 ? C.green : C.leaf))),
      [[62, 84, 17], [88, 52, 18], [120, 34, 17], [160, 24, 19], [200, 34, 17], [232, 52, 18], [258, 84, 17], [104, 86, 20], [140, 66, 20], [180, 66, 20], [216, 86, 20], [160, 98, 21], [126, 112, 17], [194, 112, 17]].map(([x, y, r], i) => put(x, y, 1, i * 17, adey(r))), path('M134 134H186C186 154 180 168 172 172H148C140 168 134 154 134 134Z', '#dcb678'), path('M134 134H186L185.400 142H134.600Z', '#c49350'), line('M137 150L143 146L149 152L155 146L161 152L167 146L173 152L179 146L183 150', '#a4553a', 2.600), line('M141 160L147 157L153 162L160 157L167 162L173 157L179 160', '#8a5536', 2)),
  },
};

// ---------- Rosh Hashanah ----------

const pomegranate = (r) => g({}, path(`M${-r * 0.26} ${-r * 0.84}L${-r * 0.4} ${-r * 1.3}L${-r * 0.14} ${-r * 1.1}L0 ${-r * 1.34}L${r * 0.14} ${-r * 1.1}L${r * 0.4} ${-r * 1.3}L${r * 0.26} ${-r * 0.84}Z`, '#b8303f', { 'stroke-linejoin': 'round' }), dot(0, 0, r, '#c93a4a'), path(`M${r * 0.5} ${-r * 0.86}A${r} ${r} 0 0 1 ${-r * 0.1} ${r * 0.99}C${r * 0.6} ${r * 0.6} ${r * 0.8} ${-r * 0.2} ${r * 0.5} ${-r * 0.86}Z`, '#a92c3a'));
const seeds = (r) => g({}, pomegranate(r), dot(0, r * 0.05, r * 0.76, '#f6dcb4'), [[0, 0], [-0.3, -0.16], [0.3, -0.16], [-0.16, 0.26], [0.17, 0.26], [0, -0.4], [-0.46, 0.14], [0.46, 0.14], [0, 0.54], [-0.34, 0.46], [0.34, 0.46]].map(([x, y]) => oval(r * x, r * (y + 0.04), r * 0.12, r * 0.15, '#d8344c')));
const rosh = {
  id: 'rosh-hashanah', alt: 'A jar of honey, apples and pomegranates', wash: { light: '#fdf9f0', dark: '#201b14' }, opening: { moves: 'fall', shapes: ['leaf', 'dot'], colours: [C.red, C.gold, C.green, '#c93a4a'] },
  pieces: {
    garland: garland({ seed: 'rosh', string: C.leaf, gap: 15, drop: [3.4, 4.8], things: [() => at(0, 7.200, apple(4.600)), () => leaf(9, C.leaf, C.deep), () => at(0, 7.800, scaled(1, g('rotate(180)', pomegranate(4.600)))), () => leaf(8, C.green)] }),
    charm: charm(at(31, 31.800, apple(6.400))),
    scene: scene(path('M122 84H198C208 92 212 104 212 122C212 148 202 168 190 168H130C118 168 108 148 108 122C108 104 112 92 122 84Z', '#f2b13c'), path('M108 122C108 112 109.400 104 112 97.500H208C210.600 104 212 112 212 122C212 126 211.700 130 211.200 134H108.800C108.300 130 108 126 108 122Z', '#f9c860'), box(118, 72, 84, 15, 4, '#f5e6c8'), box(118, 80, 84, 7, 3, '#e3cfa4'), oval(160, 72, 38, 6, '#e09a24'),
      put(186, 66, 1, 34, box(-2.600, -62, 5.200, 62, 2.600, '#b5793f'), [0, 1, 2, 3, 4].map((i) => oval(0, 2 + i * 4.200, 10 - Math.abs(i - 2) * 1.600, 2.300, i % 2 ? '#a06a34' : '#c48a4e'))), box(132, 104, 56, 42, 8, '#fdf3df'), at(160, 127, around(6, () => path('M0 -3C4.500 -7 4.500 -14 0 -17C-4.500 -14 -4.500 -7 0 -3Z', C.gold)), dot(0, 0, 4, C.orange)),
      at(72, 142, apple(25)), at(38, 154, apple(16, '#9cc65a', '#82ad45')), at(246, 140, seeds(27)), at(286, 153, pomegranate(16)), put(98, 162, 1, -74, leaf(20, C.leaf)), put(222, 166, 1, 70, leaf(20, C.green))),
  },
};

// ---------- Midsummer: a wreath of wild flowers ----------

const corn = (r) => g({}, around(9, () => poly([[0, 0], [-r * 0.26, -r * 0.9], [-r * 0.08, -r * 0.74], [0, -r], [r * 0.08, -r * 0.74], [r * 0.26, -r * 0.9]], '#4f78d8')), dot(0, 0, r * 0.3, '#33509f'));
const ox = (r) => daisy(r, '#fffaf0', C.gold, 12); const white = (r) => g({}, dot(0, 0, r * 1.02, '#e6dcc6'), ox(r));
const clover = (r) => g({}, around(9, () => oval(0, -r * 0.5, r * 0.2, r * 0.46, '#d86a9c')), around(6, () => oval(0, -r * 0.28, r * 0.17, r * 0.34, '#ea90b8'), 15));
const wild = [white, corn, clover, (r) => bloom(r, '#ffd257', C.orange), corn, white, (r) => bloom(r, C.coral, '#ffe08a')];
const wreath = (rx, ry, count, size, seed) => { const roll = dice(seed); const spot = (i, k = 1) => { const a = (i / count) * Math.PI * 2 - Math.PI / 2; return [Math.cos(a) * rx * k, Math.sin(a) * ry * k, (a * 180) / Math.PI]; }; return g({}, el('ellipse', { cx: 0, cy: 0, rx, ry, fill: 'none', stroke: C.leaf, 'stroke-width': size * 0.5 }), Array.from({ length: count * 2 }, (_, i) => { const [x, y, d] = spot(i / 2); return put(x, y, 1, d - 90 + (i % 2 ? 58 : -40) + roll.between(-14, 14), leaf(size * 1.75, i % 3 ? C.green : C.leaf)); }), Array.from({ length: count }, (_, i) => { const [x, y] = spot(i, roll.between(0.95, 1.05)); return put(x, y, 1, roll.between(0, 60), wild[i % wild.length](size * roll.between(0.82, 1.1))); })); };
const midsummer = {
  id: 'midsummer', alt: 'A wreath of wild flowers and birch leaves around the sun', wash: { light: '#f8fbf3', dark: '#191e16' }, opening: { moves: 'fall', shapes: ['petal', 'leaf'], colours: ['#4f78d8', C.gold, '#d86a9c', C.green] },
  pieces: {
    garland: garland({ seed: 'midsummer', string: C.leaf, width: 1.700, gap: 10, drop: [3.4, 4.8], over: (i) => at(0, 0.400, wild[i % 7](3)), things: [() => at(0, 3, white(4.400)), () => leaf(9, C.green), () => at(0, 3, corn(4.800)), () => leaf(8, C.leaf), () => at(0, 3, clover(4.400)), () => leaf(9, C.green), () => at(0, 3, bloom(4.400, '#ffd257', C.orange))] }),
    charm: charm([[13.600, 13.600, 0, 2.800], [17.300, 11.400, 1, 3.100], [21.600, 10.600, 3, 3.300], [25.900, 11.400, 2, 3], [29.400, 13.600, 0, 2.800]].map(([x, y, k, r], i) => g({}, put(x, y, 1, i * 30 - 60, leaf(-5, C.green)), at(x, y, wild[k](r))))),
    scene: scene(at(160, 92, dot(0, 0, 34, '#ffd257'), dot(0, 0, 26, '#ffe08a'), around(14, () => line('M0 -41V-48', '#ffd257', 3.400)), wreath(104, 72, 22, 12.500, 'midsummer'))),
  },
};

// ---------- Halloween ----------

const bat = (w, c = '#6a4c93') => path(`M0 ${-w * 0.1}L${-w * 0.05} ${-w * 0.19}L${-w * 0.09} ${-w * 0.09}C${-w * 0.2} ${-w * 0.08} ${-w * 0.26} ${-w * 0.2} ${-w * 0.5} ${-w * 0.16}C${-w * 0.42} ${-w * 0.06} ${-w * 0.42} ${w * 0.02} ${-w * 0.4} ${w * 0.08}C${-w * 0.32} ${w * 0.02} ${-w * 0.26} ${w * 0.05} ${-w * 0.23} ${w * 0.13}C${-w * 0.16} ${w * 0.06} ${-w * 0.06} ${w * 0.08} 0 ${w * 0.18}C${w * 0.06} ${w * 0.08} ${w * 0.16} ${w * 0.06} ${w * 0.23} ${w * 0.13}C${w * 0.26} ${w * 0.05} ${w * 0.32} ${w * 0.02} ${w * 0.4} ${w * 0.08}C${w * 0.42} ${w * 0.02} ${w * 0.42} ${-w * 0.06} ${w * 0.5} ${-w * 0.16}C${w * 0.26} ${-w * 0.2} ${w * 0.2} ${-w * 0.08} ${w * 0.09} ${-w * 0.09}L${w * 0.05} ${-w * 0.19}Z`, c);
const smile = (w, c = '#ffd257', k = 0) => g({}, poly([[-w * 0.2, -w * 0.02], [-w * 0.12, -w * 0.15], [-w * 0.05, -w * 0.02]], c), poly([[w * 0.2, -w * 0.02], [w * 0.12, -w * 0.15], [w * 0.05, -w * 0.02]], c), path(k ? `M${-w * 0.2} ${w * 0.08}Q0 ${w * 0.28} ${w * 0.2} ${w * 0.08}Q0 ${w * 0.16} ${-w * 0.2} ${w * 0.08}Z` : `M${-w * 0.24} ${w * 0.06}Q0 ${w * 0.34} ${w * 0.24} ${w * 0.06}L${w * 0.13} ${w * 0.12}L${w * 0.08} ${w * 0.08}L${w * 0.02} ${w * 0.15}L${-w * 0.05} ${w * 0.1}L${-w * 0.13} ${w * 0.13}Z`, c));
const sweet = (c) => g({}, poly([[-8, 0], [-15, -5], [-15, 5]], c), poly([[8, 0], [15, -5], [15, 5]], c), dot(0, 0, 8, c), line('M-4 -6Q0 0 -4 6M2 -7.500Q6 0 2 7.500', '#ffffff', 1.800, { opacity: 0.7 }));
const witch = (s) => g(`scale(${s})`, oval(0, 0, 11, 2.800, '#6a4c93'), path('M-6.400 -0.600C-4 -5 -3 -10 -0.500 -14C1.500 -16 4 -15 5.500 -13.500C3.500 -13.500 2.800 -12 3.400 -9.500C4.200 -6 5.200 -3 6.400 -0.600Q0 1.400 -6.400 -0.600Z', '#7f5db0'), path('M-5.600 -2.400Q0 -0.600 5.600 -2.400L6.400 -0.600Q0 1.400 -6.400 -0.600Z', C.orange), box(-1.700, -2.500, 3.400, 2.600, 0.500, C.yellow));
const halloween = {
  id: 'halloween', alt: 'Three smiling pumpkins with lights in them, the moon and bats', wash: { light: '#fbf8fc', dark: '#1c1822' }, opening: { moves: 'rise', shapes: ['dot', 'glow'], colours: [C.orange, '#7f5db0', C.gold, '#6bb58a'] },
  pieces: {
    garland: garland({ seed: 'halloween', gap: 17, drop: [3.4, 4.8], sway: 5, things: [() => at(0, 7, pumpkin(10.500, C.orange, '#d9731c')), () => at(0, 5.600, bat(13)), () => at(0, 7, pumpkin(10.500, '#8d6bc0', '#7354a6')), () => at(0, 5.600, bat(13, C.orange))] }),
    charm: charm(put(21.600, 12.800, 0.78, 8, witch(1))),
    scene: scene(dot(206, 62, 46, '#ffe7a6'), [[192, 44, 7], [222, 72, 9], [204, 84, 5]].map(([x, y, r]) => dot(x, y, r, '#f9d27e')), at(190, 56, bat(44)), at(92, 42, bat(36)), at(262, 36, bat(26)), at(58, 84, bat(24)), at(128, 74, bat(18)),
      at(92, 132, pumpkin(84, '#ef8f3c', '#d9731c', smile(84, '#ffd257', 1))), at(232, 134, pumpkin(80, '#ef8f3c', '#d9731c', smile(80, '#ffd257', 1))), at(162, 128, pumpkin(108, C.orange, '#d9731c', smile(108))), put(36, 160, 1, 14, sweet(C.pink)), put(284, 162, 1, -18, sweet(C.teal)), put(124, 171, 0.9, -8, sweet('#8d6bc0'))),
  },
};

// ---------- Thanksgiving ----------

const maple = (r, c, vein) => g({}, poly([[0, -1], [0.16, -0.66], [0.38, -0.78], [0.34, -0.36], [0.72, -0.5], [0.66, -0.28], [0.98, -0.06], [0.52, 0.2], [0.58, 0.4], [0.08, 0.32], [0, 0.34], [-0.08, 0.32], [-0.58, 0.4], [-0.52, 0.2], [-0.98, -0.06], [-0.66, -0.28], [-0.72, -0.5], [-0.34, -0.36], [-0.38, -0.78], [-0.16, -0.66]].map(([x, y]) => [x * r, y * r]), c, { stroke: c, 'stroke-width': r * 0.06 }), line(`M0 ${r * 0.72}V${-r * 0.6}M0 ${r * 0.2}L${r * 0.5} ${-r * 0.16}M0 ${r * 0.2}L${-r * 0.5} ${-r * 0.16}`, vein, r * 0.07));
const AUTUMN = [['#d9562f', '#b5431f'], ['#f0a02f', '#cf7f18'], ['#b8452f', '#933322'], ['#e8c04a', '#c99a2a']];
const corncob = () => g({}, path('M0 -26C9 -24 10 4 0 14C-10 4 -9 -24 0 -26Z', C.gold), Array.from({ length: 15 }, (_, i) => oval(-4.600 + (i % 3) * 4.600, -18 + Math.floor(i / 3) * 6, 1.900, 2.300, '#ffe08a')), path('M0 16C-14 8 -16 -6 -12 -16C-8 -4 -4 2 0 6C4 2 8 -4 12 -16C16 -6 14 8 0 16Z', '#8fae5a'));
const thanksgiving = {
  id: 'thanksgiving', alt: 'A pumpkin pie among autumn leaves, squashes and corn', wash: { light: '#fdf8f1', dark: '#201a14' }, opening: { moves: 'fall', shapes: ['leaf', 'dot'], colours: ['#d9562f', '#f0a02f', '#b8452f', '#e8c04a'] },
  pieces: {
    garland: garland({ seed: 'thanksgiving', string: C.bark, gap: 13, drop: [3.4, 4.800], sway: 16, things: [...AUTUMN.map(([c, v]) => () => put(0, 5.600, 1, 180, maple(6.400, c, v))), () => at(0, 6, pumpkin(9, C.orange, '#d9731c'))] }),
    charm: charm(put(31, 30, 1, 24, maple(7.800, ...AUTUMN[0]))),
    scene: scene([[58, 62, -24, 0, 24], [104, 36, 12, 1, 22], [216, 36, -14, 2, 22], [262, 62, 26, 3, 24], [160, 28, 4, 0, 20], [32, 110, -50, 1, 17], [290, 108, 48, 0, 17]].map(([x, y, d, k, r]) => put(x, y, 1, d, maple(r, ...AUTUMN[k]))), at(66, 138, pumpkin(66, C.orange, '#d9731c')), at(256, 142, pumpkin(58, '#e8c04a', '#c99a2a')), put(284, 148, 1, 30, corncob()), put(100, 150, 1, -40, corncob()),
      oval(162, 160, 78, 12, '#d8d0c3'), path('M92 130H232L218 158Q216 162 210 162H114Q108 162 106 158Z', '#c98a45'), oval(162, 130, 72, 19, '#dda45c'), Array.from({ length: 24 }, (_, i) => { const a = (i / 24) * Math.PI * 2; return oval(162 + Math.cos(a) * 69, 130 + Math.sin(a) * 17.500, 7.500, 4.600, i % 2 ? '#e6b36e' : '#dda45c'); }), oval(162, 129, 59, 13, '#d9762b'), oval(162, 127.500, 59, 12, '#e58a3c'), path('M146 126C144 118 152 118 154 112C157 106 166 106 168 112C176 112 180 119 177 125C176 131 148 132 146 126Z', '#fff6e2', { stroke: '#eadcc0', 'stroke-width': 1 }), put(122, 127, 0.5, 20, maple(18, ...AUTUMN[2])), put(203, 127, 0.5, -24, maple(18, ...AUTUMN[2])), line('M130 92C124 84 136 80 130 70M194 92C188 84 200 80 194 70', '#c3bdb2', 2.400)),
  },
};
export const all = [christmas, hanukkah, easter, carnival, nowruz, songkran, boishakh, enkutatash, rosh, midsummer, halloween, thanksgiving];
