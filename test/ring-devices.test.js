// Each Beetle a device of its own in Silicon Ring (server/ring.js, ringing.js): what Ring is told of it, a call
// moved between them and sent from one to another (server/oncall.js), and signing out of one of them.
// Run from the project folder: node --test test/
//
// No network: Silicon Ring and Silicon Accounts are a stand-in on this machine that keeps to Ring's guide
// (standins/ring.js), and Beetle runs as a process of its own with real sign-ins, not in dev mode.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHost } from './standins/host.js';
import { createRing } from './standins/ring.js';

const CHROME = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36';
const NAMES = ['mac', 'phone', 'office', 'gone'];
let ring;
let host;
let sids;
let data;
const pages = [];
const answers = [];                        // everything any page or app was told, for the last test
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
const until = async (what, fn) => { for (let i = 0; i < 160; i += 1) { const v = await fn(); if (v) return v; await wait(50); } return assert.fail(`not in time: ${what}`); };
const ask = async (who, method, route, body) => {
  const r = await fetch(host.url + route, { method, headers: { cookie: `beetle_sid=${sids[who]}`, 'Content-Type': 'application/json', Origin: host.page, 'User-Agent': who === 'phone' ? 'Beetle/1.9 (iPhone)' : CHROME }, body: body && JSON.stringify(body) });
  const text = await r.text();
  answers.push(text, JSON.stringify([...r.headers].filter(([k]) => k !== 'set-cookie')));
  return { status: r.status, body: text ? JSON.parse(text) : null };
};
const ok = async (...a) => { const r = await ask(...a); assert.equal(r.status, 200, `${a.slice(0, 3).join(' ')}: ${JSON.stringify(r.body)}`); return r.body; };
// A page or an app, open: what its live feed brought, and the next of a kind.
async function open(who, tab = who) {
  const stop = new AbortController();
  const r = await fetch(`${host.url}/api/feed?tab=${tab}`, { headers: { cookie: `beetle_sid=${sids[who]}`, 'User-Agent': who === 'phone' ? 'Beetle/1.9 (iPhone)' : CHROME }, signal: stop.signal });
  assert.equal(r.status, 200);
  const page = { who, heard: [], close: () => stop.abort() };
  (async () => {
    let buf = '';
    for await (const chunk of r.body.pipeThrough(new TextDecoderStream())) {
      answers.push(chunk);
      buf += chunk;
      const parts = buf.split('\n\n');
      buf = parts.pop();
      for (const p of parts) { const line = p.split('\n').find((x) => x.startsWith('data:')); if (line) page.heard.push(JSON.parse(line.slice(5))); }
    }
  })().catch(() => {});
  page.next = (type) => until(`${type} for ${who}`, () => { const i = page.heard.findIndex((e) => e.type === type); return i >= 0 && page.heard.splice(i, 1)[0]; });
  page.clear = () => { page.heard.length = 0; };
  pages.push(page);
  await page.next('calls');
  return page;
}
const inRing = (name) => ring.devices().find((d) => d.name === name);
const start = async (env = {}) => createHost({ silicons: ['scout'], data, env: { BEETLE_DEV: '0', BEETLE_OWNERS: 'c:dev', SILICON_RING_BACKEND_URL: ring.url, SILICON_ACCOUNTS_BACKEND_URL: ring.url, SILICON_DM_BACKEND_URL: 'http://127.0.0.1:9', BEETLE_INTERFACE_ID: 'beetle-test', ...env } });

let mac;
let phone;
before(async () => {
  ring = await createRing();
  const made = ring.signIns(NAMES);
  sids = made.sids;
  data = fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-ring-'));
  fs.writeFileSync(path.join(data, 'sessions.json'), JSON.stringify(made.sessions), { mode: 0o600 });
  host = await start();
});
after(async () => {
  for (const p of pages) p.close();
  await host?.close();
  await ring?.close();
  fs.rmSync(data, { recursive: true, force: true });
});

