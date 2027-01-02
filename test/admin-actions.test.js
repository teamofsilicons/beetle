// Looking after people in the admin panel (docs/admin.md): what it says is wrong, what it changes, that each change asks for a
// reason and a confirmation, warns, and is in the log. A real Beetle with stand-in people and silicons (standins/admin.js).
// Run from the project folder: node --test test/admin-actions.test.js
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { createHost } from './standins/host.js';
import { createWorld, envFor, raw, seed, signIn } from './standins/admin.js';

const freePort = () => new Promise((resolve) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); }); });
let world, host, data, at, cookie, sids;
before(async () => {
  world = await createWorld();
  data = fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-care-'));
  ({ sids } = seed(data));
  const port = await freePort();
  at = { port, admin: `http://admin.localhost:${port}`, Host: `admin.localhost:${port}` };
  host = await createHost({ silicons: [], data, port, env: { ...envFor(world, { data, admin: at.admin }), BEETLE_TEST_EVERY: '0.3' } });
  ({ cookie } = await signIn(at, world, 'ada'));
});
after(async () => { await host?.close(); await world?.close(); fs.rmSync(data, { recursive: true, force: true }); });

const ask = (method, target, body) => raw(at.port, method, `/api/admin/${target}`, { Host: at.Host, Cookie: cookie, Origin: at.admin, 'Content-Type': 'application/json' }, body ? JSON.stringify(body) : '');
const person = async (h) => (await ask('GET', `person?id=c:${h}`)).body;
const change = (action, h, target, more = {}) => ask('POST', 'do', { action, home: `c:${h}`, target, reason: 'They wrote to us', confirm: `c:${h}`, ...more });
const until = async (what, fn) => { for (let i = 0; i < 100; i += 1) { const v = await fn(); if (v) return v; await new Promise((r) => { setTimeout(r, 100); }); } return assert.fail(`not in time: ${what}`); };
const theirs = (sid, route, body) => raw(at.port, body ? 'POST' : 'GET', route, { Host: `127.0.0.1:${at.port}`, Cookie: `beetle_sid=${sid}`, 'Content-Type': 'application/json' }, body ? JSON.stringify(body) : '');

test('“my silicon doesn’t answer”: each reason is said in plain words, worst first, with what to do', async () => {
  const first = (x) => x.findings[0] || {};
  const ben = await until('flint crashed', async () => { const x = await person('ben'); return x.silicons[0].crashes > 0 && x.silicons[0].state === 'crashed' && x; });
  assert.match(first(ben).text, /^Flint crashed .*ran out of memory/);
  assert.deepEqual(first(ben).act, { action: 'silicon.restart', target: 'flint', label: 'Restart Flint' });
  const chika = await person('chika');
  assert.match(first(chika).text, /Their only AI account \(Claude\) is signed out/);
  assert.match(first(chika).tell, /sign the account in again/);
  const dev = await person('dev2');
  assert.match(first(dev).text, /reached the limit/);
  assert.equal(Date.parse(first(dev).until) > Date.now() + 46 * 60e3, true);
  assert.match(first(await person('ema')).text, /paused this Home 3 hours ago.*filled the disk/);
  assert.match(first(await person('farid')).text, /No AI account is connected/);
  assert.match((await person('hana')).findings.map((f) => f.text).join(' '), /Silicon DM.*Cove is paused/s);
  const ana = await until('pebble and moss run', async () => { const x = await person('ana'); return x.silicons.every((s) => s.state === 'running') && x; });
  assert.equal(ana.findings.filter((f) => f.level === 'bad').length, 0);
  assert.deepEqual(ana.accounts.list.map((a) => [a.provider, a.state]), [['Claude', 'connected'], ['ChatGPT', 'connected']]);
  assert.deepEqual(ana.devices.map((d) => d.kind).sort(), ['A browser', 'Mac', 'iPhone']);
});

