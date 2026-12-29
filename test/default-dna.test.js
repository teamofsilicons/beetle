// What every new silicon starts with, as this Beetle's owners edit it: who may, who gets it, what a
// release does to it, and what happens to the silicons that are here already. Through Beetle's own
// routes, in dev mode, on a copy of bases/ and genes/ so a "release" can change them. The interpreter is the
// one installed here, with no stand-in for it: some silicons run, and have to be left running.
import { test, before, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-defaults-test-'));
const COOKIE = { owner: 'a'.repeat(48), other: 'b'.repeat(48) };
let beetle, config, sandbox, sup, compose, records, defaults;
before(async () => {
  Object.assign(process.env, { BEETLE_DATA: data, BEETLE_DEV: '1', BEETLE_FAKE_OMNI: '1', BEETLE_PORT: '0', BEETLE_BIND: '127.0.0.1', SILICON_HOME: data });
  const person = (id) => ({ account: { id, kind: 'carbon', uuid: `00000000-0000-4000-8000-0000000000${id === 'c:ana' ? 'aa' : 'bb'}`, display_name: id }, mode: 'interface', tokens: {}, created_at: '2026-12-01T00:00:00Z' });
  fs.writeFileSync(path.join(data, 'sessions.json'), JSON.stringify({ [COOKIE.owner]: person('c:ana'), [COOKIE.other]: person('c:bo') }));
  for (const d of ['bases', 'genes']) fs.cpSync(path.join(root, d), path.join(data, 'ships', d), { recursive: true });
  ({ config } = await import('../server/config.js'));
  Object.assign(config, { basesDir: path.join(data, 'ships/bases'), genesDir: path.join(data, 'ships/genes') });
  [records, sandbox, sup, compose, defaults] = await Promise.all(['records', 'sandbox', 'supervisor', 'compose', 'defaults'].map((f) => import(`../server/${f}.js`)));
  const capture = mock.method(http, 'createServer');
  await import('../server/index.js');
  beetle = capture.mock.calls[0].result;
  capture.mock.restore();
  if (!beetle.listening) await once(beetle, 'listening');
  const { step } = await call('POST', '/api/home/connect', { plugin: 'codex' });
  await call('POST', '/api/home/auth', { account: step.account, action: 'submit', code: 'test' });
});
after(async () => {
  for (const h of records.handles()) await sup.stop(h).catch(() => {});
  beetle?.close();
  beetle?.closeAllConnections?.();
  sandbox?.stopAll();
  fs.rmSync(data, { recursive: true, force: true });
  setTimeout(() => process.exit(), 200).unref();
});

async function call(method, url, body, sid = 'dev') {
  const res = await fetch(`http://127.0.0.1:${beetle.address().port}${url}`, { method, headers: { 'Content-Type': 'application/json', cookie: `beetle_sid=${sid}` }, body: body && JSON.stringify(body) });
  return res.json();
}
const make = (handle, more = {}) => call('POST', '/api/silicons', { handle, displayName: handle, ...more });
const where = (h, rel) => path.join(data, records.spec(h).dir, rel);
const file = (h, rel) => fs.readFileSync(where(h, rel), 'utf8');
const listIn = (h, name) => compose.isisOf(file(h, `${h}.silicon`)).find((i) => i.name === name);
const mind = (view, name) => view.minds.find((m) => m.name === name);
const page = (view, rel) => view.files.find((f) => f.path === rel);
const ships = (rel) => path.join(config.basesDir, 'classic', rel);
const shipped = (rel) => fs.readFileSync(path.join(root, 'bases/classic', rel), 'utf8');
const edit = (patch) => call('PATCH', '/api/defaults', patch);
const save = async (patch) => { const got = await edit(patch); assert.equal(got.error, undefined, JSON.stringify(got.error)); return call('POST', '/api/defaults/save', { revision: got.revision }); };

test('only this Beetle’s owners read it, change it or give it to others', async () => {
  Object.assign(config, { dev: false, open: true, owners: ['c:ana'] });
  try {
    const routes = [['GET', '/api/defaults'], ['PATCH', '/api/defaults', {}], ['POST', '/api/defaults/save', {}], ['GET', '/api/defaults/silicons'], ['POST', '/api/defaults/silicons', {}], ['POST', '/api/defaults/silicons/undo', {}]];
    for (const [method, url, body] of routes) {
      const no = await call(method, url, body, COOKIE.other);
      assert.deepEqual([no.error?.code, Object.keys(no)], ['not_owner', ['error']], `${method} ${url}`);
      assert.equal((await call(method, url, body, 'c'.repeat(48))).error?.code, 'unauthenticated');
    }
    assert.equal((await call('GET', '/api/defaults', undefined, COOKIE.owner)).minds.length, 3);
    assert.deepEqual([(await call('GET', '/api/me', undefined, COOKIE.owner)).owner, (await call('GET', '/api/me', undefined, COOKIE.other)).owner], [true, false]);
  } finally { Object.assign(config, { dev: true, open: false, owners: [] }); }
});

test('until an owner changes something, it is what ships', async () => {
  const view = await call('GET', '/api/defaults');
  assert.equal([...view.minds, ...view.files].some((x) => x.changed), false);
  assert.deepEqual([view.unsaved, view.saved], [false, null]);
  assert.equal(page(view, 'prompts/silicon.md').text, shipped('prompts/silicon.md'));
  assert.ok(view.added[0].text.includes('si:its-id') && !page(view, 'prompts/beetle.md'), 'Beetle’s own part is shown, not one of the files');
  assert.deepEqual(await call('GET', '/api/defaults/silicons'), { behind: 0, own: 0, unread: 0, update: null });
});

test('a mistake changes nothing', async () => {
  for (const patch of [
    { files: { 'prompts/beetle.md': 'x' } }, { files: { 'classic.silicon': 'x' } }, { files: { 'prompts/../x.md': 'x' } },
    { dna: { nobody: [] } }, { dna: { intuit: ['prompts/missing.md'] } }, { dna: { worker: [{ command: 'echo a, b' }] } },
    { models: { worker: 'claude/opus' } }, { models: { nobody: 'fast' } }, { genes: ['g:someone.else'] },
  ]) assert.equal((await edit(patch)).error?.code, 'invalid_input', JSON.stringify(patch));
  assert.equal((await call('GET', '/api/defaults')).unsaved, false);
});

test('a change waits until it is saved; then every new silicon starts with it', async () => {
  for (const h of ['plain', 'own', 'hand', 'both', 'choosy']) assert.equal((await make(h)).error, undefined);           // made before any change
  assert.equal((await call('POST', '/api/silicons/choosy/deploy', {})).ok, true);

  const first = await call('GET', '/api/defaults');
  const intuit = [...mind(first, 'intuit').dna.map((p) => p.entry), 'prompts/tone.md', { words: 'Sign "kindly", always.' }];
  const draft = await edit({ revision: first.revision, files: { 'prompts/silicon.md': 'You are kind.\r\n', 'prompts/tone.md': 'Warm.', 'memories/surface.md': 'Nothing yet.' }, dna: { intuit }, models: { worker: 'general' }, genes: ['beetle:careful'] });
  assert.equal(draft.unsaved, true);
  assert.deepEqual([page(draft, 'prompts/silicon.md').text, page(draft, 'prompts/silicon.md').default], ['You are kind.\n', shipped('prompts/silicon.md')], 'before and after');
  assert.deepEqual([page(draft, 'prompts/tone.md').default, mind(draft, 'intuit').changed, mind(draft, 'advisor').changed], [null, true, false]);

  await make('early');
  assert.equal(file('early', 'prompts/silicon.md'), shipped('prompts/silicon.md'), 'a draft reaches nobody');
  assert.equal(JSON.stringify(await call('GET', '/api/blueprint')).includes('You are kind.'), false);

  const saved = await call('POST', '/api/defaults/save', { revision: draft.revision });
  assert.deepEqual([saved.unsaved, saved.saved.by], [false, 'c:dev']);
  const made = await make('late');
  assert.equal(made.error, undefined);
  assert.equal(file('late', 'prompts/silicon.md'), 'You are kind.\n');
  assert.equal(file('late', 'prompts/tone.md'), 'Warm.');
  assert.equal(file('late', 'memories/surface.md'), 'Nothing yet.');
  assert.deepEqual(listIn('late', 'intuit').dna.slice(0, 3), ['prompts/beetle.md', 'genes/careful.md', 'prompts/silicon.md']);
  assert.deepEqual(listIn('late', 'intuit').dna.slice(-2), ['prompts/tone.md', '"Sign \\"kindly\\", always."']);
  assert.equal(listIn('late', 'worker').model, 'general');
  assert.equal(records.spec('late').isis[2].baseModel, 'general', 'which is what a reset of its model goes back to');

  const bp = await call('GET', '/api/blueprint');                                                                         // the advanced form begins with it too
  assert.deepEqual([page(bp, 'prompts/silicon.md').text, mind(bp, 'intuit').dna.length, bp.genes.filter((g) => g.default).map((g) => g.id)], ['You are kind.\n', intuit.length, ['beetle:careful']]);
  await make('form', { advanced: { minds: { advisor: { dna: ['prompts/silicon.md', 'prompts/tone.md'] } }, files: { 'prompts/worker.md': 'Mine.' } } });
  assert.deepEqual([file('form', 'prompts/silicon.md'), file('form', 'prompts/worker.md'), listIn('form', 'advisor').dna.at(-1)], ['You are kind.\n', 'Mine.', 'prompts/tone.md']);
  assert.equal(shipped('prompts/silicon.md'), fs.readFileSync(ships('prompts/silicon.md'), 'utf8'), 'the files that ship are never written');
});

test('two windows: the second is told, and nothing of the first is lost', async () => {
  const { revision } = await call('GET', '/api/defaults');
  const both = await Promise.all([edit({ revision, files: { 'prompts/advisor.md': 'One.' } }), edit({ revision, files: { 'prompts/worker.md': 'Two.' } })]);
  assert.deepEqual(both.map((r) => r.error?.code).sort(), ['changed', undefined]);
  const draft = both.find((r) => !r.error);
  assert.equal((await call('POST', '/api/defaults/save', { revision })).error.code, 'changed', 'a draft it has not seen is not saved either');
  assert.equal(draft.files.filter((f) => ['One.', 'Two.'].includes(f.text)).length, 1);
  assert.equal((await call('POST', '/api/defaults/save', { revision: draft.revision, drop: true })).unsaved, false);
});

test('a release still brings every part that nobody here changed', async () => {
  fs.writeFileSync(ships('prompts/silicon.md'), 'You are new and shiny.\n');
  fs.writeFileSync(ships('prompts/worker.md'), 'Work well.\n');
  const text = fs.readFileSync(ships('classic.silicon'), 'utf8');
  const [intuit, advisor] = compose.isisOf(text);
  const swap = (dna) => dna.map((e) => (e === 'prompts/tools.md' ? 'prompts/safety.md' : e));
  fs.writeFileSync(ships('classic.silicon'), compose.withMinds(text, { intuit: { dna: swap(intuit.dna) }, advisor: { dna: swap(advisor.dna), model: 'writing' } }));
  fs.writeFileSync(ships('prompts/safety.md'), 'Be safe.');
  const view = await call('GET', '/api/defaults');
  assert.equal(page(view, 'prompts/worker.md').text, 'Work well.\n', 'untouched here: the new text');
  assert.deepEqual([page(view, 'prompts/silicon.md').text, page(view, 'prompts/silicon.md').default], ['You are kind.\n', 'You are new and shiny.\n'], 'changed here: it stays, beside what ships now');
  assert.deepEqual(mind(view, 'intuit').dna.map((p) => p.entry), [...swap(intuit.dna), 'prompts/tone.md', '"Sign \\"kindly\\", always."'], 'a changed list takes what the release changed in it');
  assert.deepEqual([mind(view, 'advisor').model, mind(view, 'worker').model], ['writing', 'general']);
  await make('released');
  assert.deepEqual([file('released', 'prompts/worker.md'), file('released', 'prompts/silicon.md'), listIn('released', 'advisor').model], ['Work well.\n', 'You are kind.\n', 'writing']);
});

test('a silicon’s own page compares with the new default, and can take it part by part', async () => {
  const view = await call('GET', '/api/silicons/plain/minds');
  assert.deepEqual([page(view, 'prompts/silicon.md').default, page(view, 'prompts/silicon.md').changed, page(view, 'prompts/intuit.md').changed], ['You are kind.\n', true, false]);
  assert.equal(mind(view, 'intuit').changed, true);
  assert.equal(page(view, 'prompts/tone.md').changed, false, 'a file it does not have is no change of its own');
  await make('taker');
  const old = records.spec('taker');
  old.isis[0].dna = ['prompts/silicon.md'];
  records.saveSpec(old);
  fs.rmSync(where('taker', 'prompts/tone.md'));
  const taken = await call('PATCH', '/api/silicons/taker/minds', { dna: { intuit: mind(view, 'intuit').defaultDna.map((p) => p.entry) } });
  assert.equal(taken.error, undefined, 'its new files come with the list');
  assert.deepEqual([mind(taken, 'intuit').changed, page(taken, 'prompts/tone.md').text], [false, 'Warm.']);
});

test('silicons that are here get the new text only when asked, and only over an earlier default', async () => {
  fs.writeFileSync(where('own', 'prompts/silicon.md'), 'I wrote this myself.');                                          // the silicon, or its custodian
  fs.writeFileSync(where('both', 'prompts/worker.md'), 'My way.');
  await call('PATCH', '/api/silicons/both/minds', { files: { 'prompts/intuit.md': 'Waits.' } });
  records.saveSpec({ ...records.spec('hand'), fileMode: 'manual' });
  fs.writeFileSync(where('own', 'prompts/worker.md'), `${shipped('prompts/worker.md')} `);                               // one space more is another text
  const memory = file('plain', 'memories/surface.md');
  const before = await call('GET', '/api/defaults/silicons');
  // plain, choosy, early, both, late, own and form (from before the release) still have an earlier text or list; own, hand, both and form have something of their own.
  assert.deepEqual([before.behind, before.own, before.unread], [7, 4, 0]);
  assert.equal(file('plain', 'prompts/silicon.md'), shipped('prompts/silicon.md'), 'counting changes nothing');
  const [spec, running] = [records.spec('choosy'), sup.status('choosy')];

  const done = await call('POST', '/api/defaults/silicons', {});
  assert.deepEqual([done.updated, done.failed, done.behind, done.own, done.update.count], [7, 0, 0, 4, 7]);
  assert.deepEqual(['silicon', 'worker'].map((f) => file('plain', `prompts/${f}.md`)), ['You are kind.\n', 'Work well.\n']);
  assert.equal(file('plain', 'memories/surface.md'), memory, 'its memories are its own');
  const lists = Object.fromEntries((await call('GET', '/api/defaults')).minds.map((m) => [m.name, m.dna.map((p) => p.entry)]));
  assert.deepEqual(['intuit', 'advisor', 'worker'].map((n) => records.spec('plain').isis.find((i) => i.name === n).dna), [lists.intuit, lists.advisor, lists.worker], 'its lists are the new ones');
  assert.deepEqual([file('plain', 'prompts/tone.md'), file('plain', 'prompts/safety.md')], ['Warm.', 'Be safe.'], 'with the files they name');
  const form = records.spec('form').isis;
  assert.deepEqual([form[1].dna, form[0].dna], [['prompts/silicon.md', 'prompts/tone.md'], lists.intuit], 'a list of its own stays, another one comes');
  assert.deepEqual([file('own', 'prompts/silicon.md'), file('own', 'prompts/worker.md')], ['I wrote this myself.', `${shipped('prompts/worker.md')} `]);
  assert.deepEqual([file('both', 'prompts/silicon.md'), file('both', 'prompts/worker.md'), records.spec('both').prompts['prompts/intuit.md']], ['You are kind.\n', 'My way.', 'Waits.']);
  assert.equal(file('hand', 'prompts/silicon.md'), shipped('prompts/silicon.md'), 'a hand-written one is left alone');
  const cur = records.spec('choosy');
  assert.equal(file('choosy', 'prompts/silicon.md'), 'You are kind.\n');
  assert.deepEqual([cur.deployedAt, cur.pending, sup.status('choosy').pid], [spec.deployedAt, spec.pending, running.pid], 'nobody is restarted, and nothing waits');
  assert.deepEqual(listIn('choosy', 'intuit').dna.filter((e) => e !== 'prompts/beetle.md' && !e.startsWith('genes/')), lists.intuit, 'and its file has the list for its next start');
  assert.equal((await call('GET', '/api/silicons/choosy/minds')).canUndo.by, 'default', 'which is not taken for a change that waits');
});

test('what was replaced can be put back, by its custodian or by the owner', async () => {
  const view = await call('GET', '/api/silicons/choosy/minds');
  assert.equal(view.canUndo.by, 'default');
  const back = await call('POST', '/api/silicons/choosy/minds/undo');
  assert.deepEqual([page(back, 'prompts/silicon.md').text, back.pending], [shipped('prompts/silicon.md'), true]);
  assert.equal((await call('POST', '/api/silicons/choosy/deploy', {})).ok, true);
  assert.equal(file('choosy', 'prompts/silicon.md'), shipped('prompts/silicon.md'));
  assert.equal((await call('GET', '/api/defaults/silicons')).behind, 0, 'it chose the former text: it is not asked again');

  const got = await call('POST', '/api/defaults/silicons/undo', {});
  assert.deepEqual([got.restored, got.failed, got.behind, got.update], [6, 0, 6, null]);
  assert.deepEqual(records.spec('plain').isis.map((i) => i.dna), compose.isisOf(records.baseText('plain')).map((i) => i.dna), 'its lists are the ones it was made with');
  assert.deepEqual(['silicon', 'worker'].map((f) => file('plain', `prompts/${f}.md`)), ['silicon', 'worker'].map((f) => shipped(`prompts/${f}.md`)));
  assert.deepEqual([file('both', 'prompts/worker.md'), records.spec('plain').lastApply], ['My way.', undefined]);
  assert.equal((await call('POST', '/api/defaults/silicons/undo', {})).error.code, 'nothing');
});

test('back to what ships, part by part, and that is an earlier default to nobody but those who had it', async () => {
  const view = await call('GET', '/api/defaults');
  const reset = await save({ files: { 'prompts/silicon.md': page(view, 'prompts/silicon.md').default }, dna: { intuit: mind(view, 'intuit').defaultDna.map((p) => p.entry) } });
  assert.deepEqual([page(reset, 'prompts/silicon.md').changed, mind(reset, 'intuit').changed, mind(reset, 'worker').model], [false, false, 'general']);
  assert.equal(page(reset, 'prompts/tone.md'), undefined, 'a file no mind reads any more goes too');
  assert.equal((await call('POST', '/api/defaults/silicons', {})).updated, 8, 'also those made with what the owner had saved');
  assert.equal(file('late', 'prompts/silicon.md'), 'You are new and shiny.\n');
  await save({ files: { 'prompts/silicon.md': '' } });
  await save({ files: { 'prompts/silicon.md': 'Written again.' } });
  fs.writeFileSync(where('late', 'prompts/silicon.md'), '');
  const { behind } = await call('GET', '/api/defaults/silicons');
  await call('POST', '/api/defaults/silicons', {});
  assert.equal(file('late', 'prompts/silicon.md'), '', 'an empty file is never taken for a default');
  assert.ok(behind > 0);
});

test('the texts from before Beetle noted them are the ones in git', () => {
  const known = defaults.moved({ files: Object.fromEntries(['silicon', 'intuit', 'advisor', 'worker', 'tools'].map((f) => [`prompts/${f}.md`, 'Other.'])), genes: {} });
  // Each file as it was in every Beetle up to 25 December 2026 (commit adac168).
  const first = { silicon: 'a9091855', intuit: 'adfe95fa', advisor: '73315c64', worker: '87bdfb48', tools: 'fcba2c1e' };
  for (const [f, start] of Object.entries(first)) assert.ok([...known.get(`prompts/${f}.md`).former].some((d) => d.startsWith(start)), f);
});

// What this release does on a Beetle that is running already: its silicons were made with the first texts,
// it never noted any, and new files ship.
test('new files ship: they are the default, and silicons made before anything was noted are still known', async (t) => {
  let first;
  try { first = Object.fromEntries(['silicon', 'worker'].map((f) => [f, execFileSync('git', ['show', `adac168:bases/classic/prompts/${f}.md`], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })])); } catch { return t.skip('the first texts are read from git, which is not here'); }
  fs.cpSync(path.join(root, 'bases'), config.basesDir, { recursive: true });
  fs.rmSync(path.join(data, 'defaults.json'));
  for (const [f, text] of Object.entries(first)) for (const h of ['early', 'own']) fs.writeFileSync(where(h, `prompts/${f}.md`), text);
  fs.appendFileSync(where('own', 'prompts/silicon.md'), '\nMine.');
  fs.writeFileSync(ships('prompts/silicon.md'), 'From the zip.\n');
  const gene = path.join(config.genesDir, 'guide.md');
  fs.writeFileSync(gene, fs.readFileSync(gene, 'utf8').replace(/^(---\n[\s\S]*?\n---\n)[\s\S]*$/, '$1A new habit.\n'));

  const view = await call('GET', '/api/defaults');
  assert.deepEqual([page(view, 'prompts/silicon.md').text, page(view, 'prompts/silicon.md').default, view.files.some((f) => f.changed)], ['From the zip.\n', 'From the zip.\n', false]);
  assert.equal(view.genes.find((g) => g.id === 'beetle:guide').text, 'A new habit.\n');
  assert.ok(compose.beetlePrompt({ id: 'si:its-id', handle: 'its-id', owner: 'c:its-custodian' }).split('\n').slice(0, 3).every((l) => view.added[0].text.includes(l)), 'Beetle’s own part comes from beetlePrompt()');
  const page2 = await call('GET', '/api/silicons/early/minds');
  assert.deepEqual([page(page2, 'prompts/silicon.md').default, page(page2, 'prompts/silicon.md').changed], ['From the zip.\n', true]);

  assert.ok((await call('GET', '/api/defaults/silicons')).behind >= 1);
  await call('POST', '/api/defaults/silicons', {});
  assert.deepEqual([file('early', 'prompts/silicon.md'), file('own', 'prompts/silicon.md')], ['From the zip.\n', `${first.silicon}\nMine.`]);
  assert.equal(records.spec('early').lastApply.files['prompts/silicon.md'], first.silicon, 'and what it had can be put back');
  await make('zipped');
  assert.equal(file('zipped', 'prompts/silicon.md'), 'From the zip.\n');
});

