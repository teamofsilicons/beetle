// Beetle's beetle, from the drawing in its logo: cut into its parts, so the legs walk and the wing cases
// open, then printed in squares. draw() puts it on a field at (x, y) in cells, `span` cells long.
import { clamp, hash, ink, noise, order, smooth, tone } from './print.js';

const SHELL = ['#05201d', '#0a4234', '#0c6b45', '#159a52', '#52c048', '#aedb42', '#f3f3a6'].map(ink);
const SHEEN = ['#081d38', '#0c3a63', '#0b6787', '#1393a3', '#3cc0ae', '#9ce2b2', '#effbd2'].map(ink);
const WING = ['#7a2f0c', '#c4601a', '#f29a2e', '#ffc861', '#ffe7a8'].map(ink);

// Outlines on the 500 by 500 drawing. `at` is the joint a leg turns on.
const LEGS = [
  { at: [180, 160], swing: 1, points: [[140, 24], [222, 24], [222, 62], [188, 78], [186, 128], [184, 168], [160, 168], [146, 120]] },
  { at: [318, 160], swing: -1, points: [[360, 24], [276, 24], [276, 62], [312, 78], [314, 128], [314, 168], [340, 168], [354, 120]] },
  { at: [178, 190], swing: -1, points: [[86, 178], [180, 178], [176, 204], [158, 258], [142, 274], [122, 342], [86, 342]] },
  { at: [322, 190], swing: 1, points: [[414, 178], [320, 178], [326, 204], [344, 258], [358, 274], [380, 336], [414, 336]] },
  { at: [160, 286], swing: 1, points: [[160, 276], [142, 276], [126, 300], [130, 410], [170, 456], [212, 456], [212, 432], [186, 412], [166, 380], [159, 330]] },
  { at: [338, 286], swing: -1, points: [[338, 276], [358, 276], [376, 300], [372, 410], [332, 456], [296, 456], [298, 434], [318, 412], [336, 380], [342, 330]] },
];
const CASES = [
  { at: [214, 196], turn: -1, points: [[172, 192], [214, 184], [236, 196], [247, 214], [249, 428], [222, 424], [192, 396], [170, 350], [158, 290], [159, 236]] },
  { at: [288, 196], turn: 1, points: [[328, 190], [288, 184], [264, 196], [250, 214], [249, 428], [278, 424], [308, 396], [330, 350], [342, 290], [340, 236]] },
];
const HEAD = [[176, 74], [326, 74], [326, 186], [300, 194], [262, 200], [249, 216], [236, 200], [200, 194], [172, 186]];
const TIP = [[196, 398], [222, 422], [249, 428], [278, 422], [306, 398], [300, 456], [200, 456]];
const pathOf = (points) => { const p = new Path2D(); points.forEach(([x, y], i) => (i ? p.lineTo(x, y) : p.moveTo(x, y))); p.closePath(); return p; };

let drawing = null;
export function loadBeetle() {
  drawing ||= new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = reject;
    image.src = '/beetle-384.webp';
  });
  return drawing;
}

