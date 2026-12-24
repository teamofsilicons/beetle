// deploy/import-logs.js: a silicon's earlier lines, read from systemd's journal (here: a made-up
// one) and written before the first line Beetle kept, in the logbook's own format and order.
// Run from the project folder: node --test test/
//
// Nothing written to data/: the logs are kept in a folder of their own.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { spawnSync } from 'node:child_process';

let data;
let logbook;
let imp;
const ms = (n) => Date.UTC(2026, 10, 20, 8, 0, n);            // seconds into a morning in November
const at = (n) => new Date(ms(n)).toISOString();
const UNIT = 'beetle-si-1001-scout.service';
// One journal entry, as `journalctl -o json` prints it: a line of JSON, the time in microseconds as text.
const own = (n, message, more = {}) => JSON.stringify({ __REALTIME_TIMESTAMP: String(ms(n) * 1000), _SYSTEMD_UNIT: UNIT, PRIORITY: '6', MESSAGE: message, ...more });
const about = (n, message, more = {}) => JSON.stringify({ __REALTIME_TIMESTAMP: String(ms(n) * 1000), _SYSTEMD_UNIT: 'init.scope', UNIT, PRIORITY: '6', MESSAGE: message, ...more });
const journal = (lines) => Readable.from([`${lines.join('\n')}\n`]);
const folderOf = (handle) => path.join(data, 'logs', handle);
// Every page from the newest back, put together oldest first.
function all(handle) {
  const pages = [];
  let before = '';
  for (let n = 0; n < 10000; n += 1) {
    const got = logbook.page(handle, { before, limit: 500 });
    pages.unshift(got.items);
    if (!got.older) break;
    before = got.older;
  }
  return pages.flat();
}

before(async () => {
  data = fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-import-logs-test-'));
  Object.assign(process.env, { BEETLE_DATA: data, BEETLE_DEV: '1', BEETLE_FAKE_OMNI: '1' });
  logbook = await import('../server/logbook.js');
  imp = await import('../deploy/import-logs.js');
});
after(() => fs.rmSync(data, { recursive: true, force: true }));

test('it keeps files as the logbook does: the same sizes, the same names', () => {
  assert.deepEqual([imp.MAX_FILE, imp.KEEP], [logbook.MAX_FILE, logbook.KEEP]);
  for (const seq of [-40, -2, -1, 1, 2, 31]) assert.equal(imp.nameOf(seq), logbook.nameOf(seq));
});

