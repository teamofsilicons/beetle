// A silicon's logs kept on disk (server/logbook.js): every line, read a page at a time from the
// newest back, filtered, and written out whole as text.
// Run from the project folder: node --test test/
//
// Nothing written to data/: the logs are kept in a folder of their own.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Writable } from 'node:stream';

let data;
let logbook;
const at = (n) => new Date(Date.UTC(2026, 11, 1, 0, 0, n)).toISOString();
const fill = (handle, n, make = (i) => ({ at: at(i), level: i % 10 === 0 ? 'error' : 'out', line: `line ${i}` })) => {
  for (let i = 0; i < n; i += 1) logbook.append(handle, make(i));
};
// Every page from the newest back, put together oldest first.
function all(handle, opts = {}) {
  const pages = [];
  let before = '';
  for (let n = 0; n < 10000; n += 1) {
    const got = logbook.page(handle, { ...opts, before });
    pages.unshift(got.items);
    if (!got.older) break;
    before = got.older;
  }
  return pages.flat();
}
const sink = () => {
  const chunks = [];
  const out = new Writable({ write(chunk, _enc, done) { chunks.push(Buffer.from(chunk)); done(); } });
  return { out, text: () => Buffer.concat(chunks).toString('utf8') };
};

before(async () => {
  data = fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-logbook-test-'));
  Object.assign(process.env, { BEETLE_DATA: data, BEETLE_DEV: '1', BEETLE_FAKE_OMNI: '1' });
  logbook = await import('../server/logbook.js');
});
after(() => fs.rmSync(data, { recursive: true, force: true }));

test('nothing kept: an empty page, nothing older', () => {
  assert.deepEqual(logbook.page('quiet'), { items: [], older: null, begins: null });
  assert.equal(logbook.begins('quiet'), null);
  assert.deepEqual(logbook.kept('quiet'), { bytes: 0, files: 0 });
});

test('the newest page is the last lines, oldest first, and says where the lines before it are', () => {
  fill('scout', 1000);
  const first = logbook.page('scout');
  assert.equal(first.items.length, 300);
  assert.equal(first.items.at(-1).line, 'line 999');
  assert.equal(first.items[0].line, 'line 700');
  assert.match(first.older, /^\d+:\d+$/);
  assert.deepEqual(Object.keys(first.items[0]).sort(), ['at', 'level', 'line', 'p']);
  assert.equal(first.items[0].p, first.older, 'the place of the oldest line shown is where the page before ends');
  assert.equal(first.begins, at(0), 'every page says when the first line kept was logged');
});

test('pages walk back to the first line: none twice, none missed, then nothing older', () => {
  const lines = all('scout', { limit: 128 }).map((e) => e.line);
  assert.equal(lines.length, 1000);
  assert.deepEqual(lines, Array.from({ length: 1000 }, (_, i) => `line ${i}`));
  const last = logbook.page('scout', { before: logbook.page('scout', { limit: 999 }).older });
  assert.deepEqual(last.items.map((e) => e.line), ['line 0']);
  assert.equal(last.older, null);
});

test('a line’s place is the place the supervisor was told when it was kept', () => {
  const p = logbook.append('scout', { at: at(2000), level: 'start', line: 'Starting si:scout' });
  const newest = logbook.page('scout', { limit: 1 }).items[0];
  assert.equal(newest.p, p);
  assert.equal(newest.level, 'start');
  // Asked for the lines before it: the page ends right before it.
  assert.equal(logbook.page('scout', { before: p, limit: 1 }).items[0].line, 'line 999');
});

test('a filter keeps lines with those words in any case, or of that level, through every page', () => {
  assert.deepEqual(all('scout', { q: 'LINE 99', limit: 5 }).map((e) => e.line), ['line 99', ...Array.from({ length: 10 }, (_, i) => `line ${990 + i}`)]);
  const errors = all('scout', { q: 'error', limit: 40 });
  assert.equal(errors.length, 100);
  assert.ok(errors.every((e) => e.level === 'error'));
  assert.deepEqual(logbook.page('scout', { q: 'nothing says this' }), { items: [], older: null, begins: at(0) });
});

