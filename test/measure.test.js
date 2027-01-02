// What Beetle counts (docs/analytics.md, server/measure*.js, server/posthog.js), against a PostHog on this machine.
// Run from the project folder: node --test test/measure.test.js
import { test, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPosthog } from './standins/posthog.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
// Set before anything of the server's is loaded: it reads them as it is.
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-measure-'));
for (const k of Object.keys(process.env)) if (k.startsWith('BEETLE_')) delete process.env[k];
Object.assign(process.env, { BEETLE_DATA: data, BEETLE_OPEN: '1', BEETLE_OWNERS: 'c:owner' });
// Somebody who had a Home here before any of this.
fs.mkdirSync(path.join(data, 'records', 'homes'), { recursive: true });
fs.writeFileSync(path.join(data, 'records', 'homes', 'c_old.json'), JSON.stringify({ carbon: 'c:old' }));
const measure = await import('../server/measure.js');
const people = await import('../server/measure-people.js');
const { ALWAYS, EVENTS, KINDS, LIST } = await import('../server/measure-list.js');
const features = await import('../server/features.js');
const { connect } = await import('../server/posthog.js');

const WEB = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/140 Safari/537.36';
const IPHONE = 'BeetleiOS/1.4.0 (iOS 26.1; iPhone18,1)';
const KOLKATA = 'Asia/Kolkata';
let n = 0;
// A new account each time. They were shown the notice, unless `told` is false.
function somebody({ told = true, timezone = KOLKATA, ...more } = {}) {
  n += 1;
  const account = { uuid: crypto.randomUUID(), id: `c:mark-${n}`, kind: 'carbon', display_name: 'Mark Secretname', pfp_url: null, timezone, ...more };
  if (told) measure.told(account, measure.NOTICE);
  return account;
}
const session = (account) => ({ sid: 'x', mode: 'interface', account, tokens: {} });
const req = (agent, more = {}) => ({ method: 'GET', headers: { 'user-agent': agent, host: 'beetle.test', ...more } });
const pause = (ms) => new Promise((r) => { setTimeout(r, ms); });

let ph;
const quick = { every: 15, again: 30, secondDelete: 40, answerIn: 400 };
const setup = (more = {}) => measure.setup({ token: ph.token, sendUrl: ph.url, url: ph.url, project: ph.project, deleteKey: ph.key, dev: false, strict: true, show: false, from: '', log: () => {}, ...quick, ...more });
const of = (account, name) => ph.events.filter((e) => e.distinct_id === account.uuid && (!name || e.event === name));
// Everything that was said so far has arrived.
async function settled() {
  for (let i = 0; i < 300; i += 1) { if (!measure.health().waiting) return; await pause(10); }
  throw new Error('Events still wait.');
}

before(async () => { ph = await createPosthog(); setup(); measure.start(); });
beforeEach(async () => { ph.mode = 'ok'; ph.results = () => 'ok'; ph.deleting = true; });
after(async () => { await measure.close(100); await ph.close(); fs.rmSync(data, { recursive: true, force: true }); setTimeout(() => process.exit(process.exitCode || 0), 50).unref(); });

// ---------- the list ----------

test('the list: every event has a question, and no property holds free text', () => {
  const props = [...Object.values(ALWAYS), ...Object.values(EVENTS).flatMap((e) => Object.values(e.props))];
  for (const p of props) assert.ok(KINDS.includes(p.kind), `${p.kind} is not a kind`);
  assert.deepEqual(KINDS, ['word', 'number', 'uuid', 'version', 'build', 'page', 'route', 'code', 'place', 'features'], 'A new kind of value. Could it hold something a person wrote? Then it may not be added.');
  for (const [name, e] of Object.entries(EVENTS)) {
    assert.match(name, /^[a-z]+(_[a-z]+)+$|^answers$|^requests$/);
    assert.ok(e.asks.endsWith('?') && e.about.length > 10, `${name} answers no question`);
    for (const p of Object.values(e.props)) if (p.kind === 'word') assert.ok(p.words.length > 1 && p.words.every((w) => /^[a-z0-9_]{1,20}$/.test(w)));
    for (const k of Object.keys(e.when || {})) assert.ok(e.props[k]);
    assert.ok(!Object.keys(e.props).some((k) => k in ALWAYS) || e.sum, `${name} has a property every event has`);
  }
});

