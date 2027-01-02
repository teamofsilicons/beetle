// Taking somebody off a call (POST /api/calls/:ringid/remove), and a call of a group that goes on without the
// carbon: their apps are told of it (`open` in the feed) and they can join it (POST /api/calls/:ringid/join).
// Run from the project folder: node --test test/
//
// No network: Silicon Ring and Silicon Accounts are a stand-in on this machine (standins/ring.js), and Silicon DM
// knows one group.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createHost } from './standins/host.js';
import { createRing } from './standins/ring.js';

const ME = 'c:dev';
const acct = (id) => ({ uuid: `uuid-${id}`, id, type: id.startsWith('si:') ? 'silicon' : 'carbon', display_name: id.replace(/^\w+:./, (x) => x.slice(-1).toUpperCase()) });
const members = [acct(ME), acct('c:ana'), acct('c:bo'), acct('si:scout')];
const dm = http.createServer((req, res) => {
  const id = decodeURIComponent(new URL(req.url, 'http://dm.test').pathname.split('/').pop());
  const view = id === 'g:team' ? { id, participants: members, group: { name: 'Team', members, pending_invitations: [], owners: [acct(ME)] } } : id === 'c:ana::c:dev' ? { id, participants: members.slice(0, 2) } : null;
  res.writeHead(view ? 200 : 404, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ data: view || { error: { code: 'not_found', message: 'No.' } } }));
});
const TEAM = `/api/chats/${encodeURIComponent('g:team')}/call`;
const env = () => ({ BEETLE_DEV: '0', BEETLE_OWNERS: ME, RING_API_URL: ring.url, ACCOUNTS_URL: ring.url, DM_API_URL: `http://127.0.0.1:${dm.address().port}/api/v1`, BEETLE_INTERFACE_ID: 'beetle-test' });
let ring;
let host;
let data;
let sid;
let page;
const ask = async (method, route, body) => {
  const r = await fetch(host.url + route, { method, headers: { cookie: `beetle_sid=${sid}`, 'Content-Type': 'application/json', Origin: host.url }, body: body && JSON.stringify(body) });
  return { status: r.status, body: await r.json() };
};
const ok = async (...a) => { const r = await ask(...a); assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body; };
const no = async (ringid, what, body = {}) => { const r = await ask('POST', `/api/calls/${ringid}/${what}`, body); return [r.status, r.body.error?.code]; };
const until = async (what, fn) => { for (let i = 0; i < 100; i++) { const v = fn(); if (v) return v; await new Promise((r) => { setTimeout(r, 30); }); } return assert.fail(`never: ${what}`); };
// A page, open: `open`, the calls it was last told they can join.
async function opened(tab = 'web-1') {
  const stop = new AbortController();
  const r = await fetch(`${host.url}/api/feed?tab=${tab}`, { headers: { cookie: `beetle_sid=${sid}` }, signal: stop.signal });
  const p = { open: null, tells: 0, close: () => stop.abort() };
  (async () => {
    let buf = '';
    for await (const chunk of r.body.pipeThrough(new TextDecoderStream())) {
      buf += chunk;
      const parts = buf.split('\n\n');
      buf = parts.pop();
      for (const part of parts) {
        const line = part.split('\n').find((x) => x.startsWith('data:'));
        const e = line ? JSON.parse(line.slice(5)) : {};
        if (e.type === 'calls' || e.type === 'call.open') { p.open = e.open; p.tells += 1; }
      }
    }
  })().catch(() => {});
  await until('the feed says its calls', () => p.open);
  return p;
}
const goesOn = (ringid) => until(`${ringid} can be joined`, () => page.open.find((c) => c.ringid === ringid));
const isNot = (ringid) => until(`${ringid} can’t be joined`, () => !page.open.some((c) => c.ringid === ringid));
const call = async (route = TEAM) => (await ok('POST', route, { client: 'web-1', key: `group-call-${Math.random()}` })).call.ringid;
const stateOf = (ringid, id) => ring.call(ringid).participants.find((p) => p.account.id === id);