test('each is a device of its own in Ring, with its name, and stays the same one', async () => {
  await ok('phone', 'PUT', '/api/phone/devices/iphone-0001', { platform: 'ios', name: 'Ana’s iPhone', model: 'iPhone 17', os: '26.1', app: '1.9.0', can: {} });
  mac = await open('mac');
  phone = await open('phone');
  const [a, b] = await until('both named', () => { const l = [inRing('Chrome on Mac'), inRing('Ana’s iPhone')]; return l.every((d) => d?.online) && l; });
  assert.deepEqual([a.app, a.platform], ['Beetle', 'web']);
  assert.deepEqual([b.app, b.platform, b.app_version], ['Beetle', 'ios', '1.9.0']);
  // Loading the page again, and a second tab of the same browser, make no other.
  mac.close();
  mac = await open('mac');
  const tab = await open('mac', 'mac-2');
  await ok('mac', 'GET', '/api/calls');
  tab.close();
  assert.equal(ring.devices().length, 2);
  assert.equal(new Set(ring.asked.filter((r) => r.path.startsWith('/v1/') && !r.path.includes('interface-auth')).map((r) => r.headers['x-ring-device'])).size, 2, 'every request and socket says which one it is');
});

let ringid;
test('a call moved from one to the other: its answer says how it was, and the one that lost it lets go', async () => {
  ringid = ring.calls();
  assert.equal((await phone.next('call.ring')).call.ringid, ringid);
  await mac.next('call.ring');
  await ok('phone', 'POST', `/api/calls/${ringid}/answer`, { client: 'ios-1', name: 'Ana’s iPhone' });
  const { on } = await until('on the phone', async () => { const e = await mac.next('call.on'); return e.on[0]?.device && e; });
  assert.deepEqual([on[0].device.name, on[0].device.app, on[0].here, on[0].client], ['Ana’s iPhone', 'Beetle', false, 'ios-1']);
  assert.equal((await ok('phone', 'GET', '/api/calls')).calls[0].here, true);
  ring.on(ringid, inRing('Ana’s iPhone').device_id, { muted: true });
  mac.clear(); phone.clear();
  const refused = await ask('mac', 'POST', `/api/calls/${ringid}/media`, { client: 'web-1', name: 'Chrome on Mac' });
  assert.deepEqual([refused.status, refused.body.error.code, refused.body.error.details.device], [409, 'call_moved', 'Ana’s iPhone']);
  const got = await ok('mac', 'POST', `/api/calls/${ringid}/media`, { client: 'web-1', name: 'Chrome on Mac', take: true });
  assert.equal(got.handoff.muted, true);
  assert.equal(got.handoff.from.name, 'Ana’s iPhone');
  const moved = await phone.next('call.moved');
  assert.deepEqual([moved.ringid, moved.device, moved.client, moved.to.app], [ringid, 'Chrome on Mac', 'web-1', 'Beetle']);
  assert.equal((await mac.next('call.moved')).client, 'web-1', 'its own word, which it knows by `client`');
  await wait(200);
  assert.equal([...phone.heard, ...mac.heard].filter((e) => e.type === 'call.moved').length, 0, 'said once');
});

test('a video call says so wherever it is told of, and one moved with the camera on says that too', async () => {
  const id = ring.calls('c:ana', 'ringing', { video: true });
  assert.equal((await phone.next('call.ring')).call.video, true);
  await ok('phone', 'POST', `/api/calls/${id}/answer`, { client: 'ios-1', name: 'Ana’s iPhone' });
  ring.on(id, inRing('Ana’s iPhone').device_id, { camera: true });
  const on = (l) => l.find((c) => c.ringid === id)?.video;
  assert.equal(on((await ok('mac', 'GET', '/api/calls')).calls), true);
  assert.equal((await ok('mac', 'GET', '/api/calls')).calls.find((c) => c.ringid === ringid).video, false);
  const { offer } = await ok('phone', 'POST', `/api/calls/${id}/send`, { device: inRing('Chrome on Mac').device_id });
  assert.deepEqual([offer.video, (await mac.next('call.offer')).offer.video], [true, true]);
  const got = await ok('mac', 'POST', `/api/calls/${id}/media`, { client: 'web-1', name: 'Chrome on Mac', take: true });
  assert.deepEqual([got.handoff.camera, got.handoff.muted, got.call.video], [true, false, true]);
  // It rang with sound, and the caller turned a camera on meanwhile: the banner hears so.
  const later = ring.calls('c:ana');
  await until('with sound', async () => (await mac.next('call.ring')).call.video === false);
  ring.call(later).video = true;
  ring.say('call.updated', { call: ring.call(later) });
  assert.equal((await mac.next('call.ring')).call.video, true);
  for (const x of [id, later]) ring.end(x);
  await until('over', async () => (await ok('mac', 'GET', '/api/calls')).calls.length === 1);
  mac.clear(); phone.clear();
});

