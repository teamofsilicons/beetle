// A group's interface: one for everyone in it, changed by several silicons, with drafts and versions.
//   node --test test/interface-group.test.js
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { create, until, wait, TEAM } from './standins/interfaces.js';

const todo = { input: JSON.stringify({ type: 'list', id: 'l', key: 'todos', check: true, add: 'Add one' }) };
let t;
const [ok, no, as, read, listen] = ['ok', 'no', 'as', 'read', 'listen'].map((k) => (...a) => t[k](...a));
before(async () => { t = await create({ silicons: ['scout', 'nova'] }); });
after(async () => { await t?.close(); });

test('a group has one interface: every silicon in it changes it, everyone in it sees it at once', async () => {
  assert.equal((await read('ana', TEAM)).version, 0);
  const [ana, bo] = [await listen('ana', 'g:team'), await listen('bo', 'g:team')];
  assert.match(await ok('scout', 'panel', 'put', 'todos', '-', '--title', 'To-dos', '--group', 'g:team', todo), /The group “Launch team” \(g:team\) sees it now/);
  await ok('scout', 'action', 'put', 'todos', '--label', 'To-dos', '--opens', 'todos', '--group', 'g:team');
  const [a, d] = [await read('ana', TEAM), await read('dev', TEAM)];
  assert.deepEqual(a, d);
  assert.deepEqual([a.scope, a.version, a.standard.panels[0].by, a.standard.actions[0].opens], ['group', 2, 'si:scout', 'todos']);
  await until(() => ana.of('custom').length >= 2);
  assert.deepEqual(ana.of('custom').map((e) => e.version), [1, 2]);
  assert.deepEqual(bo.of('custom'), []);                                 // not in it: hears nothing, reads nothing
  assert.deepEqual((await read('bo', TEAM)).standard.panels, []);
  assert.notEqual((await as('bo', 'PUT', `${TEAM}/storage/todos`, { value: [] })).status, 200);
  assert.notEqual((await as('bo', 'POST', `${TEAM}/tap`, { id: 'bo-tap-1', panel: 'todos', part: 'l', do: 'add', item: 'x', text: 'Mine' })).status, 200);
  assert.notEqual((await as('bo', 'DELETE', TEAM)).status, 200);
  // What it keeps is everyone's.
  const add = await as('ana', 'POST', `${TEAM}/tap`, { id: 'ana-tap-1', version: 2, panel: 'todos', part: 'l', do: 'add', item: 'hall', text: 'Book the hall' });
  assert.equal(add.status, 200);
  await as('ana', 'POST', `${TEAM}/tap`, { id: 'ana-tap-1', version: 2, panel: 'todos', part: 'l', do: 'add', item: 'hall', text: 'Book the hall' });
  await as('dev', 'POST', `${TEAM}/tap`, { id: 'dev-tap-1', version: 2, panel: 'todos', part: 'l', do: 'check', item: 'hall', value: true });
  const kept = (await read('dev', TEAM)).storage.todos;
  assert.deepEqual(kept.map((r) => [r.text, r.checked, r.by]), [['Book the hall', true, 'c:ana']]);
  assert.match(await ok('nova', 'storage', 'get', 'todos', '--group', 'g:team'), /Book the hall/);
  await until(() => ana.of('storage').length >= 2);
  await wait(100);
  assert.equal(ana.of('storage').length, 2);
  assert.equal(ana.of('storage')[1].key, 'todos');
  assert.equal(bo.of('storage').length, 0);
  // The same id in its own chats keeps something else.
  assert.equal((await read('dev', '/api/silicons/scout/custom')).storage.todos, undefined);
  ana.close();
  bo.close();
});

test('two silicons in one group: look first, and never over what the other did', async () => {
  assert.match(await no('nova', 'title', 'Team', '--group', 'g:team'), /haven’t looked at this group’s interface yet, and si:scout made some[\s\S]*show --group g:team/);
  await ok('nova', 'show', '--group', 'g:team');
  await ok('nova', 'theme', 'set', 'accent=green', '--everywhere', '--group', 'g:team');
  const said = await no('scout', 'theme', 'set', 'accent=violet', '--everywhere', '--group', 'g:team');
  assert.match(said, /si:nova changed this after you last looked/);
  assert.match(said, /accent colour/);
  assert.match(said, /Nothing of yours was written/);
  assert.equal((await read('dev', TEAM)).standard.theme.accent, 'green');
  await ok('scout', 'theme', 'set', 'accent=violet', '--everywhere', '--group', 'g:team');       // it has been told: now it means it
  const log = await ok('nova', 'log', '--group', 'g:team');
  assert.match(log, /si:nova/);
  assert.match(log, /si:scout/);
});

