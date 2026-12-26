// A call moved from one Beetle to another, and to and from Ring's own app (server/oncall.js), and who rings for
// a call coming in: Ring's app or Beetle.
// Run from the project folder: node --test test/
//
// No network: Silicon Ring is a stand-in on this machine that does as Ring's own code does with a request for a
// call's audio (crates/ring-server/src/calls/engine.rs, media): the device that asks has the call from then on.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const ME = { uuid: 'u-dev', id: 'c:dev', kind: 'carbon', display_name: 'Dev' };
const SCOUT = { uuid: 'u-scout', id: 'si:scout', kind: 'silicon', display_name: 'Scout' };
const SESSION = { sid: 'dev', mode: 'dev', account: { id: ME.id, uuid: ME.uuid, display_name: 'Dev' }, tokens: {} };
const US = { device_id: 'dev_interface', name: 'Beetle', platform: 'web' };
const PIXEL = { device_id: 'dev_pixel', name: 'Pixel 9', platform: 'android' };
const call = { ringid: 'ring_1', state: 'active', created_at: '2026-12-25T10:00:00Z', answered_at: '2026-12-25T10:00:05Z', created_by: ME, participants: [{ account: ME, state: 'joined', device: US }, { account: SCOUT, state: 'joined', device: null }], invitations: [{ invitation_id: 'inv_1', from: ME, to: SCOUT, state: 'accepted' }] };
let devices = [];
let grants = 0;
const saw = [];                             // of each request for a call's audio: whether it said silicons may see video
const ring = http.createServer((req, res) => {
  const p = new URL(req.url, 'http://ring.test').pathname;
  const send = (v, status = 200) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(v)); };
  if (p === '/v1/me') return send({ account: ME, device: { ...US, ring_enabled: true } });
  if (p === '/v1/devices') return devices ? send({ items: devices }) : send({ error: { code: 'internal', message: 'Down.' } }, 503);
  if (p === '/v1/calls' && req.method === 'POST') return send({ call, invitation: call.invitations[0], media: { url: 'ws://127.0.0.1:1', token: 'x' } }, 201);
  if (p === '/v1/calls') return send({ items: call.state === 'ended' ? [] : [call] });
  if (p === '/v1/calls/ring_1/media') {
    if (call.state === 'ended') return send({ error: { code: 'call_ended', message: 'The call ended.' } }, 409);
    grants += 1;
    saw.push(req.headers['x-ring-supports'] || null);
    call.participants[0].device = US;
    return send({ call, media: { url: 'ws://127.0.0.1:1', token: `t${grants}` } });
  }
  return send({ error: { code: 'not_found', message: 'No.' } }, 404);
});

let ringing;
let data = '';
let ask;
let off;
const heard = [];
const next = async (type) => { for (let i = 0; i < 120; i++) { const at = heard.findIndex((e) => e.type === type); if (at >= 0) return heard.splice(at, 1)[0]; await new Promise((r) => { setTimeout(r, 50); }); } return assert.fail(`no ${type}`); };

before(async () => {
  globalThis.WebSocket = undefined;                    // Ring is read in turns instead
  await new Promise((r) => { ring.listen(0, '127.0.0.1', r); });
  data = fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-oncall-test-'));
  Object.assign(process.env, { BEETLE_DATA: data, BEETLE_DEV: '1', SILICON_RING_BACKEND_URL: `http://127.0.0.1:${ring.address().port}`, BEETLE_DEV_APP_TOKENS: JSON.stringify({ ring: 'stand-in', dm: 'stand-in' }) });
  const routes = [];
  (await import('../server/routes-chat.js')).default((method, pattern, handler) => routes.push([method, pattern, handler]));
  // As index.js finds it: the first that fits.
  ask = (method, route, body = {}, query = {}) => {
    for (const [m, pattern, handler] of routes) {
      const names = [...pattern.matchAll(/:(\w+)/g)].map((x) => x[1]);
      const hit = m === method && new RegExp(`^${pattern.replace(/:\w+/g, '([^/]+)')}$`).exec(route);
      if (hit) return handler({ params: Object.fromEntries(names.map((k, i) => [k, hit[i + 1]])), body, query, session: SESSION });
    }
    return assert.fail(`no route ${method} ${route}`);
  };
  ringing = await import('../server/ringing.js');
  off = ringing.watch(ME.id, () => SESSION, (e) => heard.push(e));
});
after(() => {
  off?.();
  ring.close();
  fs.rmSync(data, { recursive: true, force: true });
  setTimeout(() => process.exit(0), 50).unref();
});
const mac = { client: 'web-1', name: 'Chrome on Mac' };
const phone = { client: 'ios-1', name: 'iPhone 17' };
const media = (body) => ask('POST', '/api/calls/ring_1/media', body);

