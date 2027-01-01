// What one open Beetle asks for while nobody touches it, and while somebody does (server/feed.js, server/rail.js,
// web/app.js, web/tabhost.js). Every request here is made for each open app, day and night: the limits are the point.
// Run from the project folder: node --test test/idle.test.js
//
// The server's part runs on simulated time against a stand-in for Silicon DM. The page's part is the real page in a
// browser whose timers run twenty times as fast; without a browser on this machine it is skipped.
import { test, before, beforeEach, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createDm } from './standins/dm.js';
import { createHost } from './standins/host.js';

const DM_API = 'https://api.dm.test/api/v1';
const ME = { id: 'c:dev', uuid: '00000000-0000-4000-8000-000000000000', display_name: 'Dev Carbon' };
const SESSION = { sid: 'dev', mode: 'dev', install: 'one', account: { ...ME, type: 'carbon' }, tokens: {} };
const APPS = { web: 'Mozilla/5.0 (Macintosh) Chrome/140 Safari/537', iphone: 'BeetleiOS/1.0 (iOS 26.1; iPhone18,1)', mac: 'BeetleMac/1.1.2 (macOS 27.0; Mac16,1)', windows: 'BeetleWindows/1.1.2', android: 'BeetleAndroid/1.13.2' };
const kindOf = (asked) => asked.replace(/\?.*/, '').replace(/conversations\/[^/]+/, 'conversations/:c').replace(/presence\/devices\/.+/, 'presence/devices/:d').replace(/presence\/(?!devices)[^/]+/, 'presence/:a');
const count = (list) => list.map(kindOf).reduce((n, k) => ({ ...n, [k]: (n[k] || 0) + 1 }), {});

function filled(dm) {
  for (const [id, name] of [['c:ana', 'Ana'], ['si:scout', 'Scout']]) dm.account({ id, display_name: name });
  dm.contact('c:ana', 'Ana');
  const ana = dm.direct('c:ana');
  const scout = dm.direct('si:scout');
  for (const [cid, who] of [[ana, 'c:ana'], [scout, 'si:scout']]) for (let i = 0; i < 6; i += 1) dm.put(cid, i % 2 ? who : ME.id, `Line ${i}`, new Date(Date.now() - (60 - i) * 60000).toISOString());
  return { ana, scout };
}

// ---------- the server ----------

const dm = createDm({ me: ME });
const { ana, scout } = filled(dm);
// Set before anything of the server's is loaded: it reads them as it is.
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-idle-test-'));
Object.assign(process.env, { BEETLE_DATA: data, DM_API_URL: DM_API, BEETLE_DEV: '1', BEETLE_FAKE_OMNI: '1', BEETLE_DEV_APP_TOKENS: JSON.stringify({ dm: 'dev.dm.token' }) });
const { browser } = await import('../server/interface-shot.js');
const routes = {};
const realFetch = globalThis.fetch;
const settle = async () => { for (let i = 0; i < 25; i += 1) await new Promise((r) => { setImmediate(r); }); };
async function pass(seconds) { for (let i = 0; i < seconds * 2; i += 1) { mock.timers.tick(500); await settle(); } }

before(async () => {
  globalThis.fetch = dm.fetch(DM_API);
  const records = await import('../server/records.js');
  records.saveSpec({ handle: 'scout', id: 'si:scout', uuid: '00000000-0000-4000-8000-00000000005c', displayName: 'Scout', owner: ME.id, stage: 'deployed' }, { create: true });
  const on = (method, p, fn) => { routes[`${method} ${p}`] = fn; };
  (await import('../server/feed.js')).register(on);
  (await import('../server/rail.js')).register(on);
  (await import('../server/routes-chat.js')).default(on);
  mock.timers.enable({ apis: ['setInterval', 'setTimeout', 'Date'], now: Date.now() });
});
// Everything is closed on simulated time, or Silicon DM's feed would be followed on for real.
const opened = new Set();
async function endMock() {
  for (const app of [...opened]) await app.close();
  mock.timers.reset();
}
after(async () => {
  await endMock();
  dm.stop();
  globalThis.fetch = realFetch;
  fs.rmSync(data, { recursive: true, force: true });
});

// One open Beetle: its feed, the chat it shows, and what it says of whoever is at it, as every app does.
function stream(route, params, query, agent) {
  const got = [];
  const req = { headers: { 'user-agent': agent }, on: (name, fn) => { if (name === 'close') req.close = fn; } };
  const res = { writeHead() {}, flushHeaders() {}, on() {}, write: (t) => { for (const l of t.split('\n')) if (l.startsWith('data: ')) got.push(JSON.parse(l.slice(6))); }, destroy() {}, destroyed: false };
  routes[route]({ session: SESSION, params, query, req, res });
  return { got, close: () => req.close() };
}
async function open(agent, cid) {
  const feed = stream('GET /api/feed', {}, { tab: 'tab-1', says: '1' }, agent);
  const chat = stream('GET /api/chats/:cid/events', { cid: encodeURIComponent(cid) }, {}, agent);
  let used = Date.now();
  const say = () => routes['POST /api/feed/:tab/here']({ session: SESSION, params: { tab: 'tab-1' }, body: { here: Date.now() - used < 600000, idle: Math.round((Date.now() - used) / 1000), speaks: true, front: true } });
  await settle();
  say();
  routes['POST /api/feed/:tab/focus']({ session: SESSION, params: { tab: 'tab-1' }, body: { cid } });
  const beat = setInterval(say, 30000);
  await settle();
  const app = {
    got: feed.got,
    typing: () => feed.got.filter((e) => e.type === 'typing').map((e) => e.on),
    touch: () => { used = Date.now(); say(); },
    async close() { if (!opened.delete(app)) return; clearInterval(beat); chat.close(); feed.close(); await pass(60); },
  };
  opened.add(app);
  return app;
}
beforeEach(async () => { for (const app of [...opened]) await app.close(); });

