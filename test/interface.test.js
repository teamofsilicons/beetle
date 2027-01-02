// Whose interface a silicon may change, through the real server and the real beetle-interface app: who is
// refused, that nobody's shows to another, and that what was there before goes on working.
//   node --test test/interface.test.js
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { create } from './standins/interfaces.js';

const old = { version: 7, updatedAt: '2026-11-01T00:00:00Z', css: '.a{}', js: '', head: '', page: null, blocks: [{ id: 'hi', slot: 'banner', html: 'Hi', order: 0 }], hidden: ['fresh'], theme: { accent: '#111111' }, title: 'Old HQ', storage: { count: 4 } };
let t;
const [ok, no, as, read] = ['ok', 'no', 'as', 'read'].map((k) => (...a) => t[k](...a));
before(async () => {
  t = await create({ silicons: ['scout', 'nova', 'sol'], records: {
    // Ana has a chat with Scout in her list; Bo has none with any of them.
    'rail/c_ana.json': { version: 1, chats: [{ cid: 'c:ana::si:scout', kind: 'silicon', title: 'Scout', peer: { id: 'si:scout', uuid: null, kind: 'silicon', name: 'Scout' }, added_at: '2026-12-01T00:00:00Z' }], declined: [], pins: [], hidden: [] },
    // Sol's was made by an older Beetle, which kept no versions.
    'custom/sol/c_dev.json': old,
  } });
});
after(async () => { await t?.close(); });

test('whoami names everyone it can change it for, and no one else', async () => {
  const said = await ok('scout', 'whoami');
  for (const x of ['c:dev', 'c:ana', 'Ana Ruiz', 'g:team', 'Launch team']) assert.ok(said.includes(x), `${x}\n${said}`);
  assert.ok(!said.includes('c:bo') && !said.includes('g:garden'), said);
  const sol = JSON.parse(await ok('sol', 'whoami', '--json'));
  assert.deepEqual(sol.carbons, ['c:dev']);
  assert.deepEqual(sol.groups, []);                                      // invited to the team, not in it
});

test('every one it has no business with is refused, and nothing is written', async () => {
  assert.match(await no('scout', 'title', 'Mine', '--carbon', 'c:bo'), /si:scout has no chat with c:bo[\s\S]*whoami/);
  assert.match(await no('sol', 'title', 'Mine', '--carbon', 'c:ana'), /has no chat with c:ana/);
  assert.match(await no('scout', 'title', 'Mine', '--carbon', 'c:nobody'), /has no chat with c:nobody/);
  assert.match(await no('scout', 'title', 'Mine', '--carbon', 'si:nova'), /Another silicon/);
  assert.match(await no('scout', 'title', 'Mine', '--carbon', '../../x'), /is not a carbon/);
  assert.match(await no('sol', 'title', 'Mine', '--group', 'g:team'), /not in a group g:team/);
  assert.match(await no('scout', 'title', 'Mine', '--group', 'g:team', '--carbon', 'c:ana'), /not both/);
  // One it is not in and one that isn't there sound the same.
  const [there, none] = [await no('scout', 'show', '--group', 'g:garden'), await no('scout', 'show', '--group', 'g:nothing')];
  assert.equal(there.replaceAll('g:garden', 'X'), none.replaceAll('g:nothing', 'X'));
  // Everything the app can ask for, asked as it asks.
  const every = [['GET', '/custom'], ['GET', '/custom?draft=1'], ['PUT', '/custom/css', { content: 'x' }], ['PUT', '/custom/page', { content: 'x' }], ['PUT', '/blocks/a', { html: 'x' }], ['DELETE', '/blocks/a'], ['PUT', '/hidden', { add: ['call'] }], ['PUT', '/theme', { values: { accent: 'red' } }],
    ['PUT', '/title', { title: 'x' }], ['PUT', '/title?draft=1', { title: 'x' }], ['DELETE', '/custom'], ['PUT', '/standard', { standard: {} }], ['PUT', '/standard/theme', { values: { accent: 'blue' } }], ['PUT', '/standard/hidden', { add: ['call'] }], ['PUT', '/actions/a', { item: { label: 'A', tells: true } }], ['DELETE', '/actions/a'],
    ['PUT', '/panels/a', { item: { title: 'A', layout: { type: 'text', text: 'x' } } }], ['DELETE', '/panels/a'], ['GET', '/versions'], ['POST', '/versions', { message: 'x' }], ['PUT', '/live', { version: 1 }], ['GET', '/diff'], ['POST', '/draft', { version: 1 }], ['POST', '/draft/update', {}], ['DELETE', '/draft'],
    ['GET', '/storage'], ['PUT', '/storage/a', { value: 1 }], ['POST', '/say', { text: 'x' }], ['POST', '/toast', { text: 'x' }], ['GET', '/screenshot']];
  for (const [method, route, body] of every) {
    for (const [where, code] of [['group=g:team', 'not_your_group'], ['group=g:nothing', 'not_your_group'], ['carbon=c:ana', 'not_your_carbon'], ['carbon=si:nova', 'not_a_carbon']]) {
      const r = await t.asks('sol', method, `${route}${route.includes('?') ? '&' : '?'}${where}`, body);
      assert.deepEqual([r.status, r.body?.error?.code], [403, code], `${method} ${route} ${where}: ${JSON.stringify(r.body)}`);
    }
  }
  assert.ok(!fs.existsSync(path.join(t.data, 'custom', 'sol', 'c_ana.json')) && !fs.existsSync(path.join(t.data, 'custom-groups')));
  const stranger = await fetch(`${t.host.url}/api/interface/v1/custom`, { headers: { Authorization: `Bearer bif_${'f'.repeat(48)}` } });
  assert.notEqual(stranger.status, 200);
});

