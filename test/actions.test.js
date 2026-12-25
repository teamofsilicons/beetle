// What a silicon does with a phone's calendar, contacts, clipboard, torch… (server/actions.js): asked,
// done by the phone, answered; and every way it is refused.
// Run from the project folder: node --test test/
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ME = { id: 'c:dev', uuid: '00000000-0000-4000-8000-000000000000', display_name: 'Dev Carbon' };
const ANA = { id: 'c:ana', uuid: '00000000-0000-4000-8000-0000000000a2', display_name: 'Ana' };
const PHONE_S = { sid: 'dev', mode: 'dev', account: ME, tokens: {} };
const PAD_S = { sid: 'pad', mode: 'dev', account: ME, tokens: {} };
const ANA_S = { sid: 'ana', mode: 'dev', account: ANA, tokens: {} };
const ORIGIN = 'http://beetle.test';
const PHONE = 'phone-0000-1111-2222';
const PAD = 'pad-0000-1111-2222-33';
const ANAS = 'phone-9999-1111-2222';
const CAN = { notify: true, location: 'always', calendar: true, contacts: true, health: true, photos: true, clipboard: true, device: false, media: false };

let phone;
let actions;
let records;
let data = '';
let spec;
let other;

before(async () => {
  data = fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-actions-test-'));
  Object.assign(process.env, { BEETLE_DATA: data, BEETLE_DEV: '1' });
  records = await import('../server/records.js');
  phone = await import('../server/phone.js');
  actions = await import('../server/actions.js');
  spec = { handle: 'scout', id: 'si:scout', uuid: '00000000-0000-4000-8000-00000000005c', displayName: 'Scout', owner: ME.id, stage: 'deployed' };
  other = { handle: 'juniper', id: 'si:juniper', uuid: '00000000-0000-4000-8000-0000000000ff', displayName: 'Juniper', owner: ME.id, stage: 'deployed' };
  records.saveSpec(spec, { create: true });
  records.saveSpec(other, { create: true });
  phone.register(PHONE_S, PHONE, { name: 'iPhone 17', model: 'iPhone 17', platform: 'ios', os: '27', app: '1.0', tz: 'Asia/Kolkata', can: CAN });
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
const set = (s, handle, target, caps) => phone.setAccess(s, handle, { target, ...Object.fromEntries(Object.entries(caps).map(([c, on]) => [c, on ? 'yes' : 'no'])) });
const inbox = (s = PHONE_S, device = PHONE) => phone.inbox(s, 0, device).items.filter((i) => i.kind === 'action');
const act = (body, by = spec, carbon = ME.id) => actions.act(by, carbon, { wait: 0, ...body }, ORIGIN);

test('nothing until it is allowed, and it says how to ask', async () => {
  const e = await fails(() => act({ part: 'calendar', action: 'list' }), 403, 'phone_not_allowed');
  assert.match(e.hint, /phone request calendar/);
  assert.equal(inbox().length, 0);
});

test('asked, answered, and what came of it', async () => {
  set(PHONE_S, 'scout', undefined, { calendar: true });
  const asked = actions.act(spec, ME.id, { part: 'calendar', action: 'list', args: { days: 2 }, wait: 5 }, ORIGIN);
  const [item] = inbox();
  assert.equal(item.part, 'calendar');
  assert.equal(item.action, 'list');
  assert.deepEqual(item.args, { days: 2 });
  assert.equal(item.silicon.id, 'si:scout');
  const events = [{ id: 'e1', title: 'Dentist', start: '2026-12-26T10:00:00+05:30' }];
  assert.deepEqual(actions.answer(PHONE_S, PHONE, item.id, { state: 'done', result: { events } }), { state: 'done' });
  const out = await asked;
  assert.equal(out.state, 'done');
  assert.deepEqual(out.result, { events });
  assert.equal(inbox().length, 0, 'done, so it is off the phone’s list');
  assert.deepEqual((await actions.look(spec, ME.id, item.id, {})).result, { events });
  assert.ok(phone.eventsFor(spec, ME.id, ORIGIN).events.some((e) => e.kind === 'action' && e.part === 'calendar'));
  assert.ok(!phone.eventsFor(other, ME.id, ORIGIN).events.some((e) => e.kind === 'action'), 'only its own silicon hears of it');
});

test('a replayed answer changes nothing', async () => {
  const p = act({ part: 'calendar', action: 'add', args: { title: 'Lunch' }, wait: 5 });
  const [item] = inbox();
  actions.answer(PHONE_S, PHONE, item.id, { state: 'done', result: { id: 'e2' } });
  assert.deepEqual((await p).result, { id: 'e2' });
  assert.deepEqual(actions.answer(PHONE_S, PHONE, item.id, { state: 'done', result: { id: 'evil' } }), { state: 'done' });
  assert.deepEqual(actions.answer(PHONE_S, PHONE, item.id, { state: 'failed', error: 'no' }), { state: 'done' });
  assert.deepEqual((await actions.look(spec, ME.id, item.id, {})).result, { id: 'e2' });
});

test('another device, another carbon and another silicon get nothing', async () => {
  phone.register(PAD_S, PAD, { name: 'iPad', model: 'iPad', platform: 'ios', os: '27', app: '1.0', can: { notify: true } });
  phone.register(ANA_S, ANAS, { name: 'Ana’s phone', model: 'Pixel 9', platform: 'android', os: '16', app: '1.0', can: CAN });
  const target = phone.status(spec, ME.id, ORIGIN).devices.find((d) => d.name === 'iPhone 17').id;
  const made = await act({ part: 'calendar', action: 'list' }, { ...spec, target });
  assert.equal(made.state, 'sent');
  assert.equal(inbox(PAD_S, PAD).length, 0, 'not in the iPad’s list');
  await fails(() => actions.answer(PAD_S, PAD, made.id, { state: 'done', result: 1 }), 404);
  await fails(() => actions.answer(PAD_S, PHONE, made.id, { state: 'done', result: 1 }), 404);
  await fails(() => actions.answer(ANA_S, ANAS, made.id, { state: 'done', result: 1 }), 404);
  await fails(() => actions.answer(ANA_S, PHONE, made.id, { state: 'done', result: 1 }), 404);
  await fails(() => actions.look(other, ME.id, made.id, {}), 404);
  await fails(() => actions.look(spec, ANA.id, made.id, {}), 404);
  await fails(() => actions.look({ ...spec, uuid: '00000000-0000-4000-8000-00000000dead' }, ME.id, made.id, {}), 404);
  await fails(() => act({ part: 'calendar', action: 'list' }, { ...other, target }), 403);
  assert.equal((await actions.look(spec, ME.id, made.id, {})).state, 'sent', 'still waiting for the right phone');
  actions.answer(PHONE_S, PHONE, made.id, { state: 'done', result: [] });
});

test('another carbon’s phone: only once they said yes, and only what they said yes to', async () => {
  const at = phone.select(spec, ANA.id, undefined);
  const mine = { ...spec, target: at.target };
  const e = await fails(() => act({ part: 'contacts', action: 'search', args: { query: 'Bo' } }, mine, ANA.id), 403);
  assert.match(e.hint || e.message, /request/);
  set(ANA_S, 'scout', at.target, { contacts: true });
  const made = await act({ part: 'contacts', action: 'search', args: { query: 'Bo' } }, mine, ANA.id);
  assert.equal(inbox(ANA_S, ANAS).length, 1);
  await fails(() => act({ part: 'calendar', action: 'list' }, mine, ANA.id), 403);
  actions.answer(ANA_S, ANAS, made.id, { state: 'done', result: [{ name: 'Bo' }] });
  assert.deepEqual((await actions.look(mine, ANA.id, made.id, {})).result, [{ name: 'Bo' }]);
});

test('taken back in the middle: the phone never does it, and its answer is not passed on', async () => {
  const target = phone.status(spec, ME.id, ORIGIN).devices.find((d) => d.name === 'iPhone 17').id;
  const mine = { ...spec, target };
  set(PHONE_S, 'scout', target, { clipboard: true });
  const p = act({ part: 'clipboard', action: 'read', wait: 5 }, mine);
  const [item] = inbox();
  set(PHONE_S, 'scout', target, { clipboard: false });
  const out = await p;
  assert.equal(out.state, 'refused');
  assert.match(out.error, /took back/);
  assert.equal(inbox().length, 0);
  assert.deepEqual(actions.answer(PHONE_S, PHONE, item.id, { state: 'done', result: { text: 'secret' } }), { state: 'refused' });
  assert.equal((await actions.look(mine, ME.id, item.id, {})).result, undefined);

  // What was read while it was allowed is not read again after.
  set(PHONE_S, 'scout', target, { clipboard: true });
  const again = await act({ part: 'clipboard', action: 'read' }, mine);
  actions.answer(PHONE_S, PHONE, again.id, { state: 'done', result: { text: 'hello' } });
  set(PHONE_S, 'scout', target, { clipboard: false });
  await fails(() => actions.look(mine, ME.id, again.id, {}), 403);
});

test('waiting for their tap, then done; and what the phone refuses says why', async () => {
  const target = phone.status(spec, ME.id, ORIGIN).devices.find((d) => d.name === 'iPhone 17').id;
  const mine = { ...spec, target };
  set(PHONE_S, 'scout', target, { clipboard: true, photos: true });
  const made = await act({ part: 'clipboard', action: 'write', args: { text: 'WIFI-1234' } }, mine);
  assert.match(inbox()[0].text, /Tap to copy: WIFI-1234/);
  assert.deepEqual(actions.answer(PHONE_S, PHONE, made.id, { state: 'waiting' }), { state: 'waiting' });
  assert.match((await actions.look(mine, ME.id, made.id, {})).note, /waits for c:dev/);
  assert.equal(inbox().length, 1, 'still theirs to open');
  assert.deepEqual(actions.answer(PHONE_S, PHONE, made.id, { state: 'done', result: { copied: true } }), { state: 'done' });
  const pic = await act({ part: 'photos', action: 'pick' }, mine);
  actions.answer(PHONE_S, PHONE, pic.id, { state: 'refused', error: 'They did not pick one.' });
  const out = await actions.look(mine, ME.id, pic.id, {});
  assert.equal(out.state, 'refused');
  assert.equal(out.error, 'They did not pick one.');
});

test('what makes no sense is refused with what would', async () => {
  const target = phone.status(spec, ME.id, ORIGIN).devices.find((d) => d.name === 'iPhone 17').id;
  const mine = { ...spec, target };
  assert.match((await fails(() => act({ part: 'fridge', action: 'open' }, mine), 400)).hint, /calendar/);
  assert.match((await fails(() => act({ part: 'calendar', action: 'burn' }, mine), 400)).hint, /list, add/);
  assert.match((await fails(() => act({ part: 'health', action: 'read' }, mine), 400)).hint, /steps/);
  set(PHONE_S, 'scout', target, { media: true, health: true });
  await fails(() => act({ part: 'media', action: 'now' }, mine), 409, 'off_on_phone');
  await act({ part: 'health', action: 'steps', args: { days: 7 } }, mine);
  const item = inbox().at(-1);
  assert.equal(item.action, 'read');
  assert.deepEqual(item.args, { days: 7, what: 'steps' });
  await fails(() => act({ part: 'sensors', action: 'read' }, mine), 409, 'not_on_device');
});
