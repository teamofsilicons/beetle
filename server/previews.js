// Small pictures and first words for a file's card, from as little of the file as possible.
//
// Briefcase makes a preview image of every file (GET /api/v1/entries/{id}/preview). Until it has a
// renderer for a format it answers with a placeholder, a dark card with the file's name and size on
// it (silicon-briefcase, src/domain/preview.rs: "used before a format-specific renderer is
// available"). A chat card already says those, so a placeholder counts as no preview and Beetle goes
// on drawing its own. What Briefcase really draws is used as soon as it does: one file of each
// kind is looked at now and then (`probe`), and from then on cards of that kind carry its picture.
import zlib from 'node:zlib';
import * as briefcase from './briefcase.js';
import { HttpError } from './util.js';

const MAX = 3 * 1048576;                   // a preview bigger than this is no preview
const AGAIN = 3600000;                     // how long a "placeholder" is believed
const RASTER = /^image\/(png|jpeg|webp|avif|gif)$/;

// The placeholder's own drawing, whatever name and size are written on it.
export function isPlaceholder(type, bytes) {
  if (!/^image\/svg\+xml/i.test(type)) return false;
  const head = bytes.toString('utf8', 0, 4000);
  return /viewBox="0 0 640 360"/.test(head) && /fill="url\(#bg\)"/.test(head) && /class="kind"/.test(head);
}

// Briefcase's own picture of a file: { type, bytes }, or null when it has none worth showing.
export async function made(session, entry) {
  if (entry.open || entry.type === 'folder') return null;
  const res = await briefcase.preview(session, entry);
  const type = String(res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  if (!RASTER.test(type) && type !== 'image/svg+xml') { res.body?.cancel().catch(() => {}); return null; }
  const bytes = await firstBytes(res, MAX + 1);
  if (bytes.length > MAX || !bytes.length || isPlaceholder(type, bytes)) return null;
  return { type, bytes };
}

const known = new Map();                   // kind of file -> { real, at }
export const drawn = (kind) => !!known.get(kind)?.real;
// Looks at Briefcase's picture of one file of this kind, now and then, without keeping anyone waiting.
export function probe(session, entry, kind) {
  const k = known.get(kind);
  if (entry.open || entry.type === 'folder' || (k && Date.now() - k.at < AGAIN)) return;
  known.set(kind, { real: !!k?.real, at: Date.now() });
  made(session, entry).then((p) => known.set(kind, { real: !!p, at: Date.now() })).catch(() => {});
}
export const learned = (kind, real) => known.set(kind, { real, at: Date.now() });

// ---------- kept in memory ----------
// The same small picture is asked for by every page, phone and widget a carbon has open.
const ROOM = 16 * 1048576;
const kept = new Map();                    // key -> { type, bytes }, the least recently used first
let held = 0;
export function had(key) {
  const hit = kept.get(key);
  if (hit) { kept.delete(key); kept.set(key, hit); }
  return hit || null;
}
export function keep(key, thing) {
  const size = thing.bytes.length;
  if (size > ROOM / 8) return thing;
  if (kept.has(key)) held -= kept.get(key).bytes.length;
  kept.delete(key);
  kept.set(key, thing);
  held += size;
  for (const [k, v] of kept) { if (held <= ROOM) break; kept.delete(k); held -= v.bytes.length; }
  return thing;
}

// The first `most` bytes of an answer, and no more is read.
export async function firstBytes(from, most) {
  const reader = from.body?.getReader();
  if (!reader) return Buffer.alloc(0);
  const parts = [];
  let got = 0;
  while (got < most) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(Buffer.from(value));
    got += value.length;
  }
  reader.cancel().catch(() => {});
  return Buffer.concat(parts).subarray(0, most);
}

// ---------- the start of an Office file ----------
// A Word document, a workbook and a slide deck are zip files: the list of what is inside is at the
// end, and only the part with the first words is read after it.
const TAIL = 66000;
const PART = 1048576;

