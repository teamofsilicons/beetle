// Rules that wait for several things at once (server/conditions.js, phone.js, nearby.js): the owner's two
// examples, what is refused and why, who may set them on whose device, and what comes of one that fires.
// Run from the project folder: node --test test/
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const ME = { id: 'c:dev', uuid: '00000000-0000-4000-8000-000000000000', display_name: 'Dev Carbon' };
const ANA = { id: 'c:ana', uuid: '00000000-0000-4000-8000-0000000000a2', display_name: 'Ana' };
const MINE = { sid: 'dev', mode: 'dev', account: ME, tokens: {} };
const HERS = { sid: 'ana', mode: 'dev', account: ANA, tokens: {} };
const ORIGIN = 'http://beetle.test';
const PHONE = 'phone-0000-1111-2222';
const HER_PHONE = 'phone-9999-1111-2222';
const IPHONE = { platform: 'ios', os: '27', app: '1.1', tz: 'Asia/Kolkata', can: { notify: true, location: 'always', wifi: true, apps: true, sensors: true }, spots: [], apps_known: ['WhatsApp', 'Spotify', 'Silicon Ring'], signals: { battery: 0.6, charging: false, motion: 'walking', steps: 4000 } };

let phone;
let conditions;
let nearby;
let records;
let data = '';
let spec;
let map;
const asked = [];

before(async () => {
  data = fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-conditions-test-'));
  map = http.createServer((req, res) => { let b = ''; req.on('data', (d) => { b += d; }); req.on('end', () => { asked.push(new URLSearchParams(b).get('data')); res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ elements: [{ type: 'node', lat: 12.9721, lon: 77.5946, tags: { name: 'Petal & Thorn' } }] })); }); });
  await new Promise((r) => { map.listen(0, '127.0.0.1', r); });
  Object.assign(process.env, { BEETLE_DATA: data, BEETLE_DEV: '1', BEETLE_PLACES_URL: `http://127.0.0.1:${map.address().port}/` });
  records = await import('../server/records.js');
  phone = await import('../server/phone.js');
  conditions = await import('../server/conditions.js');
  nearby = await import('../server/nearby.js');
  spec = { handle: 'scout', id: 'si:scout', uuid: '00000000-0000-4000-8000-00000000005c', displayName: 'Scout', owner: ME.id, stage: 'deployed' };
  records.saveSpec(spec, { create: true });
  phone.register(MINE, PHONE, { name: 'iPhone 17', ...IPHONE });
  phone.register(HERS, HER_PHONE, { name: 'Ana’s iPhone', ...IPHONE });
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
const add = (when, more = {}, by = spec, carbon = ME.id) => phone.addRule(by, carbon, { when, ...more }, ORIGIN);
const allow = (s, caps, target) => phone.setAccess(s, 'scout', { target, ...Object.fromEntries(caps.map((c) => [c, 'yes'])) });
const BY_THE_RIVER = { all: [{ kind: 'between', from: '15:00', to: '16:00' }, { kind: 'near', what: 'flower shop', beside: { what: 'river' } }] };
const NO_APP = { all: [{ kind: 'near', what: 'flower shop' }, { kind: 'app', name: 'whatsapp', installed: false }] };

test('each condition needs its part to be allowed', async () => {
  assert.match((await fails(() => add(BY_THE_RIVER), 403, 'phone_not_allowed')).message, /Location/);
  allow(MINE, ['triggers', 'location']);
  add(BY_THE_RIVER);
  assert.match((await fails(() => add(NO_APP), 403, 'phone_not_allowed')).message, /Installed apps|Apps/);
  assert.match((await fails(() => add({ not: { any: [{ kind: 'charging' }, { kind: 'signal', name: 'motion', is: 'walking' }] } }), 403)).message, /Sensors/);
  allow(MINE, ['apps', 'sensors']);
  add(NO_APP);
});

test('the owner’s two examples, as they are kept and read', () => {
  const rules = phone.rules(spec, ME.id, ORIGIN).rules;
  assert.deepEqual(rules[0].when, { all: [{ kind: 'between', from: '15:00', to: '16:00', days: [], tz: 'Asia/Kolkata' }, { kind: 'near', what: 'flower shop', within: 400, beside: { what: 'river', within: 100 } }], again: 180 });
  assert.equal(rules[0].says, 'Between 15:00 and 16:00, and near a flower shop that is next to a river');
  assert.equal(rules[1].says, 'Near a flower shop, and whatsapp not installed');
  // The phone, and Beetle on the web, read the same words.
  const state = phone.stateFor(ME.id, MINE, PHONE);
  assert.deepEqual(state.rules.map((r) => r.says), rules.map((r) => r.says));
  assert.equal(state.rules[0].who.name, 'Scout');
});