test('what an older Beetle kept goes on as it was, and the old commands work with no new word', async () => {
  const c = await read('dev', '/api/silicons/sol/custom');
  assert.deepEqual([c.version, c.title, c.css, c.blocks[0].html, c.theme.accent, c.storage.count, c.hidden], [7, 'Old HQ', '.a{}', 'Hi', '#111111', 4, ['fresh']]);
  assert.deepEqual(c.standard, { theme: {}, hidden: [], actions: [], panels: [] });
  await ok('sol', 'block', 'put', 'today', '--slot', 'sidebar', '--title', 'Today', '--text', '<p>Hello</p>');
  await ok('sol', 'css', 'append', '--text', '.b{}');
  await ok('sol', 'js', 'set', '-', { input: 'beetle.toast(1)' });
  await ok('sol', 'theme', 'set', 'accent=#222222', 'radius=4px');
  await ok('sol', 'hide', 'model', 'call');
  await ok('sol', 'unhide', 'call');
  await ok('sol', 'storage', 'set', 'count', '5');
  const said = await ok('sol', 'title', 'New HQ');
  assert.match(said, /Dev \(c:dev\) sees it now/);
  const now = await read('dev', '/api/silicons/sol/custom');
  assert.deepEqual([now.title, now.css, now.js, now.theme.accent, now.hidden.sort(), now.storage.count, now.blocks.map((b) => b.id)], ['New HQ', '.a{}\n.b{}', 'beetle.toast(1)', '#222222', ['fresh', 'model'], 5, ['hi', 'today']]);
  assert.equal(now.version, 14);
  await ok('sol', 'live', '7');                                          // what was there before is a version too
  const back = await read('dev', '/api/silicons/sol/custom');
  assert.deepEqual([back.title, back.css, back.storage.count], ['Old HQ', '.a{}', 5]);
  assert.match(await ok('sol', 'reset'), /Dev/);
  assert.equal((await read('dev', '/api/silicons/sol/custom')).title, null);
});

