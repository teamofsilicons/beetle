// One computer stands once under somebody's devices (server/phone.js, "one device is there once"): put on anew, signed in to
// anew, from before apps said which machine they are on, and when its sign-in ended. Real sign-ins in a folder of their own; no network.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const MAX = { uuid: '00000000-0000-4000-8000-0000000000b1', id: 'c:max', kind: 'carbon', display_name: 'Max' };
const WORK = { uuid: '00000000-0000-4000-8000-0000000000b2', id: 'c:max.acme', kind: 'carbon', display_name: 'Max at Acme' };
const M1 = 'a1'.repeat(32);
const M2 = 'b2'.repeat(32);
const sid = (n) => String(n).padStart(2, '0').repeat(24);
const signIn = (account) => ({ account, mode: 'interface', tokens: { apps: {} }, created_at: '2027-01-01T00:00:00.000Z' });
const mac = { platform: 'macos', name: 'MacBook Pro', model: 'Mac16,1', os: '27.0', app: '1.4.0', home: '/Users/max', can: { terminal: true, notify: true } };
const iphone = { platform: 'ios', name: 'iPhone', model: 'iPhone 17', os: '27.0', app: '1.15.0', push: 'ab'.repeat(32), can: { notify: true, orgs: true } };
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-once-'));
fs.writeFileSync(path.join(dir, 'sessions.json'), JSON.stringify(Object.fromEntries(Array.from({ length: 30 }, (_, n) => [sid(n), signIn(n < 25 ? MAX : WORK)]))));
Object.assign(process.env, { BEETLE_DATA: dir, BEETLE_DEV: '0', BEETLE_OPEN: '1', BEETLE_OWNERS: '', ACCOUNTS_API_URL: 'http://127.0.0.1:9' });
const auth = await import('../server/auth.js');
const phone = await import('../server/phone.js');
const feed = await import('../server/feed.js');
const push = await import('../server/push.js');
const records = await import('../server/records.js');
const spec = { handle: 'scout', id: 'si:scout', uuid: '00000000-0000-4000-8000-00000000005c', displayName: 'Scout', owner: MAX.id, stage: 'deployed' };
records.saveSpec(spec, { create: true });
const online = new Set();
phone.setOnline((carbon, id) => online.has(`${carbon}|${id}`));
test.after(() => { fs.rmSync(dir, { recursive: true, force: true }); setTimeout(() => process.exit(), 50).unref(); });

const as = (n) => auth.sessionFor(sid(n));
const file = (who) => path.join(dir, 'records', 'phones', `${records.safe(who.id)}.json`);
const edit = (fn, who = MAX) => { const r = phone.read(who.id); fn(r); fs.writeFileSync(file(who), JSON.stringify(r)); };
const clean = () => { online.clear(); edit((r) => { r.devices = {}; r.requests = []; r.rules = []; }); };
const put = (n, id, body) => phone.register(as(n), id, body);
const ids = (who = MAX) => Object.keys(phone.read(who.id).devices).sort();
const shown = (who = MAX) => phone.stateFor(who.id).devices.length;
const ago = (days) => new Date(Date.now() - days * 86400000).toISOString();