test('what it can’t be is refused, saying which part of it', async () => {
  const leaf = { kind: 'charging' };
  assert.match((await fails(() => add({ all: [{ any: [{ not: { any: [leaf] } }] }] }), 400)).message, /3 deep/);
  add({ all: [{ any: [{ not: leaf }] }] });
  assert.match((await fails(() => add({ any: Array(13).fill(leaf) }), 400)).message, /12 conditions/);
  add({ any: Array(12).fill(leaf) });
  await fails(() => add({ all: [] }), 400);
  await fails(() => add({ all: [leaf], any: [leaf] }), 400);
  await fails(() => add({ not: [leaf, leaf] }), 400);
  await fails(() => add({ all: ['charging'] }), 400);
  await fails(() => add({ all: [{ kind: 'between', from: '15:00', to: '15:00' }] }), 400);
  await fails(() => add({ all: [{ kind: 'between', from: '25:00', to: '26:00' }] }), 400);
  await fails(() => add({ kind: 'battery' }), 400);
  await fails(() => add({ kind: 'battery', below: 200 }), 400);
  await fails(() => add({ kind: 'app' }), 400);
  assert.match((await fails(() => add({ all: [leaf, { kind: 'signal', name: 'mood', is: 'good' }] }), 400)).hint, /motion/);
  await fails(() => add({ kind: 'signal', name: 'motion', above: 4 }), 400);
  await fails(() => add({ kind: 'near', what: 'flower shop', beside: {} }), 400);
  await fails(() => add({ all: [{ kind: 'place', place: 'moon' }] }), 400);
});

test('what this device could never tell is refused as it is set, naming the condition', async () => {
  const e = await fails(() => add({ all: [{ kind: 'charging' }, { kind: 'app', name: 'Blinkit', installed: false }] }), 409, 'cannot_tell');
  assert.match(e.message, /iPhone 17 can’t keep that rule\. The condition “Blinkit not installed”/);
  assert.match(e.hint, /WhatsApp, Spotify/);
  assert.match((await fails(() => add({ kind: 'signal', name: 'light', below: 10 }), 409)).message, /the light below 10 lux/i);
  // An app from before conditions keeps the old rules and no others.
  phone.register(MINE, PHONE, { name: 'iPhone 17', ...IPHONE, apps_known: undefined });
  assert.match((await fails(() => add(BY_THE_RIVER), 409)).message, /before such conditions/);
  await fails(() => add({ kind: 'near', what: 'flower shop', beside: { what: 'river' } }), 409);
  add({ kind: 'near', what: 'flower shop' }, { label: 'old' });
  assert.deepEqual(phone.stateFor(ME.id, MINE, PHONE).rules.map((r) => r.label), ['old'], 'and is told of no others');
  // One that says which it can tell.
  phone.register(MINE, PHONE, { name: 'Pixel 9', platform: 'android', os: '16', app: '2', can: IPHONE.can, spots: [], conditions: ['all', 'between', 'near', 'place', 'time', 'nonsense'] });
  add({ all: [{ kind: 'between', from: '15:00', to: '16:00' }, { kind: 'near', what: 'flower shop' }] });
  assert.match((await fails(() => add(BY_THE_RIVER), 409)).message, /next to a river/);
  await fails(() => add({ any: [{ kind: 'between', from: '15:00', to: '16:00' }] }), 409);
  phone.register(MINE, PHONE, { name: 'Pixel 9', platform: 'android', os: '16', app: '2', can: IPHONE.can, spots: [], conditions: ['signal'] });
  assert.match((await fails(() => add({ kind: 'signal', name: 'altitude', above: 100 }), 409)).message, /its system tells no app that/);
  phone.register(MINE, PHONE, { name: 'iPhone 17', ...IPHONE });
});

test('where the phone looks: each kind of place of a rule by its own number, and what is beside it', async () => {
  const rule = phone.rules(spec, ME.id, ORIGIN).rules[0];
  const got = await phone.near(MINE, { lat: 12.9716, lng: 77.5946, rules: [`${rule.id}#0`] });
  assert.deepEqual(Object.keys(got.found), [`${rule.id}#0`]);
  assert.equal(got.found[`${rule.id}#0`][0].name, 'Petal & Thorn');
  assert.match(asked.at(-1), /"waterway"="river".*->\.b;.*"shop"="florist".*->\.a;nwr\.a\(around\.b:100\);out center/);
  assert.ok(!nearby.queryFor({ what: 'flower shop' }, 1, 2, 500).includes('around.b'));
  assert.deepEqual(Object.keys((await phone.near(HERS, { lat: 12.9716, lng: 77.5946, rules: [`${rule.id}#0`] })).found), [], 'nobody else’s');
});

