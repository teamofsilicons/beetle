// Pushes to iPhones, against a stand-in for Apple's push service (HTTP/2): what goes and how it is
// signed, what each of Beetle's pushes becomes for an iPhone, that a dead token is dropped, a key
// Apple refuses turns push off, and a silicon's work followed as a Live Activity.
// Run from the project folder: node --test test/
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http2 from 'node:http2';
import os from 'node:os';
import path from 'node:path';

const ME = { id: 'c:dev', uuid: '00000000-0000-4000-8000-000000000000', display_name: 'Dev Carbon' };
const SESSION = { sid: 'dev', mode: 'dev', account: ME, tokens: {} };
const ANA = { sid: 'ana', mode: 'dev', account: { id: 'c:ana', uuid: '00000000-0000-4000-8000-0000000000a2', display_name: 'Ana' }, tokens: {} };
const ORIGIN = 'http://beetle.test';
const IPHONE = 'iphone-0000-1111-2222';
const hex = (c, n = 64) => c.repeat(n);
const tick = (ms = 25) => new Promise((r) => setTimeout(r, ms));

const apple = { sends: [], answer: () => ({ status: 200 }) };
const server = http2.createServer();
server.on('stream', (stream, headers) => {
  let body = '';
  stream.setEncoding('utf8');
  stream.on('data', (c) => { body += c; });
  stream.on('end', () => {
    const got = { path: headers[':path'], headers, body: JSON.parse(body || '{}') };
    apple.sends.push(got);
    const a = apple.answer(got);
    stream.respond({ ':status': a.status, 'content-type': 'application/json' });
    stream.end(a.reason ? JSON.stringify({ reason: a.reason }) : '');
  });
});

let apns;
let push;
let phone;
let working;
let records;
let sup;
let publicKey;
let data = '';
let spec;

before(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  data = fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-apns-test-'));
  const pair = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  publicKey = pair.publicKey;
  const file = path.join(data, 'AuthKey_ABCDE12345.p8');
  fs.writeFileSync(file, pair.privateKey.export({ type: 'pkcs8', format: 'pem' }));
  Object.assign(process.env, {
    BEETLE_DATA: data, BEETLE_DEV: '1', BEETLE_APNS_KEY_FILE: file, BEETLE_APNS_TEAM_ID: 'TEAM123456',
    BEETLE_APNS_TEST_URL: `http://127.0.0.1:${server.address().port}`,
  });
  records = await import('../server/records.js');
  apns = await import('../server/apns.js');
  push = await import('../server/push.js');
  phone = await import('../server/phone.js');
  working = await import('../server/live.js');
  sup = await import('../server/supervisor.js');
  spec = { handle: 'scout', id: 'si:scout', uuid: '00000000-0000-4000-8000-00000000005c', displayName: 'Scout', owner: ME.id, stage: 'deployed' };
  records.saveSpec(spec, { create: true });
});
after(() => {
  apns.standInFor(null);
  apns.forgetForTests();
  server.close();
  fs.rmSync(data, { recursive: true, force: true });
  setTimeout(() => process.exit(0), 50).unref();      // the kept feed's timers are not this test's to wait for
});

