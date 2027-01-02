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
// Colours are compared as they look: one that is half clear counts half.
const seen = (c) => { const a = c[3] / 255; return [c[0] * a, c[1] * a, c[2] * a, c[3] * 1.4]; };
const gap = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2 + (a[3] - b[3]) ** 2;

export function small(rgba, width, height) {
  const counts = new Map();
  for (let i = 0; i < rgba.length; i += 4) { const k = rgba[i + 3] ? rgba.readUInt32BE(i) : 0; counts.set(k, (counts.get(k) || 0) + 1); }
  const colours = [...counts].sort((a, b) => b[1] - a[1]).map(([k, count]) => { const c = [k >>> 24, (k >>> 16) & 255, (k >>> 8) & 255, k & 255]; return { k, c, s: seen(c), count }; });
  const picked = colours.slice(0, 48);
  if (colours.length <= 256) picked.push(...colours.slice(48));
  else {
    // Always the one that is furthest from all picked so far, weighed by how much of it there is.
    const far = colours.slice(48).map((x) => ({ x, d: Math.min(...picked.map((p) => gap(p.s, x.s))) }));
    while (picked.length < 256) {
      const best = far.reduce((a, b) => (b.d * Math.sqrt(b.x.count) > a.d * Math.sqrt(a.x.count) ? b : a));
      picked.push(best.x); best.d = 0;
      for (const f of far) if (f.d) f.d = Math.min(f.d, gap(best.x.s, f.x.s));
    }
  }
  const index = new Map(colours.map((x) => { let [at, d] = [0, Infinity]; for (let i = 0; i < picked.length && d; i++) { const e = gap(picked[i].s, x.s); if (e < d) [at, d] = [i, e]; } return [x.k, at]; }));
  const rows = Buffer.alloc((width + 1) * height);
  for (let y = 0, i = 0; y < height; y++) for (let x = 0; x < width; x++, i += 4) rows[y * (width + 1) + x + 1] = index.get(rgba[i + 3] ? rgba.readUInt32BE(i) : 0);
  const head = Buffer.alloc(13); head.writeUInt32BE(width); head.writeUInt32BE(height, 4); head[8] = 8; head[9] = 3;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('PLTE', Buffer.from(picked.flatMap((p) => p.c.slice(0, 3)))),
    chunk('tRNS', Buffer.from(picked.map((p) => p.c[3]))), chunk('IDAT', zlib.deflateSync(rows, { level: 9, memLevel: 9 })), chunk('IEND', Buffer.alloc(0))]);
}
