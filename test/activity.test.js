// A silicon's own Live Activity on its carbon's iPhone: what a description may say, and its life
// through the phone tools: started by a push, changed and ended through the activity's own token,
// swiped away, and ended when the carbon takes notifications back. And what a silicon is told
// differently when the phone is an iPhone (Bluetooth, Wi-Fi, alarms, widgets).
//
// No network: pushes go to a stand-in for Apple, and no silicon is running, so the tings a swipe
// would send are missed as they would be for a stopped silicon.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ME = { id: 'c:dev', uuid: '00000000-0000-4000-8000-000000000000', display_name: 'Dev Carbon' };
const SESSION = { sid: 'dev', mode: 'dev', account: ME, tokens: {} };
const ANA = { sid: 'ana', mode: 'dev', account: { id: 'c:ana', uuid: '00000000-0000-4000-8000-0000000000a2', display_name: 'Ana' }, tokens: {} };
const ORIGIN = 'http://beetle.test';
const IPHONE = 'iphone-0000-1111-2222';
const PIXEL = 'pixel-0000-1111-3333';
const hex = (c, n = 64) => c.repeat(n);
const START = hex('5');
const ACTIVITY = hex('a', 160);
const iphone = (more = {}) => ({
  name: 'Dev’s iPhone', model: 'iPhone', platform: 'ios', os: '26.1', app: '1.0.0', tz: 'Asia/Kolkata', env: 'development',
  push: hex('1'), live_start: START, can: { notify: true, location: 'always', exact_alarms: true, places: true, bluetooth: false, wifi: true, live: true }, wifi: 'Home 5G', ...more,
});
const pixel = { name: 'Pixel 9', platform: 'android', os: '16', app: '1.4.1', tz: 'Asia/Kolkata', push: 'token-zzzzzzzzzzzzzzzzzzzzzzzzzz', can: { notify: true, location: 'always', exact_alarms: true, places: true, bluetooth: true, wifi: true } };

let apns;
let phone;
let activity;
let config;
let records;
let data = '';
let spec;
let anas;
const sent = [];
let answer = () => 'sent';

async function fails(fn, status, code) {
  try { await fn(); } catch (e) { assert.equal(e.status, status, e.message); if (code) assert.equal(e.code, code); return e; }
  return assert.fail('It should have failed.');
}

before(async () => {
  data = fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-activity-test-'));
  Object.assign(process.env, { BEETLE_DATA: data, BEETLE_DEV: '1' });
  records = await import('../server/records.js');
  ({ config } = await import('../server/config.js'));
  apns = await import('../server/apns.js');
  phone = await import('../server/phone.js');
  activity = await import('../server/activity.js');
  apns.standInFor((m) => { sent.push(m); return answer(m); });
  spec = { handle: 'scout', id: 'si:scout', uuid: '00000000-0000-4000-8000-00000000005c', displayName: 'Scout', owner: ME.id, stage: 'deployed' };
  anas = { handle: 'fern', id: 'si:fern', uuid: '00000000-0000-4000-8000-0000000000fe', displayName: 'Fern', owner: ANA.account.id, stage: 'deployed' };
  for (const s of [spec, anas]) records.saveSpec(s, { create: true });
});
after(() => {
  apns.standInFor(null);
  fs.rmSync(data, { recursive: true, force: true });
  setTimeout(() => process.exit(0), 50).unref();
});

test('what a Live Activity may say', () => {
  const d = activity.describe({ title: ' Cab to the  airport ', icon: 'taxi', tone: 'amber', value: '4 min', label: 'away', progress: '60%', note: 'KA 01 AB 1234' });
  assert.deepEqual(d, { title: 'Cab to the airport', note: 'KA 01 AB 1234', icon: 'taxi', tone: 'amber', value: '4 min', label: 'away', progress: 0.6 });
  assert.deepEqual(activity.stateOf(d), { title: 'Cab to the airport', note: 'KA 01 AB 1234', icon: 'taxi', tone: 'amber', value: '4 min', label: 'away', progress: 0.6, progress_label: '', until: 0, ended: false });
  // Bare: everything the phone is told is still there, as nothing.
  assert.deepEqual(activity.stateOf(activity.describe({ title: 'Build' }), { ended: true }), { title: 'Build', note: '', icon: '', tone: 'blue', value: '', label: '', progress: -1, progress_label: '', until: 0, ended: true });
  const soon = new Date(Date.now() + 40 * 60000).toISOString();
  assert.equal(activity.stateOf(activity.describe({ title: 'Boarding', countdown: soon })).until, Math.floor(Date.parse(soon) / 1000));
  assert.throws(() => activity.describe({}), /needs a title/);
  assert.throws(() => activity.describe({ title: 'x', rows: ['a'] }), /no rows/);
  assert.throws(() => activity.describe({ title: 'x', buttons: ['a'] }), /no buttons/);
  assert.throws(() => activity.describe({ title: 'x', link: 'https://example.com' }), /no link/);
  assert.throws(() => activity.describe({ title: 'x', value: '1', countdown: soon }), /not both/);
  assert.throws(() => activity.describe({ title: 'x', countdown: new Date(Date.now() + 9 * 3600000).toISOString() }), /eight hours/);
  assert.throws(() => activity.describe({ title: 'x', tone: 'teal' }), /colours/);
  assert.throws(() => activity.describe({ title: 'x', icon: 'no-such-icon-at-all' }), /no icon/);
  assert.equal(activity.describe({ title: 'x', rows: [], buttons: [] }).title, 'x');
});

