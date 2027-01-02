// The carbon's phone (the Beetle app for Android) and what their silicons may do with it: whether
// the app is there, notifications, places and rules, events from the phone, and pushes.
// Run from the project folder: node --test test/
//
// No network: pushes go to a stand-in for FCM, and no silicon is running, so the tings a rule
// would send are missed as they would be for a stopped silicon.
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

let phone;
let push;
let records;
let data = '';
let spec;
let other;
const pushed = [];                         // what the stand-in for FCM was asked to send
let answer = 'sent';

before(async () => {
  data = fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-phone-test-'));
  Object.assign(process.env, { BEETLE_DATA: data, BEETLE_DEV: '1' });
  records = await import('../server/records.js');
  push = await import('../server/push.js');
  phone = await import('../server/phone.js');
  spec = { handle: 'scout', id: 'si:scout', uuid: '00000000-0000-4000-8000-00000000005c', displayName: 'Scout', owner: ME.id, stage: 'deployed' };
  other = { handle: 'juniper', id: 'si:juniper', uuid: '00000000-0000-4000-8000-0000000000ff', displayName: 'Juniper', owner: ME.id, stage: 'deployed' };
  records.saveSpec(spec, { create: true });
  records.saveSpec(other, { create: true });
});
after(() => {
  push.standInFor(null);
  fs.rmSync(data, { recursive: true, force: true });
  setTimeout(() => process.exit(0), 50).unref();      // the kept feed's timers are not this test's to wait for
});

const fails = async (fn, status, code) => {
  try { await fn(); } catch (e) {
    assert.equal(e.status, status, e.message);
    if (code) assert.equal(e.code, code);
    return e;
  }
  return assert.fail(`expected ${status}`);
};

test('without the app, a silicon is told so, and how the carbon gets it', async () => {
  const s = phone.status(spec, ME.id, ORIGIN);
  assert.equal(s.installed, false);
  assert.equal(s.install_url, `${ORIGIN}/android/Beetle.apk`);
  assert.equal(s.where, null);
  const e = await fails(() => phone.notify(spec, ME.id, { title: 'Hi' }, ORIGIN), 409, 'no_phone_app');
  assert.match(e.hint, /android\/Beetle\.apk/);
  await fails(() => phone.addRule(spec, ME.id, { when: { kind: 'time', at: '+5m' }, notify: { title: 'x' } }, ORIGIN), 409, 'no_phone_app');
  await fails(() => phone.where(spec, ME.id, {}, ORIGIN), 409, 'no_phone_app');
  assert.equal(phone.hasApp(ME.id), false);
});

test('the web offers the Android update only when every Android phone of theirs is behind', () => {
  const release = { versionName: '1.10.0', versionCode: 16 };
  const status = () => phone.appStatus(OTHER.account.id, release);
  const current = { installed: true };
  const behind = { installed: true, androidUpdate: '1.10.0' };
  const put = (id, body) => phone.register(OTHER, id, { platform: 'android', name: id, ...body });
  assert.deepEqual(status(), { installed: false });
  phone.register(OTHER, 'test-ios', { platform: 'ios', app: '1.0.0' });
  assert.deepEqual(status(), current);
  put('test-old', { app: '1.9.0' });
  assert.deepEqual(status(), behind);
  // Another of theirs has it already. The page can't know which one this is, and the older phone says it itself.
  put('test-new', { app: '1.11.0', app_code: 17 });
  assert.deepEqual(status(), current);
  phone.unregister(OTHER, 'test-new');
  assert.deepEqual(phone.appStatus(OTHER.account.id, null), current);
  assert.deepEqual(phone.appStatus(ME.id, release), { installed: false });
  put('test-old', { app: '1.10.0', app_code: 15 });
  assert.deepEqual(status(), behind);
  put('test-old', { app: '1.10.0', app_code: 16 });
  assert.deepEqual(status(), current);
  put('test-old', { app: 'unknown' });
  assert.deepEqual(status(), current);
  for (const id of ['test-old', 'test-ios']) phone.unregister(OTHER, id);
  assert.deepEqual(status(), { installed: false });
});

