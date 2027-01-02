// New Year: fireworks over the night, and a string of coloured bulbs.
import { charm, garland, scatter, scene } from './pen.mjs';
import { C, MIX, at, bulb, burst, dot, g, glint, line, put } from './things.mjs';

export const wash = { light: '#fbf9f3', dark: '#1f1d18' };
export const opening = { moves: 'burst', shapes: ['spark', 'dot'], colours: [C.gold, C.red, C.teal, C.pink, C.blue] };
export const alt = 'Fireworks';
export const pieces = {
  garland: garland({ seed: 'new-year', things: [C.red, C.gold, C.teal, C.pink, C.blue].map((c) => () => bulb(c)), gap: 19, drop: [5, 7], sway: 7 }),
  charm: charm(
    line('M28.6 15.5L31.6 9.6', '#8f8a82', 1.1),
    at(32.4, 7.8, burst(6.4, [C.gold, C.orange], { rays: 10, width: 1.05, from: 0.3 }), dot(0, 0, 1.3, C.yellow))),
  scene: scene(
    line('M160 176C158 150 158 132 160 112', C.gold, 2, { 'stroke-dasharray': '1 7' }),
    line('M76 176C80 160 82 146 82 132', C.coral, 2, { 'stroke-dasharray': '1 7' }),
    line('M250 176C246 156 244 140 244 122', C.sky, 2, { 'stroke-dasharray': '1 7' }),
    at(160, 72, burst(62, [C.gold, C.orange], { rays: 20, width: 3.2, from: 0.3 }), g('rotate(9)', burst(34, [C.yellow, C.coral], { rays: 10, width: 2.8, from: 0.34 })), dot(0, 0, 4.4, C.yellow)),
    at(80, 94, burst(38, [C.red, C.pink], { rays: 16, width: 2.5, from: 0.36 }), dot(0, 0, 3.2, C.gold)),
    at(246, 84, burst(40, [C.blue, C.teal], { rays: 16, width: 2.5, from: 0.36 }), dot(0, 0, 3.2, C.sky)),
    at(118, 28, burst(15, [C.purple, C.pink], { rays: 10, width: 1.9, from: 0.4 })),
    at(214, 30, burst(13, [C.green, C.gold], { rays: 10, width: 1.8, from: 0.4 })),
    [[36, 52, 6], [292, 46, 7], [52, 142, 4.6], [286, 138, 5], [196, 142, 4.4], [122, 144, 4]].map(([x, y, r], i) => put(x, y, 1, 0, glint(r, MIX[(i * 3 + 1) % MIX.length])))),
};
