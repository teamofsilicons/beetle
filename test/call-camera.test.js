// A camera in a call, without a browser (web/call-camera.js): it is on only when its person chose that, and really off,
// its track stopped, in every other case. Browser, LiveKit and Ring are stand-ins here.
// Run from the project folder: node --test test/
import test from 'node:test';
import assert from 'node:assert/strict';
import { camera, camerasIn, othersOn, awaited, hasButton, seenLine, tiles, cornerOf, cornerAfter, isHandheld, publishing, wayToAllow, wordsOf } from '../web/call-camera.js';

const LK = { Track: { Source: { Camera: 'camera' } }, VideoPresets: { h720: { encoding: { maxBitrate: 1700000, maxFramerate: 30 } } } };
const until = async (what, fn) => { for (let i = 0; i < 400; i += 1) { if (fn()) return; await new Promise((r) => { setImmediate(r); }); } assert.fail(`not in time: ${what}`); };
const later = () => { let done; let fail; const p = new Promise((a, b) => { done = a; fail = b; }); return Object.assign(p, { done, fail }); };
const no = (name, message = name) => Object.assign(new Error(message), { name });

// A browser's cameras: every track it ever opened is in `opened`, so a light left on is seen.
function browser({ size = [1280, 720], cameras = ['front', 'back'] } = {}) {
  const opened = [];
  const asked = [];
  const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  const b = {
    opened, asked, doc, cameras, refuse: null, hold: null, state: 'granted',
    lit: () => opened.filter((t) => t.readyState === 'live').length,
    show(on) { doc.visibilityState = on ? 'visible' : 'hidden'; doc.dispatchEvent(new Event('visibilitychange')); },
    permissions: { query: async () => ({ state: b.state }) },
    media: {
      enumerateDevices: async () => b.cameras.map((deviceId) => ({ kind: 'videoinput', deviceId, label: deviceId })),
      async getUserMedia({ video }) {
        asked.push(video);
        if (b.hold) await b.hold;
        const exact = video.deviceId?.exact;
        const why = b.refuse?.(video);
        if (why) throw why;
        const deviceId = exact || video.deviceId?.ideal || (video.facingMode === 'environment' ? 'back' : 'front');
        if (exact && !b.cameras.includes(exact)) throw no('OverconstrainedError');
        const t = Object.assign(new EventTarget(), {
          readyState: 'live', kind: 'video', size: [...size],
          stop() { t.readyState = 'ended'; },
          getSettings: () => ({ deviceId, facingMode: deviceId === 'back' ? 'environment' : 'user', width: t.size[0], height: t.size[1] }),
          async applyConstraints(c) { t.applied = c; t.size = [Math.min(t.size[0], c.width.max), Math.min(t.size[1], c.height.max)]; },
        });
        opened.push(t);
        return { getVideoTracks: () => [t] };
      },
    },
  };
  return b;
}
// A room as LiveKit has it: what is published in it, and what it was asked.
function aRoom() {
  const r = {
    out: [], said: [], hold: null, refuse: null,
    localParticipant: {
      identity: 'carbon:u-me:dev_1',
      async publishTrack(t, options) {
        r.said.push('publish');
        if (r.hold) await r.hold;
        if (r.refuse) throw r.refuse;
        const track = { was: t, options, mute: async () => { r.said.push('mute'); }, replaceTrack: async (n, own) => { r.said.push('replace'); assert.equal(own, true); track.was = n; } };
        r.out.push(track);
        return { track };
      },
      async unpublishTrack(t) { r.said.push('unpublish'); r.out.splice(r.out.indexOf(t), 1); },
    },
  };
  return r;
}
function mine(b, more = {}) {
  const failed = [];
  const c = camera({ changed() {}, failed: (f) => failed.push(f), media: b.media, permissions: b.permissions, doc: b.doc, handheld: false, ...more });
  return Object.assign(c, { failed });
}