test('silicons see their camera only on a device whose app said it may, for each grant anew', async () => {
  const from = ring.asked.length;
  const yes = { silicon_video: true };
  const web = { client: 'web-1', name: 'Chrome on Mac' };
  const last = () => ring.asked.filter((r) => r.path.startsWith('/v1/calls')).at(-1);
  // Before calling: only an app that asks hears of it.
  assert.equal('video' in await ok('mac', 'GET', '/api/silicons/scout/call'), false);
  assert.equal((await ok('mac', 'GET', '/api/silicons/scout/call?silicon_video=1')).video, true);
  const refused = await ask('mac', 'POST', '/api/silicons/scout/call', { ...web, video: true });
  assert.deepEqual([refused.status, refused.body.error.message], [400, 'Silicons can’t see video.']);
  assert.equal(ring.asked.slice(from).filter((r) => r.path === '/v1/calls').length, 0);
  // Placed, and joined again: with the word, without it, and with it again.
  const placed = await ok('mac', 'POST', '/api/silicons/scout/call', { ...web, ...yes, video: true });
  assert.deepEqual([placed.media.silicon_video, placed.call.video, last().sees], [true, true, true]);
  const again = async (who, body) => (await ok(who, 'POST', `/api/calls/${placed.call.ringid}/media`, body)).media.silicon_video;
  assert.deepEqual([await again('mac', web), last().sees], [false, false]);
  assert.deepEqual([await again('mac', { ...web, silicon_video: 'true' }), last().sees], [false, false]);
  assert.deepEqual([await again('mac', { ...web, ...yes }), last().sees], [true, true]);
  // Moved: the other device says it for itself, or doesn't.
  const ios = { client: 'ios-1', name: 'Ana’s iPhone', take: true };
  assert.equal(await again('phone', ios), false);
  assert.equal(await again('mac', { ...web, take: true, ...yes }), true);
  // An older Ring says nothing of it.
  ring.old = true;
  assert.equal(await again('mac', { ...web, ...yes }), undefined);
  ring.old = false;
  ring.end(placed.call.ringid);
  // Answered.
  for (const [body, sees] of [[{}, false], [yes, true]]) {
    const id = ring.calls();
    const got = await ok('phone', 'POST', `/api/calls/${id}/answer`, { client: 'ios-1', name: 'Ana’s iPhone', ...body });
    assert.deepEqual([got.media.silicon_video, last().path, last().sees], [sees, `/v1/calls/${id}/accept`, sees]);
    ring.end(id);
  }
  // Nothing Beetle asks by itself, and nothing that brings no grant, ever said it.
  for (const r of ring.asked.filter((x) => x.sees)) assert.ok(r.method === 'POST' && /^\/v1\/calls(\/[^/]+\/(accept|media))?$/.test(r.path), `${r.method} ${r.path}`);
  await until('over', async () => (await ok('mac', 'GET', '/api/calls')).calls.length === 1);
  await wait(200);
  mac.clear(); phone.clear();
});

test('two tabs of one browser are one device to Ring, and still two here', async () => {
  const got = await ok('mac', 'POST', `/api/calls/${ringid}/media`, { client: 'web-2', name: 'Chrome on Mac', take: true });
  assert.equal(got.handoff, undefined, 'Ring saw no move');
  assert.equal((await mac.next('call.moved')).client, 'web-2');
  assert.equal((await ask('mac', 'POST', `/api/calls/${ringid}/media`, { client: 'web-1', name: 'Chrome on Mac' })).status, 409, 'the first can’t take it back by joining again');
  await ok('mac', 'POST', `/api/calls/${ringid}/media`, { client: 'web-1', name: 'Chrome on Mac', take: true });
  await mac.next('call.moved');
  phone.clear();
});

