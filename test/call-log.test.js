// The calls in a chat (server/calllog.js): which chat a call belongs to and in what words, in pages by time, live as
// they end, missed ones in the list of chats; and one call opened: who was on it, its recording, what was said.
// Run from the project folder: node --test test/call-log.test.js
//
// No network: Silicon DM, Silicon Ring and Silicon Accounts are stand-ins on this machine.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createDm } from './standins/dm.js';
import { createHost } from './standins/host.js';
import { countsTo, createPosthog } from './standins/posthog.js';
import { createRing } from './standins/ring.js';

const ME = 'c:dev';
const HOUR = 3600000;
const T0 = Date.now() - 48 * HOUR;
const iso = (ms) => new Date(ms).toISOString();
let ring; let dm; let host; let sid; let data; let server; let ph;
let team; let ana; let trio;
const enc = encodeURIComponent;

const ask = async (method, route, body, headers = {}) => {
  const r = await fetch(host.url + route, { method, headers: { cookie: `beetle_sid=${sid}`, 'Content-Type': 'application/json', Origin: host.url, ...headers }, body: body && JSON.stringify(body) });
  return { status: r.status, headers: r.headers, body: /json/.test(r.headers.get('content-type') || '') ? await r.json() : Buffer.from(await r.arrayBuffer()) };
};
const ok = async (...a) => { const r = await ask(...a); assert.ok(r.status === 200, `${a[1]}: ${r.status} ${JSON.stringify(r.body)}`); return r.body; };
const until = async (what, fn) => { for (let i = 0; i < 150; i++) { const v = await fn(); if (v) return v; await new Promise((r) => { setTimeout(r, 30); }); } return assert.fail(`never: ${what}`); };
const callsOf = async (cid, query = '') => (await ok('GET', `/api/chats/${enc(cid)}/calls${query}`)).calls;
const railItem = async (cid) => (await ok('GET', '/api/rail')).items.find((i) => i.cid === cid);

async function opened(tab) {
  const stop = new AbortController();
  const r = await fetch(`${host.url}/api/feed?tab=${tab}`, { headers: { cookie: `beetle_sid=${sid}` }, signal: stop.signal });
  const p = { events: [], close: () => stop.abort(), of: (type) => p.events.filter((e) => e.type === type) };
  (async () => {
    let buf = '';
    for await (const chunk of r.body.pipeThrough(new TextDecoderStream())) {
      buf += chunk;
      const parts = buf.split('\n\n');
      buf = parts.pop();
      for (const part of parts) { const line = part.split('\n').find((x) => x.startsWith('data:')); if (line) p.events.push(JSON.parse(line.slice(5))); }
    }
  })().catch(() => {});
  await until('hello', () => p.of('hello').length);
  return p;
}

