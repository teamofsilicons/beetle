// What a terminal or a command printed, kept on disk and never in memory: the last 2 MB of it, in
// parts of 256 KB, the oldest part dropped as new ones come. Nothing is ever refused for being long.
//
// Every place in it is a count of bytes since the terminal was opened (`seq`): the bytes of the text
// as UTF-8. So what a computer sends again after a lost connection is known for what it is, and
// what a reader has not seen starts at one number, also after Beetle was started again.
import fs from 'node:fs';
import path from 'node:path';

const KEEP = 2 << 20;
const PART = 256 << 10;

// How many bytes at the end of `buf` are the start of a character that is cut off there.
function cut(buf) {
  for (let i = 1; i <= Math.min(4, buf.length); i++) {
    const b = buf[buf.length - i];
    if ((b & 0xc0) === 0x80) continue;                  // inside a character: look further back
    const need = b >= 0xf0 ? 4 : b >= 0xe0 ? 3 : b >= 0xc0 ? 2 : 1;
    return need > i ? i : 0;
  }
  return 0;
}

export class Scroll {
  constructor(dir, { keep = KEEP, part = PART } = {}) {
    this.dir = dir;
    this.keep = keep;
    this.part = part;
    let names = [];
    try { names = fs.readdirSync(dir); } catch { /* nothing printed yet */ }
    this.parts = names.map((n) => /^out-(\d+)$/.exec(n)).filter(Boolean)
      .map((m) => ({ start: Number(m[1]), size: fs.statSync(path.join(dir, m[0])).size }))
      .sort((a, b) => a.start - b.start);
    this.mend();
  }

  file(p) { return path.join(this.dir, `out-${p.start}`); }
  get start() { return this.parts[0]?.start ?? 0; }
  get end() { const p = this.parts.at(-1); return p ? p.start + p.size : 0; }

  // Beetle may have stopped in the middle of writing: a character cut off at the end goes, and is
  // sent again.
  mend() {
    const p = this.parts.at(-1);
    if (!p?.size) return;
    const n = Math.min(4, p.size);
    const tail = this.bytes(p, p.size - n, n);
    const odd = cut(tail);
    if (odd) { fs.truncateSync(this.file(p), p.size - odd); p.size -= odd; }
  }

  bytes(p, at, n) {
    const fd = fs.openSync(this.file(p), 'r');
    try {
      const buf = Buffer.alloc(n);
      return buf.subarray(0, fs.readSync(fd, buf, 0, n, at));
    } finally { fs.closeSync(fd); }
  }

  // The next text, which starts at `seq`. What is here already is left out; text that would leave a
  // hole is not taken, unless the sender says the part between is lost (`gap`). True when it added any.
  add(seq, text, gap = false) {
    let buf = Buffer.from(text, 'utf8');
    if (seq > this.end) {
      if (!gap) return false;
      for (const p of this.parts) fs.rmSync(this.file(p), { force: true });
      this.parts = [{ start: seq, size: 0 }];
    }
    buf = buf.subarray(Math.max(0, this.end - seq));
    if (!buf.length) return false;
    let p = this.parts.at(-1);
    if (!p || p.size >= this.part) { p = { start: this.end, size: 0 }; this.parts.push(p); }
    fs.mkdirSync(this.dir, { recursive: true, mode: 0o700 });
    fs.appendFileSync(this.file(p), buf, { mode: 0o600 });
    p.size += buf.length;
    while (this.parts.length > 1 && this.end - this.parts[1].start >= this.keep) fs.rmSync(this.file(this.parts.shift()), { force: true });
    return true;
  }