test('one carbon’s interface and what it keeps never show to another', async () => {
  await ok('scout', 'storage', 'set', 'secret', '"for Dev"');
  await ok('scout', 'title', 'For Dev');
  assert.match(await ok('scout', 'title', 'For Ana', '--carbon', 'c:ana'), /Ana Ruiz \(c:ana\)/);
  await ok('scout', 'storage', 'set', 'secret', '"for Ana"', '--carbon', 'c:ana');
  const ana = await read('ana', '/api/chats/c%3Aana%3A%3Asi%3Ascout/custom');
  assert.deepEqual([ana.title, ana.storage], ['For Ana', { secret: 'for Ana' }]);
  const dev = await read('dev', '/api/silicons/scout/custom');
  assert.deepEqual([dev.title, dev.storage], ['For Dev', { secret: 'for Dev' }]);
  // Bo asks for Ana's chat by its id, and Ana for Dev's.
  const nosy = [await as('bo', 'GET', '/api/chats/c%3Aana%3A%3Asi%3Ascout/custom'), await as('ana', 'GET', '/api/chats/c%3Adev%3A%3Asi%3Ascout/custom'), await as('bo', 'GET', '/api/silicons/scout/custom')];
  for (const r of nosy) assert.ok(!JSON.stringify(r.body).includes('for ') && !JSON.stringify(r.body).includes('For '), JSON.stringify(r));
  assert.notEqual((await as('bo', 'PUT', '/api/chats/c%3Aana%3A%3Asi%3Ascout/custom/storage/secret', { value: 'mine' })).status, 200);
  assert.equal((await read('ana', '/api/chats/c%3Aana%3A%3Asi%3Ascout/custom')).storage.secret, 'for Ana');
  assert.match(await ok('scout', 'storage', 'get', 'secret'), /for Dev/);
});

test('a change only the web shows says so, and phones are suggested, not asked for', async () => {
  assert.match(await ok('nova', 'block', 'put', 'hi', '--slot', 'banner', '--text', '<b>Hi</b>'), /Only the web shows this/);
  await ok('nova', 'block', 'put', 'hi', '--slot', 'banner', '--text', '<b>Hello</b>', '--draft');
  await ok('nova', 'commit', '-m', 'Says hello');
  assert.match(await ok('nova', 'live', '2', '--parity', 'Web only: nothing to match'), /Phones don’t show this yet[\s\S]*Only a suggestion/);
  // An older version as a draft, to go on from.
  await ok('nova', 'checkout', '1');
  assert.match(await ok('nova', 'diff'), /Hello[\s\S]*Hi/);
  await ok('nova', 'title', 'Nova HQ', '--draft');
  assert.match(await no('nova', 'checkout', '2'), /draft with changes in it/);
  await ok('nova', 'draft', 'discard');
  assert.equal((await read('dev', '/api/silicons/nova/custom')).title, null);
  assert.doesNotMatch(await ok('nova', 'block', 'rm', 'hi'), /Only the web/);        // nothing was added
});

test('it keeps its limits: too much of anything is refused with what to do', async () => {
  assert.match(await no('nova', 'css', 'set', '-', { input: 'x'.repeat(600001) }), /600,?000|too (big|large|much|long)/i);
  assert.match(await no('nova', 'panel', 'put', 'x', '-', '--title', 'X', { input: '{ "type": "col" ' }), /not JSON/);
  assert.match(await no('nova', 'docs', 'zzz'), /no guide about “zzz”[\s\S]*docs mobile/);
  assert.match(await ok('nova', 'docs', 'mobile'), /^## On phones/);
  assert.match(await ok('nova', 'docs', 'standard'), /The standard interface/);
  assert.match(await ok('nova', 'docs'), /## Start here/);
  assert.match(await no('nova', 'screenshot'), /browser/i);              // none on this machine: it explains itself
});

test('--no-resize and --no-toggle keep a sidebar as it is, and --resize and --toggle give it back', async () => {
  const layout = JSON.stringify({ type: 'text', text: 'x' });
  const panel = async () => (({ title, resize, toggle }) => [title, resize, toggle])((await read('dev', '/api/silicons/nova/custom')).standard.panels.find((p) => p.id === 'side'));
  await ok('nova', 'panel', 'put', 'side', '--place', 'sidebar', '--title', 'Side', '--text', layout);
  assert.deepEqual(await panel(), ['Side', undefined, undefined]);
  await ok('nova', 'panel', 'put', 'side', '--no-resize', '--no-toggle');
  assert.deepEqual(await panel(), ['Side', false, false]);
  assert.match(await ok('nova', 'panel', 'ls'), /a column beside the messages, one width, always there/);
  await ok('nova', 'panel', 'put', 'side', '--resize', '--title', 'Aside');
  assert.deepEqual(await panel(), ['Aside', undefined, false]);
  await ok('nova', 'block', 'put', 'fixed', '--no-toggle', '--text', '<p>Hi</p>');
  const block = (await read('dev', '/api/silicons/nova/custom')).blocks.find((b) => b.id === 'fixed');
  assert.deepEqual([block.slot, block.resize, block.toggle], ['sidebar', undefined, false]);
});
