// Always allow, Ask each time, Deny: the carbon's choice for each silicon, part and device (choiceOf in
// server/phone.js), what a phone is asked before each thing (its permits), and what a computer is handed.
// Run from the project folder: node --test test/
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Writable } from 'node:stream';

const ME = { id: 'c:dev', uuid: '00000000-0000-4000-8000-000000000000', display_name: 'Dev Carbon' };
const ANA = { id: 'c:ana', uuid: '00000000-0000-4000-8000-0000000000a2', display_name: 'Ana' };
const as = (account, sid) => ({ sid, mode: 'dev', account, tokens: {} });
const [PHONE_APP, PAD_APP, OLD_APP, MAC_APP, OLD_MAC_APP, WEB] = ['phone', 'pad', 'old', 'mac', 'oldmac', 'web'].map((x) => as(ME, x));
const [PHONE, PAD, OLD, MAC, OLD_MAC] = ['phone', 'pad', 'old', 'mac', 'oldmac'].map((x) => `${x}-0000-1111-2222`);
const ORIGIN = 'http://beetle.test';
const PHONE_CAN = { notify: true, location: 'always', wifi: true, calendar: true, contacts: true, clipboard: true, device: true };
const MAC_CAN = { terminal: true, files: true, screen: true, control: true, clipboard: true, automation: true, notify: true };

let phone;
let records;
let supervisor;
let data = '';
let n = 0;
let scout;                                 // a new silicon of the carbon's for each test: nothing chosen for it
let stranger;
const routes = [];
const iroutes = [];
const add = (list) => (method, pattern, handler) => { const names = []; const re = new RegExp(`^${pattern.replace(/:(\w+)/g, (_, x) => { names.push(x); return '([^/]+)'; })}$`); list.push({ method, re, names, handler }); };
function match(list, method, url) {
  const [p, q] = url.split('?');
  for (const r of list) {
    const m = r.method === method && r.re.exec(p);
    if (m) return { r, params: Object.fromEntries(r.names.map((x, i) => [x, m[i + 1]])), query: Object.fromEntries(new URLSearchParams(q)) };
  }
  throw new Error(`No route ${method} ${url}`);
}
const call = async (session, method, url, body = {}, res = new EventEmitter()) => { const { r, params, query } = match(routes, method, url); return r.handler({ session, params, query, body, req: Object.assign(new EventEmitter(), { headers: {} }), res, origin: ORIGIN }); };
// As server/index.js does it: which account and device is meant comes first.
async function silicon(spec, method, url, body = {}) {
  const { r, params, query } = match(iroutes, method, url);
  const wanted = query.carbon ?? body.carbon;
  const device = query.device ?? body.device;
  if (url.startsWith('/computer')) return r.handler({ spec, carbon: wanted, device, params, query, body, req: Object.assign(new EventEmitter(), { headers: {} }), res: new EventEmitter(), origin: ORIGIN });
  const { carbon, target } = phone.select(spec, wanted, device);
  return r.handler({ spec: { ...spec, target }, carbon, params, query, body, req: Object.assign(new EventEmitter(), { headers: {} }), res: new EventEmitter(), origin: ORIGIN });
}
const fails = async (p, status, code) => { try { await (typeof p === 'function' ? p() : p); } catch (e) { assert.equal(e.status, status, e.stack); if (code) assert.equal(e.code, code, e.stack); return e; } return assert.fail(`expected ${status}`); };
const ref = (session, device) => phone.stateFor(ME.id, session, device).devices.find((d) => d.this).id;
const at = (session, device) => `?device=${ref(session, device)}`;
const state = (session = PHONE_APP, device = PHONE) => phone.stateFor(ME.id, session, device);
const choice = (cap, session, device) => state(session, device).silicons.find((s) => s.handle === scout.handle).choices[cap];
const choose = (session, from, target, choices, handle = scout.handle) => call(session, 'PUT', `/api/phone/access/silicons/${handle}`, { from, target, choices });
const there = (choices) => choose(PHONE_APP, PHONE, ref(PHONE_APP, PHONE), choices);
const onMac = (choices) => choose(MAC_APP, MAC, ref(MAC_APP, MAC), choices);
const permits = (session = PHONE_APP, device = PHONE) => phone.inbox(session, 0, device).items.filter((i) => i.kind === 'permit' && i.handle === scout.handle);
const reply = (item, answer, session = PHONE_APP, from = PHONE) => call(session, 'POST', `/api/phone/permits/${item.id}`, { answer, from });
const calendar = (args = { days: 1 }, wait = 0, spec = scout) => silicon(spec, 'POST', `/phone/actions${at(PHONE_APP, PHONE)}`, { part: 'calendar', action: 'list', args, wait, why: 'to plan your day' });
const heard = () => supervisor.held().map((x) => x.news.message);
const soon = () => new Promise((r) => { setTimeout(r, 15); });
class Line extends Writable {
  constructor() { super({ decodeStrings: false }); this.events = []; }
  writeHead() {}
  _write(chunk, enc, done) { for (const m of String(chunk).matchAll(/^data: (.*)$/gm)) this.events.push(JSON.parse(m[1])); done(); }
  of(type) { return this.events.filter((e) => e.type === type); }
}
const lines = [];
const connect = async (session = MAC_APP, device = MAC) => { const res = new Line(); await call(session, 'GET', `/api/phone/devices/${device}/jobs/stream`, {}, res); lines.push(res); return res; };
const job = (kind, args = {}, session = MAC_APP, device = MAC, spec = scout) => silicon(spec, 'POST', `/computer/jobs${at(session, device)}`, { kind, args, wait: 0, why: 'to run your project' });

