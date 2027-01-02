// Every line a silicon's runner logged, kept on this host so its custodian can read all of it:
// what the supervisor holds in memory is only the last few hundred lines since Beetle started.
//
//   data/logs/<handle>/000001.jsonl, 000002.jsonl, …   one line a log line: { at, level, line }
//
// The newest file is written to; at 4 MB the next one is begun, and only the newest 32 are kept
// (so 128 MB a silicon at most). A file's number never changes, so a place in the logs
// ("<file>:<byte>") stays good while that file is kept.
//
// Lines from before Beetle kept logs (deploy/import-logs.js reads them from systemd's journal) are in
// files of their own, before 000001: p999999.jsonl is file -1, p999998.jsonl file -2, and so on
// back. They are read like any other file and never written to here; they count among the 32.
//
// Reading is a page at a time, from the newest line back: never the whole thing at once.
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import { FULL_HANDLE } from './records.js';
import { HttpError, bad } from './util.js';

const dir = path.join(config.dataDir, 'logs');
const FILE = /^(p?)(\d{6})\.jsonl$/;
export let MAX_FILE = 4 << 20;
export let KEEP = 32;
const BEFORE = 1000000;                   // "p" files count back from here: p999999 is file -1
const MAX_LINE = 16000;                   // characters of one line kept; a longer one says how much was cut
const CHUNK = 256 << 10;                  // bytes read at a time, going back
const SCAN = 8 << 20;                     // bytes one request reads at most: a filter that matches little answers what it found, and where to go on from
const PAGE = 300;
const MAX_PAGE = 1000;

const books = new Map();                  // handle -> { fd, seq, size }
const folderOf = (handle) => path.join(dir, handle);
export const nameOf = (seq) => (seq < 0 ? `p${String(BEFORE + seq).padStart(6, '0')}.jsonl` : `${String(seq).padStart(6, '0')}.jsonl`);
const fileOf = (handle, seq) => path.join(folderOf(handle), nameOf(seq));
// The numbers of the files kept for a silicon, oldest first (below zero: lines from before Beetle kept logs).
function seqsOf(handle) {
  let names = [];
  try { names = fs.readdirSync(folderOf(handle)); } catch { return []; }
  return names.map((n) => FILE.exec(n)).filter(Boolean).map((m) => (m[1] ? Number(m[2]) - BEFORE : Number(m[2]))).sort((a, b) => a - b);
}
const sizeOf = (handle, seq) => { try { return fs.statSync(fileOf(handle, seq)).size; } catch { return 0; } };

function bookOf(handle) {
  let b = books.get(handle);
  if (b) return b;
  fs.mkdirSync(folderOf(handle), { recursive: true, mode: 0o700 });
  const seq = Math.max(1, seqsOf(handle).pop() || 1);       // never a file of earlier lines
  const fd = fs.openSync(fileOf(handle, seq), 'a', 0o600);
  b = { fd, seq, size: fs.fstatSync(fd).size };
  books.set(handle, b);
  return b;
}

function turn(handle, b) {
  fs.closeSync(b.fd);
  b.seq += 1;
  b.fd = fs.openSync(fileOf(handle, b.seq), 'a', 0o600);
  b.size = 0;
  const seqs = seqsOf(handle);            // the newest KEEP stay, earlier lines' files among them
  for (const seq of seqs.slice(0, Math.max(0, seqs.length - KEEP))) fs.rmSync(fileOf(handle, seq), { force: true });
}

// When the first line kept was logged (an ISO time), or null when nothing is kept: where the logs begin.
export function begins(handle) {
  if (!FULL_HANDLE.test(String(handle))) return null;
  for (const seq of seqsOf(handle)) {
    let fd;
    try { fd = fs.openSync(fileOf(handle, seq), 'r'); } catch { continue; }
    try {
      // The first whole line of the file that is a log line; a line is 16,000 characters at most.
      const buf = Buffer.alloc(128 << 10);
      const text = buf.toString('utf8', 0, fs.readSync(fd, buf, 0, buf.length, 0));
      for (const l of text.split('\n').slice(0, -1)) {
        try { const e = JSON.parse(l); if (e && typeof e === 'object' && !Number.isNaN(Date.parse(e.at))) return e.at; } catch { /* a torn line */ }
      }
    } catch { /* unreadable: the next file */ } finally { fs.closeSync(fd); }
  }
  return null;
}

// What is kept of one line: all of it, or its first 16,000 characters and how many more it had.
export function cut(line) {
  const s = String(line ?? '');
  return s.length > MAX_LINE ? `${s.slice(0, MAX_LINE)} … (${(s.length - MAX_LINE).toLocaleString('en-US')} more characters not kept)` : s;
}

