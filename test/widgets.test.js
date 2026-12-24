// A silicon's widget on its carbon's home screen: what a description may say (and what Beetle makes
// of it), and the widget's life through the phone tools: made and offered, changed, put on the home
// screen, tapped and ticked, and taken away.
//
// No network: pushes go to a stand-in for FCM, and no silicon is running, so the tings a tap would
// send are missed as they would be for a stopped silicon.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ME = { id: 'c:dev', uuid: '00000000-0000-4000-8000-000000000000', display_name: 'Dev Carbon' };
const SESSION = { sid: 'dev', mode: 'dev', account: ME, tokens: {} };
const ORIGIN = 'http://beetle.test';
const PHONE = 'phone-0000-1111-3333';
const DEVICE = { name: 'Pixel 9', platform: 'android', os: '16', app: '1.1.0', tz: 'Asia/Kolkata', push: 'token-widgets-zzzzzzzzzzzzzzzzzzzzzz', can: { notify: true, location: 'always', exact_alarms: true } };

let phone;
let push;
let records;
let widgets;
let data = '';
let spec;
let other;
let busy;
const pushed = [];

before(async () => {
  data = fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-widgets-test-'));
  Object.assign(process.env, { BEETLE_DATA: data, BEETLE_DEV: '1' });
  records = await import('../server/records.js');
  push = await import('../server/push.js');
  phone = await import('../server/phone.js');
  widgets = await import('../server/widgets.js');
  spec = { handle: 'scout', id: 'si:scout', uuid: '00000000-0000-4000-8000-00000000005c', displayName: 'Scout', owner: ME.id, stage: 'deployed' };
  other = { handle: 'juniper', id: 'si:juniper', uuid: '00000000-0000-4000-8000-0000000000ff', displayName: 'Juniper', owner: ME.id, stage: 'deployed' };
  busy = { handle: 'pebble', id: 'si:pebble', uuid: '00000000-0000-4000-8000-0000000000bb', displayName: 'Pebble', owner: ME.id, stage: 'deployed' };
  for (const s of [spec, other, busy]) records.saveSpec(s, { create: true });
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

test('a description: what it may say, and what Beetle keeps of it', () => {
  const d = widgets.describe({
    title: '  Bus 42  ', note: 'Park Rd stop', icon: 'Bus', tone: 'Orange', value: 7, label: 'min to the next bus',
    progress: '3/5', progress_label: '3 of 5 stops',
    rows: ['8:14 | then 8:29', { text: 'Milk', check: false }, { text: 'Milk', check: true, icon: 'drop' }],
    buttons: ['Leaving now', { id: 'late', label: 'Running late', icon: 'clock' }],
    link: 'https://example.com/bus', secret: 'not kept',
  });
  assert.equal(d.title, 'Bus 42');
  assert.equal(d.icon, 'bus');
  assert.equal(d.tone, 'orange');
  assert.equal(d.value, '7');
  assert.equal(d.progress, 0.6);
  assert.deepEqual(d.rows, [
    { id: '8-14', text: '8:14', detail: 'then 8:29' },
    { id: 'milk', text: 'Milk', check: false },
    { id: 'milk-2', text: 'Milk', icon: 'drop', check: true },
  ]);
  assert.deepEqual(d.buttons, [{ id: 'leaving-now', label: 'Leaving now' }, { id: 'late', label: 'Running late', icon: 'clock' }]);
  assert.equal(d.secret, undefined);
  assert.equal(d.countdown, undefined);
  // The least a widget is: a title (blue, no rows, no buttons).
  assert.deepEqual(widgets.describe({ title: 'Hi' }), { title: 'Hi', tone: 'blue', rows: [], buttons: [] });
  // Progress, said three ways; and what is none of them.
  assert.equal(widgets.describe({ title: 'x', progress: '62%' }).progress, 0.62);
  assert.equal(widgets.describe({ title: 'x', progress: 40 }).progress, 0.4);
  assert.equal(widgets.describe({ title: 'x', progress: 0.25 }).progress, 0.25);
  assert.throws(() => widgets.describe({ title: 'x', progress: 'most' }), /progress/);
  assert.throws(() => widgets.describe({ title: 'x', progress: 300 }), /progress/);
});

test('a description that can’t be drawn is refused, saying why', () => {
  assert.throws(() => widgets.describe({}), /needs a title/);
  assert.throws(() => widgets.describe('Bus'), /JSON/);
  assert.throws(() => widgets.describe({ title: 'x', tone: 'teal' }), (err) => /not one of the widget colours/.test(err.message) && /blue, violet, green/.test(err.hint));
  assert.throws(() => widgets.describe({ title: 'x', icon: 'coffe' }), (err) => {
    assert.match(err.message, /no icon called “coffe”/);
    assert.match(err.hint, /coffee/);                              // the near names, as a hint
    return true;
  });
  assert.throws(() => widgets.describe({ title: 'x', rows: [{ text: 'a', icon: 'nope-nope' }] }), /row 1/);
  assert.throws(() => widgets.describe({ title: 'x', rows: Array.from({ length: 9 }, (_, i) => `r${i}`) }), /8 rows at most/);
  assert.throws(() => widgets.describe({ title: 'x', rows: [{ text: 'a', check: 'yes' }] }), /true or false/);
  assert.throws(() => widgets.describe({ title: 'x', rows: [{ detail: 'no text' }] }), /no text/);
  assert.throws(() => widgets.describe({ title: 'x', rows: 'a,b' }), /list/);
  assert.throws(() => widgets.describe({ title: 'x', buttons: ['a', 'b', 'c', 'd'] }), /3 buttons at most/);
  assert.throws(() => widgets.describe({ title: 'x', buttons: ['Go', 'go'] }), /same label/);
  assert.throws(() => widgets.describe({ title: 'x', buttons: [{ id: 'Bad Id!', label: 'Go' }] }), /not an id/);
  assert.throws(() => widgets.describe({ title: 'x', link: 'http://example.com' }), /https/);
  assert.throws(() => widgets.describe({ title: 'x', value: '7', countdown: '+2h' }, { moment: phone.momentOf }), /value or a countdown/);
  assert.throws(() => widgets.describe({ title: 'x', countdown: 'soonish' }, { moment: phone.momentOf }), /not a time/);
  assert.throws(() => widgets.describe({ title: 'x', countdown: '2020-01-01T00:00:00Z' }, { moment: phone.momentOf }), /passed/);
  assert.throws(() => widgets.describe({ title: 'x', countdown: '+9000d' }, { moment: phone.momentOf }), /year/);
});

test('a countdown is read in the phone’s time zone', () => {
  const at = new Date(Date.now() + 3 * 86400000);
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);
  const d = widgets.describe({ title: 'Trip', countdown: `${day} 06:10` }, { tz: 'Asia/Kolkata', moment: phone.momentOf });
  // 06:10 in India is 00:40 UTC.
  assert.equal(d.countdown, `${day}T00:40:00.000Z`);
  const soon = widgets.describe({ title: 'Tea', countdown: '+25m' }, { moment: phone.momentOf });
  assert.ok(Math.abs(Date.parse(soon.countdown) - (Date.now() + 25 * 60000)) < 5000);
});

test('without the app there is no widget, and the silicon is told how they get it', async () => {
  const e = await fails(() => phone.putWidget(spec, ME.id, 'bus', { title: 'Bus 42' }, ORIGIN), 409, 'no_phone_app');
  assert.match(e.hint, /android\/Beetle\.apk/);
});

test('a new widget is offered on the phone; a change is not offered again, and replaces it all', () => {
  push.standInFor((message) => { pushed.push(message); return 'sent'; });
  phone.register(SESSION, PHONE, DEVICE);
  phone.allow(SESSION, 'scout', true);
  phone.allow(SESSION, 'juniper', true);
  const before = phone.inbox(SESSION, 0).seq;
  const made = phone.putWidget(spec, ME.id, 'Bus', { title: 'Bus 42', icon: 'bus', value: '7 min', label: 'next bus', rows: ['8:14 | then 8:29', '8:44'], buttons: ['Leaving now'] }, ORIGIN);
  assert.equal(made.new, true);
  assert.equal(made.offered, true);
  assert.equal(made.delivered, 'now');
  assert.equal(made.widget.id, 'bus');
  assert.equal(made.widget.placed, false);
  assert.match(made.note, /offers to put it on the home screen now/);
  // The offer waits in the phone's inbox, naming the widget; the phone is woken at once.
  const box = phone.inbox(SESSION, before);
  assert.equal(box.items.length, 1);
  assert.equal(box.items[0].kind, 'widget');
  assert.equal(box.items[0].widget, 'scout/bus');
  assert.equal(box.items[0].title, 'Bus 42');
  assert.equal(pushed.at(-1).data.type, 'phone');
  assert.equal(pushed.at(-1).android.priority, 'HIGH');
  // The app reads it with the phone's state: the silicon's face, and its chat.
  const w = phone.stateFor(ME.id).widgets.find((x) => x.key === 'scout/bus');
  assert.equal(w.silicon.name, 'Scout');
  assert.equal(w.chat, 's:scout');
  assert.equal(w.value, '7 min');
  assert.equal(w.rows.length, 2);
  assert.equal(w.placed_at, undefined);
  // Changed: everything it says now is what was sent (the rows and button went); not offered again;
  // the phone is woken without hurry.
  const changed = phone.putWidget(spec, ME.id, 'bus', { title: 'Bus 42', value: '5 min', label: 'next bus' }, ORIGIN);
  assert.equal(changed.new, false);
  assert.equal(changed.offered, false);
  assert.match(changed.note, /isn’t on their home screen yet/);
  assert.equal(phone.inbox(SESSION, box.seq).items.length, 0);
  assert.equal(pushed.at(-1).android.priority, 'NORMAL');
  const now = phone.widgetOf(spec, ME.id, 'bus', ORIGIN).widget;
  assert.equal(now.value, '5 min');
  assert.deepEqual(now.rows, []);
  assert.deepEqual(now.buttons, []);
  assert.equal(now.created_at, made.widget.created_at);
  // A quiet one is not offered.
  const quiet = phone.putWidget(spec, ME.id, 'trip', { title: 'Goa', countdown: '+3d', quiet: true }, ORIGIN);
  assert.equal(quiet.offered, false);
  assert.equal(phone.inbox(SESSION, box.seq).items.length, 0);
  assert.throws(() => phone.putWidget(spec, ME.id, 'Bus Stop!', { title: 'x' }, ORIGIN), /short id/);
});

test('each silicon keeps its own widgets: ten at most, and only its own to change', async () => {
  assert.deepEqual(phone.widgetsOf(other, ME.id, ORIGIN).widgets, []);
  await fails(() => phone.removeWidget(other, ME.id, 'bus', ORIGIN), 404);
  await fails(() => phone.widgetOf(other, ME.id, 'bus', ORIGIN), 404);
  for (let i = 0; i < 10; i += 1) phone.putWidget(other, ME.id, `w${i}`, { title: `W ${i}`, quiet: true }, ORIGIN);
  await fails(() => phone.putWidget(other, ME.id, 'w10', { title: 'One too many' }, ORIGIN), 400);
  phone.putWidget(other, ME.id, 'w3', { title: 'Changed, not added' }, ORIGIN);
  assert.equal(phone.widgetsOf(other, ME.id, ORIGIN).widgets.length, 10);
  for (let i = 0; i < 10; i += 1) phone.removeWidget(other, ME.id, `w${i}`, ORIGIN);
  // Scout's are where they were.
  assert.deepEqual(phone.widgetsOf(spec, ME.id, ORIGIN).widgets.map((w) => w.id).sort(), ['bus', 'trip']);
});

test('on the home screen: the phone says so, once is enough to be told', () => {
  const before = phone.read(ME.id).widgets['scout/bus'].placed_at;
  assert.equal(before, null);
  phone.register(SESSION, PHONE, { ...DEVICE, placed: ['scout/bus', 'nobody/nothing', 42] });
  const first = phone.read(ME.id).widgets['scout/bus'].placed_at;
  assert.ok(first);
  assert.deepEqual(phone.read(ME.id).devices[PHONE].placed, ['scout/bus', 'nobody/nothing']);
  assert.equal(phone.widgetOf(spec, ME.id, 'bus', ORIGIN).widget.placed, true);
  assert.deepEqual(phone.status(spec, ME.id, ORIGIN).widgets.find((w) => w.id === 'bus'), { id: 'bus', title: 'Bus 42', placed: true });
  // Taken off the home screen, then put back: not news a second time.
  phone.register(SESSION, PHONE, { ...DEVICE, placed: [] });
  assert.equal(phone.widgetOf(spec, ME.id, 'bus', ORIGIN).widget.placed, false);
  phone.register(SESSION, PHONE, { ...DEVICE, placed: ['scout/bus'] });
  assert.equal(phone.read(ME.id).widgets['scout/bus'].placed_at, first);
  const changed = phone.putWidget(spec, ME.id, 'bus', { title: 'Bus 42', value: '4 min', label: 'next bus', buttons: ['Leaving now'], rows: [{ text: 'Milk', check: false }, { text: 'Eggs', check: true }, { text: 'Just words' }] }, ORIGIN);
  assert.match(changed.note, /changes on their home screen now/);
});

test('a tap on a button, or a tick, is heard once; a tick stays as they left it', async () => {
  const at = new Date().toISOString();
  const n = pushed.length;
  await phone.events(SESSION, { device: PHONE, events: [
    { id: 'wi-1', kind: 'widget', at, widget: 'scout/bus', button: 'leaving-now' },
    { id: 'wi-1', kind: 'widget', at, widget: 'scout/bus', button: 'leaving-now' },        // sent twice
    { id: 'wi-2', kind: 'widget', at, widget: 'scout/bus', button: 'no-such-button' },
    { id: 'wi-3', kind: 'widget', at, widget: 'scout/bus', row: 'milk', checked: true },
    { id: 'wi-4', kind: 'widget', at, widget: 'scout/bus', row: 'just-words', checked: true }, // not a tick box
    { id: 'wi-5', kind: 'widget', at, widget: 'scout/none', button: 'x' },
  ] });
  const r = phone.read(ME.id);
  const seen = r.events.filter((e) => e.kind === 'widget');
  assert.deepEqual(seen.map((e) => [e.button || e.row, e.handle]), [['leaving-now', 'scout'], ['milk', 'scout']]);
  assert.equal(r.widgets['scout/bus'].rows.find((x) => x.id === 'milk').check, true);
  assert.equal(r.widgets['scout/bus'].rows.find((x) => x.id === 'just-words').check, undefined);
  assert.ok(pushed.length > n, 'the other phones redraw the tick');
  // The same tick again (from another phone) changes nothing.
  const updated = r.widgets['scout/bus'].updated_at;
  await phone.events(SESSION, { device: PHONE, events: [{ id: 'wi-6', kind: 'widget', at, widget: 'scout/bus', row: 'milk', checked: true }] });
  assert.equal(phone.read(ME.id).widgets['scout/bus'].updated_at, updated);
  // What the silicon reads: its tick, and the tap and the tick in its phone events.
  assert.equal(phone.widgetOf(spec, ME.id, 'bus', ORIGIN).widget.rows.find((x) => x.id === 'milk').check, true);
  assert.ok(phone.eventsFor(spec, ME.id, ORIGIN).events.some((e) => e.kind === 'widget' && e.widget === 'bus' && e.button === 'leaving-now' && !('handle' in e)));
  assert.ok(phone.eventsFor(spec, ME.id, ORIGIN).events.some((e) => e.kind === 'widget' && e.widget === 'bus' && e.row === 'milk' && e.checked === true));
  assert.ok(!phone.eventsFor(other, ME.id, ORIGIN).events.some((e) => e.kind === 'widget'));
});

test('a silicon the carbon took their phone from: its widgets go from the phone until it is given back', async () => {
  phone.allow(SESSION, 'scout', false);
  assert.ok(!phone.stateFor(ME.id).widgets.some((w) => w.handle === 'scout'));
  await fails(() => phone.putWidget(spec, ME.id, 'bus', { title: 'Bus 42' }, ORIGIN), 403, 'phone_not_allowed');
  // Its widget's taps are not heard meanwhile.
  await phone.events(SESSION, { device: PHONE, events: [{ id: 'wi-7', kind: 'widget', at: new Date().toISOString(), widget: 'scout/bus', button: 'leaving-now' }] });
  assert.ok(!phone.read(ME.id).events.some((e) => e.id === 'wi-7'));
  phone.allow(SESSION, 'scout', true);
  assert.ok(phone.stateFor(ME.id).widgets.some((w) => w.key === 'scout/bus'));
});

test('taken away: gone from the phone', async () => {
  phone.removeWidget(spec, ME.id, 'trip', ORIGIN);
  assert.ok(!phone.stateFor(ME.id).widgets.some((w) => w.key === 'scout/trip'));
  await fails(() => phone.removeWidget(spec, ME.id, 'trip', ORIGIN), 404);
});

test('a widget changed too often is refused for a while', async () => {
  phone.setAccess(SESSION, busy.handle, { widgets: 'yes' });
  for (let i = 0; i < 120; i += 1) phone.putWidget(busy, ME.id, 'clock', { title: 'Seconds', value: String(i), quiet: true }, ORIGIN);
  const e = await fails(() => phone.putWidget(busy, ME.id, 'clock', { title: 'Seconds', value: 'again' }, ORIGIN), 429, 'too_many');
  assert.match(e.hint, /every few minutes/);
  // A description that can't be drawn is refused before it counts.
  await fails(() => phone.putWidget(busy, ME.id, 'clock', { title: '' }, ORIGIN), 400);
});
