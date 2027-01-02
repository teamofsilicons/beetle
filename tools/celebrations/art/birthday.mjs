// Somebody's birthday: a cake, bunting, a paper hat on the beetle. A little more than on other days, and the candles can be
// blown out.
import { charm, garland, scatter, scene } from './pen.mjs';
import { C, at, balloon, box, confetti, dot, flame, g, line, oval, path, pennant, poly, put, star } from './things.mjs';

const colours = [C.coral, C.gold, C.teal, C.pink, C.sky, C.purple];
const candle = (x, y, c, lit) => at(x, y, box(-3, 0, 6, 25, 2, c), line('M-2.2 8L2.2 5M-2.2 15L2.2 12M-2.2 22L2.2 19', '#ffffff', 1.5, { opacity: 0.75 }), line('M0 0V-4', '#6b6259', 1.3),
  lit ? at(0, -3, flame(15)) : line('M0 -7C-4 -12 4 -15 0 -21S3 -29 0 -33', '#b9b4ac', 1.7));
const cake = (lit) => g({},
  oval(160, 163, 84, 7.5, '#cfc7bb'), oval(160, 161, 84, 7, '#e9e3d9'),
  // The lower tier: sponge, cream, and icing that runs down.
  path('M92 112H228V153Q228 161 220 161H100Q92 161 92 153Z', '#f4c98f'), box(92, 133, 136, 7, 0, '#fff3df'), box(92, 140, 136, 4, 0, C.coral),
  path('M90 112Q90 101 101 101H219Q230 101 230 112V119Q230 126 224 126T218 119Q218 113 212 113T206 121Q206 132 199 132T192 121Q192 114 186 114T180 119Q180 126 174 126T168 119Q168 113 162 113T156 122Q156 134 149 134T142 122Q142 114 136 114T130 119Q130 127 124 127T118 119Q118 113 112 113T106 119Q106 129 98 129T90 119Z', C.pink),
  // The upper one.
  path('M118 74H202V101H118Z', '#f4c98f'), box(118, 87, 84, 5, 0, '#fff3df'),
  path('M116 74Q116 65 125 65H195Q204 65 204 74V80Q204 86 199 86T194 80Q194 75 189 75T184 82Q184 90 178 90T172 82Q172 75 167 75T162 79Q162 84 157 84T152 79Q152 75 147 75T142 83Q142 92 136 92T130 82Q130 75 126 75T122 79Q122 86 119 86T116 80Z', '#fff3df'),
  [[126, 70, C.teal], [141, 68, C.coral], [159, 70, C.gold], [176, 68, C.purple], [193, 71, C.sky]].map(([x, y, c], i) => put(x, y, 1, i * 37, box(-2.6, -0.9, 5.2, 1.8, 0.9, c))),
  [[104, 107, C.cream], [126, 106, C.gold], [151, 107, C.cream], [170, 106, C.gold], [196, 107, C.cream], [217, 107, C.gold]].map(([x, y, c]) => dot(x, y, 2, c)),
  candle(138, 41, C.teal, lit), candle(160, 37, C.coral, lit), candle(182, 41, C.purple, lit));
const all = (lit) => scene(
  put(52, 62, 1, -6, balloon(23, C.teal)), put(28, 88, 1, -10, balloon(17, C.gold)), put(268, 60, 1, 7, balloon(23, C.coral)), put(293, 90, 1, 11, balloon(17, C.purple)),
  scatter('birthday', confetti([C.gold, C.pink, C.teal, C.coral, C.sky, C.purple]), { count: 22, out: [88, 134], tall: 0.6, y: 78 }), cake(lit));

export const wash = { light: '#fdf7f6', dark: '#211a1b' };
export const opening = { moves: 'fall', shapes: ['paper', 'streamer', 'dot'], colours };
export const alt = 'A birthday cake with three burning candles, and balloons';
export const pressedAlt = 'The cake, with its candles blown out';
export const pieces = {
  garland: garland({ seed: 'birthday', things: colours.map((c) => () => pennant(11, 12, c)), gap: 14, drop: [5, 7], sway: 3 }),
  // The hat sits on the head, a little askew.
  charm: charm(put(21.4, 12.6, 1, 9, path('M-5.6 0Q0 2.4 5.6 0L0.5 -11.4Q0 -12.2 -0.5 -11.4Z', C.coral), path('M-4.3 -2.7Q0 -1 4.3 -2.7L3.2 -5Q0 -3.8 -3.2 -5Z', C.yellow), path('M-2.1 -7.2Q0 -6.4 2.1 -7.2L1.4 -8.9Q0 -8.3 -1.4 -8.9Z', C.yellow), dot(0, -11.8, 2, C.teal))),
  scene: all(true), pressed: all(false),
};
