// Eid: the new moon that ends the month, and lanterns. Eid al-Fitr and Eid al-Adha have the same.
import { charm, garland, scene } from './pen.mjs';
import { C, at, box, dot, flame, g, glint, line, oval, path, poly, put, star } from './things.mjs';

const moon = (r, fill, rim = null) => g({}, path(`M${r * 0.42} ${-r * 0.9}A${r} ${r} 0 1 0 ${r * 0.42} ${r * 0.9}A${r * 0.8} ${r * 0.8} 0 1 1 ${r * 0.42} ${-r * 0.9}Z`, fill), rim ? path(`M${r * 0.08} ${-r * 0.9}A${r * 0.9} ${r * 0.9} 0 0 0 ${-r * 0.1} ${r * 0.9}A${r * 1.02} ${r * 1.02} 0 0 1 ${r * 0.08} ${-r * 0.9}Z`, rim) : null);
// A lantern of metal and coloured glass, its ring at 0 0, `w` wide.
const fanoos = (w, glass, metal = '#c99a35', light = C.yellow) => g({},
  dot(0, w * 0.1, w * 0.09, 'none', { stroke: metal, 'stroke-width': w * 0.05 }), path(`M0 ${w * 0.18}C${w * 0.1} ${w * 0.34} ${w * 0.34} ${w * 0.4} ${w * 0.38} ${w * 0.6}H${-w * 0.38}C${-w * 0.34} ${w * 0.4} ${-w * 0.1} ${w * 0.34} 0 ${w * 0.18}Z`, metal),
  box(-w * 0.46, w * 0.58, w * 0.92, w * 0.1, w * 0.04, '#b3852a'), poly([[-w * 0.4, w * 0.68], [w * 0.4, w * 0.68], [w * 0.5, w * 1.1], [w * 0.34, w * 1.5], [-w * 0.34, w * 1.5], [-w * 0.5, w * 1.1]], glass),
  path(`M${-w * 0.22} ${w * 1.42}V${w * 1.02}Q${-w * 0.22} ${w * 0.86} 0 ${w * 0.76}Q${w * 0.22} ${w * 0.86} ${w * 0.22} ${w * 1.02}V${w * 1.42}Z`, light), at(0, w * 1.4, flame(w * 0.36, { outer: C.orange, inner: '#fff3cf' })),
  line(`M${-w * 0.4} ${w * 0.68}L${-w * 0.34} ${w * 1.5}M${w * 0.4} ${w * 0.68}L${w * 0.34} ${w * 1.5}`, metal, w * 0.045), box(-w * 0.42, w * 1.48, w * 0.84, w * 0.1, w * 0.04, metal), box(-w * 0.3, w * 1.57, w * 0.6, w * 0.08, w * 0.03, '#b3852a'));
const thread = (x, to) => line(`M${x} 0V${to}`, '#c9a557', 1.1);

export const all = [{
  id: 'eid', alt: 'A golden crescent moon, stars, and lanterns with lights in them', wash: { light: '#f7faf6', dark: '#171d1b' }, opening: { moves: 'rise', shapes: ['glow', 'spark'], colours: [C.gold, C.teal, C.yellow, C.purple] },
  pieces: {
    garland: garland({ seed: 'eid', string: '#c9a557', gap: 19, drop: [3.4, 5], sway: 4, things: [() => at(0, 6.4, put(-1, 0, 1, -18, moon(4.6, C.gold))), () => fanoos(7.4, C.teal), () => at(0, 5.6, star(3.9, C.gold, { round: 0.8 })), () => fanoos(7.4, C.purple)] }),
    charm: charm(line('M30.500 15V18.500', '#c99a35', 0.9), at(30.5, 17.6, fanoos(10, C.teal))),
    scene: scene(
      thread(52, 42), thread(96, 16), thread(226, 20), thread(270, 48),
      put(158, 92, 1, -20, moon(66, C.gold, '#ffd778')),
      at(96, 14, fanoos(34, C.purple)), at(226, 18, fanoos(34, C.coral)), at(52, 40, fanoos(44, C.teal)), at(270, 46, fanoos(44, '#3c8f6b')),
      put(184, 84, 1, 8, star(17, '#ffd778', { round: 3 })), [[134, 24, 6], [186, 22, 5], [212, 116, 7], [104, 122, 6], [206, 156, 5], [20, 138, 5], [300, 24, 5.500]].map(([x, y, r], i) => at(x, y, glint(r, i % 2 ? C.teal : C.gold)))),
  },
}];
