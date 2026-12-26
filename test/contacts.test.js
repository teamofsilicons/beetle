// Contacts and requests: someone who is not in the carbon's contacts and writes for the first time
// waits in Requests, whoever is saved comes straight through, and accepting offers to save them.
// Run from the project folder: node --test test/contacts.test.js
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createDm } from './standins/dm.js';

const DM_API = 'https://backend.dm.test/api/v1';
const ME = { id: 'c:dev', uuid: '00000000-0000-4000-8000-000000000000', display_name: 'Dev Carbon' };
const SESSION = { sid: 'dev', mode: 'dev', account: { ...ME }, tokens: {} };
const dm = createDm({ me: ME });
const routes = [];
const enc = encodeURIComponent;
const told = [];
let data = '';
let realFetch;
let feed;
let rail;
let contacts;
let stop;

async function call(method, url, body = {}) {
  const u = new URL(url, 'http://beetle');
  for (const r of routes) {
    if (r.method !== method) continue;
    const hit = new RegExp(`^${r.path.replace(/:(\w+)/g, '(?<$1>[^/]+)')}$`).exec(u.pathname);
    if (hit) return r.handler({ session: SESSION, params: hit.groups || {}, query: Object.fromEntries(u.searchParams), body });
  }
  throw new Error(`no route ${method} ${url}`);
}
const until = async (fn, what) => {
  for (let i = 0; i < 300; i += 1) { const v = await fn(); if (v) return v; await new Promise((done) => { setTimeout(done, 10); }); }
  return assert.fail(`never happened: ${what}`);
};
const view = () => rail.view(SESSION, { cached: true });
const listed = async (cid) => (await view()).items.some((i) => i.cid === cid);
const request = async (cid) => (await view()).invitations.find((i) => i.id === cid) || null;

before(async () => {
  data = fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-contacts-test-'));
  Object.assign(process.env, { BEETLE_DATA: data, SILICON_DM_BACKEND_URL: new URL(DM_API).origin, BEETLE_DEV: '1', BEETLE_FAKE_OMNI: '1', BEETLE_DEV_APP_TOKENS: JSON.stringify({ dm: 'dev.dm.token' }) });
  realFetch = globalThis.fetch;
  globalThis.fetch = dm.fetch(DM_API);
  for (const [id, name] of [['c:bo', 'Bo Chen'], ['c:cy', 'Cy'], ['c:di', 'Di'], ['c:eve', 'Eve'], ['c:fay', 'Fay'], ['c:gus', 'Gus'], ['si:sol', 'Sol']]) dm.account({ id, display_name: name });
  dm.contact('c:bo', 'Bo from work');
  dm.put(dm.direct('c:bo'), 'c:bo', 'Lunch?');
  dm.put(dm.direct('c:cy'), 'c:cy', 'Hi, we met on the train');
  dm.put(dm.direct('c:di'), 'c:dev', 'Hello Di');           // the carbon wrote first, from another DM app
  dm.put(dm.direct('c:di'), 'c:di', 'Hello you');
  dm.group('g:trip', 'Trip', ['c:gus']);
  dm.put('g:trip', 'c:gus', 'Welcome');
  for (const file of ['routes-chat', 'routes-social']) (await import(`../server/${file}.js`)).default((method, p, handler) => routes.push({ method, path: p, handler }));
  feed = await import('../server/feed.js');
  rail = await import('../server/rail.js');
  contacts = await import('../server/contacts.js');
  await rail.refresh(SESSION);
  stop = feed.keep(SESSION, 'phone', (e) => told.push(e));
  await until(() => dm.asked.some((x) => x.startsWith('GET /sync?wait')), 'the feed follows DM');
});
after(async () => {
  stop?.();
  dm.stop();
  globalThis.fetch = realFetch;
  setTimeout(() => process.exit(process.exitCode || 0), 50).unref();
  fs.rmSync(data, { recursive: true, force: true });
});

test('contacts, people the carbon wrote to and groups come straight through; a stranger waits in Requests', async () => {
  assert.equal(await listed(dm.direct('c:bo')), true);
  assert.equal(await listed(dm.direct('c:di')), true);
  assert.equal(await listed('g:trip'), true);
  const cy = dm.direct('c:cy');
  assert.equal(await listed(cy), false);
  const r = await request(cy);
  assert.deepEqual([r.kind, r.cid, r.title, r.with.id, r.preview, r.unread], ['request', cy, 'Cy', 'c:cy', 'Hi, we met on the train', 1]);
  assert.equal((await view()).elsewhere, 0);                // counted in Requests, not as unread elsewhere
});

test('a saved contact is called what the carbon saved them as', async () => {
  const bo = dm.direct('c:bo');
  assert.equal((await view()).items.find((i) => i.cid === bo).title, 'Bo from work');
  assert.equal((await call('GET', `/api/chats/${enc(bo)}/chat?peek=1`)).entries[0].from.name, 'Bo from work');
  assert.equal((await call('GET', `/api/chats/${enc(bo)}`)).title, 'Bo from work');
});

