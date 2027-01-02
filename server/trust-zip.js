// A zip file, written a piece at a time so that a long log never has to fit in memory: what somebody gets as the copy of
// their data. Beetle has no dependencies, and Node makes no zips.
import fs from 'node:fs';
import { once } from 'node:events';
import { Writable } from 'node:stream';
import zlib from 'node:zlib';

const TABLE = Uint32Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
function crc(data, was) { let c = ~was >>> 0; for (const b of data) c = TABLE[(c ^ b) & 255] ^ (c >>> 8); return ~c >>> 0; }
const u16 = (n) => { const b = Buffer.alloc(2); b.writeUInt16LE(n); return b; };
const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n >>> 0); return b; };
// The day and time as a zip keeps them.
const stamp = (d) => [u16((d.getUTCHours() << 11) | (d.getUTCMinutes() << 5) | (d.getUTCSeconds() >> 1)), u16(((d.getUTCFullYear() - 1980) << 9) | ((d.getUTCMonth() + 1) << 5) | d.getUTCDate())];
const MOST = 0xfffffff0;                   // without the zip64 extras, which nothing here needs

// const z = open(file); await z.add('a.json', text); await z.add('log.txt', async (out) => out.write(…)); await z.end()
export function open(file, at = new Date()) {
  const out = fs.createWriteStream(file, { mode: 0o600 });
  const list = [];
  const when = Buffer.concat(stamp(at));
  let place = 0;
  let failed = null;
  out.on('error', (e) => { failed = e; });
  async function put(b) {
    if (failed) throw failed;
    place += b.length;
    if (place > MOST) throw new Error('The copy would be larger than a zip file can be.');
    if (!out.write(b)) await once(out, 'drain');
  }
  // `body`: text, bytes, or a function that is handed a stream to write it to.
  async function add(name, body) {
    const n = Buffer.from(name);
    const from = place;
    // Its size and sum come after it (bit 3), its name is UTF-8 (bit 11).
    const head = [u16(20), u16(0x0808), u16(8), when];
    await put(Buffer.concat([u32(0x04034b50), ...head, u32(0), u32(0), u32(0), u16(n.length), u16(0), n]));
    let sum = 0;
    let size = 0;
    let packed = 0;
    const pack = zlib.createDeflateRaw();
    const inward = new Writable({ decodeStrings: true, write(b, _, done) { sum = crc(b, sum); size += b.length; if (pack.write(b)) done(); else pack.once('drain', done); }, final(done) { pack.end(done); } });
    const writing = (async () => { for await (const b of pack) { packed += b.length; await put(b); } })();
    writing.catch(() => inward.destroy());
    if (typeof body === 'function') await body(inward); else inward.write(Buffer.from(body));
    inward.end();
    await writing;
    await put(Buffer.concat([u32(0x08074b50), u32(sum), u32(packed), u32(size)]));
    list.push(Buffer.concat([u32(0x02014b50), u16(20), ...head, u32(sum), u32(packed), u32(size), u16(n.length), u16(0), u16(0), u16(0), u16(0), u32(0), u32(from), n]));
  }
  async function end() {
    const begins = place;
    const index = Buffer.concat(list);
    await put(index);
    await put(Buffer.concat([u32(0x06054b50), u16(0), u16(0), u16(list.length), u16(list.length), u32(index.length), u32(begins), u16(0)]));
    out.end();
    if (!out.closed) await once(out, 'close');
    if (failed) throw failed;
    return place;
  }
  return { add, end, stop: () => out.destroy(), get size() { return place; } };
}
