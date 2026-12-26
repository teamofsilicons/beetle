// Calling a chat with people: a direct chat rings the other one in it, a group rings everyone in it
// on one Ring call (the first is called, the rest invited), and a request tried again rings nobody twice.
// Run from the project folder: node --test test/
//
// No network: Silicon DM and Silicon Ring are stand-ins on this machine. Ring's keeps to Ring's own
// rules for what is tested here (udd/api.md): Idempotency-Key per account, route and key, the same
// key with another body a 409, failed answers not kept; a busy silicon's call goes to its voicemail.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const ME = { uuid: '00000000-0000-4000-8000-000000000000', id: 'c:dev', type: 'carbon', display_name: 'Dev Carbon' };
const SESSION = { sid: 'dev', mode: 'dev', account: { id: ME.id, uuid: ME.uuid, display_name: ME.display_name }, tokens: {} };
const acct = (id, more = {}) => (id === ME.id ? ME : { uuid: `uuid-${id}`, id, type: id.startsWith('si:') ? 'silicon' : 'carbon', display_name: id.slice(id.indexOf(':') + 1).replace(/^./, (c) => c.toUpperCase()), ...more });

// ---------- Silicon DM: who is in each chat ----------
const CHATS = {
  'c:ana::c:dev': { id: 'c:ana::c:dev', participants: [ME, acct('c:ana')] },
  'c:dev::si:scout': { id: 'c:dev::si:scout', participants: [ME, acct('si:scout')] },
  'c:dev::c:gone': { id: 'c:dev::c:gone', participants: [ME, acct('c:gone', { deleted: true })] },
  'just-me': { id: 'just-me', participants: [ME] },
  // Silicons before people, a deleted account, someone only invited, and me in the middle.
  'g:team': { group: { name: 'Team', members: [acct('si:scout'), acct('c:ana'), ME, acct('c:bo'), acct('c:gone', { deleted: true }), acct('c:nobody')], pending_invitations: [acct('c:cy')], owners: [ME] } },
  'g:bots': { group: { name: 'Bots', members: [ME, acct('si:busy'), acct('si:juniper')], pending_invitations: [], owners: [ME] } },
  'g:busy': { group: { name: 'Busy', members: [ME, acct('si:busy'), acct('si:busy2')], pending_invitations: [], owners: [ME] } },
  'g:big': { group: { name: 'Big', members: [ME, ...Array.from({ length: 12 }, (_, i) => acct(`c:p${i + 1}`))], pending_invitations: [], owners: [ME] } },
};
const dm = http.createServer((req, res) => {
  const m = /^\/api\/v1\/(conversations|groups)\/([^/]+)$/.exec(new URL(req.url, 'http://dm.test').pathname);
  const id = m && decodeURIComponent(m[2]);
  const c = id && CHATS[id];
  res.writeHead(c ? 200 : 404, { 'Content-Type': 'application/json' });
  if (!c) return res.end(JSON.stringify({ data: { error: { code: 'not_found', message: 'No such chat.' } } }));
  const view = c.group ? { id, participants: c.group.members, group: c.group } : c;
  return res.end(JSON.stringify({ data: view }));
});