test('a draft is nobody’s but its maker’s until it is live, and live asks for one line about the desktops', async () => {
  const before = await read('dev', TEAM);
  await ok('nova', 'show', '--group', 'g:team');
  await ok('nova', 'action', 'put', 'late', '--label', 'Late', '--sends', 'I am late', '--group', 'g:team', '--draft');
  assert.match(await ok('nova', 'draft', '--group', 'g:team'), /Late/);
  assert.deepEqual(await read('dev', TEAM), before);
  assert.ok(!(await ok('scout', 'show', '--group', 'g:team')).includes('Late'));
  assert.match(await no('scout', 'commit', '-m', 'x', '--group', 'g:team'), /no draft/);
  assert.match(await no('nova', 'commit', '--group', 'g:team'), /few words/);
  // Scout goes on meanwhile: Nova's draft takes that in first.
  await ok('scout', 'action', 'put', 'ask', '--label', 'Ask', '--tells', '--group', 'g:team');
  assert.match(await no('nova', 'commit', '-m', 'Adds Late', '--group', 'g:team'), /si:scout changed[\s\S]*draft update/);
  await ok('nova', 'draft', 'update', '--group', 'g:team');
  await ok('nova', 'commit', '-m', 'Adds Late', '--group', 'g:team');
  const n = (await read('dev', TEAM)).version + 1;
  assert.match(await no('nova', 'live', String(n), '--group', 'g:team'), /changes what people see on a desktop[\s\S]*--parity/);
  assert.deepEqual((await read('dev', TEAM)).standard.actions.map((a) => a.id), ['todos', 'ask']);
  await ok('nova', 'live', String(n), '--parity', 'The same on web, macOS and Windows', '--group', 'g:team');
  const now = await read('dev', TEAM);
  assert.deepEqual([now.version, now.standard.actions.map((a) => a.id).sort()], [n, ['ask', 'late', 'todos']]);
  assert.deepEqual(now.storage, before.storage);                         // versions hold no one's words
  assert.match(await ok('scout', 'log', '--group', 'g:team'), /Adds Late/);
  assert.match(await ok('scout', 'log', '--group', 'g:team'), /The same on web, macOS and Windows/);
  assert.match(await ok('scout', 'diff', String(n - 1), String(n), '--group', 'g:team'), /Late/);
  // Back, and forward again: what was shown once asks for nothing.
  await ok('scout', 'live', String(n - 1), '--group', 'g:team');
  assert.equal((await read('ana', TEAM)).version, n - 1);
  await ok('scout', 'live', String(n), '--group', 'g:team');
  assert.match(await no('scout', 'live', '99', '--group', 'g:team'), /no version 99/i);
});

test('going back to an older version is a change too: seen once, it holds no one up', async () => {
  const live = (await read('dev', TEAM)).version;
  await ok('scout', 'show', '--group', 'g:team');
  // Scout put two of them live in the test before: Nova is told so before it starts a draft.
  assert.match(await no('nova', 'action', 'put', 'late', '--label', 'Late!', '--sends', 'I am late', '--group', 'g:team', '--draft'), /si:scout changed this after you last looked/);
  await ok('nova', 'action', 'put', 'late', '--label', 'Late!', '--sends', 'I am late', '--group', 'g:team', '--draft');
  await ok('nova', 'live', String(live - 1), '--group', 'g:team');
  assert.match(await no('scout', 'title', 'Team', '--group', 'g:team'), new RegExp(`si:nova changed this after you last looked: put version ${live - 1} live`));
  await ok('scout', 'show', '--group', 'g:team');
  await ok('scout', 'title', 'Team', '--group', 'g:team');               // it has looked: this goes through
  assert.match(await no('nova', 'commit', '-m', 'Louder', '--group', 'g:team'), /draft update/);
  await ok('nova', 'draft', 'update', '--group', 'g:team');
  await ok('nova', 'commit', '-m', 'Louder', '--group', 'g:team');
  const n = JSON.parse(await ok('nova', 'log', '--json', '--group', 'g:team')).latest;
  await ok('nova', 'live', String(n), '--parity', 'The same on all three', '--group', 'g:team');
  const now = await read('dev', TEAM);
  assert.deepEqual([now.title, now.standard.actions.find((x) => x.id === 'late')?.label], ['Team', 'Late!']);
});

test('a tap is told to the silicon that made the button; one that can’t hear says so', async () => {
  const r = await as('ana', 'POST', `${TEAM}/tap`, { id: 'ana-ask-1', action: 'ask' });
  assert.equal(r.status, 200);
  assert.deepEqual([r.body.told, r.body.by], [false, 'si:scout']);
  assert.match(r.body.why, /Scout is not running, so it didn’t hear that/);
  assert.equal((await as('ana', 'POST', `${TEAM}/tap`, { id: 'ana-ask-2', action: 'gone' })).status, 409);
  assert.equal((await as('ana', 'POST', `${TEAM}/tap`, { id: 'ana-ask-3', action: 'late' })).status, 400);       // that one sends words, and tells nobody
  assert.equal((await as('ana', 'POST', `${TEAM}/tap`, { id: 'ana-ask-4', panel: 'todos', part: 'nope', value: true })).status, 409);
  assert.equal((await as('ana', 'POST', `${TEAM}/tap`, { action: 'ask' })).status, 400);
});
