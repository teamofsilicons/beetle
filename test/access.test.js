// Who may use what on the carbon's phone: each part (notifications, location, Bluetooth, Wi-Fi,
// triggers, widgets) is given silicon by silicon. What a phone gives any app without asking is open
// to their silicons from the start; for notifications and location a silicon asks, the carbon
// answers on the phone or the web. They can narrow a part to its allow list, open it to all, or
// turn it off for everyone.
// Run from the project folder: node --test test/
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ME = { id: 'c:dev', uuid: '00000000-0000-4000-8000-000000000000', display_name: 'Dev Carbon' };
const SESSION = { sid: 'dev', mode: 'dev', account: ME, tokens: {} };
const OTHER = { sid: 'dev', mode: 'dev', account: { id: 'c:ana', uuid: '00000000-0000-4000-8000-0000000000a2', display_name: 'Ana' }, tokens: {} };
const ORIGIN = 'http://beetle.test';
const PHONE = 'phone-0000-1111-2222';
const ON = { notify: true, location: 'always', exact_alarms: true, bluetooth: true, wifi: true };

let phone;
let records;
let data = '';
let scout;
let juniper;

before(async () => {
  data = fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-access-test-'));
  Object.assign(process.env, { BEETLE_DATA: data, BEETLE_DEV: '1' });
  records = await import('../server/records.js');
  phone = await import('../server/phone.js');
  scout = { handle: 'scout', id: 'si:scout', uuid: '00000000-0000-4000-8000-00000000005c', displayName: 'Scout', owner: ME.id, stage: 'deployed' };
  juniper = { handle: 'juniper', id: 'si:juniper', uuid: '00000000-0000-4000-8000-0000000000ff', displayName: 'Juniper', owner: ME.id, stage: 'deployed' };
  records.saveSpec(scout, { create: true });
  records.saveSpec(juniper, { create: true });
});
after(() => {
  fs.rmSync(data, { recursive: true, force: true });
  setTimeout(() => process.exit(0), 50).unref();
});

const fails = async (fn, status, code) => {
  try { await fn(); } catch (e) {
    assert.equal(e.status, status, e.message);
    if (code) assert.equal(e.code, code);
    return e;
  }
  return assert.fail(`expected ${status}`);
};
const stateOf = (spec, cap) => phone.status(spec, ME.id, ORIGIN).access[cap].state;

test('what a phone gives any app is a silicon’s from the start; notifications and location it asks for', async () => {
  const state = phone.register(SESSION, PHONE, { name: 'Pixel 9', tz: 'Asia/Kolkata', can: { ...ON, location: 'off' }, wifi: 'Home 5G', bluetooth: ['Honda'] });
  assert.deepEqual(state.caps.map((c) => [c.id, c.mode, c.default]), [['notify', 'list', 'list'], ['location', 'list', 'list'], ['bluetooth', 'list', 'list'], ['wifi', 'list', 'list'], ['triggers', 'list', 'list'], ['widgets', 'list', 'list']]);
  const r = phone.read(ME.id);
  assert.deepEqual(['notify', 'location', 'bluetooth', 'wifi', 'triggers', 'widgets'].map((c) => phone.may(r, 'scout', c)), [false, false, true, true, true, true]);
  const s = phone.status(scout, ME.id, ORIGIN);
  assert.deepEqual([s.access.wifi.state, s.access.notify.state, s.devices[0].paired, s.devices[0].network], ['allowed', 'ask', ['Honda'], 'Home 5G']);
  // A rule at a time needs nothing asked; one on a place still needs location.
  const timed = phone.addRule(scout, ME.id, { when: { kind: 'time', at: '+1h' }, notify: { title: 'Stretch' } }, ORIGIN).rule;
  assert.equal(timed.when.kind, 'time');
  phone.removeRuleAs(scout, ME.id, timed.id, ORIGIN);
  assert.match((await fails(() => phone.addRule(scout, ME.id, { when: { kind: 'near', what: 'flower shop' }, notify: { title: 'x' } }, ORIGIN), 403, 'phone_not_allowed')).hint, /request location/);
  // They can narrow a part to its allow list, and open it again.
  assert.equal(phone.setMode(SESSION, 'wifi', 'list').caps.find((c) => c.id === 'wifi').mode, 'list');
  assert.equal(phone.may(phone.read(ME.id), 'scout', 'wifi'), false);
  assert.equal(phone.setMode(SESSION, 'wifi', 'all').caps.find((c) => c.id === 'wifi').mode, 'all');
  assert.deepEqual(phone.read(ME.id).access.modes, { wifi: 'all' }); // explicit Everyone also includes outside silicons
});