before(async () => {
  data = fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-choices-test-'));
  Object.assign(process.env, { BEETLE_DATA: data, BEETLE_DEV: '1' });
  records = await import('../server/records.js');
  supervisor = { held: () => records.held(scout.handle).waiting };
  phone = await import('../server/phone.js');
  for (const m of [phone, await import('../server/computer.js'), await import('../server/actions.js')]) m.routes(add(routes), add(iroutes));
  stranger = { handle: 'stranger', id: 'si:stranger', uuid: '00000000-0000-4000-8000-000000000077', displayName: 'Stranger', owner: ANA.id, stage: 'deployed' };
  records.saveSpec(stranger, { create: true });
  const put = (s, id, body) => call(s, 'PUT', `/api/phone/devices/${id}`, { os: '27', app: '2.0', tz: 'Europe/Berlin', ...body });
  await put(PHONE_APP, PHONE, { platform: 'ios', name: 'iPhone', can: { ...PHONE_CAN, choices: true }, wifi: 'Attic' });
  await put(PAD_APP, PAD, { platform: 'ios', name: 'iPad', can: { ...PHONE_CAN, choices: true } });
  await put(OLD_APP, OLD, { platform: 'android', name: 'Pixel', can: PHONE_CAN });
  await put(MAC_APP, MAC, { platform: 'macos', name: 'MacBook Pro', home: '/Users/dev', phone_asks: true, can: { ...MAC_CAN, choices: true } });
  await put(OLD_MAC_APP, OLD_MAC, { platform: 'macos', name: 'Old Mac', home: '/Users/dev', can: MAC_CAN });
});
beforeEach(() => {
  n += 1;
  scout = { handle: `scout${n}`, id: `si:scout${n}`, uuid: `00000000-0000-4000-8000-0000000001${String(n).padStart(2, '0')}`, displayName: 'Scout', owner: ME.id, stage: 'deployed' };
  records.saveSpec(scout, { create: true });
});
after(() => {
  for (const l of lines) l.destroy();
  fs.rmSync(data, { recursive: true, force: true });
  setTimeout(() => process.exit(0), 50).unref();
});

