// Which device it is that asks: `from`, apart from the part called "device" (torch, ringer, brightness), and the
// ways the apps people already have say it. And that a phone's inbox never passes over what it did not hand out.
// Run from the project folder: node --test test/
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ME = { id: 'c:dev', uuid: '00000000-0000-4000-8000-000000000000', display_name: 'Dev Carbon' };
const signIn = (sid) => ({ sid, mode: 'dev', account: ME, tokens: {} });
const [PHONE_S, MAC_S, WEB, SHARED, NEW] = ['phone', 'mac', 'web', 'shared', 'new'].map(signIn);
const PHONE = 'phone-0000-1111-2222';
const MAC = 'mac-00000-1111-2222';
const ORIGIN = 'http://beetle.test';
let phone;
let data = '';
let scout;
let juniper;                              // allowed notifications on all their devices, so what it sends is for any
const routes = new Map();
// Through the routes, as an app calls them.
const put = (session, url, body) => { const [, what, name] = /^\/access\/(\w+)\/(.+)$/.exec(url); return routes.get(`PUT /api/phone/access/${what}/`)({ session, params: { h: name, cap: name, target: name }, body }); };
const access = (session, body) => put(session, '/access/silicons/scout', body);
const refOf = (session, device) => phone.stateFor(ME.id, session, device).devices.find((d) => d.this).id;
const may = (cap, device = PHONE, session = PHONE_S) => { const r = phone.read(ME.id); return phone.may(phone.view(r, refOf(session, device)), 'scout', cap); };
const refused = (fn, status, code) => assert.throws(fn, (e) => { assert.deepEqual([e.status, e.code], [status, code], e.message); return true; });

before(async () => {
  data = fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-asking-test-'));
  Object.assign(process.env, { BEETLE_DATA: data, BEETLE_DEV: '1' });
  const records = await import('../server/records.js');
  phone = await import('../server/phone.js');
  scout = { handle: 'scout', id: 'si:scout', uuid: '00000000-0000-4000-8000-00000000005c', displayName: 'Scout', owner: ME.id, stage: 'deployed' };
  juniper = { ...scout, handle: 'juniper', id: 'si:juniper', uuid: '00000000-0000-4000-8000-0000000000ff', displayName: 'Juniper' };
  records.saveSpec(scout, { create: true });
  records.saveSpec(juniper, { create: true });
  phone.routes((method, pattern, fn) => routes.set(`${method} ${pattern.replace(/:\w+$/, '')}`, fn), () => {});
  phone.register(PHONE_S, PHONE, { name: 'Pixel 9', platform: 'android', os: '16', app: '1.11.0', app_code: 17, can: { notify: true, location: 'always', device: true, calendar: false } });
  phone.register(MAC_S, MAC, { name: 'MacBook Pro', platform: 'macos', os: '27.0', app: '1.0', can: { terminal: true, files: true } });
});
after(() => { fs.rmSync(data, { recursive: true, force: true }); setTimeout(() => process.exit(0), 50).unref(); });

test('the part “device” is allowed from a phone, with from, and from anywhere with target', () => {
  assert.equal(may('device'), false);
  assert.deepEqual(access(PHONE_S, { device: 'yes', from: PHONE }).changed.allowed, ['device']);
  assert.equal(may('device'), true);
  assert.deepEqual(access(PHONE_S, { device: 'no', from: PHONE }).changed.removed, ['device']);
  assert.equal(may('device'), false);
  assert.deepEqual(access(WEB, { device: 'yes', target: refOf(PHONE_S, PHONE) }).changed.allowed, ['device']);
  assert.equal(may('device'), true);
  access(WEB, { device: 'ask', target: refOf(PHONE_S, PHONE) });
  assert.equal(may('device'), false);
  // With target alone from the phone itself, as its app may send it to a Beetle that does not know from yet.
  assert.deepEqual(access(PHONE_S, { device: 'yes', target: refOf(PHONE_S, PHONE) }).changed.allowed, ['device']);
  assert.equal(may('device'), true);
  access(PHONE_S, { device: 'ask', target: refOf(PHONE_S, PHONE) });
  assert.equal(may('device'), false);
  // From the web for every device they have: no id is looked for in it.
  access(WEB, { device: 'yes' });
  assert.equal(may('device'), true);
  access(WEB, { device: 'ask' });
});