test('a part on its allow list: a silicon may not use it until its carbon says so, and is told how to ask', async () => {
  // The carbon narrows every part to its allow list: from here each silicon asks for each.
  for (const c of ['bluetooth', 'wifi', 'triggers', 'widgets']) phone.setMode(SESSION, c, 'list');
  const state = phone.stateFor(ME.id);
  assert.deepEqual(state.caps.map((c) => [c.id, c.mode]), [['notify', 'list'], ['location', 'list'], ['bluetooth', 'list'], ['wifi', 'list'], ['triggers', 'list'], ['widgets', 'list']]);
  assert.equal(state.caps.find((c) => c.id === 'location').on_phone, false);
  assert.equal(state.caps.find((c) => c.id === 'widgets').on_phone, null);
  assert.deepEqual(state.silicons.find((s) => s.handle === 'scout').access, { notify: 'ask', location: 'ask', bluetooth: 'ask', wifi: 'ask', triggers: 'ask', widgets: 'ask' });
  const e = await fails(() => phone.notify(scout, ME.id, { title: 'Hi' }, ORIGIN), 403, 'phone_not_allowed');
  assert.match(e.hint, /beetle-interface phone request notify/);
  const two = await fails(() => phone.addRule(scout, ME.id, { when: { kind: 'place', place: 'home' }, notify: { title: 'x' } }, ORIGIN), 403, 'phone_not_allowed');
  assert.match(two.message, /Location and Triggers/);
  assert.match(two.hint, /request location triggers/);
  await fails(() => phone.putWidget(scout, ME.id, 'bus', { title: 'Bus' }, ORIGIN), 403, 'phone_not_allowed');
  // What it sees of the phone leaves out what it may not know.
  const s = phone.status(scout, ME.id, ORIGIN);
  assert.equal(s.access.location.state, 'ask');
  assert.equal(s.where, null);
  assert.deepEqual(s.devices[0].paired, []);
  assert.equal(s.devices[0].network, null);
});

test('it asks; the request waits for the phone and the web, once', async () => {
  const before = phone.inbox(SESSION, 0).seq;
  const asked = phone.request(scout, ME.id, { caps: ['location', 'rules'], why: 'To remind you when you get home' }, ORIGIN);
  assert.deepEqual(asked.asked, ['location', 'triggers']);
  const state = phone.stateFor(ME.id);
  assert.equal(state.requests.length, 1);
  assert.deepEqual([state.requests[0].id, state.requests[0].handle, state.requests[0].why], [asked.request, 'scout', 'To remind you when you get home']);
  assert.equal(state.requests[0].silicon.id, 'si:scout');
  const item = phone.inbox(SESSION, before).items[0];
  assert.deepEqual([item.kind, item.id, item.caps, item.title], ['access', asked.request, ['location', 'triggers'], 'Scout would like to see your location and set triggers on your phone']);
  assert.equal(stateOf(scout, 'location'), 'waiting');
  // Asking for the same again adds nothing; using it meanwhile says they have not answered.
  const again = phone.request(scout, ME.id, { caps: 'location' }, ORIGIN);
  assert.equal(again.waiting, true);
  assert.equal(phone.inbox(SESSION, before).items.length, 1);
  assert.match((await fails(() => phone.where(scout, ME.id, {}, ORIGIN), 403)).hint, /not answered yet/);
  // Asking for more joins the request that waits.
  const more = phone.request(scout, ME.id, { caps: 'wifi' }, ORIGIN);
  assert.equal(more.request, asked.request);
  assert.deepEqual(phone.stateFor(ME.id).requests[0].caps, ['location', 'wifi', 'triggers']);
  assert.throws(() => phone.request(scout, ME.id, { caps: 'camera' }, ORIGIN), /not a part of their phone/);
  assert.throws(() => phone.request(scout, ME.id, {}, ORIGIN), /Ask for what/);
});

