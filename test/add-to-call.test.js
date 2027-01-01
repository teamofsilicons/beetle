// Adding people and silicons to a call that is on (POST /api/calls/:ringid/invite): who may be added, who can't
// be rung and why, and that a request tried again rings nobody twice.
// Run from the project folder: node --test test/
//
// No network: Silicon Ring and Silicon Accounts are a stand-in on this machine (standins/ring.js), and Silicon DM
// answers only who has an id.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createHost } from './standins/host.js';
import { createRing } from './standins/ring.js';

const KEY = 'add-to-call-key-0001';
const DELETED = new Set(['c:gone']);
const dm = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://dm.test');
  const id = u.searchParams.get('q');
  const there = u.pathname === '/api/v1/people/lookup' && /^c:(?!nobody)/.test(id || '');
  res.writeHead(there ? 200 : 404, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ data: there ? { id, type: 'carbon', uuid: `uuid-${id}`, display_name: id[2].toUpperCase() + id.slice(3), deleted: DELETED.has(id) } : { error: { code: 'not_found', message: 'No.' } } }));
});
let ring;
let host;
let data;
let sid;
const ask = async (method, route, body, headers = {}) => {
  const r = await fetch(host.url + route, { method, headers: { cookie: `beetle_sid=${sid}`, 'Content-Type': 'application/json', Origin: host.url, ...headers }, body: body && JSON.stringify(body) });
  return { status: r.status, body: await r.json() };
};
const add = (ringid, to, key = KEY) => ask('POST', `/api/calls/${ringid}/invite`, { to, key });
const rungBy = (call) => call.invitations.map((i) => [i.to.id, i.state]);
const invites = () => ring.asked.filter((a) => a.path.endsWith('/invite'));
let ringid;

before(async () => {
  await new Promise((done) => { dm.listen(0, '127.0.0.1', done); });
  ring = await createRing();
  const made = ring.signIns(['mac']);
  sid = made.sids.mac;
  for (const s of Object.values(made.sessions)) s.tokens.apps.dm = { access_token: 'stand-in-dm-token' };
  data = fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-add-to-call-'));
  fs.writeFileSync(path.join(data, 'sessions.json'), JSON.stringify(made.sessions), { mode: 0o600 });
  const start = { silicons: ['scout', 'juniper', 'fern', 'theirs'], data, env: { BEETLE_DEV: '0', BEETLE_OWNERS: 'c:dev', RING_API_URL: ring.url, ACCOUNTS_URL: ring.url, DM_API_URL: `http://127.0.0.1:${dm.address().port}/api/v1`, BEETLE_INTERFACE_ID: 'beetle-test' } };
  host = await createHost(start);
  // One silicon here is somebody else's, and not shared with them.
  await host.stop();
  const spec = path.join(data, 'records', 'silicons', 'theirs', 'spec.json');
  fs.writeFileSync(spec, JSON.stringify({ ...JSON.parse(fs.readFileSync(spec, 'utf8')), owner: 'c:else' }));
  await host.start();
});
after(async () => {
  dm.close();
  await host?.close();
  await ring?.close();
  fs.rmSync(data, { recursive: true, force: true });
});
beforeEach(async () => {
  ring.picksUp = true;
  ring.busy.clear();
  ring.asked.length = 0;
  ringid = (await ask('POST', '/api/silicons/scout/call', { client: 'web-1' })).body.call.ringid;
});

test('several at once: each is rung, and who can’t be is named with why, without stopping the others', async () => {
  ring.busy.add('si:juniper');
  const { status, body } = await add(ringid, ['si:fern', 'c:ana', 'si:juniper', 'c:nobody', 'c:gone', 'si:theirs', 'si:elsewhere', 'si:scout']);
  assert.equal(status, 200);
  assert.deepEqual(rungBy(body.call).sort(), [['c:ana', 'ringing'], ['si:fern', 'ringing'], ['si:juniper', 'busy'], ['si:scout', 'accepted']]);
  const why = Object.fromEntries(body.notRung.map((m) => [m.id, [m.name, m.code, m.message]]));
  assert.deepEqual(why, {
    'si:juniper': ['Juniper', 'busy', 'Juniper is on another call.'],
    'c:nobody': ['c:nobody', 'account_not_found', 'Nobody has the id c:nobody.'],
    'c:gone': ['Gone', 'account_deleted', 'Gone’s account was deleted.'],
    'si:theirs': ['si:theirs', 'not_invited', 'You have not been invited to si:theirs.'],
    'si:elsewhere': ['si:elsewhere', 'not_found', 'si:elsewhere is not on this host.'],
    'si:scout': ['Scout', 'conflict', 'Scout is already on this call.'],
  });
  const asked = invites().map((a) => a.body.to);
  for (const id of ['c:nobody', 'c:gone', 'si:theirs', 'si:elsewhere']) assert.ok(!asked.includes(id), `Ring is never asked to ring ${id}`);
});