test('the document names the same events, properties and values', () => {
  const text = fs.readFileSync(path.join(root, 'docs', 'analytics.md'), 'utf8');
  const part = (from, to) => text.slice(text.indexOf(`\n### ${from}`), text.indexOf(`\n### ${to}`));
  const rows = (s) => s.split('\n').filter((l) => /^\| `/.test(l)).map((l) => l.split('|').slice(1, -1).map((c) => c.trim()));
  const words = (s) => [...s.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
  // `a`: `x` `y` · `b` (when …): `z`   ->   { a: [x, y], b: [z] }
  const propsOf = (cell) => Object.fromEntries(cell.split(' · ').filter((s) => s.includes('`')).map((s) => { const [, name, rest] = /^`(\w+)`(.*)$/s.exec(s); return [name, rest.includes(':') ? words(rest.slice(rest.indexOf(':'))) : null]; }));
  const all = Object.fromEntries(rows(part('What goes with every event', 'About an account')).map(([name, values]) => [words(name)[0], words(values)]));
  assert.deepEqual(Object.keys(all), Object.keys(ALWAYS));
  for (const k of ['platform', 'account', 'who']) assert.deepEqual(all[k], ALWAYS[k].words);
  const said = new Map();                  // the words of a property where it is first written out; "as above" means those
  const compare = (name, cell, sum) => {
    const e = EVENTS[name];
    assert.ok(e, `${name} is in the document and not on the list`);
    assert.equal(!!e.sum, sum, name);
    const props = propsOf(cell);
    assert.deepEqual(Object.keys(props).sort(), Object.keys(e.props).sort(), `the properties of ${name}`);
    for (const [k, values] of Object.entries(props)) {
      if (e.props[k].kind !== 'word') continue;
      const want = e.props[k].words;
      if (values?.length) { assert.deepEqual(values, want, `${name}, ${k}`); said.set(k, values); } else assert.ok(!said.has(k) || want.every((w) => said.get(k).includes(w)), `${name}, ${k}`);
    }
  };
  const account = rows(part('About an account', 'Sums, about nobody'));
  const sums = rows(part('Sums, about nobody', 'What we thought of'));
  for (const r of account) compare(words(r[0])[0], r[2], false);
  for (const r of sums) compare(words(r[0])[0], r[2], true);
  assert.deepEqual([...account, ...sums].map((r) => words(r[0])[0]), Object.keys(EVENTS));
  for (const r of account) assert.equal(r[0].includes('*window*'), EVENTS[words(r[0])[0]].window === true, `${r[0]}: may a window say it?`);
  assert.deepEqual(words(/`took` is always one of ([^\n]+)/.exec(text)[1]), EVENTS.answers.props.took.words);
});

test('what is not on the list is refused whole, and the words of it are not repeated', async () => {
  const me = session(somebody());
  const secret = 'Dear Ana, my secret is 4711';
  const bad = [
    ['wrote_a_message', {}], ['signed_in', { visit: 'first', door: 'home', text: secret }], ['silicon_talked', { way: secret, whose: 'own' }],
    ['silicon_talked', { way: 'chat' }], ['silicon_talked', { way: 'chat', whose: { toString: () => 'own' } }], ['silicon_started', { outcome: 'running', source: 'form', took: 'longer', stage: 'files' }],
    ['silicon_started', { outcome: 'failed', source: 'form', took: 'longer' }], ['features_used', { features: ['chats', secret] }], ['features_used', { features: ['health'] }],
    ['constructor', {}], ['answers', { outcome: 'answered', provider: 'claude', took: 'longer' }], ['organization_made', { org: crypto.randomUUID() }],
    ['app_broke', { kind: 'error', place: 'secret.js:1' }], ['app_broke', { kind: 'error', place: '../server/auth.js:1' }], ['app_broke', { kind: 'error', place: 'app.js:1', build: secret }],
  ];
  for (const [name, props] of bad) assert.throws(() => measure.say(me, name, props), (e) => /not on the list|missing|does not belong|not a value/.test(e.message) && !e.message.includes('secret') && !e.message.includes('4711'), `${name} ${JSON.stringify(props)}`);
  assert.throws(() => measure.add('requests', { result: 'broken', route: '/api/silicons/ana', speed: 'quick', build: '0123456789ab' }));
  // A live server goes on, and its log says what was wrong without saying the value.
  const lines = [];
  const { error } = console;
  console.error = (...x) => lines.push(x.join(' '));
  try {
    setup({ strict: false });
    for (const [name, props] of bad) measure.say(me, name, props);
    measure.say(me, secret, { [secret]: secret });
  } finally { console.error = error; setup(); }
  assert.ok(lines.length > 5);
  assert.ok(!lines.join().includes('4711') && !lines.join().includes('secret'), lines.join('\n'));
  await settled();
  assert.deepEqual(of(me.account), []);
});

test('a word we have another name for, and one we don’t know', async () => {
  const me = somebody();
  measure.trying(me, 'codex', WEB);
  measure.tried(me, 'codex', 'connected');
  measure.trying(me, 'agy');
  measure.tried(me, 'agy', 'failed');
  measure.trying(me, 'some-new-provider');
  measure.tried(me, 'some-new-provider', 'connected');
  measure.tried(me, 'claude', 'connected');                     // nobody was at it: an account that is there already
  await settled();
  assert.deepEqual(of(me).map((e) => [e.event, e.properties.provider, e.properties.outcome, e.properties.platform]), [['ai_account_tried', 'chatgpt', 'connected', 'web'], ['ai_account_tried', 'antigravity', 'failed', 'other'], ['ai_account_tried', 'other', 'connected', 'other']]);
});

// ---------- what leaves, and what never does ----------

test('an event as it arrives: the uuid, and nothing that says who it is', async () => {
  const me = somebody();
  measure.say(session(me), 'beetle_opened', { notices: 'on' }, req(IPHONE));
  await settled();
  const [e] = of(me);
  assert.deepEqual(Object.keys(e).sort(), ['arrived', 'distinct_id', 'event', 'options', 'properties', 'timestamp', 'uuid']);
  assert.deepEqual(e.properties, { platform: 'ios', version: '1.4.0', account: 'individual', who: 'person', on_day: measure.dayOf(KOLKATA), list: LIST, notices: 'on', $geoip_disable: true });
  assert.deepEqual(e.options, { process_person_profile: true });
  const owner = somebody({ id: 'c:owner' });
  measure.say(owner, 'beetle_opened', { notices: 'on' }, WEB);
  await settled();
  assert.equal(of(owner)[0].properties.who, 'team');
  assert.ok(!('version' in of(owner)[0].properties));
});

test('a whole life: nothing with a mark in it, no id and no address ever arrives', async () => {
  const me = { ...somebody({ told: false }), id: 'c:markhandle.markorg', display_name: 'MARK Name', pfp_url: 'https://x.test/MARK.png', timezone: 'Asia/Tokyo' };
  const s = { ...session(me), sid: 'MARKSID', tokens: { access_token: 'MARKTOKEN' } };
  const from = req(WEB, { referer: 'https://mail.markcompany.test/MARK?q=MARK', cookie: 'beetle_sid=MARK', 'x-forwarded-for': '203.0.113.9' });
  measure.know({ routes: ['POST /api/silicons/:h/chat', 'GET /api/silicons/:h'], pages: ['/', '/guides/call-your-agent'], features: async () => ['chats', 'voice', 'health', 'where', 'places'] });
  measure.page(from, '/');
  measure.page(from, '/guides/MARK');
  measure.add('sign_in_steps', { step: 'started', door: measure.door('/guides/MARK'), platform: 'web' });
  measure.arrived(me, { door: measure.door('/#/join/MARKTOKEN'), told: measure.NOTICE, req: from });
  measure.fromWindow(me, { event: 'setup_step_seen', step: 'connect' }, from);
  measure.trying(s, 'claude', from);
  measure.tried(s, 'claude', 'connected');
  measure.say(s, 'silicon_started', { outcome: 'failed', stage: 'apps', source: 'form', took: measure.took(61000) }, from);
  measure.wrote(s, { chat: 's:markscout|c:markhandle', whose: 'own' }, from);
  measure.working('s:markscout|c:markhandle');
  measure.answered('s:markscout|c:markhandle', { provider: 'claude' });
  measure.wrote(s, { chat: 's:markscout|c:markhandle', whose: 'own' }, from);
  measure.answered('s:markscout|c:markhandle', { outcome: 'failed', reason: 'limit', provider: 'claude' });
  measure.opened(s, { notices: 'off' }, from);
  measure.say(s, 'call_ended', { how: 'answered', whom: 'silicon', minutes: measure.minutes(70000) }, from);
  measure.fromWindow(me, { event: 'app_broke', kind: 'error', place: 'app.js:120', build: '0123456789ab' }, from);
  measure.fromWindow(me, { event: 'app_broke', kind: 'error', place: 'app.js:120', message: 'MARK is not defined' }, from);
  measure.fromWindow(me, { event: 'app_broke', kind: 'error', place: 'MARK.js:120' }, from);
  measure.say(s, 'invite_made', { what: 'silicon' }, from);
  measure.request('POST /api/silicons/:h/chat', { status: 500, code: 'MARK said no', ms: 20, who: s });
  measure.request('GET /api/silicons/:h', { status: 200, ms: 1500, who: s });
  measure.request('GET /api/silicons/:h', { status: 403, code: 'not_member', ms: 5, who: s });
  await pause(20);
  measure.sendSums();
  await settled();
  const all = ph.everything();
  assert.ok(!/mark/i.test(all), all.match(/.{60}mark.{40}/i)?.[0]);
  assert.ok(!/c:|si:|@|203\.0|https?:/.test(all), all.match(/.{40}(c:|si:|@|203\.0|https?:).{40}/)?.[0]);
  assert.deepEqual(of(me).map((e) => e.event).sort(), ['ai_account_tried', 'answer_failed', 'app_broke', 'beetle_opened', 'call_ended', 'features_used', 'invite_made', 'setup_step_seen', 'signed_in', 'silicon_started', 'silicon_talked']);
  assert.deepEqual(of(me, 'features_used')[0].properties.features, ['chats', 'places', 'voice']);
  assert.deepEqual([of(me, 'signed_in')[0].properties.door, of(me, 'signed_in')[0].properties.account], ['invite', 'guest']);
  // The sums are nobody's: no person in PostHog, and another id each time.
  const sums = ph.events.filter((e) => EVENTS[e.event].sum);
  assert.ok(sums.length >= 7 && sums.every((e) => e.options.process_person_profile === false && e.distinct_id !== me.uuid && e.properties.times >= 1 && !('who' in e.properties)));
  assert.equal(new Set(sums.map((e) => e.distinct_id)).size, sums.length);
  const bad = sums.filter((e) => e.event === 'requests').map(({ properties: p }) => [p.result, p.speed, p.route, p.code]).sort();
  assert.deepEqual(bad, [['broken', 'quick', 'POST /api/silicons/:h/chat', 'other'], ['ok', 'slow', 'GET /api/silicons/:h', undefined], ['refused', 'quick', 'all', undefined]]);
  assert.deepEqual(sums.filter((e) => e.event === 'site_pages').map(({ properties: p }) => [p.page, p.source]).sort(), [['/', 'other_site'], ['other', 'other_site']]);
});

// ---------- told first ----------

test('nothing about anybody before they were shown the notice; an app that is behind doesn’t count', async () => {
  const me = somebody({ told: false });
  const s = session(me);
  measure.say(s, 'beetle_opened', { notices: 'on' }, IPHONE);
  measure.wrote(s, { chat: 'a' });
  measure.answered('a');
  measure.add('answers', { outcome: 'answered', provider: 'claude', took: 'under_5s' }, { who: s });
  assert.deepEqual([measure.stateOf(me).told, measure.stateOf(me).counts, measure.stateOf(me).window], [false, true, false]);
  measure.told(me, measure.NOTICE - 1);
  measure.say(s, 'beetle_opened', { notices: 'on' }, IPHONE);
  measure.told(me, measure.NOTICE + 1);
  measure.say(s, 'beetle_opened', { notices: 'on' }, IPHONE);
  measure.sendSums();
  await settled();
  assert.deepEqual(of(me), []);
  measure.told(me, measure.NOTICE);
  measure.say(s, 'beetle_opened', { notices: 'on' }, IPHONE);
  await settled();
  assert.deepEqual(of(me).map((e) => e.event), ['beetle_opened'], 'what was before is not told later');
});

test('a first sign-in waits for the notice, and is then said as of when it was', async () => {
  const me = somebody({ told: false });
  const at = Date.now();
  measure.arrived(me, { door: 'guides', req: req(IPHONE) });
  await pause(30);
  assert.deepEqual(of(me), []);
  measure.told(me, measure.NOTICE);
  await settled();
  const [e, ...more] = of(me);
  assert.equal(more.length, 0);
  assert.deepEqual([e.event, e.properties.visit, e.properties.door, e.properties.platform, e.properties.version], ['signed_in', 'first', 'guides', 'ios', '1.4.0']);
  assert.ok(Math.abs(Date.parse(e.timestamp) - at) < 25);
  measure.arrived(me, { door: 'get', req: req(WEB) });
  await settled();
  assert.deepEqual(of(me).map((x) => x.properties.visit), ['first', 'again']);
  // Somebody who is told only days later: their first sign-in is not made up afterwards.
  const late = somebody({ told: false });
  measure.arrived(late, { door: 'home', req: req(WEB) });
  people.get(late.uuid).came.at -= 25 * 3600e3;
  measure.told(late, measure.NOTICE);
  // And whoever was here before any of this is not new.
  const old = somebody({ id: 'c:old' });
  measure.arrived(old, { door: 'home', told: measure.NOTICE, req: req(WEB) });
  await settled();
  assert.deepEqual([of(late).length, of(old)[0].properties.visit], [0, 'again']);
});

test('BEETLE_POSTHOG_FROM: nothing from before it, and nothing at all when it can’t be read', async () => {
  const me = somebody();
  const s = session(me);
  const tomorrow = new Date(Date.now() + 24 * 3600e3);
  setup({ from: tomorrow.toISOString().slice(0, 10) });
  measure.say(s, 'beetle_opened', { notices: 'on' }, WEB);
  measure.add('sign_in_steps', { step: 'started', door: 'home', platform: 'web' });
  measure.sendSums();
  assert.equal(measure.health().waiting, 0);
  const state = measure.stateOf(me);
  assert.deepEqual([state.counts, state.from, state.window], [true, `${tomorrow.toISOString().slice(0, 10)}T00:00:00.000Z`, false], 'people can be told beforehand, with the day');
  const { error } = console;
  console.error = () => {};
  try { setup({ from: 'next week' }); } finally { console.error = error; }
  measure.say(s, 'beetle_opened', { notices: 'on' }, WEB);
  assert.deepEqual([measure.health().waiting, measure.stateOf(me).counts], [0, false]);
  setup({ from: '2027-01-01' });
  measure.say(s, 'beetle_opened', { notices: 'on' }, WEB);
  await settled();
  assert.equal(of(me).length, 1);
  assert.deepEqual([measure.fromOf(''), measure.fromOf('2027-02-01T09:00+01:00'), measure.fromOf('1.2.2027')], [0, Date.UTC(2027, 1, 1, 8), Infinity]);
  setup();
});

// ---------- once means once ----------

test('once a day is their day, also over midnight and over a restart', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2027, 0, 10, 18, 20) });                 // 23:50 in Kolkata, on a Sunday
  const me = somebody();
  const s = session(me);
  const talk = () => { measure.wrote(s, { chat: 'b' }, WEB); measure.answered('b', { provider: 'claude' }); };
  const day = measure.dayOf(KOLKATA);
  assert.equal(day, Math.floor(Date.UTC(2027, 0, 10) / 864e5));
  talk(); talk();
  measure.wrote(s, { chat: 'g', way: 'group' }, WEB);
  measure.answered('g');
  t.mock.timers.setTime(Date.UTC(2027, 0, 10, 18, 40));                                          // 00:10 on Monday there; still the 10th in UTC
  talk(); talk();
  await measure.flush();
  assert.deepEqual(of(me).map((e) => [e.properties.way, e.properties.on_day]), [['chat', day], ['group', day], ['chat', day + 1]]);
  // A restart: what was said already is known from the file, and if it were not, the event would have the same uuid.
  people.flush();
  const file = path.join(data, 'records', 'people', `${me.uuid}.json`);
  const kept = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(kept.marks['silicon_talked|chat'], `d${day + 1}`);
  const ids = of(me).map((e) => e.uuid);
  people.get(me.uuid).marks = {};
  talk();
  await measure.flush();
  assert.equal(of(me).length, 3, 'PostHog drops the double');
  assert.ok(ph.requests.at(-1).events.every((id) => ids.includes(id)));
});