// The release that brought prompts/how-to-use-beetle.md, a file no silicon had before.
test('a new file reaches new silicons, and those whose list nobody changed', async () => {
  const GUIDE = 'prompts/how-to-use-beetle.md';
  const [withIt, words] = [fs.readFileSync(ships('classic.silicon'), 'utf8'), shipped(GUIDE)];
  const lists = compose.isisOf(withIt).map((i) => [i.name, i.dna]);
  assert.deepEqual(lists.filter(([, dna]) => dna.includes(GUIDE)).map(([name]) => name), ['intuit']);
  fs.writeFileSync(ships('classic.silicon'), compose.withMinds(withIt, { intuit: { dna: lists[0][1].filter((e) => e !== GUIDE) } }));
  fs.rmSync(ships(GUIDE));
  for (const h of ['former', 'tuned', 'writer']) assert.equal((await make(h)).error, undefined);
  for (const h of ['former', 'tuned']) assert.equal(fs.existsSync(where(h, GUIDE)), false);
  assert.equal((await call('POST', '/api/silicons/former/deploy', {})).ok, true);
  const own = [...records.spec('tuned').isis[0].dna, 'memories/creativity-algo.md'];
  await call('PATCH', '/api/silicons/tuned/minds', { dna: { intuit: own } });
  fs.writeFileSync(where('writer', GUIDE), 'My own guide.');

  fs.writeFileSync(ships('classic.silicon'), withIt);
  fs.writeFileSync(ships(GUIDE), words);
  assert.equal((await call('POST', '/api/defaults/silicons', {})).failed, 0);
  assert.deepEqual([file('former', GUIDE), records.spec('former').isis.map((i) => i.dna)], [words, lists.map(([, dna]) => dna)]);
  assert.deepEqual([records.spec('tuned').isis[0].dna, fs.existsSync(where('tuned', GUIDE)), listIn('tuned', 'intuit').dna.includes(GUIDE)], [own, false, false], 'a list of its own stays');
  assert.equal(file('writer', GUIDE), 'My own guide.', 'and so does a file of its own with that name');

  // What intuit is told, put together by the runtime itself.
  const PROMPT = 'import sys; sys.path.insert(0, sys.argv[1]); from silicon import runtime; s = runtime.Silicon(sys.argv[2], dry=True); print(s.dna(s.isis["intuit"]))';
  const told = (h) => execFileSync(config.python, ['-c', PROMPT, config.interpreter, where(h, `${h}.silicon`)], { cwd: path.dirname(where(h, 'x')), encoding: 'utf8' });
  assert.equal((await make('guided')).error, undefined);
  assert.equal(file('guided', GUIDE), words);
  for (const h of ['guided', 'former']) assert.equal(told(h).split(words.trim()).length, 2, `${h} is told it once`);
  assert.equal(told('tuned').includes(words.trim()), false);
});