test('the calls they are on, wherever: on this Beetle, on another, or in Ring’s app', async () => {
  const { on } = await next('on');
  assert.deepEqual([on[0].ringid, on[0].with.name, on[0].beetle, on[0].client, on[0].device], ['ring_1', 'Scout', true, null, { id: 'dev_interface', name: 'Beetle', platform: 'web', app: 'Beetle' }]);
  await media(mac);                                        // joined again after a drop: now it is known which
  assert.equal((await next('on')).on[0].client, 'web-1');  // and said, so no page offers a call to itself
  assert.deepEqual((await ask('GET', '/api/calls')).calls[0].client, 'web-1');
  assert.equal(heard.filter((e) => e.type === 'moved').length, 0, 'nothing moved');
});

test('moved here from another Beetle: the other lets go, and can’t take it back by joining again', async () => {
  heard.length = 0;
  const got = await media({ ...phone, take: true });
  assert.ok(got.media.token);
  assert.deepEqual(await next('moved'), { type: 'moved', ringid: 'ring_1', device: 'iPhone 17', to: { id: 'dev_interface', name: 'iPhone 17', platform: null, app: 'Beetle' }, client: 'ios-1', install: 'dev' });
  const { on } = await next('on');
  assert.deepEqual([on[0].client, on[0].device.name], ['ios-1', 'iPhone 17']);
  const before = grants;
  await assert.rejects(media(mac), (e) => e.status === 409 && e.code === 'call_moved' && e.details.device === 'iPhone 17' && /on iPhone 17 now/.test(e.message));
  assert.equal(grants, before, 'Ring was not asked: asking it is what moves a call');
  await media(phone);                                      // the one that has it may join again
  assert.equal(heard.filter((e) => e.type === 'moved').length, 0);
  await media({ ...mac, take: true });
  assert.equal((await next('moved')).client, 'web-1');
});

test('joining and moving here say that silicons may see them only when that request does', async () => {
  saw.length = 0;
  await media({ ...mac, silicon_video: true });
  await media(mac);
  await media({ ...phone, take: true, silicon_video: 1 });
  await media({ ...mac, take: true, silicon_video: true });
  assert.deepEqual(saw, ['silicon_video', null, null, 'silicon_video']);
  heard.length = 0;
});

test('to Ring’s own app and back', async () => {
  call.participants[0].device = PIXEL;                     // “Switch to this device”, in Ring on the Pixel
  let on;
  do on = (await next('on')).on; while (on[0].beetle);
  assert.deepEqual([on[0].device, on[0].client], [{ id: 'dev_pixel', name: 'Pixel 9', platform: 'android', app: null }, null]);
  await media({ ...phone, take: true });
  assert.equal((await next('moved')).device, 'iPhone 17');
  do on = (await next('on')).on; while (!on[0].beetle);
  assert.equal(on[0].device.name, 'iPhone 17');
});

test('placed here, it is this Beetle’s from the start; over, it is gone', async () => {
  assert.equal((await media({ ...mac, take: true })).media.token.length > 0, true);
  call.state = 'ended';
  let on;
  do on = (await next('on')).on; while (on.length);
  assert.deepEqual((await ask('GET', '/api/calls')).calls, []);
  await assert.rejects(media({ ...phone, take: true }), (e) => e.code === 'call_ended');
});

test('who rings: Ring’s app when it is there and would ring; else Beetle', async () => {
  const who = (query) => ask('GET', '/api/calls/rings', {}, query);
  assert.deepEqual(await who({ platform: 'android', ring_app: 'false' }), { by: 'beetle', ring: null });
  devices = [{ ...US, ring_enabled: true, online: true }, { ...PIXEL, ring_enabled: true, online: false, push: [{ kind: 'fcm' }] }];
  assert.equal((await who({ platform: 'android', ring_app: 'true' })).by, 'ring');
  const ios = await who({ platform: 'ios', ring_app: 'true' });
  assert.deepEqual([ios.by, ios.ring.signed_in], ['beetle', false], 'installed, but nobody signed in there');
  devices[1].ring_enabled = false;
  assert.deepEqual([(await who({ platform: 'android', ring_app: 'true' })).by, (await who({ platform: 'android', ring_app: 'true' })).ring.signed_in], ['beetle', true], 'silenced in Ring');
  devices[1] = { ...PIXEL, ring_enabled: true, online: false, push: [] };
  assert.equal((await who({ platform: 'android', ring_app: 'true' })).by, 'beetle', 'closed, and Ring can’t wake it');
  devices = [{ device_id: 'dev_beetle_there', name: 'Pixel 9', platform: 'android', app: 'Beetle', ring_enabled: true, online: true }];
  assert.deepEqual([(await who({ platform: 'android', ring_app: 'true' })).by, (await who({ platform: 'android', ring_app: 'true' })).ring.signed_in], ['beetle', false], 'Beetle on that phone is in Ring’s list too, and is not Ring’s app');
  devices = null;
  assert.equal((await who({ platform: 'android', ring_app: 'true' })).by, 'ring', 'Ring can’t be asked: not both');
});