// ---------- Silicon Ring ----------
const asked = [];                          // every request: { method, path, key, to, video, sees, replayed, status }
let features = ['video', 'handoff'];
const calls = new Map();                   // ringid -> call
const kept = new Map();                    // `${method} ${path} ${key}` -> { body, status, answer }
const UNKNOWN = new Set(['c:nobody']);     // no such account: 404
const BUSY = new Set(['si:busy', 'si:busy2']);
let n = 0;
let slowInvites = 0;                       // ms Ring takes over each invitation, one at a time
let inviting = Promise.resolve();
const ring = http.createServer(async (req, res) => {
  let raw = '';
  for await (const chunk of req) raw += chunk;
  const body = raw ? JSON.parse(raw) : {};
  const url = new URL(req.url, 'http://ring.test');
  const key = req.headers['idempotency-key'] || null;
  const send = (status, answer, replayed = false) => {
    asked.push({ method: req.method, path: url.pathname, key, to: body.to, ...('video' in body ? { video: body.video } : {}), ...(req.headers['x-ring-supports'] ? { sees: req.headers['x-ring-supports'] } : {}), replayed, status });
    res.writeHead(status, { 'Content-Type': 'application/json', ...(replayed ? { 'Idempotent-Replayed': 'true' } : {}) });
    res.end(JSON.stringify(answer));
  };
  const fail = (status, code, message) => send(status, { error: { code, message, hint: null, retryable: false, details: {} } });
  if (req.headers.authorization !== 'Bearer stand-in-ring-token') return fail(401, 'unauthenticated', 'No.');
  if (url.pathname === '/v1/meta') return send(200, { version: '1.1.0', features });
  const scope = key && `${req.method} ${url.pathname} ${key}`;
  if (scope && kept.has(scope)) {
    const k = kept.get(scope);
    return k.body === raw ? send(k.status, k.answer, true) : fail(409, 'idempotency_conflict', 'This Idempotency-Key was used with a different request.');
  }
  const keep = (status, answer) => { if (scope) kept.set(scope, { body: raw, status, answer: structuredClone(answer) }); send(status, answer); };
  const invitation = (call, to) => ({ invitation_id: `inv_${call.invitations.length + 1}_${call.ringid}`, ringid: call.ringid, from: acct(ME.id), to: acct(to), state: BUSY.has(to) ? 'busy' : 'ringing' });
  if (req.method === 'POST' && url.pathname === '/v1/calls') {
    if (UNKNOWN.has(body.to)) return fail(404, 'account_not_found', `${body.to} was not found.`);
    n += 1;
    const call = { ringid: `ring_${n}`, state: 'ringing', created_by: acct(ME.id), direction: 'outgoing', answered_at: null, participants: [{ account: acct(ME.id), state: 'joined' }], invitations: [] };
    const inv = invitation(call, body.to);
    call.invitations.push(inv);
    if (inv.state === 'busy') call.state = 'voicemail';
    calls.set(call.ringid, call);
    return keep(201, { call, invitation: inv, media: { url: 'ws://127.0.0.1:1', token: 'x' } });
  }
  const m = /^\/v1\/calls\/([\w-]+)\/(invite|leave)$/.exec(url.pathname);
  if (m?.[2] === 'invite' && slowInvites) { const turn = inviting.then(() => new Promise((r) => { setTimeout(r, slowInvites); })); inviting = turn; await turn; }
  const call = m && calls.get(m[1]);
  if (!call) return fail(404, 'not_found', 'No such call.');
  if (m[2] === 'leave') {
    if (call.state === 'ended') return fail(409, 'call_ended', 'The call ended.');
    call.state = 'ended';
    return send(200, { call });
  }
  if (call.state !== 'ringing' && call.state !== 'active') return fail(409, 'conflict', 'This call is in voicemail.');
  if (UNKNOWN.has(body.to)) return fail(404, 'account_not_found', `${body.to} was not found.`);
  if (call.invitations.some((i) => i.to.id === body.to && i.state === 'ringing')) return fail(409, 'conflict', `${body.to} is already being rung.`);
  const inv = invitation(call, body.to);
  call.invitations.push(inv);
  return keep(201, { call, invitation: inv });
});

let route;
let stop;
let run;                                   // any of the routes: run('GET /api/chats/:cid/call', params, body)
let data = '';
before(async () => {
  await new Promise((done) => { dm.listen(0, '127.0.0.1', done); });
  await new Promise((done) => { ring.listen(0, '127.0.0.1', done); });
  data = fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-calls-test-'));
  Object.assign(process.env, {
    BEETLE_DATA: data,
    SILICON_DM_BACKEND_URL: `http://127.0.0.1:${dm.address().port}`,
    SILICON_RING_BACKEND_URL: `http://127.0.0.1:${ring.address().port}`,
    BEETLE_DEV_APP_TOKENS: JSON.stringify({ dm: 'stand-in-dm-token', ring: 'stand-in-ring-token' }),
  });
  const routes = new Map();
  (await import('../server/routes-chat.js')).default((method, pattern, handler) => routes.set(`${method} ${pattern}`, handler));
  run = (name, params, body = {}, query = {}) => routes.get(name)({ params, session: SESSION, body, query });
  const handler = routes.get('POST /api/chats/:cid/call');
  route = (cid, body = {}) => handler({ params: { cid: encodeURIComponent(cid) }, session: SESSION, body, query: {} });
  const stopper = routes.get('POST /api/chats/:cid/call/stop');
  stop = (cid, body = {}) => stopper({ params: { cid: encodeURIComponent(cid) }, session: SESSION, body, query: {} });
});
after(() => {
  dm.close();
  ring.close();
  fs.rmSync(data, { recursive: true, force: true });
});
const since = (at) => asked.slice(at);
const rung = (list) => list.filter((a) => !a.replayed && (a.path === '/v1/calls' || a.path.endsWith('/invite'))).map((a) => a.to);
const KEY = 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d';