test('it waits for the room, goes out once, and off stops the camera at once', async () => {
  const b = browser();
  const r = aRoom();
  const c = mine(b);
  await c.want(true);
  assert.equal(b.asked.length, 0, 'nothing is asked before the voice is out');
  assert.equal(c.on, true);
  await c.joined(LK, r);
  assert.equal(r.out.length, 1);
  assert.deepEqual(b.asked[0], { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30, max: 30 }, facingMode: 'user' });
  const done = c.want(false);
  assert.equal(b.lit(), 0, 'off before anything else is waited for');
  await done;
  assert.equal(r.out.length, 0);
  assert.deepEqual(r.said, ['publish', 'mute', 'unpublish']);
  assert.deepEqual(c.failed, []);
});

test('it never turns on by itself: a room joined, or joined again, starts none', async () => {
  const b = browser();
  const c = mine(b);
  await c.joined(LK, aRoom());
  c.left();
  await c.joined(LK, aRoom());
  assert.equal(b.asked.length, 0);
  assert.equal(c.on, false);
});

test('it goes out as VP8, in several sizes, and gives way before the voice', () => {
  const p = publishing(LK);
  assert.deepEqual([p.source, p.videoCodec, p.simulcast, p.backupCodec], ['camera', 'vp8', true, false]);
  assert.deepEqual(p.videoEncoding, { maxBitrate: 1700000, maxFramerate: 30, priority: 'low' });
});

test('turned off while the browser still asks: what it gives then is stopped, and never goes out', async () => {
  const b = browser();
  const r = aRoom();
  const c = mine(b);
  await c.joined(LK, r);
  b.hold = later();
  const on = c.want(true);
  await until('asked', () => b.asked.length === 1);
  c.want(false);
  b.hold.done();
  await on;
  assert.equal(b.opened.length, 1);
  assert.equal(b.lit(), 0);
  assert.deepEqual(r.said, []);
  assert.deepEqual(c.failed, []);
});

test('turned off while it goes out, and on again: one camera, one picture', async () => {
  const b = browser();
  const r = aRoom();
  const c = mine(b);
  await c.joined(LK, r);
  r.hold = later();
  const on = c.want(true);
  await until('going out', () => r.said.includes('publish'));
  c.want(false);
  assert.equal(b.lit(), 0);
  c.want(true);
  const { hold } = r;
  r.hold = null;
  hold.done();
  await on;
  assert.equal(r.out.length, 1);
  assert.equal(b.lit(), 1);
  assert.equal(r.out[0].was, c.track);
});

test('hung up, moved away or the page closed, at any moment: no camera stays on', async () => {
  for (const at of ['asking', 'going out', 'on', 'another one']) {
    const b = browser();
    const r = aRoom();
    const c = mine(b);
    await c.joined(LK, r);
    if (at === 'asking') b.hold = later();
    if (at === 'going out') r.hold = later();
    const on = c.want(true);
    if (at === 'asking') await until(at, () => b.asked.length === 1);
    else if (at === 'going out') await until(at, () => r.said.includes('publish'));
    else await on;
    let swap = null;
    if (at === 'another one') { b.hold = later(); swap = c.use({ deviceId: 'back' }); await until(at, () => b.asked.length === 2); }
    c.end();
    assert.equal(b.lit(), 0, `${at}: at once`);
    b.hold?.done();
    r.hold?.done();
    await on;
    await swap;
    assert.equal(b.lit(), 0, `${at}: and after`);
    assert.equal(c.on, false);
    await c.want(true);
    assert.equal(b.lit(), 0, `${at}: over is over`);
    assert.deepEqual(c.failed, []);
  }
});

test('LiveKit refuses it halfway: the camera is off, it says so, and the button works again', async () => {
  const b = browser();
  const r = aRoom();
  const c = mine(b);
  await c.joined(LK, r);
  r.refuse = no('PublishTrackError');
  await c.want(true);
  assert.equal(b.lit(), 0);
  assert.equal(c.on, false);
  assert.deepEqual(c.failed.map((f) => f.text), ['Your camera could not be started.']);
  r.refuse = null;
  await c.want(true);
  assert.equal(b.lit(), 1);
  assert.equal(r.out.length, 1);
});