test('lines are cut to what is kept of one, and a line with line breaks and other scripts comes back as it was', () => {
  logbook.append('odd', { at: at(1), level: 'error', line: 'Traceback:\n  File "x.py"\nValueError: “é”, 日本語, 🪲' });
  logbook.append('odd', { at: at(2), level: 'out', line: 'x'.repeat(40000) });
  const got = logbook.page('odd').items;
  assert.equal(got[0].line, 'Traceback:\n  File "x.py"\nValueError: “é”, 日本語, 🪲');
  // Cut, and it says so: nothing is dropped without a word.
  assert.equal(got[1].line, `${'x'.repeat(16000)} … (24,000 more characters not kept)`);
});

test('a torn line, or one that is not a log line, is passed over', () => {
  fill('torn', 3);
  const file = path.join(data, 'logs', 'torn', '000001.jsonl');
  fs.appendFileSync(file, '{"at":"2026-12-01T00:00:09.000Z","level":"out","li\nnot json at all\n\n');
  logbook.append('torn', { at: at(10), level: 'out', line: 'after the tear' });
  assert.deepEqual(logbook.page('torn').items.map((e) => e.line), ['line 0', 'line 1', 'line 2', 'after the tear']);
});

test('a place that is not one is refused; one in a file no longer kept has nothing before it', () => {
  assert.throws(() => logbook.page('scout', { before: 'yesterday' }), (e) => e.status === 400);
  assert.throws(() => logbook.page('scout', { before: '1:2:3' }), (e) => e.status === 400);
  assert.throws(() => logbook.page('../../etc'), (e) => e.status === 404);
  assert.equal(logbook.append('../../etc', { at: at(1), level: 'out', line: 'no' }), null);
  assert.deepEqual(logbook.page('scout', { before: '0:500' }), { items: [], older: null, begins: at(0) });
});

test('a full file is followed by the next, pages cross from one to the other, and only the newest files are kept', (t) => {
  assert.deepEqual([logbook.MAX_FILE, logbook.KEEP], [4 << 20, 32], '32 files of 4 MB a silicon');
  logbook.limitsForTests({ file: 2 << 20, keep: 6 });        // the same rules, without writing 128 MB
  t.after(() => logbook.limitsForTests({ file: 4 << 20, keep: 32 }));
  const big = 'y'.repeat(15000);
  const perFile = Math.floor(logbook.MAX_FILE / (15000 + 60));
  const n = perFile * (logbook.KEEP + 1) + 10;               // more than is kept
  fill('busy', n, (i) => ({ at: at(i), level: 'out', line: `${i} ${big}` }));
  const kept = logbook.kept('busy');
  assert.equal(kept.files, logbook.KEEP);
  assert.ok(kept.bytes <= logbook.KEEP * logbook.MAX_FILE);
  const names = fs.readdirSync(path.join(data, 'logs', 'busy')).sort();
  assert.equal(names.length, logbook.KEEP);
  assert.notEqual(names[0], '000001.jsonl', 'the oldest files went');
  // Every line still kept, in order with none missing, across the files.
  const numbers = all('busy', { limit: 200 }).map((e) => Number(e.line.split(' ')[0]));
  assert.equal(numbers.at(-1), n - 1);
  assert.ok(numbers.length >= perFile * (logbook.KEEP - 1));
  assert.ok(numbers.length < n);
  for (let i = 1; i < numbers.length; i += 1) assert.equal(numbers[i], numbers[i - 1] + 1);
  // One page never reads the whole thing: a filter that matches nothing gives up after a while and says where to go on.
  const none = logbook.page('busy', { q: 'not in any line' });
  assert.equal(none.items.length, 0);
  assert.match(none.older, /^\d+:\d+$/);
  assert.equal(all('busy', { q: 'not in any line' }).length, 0, 'followed to the end, it ends');
});