for (const [name, agent] of Object.entries(APPS)) test(`${name}: an open chat nobody touches costs Silicon DM next to nothing`, async () => {
  const app = await open(agent, ana);
  await pass(180);
  dm.asked.length = 0;
  await pass(300);
  const n = count(dm.asked);
  await app.close();
  const { 'GET /sync': waits = 0, ...others } = n;
  assert.ok(waits > 5 && waits <= 13, `the one long wait: ${waits} in five minutes`);
  for (const [route, times] of Object.entries(others)) assert.ok(/^GET \/(conversations|invitations|chat-invitations|chat-requests|contacts)$/.test(route) && times <= 1, `${route}: ${times} in five minutes`);
});

test('in a chat with their own silicon nobody is asked who is typing, also while they are there', async () => {
  const app = await open(APPS.web, scout);
  dm.asked.length = 0;
  for (let i = 0; i < 6; i += 1) { app.touch(); await pass(10); }
  await app.close();
  assert.equal(count(dm.asked)['GET /presence/:a'], undefined);
});

test('someone typing is seen while the carbon is there, and again as soon as they are back', async () => {
  const app = await open(APPS.web, ana);
  dm.presence.set('c:ana', 'typing');
  await pass(3);
  assert.deepEqual(app.typing(), [true]);
  dm.presence.delete('c:ana');
  await pass(3);
  assert.equal(app.typing().at(-1), false);
  await pass(200);
  // They stopped being looked for; the dots don't stay behind either.
  dm.presence.set('c:ana', 'typing');
  dm.asked.length = 0;
  await pass(20);
  assert.equal(count(dm.asked)['GET /presence/:a'], undefined);
  app.touch();
  await settle();
  assert.equal(app.typing().at(-1), true);
  await pass(200);
  assert.equal(app.typing().at(-1), false);
  // What the carbon types is said to the others in it.
  dm.asked.length = 0;
  await routes['POST /api/chats/:cid/typing']({ session: SESSION, params: { cid: encodeURIComponent(ana) }, body: { on: true } });
  await settle();
  assert.equal(count(dm.asked)['PUT /presence/devices/:d'], 1);
  dm.presence.clear();
  await app.close();
});

test('a request to chat is there at the latest after five minutes, and at once when they come back', async () => {
  const app = await open(APPS.mac, ana);
  await pass(60);
  const asks = (id) => app.got.some((e) => e.type === 'invitations' && e.items.some((i) => i.with?.id === id));
  // DM's old feed says nothing of a request.
  const silently = (id) => { const { emit } = dm; dm.account({ id }); dm.requests.set(id, { id, sender: id, status: 'pending', created_at: new Date().toISOString() }); return emit; };
  silently('c:zed');
  await pass(330);
  assert.ok(asks('c:zed'));
  await pass(400);
  silently('c:yan');
  await pass(30);
  assert.ok(!asks('c:yan'));
  app.touch();
  await pass(2);
  assert.ok(asks('c:yan'));
  await app.close();
});

test('a draft written on another device reaches the open page by itself', async () => {
  const app = await open(APPS.web, ana);
  await pass(5);
  const at = app.got.length;
  await routes['PUT /api/chats/:cid/chat/draft']({ session: SESSION, params: { cid: encodeURIComponent(ana) }, query: { account: ME.id }, body: { version: '', change: 'change-0001', draft: { text: 'From the phone' } } });
  await pass(1);
  const item = app.got.slice(at).filter((e) => e.type === 'rail').at(-1)?.item;
  assert.equal(item?.draftPreview, 'From the phone');
  assert.ok(item.draftVersion);
  await app.close();
});

// ---------- the page ----------

