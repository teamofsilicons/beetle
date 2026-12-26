// Beetle in two halves: its pages on one address, its server on another, and what may pass between them.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createHost } from './standins/host.js';
import { createPages } from './standins/pages.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BACKEND = 'https://backend.beetle.example';
let host; let pages; let own;
before(async () => {
  [host, pages] = await Promise.all([createHost({ silicons: ['scout'] }), createPages()]);
  own = await createPages({ 'beetle-backend-url': BACKEND, 'write-backend-url': 'https://write.example', 'present-url': 'https://present.example' });
});
after(() => Promise.all([host.close(), pages.close(), own.close()]));
const get = async (at, where, headers = {}) => { const r = await fetch(at.url + where, { redirect: 'manual', headers }); return { status: r.status, headers: r.headers, text: await r.text() }; };

test('a page is told the addresses that aren’t the usual ones, and its policy names them', async () => {
  const usual = await get(pages, '/open/');
  assert.deepEqual(JSON.parse(/name="beetle-addresses" content="([^"]*)"/.exec(usual.text)[1].replaceAll('&quot;', '"')), { 'beetle-url': pages.url });
  assert.match(usual.text, /https:\/\/backend\.beetle\.teamofsilicons\.com/);
  const at = await get(own, '/open/');
  assert.deepEqual(JSON.parse(/name="beetle-addresses" content="([^"]*)"/.exec(at.text)[1].replaceAll('&quot;', '"')), { 'beetle-url': own.url, 'beetle-backend-url': BACKEND, 'present-url': 'https://present.example', 'write-backend-url': 'https://write.example' });
  assert.match((await get(own, '/open/suite/write.html')).text, /connect-src[^"]*https:\/\/backend\.beetle\.example[^"]*wss:\/\/write\.example/);
  for (const page of ['/', '/get', '/open/', '/home.html', '/open/stage.html', '/open/suite/write.html', '/open/suite/calc.html', '/open/suite/present.html']) {
    const { status, text } = await get(own, page, { cookie: 'beetle_in=1' });
    assert.equal(status, 200, page);
    assert.ok(!/\{\{\w+\}\}/.test(text), `${page} has something unfilled`);
  }
});

test('the front page is the site’s, or the app for whoever the app says is signed in', async () => {
  assert.match((await get(pages, '/')).text, /Go to bed\./);
  assert.match((await get(pages, '/', { cookie: 'a=b; beetle_in=1' })).text, /src="\/app\.js/);
  assert.match((await get(pages, '/signin')).text, /src="\/app\.js/);
});

test('the pages answer nothing of the server’s, and the server no page', async () => {
  for (const at of ['/api/me', '/auth/callback?code=1', '/android/Beetle.apk', '/server/config.js', '/..%2fserver%2fconfig.js', '/nothing.js']) assert.equal((await get(pages, at)).status, 404, at);
  assert.equal((await fetch(`${pages.url}/`, { method: 'POST' })).status, 405);
  for (const at of ['/', '/app.js', '/get', '/open/', '/all-features', '/index.html']) {
    const r = await get(host, at);
    assert.equal(r.status, 404, at);
    assert.match(r.headers.get('content-type'), /json/);
    assert.ok(r.text.includes(host.page), 'it says where the pages are');
  }
});

test('only Beetle’s own pages may ask the server for something from a browser', async () => {
  const ask = (Origin, more = {}) => fetch(`${host.url}/api/me`, { headers: { Origin }, ...more });
  const ours = await ask(host.page);
  assert.deepEqual([ours.headers.get('access-control-allow-origin'), ours.headers.get('access-control-allow-credentials'), ours.headers.get('vary')], [host.page, 'true', 'Origin']);
  const first = await ask(host.page, { method: 'OPTIONS', headers: { Origin: host.page, 'Access-Control-Request-Method': 'PATCH', 'Access-Control-Request-Headers': 'content-type,if-match' } });
  assert.equal(first.status, 204);
  assert.match(first.headers.get('access-control-allow-methods'), /PATCH/);
  assert.match(first.headers.get('access-control-allow-headers'), /if-match/);
  for (const no of ['https://evil.example', 'null', host.url, `${host.page}.evil.example`, 'https://write.teamofsilicons.com']) {
    assert.equal((await ask(no)).headers.get('access-control-allow-origin'), null, no);
    assert.equal((await ask(no, { method: 'OPTIONS' })).status, 404, no);
    const change = await fetch(`${host.url}/api/open/ticket`, { method: 'POST', headers: { Origin: no, 'Content-Type': 'application/json' }, body: '{}' });
    assert.equal(change.status, 403, no);
  }
  assert.equal((await fetch(`${host.url}/api/open/ticket`, { method: 'POST', headers: { Origin: host.page, 'Content-Type': 'application/json' }, body: '{}' })).status, 200);
});

test('a sign-in comes back to the server and goes on to the pages', async () => {
  const r = await get(host, '/auth/callback?state=none&code=x');
  assert.equal(r.status, 302);
  assert.ok(r.headers.get('location').startsWith(`${host.page}/signin?signin_error=`), r.headers.get('location'));
});

test('what Vercel is given: files, one function with all it needs, and the addresses read as it runs', async () => {
  const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-pages-')), 'output');
  execFileSync(process.execPath, [path.join(root, 'pages/build.mjs'), out], { stdio: 'pipe' });
  const func = path.join(out, 'functions/pages.func');
  const { handler } = JSON.parse(fs.readFileSync(path.join(func, '.vc-config.json'), 'utf8'));
  for (const no of ['static/index.html', 'static/android', 'static/macos', 'static/windows', 'static/ios']) assert.ok(!fs.existsSync(path.join(out, no)), no);
  // It runs from its own folder alone, with what the project's environment says.
  process.env.SILICON_BEETLE_BACKEND_URL = BACKEND;
  const { default: answer } = await import(pathToFileURL(path.join(func, handler)).href);
  delete process.env.SILICON_BEETLE_BACKEND_URL;
  const server = http.createServer(answer).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const at = { url: `http://127.0.0.1:${server.address().port}` };
  for (const page of ['/', '/signin', '/get', '/guides', '/blog', '/all-features', '/open/', '/home.html', '/sitemap.xml', '/build.json']) assert.equal((await get(at, page, { accept: 'text/html' })).status, 200, page);
  assert.ok((await get(at, '/signin')).text.includes(BACKEND));
  assert.equal((await get(at, '/pfp/a.png')).status, 404, 'a photo is the backend’s');
  // Whatever a page of it names is a file or an answer of the function.
  for (const [, to] of (await get(at, '/signin')).text.matchAll(/(?:src|href)="(\/[^"?#]+)/g)) assert.ok(fs.existsSync(path.join(out, 'static', to)) || (await get(at, to)).status === 200, to);
  server.closeAllConnections(); server.close();
  fs.rmSync(path.dirname(out), { recursive: true });
});
