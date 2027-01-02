// The pen the pictures of the celebrations are drawn with: flat colours and round shapes, never a gradient, good on a white
// and on a dark page alike. So nothing that matters is nearly white or nearly black without something around it.
const n = (v) => String(Math.round(v * 100) / 100);
const attrs = (a) => Object.entries(a).filter(([, v]) => v !== undefined && v !== null).map(([k, v]) => ` ${k}="${typeof v === 'number' ? n(v) : v}"`).join('');
export const el = (tag, a, ...kids) => { const inner = kids.flat(9).filter(Boolean).join(''); return `<${tag}${attrs(a)}${inner ? `>${inner}</${tag}>` : '/>'}`; };
export const g = (a, ...kids) => el('g', typeof a === 'string' ? { transform: a } : a, ...kids);
export const at = (x, y, ...kids) => g(`translate(${n(x)} ${n(y)})`, ...kids);
export const turned = (deg, ...kids) => (deg ? g(`rotate(${n(deg)})`, ...kids) : kids.flat(9).join(''));
export const scaled = (s, ...kids) => (s === 1 ? kids.flat(9).join('') : g(`scale(${n(s)})`, ...kids));
export const put = (x, y, s, deg, ...kids) => g(`translate(${n(x)} ${n(y)})${deg ? ` rotate(${n(deg)})` : ''}${s === 1 ? '' : ` scale(${n(s)})`}`, ...kids);
export const dot = (x, y, r, fill, more = {}) => el('circle', { cx: x, cy: y, r, fill, ...more });
export const oval = (x, y, rx, ry, fill, more = {}) => el('ellipse', { cx: x, cy: y, rx, ry, fill, ...more });
export const path = (d, fill, more = {}) => el('path', { d, fill, ...more });
export const line = (d, stroke, width, more = {}) => el('path', { d, fill: 'none', stroke, 'stroke-width': width, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', ...more });
export const box = (x, y, w, h, r, fill, more = {}) => el('rect', { x, y, width: w, height: h, rx: r, fill, ...more });
export const ring = (x, y, r, stroke, width) => el('circle', { cx: x, cy: y, r, fill: 'none', stroke, 'stroke-width': width });
export const around = (count, draw, from = 0) => Array.from({ length: count }, (_, i) => g(`rotate(${n(from + (360 / count) * i)})`, draw(i)));
export const polar = (r, deg) => [r * Math.cos((deg * Math.PI) / 180), r * Math.sin((deg * Math.PI) / 180)];
export const poly = (points, fill, more = {}) => path(`M${points.map(([x, y]) => `${n(x)} ${n(y)}`).join('L')}Z`, fill, { 'stroke-linejoin': 'round', ...more });
export const star = (r, fill, { points = 5, inner = 0.46, round = 0, from = -90 } = {}) => poly(Array.from({ length: points * 2 }, (_, i) => polar(i % 2 ? r * inner : r, from + (180 / points) * i)), fill, round ? { stroke: fill, 'stroke-width': round } : {});
// A four-pointed glint, with hollow sides.
export const glint = (r, fill) => path(`M0 ${n(-r)}Q${n(r * 0.14)} ${n(-r * 0.14)} ${n(r)} 0Q${n(r * 0.14)} ${n(r * 0.14)} 0 ${n(r)}Q${n(-r * 0.14)} ${n(r * 0.14)} ${n(-r)} 0Q${n(-r * 0.14)} ${n(-r * 0.14)} 0 ${n(-r)}Z`, fill);
// Always the same dice for the same name, so that a picture drawn again is the same picture.
export function dice(seed) {
  let a = [...String(seed)].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619), 2166136261) >>> 0;
  const roll = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return Object.assign(roll, { between: (lo, hi) => lo + roll() * (hi - lo), of: (list) => list[Math.floor(roll() * list.length)] });
}
// A shape that comes back often is in the file once: most petals, folds and leaves.
function once(inner) {
  const counts = new Map();
  for (const [one] of inner.matchAll(/<(?:path|circle|ellipse|rect)[^>]*\/>/g)) counts.set(one, (counts.get(one) || 0) + 1);
  const names = new Map([...counts].filter(([one, n]) => n > 2 && one.length > 50).map(([one], i) => [one, `p${i}`]));
  if (!names.size) return inner;
  return `<defs>${[...names].map(([one, name]) => one.replace(/^<(\w+)/, `<$1 id="${name}"`)).join('')}</defs>${inner.replace(/<(?:path|circle|ellipse|rect)[^>]*\/>/g, (one) => (names.has(one) ? `<use href="#${names.get(one)}"/>` : one))}`;
}
export const svg = (w, h, ...kids) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">${once(kids.flat(9).filter(Boolean).join(''))}</svg>\n`;