test('once an hour for each reason, once a week for the features, once ever for a step', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2027, 0, 11, 6, 30) });
  const me = somebody({ told: false });
  measure.arrived(me, { door: 'home', told: measure.NOTICE, req: req(WEB) });
  const fail = (reason) => { measure.wrote(me, { chat: 'c' }, WEB); measure.answered('c', { outcome: 'failed', reason, provider: 'claude' }); };
  fail('limit'); fail('limit'); fail('signed_out');
  t.mock.timers.tick(40 * 60e3);
  fail('limit');
  measure.know({ features: async () => ['chats'] });
  for (const days of [0, 1, 1, 5]) { t.mock.timers.tick(days * 864e5); measure.opened(me, {}, WEB); await new Promise((r) => { setImmediate(r); }); }
  for (const step of ['welcome', 'welcome', 'connect']) measure.fromWindow(me, { event: 'setup_step_seen', step }, req(WEB));
  measure.wrote(me, { chat: 'c' }, WEB);
  measure.answered('c');
  assert.equal(measure.fromWindow(me, { event: 'setup_step_seen', step: 'first_chat' }, req(WEB)), 'not_new', 'never after the first answer');
  await measure.flush();
  const count = (name) => of(me, name).length;
  assert.deepEqual([count('answer_failed'), count('beetle_opened'), count('features_used'), count('setup_step_seen')], [3, 4, 2, 2]);
});