test('a direct chat calls the other one in it, with the page’s key', async () => {
  const at = asked.length;
  const placed = await route('c:ana::c:dev', { key: KEY });
  assert.deepEqual(since(at).map((a) => [a.method, a.path, a.to, a.key]), [['POST', '/v1/calls', 'c:ana', KEY]]);
  assert.equal(placed.call.state, 'ringing');
  assert.ok(placed.media && placed.invitation);
  const silicon = await route('c:dev::si:scout', { key: `${KEY}-2` });
  assert.equal(silicon.invitation.to.id, 'si:scout');
});

test('a group calls its first person and invites everyone else, each with a key of its own', async () => {
  const at = asked.length;
  const placed = await route('g:team', { key: `${KEY}-team` });
  const asks = since(at);
  // People before silicons (Scout comes first in DM's list); never me, someone only invited (c:cy)
  // or a deleted account (c:gone).
  assert.deepEqual([asks[0].path, asks[0].to, asks[0].key], ['/v1/calls', 'c:ana', `${KEY}-team`]);
  const invites = asks.slice(1);
  assert.deepEqual(invites.map((a) => a.to).sort(), ['c:bo', 'c:nobody', 'si:scout']);
  assert.ok(invites.every((a) => a.method === 'POST' && a.path === `/v1/calls/${placed.call.ringid}/invite`));
  const keys = invites.map((a) => a.key);
  assert.equal(new Set([...keys, `${KEY}-team`]).size, 4, 'each invitation has its own key');
  assert.ok(keys.every((k) => /^[\x21-\x7e]{8,200}$/.test(k)), 'Ring takes them');
  // The call as it is with everyone invited, and who wasn't rung.
  assert.deepEqual(placed.call.invitations.map((i) => i.to.id).sort(), ['c:ana', 'c:bo', 'si:scout']);
  assert.deepEqual(placed.notRung.map((m) => [m.id, m.name, m.code]), [['c:nobody', 'Nobody', 'account_not_found']]);
  assert.equal(placed.invitation.to.id, 'c:ana');
  assert.ok(placed.media, 'the caller joins the audio as when placing any call');
});

test('a group call tried again with the same key rings nobody twice', async () => {
  const keysOf = (list) => list.map((a) => `${a.path} ${a.to} ${a.key}`).sort();
  let at = asked.length;
  const first = await route('g:team', { key: `${KEY}-again` });
  const before = since(at);
  at = asked.length;
  const again = await route('g:team', { key: `${KEY}-again` });
  const asks = since(at);
  assert.deepEqual(keysOf(asks), keysOf(before), 'every step is asked with the key it had the first time');
  assert.deepEqual(rung(asks), ['c:nobody'], 'only the invitation that failed is asked for again');
  assert.ok(asks.filter((a) => a.to !== 'c:nobody').every((a) => a.replayed), 'Ring answered the rest as it did the first time');
  assert.equal(again.call.ringid, first.call.ringid);
  assert.equal(calls.get(first.call.ringid).invitations.length, 3, 'still one invitation each');
  assert.deepEqual(again.call.invitations.map((i) => i.to.id).sort(), ['c:ana', 'c:bo', 'si:scout']);
  assert.deepEqual(again.notRung.map((m) => m.id), ['c:nobody']);
});

test('a busy silicon first: its call is left and the next one is called first', async () => {
  const at = asked.length;
  const placed = await route('g:bots', { key: `${KEY}-bots` });
  const asks = since(at);
  assert.deepEqual(asks.map((a) => [a.path.replace(/ring_\d+/, 'R'), a.to ?? null]), [['/v1/calls', 'si:busy'], ['/v1/calls/R/leave', null], ['/v1/calls', 'si:juniper']]);
  assert.equal(asks[0].key, `${KEY}-bots`);
  assert.notEqual(asks[2].key, `${KEY}-bots`);
  assert.equal(placed.call.state, 'ringing');
  assert.equal(placed.invitation.to.id, 'si:juniper');
  assert.deepEqual(placed.notRung.map((m) => [m.id, m.code]), [['si:busy', 'busy']]);
  await assert.rejects(route('g:busy', { key: `${KEY}-busy` }), (e) => e.status === 409 && e.code === 'busy' && /another call/.test(e.message));
});