test('it fires: the silicon hears what began to hold, once; not after a part is taken back', async () => {
  const [rule] = phone.rules(spec, ME.id, ORIGIN).rules;
  const near = { name: 'Petal & Thorn', lat: 12.97, lng: 77.59, meters: 120 };
  const event = { id: 'e-1', kind: 'rule', rule: rule.id, event: 'began', near, at: new Date().toISOString() };
  assert.equal((await phone.events(MINE, { device: PHONE, events: [event] })).took, 1);
  assert.equal((await phone.events(MINE, { device: PHONE, events: [event] })).took, 0, 'the same news again is no news');
  const heard = phone.eventsFor(spec, ME.id, ORIGIN).events.at(-1);
  assert.deepEqual([heard.event, heard.says, heard.near.name, heard.needs], ['began', rule.says, 'Petal & Thorn', undefined]);
  assert.equal((await phone.events(HERS, { device: HER_PHONE, events: [{ ...event, id: 'e-2' }] })).took, 0, 'another carbon’s phone has no such rule');
  phone.setAccess(MINE, 'scout', { location: 'no' });
  assert.equal((await phone.events(MINE, { device: PHONE, events: [{ ...event, id: 'e-3' }] })).took, 0);
  assert.ok(!phone.eventsFor(spec, ME.id, ORIGIN).events.some((e) => e.rule === rule.id), 'and what it told of where they are is not read any more');
  assert.ok(!phone.stateFor(ME.id, MINE, PHONE).rules.some((r) => r.id === rule.id), 'and the phone keeps it no longer');
  phone.setAccess(MINE, 'scout', { location: 'yes' });
});

test('another carbon’s phone, with nothing but their ID: only once they allow it, for reading and for triggers', async () => {
  const { target } = phone.select(spec, ANA.id, undefined);
  const hers = { ...spec, target };
  await fails(() => add(BY_THE_RIVER, {}, hers, ANA.id), 403);
  await fails(() => phone.where(hers, ANA.id, {}, ORIGIN), 403);
  assert.equal(phone.request(hers, ANA.id, { caps: ['location', 'triggers'], why: 'to tell you when flowers are near' }, ORIGIN).ok, true);
  const [q] = phone.stateFor(ANA.id, HERS, HER_PHONE).requests;
  assert.equal(q.says, 'si:scout would like to see your location and set triggers on Ana’s iPhone. si:scout says: “To tell you when flowers are near.” It belongs to c:dev.');
  phone.answerRequest(HERS, q.id, { answer: 'allow', device: HER_PHONE });
  const made = add(BY_THE_RIVER, { title: 'Flowers' }, hers, ANA.id);
  assert.equal(made.rule.target, target);
  await phone.events(HERS, { device: HER_PHONE, events: [{ id: 'l1', kind: 'location', lat: 12.9, lng: 77.6, accuracy: 10, at: new Date().toISOString() }] });
  assert.equal((await phone.where(hers, ANA.id, {}, ORIGIN)).location.lat, 12.9);
  assert.equal((await phone.events(HERS, { device: HER_PHONE, events: [{ id: 'r1', kind: 'rule', rule: made.rule.id, event: 'began', at: new Date().toISOString() }] })).took, 1);
  assert.ok(!phone.stateFor(ME.id, MINE, PHONE).rules.some((r) => r.id === made.rule.id), 'hers, not mine');
});

test('in words', () => {
  const s = conditions.says;
  assert.equal(s({ all: [{ kind: 'app', name: 'Slack', installed: true }, { any: [{ kind: 'place', place: 'home', event: 'enter' }, { kind: 'charging', on: true }] }] }), 'Slack installed, and either at “home” or charging');
  assert.equal(s({ not: { any: [{ kind: 'charging', on: true }, { kind: 'battery', below: 0.2 }] } }), 'Not charging, and the battery not below 20%');
  assert.equal(s({ kind: 'place', place: 'home', event: 'exit' }), 'Leaving “home”');
  assert.equal(s({ kind: 'time', time: '09:00', days: ['mon', 'tue', 'wed', 'thu', 'fri'] }), 'At 09:00 on weekdays');
  assert.equal(s({ kind: 'near', what: 'ATM' }), 'Near an ATM');
});

test('a busy map is asked again, and one that stays busy is not asked for ever', async () => {
  const { config } = await import('../server/config.js');
  const saved = config.placesUrls;
  let hits = 0;
  let free = 2;                                          // from which request on it has room
  const busy = http.createServer((req, res) => {
    req.resume();
    req.on('end', () => {
      hits += 1;
      if (hits < free) { res.statusCode = 504; res.end('The server is currently overloaded.'); return; }
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ elements: [{ type: 'node', id: 1, lat: 1, lon: 2, tags: { name: 'River Flowers' } }] }));
    });
  });
  await new Promise((r) => { busy.listen(0, '127.0.0.1', r); });
  config.placesUrls = [`http://127.0.0.1:${busy.address().port}/`];
  try {
    const when = { what: 'flower shop', beside: { what: 'river', within: 100 } };
    assert.deepEqual((await nearby.find(when, 1, 2, 500)).map((p) => p.name), ['River Flowers']);
    assert.equal(hits, 2);
    hits = 0; free = Infinity;
    await assert.rejects(nearby.find(when, 3, 4, 500), /504/);
    assert.equal(hits, 3);
  } finally { config.placesUrls = saved; busy.close(); }
});
