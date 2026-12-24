// A widget's own design (a tree of parts the phone draws), the spots on a home screen and what each
// shows, and rules on a kind of place ("near a flower shop").
// Run from the project folder: node --test test/
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const ME = { id: 'c:dev', uuid: '00000000-0000-4000-8000-000000000000', display_name: 'Dev Carbon' };
const SESSION = { sid: 'dev', mode: 'dev', account: ME, tokens: {} };
const ORIGIN = 'http://beetle.test';
const PHONE = 'phone-0000-1111-2222';
const ON = { notify: true, location: 'always', exact_alarms: true, bluetooth: true, wifi: true };

let phone;
let widgets;
let nearby;
let records;
let data = '';
let scout;
let juniper;
let map;
const asked = [];

before(async () => {
  data = fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-designs-test-'));
  // A stand-in for the map: answers two florists, one far.
  map = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      asked.push(decodeURIComponent(body.replace(/\+/g, ' ')));
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ elements: [
        { type: 'node', lat: 12.9800, lon: 77.6000, tags: { name: 'Far Flowers', shop: 'florist' } },
        { type: 'way', center: { lat: 12.9720, lon: 77.5950 }, tags: { name: 'Blossom Florist', shop: 'florist' } },
        { type: 'node', lat: 12.9720, lon: 77.5950, tags: { name: 'Blossom Florist' } },
        { type: 'relation', tags: { name: 'No place' } },
      ] }));
    });
  });
  await new Promise((ok) => map.listen(0, '127.0.0.1', ok));
  Object.assign(process.env, { BEETLE_DATA: data, BEETLE_DEV: '1', BEETLE_PLACES_URL: `http://127.0.0.1:${map.address().port}/api` });
  records = await import('../server/records.js');
  phone = await import('../server/phone.js');
  widgets = await import('../server/widgets.js');
  nearby = await import('../server/nearby.js');
  scout = { handle: 'scout', id: 'si:scout', uuid: '00000000-0000-4000-8000-00000000005c', displayName: 'Scout', owner: ME.id, stage: 'deployed' };
  juniper = { handle: 'juniper', id: 'si:juniper', uuid: '00000000-0000-4000-8000-0000000000ff', displayName: 'Juniper', owner: ME.id, stage: 'deployed' };
  records.saveSpec(scout, { create: true });
  records.saveSpec(juniper, { create: true });
});
after(() => {
  map.close();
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

test('a design is checked and tidied: words, pages, charts, rings, tick boxes and buttons', () => {
  const d = widgets.describe({
    title: 'Trip', background: '#ABC',
    layout: { type: 'col', gap: 6, children: [
      'Hello',
      { type: 'carousel', every: 30, children: [
        { children: [{ type: 'text', text: 'Day 1', size: 'l', weight: 'bold', color: 'White' }, { type: 'check', text: 'Pack bag' }, { type: 'todo', text: 'Pack bag', checked: true }] },
        { type: 'ring', value: '3/5', label: '60%' },
      ] },
      { type: 'row', spread: true, tap: 'open', says: 'Open trip', children: [{ type: 'button', label: 'Done', icon: 'check' }, { type: 'sparkline', values: [1, 4, 2, 8] }, { type: 'image', url: 'https://example.com/a.png', radius: 8 }] },
      { type: 'grid', columns: 3, children: [{ type: 'icon', icon: 'bus' }, { type: 'spacer' }, { type: 'divider' }] },
    ] },
    layouts: { small: { type: 'countdown', to: '+2h', done: 'Go' } },
  }, { moment: () => Date.now() + 7200000 });
  assert.equal(d.background, '#aabbcc');
  const kinds = [...widgets.walk(d.layout)].map((n) => n.type);
  assert.deepEqual(kinds, ['col', 'text', 'pages', 'col', 'text', 'check', 'check', 'progress', 'row', 'button', 'chart', 'image', 'grid', 'icon', 'spacer', 'divider']);
  const pages = d.layout.children[1];
  assert.deepEqual([pages.id, pages.dots, pages.every], ['pages1', true, 30]);
  assert.deepEqual(pages.children[0].children.slice(1).map((n) => [n.id, n.checked]), [['pack-bag', false], ['pack-bag-2', true]]);
  assert.deepEqual(pages.children[1], { type: 'progress', value: 0.6, style: 'ring', label: '60%' });
  assert.deepEqual(d.layout.children[0], { type: 'text', text: 'Hello' });
  assert.deepEqual(pages.children[0].children[0], { type: 'text', text: 'Day 1', size: 20, weight: 'bold', color: 'white' });
  assert.equal(d.layout.children[2].children[1].kind, 'line');
  assert.equal(d.layouts.small.type, 'countdown');
  // A tick and a tap find their part by its id.
  assert.equal(widgets.tapIn(d, 'done'), 'Done');
  assert.equal(widgets.tapIn(d, 'open'), 'Open trip');
  assert.equal(widgets.tapIn(d, 'nope'), null);
  assert.equal(widgets.tickIn(d, 'pack-bag', true), 'Pack bag');
  assert.equal(widgets.tickIn(d, 'pack-bag', true), null);          // as it is already
  // What is wrong is said plainly, with where.
  assert.throws(() => widgets.describe({ title: 'x', layout: { type: 'blob' } }), /not a part of a design/);
  assert.throws(() => widgets.describe({ title: 'x', layout: { type: 'text', text: 'a', color: 'puce' } }), /not a colour/);
  assert.throws(() => widgets.describe({ title: 'x', layout: { type: 'image', url: 'http://example.com/a.png' } }), /https/);
  assert.throws(() => widgets.describe({ title: 'x', layout: { type: 'pages', children: ['one'] } }), /holds 2 to 8/);
  assert.throws(() => widgets.describe({ title: 'x', layout: { type: 'chart', values: [1] } }), /2 to 60 numbers/);
  assert.throws(() => widgets.describe({ title: 'x', layouts: { huge: 'a' } }), /not a widget size/);
  assert.throws(() => widgets.describe({ title: 'x', layout: { children: Array.from({ length: 40 }, () => ({ children: ['a', 'b', 'c', 'd'] })) } }), /150 parts at most/);
  assert.throws(() => widgets.describe({ layout: 'words' }), /needs a title/);
});

test('each Beetle widget on a home screen is a spot: an empty one fills by itself, and keeps what it shows', async () => {
  phone.register(SESSION, PHONE, { name: 'iPhone', platform: 'ios', tz: 'Asia/Kolkata', can: ON, spots: [{ id: '2', size: 'medium' }, { id: '1', size: 'small' }] });
  // Nothing made yet: both empty.
  assert.deepEqual(phone.stateFor(ME.id, SESSION, PHONE).spots, {});
  const a = phone.putWidget(scout, ME.id, 'todo', { title: 'To-dos', layout: { children: [{ type: 'check', text: 'Cab' }, { type: 'button', label: 'Add' }] } }, ORIGIN);
  assert.match(a.note, /empty Beetle widget/);
  assert.equal(a.offered, false);
  assert.deepEqual(a.widget.spots, [`${PHONE.slice(0, 8)}-1`]);
  phone.putWidget(scout, ME.id, 'bus', { title: 'Bus 42', value: '7 min' }, ORIGIN);
  const third = phone.putWidget(juniper, ME.id, 'sales', { title: 'Sales', value: '12' }, ORIGIN);
  assert.equal(third.widget.placed, false);                        // no spot left: offered instead
  assert.equal(third.offered, true);
  assert.deepEqual(phone.stateFor(ME.id, SESSION, PHONE).spots, { 1: 'scout/todo', 2: 'scout/bus' });
  assert.deepEqual(phone.read(ME.id).devices[PHONE].placed, ['scout/todo', 'scout/bus']);
  // A third widget goes on the home screen (its widget tells of it itself): it takes what shows nowhere.
  const told = phone.setSpots(SESSION, PHONE, { spots: [{ id: '1', size: 'small' }, { id: '2', size: 'medium' }, { id: '3', size: 'large' }] });
  assert.deepEqual(told.spots, { 1: 'scout/todo', 2: 'scout/bus', 3: 'juniper/sales' });
  // What a silicon sees: its own by id, another's only as that.
  const list = phone.widgetsOf(scout, ME.id, ORIGIN);
  assert.deepEqual(list.spots.map((x) => [x.spot, x.size, x.shows]), [['phone-00-1', 'small', 'todo'], ['phone-00-2', 'medium', 'bus'], ['phone-00-3', 'large', 'another silicon’s widget']]);
  // It moves one of its own; another silicon's spot is not its to take; nor one the carbon chose.
  const moved = phone.placeWidget(scout, ME.id, 'bus', { spot: 'phone-00-1' }, ORIGIN);
  assert.match(moved.note, /shows in that small spot/);
  assert.equal(phone.stateFor(ME.id, SESSION, PHONE).spots[1], 'scout/bus');
  await fails(() => phone.placeWidget(scout, ME.id, 'bus', { spot: 'phone-00-3' }, ORIGIN), 403, 'not_yours');
  assert.match((await fails(() => phone.placeWidget(scout, ME.id, 'bus', { spot: 'nope-9' }, ORIGIN), 404, 'no_such_spot')).hint, /phone-00-1 \(small, shows bus\)/);
  phone.register(SESSION, PHONE, { name: 'iPhone', platform: 'ios', tz: 'Asia/Kolkata', can: ON, spots: [{ id: '1', size: 'small' }, { id: '2', size: 'medium', pin: 'scout/todo' }, { id: '3', size: 'large' }] });
  await fails(() => phone.placeWidget(scout, ME.id, 'bus', { spot: 'phone-00-2' }, ORIGIN), 403, 'pinned');
  assert.deepEqual(phone.stateFor(ME.id, SESSION, PHONE).spots, { 1: 'scout/bus', 2: 'scout/todo', 3: 'juniper/sales' });
  // A widget taken away frees its spot.
  phone.removeWidget(juniper, ME.id, 'sales', ORIGIN);
  assert.deepEqual(phone.stateFor(ME.id, SESSION, PHONE).spots, { 1: 'scout/bus', 2: 'scout/todo' });
});

test('on an iPhone, Silicon Widget #1, #2 and #3 of one size are spots of their own', () => {
  phone.setSpots(SESSION, PHONE, { spots: [{ id: 'small', size: 'small', slot: 1 }, { id: 'small2', size: 'small', slot: 2 }, { id: 'small3', size: 'small', slot: 3 }, { id: 'odd', size: 'small', slot: 7 }] });
  const list = phone.widgetsOf(scout, ME.id, ORIGIN);
  assert.deepEqual(list.spots.map((x) => [x.spot, x.widget]), [['phone-00-odd', undefined], ['phone-00-small', 'Silicon Widget #1'], ['phone-00-small2', 'Silicon Widget #2'], ['phone-00-small3', 'Silicon Widget #3']]);
  phone.placeWidget(scout, ME.id, 'bus', { spot: 'phone-00-small3' }, ORIGIN);
  assert.equal(phone.stateFor(ME.id, SESSION, PHONE).spots.small3, 'scout/bus');
});

test('a tick and a tap on a design reach its silicon, and the tick is kept', async () => {
  const got = await phone.events(SESSION, { device: PHONE, events: [
    { id: 'w-1', kind: 'widget', widget: 'scout/todo', row: 'cab', checked: true, at: new Date().toISOString() },
    { id: 'w-2', kind: 'widget', widget: 'scout/todo', button: 'add', at: new Date().toISOString() },
    { id: 'w-3', kind: 'widget', widget: 'scout/todo', button: 'nope', at: new Date().toISOString() },
  ] });
  assert.equal(got.took, 3);
  assert.equal(phone.widgetOf(scout, ME.id, 'todo', ORIGIN).widget.layout.children[0].checked, true);
  assert.deepEqual(phone.eventsFor(scout, ME.id, ORIGIN).events.filter((e) => e.kind === 'widget').map((e) => [e.row || e.button, e.checked]), [['cab', true], ['add', undefined]]);
});

test('a phone from before spots still names what it shows', () => {
  phone.register(SESSION, 'phone-old-0000-1111', { name: 'Pixel', platform: 'android', tz: 'Asia/Kolkata', can: ON, placed: ['scout/bus'] });
  assert.deepEqual(phone.read(ME.id).devices['phone-old-0000-1111'].placed, ['scout/bus']);
  assert.deepEqual(phone.stateFor(ME.id, SESSION, 'phone-old-0000-1111').spots, {});
});

test('near a kind of place: the rule, what the map is asked, and what the silicon hears', async () => {
  phone.setAccess(SESSION, 'scout', { location: 'yes' });
  const rule = phone.addRule(scout, ME.id, { when: { kind: 'near', what: 'flower shop' }, label: 'flowers', notify: { title: 'Flowers?' } }, ORIGIN).rule;
  assert.deepEqual(rule.when, { kind: 'near', what: 'flower shop', within: 400, again: 180 });
  const tagged = phone.addRule(scout, ME.id, { when: { kind: 'near', what: 'chemist', within: 250, again: 60, tags: ['Amenity=pharmacy'] }, notify: { title: 'Pills' } }, ORIGIN).rule;
  assert.deepEqual(tagged.when.tags, ['amenity=pharmacy']);
  await fails(() => phone.addRule(scout, ME.id, { when: { kind: 'near' }, notify: { title: 'x' } }, ORIGIN), 400);
  await fails(() => phone.addRule(scout, ME.id, { when: { kind: 'near', what: 'atm', within: 10 }, notify: { title: 'x' } }, ORIGIN), 400);
  await fails(() => phone.addRule(scout, ME.id, { when: { kind: 'near', what: 'atm', tags: ['shop florist'] }, notify: { title: 'x' } }, ORIGIN), 400);
  assert.deepEqual(phone.stateFor(ME.id).rules.map((r) => r.when.kind), ['near', 'near']);
  // The phone asks what is near: nearest first, only a rounded spot goes to the map.
  const got = await phone.near(SESSION, { lat: 12.97161234, lng: 77.59461234, rules: [rule.id] });
  assert.equal(got.ok, true);
  assert.deepEqual(got.found[rule.id].map((p) => p.name), ['Blossom Florist', 'Far Flowers']);
  assert.ok(got.found[rule.id][0].meters < 100 && got.found[rule.id][1].meters > 900);
  assert.equal(asked.length, 1);
  assert.match(asked[0], /nwr\(around:2000,12\.972,77\.595\)\["shop"="florist"\]/);
  assert.ok(!asked[0].includes('12.9716'));
  await phone.near(SESSION, { lat: 12.97161234, lng: 77.59461234, rules: [rule.id] });
  assert.equal(asked.length, 1);                                    // asked once: kept for a while
  assert.equal(nearby.queryFor({ what: 'Starbucks' }, 1, 2, 500), '[out:json][timeout:12];(nwr(around:500,1.000,2.000)["name"~"starbucks",i];);out center tags 80;');
  assert.equal(nearby.queryFor({ what: '??' }, 1, 2, 500), null);
  // It fires on the phone: the silicon hears where.
  const fired = await phone.events(SESSION, { device: PHONE, events: [{ id: 'near-1', kind: 'rule', rule: rule.id, at: new Date().toISOString(), near: { name: 'Blossom Florist', lat: 12.972, lng: 77.595, meters: 43.6 } }] });
  assert.equal(fired.took, 1);
  const e = phone.eventsFor(scout, ME.id, ORIGIN).events.at(-1);
  assert.deepEqual([e.kind, e.rule, e.near], ['rule', rule.id, { name: 'Blossom Florist', lat: 12.972, lng: 77.595, meters: 44 }]);
  // Location taken back: the rules leave the phone.
  phone.setAccess(SESSION, 'scout', { location: 'ask' });
  assert.deepEqual(phone.stateFor(ME.id).rules, []);
  assert.deepEqual((await phone.near(SESSION, { lat: 12.97, lng: 77.59 })).found, {});
});