test('a choice is kept as the marks there were, and read back for each device', async () => {
  assert.deepEqual([choice('calendar'), choice('wifi'), choice('location')], [null, 'always', null]);
  const got = await there({ calendar: 'always', location: 'ask', contacts: 'deny' });
  assert.deepEqual(got.changed.allowed, ['location', 'calendar']);
  const mine = got.devices.find((d) => d.this);
  const { calendar: c, location: l, contacts: k } = mine.choices[scout.handle];
  assert.deepEqual([c, l, k, mine.knows_choices], ['always', 'ask', 'deny', true]);
  assert.deepEqual(mine.access[scout.handle], { calendar: 'yes', location: 'yes', contacts: 'no' });
  assert.equal(state(PAD_APP, PAD).silicons.find((s) => s.handle === scout.handle).choices.calendar, null, 'another device is not touched');
  await there({ calendar: null });
  assert.equal(choice('calendar'), null);
  assert.equal(state().devices.find((d) => d.this).access[scout.handle].calendar, 'ask');
  await fails(there({ calendar: 'folders' }), 400);
  await fails(there({ calendar: 'yes' }), 400);
  await fails(there({ nonsense: 'always' }), 400);
  await fails(there({ notify: 'ask' }), 400);
});

test('a phone, always: goes ahead, nobody is asked', async () => {
  await there({ calendar: 'always' });
  assert.equal((await calendar()).state, 'sent');
  assert.equal(permits().length, 0);
});

test('a phone, deny: refused at once, and it may not ask again', async () => {
  await there({ calendar: 'deny' });
  assert.match((await fails(calendar(), 403, 'phone_not_allowed')).hint, /Only they can/);
  assert.equal(permits().length, 0);
  const asked = await silicon(scout, 'POST', `/phone/requests${at(PHONE_APP, PHONE)}`, { caps: ['calendar'], why: 'please' });
  assert.deepEqual([asked.asked, asked.blocked], [[], ['calendar']]);
});

test('a phone, the first use: the choice comes up with who, what and why; each and always let it go ahead', async () => {
  for (const [answer, then] of [['always', 'always'], ['each', 'ask'], ['once', null]]) {
    const p = calendar({ days: 3 }, 5);
    await soon();
    const [item] = permits();
    assert.deepEqual([item.part, item.choice, item.title, item.silicon.id], ['calendar', null, 'Scout would like to use your calendar', scout.id]);
    assert.equal(item.text, 'Look at your calendar.\ndays: 3\nWhy: to plan your day');
    const got = await reply(item, answer);
    assert.deepEqual(got.answered, { id: item.id, answer, part: 'calendar' });
    await soon();
    const [action] = phone.inbox(PHONE_APP, 0, PHONE).items.filter((i) => i.kind === 'action' && i.handle === scout.handle);
    assert.equal(action.part, 'calendar');
    assert.equal((await call(PHONE_APP, 'POST', `/api/phone/devices/${PHONE}/actions/${action.id}`, { state: 'done', result: { events: [] } })).state, 'done');
    assert.equal((await p).state, 'done');
    assert.equal(choice('calendar'), then);
    assert.equal(permits().length, 0);
    await fails(reply(item, 'always'), 404);
    await there({ calendar: null });
  }
});

test('a phone, the first use refused: no is for this one, deny is for the part', async () => {
  let p = calendar({}, 5);
  p.catch(() => {});
  await soon();
  await reply(permits()[0], 'no');
  await fails(p, 403, 'said_no');
  assert.equal(choice('calendar'), null);
  p = calendar({}, 5);
  p.catch(() => {});
  await soon();
  await reply(permits()[0], 'deny');
  await fails(p, 403, 'phone_not_allowed');
  assert.equal(choice('calendar'), 'deny');
});

test('a phone, ask: each thing is asked about, location and places too, and nothing is read in passing', async () => {
  await there({ location: 'ask', calendar: 'ask', wifi: 'ask' });
  const status = await silicon(scout, 'GET', `/phone${at(PHONE_APP, PHONE)}`);
  assert.deepEqual([status.where, status.places, status.devices[0].network, status.access.location.choice], [null, [], null, 'ask']);
  for (const url of ['/phone/where', '/phone/places']) {
    const p = silicon(scout, 'GET', `${url}${at(PHONE_APP, PHONE)}&wait=5`);
    await soon();
    assert.equal(permits()[0].choice, 'ask');
    await reply(permits()[0], 'once');
    assert.ok(await p);
    assert.equal(permits().length, 0);
  }
  await fails(calendar(), 409, 'not_answered_yet');
  assert.equal(permits().length, 1);
});