test('an Android phone has no Live Activity, and says what to use instead', async () => {
  phone.register(ANA, PIXEL, pixel);
  phone.setAccess(ANA, 'fern', { notify: 'yes' });
  const e = await fails(() => phone.putLive(anas, ANA.account.id, 'cab', { title: 'Cab' }, ORIGIN), 409, 'no_iphone');
  assert.match(e.message, /only an iPhone or iPad has/);
  assert.match(e.hint, /phone widget set/);
  assert.equal(phone.livesOf(anas, ANA.account.id, ORIGIN).iphone, false);
  assert.equal(sent.length, 0);
});

test('it needs notifications allowed', async () => {
  phone.register(SESSION, IPHONE, iphone());
  await fails(() => phone.putLive(spec, ME.id, 'cab', { title: 'Cab' }, ORIGIN), 403, 'phone_not_allowed');
  phone.setAccess(SESSION, 'scout', { notify: 'yes', triggers: 'yes', bluetooth: 'yes', wifi: 'yes', widgets: 'yes', location: 'yes' });
});

test('started by a push, then changed and ended through the activity’s own token', async () => {
  sent.length = 0;
  const made = await phone.putLive(spec, ME.id, 'cab', { title: 'Cab to the airport', icon: 'taxi', tone: 'amber', value: '4 min', label: 'away', progress: 0.6 }, ORIGIN);
  assert.equal(made.new, true);
  assert.equal(made.delivered, 'now');
  assert.match(made.note, /comes up on their lock screen now, and stays until you end it/);
  assert.equal(made.warning, undefined);
  assert.equal(made.live.showing, 0);
  const lives = sent.filter((m) => m.type === 'liveactivity');
  assert.equal(lives.length, 1);
  const start = lives[0];
  assert.equal(start.token, START);
  assert.equal(start.env, 'development');
  assert.equal(start.topic, 'com.teamofsilicons.beetle.push-type.liveactivity');
  assert.equal(start.priority, 10);
  const aps = start.payload.aps;
  assert.equal(aps.event, 'start');
  assert.equal(aps['attributes-type'], 'SiliconLiveAttributes');
  assert.equal(aps['input-push-token'], 1);
  assert.equal(aps.attributes.key, 'scout/cab');
  assert.equal(aps.attributes.chat, 's:scout');
  assert.equal(aps.attributes.id, 'si:scout');
  assert.equal(aps.attributes.name, 'Scout');
  for (const v of Object.values(aps.attributes)) assert.equal(typeof v, 'string');
  assert.deepEqual(aps['content-state'], { title: 'Cab to the airport', note: '', icon: 'taxi', tone: 'amber', value: '4 min', label: 'away', progress: 0.6, progress_label: '', until: 0, ended: false });
  assert.deepEqual(aps.alert, { title: 'Scout', body: 'Cab to the airport · 4 min away', sound: 'default' });
  assert.ok(Math.abs(aps.timestamp - Date.now() / 1000) < 5);

  // The app is told of it too: what it keeps in step with while it is open.
  const state = phone.stateFor(ME.id, SESSION);
  assert.equal(state.lives.length, 1);
  assert.equal(state.lives[0].key, 'scout/cab');
  assert.equal(state.lives[0].chat, 's:scout');
  assert.equal(state.lives[0].silicon.id, 'si:scout');
  assert.equal(state.lives[0].value, '4 min');
  assert.equal(state.lives[0].progress, 0.6);
  assert.equal(state.lives[0].until, 0);

  // A change before the activity has handed its token over is kept, not pushed: no second start.
  sent.length = 0;
  const waiting = await phone.putLive(spec, ME.id, 'cab', { title: 'Cab to the airport', icon: 'taxi', tone: 'amber', value: '2 min', label: 'away', progress: 0.8 }, ORIGIN);
  assert.equal(waiting.new, false);
  assert.equal(sent.filter((m) => m.type === 'liveactivity').length, 0);

  // The activity is up: its token comes, and it is told what it shows now.
  const took = phone.liveToken(SESSION, 'scout', 'cab', { device: IPHONE, token: ACTIVITY.toUpperCase(), env: 'development' });
  assert.equal(took.live, true);
  await new Promise((r) => setImmediate(r));
  let last = sent.filter((m) => m.type === 'liveactivity').at(-1);
  assert.equal(last.token, ACTIVITY);
  assert.equal(last.payload.aps.event, 'update');
  assert.equal(last.payload.aps['content-state'].value, '2 min');
  assert.equal(last.priority, 5);
  assert.equal(last.payload.aps.alert, undefined);
  assert.equal(phone.livesOf(spec, ME.id, ORIGIN).lives[0].showing, 1);

  // A change, with words that light the screen up.
  sent.length = 0;
  const here = await phone.putLive(spec, ME.id, 'cab', { title: 'Cab to the airport', icon: 'taxi', tone: 'amber', value: 'Here', label: 'outside gate 2', progress: 1, alert: 'Your cab is outside' }, ORIGIN);
  assert.equal(here.delivered, 'now');
  last = sent.filter((m) => m.type === 'liveactivity');
  assert.equal(last.length, 1);
  assert.equal(last[0].token, ACTIVITY);
  assert.equal(last[0].priority, 10);
  assert.deepEqual(last[0].payload.aps.alert, { title: 'Scout', body: 'Your cab is outside', sound: 'default' });
  assert.equal(last[0].payload.aps['content-state'].label, 'outside gate 2');

  // Ended, with its last words kept two minutes.
  sent.length = 0;
  const ended = await phone.endLive(spec, ME.id, 'cab', { value: 'Picked up', keep: '2m' }, ORIGIN);
  assert.match(ended.note, /stay on their lock screen for 2 min/);
  const end = sent.filter((m) => m.type === 'liveactivity');
  assert.equal(end.length, 1);
  assert.equal(end[0].payload.aps.event, 'end');
  assert.deepEqual(end[0].payload.aps['content-state'], { title: 'Cab to the airport', note: '', icon: 'taxi', tone: 'amber', value: 'Picked up', label: '', progress: -1, progress_label: '', until: 0, ended: true });
  assert.ok(Math.abs(end[0].payload.aps['dismissal-date'] - (Date.now() / 1000 + 120)) < 5);
  assert.equal(phone.livesOf(spec, ME.id, ORIGIN).lives.length, 0);
  assert.equal(phone.stateFor(ME.id, SESSION).lives.length, 0);
  await fails(() => phone.endLive(spec, ME.id, 'cab', {}, ORIGIN), 404);

  // A token that comes for one already over: that activity is ended at once.
  sent.length = 0;
  assert.equal(phone.liveToken(SESSION, 'scout', 'cab', { device: IPHONE, token: ACTIVITY, env: 'development' }).live, false);
  await new Promise((r) => setImmediate(r));
  assert.equal(sent.at(-1).payload.aps.event, 'end');
  assert.equal(sent.at(-1).payload.aps['content-state'].ended, true);
});

