// A QR code for a short text (an invitation's link), as an SVG: drawn here, so the link goes to nobody to be drawn.
// Bytes, error correction M, versions 1 to 12 (up to 287 bytes). ISO/IEC 18004.
const PER_BLOCK = [0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22];      // error correction bytes for each block, by version
const BLOCKS = [0, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8];

// The bytes there is room for, error correction included.
const roomOf = (v) => {
  let n = (16 * v + 128) * v + 64;
  if (v >= 2) { const at = Math.floor(v / 7) + 2; n -= (25 * at - 10) * at - 55; if (v >= 7) n -= 36; }
  return n >> 3;
};
const dataOf = (v) => roomOf(v) - PER_BLOCK[v] * BLOCKS[v];

// Arithmetic in GF(2^8), and the remainder that is the error correction of one block.
const times = (a, b) => { let z = 0; for (let i = 7; i >= 0; i--) { z = (z << 1) ^ ((z >>> 7) * 0x11d); z ^= ((b >>> i) & 1) * a; } return z; };
function divisor(n) {
  const out = new Array(n - 1).fill(0).concat(1);
  let root = 1;
  for (let i = 0; i < n; i++) { for (let j = 0; j < n; j++) { out[j] = times(out[j], root); if (j + 1 < n) out[j] ^= out[j + 1]; } root = times(root, 2); }
  return out;
}
function remainder(data, by) {
  const out = by.map(() => 0);
  for (const b of data) { const f = b ^ out.shift(); out.push(0); by.forEach((c, i) => { out[i] ^= times(c, f); }); }
  return out;
}

function bytesOf(text, v) {
  const input = [...new TextEncoder().encode(text)];
  const bits = [];
  const put = (value, n) => { for (let i = n - 1; i >= 0; i--) bits.push((value >>> i) & 1); };
  put(4, 4);
  put(input.length, v < 10 ? 8 : 16);
  for (const b of input) put(b, 8);
  const room = dataOf(v) * 8;
  put(0, Math.min(4, room - bits.length));
  put(0, (8 - (bits.length % 8)) % 8);
  for (let pad = 0xec; bits.length < room; pad ^= 0xec ^ 0x11) put(pad, 8);
  const data = [];
  for (let i = 0; i < bits.length; i += 8) data.push(bits.slice(i, i + 8).reduce((a, b) => (a << 1) | b, 0));
  // In blocks, each with its own correction, then woven into each other.
  const n = BLOCKS[v];
  const all = roomOf(v);
  const shorter = n - (all % n);
  const size = Math.floor(all / n);
  const by = divisor(PER_BLOCK[v]);
  const blocks = [];
  for (let i = 0, k = 0; i < n; i++) {
    const part = data.slice(k, k + size - PER_BLOCK[v] + (i < shorter ? 0 : 1));
    k += part.length;
    const fix = remainder(part, by);
    if (i < shorter) part.push(null);
    blocks.push(part.concat(fix));
  }
  const out = [];
  for (let i = 0; i < blocks[0].length; i++) for (const b of blocks) if (b[i] !== null) out.push(b[i]);
  return out;
}