test('a rule set with one yes goes on firing, until the part is taken back', async () => {
  const p = silicon(scout, 'POST', `/phone/rules${at(PHONE_APP, PHONE)}`, { when: { kind: 'wifi', network: 'Attic' }, notify: { title: 'Home' }, wait: 5 });
  assert.equal((await p).ok, true, 'Wi-Fi and triggers are open until they choose');
  await call(PHONE_APP, 'PUT', '/api/phone/places/home', { lat: 1, lng: 2 });
  await fails(silicon(scout, 'POST', `/phone/rules${at(PHONE_APP, PHONE)}`, { when: { kind: 'nonsense' }, notify: { title: 'x' }, wait: 0 }), 400);
  assert.equal(permits().length, 0, 'what can’t be done is said before anybody is asked');
  const q = silicon(scout, 'POST', `/phone/rules${at(PHONE_APP, PHONE)}`, { when: { kind: 'place', place: 'home' }, notify: { title: 'Welcome' }, wait: 5 });
  await soon();
  await reply(permits()[0], 'once');
  const { rule } = await q;
  const has = () => state().rules.some((x) => x.id === rule.id);
  assert.deepEqual([has(), choice('location')], [true, null]);
  assert.equal((await phone.events(PHONE_APP, { device: PHONE, events: [{ id: `e${n}`, kind: 'rule', rule: rule.id, place: 'home', event: 'enter' }] })).took, 1);
  await there({ location: null });
  assert.equal(has(), false);
});

test('a yes that comes late is told, holds for that very thing, and is used once', async () => {
  await fails(calendar({ days: 7 }), 409, 'not_answered_yet');
  const [item] = permits();
  await fails(calendar({ days: 7 }), 409, 'not_answered_yet');
  assert.equal(permits().length, 1, 'the same thing is not asked twice');
  await reply(item, 'once');
  assert.ok(heard().some((m) => /said yes to “Look at your calendar\.[^]*within ten minutes/.test(m)), heard().join('\n'));
  await fails(calendar({ days: 700 }), 409, 'not_answered_yet');
  assert.equal((await calendar({ days: 7 })).state, 'sent');
  await fails(calendar({ days: 7 }), 409, 'not_answered_yet');
});

test('a late yes is over after ten minutes, and one taken back is over at once', async () => {
  await fails(calendar(), 409);
  await reply(permits()[0], 'once');
  const file = path.join(data, 'records', 'phones', `${records.safe(ME.id)}.json`);
  const rec = JSON.parse(fs.readFileSync(file, 'utf8'));
  for (const p of rec.permits) if (p.state === 'yes') p.answered_at = new Date(Date.now() - 11 * 60000).toISOString();
  fs.writeFileSync(file, JSON.stringify(rec));
  await fails(calendar(), 409);
  await reply(permits()[0], 'once');
  await there({ calendar: null });
  await fails(calendar(), 409);
});

test('at most three things wait on a phone', async () => {
  for (const days of [1, 2, 3]) await fails(calendar({ days }), 409, 'not_answered_yet');
  const e = await fails(calendar({ days: 4 }), 409, 'not_answered_yet');
  assert.equal(e.message, 'They have not answered yet.');
  assert.equal(permits().length, 3);
  await reply(permits()[0], 'no');
  await fails(calendar({ days: 4 }), 409);
  assert.equal(permits().length, 3);
  await there({ calendar: 'deny' });
  assert.equal(permits().length, 0, 'settled in the settings: nothing waits any longer');
});

test('only the phone that was asked answers', async () => {
  await fails(calendar(), 409);
  const [item] = permits();
  assert.equal(permits(PAD_APP, PAD).length, 0);
  await fails(reply(item, 'always', PAD_APP, PAD), 404);
  await fails(reply(item, 'always', PAD_APP, PHONE), 404);
  await fails(reply(item, 'always', WEB, undefined), 404);
  await fails(reply(item, 'always', as(ANA, 'phone')), 404);
  await fails(reply(item, 'maybe'), 400);
  assert.equal(choice('calendar'), null);
  await reply(item, 'each');
  assert.equal(choice('calendar'), 'ask');
});

