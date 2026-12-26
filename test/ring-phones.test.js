// A phone with Beetle closed, in Silicon Ring (server/phone.js, feed.js, ringing.js): it can be sent a call, it is
// told of one by push, on that phone alone, and it rings as Ring was told it should.
// Run from the project folder: node --test test/
//
// No network: Silicon Ring is a stand-in on this machine (standins/ring.js), and so are FCM and Apple's push.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRing } from './standins/ring.js';

const PUSH = { pixel: 'token-pixel-aaaaaaaaaaaaaaaaaaaaaaaa', tablet: 'token-tablet-bbbbbbbbbbbbbbbbbbbbbbb' };
const pushed = [];
let ring;
let phone;
let oncall;
let ringing;
let apns;
let push;
let data;
let s;
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
const until = async (what, fn) => { for (let i = 0; i < 100; i += 1) { const v = fn(); if (v) return v; await wait(30); } return assert.fail(`not in time: ${what}`); };
const inRing = (name) => ring.devices().filter((d) => d.name === name);
const to = (token, type) => pushed.filter((m) => m.token === token && m.data.type === type);
const about = (name, token) => ({ platform: 'android', name, model: name, tz: 'Asia/Kolkata', app: '1.9.0', push: token, can: { notify: true } });

before(async () => {
  ring = await createRing();
  data = fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-ring-phones-'));
  const { sids, sessions } = ring.signIns(['pixel', 'tablet', 'web', 'again']);
  fs.writeFileSync(path.join(data, 'sessions.json'), JSON.stringify(sessions));
  Object.assign(process.env, { BEETLE_DATA: data, BEETLE_DEV: '0', BEETLE_OWNERS: 'c:dev', SILICON_RING_BACKEND_URL: ring.url, SILICON_ACCOUNTS_BACKEND_URL: ring.url, SILICON_DM_BACKEND_URL: 'http://127.0.0.1:9', BEETLE_INTERFACE_ID: 'beetle-test' });
  s = Object.fromEntries(Object.entries(sids).map(([k, sid]) => [k, { sid, ...sessions[sid] }]));
  apns = await import('../server/apns.js');
  push = await import('../server/push.js');
  phone = await import('../server/phone.js');
  oncall = await import('../server/oncall.js');
  ringing = await import('../server/ringing.js');
  push.standInFor((m) => { pushed.push(m); return m.token === 'token-dead-cccccccccccccccccccccccc' ? 'gone' : 'sent'; });
});
after(async () => {
  push.standInFor(null);
  await ring.close();
  fs.rmSync(data, { recursive: true, force: true });
  setTimeout(() => process.exit(0), 50).unref();
});

test('closed, each phone Beetle can wake is there in Ring, by its own name', async () => {
  phone.register(s.pixel, 'pixel-0001', about('Pixel 9', PUSH.pixel));
  phone.register(s.tablet, 'tablet-0001', about('Galaxy Tab', PUSH.tablet));
  await until('both there', () => inRing('Pixel 9')[0]?.online && inRing('Galaxy Tab')[0]?.online);
  assert.equal(ring.devices().length, 2, 'and nothing else is');
});

test('a call sent to one is told to that phone alone, and put away there when it is over', async () => {
  const ringid = ring.calls('c:ana', 'ringing', { video: true });
  await until('both ring', () => to(PUSH.pixel, 'call').length && to(PUSH.tablet, 'call').length);
  const rang = to(PUSH.pixel, 'call')[0].data;
  assert.deepEqual([rang.video, JSON.parse(rang.ringing).video], ['true', true]);
  ring.on(ringid, inRing('Galaxy Tab')[0].device_id);
  await oncall.send(s.tablet, ringid, { device: inRing('Pixel 9')[0].device_id });
  const [m] = await until('the push', () => to(PUSH.pixel, 'call.offer').length && to(PUSH.pixel, 'call.offer'));
  const offer = JSON.parse(m.data.offer);
  assert.deepEqual([offer.ringid, offer.with.name, offer.from.name, offer.to.name], [ringid, 'Ana', 'Galaxy Tab', 'Pixel 9']);
  assert.deepEqual([m.data.video, offer.video], ['true', true]);
  assert.ok(offer.expires_in_ms > 50000);
  assert.equal(m.android.priority, 'HIGH');
  assert.ok(Number.parseInt(m.android.ttl, 10) <= 60, 'not delivered once it is over');
  assert.equal(to(PUSH.tablet, 'call.offer').length, 0);
  await oncall.media(s.pixel, ringid, { client: 'android-1', name: 'Pixel 9', take: true });
  const [gone] = await until('put away', () => to(PUSH.pixel, 'call.offer.gone').length && to(PUSH.pixel, 'call.offer.gone'));
  assert.deepEqual([gone.data.ringid, gone.data.reason], [ringid, 'taken']);
  assert.equal(to(PUSH.pixel, 'call.offer').length, 1, 'told once');
  ring.end(ringid);
  const sids = Object.values(s).map((x) => x.sid);
  const keys = ring.asked.map((r) => r.headers['x-ring-device']).filter(Boolean);
  for (const secret of [...sids, ...keys]) assert.ok(!JSON.stringify(pushed).includes(secret), 'no push says how they are signed in');
});

