// The press. A picture here is a grid of cells, and each cell holds one mark: a dot (what carbons are
// drawn with, on every Team of Silicons site) or a square (what silicons are). Nothing is ever blended:
// a tone between two inks is made by mixing cells of both, as in a halftone print.
//
//   const press = createPress(canvas, { pitch: 6, paint(field, seconds) { … }, fps: 24 });
//   press.play() / press.still() / press.redraw() / press.end()
//
// `field` is what paint() draws on: { cols, rows, dot(x, y, ink, size), square(x, y, ink, size), ground(x, y, ink) }.
// WebGL draws the marks. Without it the same cells are drawn one by one on a plain canvas, less often.

const VERTEX = '#version 300 es\nvoid main() { gl_Position = vec4(vec2(gl_VertexID == 1 ? 3 : -1, gl_VertexID == 2 ? 3 : -1), 0, 1); }';
const FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D marks, grounds;
uniform float pitch, height;
out vec4 ink;
void main() {
  vec2 p = vec2(gl_FragCoord.x, height - gl_FragCoord.y) / pitch;
  ivec2 cell = ivec2(floor(p));
  vec2 at = fract(p) - .5;
  vec4 mark = texelFetch(marks, cell, 0), ground = texelFetch(grounds, cell, 0);
  float code = floor(mark.a * 255. + .5);
  float square = step(128., code);
  float size = (code - 128. * square) / 127.;
  float from = mix(length(at), max(abs(at.x), abs(at.y)), square);
  float cover = code > 0. ? clamp((size * .5 - from) * pitch + .5, 0., 1.) : 0.;
  ink = vec4(mark.rgb * cover, cover) + vec4(ground.rgb * ground.a, ground.a) * (1. - cover);
}`;

function pressOf(canvas) {
  const gl = canvas.getContext('webgl2', { alpha: true, antialias: false, premultipliedAlpha: true, powerPreference: 'low-power' });
  if (!gl) return null;
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);
  const at = (name) => gl.getUniformLocation(program, name);
  ['marks', 'grounds'].forEach((name, unit) => {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    gl.uniform1i(at(name), unit);
  });
  return (field, pitch) => {
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform1f(at('pitch'), pitch);
    gl.uniform1f(at('height'), canvas.height);
    [field.marks, field.grounds].forEach((data, unit) => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, field.cols, field.rows, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
    });
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
}

function handPress(canvas) {
  const ctx = canvas.getContext('2d');
  return (field, pitch) => {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const { cols, rows, marks, grounds } = field;
    for (let i = 0; i < cols * rows; i++) {
      const x = i % cols;
      const y = (i - x) / cols;
      const k = i * 4;
      if (grounds[k + 3]) { ctx.fillStyle = `rgb(${grounds[k]} ${grounds[k + 1]} ${grounds[k + 2]})`; ctx.fillRect(x * pitch, y * pitch, pitch, pitch); }
      const code = marks[k + 3];
      if (!code) continue;
      ctx.fillStyle = `rgb(${marks[k]} ${marks[k + 1]} ${marks[k + 2]})`;
      const size = ((code & 127) / 127) * pitch;
      if (code > 127) ctx.fillRect((x + .5) * pitch - size / 2, (y + .5) * pitch - size / 2, size, size);
      else { ctx.beginPath(); ctx.arc((x + .5) * pitch, (y + .5) * pitch, size / 2, 0, 7); ctx.fill(); }
    }
  };
}

export function createPress(canvas, { pitch = 6, paint, fps = 24, resized = () => {} }) {
  const gl = pressOf(canvas);
  const run = gl || handPress(canvas);
  const gap = 1000 / (gl ? fps : 6);
  const field = { cols: 0, rows: 0, pitch };
  let device = pitch;
  let playing = false;
  let seen = false;
  let frame = 0;
  let last = 0;

  const put = (list, x, y, ink, code) => {
    if (x < 0 || y < 0 || x >= field.cols || y >= field.rows) return;
    const k = (y * field.cols + x) * 4;
    list[k] = ink[0]; list[k + 1] = ink[1]; list[k + 2] = ink[2]; list[k + 3] = code;
  };
  field.dot = (x, y, ink, size = .86) => put(field.marks, x, y, ink, Math.max(0, Math.min(127, Math.round(size * 127))));
  field.square = (x, y, ink, size = .86) => put(field.marks, x, y, ink, size <= 0 ? 0 : 128 + Math.min(127, Math.round(size * 127)));
  field.ground = (x, y, ink) => put(field.grounds, x, y, ink, 255);

  function draw(now = performance.now()) {
    if (!field.cols) return;
    field.marks.fill(0);
    field.grounds.fill(0);
    paint(field, now / 1000);
    run(field, device);
  }
  function fit() {
    const box = canvas.getBoundingClientRect();
    if (!box.width || !box.height) return;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    device = Math.max(2, Math.round(field.pitch * ratio));         // whole device pixels: every square is crisp
    const width = Math.round(canvas.clientWidth * ratio);
    const height = Math.round(canvas.clientHeight * ratio);
    if (canvas.width === width && canvas.height === height && field.marks) return;
    canvas.width = width;
    canvas.height = height;
    field.cols = Math.ceil(width / device);
    field.rows = Math.ceil(height / device);
    field.cell = device / ratio;                                   // what a cell measures on the page
    field.marks = new Uint8Array(field.cols * field.rows * 4);
    field.grounds = new Uint8Array(field.cols * field.rows * 4);
    resized(field);
    draw();
  }
  function tick(now) {
    frame = 0;
    if (!playing || !seen || document.hidden) return;
    if (now - last >= gap - 2) { last = now; draw(now); }
    frame = requestAnimationFrame(tick);
  }
  const wake = () => { if (!frame && playing && seen && !document.hidden) frame = requestAnimationFrame(tick); };
  const sizes = new ResizeObserver(fit);
  sizes.observe(canvas);
  const sight = new IntersectionObserver(([e]) => { seen = e.isIntersecting; wake(); }, { rootMargin: '80px' });
  sight.observe(canvas);
  document.addEventListener('visibilitychange', wake);

  return {
    field,
    redraw: () => draw(),
    play() { playing = true; wake(); },
    still() { playing = false; draw(); },
    end() { playing = false; cancelAnimationFrame(frame); sizes.disconnect(); sight.disconnect(); document.removeEventListener('visibilitychange', wake); },
  };
}

// ---------- what the pictures are made with ----------

export const ink = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
export const clamp = (v, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
export const smooth = (v, from = 0, to = 1) => { const t = clamp((v - from) / (to - from)); return t * t * (3 - 2 * t); };
export const mix = (a, b, t) => a + (b - a) * t;

// The order cells of two inks are mixed in: an 8 by 8 Bayer matrix, 0 to 1.
const BAYER = (() => {
  let m = [[0]];
  for (let n = 1; n < 8; n *= 2) m = Array.from({ length: n * 2 }, (_, y) => Array.from({ length: n * 2 }, (_, x) => 4 * m[y % n][x % n] + [[0, 2], [3, 1]][y < n ? 0 : 1][x < n ? 0 : 1]));
  return Float32Array.from(m.flat(), (v) => (v + .5) / 64);
})();
export const order = (x, y) => BAYER[(y & 7) * 8 + (x & 7)];
export function hash(x, y, z = 0) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(z | 0, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
export function noise(x, y, z = 0) {
  const X = Math.floor(x); const Y = Math.floor(y); const Z = Math.floor(z);
  const s = (v) => v * v * (3 - 2 * v);
  const u = s(x - X); const v = s(y - Y); const w = s(z - Z);
  const side = (k) => mix(mix(hash(X, Y, k), hash(X + 1, Y, k), u), mix(hash(X, Y + 1, k), hash(X + 1, Y + 1, k), u), v);
  return mix(side(Z), side(Z + 1), w);
}
// One of `list`, by a place along it from 0 to 1, with the two nearest mixed cell by cell.
export function tone(list, at, x, y) {
  const place = clamp(at) * (list.length - 1);
  const i = Math.min(list.length - 1, Math.floor(place));
  return place - i > order(x, y) && i < list.length - 1 ? list[i + 1] : list[i];
}