test('allowed on the web: it may, the phone is left a notice for its own settings, another silicon still asks', async () => {
  const id = phone.stateFor(ME.id).requests[0].id;
  await fails(() => phone.answerRequest(OTHER, id, { answer: 'allow' }), 404);       // only its own carbon
  await fails(() => phone.answerRequest(SESSION, id, { answer: 'maybe' }), 400);
  const before = phone.inbox(SESSION, 0).seq;
  const got = await phone.answerRequest(SESSION, id, { answer: 'allow' });
  assert.deepEqual(got.answered, { id, answer: 'allow', caps: ['location', 'wifi', 'triggers'], on_phone: ['location'] });
  assert.deepEqual(got.requests, []);
  assert.equal(got.silicons.find((s) => s.handle === 'scout').access.location, 'yes');
  const notice = phone.inbox(SESSION, before).items[0];
  assert.deepEqual([notice.kind, notice.caps, notice.device, notice.handle], ['setup', ['location'], null, 'scout']);
  assert.equal(stateOf(scout, 'location'), 'allowed');
  assert.equal(phone.status(scout, ME.id, ORIGIN).access.location.on_phone, false);
  assert.equal(phone.status(scout, ME.id, ORIGIN).devices[0].network, 'Home 5G');
  await fails(() => phone.answerRequest(SESSION, id, { answer: 'allow' }), 404);      // answered already
  // The phone turns location on: whoever waited on it is told, once.
  phone.register(SESSION, PHONE, { name: 'Pixel 9', tz: 'Asia/Kolkata', can: ON, wifi: 'Home 5G', bluetooth: ['Honda'] });
  assert.deepEqual(phone.read(ME.id).requests[0].pending_phone, []);
  assert.equal(phone.status(scout, ME.id, ORIGIN).access.location.on_phone, true);
  // Juniper was given nothing.
  await fails(() => phone.where(juniper, ME.id, {}, ORIGIN), 403, 'phone_not_allowed');
  assert.equal(stateOf(juniper, 'location'), 'ask');
});

test('answered on the phone: no notice for that phone; "not now" lets it ask again, "never" does not', async () => {
  const before = phone.inbox(SESSION, 0).seq;
  let asked = phone.request(juniper, ME.id, { caps: 'notify bluetooth' }, ORIGIN);
  let got = await phone.answerRequest(SESSION, asked.request, { answer: 'later', device: PHONE });
  assert.equal(got.silicons.find((s) => s.handle === 'juniper').access.notify, 'ask');
  assert.equal(stateOf(juniper, 'notify'), 'ask');
  asked = phone.request(juniper, ME.id, { caps: 'notify bluetooth' }, ORIGIN);
  got = await phone.answerRequest(SESSION, asked.request, { answer: 'never', caps: ['bluetooth'], device: PHONE });
  assert.deepEqual(got.answered.caps, ['bluetooth']);
  assert.equal(stateOf(juniper, 'bluetooth'), 'blocked');
  assert.equal(stateOf(juniper, 'notify'), 'ask');
  const refused = phone.request(juniper, ME.id, { caps: 'bluetooth' }, ORIGIN);
  assert.deepEqual([refused.asked, refused.blocked], [[], ['bluetooth']]);
  assert.match((await fails(() => phone.addRule(juniper, ME.id, { when: { kind: 'bluetooth', device: 'Honda' }, notify: { title: 'x' } }, ORIGIN), 403)).message, /turned off .*Bluetooth.* for si:juniper/);
  asked = phone.request(juniper, ME.id, { caps: 'notify' }, ORIGIN);
  got = await phone.answerRequest(SESSION, asked.request, { answer: 'allow', device: PHONE });
  assert.deepEqual(got.answered.on_phone, []);
  assert.equal(phone.notify(juniper, ME.id, { title: 'Hi' }, ORIGIN).ok, true);
  assert.deepEqual(phone.inbox(SESSION, before).items.map((i) => i.kind), ['access', 'access', 'access', 'notify']);
});