test('notifications are asked about the first time, and are then always or never', async () => {
  const p = silicon(scout, 'POST', `/phone/notify${at(PHONE_APP, PHONE)}`, { title: 'Tea', text: 'It is ready', wait: 5 });
  await soon();
  const [item] = permits();
  assert.deepEqual([item.title, item.text], ['Scout would like to notify you', 'Show you this:\nTea\nIt is ready']);
  await fails(reply(item, 'each'), 400);
  await reply(item, 'always');
  assert.equal((await p).ok, true);
  assert.equal((await silicon(scout, 'POST', `/phone/notify${at(PHONE_APP, PHONE)}`, { title: 'Again' })).ok, true);
});

test('a phone whose app knows nothing of choices: all as it was', async () => {
  const old = (body) => silicon(scout, 'POST', `/phone/actions${at(OLD_APP, OLD)}`, { part: 'calendar', action: 'list', wait: 0, ...body });
  assert.match((await fails(old(), 403, 'phone_not_allowed')).hint, /^Ask them: beetle-interface phone request calendar/);
  await fails(choose(WEB, undefined, ref(OLD_APP, OLD), { calendar: 'ask' }), 409, 'old_app');
  await call(OLD_APP, 'PUT', `/api/phone/access/silicons/${scout.handle}`, { from: OLD, target: ref(OLD_APP, OLD), calendar: 'yes' });
  assert.equal((await old()).state, 'sent');
  assert.equal(permits(OLD_APP, OLD).length, 0);
  // Asked each time on every device: one that can't ask does not do it unasked.
  await choose(WEB, undefined, undefined, { calendar: 'ask' });
  await fails(old(), 403, 'phone_not_allowed');
  await fails(calendar(), 409, 'not_answered_yet');
});

test('a computer, each choice: what it is handed', async () => {
  const mac = await connect();
  const last = () => mac.of('job').at(-1);
  await job('screenshot');
  assert.deepEqual([last().choice, last().needs, last().level], [null, 'ask', 'ask'], 'the first use is handed over');
  await job('ui.tree', { app: 'Notes' });
  assert.deepEqual([last().choice, last().needs], [null, 'ask'], 'never free because its part is free once allowed');
  await onMac({ screen: 'ask', control: 'always', clipboard: 'deny' });
  await job('screenshot');
  assert.deepEqual([last().choice, last().needs], ['ask', 'ask']);
  await job('ui.tree', { app: 'Notes' });
  assert.deepEqual([last().choice, last().needs], ['always', null]);
  await fails(job('clipboard.read'), 403, 'phone_not_allowed');
  await call(MAC_APP, 'PUT', `/api/phone/access/silicons/${scout.handle}`, { from: MAC, target: ref(MAC_APP, MAC), terminal: 'yes', levels: { terminal: { level: 'folders', folders: ['~/shop'] } } });
  assert.equal(choice('terminal', MAC_APP, MAC), 'folders');
  await job('run', { command: 'ls' });
  assert.deepEqual([last().choice, last().needs, last().args.cwd], ['folders', null, '~/shop']);
  await call(WEB, 'POST', '/api/computers/stop');            // three that wait are enough
  await job('run', { command: 'ls', cwd: '/etc' });
  assert.deepEqual([last().choice, last().needs], ['folders', 'ask']);
});

test('a computer, the first use: it runs once it says yes there, for that one, and ends when it is denied', async () => {
  const mac = await connect();
  const one = await job('run', { command: 'npm test' });
  assert.equal(one.state, 'queued');
  await fails(call(PHONE_APP, 'POST', `/api/computers/asks/${one.id}`, { answer: 'allow', device: PHONE }), 403, 'only_on_computer');
  const post = (id, body) => call(MAC_APP, 'POST', `/api/phone/devices/${MAC}/jobs/${id}`, body);
  assert.equal((await post(one.id, { state: 'asking' })).go, true);
  assert.equal((await post(one.id, { state: 'running' })).go, true);
  await post(one.id, { state: 'done', seq: 0, output: 'ok\n', exit: 0 });
  assert.equal((await silicon(scout, 'GET', `/computer/jobs/${one.id}`)).result.output, 'ok\n');
  assert.equal(choice('terminal', MAC_APP, MAC), null);
  const two = await silicon(scout, 'POST', `/computer/terminals${at(MAC_APP, MAC)}`, { name: 'dev', wait: 0 });
  assert.deepEqual([mac.of('terminal.open').at(-1).choice, mac.of('terminal.open').at(-1).needs], [null, 'ask']);
  await onMac({ terminal: 'deny' });
  assert.ok(mac.of('terminal.close').some((e) => e.id === two.id));
  assert.ok(heard().some((m) => /said no to your terminal “dev” on MacBook Pro, and to Terminal there/.test(m)));
  await fails(job('run', { command: 'ls' }), 403, 'phone_not_allowed');
});

