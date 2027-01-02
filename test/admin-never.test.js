// What the admin panel may never hand out (docs/admin.md): chats, drafts, DNA, prompts, logs, files, tokens, keys, the
// names people gave their AI accounts and devices, the words of an error. Each of those is planted in a real Beetle with
// people in it, silicons that fail with such words and a PostHog that tells such words, and every answer there is is read.
// Run from the project folder: node --test test/admin-never.test.js
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { createHost } from './standins/host.js';
import { INTERFACE, POSTHOG_KEY, createWorld, envFor, raw, seed, signIn } from './standins/admin.js';

const SECRET = 'wombat-marmalade-7731';
const freePort = () => new Promise((resolve) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); }); });
let world, host, data, at, planted, cookie;
before(async () => {
  world = await createWorld();
  data = fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-never-'));
  planted = seed(data, { secret: SECRET });
  const port = await freePort();
  at = { port, admin: `http://admin.localhost:${port}`, Host: `admin.localhost:${port}` };
  host = await createHost({ silicons: [], data, port, env: { ...envFor(world, { data, admin: at.admin, secret: SECRET }), BEETLE_TEST_EVERY: '0.3' } });
  ({ cookie } = await signIn(at, world, 'olu'));
});
after(async () => { await host?.close(); await world?.close(); fs.rmSync(data, { recursive: true, force: true }); });

const answers = [];
const ask = async (method, target, body) => {
  const r = await raw(at.port, method, target, { Host: at.Host, Cookie: cookie, Origin: at.admin, 'Content-Type': 'application/json' }, body ? JSON.stringify(body) : '');
  answers.push({ what: `${method} ${target} ${body ? body.action || '' : ''}`, text: r.text + JSON.stringify(r.headers) });
  return r;
};
const until = async (fn) => { for (let i = 0; i < 100; i += 1) { const v = await fn(); if (v) return v; await new Promise((r) => { setTimeout(r, 100); }); } return assert.fail('not in time'); };

test('every address of the panel is asked, with people whose silicons fail in every way', async () => {
  // The silicons are up and have failed with the words in their errors.
  const kinds = { flint: 'out_of_memory', reed: 'signed_out', ember: 'limit' };
  const people = (await ask('GET', '/api/admin/people?limit=200')).body.items;
  assert.equal(people.length, 13);
  for (const p of people) {
    await until(async () => {
      const r = await ask('GET', `/api/admin/person?id=${encodeURIComponent(p.id)}`);
      assert.equal(r.status, 200, r.text);
      return r.body.silicons.every((s) => !kinds[s.handle] || s.last?.kind === kinds[s.handle]);
    });
  }
  for (const a of ['me', 'now', 'celebrations', 'machine', 'log', 'log?q=wombat', 'people?q=wombat', 'people?q=c:ana', 'nothing', 'person?id=c:nobody', `person?id=${SECRET}`]) await ask('GET', `/api/admin/${a}`);
  const PARTS = ['regulars_now', 'answers_days', 'accounts', 'organizations', 'blocked_today', 'versions', 'nope'];
  for (const [i, part] of PARTS.entries()) { world.posthog = ['refused', 'away', 'on', 'on', 'on', 'empty', 'on'][i]; await ask('GET', `/api/admin/numbers?part=${part}`); }
  world.posthog = 'on';
  for (const part of PARTS) await ask('GET', `/api/admin/numbers?part=${part}`);
});

test('and every change is made', async () => {
  const ben = (await ask('GET', '/api/admin/person?id=c:ben')).body;
  const ana = (await ask('GET', '/api/admin/person?id=c:ana')).body;
  const change = async (action, home, target, more = {}) => {
    await ask('POST', '/api/admin/check', { action, home, target, ...more });
    return ask('POST', '/api/admin/do', { action, home, target, reason: 'They wrote to us', confirm: home, despite: true, ...more });
  };
  await change('silicon.restart', 'c:ben', 'flint');                          // it never comes up: its error has the words in it
  await change('silicon.stop', 'c:ana', 'pebble');
  await change('silicon.start', 'c:ana', 'pebble');
  await change('home.restart', 'c:ben');
  await change('limits.refresh', 'c:ana');
  await change('account.check', 'c:ana', ana.accounts.list[0].ref);
  await change('apps.update', 'c:ana');
  await change('home.limit', 'c:ana', null, { value: { memory: '512M' } });
  await change('device.signout', 'c:ben', ben.devices[0].ref);
  await change('home.pause', 'c:ben');
  await change('home.lift', 'c:ben');
  await change('silicon.restart', 'c:ben', SECRET);
  await change(SECRET, SECRET, SECRET);
  const log = (await ask('GET', '/api/admin/log?limit=200')).body.items;
  assert.equal(log.filter((e) => e.type === 'change').length >= 11, true);
});

test('none of it is in any answer', () => {
  const session = Object.values(planted.sessions)[0];
  const never = {
    'what was said, drawn from anywhere': SECRET, 'a device’s name': '’s wombat', 'a silicon’s key': planted.stk, 'the Interface’s secret': INTERFACE.secret, 'PostHog’s key': POSTHOG_KEY,
    ...Object.fromEntries(Object.entries(planted.sids).map(([k, sid]) => [`the sign-in of ${k}`, sid])), 'a refresh token': session.tokens.refresh_token,
    'a prompt’s place': 'prompts/me.md', 'where it lies on the disk': data, 'an account’s own id': 'ana-0', 'a device’s own id': 'device-ana-0',
  };
  for (const { what, text } of answers) {
    for (const [name, words] of Object.entries(never)) {
      if (what.includes(words)) continue;                                      // the asker's own words, in the address
      assert.equal(text.includes(words), false, `${name} is in the answer to ${what}`);
    }
    assert.doesNotMatch(text, /\b(stk-|bif_|rt_|at_wombat|phx_|sifr_|eyJ)/, what);
    assert.doesNotMatch(text, /Traceback|\/home\/|429 usage|401 unauthorized/, what);
  }
  // It was there to be found: in the people's own folders and logs.
  assert.match(fs.readFileSync(path.join(data, 'chats', 'pebble', 'c_ana.jsonl'), 'utf8'), /wombat/);
  assert.equal(answers.length > 60, true);
});

test('what the panel writes down for itself has none of it either', () => {
  const dir = path.join(data, 'records', 'admin');
  const kept = fs.readdirSync(dir).map((f) => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n');
  for (const words of [SECRET, planted.stk, POSTHOG_KEY, INTERFACE.secret, ...Object.values(planted.sids)]) assert.equal(kept.includes(words), false);
});

test('an answer with something like a key in it is kept back, and so is a reason', async () => {
  const { sealed, looksLikeKey } = await import('../server/admin-safe.js');
  for (const k of [`stk-${'a1'.repeat(10)}`, `bif_${'a1'.repeat(20)}`, 'sk-ant-api03-abcdefghijklmnop', `phx_${'x'.repeat(30)}`, 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.x', 'Bearer abcdefghijklmnopqrstuv']) {
    assert.equal(looksLikeKey(k), true, k);
    assert.throws(() => sealed({ items: [{ name: `a ${k}` }] }), /kept this answer back/);
  }
  assert.equal(sealed({ name: 'Ana Lopes', id: 'c:ana', text: 'Their silicon task-runner has been starting for 3 minutes.' }).includes('Ana'), true);
  const r = await ask('POST', '/api/admin/do', { action: 'limits.refresh', home: 'c:ana', reason: `their key is stk-${'a1'.repeat(10)}`, confirm: 'c:ana' });
  assert.deepEqual([r.status, r.body.error.code], [400, 'reason_key']);
});