test('allowed already, but off in the phone’s own settings: the phone is asked to turn it on', () => {
  phone.register(SESSION, PHONE, { name: 'Pixel 9', tz: 'Asia/Kolkata', can: { ...ON, location: 'foreground' } });
  const before = phone.inbox(SESSION, 0).seq;
  const out = phone.request(scout, ME.id, { caps: 'location', why: 'For the gym reminder' }, ORIGIN);
  assert.deepEqual([out.asked, out.allowed, out.on_phone], [[], ['location'], ['location']]);
  const item = phone.inbox(SESSION, before).items[0];
  assert.deepEqual([item.kind, item.caps, item.text], ['setup', ['location'], 'For the gym reminder']);
  assert.deepEqual(phone.stateFor(ME.id).requests, []);
  phone.register(SESSION, PHONE, { name: 'Pixel 9', tz: 'Asia/Kolkata', can: ON, wifi: 'Home 5G', bluetooth: ['Honda'] });
});

test('the carbon’s own settings: a silicon part by part, a part for all, or off for everyone', async () => {
  // The allow list and the block list, by hand.
  let state = phone.setAccess(SESSION, 'juniper', { location: 'yes', widgets: 'no' });
  assert.deepEqual([state.silicons.find((s) => s.handle === 'juniper').access.location, state.silicons.find((s) => s.handle === 'juniper').access.widgets], ['yes', 'no']);
  assert.equal((await phone.where(juniper, ME.id, {}, ORIGIN)).fresh, false);
  state = phone.setAccess(SESSION, 'juniper', { location: 'ask' });
  await fails(() => phone.where(juniper, ME.id, {}, ORIGIN), 403);
  assert.throws(() => phone.setAccess(OTHER, 'juniper', { location: 'yes' }), /custodian/);
  assert.throws(() => phone.setAccess(SESSION, 'juniper', { camera: 'yes' }), /Say what to change/);
  // All: everyone but the blocked.
  state = phone.setMode(SESSION, 'widgets', 'all');
  assert.equal(state.caps.find((c) => c.id === 'widgets').mode, 'all');
  assert.equal(phone.putWidget(scout, ME.id, 'bus', { title: 'Bus 42', quiet: true }, ORIGIN).ok, true);
  await fails(() => phone.putWidget(juniper, ME.id, 'bus', { title: 'Bus 42' }, ORIGIN), 403);
  assert.equal(phone.stateFor(ME.id).widgets.length, 1);
  // Off: nobody, and nobody may ask; what they made leaves the phone until it is on again.
  phone.setMode(SESSION, 'widgets', 'off');
  assert.equal(stateOf(scout, 'widgets'), 'off');
  assert.match((await fails(() => phone.putWidget(scout, ME.id, 'bus', { title: 'Bus 42' }, ORIGIN), 403)).message, /for every silicon/);
  assert.deepEqual(phone.request(scout, ME.id, { caps: 'widgets' }, ORIGIN).blocked, ['widgets']);
  assert.deepEqual(phone.stateFor(ME.id).widgets, []);
  phone.setMode(SESSION, 'widgets', 'list');
  assert.throws(() => phone.setMode(SESSION, 'widgets', 'some'), /allow list/);
  assert.throws(() => phone.setMode(SESSION, 'camera', 'all'), /no such part/);
  // A request that waits ends when settings answer it.
  const asked = phone.request(juniper, ME.id, { caps: 'location triggers' }, ORIGIN);
  phone.setAccess(SESSION, 'juniper', { location: 'yes' });
  assert.deepEqual(phone.stateFor(ME.id).requests.map((q) => [q.id, q.caps]), [[asked.request, ['triggers']]]);
  phone.setAccess(SESSION, 'juniper', { triggers: 'no' });
  assert.deepEqual(phone.stateFor(ME.id).requests, []);
});

