// How the viewer fetches a file (web/open/files.js): once, shared by whoever wants it, in parts when
// asked, and on from where it stopped. The page and the network are stand-ins.
//   node --test test/open-files.test.js
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const FILE = Uint8Array.from({ length: 1000000 }, (_, i) => (i * 7 + (i >> 8)) & 255);
let asked = [];
let ends = [];                             // how each download's reading ended: 'read out' or 'cancelled'
let answer = null;                         // instead of the file, for one request
globalThis.window = globalThis;
globalThis.window.parent = globalThis;
// `hold(at, signal)`: a promise the bytes from `at` on wait for, so a test decides what has arrived.
function body(bytes, { cut = Infinity, hold = null, signal = null } = {}) {
  let at = 0;
  return new ReadableStream({
    async pull(c) {
      await hold?.(at, signal);
      if (signal?.aborted) { c.error(signal.reason); return; }        // as a real one does
      if (at >= cut) { c.error(new TypeError('network')); return; }
      if (at >= bytes.length) { ends.push('read out'); c.close(); return; }
      c.enqueue(bytes.slice(at, at + 65536));
      at += 65536;
    },
    cancel() { ends.push('cancelled'); },
  });
}
globalThis.fetch = async (url, { headers = {}, signal } = {}) => {
  const range = headers.Range || '';
  asked.push(`${url} ${range}`.trim());
  signal?.throwIfAborted();
  const special = answer?.(url, range, asked.length, signal);
  if (special) return special;
  const m = /^bytes=(\d+)-(\d*)$/.exec(range);
  if (!m) return new Response(body(FILE), { status: 200, headers: { 'Content-Length': String(FILE.length) } });
  const part = FILE.slice(Number(m[1]), m[2] ? Number(m[2]) + 1 : undefined);
  return new Response(body(part), { status: 206, headers: { 'Content-Length': String(part.length) } });
};
const { files, part } = await import('../web/open/files.js');
const same = (a, b) => Buffer.from(a.buffer, a.byteOffset, a.byteLength).equals(Buffer.from(b.buffer, b.byteOffset, b.byteLength));
async function until(yes, what) {
  const end = Date.now() + 10000;
  while (!yes()) {
    if (Date.now() > end) assert.fail(`${what}: not within 10 seconds`);
    await new Promise((ok) => { setTimeout(ok, 5); });
  }
}
beforeEach(() => { files.forget(); asked = []; ends = []; answer = null; });

test('one download for everyone who wants the file, and none to open it again', async () => {
  const seen = [];
  const load = files.get('/f', { size: FILE.length });
  const stop = load.watch((l) => seen.push([l.got, l.total]));
  const [a, b] = await Promise.all([load.all(), files.get('/f').all()]);
  stop();
  assert.ok(same(a, FILE) && same(b, FILE));
  assert.ok(same(await files.get('/f').all(), FILE));
  assert.deepEqual(asked, ['/f']);
  assert.ok(seen.length > 5 && seen.every(([got, total], i) => total === FILE.length && got >= (seen[i - 1]?.[0] || 0)), 'it says how much of the known size has arrived');
  assert.equal(files.had('/f'), load);
});

test('a connection that drops goes on from where it was', async () => {
  answer = (url, range, n) => (n === 1 ? new Response(body(FILE, { cut: 300000 }), { headers: { 'Content-Length': String(FILE.length) } }) : null);
  assert.ok(same(await files.get('/f', { size: FILE.length }).all(), FILE));
  assert.equal(asked.length, 2);
  assert.match(asked[1], /^\/f bytes=\d{6}-$/);
});