// The owner's own case: "Update Mac app 1.3.0", with 1.3.1 on the Mac. The Mac had signed out and in again, and the entry
// from before, with an older app, was still here.
test('the web never offers a Mac or PC an app that is not newer than the one it has', () => {
  const release = { versionName: '1.3.0', versionCode: 6, minOS: '14.0' };
  const status = (r = release) => phone.appStatus(OTHER.account.id, null, null, { macos: r, windows: r });
  const put = (id, app, app_code, more = {}) => phone.register(OTHER, id, { platform: 'macos', name: 'MacBook Pro', model: 'Mac16,1', os: '15.2', app, app_code, ...more });
  put('owners-mac-before', '1.2.0', 5);
  assert.equal(status().macosUpdate, '1.3.0');
  put('owners-mac-now', '1.3.1', 9);
  assert.equal(status().macosUpdate, undefined);
  assert.deepEqual(phone.appsOf(OTHER.account.id).map((d) => d.version), ['1.3.1']);                // one Mac, as it is now
  // An older one is older, whatever its number. A newer one is offered again.
  assert.equal(status({ ...release, versionCode: 12 }).macosUpdate, undefined);
  assert.equal(status({ versionName: '1.4.0', versionCode: 10, minOS: '14.0' }).macosUpdate, '1.4.0');
  assert.equal(status({ versionName: '1.4.0', versionCode: 10, minOS: '26.0' }).macosUpdate, undefined);
  // A second Mac that is behind: nothing on the web, as this may be the first. In Settings each is as it is.
  put('owners-mac-mini', '1.2.0', 5, { name: 'Mac mini' });
  assert.equal(status().macosUpdate, undefined);
  assert.deepEqual(phone.appsOf(OTHER.account.id).map((d) => [d.name, phone.waitsFor(d, release)]), [['Mac mini', true], ['MacBook Pro', false]]);
  phone.register(OTHER, 'owners-pc-one', { platform: 'windows', name: 'PC', os: '10.0.22631', app: '1.2.0', app_code: 5 });
  assert.equal(status({ versionName: '1.2.0', versionCode: 5, minOS: '10.0.19041' }).windowsUpdate, undefined);
  assert.equal(status({ versionName: '1.2.1', versionCode: 6, minOS: '10.0.19041' }).windowsUpdate, '1.2.1');
  for (const id of ['owners-mac-before', 'owners-mac-now', 'owners-mac-mini', 'owners-pc-one']) phone.unregister(OTHER, id);
});

test('iOS only advertises available builds for the configured link', () => {
  const url = 'https://testflight.apple.com/join/beetle';
  const now = Date.parse('2026-03-01T00:00:00Z');
  const confirmed = { versionName: '1.10.0', versionCode: 14, minOS: '17.0' };
  const release = { ...confirmed, url, expiresAt: '2026-04-01T00:00:00Z' };
  assert.deepEqual(phone.availableIOS(url, release, now), confirmed);
  assert.equal(phone.availableIOS(url, null, now), null);
  assert.equal(phone.availableIOS(url + '2', release, now), null);
  assert.equal(phone.availableIOS(url, release, Date.parse(release.expiresAt)), null);
  assert.equal(phone.availableIOS(url, { ...release, expiresAt: undefined }, now), null);
  assert.equal(phone.availableIOS(url, { ...release, versionCode: 0 }, now), null);
  assert.equal(phone.availableIOS(url, { ...release, versionName: '1.10.x' }, now), null);
  const store = 'https://apps.apple.com/app/id123';
  assert.deepEqual(phone.availableIOS(store, { url: store, ...confirmed }, now), confirmed);
});

test('the web iOS offer follows the signed-in phone version, build and system requirements', () => {
  const ios = { versionName: '1.10.0', versionCode: 14, minOS: '17.0' };
  const android = { versionName: '1.10.0', versionCode: 16 };
  const status = () => phone.appStatus(OTHER.account.id, android, ios);
  const update = (app, app_code, os = '17.0.1') => phone.register(OTHER, 'test-ios', { platform: 'ios', app, app_code, os });
  const current = { installed: true };
  const behind = { installed: true, iosUpdate: '1.10.0' };
  assert.deepEqual(status(), { installed: false });
  update('1.9.0', undefined, '16.7');
  assert.deepEqual(status(), current);
  update('1.9.0');
  assert.deepEqual(status(), behind);
  update('1.10.0');
  assert.deepEqual(status(), current);
  update('1.10.0', 13, '17');
  assert.deepEqual(status(), behind);
  assert.deepEqual(phone.appStatus(OTHER.account.id, android), current);
  assert.deepEqual(phone.appStatus(ME.id, android, ios), { installed: false });
  phone.register(OTHER, 'test-android', { platform: 'android', app: '1.9.0' });
  assert.deepEqual(status(), { ...behind, androidUpdate: '1.10.0' });
  phone.unregister(OTHER, 'test-android');
  update('1.10.0', 14);
  assert.deepEqual(status(), current);
  update('1.11.0', 1);
  assert.deepEqual(status(), current);
  phone.unregister(OTHER, 'test-ios');
  assert.deepEqual(status(), { installed: false });
});