test('lines from before Beetle kept logs are files of their own before the first, read like the rest and never written to', () => {
  const folder = path.join(data, 'logs', 'early');
  fs.mkdirSync(folder, { recursive: true });
  const line = (i, text) => `${JSON.stringify({ at: at(i), level: 'systemd', line: text })}\n`;
  assert.deepEqual([logbook.nameOf(-1), logbook.nameOf(-2), logbook.nameOf(1)], ['p999999.jsonl', 'p999998.jsonl', '000001.jsonl']);
  fs.writeFileSync(path.join(folder, logbook.nameOf(-2)), line(1, 'first of all') + line(2, 'second'));
  fs.writeFileSync(path.join(folder, logbook.nameOf(-1)), line(3, 'third'));
  // With only earlier lines there, what is logged now begins file 1, never one of theirs.
  const p = logbook.append('early', { at: at(10), level: 'start', line: 'Starting si:early' });
  assert.equal(p, '1:0');
  assert.deepEqual(fs.readdirSync(folder).sort(), ['000001.jsonl', 'p999998.jsonl', 'p999999.jsonl']);
  assert.deepEqual(all('early', { limit: 1 }).map((e) => e.line), ['first of all', 'second', 'third', 'Starting si:early']);
  const newest = logbook.page('early', { limit: 2 });
  assert.deepEqual(newest.items.map((e) => e.p), ['-1:0', '1:0']);
  assert.match(newest.older, /^-2:\d+$/, 'on into the file before');
  assert.equal(newest.begins, at(1), 'the logs begin with the earliest line imported');
  const back = logbook.page('early', { before: newest.older });
  assert.deepEqual(back.items.map((e) => e.line), ['first of all', 'second']);
  assert.equal(back.older, null);
  assert.deepEqual(logbook.page('early', { q: 'systemd' }).items.length, 3, 'found by their level');
});

test('the whole log as text: every line, oldest first, a line each', async () => {
  const s = sink();
  await logbook.writeAll('scout', s.out);
  const lines = s.text().trimEnd().split('\n');
  assert.equal(lines.length, 1001);
  assert.equal(lines[0], '2026-12-01 00:00:00Z [error] line 0');
  assert.equal(lines[999], '2026-12-01 00:16:39Z [out] line 999');
  assert.equal(lines[1000], '2026-12-01 00:33:20Z [start] Starting si:scout');
  const odd = sink();
  await logbook.writeAll('odd', odd.out);
  assert.ok(odd.text().startsWith('2026-12-01 00:00:01Z [error] Traceback:\n      File "x.py"\n    ValueError:'), 'a line of several lines is set in under its first');
});

test('a silicon that is removed takes its log to the trash; one made again with its handle begins anew', () => {
  logbook.forget('scout');
  assert.deepEqual(logbook.page('scout'), { items: [], older: null, begins: null });
  assert.ok(fs.readdirSync(path.join(data, 'trash')).some((n) => /^scout-\d+-logs$/.test(n)));
  logbook.append('scout', { at: at(1), level: 'start', line: 'again' });
  assert.deepEqual(logbook.page('scout').items.map((e) => e.line), ['again']);
});

test('the routes are the custodian’s only, and page as the book does', async () => {
  const routes = new Map();
  const owned = (session, h) => { if (session.account.id !== 'c:dev') throw Object.assign(new Error('Not yours.'), { status: 403 }); return { handle: h }; };
  logbook.register((method, pattern, handler) => routes.set(`${method} ${pattern}`, handler), owned);
  const read = routes.get('GET /api/silicons/:h/logs');
  assert.throws(() => read({ params: { h: 'odd' }, session: { account: { id: 'c:bo' } }, query: {} }), (e) => e.status === 403);
  const got = read({ params: { h: 'odd' }, session: { account: { id: 'c:dev' } }, query: { limit: '1' } });
  assert.equal(got.items.length, 1);
  assert.match(got.older, /^\d+:\d+$/);
  assert.equal(read({ params: { h: 'odd' }, session: { account: { id: 'c:dev' } }, query: { before: got.older } }).items.length, 1);
  // The download: headers that make it a file, then the text.
  const s = sink();
  const head = {};
  Object.assign(s.out, { writeHead: (status, h) => Object.assign(head, { status, ...h }) });
  await routes.get('GET /api/silicons/:h/logs/download')({ params: { h: 'odd' }, session: { account: { id: 'c:dev' } }, res: s.out });
  assert.equal(head.status, 200);
  assert.match(head['Content-Disposition'], /^attachment; filename="odd-logs-\d{4}-\d\d-\d\d\.txt"$/);
  assert.match(s.text(), /\[error\] Traceback:/);
  await assert.rejects(async () => routes.get('GET /api/silicons/:h/logs/download')({ params: { h: 'odd' }, session: { account: { id: 'c:bo' } }, res: sink().out }), (e) => e.status === 403);
});