test('a part ahead of the rest is fetched by itself, and not again with the rest', async () => {
  let go;
  const later = new Promise((ok) => { go = ok; });
  answer = (url, range) => (range ? null : new Response(body(FILE, { hold: (at) => (at < 200000 ? null : later) }), { headers: { 'Content-Length': String(FILE.length) } }));
  const load = files.get('/f', { size: FILE.length });
  const all = load.all();
  const end = await load.range(600000, FILE.length);
  assert.ok(same(end, FILE.slice(600000)));
  assert.ok(load.got < 600000, 'it did not wait for what is before it');
  go();
  assert.ok(same(await all, FILE));
  assert.ok(same(await load.range(10, 20), FILE.slice(10, 20)), 'what is here is asked of nobody');
  assert.deepEqual(asked, ['/f', '/f?part=600000 bytes=600000-999999']);
});

test('the same part wanted twice at once is one request', async () => {
  const load = files.get('/f?u=1', { size: FILE.length });
  const [a, b] = await Promise.all([load.range(5000, 9000), load.range(5000, 9000)]);
  assert.ok(same(a, FILE.slice(5000, 9000)) && same(b, a));
  assert.deepEqual(asked, ['/f?u=1&part=5000 bytes=5000-8999']);
});

test('a server that only gives whole files is not asked for parts of them twice', async () => {
  answer = () => new Response(body(FILE), { headers: { 'Content-Length': String(FILE.length) } });
  const load = files.get('/f', { size: FILE.length });
  assert.ok(same(await load.range(900000, 900100), FILE.slice(900000, 900100)));
  assert.ok(load.done);
});

test('a file whose size nobody knew', async () => {
  answer = () => new Response(body(FILE));
  const load = files.get('/f');
  assert.equal(load.total, 0);
  assert.ok(same(await load.all(), FILE));
  assert.equal(load.total, FILE.length);
});

test('too big, not allowed, changed: said at once, not tried again', async () => {
  await assert.rejects(files.get('/big', { most: 1000 }).all(), (e) => e.tooBig === true);
  answer = () => new Response(JSON.stringify({ error: { code: 'app_access', message: 'Sign in again.', details: { app: 'briefcase', state: 'not_asked' } } }), { status: 403 });
  asked = [];
  await assert.rejects(files.get('/no').all(), (e) => e.status === 403 && e.details.state === 'not_asked' && e.message === 'Sign in again.');
  assert.equal(asked.length, 1);
});

test('the library files the stage may ask for are Beetle’s own, and nothing else', async () => {
  answer = () => new Response('code');
  assert.equal(await part('/vendor/pdfjs/pdf_viewer.min.css'), 'code');
  for (const no of ['/api/me', '/vendor/../api/me.js', 'https://elsewhere.example/a.js', '//elsewhere.example/a.js', '/open/x.json', '/vendor/a.js?b', '/app.js']) assert.equal(await part(no), null, no);
  assert.equal(asked.length, 1);
});

test('a warmed file nobody opened yet is found by the one who does; what is watched is not let go', async () => {
  await files.warm('/f', { size: FILE.length });
  assert.ok(files.had('/f'));
  assert.ok(same(await files.get('/f').all(), FILE));
  assert.deepEqual(asked, ['/f']);
  files.forget();
  assert.equal(files.had('/f'), null);
});

test('closed before it was all here: the rest is not fetched, and opening it again goes on from there', async () => {
  answer = (url, range, n, signal) => (range ? null : new Response(body(FILE, { hold: (at, s) => (at < 200000 ? null : new Promise((ok) => { if (s.aborted) ok(); else s.addEventListener('abort', ok); })), signal }), { headers: { 'Content-Length': String(FILE.length) } }));
  const load = files.get('/f', { size: FILE.length });
  const left = new AbortController();
  const stop = load.watch(() => {});
  const all = load.all(left.signal);
  await until(() => load.got >= 200000, 'the start of the file');
  left.abort();
  stop();
  await assert.rejects(all, (e) => e.gone === true);
  await until(() => !load.running, 'the download stops');
  const got = load.got;
  assert.ok(got > 0 && got < FILE.length);
  await new Promise((ok) => { setTimeout(ok, 50); });       // long enough to see it, were it to go on
  assert.deepEqual([load.got, load.running, asked.length], [got, null, 1], 'nothing goes on by itself');
  assert.ok(same(await files.get('/f').all(), FILE));
  assert.equal(asked[1], `/f bytes=${got}-`);
});