test('a chat with nobody else to call says so', async () => {
  await assert.rejects(route('just-me', { key: KEY }), (e) => e.status === 409 && e.code === 'nobody_to_call' && /nobody else/i.test(e.message));
  await assert.rejects(route('c:dev::c:gone', { key: KEY }), (e) => e.status === 409 && /deleted/.test(e.message));
  const at = asked.length;
  await assert.rejects(route('nope', { key: KEY }), (e) => e.status === 404);
  assert.equal(asked.length, at, 'Ring is never asked');
});

test('hung up while a group call is placed: nobody more is rung, and the call is left at once', async () => {
  slowInvites = 40;
  try {
    const at = asked.length;
    const placing = route('g:big', { key: `${KEY}-big` });
    // Once the call stands and its first invitations are on their way, however slow the computer is.
    for (let i = 0; i < 400 && !since(at).some((x) => x.path.endsWith('/invite')); i++) await new Promise((r) => { setTimeout(r, 5); });
    assert.deepEqual(await stop('g:big', { key: `${KEY}-big` }), { ok: true });
    const placed = await placing;
    const asks = since(at);
    const left = asks.findIndex((a) => a.path.endsWith('/leave'));
    const invites = asks.filter((a) => a.path.endsWith('/invite'));
    assert.ok(left > 0 && asks[left].path === `/v1/calls/${placed.call.ringid}/leave`, 'the call is left');
    assert.equal(calls.get(placed.call.ringid).state, 'ended');
    assert.ok(invites.length < 11, `only the invitations already on their way are asked for (${invites.length} of 11)`);
    assert.ok(asks.slice(left).every((a) => a.status !== 201), 'nobody is rung once it is left');
    // A stop for a call that isn't being placed (another key, or done) changes nothing.
    assert.deepEqual(await stop('g:big', { key: `${KEY}-other` }), { ok: true });
    assert.deepEqual(await stop('g:big', {}), { ok: true });
  } finally {
    slowInvites = 0;
  }
});

test('a key Ring would refuse is not sent', async () => {
  const at = asked.length;
  await route('c:ana::c:dev', { key: 'short' });
  assert.equal(since(at)[0].key, null);
});

test('a video call: where Ring has video and there is a person to see, and nowhere else', async () => {
  const placed = (at) => since(at).filter((a) => a.path !== '/v1/meta').map((a) => [a.path.replace(/ring_\d+/, ''), a.to, a.video]);
  const can = async (cid) => (await run('GET /api/chats/:cid/call', { cid: encodeURIComponent(cid) })).video;
  const real = Date.now;
  let ahead = 0;
  Date.now = () => real() + ahead;
  try {
    // An older Ring: nothing about video, and one asked for all the same is a call with sound.
    features = undefined;
    let at = asked.length;
    assert.equal('video' in await run('GET /api/chats/:cid/call', { cid: 'c%3Aana%3A%3Ac%3Adev' }), false);
    await route('c:ana::c:dev', { key: `${KEY}-v0`, video: true });
    assert.deepEqual(placed(at), [['/v1/calls', 'c:ana', undefined]]);
    features = ['video', 'handoff'];
    ahead = 11 * 60000;
    assert.deepEqual([await can('c:ana::c:dev'), await can('g:team'), await can('g:bots'), await can('c:dev::si:scout')], [true, true, undefined, undefined]);
    at = asked.length;
    await route('c:ana::c:dev', { key: `${KEY}-v1`, video: true });
    await route('c:ana::c:dev', { key: `${KEY}-v2` });
    assert.deepEqual(placed(at), [['/v1/calls', 'c:ana', true], ['/v1/calls', 'c:ana', undefined]]);
    // A group: Ring hears it once, of the call.
    at = asked.length;
    await route('g:team', { key: `${KEY}-v3`, video: true });
    assert.deepEqual(placed(at).slice(0, 1), [['/v1/calls', 'c:ana', true]]);
    assert.ok(placed(at).slice(1).every(([, , video]) => video === undefined));
    // Silicons can't see: refused before anyone is rung.
    at = asked.length;
    for (const cid of ['c:dev::si:scout', 'g:bots']) await assert.rejects(route(cid, { key: `${KEY}-v4`, video: true }), (e) => e.status === 400 && /can’t see video/.test(e.message));
    assert.deepEqual(placed(at), []);
  } finally { Date.now = real; }
});