before(async () => {
  await new Promise((done) => { dm.listen(0, '127.0.0.1', done); });
  ring = await createRing();
  const made = ring.signIns(['mac']);
  sid = made.sids.mac;
  for (const s of Object.values(made.sessions)) s.tokens.apps.dm = { access_token: 'stand-in-dm-token' };
  data = fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-group-call-'));
  fs.writeFileSync(path.join(data, 'sessions.json'), JSON.stringify(made.sessions), { mode: 0o600 });
  // Two calls Ana placed in the group from her Beetle, one of them before this carbon was in it.
  const placed = (ids) => ({ cid: 'g:team', ids, at: Date.now() });
  fs.writeFileSync(path.join(data, 'group-calls.json'), JSON.stringify({ ring_anas: placed(['c:ana', 'c:bo', ME]), ring_before: placed(['c:ana', 'c:bo']) }));
  host = await createHost({ silicons: ['scout'], data, env: env() });
  page = await opened();
});
after(async () => {
  page?.close();
  dm.close();
  await host?.close();
  await ring?.close();
  fs.rmSync(data, { recursive: true, force: true });
});
beforeEach(() => { ring.picksUp = true; ring.asked.length = 0; });

test('apps are told what Ring can do', async () => {
  const has = await ok('GET', '/api/chat/features');
  assert.deepEqual([has.addToCall, has.removeFromCall, has.joinCall, has.shareScreen], [true, true, true, true]);
});

test('somebody on the call is taken off it, and it goes on; somebody rung stops ringing', async () => {
  const id = await call();
  ring.joins(id, 'si:scout');
  const { call: now } = await ok('POST', `/api/calls/${id}/remove`, { to: 'si:scout' });
  assert.equal(now.state, 'active');
  assert.deepEqual([stateOf(id, 'si:scout').state, stateOf(id, 'si:scout').removed], ['left', true]);
  await ok('POST', `/api/calls/${id}/remove`, { to: 'c:bo' });
  assert.equal(ring.call(id).invitations.find((i) => i.to.id === 'c:bo').state, 'cancelled');
  assert.deepEqual(await no(id, 'remove', { to: 'c:bo' }), [409, 'conflict'], 'not twice');
  // Asked again, she comes back.
  await ok('POST', `/api/calls/${id}/invite`, { to: ['si:scout'], key: 'group-call-again' });
  ring.joins(id, 'si:scout');
  assert.deepEqual([stateOf(id, 'si:scout').state, stateOf(id, 'si:scout').removed], ['joined', undefined]);
  ring.end(id);
  assert.deepEqual(await no(id, 'remove', { to: 'c:ana' }), [409, 'call_ended']);
});

test('the last one taken off ends it, and what is no id never reaches Ring', async () => {
  const id = await call('/api/silicons/scout/call');
  ring.asked.length = 0;
  for (const to of [undefined, '', 'scout', ['si:scout'], 'si:a/b']) assert.equal((await ask('POST', `/api/calls/${id}/remove`, { to })).status, 400, JSON.stringify(to));
  assert.equal(ring.asked.filter((a) => a.path.endsWith('/remove')).length, 0);
  await ok('POST', `/api/calls/${id}/remove`, { to: 'si:scout' });
  assert.equal(ring.call(id).state, 'ended');
});

test('who may remove whom is Ring’s to say', async () => {
  const id = ring.calls('c:ana');
  await ok('POST', `/api/calls/${id}/answer`, { client: 'web-1' });
  assert.deepEqual(await no(id, 'remove', { to: 'c:ana' }), [403, 'forbidden']);
  ring.end(id);
});

test('hung up, and the others go on: they can join again', async () => {
  const id = await call();
  ring.joins(id, 'c:bo');
  assert.equal(page.open.length, 0, 'not while they are on it');
  await ok('POST', `/api/calls/${id}/leave`, {});
  const c = await goesOn(id);
  assert.deepEqual([c.cid, c.count, c.on.map((p) => p.id).sort()], ['g:team', 2, ['c:ana', 'c:bo']]);
  assert.ok(c.since);
  // A page loaded now, and an app that asks, hear the same.
  const other = await opened('web-2');
  assert.deepEqual(other.open, page.open);
  other.close();
  assert.deepEqual((await ok('GET', '/api/calls')).open, page.open);
  const got = await ok('POST', `/api/calls/${id}/join`, { client: 'web-1', silicon_video: true });
  assert.ok(got.media.token);
  assert.equal(got.media.silicon_video, true);
  assert.equal(stateOf(id, ME).state, 'joined');
  await isNot(id);
  ring.end(id);
  assert.deepEqual(await no(id, 'join'), [409, 'call_ended']);
});