test('rules need triggers and what they fire on; the phone keeps only the rules of silicons that may', async () => {
  phone.setPlace(SESSION, 'home', { lat: 12.97, lng: 77.59 });
  const rule = phone.addRule(scout, ME.id, { when: { kind: 'wifi', network: 'Home', event: 'leave' }, notify: { title: 'Left home' } }, ORIGIN).rule;
  assert.deepEqual(rule.when, { kind: 'wifi', network: 'Home', event: 'disconnect' });
  assert.match((await fails(() => phone.addRule(scout, ME.id, { when: { kind: 'wifi' }, notify: { title: 'x' } }, ORIGIN), 400)).hint, /on “Home 5G” now/);
  phone.addRule(scout, ME.id, { when: { kind: 'place', place: 'home' }, notify: { title: 'Home' } }, ORIGIN);
  await fails(() => phone.addRule(scout, ME.id, { when: { kind: 'bluetooth', device: 'Honda' }, notify: { title: 'x' } }, ORIGIN), 403);
  assert.equal(phone.stateFor(ME.id).rules.length, 2);
  // The phone fires it: its silicon hears (none runs here), and the phone's network is known.
  const got = await phone.events(SESSION, { device: PHONE, events: [{ id: 'ev-wifi-1', kind: 'rule', rule: rule.id, network: 'Home 5G', event: 'disconnect', at: new Date().toISOString() }] });
  assert.equal(got.took, 1);
  assert.equal(phone.read(ME.id).devices[PHONE].wifi, null);
  assert.deepEqual(phone.eventsFor(scout, ME.id, ORIGIN).events.map((e) => [e.kind, e.network, e.event]), [['rule', 'Home 5G', 'disconnect']]);
  // Wi-Fi taken back: that rule leaves the phone; the place rule stays.
  phone.setAccess(SESSION, 'scout', { wifi: 'ask' });
  assert.deepEqual(phone.stateFor(ME.id).rules.map((r) => r.when.kind), ['place']);
  phone.setAccess(SESSION, 'scout', { triggers: 'no' });
  assert.deepEqual(phone.stateFor(ME.id).rules, []);
});

test('a widget can be offered again until it is on the home screen', () => {
  phone.setAccess(SESSION, 'scout', { widgets: 'yes' });
  const before = phone.inbox(SESSION, 0).seq;
  const out = phone.offerWidget(scout, ME.id, 'bus', ORIGIN);
  assert.equal(out.placed, false);
  assert.deepEqual(phone.inbox(SESSION, before).items.map((i) => [i.kind, i.widget]), [['widget', 'scout/bus']]);
  phone.register(SESSION, PHONE, { name: 'Pixel 9', tz: 'Asia/Kolkata', can: ON, placed: ['scout/bus'] });
  assert.equal(phone.offerWidget(scout, ME.id, 'bus', ORIGIN).placed, true);
  assert.throws(() => phone.offerWidget(scout, ME.id, 'nope', ORIGIN), /no widget called/);
});