test('a journal entry is a line of the log, or nothing: the runner’s words, systemd’s word, never another unit’s', () => {
  const line = (raw) => imp.lineOf(JSON.parse(raw), 'scout');
  assert.deepEqual(line(own(1, 'Traceback (most recent call last):', { PRIORITY: '3' })), { at: at(1), level: 'error', line: 'Traceback (most recent call last):' });
  assert.deepEqual(line(own(2, 'plain words on its output')), { at: at(2), level: 'out', line: 'plain words on its output' });
  // The runner's own events, read as the supervisor reads them.
  assert.deepEqual(line(own(3, JSON.stringify({ kind: 'log', level: 'warning', line: 'slow answer' }))), { at: at(3), level: 'warning', line: 'slow answer' });
  assert.deepEqual(line(own(4, JSON.stringify({ kind: 'out', line: 'hello from an app' }))), { at: at(4), level: 'out', line: 'hello from an app' });
  assert.deepEqual(line(own(5, JSON.stringify({ kind: 'started' }))), { at: at(5), level: 'start', line: 'si:scout is running.' });
  assert.deepEqual(line(own(6, JSON.stringify({ kind: 'log', line: 'beetle-failed|mail|on new|boom' }))), { at: at(6), level: 'error', line: 'on new failed in mail: boom' });
  assert.equal(line(own(7, JSON.stringify({ kind: 'omni', event: { type: 'chunk', text: 'what a carbon was told' } }))), null, 'its work is not a line: what was said stays in the chat');
  assert.equal(line(own(8, JSON.stringify({ kind: 'log', line: 'on ting.beetle.read: no app in apps sends that' }))), null);
  assert.equal(line(own(9, '   ')), null);
  // systemd's own word about the unit.
  assert.deepEqual(line(about(10, `Started ${UNIT} - /usr/bin/python3 -I -u runner.py secret-looking-arguments.`)), { at: at(10), level: 'systemd', line: 'systemd: Started.' });
  assert.deepEqual(line(about(11, `${UNIT}: Main process exited, code=killed, status=9/KILL`)), { at: at(11), level: 'systemd', line: 'systemd: Main process exited, code=killed, status=9/KILL' });
  assert.deepEqual(line(about(12, `${UNIT}: A process of this unit has been killed by the OOM killer.`)), { at: at(12), level: 'systemd', line: 'systemd: A process of this unit has been killed by the OOM killer.' });
  // Not this silicon's: another handle that ends the same, another service, no unit at all.
  assert.equal(imp.lineOf({ __REALTIME_TIMESTAMP: String(ms(1) * 1000), _SYSTEMD_UNIT: 'beetle-si-1001-big-scout.service', MESSAGE: 'x' }, 'scout'), null);
  assert.equal(imp.lineOf({ __REALTIME_TIMESTAMP: String(ms(1) * 1000), _SYSTEMD_UNIT: 'beetle.service', MESSAGE: 'x' }, 'scout'), null);
  assert.equal(imp.lineOf({ MESSAGE: 'x' }, 'scout'), null);
  assert.equal(imp.lineOf({ _SYSTEMD_UNIT: UNIT, MESSAGE: 'no time' }, 'scout'), null);
  // Bytes instead of text (journalctl does that for a line that is not plain text), and a very long line.
  assert.equal(line(own(13, [...Buffer.from('café \u001b[0m')])).line, 'café \u001b[0m');
  assert.equal(line(own(14, 'z'.repeat(20000))).line, logbook.cut('z'.repeat(20000)));
});

test('lines older than the first line Beetle kept are written before it; the rest are left out', async () => {
  // Beetle began keeping scout's logs at second 100.
  for (let i = 100; i < 105; i += 1) logbook.append('scout', { at: at(i), level: 'out', line: `kept ${i}` });
  const mine = fs.readFileSync(path.join(folderOf('scout'), '000001.jsonl'));
  const input = [
    about(1, `Started ${UNIT} - /usr/bin/python3.`),
    own(2, 'first words'),
    own(3, JSON.stringify({ kind: 'omni', event: { type: 'chunk' } })),
    'not json at all',
    '',
    own(4, 'second words', { PRIORITY: '3' }),
    JSON.stringify({ __REALTIME_TIMESTAMP: String(ms(5) * 1000), _SYSTEMD_UNIT: 'beetle.service', MESSAGE: 'another unit' }),
    own(100, 'kept 100'),                                    // Beetle has these already
    own(101, 'kept 101'),
    own(300, 'later than the first line kept'),
  ];
  const got = await imp.importOne({ data, handle: 'scout', input: journal(input) });
  assert.deepEqual({ lines: got.lines, files: got.files, from: got.from, to: got.to, dropped: got.dropped }, { lines: 3, files: ['p999999.jsonl'], from: at(1), to: at(4), dropped: 0 });
  assert.equal(got.first, ms(100));
  assert.deepEqual(fs.readdirSync(folderOf('scout')).sort(), ['000001.jsonl', 'p999999.jsonl']);
  assert.ok(fs.readFileSync(path.join(folderOf('scout'), '000001.jsonl')).equals(mine), 'the file Beetle writes was not touched');
  // Read through the logbook: the earlier lines, then Beetle's own, in order.
  assert.deepEqual(all('scout').map((e) => [e.level, e.line]), [
    ['systemd', 'systemd: Started.'], ['out', 'first words'], ['error', 'second words'],
    ...[100, 101, 102, 103, 104].map((i) => ['out', `kept ${i}`]),
  ]);
  assert.equal(logbook.page('scout').begins, at(1), 'the logs now begin with the earliest line brought in');
  // Beetle goes on writing its own file, never theirs.
  assert.match(logbook.append('scout', { at: at(200), level: 'out', line: 'and on' }), /^1:\d+$/);
});

