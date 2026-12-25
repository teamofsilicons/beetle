// Leaving a group ends everything there at once; Silicon DM being away lets nobody in; and a page that never
// stops writing.
//   node --test test/interface-leave.test.js
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { create, until, wait, TEAM } from './standins/interfaces.js';

const todo = { input: JSON.stringify({ type: 'list', id: 'l', key: 'todos', check: true, add: 'Add one' }) };
let t;
const [ok, no, as, read, listen] = ['ok', 'no', 'as', 'read', 'listen'].map((k) => (...a) => t[k](...a));
const settle = () => wait(2100);                                         // who is in a group is asked again after two seconds
before(async () => { t = await create({ silicons: ['scout', 'nova'] }); });
after(async () => { await t?.close(); });

test('who leaves a group is out at once: a silicon can change nothing, and its code stops; a carbon sees nothing', async () => {
  await ok('scout', 'panel', 'put', 'todos', '-', '--title', 'To-dos', '--group', 'g:team', todo);
  await ok('scout', 'action', 'put', 'ask', '--label', 'Ask', '--tells', '--group', 'g:team');
  await ok('scout', 'block', 'put', 'clock', '--slot', 'banner', '--text', '<script>1</script>', '--group', 'g:team');
  assert.equal((await read('ana', TEAM)).blocks.length, 1);
  t.groups['g:team'].in = ['c:dev', 'si:nova'];
  await settle();
  assert.match(await no('scout', 'title', 'Mine', '--group', 'g:team'), /not in a group g:team/);
  for (const [method, route, body] of [['GET', '/custom'], ['GET', '/storage'], ['PUT', '/storage/a', { value: 1 }], ['PUT', '/live', { version: 1 }], ['PUT', '/title', { title: 'x' }], ['GET', '/screenshot'], ['GET', '/versions'], ['POST', '/toast', { text: 'x' }]]) {
    const r = await t.asks('scout', method, `${route}?group=g:team`, body);
    assert.deepEqual([r.status, r.body.error?.code], [403, 'not_your_group'], `${method} ${route}`);
  }
  assert.ok(!(await ok('scout', 'whoami')).includes('Launch team'));
  await as('ana', 'PUT', `${TEAM}/storage/x`, { value: 1 });
  assert.equal((await as('ana', 'PUT', `${TEAM}/storage/x`, { value: 1 })).status, 404);
  const dev = await read('dev', TEAM);
  assert.deepEqual([dev.blocks, dev.without], [[], ['si:scout']]);
  assert.ok(dev.standard.panels.length, 'what any app draws is no code: it stays');
  assert.equal(dev.storage.x, undefined);
  // What a page reads may be a few seconds old, no more.
  assert.ok(await until(async () => !(await read('ana', TEAM)).standard.panels.length, 8000), 'Ana still sees it');
  // Its button reaches one that is still there.
  const r = await as('dev', 'POST', `${TEAM}/tap`, { id: 'dev-ask-9', action: 'ask' });
  assert.equal(r.body.by, 'si:nova');
  t.groups['g:team'].in = ['c:dev', 'c:ana', 'si:scout', 'si:nova'];
  await settle();
  await ok('scout', 'show', '--group', 'g:team');
});

test('with Silicon DM away nobody is let into a group, or told they are out', async () => {
  t.dmDown = true;
  await settle();
  assert.match(await no('scout', 'title', 'Mine', '--group', 'g:team'), /did not say who is in that group just now/);
  await ok('scout', 'title', 'Still works');                             // its own chats need no one's word
  t.dmDown = false;
});

test('a page that never stops writing is told to; the same value again is no change', async () => {
  const route = '/api/silicons/nova/custom/storage/n';
  const first = await as('dev', 'PUT', route, { value: 1 });
  assert.equal(first.status, 200);
  const stream = await listen('dev', 'c:dev::si:nova');
  const again = await as('dev', 'PUT', route, { value: 1 });
  assert.equal(again.body.mark, first.body.mark);
  let last;
  for (let i = 0; i < 260 && last !== 429; i += 1) last = (await as('dev', 'PUT', route, { value: i })).status;
  assert.equal(last, 429);
  stream.close();
});