test('a record from before access came in parts: the silicons they had keep what they had', () => {
  const file = path.join(data, 'records', 'phones', 'c_old.json');
  const old = { id: 'c:old', uuid: '00000000-0000-4000-8000-0000000000b1', display_name: 'Old' };
  for (const h of ['able', 'baker']) records.saveSpec({ handle: h, id: `si:${h}`, displayName: h, owner: old.id, stage: 'deployed' }, { create: true });
  fs.writeFileSync(file, JSON.stringify({ carbon: old.id, devices: { [PHONE]: { name: 'Pixel', can: { notify: true }, seen_at: new Date().toISOString() } }, allowed: { baker: false }, places: {}, rules: [], inbox: [], widgets: {} }));
  const r = phone.read(old.id);
  assert.deepEqual(r.access.silicons.able, { notify: 'yes', location: 'yes', bluetooth: 'yes', triggers: 'yes', widgets: 'yes' });
  assert.equal(r.access.silicons.baker.notify, 'no');
  assert.ok(JSON.parse(fs.readFileSync(file, 'utf8')).access);
  // One made afterwards asks like any other.
  records.saveSpec({ handle: 'charlie', id: 'si:charlie', displayName: 'charlie', owner: old.id, stage: 'deployed' }, { create: true });
  assert.equal(phone.may(phone.read(old.id), 'charlie', 'notify'), false);
});