test('two at a time; a dead token is dropped; swiped away, it is over', async () => {
  await phone.putLive(spec, ME.id, 'order', { title: 'Order', value: 'Cooking' }, ORIGIN);
  await phone.putLive(spec, ME.id, 'build', { title: 'Build', progress: '1/4' }, ORIGIN);
  const e = await fails(() => phone.putLive(spec, ME.id, 'third', { title: 'Third' }, ORIGIN), 400);
  assert.match(e.message, /2 Live Activities/);
  await fails(() => phone.putLive(spec, ME.id, 'Not An Id', { title: 'x' }, ORIGIN), 400);

  // iOS ended it, or it was swiped away before the app could say: Apple answers that the token is gone.
  phone.liveToken(SESSION, 'scout', 'order', { device: IPHONE, token: hex('b', 160), env: 'development' });
  await new Promise((r) => setImmediate(r));
  answer = (m) => (m.token === hex('b', 160) ? 'gone' : 'sent');
  await phone.putLive(spec, ME.id, 'order', { title: 'Order', value: 'On its way' }, ORIGIN);
  answer = () => 'sent';
  assert.equal(phone.livesOf(spec, ME.id, ORIGIN).lives.find((l) => l.id === 'order').showing, 0);
  sent.length = 0;
  await phone.putLive(spec, ME.id, 'order', { title: 'Order', value: 'Here' }, ORIGIN);
  assert.equal(sent.filter((m) => m.type === 'liveactivity').length, 0);       // not started again

  // The carbon swipes one off the lock screen.
  assert.deepEqual(phone.liveDismissed(SESSION, 'scout', 'build', { device: IPHONE }), { ok: true });
  assert.deepEqual(phone.livesOf(spec, ME.id, ORIGIN).lives.map((l) => l.id), ['order']);
  assert.deepEqual(phone.liveDismissed(SESSION, 'scout', 'build', { device: IPHONE }), { ok: true });

  // Notifications taken back: what the silicon had up ends.
  phone.liveToken(SESSION, 'scout', 'order', { device: IPHONE, token: hex('c', 160), env: 'development' });
  await new Promise((r) => setImmediate(r));
  sent.length = 0;
  phone.setAccess(SESSION, 'scout', { notify: 'no' });
  await new Promise((r) => setImmediate(r));
  const end = sent.filter((m) => m.type === 'liveactivity');
  assert.equal(end.length, 1);
  assert.equal(end[0].token, hex('c', 160));
  assert.equal(end[0].payload.aps.event, 'end');
  assert.equal(phone.stateFor(ME.id, SESSION).lives.length, 0);
  phone.setAccess(SESSION, 'scout', { notify: 'yes' });
});

