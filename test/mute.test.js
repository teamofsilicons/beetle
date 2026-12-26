// Muting a chat (server/mutes.js, server/rail.js, server/phone.js, server/live.js): the mark on the
// list's item, the route that sets it, that nothing is pushed for a muted chat while calls still
// ring, and that it is still muted after Beetle starts again.
// Run from the project folder: node --test test/
//
// Silicon DM is a small stand-in here (`fetch` is replaced), and pushes go to a stand-in for FCM.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const DM_API = 'https://backend.dm.test/api/v1';
const ME = { id: 'c:dev', uuid: '00000000-0000-4000-8000-000000000000', type: 'carbon', display_name: 'Dev Carbon' };
const BO = { id: 'c:bo', uuid: '11111111-0000-4000-8000-000000000000', type: 'carbon', display_name: 'Bo' };
const SESSION = { sid: 'dev', mode: 'dev', account: ME, tokens: {} };
const BO_CHAT = [BO.id, ME.id].sort().join('::');
const GROUP = 'g:club';
const PHONE = 'phone-0000-1111-2222';

const at = (s) => new Date(Date.UTC(2026, 11, 12, 10, 0, s)).toISOString();
const message = (cid, sender, text, s) => ({ 'message-id': `m${s}`, conversation_id: cid, sender, message: text, created_at: at(s), attachments: [], attachment_details: [], metadata: {}, history: [] });
const convs = [
  { id: BO_CHAT, participants: [BO, ME], unread_count: 2, created_at: at(0), updated_at: at(2), last_message: message(BO_CHAT, BO, 'Lunch?', 2) },
  { id: GROUP, participants: [BO, { ...BO, id: 'c:ev', uuid: '33333333-0000-4000-8000-000000000000' }, ME], group: { name: 'Club' }, unread_count: 5, created_at: at(0), updated_at: at(3), last_message: message(GROUP, BO, 'In the group', 3) },
];
const answer = (status, data) => new Response(JSON.stringify(status < 400 ? { type: 'ok', data } : { data: { error: data } }), { status, headers: { 'Content-Type': 'application/json' } });
async function dmStandIn(url) {
  const p = new URL(url).pathname.replace(/^\/api\/v1/, '');
  if (p === '/conversations') return answer(200, { items: convs, next_cursor: null });
  if (p === '/invitations' || p === '/chat-invitations') return answer(200, { items: [] });
  const one = /^\/conversations\/([^/]+)$/.exec(p);
  const c = one && convs.find((x) => x.id === decodeURIComponent(one[1]));
  return c ? answer(200, c) : answer(404, { code: 'not_found', message: `The stand-in has no ${p}.` });
}

let rail;
let mutes;
let phone;
let push;
let working;
let records;
let data = '';
let realFetch;
const pushed = [];
const routes = {};
const tick = (ms = 20) => new Promise((r) => { setTimeout(r, ms); });
const itemOf = async (key) => (await rail.view(SESSION)).items.find((i) => i.key === key);
const fails = async (fn, status) => {
  try { await fn(); } catch (e) { assert.equal(e.status, status, e.message); return e; }
  return assert.fail(`expected ${status}`);
};
const from = (key, id) => phone.onFeed(ME.id, keeper, { type: 'message', cid: key.startsWith('c:') ? key.slice(2) : null, key, entry: { id, role: key.startsWith('s:') ? 'silicon' : 'other', text: 'Hi', at: at(30) } });
const keeper = { unread: new Map() };