test('the same machine under another id takes the old one’s place, and the old sign-in ends', () => {
  put(1, 'mac-old-1', { ...mac, machine: M1 });
  edit((r) => {
    Object.assign(r.devices['mac-old-1'], { added_at: ago(30), seen_at: ago(1), off: true, access: { scout: { terminal: 'yes' } } });
    r.requests.push({ id: 'rq1', handle: 'scout', target: phone.stateFor(MAX.id).devices[0].id, caps: ['screen'], at: new Date().toISOString(), state: 'waiting' });
  });
  assert.equal(phone.stateFor(MAX.id).requests.length, 1);
  const added = phone.read(MAX.id).devices['mac-old-1'].added_at;
  const answer = put(2, 'mac-new-1', { ...mac, name: 'Renamed', machine: M1.toUpperCase() });
  assert.deepEqual(ids(), ['mac-new-1']);
  const d = phone.read(MAX.id).devices['mac-new-1'];
  assert.deepEqual([d.added_at, d.off, d.access, d.name, d.machine], [added, true, undefined, 'Renamed', M1]);
  assert.deepEqual([answer.devices.length, answer.devices[0].this, answer.requests.length, phone.stateFor(MAX.id).requests.length], [1, true, 0, 0]);
  assert.deepEqual([as(1), !!as(2)], [null, true]);
  clean();
});
test('a sign-in that has something else on it stays, and so does the one that is asking', () => {
  put(3, 'mac-old-2', { ...mac, machine: M1 });
  put(3, 'mac-other', { ...mac, name: 'Studio', machine: M2 });
  put(4, 'mac-new-2', { ...mac, machine: M1 });
  assert.deepEqual([ids(), !!as(3)], [['mac-new-2', 'mac-other'], true]);
  put(4, 'mac-new-3', { ...mac, machine: M1 });
  assert.deepEqual([ids(), !!as(4)], [['mac-new-3', 'mac-other'], true]);
  clean();
});
test('two copies open at once stay two, until the other one is closed', () => {
  put(5, 'mac-copy-a', { ...mac, machine: M1 });
  online.add(`${MAX.id}|mac-copy-a`);
  put(6, 'mac-copy-b', { ...mac, machine: M1 });
  assert.deepEqual([ids(), !!as(5)], [['mac-copy-a', 'mac-copy-b'], true]);
  online.clear();
  put(6, 'mac-copy-b', { ...mac, machine: M1 });
  assert.deepEqual([ids(), as(5)], [['mac-copy-b'], null]);
  clean();
});
test('a phone put on anew is there once as well, but not while the other app has Beetle open', async () => {
  put(7, 'phone-old-1', { ...iphone, machine: M1 });
  let handler;
  feed.register((method, route, fn) => { if (route === '/api/feed') handler = fn; });
  const req = Object.assign(new EventEmitter(), { headers: {} });
  const res = Object.assign(new EventEmitter(), { writeHead() {}, write() {}, end() {}, destroy() {} });
  handler({ session: as(7), query: { tab: 'phone-tab' }, req, res });
  put(8, 'phone-new-1', { ...iphone, machine: M1 });
  assert.equal(ids().length, 2);
  req.emit('close');
  put(8, 'phone-new-1', { ...iphone, machine: M1 });
  assert.deepEqual([ids(), as(7)], [['phone-new-1'], null]);
  clean();
});
test('computers from before that look just like this one go, without their sign-in; any difference keeps them', () => {
  const before = { 'mac-before': {}, 'mac-home': { home: '/Users/eve' }, 'mac-name': { name: 'Studio' }, 'mac-model': { model: 'Mac15,3' }, 'mac-marked': { machine: M2 }, 'mac-online': {} };
  for (const [id, more] of Object.entries(before)) put(9, id, { ...mac, ...more });
  put(9, 'phone-before', iphone);
  edit((r) => { for (const d of Object.values(r.devices)) Object.assign(d, { seen_at: ago(2), added_at: ago(9) }); });
  online.add(`${MAX.id}|mac-online`);
  put(10, 'mac-now-1', { ...mac, machine: M1 });
  assert.deepEqual(ids(), ['mac-home', 'mac-marked', 'mac-model', 'mac-name', 'mac-now-1', 'mac-online', 'phone-before']);
  assert.ok(as(9), 'a guess ends no sign-in');
  // One seen since this one was added is another computer.
  put(9, 'mac-before', mac);
  put(10, 'mac-now-1', { ...mac, machine: M1 });
  assert.ok(ids().includes('mac-before'));
  clean();
  put(9, 'phone-before', { ...iphone });
  edit((r) => { r.devices['phone-before'].seen_at = ago(2); });
  put(10, 'phone-now-1', { ...iphone, machine: M1 });
  assert.equal(ids().length, 2, '“iPhone” and “iPhone” says nothing');
  clean();
});
test('an app that says no machine, or nonsense, is as it was', () => {
  put(11, 'mac-plain-1', mac);
  put(12, 'mac-plain-2', { ...mac, machine: 'MacBook' });
  put(12, 'mac-plain-3', { ...mac, machine: { a: 1 } });
  assert.equal(shown(), 3);
  assert.ok(Object.values(phone.read(MAX.id).devices).every((d) => !('machine' in d)));
  clean();
});
test('two accounts on one computer: each has it once, and neither touches the other', () => {
  put(13, 'mac-shared-1', { ...mac, machine: M1 });
  put(26, 'mac-shared-1', { ...mac, machine: M1 });
  put(14, 'mac-shared-2', { ...mac, machine: M1 });
  assert.deepEqual([ids(), ids(WORK), !!as(26)], [['mac-shared-2'], ['mac-shared-1'], true]);
  clean();
});
test('a sign-in that ends takes its computers along; a phone is hidden, and is as it was when it signs in again', async () => {
  put(15, 'mac-ended-1', { ...mac, machine: M1 });
  put(15, 'phone-ended', iphone);
  put(16, 'mac-stays-1', { ...mac, name: 'Studio', machine: M2 });
  const target = phone.stateFor(MAX.id).devices.find((d) => d.platform === 'ios').id;
  edit((r) => {
    r.devices['phone-ended'].access = { scout: { location: 'yes' } };
    r.rules.push({ id: 'ru1', handle: 'scout', target, when: { kind: 'time', time: '08:00' }, notify: { title: 'Up' } });
  });
  await auth.end(sid(15), 'signed_out');
  assert.deepEqual(ids(), ['mac-stays-1', 'phone-ended']);
  assert.equal(shown(), 1);
  assert.equal(phone.stateFor(MAX.id).rules.length, 0, 'the page still opens, without what was for that phone alone');
  assert.ok(!phone.status(spec, MAX.id, 'http://beetle.test').devices?.some((d) => d.platform === 'ios'));
  put(17, 'phone-ended', iphone);
  assert.equal(phone.stateFor(MAX.id).devices.find((d) => d.platform === 'ios').access.scout.location, 'yes');
  clean();
});
test('a phone whose app was deleted is hidden, and is there again with its choices as soon as it asks anything', async () => {
  const routes = [];
  phone.routes((method, route, fn) => routes.push({ method, route, fn }), () => {});
  const ask = (n, method, route, x = {}) => routes.find((r) => r.method === method && r.route === route).fn({ session: as(n), params: {}, query: {}, body: {}, ...x });
  const pixel = { platform: 'android', name: 'Pixel', push: 'token-of-the-pixel-aaaaaaaaaaaa', can: { notify: true } };
  let answer = 'gone';
  let during = () => {};
  push.standInFor(() => { during(); return answer; });
  const ring = async () => { phone.onFeed(MAX.id, {}, { type: 'call.gone', ringid: 'r1' }); await new Promise((r) => { setTimeout(r, 30); }); };
  const fresh = async () => { put(19, 'phone-pixel', pixel); edit((r) => { Object.assign(r.devices['phone-pixel'], { seen_at: ago(1), access: { scout: { location: 'yes' } } }); }); };
  try {
    for (const back of [() => ask(19, 'GET', '/api/phone'), () => ask(19, 'GET', '/api/phone/inbox', { query: { device: 'phone-pixel' } }), () => put(19, 'phone-pixel', pixel)]) {
      await fresh();
      await ring();
      assert.deepEqual([shown(), ids()], [0, ['phone-pixel']]);
      ask(20, 'GET', '/api/phone');
      assert.equal(shown(), 0, 'another device of theirs says nothing of it');
      await back();
      assert.deepEqual(phone.stateFor(MAX.id).devices.map((d) => d.access.scout.location), ['yes']);
    }
    // A new install with the same sign-in isn't the old one.
    await ring();
    put(19, 'phone-pixel-2', { ...pixel, push: 'token-of-another-bbbbbbbbbbbbbb' });
    ask(19, 'GET', '/api/phone', { query: { device: 'phone-pixel-2' } });
    ask(19, 'GET', '/api/phone');
    assert.deepEqual(phone.stateFor(MAX.id, as(19), 'phone-pixel-2').devices.length, 1);
    clean();
    // It was here while the answer was on its way.
    await fresh();
    during = () => put(19, 'phone-pixel', pixel);
    await ring();
    assert.equal(shown(), 1);
    clean();
    during = () => {};
    answer = 'failed';
    await fresh();
    await ring();
    assert.equal(shown(), 1);
  } finally { push.standInFor(null); clean(); }
});
test('a device that was not here for 60 days is deleted with all that hangs on it, hidden or not; one that is connected stays', () => {
  put(21, 'mac-long-ago', { ...mac, machine: M1 });
  put(22, 'phone-long-ago', iphone);
  put(22, 'phone-hidden', { ...iphone, name: 'Hidden', push: 'cd'.repeat(32) });
  put(21, 'mac-connected', { ...mac, name: 'Connected', machine: M2 });
  put(23, 'phone-59-days', { ...iphone, name: 'Recent', push: 'ef'.repeat(32) });
  const ref = Object.fromEntries(phone.stateFor(MAX.id).devices.map((d) => [d.name, d.id]));
  const [old, recent] = [ref.iPhone, ref.Recent];
  const gone = '0123456789abcdef';                      // removed before, by hand
  edit((r) => {
    for (const d of Object.values(r.devices)) Object.assign(d, { seen_at: ago(61), access: { scout: { location: 'yes' } } });
    r.devices['phone-59-days'].seen_at = ago(59);
    r.devices['phone-hidden'].gone_at = ago(50);
    r.devices['phone-long-ago'].sid = 'f'.repeat(48);
    const each = (x) => [[old, 1], [recent, 1], [gone, 61], [gone, 1], [undefined, 70]].map(([target, days], n) => ({ id: `${x}${n}`, handle: 'scout', ...(target ? { target } : {}), at: ago(days) }));
    for (const k of ['requests', 'rules', 'inbox', 'permits']) r[k] = each(k);
    for (const k of ['widgets', 'lives']) r[k] = Object.fromEntries(each(k).map((x) => [x.id, { key: x.id, ...x }]));
    r.lives.lives4.tokens = { 'phone-long-ago': { token: 'x' }, 'phone-59-days': { token: 'y' } };
    r.events = [{ id: 'e1', at: ago(61), source: { id: old } }, { id: 'e2', at: ago(1), source: { id: recent } }];
    r.heard = [`${old}:e1`, `${recent}:e2`];
    r.presence = { place: 'home', event: 'enter', at: ago(61), device: 'phone-long-ago' };
    r.places = { home: { name: 'home', lat: 1, lng: 1, radius: 100 } };
  });
  online.add(`${MAX.id}|mac-connected`);
  assert.equal(phone.forgetOld(), 3);
  const r = phone.read(MAX.id);
  assert.deepEqual(ids(), ['mac-connected', 'phone-59-days']);
  for (const k of ['requests', 'rules', 'inbox', 'permits', 'widgets', 'lives']) assert.deepEqual(Object.values(r[k]).map((x) => x.id), [`${k}1`, `${k}3`, `${k}4`], k);
  assert.deepEqual([Object.keys(r.lives.lives4.tokens), r.events.map((e) => e.id), r.heard, r.presence, Object.keys(r.places)], [['phone-59-days'], ['e2'], [`${recent}:e2`], null, ['home']]);
  assert.ok(!new RegExp(`${old}|long-ago|${M1}|${iphone.push}`).test(fs.readFileSync(file(MAX), 'utf8')));
  online.clear();
  assert.equal(phone.forgetOld(), 0, 'it was here until now');
  clean();
});
test('the hourly cleaning deletes it from the file itself: 61 days ago goes, 59 days ago stays', async () => {
  const cleaning = await import('../server/trust-clean.js');
  put(24, 'phone-61-days', iphone);
  put(24, 'phone-only-59', { ...iphone, name: 'Recent', push: 'ef'.repeat(32) });
  edit((r) => { r.devices['phone-61-days'].seen_at = ago(61); r.devices['phone-only-59'].seen_at = ago(59); });
  const onDisk = () => fs.readFileSync(path.join(dir, 'records', 'phones', 'c_max.json'), 'utf8');
  assert.deepEqual(Object.keys(JSON.parse(onDisk()).devices), ['phone-61-days', 'phone-only-59']);
  assert.equal((await cleaning.sweep()).devices, 1);
  assert.deepEqual(Object.keys(JSON.parse(onDisk()).devices), ['phone-only-59']);
  assert.ok(!onDisk().includes('phone-61-days') && !onDisk().includes(iphone.push));
  clean();
});
test('the machine is in no answer', async () => {
  const said = [put(18, 'mac-secret-1', { ...mac, machine: M1 }), phone.stateFor(MAX.id, as(18)), phone.status(spec, MAX.id, 'http://beetle.test'), phone.appsOf(MAX.id)];
  const { deviceAt } = phone;
  assert.ok(deviceAt(phone.read(MAX.id), said[1].devices[0].id)[1].machine === M1, 'it is kept');
  for (const x of said) assert.ok(!JSON.stringify(x).includes(M1) && !/"machine"/.test(JSON.stringify(x)));
  assert.match(fs.readFileSync(new URL('../server/my-data.js', import.meta.url), 'utf8'), /const SECRET = .*\|machine\)/);
  clean();
});
test('as Beetle starts, computers whose sign-in ended go; not when the list of sign-ins says nothing', () => {
  const at = fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-once-start-'));
  const phones = path.join(at, 'records', 'phones');
  const start = (sessions) => {
    fs.mkdirSync(phones, { recursive: true });
    const d = (body, s) => ({ ...body, sid: s, seen_at: ago(1), added_at: ago(3) });
    fs.writeFileSync(path.join(phones, path.basename(file(MAX))), JSON.stringify({ carbon: MAX.id, access: { modes: {}, silicons: {} }, devices: { 'mac-gone-1': d(mac, sid(1)), 'phone-gone': d(iphone, sid(1)), 'mac-blocked': d(mac, sid(2)) } }));
    fs.writeFileSync(path.join(at, 'sessions.json'), sessions);
    return execFileSync(process.execPath, ['--input-type=module', '-e', `const p = await import(${JSON.stringify(new URL('../server/phone.js', import.meta.url).href)}); p.boot(); console.log('ids ' + Object.keys(p.read('c:max').devices).sort().join(' ')); process.exit(0);`], { env: { ...process.env, BEETLE_DATA: at }, encoding: 'utf8' }).match(/^ids (.*)$/m)[1];
  };
  try {
    assert.equal(start(JSON.stringify({ [sid(2)]: { ...signIn(MAX), blocked: { org: 'acme', app: 'dm', at: 1 } } })), 'mac-blocked phone-gone');
    for (const nothing of ['{}', '{"broken']) assert.equal(start(nothing), 'mac-blocked mac-gone-1 phone-gone', nothing);
  } finally { fs.rmSync(at, { recursive: true, force: true }); }
});