test('run again, nothing is written twice; an earlier journal still adds what is before', async () => {
  const input = [own(2, 'first words'), own(4, 'second words'), own(100, 'kept 100')];
  const again = await imp.importOne({ data, handle: 'scout', input: journal(input) });
  assert.deepEqual([again.lines, again.files], [0, []]);
  assert.deepEqual(fs.readdirSync(folderOf('scout')).sort(), ['000001.jsonl', 'p999999.jsonl']);
  // Something older turns up (the journal of a disk put back): it goes before what was brought in.
  const older = await imp.importOne({ data, handle: 'scout', input: journal([own(-50, 'older still'), own(-40, 'and this'), own(2, 'first words')]) });
  assert.deepEqual([older.lines, older.files], [2, ['p999998.jsonl']]);
  assert.deepEqual(all('scout').slice(0, 4).map((e) => e.line), ['older still', 'and this', 'systemd: Started.', 'first words']);
  const lines = all('scout');
  for (let i = 1; i < lines.length; i += 1) assert.ok(lines[i].at >= lines[i - 1].at, 'in order of time');
});

test('a dry run writes nothing; lines from before the silicon was made are left out; a clock set back keeps the order', async () => {
  const u = { _SYSTEMD_UNIT: 'beetle-si-1001-fern.service' };
  const input = [own(1, 'another silicon had this handle', u), own(10, 'mine', u), own(8, 'logged after, with the clock set back', u), own(12, 'mine too', u)];
  const dry = await imp.importOne({ data, handle: 'fern', input: journal(input), createdAt: at(5), dryRun: true });
  assert.deepEqual([dry.lines, dry.files, dry.first], [3, ['p999999.jsonl'], null]);
  assert.equal(fs.existsSync(folderOf('fern')), false);
  const got = await imp.importOne({ data, handle: 'fern', input: journal(input), createdAt: at(5) });
  assert.equal(got.lines, 3);
  assert.deepEqual(all('fern').map((e) => [e.at, e.line]), [[at(10), 'mine'], [at(10), 'logged after, with the clock set back'], [at(12), 'mine too']]);
  // With nothing of Beetle's there yet, what it logs next begins file 1, after them.
  assert.equal(logbook.append('fern', { at: at(500), level: 'start', line: 'Starting si:fern' }), '1:0');
  assert.equal(all('fern').at(-1).line, 'Starting si:fern');
});

test('a long journal fills files of 4 MB, the nearest to Beetle’s lines last; what does not fit in 32 files is the oldest', async () => {
  logbook.append('busy', { at: at(100000), level: 'out', line: 'Beetle’s first' });
  const big = 'y'.repeat(15000);
  const perFile = Math.floor(imp.MAX_FILE / (15000 + 80));
  const n = perFile * 2 + 50;                                 // three files' worth
  const many = (h) => Readable.from((function* lines() { for (let i = 0; i < n; i += 1) yield `${own(i, `${i} ${big}`, { _SYSTEMD_UNIT: `beetle-si-1001-${h}.service` })}\n`; }()));
  const input = many('busy');
  const got = await imp.importOne({ data, handle: 'busy', input });
  assert.equal(got.lines, n);
  assert.deepEqual(got.files, ['p999997.jsonl', 'p999998.jsonl', 'p999999.jsonl']);
  for (const f of got.files) assert.ok(fs.statSync(path.join(folderOf('busy'), f)).size <= imp.MAX_FILE);
  const numbers = all('busy').slice(0, -1).map((e) => Number(e.line.split(' ')[0]));
  assert.deepEqual(numbers, Array.from({ length: n }, (_, i) => i), 'every line, once, in order');
  assert.equal(fs.readdirSync(folderOf('busy')).some((f) => f.endsWith('.tmp')), false);

  // Room for one more file only: of a journal that needs three, the newest lines are the ones kept.
  const folder = folderOf('full');
  fs.mkdirSync(folder, { recursive: true });
  for (let seq = 1; seq <= imp.KEEP - 1; seq += 1) fs.writeFileSync(path.join(folder, imp.nameOf(seq)), `${JSON.stringify({ at: at(200000 + seq), level: 'out', line: `file ${seq}` })}\n`);
  const tight = await imp.importOne({ data, handle: 'full', input: many('full') });
  assert.deepEqual(tight.files, ['p999999.jsonl']);
  assert.equal(tight.lines + tight.dropped, n);
  assert.ok(tight.dropped >= perFile);
  const first = JSON.parse(fs.readFileSync(path.join(folder, 'p999999.jsonl'), 'utf8').split('\n')[0]);
  assert.equal(Number(first.line.split(' ')[0]), tight.dropped, 'the oldest are the ones that went');
  assert.equal(fs.readdirSync(folder).filter((f) => f.endsWith('.jsonl')).length, imp.KEEP);
  // Full already: nothing is written, nothing is taken away.
  const none = await imp.importOne({ data, handle: 'full', input: journal([own(-10, 'no room', { _SYSTEMD_UNIT: 'beetle-si-1001-full.service' })]) });
  assert.deepEqual([none.lines, none.dropped], [0, 1]);
  assert.equal(fs.readdirSync(folder).filter((f) => f.endsWith('.jsonl')).length, imp.KEEP);
});

