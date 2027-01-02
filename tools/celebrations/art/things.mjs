// Things that are drawn for more than one celebration: lights, lamps, flowers, leaves, bunting. Each has its middle at 0 0, or
// its hanging point when it hangs.
import { around, at, box, dice, dot, el, g, glint, line, oval, path, polar, poly, put, ring, scaled, star, turned } from './pen.mjs';

export const C = {
  red: '#e24b4b', coral: '#f2775f', orange: '#f08a2c', gold: '#f4b43a', yellow: '#ffd257', cream: '#ffefcf', green: '#45a865', leaf: '#2f8a57', deep: '#24694a', teal: '#2aa79d', sky: '#67b5e8',
  blue: '#3d77d3', navy: '#2f4f9e', purple: '#8b62d1', plum: '#a3468f', pink: '#ee76a5', rose: '#f6a5c0', clay: '#b85c33', brown: '#8a5536', bark: '#6b4530', stone: '#a79f94', silver: '#b9c3cf', maroon: '#8d2740',
};
export const MIX = [C.red, C.gold, C.teal, C.pink, C.blue, C.orange, C.green, C.purple];

// A flame and its heart, from its foot at 0 0 upwards.
export const flame = (h, { outer = C.orange, inner = C.yellow } = {}) => g({},
  path(`M0 0C${-h * 0.42} ${-h * 0.05} ${-h * 0.36} ${-h * 0.46} ${h * 0.02} ${-h}C${h * 0.1} ${-h * 0.68} ${h * 0.46} ${-h * 0.42} ${h * 0.3} ${-h * 0.13}C${h * 0.22} ${-h * 0.01} ${h * 0.1} 0 0 0Z`, outer),
  path(`M${h * 0.02} ${-h * 0.04}C${-h * 0.2} ${-h * 0.08} ${-h * 0.17} ${-h * 0.34} ${h * 0.03} ${-h * 0.6}C${h * 0.07} ${-h * 0.42} ${h * 0.24} ${-h * 0.28} ${h * 0.16} ${-h * 0.11}C${h * 0.12} ${-h * 0.04} ${h * 0.08} ${-h * 0.04} ${h * 0.02} ${-h * 0.04}Z`, inner));
// The clay lamp of Diwali, from above its rim: `w` wide, its rim at 0 0. Oil in it, a wick at its lip.
export const diya = (w, { clay = C.clay, light = '#d67a48', dots = C.yellow, oil = '#f0b04a', lit = true } = {}) => g({},
  path(`M${-w * 0.5} ${-w * 0.02}C${-w * 0.47} ${w * 0.27} ${-w * 0.2} ${w * 0.34} 0 ${w * 0.34}C${w * 0.22} ${w * 0.34} ${w * 0.44} ${w * 0.24} ${w * 0.56} ${-w * 0.08}Z`, clay),
  path(`M${-w * 0.5} ${-w * 0.02}C${-w * 0.4} ${-w * 0.16} ${w * 0.26} ${-w * 0.18} ${w * 0.56} ${-w * 0.08}C${w * 0.4} ${w * 0.09} ${-w * 0.36} ${w * 0.12} ${-w * 0.5} ${-w * 0.02}Z`, light),
  path(`M${-w * 0.38} ${-w * 0.02}C${-w * 0.28} ${-w * 0.1} ${w * 0.2} ${-w * 0.11} ${w * 0.42} ${-w * 0.07}C${w * 0.28} ${w * 0.04} ${-w * 0.28} ${w * 0.06} ${-w * 0.38} ${-w * 0.02}Z`, oil),
  dots ? [-0.3, -0.12, 0.07, 0.25].map((x, i) => dot(w * x, w * (0.17 + (i === 1 || i === 2 ? 0.035 : 0)), w * 0.03, dots)) : null,
  lit ? at(w * 0.36, -w * 0.06, flame(w * 0.5)) : null);