test('a download is read to its very end, or the browser throws away what it kept', async () => {
  await files.get('/f', { size: FILE.length }).all();
  await until(() => ends.length, 'the end is read');
  assert.deepEqual(ends, ['read out']);
  // Also when the end of the file had come before it, as a PDF's does.
  files.forget();
  ends = [];
  let go;
  const later = new Promise((ok) => { go = ok; });
  answer = (url, range) => (range ? null : new Response(body(FILE, { hold: (at) => (at < 200000 ? null : later) }), { headers: { 'Content-Length': String(FILE.length) } }));
  const load = files.get('/g', { size: FILE.length });
  const all = load.all();
  await load.range(900000, FILE.length);
  ends = [];
  go();
  await all;
  await until(() => ends.length, 'the end is read');
  assert.deepEqual(ends, ['read out']);
});

test('parts from the middle that came ahead leave every byte in its place', async () => {
  let go;
  const later = new Promise((ok) => { go = ok; });
  answer = (url, range) => (range ? null : new Response(body(FILE, { hold: (at) => (at < 100000 ? null : later) }), { headers: { 'Content-Length': String(FILE.length) } }));
  const load = files.get('/f', { size: FILE.length });
  const seen = [];
  const all = load.all();
  // Two in the middle, one touching what is already here, one at the end: as a PDF's are.
  for (const [a, b] of [[500000, 565536], [700001, 700500], [935000, FILE.length]]) assert.ok(same(await load.range(a, b), FILE.slice(a, b)));
  load.watch((l) => { seen.push(same(l.buf.subarray(0, l.got), FILE.subarray(0, l.got))); });
  go();
  assert.ok(same(await all, FILE));
  assert.ok(seen.length > 5 && seen.every(Boolean), 'and at every step on the way');
});

test('a part that comes short is asked for again, never filled up with nothing', async () => {
  answer = (url, range, n) => (n === 1 ? new Response(FILE.slice(5000, 6000), { status: 206, headers: { 'Content-Length': '1000' } }) : null);
  const load = files.get('/f', { size: FILE.length });
  assert.ok(same(await load.range(5000, 9000), FILE.slice(5000, 9000)));
  assert.equal(asked.length, 2);
});

test('a part that lands while the rest is being asked for again moves nothing', async () => {
  let part;
  let rest;
  const parted = new Promise((ok) => { part = ok; });
  const rested = new Promise((ok) => { rest = ok; });
  answer = (url, range) => {
    if (/part=/.test(url)) return parted.then(() => new Response(FILE.slice(300000, 400000), { status: 206 }));
    if (!range) return new Response(body(FILE, { cut: 320000 }), { headers: { 'Content-Length': String(FILE.length) } });
    return rested.then(() => new Response(body(FILE.slice(Number(/\d+/.exec(range)[0]))), { status: 206 }));
  };
  const load = files.get('/f', { size: FILE.length });
  const ahead = load.range(300000, 400000);
  const all = load.all();
  await until(() => asked.some((a) => /^\/f bytes=/.test(a)), 'the rest is asked for');
  part();
  await ahead;
  assert.equal(load.got, 400000);
  rest();
  assert.ok(same(await all, FILE));
});

test('nothing drawn in the stage is a form: its sandbox never sends one', () => {
  const dir = new URL('../web/open/', import.meta.url);
  assert.match(fs.readFileSync(new URL('open.js', dir), 'utf8'), /setAttribute\('sandbox', 'allow-scripts'\)/);
  for (const f of ['stage.js', ...fs.readdirSync(dir).filter((n) => /^r-.*\.js$/.test(n))]) assert.doesNotMatch(fs.readFileSync(new URL(f, dir), 'utf8'), /el\('form'|type: 'submit'|onsubmit/, f);
});