test('refused, none there, or taken: one line each, and the button works again', async () => {
  for (const [e, text, refused] of [[no('NotAllowedError', 'Permission denied'), 'Your browser doesn’t let Beetle use the camera.', true], [no('NotFoundError'), 'No camera was found.'], [no('NotReadableError'), 'Your camera is in use by another app.']]) {
    const b = browser();
    const r = aRoom();
    const c = mine(b);
    await c.joined(LK, r);
    b.refuse = () => e;
    await c.want(true);
    assert.equal(c.on, false);
    assert.equal(c.failed[0].text, text);
    assert.equal(c.failed[0].refused, refused);
    b.refuse = null;
    await c.want(true);
    assert.equal(c.on, true);
    assert.equal(r.out.length, 1);
  }
  assert.equal(wordsOf(no('NotAllowedError', 'Permission denied by system')).system, true);
});

test('unplugged, stopped or forbidden in the middle of the call', async () => {
  for (const [how, text] of [['unplugged', 'Your camera was unplugged.'], ['stopped', 'Your camera stopped.'], ['forbidden', 'Your browser doesn’t let Beetle use the camera.']]) {
    const b = browser();
    const r = aRoom();
    const c = mine(b);
    await c.joined(LK, r);
    await c.want(true);
    if (how === 'unplugged') b.cameras = ['back'];
    if (how === 'forbidden') b.state = 'denied';
    b.opened[0].stop();
    b.opened[0].dispatchEvent(new Event('ended'));
    assert.equal(c.on, false, how);
    await until(`${how}: said`, () => c.failed.length);
    await until(`${how}: out of the room`, () => !r.out.length);
    assert.deepEqual(c.failed.map((f) => f.text), [text]);
    assert.equal(b.asked.length, 1, 'no other camera starts in its place');
    b.state = 'granted';
    await c.want(true);
    assert.equal(b.lit(), 1);
  }
});

test('another camera: the old one goes first, and one that can’t be used gives the old one back', async () => {
  const b = browser();
  const r = aRoom();
  const c = mine(b);
  await c.joined(LK, r);
  await c.want(true);
  b.refuse = () => { assert.equal(b.lit(), 0, 'a phone opens one at a time'); return null; };
  await c.use({ facingMode: 'environment' });
  assert.equal(c.back, true);
  assert.equal(c.deviceId, 'back');
  assert.equal(b.lit(), 1);
  assert.equal(r.out.length, 1);
  b.refuse = (v) => (v.facingMode === 'user' ? no('NotReadableError') : null);
  await c.use({ facingMode: 'user' });
  assert.equal(c.on, true);
  assert.equal(c.deviceId, 'back');
  assert.equal(b.lit(), 1);
  assert.deepEqual(c.failed.map((f) => f.text), ['Your camera is in use by another app.']);
  b.refuse = () => no('NotReadableError');
  await c.use({ facingMode: 'user' });
  assert.equal(c.on, false);
  assert.equal(b.lit(), 0);
  assert.equal(r.out.length, 0);
});

test('a dropped connection: the camera stops with the room and comes back with the next one', async () => {
  const b = browser();
  const r = aRoom();
  const c = mine(b);
  await c.joined(LK, r);
  await c.want(true);
  c.left(r);
  assert.equal(b.lit(), 0);
  assert.equal(c.on, true);
  const again = aRoom();
  await c.joined(LK, again);
  assert.equal(b.lit(), 1);
  assert.equal(again.out.length, 1);
  c.left(r);
  assert.equal(b.lit(), 1, 'word of the old room changes nothing');
});

test('a phone put away pauses it; on a computer it stays on', async () => {
  const b = browser();
  const r = aRoom();
  const c = mine(b, { handheld: true });
  await c.joined(LK, r);
  await c.want(true);
  b.show(false);
  assert.equal(b.lit(), 0);
  assert.equal(c.on, true);
  await until('out of the room', () => !r.out.length);
  b.show(true);
  await until('back', () => r.out.length === 1);
  assert.equal(b.lit(), 1);
  b.show(false);
  await c.want(false);
  b.show(true);
  await c.joined(LK, r);
  assert.equal(b.lit(), 0, 'turned off while away: it stays off');

  const d = browser();
  const s = mine(d);
  await s.joined(LK, aRoom());
  await s.want(true);
  d.show(false);
  assert.equal(d.lit(), 1);
});