test('what an earlier run left half done is cleared; a handle that is not one is refused', async () => {
  fs.mkdirSync(folderOf('moss'), { recursive: true });
  fs.writeFileSync(path.join(folderOf('moss'), 'import-4242-1.tmp'), 'half a file');
  const got = await imp.importOne({ data, handle: 'moss', input: journal([own(1, 'a line', { _SYSTEMD_UNIT: 'beetle-si-1002-moss.service' })]) });
  assert.equal(got.lines, 1);
  assert.deepEqual(fs.readdirSync(folderOf('moss')), ['p999999.jsonl']);
  await assert.rejects(() => imp.importOne({ data, handle: '../etc', input: journal([]) }), /not a silicon/);
});

test('the command: every silicon with a record, from a folder of journals, saying what it did', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-import-logs-cmd-'));
  try {
    const from = path.join(root, 'journals');
    fs.mkdirSync(from, { recursive: true });
    for (const h of ['ant', 'bee']) {
      fs.mkdirSync(path.join(root, 'data', 'records', 'silicons', h), { recursive: true });
      fs.writeFileSync(path.join(root, 'data', 'records', 'silicons', h, 'spec.json'), JSON.stringify({ handle: h, id: `si:${h}`, createdAt: at(0) }));
    }
    const u = (h) => ({ _SYSTEMD_UNIT: `beetle-si-1001-${h}.service` });
    fs.writeFileSync(path.join(from, 'ant.json'), `${[own(1, 'ant one', u('ant')), own(2, 'ant two', u('ant'))].join('\n')}\n`);
    const script = path.join(import.meta.dirname, '..', 'deploy', 'import-logs.js');
    const run = (...args) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });
    const dry = run(path.join(root, 'data'), '--from', from, '--dry-run');
    assert.equal(dry.status, 0, dry.stderr);
    assert.match(dry.stdout, /si:ant: would add 2 earlier lines, 2026-11-20 08:00 UTC to 2026-11-20 08:00 UTC, in 1 file \(Beetle had no lines of it yet\)\./);
    assert.equal(fs.existsSync(path.join(root, 'data', 'logs')), false);
    const real = run(path.join(root, 'data'), '--from', from);
    assert.equal(real.status, 0, real.stderr);
    assert.match(real.stdout, /si:ant: added 2 earlier lines/);
    assert.match(real.stdout, /si:bee: no .*bee\.json, left alone\./);
    assert.deepEqual(fs.readdirSync(path.join(root, 'data', 'logs', 'ant')), ['p999999.jsonl']);
    assert.match(run(path.join(root, 'data'), 'ant', '--from', from).stdout, /si:ant: nothing earlier in the journal \(Beetle's own lines begin 2026-11-20 08:00 UTC\)\./);
    // Not Beetle's data folder; no folder given.
    assert.equal(run(root).status, 2);
    assert.equal(run().status, 2);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
