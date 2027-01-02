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
const windows = await import('../server/measure-window.js');
const asking = await import('../server/measure-asking.js');
const { ALWAYS, CAME, DEVICE, EVENTS, KINDS, LIST, MARKS, RECORDS, TURN, isDay } = await import('../server/measure-list.js');
const features = await import('../server/features.js');
const { countryOf } = await import('../server/measure-zones.js');
const { connect } = await import('../server/posthog.js');
const { config } = await import('../server/config.js');
const { browser } = await import('../server/interface-shot.js');

const WEB = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/140 Safari/537.36';
const IPHONE = 'BeetleiOS/1.4.0 (iOS 26.1; iPhone18,1)';
const COLOMBO = 'Asia/Colombo';                 // where somebody is told and not asked first; half past the hour, and never an hour back
let n = 0;
// A new account each time, that passed the age step. They live where they are told, and were, unless `told` is false.
// `answered`: a silicon answered them already.
function somebody({ told = true, answered = false, timezone = COLOMBO, ...more } = {}) {
  n += 1;
  const account = { uuid: crypto.randomUUID(), id: `c:mark-${n}`, kind: 'carbon', display_name: 'Mark Secretname', pfp_url: null, timezone, ...more };
  if (told) measure.shown(account, asking.WORDS, { first: asking.askedFirst([timezone]) });
  if (answered) people.of(account).answered = true;
  return account;
}
const session = (account) => ({ sid: 'x', mode: 'interface', account, tokens: {} });
const req = (agent, more = {}) => ({ method: 'GET', headers: { 'user-agent': agent, host: 'beetle.test', ...more } });
// The addresses as a page or an app asks them. `who`: an account, or null for somebody who is not signed in, whose browser is `jar`.
const routes = {};
windows.register((method, at, fn) => { routes[`${method} ${at}`] = fn; });
function ask(who, method, body, { agent = WEB, headers = {}, query = {}, at = '/api/measure', jar = null } = {}) {
  const cookies = jar && Object.keys(jar).length ? { cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ') } : {};
  const res = { headers: {}, setHeader(k, v) { this.headers[k] = v; }, appendHeader(k, v) { const m = /^(\w+)=([^;]*); (.*)$/.exec(v); assert.equal(k, 'Set-Cookie'); assert.match(m[3], /^Path=\/; HttpOnly; SameSite=Lax; Max-Age=\d+/); if (m[2]) jar[m[1]] = m[2]; else delete jar[m[1]]; } };
  return routes[`${method} ${at}`]({ session: who && session(who), body, query, res, req: { ...req(agent, { 'x-forwarded-for': '198.51.100.1, 203.0.113.9', ...headers, ...cookies }), method, socket: { remoteAddress: '127.0.0.1' } } });
}
const tell = (who, did, more = {}) => ask(who, 'POST', { session: '8b0f1e7e-4f0e-4f5b-9a51-0a1b2c3d4e5f', front: 10, about: { device: 'phone', system: 'ios', zone: who?.timezone }, did, ...more.body }, more);
const pause = (ms) => new Promise((r) => { setTimeout(r, ms); });

let ph;
const quick = { every: 15, again: 30, secondDelete: 40, answerIn: 400 };
const setup = (more = {}) => measure.setup({ token: ph.token, sendUrl: ph.url, url: ph.url, project: ph.project, deleteKey: ph.key, readKey: ph.key, dev: false, strict: true, show: false, place: true, askFirst: 'EEA,GB,CH,IN', from: '', log: () => {}, ...quick, ...more });
const of = (account, name) => ph.events.filter((e) => e.distinct_id === account.uuid && (!name || e.event === name));
// Everything that was said so far has arrived.
async function settled() {
  for (const until = performance.now() + 30e3; performance.now() < until; await pause(5)) if (!measure.health().waiting) return;
  throw new Error('Events still wait.');
}

before(async () => { ph = await createPosthog(); people.ageIs((account) => !account.young); setup(); measure.start(); });
beforeEach(async () => { ph.mode = 'ok'; ph.results = () => 'ok'; ph.deleting = true; });
after(async () => { await measure.close(100); await ph.close(); fs.rmSync(data, { recursive: true, force: true }); setTimeout(() => process.exit(process.exitCode || 0), 50).unref(); });

// ---------- the list ----------

test('the list: every event has a question, and no property holds free text', () => {
  const props = [...Object.values(ALWAYS), ...Object.values(EVENTS).flatMap((e) => Object.values(e.props))];
  for (const p of props) assert.ok(KINDS.includes(p.kind), `${p.kind} is not a kind`);
  const packed = [...Object.values(RECORDS).flatMap(Object.values), ...Object.values(TURN)];
  for (const p of packed) assert.ok(KINDS.includes(p.kind) && p.kind !== 'records', `${p.kind} in a record`);
  assert.deepEqual(KINDS, ['word', 'number', 'amount', 'uuid', 'version', 'build', 'page', 'route', 'code', 'place', 'features', 'name', 'value', 'names', 'pages', 'tally', 'records', 'model', 'language', 'zone', 'site', 'mark'], 'A new kind of value. Could it hold something a person wrote? Then it may not be added.');
  for (const [name, e] of Object.entries(EVENTS)) {
    assert.match(name, /^[a-z]+(_[a-z]+)+$|^answers$|^requests$/);
    assert.ok(e.asks.endsWith('?') && e.about.length > 10, `${name} answers no question`);
    for (const p of Object.values(e.props)) if (p.kind === 'word') assert.ok(p.words.length > 1 && p.words.every((w) => /^[a-z0-9_]{1,20}$/.test(w)));
    for (const k of Object.keys(e.when || {})) assert.ok(e.props[k]);
    assert.ok(!Object.keys(e.props).some((k) => k in ALWAYS) || e.sum, `${name} has a property every event has`);
  }
  // The names: words of ours, each said what it is.
  const { NAMES } = measure;
  for (const of of ['screens', 'controls', 'features', 'times', 'notifications']) for (const [name, what] of Object.entries(NAMES[of])) { assert.match(name, of === 'controls' ? /^[a-z]+\.[a-z_]+$/ : /^[a-z_]+$/); assert.ok(what.length > 2 && what.length < 80, name); }
  for (const [name, values] of Object.entries(NAMES.settings)) assert.ok(values === 'model' || (values.length > 1 && values.every((v) => /^[a-z0-9_]{1,20}$/.test(v))), name);
  assert.ok(Object.keys(NAMES.controls).every((c) => c.length < 30));
});

test('no festival and nobody’s birthday, wherever a name could hold one', () => {
  for (const x of ['diwali', 'happy-diwali-2027', 'HappyDiwali', 'new_year', 'newyear2028', 'eid', 'eid.mubarak', 'holi', 'mothers-day', 'mark_birthday', 'birthdays', 'bday', 'festivals/holi.js:12', '/api/me/birthday', 'easter']) assert.ok(isDay(x), x);
  for (const x of ['holiday', 'eider', 'adventure', 'eastern', 'northeaster', 'news', 'welcome', 'new_silicon', 'this_year', 'birth', 'age', 'provide', 'all']) assert.ok(!isDay(x), x);
  // None of our own names, pages, addresses and files is one, and a new one would be refused.
  const ours = [...Object.values(measure.NAMES).flatMap((of) => (typeof of === 'string' ? [] : Object.entries(of).flatMap(([name, what]) => [name, ...(Array.isArray(what) ? what : [])]))), ...[...Object.values(ALWAYS), ...Object.values(EVENTS).flatMap((e) => Object.values(e.props)), ...Object.values(RECORDS).flatMap((r) => Object.values(r)), ...Object.values(TURN), ...Object.values(DEVICE)].flatMap((p) => p.words || [])];
  assert.deepEqual(ours.filter(isDay), []);
  const look = (kind, value, more = {}) => measure.check('x', { a: value }, { a: { kind, ...more } }).a;
  measure.know({ pages: ['/', '/diwali'], routes: ['GET /api/me', 'PUT /api/me/birthday'] });
  assert.deepEqual([look('mark', 'News'), look('page', '/diwali'), look('route', 'GET /api/me')], ['news', 'other', 'GET /api/me']);
  for (const [kind, value] of [['mark', 'diwali_2027'], ['mark', 'marks.birthday'], ['site', 'www.happydiwali.example'], ['route', 'PUT /api/me/birthday']]) assert.throws(() => look(kind, value), /festivals and birthdays/);
  const { screens, settings } = measure.NAMES;
  screens.holi = 'A screen for a festival';
  settings.eid = ['on', 'off'];
  try {
    assert.throws(() => look('name', 'holi', { of: 'screens' }), /festivals/);
    assert.throws(() => look('names', ['chats', 'holi'], { of: 'screens', most: 9 }), /festivals/);
    assert.throws(() => look('tally', { holi: 1 }, { of: 'screens' }), /festivals/);
    assert.throws(() => measure.check('x', { setting: 'eid', value: 'on' }, RECORDS.setting), /festivals/);
  } finally { delete screens.holi; delete settings.eid; }
  measure.sendHour();
  const waiting = measure.health().waiting;
  measure.request('PUT /api/me/birthday', { status: 500, code: 'internal', ms: 9000 });
  measure.sendHour();
  assert.equal(measure.health().waiting, waiting, 'nor that something about it went wrong');
  assert.match(fs.readFileSync(path.join(root, 'docs', 'analytics.md'), 'utf8'), /\*\*Festivals and birthdays\.\*\*/);
});

test('the document names the same events, records, values, settings and words', () => {
  const text = fs.readFileSync(path.join(root, 'docs', 'analytics.md'), 'utf8');
  const part = (from, to) => { const [a, b] = [text.indexOf(`\n${from}`), text.indexOf(`\n${to}`)]; assert.ok(a > 0 && b > a, `${from} … ${to}`); return text.slice(a, b); };
  const rows = (s) => s.split('\n').filter((l) => /^\| `/.test(l)).map((l) => l.split('|').slice(1, -1).map((c) => c.trim()));
  const words = (s) => [...s.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
  // `a`: `x` `y` · `b` (when …): `z` · *device*   ->   { a: [x, y], b: [z], … }
  const propsOf = (cell) => Object.fromEntries(cell.split(' · ').flatMap((s) => {
    if (/^\*(device|came)\*/.test(s)) return Object.keys(s.startsWith('*d') ? DEVICE : CAME).map((k) => [k, null]);
    const more = /^((?:`\w+` )+`\w+`): /.exec(s);                    // several of a kind
    if (more) return words(more[1]).map((k) => [k, null]);
    const m = /^`(\w+)`(.*)$/s.exec(s);
    return m ? [[m[1], m[2].includes(':') ? words(m[2].slice(m[2].indexOf(':'))) : null]] : [];
  }));
  const all = Object.fromEntries(rows(part('### What goes with every event', '### About an account')).map(([name, values]) => [words(name)[0], words(values)]));
  assert.deepEqual(Object.keys(all), Object.keys(ALWAYS));
  for (const k of ['platform', 'account', 'who']) assert.deepEqual(all[k], ALWAYS[k].words);
  const said = new Map();                  // the words of a property where it is first written out; "as above" means those
  const compare = (name, cell, want) => {
    const props = propsOf(cell);
    assert.deepEqual(Object.keys(props).sort(), Object.keys(want).sort(), `the properties of ${name}`);
    for (const [k, values] of Object.entries(props)) {
      if (want[k].kind !== 'word' || values === null) continue;
      if (values.length) { assert.deepEqual(values, want[k].words, `${name}, ${k}`); said.set(k, values); } else assert.ok(!said.has(k) || want[k].words.every((w) => said.get(k).includes(w)), `${name}, ${k}`);
    }
  };
  const account = rows(part('### About an account', '### About a visitor'));
  const visitor = rows(part('### About a visitor', '*Came* is where'));
  const sums = rows(part('### Sums, about nobody', "### What we don't count"));
  assert.deepEqual([...account, ...visitor, ...sums].map((r) => words(r[0])[0]), Object.keys(EVENTS));
  for (const [list, is] of [[account, (e) => !e.sum && !e.visitor], [visitor, (e) => e.visitor], [sums, (e) => e.sum]]) {
    for (const r of list) { const name = words(r[0])[0]; assert.ok(is(EVENTS[name]), name); compare(name, r[2], EVENTS[name].props); for (const mark of ['window', 'place']) assert.equal(r[0].includes(`*${mark}*`), EVENTS[name][mark] === true, `${name}: ${mark}?`); }
  }
  assert.ok(text.includes('There are 20: sixteen about an account, one about a visitor of the site, and three that are only sums.') && Object.keys(EVENTS).length === 20 && account.length === 16 && sums.length === 3);
  assert.deepEqual(words(/`took` is always one of ([^\n]+)/.exec(text)[1]), EVENTS.answers.props.took.words);
  // Where they came from, the device, a turn: a row for each.
  const came = rows(part('*Came* is where', 'When they sign in, the cookie goes'));
  assert.deepEqual(came.flatMap((r) => words(r[0])), Object.keys(CAME));
  assert.deepEqual([words(came[0][1]), words(came[2][1])], [CAME.source.words, Object.values(MARKS)]);
  const table = (from, to, spec) => { const t = rows(part(from, to)); assert.deepEqual(t.map((r) => words(r[0])[0]), Object.keys(spec), from); for (const r of t) { const s = spec[words(r[0])[0]]; if (s.kind === 'word') assert.deepEqual(words(r[1]), s.words, r[0]); } };
  table('*Device* is what', 'Not the name of the device', DEVICE);
  table('One turn of a silicon', '### Sums, about nobody', TURN);
  const records = rows(part('### Records', 'The names are in'));
  assert.deepEqual(records.map((r) => words(r[0])[0]), Object.keys(RECORDS));
  for (const r of records) { const name = words(r[0])[0]; const { [name]: own, ...rest } = RECORDS[name]; compare(name, r[1], rest); if (own.kind === 'word' && words(r[2]).length > 1 && name !== 'step') assert.deepEqual(words(r[2]).slice(-own.words.length), own.words, name); }
  // What the privacy policy is written from names every event there is, and the words of the card are those that are shown.
  const policy = rows(part('### For the privacy policy', '**Never collected for this:**').replace(/^\| \*\*/gm, '| `x` **'));
  assert.deepEqual([...new Set(policy.flatMap((r) => words(r[1])))].sort(), Object.keys(EVENTS).sort());
  const card = part('### The words, as they are shown', '## Privacy').replace(/\s+/g, ' ');
  const every = (x) => (typeof x === 'string' ? [x] : Object.entries(x).flatMap(([k, v]) => (k === 'link' ? [] : every(v))));
  for (const x of every(asking.TEXT)) assert.ok(card.includes(x), x);
  for (const [name, where] of [['In Beetle', 'card'], ['On our site', 'site']]) {
    const table = card.slice(card.indexOf(`| ${name} |`));
    const { ask: a, tell: t } = asking.TEXT[where];
    for (const [row, of_] of [['Title', (c) => c.title], ['Text', (c) => c.text], ['Link', (c) => c.more.text], ['No', (c) => c.no], ['Yes', (c) => c.yes], ['After a no', (c) => c.said.no], ['After a yes', (c) => c.said.yes]]) assert.ok(table.includes(`| ${row} | ${of_(a)} | ${of_(t)} |`), `${name}, ${row}`);
  }
  // And every setting of the host.
  const config = fs.readFileSync(path.join(root, 'server', 'config.js'), 'utf8');
  const settings = rows(part('Settings of the host', '### The hooks')).flatMap((r) => words(r[0]));
  assert.deepEqual(settings.sort(), [...new Set([...config.matchAll(/env\.(BEETLE_(?:POSTHOG|MEASURE)_\w+|BEETLE_ASK_FIRST)/g)].map((m) => m[1]))].sort());
});

test('what is not on the list is refused whole, and the words of it are not repeated', async () => {
  const me = session(somebody());
  const secret = 'Dear Ana, my secret is 4711';
  const bad = [
    ['wrote_a_message', {}], ['signed_in', { visit: 'first', door: 'home', text: secret }], ['silicon_talked', { way: secret, whose: 'own' }],
    ['silicon_talked', { way: 'chat' }], ['silicon_talked', { way: 'chat', whose: { toString: () => 'own' } }], ['silicon_started', { outcome: 'running', source: 'form', took: 'longer', stage: 'files' }],
    ['silicon_started', { outcome: 'failed', source: 'form', took: 'longer' }], ['features_used', { features: ['chats', secret] }], ['features_used', { features: ['health'] }],
    ['constructor', {}], ['call_ended', { how: 'failed', whom: 'people', minutes: '0' }], ['signed_in', { visit: 'first', door: 'home', campaign: 'ana@example.com' }], ['answers', { outcome: 'answered', provider: 'claude', took: 'longer' }], ['organization_made', { org: crypto.randomUUID() }],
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
  measure.say(session(me), 'invite_made', { what: 'group' }, { ...req(IPHONE, { 'x-forwarded-for': '203.0.113.9' }), socket: { remoteAddress: '127.0.0.1' } });
  await settled();
  const [e, other] = of(me);
  assert.deepEqual(Object.keys(e).sort(), ['arrived', 'distinct_id', 'event', 'options', 'properties', 'timestamp', 'uuid']);
  assert.deepEqual(e.properties, { platform: 'ios', version: '1.4.0', account: 'individual', who: 'person', on_day: measure.dayOf(COLOMBO), list: LIST, notices: 'on', $geoip_disable: true });
  assert.deepEqual(e.options, { process_person_profile: true });
  assert.ok(!('$ip' in other.properties) && other.properties.$geoip_disable, 'an address goes only with the events the place is looked up for');
  const owner = somebody({ id: 'c:owner' });
  measure.say(owner, 'beetle_opened', { notices: 'on' }, WEB);
  await settled();
  assert.equal(of(owner)[0].properties.who, 'team');
  assert.ok(!('version' in of(owner)[0].properties));
});

test('of the place only the country stays: what PostHog’s lookup adds, without what the document’s list takes away', () => {
  // What it adds, from its source (posthog, nodejs/src/cdp/templates/_transformations/geoip), on 2 January 2027.
  const adds = ['city_name', 'city_confidence', 'subdivision_2_name', 'subdivision_2_code', 'subdivision_1_name', 'subdivision_1_code', 'country_name', 'country_code', 'continent_name', 'continent_code', 'postal_code', 'latitude', 'longitude', 'accuracy_radius', 'time_zone'];
  const text = fs.readFileSync(path.join(root, 'docs', 'analytics.md'), 'utf8');
  const list = /The list for \*Filter Properties\*[^`]+```text\n([^`]+)```/.exec(text)[1].split(',').map((x) => x.trim());
  assert.ok(list.every((x) => !/\s/.test(x)), 'one line, to be pasted as it is');
  for (const at of ['$geoip_', '$set.$geoip_', '$set_once.$initial_geoip_']) assert.deepEqual(adds.filter((k) => !list.includes(at + k)), ['country_name', 'country_code'], at);
  assert.equal(list.length, 39);
});

test('the address: the one our proxy wrote down, only when PostHog is set up for it, and on no disk', async () => {
  const from = (remoteAddress, forwarded) => measure.ipOf({ headers: forwarded ? { 'x-forwarded-for': forwarded } : {}, socket: { remoteAddress } });
  assert.deepEqual([from('127.0.0.1', '1.1.1.1, 203.0.113.9'), from('::ffff:127.0.0.1', '2001:db8::1'), from('203.0.113.7', '1.1.1.1'), from('127.0.0.1'), from('127.0.0.1', 'nonsense'), from('192.168.1.4'), from('127.0.0.1', '10.0.0.8'), from('::1', '100.64.1.1'), measure.ipOf(null)],
    ['203.0.113.9', '2001:db8::1', '203.0.113.7', null, null, null, null, null, null]);
  const at = { ...req(WEB, { 'x-forwarded-for': '203.0.113.9' }), socket: { remoteAddress: '127.0.0.1' } };
  const [me, other, third] = [somebody(), somebody(), somebody()];
  measure.say(me, 'beetle_opened', { notices: 'on' }, at);
  await settled();
  assert.deepEqual([of(me)[0].properties.$ip, of(me)[0].properties.$geoip_disable], ['203.0.113.9', undefined]);
  setup({ place: false });
  measure.say(other, 'beetle_opened', { notices: 'on' }, at);
  await settled();
  assert.deepEqual([of(other)[0].properties.$ip, of(other)[0].properties.$geoip_disable], [undefined, true]);
  ph.mode = 'broken';
  setup({ every: 60000 });
  measure.say(third, 'beetle_opened', { notices: 'on' }, at);
  await measure.close(10);
  const left = fs.readFileSync(path.join(data, 'measure', 'queue.jsonl'), 'utf8');
  assert.ok(left.includes(third.uuid) && !left.includes('203.0'));
  fs.rmSync(path.join(data, 'measure', 'queue.jsonl'));
  setup();
});

test('a whole life: nothing with a mark in it, no id and no address ever arrives', async () => {
  const me = { ...somebody({ told: false }), id: 'c:markhandle.markorg', display_name: 'MARK Name', pfp_url: 'https://x.test/MARK.png', timezone: 'Asia/Tokyo' };
  const s = { ...session(me), sid: 'MARKSID', tokens: { access_token: 'MARKTOKEN' } };
  const from = { ...req(WEB, { referer: 'https://mail.markcompany.test/MARK?q=MARK', cookie: 'beetle_sid=MARK', 'x-forwarded-for': '203.0.113.9' }), socket: { remoteAddress: '127.0.0.1' } };
  measure.know({ routes: ['POST /api/silicons/:h/chat', 'GET /api/silicons/:h'], pages: ['/', '/guides/call-your-agent'], features: async () => ['chats', 'voice', 'health', 'where', 'places'] });
  // They read our site, in a browser that is told.
  const jar = {};
  const zone = 'Asia/Tokyo';
  ask(null, 'PUT', { shown: 1, zone }, { jar });
  const visit = ask(null, 'POST', { session: crypto.randomUUID(), front: 30, about: { device: 'computer', system: 'macos', zone, language: 'en-MARK', browser: 'MARK' }, came: { from: 'www.google.com', marks: { utm_source: 'news', utm_medium: 'ana@mark.test', utm_campaign: 'mark 1234567' } }, did: [{ page: '/' }, { page: '/guides/MARK' }, { control: 'site.sign_in' }, { control: 'MARK' }, { screen: 'chats' }] }, { jar });
  assert.deepEqual([visit.counting, visit.refused.length, Object.keys(jar).sort()], [true, 5, ['beetle_count', 'beetle_visitor']]);
  const was = JSON.parse(Buffer.from(jar.beetle_visitor, 'base64url')).id;
  const leave = { headers: {}, appendHeader: (k, v) => { assert.match(v, /^beetle_visitor=;.*Max-Age=0/); } };
  const visitor = windows.leaving({ ...from, headers: { ...from.headers, cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ') } }, leave);
  measure.arrived(me, { door: measure.door('/#/join/MARKTOKEN'), visitor, req: from });
  assert.deepEqual([measure.maySay(me), people.get(me.uuid).came.visitor], [false, was], 'what they read waits until they were told here');
  ask(me, 'PUT', { shown: 1, zone });
  const used = tell(me, [
    { screen: 'chats' }, { screen: 'chats' }, { screen: 'chat' }, { screen: 'MARK' }, { control: 'composer.send' }, { control: 'composer.send' }, { control: 'Send to MARK' },
    { feature: 'file', result: 'done', ms: 1234, size: 7654321 }, { feature: 'file', result: 'done', name: 'MARK.pdf' }, { feature: 'search', result: 'failed', code: 'MARK' },
    { setting: 'look', value: 'dark' }, { setting: 'look', value: 'MARK' }, { setting: 'model', value: 'MARKORG/claude-opus-5-6' }, { setting: 'model', value: 'mark-model-7' },
    { time: 'open_chat', ms: 345 }, { notification: 'message', was: 'opened' }, { notification: 'message', was: 'opened', text: 'MARK' }, { call: 'audio', ms: 61000, quality: 'good', ended: 'left', people: 2 },
    { step: 'connect' }, { broke: 'error', place: 'app.js:120', build: '0123456789ab' }, { broke: 'error', place: 'app.js:120', message: 'MARK is not defined' }, { broke: 'error', place: 'MARK.js:120' },
    'MARK', null, {}, { text: 'MARK' }, { __proto__: { screen: 'chats' } }, { constructor: 'MARK' },
  ], { body: { about: { device: 'phone', system: 'MARK', name: 'MARK’s phone', language: 'en-IN', zone } } });
  assert.ok(used.refused.length >= 13 && !/mark/i.test(JSON.stringify(used.refused)), JSON.stringify(used.refused));
  measure.trying(s, 'claude', from);
  measure.tried(s, 'claude', 'connected');
  measure.say(s, 'silicon_started', { outcome: 'failed', stage: 'apps', source: 'form', took: measure.took(61000) }, from);
  measure.wrote(s, { chat: 's:markscout|c:markhandle', whose: 'own', provider: 'claude', model: 'markacct/claude-sonnet-5-6' }, from);
  measure.working('s:markscout|c:markhandle');
  measure.answered('s:markscout|c:markhandle', { provider: 'claude', tools: 3 });
  measure.wrote(s, { chat: 's:markscout|c:markhandle', whose: 'own' }, from);
  measure.answered('s:markscout|c:markhandle', { outcome: 'failed', reason: 'limit', provider: 'claude' });
  measure.turn(s, { provider: 'codex', model: 'gpt-MARK', ms: 123456, tools: 12 });
  measure.opened(s, { notices: 'off' }, from);
  measure.say(s, 'call_ended', { how: 'answered', whom: 'silicon', minutes: measure.minutes(70000), seconds: 70, call: 'audio' }, from);
  measure.say(s, 'invite_made', { what: 'silicon' }, from);
  measure.say(s, 'organization_changed', { what: 'team_made', role: 'owner' }, from);
  measure.request('POST /api/silicons/:h/chat', { status: 500, code: 'MARK said no', ms: 20, who: s });
  measure.request('GET /api/silicons/:h', { status: 200, ms: 1500, who: s });
  measure.request('GET /api/silicons/:h', { status: 403, code: 'not_member', ms: 5, who: s });
  await pause(20);
  windows.close();
  measure.sendHour();
  await settled();
  const all = ph.everything().replaceAll('"$ip":"203.0.113.9"', '');
  assert.ok(!/mark/i.test(all), all.match(/.{60}mark.{40}/i)?.[0]);
  assert.ok(!/c:|si:|@|203\.0|198\.51|https?:/.test(all), all.match(/.{40}(c:|si:|@|203\.0|198\.51|https?:).{40}/)?.[0]);
  assert.deepEqual(of(me).map((e) => e.event).sort(), ['$identify', 'ai_account_tried', 'answer_failed', 'app_broke', 'beetle_opened', 'call_ended', 'features_used', 'invite_made', 'organization_changed', 'session_ended', 'setup_step_seen', 'signed_in', 'silicon_started', 'silicon_talked', 'turns_ended']);
  assert.deepEqual(of(me, 'features_used')[0].properties.features, ['chats', 'places', 'voice']);
  const { platform, version, account, org, who, on_day, list, ...p } = of(me, 'session_ended')[0].properties;
  assert.match(p.session, /^[0-9a-f-]{36}$/);
  assert.deepEqual({ ...p, session: 0 }, {
    session: 0, device: 'phone', system: 'other', language: 'en-IN', zone, seconds: 10, screens: ['chats', 'chat'], controls: { 'composer.send': 2 }, $ip: '203.0.113.9',
    uses: [{ feature: 'file', result: 'done', ms: 1200, size: 7700000 }, { feature: 'search', result: 'failed', code: 'other' }],
    settings: [{ setting: 'look', value: 'dark' }, { setting: 'model', value: 'claude-opus-5-6' }, { setting: 'model', value: 'other' }],
    times: [{ time: 'open_chat', ms: 350 }], notices: [{ notification: 'message', was: 'opened' }], calls: [{ call: 'audio', ms: 61000, quality: 'good', ended: 'left', people: 2 }],
  });
  const turns = of(me, 'turns_ended')[0].properties.turns.map((t) => [t.way, t.outcome, t.reason, t.provider, t.model, t.tools]);
  assert.deepEqual(turns, [['chat', 'answered', undefined, 'claude', 'claude-sonnet-5-6', 3], ['chat', 'failed', 'limit', 'claude', 'other', 0], ['alone', 'answered', undefined, 'chatgpt', 'gpt', 12]]);
  // What they read before, joined to them, and where they came from with their first sign-in.
  const [read] = ph.events.filter((e) => e.distinct_id === was);
  assert.deepEqual([read.event, read.properties.pages, read.properties.visit, read.properties.source, read.properties.site, read.properties.campaign_source, read.properties.campaign_medium, read.properties.campaign], ['site_visited', ['/', 'other'], 'first', 'search', 'google.com', 'news', undefined, undefined]);
  assert.equal(of(me, '$identify')[0].properties.$anon_distinct_id, was);
  const first = of(me, 'signed_in')[0].properties;
  assert.deepEqual([first.door, first.account, first.source, first.site, first.campaign_source], ['invite', 'guest', 'search', 'google.com', 'news']);
  // The sums are nobody's: no person in PostHog, and another id each time.
  const sums = ph.events.filter((e) => EVENTS[e.event]?.sum);
  assert.ok(sums.length >= 5 && sums.every((e) => e.options.process_person_profile === false && e.distinct_id !== me.uuid && e.properties.times >= 1 && !('who' in e.properties) && e.properties.$geoip_disable));
  assert.equal(new Set(sums.map((e) => e.distinct_id)).size, sums.length);
  const bad = sums.filter((e) => e.event === 'requests').map(({ properties: x }) => [x.result, x.speed, x.route, x.code]).sort();
  assert.deepEqual(bad, [['broken', 'quick', 'POST /api/silicons/:h/chat', 'other'], ['ok', 'slow', 'GET /api/silicons/:h', undefined], ['refused', 'quick', 'all', undefined]]);
});

test('models by their public names, sites by theirs, and marks that are ours', () => {
  const model = (v) => measure.check('x', { m: v }, { m: { kind: 'model' } }).m;
  assert.deepEqual(['claude-opus-5-6', 'claude-haiku-4-5-20251001', 'janes-acct/claude-opus-5-6', 'or-1/openai/gpt-6-mini', 'gpt-5.3-codex', 'kimi-k2', 'deepseek-r1', 'claude-for-my-wedding', 'my-own-model', 'acme/llama-3.3-70b', 'qwen3-coder', 'default', ''].map(model),
    ['claude-opus-5-6', 'claude-haiku-4-5-20251001', 'claude-opus-5-6', 'gpt-6-mini', 'gpt-5.3-codex', 'kimi-k2', 'deepseek-r1', 'claude', 'other', 'llama-3.3-70b', 'qwen3-coder', 'other', 'other']);
  const site = (v) => { try { return measure.check('x', { s: v }, { s: { kind: 'site' } }).s; } catch { return null; } };
  assert.deepEqual(['www.google.com', 'www.google.co.in', 'janes-blog.wordpress.com', 'mail.company.example', 'localhost', '10.0.0.1', 'a b.com', 'news.bbc.co.uk'].map(site), ['google.com', 'google.co.in', 'wordpress.com', 'company.example', null, null, null, 'bbc.co.uk']);
  const mark = (v) => { try { return measure.check('x', { m: v }, { m: { kind: 'mark' } }).m; } catch { return null; } };
  assert.deepEqual(['Launch Week', 'product_hunt', 'ana@example.com', 'x'.repeat(41), '00112233445566778899', 'id1234567', 'https://x.test'].map(mark), ['launch_week', 'product_hunt', null, null, null, null, null]);
  assert.deepEqual([0, 7, 99, 101, 12345, 7654321].map(measure.rounded), [0, 7, 99, 100, 12000, 7700000]);
});

// ---------- asked first, told first ----------

const EUROPE = 'Europe/Berlin';
test('who has to say yes first: by country, when it is not known, and when a browser asks for it', () => {
  const first = (...zones) => asking.askedFirst(zones);
  for (const z of ['Europe/Berlin', 'Europe/Oslo', 'Atlantic/Reykjavik', 'Europe/Vaduz', 'Europe/London', 'Europe/Zurich', 'America/Martinique', 'Atlantic/Canary', 'Asia/Nicosia', 'Africa/Ceuta', 'Asia/Kolkata', 'Asia/Calcutta', 'UTC', 'Etc/GMT+5', 'GMT', '', null, undefined, 'nonsense', 7]) assert.equal(first(z), true, String(z));
  for (const z of [COLOMBO, 'Asia/Karachi', 'Asia/Dhaka', 'America/New_York', 'Africa/Lagos', 'Australia/Sydney', 'Europe/Istanbul', 'Europe/Kyiv', 'Europe/Belgrade']) assert.equal(first(z), false, z);
  assert.deepEqual([first(COLOMBO, EUROPE), first(EUROPE, COLOMBO), first(COLOMBO, null), first('UTC', COLOMBO)], [true, true, false, false], 'one country that asks first is enough');
  for (const h of [{ 'sec-gpc': '1' }, { dnt: '1' }]) assert.equal(asking.askedFirst([COLOMBO], req(WEB, h)), true);
  // Every zone this computer knows is in a country we know, or is no place.
  assert.deepEqual(Intl.supportedValuesOf('timeZone').filter((z) => !/^(Etc|UTC|GMT)/.test(z) && asking.askedFirst([z]) && !asking.countriesOf('EEA,GB,CH,IN').has(countryOf(z))), []);
  assert.equal(config.posthog.askFirst, 'EEA,GB,CH,IN', 'what it is unless a host says something else');
  setup({ askFirst: 'EEA,GB,CH,IN,LK' });
  assert.deepEqual([first(COLOMBO), first('America/New_York')], [true, false], 'another country is only a setting');
  setup({ askFirst: 'ALL' });
  assert.equal(first('America/New_York'), true);
  const { error } = console;
  console.error = () => {};
  try { setup({ askFirst: 'Europe' }); } finally { console.error = error; }
  assert.equal(first('America/New_York'), true, 'a list that can’t be read means everybody');
  setup();
});

test('where a yes comes first: nothing before it, whatever was shown; and after it all of it, on all devices', async () => {
  const me = somebody({ told: false, answered: true, timezone: EUROPE });
  const s = session(me);
  const had = ph.events.filter((e) => e.event === 'answers').length;
  const everything = () => {
    measure.say(s, 'beetle_opened', { notices: 'on' }, IPHONE);
    measure.wrote(s, { chat: 'a' });
    measure.answered('a');
    measure.turn(s, { ms: 5 });
    measure.add('answers', { outcome: 'answered', provider: 'claude', took: 'under_5s' }, { who: s });
    return tell(me, [{ screen: 'chats' }, { broke: 'crash', place: 'running' }]);
  };
  const state = ask(me, 'GET', null, { query: { zone: EUROPE } });
  assert.deepEqual([state.card, state.counting, state.on, state.settled, state.words, state.text.card.title], ['ask', false, false, null, asking.WORDS, 'Help us make Beetle better?']);
  const nobody = somebody({ told: false, timezone: EUROPE });
  ask(nobody, 'GET', null, { query: { zone: EUROPE } });
  assert.equal(people.get(nobody.uuid), null, 'looking writes nothing down');
  assert.deepEqual(everything(), { ok: true, counting: false });
  assert.equal(ask(me, 'PUT', { shown: 1, zone: EUROPE }).counting, false);
  assert.equal(ask(me, 'PUT', { shown: 1, zone: COLOMBO }).counting, false, 'the zone of their account counts too');
  assert.equal(ask(me, 'PUT', { answer: 'yes', words: 0, zone: EUROPE }).card, 'ask', 'a yes to other words is none');
  everything();
  windows.close();
  measure.sendHour();
  await settled();
  assert.deepEqual(of(me), []);
  assert.equal(ph.events.filter((e) => e.event === 'answers').length, had, 'nor in a sum');
  const after_ = ask(me, 'PUT', { answer: 'yes', words: 1, zone: EUROPE }, { agent: IPHONE });
  assert.deepEqual([after_.card, after_.counting, after_.on], [null, true, true]);
  assert.deepEqual(everything(), { ok: true, counting: true });
  windows.close();
  measure.sendHour();
  await settled();
  assert.deepEqual(of(me).map((e) => e.event).sort(), ['app_broke', 'beetle_opened', 'session_ended', 'silicon_talked', 'turns_ended'], 'what was before is not told later');
  people.flush();
  const text = fs.readFileSync(path.join(data, 'records', 'people', `${me.uuid}.json`), 'utf8');
  const { answer } = JSON.parse(text);
  assert.deepEqual([{ ...answer, at: 0 }, Math.abs(Date.parse(answer.at) - Date.now()) < 2000], [{ answer: 'yes', words: 1, at: 0, platform: 'ios', asked: 'first' }, true]);
  assert.ok(!text.includes('Berlin') && !text.includes('Europe'), 'their zone is not written down');
});

test('where a yes comes first, the card waits for the first answer of a silicon, and setting up is not counted', async () => {
  const me = somebody({ told: false, timezone: EUROPE });
  const look = () => ask(me, 'GET', null, { query: { zone: EUROPE } });
  measure.arrived(me, { door: 'home', req: req(WEB) });
  const before_ = look();
  assert.deepEqual([before_.card, before_.text.card, before_.counting, before_.on, before_.settled], [null, null, false, false, null], 'no card, and the switch in Settings is there');
  assert.equal(tell(me, [{ step: 'connect' }]).counting, false);
  measure.trying(me, 'claude');
  measure.tried(me, 'claude', 'connected');
  for (const outcome of ['stopped', 'failed']) { measure.wrote(me, { chat: 'f' }); measure.answered('f', { outcome, ...(outcome === 'failed' && { reason: 'error' }) }); }
  assert.equal(look().card, null, 'only an answer is one');
  measure.wrote(me, { chat: 'f' });
  measure.answered('f');
  assert.equal(look().card, 'ask');
  people.flush();
  assert.equal(JSON.parse(fs.readFileSync(path.join(data, 'records', 'people', `${me.uuid}.json`), 'utf8')).answered, true, 'also after a restart');
  // It is the same for a browser that asks not to be tracked, and a call with a silicon is an answer too.
  const gpc = somebody({ told: false });
  const there = (headers) => ask(gpc, 'GET', null, { query: { zone: COLOMBO }, headers }).card;
  assert.deepEqual([there({ 'sec-gpc': '1' }), there({})], [null, 'tell']);
  there({ 'sec-gpc': '1' });
  measure.say(gpc, 'silicon_talked', { way: 'call', whose: 'own' });
  assert.equal(there({ dnt: '1' }), 'ask');
  ask(me, 'PUT', { answer: 'yes', words: 1, zone: EUROPE });
  tell(me, [{ step: 'connect' }, { screen: 'chats' }]);
  windows.close();
  await settled();
  assert.deepEqual([of(gpc), of(me).map((e) => e.event)], [[], ['signed_in', 'session_ended']]);
  assert.deepEqual([of(me)[0].properties.visit, of(me)[0].properties.counted], ['first', 'later'], 'so they are left out where the way in is counted');
  // Who is too young, or in an organization that turned it off, is not written down by it.
  const young = somebody({ told: false, young: true, timezone: EUROPE });
  measure.say(young, 'silicon_talked', { way: 'chat', whose: 'own' });
  assert.equal(people.get(young.uuid), null);
});

test('anywhere else: from when the card was shown; the card stays until they answer; a no deletes', async () => {
  const me = somebody({ told: false });
  const s = session(me);
  const zone = COLOMBO;
  measure.say(s, 'beetle_opened', { notices: 'on' }, WEB);
  const state = ask(me, 'GET', null, { query: { zone } });
  assert.deepEqual([state.card, state.counting, state.on, state.text.card.yes], ['tell', false, false, 'Keep it on']);
  assert.equal(ask(me, 'PUT', { shown: 0, zone }).counting, false, 'an app that shows other words');
  const shown = ask(me, 'PUT', { shown: 1, zone });
  assert.deepEqual([shown.card, shown.counting, shown.on], ['tell', true, true]);
  measure.say(s, 'beetle_opened', { notices: 'on' }, WEB);
  await settled();
  assert.equal(of(me).length, 1);
  // They go somewhere where a yes comes first, and back.
  const away = ask(me, 'GET', null, { query: { zone: EUROPE } });
  assert.deepEqual([away.card, away.counting, away.text.settings.remove.about], [null, false, 'It’s off, so nothing new is added.'], 'asked only after an answer');
  measure.say(s, 'silicon_talked', { way: 'chat', whose: 'own' }, WEB);
  const asks = ask(me, 'GET', null, { query: { zone: EUROPE } });
  assert.deepEqual([asks.card, asks.text.card.said.no], ['ask', 'It’s off. We’re deleting what we had.'], 'there is something from before');
  measure.say(s, 'invite_made', { what: 'group' }, WEB);
  assert.deepEqual([ask(me, 'GET', null, { query: { zone } }).counting, measure.maySay(me)], [true, true]);
  const jar = {};
  const no = ask(me, 'PUT', { answer: 'no', words: 0, zone }, { jar });
  assert.deepEqual([no.card, no.counting, no.on], [null, false, false], 'a no is a no, to any words');
  assert.match(jar.beetle_count, /^no\.1\.\d{8}$/, 'it holds for our site too, once they have signed out');
  await ph.until(() => ph.deletes.some((d) => d.ids.includes(me.uuid)), 'the deletion');
  assert.deepEqual(of(me), []);
  assert.equal(ask(me, 'PUT', { shown: 1, zone }).counting, false, 'a page that is behind changes nothing');
  for (const body of [{}, { answer: true }, { shown: 'yes' }, null]) assert.throws(() => ask(me, 'PUT', body), /Say/);
});

test('a first sign-in waits for the age step and the answer, and is then said as of when it was', async () => {
  const me = somebody({ told: false, young: true });
  const at = Date.now();
  measure.arrived(me, { door: 'guides', req: req(IPHONE) });
  assert.deepEqual([ask(me, 'GET', null, { query: { zone: COLOMBO } }).settled, ask(me, 'PUT', { answer: 'yes', words: 1, zone: COLOMBO }).settled, people.get(me.uuid).answer], ['age', 'age', undefined], 'who did not pass it is not even asked');
  measure.shown(me, 1, { first: false });
  measure.say(me, 'beetle_opened', { notices: 'on' }, WEB);
  await pause(30);
  assert.deepEqual(of(me), []);
  delete me.young;
  measure.welcome(me);
  await settled();
  const [e, ...more] = of(me);
  assert.equal(more.length, 0);
  assert.deepEqual([e.event, e.properties.visit, e.properties.counted, e.properties.door, e.properties.platform, e.properties.version], ['signed_in', 'first', 'start', 'guides', 'ios', '1.4.0']);
  assert.ok(Math.abs(Date.parse(e.timestamp) - at) < 25);
  measure.arrived(me, { door: 'get', req: req(WEB) });
  await settled();
  assert.deepEqual(of(me).map((x) => x.properties.visit), ['first', 'again']);
  // Somebody who answers only days later: their first sign-in is not made up afterwards.
  const late = somebody({ told: false });
  measure.arrived(late, { door: 'home', req: req(WEB) });
  people.get(late.uuid).came.at -= 25 * 3600e3;
  measure.shown(late, 1, { first: false });
  // And whoever was here before any of this is not new.
  const old = somebody({ id: 'c:old' });
  measure.arrived(old, { door: 'home', req: req(WEB) });
  await settled();
  assert.deepEqual([of(late).length, of(old)[0].properties.visit], [0, 'again']);
  // With another handle they are who they were. And when they go for good, nothing here says that they ever came.
  const list = path.join(data, 'records', 'people', 'before.json');
  const kept = () => JSON.parse(fs.readFileSync(list, 'utf8'));
  const began = kept().at;
  people.renamed('c:old', 'c:old-2');
  assert.deepEqual([kept(), people.get(old.uuid).id], [{ at: began, ids: ['c:old-2'] }, 'c:old-2']);
  measure.forget(old.uuid, 'c:old-2');
  assert.deepEqual([kept().ids, people.get(old.uuid), people.accountOf('c:old-2')], [[], null, null]);
  await ph.until(() => !of(old).length, 'the deletion');
  people.flush();
  const ours = path.dirname(list);
  const files = fs.readdirSync(ours, { recursive: true }).filter((f) => fs.statSync(path.join(ours, f)).isFile());
  assert.deepEqual(files.filter((f) => f.includes(old.uuid) || /c:old|Secretname/.test(fs.readFileSync(path.join(ours, f), 'utf8'))), []);
});

test('new words: everybody is shown them, a yes to the old ones is none, and a no stays one', () => {
  const s = (answer, words, more = {}) => ({ answer, words, shown: null, first: true, ...more });
  const now = asking.WORDS;
  assert.deepEqual([s('yes', now), s('yes', now - 1), s('no', now - 1), s(null, null), s(null, null, { first: false }), s('yes', now - 1, { first: false }), s('yes', now - 1, { first: false, shown: now }), s(null, null, { shown: now })].map((x) => [asking.cardFor(x), asking.unsaid(x)]),
    [[null, null], ['ask', 'not_asked'], [null, 'no'], ['ask', 'not_asked'], ['tell', 'not_shown'], ['tell', 'not_shown'], ['tell', null], ['ask', 'not_asked']]);
  for (const card of [...Object.values(asking.TEXT.card), ...Object.values(asking.TEXT.site)]) {
    assert.ok(card.title.length < 40 && card.text.length < 200 && card.yes.length < 16 && card.no.length < 16 && card.more.link === '/privacy#counting');
    for (const k of ['yes', 'no']) assert.ok(card.spoken[k].startsWith(card[k]), 'what is read out begins with what is on the button');
    assert.ok(card.spoken.more.startsWith(card.more.text));
  }
});

test('BEETLE_POSTHOG_FROM: nothing from before it, no card either, and nothing at all when it can’t be read', async () => {
  const me = somebody();
  const s = session(me);
  const state = () => { const { card, counting, settled } = ask(somebody({ told: false }), 'GET', null, { query: { zone: COLOMBO } }); return [card, counting, settled]; };
  const tomorrow = new Date(Date.now() + 24 * 3600e3);
  setup({ from: tomorrow.toISOString().slice(0, 10) });
  measure.say(s, 'beetle_opened', { notices: 'on' }, WEB);
  measure.add('sign_in_steps', { step: 'started', door: 'home', platform: 'web' });
  tell(me, [{ screen: 'chats' }]);
  windows.close();
  measure.sendHour();
  assert.equal(measure.health().waiting, 0);
  assert.deepEqual(state(), [null, false, 'not_here']);
  const { error } = console;
  console.error = () => {};
  try { setup({ from: 'next week' }); } finally { console.error = error; }
  measure.say(s, 'beetle_opened', { notices: 'on' }, WEB);
  assert.deepEqual([measure.health().waiting, ...state()], [0, null, false, 'not_here']);
  setup({ from: '2027-01-01' });
  assert.deepEqual(state(), ['tell', false, null]);
  measure.say(s, 'beetle_opened', { notices: 'on' }, WEB);
  await settled();
  assert.equal(of(me).length, 1);
  assert.deepEqual([measure.fromOf(''), measure.fromOf('2027-02-01T09:00+01:00'), measure.fromOf('1.2.2027')], [0, Date.UTC(2027, 1, 1, 8), Infinity]);
  setup();
});

// ---------- once means once ----------

test('once a day is their day, also over midnight and over a restart', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2027, 0, 10, 18, 20) });                 // 23:50 in Colombo, on a Sunday
  const me = somebody();
  const s = session(me);
  const talk = () => { measure.wrote(s, { chat: 'b' }, WEB); measure.answered('b', { provider: 'claude' }); };
  const day = measure.dayOf(COLOMBO);
  assert.equal(day, Math.floor(Date.UTC(2027, 0, 10) / 864e5));
  talk(); talk();
  measure.wrote(s, { chat: 'g', way: 'group' }, WEB);
  measure.spoke('g');
  t.mock.timers.setTime(Date.UTC(2027, 0, 10, 18, 40));                                          // 00:10 on Monday there; still the 10th in UTC
  talk(); talk();
  await settled();
  assert.deepEqual(of(me).map((e) => [e.properties.way, e.properties.on_day]), [['chat', day], ['group', day], ['chat', day + 1]]);
  // A restart: what was said already is known from the file, and if it were not, the event would have the same uuid.
  people.flush();
  const file = path.join(data, 'records', 'people', `${me.uuid}.json`);
  const kept = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(kept.marks['silicon_talked|chat'], `d${day + 1}`);
  const ids = of(me).map((e) => e.uuid);
  people.get(me.uuid).marks = {};
  talk();
  await settled();
  assert.equal(of(me).length, 3, 'PostHog drops the double');
  assert.ok(ph.requests.at(-1).events.every((id) => ids.includes(id)));
});

test('once an hour for each reason, once a week for the features, once ever for a step', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2027, 0, 11, 6, 30) });
  const me = somebody({ told: false });
  measure.arrived(me, { door: 'home', req: req(WEB) });
  measure.shown(me, 1, { first: false });
  const fail = (reason) => { measure.wrote(me, { chat: 'c' }, WEB); measure.answered('c', { outcome: 'failed', reason, provider: 'claude' }); };
  fail('limit'); fail('limit'); fail('signed_out');
  t.mock.timers.tick(40 * 60e3);
  fail('limit');
  measure.know({ features: async () => ['chats'] });
  for (const days of [0, 1, 1, 5]) { t.mock.timers.tick(days * 864e5); measure.opened(me, {}, WEB); await new Promise((r) => { setImmediate(r); }); }
  tell(me, ['welcome', 'welcome', 'connect'].map((step) => ({ step })));
  measure.wrote(me, { chat: 'c' }, WEB);
  measure.answered('c');
  tell(me, [{ step: 'first_chat' }]);                             // never after the first answer
  await settled();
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
  measure.turn(me, { ms: 5 });
  tell(me, [{ screen: 'chats' }]);
  assert.equal(ask(me, 'PUT', { answer: 'no', words: 1, zone: COLOMBO }, { jar: {} }).on, false);
  const other = { ...session({ ...me }), sid: 'another device' };
  measure.say(other, 'beetle_opened', { notices: 'on' }, IPHONE);
  measure.answered('d');
  measure.shown(me, asking.WORDS, { first: false });               // a page shows the card late: it changes nothing
  windows.close();
  measure.add('answers', { outcome: 'answered', provider: 'claude', took: 'longer' }, { who: s });
  measure.sendHour();
  await ph.until(() => ph.deletes.filter((d) => d.ids.includes(me.uuid)).length === 2, 'being asked twice to delete');
  assert.ok(ph.deletes.every((d) => d.events));
  assert.deepEqual(of(me), []);
  assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(path.join(data, 'records', 'people', `${me.uuid}.json`), 'utf8'))).filter((k) => k !== 'shown').sort(), ['again', 'answer', 'first', 'id', 'since', 'uuid']);
  await ph.until(() => !measure.health().toDelete, 'the deleting to be done');
  measure.answer(me, 'yes', { words: asking.WORDS });
  measure.say(s, 'beetle_opened', { notices: 'on' }, WEB);
  await settled();
  assert.equal(of(me).length, 1);
  assert.deepEqual(people.get(me.uuid).answers.map((a) => a.answer), ['no'], 'the earlier answer is kept');
  assert.ok(!before_.includes(of(me)[0].uuid), 'another uuid: the old one is deleted over there');
});

test('a deletion is kept until PostHog said yes, over a restart; who was never sent is not made known there', async () => {
  const me = somebody();
  measure.say(me, 'beetle_opened', { notices: 'on' }, WEB);
  await settled();
  ph.deleting = false;
  measure.answer(me, 'no');
  await pause(60);
  assert.equal(measure.health().toDelete, 1);
  setup();                                                       // Beetle starts again
  ph.deleting = 'once';
  measure.start();
  await ph.until(() => !of(me).length, 'the deletion');
  // Turned on again while that goes on: nothing is sent that the second asking would take with it.
  measure.answer(me, 'yes', { words: asking.WORDS });
  measure.say(me, 'beetle_opened', { notices: 'on' }, WEB);
  ph.deleting = true;
  await ph.until(() => !measure.health().toDelete, 'the second asking');
  assert.deepEqual(of(me), []);
  const never = somebody({ told: false });
  measure.answer(never, 'no');
  await pause(60);
  assert.deepEqual(ph.deletes.filter((d) => d.ids.includes(never.uuid)), []);
});

test('"delete what was counted": all of it goes, and counting goes on', async () => {
  const me = somebody();
  measure.say(me, 'beetle_opened', { notices: 'on' }, WEB);
  tell(me, [{ screen: 'chats' }]);
  await settled();
  const state = ask(me, 'DELETE', null, { query: { zone: COLOMBO } });
  assert.deepEqual([state.on, state.counting], [true, false], 'until it is deleted nothing new is told, or it would go too');
  windows.close();
  await ph.until(() => !measure.health().toDelete, 'the deletion');
  assert.deepEqual(of(me), []);
  assert.equal(tell(me, [{ screen: 'chats' }]).counting, true);
  windows.close();
  await settled();
  assert.deepEqual(of(me).map((e) => e.event), ['session_ended']);
});

test('a copy: their answers, and all that PostHog has of them and of the visitor they were; once an hour', async () => {
  const me = somebody();
  const was = '00000000-0000-8000-b000-00000000000a';
  measure.say(me, 'beetle_opened', { notices: 'on' }, WEB);
  await settled();
  people.get(me.uuid).visitors = [was];
  ph.rows = [['2027-01-02T10:00:00Z', 'beetle_opened', '{"notices":"on"}'], ['2027-01-02T09:00:00Z', 'site_visited', '{}']];
  const copy = await ask(me, 'GET', null, { at: '/api/measure/copy' });
  assert.deepEqual([copy.account, copy.kept_by_beetle.shown.words, copy.kept_by_beetle.sent, copy.counted], [me.uuid, 1, true, [{ at: '2027-01-02T10:00:00Z', event: 'beetle_opened', properties: { notices: 'on' } }, { at: '2027-01-02T09:00:00Z', event: 'site_visited', properties: {} }]]);
  assert.ok(ph.queries.at(-1).query.query.includes(`'${me.uuid}', '${was}'`));
  await assert.rejects(ask(me, 'GET', null, { at: '/api/measure/copy' }), (e) => e.status === 429 && e.message === asking.TEXT.copy.often);
  setup({ readKey: '' });
  const other = somebody();
  measure.say(other, 'beetle_opened', { notices: 'on' }, WEB);
  for (let i = 0; i < 2; i += 1) await assert.rejects(ask(other, 'GET', null, { at: '/api/measure/copy' }), (e) => e.status === 503 && e.message === asking.TEXT.copy.notNow);
  setup();
  ph.rows = [];
  const never = await ask(somebody({ told: false }), 'GET', null, { at: '/api/measure/copy' });
  assert.deepEqual([never.counted, never.kept_by_beetle], [[], null]);
  const { events, names, always } = ask(null, 'GET', null, { at: '/api/measure/list' });
  assert.deepEqual([events.length, Object.keys(always), names.screens.chats], [Object.keys(EVENTS).length, Object.keys(ALWAYS), 'The list of chats']);
  assert.ok(!JSON.stringify(events).includes('undefined') && events.every((e) => Object.values(e.what).every(Boolean)));
});

test('without a key for deleting, nothing more is sent about them and the promise waits', async () => {
  const me = somebody();
  measure.say(me, 'beetle_opened', { notices: 'on' }, WEB);
  await settled();
  const lines = [];
  setup({ deleteKey: '', log: (x) => lines.push(x) });
  measure.answer(me, 'no');
  measure.answer(me, 'yes', { words: asking.WORDS });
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
  people.whoseIs((account) => (account.uuid === me.uuid ? { account: 'work', org } : null));
  measure.say(me, 'invite_made', { what: 'group' }, WEB);
  await settled();
  assert.deepEqual([of(me, 'invite_made')[0].properties.account, of(me, 'invite_made')[0].properties.org], ['work', org]);
  tell(me, [{ screen: 'chats' }]);
  measure.turnOrg(org, false);
  windows.close();
  assert.equal(people.orgIsOff(org), true);
  const { card, counting, on, settled: why } = ask(me, 'PUT', { answer: 'yes', words: 1, zone: COLOMBO }, { jar: {} });
  assert.deepEqual([card, counting, on, why], [null, false, false, 'organization'], 'nobody can turn it on for themself then');
  await ph.until(() => !of(me).length, 'the deletion');
  measure.turnOrg(org, true);
  assert.equal(people.orgIsOff(org), false);
  people.whoseIs(() => null);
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

test('a session: everything a window told in one event, after half an hour of quiet; three hours are a part', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2027, 0, 12, 6) });
  const me = somebody();
  const began = Date.now();
  tell(me, [{ screen: 'chats' }]);
  t.mock.timers.tick(20 * 60e3);
  tell(me, [{ screen: 'chat' }, { time: 'send', ms: 90 }], { agent: IPHONE });
  tell(me, [{ screen: 'settings' }], { body: { session: 'not a uuid', about: { system: 'windows' } } });
  windows.look();
  await settled();
  assert.equal(of(me).length, 0);
  t.mock.timers.tick(31 * 60e3);
  windows.look();
  await settled();
  const sessions = of(me).map((e) => [e.properties.platform, e.properties.screens, e.properties.device]);
  assert.deepEqual(sessions, [['web', ['chats'], 'phone'], ['ios', ['chat'], 'phone'], ['web', ['settings'], 'other']], 'each window by itself');
  assert.equal(Date.parse(of(me)[0].timestamp), began, 'as of when it began');
  for (let i = 0; i < 20; i += 1) { tell(me, [{ control: 'composer.send' }]); t.mock.timers.tick(10 * 60e3); }
  t.mock.timers.tick(31 * 60e3);
  windows.look();
  await settled();
  const parts = of(me).slice(3).map((e) => e.properties);
  assert.deepEqual([parts.length, parts[0].session === parts[1].session, parts.map((p) => p.controls['composer.send']), parts.map((p) => p.seconds)], [2, true, [18, 2], [180, 20]]);
  // Long lists stop, and a window that tells too often is not listened to.
  const other = somebody();
  tell(other, Array.from({ length: 300 }, (_, i) => ({ screen: i % 2 ? 'chat' : 'chats' })));
  for (let i = 0; i < 40; i += 1) assert.equal(tell(other, [{ control: 'composer.send' }]).ok, true);
  windows.close();
  await settled();
  const [p] = of(other).map((e) => e.properties);
  assert.deepEqual([p.screens.length, p.controls['composer.send']], [100, 29]);
});

test('a window’s odd words: each record by itself, and nothing that is not its to say', async () => {
  const me = somebody();
  const refused = (did, body) => { const a = tell(me, did, { body }); assert.equal(a.ok, true); return a.refused || []; };
  assert.deepEqual(refused([{ event: 'silicon_talked', way: 'chat' }, { turns: [] }, { feature: 'call' }, { call: 'audio', ms: -1, quality: 'good', ended: 'left' }, { setting: 'look', value: 'constructor' }, { setting: 'hasOwnProperty' }, { control: 'toString' }]),
    ['a record: not on the list', 'a record: not on the list', 'feature, result: missing', 'call, ms: not a value on the list', 'setting, value: not a value on the list', 'setting, setting: not a value on the list', 'control, control: not a value on the list']);
  for (const body of [{ did: 'text' }, { did: null, about: 'x', front: 'x', session: {} }, { front: 1e9 }, { about: { __proto__: null, device: [] } }]) assert.ok(Array.isArray(refused([], body)));
  // On a live server it is not told, and not an error.
  const { error } = console;
  const lines = [];
  console.error = (...x) => lines.push(x.join(' '));
  try { setup({ strict: false }); assert.deepEqual(tell(me, [{ control: 'Dear Ana, 4711' }]), { ok: true, counting: true }); } finally { console.error = error; setup(); }
  assert.deepEqual(lines, ['[beetle] Not counted: control, control: not a value on the list']);
  windows.close();
  await settled();
});

// ---------- visitors of the site ----------

test('a visitor: no cookie and no id before they may be counted; one visit is one event; a no takes it all back', async () => {
  const jar = {};
  const read = (pages, zone, more = {}) => ask(null, 'POST', { session: '8b0f1e7e-4f0e-4f5b-9a51-0a1b2c3d4e5f', front: 20, about: { device: 'computer', system: 'macos', zone }, did: pages.map((page) => ({ page })), ...more.body }, { jar, ...more });
  measure.know({ pages: ['/', '/about'] });
  // Where a yes comes first.
  const first = ask(null, 'GET', null, { jar, query: { zone: EUROPE } });
  assert.deepEqual([first.card, first.text.card.title, first.text.choices.now, first.text.choices.card.no], ['ask', 'Help us make this site better?', 'It’s off in this browser.', 'No thanks']);
  assert.equal(ask(null, 'PUT', { shown: 1, zone: EUROPE }, { jar }).counting, false);
  assert.equal(read(['/'], EUROPE).counting, false);
  assert.deepEqual(jar, {}, 'nothing is kept in their browser, not even that they saw it');
  assert.equal(ask(null, 'GET', null, { jar }).card, 'ask', 'no zone, no country');
  // Elsewhere: once they were shown it.
  assert.equal(read(['/'], COLOMBO).counting, false);
  const told = ask(null, 'PUT', { shown: 1, zone: COLOMBO }, { jar });
  assert.deepEqual([told.counting, told.text.card.title, told.text.choices.now, told.text.choices.card.no], [true, 'Your visit helps us improve this site', 'It’s on in this browser.', 'Turn it off']);
  assert.deepEqual(Object.keys(jar), ['beetle_count']);
  assert.equal(read(['/'], COLOMBO, { headers: { dnt: '1' } }).counting, false);
  assert.equal(read(['/'], COLOMBO, { agent: 'Mozilla/5.0 (compatible; GPTBot/1.2)' }).counting, false);
  assert.ok(!jar.beetle_visitor);
  assert.equal(read(['/', '/about'], COLOMBO, { body: { came: { from: 'chatgpt.com' } } }).counting, true);
  const { id, came } = JSON.parse(Buffer.from(jar.beetle_visitor, 'base64url'));
  assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-b[0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.deepEqual(came, { source: 'ai', site: 'chatgpt.com' });
  read(['/'], COLOMBO);
  windows.close();
  read(['/about'], COLOMBO);
  windows.close();
  await settled();
  const visits = ph.events.filter((e) => e.distinct_id === id);
  assert.deepEqual(visits.map((e) => [e.event, e.properties.visit, e.properties.pages, e.properties.source, e.properties.seconds]), [['site_visited', 'first', ['/', '/about', '/'], 'ai', 40], ['site_visited', 'again', ['/about'], 'direct', 20]]);
  assert.ok(visits.every((e) => e.options.process_person_profile && e.properties.$ip === '203.0.113.9' && !('on_day' in e.properties)));
  // A copy, and then no.
  ph.rows = [['2027-01-02T10:00:00Z', 'site_visited', '{}']];
  assert.equal((await ask(null, 'GET', null, { jar, at: '/api/measure/copy' })).counted.length, 1);
  ph.rows = [];
  const no = ask(null, 'PUT', { answer: 'no', words: 1, zone: COLOMBO }, { jar });
  assert.deepEqual([no.card, no.counting, Object.keys(jar), no.text.choices.card.title, no.text.choices.now], [null, false, ['beetle_count'], 'Help us make this site better?', 'It’s off in this browser.']);
  await ph.until(() => !ph.events.some((e) => e.distinct_id === id), 'the deletion');
  assert.equal(read(['/'], COLOMBO).counting, false);
  await assert.rejects(ask(null, 'GET', null, { jar, at: '/api/measure/copy' }), (e) => e.status === 404 && e.message === asking.TEXT.copy.nothing);
  assert.equal(ask(null, 'PUT', { answer: 'yes', words: 1, zone: EUROPE }, { jar }).counting, true);
  // A browser that asks not to be tracked says no by itself: no card, no cookie, no yes, and what was there goes.
  read(['/'], EUROPE);
  const then = JSON.parse(Buffer.from(jar.beetle_visitor, 'base64url')).id;
  for (const headers of [{ 'sec-gpc': '1' }, { dnt: '1' }]) {
    const s = ask(null, 'GET', null, { jar, query: { zone: COLOMBO }, headers });
    assert.deepEqual([s.card, s.counting, s.on, s.settled, s.text.card, s.text.choices], [null, false, false, 'browser', null, { title: 'Privacy choices', close: 'Close', now: 'We look at which pages people read, to improve this site. Your browser asks sites not to, so it’s off here.', card: null }]);
    assert.deepEqual([ask(null, 'PUT', { shown: 1, zone: COLOMBO }, { jar, headers }).counting, ask(null, 'PUT', { answer: 'yes', words: 1, zone: COLOMBO }, { jar, headers }).on, read(['/'], COLOMBO, { headers }).counting], [false, false, false]);
  }
  assert.ok(!jar.beetle_visitor);
  await ph.until(() => ph.deletes.some((d) => d.ids.includes(then)), 'what there was of them to be deleted');
  const clean = {};
  ask(null, 'GET', null, { jar: clean, query: { zone: COLOMBO }, headers: { 'sec-gpc': '1' } });
  assert.deepEqual(clean, {});
});

test('signing in: a yes on our site is none here, a no is one; the visitor is joined once, and nobody can say they were somebody else', async () => {
  const leave = (jar) => windows.leaving({ ...req(WEB, { cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ') }), socket: {} }, { appendHeader: (k, v) => { const m = /^(\w+)=([^;]*)/.exec(v); if (m[2]) jar[m[1]] = m[2]; else delete jar[m[1]]; } });
  const visited = () => { const jar = {}; ask(null, 'PUT', { answer: 'yes', words: 1, zone: EUROPE }, { jar }); ask(null, 'POST', { front: 5, about: { zone: EUROPE }, did: [{ page: '/' }] }, { jar }); return [jar, JSON.parse(Buffer.from(jar.beetle_visitor, 'base64url')).id]; };
  const [jar, id] = visited();
  const me = somebody({ told: false, timezone: EUROPE });
  measure.arrived(me, { door: 'home', visitor: leave(jar), req: req(WEB) });
  await settled();
  assert.deepEqual(Object.keys(jar), ['beetle_count'], 'the next one who signs in here is not them');
  assert.deepEqual([people.get(me.uuid).answer, measure.maySay(me), of(me)], [undefined, false, []], 'they are asked for themself');
  people.get(me.uuid).answered = true;
  assert.equal(ask(me, 'GET', null, { query: { zone: EUROPE } }).card, 'ask');
  const mine = {};
  ask(me, 'PUT', { answer: 'yes', words: 1, zone: EUROPE }, { jar: mine });
  assert.deepEqual(mine, {}, 'nor is a yes here one on our site');
  await settled();
  assert.deepEqual([people.get(me.uuid).answer.asked, people.get(me.uuid).visitors, of(me).map((e) => e.event)], ['first', [id], ['$identify', 'signed_in']]);
  assert.ok(ph.events.find((e) => e.distinct_id === id && e.event === 'site_visited'));
  measure.answer(me, 'no');
  await ph.until(() => [me.uuid, id].every((x) => ph.deletes.some((d) => d.ids.includes(x))), 'both to be deleted');
  // Having been told on our site is not having been told here. A no there holds here, also for who was only told here.
  const elsewhere = somebody({ told: false });
  measure.arrived(elsewhere, { door: 'home', visitor: leave({ beetle_count: 'shown.1.20270102' }), req: req(WEB) });
  assert.deepEqual([people.get(elsewhere.uuid).shown, ask(elsewhere, 'GET', null, { query: { zone: COLOMBO } }).card], [undefined, 'tell']);
  const no = { beetle_count: 'no.1.20270102' };
  for (const account of [somebody({ told: false }), somebody()]) {
    measure.arrived(account, { door: 'home', visitor: leave(no), req: req(WEB) });
    const p = people.get(account.uuid);
    assert.deepEqual([p.answer.answer, p.answer.asked, p.came, ask(account, 'GET', null, { query: { zone: COLOMBO } }).card], ['no', 'site', undefined, null]);
  }
  const sure = somebody();
  measure.answer(sure, 'yes', { words: 1 });
  measure.arrived(sure, { door: 'home', visitor: leave(no), req: req(WEB) });
  assert.equal(people.get(sure.uuid).answer.answer, 'yes', 'what they answered here stands');
  // An account that said no stays at no, and what the browser knew goes.
  const [jar2, id2] = visited();
  const them = somebody({ told: false, timezone: EUROPE });
  measure.answer(them, 'no', { words: 1 });
  measure.arrived(them, { door: 'home', visitor: leave(jar2), req: req(WEB) });
  await ph.until(() => ph.deletes.some((d) => d.ids.includes(id2)), 'the visitor to be deleted');
  assert.deepEqual([people.get(them.uuid).answer.answer, of(them).length], ['no', 0]);
  // Who never passes the age step: what they read goes after a day.
  const [jar3, id3] = visited();
  const young = somebody({ told: false, young: true });
  measure.arrived(young, { door: 'home', visitor: leave(jar3), req: req(WEB) });
  assert.equal(people.get(young.uuid).came.visitor, id3);
  measure.forget(young.uuid, young.id);
  await ph.until(() => ph.deletes.some((d) => d.ids.includes(id3)), 'their visits to be deleted');
  assert.deepEqual([people.get(young.uuid), fs.existsSync(path.join(data, 'records', 'people', `${young.uuid}.json`))], [null, false], 'nor that they were here');
  // A browser that asks not to be tracked: what was read is not joined, and it is no answer for the account.
  const [jar4, id4] = visited();
  const quiet = windows.leaving({ ...req(WEB, { 'sec-gpc': '1', cookie: Object.entries(jar4).map(([k, v]) => `${k}=${v}`).join('; ') }), socket: {} }, { appendHeader() {} });
  assert.deepEqual([quiet.id, quiet.came, quiet.answer], [null, null, 'yes']);
  await ph.until(() => ph.deletes.some((d) => d.ids.includes(id4)), 'their visits to be deleted');
  // A cookie somebody wrote themself: another's account is no visitor's id.
  const other = somebody();
  for (const fake of [other.uuid, crypto.randomUUID(), 'x']) assert.equal(leave({ beetle_visitor: Buffer.from(JSON.stringify({ id: fake, came: { source: 'direct' } })).toString('base64url') }), null, fake);
  const odd = leave({ beetle_visitor: Buffer.from(JSON.stringify({ id, came: { source: 'MARK' } })).toString('base64url') });
  assert.equal(odd.came, null);
});

test('steps of signing in: only from browsers that may be counted', async () => {
  const had = () => ph.events.filter((e) => e.event === 'sign_in_steps').reduce((c, e) => c + e.properties.times, 0);
  const was = had();
  for (const cookie of ['', 'beetle_count=no.1.20270102', 'beetle_count=yes.0.20270102', 'beetle_count=nonsense']) windows.signIn('started', { door: 'home', req: req(WEB, { cookie }) });
  for (const said of ['shown', 'yes']) windows.signIn('started', { door: 'home', req: req(WEB, { cookie: `beetle_count=${said}.1.20270102`, dnt: '1' }) });
  for (const cookie of ['beetle_count=yes.1.20270102', 'x=1; beetle_count=shown.1.20270102']) windows.signIn('started', { door: 'home', platform: 'ios', req: req(WEB, { cookie }) });
  measure.sendHour();
  await settled();
  assert.equal(had() - was, 2);
});

test('a visitor who has not been here for a year is deleted there, and nobody who became an account', async (t) => {
  fs.rmSync(path.join(data, 'records', 'people', 'visitors'), { recursive: true, force: true });
  const ids = ['a', 'b', 'c'].map((x) => `00000000-0000-8000-b000-00000000000${x}`);
  const wait = async () => { t.mock.timers.reset(); await pause(20); };
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2027, 0, 5) });
  for (const id of [...ids, ids[0]]) people.visitor(id);
  await wait();
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2027, 5, 5) });
  people.visitor(ids[1]);
  people.visitor(ids[2], { joined: true });
  assert.deepEqual(people.oldVisitors(), []);
  await wait();
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2028, 2, 5) });
  assert.deepEqual([people.oldVisitors(), people.oldVisitors()], [[ids[0]], []]);
  t.mock.timers.setTime(Date.UTC(2028, 7, 20));
  assert.deepEqual(people.oldVisitors(), [ids[1]]);
  t.mock.timers.reset();
});

// ---------- who waits for an answer ----------

test('answers: answered, stopped, failed, silent, and a silicon that speaks by itself', async () => {
  const sum = async () => { measure.sendHour(); await settled(); const got = ph.events.filter((e) => e.event === 'answers').map((e) => [e.properties.outcome, e.properties.reason || null, e.properties.provider, e.properties.times]); ph.events = ph.events.filter((e) => e.event !== 'answers'); return got; };
  await sum();
  const me = somebody();
  const now = Date.now();
  assert.equal(measure.answered('nobody wrote here'), false);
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
  measure.spoke('h');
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
  assert.equal(measure.answered('j'), false, 'it read along and said nothing');
  measure.spoke('j');
  assert.equal(measure.answered('j'), true);
  await settled();
  assert.deepEqual([of(a)[0].properties.way, of(b)[0].properties.whose], ['group', 'shared']);
});

test('an answer that is in the chat before its turn is over, or without one we hear of', async () => {
  const me = somebody();
  const turnsOf = async () => { measure.sendHour(); await settled(); const got = of(me, 'turns_ended').flatMap((e) => e.properties.turns); ph.events = ph.events.filter((e) => e.event !== 'turns_ended'); return got; };
  const now = Date.now();
  // Counted as soon as it is there; the rest when the turn is over, and what breaks after it is no answer that failed.
  measure.wrote(me, { chat: 'm', provider: 'claude', at: now - 4000 }, IPHONE);
  measure.spoke('m');
  await settled();
  assert.deepEqual(of(me).map((e) => e.event), ['silicon_talked']);
  measure.answered('m', { outcome: 'failed', reason: 'error', tools: 2 });
  const [first] = await turnsOf();
  assert.deepEqual([first.outcome, first.reason, first.tools, first.first_ms >= 4000, of(me, 'answer_failed').length], ['answered', undefined, 2, true, 0]);
  // No end of a turn is heard: a silicon on another Beetle, or one that was at something else. A minute later it is settled.
  measure.wrote(me, { chat: 'o', whose: 'shared', sure: false });
  measure.spoke('o');
  measure.lookAtWaits(Date.now() + 50e3);
  assert.deepEqual(await turnsOf(), []);
  measure.lookAtWaits(Date.now() + 61e3);
  const [late] = await turnsOf();
  assert.deepEqual([late.whose, late.outcome, late.ms < 1000], ['shared', 'answered', true], 'what it took, and not the minute after it');
  assert.equal(measure.answered('o'), false);
  // And where we would not hear of it, none is no failure.
  measure.wrote(me, { chat: 'p', whose: 'shared', sure: false });
  measure.lookAtWaits(Date.now() + 11 * 60e3);
  measure.sendHour();
  assert.deepEqual([await turnsOf(), of(me, 'answer_failed').length], [[], 0]);
  // They write again after an answer: that is another wait.
  measure.wrote(me, { chat: 'q' });
  measure.spoke('q');
  measure.wrote(me, { chat: 'q' });
  measure.answered('q', { outcome: 'stopped' });
  assert.deepEqual((await turnsOf()).map((x) => x.outcome), ['answered', 'stopped']);
  // It was quicker than we were: the answer came while their message was still being taken.
  const quick = somebody({ answered: false });
  const sent = Date.now() - 300;
  measure.spoke('r');
  measure.wrote(quick, { chat: 'r', at: sent });
  await settled();
  assert.deepEqual(of(quick).map((e) => e.event), ['silicon_talked']);
});

test('signing in to an AI account that never ends was left', async () => {
  const me = somebody();
  measure.trying(me, 'claude', WEB, { within: 10 });
  await pause(30);
  measure.tried(me, 'claude', 'connected');
  await settled();
  assert.deepEqual(of(me).map((e) => e.properties.outcome), ['left']);
});

test('the turns of silicons: an hour of them is one event, fifty at the most', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2027, 0, 13, 6, 10) });
  const me = somebody();
  measure.wrote(me, { chat: 't', provider: 'claude', model: 'claude-sonnet-5-6' }, IPHONE);
  t.mock.timers.tick(1500);
  measure.working('t');
  t.mock.timers.tick(1500);
  measure.answered('t', { tools: 2 });
  measure.turn(me, { outcome: 'failed', reason: 'error', provider: 'codex', model: 'gpt-6', ms: 1234, tools: 1 });
  assert.equal(of(me, 'turns_ended').length, 0);
  measure.sendHour();
  await settled();
  const [e] = of(me, 'turns_ended');
  assert.deepEqual(e.properties.turns, [{ way: 'chat', whose: 'own', outcome: 'answered', provider: 'claude', model: 'claude-sonnet-5-6', first_ms: 1500, ms: 3000, tools: 2 }, { way: 'alone', whose: 'own', outcome: 'failed', reason: 'error', provider: 'chatgpt', model: 'gpt-6', ms: 1200, tools: 1 }]);
  assert.equal(e.properties.platform, 'ios');
  for (let i = 0; i < 120; i += 1) measure.turn(me, { ms: 10 });
  await settled();
  assert.deepEqual(of(me, 'turns_ended').slice(1).map((x) => x.properties.turns.length), [50, 50]);
  measure.answer(me, 'no');
  measure.sendHour();
  assert.equal(measure.health().waiting, 0);
});

test('whose a silicon is', () => {
  const me = somebody();
  assert.deepEqual([{ owner: me.id }, { owner: 'c:somebody' }, { owner: 'org:acme' }, {}, null].map((spec) => people.siliconIs(spec, me)), ['own', 'shared', 'shared', 'shared', 'shared']);
  assert.equal(people.siliconIs({ owner: 'org:acme' }, { ...me, id: `${me.id}.acme` }), 'organization');
});

test('a source is one word; a door is one of ours', () => {
  assert.deepEqual(['www.google.co.in', 'gemini.google.com', 'chatgpt.com', 't.co', 'beetle.test', 'news.example', undefined, 'notgoogle.com'].map((site) => measure.source(site, 'beetle.test:4747')), ['search', 'ai', 'ai', 'social', 'beetle', 'other_site', 'direct', 'other_site']);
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
    const began = process.cpuUsage();                             // its own work, however busy the computer is
    for (let i = 0; i < 500; i += 1) { measure.wrote(s, { chat: `k${i}` }, WEB); assert.equal(measure.answered(`k${i}`), true); measure.say(s, 'invite_accepted', { what: 'group' }, WEB); }
    const { user, system } = process.cpuUsage(began);
    const each = (user + system) / 1500e3;
    assert.ok(each < 1, `${mode}: ${each.toFixed(3)} ms for each`);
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
    if (tries > 1) await ph.until(() => c.state().dropped === tries, `${mode}, the next`); else await pause(60);
    assert.equal(ph.requests.length - from, tries, mode);
    await c.close(0);
  }
  ph.mode = 'busy';
  ph.after = 0.2;
  const c = client();
  const from = ph.requests.length;
  c.send(event());
  await ph.until(() => ph.requests.length > from, 'the first try');
  ph.mode = 'ok';
  await ph.until(() => c.state().sent === 1, 'the event');
  const [one, two] = ph.requests.slice(-2).map((r) => r.at);
  assert.ok(two - one >= 195, `Retry-After is waited for: ${two - one} ms`);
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
  assert.ok(Date.now() - began < 3000, 'not as long as it may take to answer');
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
    (await import('./server/measure-people.js')).ageIs(() => true);
    measure.start();
    const me = { uuid: '00000000-0000-4000-8000-0000000000aa', id: 'c:mark', timezone: 'Asia/Kolkata' };
    measure.answer(me, 'yes', { words: 1 });
    measure.say(me, 'beetle_opened', { notices: 'on' }, 'BeetleMac/1.4.0 (x)');
    measure.add('sign_in_steps', { step: 'started', door: 'home', platform: 'web' });
    await measure.flush();
    await measure.close();
    console.log(JSON.stringify({ asked, may: measure.maySay(me), on: measure.health().on }));`;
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
  assert.deepEqual([none.asked, none.on, none.may], [[], false, false]);
  assert.deepEqual([dev.asked, dev.on, dev.may], [[], false, false]);
  assert.deepEqual([shown.asked, shown.on, shown.may], [[], false, true]);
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
  for (const f of look) { const text = fs.readFileSync(f, 'utf8'); assert.ok(!/ph[cxs]_(?!standin)[A-Za-z0-9]{20,}/.test(text), f); }
});