test('an app from before `client` takes it as it did, and is not told to let go of it', async () => {
  await ok('phone', 'POST', `/api/calls/${ringid}/media`, {});
  const moved = await mac.next('call.moved');
  assert.deepEqual([moved.device, moved.client], ['Ana’s iPhone', undefined]);
  await wait(200);
  assert.equal(phone.heard.filter((e) => e.type === 'call.moved').length, 0);
  await ok('mac', 'POST', `/api/calls/${ringid}/media`, { client: 'web-1', name: 'Chrome on Mac', take: true });
  await phone.next('call.moved');
});

test('sent to another device: only the others are offered, and it moves when that one takes it', async () => {
  const pixel = ring.app({ name: 'Pixel 9', platform: 'android' });
  const shut = ring.app({ name: 'Old Mac', platform: 'macos', online: false });
  const { devices } = await ok('mac', 'GET', '/api/calls/devices');
  assert.deepEqual(devices.map((d) => [d.name, d.app, d.reachable]).sort(), [['Ana’s iPhone', 'Beetle', true], ['Old Mac', 'Ring', false], ['Pixel 9', 'Ring', true]], 'never the one that asks');
  mac.clear(); phone.clear();
  const { offer } = await ok('mac', 'POST', `/api/calls/${ringid}/send`, { device: inRing('Ana’s iPhone').device_id });
  assert.deepEqual([offer.ringid, offer.to.name, offer.from.name, offer.with.name], [ringid, 'Ana’s iPhone', 'Chrome on Mac', 'Scout']);
  assert.ok(offer.expires_in_ms > 50000 && offer.expires_in_ms <= 60000);
  const asked = await phone.next('call.offer');
  assert.deepEqual([asked.here, asked.offer.with.name], [true, 'Scout']);
  assert.equal((await mac.next('call.offer')).here, false);
  // The phone's app starts again: it is asked again.
  assert.deepEqual((await ok('phone', 'GET', '/api/calls')).offers.map((o) => o.ringid), [ringid]);
  const got = await ok('phone', 'POST', `/api/calls/${ringid}/media`, { client: 'ios-1', name: 'Ana’s iPhone', take: true });
  assert.equal(got.handoff.from.name, 'Chrome on Mac');
  assert.deepEqual([(await mac.next('call.offer.gone')).reason, (await mac.next('call.moved')).client], ['taken', 'ios-1']);
  // To Ring's own app, turned down there or taken back here; and one that can't be reached.
  await ok('phone', 'POST', `/api/calls/${ringid}/send`, { device: pixel });
  phone.clear();
  await ok('phone', 'DELETE', `/api/calls/${ringid}/send`);
  assert.equal((await phone.next('call.offer.gone')).reason, 'withdrawn');
  const no = await ask('phone', 'POST', `/api/calls/${ringid}/send`, { device: shut });
  assert.deepEqual([no.status, no.body.error.code], [409, 'device_offline']);
  await ok('mac', 'DELETE', `/api/calls/${ringid}/send`);
});

test('turned down by the device asked, and run out', async () => {
  mac.clear(); phone.clear();
  await ok('phone', 'POST', `/api/calls/${ringid}/send`, { device: inRing('Chrome on Mac').device_id });
  assert.equal((await mac.next('call.offer')).here, true);
  await ok('mac', 'DELETE', `/api/calls/${ringid}/send`);
  assert.deepEqual([(await phone.next('call.offer.gone')).reason, (await mac.next('call.offer.gone')).here], ['declined', true]);
  ring.offerFor = 600;
  await ok('phone', 'POST', `/api/calls/${ringid}/send`, { device: inRing('Chrome on Mac').device_id });
  assert.equal((await mac.next('call.offer.gone')).reason, 'expired');
  ring.offerFor = 60000;
  assert.equal(ring.call(ringid).participants[1].device.name, 'Ana’s iPhone', 'it stayed where it was');
});

test('Ring’s own app takes it, and the socket of one of them ending loses nothing', async () => {
  const pixel = ring.devices().find((d) => d.name === 'Pixel 9').device_id;
  phone.clear(); mac.clear();
  ring.take(ringid, pixel);
  const moved = await phone.next('call.moved');
  assert.deepEqual([moved.device, moved.to.app, moved.client], ['Pixel 9', 'Ring', undefined]);
  assert.equal((await ask('phone', 'POST', `/api/calls/${ringid}/media`, { client: 'ios-1' })).body.error.code, 'call_moved');
  for (const name of ['Chrome on Mac', 'Ana’s iPhone']) {
    ring.cut(inRing(name).device_id);
    phone.clear();
    ring.take(ringid, inRing('Ana’s iPhone').device_id);
    const e = await until('the move, on whichever is left', async () => { const x = await phone.next('call.on'); return x.on[0]?.device?.name === 'Ana’s iPhone' && x; });
    assert.equal(e.on[0].here, true);
    ring.take(ringid, pixel);
    await until('both are back', () => ring.online(inRing('Chrome on Mac').device_id) && ring.online(inRing('Ana’s iPhone').device_id));
  }
  ring.end(ringid);
});

