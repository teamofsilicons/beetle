// The switches for celebrations in the admin panel (docs/admin.md, docs/celebrations.md): what is on today and what comes,
// off for one of them, one country or all, and on again; who may, what the log says, and that it counts at once for somebody
// who has Beetle open. A real Beetle on a day of its own, with stand-in people (standins/admin.js).
// Run from the project folder: node --test test/admin-celebrations.test.js
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { createHost } from './standins/host.js';
import { createWorld, envFor, raw, seed, signIn } from './standins/admin.js';

const freePort = () => new Promise((resolve) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); }); });
let world, host, data, at, sids;
const who = {};
before(async () => {
  world = await createWorld();
  data = fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-celebrate-'));
  ({ sids } = seed(data));
  const port = await freePort();
  at = { port, admin: `http://admin.localhost:${port}`, Host: `admin.localhost:${port}` };
  host = await createHost({ silicons: [], data, port, env: { ...envFor(world, { data, admin: at.admin }), BEETLE_DAY: '2027-01-02', BEETLE_STANDIN: '1' } });
  for (const w of ['ada', 'mia']) who[w] = (await signIn(at, world, w)).cookie;
});
after(async () => { await host?.close(); await world?.close(); fs.rmSync(data, { recursive: true, force: true }); });

const ask = (w, method, target, body) => raw(at.port, method, `/api/admin/${target}`, { Host: at.Host, Cookie: who[w], Origin: at.admin, 'Content-Type': 'application/json' }, body ? JSON.stringify(body) : '');
const ok = (r) => { assert.equal(r.status, 200, r.text); return r.body; };
const no = (r, code) => { assert.equal(r.body?.error?.code, code, r.text); return r.body.error; };
const page = async (w = 'ada') => ok(await ask(w, 'GET', 'celebrations'));
const now = async (w = 'ada') => ok(await ask(w, 'GET', 'now')).news.filter((n) => n.kind === 'celebration');
const check = (target, action = 'celebrations.off') => ask('ada', 'POST', 'check', { action, target });
const off = (target, value, more = {}) => ask('ada', 'POST', 'do', { action: 'celebrations.off', target, confirm: target, reason: 'Something terrible happened', value, ...more });
const on = (id) => ask('ada', 'POST', 'do', { action: 'celebrations.on', target: id, confirm: id, reason: 'It is time again' });
const day = async (d) => { const r = await raw(at.port, 'GET', `/api/dev/today?day=${d}`, { Host: `127.0.0.1:${at.port}` }); assert.equal(r.status, 200, r.text); };
// What Ana's Beetle shows, where she is.
const seen = async (zone) => { const r = await raw(at.port, 'GET', `/api/today?zone=${encodeURIComponent(zone)}`, { Host: `127.0.0.1:${at.port}`, Cookie: `beetle_sid=${sids.ana}` }); assert.equal(r.status, 200, r.text); return r.body.look?.title || null; };
const line = (a, id) => [...a.now, ...a.next].find((x) => x.id === id);

test('what is on today and what comes, for everybody on the team; the picture and no other file', async () => {
  for (const w of ['ada', 'mia']) {
    const a = await page(w);
    const x = line(a, 'new-year');
    assert.deepEqual([a.now[0].id, x.key, x.words, x.first, x.last, x.everywhere, x.countries, x.off], ['new-year', 'new-year:2027-01-01', 'Happy New Year', '2027-01-01', '2027-01-07', true, [], null]);
    assert.ok(a.next.length > 3 && a.next.every((l) => l.first > '2027-01-02' && l.first <= '2027-02-02' && l.countries.length));
    assert.deepEqual([a.off, a.all, Object.keys(a.birthdays).sort()], [[], null, ['off', 'picture']]);
    assert.ok(!/ana|lopes/i.test(JSON.stringify(a.birthdays)), 'whose birthday it is stays out');
  }
  const { src } = line(await page(), 'new-year').picture;
  const r = await raw(at.port, 'GET', src, { Host: at.Host });
  assert.deepEqual([r.status, r.headers['content-type']], [200, 'image/svg+xml']);
  for (const p of ['/celebrate/new-year-garland.svg', '/celebrate/new-year-scene.png', '/celebrate/', '/celebrate/..%2findex.html', '/celebrate/nothing-scene.svg']) assert.equal((await raw(at.port, 'GET', p, { Host: at.Host })).status, 404, p);
});

test('on the first page it stands below everything that waits, with its switch, and doesn’t count as something to do', async () => {
  const [n] = await now();
  assert.deepEqual([n.title, n.text, n.level, n.to, n.act], ['New Year is on today', 'Everywhere, until 7 January.', 'note', '#/celebrations', { action: 'celebrations.off', target: 'new-year:2027-01-01', label: 'Switch off' }]);
  assert.equal(ok(await ask('ada', 'GET', 'now')).news.at(-1).kind, 'celebration');
});

