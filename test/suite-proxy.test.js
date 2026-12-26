// Write's and Calc's own front ends in Beetle's viewer talk to their APIs through
// server/suite-proxy.js, as the signed-in carbon. No network: each app is a stand-in on this machine.
//   node --test test/suite-proxy.test.js
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const ME = { sid: 'dev', mode: 'dev', account: { id: 'c:dev' } };
const ANA = { sid: 'dev', mode: 'dev', account: { id: 'c:ana' } };
const heard = [];                          // what the apps were asked
const GRANT = { calc: 'ab'.repeat(32), write: 'Wg_'.repeat(10) };
const app = http.createServer(async (req, res) => {
  const parts = [];
  for await (const chunk of req) parts.push(chunk);
  const body = Buffer.concat(parts);
  const url = new URL(req.url, 'http://x');
  heard.push({ method: req.method, path: url.pathname, search: url.search, headers: req.headers, body });
  const say = (status, value, headers = {}) => { res.writeHead(status, { 'Content-Type': 'application/json', ...headers }); res.end(JSON.stringify(value)); };
  if (/\/visits$/.test(url.pathname)) return say(200, { view_grant: url.pathname.includes('/docs/') ? GRANT.write : GRANT.calc, secret: 'not for the page' });
  if (url.pathname.endsWith('/closed')) return say(401, { error: { code: 'unauthorized' } });
  if (url.pathname.endsWith('/assets/a1')) {
    const all = Buffer.from('0123456789');
    const m = /^bytes=(\d+)-(\d+)$/.exec(req.headers.range || '');
    if (m) { res.writeHead(206, { 'Content-Type': 'image/png', 'Content-Range': `bytes ${m[1]}-${m[2]}/10`, 'Set-Cookie': 'theirs=1' }); return res.end(all.subarray(Number(m[1]), Number(m[2]) + 1)); }
    res.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': '10', 'Set-Cookie': 'theirs=1', Server: 'x' });
    return res.end(all);
  }
  if (url.pathname.endsWith('/events')) { res.writeHead(200, { 'Content-Type': 'text/event-stream' }); res.write('data: one\n\n'); return undefined; }
  if (url.pathname.endsWith('/away')) { res.writeHead(303, { Location: 'https://elsewhere.example/' }); return res.end(); }
  return say(req.method === 'POST' ? 201 : 200, { ok: true, etag: req.headers['if-match'] || null }, { ETag: '"7"' });
});

let proxy;
let beetle;
let base = '';
let data = '';
let who = ME;
before(async () => {
  await new Promise((done) => { app.listen(0, '127.0.0.1', done); });
  const at = `http://127.0.0.1:${app.address().port}`;
  data = fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-suite-test-'));
  Object.assign(process.env, { BEETLE_DATA: data, BEETLE_DEV_APP_TOKENS: JSON.stringify({ write: 'write-token', calc: 'calc-token' }), SILICON_WRITE_BACKEND_URL: at, SILICON_CALC_BACKEND_URL: at });
  delete process.env.BEETLE_DEV;
  proxy = await import('../server/suite-proxy.js');
  beetle = http.createServer(async (req, res) => {
    const name = /^\/api\/open\/suite\/([^/?]+)/.exec(req.url)?.[1] || '';
    try { await proxy.pass({ session: who, params: { app: name }, req, res }); } catch (e) {
      if (!res.headersSent) { res.writeHead(e.status || 500, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ code: e.code, message: e.message, details: e.details })); } else res.destroy();
    }
  });
  await new Promise((done) => { beetle.listen(0, '127.0.0.1', done); });
  base = `http://127.0.0.1:${beetle.address().port}/api/open/suite`;
});
after(async () => {
  for (const s of [beetle, app]) { s.closeAllConnections?.(); await new Promise((done) => { s.close(done); }); }
  fs.rmSync(data, { recursive: true, force: true });
});
// The path exactly as written: fetch would tidy up `..` before sending it.
const raw = (url) => new Promise((ok, no) => { const u = new URL(base); http.get({ host: u.hostname, port: u.port, path: url }, (res) => { res.resume(); ok(res.statusCode); }).on('error', no); });

test('only an address under the app’s own /v1, whatever way it is written', async () => {
  for (const good of ['v1/docs/d_1', 'v1/docs/d_1/export', 'v1/a%20b', 'v1/files/a..b']) assert.equal(proxy.upstreamPath(good), good);
  for (const no of ['', 'v1', 'v1/', 'v2/docs', 'internal/x', 'v1/../admin', 'v1/%2e%2e/admin', 'v1/.%2E/admin', 'v1/./x', 'v1//x', 'v1/a%2f..%2fb', 'v1/a%5cb', 'v1/a\\b', 'v1/a%00']) assert.equal(proxy.upstreamPath(no), null, no);
  const before = heard.length;
  assert.equal(await raw('/api/open/suite/write/v1/%2e%2e/admin'), 400);
  assert.equal(await raw('/api/open/suite/drive/v1/docs'), 400);
  assert.equal(await raw('/api/open/suite/constructor/v1/docs'), 400);
  assert.equal(heard.length, before, 'nothing reached an app');
});