test('signing out signs out that one alone; a sign-in that ends does too, and one that stays is the same device', async () => {
  const office = await open('office');
  await until('three', () => ring.devices().filter((d) => d.app === 'Beetle').length === 3);
  const gone = await open('gone');
  await until('four', () => ring.devices().filter((d) => d.app === 'Beetle').length === 4);
  await ok('office', 'POST', '/api/auth/logout');
  await until('one fewer', () => ring.devices().filter((d) => d.app === 'Beetle').length === 3);
  office.close(); gone.close();
  const were = new Set(ring.devices().filter((d) => d.app === 'Beetle').map((d) => d.device_id));
  for (const p of pages) p.close();
  await host.stop();
  // Its tokens are old when Beetle is back, and Silicon Accounts ended the sign-in meanwhile.
  const file = path.join(data, 'sessions.json');
  const kept = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(kept[sids.office], undefined);
  kept[sids.gone].tokens.refreshed_at = Date.now() - 25 * 60000;
  fs.writeFileSync(file, JSON.stringify(kept), { mode: 0o600 });
  ring.ended.add('refresh-gone');
  await host.start();
  assert.equal((await ask('gone', 'GET', '/api/calls/devices')).status, 401);
  await until('gone from Ring too', () => ring.devices().filter((d) => d.app === 'Beetle').length === 2);
  mac = await open('mac');
  phone = await open('phone');
  await until('back', () => inRing('Chrome on Mac')?.online && inRing('Ana’s iPhone')?.online);
  assert.ok(ring.devices().filter((d) => d.app === 'Beetle').every((d) => were.has(d.device_id)), 'after Beetle starts again too');
  // The phone's app signs in anew, as after it was signed out by itself: the phone is there once.
  const anew = ring.signIns(['anew']);
  phone.close(); mac.close();
  await host.stop();
  fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, 'utf8')), ...anew.sessions }), { mode: 0o600 });
  await host.start();
  const old = inRing('Ana’s iPhone').device_id;
  mac = await open('mac');
  sids.phone2 = anew.sids.anew;
  await ok('phone2', 'PUT', '/api/phone/devices/iphone-0001', { platform: 'ios', name: 'Ana’s iPhone', model: 'iPhone 17', os: '26.1', app: '1.9.0', can: {} });
  await open('phone2');
  await until('there once, as another', () => { const l = ring.devices().filter((d) => d.name === 'Ana’s iPhone'); return l.length === 1 && l[0].device_id !== old && l[0].online; });
});

test('the sign-in never leaves Beetle, and what Ring calls a device is Ring’s alone to know', () => {
  assert.ok(ring.asked.length > 30);
  const kept = JSON.parse(fs.readFileSync(path.join(data, 'sessions.json'), 'utf8'));
  const received = JSON.stringify(ring.asked);
  const told = answers.join('\n');
  const keys = new Set(ring.asked.map((r) => r.headers['x-ring-device']).filter(Boolean));
  assert.ok(keys.size >= 5 && answers.length > 20 && host.output.length > 0);
  for (const sid of new Set([...Object.values(sids), ...Object.keys(kept)])) {
    // Nor a part of it, nor a hash of it that anyone who has seen one could make again.
    for (let i = 0; i + 12 <= sid.length; i += 6) assert.ok(!received.includes(sid.slice(i, i + 12)), 'Ring and Accounts');
    assert.ok(!host.output.includes(sid), 'the log');
    assert.ok(!told.includes(sid), 'the feed and the answers');
  }
  for (const k of keys) {
    assert.match(k, /^beetle-[0-9a-f-]{36}$/);
    assert.ok(!told.includes(k) && !host.output.includes(k), 'nor what Ring calls it, in any answer or the log');
  }
});