test('a ring that ran out, for a call Ana placed in the group: seen and joined; over, it is gone', async () => {
  const id = ring.calls('c:ana', 'ringing', { ringid: 'ring_anas' });
  ring.call(id).participants.push({ account: { ...acct('c:bo'), kind: 'carbon' }, state: 'joined', device: null });
  ring.call(id).state = 'active';
  ring.say('call.updated', { call: ring.call(id) });
  await new Promise((r) => { setTimeout(r, 200); });
  assert.equal(page.open.length, 0, 'while it rings, the ring says so');
  ring.misses(id, ME);
  assert.equal((await goesOn(id)).count, 2);
  ring.leaves(id, 'c:bo');
  await isNot(id);
  assert.equal(ring.call(id).state, 'ended');
});

test('not when they were taken off it, and joining then is refused', async () => {
  const id = ring.calls('c:ana', 'ringing', { ringid: 'ring_anas' });
  await ok('POST', `/api/calls/${id}/answer`, { client: 'web-1' });
  ring.call(id).participants.push({ account: { ...acct('c:bo'), kind: 'carbon' }, state: 'joined', device: null });
  ring.removes(id, ME);
  await new Promise((r) => { setTimeout(r, 300); });
  assert.deepEqual(page.open, []);
  assert.deepEqual(await no(id, 'join'), [403, 'forbidden']);
  ring.end(id);
});

test('nor when their ring was taken back; rung once more and missed, they can', async () => {
  const id = ring.calls('c:ana', 'ringing', { ringid: 'ring_anas' });
  ring.call(id).participants.push({ account: { ...acct('c:bo'), kind: 'carbon' }, state: 'joined', device: null });
  ring.call(id).state = 'active';
  ring.removes(id, ME);
  await new Promise((r) => { setTimeout(r, 300); });
  assert.deepEqual(page.open, []);
  assert.deepEqual(await no(id, 'join'), [403, 'forbidden']);
  const [first] = ring.call(id).invitations;
  ring.call(id).invitations.push({ ...first, invitation_id: 'inv_again', state: 'missed', created_at: new Date(Date.now() + 1).toISOString() });
  ring.say('call.updated', { call: ring.call(id) });
  await goesOn(id);
  await ok('POST', `/api/calls/${id}/join`, { client: 'web-1' });
  ring.end(id);
});

test('a call of a group they were not in then, and a call of no group, are not told of', async () => {
  const before = ring.calls('c:ana', 'ringing', { ringid: 'ring_before' });
  const direct = ring.calls('c:bo');
  for (const id of [before, direct]) {
    ring.call(id).participants.push({ account: { ...acct('si:scout'), kind: 'silicon' }, state: 'joined', device: null });
    ring.call(id).state = 'active';
    ring.misses(id, ME);
  }
  await new Promise((r) => { setTimeout(r, 300); });
  assert.deepEqual(page.open, []);
  ring.end(before);
  ring.end(direct);
});

test('Beetle started again still knows which group; a Ring that can’t let them join offers nothing', async () => {
  const id = await call();
  ring.joins(id, 'c:bo');
  await ok('POST', `/api/calls/${id}/leave`, {});
  await goesOn(id);
  page.close();
  await host.stop();
  await host.start();
  page = await opened();
  await goesOn(id);
  page.close();
  await host.stop();
  ring.can.clear();
  await host.start();
  page = await opened();
  await new Promise((r) => { setTimeout(r, 500); });
  assert.deepEqual(page.open, []);
  const has = await ok('GET', '/api/chat/features');
  assert.deepEqual([has.addToCall, has.removeFromCall, has.joinCall, has.shareScreen], [true, undefined, undefined, undefined]);
  ring.end(id);
});