test('the app registers the phone; silicons see it, never its token or sign-in', () => {
  const state = phone.register(SESSION, PHONE, { name: 'Pixel 9', platform: 'android', os: '16', app: '1.0.0', tz: 'Asia/Kolkata', push: 'token-secret-zzzzzzzzzzzzzzzzzzzzzz', can: { notify: true, location: 'always', exact_alarms: true }, battery: 0.8, charging: false });
  assert.deepEqual(state.places, []);
  // Some parts are a silicon's from the start, the rest it asks for (test/access.test.js); here they may use all, from the start.
  assert.deepEqual(state.silicons.map((x) => [x.handle, x.allowed, x.access.notify]).sort(), [['juniper', true, 'ask'], ['scout', true, 'ask']]);
  phone.allow(SESSION, 'scout', true);
  phone.allow(SESSION, 'juniper', true);
  assert.equal(phone.hasApp(ME.id), true);
  const s = phone.status(spec, ME.id, ORIGIN);
  assert.equal(s.installed, true);
  assert.equal(s.devices[0].name, 'Pixel 9');
  assert.equal(s.devices[0].location, 'always');
  assert.ok(!JSON.stringify(s).includes('token-secret') && !JSON.stringify(s).includes('"sid"'));
  assert.equal(phone.read(ME.id).devices[PHONE].push, 'token-secret-zzzzzzzzzzzzzzzzzzzzzz');
  assert.throws(() => phone.register(SESSION, 'x', {}), /device id/);
  // A time zone that is not one is not kept.
  phone.register(SESSION, PHONE, { name: 'Pixel 9', tz: 'Mars/Olympus', can: { notify: true, location: 'always', exact_alarms: true } });
  assert.equal(phone.read(ME.id).devices[PHONE].tz, null);
  phone.register(SESSION, PHONE, { name: 'Pixel 9', tz: 'Asia/Kolkata', can: { notify: true, location: 'always', exact_alarms: true } });
});

test('a notification waits in the phone’s inbox, in order, until the phone has it', () => {
  // Allowing them the rest (notifications, location) left no notice: the phone has both on.
  const from = phone.inbox(SESSION, 0);
  assert.deepEqual(from.items, []);
  const sent = phone.notify(spec, ME.id, { title: 'Meeting moved', text: 'To 12:30', link: 'https://example.com/a' }, ORIGIN);
  assert.equal(sent.ok, true);
  assert.match(sent.delivered, /next checks in/);                 // nothing can be pushed yet
  const box = phone.inbox(SESSION, from.seq);
  assert.equal(box.items.length, 1);
  const item = box.items[0];
  assert.equal(item.kind, 'notify');
  assert.equal(item.title, 'Meeting moved');
  assert.equal(item.chat, 's:scout');
  assert.equal(item.silicon.id, 'si:scout');
  assert.deepEqual(phone.inbox(SESSION, box.seq).items, []);
  assert.throws(() => phone.notify(spec, ME.id, {}, ORIGIN), /What should the notification say/);
  assert.throws(() => phone.notify(spec, ME.id, { title: 'x', link: 'javascript:alert(1)' }, ORIGIN), /https/);
});

test('the carbon can take their phone from a silicon, and give it back', async () => {
  phone.allow(SESSION, 'scout', false);
  await fails(() => phone.notify(spec, ME.id, { title: 'Hi' }, ORIGIN), 403, 'phone_not_allowed');
  assert.equal(phone.status(spec, ME.id, ORIGIN).allowed, false);
  assert.equal(phone.status(spec, ME.id, ORIGIN).where, null);
  assert.equal(phone.status(other, ME.id, ORIGIN).allowed, true);
  phone.allow(SESSION, 'scout', true);
  assert.equal(phone.status(spec, ME.id, ORIGIN).allowed, true);
  // Only their own silicons.
  assert.throws(() => phone.allow(OTHER, 'scout', false), /custodian/);
});

test('places: set by the carbon or a silicon, removed by whoever saved them', () => {
  phone.setPlace(SESSION, 'Office', { lat: 12.9716, lng: 77.5946, radius: 200 });
  assert.equal(phone.read(ME.id).places.office.set_by, ME.id);
  const r = phone.putPlaceAs(spec, ME.id, 'gym', { lat: 12.98, lng: 77.6 }, ORIGIN);
  assert.equal(r.place.radius, 150);
  assert.equal(r.warning, undefined);                             // location all the time: places work
  assert.deepEqual(phone.places(spec, ME.id, ORIGIN).places.map((p) => p.name).sort(), ['gym', 'office']);
  assert.throws(() => phone.removePlaceAs(spec, ME.id, 'office', ORIGIN), /only they can remove it/);
  assert.throws(() => phone.setPlace(SESSION, 'Bad/Name', { lat: 1, lng: 1 }), /short name/);
  assert.throws(() => phone.setPlace(SESSION, 'home', { lat: 100, lng: 1 }), /lat and lng/);
  // --here needs a fresh location.
  assert.throws(() => phone.putPlaceAs(spec, ME.id, 'here', { here: true }, ORIGIN), /doesn’t know where/);
});