const FAST = 20;
const skip = browser() ? false : 'no browser on this machine';
test('the page nobody touches asks Beetle twice a minute, and still hears of a draft, a silicon and the Home', { skip, timeout: 90000 }, async () => {
  await endMock();
  globalThis.fetch = realFetch;
  const far = createDm({ me: ME });
  const chats = filled(far);
  const site = http.createServer(async (req, res) => {
    const parts = [];
    for await (const c of req) parts.push(c);
    const u = new URL(req.url, 'http://dm.test');
    const got = await far.answer(req.method, u.pathname, u.searchParams, parts.length ? JSON.parse(Buffer.concat(parts)) : null, req.headers);
    res.writeHead(got.status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(got.body));
  });
  await new Promise((r) => { site.listen(0, '127.0.0.1', r); });
  const host = await createHost({ silicons: ['scout'], env: { DM_API_URL: `http://127.0.0.1:${site.address().port}`, BEETLE_DEV_APP_TOKENS: '{"dm":"fake"}' } });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-idle-chrome-'));
  const chrome = spawn(browser(), ['--headless=new', '--no-sandbox', '--remote-debugging-port=0', `--user-data-dir=${dir}`, '--no-first-run', '--window-size=1300,900', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  let wrongs = () => '';
  const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
  const until = async (what, fn) => { for (let i = 0; i < 100; i += 1) { if (await fn()) return; await wait(100); } assert.fail(`never: ${what} ${wrongs()}`); };
  try {
    const at = await new Promise((r) => { let e = ''; chrome.stderr.on('data', (d) => { e += d; const m = /ws:\/\/([^/]+)\S+/.exec(e); if (m) r(m[1]); }); });
    const page = (await (await fetch(`http://${at}/json`)).json()).find((x) => x.type === 'page');
    const ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((r) => { ws.onopen = r; });
    let id = 0;
    const waiting = new Map();
    const asked = [];
    const wrong = [];
    wrongs = () => wrong.join('\n');
    const cdp = (method, params = {}) => new Promise((r) => { id += 1; waiting.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.id) { waiting.get(m.id)?.(m.result); return; }
      if (m.method === 'Runtime.exceptionThrown') wrong.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
      if (m.method === 'Network.requestWillBeSent' && m.params.request.url.startsWith(`${host.url}/api/`)) asked.push(`${m.params.request.method} ${new URL(m.params.request.url).pathname}`);
    };
    const evaluate = async (expression) => (await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result?.value;
    await cdp('Runtime.enable');
    await cdp('Network.enable');
    await cdp('Page.enable');
    await cdp('Emulation.setFocusEmulationEnabled', { enabled: true });
    // Only what repeats runs faster, and the clock it is measured by. The feed itself is real.
    await cdp('Page.addScriptToEvaluateOnNewDocument', { source: `{ const every = window.setInterval; const real = Date.now; const t0 = real(); Date.now = () => t0 + (real() - t0) * ${FAST}; window.setInterval = (fn, ms, ...a) => every(fn, ms / ${FAST}, ...a); }` });
    await cdp('Page.navigate', { url: `${host.url}/#/c/${encodeURIComponent(chats.ana)}` });
    await until('the chat', () => evaluate(`[...document.querySelectorAll('iframe')].some((f) => f.contentDocument?.body?.innerText.includes('Line 5') || f.dataset.away === undefined && f.contentWindow)`));
    await wait(5000);

    asked.length = 0;
    await wait(180000 / FAST);
    const n = count(asked);
    assert.ok((n['POST /api/feed/tab/here'] || 0) + Object.entries(n).filter(([k]) => k.endsWith('/here')).reduce((s, [, v]) => s + v, 0) <= 7, JSON.stringify(n));
    for (const [route, times] of Object.entries(n)) if (!route.endsWith('/here')) assert.ok(times <= 1, `${route}: ${times} in three minutes`);

    // Written on the phone, it is in the field here.
    const saved = await fetch(`${host.url}/api/chats/${encodeURIComponent(chats.ana)}/chat/draft?account=c:dev`, { method: 'PUT', headers: { 'Content-Type': 'application/json', Origin: host.url }, body: JSON.stringify({ version: '', change: 'change-0002', draft: { text: 'From the phone' } }) });
    assert.equal(saved.status, 200);
    await until('the draft in the list', () => evaluate(`document.body.innerText.includes('From the phone')`));
    await until('the draft was read', () => asked.some((a) => a.startsWith('GET ') && a.endsWith('/chat/draft')));

    // An account connected to the Home elsewhere: the page reads its Home again.
    asked.length = 0;
    const post = (p, body) => fetch(`${host.url}${p}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: host.url }, body: JSON.stringify(body) }).then((r) => r.json());
    const { step } = await post('/api/home/connect', { plugin: 'claude-code' });
    await post('/api/home/auth', { action: 'submit', account: step.account, step: step.id, code: 'x' });
    await until('the Home was read again', () => asked.includes('GET /api/home'));
    // And a silicon made elsewhere is in the list.
    asked.length = 0;
    const made = await post('/api/silicons', { handle: 'newcomer', displayName: 'Newcomer' });
    assert.equal(made.handle, 'newcomer', JSON.stringify(made));
    await until('the new silicon', () => evaluate(`document.body.innerText.includes('Newcomer')`));
    assert.ok(asked.includes('GET /api/silicons'));
    ws.close();
  } finally {
    chrome.kill();
    await new Promise((r) => { if (chrome.exitCode !== null || chrome.signalCode) r(); else chrome.once('exit', r); });
    await host.close();
    far.stop();
    site.closeAllConnections();
    site.close();
    // Chrome's own helpers can still be writing here after it has quit. What is left over is no fault of the page.
    try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch { /* the system clears its temporary folder */ }
  }
});