test('at most 1280×720, held either way', async () => {
  for (const [size, applied] of [[[1920, 1080], [1280, 720]], [[1080, 1920], [720, 1280]], [[640, 480], null]]) {
    const b = browser({ size });
    const c = mine(b);
    await c.joined(LK, aRoom());
    await c.want(true);
    const a = b.opened[0].applied;
    assert.deepEqual(a ? [a.width.max, a.height.max] : null, applied);
  }
});

test('the camera chosen before is used if it is still there, and any other if not', async () => {
  const b = browser();
  const c = mine(b, { first: { deviceId: 'gone', maybe: true } });
  await c.joined(LK, aRoom());
  await c.want(true);
  assert.deepEqual(b.asked[0].deviceId, { ideal: 'gone' });
  assert.equal(c.on, true);
});

test('whose cameras are on: published, a camera, and not muted', () => {
  const p = (identity, pub) => [identity, { identity, getTrackPublication: (source) => (source === 'camera' ? pub : undefined) }];
  const room = { remoteParticipants: new Map([
    p('carbon:u-ana:dev_1', { isMuted: false, track: { streamState: 'active' } }), p('carbon:u-bo:dev_2', { isMuted: true, track: {} }), p('carbon:u-cy:dev_3', undefined),
    p('carbon:u-dee:dev_4', { isMuted: false, track: { streamState: 'paused' } }), p('carbon:u-ed:dev_5', { isMuted: false }),
  ]) };
  assert.deepEqual([...camerasIn(room)].map(([k, v]) => [k, v.paused]), [['carbon:u-ana:dev_1', false], ['carbon:u-dee:dev_4', true]]);
  assert.equal(camerasIn(null).size, 0);
});

test('who else is on it: joined, never this person on any device, silicons known as such', () => {
  const on = (uuid, id, state = 'joined', kind = 'carbon') => ({ account: { uuid, id, kind }, state, media_identity: `${kind}:${uuid}:dev` });
  const call = { participants: [on('u-me', 'c:me'), on('u-ana', 'c:ana'), on('u-bo', 'c:bo', 'left'), on('u-scout', 'si:scout', 'joined', 'silicon')] };
  assert.deepEqual(othersOn(call, 'carbon:u-me:another').map((o) => [o.key, o.silicon, o.identity]), [['u-ana', false, 'carbon:u-ana:dev'], ['u-scout', true, 'silicon:u-scout:dev']]);
  assert.deepEqual(othersOn(null, ''), []);
  // LiveKit hasn't named this browser: their account still tells them apart, so a call with a silicon alone has nobody to see.
  const alone = { participants: [{ account: { id: 'c:me', uuid: 'u-me', kind: 'carbon' }, state: 'joined' }, { account: { id: 'si:scout', uuid: 'u-scout', kind: 'silicon' }, state: 'joined' }] };
  assert.deepEqual(othersOn(alone, '', { id: 'c:me', uuid: 'u-me' }).map((o) => [o.key, o.silicon]), [['u-scout', true]]);
});

test('silicons are named from the first ring on: those it rings for, and those who picked up and are not on it yet', () => {
  const to = (uuid, state, kind = 'silicon') => ({ state, to: { uuid, id: `${kind === 'silicon' ? 'si' : 'c'}:${uuid}`, kind, display_name: uuid } });
  const call = { invitations: [to('Scout', 'ringing'), to('Wren', 'accepted'), to('Juniper', 'accepted'), to('Pip', 'declined'), to('Ana', 'ringing', 'carbon')], participants: [{ account: { uuid: 'Juniper', kind: 'silicon' }, state: 'left' }] };
  assert.deepEqual(awaited(call).map((o) => o.name), ['Scout', 'Wren']);
  assert.deepEqual([awaited(null), awaited({}), awaited({ invitations: [{ state: 'ringing' }] })], [[], [], []]);
});