// ---------- off ----------

test('off is off on every device, deletes what was there, and on again begins from nothing', async () => {
  const me = somebody();
  const s = session(me);
  measure.say(s, 'beetle_opened', { notices: 'on' }, WEB);
  measure.say(s, 'invite_made', { what: 'group' }, WEB);
  await settled();
  const before_ = of(me).map((e) => e.uuid);
  assert.equal(before_.length, 2);
  measure.say(s, 'invite_made', { what: 'silicon' }, WEB);          // still waiting when they turn it off
  measure.wrote(s, { chat: 'd' });
  measure.turn(me, false);
  assert.deepEqual([measure.stateOf(me).on, measure.stateOf(me).window], [false, false]);
  const other = { ...session({ ...me }), sid: 'another device' };
  measure.say(other, 'beetle_opened', { notices: 'on' }, IPHONE);
  measure.answered('d');
  measure.told(me, measure.NOTICE);                                // a page shows the notice late: it changes nothing
  measure.add('answers', { outcome: 'answered', provider: 'claude', took: 'longer' }, { who: s });
  measure.sendSums();
  await ph.until(() => ph.deletes.filter((d) => d.ids.includes(me.uuid)).length === 2, 'being asked twice to delete');
  assert.ok(ph.deletes.every((d) => d.events));
  assert.deepEqual(of(me), []);
  assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(path.join(data, 'records', 'people', `${me.uuid}.json`), 'utf8'))).sort(), ['again', 'id', 'off', 'since', 'uuid']);
  await ph.until(() => !measure.health().toDelete, 'the deleting to be done');
  measure.turn(me, true);
  measure.say(s, 'beetle_opened', { notices: 'on' }, WEB);
  await settled();
  assert.equal(of(me).length, 1);
  assert.ok(!before_.includes(of(me)[0].uuid), 'another uuid: the old one is deleted over there');
});

test('a deletion is kept until PostHog said yes, over a restart; who was never sent is not made known there', async () => {
  const me = somebody();
  measure.say(me, 'beetle_opened', { notices: 'on' }, WEB);
  await settled();
  ph.deleting = false;
  measure.turn(me, false);
  await pause(60);
  assert.equal(measure.health().toDelete, 1);
  setup();                                                       // Beetle starts again
  ph.deleting = true;
  measure.start();
  await ph.until(() => !of(me).length, 'the deletion');
  // Turned on again while that goes on: nothing is sent that the second asking would take with it.
  measure.turn(me, true);
  measure.say(me, 'beetle_opened', { notices: 'on' }, WEB);
  await ph.until(() => !measure.health().toDelete, 'the second asking');
  assert.deepEqual(of(me), []);
  const never = somebody({ told: false });
  const had = ph.deletes.length;
  measure.turn(never, false);
  await pause(60);
  assert.equal(ph.deletes.length, had);
});

test('without a key for deleting, nothing more is sent about them and the promise waits', async () => {
  const me = somebody();
  measure.say(me, 'beetle_opened', { notices: 'on' }, WEB);
  await settled();
  const lines = [];
  setup({ deleteKey: '', log: (x) => lines.push(x) });
  measure.turn(me, false);
  measure.turn(me, true);
  measure.say(me, 'beetle_opened', { notices: 'on' }, WEB);
  await pause(50);
  assert.deepEqual([measure.health().canDelete, measure.health().toDelete, of(me).length, lines.length], [false, 1, 1, 1]);
  setup();
  measure.start();
  await ph.until(() => !measure.health().toDelete, 'the deletion');
});

test('an organization’s owner turns it off for everyone in it', async () => {
  const org = crypto.randomUUID();
  const me = somebody();
  measure.say(me, 'beetle_opened', { notices: 'on' }, WEB);
  await settled();
  people.get(me.uuid).org = org;                                  // as whose() will say once there are organizations
  measure.turnOrg(org, false);
  assert.equal(people.orgIsOff(org), true);
  await ph.until(() => !of(me).length, 'the deletion');
  measure.turnOrg(org, true);
  assert.equal(people.orgIsOff(org), false);
  await ph.until(() => !measure.health().toDelete, 'the deletion to end');
});

test('who has not been here for a year is deleted there', async (t) => {
  const me = somebody();
  measure.say(me, 'beetle_opened', { notices: 'on' }, WEB);
  await settled();
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 366 * 864e5 });
  const other = somebody();
  measure.say(other, 'beetle_opened', { notices: 'on' }, WEB);
  assert.equal(people.get(me.uuid).gone, true);
  assert.equal(people.get(other.uuid).gone, undefined);
  t.mock.timers.reset();
  fs.rmSync(path.join(data, 'measure', 'deletes.json'), { force: true });
  setup();
});

// ---------- from a window ----------

test('a window may say only what is its to say, twenty times a minute, and nothing in Europe', async () => {
  const me = somebody();
  const from = req(IPHONE);
  const say = (body, who = me) => measure.fromWindow(who, body, from);
  assert.equal(say({ event: 'silicon_talked', way: 'chat', whose: 'own' }), 'refused');
  assert.equal(say({ event: 'call_ended', how: 'answered', whom: 'people', minutes: '0' }), 'refused');
  assert.equal(say({ event: 'call_ended', how: 'failed', whom: 'people', minutes: '0', why: 'no_microphone' }), 'sent');
  assert.equal(say({ event: 'app_broke', kind: 'crash', place: 'running', platform: 'web' }), 'refused');
  assert.equal(say({ event: 'app_broke', kind: 'crash', place: 'running' }), 'sent');
  for (const body of [null, 'text', [], { event: {} }, { event: '__proto__' }, {}]) assert.equal(say(body), 'refused');
  let last;
  for (let i = 0; i < 15; i += 1) last = say({ event: 'app_broke', kind: 'crash', place: 'start' });
  assert.equal(last, 'too_often');
  await settled();
  assert.deepEqual(of(me).map((e) => [e.event, e.properties.platform, e.properties.version]), [['call_ended', 'ios', '1.4.0'], ['app_broke', 'ios', '1.4.0'], ['app_broke', 'ios', '1.4.0']]);
  for (const timezone of ['Europe/Berlin', 'Europe/London', 'Atlantic/Reykjavik', 'America/Martinique', 'UTC', 'Etc/GMT+5', 'GMT', '', null, 'nonsense']) {
    const them = somebody({ timezone });
    assert.equal(measure.stateOf(them).window, false, timezone);
    assert.equal(say({ event: 'app_broke', kind: 'crash', place: 'start' }, them), 'in_europe', timezone);
    measure.say(them, 'beetle_opened', { notices: 'on' }, WEB);     // what the server knows by itself is not a window's
    people.flush();
    const kept = fs.readFileSync(path.join(data, 'records', 'people', `${them.uuid}.json`), 'utf8');
    assert.ok(!timezone || !kept.includes(timezone), 'their zone is not written down');
  }
  for (const timezone of [KOLKATA, 'America/New_York', 'Africa/Lagos', 'Australia/Sydney', 'Pacific/Auckland']) assert.equal(measure.stateOf(somebody({ timezone })).window, true, timezone);
});