before(async () => {
  ring = await createRing();
  const made = ring.signIns(['mac']);
  sid = made.sids.mac;
  for (const s of Object.values(made.sessions)) s.tokens.apps.dm = { access_token: 'stand-in-dm-token' };
  dm = createDm({ me: { id: ME, uuid: ring.me.uuid, display_name: 'Dev' } });
  for (const [id, name] of [['c:ana', 'Ana Ruiz'], ['c:bo', 'Bo Chen'], ['c:cy', 'Cy'], ['si:scout', 'Scout']]) dm.account({ id, display_name: name });
  dm.contact('c:ana', 'Ana');
  dm.contact('c:bo', 'Bo');
  ana = dm.direct('c:ana');
  for (let i = 0; i < 4; i += 1) dm.put(ana, 'c:ana', `Message ${i}`, iso(T0 + i * HOUR));
  dm.put(dm.direct('c:bo'), 'c:bo', 'Hi', iso(T0));
  team = dm.group('g:team', 'Team', ['c:ana', 'c:bo', 'si:scout']);
  dm.put(team, 'c:ana', 'Hello team', iso(T0));
  trio = dm.group('g:trio', 'Trio', ['c:ana', 'c:bo']);
  dm.put(trio, 'c:bo', 'Three of us', iso(T0));

  // Ana and the carbon.
  ring.past({ ringid: 'r_old', from: ME, to: 'c:ana', at: T0 - 500 * HOUR, took: 32000 });
  ring.past({ ringid: 'r_ans', from: 'c:ana', to: ME, at: T0 + 0.5 * HOUR, took: 252000, video: true, said: [{ by: 'c:ana', ms: 1000, text: 'Hi, can you hear me?' }, { by: ME, ms: 4000, text: 'Yes.' }, { by: 'c:ana', ms: 6000, text: '  ' }] });
  ring.past({ ringid: 'r_none', from: ME, to: 'c:ana', at: T0 + 1.2 * HOUR, took: 0 });
  ring.past({ ringid: 'r_no', from: ME, to: 'c:ana', at: T0 + 1.3 * HOUR, took: 0, state: 'declined' });
  ring.past({ ringid: 'r_idecl', from: 'c:ana', to: ME, at: T0 + 1.4 * HOUR, took: 0, state: 'declined' });
  ring.past({ ringid: 'r_vm', from: 'c:ana', to: ME, at: T0 + 2.5 * HOUR, took: 0, voicemail: { text: 'Call me back', ms: 12000 }, audio: Buffer.from('a voicemail') });
  // Bo was rung into a call of two, later: it stays with Ana. And a call of Bo's the carbon was rung into by Ana.
  ring.past({ ringid: 'r_bo', from: ME, to: 'c:ana', at: T0 + 2.6 * HOUR, took: 720000, with: [{ id: 'c:bo', after: 120000 }] });
  // Groups: placed from Beetle (kept), and from Ring's own app, where only one group has just these people.
  ring.past({ ringid: 'r_team', from: 'c:ana', to: 'si:scout', at: T0 + 3 * HOUR, took: 720000, with: [{ id: ME, state: 'missed' }, { id: 'c:bo', after: 2000, left: 300000, removed: true }], recording: 'archived' });
  ring.past({ ringid: 'r_trio', from: ME, to: 'c:ana', at: T0 + 3.1 * HOUR, took: 60000, with: [{ id: 'c:bo', after: 1000 }] });
  // Somebody with no chat here.
  ring.past({ ringid: 'r_cy', from: 'c:cy', to: ME, at: T0 + 3.2 * HOUR, took: 0 });

  server = http.createServer(async (req, res) => {
    const parts = [];
    for await (const c of req) parts.push(c);
    const u = new URL(req.url, 'http://dm.test');
    const raw = Buffer.concat(parts).toString();
    const got = await dm.answer(req.method, u.pathname.replace(/^\/api\/v1/, ''), u.searchParams, raw ? JSON.parse(raw) : null, req.headers).catch((e) => ({ status: e.status || 500, body: { data: { error: { code: e.code || 'broke', message: String(e.message) } } } }));
    res.writeHead(got.status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(got.body));
  });
  await new Promise((done) => { server.listen(0, '127.0.0.1', done); });
  data = fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-call-log-'));
  fs.writeFileSync(path.join(data, 'sessions.json'), JSON.stringify(made.sessions), { mode: 0o600 });
  fs.writeFileSync(path.join(data, 'group-calls.json'), JSON.stringify({ r_team: { cid: 'g:team', ids: [ME, 'c:ana', 'c:bo', 'si:scout'], at: T0 + 3 * HOUR } }));
  // Beetle counted calls before these.
  fs.mkdirSync(path.join(data, 'call-log'));
  fs.writeFileSync(path.join(data, 'call-log', 'c_dev.json'), JSON.stringify({ since: iso(T0 + 2 * HOUR), seen: [] }));
  const env = { BEETLE_DEV: '0', BEETLE_OWNERS: ME, RING_API_URL: ring.url, ACCOUNTS_URL: ring.url, DM_API_URL: `http://127.0.0.1:${server.address().port}/api/v1`, BEETLE_INTERFACE_ID: 'beetle-test' };
  ph = await createPosthog();
  host = await createHost({ silicons: [], data, env: { ...env, ...countsTo(ph) } });
  await ok('POST', '/api/trust/age', { birth: '1990-03-04' });
  await ok('PUT', '/api/measure', { shown: 1, zone: 'America/New_York' });
  await ok('GET', '/api/rail');
});
after(async () => {
  await host?.close();
  await ring?.close();
  await ph?.close();
  server?.closeAllConnections();
  server?.close();
  fs.rmSync(data, { recursive: true, force: true });
});