test('silicons see video only for an app that says the person agreed: `silicon_video`, request by request', async () => {
  const chat = (cid) => ({ cid: encodeURIComponent(cid) });
  const can = async (cid, query) => (await run('GET /api/chats/:cid/call', chat(cid), {}, query)).video;
  const asksOf = (at) => since(at).filter((a) => a.path !== '/v1/meta');
  const ASK = { silicon_video: '1' };
  const real = Date.now;
  let ahead = 30 * 60000;                  // what was read of this Ring before has run out
  Date.now = () => real() + ahead;
  try {
    // A Ring with video that silicons don't see: as before, whatever is asked. A video call to one goes with sound.
    features = ['video', 'handoff'];
    assert.deepEqual([await can('c:dev::si:scout', ASK), await can('g:bots', ASK), await can('c:ana::c:dev', ASK)], [undefined, undefined, true]);
    let at = asked.length;
    await route('c:dev::si:scout', { key: `${KEY}-s0`, video: true, silicon_video: true });
    assert.deepEqual(asksOf(at).map((a) => [a.to, a.video]), [['si:scout', undefined]]);
    // One where they do: said only to an app that asks for it, and by nothing else.
    features = ['video', 'silicon_video', 'handoff'];
    ahead += 11 * 60000;
    assert.deepEqual([await can('c:dev::si:scout', ASK), await can('g:bots', ASK), await can('g:team', ASK), await can('c:ana::c:dev', ASK)], [true, true, true, true]);
    assert.deepEqual([await can('c:dev::si:scout'), await can('g:bots'), await can('c:dev::si:scout', { silicon_video: 'true' }), await can('g:team'), await can('just-me', ASK)], [undefined, undefined, undefined, true, undefined]);
    at = asked.length;
    await route('c:dev::si:scout', { key: `${KEY}-s1`, video: true, silicon_video: true });
    await route('c:dev::si:scout', { key: `${KEY}-s2`, silicon_video: true });
    await route('c:ana::c:dev', { key: `${KEY}-s3`, video: true });
    assert.deepEqual(asksOf(at).map((a) => [a.to, a.video, a.sees]), [['si:scout', true, 'silicon_video'], ['si:scout', undefined, 'silicon_video'], ['c:ana', true, undefined]]);
    // A group: said with the request that brings the grant, and with no invitation.
    at = asked.length;
    await route('g:bots', { key: `${KEY}-s4`, video: true, silicon_video: true });
    await route('g:team', { key: `${KEY}-s5`, video: true });
    assert.ok(asksOf(at).some((a) => a.path === '/v1/calls' && a.sees), 'the group of silicons');
    for (const a of asksOf(at)) assert.equal(a.sees, a.path === '/v1/calls' && /^si:/.test(a.to) ? 'silicon_video' : undefined, `${a.path} ${a.to}`);
    // Anything but `true` is no yes; without one a video call to silicons alone is refused before anyone is rung.
    at = asked.length;
    for (const word of [undefined, false, null, 1, 'true', '1']) {
      for (const cid of ['c:dev::si:scout', 'g:bots']) await assert.rejects(route(cid, { key: `${KEY}-s6`, video: true, silicon_video: word }), (e) => e.status === 400 && /can’t see video/.test(e.message));
      await route('c:dev::si:scout', { key: `${KEY}-s7-${word}`, silicon_video: word });
    }
    assert.deepEqual(asksOf(at).map((a) => [a.to, a.sees]), Array(6).fill(['si:scout', undefined]));
    // An old Ring: a call with sound.
    features = undefined;
    ahead += 11 * 60000;
    assert.equal('video' in await run('GET /api/chats/:cid/call', chat('c:dev::si:scout'), {}, ASK), false);
    at = asked.length;
    await route('c:dev::si:scout', { key: `${KEY}-s8`, video: true, silicon_video: true });
    assert.deepEqual(asksOf(at).map((a) => [a.path, a.to, a.video]), [['/v1/calls', 'si:scout', undefined]]);
  } finally { Date.now = real; }
});