test('a push goes to Apple signed by the key, to the right service, topic and kind', async () => {
  assert.equal(apns.configured(), true);
  assert.equal(push.enabled('ios'), true);
  assert.equal(push.enabled('android'), false);       // no Firebase key here: Android phones look for themselves
  const got = await apns.send({ token: hex('a'), env: 'development', type: 'alert', ttl: 60, collapse: 'x', payload: { aps: { alert: { title: 'Beetle', body: 'New message' } } } });
  assert.equal(got, 'sent');
  const s = apple.sends.at(-1);
  assert.equal(s.path, `/3/device/${hex('a')}`);
  assert.equal(s.headers['apns-topic'], 'com.teamofsilicons.beetle');
  assert.equal(s.headers['apns-push-type'], 'alert');
  assert.equal(s.headers['apns-priority'], '10');
  assert.equal(s.headers['apns-collapse-id'], 'x');
  assert.ok(Math.abs(Number(s.headers['apns-expiration']) - (Date.now() / 1000 + 60)) < 5);
  assert.deepEqual(s.body, { aps: { alert: { title: 'Beetle', body: 'New message' } } });
  const [h, c, sig] = s.headers.authorization.replace(/^bearer /, '').split('.');
  assert.deepEqual(JSON.parse(Buffer.from(h, 'base64url')), { alg: 'ES256', kid: 'ABCDE12345' });
  assert.equal(JSON.parse(Buffer.from(c, 'base64url')).iss, 'TEAM123456');
  assert.ok(crypto.verify('sha256', Buffer.from(`${h}.${c}`), { key: publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(sig, 'base64url')));

  // The same sign-in for the next push (Apple refuses providers that make new ones often); a
  // quiet wake goes at Apple's low priority, a call to the VoIP topic.
  await apns.send({ token: hex('a'), type: 'background', payload: { aps: { 'content-available': 1 } } });
  assert.equal(apple.sends.at(-1).headers.authorization, s.headers.authorization);
  assert.equal(apple.sends.at(-1).headers['apns-priority'], '5');
  await apns.send({ token: hex('b'), type: 'voip', kind: 'voip', payload: { aps: {} } });
  assert.equal(apple.sends.at(-1).headers['apns-topic'], 'com.teamofsilicons.beetle.voip');
  // Not a token of Apple's: never sent.
  const n = apple.sends.length;
  assert.equal(await apns.send({ token: 'fcm-token-aaaaaaaaaaaaaaaaaaaaaaaa', payload: {} }), 'gone');
  assert.equal(apple.sends.length, n);
});

test('a token Apple no longer knows is gone; a refusal for another reason is a failure', async () => {
  apple.answer = () => ({ status: 410, reason: 'Unregistered' });
  assert.equal(await apns.send({ token: hex('a'), payload: {} }), 'gone');
  apple.answer = () => ({ status: 400, reason: 'BadDeviceToken' });
  assert.equal(await apns.send({ token: hex('a'), payload: {} }), 'gone');
  apple.answer = () => ({ status: 429, reason: 'TooManyRequests' });
  assert.equal(await apns.send({ token: hex('a'), payload: {} }), 'failed');
  // Its clock ran ahead of ours: a new sign-in, once, and the push goes.
  let asked = 0;
  apple.answer = () => (asked++ === 0 ? { status: 403, reason: 'ExpiredProviderToken' } : { status: 200 });
  assert.equal(await apns.send({ token: hex('a'), payload: {} }), 'sent');
  assert.equal(asked, 2);
  apple.answer = () => ({ status: 200 });
});

test('what each of Beetle’s pushes is for an iPhone', () => {
  const d = { platform: 'ios', push: hex('a'), voip: hex('b'), widgets_push: hex('c'), env: 'development' };
  const one = (data, opts) => apns.messagesFor(d, data, opts);

  const [m] = one({ type: 'message', key: 'c:x', at: 5, for: ME.id });
  assert.equal(m.type, 'alert');
  assert.equal(m.token, hex('a'));
  assert.equal(m.env, 'development');
  assert.equal(m.payload.aps['mutable-content'], 1);          // the app's extension puts the words in
  assert.equal(m.payload.aps['thread-id'], 'c:x');
  assert.deepEqual(m.payload.beetle, { type: 'message', key: 'c:x', at: 5, for: ME.id });

  const [read] = one({ type: 'read', key: 'c:x', for: ME.id }, { urgent: false, collapse: 'read-c:x' });
  assert.equal(read.type, 'background');
  assert.deepEqual(read.payload.aps, { 'content-available': 1 });
  assert.equal(read.collapse, 'read-c:x');

  // A call rings through the system's own call screen, by the VoIP token alone.
  const ring = one({ type: 'call', ringing: { ringid: 'rg_1', from: { name: 'Ana' } }, for: ME.id }, { ttl: 30 });
  assert.equal(ring.length, 1);
  assert.deepEqual([ring[0].field, ring[0].type, ring[0].kind, ring[0].token, ring[0].ttl], ['voip', 'voip', 'voip', hex('b'), 30]);
  assert.equal(ring[0].payload.beetle.ringing.ringid, 'rg_1');
  // With no VoIP token (calls ringing is off on that phone), a call is not told another way.
  assert.deepEqual(apns.messagesFor({ ...d, voip: null }, { type: 'call', ringing: { ringid: 'rg_1', from: { name: 'Ana' } }, for: ME.id }), []);
  const [gone] = one({ type: 'call.gone', ringid: 'rg_1', for: ME.id });
  assert.equal(gone.type, 'background');

  // The phone tools: the widgets read theirs again, and the app is woken; with something to show,
  // a notification the app fills in with the item it names; only that item's own push replaces it.
  const quiet = one({ type: 'phone', for: ME.id }, { urgent: false, collapse: 'phone' });
  assert.deepEqual(quiet.map((x) => [x.field, x.type]), [['widgets_push', 'widgets'], ['push', 'background']]);
  assert.equal(quiet[0].kind, 'push-type.widgets');
  assert.deepEqual(quiet[0].payload, { aps: { 'content-changed': true } });
  const shown = one({ type: 'phone', item: 'n_abc123', for: ME.id }, { urgent: true, show: true, collapse: 'n_abc123' });
  assert.deepEqual(shown.map((x) => [x.field, x.type]), [['widgets_push', 'widgets'], ['push', 'alert']]);
  assert.equal(shown[1].payload.beetle.urgent, true);
  assert.equal(shown[1].payload.beetle.item, 'n_abc123');
  assert.equal(shown[1].collapse, 'n_abc123');
  // A phone with only its VoIP token is sent nothing else.
  assert.deepEqual(apns.messagesFor({ platform: 'ios', voip: hex('b') }, { type: 'message', key: 'c:x' }), []);
});

test('an iPhone registers its tokens; pushes reach it Apple’s way; a dead token is dropped', async () => {
  const sent = [];
  let answer = () => 'sent';
  apns.standInFor((message) => { sent.push(message); return answer(message); });
  const body = { name: 'iPhone', platform: 'ios', os: '26.1', tz: 'Asia/Kolkata', push: hex('A'), voip: hex('b'), widgets_push: 'not-hex', env: 'development', can: { notify: true } };
  const state = phone.register(SESSION, IPHONE, body);
  assert.equal(state.push, true);
  const d = phone.read(ME.id).devices[IPHONE];
  assert.deepEqual([d.platform, d.push, d.voip, d.widgets_push, d.env], ['ios', hex('a'), hex('b'), null, 'development']);
  assert.equal(phone.stateFor(ME.id, SESSION).push, true);

  const k = { unread: new Map() };
  phone.onFeed(ME.id, k, { type: 'message', cid: 'c:ana::c:dev', key: 'c:c:ana::c:dev', entry: { id: 'dm-1', role: 'other', text: 'Lunch?', at: '2026-12-08T10:00:00Z', from: { id: 'c:ana', name: 'Ana' } } });
  await tick();
  assert.deepEqual([sent.at(-1).type, sent.at(-1).token, sent.at(-1).env, sent.at(-1).topic], ['alert', hex('a'), 'development', 'com.teamofsilicons.beetle']);
  assert.ok(!/Lunch|Ana/.test(JSON.stringify(sent.at(-1))));  // never the words, nor who said them

  phone.onFeed(ME.id, k, { type: 'call.ring', call: { ringid: 'rg_1', invitation: 'inv_1', expires_in_ms: 30000, from: { id: 'c:ana', name: 'Ana' } } });
  await tick();
  assert.deepEqual([sent.at(-1).type, sent.at(-1).token, sent.at(-1).topic], ['voip', hex('b'), 'com.teamofsilicons.beetle.voip']);
  assert.ok(sent.at(-1).expiration - Date.now() / 1000 <= 31);

  // A silicon's notification is something to show: a notification, not a quiet wake.
  phone.setAccess(SESSION, 'scout', { notify: 'yes' });
  await tick();
  assert.equal(sent.at(-1).type, 'background');               // what a silicon may use changed: quiet
  phone.notify(spec, ME.id, { title: 'Now' }, ORIGIN);
  await tick();
  assert.equal(sent.at(-1).type, 'alert');
  assert.equal(sent.at(-1).payload.beetle.type, 'phone');
  assert.ok(!/Now/.test(JSON.stringify(sent.at(-1))));

  // Apple no longer knows the VoIP token: that one is forgotten, the other stays.
  answer = (m) => (m.type === 'voip' ? 'gone' : 'sent');
  phone.onFeed(ME.id, k, { type: 'call.ring', call: { ringid: 'rg_2', expires_in_ms: 30000, from: { name: 'Ana' } } });
  await tick();
  assert.deepEqual([phone.read(ME.id).devices[IPHONE].voip, phone.read(ME.id).devices[IPHONE].push], [null, hex('a')]);
  assert.ok(phone.stateFor(ME.id).devices.some((d) => d.name === 'iPhone'), 'which says nothing of whether the app is there');
  answer = () => 'sent';

  // The phone signs in as someone else: its tokens are no longer the first carbon's.
  phone.register(ANA, 'iphone-of-ana-0000', { ...body, voip: null });
  assert.equal(phone.read(ME.id).devices[IPHONE].push, null);
  assert.equal(phone.read(ANA.account.id).devices['iphone-of-ana-0000'].push, hex('a'));
  apns.standInFor(null);
});

test('a silicon’s work is followed as a Live Activity until its answer', async () => {
  const sent = [];
  apns.standInFor((message) => { sent.push(message); return 'sent'; });
  await assert.rejects(async () => working.follow(SESSION, 'c:someone', { token: hex('d') }), /silicon/);
  await assert.rejects(async () => working.follow(SESSION, 's:scout', { token: 'nope' }), /token/);
  assert.deepEqual(working.follow(SESSION, 's:scout', { token: hex('d'), env: 'development' }), { ok: true, push: true });
  assert.equal(working.following(ME.id, 'scout'), true);

  sup.notify('scout', { type: 'turn.step', carbon: 'c:other', step: { id: 'x', label: 'Someone else’s', status: 'in_progress' } });
  sup.notify('scout', { type: 'turn.step', carbon: ME.id, step: { id: 'a', label: 'Reading notes.md', status: 'completed' } });
  sup.notify('scout', { type: 'turn.step', carbon: ME.id, step: { id: 'b', label: 'Searching the web', status: 'in_progress' } });
  await tick(60);
  // Both steps in one push: the activity is told at most once in two seconds.
  assert.equal(sent.length, 1);
  const u = sent[0];
  assert.deepEqual([u.type, u.topic, u.token, u.env, u.priority], ['liveactivity', 'com.teamofsilicons.beetle.push-type.liveactivity', hex('d'), 'development', 5]);
  assert.equal(u.payload.aps.event, 'update');
  assert.deepEqual(u.payload.aps['content-state'], { label: 'Searching the web', steps: 2, done: 1, finished: false, answer: '' });

  sup.notify('scout', { type: 'turn.end', carbon: ME.id, entry: { role: 'silicon', text: 'Here is what I found:\n\nthree things.' } });
  await tick();
  const e = sent.at(-1);
  assert.equal(e.payload.aps.event, 'end');
  assert.equal(e.priority, 10);
  assert.deepEqual(e.payload.aps['content-state'], { label: 'Answered', steps: 2, done: 2, finished: true, answer: 'Here is what I found: three things.' });
  assert.ok(e.payload.aps['dismissal-date'] > Date.now() / 1000);
  assert.equal(working.following(ME.id, 'scout'), false);

  // Followed again, then the app is back on screen: nothing more is told.
  working.follow(SESSION, 's:scout', { token: hex('d') });
  working.unfollow(SESSION, 's:scout');
  const n = sent.length;
  sup.notify('scout', { type: 'turn.step', carbon: ME.id, step: { id: 'c', label: 'More', status: 'in_progress' } });
  await tick(60);
  assert.equal(sent.length, n);
  apns.standInFor(null);
});

test('a key Apple refuses turns push to iPhones off', async () => {
  apple.answer = () => ({ status: 403, reason: 'InvalidProviderToken' });
  assert.equal(await apns.send({ token: hex('a'), payload: {} }), 'off');
  assert.equal(apns.enabled(), false);
  assert.equal(push.enabled('ios'), false);
  const n = apple.sends.length;
  assert.equal(await apns.send({ token: hex('a'), payload: {} }), 'off');     // not asked again for a while
  assert.equal(apple.sends.length, n);
  apple.answer = () => ({ status: 200 });
});

test('a time rule fires from Beetle when every phone is an iPhone: once, under the id the app reports it by', async () => {
  apns.standInFor(() => 'sent');
  phone.register(SESSION, IPHONE, { name: 'iPhone', platform: 'ios', os: '26.1', tz: 'Asia/Kolkata', push: hex('a'), env: 'development', can: { notify: true, exact_alarms: true } });
  phone.setAccess(SESSION, 'scout', { notify: 'yes', triggers: 'yes' });
  const rule = phone.addRule(spec, ME.id, { when: { kind: 'time', at: '+2m' }, notify: { title: 'Stretch' } }, ORIGIN).rule;
  const at = Date.parse(rule.when.at);
  assert.equal(await phone.fireTimeRules(at - 60000), 0);     // not yet
  assert.equal(await phone.fireTimeRules(at), 1);
  assert.equal(phone.read(ME.id).rules.some((r) => r.id === rule.id), false);   // a one-time rule is gone
  assert.equal(await phone.fireTimeRules(at), 0);
  // The app tells of the same firing when it next runs: heard already.
  const told = await phone.events(SESSION, { device: IPHONE, events: [{ id: `ru-${rule.id}-${Math.floor(at / 60000)}`, kind: 'rule', at: rule.when.at, rule: rule.id }] });
  assert.equal(told.took, 0);

  // With an Android phone too, that phone fires its own rules: Beetle leaves them alone.
  phone.register(SESSION, 'android-1', { name: 'Pixel', platform: 'android', os: '16', tz: 'Asia/Kolkata', can: { notify: true, exact_alarms: true } });
  const other = phone.addRule(spec, ME.id, { when: { kind: 'time', at: '+9m' }, notify: { title: 'Tea' } }, ORIGIN).rule;
  assert.equal(await phone.fireTimeRules(Date.parse(other.when.at)), 0);
  apns.standInFor(null);
});