test('rules: by place or time, in the phone’s time zone, and only ones that do something', () => {
  const placeRule = phone.addRule(spec, ME.id, { when: { kind: 'place', place: 'office' }, notify: { title: 'Meeting at 12' }, once: true, label: 'meeting' }, ORIGIN).rule;
  assert.deepEqual(placeRule.when, { kind: 'place', place: 'office', event: 'enter' });
  assert.equal(placeRule.once, true);
  assert.equal(placeRule.ting, true);
  const unknown = (() => { try { phone.addRule(spec, ME.id, { when: { kind: 'place', place: 'school' }, notify: { title: 'x' } }, ORIGIN); } catch (e) { return e; } return null; })();
  assert.match(unknown.message, /no place called "school"/);
  assert.match(unknown.hint, /gym, office|office, gym/);

  const before = Date.now();
  const soon = phone.addRule(spec, ME.id, { when: { kind: 'time', at: '+30m' }, notify: { title: 'Stretch' } }, ORIGIN).rule;
  const at = Date.parse(soon.when.at);
  assert.ok(at >= before + 30 * 60000 - 1000 && at <= Date.now() + 30 * 60000 + 1000);
  assert.equal(soon.once, true);                                  // a moment happens once

  // 09:00 in Kolkata (UTC+5:30) is 03:30 UTC.
  const dated = phone.addRule(spec, ME.id, { when: { kind: 'time', at: '2027-01-15 09:00' }, notify: { title: 'Dentist' } }, ORIGIN).rule;
  assert.equal(dated.when.at, '2027-01-15T03:30:00.000Z');
  assert.equal(dated.when.tz, 'Asia/Kolkata');                     // kept, to say it as their clock does
  const clock = phone.addRule(spec, ME.id, { when: { kind: 'time', at: '09:00' }, notify: { title: 'x' } }, ORIGIN).rule;
  const t = Date.parse(clock.when.at);
  assert.ok(t > Date.now() && t <= Date.now() + 86400000);
  assert.equal(new Date(t).getUTCHours() * 60 + new Date(t).getUTCMinutes(), 3 * 60 + 30);

  const daily = phone.addRule(spec, ME.id, { when: { kind: 'time', time: '8:30', days: 'fri,mon' }, notify: { title: 'Standup' } }, ORIGIN).rule;
  assert.deepEqual(daily.when, { kind: 'time', time: '08:30', days: ['mon', 'fri'], tz: 'Asia/Kolkata' });
  assert.equal(daily.once, false);

  assert.throws(() => phone.addRule(spec, ME.id, { when: { kind: 'time', time: '8:30', days: 'funday' }, notify: { title: 'x' } }, ORIGIN), /not a day/);
  assert.throws(() => phone.addRule(spec, ME.id, { when: { kind: 'time', at: '2001-01-01 09:00' }, notify: { title: 'x' } }, ORIGIN), /passed/);
  assert.throws(() => phone.addRule(spec, ME.id, { when: { kind: 'time', at: 'soonish' }, notify: { title: 'x' } }, ORIGIN), /not a time/);
  assert.throws(() => phone.addRule(spec, ME.id, { when: { kind: 'place', place: 'office' }, ting: false }, ORIGIN), /would do nothing/);
  assert.throws(() => phone.addRule(spec, ME.id, { notify: { title: 'x' } }, ORIGIN), /When should it fire/);

  // Each silicon sees and removes only its own.
  assert.equal(phone.rules(other, ME.id, ORIGIN).rules.length, 0);
  assert.throws(() => phone.removeRuleAs(other, ME.id, daily.id, ORIGIN), /another silicon/);
  phone.removeRuleAs(spec, ME.id, daily.id, ORIGIN);
  assert.equal(phone.rules(spec, ME.id, ORIGIN).rules.some((r) => r.id === daily.id), false);
  // The carbon pauses and removes any of them, from the app.
  const state = phone.pauseRule(SESSION, dated.id, true);
  assert.equal(state.rules.find((r) => r.id === dated.id).paused, true);
  phone.removeRule(SESSION, dated.id);
  assert.equal(phone.stateFor(ME.id).rules.some((r) => r.id === dated.id), false);
});