test('a known account can grant a silicon access on just one of two devices without a chat', async () => {
  const ownWifi = stateOf(scout, 'wifi');
  const carbon = OTHER.account.id;
  const mobile = { ...OTHER, sid: 'ana-phone' };
  const tablet = { ...OTHER, sid: 'ana-tablet' };
  const web = { ...OTHER, sid: 'ana-web' };
  const a = 'sameprefix-mobile';
  const b = 'sameprefix-tablet';
  phone.register(mobile, a, { name: 'Work', can: ON, wifi: 'Private network', bluetooth: ['Car'] });
  phone.register(tablet, b, { name: 'Work', platform: 'ios', model: 'iPad', can: ON, wifi: 'School' });
  const choose = (device, listing = false) => ({ ...scout, ...phone.select(scout, carbon, device, listing) });
  const list = phone.status(choose(undefined, true), carbon, ORIGIN);
  assert.deepEqual(list.devices.map((d) => d.kind), ['Android phone', 'iPad']);
  assert.doesNotMatch(JSON.stringify(list), /sameprefix|Private network|School|Car|ana-phone/);
  const [first, second] = list.devices.map((d) => d.id);
  assert.notEqual(first, second);
  assert.throws(() => choose(), /Which device/);
  assert.throws(() => phone.select(scout, ME.id, first), /No such active device/);
  assert.throws(() => phone.select(scout, 'si:someone', first), /account ID/);
  const one = choose(first), two = choose(second);
  const status = (s) => phone.status(s, carbon, ORIGIN);
  assert.equal(status(one).access.wifi.state, 'ask');
  assert.doesNotMatch(JSON.stringify(status(one)), /Private network|School|Car/);
  const rule = { when: { kind: 'wifi', network: 'Private' } };
  const refused = await fails(() => phone.addRule(one, carbon, rule, ORIGIN), 403);
  assert.ok(refused.hint.includes(`--carbon ${carbon} --device ${first}`));
  const q = phone.request(one, carbon, { caps: 'wifi triggers location notify widgets', why: 'For work' }, ORIGIN);
  const other = phone.request(two, carbon, { caps: 'wifi' }, ORIGIN);
  assert.notEqual(q.request, other.request);
  assert.deepEqual(phone.inbox(mobile, 0).items.map((i) => i.id), [q.request]);
  assert.deepEqual(phone.inbox(tablet, 0).items.map((i) => i.id), [other.request]);
  assert.deepEqual(phone.stateFor(carbon, tablet).requests.map((i) => i.id), [other.request]);
  assert.deepEqual(phone.stateFor(carbon, web).requests.map((i) => i.source.id), [first, second]);
  await fails(() => phone.answerRequest(SESSION, q.request, { answer: 'allow' }), 404);
  await fails(() => phone.answerRequest(tablet, q.request, { answer: 'allow', device: b }), 404);
  await fails(() => phone.answerRequest(tablet, q.request, { answer: 'allow' }), 404);
  await phone.answerRequest(web, q.request, { answer: 'allow' });
  phone.setPlace(web, 'home', { lat: 40, lng: 10 });
  assert.throws(() => phone.putPlaceAs(one, carbon, 'home', { lat: 42, lng: 12 }, ORIGIN), /Someone else saved/);
  await phone.answerRequest(tablet, other.request, { answer: 'never', device: b });
  assert.equal(status(one).devices[0].network, 'Private network');
  assert.equal(status(two).access.wifi.state, 'blocked');
  assert.equal(status(two).access.location.state, 'ask');
  assert.equal(status(two).devices[0].network, undefined);
  assert.throws(() => phone.notify(two, carbon, { title: 'No' }, ORIGIN), /hasn’t allowed/);
  const n = phone.notify(one, carbon, { title: 'Hi' }, ORIGIN);
  assert.equal(phone.inbox(mobile, 0).items.at(-1).id, n.id);
  assert.equal(phone.inbox(tablet, 0).items.some((i) => i.id === n.id), false);
  const made = phone.addRule(one, carbon, rule, ORIGIN).rule;
  const ev = { kind: 'rule', id: 'same', network: 'Private network', rule: made.id };
  assert.equal(phone.stateFor(carbon, mobile).rules.length, 1);
  assert.equal(phone.stateFor(carbon, tablet).rules.length, 0);
  assert.equal((await phone.events(tablet, { device: b, events: [ev] })).took, 0);
  assert.equal((await phone.events(mobile, { device: a, events: [ev] })).took, 1);
  assert.equal((await phone.events(mobile, { device: a, events: [ev] })).took, 0);
  const event = phone.eventsFor(one, carbon, ORIGIN).events[0];
  assert.equal(event.carbon, carbon);
  assert.deepEqual(event.source, list.devices[0]);
  assert.deepEqual(phone.eventsFor(two, carbon, ORIGIN).events, []);
  assert.throws(() => phone.removeRuleAs(two, carbon, made.id, ORIGIN), /No such rule/);
  phone.putWidget(one, carbon, 'travel', { title: 'Travel', quiet: true }, ORIGIN);
  assert.equal(phone.stateFor(carbon, mobile).widgets.length, 1);
  assert.equal(phone.stateFor(carbon, tablet).widgets.length, 0);
  phone.setSpots(mobile, a, { spots: [{ id: '1', size: 'small' }] });
  const otherSilicon = { ...juniper, ...phone.select(juniper, carbon, first) };
  phone.setAccess(web, juniper.handle, { target: first, widgets: 'yes' });
  phone.putWidget(otherSilicon, carbon, 'weather', { title: 'Weather', quiet: true }, ORIGIN);
  await fails(() => phone.placeWidget(otherSilicon, carbon, 'weather', { spot: `${first}-1` }, ORIGIN), 403, 'not_yours');
  const fresh = phone.where(one, carbon, { fresh: true }, ORIGIN);
  const locate = phone.inbox(mobile, 0).items.at(-1);
  const fix = { kind: 'location', id: 'fix', answer: locate.id, lat: 50, lng: 10 };
  await phone.events(tablet, { device: b, events: [fix] });
  await phone.events(mobile, { device: a, events: [{ ...fix, lat: 51 }] });
  assert.equal((await fresh).location.lat, 51);
  assert.equal(status(one).where.location.lat, 51);
  assert.equal(status(two).where, null);
  phone.setAccess(web, scout.handle, { target: first, wifi: 'ask' });
  assert.equal(phone.stateFor(carbon, mobile).rules.length, 0);
  assert.deepEqual(phone.eventsFor(one, carbon, ORIGIN).events.map((e) => e.kind), ['location']);
  phone.setMode(web, 'wifi', 'all');
  assert.equal(status(one).access.wifi.state, 'allowed');
  assert.equal(status(two).access.wifi.state, 'blocked');
  assert.equal(phone.request(one, carbon, { caps: 'wifi' }, ORIGIN).asked.length, 0);
  phone.setMode(web, 'wifi', 'off');
  assert.equal(status(one).access.wifi.state, 'off');
  assert.equal(phone.stateFor(carbon, mobile).rules.length, 0);
  assert.equal(stateOf(scout, 'wifi'), ownWifi);
});

