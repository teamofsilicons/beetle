// Diwali: clay lamps along a rangoli, and a toran of marigolds and mango leaves over the door.
import { charm, garland, scene } from './pen.mjs';
import { C, around, at, diya, dot, el, g, leaf, line, marigold, oval, path, polar, put } from './things.mjs';

// Half a rangoli: rings of petals that open upwards, from the ground at 0 0.
const half = (count, draw) => Array.from({ length: count }, (_, i) => g(`rotate(${(-85 + (170 / (count - 1)) * i).toFixed(2)})`, draw(i)));
const petal = (r, l, w, fill, more) => path(`M0 ${-r}C${w} ${-r - l * 0.35} ${w * 0.8} ${-r - l * 0.72} 0 ${-r - l}C${-w * 0.8} ${-r - l * 0.72} ${-w} ${-r - l * 0.35} 0 ${-r}Z`, fill, more);
const rangoli = g({},
  half(13, (i) => petal(74, 34, 13, i % 2 ? C.pink : C.plum)),
  half(13, (i) => petal(78, 20, 6.4, i % 2 ? '#fbc3d6' : C.pink)),
  half(12, () => dot(0, -103, 2.6, C.gold)),
  path('M-76 0A76 76 0 0 1 76 0Z', C.teal), path('M-68 0A68 68 0 0 1 68 0Z', '#f7c55b'),
  half(11, (i) => petal(38, 27, 10, i % 2 ? C.orange : C.red)), half(11, () => petal(42, 13, 4.4, C.yellow)),
  path('M-40 0A40 40 0 0 1 40 0Z', C.purple), half(9, () => dot(0, -33.5, 2.6, C.cream)),
  path('M-27 0A27 27 0 0 1 27 0Z', C.pink), half(7, () => petal(8, 17, 6, C.cream)), path('M-9 0A9 9 0 0 1 9 0Z', C.gold));

export const wash = { light: '#fdf8ef', dark: '#211b14' };
export const opening = { moves: 'rise', shapes: ['glow', 'dot'], colours: [C.gold, C.orange, C.yellow, C.pink] };
export const alt = 'Clay lamps burning in front of a rangoli';
const bloom = (i) => marigold(4.1, i % 4 < 2 ? C.orange : C.gold, i % 4 < 2 ? '#f7a23b' : '#f9c64f', i % 4 < 2 ? C.gold : C.yellow);
export const pieces = {
  garland: garland({ seed: 'diwali', string: C.leaf, over: (i) => marigold(3.2, i % 4 < 2 ? C.orange : C.gold), things: [(i) => bloom(i), (i) => g({}, leaf(11.5, C.leaf, C.deep), bloom(i + 2))], gap: 7.4, drop: [3.6, 5], sway: 3 }),
  charm: charm(at(27.5, 31.2, diya(15, { dots: null }))),
  scene: scene(
    el('clipPath', { id: 'ground' }, el('rect', { x: 0, y: 0, width: 320, height: 146 })), g({ 'clip-path': 'url(#ground)' }, at(160, 146, rangoli)),
    [[56, 50, 26, -3], [108, 56, 30, 2], [160, 60, 36, 0], [212, 56, 30, -2], [264, 50, 26, 3]].map(([x, , w, deg], i) => put(x, [143, 149, 153, 149, 143][i], 1, deg, diya(w))),
    [[28, 96, 1], [50, 62, 0.8], [292, 96, 1], [270, 62, 0.8]].map(([x, y, s], i) => put(x, y, s, 0, marigold(7.5, i % 2 ? C.gold : C.orange)))),
};