test('goes on as the carbon: their token, the request’s own headers, and nothing that signs in to Beetle', async () => {
  const res = await fetch(`${base}/write/v1/docs/d_1?view=full`, { method: 'PATCH', headers: { 'Content-Type': 'application/json', 'If-Match': '"3"', Cookie: 'beetle_sid=secret', Authorization: 'Bearer from-the-page', 'X-Write-View-Grants': 'made-up', 'X-Forwarded-For': '1.2.3.4' }, body: '{"title":"Plan"}' });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true, etag: '"3"' });
  assert.equal(res.headers.get('etag'), '"7"');
  assert.equal(res.headers.get('cache-control'), 'private, no-store');
  assert.match(res.headers.get('content-security-policy'), /^sandbox; default-src 'none'/);
  const asked = heard.at(-1);
  assert.deepEqual([asked.method, asked.path, asked.search, asked.body.toString()], ['PATCH', '/v1/docs/d_1', '?view=full', '{"title":"Plan"}']);
  assert.equal(asked.headers.authorization, 'Bearer write-token');
  for (const h of ['cookie', 'x-write-view-grants', 'x-forwarded-for', 'origin']) assert.equal(asked.headers[h], undefined, h);
});

test('bytes: part of a file, its headers, and none of the app’s cookies', async () => {
  const all = await fetch(`${base}/write/v1/assets/a1`);
  assert.equal(await all.text(), '0123456789');
  assert.deepEqual(['content-length', 'content-type', 'cache-control', 'set-cookie', 'server'].map((h) => all.headers.get(h)), ['10', 'image/png', 'private, max-age=86400', null, null]);
  const some = await fetch(`${base}/write/v1/assets/a1`, { headers: { Range: 'bytes=2-4' } });
  assert.deepEqual([some.status, some.headers.get('content-range'), await some.text()], [206, 'bytes 2-4/10', '234']);
});

test('a big upload is passed on as it comes', async () => {
  const big = Buffer.alloc(3e6, 7);
  const res = await fetch(`${base}/calc/v1/imports`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream', 'X-Filename': 'orders.xlsx' }, body: big });
  assert.equal(res.status, 201);
  assert.ok(heard.at(-1).body.equals(big));
  assert.equal(heard.at(-1).headers['x-filename'], 'orders.xlsx');
});

test('a stream of changes arrives while it is still open', async () => {
  const stop = new AbortController();
  const res = await fetch(`${base}/calc/v1/sheets/s1/events`, { headers: { Accept: 'text/event-stream' }, signal: stop.signal });
  const { value } = await res.body.getReader().read();
  assert.equal(new TextDecoder().decode(value), 'data: one\n\n');
  assert.equal(res.headers.get('x-accel-buffering'), 'no');
  stop.abort();
});

test('an app that sends the page somewhere else is not followed', async () => {
  const res = await fetch(`${base}/write/v1/away`, { redirect: 'manual' });
  assert.equal(res.status, 303);
  assert.equal(heard.at(-1).path, '/v1/away');
});

test('refused by the app: the answer says which app, so the page can offer to sign in again', async () => {
  const res = await fetch(`${base}/calc/v1/closed`);
  assert.equal(res.status, 401);
  const said = await res.json();
  assert.equal(said.details?.app, 'calc');
  assert.ok(said.details.state && said.details.state !== 'denied');
});

test('a document that asks for an email first: the receipt stays here and goes only with its own carbon’s requests', async () => {
  for (const [name, at, header] of [['write', 'docs/d_abc1', 'x-write-view-grants'], ['calc', 'sheets/abc1', 'x-calc-view-grants']]) {
    const res = await fetch(`${base}/${name}/v1/${at}/visits`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"email":"a@b.co"}' });
    assert.deepEqual([res.status, await res.text()], [200, '{"ok":true}'], 'the page never sees the receipt');
    await fetch(`${base}/${name}/v1/${at}`);
    assert.equal(heard.at(-1).headers[header], GRANT[name]);
    who = ANA;
    try { await fetch(`${base}/${name}/v1/${at}`); } finally { who = ME; }
    assert.equal(heard.at(-1).headers[header], undefined, 'someone else’s request carries none');
  }
});

test('a new name is on its card at once', async () => {
  const open = await import('../server/open.js');
  const link = 'https://write.teamofsilicons.com/d/d_named1';
  const asked = () => heard.filter((h) => h.method === 'GET' && h.path.endsWith('/docs/d_named1')).length;
  await open.cardFor(ME, link);
  await open.cardFor(ME, link);
  assert.equal(asked(), 1, 'a card is kept for a minute');
  assert.equal((await fetch(`${base}/write/v1/docs/d_named1`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: '{"title":"Harbour"}' })).status, 200);
  await open.cardFor(ME, link);
  assert.equal(asked(), 2, 'renamed: asked again');
});

test('only Write and Calc are passed on: Present lives on its own website', async () => {
  const before = heard.length;
  assert.equal((await fetch(`${base}/briefcase/v1/entries`)).status, 400);
  // What a deck still open in an older page is told, so that it loads itself again (web/open/suite/present.html).
  for (const path of ['present/v1/decks/d1', 'present/viewer-email']) {
    const r = await fetch(`${base}/${path}`);
    assert.equal(r.status, 403, path);
    assert.equal((await r.json()).code, 'email_required', path);
  }
  assert.equal(heard.length, before);
});