// The release of 25 December 2026: every list used to run prompts/members.sh, which no longer ships.
test('a command that no longer ships leaves the lists nobody changed, and no list runs a file that is gone', async () => {
  const RUNS = '! sh prompts/members.sh 2>/dev/null || echo "Team directory: not available on this device (iam is not set up)."';
  const now = fs.readFileSync(ships('classic.silicon'), 'utf8');
  const withIt = compose.isisOf(now).map((i) => [i.name, i.dna.toSpliced(3, 0, RUNS)]);
  fs.writeFileSync(ships('classic.silicon'), compose.withMinds(now, Object.fromEntries(withIt.map(([n, dna]) => [n, { dna }]))));
  fs.writeFileSync(ships('prompts/members.sh'), 'echo ana, bo');
  for (const h of ['veteran', 'tuner', 'worded']) assert.equal((await make(h)).error, undefined);
  for (const h of ['veteran', 'worded']) assert.equal((await call('POST', `/api/silicons/${h}/deploy`, {})).ok, true);
  const tuned = [...withIt[0][1], 'memories/creativity-algo.md'];
  await call('PATCH', '/api/silicons/tuner/minds', { dna: { intuit: tuned } });
  fs.writeFileSync(where('worded', 'prompts/tools.md'), 'My own tools.');

  fs.writeFileSync(ships('classic.silicon'), now);
  fs.rmSync(ships('prompts/members.sh'));
  fs.rmSync(path.join(data, 'defaults.json'));                                                                          // a Beetle that never noted a default
  const running = sup.status('veteran');
  const runs = (h) => records.spec(h).isis.filter((i) => i.dna.includes(RUNS)).map((i) => i.name);
  const made = file('veteran', 'veteran.silicon');
  assert.deepEqual([runs('veteran'), made.includes('members.sh')], [['intuit', 'advisor', 'worker'], true]);

  const done = await call('POST', '/api/defaults/silicons', {});
  assert.deepEqual([done.failed, done.behind], [0, 0]);
  assert.deepEqual([runs('veteran'), file('veteran', 'veteran.silicon').includes('members.sh')], [[], false], 'out of its record and its file');
  assert.deepEqual(records.spec('veteran').isis.map((i) => i.dna), compose.isisOf(now).map((i) => i.dna));
  assert.deepEqual([sup.status('veteran').pid, !!records.spec('veteran').pending], [running.pid, false], 'it goes on with what it runs, whose file is still there');
  assert.ok(['veteran', 'tuner'].every((h) => fs.existsSync(where(h, 'prompts/members.sh'))));
  assert.deepEqual([runs('tuner'), records.spec('tuner').isis[0].dna], [['intuit'], tuned], 'a list of its own stays, and what it runs is there');
  assert.deepEqual([runs('worded'), file('worded', 'prompts/tools.md')], [[], 'My own tools.'], 'text of its own stays; its lists were nobody’s');
  await make('fresh');
  assert.deepEqual([runs('fresh'), fs.existsSync(where('fresh', 'prompts/members.sh'))], [[], false]);

  // Its custodian takes the former list back: it runs again, and nobody asks a second time.
  await call('POST', '/api/silicons/veteran/minds/undo');
  assert.equal((await call('POST', '/api/silicons/veteran/deploy', {})).ok, true);
  assert.deepEqual([runs('veteran').length, file('veteran', 'veteran.silicon'), (await call('GET', '/api/defaults/silicons')).behind], [3, made, 0]);
  await call('POST', '/api/defaults/silicons/undo', {});
  assert.deepEqual([runs('worded').length, runs('tuner').length], [3, 3], 'and the owner can put the others back');

  // A file that would not check is not written, and the lists stay with it.
  const [good, before] = [config.interpreter, file('worded', 'worded.silicon')];
  config.interpreter = path.join(data, 'broken.py');
  fs.writeFileSync(config.interpreter, 'import sys\nprint("x.silicon:3  error: no")\nsys.exit(1)');
  try { assert.ok((await call('POST', '/api/defaults/silicons', {})).failed >= 1); } finally { config.interpreter = good; }
  assert.deepEqual([runs('worded').length, file('worded', 'worded.silicon')], [3, before]);
  assert.equal((await call('POST', '/api/defaults/silicons', {})).failed, 0);
  assert.deepEqual([runs('worded'), file('worded', 'worded.silicon').includes('members.sh')], [[], false], 'and it is done when it does');
});