before(async () => {
  data = fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-mute-test-'));
  Object.assign(process.env, { BEETLE_DATA: data, SILICON_DM_BACKEND_URL: new URL(DM_API).origin, BEETLE_DEV: '1', BEETLE_FAKE_OMNI: '1', BEETLE_DEV_APP_TOKENS: JSON.stringify({ dm: 'dev.dm.token' }) });
  realFetch = globalThis.fetch;
  globalThis.fetch = dmStandIn;
  records = await import('../server/records.js');
  mutes = await import('../server/mutes.js');
  rail = await import('../server/rail.js');
  push = await import('../server/push.js');
  phone = await import('../server/phone.js');
  working = await import('../server/live.js');
  records.saveSpec({ handle: 'scout', id: 'si:scout', uuid: '00000000-0000-4000-8000-00000000005c', displayName: 'Scout', owner: ME.id, stage: 'deployed' }, { create: true });
  records.changeHome(BO.id, {});          // Bo uses this Beetle: his chat lists itself
  (await import('../server/carbons.js')).refresh();
  rail.register((method, pattern, fn) => { routes[`${method} ${pattern}`] = fn; });
  await rail.refresh(SESSION);
  await rail.add(SESSION, GROUP);
  push.standInFor((m) => { pushed.push(m); return 'sent'; });
  phone.register(SESSION, PHONE, { name: 'Pixel 9', tz: 'Asia/Kolkata', push: 'token-aaaaaaaaaaaaaaaaaaaaaaaaaaaa', can: { notify: true } });
});
after(() => {
  push.standInFor(null);
  globalThis.fetch = realFetch;
  fs.rmSync(data, { recursive: true, force: true });
  setTimeout(() => process.exit(0), 50).unref();      // the kept feed's timers are not this test's to wait for
});

test('nothing is muted to begin with: no item says so, and every unread message counts', async () => {
  const v = await rail.view(SESSION);
  assert.deepEqual(v.items.map((i) => i.key), [`c:${GROUP}`, `c:${BO_CHAT}`, 's:scout'], 'an empty silicon follows real messages');
  assert.ok(v.items.every((i) => !('muted' in i)), 'the field is absent, never false');
  assert.equal(v.unread, 7);
});

test('PUT /api/rail/<key>/mute: a silicon, a person and a group; the item carries muted: true and the list is told', async () => {
  const told = [];
  await tick(50);                           // the list’s own refresh from before says so too: not what is counted here
  const stop = rail.watch((carbon) => told.push(carbon));
  const put = (key, body) => routes['PUT /api/rail/:key/mute']({ session: SESSION, params: { key: encodeURIComponent(key) }, body });
  assert.deepEqual(await put('s:scout', { muted: true }), { ok: true, muted: true });
  assert.deepEqual(told, [ME.id], 'the feed hears the list changed, and sends the item again in a rail event');
  assert.deepEqual(await put(`c:${GROUP}`, { muted: true }), { ok: true, muted: true });
  assert.deepEqual(await put(`c:${BO_CHAT}`, { muted: true }), { ok: true, muted: true });
  assert.deepEqual(await put(`c:${BO_CHAT}`, { muted: true }), { ok: true, muted: true }, 'twice changes nothing');
  assert.equal(told.length, 3);
  stop();

  assert.equal((await itemOf('s:scout')).muted, true);
  const group = await itemOf(`c:${GROUP}`);
  assert.equal(group.muted, true);
  assert.equal(group.unread, 5, 'its unread count is still on the item');
  assert.equal((await itemOf(`c:${BO_CHAT}`)).request, undefined, 'an incoming message remains a normal chat');
  assert.equal((await rail.view(SESSION)).unread, 0, 'and none of it counts in the list’s total');

  assert.deepEqual(await put(`c:${BO_CHAT}`, { muted: false }), { ok: true, muted: false });
  assert.equal('muted' in (await itemOf(`c:${BO_CHAT}`)), false);
  assert.equal((await rail.view(SESSION)).unread, 2);
});

test('only a chat of the list can be muted, and only with true or false', async () => {
  await fails(() => rail.mute(SESSION, 'c:c:nobody::c:dev', true), 404);
  await fails(() => rail.mute(SESSION, 's:nobody', true), 404);
  await fails(() => rail.mute(SESSION, 'x', true), 404);
  await fails(() => rail.mute(SESSION, 's:scout', 'yes'), 400);
  await fails(() => rail.mute(SESSION, 's:scout', undefined), 400);
  assert.equal(mutes.muted(ME.id, 'c:c:nobody::c:dev'), false);
});