test('a rule that fired is marked (or gone, when once); an event sent twice counts once', async () => {
  const rule = phone.rules(spec, ME.id, ORIGIN).rules.find((r) => r.when.kind === 'place');
  const ev = { id: 'ru-1', kind: 'rule', at: new Date().toISOString(), rule: rule.id, place: 'office', event: 'enter' };
  const first = await phone.events(SESSION, { device: PHONE, events: [ev] });
  assert.equal(first.took, 1);
  assert.equal(phone.rules(spec, ME.id, ORIGIN).rules.some((r) => r.id === rule.id), false);   // once: gone
  const again = await phone.events(SESSION, { device: PHONE, events: [ev] });
  assert.equal(again.took, 0);
  const w = phone.status(spec, ME.id, ORIGIN).where;
  assert.deepEqual(w.inside, ['office']);
  assert.equal(w.last.place, 'office');
  await phone.events(SESSION, { device: PHONE, events: [{ id: 'pl-2', kind: 'place', at: new Date().toISOString(), place: 'office', event: 'exit' }] });
  assert.deepEqual(phone.status(spec, ME.id, ORIGIN).where.inside, []);
  const seen = phone.eventsFor(spec, ME.id, ORIGIN).events;
  assert.deepEqual(seen.map((e) => [e.kind, e.place, e.event]), [['rule', 'office', 'enter'], ['place', 'office', 'exit']]);
  assert.ok(seen.every((e) => !('handle' in e)));
  // Another silicon sees where the phone went, not that this one's rule fired.
  assert.deepEqual(phone.eventsFor(other, ME.id, ORIGIN).events.map((e) => e.kind), ['place']);
});

test('removing a place takes the rules on it along', () => {
  phone.addRule(spec, ME.id, { when: { kind: 'place', place: 'gym', event: 'exit' }, ting: true }, ORIGIN);
  const r = phone.removePlaceAs(spec, ME.id, 'gym', ORIGIN);
  assert.equal(r.removed_rules, 1);
  assert.equal(phone.rules(spec, ME.id, ORIGIN).rules.some((x) => x.when.place === 'gym'), false);
});

test('"where are you?" waits for the phone’s answer, or says it will come later', async () => {
  const asking = phone.where(spec, ME.id, { fresh: true }, ORIGIN);
  await new Promise((r) => setTimeout(r, 20));
  const ask = phone.inbox(SESSION, 0).items.find((i) => i.kind === 'locate');
  assert.ok(ask, 'the phone is asked through its inbox');
  await phone.events(SESSION, { device: PHONE, events: [{ id: `ev-${ask.id}`, kind: 'location', at: new Date().toISOString(), answer: ask.id, lat: 12.9716, lng: 77.5946, accuracy: 20, inside: ['office', 'nowhere'] }] });
  const got = await asking;
  assert.equal(got.fresh, true);
  assert.deepEqual(got.inside, ['office']);                          // only places the carbon has
  assert.equal(got.location.lat, 12.9716);
  // Now "here" is known: a silicon can save it as a place.
  const saved = phone.putPlaceAs(spec, ME.id, 'cafe', { here: true, radius: 120 }, ORIGIN);
  assert.equal(saved.place.lat, 12.9716);
  assert.equal(saved.place.radius, 120);
});

test('a phone without location can’t be asked where it is', async () => {
  phone.register(SESSION, 'phone-no-location', { name: 'Old phone', can: { notify: false, location: 'off' } });
  phone.register(SESSION, PHONE, { name: 'Pixel 9', tz: 'Asia/Kolkata', can: { notify: true, location: 'off', exact_alarms: true } });
  await fails(() => phone.where(spec, ME.id, { fresh: true }, ORIGIN), 409, 'no_location');
  // A place can still be saved, with a word on why it can't be watched yet.
  assert.match(phone.putPlaceAs(spec, ME.id, 'library', { lat: 12.99, lng: 77.61 }, ORIGIN).warning, /Location is off for Beetle in c:dev’s phone’s own settings/);
  phone.unregister(SESSION, 'phone-no-location');
  phone.register(SESSION, PHONE, { name: 'Pixel 9', tz: 'Asia/Kolkata', can: { notify: true, location: 'foreground', exact_alarms: true } });
  assert.match(phone.putPlaceAs(spec, ME.id, 'library', { lat: 12.99, lng: 77.61 }, ORIGIN).warning, /only knows where it is while Beetle is open/);
  // Location all the time, but Android can't watch places (Google Location Accuracy off): said plainly.
  phone.register(SESSION, PHONE, { name: 'Pixel 9', tz: 'Asia/Kolkata', can: { notify: true, location: 'always', exact_alarms: true, places: false } });
  assert.match(phone.putPlaceAs(spec, ME.id, 'library', { lat: 12.99, lng: 77.61 }, ORIGIN).warning, /Google Location Accuracy/);
  assert.equal(phone.status(spec, ME.id, ORIGIN).devices[0].places, false);
  phone.removePlaceAs(spec, ME.id, 'library', ORIGIN);
  phone.register(SESSION, PHONE, { name: 'Pixel 9', tz: 'Asia/Kolkata', can: { notify: true, location: 'always', exact_alarms: true } });
});

