// A new silicon's picture: the pixel creature of a seed (web/avatar.js, the one Silicon Accounts
// draws), painted here as a PNG so it can be the silicon's real photo. Its account is given the
// picture's address, so Silicon Accounts, DM, Ring and every other app show the creature Beetle
// showed while the silicon was being made. Beetle's own pages and app draw it from the seed.
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { COLOURS, SHAPES, coloursOf, siliconCells, isColourful, newSeed } from '../web/avatar.js';

export const SEED = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
// A seed nobody picked: random, and in colour.
export const pickSeed = () => newSeed(() => crypto.randomUUID());
export { isColourful, COLOURS, SHAPES, coloursOf };
// One with these colours, this shape, or both.
export const seedLike = ({ colours, shape } = {}) => {
  for (;;) {
    const seed = pickSeed();
    const is = coloursOf(seed);
    if ((!colours || is.colours === colours) && (!shape || is.shape === shape)) return seed;
  }
};

const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, 'latin1');
  const tail = Buffer.alloc(4);
  tail.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
  return Buffer.concat([head, data, tail]);
}
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

// The creature in the middle of a square of its own colour, washed out: what Beetle's pages draw
// behind it (.avatar.mark: 22% of its first colour on white, the creature at 74%).
export function creaturePng(seed, size = 512) {
  const { cells, x, y, size: span, colors } = siliconCells(seed);
  const wash = rgb(colors[0]).map((v) => Math.round(255 + (v - 255) * 0.22));
  const cell = Math.max(1, Math.floor((size * 0.74) / span));
  const edge = Math.floor((size - cell * span) / 2);
  const row = size * 3 + 1;                          // one filter byte, then the pixels
  const raw = Buffer.alloc(row * size);
  for (let py = 0; py < size; py += 1) {
    const at = py * row;
    raw[at] = 0;
    for (let px = 0; px < size; px += 1) raw.set(wash, at + 1 + px * 3);
  }
  for (const c of cells) {
    const [r, g, b] = rgb(c.color);
    const x0 = edge + Math.round((c.c - x) * cell);
    const y0 = edge + Math.round((c.r - y) * cell);
    for (let py = Math.max(0, y0); py < Math.min(size, y0 + cell); py += 1) {
      for (let px = Math.max(0, x0); px < Math.min(size, x0 + cell); px += 1) {
        const at = py * row + 1 + px * 3;
        raw[at] = r; raw[at + 1] = g; raw[at + 2] = b;
      }
    }
  }
  const head = Buffer.alloc(13);
  head.writeUInt32BE(size, 0);
  head.writeUInt32BE(size, 4);
  head.set([8, 2, 0, 0, 0], 8);                     // 8 bits a channel, RGB
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}