test('a muted chat is never pushed to the phone; the others are, and calls still ring', async () => {
  pushed.length = 0;
  from(`c:${GROUP}`, 'dm-1');
  from('s:scout', 'turn-1');
  await tick();
  assert.deepEqual(pushed, [], 'neither FCM nor APNs is asked for a muted chat');
  from(`c:${BO_CHAT}`, 'dm-2');
  await tick();
  assert.deepEqual(pushed.map((m) => [m.data.type, m.data.key]), [['message', `c:${BO_CHAT}`]]);
  phone.onFeed(ME.id, keeper, { type: 'call.ring', call: { ringid: 'rg_1', expires_in_ms: 30000, from: { id: 'si:scout', name: 'Scout' } } });
  await tick();
  assert.equal(pushed.at(-1).data.type, 'call', 'a call from a muted silicon still rings');
});

test('a push held while they are at the computer is dropped if the chat is muted meanwhile', async () => {
  const feed = await import('../server/feed.js');
  const fr = {};
  feed.register((method, pattern, fn) => { fr[`${method} ${pattern}`] = fn; });
  const req = { on: (name, fn) => { if (name === 'close') req.close = fn; } };
  const res = { writeHead() {}, on() {}, write() {}, destroy() {}, destroyed: false };
  fr['GET /api/feed']({ session: SESSION, query: { tab: 'tab-1' }, req, res });
  await tick(80);
  const said = (here) => fr['POST /api/feed/:tab/here']({ session: SESSION, params: { tab: 'tab-1' }, body: { here } });
  said(true);
  pushed.length = 0;
  from(`c:${BO_CHAT}`, 'dm-3');
  await tick();
  assert.equal(pushed.length, 0, 'held: they are at the computer');
  rail.mute(SESSION, `c:${BO_CHAT}`, true);
  said(false);
  await tick();
  assert.deepEqual(pushed.filter((m) => m.data.type === 'message'), [], 'muted before they left: never pushed');
  rail.mute(SESSION, `c:${BO_CHAT}`, false);
  req.close();
});

test('a muted silicon’s work is not followed on a lock screen', () => {
  const token = 'd'.repeat(64);
  assert.deepEqual(working.follow(SESSION, 's:scout', { token }), { ok: true, push: false, muted: true });
  assert.equal(working.following(ME.id, 'scout'), false);
  rail.mute(SESSION, 's:scout', false);
  assert.equal(working.follow(SESSION, 's:scout', { token }).muted, undefined);
  assert.equal(working.following(ME.id, 'scout'), true);
  working.unfollow(SESSION, 's:scout');
  rail.mute(SESSION, 's:scout', true);
});

test('it survives a restart: kept in data/mutes, read again by a Beetle that just started', async () => {
  const kept = JSON.parse(fs.readFileSync(path.join(data, 'mutes', 'c_dev.json'), 'utf8'));
  assert.deepEqual(Object.keys(kept.keys).sort(), [`c:${GROUP}`, 's:scout'].sort());
  assert.ok(Object.values(kept.keys).every((v) => !Number.isNaN(Date.parse(v))));
  mutes.forgetForTests();                 // as if Beetle had just started: nothing in memory
  assert.equal(mutes.muted(ME.id, 's:scout'), true);
  assert.equal(mutes.muted(ME.id, `c:${GROUP}`), true);
  assert.equal(mutes.muted(ME.id, `c:${BO_CHAT}`), false);
  assert.equal((await itemOf(`c:${GROUP}`)).muted, true);
  pushed.length = 0;
  from(`c:${GROUP}`, 'dm-9');
  await tick();
  assert.equal(pushed.length, 0);
});

test('a chat taken off the list is heard again when it is added back', async () => {
  rail.remove(SESSION, `c:${GROUP}`);
  assert.equal(mutes.muted(ME.id, `c:${GROUP}`), false);
  const back = await rail.add(SESSION, GROUP);
  assert.equal('muted' in back, false);
});

test('a silicon can be pinned, hidden without removing it, and restored', async () => {
  rail.pin(SESSION, 's:scout', { pinned: true });
  assert.equal((await rail.view(SESSION)).items[0].key, 's:scout');
  rail.hide(SESSION, 's:scout', true);
  assert.equal(await itemOf('s:scout'), undefined);
  assert.deepEqual((await rail.view(SESSION)).hidden.map((i) => i.key), ['s:scout']);
  rail.hide(SESSION, 's:scout', false);
  assert.ok((await itemOf('s:scout')).muted);
});