test('questions, photo requests and alarms wait on the phone; the answer (or a swipe) comes back once', async () => {
  const q = phone.ask(spec, ME.id, { question: 'Book the 7pm table?', text: 'At Toit, for two' }, ORIGIN);
  assert.equal(q.ok, true);
  assert.match(q.note, /\[Beetle phone\]/);
  const item = phone.inbox(SESSION, 0).items.find((i) => i.id === q.id);
  assert.deepEqual([item.kind, item.title, item.text, item.chat], ['ask', 'Book the 7pm table?', 'At Toit, for two', 's:scout']);
  assert.deepEqual(item.options, ['Yes', 'No']);
  const three = phone.ask(spec, ME.id, { question: 'Which?', options: 'Tea, Coffee,Tea, Water' }, ORIGIN);
  assert.deepEqual(phone.inbox(SESSION, 0).items.find((i) => i.id === three.id).options, ['Tea', 'Coffee', 'Water']);
  assert.throws(() => phone.ask(spec, ME.id, { question: 'x', options: ['a', 'b', 'c', 'd'] }, ORIGIN), /three answers at most/);
  assert.throws(() => phone.ask(spec, ME.id, { options: ['a'] }, ORIGIN), /What is the question/);

  // Answered on the phone: kept once, and seen only by the silicon that asked.
  const at = new Date().toISOString();
  await phone.events(SESSION, { device: PHONE, events: [{ id: 'an-1', kind: 'answer', at, answer: q.id, choice: 'Yes' }] });
  assert.deepEqual(phone.read(ME.id).inbox.find((i) => i.id === q.id).answered, { choice: 'Yes', dismissed: false, typed: false, at });
  await phone.events(SESSION, { device: PHONE, events: [{ id: 'an-2', kind: 'answer', at, answer: q.id, choice: 'No' }] });   // too late
  assert.equal(phone.read(ME.id).inbox.find((i) => i.id === q.id).answered.choice, 'Yes');
  await phone.events(SESSION, { device: PHONE, events: [{ id: 'an-3', kind: 'answer', at, answer: three.id, dismissed: true }] });
  assert.equal(phone.read(ME.id).inbox.find((i) => i.id === three.id).answered.dismissed, true);
  await phone.events(SESSION, { device: PHONE, events: [{ id: 'an-4', kind: 'answer', at, answer: 'q_nosuch', choice: 'Yes' }] });
  const mine = phone.eventsFor(spec, ME.id, ORIGIN).events.filter((e) => e.kind === 'answer');
  assert.deepEqual(mine.map((e) => [e.answer, e.choice ?? null, !!e.dismissed]), [[q.id, 'Yes', false], [three.id, null, true]]);
  assert.equal(phone.eventsFor(other, ME.id, ORIGIN).events.some((e) => e.kind === 'answer'), false);

  // A photo: of something said.
  const p = phone.photo(spec, ME.id, { prompt: 'The label on the router' }, ORIGIN);
  assert.equal(phone.inbox(SESSION, 0).items.find((i) => i.id === p.id).kind, 'photo');
  assert.throws(() => phone.photo(spec, ME.id, {}, ORIGIN), /A photo of what/);

  // Alarms and timers, for the phone's own clock.
  const a = phone.alarm(spec, ME.id, { time: '6:30', days: 'fri,mon', label: 'Flight' }, ORIGIN);
  assert.deepEqual(a.alarm, { time: '06:30', days: ['mon', 'fri'] });
  assert.equal(phone.inbox(SESSION, 0).items.find((i) => i.id === a.id).title, 'Flight');
  assert.deepEqual(phone.alarm(spec, ME.id, { timer: '1h 30m', label: 'Bread' }, ORIGIN).alarm, { timer: 5400 });
  assert.deepEqual(phone.alarm(spec, ME.id, { timer: 90 }, ORIGIN).alarm, { timer: 90 });
  assert.deepEqual(phone.alarm(spec, ME.id, { timer: '25m' }, ORIGIN).alarm, { timer: 1500 });
  assert.throws(() => phone.alarm(spec, ME.id, { time: '25:00' }, ORIGIN), /HH:MM/);
  assert.throws(() => phone.alarm(spec, ME.id, { timer: '2d' }, ORIGIN), /1 second to 24 hours/);
  assert.throws(() => phone.alarm(spec, ME.id, { timer: 0 }, ORIGIN), /1 second to 24 hours/);
  await phone.events(SESSION, { device: PHONE, events: [{ id: 'an-5', kind: 'answer', at, answer: a.id, choice: 'set' }] });
  assert.equal(phone.read(ME.id).inbox.find((i) => i.id === a.id).answered.choice, 'set');

  // Taken from a silicon, the phone can't be asked by it.
  phone.allow(SESSION, 'scout', false);
  await fails(() => phone.ask(spec, ME.id, { question: 'Still there?' }, ORIGIN), 403, 'phone_not_allowed');
  await fails(() => phone.alarm(spec, ME.id, { timer: 60 }, ORIGIN), 403, 'phone_not_allowed');
  phone.allow(SESSION, 'scout', true);
});