test('from says who asks for the other parts too: only there, and it takes care of its own settings', () => {
  const before = phone.inbox(PHONE_S, 0, PHONE).seq;
  const said = access(PHONE_S, { calendar: 'yes', from: PHONE });
  assert.deepEqual([said.changed.allowed, said.changed.on_phone], [['calendar'], ['calendar']]);
  assert.equal(phone.inbox(PHONE_S, before, PHONE).items[0].device, PHONE);         // the notice to turn it on is this phone's own
  assert.deepEqual(phone.read(ME.id).access.silicons.scout?.calendar, undefined);     // this phone alone
  // One from Beetle's web page is anybody's to show.
  access(PHONE_S, { calendar: 'no', from: PHONE });
  const later = phone.inbox(PHONE_S, 0, PHONE).seq;
  access(WEB, { calendar: 'yes', target: refOf(PHONE_S, PHONE) });
  assert.equal(phone.inbox(PHONE_S, later, PHONE).items[0].device, null);
});

test('the way the apps people already have say it still works', () => {
  access(PHONE_S, { calendar: 'no', device: PHONE });
  assert.equal(may('calendar'), false);
  assert.deepEqual(access(PHONE_S, { location: 'yes', device: PHONE }).changed.allowed, ['location']);
  assert.equal(phone.read(ME.id).devices[PHONE].access.scout.location, 'yes');
  access(PHONE_S, { location: 'no', device: PHONE, from: PHONE });                   // both, and the same
  assert.equal(may('location'), false);
  refused(() => access(PHONE_S, { location: 'yes', device: 'phone-nobody-knows' }), 404, 'not_found');
  refused(() => access(PHONE_S, { location: 'yes', from: 'phone-nobody-knows' }), 404, 'not_found');
  refused(() => access(PHONE_S, { location: 'yes', device: { id: PHONE } }), 400, 'invalid_input');
  assert.equal(may('location'), false);
});

test('a terminal is allowed on the computer itself alone, whatever from and device say', () => {
  const target = refOf(MAC_S, MAC);
  const there = () => may('terminal', MAC, MAC_S);
  for (const body of [{ from: PHONE, device: MAC }, { from: MAC, device: PHONE }]) {
    for (const session of [PHONE_S, MAC_S, WEB]) refused(() => access(session, { terminal: 'yes', target, ...body }), 400, 'invalid_input');
    refused(() => put(PHONE_S, `/access/devices/${target}`, { on: true, ...body }), 400, 'invalid_input');
  }
  // Named, but not over that computer's own sign-in; and the word for a part is nobody's id.
  for (const [session, body] of [[PHONE_S, { from: PHONE }], [PHONE_S, { from: MAC }], [WEB, { device: MAC }], [WEB, {}], [PHONE_S, { from: PHONE, device: 'yes' }], [MAC_S, { device: 'yes' }]]) {
    refused(() => access(session, { terminal: 'yes', target, ...body }), 403, 'only_on_computer');
    refused(() => access(session, { target, levels: { terminal: 'always' }, ...body }), 403, 'only_on_computer');
  }
  assert.equal(there(), false);
  access(MAC_S, { terminal: 'yes', target, from: MAC, levels: { terminal: 'ask' } });
  assert.equal(there(), true);
  put(WEB, `/access/devices/${target}`, { on: false });
  refused(() => put(PHONE_S, `/access/devices/${target}`, { on: true, from: PHONE }), 403, 'only_on_computer');
  put(MAC_S, `/access/devices/${target}`, { on: true, from: MAC });
  access(MAC_S, { terminal: 'no', target, device: MAC });
  assert.equal(there(), false);
  access(MAC_S, { terminal: 'yes', target, device: MAC });                            // as before
  assert.equal(there(), true);
});