test('a person is found by name, id, uuid, or what their silicon is called', async () => {
  const find = async (q) => (await ask('GET', `people?q=${encodeURIComponent(q)}`)).body.items.map((p) => p.id);
  assert.deepEqual(await find('chika'), ['c:chika']);
  assert.deepEqual(await find('mori'), ['c:chika']);
  assert.deepEqual(await find('c:gus'), ['c:gus']);
  assert.deepEqual(await find('00000000-0000-4000-8000-000000000002'), ['c:ben']);
  assert.deepEqual(await find('si:reed'), ['c:chika']);
  assert.deepEqual(await find('nobody like this'), []);
  const need = (await ask('GET', 'people?show=need&sort=need')).body;
  assert.equal(need.items[0].health, 'bad');
  assert.equal(need.items.some((p) => p.id === 'c:ivo'), false);
  const now = (await ask('GET', 'now')).body;
  assert.equal(now.needs[0].health, 'bad');
  assert.equal(now.needs.some((n) => n.person.id === 'c:gus'), true);
});

test('an organization stands where a person does, and its people lead to it', async () => {
  const acme = await until('quartz failed', async () => { const x = (await ask('GET', 'person?id=org:acme')).body; return x.silicons[0].last && x; });
  assert.match(acme.person.name, /^(acme|Acme Studio)$/);            // its name comes with server/orgs.js
  assert.deepEqual([acme.person.kind, acme.home.state === 'none', acme.silicons[0].maker], ['organization', false, { id: 'c:lena.acme', name: 'Lena Voss' }]);
  assert.deepEqual(acme.people.map((p) => p.id).sort(), ['c:lena.acme', 'c:omar.acme']);
  assert.match(acme.findings[0].text, /signed out, so no silicon can think/);
  assert.match(acme.findings[0].tell, /An owner or admin of theirs can\.$/);
  const lena = (await ask('GET', 'person?id=c:lena.acme')).body;
  assert.deepEqual([lena.home.state, lena.silicons.length, lena.accounts.list.length, lena.works.id, lena.works.health], ['none', 0, 0, 'org:acme', 'bad']);
  assert.deepEqual([lena.findings[0].level, lena.findings[0].go.id], ['bad', 'org:acme']);
  assert.match(lena.findings[0].text, /^Something is wrong in (acme|Acme Studio)’s Home.*signed out/);
  // In the lists it stands once, at the organization.
  const needs = (await ask('GET', 'now')).body.needs.map((n) => n.person.id);
  assert.deepEqual(needs.filter((id) => id.includes('acme')), ['org:acme']);
  assert.deepEqual((await ask('GET', 'people?show=organizations')).body.items.map((p) => [p.id, p.people]), [['org:acme', 2]]);
  assert.deepEqual((await ask('GET', 'people?q=quartz')).body.items.map((p) => p.id), ['org:acme']);
  assert.equal((await ask('GET', 'people?q=org:acme')).body.items[0].id, 'org:acme');
  // And it is looked after like anyone.
  const done = await ask('POST', 'do', { action: 'silicon.restart', home: 'org:acme', target: acme.silicons[0].handle, reason: 'Lena wrote to us', confirm: 'org:acme', despite: true });
  assert.deepEqual([done.status, done.body.how], [200, 'It is running.']);
  assert.deepEqual((await ask('GET', 'log?home=org:acme')).body.items.map((e) => [e.title, e.home.id]), [['Restart Quartz', 'org:acme']]);
});

test('a change needs a reason, the id of whom it is about, and a second yes when it cuts something short', async () => {
  const pid = (await person('ana')).silicons.find((s) => s.handle === 'moss').since;
  assert.equal((await change('silicon.restart', 'ana', 'moss', { reason: '  ' })).body.error.code, 'reason_missing');
  assert.equal((await change('silicon.restart', 'ana', 'moss', { confirm: 'c:ben' })).body.error.code, 'not_confirmed');
  const warned = await change('silicon.restart', 'ana', 'moss');
  assert.deepEqual([warned.status, warned.body.error.code], [409, 'in_the_middle']);
  assert.match(warned.body.error.message, /Moss is at work right now/);
  const asked = (await ask('POST', 'check', { action: 'silicon.restart', home: 'c:ana', target: 'moss' })).body;
  assert.deepEqual([asked.title, asked.person.name, asked.warnings.length, asked.typed], ['Restart Moss', 'Ana Lopes', 1, false]);
  assert.equal((await person('ana')).silicons.find((s) => s.handle === 'moss').since, pid);      // nothing was done so far
  const done = await change('silicon.restart', 'ana', 'moss', { despite: true });
  assert.deepEqual([done.status, done.body.how], [200, 'It is running.']);
  assert.notEqual((await person('ana')).silicons.find((s) => s.handle === 'moss').since, pid);
  // Somebody else's silicon is not theirs, and there are no other changes than there are.
  assert.equal((await change('silicon.restart', 'ana', 'flint')).status, 404);
  for (const a of ['silicon.delete', 'constructor', '__proto__', '']) assert.equal((await change(a, 'ana', 'moss')).status, 400, a);
});