const MASKS = [(x, y) => (x + y) % 2, (x, y) => y % 2, (x) => x % 3, (x, y) => (x + y) % 3, (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2, (x, y) => ((x * y) % 2) + ((x * y) % 3), (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2, (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2];

// The squares, true for dark, as rows.
export function qr(text) {
  const need = new TextEncoder().encode(text).length;
  let v = 1;
  while (v <= 12 && dataOf(v) * 8 < 4 + (v < 10 ? 8 : 16) + need * 8) v++;
  if (v > 12) throw new Error('Too long for a QR code.');
  const size = v * 4 + 17;
  const on = Array.from({ length: size }, () => new Array(size).fill(false));
  const fixed = on.map((r) => r.slice());
  const set = (x, y, dark) => { on[y][x] = !!dark; fixed[y][x] = true; };
  for (let i = 0; i < size; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) {
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) { const far = Math.max(Math.abs(dx), Math.abs(dy)); const [x, y] = [cx + dx, cy + dy]; if (x >= 0 && x < size && y >= 0 && y < size) set(x, y, far !== 2 && far !== 4); }
  }
  const marks = [];
  if (v > 1) { const n = Math.floor(v / 7) + 2; const step = Math.floor((v * 8 + n * 3 + 5) / (n * 4 - 4)) * 2; for (let at = size - 7; marks.length < n - 1; at -= step) marks.unshift(at); marks.unshift(6); }
  const last = marks.length - 1;
  marks.forEach((cx, i) => marks.forEach((cy, j) => {
    if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) return;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
  }));
  const format = (mask) => {
    const data = mask;                                       // M is 00
    let rem = data;
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    const bits = ((data << 10) | rem) ^ 0x5412;
    const bit = (i) => (bits >>> i) & 1;
    for (let i = 0; i <= 5; i++) set(8, i, bit(i));
    set(8, 7, bit(6)); set(8, 8, bit(7)); set(7, 8, bit(8));
    for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
    for (let i = 0; i < 8; i++) set(size - 1 - i, 8, bit(i));
    for (let i = 8; i < 15; i++) set(8, size - 15 + i, bit(i));
    set(8, size - 8, 1);
  };
  format(0);
  if (v >= 7) {
    let rem = v;
    for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
    const bits = (v << 12) | rem;
    for (let i = 0; i < 18; i++) { const a = size - 11 + (i % 3); const b = Math.floor(i / 3); set(a, b, (bits >>> i) & 1); set(b, a, (bits >>> i) & 1); }
  }
  const bytes = bytesOf(text, v);
  let k = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let i = 0; i < size; i++) for (let j = 0; j < 2; j++) {
      const x = right - j;
      const y = ((right + 1) & 2) === 0 ? size - 1 - i : i;
      if (!fixed[y][x] && k < bytes.length * 8) { on[y][x] = !!((bytes[k >>> 3] >>> (7 - (k & 7))) & 1); k++; }
    }
  }
  const flip = (mask) => { for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (!fixed[y][x] && MASKS[mask](x, y) === 0) on[y][x] = !on[y][x]; };
  let best = 0;
  let least = Infinity;
  for (let m = 0; m < 8; m++) { flip(m); format(m); const n = bad(on, size); if (n < least) { least = n; best = m; } flip(m); }
  flip(best);
  format(best);
  return on;
}
// How hard it would be to read: long runs, blocks of one colour, what looks like a corner, and too much of one colour.
function bad(on, size) {
  let sum = 0;
  let dark = 0;
  const lines = [...on, ...on.map((_, x) => on.map((r) => r[x]))];
  for (const line of lines) {
    for (let i = 0, n = 1; i < size; i += n) { for (n = 1; i + n < size && line[i + n] === line[i]; n++); if (n >= 5) sum += n - 2; }
    const s = line.map((x) => (x ? 1 : 0)).join('');
    for (const corner of ['10111010000', '00001011101']) for (let i = s.indexOf(corner); i >= 0; i = s.indexOf(corner, i + 1)) sum += 40;
  }
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) { if (on[y][x]) dark++; if (x && y && on[y][x] === on[y - 1][x] && on[y][x] === on[y][x - 1] && on[y][x] === on[y - 1][x - 1]) sum += 3; }
  return sum + Math.floor(Math.abs((dark * 20) / (size * size) - 10)) * 10;
}

// It as an SVG, with the quiet edge a reader needs. `label` is what a screen reader says in its place.
export function qrCode(text, label) {
  const on = qr(text);
  const n = on.length + 8;
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', `0 0 ${n} ${n}`);
  svg.setAttribute('class', 'qr');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', label);
  svg.setAttribute('shape-rendering', 'crispEdges');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', on.flatMap((r, y) => r.map((dark, x) => (dark ? `M${x + 4} ${y + 4}h1v1h-1z` : ''))).join(''));
  svg.append(path);
  return svg;
}