// ---------- the dashboards ----------

test('the dashboards: made from the document, and a second time nothing changes', async () => {
  const script = await import('../tools/dev/posthog-dashboards.js');
  const doc = script.read();
  assert.deepEqual([doc.pages.length, Object.keys(doc.queries).length], [7, 33]);
  const shown = new Set(doc.pages.flatMap((p) => p.queries));
  assert.deepEqual(Object.keys(doc.queries).filter((q) => !shown.has(q)), ['blocked_today'], 'every query is on a page, but the one that is only the admin panel’s');
  const given = { url: ph.url, project: ph.project, key: ph.key };
  const count = (done) => done.reduce((c, [what]) => ({ ...c, [what]: (c[what] || 0) + 1 }), {});
  // Looking changes nothing.
  assert.deepEqual(count(await script.apply(given)), { made: 45, 'no limit': 4 });
  assert.equal(ph.writes, 0);
  const limits = { answers_failed: 1, requests_broken: 2, signed_out: 3, sign_ins_failed: 4 };
  assert.deepEqual(count(await script.apply({ ...given, limits, write: true })), { made: 49 });
  assert.deepEqual([ph.dashboards.size, ph.insights.size, ph.alerts.size, ph.writes], [7, 37, 5, 49]);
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
  for (const more of [{ limits }, {}]) assert.deepEqual(count(await script.apply({ ...given, ...more, write: true })), { 'as it is': 49 });
  assert.equal(ph.writes, 49);
  // Renamed by hand, arranged by hand, something of somebody else's: all left alone.
  weeks.name = 'Our line';
  ph.insights.set(900, { id: 900, name: 'Mine', description: 'by hand', query: {} });
  assert.deepEqual(count(await script.apply({ ...given, write: true })), { 'as it is': 49 });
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

const skip = browser() ? false : 'no browser on this machine';
// The page's time is the test's: only pass(seconds) moves it, as far as the page waits for a second or more. quiet() is when
// every request it made has been answered. So a slow computer changes nothing.
const CLOCK = `(() => {
  const [later, never, real, get] = [setTimeout, clearTimeout, Date.now, fetch];
  let gone = 0;
  let last = 1e9;
  const list = new Map();
  const out = new Set();
  Date.now = () => real() + gone;
  setTimeout = (fn, ms = 0, ...rest) => { if (ms < 1000) return later(fn, ms, ...rest); last += 1; list.set(last, { fn: () => fn(...rest), at: gone + ms }); return last; };
  setInterval = (fn, ms) => { last += 1; list.set(last, { fn, at: gone + ms, every: ms }); return last; };
  clearTimeout = clearInterval = (id) => { if (!list.delete(id)) never(id); };
  fetch = (...a) => { const r = get(...a); const end = r.then((x) => x.clone().text()).catch(() => {}).then(() => out.delete(end)); out.add(end); return r; };
  globalThis.quiet = async () => { do { await Promise.all(out); await new Promise((r) => { later(r, 20); }); } while (out.size); };
  globalThis.pass = async (seconds) => { for (let i = 0; i < seconds; i += 1) { gone += 1000; for (const [id, x] of [...list]) if (x.at <= gone) { if (x.every) x.at += x.every; else list.delete(id); x.fn(); } await null; } await quiet(); };
})()`;
test('the page: the card, the two answers, and what leaves it', { skip, timeout: 180000 }, async () => {
  const http = await import('node:http');
  let me = null;
  let zone = COLOMBO;
  const asked = [];
  let nth = 0;                             // each page has a number, so that what the one before still sends isn't taken for it
  const head = '<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width">';
  const app = `${head}<link rel="stylesheet" href="/styles.css"></head><body><div style="width:280px;height:100vh;display:flex;flex-direction:column;background:var(--canvas)"><div style="flex:1"></div><div id="here"></div><div class="side-foot"><button class="foot-row" data-count="account.menu">Mark</button></div></div>
    <button id="b" data-count="composer.send"><span>Write to MARK</span></button>
    <script type="module">import * as measure from '/measure.js'; globalThis.measure = measure; document.getElementById('here').append(measure.card()); measure.screen('chats'); await measure.start({ busy: () => !!globalThis.call }); measure.step('welcome'); globalThis.ready = true;</script></body></html>`;
  const site = `${head}<link rel="stylesheet" href="/site/site.css"></head><body><main><h1>Beetle</h1><p>Words.</p><a data-count="site.sign_in" href="#x">Sign in</a></main><footer class="foot"><p>Pebble, Ana and the shop are examples.</p></footer><script type="module">import * as measure from '/measure.js'; globalThis.measure = measure; await measure.site(); globalThis.ready = true;</script></body></html>`;
  const server = http.createServer(async (rq, res) => {
    const parts = [];
    for await (const c of rq) parts.push(c);
    const { pathname, searchParams } = new URL(rq.url, 'http://x');
    res.setHeader('x-beetle-build', '0123456789ab');
    const route = routes[`${rq.method} ${pathname}`];
    const from = /[?&]n=(\d+)/.exec(rq.headers.referer || '')?.[1];
    if (route && from && Number(from) !== nth) { res.end('{}'); return; }
    if (route) {
      const body = parts.length ? JSON.parse(Buffer.concat(parts)) : {};
      asked.push([rq.method, body, searchParams.get('zone')]);
      const query = { zone };
      if (body.zone) body.zone = zone;
      if (body.about) body.about.zone = zone;
      const answer = await route({ session: me && session(me), body, query, req: rq, res });
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify(answer));
      return;
    }
    const page = { '/': site, '/about': site, '/app': app }[pathname];
    if (page) { res.setHeader('Content-Type', 'text/html'); res.end(page); return; }
    const file = path.join(root, 'web', pathname);
    if (!fs.existsSync(file)) { res.statusCode = 404; res.end(); return; }
    res.setHeader('Content-Type', { '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2' }[path.extname(file)] || 'application/octet-stream');
    res.end(fs.readFileSync(file));
  });
  await new Promise((r) => { server.listen(0, '127.0.0.1', r); });
  const url = `http://127.0.0.1:${server.address().port}`;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-measure-chrome-'));
  const chrome = spawn(browser(), ['--headless=new', '--no-sandbox', '--remote-debugging-port=0', `--user-data-dir=${dir}`, '--no-first-run', '--window-size=900,600', `--user-agent=${WEB}`, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  const until = async (what, fn) => { for (const end = performance.now() + 30e3; performance.now() < end; await pause(50)) if (await fn()) return; assert.fail(`never: ${what}`); };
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
    const words = () => evaluate(`document.querySelector('.count-card')?.innerText.replace(/\\s+/g, ' ').trim() || ''`);
    const press = (name) => evaluate(`[...document.querySelectorAll('.count-card button')].find((b) => b.innerText === ${JSON.stringify(name)}).click()`);
    const open = async (who, where, page = '/app') => { await cdp('Page.navigate', { url: 'about:blank' }); nth += 1; me = who; zone = where; asked.length = 0; await cdp('Page.navigate', { url: `${url}${page}${page.includes('?') ? '&' : '?'}n=${nth}` }); await until('the page', () => evaluate(`globalThis.ready === true && [...document.querySelectorAll('link[rel="stylesheet"]')].every((l) => l.sheet)`)); await quiet(); };
    const quiet = () => evaluate('quiet()');
    const pass = (seconds) => evaluate(`pass(${seconds})`);
    const posts = () => asked.filter(([m]) => m === 'POST').map(([, b]) => b);
    const hide = () => evaluate(`Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true }); document.dispatchEvent(new Event('visibilitychange')); delete document.visibilityState;`);
    const shot = async (name, size) => { if (!process.env.MEASURE_SHOT) return; await pause(300); await cdp('Emulation.setDeviceMetricsOverride', { ...size, deviceScaleFactor: 2, mobile: size.width < 500 }); await pause(200); fs.writeFileSync(`${process.env.MEASURE_SHOT}-${name}.png`, Buffer.from((await cdp('Page.captureScreenshot')).data, 'base64')); await cdp('Emulation.clearDeviceMetricsOverride'); };
    await cdp('Page.enable');
    await cdp('Page.addScriptToEvaluateOnNewDocument', { source: CLOCK });
    await cdp('Network.enable');
    await cdp('Emulation.setFocusEmulationEnabled', { enabled: true });

    // Where a yes comes first: the card, and nothing leaves the page, however long it is there.
    const here = somebody({ told: false, timezone: EUROPE });
    const said = () => evaluate(`document.querySelector('.count-said').textContent`);
    const back = () => evaluate(`document.dispatchEvent(new Event('visibilitychange'))`);
    measure.arrived(here, { door: 'home', req: req(WEB) });
    await open(here, EUROPE);
    assert.deepEqual([await words(), await evaluate(`document.querySelector('.count-place').offsetHeight`)], ['', 0], 'not before a silicon answered them, and it takes no room');
    people.get(here.uuid).answered = true;
    await pass(50);
    await back();
    await quiet();
    assert.equal(asked.filter(([m]) => m === 'GET').length, 1, 'asked about once a minute at most');
    await pass(11);
    await back();
    await quiet();
    assert.equal(await words(), 'Help us make Beetle better? With your OK, Beetle tells us how you use it: which parts, on what device, and what breaks. Never what’s in your chats, calls or files. You can change your mind any time in Settings. What we’d see No thanks Yes, that’s OK');
    assert.deepEqual(await evaluate(`[...document.querySelectorAll('.count-card a, .count-card button')].map((n) => n.getAttribute('aria-label'))`), ['What we’d see, on our privacy page', 'No thanks, don’t share how I use Beetle', 'Yes, that’s OK, share how I use Beetle']);
    await shot('ask', { width: 700, height: 420 });
    const same = await evaluate(`(() => { const [a, b] = [...document.querySelectorAll('.count-card button')].map((x) => { const s = getComputedStyle(x); return [s.color, s.backgroundColor, s.borderColor, s.fontSize, s.fontWeight, x.getBoundingClientRect().width, x.getBoundingClientRect().height]; }); return JSON.stringify(a) === JSON.stringify(b) && a[6] >= 32; })()`);
    assert.equal(same, true, 'two buttons of equal weight');
    await evaluate(`document.getElementById('b').firstElementChild.click(); new Promise((r) => { addEventListener('error', () => r(), { once: true }); setTimeout(() => { throw new Error('MARK'); }); })`);
    await pass(130);
    await hide();
    await quiet();
    assert.deepEqual([posts(), asked.filter(([m]) => m === 'PUT')], [[], []]);
    await press('Yes, that’s OK');
    await until('the card to go', async () => !await words());
    assert.equal(people.get(here.uuid).answer.answer, 'yes');
    await shot('said', { width: 700, height: 420 });
    assert.deepEqual([await said(), await evaluate(`document.querySelector('.count-said').getAttribute('role')`)], ['Thank you. You can turn it off any time in Settings.', 'status']);
    await pass(6);
    assert.notEqual(await said(), '');
    await pass(1);
    assert.equal(await said(), '', 'said for seven seconds');
    await evaluate(`document.getElementById('b').firstElementChild.click(); document.querySelector('.foot-row').click(); measure.feature('file', { ms: 12.4, size: 9000 }); measure.clock('open_chat')(); measure.setting('look', 'dark');`);
    // It breaks: in one of our files, in somebody else's, and with a promise. Each place once.
    await evaluate(`(() => {
      const at = (file) => window.dispatchEvent(new ErrorEvent('error', { message: 'MARK', filename: file, lineno: 120 }));
      at(location.origin + '/app.js?v=1'); at(location.origin + '/app.js'); at('https://other.example/app.js'); at('chrome-extension://abc/app.js'); at('');
      const e = new Error('MARK'); e.stack = 'Error: MARK\\n    at x (https://cdn.example/lib.js:1:1)\\n    at y (' + location.origin + '/open/links.js:12:3)';
      window.dispatchEvent(new PromiseRejectionEvent('unhandledrejection', { promise: Promise.resolve(), reason: e }));
    })()`);
    await hide();
    await until('what it told', () => posts().length === 1);
    const [told] = posts();
    assert.ok(!JSON.stringify(told).includes('MARK'));
    assert.deepEqual(told.did, [{ screen: 'chats' }, { step: 'welcome' }, { control: 'composer.send' }, { control: 'account.menu' }, { feature: 'file', result: 'done', ms: 12.4, size: 9000 }, { time: 'open_chat', ms: told.did[5].ms }, { setting: 'look', value: 'dark' }, { broke: 'error', place: 'app.js:120', build: '0123456789ab' }, { broke: 'error', place: 'open/links.js:12', build: '0123456789ab' }], 'what was before the yes is not in it, but the screen they are on');
    assert.deepEqual([told.about.device, told.about.system, told.about.browser, told.about.window, told.about.system_version], ['computer', 'macos', 'chrome', 'medium', undefined]);
    windows.close();
    await settled();
    assert.deepEqual(of(here).map((e) => e.event).sort(), ['app_broke', 'app_broke', 'session_ended', 'signed_in']);
    assert.deepEqual(of(here, 'session_ended')[0].properties.controls, { 'composer.send': 1, 'account.menu': 1 });
    await open(here, EUROPE);
    assert.equal(await words(), '', 'once answered, it is gone');

    // Anywhere else: counted from when the card was in front of them, not under a call and not at once.
    const there = somebody({ told: false });
    await open(there, COLOMBO);
    assert.match(await words(), /^Using Beetle helps improve it .* Turn it off Keep it on$/);
    await shot('tell', { width: 700, height: 420 });
    await pass(3);
    await evaluate('globalThis.call = true');
    await pass(20);
    assert.deepEqual([asked.filter(([m]) => m !== 'GET'), people.get(there.uuid)?.shown], [[], undefined], 'only just come up, and a call is on');
    await evaluate('globalThis.call = false');
    await pass(1);
    assert.ok(people.get(there.uuid).shown, 'four seconds in front of them');
    assert.ok(await words(), 'it stays until they answer');
    await hide();
    await until('where they are', () => posts().length === 1);
    assert.deepEqual(posts()[0].did, [{ screen: 'chats' }, { step: 'welcome' }]);
    await press('Turn it off');
    await until('the card to go', async () => !await words());
    assert.equal(await said(), 'It’s off. We’re deleting what we had.');
    await evaluate(`document.getElementById('b').click()`);
    await pass(70);
    await hide();
    await quiet();
    assert.deepEqual([posts().length, people.get(there.uuid).answer.answer], [1, 'no']);
    assert.equal(await evaluate(`measure.turn(true).then((s) => s.on)`), true, 'and the switch in Settings');

    // Another account takes the page over, without loading it again. Each gets its own and nothing of the other's.
    const [one, two, three] = [somebody(), somebody(), somebody({ told: false })];
    const change = async (who) => { await evaluate('measure.leave()'); await quiet(); me = who; asked.length = 0; await evaluate('measure.read().then(() => 1)'); await quiet(); };
    await open(one, COLOMBO);
    await evaluate(`document.getElementById('b').click(); globalThis.done = measure.clock('open_chat'); 1`);
    await evaluate('measure.leave()');
    await until('what the first one did', () => posts().length === 1);
    const [firsts] = posts();
    assert.deepEqual(firsts.did, [{ screen: 'chats' }, { step: 'welcome' }, { control: 'composer.send' }]);
    me = two;
    asked.length = 0;
    await evaluate(`measure.screen('chats'); done(); measure.read().then(() => 1)`);
    await evaluate(`document.querySelector('.foot-row').click()`);
    await hide();
    await until('what the second one did', () => posts().length === 1);
    assert.deepEqual(posts()[0].did, [{ screen: 'chats' }, { control: 'account.menu' }], 'the screen once more, and not how long the first one waited');
    assert.notEqual(posts()[0].session, firsts.session, 'and nothing says it was the same window');
    // The first one's records could not be sent, and an answer about them comes late: neither reaches the next one.
    await evaluate(`(() => {
      const real = fetch;
      globalThis.held = [];
      fetch = (...a) => new Promise((yes, no) => { held.push({ go: () => real(...a).then(yes, no), no }); });
      measure.control('composer.send');
      globalThis.late = 'nothing';
      measure.read().then(() => { late = 'answered'; });
      measure.leave();
      fetch = real;
    })()`);
    assert.equal(await evaluate('held.length'), 2);
    me = three;
    asked.length = 0;
    await evaluate('measure.read().then(() => 1)');
    assert.match(await words(), /^Using Beetle helps/, 'the next one has a card of their own');
    me = two;
    await evaluate(`held[0].go(); held[1].no(new TypeError('gone')); 1`);
    await quiet();
    me = three;
    assert.deepEqual([await evaluate('late'), await evaluate('measure.now().counting')], ['nothing', false]);
    assert.match(await words(), /^Using Beetle helps/, 'and it stays theirs');
    await pass(5);
    await hide();
    await quiet();
    assert.deepEqual(posts().flatMap((p) => p.did), [], 'nothing of the one before');
    // From a card to somebody who said no: it is gone, and nothing leaves the page.
    const four = somebody({ told: false });
    await change(there);
    await evaluate('measure.turn(false).then(() => 1)');
    await change(four);
    assert.match(await words(), /^Using Beetle helps/);
    await change(there);
    assert.equal(await words(), '');
    await evaluate(`document.getElementById('b').click()`);
    await pass(70);
    assert.deepEqual(posts(), []);
    // The server can't be reached as the page changes hands: asked again when they come back to it.
    await evaluate(`(() => { globalThis.real = fetch; fetch = () => Promise.reject(new TypeError('gone')); measure.leave(); return measure.read().catch(() => 1); })()`);
    me = one;
    asked.length = 0;
    await evaluate('fetch = real; 1');
    await pass(61);
    await back();
    await quiet();
    assert.equal(await evaluate('measure.now().counting'), true);

    // Our site. They are signed out.
    await cdp('Network.clearBrowserCookies');
    measure.know({ pages: ['/', '/about'] });
    const was = ph.events.length;
    await open(null, EUROPE, '/?utm_source=News&utm_term=MARK');
    await pass(130);
    assert.deepEqual([posts(), (await cdp('Network.getAllCookies')).cookies], [[], []], 'nothing is sent and nothing kept before a yes');
    await shot('site', { width: 900, height: 600 });
    await shot('site-phone', { width: 390, height: 700 });
    for (const [width, height] of [[320, 260], [300, 560], [760, 200]]) {
      await cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
      const cut = await evaluate(`(() => {
        const out = (n, name) => { const r = n.getBoundingClientRect(); return r.width && r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight ? [] : [name + ' ' + [r.left, r.top, r.right, r.bottom].map(Math.round)]; };
        return [...out(document.querySelector('.count-corner'), 'card'), ...[...document.querySelectorAll('.count-card a, .count-card button')].flatMap((n) => { n.scrollIntoView({ block: 'nearest' }); return out(n, n.innerText); })];
      })()`);
      assert.deepEqual(cut, [], `all of the card can be reached in ${width}x${height}`);
    }
    await cdp('Emulation.clearDeviceMetricsOverride');
    await open(null, COLOMBO, '/?utm_source=News&utm_term=MARK');
    assert.deepEqual(posts(), [], 'not before the card was in front of them');
    await pass(1);
    assert.equal(posts().length, 1, 'the page is told');
    assert.deepEqual([posts()[0].did, posts()[0].came, posts()[0].session], [[{ page: '/' }], { from: '', marks: { utm_source: 'News' } }, undefined]);
    await evaluate(`document.querySelector('[data-count]').click()`);
    const jar = (await cdp('Network.getAllCookies')).cookies;
    assert.deepEqual(jar.map((c) => [c.name, c.httpOnly, c.sameSite, c.session]).sort(), [['beetle_count', true, 'Lax', false], ['beetle_visitor', true, 'Lax', false]]);
    await cdp('Page.navigate', { url: `${url}/about` });
    await until('the next page', () => posts().some((p) => p.did.some((d) => d.page === '/about')));
    assert.match(await words(), /^Your visit helps us improve this site/, 'the card comes along');
    windows.close();
    await settled();
    const visits = ph.events.slice(was).filter((e) => e.event === 'site_visited').map((e) => [e.properties.pages, e.properties.controls, e.properties.campaign_source, e.properties.visit]);
    assert.deepEqual(visits, [[['/', '/about'], { 'site.sign_in': 1 }, 'news', 'first']]);
    await press('Turn it off');
    await until('the id to go', async () => !(await cdp('Network.getAllCookies')).cookies.some((c) => c.name === 'beetle_visitor'));
    // "Privacy choices" opens it again, for a change of mind, and a second press or Escape closes it.
    const foot = () => evaluate(`document.querySelector('.foot .count-choices').click()`);
    const focus = () => evaluate(`(document.activeElement.className || document.activeElement.localName) + ' ' + document.querySelector('.count-choices').getAttribute('aria-expanded')`);
    assert.deepEqual([await words(), await evaluate(`document.querySelector('.foot').innerText.includes('Privacy choices')`)], ['', true]);
    await foot();
    assert.match(await words(), /^Help us make this site better\? .* It’s off in this browser\. No thanks Yes, that’s OK$/);
    assert.equal(await focus(), 'count-card true');
    await shot('choices', { width: 900, height: 600 });
    await foot();
    assert.deepEqual([await words(), await focus()], ['', 'count-choices false']);
    await foot();
    await evaluate(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
    assert.deepEqual([await words(), await focus()], ['', 'count-choices false']);
    await foot();
    await press('Yes, that’s OK');
    await until('the card to go', async () => !await words());
    assert.deepEqual([await said(), await focus()], ['Thank you. You can change your mind at the foot of any page.', 'count-choices false']);
    await foot();
    assert.match(await words(), /^Your visit helps .* It’s on in this browser\. Turn it off Keep it on$/);
    // A browser that asks not to be tracked: no card, and the foot says why.
    await cdp('Network.clearBrowserCookies');
    await cdp('Network.setExtraHTTPHeaders', { headers: { 'Sec-GPC': '1' } });
    await open(null, COLOMBO, '/');
    await pass(130);
    assert.deepEqual([await words(), posts(), asked.filter(([m]) => m === 'PUT'), (await cdp('Network.getAllCookies')).cookies], ['', [], [], []]);
    await foot();
    assert.equal(await words(), 'We look at which pages people read, to improve this site. Your browser asks sites not to, so it’s off here. Close');
    await shot('browser', { width: 390, height: 700 });
    await press('Close');
    assert.deepEqual([await words(), await focus()], ['', 'count-choices false']);
    ws.close();
  } finally {
    chrome.kill();
    await new Promise((r) => { if (chrome.exitCode !== null || chrome.signalCode) r(); else chrome.once('exit', r); });
    server.closeAllConnections();
    server.close();
    try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch { /* the system clears its temporary folder */ }
  }
});

// ---------- the stand-in for the apps ----------

test('the stand-in: each kind of somebody, what an app told, and the rest from a Beetle that runs here', async () => {
  const http = await import('node:http');
  const beetle = http.createServer((rq, res) => { res.setHeader('x-was', rq.url); res.end('beetle'); });
  await new Promise((r) => { beetle.listen(0, '127.0.0.1', r); });
  const child = spawn(process.execPath, ['test/standins/measure.js', '--port', '0', '--as', 'tell', '--beetle', `http://127.0.0.1:${beetle.address().port}`], { cwd: root });
  let out = '';
  child.stdout.on('data', (d) => { out += d; });
  child.stderr.on('data', (d) => { out += d; });
  try {
    await ph.until(() => /http:\S+\/api\/measure/.test(out), 'the stand-in');
    const url = /(http:\S+)\/api\/measure/.exec(out)[1];
    const json = async (method, at, body) => (await fetch(url + at, { method, headers: { 'User-Agent': IPHONE, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) })).json();
    const cards = {};
    for (const as of ['ask', 'new', 'tell', 'yes', 'no', 'organization', 'young', 'off', 'visitor']) { await json('POST', '/standin/as', { as }); const s = await json('GET', '/api/measure?zone=Europe/Berlin'); cards[as] = [s.card, s.counting, s.on, s.settled]; }
    assert.deepEqual(cards, { ask: ['ask', false, false, null], new: [null, false, false, null], tell: ['tell', false, false, null], yes: [null, true, true, null], no: [null, false, false, null], organization: [null, false, false, 'organization'], young: [null, false, false, 'age'], off: [null, false, false, 'not_here'], visitor: ['ask', false, false, null] });
    await json('POST', '/standin/as', { as: 'yes' });
    assert.deepEqual((await json('POST', '/api/measure', { front: 1, about: { zone: COLOMBO }, did: [{ screen: 'chats' }, { screen: 'nonsense' }] })).refused, ['screen, screen: not a value on the list']);
    const r = await fetch(`${url}/anything?x=1`);
    assert.deepEqual([await r.text(), r.headers.get('x-was')], ['beetle', '/anything?x=1']);
    assert.match(out, /! refused: screen, screen/);
    assert.equal((await json('GET', '/standin')).asked.length, 1);
  } finally { child.kill(); beetle.closeAllConnections(); beetle.close(); }
});
