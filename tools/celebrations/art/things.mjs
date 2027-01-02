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

// ---------- more flowers and fruit ----------

// A flower of `count` round petals, seen from the front.
export const bloom = (r, fill, heart = C.gold, { count = 5, wide = 0.42, long = 0.58, more = null } = {}) => g({}, around(count, () => oval(0, -r * (1 - long * 0.62), r * wide, r * long * 0.72, fill)), more, dot(0, 0, r * 0.24, heart));
// Plum, peach and apricot blossom: five petals, and the fine threads in the middle.
export const blossom = (r, fill, inner, heart = C.gold) => bloom(r, fill, heart, { wide: 0.43, long: 0.66, more: [dot(0, 0, r * 0.38, inner), around(5, () => line(`M0 ${-r * 0.1}V${-r * 0.5}`, heart, r * 0.07), 36), around(5, () => dot(0, -r * 0.54, r * 0.07, heart), 36)] });
export const daisy = (r, petal, heart, count = 10) => g({}, around(count, () => oval(0, -r * 0.62, r * 0.2, r * 0.4, petal)), dot(0, 0, r * 0.32, heart));
// A lotus from the side: petals that open, on the water or on a string.
export const lotus = (w, { outer = '#f08cb4', mid = '#f6a9c8', inner = '#fbcfe0', heart = C.gold, leafy = C.leaf } = {}) => {
  const p = (deg, l, t, fill) => g(`rotate(${deg})`, path(`M0 0C${-t} ${-l * 0.35} ${-t * 0.8} ${-l * 0.75} 0 ${-l}C${t * 0.8} ${-l * 0.75} ${t} ${-l * 0.35} 0 0Z`, fill));
  return g({}, leafy ? oval(0, w * 0.02, w * 0.52, w * 0.07, leafy) : null, [-74, 74].map((d) => p(d, w * 0.52, w * 0.15, outer)), [-50, 50].map((d) => p(d, w * 0.55, w * 0.16, mid)), dot(0, -w * 0.3, w * 0.07, heart), [-26, 26].map((d) => p(d, w * 0.58, w * 0.16, outer)), p(0, w * 0.58, w * 0.17, inner), [-13, 13].map((d) => p(d, w * 0.36, w * 0.11, mid)));
};
// A lantern: a body of ribs between two caps, and a tassel.
export const lantern = (w, h, { body = C.red, rib = '#c93a3f', cap = C.gold, tassel = C.gold, string = 0 } = {}) => g({},
  string ? line(`M0 0V${string}`, cap, Math.max(0.7, w * 0.035)) : null,
  at(0, string, box(-w * 0.2, 0, w * 0.4, h * 0.09, w * 0.04, cap), oval(0, h * 0.5, w * 0.5, h * 0.42, body), oval(0, h * 0.5, w * 0.3, h * 0.42, 'none', { stroke: rib, 'stroke-width': w * 0.045 }), line(`M0 ${h * 0.09}V${h * 0.9}`, rib, w * 0.045), box(-w * 0.2, h * 0.9, w * 0.4, h * 0.09, w * 0.04, cap),
    tassel ? [line(`M0 ${h * 0.99}V${h * 1.12}`, tassel, w * 0.04), path(`M${-w * 0.07} ${h * 1.12}H${w * 0.07}L${w * 0.09} ${h * 1.42}H${-w * 0.09}Z`, tassel, { stroke: tassel, 'stroke-width': w * 0.02, 'stroke-linejoin': 'round' })] : null));
export const apple = (r, fill = C.red, shade = '#c93a3f') => g({}, path(`M0 ${-r * 0.62}C${-r * 0.5} ${-r * 1.1} ${-r * 1.12} ${-r * 0.7} ${-r} ${r * 0.08}C${-r * 0.9} ${r * 0.75} ${-r * 0.4} ${r * 1.12} 0 ${r * 0.9}C${r * 0.4} ${r * 1.12} ${r * 0.9} ${r * 0.75} ${r} ${r * 0.08}C${r * 1.12} ${-r * 0.7} ${r * 0.5} ${-r * 1.1} 0 ${-r * 0.62}Z`, fill),
  path(`M${r * 0.62} ${-r * 0.72}C${r * 0.86} ${r * 0.1} ${r * 0.5} ${r * 0.8} ${r * 0.1} ${r * 0.94}C${r * 0.5} ${r * 1.02} ${r * 0.9} ${r * 0.72} ${r} ${r * 0.08}C${r * 1.05} ${-r * 0.4} ${r * 0.85} ${-r * 0.66} ${r * 0.62} ${-r * 0.72}Z`, shade), line(`M0 ${-r * 0.6}C${r * 0.02} ${-r * 0.85} ${r * 0.1} ${-r * 1.05} ${r * 0.2} ${-r * 1.15}`, C.bark, r * 0.11), put(r * 0.1, -r * 0.92, 1, -115, leaf(r * 0.62, C.green)));
export const pumpkin = (w, fill = C.orange, rib = '#d9731c', face = null) => g({}, line(`M0 ${-w * 0.3}C${w * 0.01} ${-w * 0.4} ${w * 0.05} ${-w * 0.46} ${w * 0.12} ${-w * 0.48}`, C.leaf, w * 0.08), oval(-w * 0.28, 0, w * 0.22, w * 0.3, fill), oval(w * 0.28, 0, w * 0.22, w * 0.3, fill), oval(-w * 0.15, 0, w * 0.2, w * 0.33, rib), oval(w * 0.15, 0, w * 0.2, w * 0.33, rib), oval(-w * 0.13, 0, w * 0.18, w * 0.33, fill), oval(w * 0.13, 0, w * 0.18, w * 0.33, fill), oval(0, 0, w * 0.15, w * 0.34, rib), oval(0, 0, w * 0.13, w * 0.34, fill), face);
export const wrapped = (w, h, fill, ribbon) => g({}, box(-w / 2, -h, w, h, 2.5, fill), box(-w * 0.08, -h, w * 0.16, h, 0, ribbon), box(-w * 0.54, -h - h * 0.02, w * 1.08, h * 0.22, 2, fill), box(-w * 0.08, -h - h * 0.02, w * 0.16, h * 0.22, 0, ribbon), at(0, -h, oval(-w * 0.13, -h * 0.1, w * 0.13, h * 0.09, 'none', { stroke: ribbon, 'stroke-width': w * 0.06 }), oval(w * 0.13, -h * 0.1, w * 0.13, h * 0.09, 'none', { stroke: ribbon, 'stroke-width': w * 0.06 })));
export const candle = (w, h, fill, band = null) => g({}, box(-w / 2, -h, w, h, w * 0.18, fill), band ? box(-w / 2, -h * 0.34, w, h * 0.12, 0, band) : null, line(`M0 ${-h}V${-h - w * 0.3}`, '#6b6259', Math.max(1, w * 0.1)), at(0, -h - w * 0.2, flame(w * 1.35)));
// A branch with blossoms on it: points along it, each [x, y, size].
export const branch = (d, spots, draw, width = 4, fill = C.bark) => g({}, line(d, fill, width), spots.map(([x, y, s = 1, deg = 0], i) => put(x, y, s, deg, draw(i))));
