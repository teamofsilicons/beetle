// The numbers of the admin panel (server/admin-numbers.js) against a PostHog on this machine: what is asked and how often,
// whose a uuid is, the three states a page knows, and that the key goes to PostHog and nowhere else.
// Run from the project folder: node --test test/admin-numbers.test.js
import { test, before, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { POSTHOG_KEY, createWorld, envFor, seed } from './standins/admin.js';

let world, data, numbers, watch;
const said = [];
before(async () => {
  world = await createWorld();
  data = fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-numbers-'));
  seed(data);
  Object.assign(process.env, envFor(world, { data, admin: 'https://admin.beetle.example.com' }), { BEETLE_DATA: data, SILICON_HOME: data, BEETLE_ISOLATE: '0' });
  mock.method(console, 'error', (...a) => said.push(a.join(' ')));
  numbers = await import('../server/admin-numbers.js');
  watch = await import('../server/admin-watch.js');
  await watch.look();
});
after(async () => { mock.restoreAll(); await world.close(); fs.rmSync(data, { recursive: true, force: true }); });

test('PostHog that heard nothing yet: every part is connected, and empty', async () => {
  world.posthog = 'empty';
  const all = await Promise.all(numbers.parts.map((p) => numbers.part(p)));
  assert.deepEqual(all.map((a) => [a.state, a.empty]), numbers.parts.map(() => ['on', true]));
  assert.equal(all.find((a) => a.part === 'regulars_now').percent, null);
});

test('each query is the one of docs/analytics.md, asked by its name, two at a time, and not again for a quarter of an hour', async (t) => {
  world.posthog = 'on';
  world.queries.length = 0;
  world.slow = 30;
  world.most = 0;
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 16 * 60e3 });
  await Promise.all(numbers.parts.flatMap((p) => [numbers.part(p), numbers.part(p)]));
  assert.deepEqual(world.queries.map((q) => q.name).sort(), [...numbers.parts].sort());
  assert.equal(world.queries.every((q) => q.kind === 'HogQLQuery' && q.query === numbers.QUERIES[q.name]), true);
  assert.equal(world.most, 2);
  await Promise.all(numbers.parts.map((p) => numbers.part(p)));
  assert.equal(world.queries.length, numbers.parts.length);
  world.slow = 0;
  const doc = path.join(import.meta.dirname, '..', 'docs', 'analytics.md');
  if (!fs.existsSync(doc)) return;                       // it comes with the analytics
  const theirs = Object.fromEntries([...fs.readFileSync(doc, 'utf8').matchAll(/```sql\n-- name: (\w+)\n([\s\S]*?)```/g)].map((m) => [m[1], m[2].trim()]));
  assert.deepEqual(Object.fromEntries(Object.entries(numbers.QUERIES).map(([k, q]) => [k, q.trim()])), theirs);
});

test('a uuid gets its name here, and one nobody has a name for is counted and not shown', async () => {
  const a = await numbers.part('accounts');
  assert.deepEqual(a.list.slice(0, 4).map((r) => [r.name, r.state]), [['Farid Aziz', 'stuck'], ['Ivo Petrov', 'stuck'], ['Chika Mori', 'quiet'], ['Ben Okafor', 'quiet']]);
  assert.deepEqual([a.list.length, a.nameless, a.states.regular], [8, 1, 2]);
  assert.deepEqual(numbers.useOf('c:ana'), { state: 'regular', days7: 6, days28: 21, talked: a.list.find((r) => r.id === 'c:ana').talked, at: a.at });
  const b = await numbers.part('blocked_today');
  assert.deepEqual(b.list.map((r) => [r.name, r.reason, r.works]), [['Devika Rao', 'limit', false], ['Chika Mori', 'signed_out', false], ['Ana Lopes', 'limit', true]]);
  const o = await numbers.part('organizations');
  assert.deepEqual([o.list.length, o.nameless], [0, 2]);           // Beetle has no organizations of its own yet
});

test('when PostHog doesn’t answer, the last numbers stay, with their time and why', async (t) => {
  const was = await numbers.part('versions');
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 40 * 60e3 });
  world.posthog = 'away';
  const now = await numbers.part('versions');
  assert.deepEqual([now.state, now.at, now.list], ['on', was.at, was.list]);
  assert.match(now.old, /doesn’t answer/);
  world.posthog = 'refused';
  assert.match((await numbers.part('versions')).old, /refuses Beetle’s key/);
  // Told to wait, it waits, for all of them.
  world.posthog = 'busy';
  assert.match((await numbers.part('versions')).old, /too often/);
  world.posthog = 'on';
  const asked = world.queries.length;
  assert.match((await numbers.part('accounts')).old, /too often/);
  assert.equal(world.queries.length, asked);
});

test('the key goes to PostHog alone: not in an answer, not on the console', async () => {
  const all = JSON.stringify(await Promise.all(numbers.parts.map((p) => numbers.part(p))));
  assert.equal(all.includes(POSTHOG_KEY), false);
  assert.equal(said.length > 0, true);
  assert.equal(said.join('\n').includes(POSTHOG_KEY), false);
  assert.equal(world.asked.filter((a) => a.auth.includes(POSTHOG_KEY)).every((a) => /\/query\/$/.test(a.path)), true);
});

test('without a key there is nothing to ask', async () => {
  const { posthog } = await import('../server/admin-settings.js');
  const key = posthog.key;
  posthog.key = '';
  assert.deepEqual(await numbers.part('accounts'), { part: 'accounts', state: 'off' });
  assert.equal(numbers.useOf('c:ana'), null);
  posthog.key = key;
});