test('allowed on another device than the one that must turn it on: that phone is told', async () => {
  const DESK = 'mac-of-the-tests-1';
  phone.register(SESSION, DESK, { name: 'Studio', platform: 'macos', tz: 'Asia/Kolkata', can: {} });
  phone.register(SESSION, PHONE, { name: 'Pixel 9', tz: 'Asia/Kolkata', can: { ...ON, location: 'foreground' } });
  const of = (name) => phone.status(scout, ME.id, ORIGIN).devices.find((d) => d.name === name).id;
  const pixel = of('Pixel 9');
  phone.setAccess(SESSION, 'scout', { location: 'no', target: pixel });
  // On the Mac, for the phone: the phone is told, and not taken to have done it itself.
  let before = phone.inbox(SESSION, 0).seq;
  await phone.setAccess(SESSION, 'scout', { location: 'yes', target: pixel, device: DESK });
  let [item] = phone.inbox(SESSION, before).items;
  assert.deepEqual([item.kind, item.caps, item.device], ['setup', ['location'], null]);
  // On the phone itself: it turns it on as they go.
  phone.setAccess(SESSION, 'scout', { location: 'no', target: pixel });
  before = phone.inbox(SESSION, 0).seq;
  await phone.setAccess(SESSION, 'scout', { location: 'yes', target: pixel, device: PHONE });
  [item] = phone.inbox(SESSION, before).items;
  assert.equal(item.device, PHONE);
  phone.unregister(SESSION, DESK);
});

test('a phone sees how each silicon stands on every other device, and every part they have', () => {
  const DESK = 'mac-of-the-tests-2';
  phone.register(SESSION, DESK, { name: 'Studio', platform: 'macos', tz: 'Asia/Kolkata', can: { terminal: true, clipboard: true } });
  phone.register(SESSION, PHONE, { name: 'Pixel 9', tz: 'Asia/Kolkata', can: { ...ON, clipboard: true } });
  const on = (state, name) => state.devices.find((d) => d.name === name);
  const seen = () => phone.stateFor(ME.id, SESSION, PHONE);
  phone.setAccess(SESSION, 'scout', { terminal: 'yes', clipboard: 'yes', target: on(seen(), 'Studio').id, device: DESK });
  phone.setAccess(SESSION, 'scout', { clipboard: 'no', target: on(seen(), 'Pixel 9').id, device: PHONE });
  const state = seen();
  // What the phone has not got is not among its own parts, but is said.
  assert.equal(state.caps.some((c) => c.id === 'terminal'), false);
  assert.deepEqual(state.all_caps.find((c) => c.id === 'terminal'), { ...state.all_caps.find((c) => c.id === 'terminal'), mode: 'list', here_only: true });
  // Blocked here, allowed there.
  assert.deepEqual([on(state, 'Pixel 9').marks.scout.clipboard, on(state, 'Studio').marks.scout.clipboard], ['no', 'yes']);
  assert.deepEqual([on(state, 'Studio').marks.scout.terminal, on(state, 'Pixel 9').marks.scout.terminal], ['yes', undefined]);
  // Taken back from the phone: that is always allowed.
  phone.setAccess(SESSION, 'scout', { terminal: 'no', target: on(state, 'Studio').id, device: PHONE });
  assert.equal(on(seen(), 'Studio').marks.scout.terminal, 'no');
  phone.unregister(SESSION, DESK);
});