test('a stranger’s first message lands in Requests live, can be read there, and rings no phone', async () => {
  told.length = 0;
  const eve = dm.direct('c:eve');
  dm.say(eve, 'c:eve', 'Hello, is this Dev?');
  const ev = await until(() => told.find((e) => e.type === 'invitations' && e.items.some((i) => i.id === eve)), 'the request is told');
  assert.equal(ev.items.find((i) => i.id === eve).preview, 'Hello, is this Dev?');
  assert.equal(told.some((e) => e.type === 'message' || (e.type === 'rail' && e.item.cid === eve)), false);
  // Reading it marks nothing read, so she is not told before the carbon answers.
  const page = await call('GET', `/api/chats/${enc(eve)}/chat?peek=1`);
  assert.equal(page.entries[0].text, 'Hello, is this Dev?');
  // Nor does an app that looks at it as at any chat: opened in the ordinary way, and on screen.
  await call('GET', `/api/chats/${enc(eve)}/chat`);
  const req = { headers: { 'user-agent': 'Chrome' }, on: (name, fn) => { if (name === 'close') req.close = fn; } };
  const res = { writeHead() {}, on() {}, write() {}, destroy() {}, destroyed: false };
  feed.register((method, p, handler) => { if (!routes.some((r) => r.method === method && r.path === p)) routes.push({ method, path: p, handler }); });
  routes.find((r) => r.path === '/api/feed').handler({ session: SESSION, query: { tab: 'page-of-the-test' }, req, res });
  await call('POST', '/api/feed/page-of-the-test/focus', { cid: eve });
  await new Promise((done) => { setTimeout(done, 80); });
  assert.equal(dm.asked.some((x) => x.includes(enc(eve)) && x.includes('receipts')), false);
  await call('POST', '/api/feed/page-of-the-test/focus', { cid: dm.direct('c:bo') });      // one of theirs is read, as ever
  await until(() => dm.asked.some((x) => x.includes(enc(dm.direct('c:bo'))) && x.includes('receipts')), 'a chat of theirs on screen is read');
  req.close();
  // What they write next goes on the same request.
  told.length = 0;
  dm.say(eve, 'c:eve', 'Eve, from the train');
  await until(async () => (await request(eve))?.preview === 'Eve, from the train', 'the request says the newest words');
  assert.equal(told.some((e) => e.type === 'message'), false);
});

test('accepting puts the chat in the list and offers to save them; saving gives them that name', async () => {
  const eve = dm.direct('c:eve');
  const got = await call('POST', `/api/chat-invitations/request/${enc(eve)}/accept`);
  assert.deepEqual([got.ok, got.chat.id, got.contact.id, got.contact.name], [true, eve, 'c:eve', 'Eve']);
  assert.equal(await listed(eve), true);
  assert.equal(await request(eve), null);
  const { contact } = await call('POST', '/api/contacts', { id: 'c:eve', name: 'Eve (train)' });
  assert.deepEqual([contact.id, contact.name], ['c:eve', 'Eve (train)']);
  assert.equal((await view()).items.find((i) => i.cid === eve).title, 'Eve (train)');
  assert.equal((await call('POST', '/api/contacts', { id: 'c:eve', name: 'Eve' })).contact.name, 'Eve');      // called something else
  assert.equal(dm.contacts.size, 2);
  assert.deepEqual((await call('GET', '/api/contacts')).items.map((c) => c.id), ['c:bo', 'c:eve']);
  await assert.rejects(call('POST', '/api/contacts', { id: 'nobody' }), (e) => e.status === 400);
  await assert.rejects(call('POST', '/api/contacts', { id: 'c:missing' }), (e) => e.status === 404);
});

test('declining takes the request away for good, and nothing is told to them', async () => {
  const cy = dm.direct('c:cy');
  assert.deepEqual(await call('POST', `/api/chat-invitations/request/${enc(cy)}/decline`), { ok: true });
  assert.equal(await request(cy), null);
  dm.say(cy, 'c:cy', 'Are you there?');
  await new Promise((done) => { setTimeout(done, 80); });
  await rail.refresh(SESSION);
  assert.equal(await request(cy), null);
  assert.equal(await listed(cy), false);
  assert.equal(dm.asked.some((x) => /^(DELETE|PUT|PATCH)/.test(x) && x.includes(enc(cy))), false);
});

test('someone saved while they wait comes through, and so does one the carbon answers elsewhere', async () => {
  const fay = dm.direct('c:fay');
  dm.say(fay, 'c:fay', 'Hi there');
  await until(() => request(fay), 'Fay waits');
  await call('POST', '/api/contacts', { id: 'c:fay' });
  assert.equal(await listed(fay), true);
  assert.equal(await request(fay), null);

  const sol = dm.direct('si:sol');
  dm.say(sol, 'si:sol', 'I can help with your garden');
  await until(() => request(sol), 'someone else’s silicon waits too');
  dm.say(sol, 'c:dev', 'Please do');                        // from another DM app
  dm.say(sol, 'si:sol', 'On it');
  await until(() => listed(sol), 'the chat the carbon wrote in is in the list');
  assert.equal(await request(sol), null);
});

test('a request Silicon DM itself holds back is answered there, and offers to save them too', async () => {
  dm.account({ id: 'c:hal', display_name: 'Hal' });
  const held = dm.ask('c:hal');
  await rail.refresh(SESSION);
  assert.equal((await request(held)).with.id, 'c:hal');
  const got = await call('POST', `/api/chat-invitations/request/${held}/accept`);
  assert.deepEqual([got.chat.id, got.contact.id, got.contact.name], [dm.direct('c:hal'), 'c:hal', 'Hal']);
});

test('when contacts can’t be read, everyone comes straight through', async () => {
  dm.fail = (method, p) => (p === '/contacts' ? { status: 503, code: 'down', message: 'Contacts are away.' } : null);
  const other = { ...SESSION, sid: 'dev2', account: { id: 'c:dev', uuid: ME.uuid } };
  // As after a restart: nothing is known of the contacts yet.
  const again = await import('../server/contacts.js?again').catch(() => null);
  assert.ok(again);
  assert.equal(again.readable(other), false);
  await again.read(other);
  assert.equal(again.readable(other), false);
  // The Beetle that had them keeps what it knew.
  await contacts.read(SESSION, { fresh: true });
  assert.equal(contacts.nameOf(SESSION, { id: 'c:bo' }), 'Bo from work');
  dm.fail = null;
});