// A marigold, seen from the front: three rows of petals.
export const marigold = (r, outer = C.orange, mid = '#f7a23b', heart = C.gold) => g({},
  around(11, () => dot(0, -r * 0.72, r * 0.3, outer)), dot(0, 0, r * 0.74, outer),
  around(8, () => dot(0, -r * 0.42, r * 0.23, mid), 20), dot(0, 0, r * 0.42, mid), dot(0, 0, r * 0.26, heart));
// A leaf that hangs: its stalk at 0 0, `l` long.
export const leaf = (l, fill = C.leaf, vein = null) => g({}, path(`M0 0C${l * 0.3} ${l * 0.22} ${l * 0.26} ${l * 0.68} 0 ${l}C${-l * 0.26} ${l * 0.68} ${-l * 0.3} ${l * 0.22} 0 0Z`, fill), vein ? line(`M0 ${l * 0.1}V${l * 0.82}`, vein, l * 0.05) : null);
// A little coloured bulb with its cap.
export const bulb = (fill, s = 1) => scaled(s, box(-1.5, 0, 3, 2.6, 0.8, '#6f6a62'), path('M0 2.2C2.9 3.4 3.3 7 0 9.4C-3.3 7 -2.9 3.4 0 2.2Z', fill), oval(-0.9, 5, 0.55, 1.15, '#ffffff', { opacity: 0.55 }));
export const pennant = (w, h, fill, band) => g({}, poly([[-w / 2, 0], [w / 2, 0], [0, h]], fill, { stroke: fill, 'stroke-width': 1 }), band ? line(`M${-w * 0.3} ${h * 0.32}H${w * 0.3}`, band, h * 0.1) : null);
// A burst of fireworks: strokes that run out from the middle, with a spark at the end of each.
export const burst = (r, colours, { rays = 14, width = r * 0.055, from = 0.34, sparks = true } = {}) => g({}, around(rays, (i) => {
  const c = colours[i % colours.length]; const out = i % 2 ? r * 0.8 : r;
  return g({}, line(`M0 ${-r * from * (i % 2 ? 0.8 : 1)}V${-out * 0.84}`, c, width), sparks ? dot(0, -out, width * 0.92, c) : null);
}));
export const confetti = (colours) => colours.map((c, i) => (i % 3 === 0 ? () => box(-2.6, -1.3, 5.2, 2.6, 0.9, c) : i % 3 === 1 ? () => dot(0, 0, 1.9, c) : () => line('M-4 0Q-2 -3 0 0T4 0', c, 1.5)));
export const balloon = (r, fill, string = C.stone) => g({}, line(`M0 ${r * 1.18}C${r * 0.4} ${r * 1.8} ${-r * 0.4} ${r * 2.3} 0 ${r * 3}`, string, Math.max(0.8, r * 0.05)), path(`M0 ${r * 1.1}C${-r * 0.55} ${r * 0.95} ${-r * 0.92} ${r * 0.45} ${-r * 0.92} ${-r * 0.08}A${r * 0.92} ${r * 0.98} 0 0 1 ${r * 0.92} ${-r * 0.08}C${r * 0.92} ${r * 0.45} ${r * 0.55} ${r * 0.95} 0 ${r * 1.1}Z`, fill), poly([[-r * 0.13, r * 1.25], [r * 0.13, r * 1.25], [0, r * 1.05]], fill, { stroke: fill, 'stroke-width': r * 0.06 }), path(`M${-r * 0.6} ${-r * 0.2}C${-r * 0.56} ${-r * 0.5} ${-r * 0.4} ${-r * 0.66} ${-r * 0.2} ${-r * 0.74}`, 'none', { stroke: '#ffffff', 'stroke-width': r * 0.12, 'stroke-linecap': 'round', opacity: 0.55 }));
export { around, at, box, dice, dot, el, g, glint, line, oval, path, polar, poly, put, ring, scaled, star, turned };
