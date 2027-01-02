// A PNG with at most 256 colours, each with its own transparency, so that soft edges stay soft: a third of the size. The
// colours that fill most of the picture are kept as they are, the others (the edges) are brought together.
import zlib from 'node:zlib';

const crcs = Array.from({ length: 256 }, (_, k) => { let c = k; for (let i = 0; i < 8; i++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcs[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function chunk(type, data) {
  const head = Buffer.alloc(8); head.writeUInt32BE(data.length); head.write(type, 4, 'latin1');
  const end = Buffer.alloc(4); end.writeUInt32BE(crc(Buffer.concat([head.subarray(4), data])));
  return Buffer.concat([head, data, end]);
}
// Colours are compared as they look: one that is half clear counts half. Four numbers each, one after the other.
const gap = (s, i, j) => (s[i] - s[j]) ** 2 + (s[i + 1] - s[j + 1]) ** 2 + (s[i + 2] - s[j + 2]) ** 2 + (s[i + 3] - s[j + 3]) ** 2;
const KEPT = 48;

export function small(rgba, width, height) {
  const counts = new Map();
  for (let i = 0; i < rgba.length; i += 4) { const k = rgba[i + 3] ? rgba.readUInt32BE(i) : 0; counts.set(k, (counts.get(k) || 0) + 1); }
  const byCount = [...counts].sort((a, b) => b[1] - a[1]);
  const n = byCount.length;
  const c = byCount.map(([k]) => [k >>> 24, (k >>> 16) & 255, (k >>> 8) & 255, k & 255]);
  const s = new Float32Array(n * 4);
  c.forEach(([r, g, b, a], i) => { s.set([r * a / 255, g * a / 255, b * a / 255, a * 1.4], i * 4); });
  // Which picked colour each is nearest to, and how far. Then always the one that is furthest from all picked so far is picked
  // as well, weighed by how much of it there is.
  const near = new Uint16Array(n); const far = new Float64Array(n).fill(Infinity); const weight = byCount.map(([, x]) => Math.sqrt(x));
  const picked = [];
  const pick = (one) => { picked.push(one); for (let i = 0; i < n; i++) { if (!far[i]) continue; const d = gap(s, i * 4, one * 4); if (d < far[i]) { far[i] = d; near[i] = picked.length - 1; } } };
  for (let i = 0; i < Math.min(n, n <= 256 ? n : KEPT); i++) pick(i);
  while (picked.length < Math.min(n, 256)) { let best = 0; for (let i = 1; i < n; i++) if (far[i] * weight[i] > far[best] * weight[best]) best = i; if (!far[best]) break; pick(best); }
  const index = new Map(byCount.map(([k], i) => [k, near[i]]));
  const rows = Buffer.alloc((width + 1) * height);
  for (let y = 0, i = 0; y < height; y++) for (let x = 0; x < width; x++, i += 4) rows[y * (width + 1) + x + 1] = index.get(rgba[i + 3] ? rgba.readUInt32BE(i) : 0);
  const head = Buffer.alloc(13); head.writeUInt32BE(width); head.writeUInt32BE(height, 4); head[8] = 8; head[9] = 3;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('PLTE', Buffer.from(picked.flatMap((i) => c[i].slice(0, 3)))),
    chunk('tRNS', Buffer.from(picked.map((i) => c[i][3]))), chunk('IDAT', zlib.deflateSync(rows, { level: 9, memLevel: 9 })), chunk('IEND', Buffer.alloc(0))]);
}