test('at most three things wait on a computer; the next is refused', async () => {
  for (let i = 0; i < 3; i += 1) await job('run', { command: `echo ${i}` });
  assert.equal((await fails(job('run', { command: 'echo 4' }), 409, 'not_answered_yet')).message, 'They have not answered yet.');
});

test('a computer whose app knows nothing of choices: no job without a yes', async () => {
  const mac = await connect(OLD_MAC_APP, OLD_MAC);
  await fails(job('run', { command: 'ls' }, OLD_MAC_APP, OLD_MAC), 403, 'phone_not_allowed');
  await call(OLD_MAC_APP, 'PUT', `/api/phone/access/silicons/${scout.handle}`, { from: OLD_MAC, target: ref(OLD_MAC_APP, OLD_MAC), terminal: 'yes' });
  for (let i = 0; i < 4; i += 1) await job('run', { command: 'ls' }, OLD_MAC_APP, OLD_MAC);
  assert.deepEqual(mac.of('job').map((j) => j.needs), ['ask', 'ask', 'ask', 'ask']);
});

test('the web gives no part of a computer, but takes one away', async () => {
  const target = ref(MAC_APP, MAC);
  for (const cap of ['terminal', 'files', 'control', 'screen', 'automation', 'clipboard']) {
    for (const x of ['always', 'ask']) {
      await fails(choose(WEB, undefined, target, { [cap]: x }), 403, 'only_on_computer');
      await fails(choose(WEB, MAC, target, { [cap]: x }), 403, 'only_on_computer');
      await fails(choose(PHONE_APP, PHONE, target, { [cap]: x }), 403, 'only_on_computer');
    }
    assert.equal(choice(cap, MAC_APP, MAC), null);
  }
  await fails(choose(WEB, undefined, undefined, { terminal: 'always' }), 403, 'only_on_computer');
  await onMac({ terminal: 'always' });
  await choose(WEB, undefined, target, { terminal: 'deny' });
  assert.equal(choice('terminal', MAC_APP, MAC), 'deny');
  await choose(WEB, undefined, target, { terminal: null });
  assert.equal(choice('terminal', MAC_APP, MAC), null);
});

test('another person’s silicon starts nothing unasked; its request takes the same answers', async () => {
  const mine = (r) => `?carbon=${ME.id}&device=${r}`;
  const [p, m] = [ref(PHONE_APP, PHONE), ref(MAC_APP, MAC)];
  const mac = await connect();
  const look = () => silicon(stranger, 'POST', `/phone/actions${mine(p)}`, { part: 'calendar', action: 'list', wait: 0 });
  await fails(look(), 403, 'phone_not_allowed');
  await fails(silicon(stranger, 'POST', `/computer/jobs${mine(m)}`, { kind: 'run', args: { command: 'ls' }, wait: 0 }), 403, 'phone_not_allowed');
  assert.equal(mac.of('job').filter((j) => j.silicon.id === stranger.id).length, 0);
  const all = () => phone.inbox(PHONE_APP, 0, PHONE).items.filter((i) => i.kind === 'permit' && i.handle === stranger.handle);
  assert.equal(all().length, 0);
  const { request } = await silicon(stranger, 'POST', `/phone/requests${mine(p)}`, { caps: ['calendar'], why: 'to find an evening' });
  await call(PHONE_APP, 'POST', `/api/phone/requests/${request}`, { answer: 'each', from: PHONE });
  await fails(look(), 409, 'not_answered_yet');
  assert.equal(all()[0].choice, 'ask');
  const two = await silicon(stranger, 'POST', `/phone/requests${mine(p)}`, { caps: ['contacts'], why: 'x' });
  await call(PHONE_APP, 'POST', `/api/phone/requests/${two.request}`, { answer: 'deny', from: PHONE });
  assert.equal(state().silicons.find((s) => s.handle === stranger.handle).choices.contacts, 'deny');
});