test('the log has who, what, whom, why, when and how it ended, and the silicon’s own log has that we did it', async () => {
  const [e] = (await ask('GET', 'log?type=changes')).body.items;
  assert.deepEqual([e.by.id, e.by.role, e.title, e.home.id, e.target, e.reason, e.state, e.how, e.despite], ['c:ada.tos', 'admin', 'Restart Moss', 'c:ana', 'si:moss', 'They wrote to us', 'done', 'It is running.', true]);
  const own = fs.readdirSync(path.join(data, 'logs')).map((f) => path.join(data, 'logs', f)).flatMap((f) => (fs.statSync(f).isDirectory() ? fs.readdirSync(f).map((x) => path.join(f, x)) : [f])).map((f) => fs.readFileSync(f, 'utf8')).join('');
  assert.match(own, /Beetle’s team restarts it/);
  assert.doesNotMatch(own, /ada\.tos|Ada Novak|They wrote to us/);
  const failed = await change('silicon.restart', 'ben', 'flint');
  assert.equal(failed.status, 502);
  const [f] = (await ask('GET', 'log?q=flint')).body.items;
  assert.deepEqual([f.state, f.home.name], ['failed', 'Ben Okafor']);
  assert.match(f.how, /did not come up: it ran out of memory/);
  const kinds = (await ask('GET', 'log?type=sign-ins')).body.items.map((x) => x.type);
  assert.equal(kinds.includes('in'), true);
});

test('opening something is a line of the log too: who, what and when', async () => {
  process.env.BEETLE_DATA = data;
  const log = await import('../server/admin-log.js');
  log.opened({ id: 'c:mia.tos', name: 'Mia Costa', role: 'member' }, { title: 'report 14', home: { id: 'c:ben', name: 'Ben Okafor' } });
  const [e] = (await ask('GET', 'log?type=opened')).body.items;
  assert.deepEqual([e.type, e.by.id, e.title, e.home.id, Date.now() - Date.parse(e.at) < 60e3], ['opened', 'c:mia.tos', 'report 14', 'c:ben', true]);
  for (const type of ['changes', 'sign-ins']) assert.equal((await ask('GET', `log?type=${type}`)).body.items.some((x) => x.type === 'opened'), false);
});

test('a change that can’t be written down is not made', async () => {
  const dir = path.join(data, 'records', 'admin');
  const file = path.join(dir, `log-${new Date().toISOString().slice(0, 7)}.jsonl`);
  fs.chmodSync(file, 0o400);
  try {
    const was = (await person('june')).silicons[0].since;
    const r = await change('silicon.restart', 'june', 'fern', { despite: true });
    assert.deepEqual([r.status, r.body.error.code], [503, 'log_unwritable']);
    assert.equal((await person('june')).silicons[0].since, was);
  } finally { fs.chmodSync(file, 0o600); }
});

test('a silicon stopped here is paused for its person, who can resume it', async () => {
  assert.equal((await change('silicon.stop', 'ana', 'pebble', { despite: true })).body.how, 'It is paused.');
  assert.equal((await person('ana')).silicons.find((s) => s.handle === 'pebble').state, 'paused');
  assert.equal((await theirs(sids.ana, '/api/silicons/pebble/action', { action: 'resume' })).status, 200);
  await until('pebble runs', async () => (await person('ana')).silicons.find((s) => s.handle === 'pebble').state === 'running');
});