test('the addresses: what a page is told, off, on and shown', async () => {
  const routes = {};
  measure.register((method, at, fn) => { routes[`${method} ${at}`] = fn; });
  assert.deepEqual(Object.keys(routes), ['GET /api/measure', 'PUT /api/measure', 'POST /api/measure']);
  const me = somebody({ told: false });
  const s = session(me);
  assert.deepEqual(routes['GET /api/measure']({ session: s }), { counts: true, on: true, by: 'you', told: false, notice: 1, from: null, window: false });
  assert.equal(people.get(me.uuid), null, 'looking writes nothing down');
  assert.equal(routes['PUT /api/measure']({ session: s, body: { shown: 1 } }).window, true);
  assert.equal(routes['PUT /api/measure']({ session: s, body: { on: false } }).on, false);
  assert.equal(routes['PUT /api/measure']({ session: s, body: { on: true } }).on, true);
  for (const body of [{}, { on: 'no' }, null]) assert.throws(() => routes['PUT /api/measure']({ session: s, body }), /Say/);
  assert.deepEqual(routes['POST /api/measure']({ session: s, body: { event: 'nonsense' }, req: req(WEB) }), { ok: true });
});

// ---------- who waits for an answer ----------

test('answers: answered, stopped, failed, silent, and a silicon that speaks by itself', async () => {
  const sum = async () => { measure.sendSums(); await settled(); const got = ph.events.filter((e) => e.event === 'answers').map((e) => [e.properties.outcome, e.properties.reason || null, e.properties.provider, e.properties.times]); ph.events = ph.events.filter((e) => e.event !== 'answers'); return got; };
  await sum();
  const me = somebody();
  const now = Date.now();
  measure.answered('nobody wrote here');
  measure.wrote(me, { chat: 'e', provider: 'claude' });
  measure.wrote(me, { chat: 'e' });
  measure.answered('e');
  measure.wrote(me, { chat: 'e', provider: 'claude' });
  measure.answered('e', { outcome: 'stopped' });
  measure.wrote(me, { chat: 'e', provider: 'codex' });
  measure.answered('e', { outcome: 'failed', reason: 'error' });
  assert.deepEqual(await sum(), [['answered', null, 'claude', 1], ['stopped', null, 'claude', 1], ['failed', 'error', 'chatgpt', 1]]);
  // Ten minutes without a step: silent, once. If an answer comes after all, they talked.
  measure.wrote(me, { chat: 'f', whose: 'shared', provider: 'claude' });
  measure.wrote(me, { chat: 'h', way: 'group' });
  measure.lookAtWaits(now + 9 * 60e3);
  assert.deepEqual(await sum(), []);
  measure.lookAtWaits(now + 11 * 60e3);
  measure.lookAtWaits(now + 12 * 60e3);
  assert.deepEqual(await sum(), [['silent', 'silent', 'claude', 1]]);
  const talked = of(me, 'silicon_talked').length;
  measure.answered('f');
  measure.answered('h');
  assert.deepEqual(await sum(), []);
  assert.equal(of(me, 'silicon_talked').length, talked, 'once a day; and a group forgets who wrote ten minutes ago');
  // Our own answers are not in the sum.
  const owner = somebody({ id: 'c:owner' });
  measure.wrote(owner, { chat: 'i' });
  measure.answered('i');
  assert.deepEqual(await sum(), []);
  // Everyone who wrote in a group just now is answered by the one answer.
  const [a, b] = [somebody(), somebody()];
  for (const x of [a, b]) measure.wrote(x, { chat: 'j', way: 'group', whose: 'shared' });
  measure.answered('j');
  await settled();
  assert.deepEqual([of(a)[0].properties.way, of(b)[0].properties.whose], ['group', 'shared']);
});

test('signing in to an AI account that never ends was left', async () => {
  const me = somebody();
  measure.trying(me, 'claude', WEB, { within: 10 });
  await pause(30);
  measure.tried(me, 'claude', 'connected');
  await settled();
  assert.deepEqual(of(me).map((e) => e.properties.outcome), ['left']);
});

test('the site: robots and whoever asks not to be tracked are not counted; a source is one word', () => {
  const source = (referer) => measure.source(req(WEB, { referer }));
  assert.deepEqual(['https://www.google.co.in/search?q=secret', 'https://gemini.google.com/app', 'https://chatgpt.com/', 'https://t.co/x', 'https://beetle.test/guides', 'https://news.example/', undefined, 'nonsense', 'https://notgoogle.com/'].map(source),
    ['search', 'ai', 'ai', 'social', 'beetle', 'other_site', 'direct', 'direct', 'other_site']);
  setup({ show: false });
  measure.know({ pages: ['/'] });
  for (const more of [{ dnt: '1' }, { 'sec-gpc': '1' }, { 'sec-purpose': 'prefetch;prerender' }]) measure.page(req(WEB, more), '/');
  for (const agent of ['Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)', 'curl/8', '', 'Mozilla/5.0 (compatible; GPTBot/1.2)', 'Mozilla/5.0 HeadlessChrome/140']) measure.page(req(agent), '/');
  measure.page({ ...req(WEB), method: 'HEAD' }, '/');
  measure.sendSums();
  assert.equal(measure.health().waiting, 0);
  assert.deepEqual(['/', '/guides/x', '/blog/y', '/power-users', '/all-features.md', '/get', '/#/join/abc', '#/s/scout', 'app', '/signin', '/about', undefined].map(measure.door),
    ['home', 'guides', 'blog', 'power_users', 'all_features', 'get', 'invite', 'invite', 'app', 'other', 'about', 'other']);
  assert.deepEqual([measure.from(IPHONE), measure.from(WEB), measure.from('SiliconDM/3'), measure.from(null)], [{ platform: 'ios', version: '1.4.0' }, { platform: 'web' }, { platform: 'other' }, { platform: 'other' }]);
  assert.deepEqual(['BeetleMac/1.4.0 (x)', 'BeetleMac/1.4.0-secret (x)', 'BeetleWindows/1.3.0', 'BeetleMac/x'].map((a) => measure.from(a).version), ['1.4.0', '1.4.0', '1.3.0', undefined]);
});