test('apps are told that this Beetle has the calls of a chat', async () => {
  assert.equal((await ok('GET', '/api/chat/features')).callLog, true);
});

test('a call of two is in their chat, in words, oldest first', async () => {
  const list = await callsOf(ana);
  assert.deepEqual(list.map((c) => [c.ringid, c.text, c.note, c.how]), [
    ['r_old', 'You called Ana', '32 sec', 'answered'],
    ['r_ans', 'Ana called you with video', '4 min', 'answered'],
    ['r_none', 'You called Ana', 'No answer', 'unanswered'],
    ['r_no', 'You called Ana', 'Declined', 'unanswered'],
    ['r_idecl', 'You declined a call from Ana', '', 'declined'],
    ['r_vm', 'Missed call from Ana', 'Voicemail', 'missed'],
    ['r_bo', 'You called Ana', 'With Bo · 12 min', 'answered'],
  ]);
  const ans = list[1];
  assert.deepEqual([ans.mine, ans.video, ans.group, ans.ms, ans.state, ans.at, ans.from.id, ans.from.name], [false, true, false, 252000, 'ended', iso(T0 + 0.5 * HOUR), 'c:ana', 'Ana']);
  assert.deepEqual(ans.people.map((p) => [p.id, p.me]), [[ME, true]]);
  assert.deepEqual([list[5].voicemail, list[1].voicemail], [true, false]);
  assert.deepEqual([list[5].back, list[2].back, (await callsOf(team))[0].back], ['Call back', 'Call again', 'Call group']);
});

test('a group has the calls placed in it, and one from Ring’s app where only that group has those people', async () => {
  assert.deepEqual((await callsOf(team)).map((c) => [c.ringid, c.text, c.note, c.group]), [['r_team', 'Missed call from Ana', 'Scout and Bo · 12 min', true]]);
  assert.deepEqual((await callsOf(trio)).map((c) => [c.ringid, c.text, c.note]), [['r_trio', 'You called the group', 'Ana and Bo · 1 min']]);
  assert.deepEqual(await callsOf(dm.direct('c:bo')), [], 'none of those is in the chat with Bo');
});

test('calls come with the page of messages they are between', async () => {
  assert.deepEqual((await callsOf(ana, `?since=${enc(iso(T0 + 1 * HOUR))}`)).map((c) => c.ringid), ['r_none', 'r_no', 'r_idecl', 'r_vm', 'r_bo']);
  assert.deepEqual((await callsOf(ana, `?since=${enc(iso(T0))}&until=${enc(iso(T0 + 1 * HOUR))}`)).map((c) => c.ringid), ['r_ans']);
  assert.deepEqual((await callsOf(ana, `?until=${enc(iso(T0))}`)).map((c) => c.ringid), ['r_old']);
  assert.deepEqual((await callsOf(team, `?until=${enc(iso(T0))}`)), []);
  assert.equal((await ask('GET', `/api/chats/${enc(ana)}/calls?since=soon`)).status, 400);
});

test('a Ring that is away: the messages come all the same, and the calls say so', async () => {
  ring.fail = (method, p) => (p === '/v1/calls' ? { status: 503, code: 'unavailable', message: 'Away.' } : null);
  assert.equal((await ok('GET', `/api/chats/${enc(ana)}/chat?peek=1`)).entries.length, 4);
  assert.equal((await ask('GET', `/api/chats/${enc(ana)}/calls`)).status, 503);
  ring.fail = null;
});