test('a request is answered with from as with device, and not with two', async () => {
  const target = refOf(MAC_S, MAC);
  const q = phone.request({ ...scout, target }, ME.id, { caps: ['files'], why: 'To read your notes' }, ORIGIN);
  await assert.rejects(phone.answerRequest(MAC_S, q.request, { answer: 'allow', from: MAC, device: PHONE }), { status: 400 });
  await assert.rejects(phone.answerRequest(WEB, q.request, { answer: 'allow' }), { status: 403, code: 'only_on_computer' });
  assert.deepEqual((await phone.answerRequest(MAC_S, q.request, { answer: 'allow', from: MAC })).answered.caps, ['files']);
});

test('two devices on one sign-in: each gets what is for it, and nothing is passed over', async () => {
  const [OLD, NOW] = ['pixel-before-reset', 'pixel-after-reset1'];
  const can = { notify: true };
  phone.register(SHARED, OLD, { name: 'Pixel 9', platform: 'android', app: '1.11.0', app_code: 17, can });
  await new Promise((r) => { setTimeout(r, 5); });
  phone.register(SHARED, NOW, { name: 'Pixel 9', platform: 'android', app: '1.11.0', app_code: 17, can });
  for (const handle of ['scout', 'juniper']) put(WEB, `/access/silicons/${handle}`, { notify: 'yes' });
  const send = (device, title) => phone.notify(device ? { ...scout, target: refOf(SHARED, device) } : juniper, ME.id, { title }, ORIGIN);
  const start = phone.inbox(SHARED, 0, NOW).seq;
  await send(NOW, 'For the new one'); await send(null, 'For both'); await send(OLD, 'For the old one'); await send(NOW, 'And again');
  const titles = (got) => got.items.map((i) => i.title);
  assert.deepEqual(titles(phone.inbox(SHARED, start, NOW)), ['For the new one', 'For both', 'And again']);
  assert.deepEqual(titles(phone.inbox(SHARED, start, OLD)), ['For both', 'For the old one']);
  // An app that does not say which it is: the one seen last, reading on from what it is given.
  const first = phone.inbox(SHARED, start);
  assert.deepEqual(titles(first), ['For the new one', 'For both', 'And again']);
  assert.deepEqual(phone.inbox(SHARED, first.seq).items, []);
  await send(NOW, 'Later');
  assert.deepEqual(titles(phone.inbox(SHARED, first.seq)), ['Later']);
  // The old one is opened: now it is the one seen last.
  await new Promise((r) => { setTimeout(r, 5); });
  phone.register(SHARED, OLD, { name: 'Pixel 9', platform: 'android', app: '1.11.0', app_code: 17, can });
  assert.deepEqual(titles(phone.inbox(SHARED, start)), ['For both', 'For the old one']);
});

test('signed in again, and not yet known by it: what is for this phone waits until it is', async () => {
  const start = phone.inbox(PHONE_S, 0, PHONE).seq;
  const send = (target, title) => phone.notify(target ? { ...scout, target } : juniper, ME.id, { title }, ORIGIN);
  const mine = refOf(PHONE_S, PHONE);
  await send(null, 'For any'); await send(mine, 'Only here'); await send(null, 'After');
  for (const device of [undefined, PHONE]) {
    const got = phone.inbox(NEW, start, device);
    assert.deepEqual(got.items.map((i) => i.title), ['For any']);
    assert.deepEqual([phone.inbox(NEW, got.seq, device).items, phone.inbox(NEW, got.seq, device).seq], [[], got.seq]);
  }
  const { seq } = phone.inbox(NEW, start);
  phone.register(NEW, PHONE, { name: 'Pixel 9', platform: 'android', app: '1.11.0', app_code: 17, can: { notify: true } });
  assert.deepEqual(phone.inbox(NEW, seq).items.map((i) => i.title), ['Only here', 'After']);
});