// ---------- sending: never in the way ----------

const event = (id = crypto.randomUUID()) => ({ event: 'beetle_opened', uuid: crypto.randomUUID(), distinct_id: id, timestamp: new Date().toISOString(), person: true, properties: {} });
const client = (more = {}) => connect({ token: ph.token, sendUrl: ph.url, url: ph.url, project: ph.project, deleteKey: ph.key, dir: fs.mkdtempSync(path.join(data, 'queue-')), log: () => {}, ...quick, ...more });

test('a PostHog that is slow, silent, broken, full or gone: nothing waits and nothing fails', async () => {
  const gone = await createPosthog();
  await gone.close();
  for (const mode of ['slow', 'silent', 'broken', 'busy', 'full', 'refuse', 'odd', 'gone']) {
    ph.mode = mode === 'gone' ? 'ok' : mode;
    setup(mode === 'gone' ? { sendUrl: gone.url } : {});
    const s = session(somebody());
    const began = performance.now();
    for (let i = 0; i < 500; i += 1) { measure.wrote(s, { chat: `k${i}` }, WEB); assert.equal(measure.answered(`k${i}`), undefined); measure.say(s, 'invite_accepted', { what: 'group' }, WEB); }
    const each = (performance.now() - began) / 1500;
    assert.ok(each < 0.5, `${mode}: ${each.toFixed(3)} ms for each`);
    await pause(30);
    await measure.close(0);
    fs.rmSync(path.join(data, 'measure', 'queue.jsonl'), { force: true });
  }
  ph.mode = 'ok';
  setup();
});

test('what comes back: again with the same ids, and never twice', async () => {
  ph.events = [];
  const c = client();
  const all = [event(), event(), event()];
  ph.mode = 'broken';
  const from = ph.requests.length;
  for (const e of all) c.send(e);
  await ph.until(() => ph.requests.length >= from + 3, 'three tries');
  ph.mode = 'ok';
  await ph.until(() => c.state().sent === 3, 'the events');
  const tries = ph.requests.slice(from);
  assert.equal(new Set(tries.map((r) => r.id)).size, 1, 'one request id for all tries');
  assert.deepEqual(tries.map((r) => r.attempt), tries.map((_, i) => i + 1));
  assert.ok(tries[2].at - tries[0].at >= 60, 'longer each time');
  // Only those PostHog asks for again go again.
  const [good, again, bad] = [event(), event(), event()];
  let asked = 0;
  ph.results = (e) => { if (e.uuid === bad.uuid) return 'drop'; if (e.uuid === again.uuid) { asked += 1; return asked < 3 ? 'retry' : 'ok'; } return 'ok'; };
  const was = ph.requests.length;
  for (const e of [good, again, bad]) c.send(e);
  await ph.until(() => c.state().sent === 5, 'the second three');
  assert.deepEqual(ph.requests.slice(was).map((r) => r.events), [[good.uuid, again.uuid, bad.uuid], [again.uuid], [again.uuid]]);
  assert.deepEqual([c.state().dropped, c.state().waiting, ph.events.length], [1, 0, 5]);
  await c.close(0);
});

test('a hundred at a time, one request at a time, five thousand at most', async () => {
  ph.events = [];
  const from = ph.requests.length;
  const c = client({ every: 5000 });
  ph.mode = 'slow';
  ph.slow = 15;
  for (let i = 0; i < 250; i += 1) c.send(event());
  await ph.until(() => c.state().sent === 200, 'two hundred');
  const sent = ph.requests.slice(from);
  assert.deepEqual(sent.map((r) => r.events.length), [100, 100], 'fifty wait for their time');
  assert.ok(sent[1].at - sent[0].at >= 14, 'not two at once');
  await c.close(0);
  ph.mode = 'silent';
  const full = client({ most: 50, every: 5000 });
  const all = Array.from({ length: 60 }, () => event());
  for (const e of all) full.send(e);
  assert.deepEqual([full.state().waiting, full.state().dropped], [50, 10]);
  await full.close(0);
});

test('a plan that is used up, and a key that is refused: let go, and quiet', async () => {
  for (const [mode, tries] of [['full', 1], ['refuse', 2]]) {
    ph.mode = mode;
    const c = client({ whenFull: 60000 });
    const from = ph.requests.length;
    c.send(event());
    await ph.until(() => c.state().dropped === 1, mode);
    c.send(event());
    await pause(60);
    assert.equal(ph.requests.length - from, tries, mode);
    await c.close(0);
  }
  ph.mode = 'busy';
  ph.after = 0.2;
  const c = client();
  const from = ph.requests.length;
  c.send(event());
  await ph.until(() => ph.requests.length > from, 'the first try');
  await pause(120);
  assert.equal(ph.requests.length, from + 1, 'Retry-After is waited for');
  ph.mode = 'ok';
  await ph.until(() => c.state().sent === 1, 'the event');
  await c.close(0);
});

test('Beetle stops: a moment for what is left, and the rest goes after the next start', async () => {
  const dir = fs.mkdtempSync(path.join(data, 'stop-'));
  const first = client({ dir, every: 60000 });
  const e = event();
  first.send(e);
  await first.close(1000);
  assert.ok(ph.events.some((x) => x.uuid === e.uuid), 'sent as it stopped');
  ph.mode = 'silent';
  const second = client({ dir, every: 1, answerIn: 5000 });
  const late = [event(), event()];
  for (const x of late) second.send(x);
  await pause(30);
  const began = Date.now();
  await second.close(100);
  assert.ok(Date.now() - began < 400);
  const file = path.join(dir, 'queue.jsonl');
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  ph.mode = 'ok';
  const third = client({ dir });
  third.start();
  await ph.until(() => late.every((x) => ph.events.some((y) => y.uuid === x.uuid)), 'what was left');
  assert.ok(!fs.existsSync(file));
  await third.close(0);
});

test('nothing happens: no request and no timer', async () => {
  const before_ = ph.calls;
  const timers = () => process.getActiveResourcesInfo().filter((x) => x === 'Timeout').length;
  const c = client();
  const had = timers();
  c.start();
  await pause(60);
  assert.equal(ph.calls, before_);
  assert.ok(timers() <= had);
  await c.close();
});

// ---------- where nothing may be sent ----------