test('a paused Home: nothing runs, nobody can start it, a restart of Beetle doesn’t either, and lifting it brings back what ran', async () => {
  const ask1 = (await ask('POST', 'check', { action: 'home.pause', home: 'c:ana' })).body;
  assert.equal(ask1.typed, true);
  assert.equal((await change('home.pause', 'ana', null, { despite: true })).status, 200);
  let x = await person('ana');
  assert.equal(x.home.state, 'paused');
  assert.deepEqual([x.home.held.by, x.home.held.why], ['Ada Novak', 'They wrote to us']);
  assert.equal(x.silicons.some((s) => s.state === 'running'), false);
  assert.equal((await change('silicon.start', 'ana', 'pebble')).body.error.code, 'home_paused');
  const own = await theirs(sids.ana, '/api/silicons/pebble/action', { action: 'resume' });
  assert.deepEqual([own.status, own.body.error.code], [409, 'home_paused']);
  assert.match(own.body.error.message, /Beetle’s team paused this Home/);
  await host.stop();
  await host.start();
  ({ cookie } = await signIn(at, world, 'ada'));
  await new Promise((r) => { setTimeout(r, 700); });
  x = await person('ana');
  assert.equal(x.home.state, 'paused');
  assert.equal(x.silicons.some((s) => s.state === 'running'), false);
  const lifted = await change('home.lift', 'ana');
  assert.deepEqual([lifted.status, lifted.body.how], [200, 'All 2 silicons are running.']);
  assert.equal((await change('home.lift', 'ana')).body.error.code, 'not_paused');
});

test('a Home restarts whole', async () => {
  const r = await change('home.restart', 'june', null, { despite: true });
  assert.deepEqual([r.status, r.body.how], [200, 'It is running.']);
});

test('a device signed out is out of Beetle at once, and nothing else of theirs is', async () => {
  const x = await person('ana');
  const mac = x.devices.find((d) => d.kind === 'Mac');
  const r = await change('device.signout', 'ana', mac.ref);
  assert.deepEqual([r.status, r.body.title], [200, 'Sign out Mac, MacBook Pro']);
  assert.equal((await theirs(sids.ana, '/api/silicons')).status, 401);
  assert.equal((await theirs(sids.ana1, '/api/silicons')).status, 200);
  const after = (await person('ana')).devices.find((d) => d.kind === 'Mac');
  assert.deepEqual([after.out, after.ref], [true, null]);
  assert.equal((await change('device.signout', 'ana', mac.ref)).status, 404);
  assert.ok(JSON.parse(fs.readFileSync(path.join(data, 'records/phones/c_ana.json'), 'utf8')).devices['device-ana-0']);      // what they set up there is kept
});

test('limits are read again, and one account checked', async () => {
  assert.equal((await change('limits.refresh', 'dev2')).body.how, '1 at the limit.');
  const dev = await person('dev2');
  const r = await change('account.check', 'dev2', dev.accounts.list[0].ref);
  assert.deepEqual([r.status, r.body.error.message], [502, 'The account is at its limit.']);
  const ana = await person('ana');
  assert.equal((await change('account.check', 'ana', ana.accounts.list[0].ref)).body.how, 'It is signed in and has something left.');
  assert.equal((await change('account.check', 'ana', 'ana-0')).status, 404);
  // Without walls between Homes there is nothing to set.
  assert.equal((await change('home.limit', 'ana', null, { value: { memory: '512M' } })).body.error.code, 'no_walls');
  assert.equal((await change('home.limit', 'ana', null, { value: { memory: '512M; rm' } })).status, 400);
  assert.equal((await change('home.limit', 'ana', null, { value: { memory: '64M' } })).status, 400);
  assert.equal((await change('home.limit', 'ana', null, { value: { memory: '9000M' } })).status, 400);
});

test('the machine, on one page', async () => {
  const m = (await ask('GET', 'machine')).body;
  assert.equal(m.counts.people, 12);
  assert.equal(m.counts.silicons, 11);
  assert.equal(m.disk.total > 0 && m.memory.total > 0, true);
  assert.deepEqual(m.services.map((s) => [s.name, s.ok]).filter(([, ok]) => !ok), []);
  assert.equal(m.errors.some((e) => e.kind === 'limit' && e.times > 0), true);
  assert.equal(m.apps.some((a) => a.system === 'Mac'), true);
  assert.equal(m.pushes.length, 1);
  assert.match(m.build, /^[0-9a-f]{12}$/);
});