test('with no way to start it by push, or Live Activities off, the silicon is told', async () => {
  phone.register(SESSION, IPHONE, iphone({ live_start: null, can: { notify: true, location: 'always', exact_alarms: true, places: true, bluetooth: false, wifi: true, live: false } }));
  sent.length = 0;
  const made = await phone.putLive(spec, ME.id, 'quiet', { title: 'Quiet' }, ORIGIN);
  assert.equal(sent.filter((m) => m.type === 'liveactivity').length, 0);
  assert.equal(made.delivered, 'when they next open Beetle on their iPhone');
  assert.match(made.warning, /Live Activities are off for Beetle/);
  await phone.endLive(spec, ME.id, 'quiet', { keep: 0 }, ORIGIN);
  phone.register(SESSION, IPHONE, iphone());
});

test('what a silicon is told of an iPhone: its kind, Bluetooth, Wi-Fi, alarms, widgets', async () => {
  const s = phone.status(spec, ME.id, ORIGIN);
  assert.equal(s.devices[0].kind, 'iPhone');
  assert.equal(s.devices[0].live_activities, true);
  assert.deepEqual(s.install, { android: `${config.backendUrl}/android/Beetle.apk`, ios: null });
  assert.equal(phone.status(anas, ANA.account.id, ORIGIN).devices[0].kind, 'Android phone');
  assert.equal(phone.status(anas, ANA.account.id, ORIGIN).devices[0].live_activities, undefined);
  // Bluetooth: nothing on an iPhone to turn on, so nothing is asked of it, and a rule says what to expect.
  assert.equal(s.access.bluetooth.on_phone, null);
  const asked = phone.request(spec, ME.id, { caps: ['bluetooth'] }, ORIGIN);
  assert.deepEqual(asked.on_phone, []);
  const car = phone.addRule(spec, ME.id, { when: { kind: 'bluetooth', device: 'Honda' }, notify: { title: 'Parcel' } }, ORIGIN);
  assert.match(car.warning, /is an iPhone: iOS tells Beetle only of audio devices/);
  const net = phone.addRule(spec, ME.id, { when: { kind: 'wifi', network: 'Home' }, notify: { title: 'Home' } }, ORIGIN);
  assert.match(net.warning, /only when Beetle wakes/);
  assert.match(phone.alarm(spec, ME.id, { time: '06:30', label: 'Flight' }, ORIGIN).note, /on their iPhone .*an alarm Beetle keeps with iOS/);
  assert.match(phone.putWidget(spec, ME.id, 'bus', { title: 'Bus 42', value: '7 min' }, ORIGIN).note, /on iOS only they can add a widget/);
  // An Android phone is told as before.
  phone.setAccess(ANA, 'fern', { triggers: 'yes', bluetooth: 'yes', widgets: 'yes' });
  assert.match(phone.alarm(anas, ANA.account.id, { time: '06:30' }, ORIGIN).note, /^It shows on their phone for them to set with one tap\. /);
  assert.match(phone.putWidget(anas, ANA.account.id, 'bus', { title: 'Bus 42', value: '7 min' }, ORIGIN).note, /Their phone offers to put it on the home screen/);
  // An iPad is an iPad.
  phone.register(SESSION, 'ipad-0000-1111-4444', iphone({ name: 'Dev’s iPad', model: 'iPad', push: hex('2'), live_start: hex('6') }));
  assert.deepEqual(phone.status(spec, ME.id, ORIGIN).devices.map((d) => d.kind).sort(), ['iPad', 'iPhone']);
});