// ---------- what hangs along the top of the list ----------

export const GARLAND = { width: 640, height: 24 };
// A string from hook to hook, each bow a little different, with things hung on it. `things`: [draw(i) -> svg with its
// hanging point at 0 0, …] taken in turn. `gap` is how far they are apart, `drop` how deep the bows go. It is hooked up right over
// the beetle, and nothing hangs there, so that its antennae and what it wears have room; `over` can be what is small enough.
const MARK = { x: 28, room: 19 };
export function garland({ seed, string = '#b9b1a6', width = 1.1, things, over = null, gap = 22, drop = [7, 10], bow = [88, 112], sway = 4 }) {
  const roll = dice(seed);
  const parts = []; const hung = [];
  const shapes = new Map();                                 // each shape is in the file once, however often it hangs there
  const use = (one) => { if (!shapes.has(one)) shapes.set(one, `s${shapes.size}`); return el('use', { href: `#${shapes.get(one)}` }); };
  let i = 0;
  for (let x = MARK.x - bow[0]; x < GARLAND.width;) {
    const w = x < 0 ? bow[0] : roll.between(...bow); const d = roll.between(...drop);
    const [a, b] = [x, x + w];
    parts.push(line(`M${n(a)} -1Q${n((a + b) / 2)} ${n(d * 2)} ${n(b)} -1`, string, width));
    const count = Math.max(1, Math.round(w / gap));
    for (let k = 0; k < count; k++) {
      const t = (k + 0.5) / count;
      const px = a + w * t; const py = -1 * (1 - t) ** 2 + 2 * t * (1 - t) * d * 2 - t * t;
      const slope = (Math.atan2(2 * (1 - 2 * t) * d * 2, w) * 180) / Math.PI;
      const deg = slope * 0.35 + roll.between(-sway, sway);
      if (Math.abs(px - MARK.x) > MARK.room) hung.push(put(px, py, 1, deg, use(things[i % things.length](i)))); else if (over) hung.push(put(px, Math.min(py, 0), 1, deg, use(over(i))));
      i += 1;
    }
    x = b;
  }
  return svg(GARLAND.width, GARLAND.height, el('defs', {}, [...shapes].map(([one, name]) => g({ id: name }, one))), parts, hung);
}

// ---------- what the beetle wears ----------

export const CHARM = { width: 40, height: 40 };                           // the mark is 28 wide in the middle of it
export const charm = (...kids) => svg(CHARM.width, CHARM.height, ...kids);

// ---------- the picture of the first screen ----------

export const SCENE = { width: 320, height: 180 };
export const scene = (...kids) => svg(SCENE.width, SCENE.height, ...kids);
// Small things let fall around the middle, never over it.
export function scatter(seed, things, { count = 14, out = [96, 158], tall = 0.52, x = 160, y = 88 } = {}) {
  const roll = dice(seed);
  return Array.from({ length: count }, (_, i) => {
    const deg = (360 / count) * i + roll.between(-9, 9); const r = roll.between(...out);
    const [px, py] = polar(r, deg);
    return put(x + px, y + py * tall, roll.between(0.8, 1.15), roll.between(-30, 30), things[i % things.length](i));
  });
}
