// The sign-in ticket for a phone app's web view (server/routes-open.js): as before it leads to the
// viewer, and with { "to": "home" } to Beetle's Home page on its own (web/home.html). Once, within
// a minute, and never anywhere but one of those two pages.
// Run from the project folder: node --test test/
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ME = { id: 'c:dev', uuid: '00000000-0000-4000-8000-000000000000', display_name: 'Dev Carbon' };
const SESSION = { sid: 'dev', mode: 'dev', account: ME, tokens: {} };
const routes = {};
let data = '';

const PAGES = 'https://beetle.test';         // where the pages are; the ticket itself is good on the server
before(async () => {
  data = fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-home-ticket-test-'));
  Object.assign(process.env, { BEETLE_DATA: data, BEETLE_DEV: '1', BEETLE_FAKE_OMNI: '1', SILICON_BEETLE_URL: PAGES });
  const register = (await import('../server/routes-open.js')).default;
  register((method, pattern, fn, opts = {}) => { routes[`${method} ${pattern}`] = { fn, opts }; });
});
after(() => {
  fs.rmSync(data, { recursive: true, force: true });
  setTimeout(() => process.exit(0), 50).unref();
});

// Opens a ticket's path as a web view would: answers where it was sent.
function follow(ticketPath) {
  const u = new URL(ticketPath, 'http://beetle.test');
  let sent = null;
  const res = { writeHead(status, headers) { sent = { status, headers }; }, end() {} };
  routes['GET /auth/open'].fn({ req: { headers: {} }, res, query: Object.fromEntries(u.searchParams), secure: true });
  return sent;
}

test('a ticket without `to` is the viewer’s, as before', async () => {
  const t = await routes['POST /api/open/ticket'].fn({ session: SESSION, body: {} });
  assert.equal(t.path, `/auth/open?t=${t.ticket}`);
  assert.equal(t.expires_in, 60);
  assert.equal(t.to, undefined);
  const sent = follow(t.path);
  assert.equal(sent.status, 302);
  assert.equal(sent.headers.Location, `${PAGES}/open/`);
  assert.equal(follow(t.path).headers.Location, `${PAGES}/open/#expired=1`, 'once');
});

test('{ to: "home" } answers a path that signs the web view in and lands on the Home page alone', async () => {
  const t = await routes['POST /api/open/ticket'].fn({ session: SESSION, body: { to: 'home' } });
  assert.match(t.ticket, /^[\w-]{32}$/);
  assert.equal(t.path, `/auth/open?t=${t.ticket}&to=home`);
  assert.equal(t.to, 'home');
  assert.equal(t.expires_in, 60);
  const sent = follow(t.path);
  assert.equal(sent.status, 302);
  assert.equal(sent.headers.Location, `${PAGES}/home.html`);
  assert.equal(sent.headers['Cache-Control'], 'no-store');
  // Used: the same path again says it expired, on the Home page, which then asks the app for another.
  assert.equal(follow(t.path).headers.Location, `${PAGES}/home.html#expired=1`);
});

test('a ticket leads to one of Beetle’s own two pages, whatever the address says', async () => {
  const t = await routes['POST /api/open/ticket'].fn({ session: SESSION, body: { to: 'https://elsewhere.example/' } });
  assert.equal(t.path, `/auth/open?t=${t.ticket}`, 'anything but "home" is the viewer');
  assert.equal(follow(`${t.path}&to=https://elsewhere.example/`).headers.Location, `${PAGES}/open/`);
  assert.equal(follow('/auth/open?t=nope&to=home').headers.Location, `${PAGES}/home.html#expired=1`);
});

test('the page the ticket leads to exists, and is served as a page of its own', () => {
  const web = path.resolve(import.meta.dirname, '..', 'web');
  const page = fs.readFileSync(path.join(web, 'home.html'), 'utf8');
  assert.match(page, /src="\/homebare\.js"/);
  assert.ok(fs.existsSync(path.join(web, 'homebare.js')));
  assert.doesNotMatch(page, /app\.js/, 'not the web app: no list of chats, no way into the rest of Beetle');
});