test('tried again with the same key: nobody is rung twice, and the call is as it is by then', async () => {
  await add(ringid, ['si:fern', 'c:ana']);
  ring.declines(ringid, 'c:ana');
  ring.joins(ringid, 'si:fern');
  const again = await add(ringid, ['si:fern', 'c:ana']);
  assert.deepEqual(again.body.notRung, []);
  assert.deepEqual(rungBy(again.body.call).sort(), [['c:ana', 'declined'], ['si:fern', 'accepted'], ['si:scout', 'accepted']]);
  const keys = invites().map((a) => `${a.body.to} ${a.headers['idempotency-key']}`);
  assert.equal(keys.length, 4);
  assert.equal(new Set(keys).size, 2, 'one key each, the same both times');
  // Another press is another key: she is rung once more.
  const once = await add(ringid, ['c:ana'], `${KEY}-2`);
  assert.deepEqual(rungBy(once.body.call).filter(([id]) => id === 'c:ana').map(([, s]) => s), ['declined', 'ringing']);
});

test('nobody could be rung: still an answer, with all of them in it', async () => {
  const { status, body } = await add(ringid, ['c:nobody', 'si:theirs']);
  assert.equal(status, 200);
  assert.deepEqual(body.notRung.map((m) => m.id).sort(), ['c:nobody', 'si:theirs']);
  assert.equal(body.call.state, 'active');
});

test('a call that ended, one they left, or one that isn’t theirs is Ring’s error, whoever was to be added', async () => {
  await add(ringid, ['c:ana']);
  ring.joins(ringid, 'c:ana');
  await ask('POST', `/api/calls/${ringid}/leave`, {});
  assert.equal(ring.call(ringid).state, 'active', 'two are still on it: it goes on without them');
  for (const to of [['c:bo'], ['c:nobody']]) {
    const left = await add(ringid, to, `${KEY}-left`);
    assert.deepEqual([left.status, left.body.error.code], [403, 'not_participant']);
  }
  ring.leaves(ringid, 'c:ana');
  assert.equal(ring.call(ringid).state, 'ended');
  for (const to of [['c:bo'], ['c:nobody']]) {
    const over = await add(ringid, to, `${KEY}-over`);
    assert.deepEqual([over.status, over.body.error.code], [409, 'call_ended']);
  }
  const none = await add('ring_none', ['c:bo']);
  assert.deepEqual([none.status, none.body.error.code], [404, 'not_found']);
});

test('while it still rings, whoever placed it may add people', async () => {
  ring.picksUp = false;
  const id = (await ask('POST', '/api/silicons/fern/call', { client: 'web-1' })).body.call.ringid;
  const { body } = await add(id, ['c:ana']);
  assert.equal(body.call.state, 'ringing');
  ring.declines(id, 'si:fern');
  assert.equal(ring.call(id).state, 'ringing', 'she is still being rung');
});

test('what is no list of 1 to 20 ids is refused before Ring is asked', async () => {
  for (const to of [undefined, [], 'c:ana', ['ana'], ['c:dev'], Array.from({ length: 21 }, (_, i) => `c:p${i}`)]) assert.equal((await add(ringid, to)).status, 400, JSON.stringify(to));
  assert.equal(invites().length, 0);
});

test('apps are told it is there only where the person has Ring', async () => {
  assert.equal((await ask('GET', '/api/chat/features')).body.addToCall, true);
  const was = fs.readFileSync(path.join(data, 'sessions.json'), 'utf8');
  const bare = JSON.parse(was);
  const other = 'f'.repeat(48);
  bare[other] = { mode: 'interface', account: bare[sid].account, tokens: { apps: {} } };
  await host.stop();
  fs.writeFileSync(path.join(data, 'sessions.json'), JSON.stringify(bare));
  await host.start();
  const r = await fetch(`${host.url}/api/chat/features`, { headers: { cookie: `beetle_sid=${other}` } });
  assert.equal(r.status, 200);
  assert.equal('addToCall' in await r.json(), false);
});