test('no token, or dev mode with a real address: no request at all; BEETLE_MEASURE_SHOW prints', async () => {
  const script = `
    const http = await import('node:http');
    const asked = [];
    globalThis.fetch = async (url) => { asked.push(String(url)); return new Response('{}'); };
    const measure = await import('./server/measure.js');
    measure.start();
    const me = { uuid: '00000000-0000-4000-8000-0000000000aa', id: 'c:mark', timezone: 'Asia/Kolkata' };
    measure.told(me, 1);
    measure.say(me, 'beetle_opened', { notices: 'on' }, 'BeetleMac/1.4.0 (x)');
    measure.add('sign_in_steps', { step: 'started', door: 'home', platform: 'web' });
    await measure.flush();
    await measure.close();
    console.log(JSON.stringify({ asked, state: measure.stateOf(me), on: measure.health().on }));`;
  const run = (env) => new Promise((resolve) => {
    const dir = fs.mkdtempSync(path.join(data, 'quiet-'));
    const child = spawn(process.execPath, ['--input-type=module', '-e', script], { cwd: root, env: { PATH: process.env.PATH, HOME: dir, BEETLE_DATA: dir, BEETLE_OPEN: '1', ...env } });
    let out = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { out += d; });
    child.on('close', () => { const lines = out.trim().split('\n'); try { resolve({ ...JSON.parse(lines.pop()), lines }); } catch { throw new Error(out); } });
  });
  const [none, dev, shown, live, standin] = await Promise.all([
    run({}), run({ BEETLE_DEV: '1', BEETLE_POSTHOG_TOKEN: 'phc_x' }), run({ BEETLE_DEV: '1', BEETLE_MEASURE_SHOW: '1' }),
    run({ BEETLE_POSTHOG_TOKEN: 'phc_x' }), run({ BEETLE_DEV: '1', BEETLE_POSTHOG_TOKEN: ph.token, BEETLE_POSTHOG_SEND_URL: ph.url }),
  ]);
  assert.deepEqual([none.asked, none.on, none.state.counts], [[], false, false]);
  assert.deepEqual([dev.asked, dev.on, dev.state.counts], [[], false, false]);
  assert.deepEqual([shown.asked, shown.on, shown.state.counts], [[], false, true]);
  assert.match(shown.lines.join('\n'), /\[measure\] beetle_opened \{.*"notices":"on"/);
  assert.ok(!/c:mark/.test(shown.lines.join('\n')));
  assert.equal(live.asked[0], 'https://us.i.posthog.com/i/v1/analytics/events', 'the same lines do send on a live server with a token');
  assert.equal(standin.asked[0], `${ph.url}/i/v1/analytics/events`);
});

test('health and where are features, and are never told', () => {
  for (const id of ['health', 'where']) assert.ok(features.ids().includes(id), `${id} is no feature any more: look whether another one took its place, and keep it out too`);
});

test('Silicon’s own project id and key are written down nowhere', () => {
  const look = ['server', 'web', 'docs', 'tools', 'test'].flatMap((d) => fs.readdirSync(path.join(root, d), { recursive: true }).map((f) => path.join(root, d, String(f)))).filter((f) => /\.(js|mjs|md|html|json)$/.test(f));
  for (const f of look) { const text = fs.readFileSync(f, 'utf8'); assert.ok(!/ph[cxs]_[A-Za-z0-9]{20,}/.test(text), f); }
});

// ---------- the dashboards ----------

test('the dashboards: made from the document, and a second time nothing changes', async () => {
  const script = await import('../tools/dev/posthog-dashboards.js');
  const doc = script.read();
  assert.deepEqual([doc.pages.length, Object.keys(doc.queries).length], [5, 20]);
  const shown = new Set(doc.pages.flatMap((p) => p.queries));
  assert.deepEqual(Object.keys(doc.queries).filter((q) => !shown.has(q)), ['blocked_today'], 'every query is on a page, but the one that is only the admin panel’s');
  const given = { url: ph.url, project: ph.project, key: ph.key };
  const count = (done) => done.reduce((c, [what]) => ({ ...c, [what]: (c[what] || 0) + 1 }), {});
  // Looking changes nothing.
  assert.deepEqual(count(await script.apply(given)), { made: 30, 'no limit': 4 });
  assert.equal(ph.writes, 0);
  const limits = { answers_failed: 1, requests_broken: 2, signed_out: 3, sign_ins_failed: 4 };
  assert.deepEqual(count(await script.apply({ ...given, limits, write: true })), { made: 34 });
  assert.deepEqual([ph.dashboards.size, ph.insights.size, ph.alerts.size, ph.writes], [5, 24, 5, 34]);
  const weeks = [...ph.insights.values()].find((i) => i.name === 'Regulars by week');
  assert.equal(weeks.query.source.query, doc.queries.regulars_weeks.trim(), 'word for word');
  assert.deepEqual([weeks.query.display, weeks.query.chartSettings.xAxis.column], ['ActionsLineGraph', 'week']);
  assert.equal(ph.dashboards.get(weeks.dashboards[0]).name, '1. Do people stay?');
  // Every column a chart shows is one its query answers.
  for (const { query } of ph.insights.values()) for (const c of [query.chartSettings?.xAxis, ...(query.chartSettings?.yAxis || [])].filter(Boolean)) assert.match(query.source.query, new RegExp(`(AS ${c.column}\\b|^\\s*(SELECT )?${c.column},)`, 'm'));
  const alerts = [...ph.alerts.values()];
  assert.ok(alerts.every((a) => a.subscribed_users[0] === 7 && a.insight.query.display === 'BoldNumber'));
  assert.deepEqual(alerts.map((a) => a.threshold.configuration.bounds), [{ lower: 1 }, { upper: 1 }, { upper: 2 }, { upper: 3 }, { upper: 4 }]);
  // Again, with the limits and without.
  for (const more of [{ limits }, {}]) assert.deepEqual(count(await script.apply({ ...given, ...more, write: true })), { 'as it is': 34 });
  assert.equal(ph.writes, 34);
  // Renamed by hand, arranged by hand, something of somebody else's: all left alone.
  weeks.name = 'Our line';
  ph.insights.set(900, { id: 900, name: 'Mine', description: 'by hand', query: {} });
  assert.deepEqual(count(await script.apply({ ...given, write: true })), { 'as it is': 34 });
  // A query changes, a chart goes from the document, and one limit is another.
  const next = { pages: doc.pages.map((p) => ({ ...p, queries: p.queries.filter((q) => q !== 'volume') })), queries: { ...doc.queries, regulars_weeks: `${doc.queries.regulars_weeks}-- changed\n` } };
  const done = await script.apply({ ...given, doc: next, limits: { signed_out: 9 }, write: true });
  assert.deepEqual(done.filter(([what]) => what !== 'as it is'), [['changed', 'Regulars by week'], ['changed', 'Alert: Accounts whose AI account was signed out'], ['left over', 'Events this month']]);
  assert.match(weeks.query.source.query, /-- changed$/);
  // Somebody deleted a page over there: it is made again, with its charts on it.
  const third = [...ph.dashboards.values()].find((d) => d.name.startsWith('3.'));
  third.deleted = true;
  assert.deepEqual(count((await script.apply({ ...given, doc: next, write: true })).filter(([, name]) => /^(3\. )?Organizations$/.test(name))), { made: 1, changed: 1 });
  assert.equal(ph.dashboards.get([...ph.insights.values()].find((i) => i.name === 'Organizations').dashboards[0]).deleted, undefined);
  await assert.rejects(script.apply({ ...given, key: 'phx_wrong' }), (e) => /401/.test(e.message) && !e.message.includes('phx_wrong'));
  // Many things in the project: all of its pages are read.
  for (let i = 1000; i < 1250; i += 1) ph.insights.set(i, { id: i, name: 'x', description: '', query: {} });
  const was = ph.writes;
  await script.apply({ ...given, doc: next, write: true });
  assert.equal(ph.writes, was);
});

