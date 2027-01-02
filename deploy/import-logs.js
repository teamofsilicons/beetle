#!/usr/bin/env node
// Brings a silicon's earlier log lines in from systemd's journal, once, by hand:
//
//   sudo node deploy/import-logs.js /var/lib/beetle            every silicon on this host
//   sudo node deploy/import-logs.js /var/lib/beetle scout      only si:scout
//   … --dry-run                                                say what would be written, write nothing
//   … --from <folder>                                          read <folder>/<handle>.json instead of
//                                                              asking journalctl (the same JSON lines)
//
// Beetle keeps every line a silicon's runner logs in <data>/logs/<handle>/ (server/logbook.js), but
// only since it began to. On a server each silicon runs as a systemd unit named
// beetle-si-<uid>-<handle>.service, and the journal still has what it holds of that unit from before:
// systemd's own word of every start, stop and crash, and whatever of the runner's output went to
// the journal. This reads `journalctl -u <unit> -o json --no-pager` for each silicon and writes the
// lines OLDER than the first line Beetle has into the silicon's log, in the logbook's own format
// ({ at, level, line } a line) and order.
//
// It is safe to run while Beetle runs, and safe to run again:
//   - It never touches a file that is there: the lines go into new files that sort before the first
//     (p999999.jsonl is the one right before 000001.jsonl, p999998.jsonl the one before that, …;
//     see logbook.js), each written whole under another name and then renamed into place, the one
//     nearest to Beetle's own lines first. Stopped halfway, the log is still whole from some point
//     on, and the next run adds only what is before that point.
//   - Only lines older than the first line kept are written, so a second run finds nothing to add.
//   - A silicon keeps 32 files at most; of more than fit, the newest lines are the ones kept.
//   - Lines from before the silicon was made (another one that had its handle) are left out.
// Run it as root (the journal and Beetle's data need it); the new files are given to whoever owns
// the silicon's log folder.
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// The same as server/logbook.js (test/import-logs.test.js checks they agree).
export const MAX_FILE = 4 << 20;
export const KEEP = 32;
const BEFORE = 1000000;
const MAX_LINE = 16000;
const FILE = /^(p?)(\d{6})\.jsonl$/;
const HANDLE = /^[a-z0-9][a-z0-9_-]{1,28}[a-z0-9](\.[a-z0-9_-]{3,30})?$/;
export const nameOf = (seq) => (seq < 0 ? `p${String(BEFORE + seq).padStart(6, '0')}.jsonl` : `${String(seq).padStart(6, '0')}.jsonl`);
const seqOf = (name) => { const m = FILE.exec(name); return m ? (m[1] ? Number(m[2]) - BEFORE : Number(m[2])) : null; };
const unitOf = (handle) => new RegExp(`^beetle-si-\\d+-${handle.replace(/[-.]/g, '\\$&')}\\.service$`);

// ---------- one journal entry -> one log line ----------

// A journal field as text: a string, or bytes (an array of numbers) when it was not plain text.
const textOf = (v) => (typeof v === 'string' ? v : Array.isArray(v) ? Buffer.from(v).toString('utf8') : v == null ? '' : String(v));
const cut = (line) => { const s = String(line ?? ''); return s.length > MAX_LINE ? `${s.slice(0, MAX_LINE)} … (${(s.length - MAX_LINE).toLocaleString('en-US')} more characters not kept)` : s; };