test('on an iPhone it is a notification, not the call screen', () => {
  const [m, ...more] = apns.messagesFor({ platform: 'ios', push: 'a'.repeat(64), voip: 'b'.repeat(64) }, { type: 'call.offer', offer: { ringid: 'ring_9' } }, { ttl: 60 });
  assert.equal(more.length, 0);
  assert.deepEqual([m.field, m.type, m.ttl, m.payload.aps.alert.body, m.payload.beetle.offer.ringid], ['push', 'alert', 60, 'Take your call here?', 'ring_9']);
  const [gone] = apns.messagesFor({ platform: 'ios', push: 'a'.repeat(64) }, { type: 'call.offer.gone', ringid: 'ring_9' }, { ttl: 60 });
  assert.equal(gone.type, 'background');
});

test('a phone Ring was told not to ring stays quiet, and the other rings', async () => {
  pushed.length = 0;
  await fetch(`${ring.url}/v1/devices/current`, { method: 'PUT', headers: { Authorization: `Bearer ${s.pixel.tokens.apps.ring.access_token}`, 'X-Ring-Device': ring.asked.find((r) => r.body?.name === 'Pixel 9').headers['x-ring-device'], 'Content-Type': 'application/json' }, body: '{"ring_enabled":false}' });
  await wait(100);
  const ringid = ring.calls('si:scout');
  await until('the tablet rings', () => to(PUSH.tablet, 'call').length);
  await wait(100);
  assert.equal(to(PUSH.pixel, 'call').length, 0);
  assert.equal(ringing.now('c:dev').length, 1);
  ring.end(ringid);
});

test('taken off the list from another device, a closed phone stays off, and quiet, until Beetle is opened there', async () => {
  const id = inRing('Pixel 9')[0].device_id;
  await fetch(`${ring.url}/v1/devices/current`, { method: 'PUT', headers: { Authorization: `Bearer ${s.pixel.tokens.apps.ring.access_token}`, 'X-Ring-Device': ring.asked.find((r) => r.body?.name === 'Pixel 9').headers['x-ring-device'], 'Content-Type': 'application/json' }, body: '{"ring_enabled":true}' });
  ring.remove(id);
  await wait(300);
  phone.register(s.tablet, 'tablet-0001', about('Galaxy Tab', PUSH.tablet));      // something else of theirs opens
  await wait(300);
  assert.equal(inRing('Pixel 9').length, 0);
  pushed.length = 0;
  const ringid = ring.calls('si:scout');
  await until('the tablet rings', () => to(PUSH.tablet, 'call').length);
  await wait(100);
  assert.equal(to(PUSH.pixel, 'call').length, 0);
  ring.end(ringid);
});

test('its app signed in anew, or removed: Ring lists the phone once, or not as there', async () => {
  const old = ring.asked.find((r) => r.body?.name === 'Pixel 9').headers['x-ring-device'];
  phone.register(s.again, 'pixel-0001', about('Pixel 9', PUSH.pixel));
  await until('there once', () => { const l = inRing('Pixel 9'); return l.length === 1 && l[0].online; });
  assert.notEqual(ring.asked.findLast((r) => r.body?.name === 'Pixel 9').headers['x-ring-device'], old);
  phone.unregister(s.web, 'tablet-0001');           // taken off the list of devices, from the web
  await until('gone from Ring', () => !inRing('Galaxy Tab').length);
  phone.register(s.again, 'pixel-0001', about('Pixel 9', 'token-dead-cccccccccccccccccccccccc'));
  const ringid = ring.calls('si:scout');             // the push finds the app is not there any more
  await until('told so', () => to('token-dead-cccccccccccccccccccccccc', 'call').length);
  await until('not kept', () => !phone.read('c:dev').devices['pixel-0001'].push);
  ring.end(ringid);
});