test('one call, opened: who came and went, what was said, and its recording', async () => {
  const p = await ok('GET', '/api/calls/r_ans/past?opus=1');
  assert.equal(p.call.text, 'Ana called you with video');
  assert.deepEqual(p.lines.map((l) => [l.from.name, !!l.from.me, l.ms, l.text]), [['Ana', false, 1000, 'Hi, can you hear me?'], ['Dev', true, 4000, 'Yes.']]);
  assert.deepEqual(p.people.map((x) => [x.name, !!x.placed, x.stays]), [
    ['Ana', true, [{ from: iso(T0 + 0.5 * HOUR), to: iso(T0 + 0.5 * HOUR + 257000) }]],
    ['Dev', false, [{ from: iso(T0 + 0.5 * HOUR + 5000), to: iso(T0 + 0.5 * HOUR + 257000) }]],
  ]);
  assert.deepEqual(p.recording, { state: 'ready', ms: 252000 });
  const whole = await ask('GET', '/api/calls/r_ans/audio?opus=1');
  assert.deepEqual([whole.status, whole.headers.get('content-type'), whole.headers.get('accept-ranges'), whole.body.length], [200, 'audio/mp4', 'bytes', 4000]);
  const part = await ask('GET', '/api/calls/r_ans/audio?opus=1', undefined, { Range: 'bytes=10-19' });
  assert.deepEqual([part.status, part.headers.get('content-range'), part.body.length], [206, 'bytes 10-19/4000', 10]);
  assert.equal(ring.asked.filter((a) => a.path === '/v1/calls/r_ans/recording' && a.headers['x-ring-supports'] === 'opus_audio').length, 2, 'asked as it was opened, and once for all the parts');
  const file = await ask('GET', `/api/calls/r_ans/audio?download=1&name=${enc('Call with Ana')}`);
  assert.match(file.headers.get('content-disposition'), /^attachment; filename\*=UTF-8''Call%20with%20Ana\.wav$/);
});

test('a group’s call says who never came and who was taken off it; its recording is asked back from the archive', async () => {
  const p = await ok('GET', '/api/calls/r_team/past?opus=1');
  assert.deepEqual(p.people.map((x) => [x.name, x.stays.length, !!x.removed, x.note || '']), [['Ana', 1, false, ''], ['Scout', 1, false, ''], ['Bo', 1, true, ''], ['Dev', 0, false, 'No answer']]);
  assert.equal(p.recording, null, 'who was not on it may not play it');
  assert.equal((await ask('GET', '/api/calls/r_team/audio')).status, 403);
  ring.pastOf('r_bo').recording = 'archived';
  assert.equal((await ok('GET', '/api/calls/r_bo/past')).recording.state, 'archived');
  assert.equal((await ask('GET', '/api/calls/r_bo/audio')).status, 404);
  const { recording } = await ok('POST', '/api/calls/r_bo/recording/restore');
  assert.equal(recording.state, 'restoring');
  assert.ok(Date.parse(recording.ready_by) > Date.now());
});

test('a voicemail: its words, its sound, and heard once it was played', async () => {
  const p = await ok('GET', '/api/calls/r_vm/past');
  assert.deepEqual([p.voicemail.text, p.voicemail.ms, p.voicemail.mine, p.voicemail.heard, p.recording], ['Call me back', 12000, false, false, null]);
  assert.equal((await ask('GET', '/api/calls/r_vm/voicemail')).body.toString(), 'a voicemail');
  await until('heard', async () => (await ok('GET', '/api/calls/r_vm/past')).voicemail.heard);
});

test('somebody else’s call is not opened, nor one that goes on read', async () => {
  ring.past({ ringid: 'r_theirs', from: 'c:ana', to: 'c:bo', at: T0 });
  assert.equal((await ask('GET', '/api/calls/r_theirs/recording')).status, 403);
  assert.equal((await ask('GET', '/api/calls/a%2Fb/past')).status, 400);
  const id = ring.calls('c:ana', 'ringing', { ringid: 'r_live' });
  ring.asked.length = 0;
  const p = await ok('GET', `/api/calls/${id}/past`);
  assert.deepEqual([p.call.how, p.call.note, p.lines, p.recording], ['going', 'Ringing…', [], null]);
  assert.ok(!ring.asked.some((a) => a.path.endsWith('/transcript')));
  ring.end(id, 'cancelled');
});