// Keeps one line: { at, level, line }. Answers its place ("<file>:<byte>", the same a page gives each
// item as `p`), or null when it could not be kept: a log that can't be written never stops a silicon.
let complained = 0;
export function append(handle, entry) {
  if (!FULL_HANDLE.test(String(handle))) return null;
  try {
    const b = bookOf(handle);
    const text = `${JSON.stringify({ at: entry.at, level: String(entry.level || 'out'), line: cut(entry.line) })}\n`;
    const bytes = Buffer.byteLength(text);
    if (b.size > 0 && b.size + bytes > MAX_FILE) turn(handle, b);
    const p = `${b.seq}:${b.size}`;
    fs.writeSync(b.fd, text);
    b.size += bytes;
    return p;
  } catch (e) {
    const b = books.get(handle);
    if (b) { try { fs.closeSync(b.fd); } catch { /* closed already */ } books.delete(handle); }
    if (Date.now() - complained > 60000) { complained = Date.now(); console.error(`[beetle] si:${handle}: its log could not be written (${e.code || e.message}).`); }
    return null;
  }
}

const matcher = (q) => {
  const words = String(q || '').trim().toLowerCase().slice(0, 200);
  return words ? (e) => String(e.line).toLowerCase().includes(words) || String(e.level).toLowerCase() === words : null;
};
function placeOf(before) {
  if (before == null || before === '') return null;
  const m = /^(-?\d{1,9}):(\d{1,12})$/.exec(String(before));
  if (!m) throw bad('That place in the logs can’t be found.');
  return { seq: Number(m[1]), offset: Number(m[2]) };
}

// A page of a silicon's log, oldest line first: { items: [{ at, level, line, p }], older }. The
// newest lines, or with `before` (the `older` of the page after it, or an item's `p`) the lines
// before that place. `q` keeps only lines that have those words (any case) or are of that level.
// `older` is null when there is nothing before these. A page may hold fewer than `limit` lines and
// still have an `older` (a filter that matches little is read on from there). Every page also says
// `begins`: when the very first line kept was logged, so a reader can say where the logs begin.
export const page = (handle, opts) => ({ ...pageOf(handle, opts), begins: begins(handle) });
function pageOf(handle, { before = '', limit = PAGE, q = '' } = {}) {
  if (!FULL_HANDLE.test(String(handle))) throw new HttpError(404, 'not_found', 'No such silicon.');
  const want = Math.max(1, Math.min(MAX_PAGE, Math.floor(Number(limit)) || PAGE));
  const match = matcher(q);
  const seqs = seqsOf(handle);
  const from = placeOf(before);
  const items = [];
  let scanned = 0;
  // Files from the place asked for (or the newest) back to the oldest kept.
  let at = from ? seqs.filter((s) => s <= from.seq).length - 1 : seqs.length - 1;
  let end = at >= 0 ? (from && seqs[at] === from.seq ? Math.min(from.offset, sizeOf(handle, from.seq)) : sizeOf(handle, seqs[at])) : 0;
  const olderFrom = (i, offset) => {
    while (i >= 0 && offset <= 0) { i -= 1; offset = i >= 0 ? sizeOf(handle, seqs[i]) : 0; }
    return i >= 0 ? `${seqs[i]}:${offset}` : null;
  };
  while (at >= 0) {
    const seq = seqs[at];
    let fd;
    try { fd = fs.openSync(fileOf(handle, seq), 'r'); } catch { at -= 1; end = at >= 0 ? sizeOf(handle, seqs[at]) : 0; continue; }
    try {
      let carry = Buffer.alloc(0);                       // the start of a line whose beginning is further back
      while (end > 0) {
        const start = Math.max(0, end - CHUNK);
        const chunk = Buffer.alloc(end - start);
        fs.readSync(fd, chunk, 0, chunk.length, start);
        scanned += chunk.length;
        const data = carry.length ? Buffer.concat([chunk, carry]) : chunk;
        // Whole lines begin after the first line break, unless this reaches the file's start.
        const first = start === 0 ? 0 : data.indexOf(10) + 1;
        if (start > 0 && first === 0) { carry = data; end = start; continue; }      // no line break in it yet
        let stop = data.length;
        while (stop > first) {
          // (A negative place to search from would count from the buffer's end.)
          let begin = stop >= 2 ? data.lastIndexOf(10, stop - 2) + 1 : 0;
          if (begin < first) begin = first;
          const text = data.toString('utf8', begin, stop).trim();
          stop = begin;
          if (!text) continue;
          let e = null;
          try { e = JSON.parse(text); } catch { continue; }      // a torn line
          if (!e || typeof e !== 'object' || (match && !match(e))) continue;
          items.push({ at: e.at, level: String(e.level || 'out'), line: String(e.line ?? ''), p: `${seq}:${start + begin}` });
          if (items.length >= want) return { items: items.reverse(), older: olderFrom(at, start + begin) };
        }
        carry = data.subarray(0, first);
        end = start;
        if (scanned >= SCAN && end > 0) return { items: items.reverse(), older: olderFrom(at, start + first) };
      }
    } finally {
      fs.closeSync(fd);
    }
    at -= 1;
    end = at >= 0 ? sizeOf(handle, seqs[at]) : 0;
    if (scanned >= SCAN && at >= 0) return { items: items.reverse(), older: olderFrom(at, end) };
  }
  return { items: items.reverse(), older: null };
}