// What one journal entry of a silicon's unit says, as the logbook keeps a line: { at, level, line },
// or null for an entry that is no line of its log (another unit's, the runner's work events, noise).
export function lineOf(entry, handle) {
  if (!entry || typeof entry !== 'object') return null;
  const unit = unitOf(handle);
  const own = unit.test(textOf(entry._SYSTEMD_UNIT));            // written by the silicon's own processes
  const about = unit.test(textOf(entry.UNIT));                   // systemd's word about the unit
  if (!own && !about) return null;
  const ms = Number(entry.__REALTIME_TIMESTAMP) / 1000;
  if (!Number.isFinite(ms) || ms <= 0) return null;
  const at = new Date(ms).toISOString();
  const said = textOf(entry.MESSAGE).replace(/\r?\n$/, '');
  if (!said.trim()) return null;
  if (!own) {
    // "Started beetle-si-1001-scout.service - /usr/bin/python …" is "Started": the rest is the command.
    const name = textOf(entry.UNIT);
    let line = said.startsWith(`${name}: `) ? said.slice(name.length + 2) : said;
    const verb = /^(Starting|Started|Stopping|Stopped)\b/.exec(line);
    if (verb) line = `${verb[1]}.`;
    return { at, level: 'systemd', line: cut(`systemd: ${line}`) };
  }
  const failing = Number(entry.PRIORITY) <= 3;
  let e = null;
  if (said[0] === '{') { try { e = JSON.parse(said); } catch { /* not one of the runner's events */ } }
  if (!e || typeof e !== 'object' || typeof e.kind !== 'string') return { at, level: failing ? 'error' : 'out', line: cut(said) };
  // The runner's own events, read as server/supervisor.js reads them.
  if (e.kind === 'log') {
    const line = String(e.line || '');
    if (/on ting\.beetle\.\w+: no app in apps sends that/.test(line) || /^\s*on ting\.beetle\.\w+:\s*$/.test(line)) return null;
    const failed = /^beetle-failed\|([^|]*)\|([^|]*)\|(.*)$/.exec(line);
    if (failed) return { at, level: 'error', line: cut(`${failed[2]} failed${failed[1] ? ` in ${failed[1]}` : ''}: ${failed[3]}`) };
    return line.trim() ? { at, level: String(e.level || 'log'), line: cut(line) } : null;
  }
  if (e.kind === 'out') {
    const line = String(e.line || '');
    return line.trim() && !/^\d\d:\d\d:\d\d \[/.test(line) ? { at, level: 'out', line: cut(line) } : null;
  }
  if (e.kind === 'started') return { at, level: 'start', line: `si:${handle} is running.` };
  return null;                                                   // its work (omni), its port, its exit code: not lines
}

// ---------- what Beetle already has ----------

const seqsIn = (folder) => { try { return fs.readdirSync(folder).map(seqOf).filter((n) => n !== null).sort((a, b) => a - b); } catch { return []; } };

// When the first line kept in `folder` was logged, in milliseconds, or null when nothing is kept.
export function firstKept(folder) {
  for (const seq of seqsIn(folder)) {
    let fd;
    try { fd = fs.openSync(path.join(folder, nameOf(seq)), 'r'); } catch { continue; }
    try {
      const buf = Buffer.alloc(128 << 10);
      const text = buf.toString('utf8', 0, fs.readSync(fd, buf, 0, buf.length, 0));
      for (const l of text.split('\n').slice(0, -1)) {
        try { const at = Date.parse(JSON.parse(l).at); if (!Number.isNaN(at)) return at; } catch { /* a torn line */ }
      }
    } finally { fs.closeSync(fd); }
  }
  return null;
}

// ---------- writing ----------

// Takes lines oldest first (`take(line)`), and at `done()` puts them before everything `folder`
// holds. Answers { lines, files, from, to, dropped }. Nothing that is there is changed.
export function writer(folder, { dryRun = false, owner = null } = {}) {
  const had = seqsIn(folder);
  const room = Math.max(0, KEEP - had.length);                   // files of earlier lines that fit
  const lowest = had.length ? Math.min(had[0], 0) : 0;           // they end right before this one (or before 000001)
  const tmp = (n) => path.join(folder, `import-${process.pid}-${n}.tmp`);
  const parts = [];                                              // { file, lines, from, to }, oldest first
  let fd = null;
  let size = 0;
  let dropped = 0;
  let lastAt = '';
  const close = () => { if (fd !== null) { fs.closeSync(fd); fd = null; } };
  function begin() {
    close();
    const part = { file: tmp(parts.length + dropped + 1), lines: 0, from: null, to: null, made: false };
    parts.push(part);
    size = 0;
    if (!dryRun) {
      fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
      fd = fs.openSync(part.file, 'wx', 0o600);
      part.made = true;
    }
    // More than fit: the oldest part goes, so the lines kept are the newest.
    while (parts.length > Math.max(1, room)) {
      const gone = parts.shift();
      dropped += gone.lines;
      if (gone.made) fs.rmSync(gone.file, { force: true });
    }
  }
  return {
    take(line) {
      if (room === 0) { dropped += 1; return; }
      // The journal is in order; a clock set back would not be: a line never goes before the one before it.
      const at = line.at < lastAt ? lastAt : line.at;
      lastAt = at;
      const text = `${JSON.stringify({ at, level: line.level, line: line.line })}\n`;
      const bytes = Buffer.byteLength(text);
      if (!parts.length || (size > 0 && size + bytes > MAX_FILE)) begin();
      const part = parts[parts.length - 1];
      if (fd !== null) fs.writeSync(fd, text);
      size += bytes;
      part.lines += 1;
      part.from ||= at;
      part.to = at;
    },
    done() {
      close();
      const kept = parts.filter((p) => p.lines > 0);
      // Into place, the newest first: after each one the log is whole from that file on.
      let seq = lowest - 1;
      const names = [];
      for (const part of [...kept].reverse()) {
        const name = nameOf(seq);
        if (part.made) {
          if (owner) fs.chownSync(part.file, owner.uid, owner.gid);
          fs.renameSync(part.file, path.join(folder, name));
        }
        names.unshift(name);
        seq -= 1;
      }
      return { lines: kept.reduce((n, p) => n + p.lines, 0), files: names, from: kept[0]?.from || null, to: kept[kept.length - 1]?.to || null, dropped };
    },
    // Something went wrong: what was begun is taken away, and nothing was put in place.
    abort() { close(); for (const p of parts) if (p.made) fs.rmSync(p.file, { force: true }); },
  };
}

// ---------- one silicon ----------

// Reads a silicon's journal from `input` (a stream of journalctl's JSON lines) and writes what is
// older than the first line kept. Answers what writer().done() does, with `skipped` (entries that
// were no lines of its log) and `first` (the first line Beetle had, in ms, or null).
export async function importOne({ data, handle, input, createdAt = null, dryRun = false, owner = null }) {
  if (!HANDLE.test(String(handle))) throw new Error(`“${handle}” is not a silicon's handle.`);
  const folder = path.join(data, 'logs', handle);
  // What an earlier run left half done is taken away first.
  try { for (const n of fs.readdirSync(folder)) if (/^import-\d+-\d+\.tmp$/.test(n) && !dryRun) fs.rmSync(path.join(folder, n), { force: true }); } catch { /* no folder yet */ }
  const first = firstKept(folder);
  const since = createdAt ? Date.parse(createdAt) : NaN;
  const out = writer(folder, { dryRun, owner });
  let skipped = 0;
  try {
    for await (const raw of readline.createInterface({ input, crlfDelay: Infinity })) {
      if (!raw.trim()) continue;
      let entry;
      try { entry = JSON.parse(raw); } catch { skipped += 1; continue; }
      const line = lineOf(entry, handle);
      if (!line) { skipped += 1; continue; }
      const at = Date.parse(line.at);
      if (first !== null && at >= first) continue;             // Beetle has it from here on
      if (!Number.isNaN(since) && at < since) continue;        // before this silicon was made
      out.take(line);
    }
  } catch (e) {
    out.abort();
    throw e;
  }
  return { ...out.done(), skipped, first };
}

// ---------- the command ----------

function journalOf(handle, until) {
  const args = ['-u', `beetle-si-*-${handle}.service`, '-o', 'json', '--no-pager', '--all'];
  if (until !== null) args.push('--until', `@${Math.ceil(until / 1000)}`);
  const child = spawn('journalctl', args, { stdio: ['ignore', 'pipe', 'pipe'] });
  let err = '';
  child.stderr.on('data', (c) => { err = (err + c).slice(-2000); });
  const ended = new Promise((resolve, reject) => {
    child.on('error', (e) => reject(new Error(e.code === 'ENOENT' ? 'journalctl is not on this machine: this is for a server that runs silicons as systemd units.' : e.message)));
    child.on('close', (code) => (code === 0 || /No entries|no entries/.test(err) ? resolve() : reject(new Error(`journalctl stopped (${code}): ${err.trim() || 'no word why'}`))));
  });
  return { input: child.stdout, ended };
}

const when = (iso) => (iso ? `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC` : '');

async function main(argv) {
  const flags = new Set(argv.filter((a) => a.startsWith('--')));
  const fromAt = argv.indexOf('--from');
  const from = fromAt >= 0 ? argv[fromAt + 1] : null;
  const args = argv.filter((a, i) => !a.startsWith('--') && !(fromAt >= 0 && i === fromAt + 1));
  const dryRun = flags.has('--dry-run');
  const data = args[0] && path.resolve(args[0]);
  if (!data || flags.has('--help')) {
    console.log('Usage: sudo node deploy/import-logs.js <Beetle\'s data folder> [handle …] [--dry-run] [--from <folder of <handle>.json>]');
    return data ? 0 : 2;
  }
  const records = path.join(data, 'records', 'silicons');
  if (!fs.existsSync(records)) { console.error(`${data} is not Beetle's data folder (it has no records/silicons).`); return 2; }
  const handles = (args.length > 1 ? args.slice(1).map((h) => h.replace(/^si:/, '')) : fs.readdirSync(records)).filter((h) => HANDLE.test(h)).sort();
  if (!handles.length) { console.log('No silicons here.'); return 0; }
  // New files belong to whoever owns Beetle's logs (Beetle's own user), not to root.
  let owner = null;
  for (const dir of [path.join(data, 'logs'), data]) { try { const st = fs.statSync(dir); owner = { uid: st.uid, gid: st.gid }; break; } catch { /* the next */ } }
  if (process.getuid?.() !== 0) owner = null;                    // only root can give files away
  let failed = 0;
  for (const handle of handles) {
    const spec = (() => { try { return JSON.parse(fs.readFileSync(path.join(records, handle, 'spec.json'), 'utf8')); } catch { return null; } })();
    if (!spec) { console.log(`si:${handle}: no record of it here, left alone.`); continue; }
    const folder = path.join(data, 'logs', handle);
    try {
      let source;
      if (from) {
        const file = path.join(from, `${handle}.json`);
        if (!fs.existsSync(file)) { console.log(`si:${handle}: no ${file}, left alone.`); continue; }
        source = { input: fs.createReadStream(file), ended: Promise.resolve() };
      } else {
        source = journalOf(handle, firstKept(folder));
      }
      const [got] = await Promise.all([importOne({ data, handle, input: source.input, createdAt: spec.createdAt || null, dryRun, owner }), source.ended]);
      if (owner && !dryRun && got.lines) { try { fs.chownSync(folder, owner.uid, owner.gid); } catch { /* it was theirs already */ } }
      const had = got.first === null ? 'Beetle had no lines of it yet' : `Beetle's own lines begin ${when(new Date(got.first).toISOString())}`;
      if (!got.lines) console.log(`si:${handle}: nothing earlier in the journal (${had}).`);
      else console.log(`si:${handle}: ${dryRun ? 'would add' : 'added'} ${got.lines.toLocaleString('en-US')} earlier line${got.lines === 1 ? '' : 's'}, ${when(got.from)} to ${when(got.to)}, in ${got.files.length} file${got.files.length === 1 ? '' : 's'} (${had})${got.dropped ? `; ${got.dropped.toLocaleString('en-US')} older lines did not fit in its ${KEEP} files` : ''}.`);
    } catch (e) {
      failed += 1;
      console.error(`si:${handle}: not imported: ${e.message}`);
    }
  }
  return failed ? 1 : 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; }, (e) => { console.error(e.message); process.exitCode = 1; });
}