test('live: a missed call comes into the chat and the list, is unread, and seen once the chat is opened', async () => {
  const page = await opened('web-1');
  // The ones from before this page: missed after Beetle began to count them.
  const was = await until('the list has the calls', async () => { const i = await railItem(ana); return i?.last?.call && i; });
  assert.deepEqual([was.last.text, was.last.call?.ringid, was.unread], ['Missed call from Ana', 'r_live', 2 + 4], 'two missed since then, and four messages');
  assert.equal(was.said, iso(T0 + 3 * HOUR), 'when the last message was');
  await ok('GET', `/api/chats/${enc(ana)}/chat`);
  const read = await until('read', async () => { const i = await railItem(ana); return i.unread === 0 && i; });
  assert.equal(read.last.text, 'Missed call from Ana', 'still the last thing that happened there');

  const id = ring.calls('c:ana', 'ringing', { video: true });
  const first = await until('it is in the chat as it rings', () => page.of('call.log').find((e) => e.call.ringid === id));
  assert.deepEqual([first.key, first.cid, first.call.how, first.call.text], [`c:${ana}`, ana, 'going', 'Ana called you with video']);
  ring.end(id, 'missed');
  await until('missed', () => page.of('call.log').some((e) => e.call.ringid === id && e.call.how === 'missed' && e.call.text === 'Missed video call from Ana'));
  const now = await until('unread', async () => { const i = await railItem(ana); return i.unread === 1 && i; });
  assert.equal(now.last.call.ringid, id);
  await until('the apps’ lists are told', () => page.of('rail').some((e) => e.item.key === `c:${ana}` && e.item.last.call?.ringid === id));

  // Kept here now: another look at the chat asks Ring for nothing.
  ring.asked.length = 0;
  assert.equal((await callsOf(ana)).at(-1).ringid, id);
  assert.deepEqual(ring.asked.filter((a) => a.method === 'GET'), []);

  // With the chat in front of them it is no news, and a message after it is the last line again.
  await ok('POST', '/api/feed/web-1/focus', { cid: ana });
  await until('seen', async () => (await railItem(ana)).unread === 0);
  const again = ring.calls('c:ana');
  ring.end(again, 'missed');
  await until('the next one', () => page.of('call.log').some((e) => e.call.ringid === again && e.call.how === 'missed'));
  assert.equal((await railItem(ana)).unread, 0);
  dm.say(ana, 'c:ana', 'Sorry, wrong button');
  await until('the message', async () => { const i = await railItem(ana); return i.last.text === 'Sorry, wrong button' && !i.last.call; });
  page.close();
});

test('a call placed in a group from Beetle is the group’s, and says who is on it while it goes on', async () => {
  const page = await opened('web-2');
  ring.picksUp = false;
  const { call } = await ok('POST', `/api/chats/${enc(team)}/call`, { client: 'web-2', key: 'call-log-team-1' });
  ring.joins(call.ringid, 'c:ana');
  const on = await until('Ana is on it', () => page.of('call.log').find((e) => e.call.ringid === call.ringid && /Ana and you are on it/.test(e.call.note)));
  assert.deepEqual([on.key, on.call.text], ['c:g:team', 'You called the group']);
  ring.end(call.ringid);
  const over = await until('over', () => page.of('call.log').find((e) => e.call.ringid === call.ringid && e.call.how === 'answered'));
  assert.match(over.call.note, /^Ana · \d+ sec$/);
  page.close();
});

test('which group, and which calls were seen, last over a restart', async () => {
  await host.stop();
  await host.start();
  await ok('GET', '/api/rail');
  assert.ok((await callsOf(team)).some((c) => c.ringid === 'r_team'));
  const page = await opened('web-3');
  await until('the calls are read', async () => ring.asked.some((a) => a.path === '/v1/calls'));
  await new Promise((r) => { setTimeout(r, 300); });
  assert.equal((await railItem(ana)).unread, 0, 'seen before, and still');
  page.close();
});

test('calls that are over are counted, each once, and never who was on them', async () => {
  const calls = () => ph.events.filter((e) => e.event === 'call_ended').map((e) => e.properties);
  await until('the three', () => calls().length >= 3);
  assert.deepEqual(calls().map((c) => [c.how, c.whom, c.call, c.minutes]), [['missed', 'people', 'video', '0'], ['missed', 'people', 'audio', '0'], ['answered', 'people', 'audio', '0']]);
  assert.ok(!/c:|si:|Ana|web-\d/.test(JSON.stringify(ph.events)));
});