test('only owners and admins switch, with a reason and a confirmation, and the log has it', async () => {
  for (const what of ['check', 'do']) no(await ask('mia', 'POST', what, { action: 'celebrations.off', target: '*', confirm: '*', reason: 'Because', value: { until: 'on' } }), 'look_only');
  no(await off('new-year:2027-01-01', { until: 'over' }, { reason: '' }), 'reason_missing');
  no(await off('new-year:2027-01-01', { until: 'over' }, { confirm: 'x' }), 'not_confirmed');
  no(await off('new-year:2027-01-01', { until: 'forever' }), 'invalid_input');
  no(await off('new-year:2027-01-01', { until: 'over', where: 'XX' }), 'invalid_input');
  no(await off('nothing:2027-01-01', { until: 'over' }), 'not_found');
  assert.equal((await page()).off.length, 0);

  const c = ok(await check('new-year:2027-01-01'));
  assert.deepEqual([c.title, c.subject.label, c.subject.note, c.fields.map((f) => [f.name, f.start]), c.confirm], ['Switch off New Year', 'New Year', 'Everywhere', [['where', ''], ['until', 'over']], 'new-year:2027-01-01']);
  assert.ok(c.fields[0].options.some((o) => o[0] === 'IN' && o[1] === 'India' && o[2] === 'Only in'));
});

test('only in one country: there it goes at once, elsewhere it stays', async () => {
  assert.deepEqual([await seen('Asia/Kolkata'), await seen('Europe/Paris')], ['Happy New Year', 'Happy New Year']);
  assert.equal(ok(await off('new-year:2027-01-01', { until: 'over', where: 'IN' })).how, 'Off until 7 January.');
  assert.deepEqual([await seen('Asia/Kolkata'), await seen('Europe/Paris')], [null, 'Happy New Year']);
  const a = await page();
  assert.equal((await now())[0].text, 'Everywhere but in India, until 7 January.');
  assert.deepEqual([line(a, 'new-year').off, line(a, 'new-year').offIn], [null, ['India']]);
  assert.deepEqual([a.off[0].country.name, a.off[0].by, a.off[0].why, a.off[0].until], ['India', { id: 'c:ada.tos', name: 'Ada Novak' }, 'Something terrible happened', '2027-01-07']);
  const e = ok(await ask('mia', 'GET', 'log?type=changes')).items[0];
  assert.deepEqual([e.title, e.reason, e.by.id, e.state, e.how, e.home], ['Switch off New Year in India', 'Something terrible happened', 'c:ada.tos', 'done', 'Off until 7 January.', null]);
  const back = ok(await check(a.off[0].id, 'celebrations.on'));
  assert.deepEqual([back.title, back.fields], ['Switch on New Year in India', []]);
  assert.match(back.says, /switched off only in India/);
  ok(await on(a.off[0].id));
  no(await on(a.off[0].id), 'on');
  assert.equal(await seen('Asia/Kolkata'), 'Happy New Year');
});

test('everything off, until somebody switches it on again: the first page says so, and it comes back as a whole', async () => {
  const c = ok(await check('*'));
  assert.deepEqual([c.title, c.fields.map((f) => [f.name, f.start])], ['Switch off all celebrations', [['where', ''], ['until', 'on']]]);
  ok(await off('*', { until: 'on', where: '' }));
  const a = await page();
  assert.ok(a.all && a.birthdays.off === a.all && [...a.now, ...a.next].every((x) => x.off === a.all));
  assert.equal(await seen('Europe/Paris'), null);
  const list = await now();
  assert.deepEqual(list.map((n) => [n.title, n.act.label, n.act.target]), [['All celebrations are switched off', 'Switch on', a.all]]);
  assert.match(list[0].text, /^Ada Novak did it on .*, until somebody switches them on again\.$/);
  no(await check('*'), 'off');
  no(await check('new-year:2027-01-01'), 'off');
  assert.match(ok(await check(a.all, 'celebrations.on')).says, /^All celebrations were switched off together, so all of them come back, in every country\./);
  ok(await on(a.all));
  assert.equal(await seen('Europe/Paris'), 'Happy New Year');
});

test('birthdays have one switch, for everybody', async () => {
  const c = ok(await check('birthday'));
  assert.deepEqual([c.title, c.fields.map((f) => f.name)], ['Switch off birthdays', ['until']]);
  ok(await off('birthday', { until: 'over' }));
  const a = await page();
  assert.ok(a.birthdays.off);
  assert.deepEqual([line(a, 'new-year').off, (await now()).map((n) => n.title)], [null, ['New Year is on today']]);
  ok(await on(a.birthdays.off));
});

test('twice within weeks: the one that was meant, and not the one that comes first', async () => {
  await day('2027-12-20');
  const before_ = (await page()).next.filter((x) => x.id === 'christmas');
  assert.ok(before_.length >= 2, JSON.stringify(before_.map((x) => x.key)));
  const january = before_.find((x) => x.first === '2028-01-07');
  assert.equal(ok(await off(january.key, { until: 'over', where: '' })).how, 'Off until 7 January.');
  const lines = (await page()).next.filter((x) => x.id === 'christmas');
  assert.deepEqual(lines.filter((x) => x.off).map((x) => x.first), ['2028-01-07']);
  ok(await on(lines.find((x) => x.off).off));
  // On a day when nothing is on, all of them can only go until somebody switches them on again.
  await day('2027-12-20');
  const c = ok(await check('*'));
  if (!(await page()).now.length) assert.deepEqual(c.fields.find((f) => f.name === 'until').options.map((o) => o[0]), ['on']);
});