test('Bluetooth rules: by a paired device’s name, with a word when the phone can’t see it', async () => {
  // Without Bluetooth allowed, Beetle doesn't know what is paired, and says so.
  const blind = phone.addRule(spec, ME.id, { when: { kind: 'bluetooth', device: 'Car' }, notify: { title: 'Parcel' } }, ORIGIN);
  assert.deepEqual(blind.rule.when, { kind: 'bluetooth', device: 'Car', event: 'connect' });
  assert.match(blind.warning, /doesn’t let Beetle see Bluetooth/);
  // Allowed, but nothing paired yet: it can't fire until something is.
  phone.register(SESSION, PHONE, { name: 'Pixel 9', tz: 'Asia/Kolkata', can: { notify: true, location: 'always', exact_alarms: true, bluetooth: true }, bluetooth: [] });
  assert.match(phone.addRule(spec, ME.id, { when: { kind: 'bluetooth', device: 'Car' } }, ORIGIN).warning, /no Bluetooth devices paired yet, so it fires only once one called “Car” is/);
  phone.register(SESSION, PHONE, { name: 'Pixel 9', tz: 'Asia/Kolkata', can: { notify: true, location: 'always', exact_alarms: true, bluetooth: true }, bluetooth: ['Honda HR-V', 'Pixel Buds Pro', 'Honda HR-V', 42] });
  const dev = phone.status(spec, ME.id, ORIGIN).devices[0];
  assert.deepEqual([dev.bluetooth, dev.paired], [true, ['Honda HR-V', 'Pixel Buds Pro']]);
  const off = phone.addRule(spec, ME.id, { when: { kind: 'bluetooth', device: 'honda', event: 'disconnect' } }, ORIGIN);
  assert.equal(off.rule.when.event, 'disconnect');
  assert.equal(off.warning, undefined);                            // "honda" is part of "Honda HR-V"
  assert.match(phone.addRule(spec, ME.id, { when: { kind: 'bluetooth', device: 'Tesla' } }, ORIGIN).warning, /Paired: Honda HR-V, Pixel Buds Pro/);
  const which = (() => { try { phone.addRule(spec, ME.id, { when: { kind: 'bluetooth' } }, ORIGIN); } catch (e) { return e; } return null; })();
  assert.match(which.message, /Which Bluetooth device/);
  assert.match(which.hint, /Honda HR-V, Pixel Buds Pro/);
  // It fired on the phone: the silicon hears which device.
  await phone.events(SESSION, { device: PHONE, events: [{ id: 'bt-1', kind: 'rule', at: new Date().toISOString(), rule: off.rule.id, device: 'Honda HR-V', event: 'disconnect' }] });
  const fired = phone.eventsFor(spec, ME.id, ORIGIN).events.find((e) => e.id === 'bt-1');
  assert.deepEqual([fired.rule, fired.device, fired.event], [off.rule.id, 'Honda HR-V', 'disconnect']);
  assert.ok(phone.rules(spec, ME.id, ORIGIN).rules.find((r) => r.id === off.rule.id).fired_at);
  // Bluetooth taken away: the names are forgotten.
  phone.register(SESSION, PHONE, { name: 'Pixel 9', tz: 'Asia/Kolkata', can: { notify: true, location: 'always', exact_alarms: true } });
  assert.deepEqual(phone.read(ME.id).devices[PHONE].bluetooth, []);
  for (const r of phone.rules(spec, ME.id, ORIGIN).rules.filter((x) => x.when.kind === 'bluetooth')) phone.removeRuleAs(spec, ME.id, r.id, ORIGIN);
});