  // Text from `from` on, at most `max` bytes of it, never half a character: { from, text, next }.
  // `from` is later than asked for when what was there is dropped already.
  read(from, max = 64 << 10) {
    let at = Math.min(Math.max(from, this.start), this.end);
    const first = at;
    const out = [];
    for (const p of this.parts) {
      if (max <= 0) break;
      if (at >= p.start + p.size) continue;
      const got = this.bytes(p, at - p.start, Math.min(max, p.start + p.size - at));
      out.push(got);
      at += got.length;
      max -= got.length;
    }
    let buf = Buffer.concat(out);
    // Asked for from the middle of a character (a tail counted in bytes): it starts at the next one.
    let skip = 0;
    while (skip < 3 && skip < buf.length && (buf[skip] & 0xc0) === 0x80) skip += 1;
    buf = buf.subarray(skip);
    const odd = at < this.end ? cut(buf) : 0;
    if (odd) buf = buf.subarray(0, buf.length - odd);
    return { from: first + skip, text: buf.toString('utf8'), next: first + skip + buf.length };
  }

  tail(max) { return this.read(Math.max(this.start, this.end - max), max); }
}

// What a terminal's output says once it is drawn, as plain text: colours and titles gone, a progress
// bar that rewrote its line a hundred times there once, as it ended. Enough of a terminal for what
// tools print (moving up and rewriting lines, as npm and docker do), not a whole one.
export function plain(text) {
  const lines = [[]];
  let row = 0;
  let col = 0;
  let saved = [0, 0];
  const line = () => { while (lines.length <= row) lines.push([]); return lines[row]; };
  const put = (ch) => { const l = line(); while (l.length < col) l.push(' '); l[col] = ch; col += 1; };
  // eslint-disable-next-line no-control-regex
  const token = /\x1b\[([0-9;:<=>?]*)[ -/]*([@-~])|\x1b[\]PX^_][^\x07\x1b]*(?:\x07|\x1b\\)?|\x1b[()*+][0-9A-B]|\x1b(.)|([\x00-\x08\x0b-\x1f\x7f])|\n|\t|[^\x00-\x1f\x7f]/gu;
  for (const m of text.matchAll(token)) {
    const [all, args, op, esc, ctl] = m;
    if (all === '\n') { row += 1; col = 0; line(); continue; }
    if (all === '\t') { col = (Math.floor(col / 8) + 1) * 8; continue; }
    if (ctl) {
      if (ctl === '\r') col = 0;
      else if (ctl === '\b') col = Math.max(0, col - 1);
      continue;
    }
    if (op) {
      const n = Number.parseInt(args, 10);
      const by = Number.isFinite(n) && n > 0 ? n : 1;
      if (op === 'A') row = Math.max(0, row - by);
      else if (op === 'B') { row = Math.min(row + by, lines.length + 200); line(); }
      else if (op === 'C') col = Math.min(col + by, 1000);
      else if (op === 'D') col = Math.max(0, col - by);
      else if (op === 'E') { row = Math.min(row + by, lines.length + 200); col = 0; line(); }
      else if (op === 'F') { row = Math.max(0, row - by); col = 0; }
      else if (op === 'G') col = Math.min(by - 1, 1000);
      else if (op === 'K') { const l = line(); if (!(n > 0)) l.length = Math.min(l.length, col); else if (n === 2) l.length = 0; else for (let i = 0; i < Math.min(col, l.length); i++) l[i] = ' '; }
      else if (op === 'J' && !(n > 0)) { line().length = Math.min(line().length, col); lines.length = row + 1; }
      else if (op === 'J' || op === 'H' || op === 'f') {
        // A program that draws the whole screen: what it draws next goes below what was there.
        if (op === 'J' || !args) { if (lines.at(-1).length) lines.push([]); row = lines.length - 1; col = 0; }
      } else if (op === 'P') line().splice(col, by);
      else if (op === 'X') { const l = line(); for (let i = col; i < Math.min(col + by, l.length); i++) l[i] = ' '; }
      continue;
    }
    if (esc) {
      if (esc === '7') saved = [row, col];
      else if (esc === '8') [row, col] = saved;
      else if (esc === 'M') row = Math.max(0, row - 1);
      continue;
    }
    if (all.startsWith('\x1b')) continue;
    put(all);
  }
  return lines.map((l) => Array.from(l, (c) => c ?? ' ').join('').trimEnd()).join('\n');
}