// ---------- the page ----------

const { browser } = await import('../server/interface-shot.js');
const skip = browser() ? false : 'no browser on this machine';
test('the page: the notice is shown once, and only then the page tells where it broke', { skip, timeout: 60000 }, async () => {
  const http = await import('node:http');
  const routes = {};
  measure.register((method, at, fn) => { routes[`${method} ${at}`] = fn; });
  let me = null;
  const asked = [];
  const page = `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width"><link rel="stylesheet" href="/basics.css"><link rel="stylesheet" href="/vendor/phosphor/regular.css"><link rel="stylesheet" href="/styles.css"></head><body><div id="app"></div>
    <script type="module">import * as measure from '/measure.js'; globalThis.measure = measure; await measure.start(() => !!globalThis.call); measure.step('welcome'); globalThis.ready = true;</script></body></html>`;
  const site = http.createServer(async (rq, res) => {
    const parts = [];
    for await (const c of rq) parts.push(c);
    const { pathname } = new URL(rq.url, 'http://x');
    res.setHeader('x-beetle-build', '0123456789ab');
    const route = routes[`${rq.method} ${pathname}`];
    if (route) { const body = parts.length ? JSON.parse(Buffer.concat(parts)) : {}; asked.push([rq.method, body]); res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(route({ session: session(me), body, req: rq }))); return; }
    const file = path.join(root, 'web', pathname);
    if (pathname === '/') { res.setHeader('Content-Type', 'text/html'); res.end(page); return; }
    if (!fs.existsSync(file)) { res.statusCode = 404; res.end(); return; }
    res.setHeader('Content-Type', { '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2' }[path.extname(file)] || 'application/octet-stream');
    res.end(fs.readFileSync(file));
  });
  await new Promise((r) => { site.listen(0, '127.0.0.1', r); });
  const url = `http://127.0.0.1:${site.address().port}/`;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-measure-chrome-'));
  const chrome = spawn(browser(), ['--headless=new', '--no-sandbox', '--remote-debugging-port=0', `--user-data-dir=${dir}`, '--no-first-run', '--window-size=900,600', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  const until = async (what, fn) => { for (let i = 0; i < 100; i += 1) { if (await fn()) return; await pause(100); } assert.fail(`never: ${what}`); };
  try {
    const at = await new Promise((r) => { let e = ''; chrome.stderr.on('data', (d) => { e += d; const m = /ws:\/\/([^/]+)\S+/.exec(e); if (m) r(m[1]); }); });
    const target = (await (await fetch(`http://${at}/json`)).json()).find((x) => x.type === 'page');
    const ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((r) => { ws.onopen = r; });
    let id = 0;
    const waiting = new Map();
    const cdp = (method, params = {}) => new Promise((r) => { id += 1; waiting.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
    ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id) waiting.get(m.id)?.(m.result); };
    const evaluate = async (expression) => (await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result?.value;
    const words = () => evaluate(`document.querySelector('.counted')?.innerText.replace(/\\s+/g, ' ').trim() || ''`);
    const press = (name) => evaluate(`[...document.querySelectorAll('.counted button')].find((b) => b.innerText === ${JSON.stringify(name)}).click()`);
    const open = async (who) => { me = who; asked.length = 0; await cdp('Page.navigate', { url }); await until('the page', () => evaluate('globalThis.ready === true')); };
    const posts = () => asked.filter(([m]) => m === 'POST').map(([, b]) => b);
    await cdp('Page.enable');
    await cdp('Emulation.setFocusEmulationEnabled', { enabled: true });

    await open(somebody({ told: false }));
    assert.equal(await words(), 'Beetle counts how it is used, never what you write. What is counted Turn off OK');
    if (process.env.MEASURE_SHOT) { await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 300, deviceScaleFactor: 2, mobile: true }); fs.writeFileSync(`${process.env.MEASURE_SHOT}-phone.png`, Buffer.from((await cdp('Page.captureScreenshot')).data, 'base64')); await cdp('Emulation.clearDeviceMetricsOverride'); fs.writeFileSync(`${process.env.MEASURE_SHOT}-wide.png`, Buffer.from((await cdp('Page.captureScreenshot')).data, 'base64')); }
    await evaluate(`setTimeout(() => { throw new Error('MARK') })`);
    assert.equal(measure.stateOf(me).told, false, 'not yet: it has only just come up');
    assert.deepEqual(posts(), []);
    await evaluate('globalThis.call = true');
    await until('the notice goes away for a call', async () => !await words());
    await evaluate('globalThis.call = false');
    await until('having been shown it', () => measure.stateOf(me).told);
    assert.ok(await words(), 'it stays until they close it');
    await until('the step they are at', () => posts().length === 1);
    assert.deepEqual(posts(), [{ event: 'setup_step_seen', step: 'welcome' }]);
    await press('OK');
    assert.equal(await words(), '');
    // It breaks: in one of our files, in somebody else's, and with a promise. Each place once.
    await evaluate(`(async () => {
      const at = (file) => window.dispatchEvent(new ErrorEvent('error', { message: 'MARK', filename: file, lineno: 120 }));
      at(location.origin + '/app.js?v=1'); at(location.origin + '/app.js'); at('https://other.example/app.js'); at('chrome-extension://abc/app.js'); at('');
      const e = new Error('MARK'); e.stack = 'Error: MARK\\n    at x (https://cdn.example/lib.js:1:1)\\n    at y (' + location.origin + '/open/links.js:12:3)';
      window.dispatchEvent(new PromiseRejectionEvent('unhandledrejection', { promise: Promise.resolve(), reason: e }));
    })()`);
    await until('both places', () => posts().length >= 3);
    await pause(100);
    assert.deepEqual(posts().slice(1), [{ event: 'app_broke', kind: 'error', place: 'app.js:120', build: '0123456789ab' }, { event: 'app_broke', kind: 'error', place: 'open/links.js:12', build: '0123456789ab' }]);
    await settled();
    assert.deepEqual(of(me, 'app_broke').map((e) => [e.properties.place, e.properties.platform]), [['app.js:120', 'web'], ['open/links.js:12', 'web']]);

    await open(me);
    assert.equal(await words(), '', 'once');
    await open(somebody({ told: false }));
    await press('Turn off');
    await until('turned off', () => !measure.stateOf(me).on);
    await until('the notice is gone', async () => !await words());
    await evaluate(`window.dispatchEvent(new ErrorEvent('error', { filename: location.origin + '/app.js', lineno: 9 })); measure.step('connect');`);
    await pause(100);
    assert.deepEqual(posts(), [], 'then nothing is even asked');
    await open(somebody({ timezone: 'Europe/Paris' }));
    await evaluate(`window.dispatchEvent(new ErrorEvent('error', { filename: location.origin + '/app.js', lineno: 9 }))`);
    await pause(100);
    assert.deepEqual([await words(), posts()], ['', []], 'and nothing in Europe');
    ws.close();
  } finally {
    chrome.kill();
    await new Promise((r) => { if (chrome.exitCode !== null || chrome.signalCode) r(); else chrome.once('exit', r); });
    site.closeAllConnections();
    site.close();
    try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch { /* the system clears its temporary folder */ }
  }
});
