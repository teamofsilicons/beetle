// Showing a screen in a call, without a browser (web/call-screen.js): only after choosing one, in place of the camera,
// and really stopped in every other case. Browser and LiveKit are stand-ins here.
// Run from the project folder: node --test test/
import test from 'node:test';
import assert from 'node:assert/strict';
import { screenShare, canShare, publishing } from '../web/call-screen.js';
import { camerasIn, seenLine } from '../web/call-camera.js';

const LK = { Track: { Source: { ScreenShare: 'screen_share' } } };
const later = () => { let done; let fail; const p = new Promise((a, b) => { done = a; fail = b; }); return Object.assign(p, { done, fail }); };
const aTrack = () => { const t = Object.assign(new EventTarget(), { readyState: 'live', stop() { t.readyState = 'ended'; } }); return t; };
function aRoom() {
  const r = { out: [], hold: null, refuse: null, localParticipant: {
    async publishTrack(t, options) { if (r.hold) await r.hold; if (r.refuse) throw r.refuse; const track = { was: t, options }; r.out.push(track); return { track }; },
    async unpublishTrack(t) { const i = r.out.findIndex((x) => x === t || x.was === t); if (i >= 0) r.out.splice(i, 1); },
  } };
  return r;
}
function mine() {
  const b = { asked: [], given: [], hold: null, refuse: null, failed: [], camera: 0 };
  b.media = { async getDisplayMedia(what) { b.asked.push(what); if (b.hold) await b.hold; if (b.refuse) throw b.refuse; const t = aTrack(); b.given.push(t); return { getVideoTracks: () => [t] }; } };
  b.screen = screenShare({ first: async () => { b.camera += 1; }, changed() {}, failed: (x) => b.failed.push(x), media: b.media });
  b.lit = () => b.given.filter((t) => t.readyState === 'live').length;
  return b;
}
const no = (name, message = name) => Object.assign(new Error(message), { name });

test('only on a press and only on the call; readable, without its sound, and after the camera', async () => {
  const b = mine();
  const r = aRoom();
  await b.screen.start();
  assert.equal(b.asked.length, 0, 'not on the call yet');
  await b.screen.joined(LK, r);
  assert.equal(r.out.length, 0, 'joining shows nothing');
  await b.screen.start();
  assert.deepEqual([b.screen.on, r.out.length, b.camera], [true, 1, 1]);
  assert.deepEqual([b.asked[0].audio, b.asked[0].video.width.max, b.asked[0].video.height.max, b.asked[0].video.frameRate.max], [false, 1920, 1080, 15]);
  assert.deepEqual([r.out[0].options.source, r.out[0].options.videoEncoding.maxFramerate], ['screen_share', 15]);
  assert.equal(b.given[0].contentHint, 'detail');
  await b.screen.start();
  assert.equal(b.asked.length, 1, 'one at a time');
  assert.equal(publishing(LK).videoCodec, 'vp8');
});

test('stopped here, in the browser’s own bar, or with the call: nothing stays shared', async () => {
  for (const how of [(b) => b.screen.stop(), (b) => b.given[0].dispatchEvent(new Event('ended')), (b) => b.screen.end()]) {
    const b = mine();
    const r = aRoom();
    await b.screen.joined(LK, r);
    await b.screen.start();
    how(b);
    await new Promise((done) => { setImmediate(done); });
    assert.deepEqual([b.screen.on, r.out.length, b.lit()], [false, 0, 0]);
  }
});

test('the question turned down: no word, and the camera is left as it is', async () => {
  const b = mine();
  await b.screen.joined(LK, aRoom());
  b.refuse = no('NotAllowedError', 'Permission denied');
  await b.screen.start();
  assert.deepEqual([b.screen.on, b.failed, b.camera], [false, [], 0]);
  b.refuse = no('NotAllowedError', 'Permission denied by system');
  await b.screen.start();
  assert.match(b.failed[0], /Screen Recording/);
  b.refuse = no('NotReadableError');
  await b.screen.start();
  assert.match(b.failed[1], /could not be shared/);
});

test('the call over while the browser asks, or while it goes out', async () => {
  const b = mine();
  const r = aRoom();
  await b.screen.joined(LK, r);
  b.hold = later();
  const asking = b.screen.start();
  b.screen.end();
  b.hold.done();
  await asking;
  assert.deepEqual([b.screen.on, r.out.length, b.lit()], [false, 0, 0]);
  const c = mine();
  const q = aRoom();
  await c.screen.joined(LK, q);
  q.hold = later();
  const going = c.screen.start();
  while (!c.screen.on) await new Promise((done) => { setImmediate(done); });
  c.screen.stop();
  q.hold.done();
  await going;
  await new Promise((done) => { setImmediate(done); });
  assert.deepEqual([c.screen.on, q.out.length, c.lit()], [false, 0, 0]);
});

test('a dropped connection keeps it, and shows it again in the next room, without asking', async () => {
  const b = mine();
  const first = aRoom();
  await b.screen.joined(LK, first);
  await b.screen.start();
  b.screen.left(first);
  assert.equal(b.screen.on, true);
  const next = aRoom();
  await b.screen.joined(LK, next);
  assert.deepEqual([next.out.length, b.asked.length, b.lit()], [1, 1, 1]);
});

test('LiveKit refuses it: it says so, and nothing stays shared', async () => {
  const b = mine();
  const r = aRoom();
  r.refuse = new Error('insufficient permissions');
  await b.screen.joined(LK, r);
  await b.screen.start();
  assert.deepEqual([b.screen.on, b.lit(), b.failed.length], [false, 0, 1]);
});

test('somebody’s screen is what is seen of them, whatever their camera does; a phone’s browser has none', () => {
  const pub = (track, isMuted = false) => ({ track, isMuted });
  const cam = { streamState: 'active' };
  const shown = { streamState: 'paused' };
  const p = (identity, pubs) => [identity, { identity, getTrackPublication: (s) => pubs[s] }];
  const on = camerasIn({ remoteParticipants: new Map([p('a', { camera: pub(cam) }), p('b', { camera: pub(cam, true), screen_share: pub(shown) }), p('c', { camera: pub(cam), screen_share: pub(shown, true) })]) });
  assert.deepEqual([...on], [['a', { track: cam, paused: false }], ['b', { track: shown, paused: true, screen: true }], ['c', { track: cam, paused: false }]]);
  assert.equal(canShare({ mediaDevices: { getUserMedia() {} } }), false);
  const list = (x) => x.join(' and ');
  assert.equal(seenLine({ others: [{ silicon: true, name: 'Scout' }], sees: true, on: false, screen: true }, list), 'You’re sharing your screen. Scout can see it');
  assert.equal(seenLine({ others: [], sees: true, on: false, screen: true }, list), 'You’re sharing your screen');
});