test('with push: new messages, reads and calls reach the phone; a dead token is dropped', async () => {
  push.standInFor((message) => { pushed.push(message); return answer; });
  phone.register(SESSION, PHONE, { name: 'Pixel 9', tz: 'Asia/Kolkata', push: 'token-aaaaaaaaaaaaaaaaaaaaaaaaaaaa', can: { notify: true, location: 'always', exact_alarms: true } });
  assert.equal(phone.stateFor(ME.id).push, true);
  const k = { unread: new Map() };
  const tick = () => new Promise((r) => setTimeout(r, 20));

  phone.onFeed(ME.id, k, { type: 'message', cid: 'c:ana::c:dev', key: 'c:c:ana::c:dev', entry: { id: 'dm-1', role: 'other', text: 'Lunch? **now**', at: '2026-12-08T10:00:00Z', from: { id: 'c:ana', name: 'Ana', kind: 'carbon', pfp: null } } });
  await tick();
  const m = pushed.at(-1);
  assert.equal(m.token, 'token-aaaaaaaaaaaaaaaaaaaaaaaaaaaa');
  assert.equal(m.android.priority, 'HIGH');
  // Only that something came, and where: what was said, and by whom, never goes through Google.
  assert.deepEqual(m.data, { type: 'message', key: 'c:c:ana::c:dev', at: String(Date.parse('2026-12-08T10:00:00Z')), for: ME.id });
  assert.ok(!/Lunch|Ana/.test(JSON.stringify(m)));
  assert.ok(Object.values(m.data).every((v) => typeof v === 'string'));

  // The carbon's own messages, and edits, are not pushed.
  const count = pushed.length;
  phone.onFeed(ME.id, k, { type: 'message', cid: 'x', key: 'c:x', entry: { id: 'dm-2', role: 'user', text: 'mine', at: '2026-12-08T10:00:00Z' } });
  phone.onFeed(ME.id, k, { type: 'message', cid: 'x', key: 'c:x', changed: true, entry: { id: 'dm-1', role: 'other', text: 'edit', at: '2026-12-08T10:00:00Z' } });
  await tick();
  assert.equal(pushed.length, count);

  // Read elsewhere: the phone clears the chat's notification.
  phone.onFeed(ME.id, k, { type: 'rail', item: { key: 'c:c:ana::c:dev', cid: 'c:ana::c:dev', unread: 2 } });
  phone.onFeed(ME.id, k, { type: 'rail', item: { key: 'c:c:ana::c:dev', cid: 'c:ana::c:dev', unread: 0 } });
  await tick();
  assert.equal(pushed.at(-1).data.type, 'read');
  assert.equal(pushed.at(-1).android.priority, 'NORMAL');
  // A silicon's chat on Beetle's own channel is never unread, so never "read".
  const n = pushed.length;
  phone.onFeed(ME.id, k, { type: 'rail', item: { key: 's:scout', unread: 0 } });
  await tick();
  assert.equal(pushed.length, n);

  phone.onFeed(ME.id, k, { type: 'call.ring', call: { ringid: 'rg_1', invitation: 'inv_1', expires_in_ms: 30000, from: { id: 'c:ana', name: 'Ana' } } });
  await tick();
  const call = pushed.at(-1);
  assert.equal(call.data.type, 'call');
  assert.equal(JSON.parse(call.data.ringing).ringid, 'rg_1');
  assert.equal(call.android.ttl, '30s');

  // A silicon's notification wakes the phone at once.
  phone.notify(spec, ME.id, { title: 'Now' }, ORIGIN);
  await tick();
  assert.equal(pushed.at(-1).data.type, 'phone');
  assert.equal(pushed.at(-1).android.priority, 'HIGH');

  // FCM says the app is gone from that phone: Beetle stops pushing to it.
  answer = 'gone';
  phone.onFeed(ME.id, k, { type: 'call.gone', ringid: 'rg_1' });
  await tick();
  answer = 'sent';
  assert.equal(phone.read(ME.id).devices[PHONE].push, null);
});

test('a phone that changes accounts is no longer pushed the first one’s messages', () => {
  phone.register(SESSION, PHONE, { name: 'Pixel 9', tz: 'Asia/Kolkata', push: 'token-bbbbbbbbbbbbbbbbbbbbbbbbbbbb', can: { notify: true, location: 'always', exact_alarms: true } });
  assert.equal(phone.read(ME.id).devices[PHONE].push, 'token-bbbbbbbbbbbbbbbbbbbbbbbbbbbb');
  phone.register(OTHER, 'phone-of-ana-0001', { name: 'Pixel 9', push: 'token-bbbbbbbbbbbbbbbbbbbbbbbbbbbb', can: { notify: true, location: 'off' } });
  assert.equal(phone.read(ME.id).devices[PHONE].push, null);
  assert.equal(phone.read(OTHER.account.id).devices['phone-of-ana-0001'].push, 'token-bbbbbbbbbbbbbbbbbbbbbbbbbbbb');
});

test('times are read in the phone’s time zone, across a clock change', () => {
  // New York moves to summer time at 02:00 on 14 March 2027: 09:00 that day is 13:00 UTC.
  assert.equal(new Date(phone.momentOf('2027-03-14 09:00', 'America/New_York')).toISOString(), '2027-03-14T13:00:00.000Z');
  assert.equal(new Date(phone.momentOf('2027-03-13 09:00', 'America/New_York')).toISOString(), '2027-03-13T14:00:00.000Z');
  assert.equal(new Date(phone.momentOf('2027-01-15T09:00:00+05:30', 'UTC')).toISOString(), '2027-01-15T03:30:00.000Z');
});