test('everything off on a device wins over every choice, and leaves them as they were', async () => {
  await there({ calendar: 'always' });
  await fails(silicon(scout, 'GET', `/phone/where${at(PHONE_APP, PHONE)}&wait=0`), 409, 'not_answered_yet');
  const off = (on, session, device) => call(session, 'PUT', `/api/phone/access/devices/${ref(session, device)}`, { on, from: device });
  await off(false, PHONE_APP, PHONE);
  assert.equal(permits().length, 0);
  await fails(calendar(), 403, 'phone_not_allowed');
  await fails(silicon(scout, 'GET', `/phone/where${at(PHONE_APP, PHONE)}&wait=0`), 403, 'phone_not_allowed');
  assert.equal(choice('calendar'), 'always');
  await off(true, PHONE_APP, PHONE);
  assert.equal((await calendar()).state, 'sent');
  const mac = await connect();
  await off(false, MAC_APP, MAC);
  await fails(job('run', { command: 'ls' }), 403, 'phone_not_allowed');
  assert.equal(mac.of('job').filter((j) => j.silicon.id === scout.id).length, 0);
  await off(true, MAC_APP, MAC);
});

test('a computer that can ask (can.permits) is asked about the parts that phones have too; another one is not set to it', async () => {
  const target = ref(MAC_APP, MAC);
  const rule = () => silicon(scout, 'POST', `/phone/rules${at(MAC_APP, MAC)}`, { when: { kind: 'time', at: '09:00' }, label: 'Morning', wait: 5 });
  await fails(choose(MAC_APP, MAC, target, { triggers: 'ask' }), 409, 'old_app');
  await call(MAC_APP, 'PUT', `/api/phone/devices/${MAC}`, { platform: 'macos', name: 'MacBook Pro', home: '/Users/dev', phone_asks: true, conditions: ['time', 'all', 'any', 'not'], can: { ...MAC_CAN, triggers: true, choices: true, permits: true } });
  const got = await choose(MAC_APP, MAC, target, { triggers: 'ask' });
  assert.deepEqual([got.devices.find((d) => d.this).can_ask, choice('triggers', MAC_APP, MAC)], [true, 'ask']);
  const p = rule();
  await soon();
  const [item] = permits(MAC_APP, MAC);
  assert.deepEqual([item.part, item.choice, item.target, permits().length], ['triggers', 'ask', target, 0]);
  await fails(reply(item, 'once'), 404);
  await reply(item, 'once', MAC_APP, MAC);
  assert.ok((await p).rule?.id || (await p).id);
});

test('a computer that can ask (can.permits) is handed what only it may allow, to ask about it there', async () => {
  const mac = await connect();
  await call(MAC_APP, 'PUT', `/api/phone/devices/${MAC}`, { platform: 'macos', name: 'MacBook Pro', home: '/Users/dev', phone_asks: true, can: { ...MAC_CAN, triggers: true, choices: true, permits: true } });
  await onMac({ terminal: 'ask', clipboard: 'ask', screen: 'ask' });
  for (const [kind, args] of [['run', { command: 'date' }], ['clipboard.read', {}], ['screenshot', {}]]) {
    const one = await job(kind, args);
    assert.deepEqual([one.state, mac.of('job').at(-1).kind, mac.of('job').at(-1).choice, mac.of('job').at(-1).needs], ['queued', kind, 'ask', 'ask'], kind);
  }
  assert.equal(permits(MAC_APP, MAC).length, 0, 'asked with the job, not twice');
  await onMac({ terminal: 'deny' });
  await fails(job('run', { command: 'date' }), 403, 'phone_not_allowed');
});