async function inside(read, size) {
  const from = Math.max(0, size - TAIL);
  const tail = await read(from, size - 1);
  const end = tail.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]));
  if (end < 0 || end + 22 > tail.length) return null;
  const length = tail.readUInt32LE(end + 12);
  const at = tail.readUInt32LE(end + 16);
  if (length > 4 * PART || at + length > size) return null;
  const list = at >= from ? tail.subarray(at - from, at - from + length) : await read(at, at + length - 1);
  const files = new Map();
  for (let i = 0; i + 46 <= list.length && list.readUInt32LE(i) === 0x02014b50;) {
    const n = list.readUInt16LE(i + 28);
    const name = list.toString('utf8', i + 46, i + 46 + n);
    files.set(name, { method: list.readUInt16LE(i + 10), packed: list.readUInt32LE(i + 20), at: list.readUInt32LE(i + 42) });
    i += 46 + n + list.readUInt16LE(i + 30) + list.readUInt16LE(i + 32);
  }
  return files;
}
// The first `most` bytes of one part, unpacked.
async function part(read, size, file, most = PART / 4) {
  if (!file) return '';
  const buf = await read(file.at, Math.min(size - 1, file.at + 30 + 1024 + Math.min(file.packed, PART / 4)));
  if (buf.length < 30 || buf.readUInt32LE(0) !== 0x04034b50) return '';
  const from = 30 + buf.readUInt16LE(26) + buf.readUInt16LE(28);
  const data = buf.subarray(from, from + file.packed);
  if (file.method === 0) return data.toString('utf8', 0, most);
  if (file.method !== 8) return '';
  // Cut short on purpose: what can be unpacked of it is enough.
  try { return zlib.inflateRawSync(data, { finishFlush: zlib.constants.Z_SYNC_FLUSH, maxOutputLength: 8 * PART }).toString('utf8', 0, most); } catch { return ''; }
}
const plain = (s) => s.replace(/<[^>]*>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, '’').replace(/&#(\d+);/g, (m, n) => { try { return String.fromCodePoint(Number(n)); } catch { return ''; } }).replace(/&amp;/g, '&').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
const textOf = (xml, tag) => plain([...xml.matchAll(new RegExp(`<${tag}(?:\\s[^<>]*)?>([^<]*)</${tag}>`, 'g'))].map((m) => m[1]).join(''));

const LINES = 12;
// { kind: 'text' | 'table', lines, rows?, cut }, or null when there are no words at its start.
export async function officePeek(kind, size, read) {
  if (!size || size < 100) return null;
  const files = await inside(read, size);
  if (!files) return null;
  if (kind === 'docx') {
    const xml = await part(read, size, files.get('word/document.xml'));
    const lines = xml.split('</w:p>').map((p) => `${/<w:pStyle w:val="(Heading|Title)/i.test(p) ? '# ' : ''}${textOf(p, 'w:t')}`).filter((l) => l.replace(/^# /, '')).slice(0, LINES + 1);
    return lines.length ? { kind: 'text', lines: lines.slice(0, LINES).map((l) => l.slice(0, 160)), cut: lines.length > LINES } : null;
  }
  if (kind === 'pptx') {
    const xml = await part(read, size, files.get('ppt/slides/slide1.xml'));
    const lines = xml.split('</a:p>').map((p) => textOf(p, 'a:t')).filter(Boolean);
    return lines.length ? { kind: 'text', lines: lines.slice(0, LINES).map((l, i) => `${i ? '' : '# '}${l.slice(0, 160)}`), cut: true } : null;
  }
  if (kind === 'sheet') {
    const first = [...files.keys()].filter((n) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n)).sort((a, b) => Number(/\d+/.exec(a)[0]) - Number(/\d+/.exec(b)[0]))[0];
    if (!first) return null;
    const [xml, shared] = await Promise.all([part(read, size, files.get(first)), part(read, size, files.get('xl/sharedStrings.xml'), PART / 2)]);
    const words = shared.split('</si>').map((s) => textOf(s, 't'));
    const rows = [];
    for (const row of xml.split('</row>').slice(0, 40)) {
      const cells = [];
      for (const m of row.slice(0, 8000).matchAll(/<c\s([^<>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const col = (/r="([A-Z]+)\d+"/.exec(m[1]) || [])[1] || '';
        const n = [...col].reduce((sum, ch) => sum * 26 + ch.charCodeAt(0) - 64, 0) - 1;
        if (n < 0 || n > 5) continue;
        const v = (/<v>([^<]*)<\/v>/.exec(m[2] || '') || [])[1];
        const type = (/t="(\w+)"/.exec(m[1]) || [])[1];
        cells[n] = (type === 's' ? words[Number(v)] || '' : type === 'inlineStr' ? textOf(m[2] || '', 't') : plain(v || '')).slice(0, 60);
      }
      if (cells.some(Boolean)) rows.push(Array.from(cells, (c) => c || ''));
      if (rows.length === 8) break;
    }
    return rows.length ? { kind: 'table', lines: rows.map((r) => r.join('  ')), rows, cut: true } : null;
  }
  return null;
}
// Which kinds officePeek() reads: the zipped formats only.
export const officeKind = (k) => (k.kind === 'docx' || k.kind === 'pptx' || (k.kind === 'sheet' && /^xls[xm]$/.test(k.ext)) ? k.kind : '');

// A reader of parts of one Briefcase file, for officePeek().
export const partsOf = (session, entry) => async (from, to) => {
  const res = await briefcase.bytes(session, entry, { range: `bytes=${from}-${to}` });
  if (res.status !== 206 && from > 0) { res.body?.cancel().catch(() => {}); throw new HttpError(404, 'no_preview', 'Nothing small to show for that.'); }
  return firstBytes(res, to - from + 1);
};