test('the camera button, and the line about silicons, go by who is on it and by what the grant says of silicons', () => {
  const ana = { name: 'Ana', silicon: false };
  const scout = { name: 'Scout', silicon: true };
  const juniper = { name: 'Juniper', silicon: true };
  const button = (others, sees, more) => hasButton({ others, sees, on: false, began: false, ...more });
  // A silicon alone: with the grant, and not otherwise, however the call began.
  assert.deepEqual([button([scout], true), button([scout], false), button([scout, juniper], true), button([scout], false, { began: true })], [true, false, true, false]);
  // With a person on it: always. Nobody yet: only for a video call.
  assert.deepEqual([button([ana], false), button([ana, scout], false), button([], true), button([], false, { began: true })], [true, true, false, true]);
  assert.equal(button([scout], false, { on: true }), true, 'one that is on can be turned off');
  const list = (names) => names.join(' and ');
  const line = (others, sees, on = true) => seenLine({ others, sees, on }, list);
  assert.deepEqual([line([scout], true), line([scout], false), line([scout, ana, juniper], true)], ['Scout can see your video', 'Scout can’t see your video', 'Scout and Juniper can see your video']);
  assert.deepEqual([line([scout], true, false), line([ana], true), line([], true)], ['', '', '']);
});

test('tiles: even, inside, and as large as they can be', () => {
  assert.deepEqual([tiles(2, 1200, 700).cols, tiles(2, 375, 600).cols, tiles(3, 1200, 600).cols, tiles(4, 1200, 700).cols, tiles(4, 375, 650).cols], [2, 1, 3, 2, 2]);
  for (const n of [1, 2, 3, 5, 9, 20]) for (const [w, h] of [[1400, 800], [375, 640], [800, 300]]) {
    const t = tiles(n, w, h);
    assert.ok(t.cols * t.rows >= n);
    assert.ok(t.cols * t.w + 8 * (t.cols - 1) <= w, `${n} in ${w}×${h}: as wide`);
    if (!t.scrolls) assert.ok(t.rows * t.h + 8 * (t.rows - 1) <= h, `${n} in ${w}×${h}: as high`);
  }
  const many = tiles(60, 375, 500);
  assert.equal(many.scrolls, true);
  assert.equal(many.h, 120);
});

test('corners: the nearest one, and with the arrow keys', () => {
  const area = { left: 0, top: 0, width: 1000, height: 600 };
  assert.equal(cornerOf({ left: 700, top: 20, width: 200, height: 120 }, area), 'top right');
  assert.equal(cornerOf({ left: 100, top: 400, width: 200, height: 120 }, area), 'bottom left');
  assert.equal(cornerAfter('top right', 'ArrowDown'), 'bottom right');
  assert.equal(cornerAfter('bottom right', 'ArrowLeft'), 'bottom left');
});

test('phones and tablets, and where each browser allows a camera again', () => {
  const iphone = { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) Version/19.0 Mobile Safari/604.1', maxTouchPoints: 5 };
  const ipad = { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Version/19.0 Safari/605.1.15', maxTouchPoints: 5 };
  const mac = { userAgent: ipad.userAgent, maxTouchPoints: 0 };
  const chrome = { userAgent: 'Mozilla/5.0 (Windows NT 10.0) Chrome/143.0.0.0 Safari/537.36', maxTouchPoints: 0 };
  assert.deepEqual([iphone, ipad, mac, chrome].map((n) => isHandheld(n)), [true, true, false, false]);
  const ways = [iphone, ipad, mac, chrome, { userAgent: 'Mozilla/5.0 (X11; Linux) Gecko/20100101 Firefox/146.0' }, { userAgent: 'Mozilla/5.0 (Linux; Android 16) Chrome/143.0 Mobile Safari/537.36' }].map((n) => wayToAllow(n));
  assert.equal(ways[0], ways[1]);
  assert.equal(new Set(ways).size, 5);
  assert.match(wayToAllow(chrome, true), /Settings, then Privacy/);
});