// How much is kept for a silicon: { bytes, files }.
export function kept(handle) {
  const seqs = FULL_HANDLE.test(String(handle)) ? seqsOf(handle) : [];
  return { bytes: seqs.reduce((n, s) => n + sizeOf(handle, s), 0), files: seqs.length };
}

const stamp = (at) => String(at || '').replace('T', ' ').replace(/\.\d+Z$/, 'Z');
// One kept line as a line of plain text: "2026-12-11 10:08:46Z [error] what it said".
export const textOf = (e) => `${stamp(e.at)} [${e.level || 'out'}] ${String(e.line ?? '').replace(/\r?\n/g, '\n    ')}\n`;

// The whole log as plain text, oldest line first, written to `out` a file at a time and no faster
// than `out` takes it. Resolves when it is all written (or `out` went away).
export async function writeAll(handle, out) {
  if (!FULL_HANDLE.test(String(handle))) return;
  for (const seq of seqsOf(handle)) {
    let rest = '';
    let stream;
    try { stream = fs.createReadStream(fileOf(handle, seq), { encoding: 'utf8', highWaterMark: CHUNK }); } catch { continue; }
    try {
      for await (const piece of stream) {
        if (out.destroyed) return;
        const lines = (rest + piece).split('\n');
        rest = lines.pop();
        let text = '';
        for (const l of lines) {
          if (!l) continue;
          try { text += textOf(JSON.parse(l)); } catch { /* a torn line */ }
        }
        if (text && !out.write(text)) await new Promise((done) => { out.once('drain', done); out.once('close', done); });
      }
    } catch { /* a file that went (turned out) while it was read: the next one */ }
  }
}

// A silicon removed from this host: its log goes to the trash beside its folder, so one made again
// with its handle begins a log of its own.
export function forget(handle) {
  const b = books.get(handle);
  if (b) { try { fs.closeSync(b.fd); } catch { /* closed already */ } books.delete(handle); }
  if (!FULL_HANDLE.test(String(handle)) || !fs.existsSync(folderOf(handle))) return;
  try {
    const trash = path.join(config.dataDir, 'trash');
    fs.mkdirSync(trash, { recursive: true, mode: 0o700 });
    fs.renameSync(folderOf(handle), path.join(trash, `${handle}-${Date.now()}-logs`));
  } catch (e) {
    console.error(`[beetle] si:${handle}: its log stays where it was (${e.code || e.message}).`);
  }
}

// Tests: smaller files and fewer of them, so a test need not write 128 MB to see the oldest go.
export function limitsForTests({ file = MAX_FILE, keep = KEEP } = {}) { MAX_FILE = file; KEEP = keep; }

// ---------- routes ----------
// Only who looks after a silicon reads its logs: `owned(session, handle)` throws for anyone else.

export function register(on, owned) {
  // ?before=<older>&limit=<n>&q=<words>: see page(). Live lines come on the silicon's events
  // (`log { entry: { at, level, line, p } }`).
  on('GET', '/api/silicons/:h/logs', ({ params, session, query }) => {
    const spec = owned(session, params.h);
    return page(spec.handle, { before: typeof query.before === 'string' ? query.before : '', limit: query.limit, q: typeof query.q === 'string' ? query.q : '' });
  });
  // All of it, as a text file.
  on('GET', '/api/silicons/:h/logs/download', async ({ params, session, res }) => {
    const spec = owned(session, params.h);
    res.writeHead(200, {
      'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
      'Content-Disposition': `attachment; filename="${spec.handle}-logs-${new Date().toISOString().slice(0, 10)}.txt"`,
    });
    res.on('error', () => {});
    await writeAll(spec.handle, res);
    res.end();
  }, { raw: true });
}