export async function createBeetle() {
  const image = await loadBeetle();
  const pen = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  let baked = null;

  // The parts at twice the size they are printed at, so a small beetle keeps its stripes.
  function bake(scale) {
    if (baked?.scale === scale) return baked.parts;
    const cut = (points) => {
      const c = document.createElement('canvas');
      c.width = c.height = Math.ceil(500 * scale * 2);
      const ctx = c.getContext('2d');
      ctx.imageSmoothingQuality = 'high';
      ctx.scale(scale * 2, scale * 2);
      ctx.clip(pathOf(points));
      ctx.drawImage(image, 28.5, 25.5, 443.5, 443.5);            // the web's copy of the drawing is cropped closer than the drawing
      return c;
    };
    baked = { scale, parts: { legs: LEGS.map((l) => cut(l.points)), cases: CASES.map((l) => cut(l.points)), head: cut(HEAD), tip: cut(TIP) } };
    return baked.parts;
  }

  // What is under the wing cases: the wings, folded or spread, and the segments of the body.
  function inside(open, beat) {
    pen.fillStyle = '#26352a';
    pen.beginPath();
    pen.ellipse(249, 312, 84, 126, 0, 0, 7);
    pen.fill();
    pen.lineWidth = 5;
    pen.strokeStyle = '#5d8a4c';
    for (let y = 226; y < 420; y += 25) { pen.beginPath(); pen.moveTo(249 - 74, y); pen.quadraticCurveTo(249, y + 15, 249 + 74, y); pen.stroke(); }
    for (const side of [-1, 1]) {
      pen.save();
      pen.translate(249 + side * 22, 214);
      pen.scale(side, 1);
      pen.rotate(-open * 1.02 + beat);
      pen.scale(.42 + .58 * open, 1);
      pen.fillStyle = 'rgb(255 0 128)';                             // told apart below: this is wing, not shell
      pen.beginPath();
      pen.moveTo(0, 0);
      pen.bezierCurveTo(90, -26, 172, 60, 168, 168);
      pen.bezierCurveTo(166, 236, 118, 262, 76, 228);
      pen.bezierCurveTo(34, 190, 4, 96, 0, 0);
      pen.fill();
      pen.strokeStyle = 'rgb(96 0 48)';
      pen.lineWidth = 5.5;
      for (const [a, b, c, d] of [[70, 40, 150, 200], [48, 60, 112, 236], [30, 70, 74, 222]]) { pen.beginPath(); pen.moveTo(2, 4); pen.quadraticCurveTo(a, b, c, d); pen.stroke(); }
      pen.beginPath(); pen.moveTo(58, 108); pen.lineTo(146, 118); pen.moveTo(44, 150); pen.lineTo(120, 190); pen.stroke();
      pen.restore();
    }
  }

  // `walk`: how far it has walked (legs), `open`: its wing cases, 0 to 1, `turn`: radians, `dim`: how much of
  // the night is on it, 0 to 1. `mark` gives a cell another ink or size (the light of the sun, a pointer).
  function draw(field, { x, y, span, turn = 0, walk = 0, open = 0, beat = 0, dim = 0, mark = null, show = 1 }) {
    const scale = span / 430;
    const reach = Math.ceil(span * (open ? .95 : .62));
    const size = reach * 2;
    const parts = bake(scale);
    if (pen.canvas.width !== size || pen.canvas.height !== size) pen.canvas.width = pen.canvas.height = size;
    pen.setTransform(1, 0, 0, 1, 0, 0);
    pen.clearRect(0, 0, size, size);
    const X = Math.round(x);
    const Y = Math.round(y);
    pen.translate(reach + x - X, reach + y - Y);
    pen.rotate(turn);
    pen.scale(scale, scale);
    pen.translate(-249, -252);
    const put = (part) => pen.drawImage(part, 0, 0, 500, 500);
    LEGS.forEach((leg, i) => {
      const step = Math.sin(walk + (i % 2 ? Math.PI : 0) + (i > 1 ? 2.1 * (i >> 1) : 0));
      pen.save();
      pen.translate(...leg.at);
      pen.rotate(step * (i < 2 ? .06 : .1));
      pen.translate(-leg.at[0], -leg.at[1]);
      put(parts.legs[i]);
      pen.restore();
    });
    if (open > .001) inside(open, beat);
    put(parts.tip);
    CASES.forEach((half, i) => {
      pen.save();
      pen.translate(half.at[0], half.at[1]);
      pen.rotate(-half.turn * open * .98);
      pen.translate(-half.at[0] - half.turn * open * -16, -half.at[1]);
      put(parts.cases[i]);
      pen.restore();
    });
    put(parts.head);

    const { data } = pen.getImageData(0, 0, size, size);
    const cos = Math.cos(-turn);
    const sin = Math.sin(-turn);
    for (let j = 0; j < size; j++) {
      const cy = Y - reach + j;
      if (cy < 0 || cy >= field.rows) continue;
      for (let i = 0; i < size; i++) {
        const k = (j * size + i) * 4;
        if (data[k + 3] < 118) continue;
        const cx = X - reach + i;
        if (cx < 0 || cx >= field.cols) continue;
        if (show < 1 && hash(cx, cy, 5) > show) continue;
        const r = data[k]; const g = data[k + 1]; const b = data[k + 2];
        // Where on the beetle this is, whichever way it faces: -1 to 1 across and along.
        const dx = (i - reach) / reach; const dy = (j - reach) / reach;
        const across = dx * cos - dy * sin; const along = dx * sin + dy * cos;
        const wing = r > g + 60 && r > b + 30;
        const light = (r * .3 + g * .59 + b * .11) / 255;
        let from; let at;
        if (wing) {
          from = WING;
          at = .32 + light * 1.5 + (noise(i * .2, j * .2) - .5) * .5;
        } else {
          at = Math.pow(clamp((light - .07) * 1.62), .86) + (hash(cx - X, cy - Y, 9) - .5) * .1;
          const sheen = smooth(along * .75 + across * .55 + (noise((i - reach) * .11 + 40, (j - reach) * .11) - .5) * .9, -.12, .62);
          from = sheen > order(cx + 3, cy + 5) ? SHEEN : SHELL;
        }
        let colour = tone(from, at * (1 - dim * .36), cx, cy);
        let big = .9;
        if (mark) { const m = mark(cx, cy, colour, across, along); if (m) { colour = m.ink || colour; big = m.size ?? big; } }
        field.square(cx, cy, colour, big);
      }
    }
  }
  return { draw };
}
