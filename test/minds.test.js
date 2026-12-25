// Making a silicon with the advanced form, and changing its prompts, DNA and genes afterwards, through
// Beetle's own routes. In dev mode, with a throwaway Home; the interpreter is a stand-in that accepts
// any file, or the real one when it is installed here (it then checks the files Beetle writes).
import { test, before, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const data = fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-minds-test-'));
let beetle, sandbox, sup, compose, records, minds;
before(async () => {
  Object.assign(process.env, { BEETLE_DATA: data, BEETLE_DEV: '1', BEETLE_FAKE_OMNI: '1', BEETLE_PORT: '0', BEETLE_BIND: '127.0.0.1', SILICON_HOME: data });
  const real = path.join(os.homedir(), '.apps/installed/silicon/bin/silicon-interpreter');
  process.env.BEETLE_INTERPRETER = fs.existsSync(real) ? real : path.join(data, 'check.py');
  if (!fs.existsSync(real)) fs.writeFileSync(process.env.BEETLE_INTERPRETER, 'print("3 isis, 2 apps")');
  [records, sandbox, sup, compose, minds] = await Promise.all(['records', 'sandbox', 'supervisor', 'compose', 'minds'].map((f) => import(`../server/${f}.js`)));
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

async function call(method, url, body) {
  const res = await fetch(`http://127.0.0.1:${beetle.address().port}${url}`, { method, headers: { 'Content-Type': 'application/json', cookie: 'beetle_sid=dev' }, body: body && JSON.stringify(body) });
  return res.json();
}
const file = (h, rel = `${h}.silicon`) => fs.readFileSync(path.join(data, records.spec(h).dir, rel), 'utf8');
const dnaIn = (h, mind) => compose.isisOf(file(h)).find((i) => i.name === mind).dna;
const mind = (view, name) => view.minds.find((m) => m.name === name);
const page = (view, rel) => view.files.find((f) => f.path === rel);

test('the base gives each mind its own DNA and nothing of the line after it', async () => {
  const { minds: got, files, genes, apps } = await call('GET', '/api/blueprint');
  // Whatever the base says today: each list as its one line in the file has it.
  const lines = fs.readFileSync(path.join(import.meta.dirname, '../bases/classic/classic.silicon'), 'utf8').split('\n').filter((l) => /^\s+dna\s*=/.test(l)).map((l) => /\[(.*)\]\s*$/.exec(l)[1]);
  assert.deepEqual(got.map((m) => m.name), ['intuit', 'advisor', 'worker']);
  assert.deepEqual(got.map((m) => m.dna.map((p) => p.entry).join(', ')), lines);
  for (const m of got) assert.ok(m.model && m.dna.every((p) => p.kind !== 'file' || files.some((f) => f.path === p.path)), m.name);
  assert.deepEqual(files.find((f) => f.path === 'prompts/silicon.md').minds, ['intuit', 'advisor', 'worker']);
  assert.ok(genes.some((g) => g.default) && genes.every((g) => g.text));
  assert.ok(apps.core.includes('dm') && apps.default.includes('write'));
});

test('a DNA list with brackets, commas, comments and several lines is read and replaced whole', () => {
  const text = 'isi a:\n    model = fast\n    dna = [prompts/a.md,   # the first ] one\n           "x ] , # y",\n           ! sh a.sh "b, c" || true]   # done\n    talks_to = [b]\n';
  assert.deepEqual(compose.isisOf(text)[0].dna, ['prompts/a.md', '"x ] , # y"', '! sh a.sh "b, c" || true']);
  const out = compose.composeFromBase(text, { handle: 'x', id: 'si:x', entry: 'a', apps: [], omni: {}, isis: [{ name: 'a', model: 'fast', dna: ['prompts/b.md'] }] }, { coreApps: [], anon: true });
  assert.match(out, /dna = \[prompts\/beetle\.md, prompts\/b\.md\] {3}# done\n {4}talks_to = \[b\]/);
  for (const words of ['a "quote" and a \\ slash', 'two\nlines', "it's # fine ]"]) assert.equal(minds.partOf(minds.entryOf({ words })).text, words);
});

test('a mistake in the advanced form makes nothing and says where it is', async () => {
  const cases = [
    [{ minds: { nobody: {} } }, undefined],
    [{ minds: { intuit: { model: 'someone/else' } } }, 'intuit.model'],
    [{ minds: { intuit: { dna: [{ file: 'prompts/missing.md' }] } } }, 'intuit.dna'],
    [{ minds: { worker: { dna: [{ command: 'echo a, b' }] } } }, 'worker.dna'],
    [{ minds: { worker: { dna: ['prompts/silicon.md', 'prompts/silicon.md'] } } }, 'worker.dna'],
    [{ minds: { advisor: { modelOptions: { effort: 'huge' } } } }, 'advisor.model'],
    [{ files: { 'prompts/../../x.md': 'x' } }, 'prompts'],
    [{ files: { 'prompts/beetle.md': 'x' } }, 'prompts'],
    [{ genes: ['beetle:nope'] }, 'genes'],
    [{ apps: ['Not An App'] }, 'apps'],
  ];
  for (const [advanced, at] of cases) {
    const { error } = await call('POST', '/api/silicons', { handle: 'oops', displayName: 'Oops', advanced });
    assert.equal(error?.code, 'invalid_input', JSON.stringify(advanced));
    assert.equal(error.details?.at, at, JSON.stringify(advanced));
  }
  assert.equal(records.has('oops'), false);
  assert.equal((await call('POST', '/api/blueprint/check', { advanced: cases[3][0] })).error.details.at, 'worker.dna', 'asked while it is filled in, too');
  assert.deepEqual(await call('POST', '/api/blueprint/check', { advanced: { minds: { worker: { dna: ['prompts/new.md'] } }, files: { 'prompts/new.md': '' } } }), { ok: true }, 'a new file may still be empty');
});

test('a silicon made with the advanced form starts with everything it was given', async () => {
  const { minds: std } = await call('GET', '/api/blueprint');
  const made = await call('POST', '/api/silicons', { handle: 'juniper', displayName: 'Juniper', advanced: {
    minds: {
      intuit: { model: 'general', modelOptions: { effort: 'high', fastMode: true }, dna: [...std[0].dna.map((p) => p.entry), { words: 'Always say "hello", then work.' }, 'prompts/tone.md'] },
      worker: { modelOptions: { effort: 'low' } },
    },
    files: { 'prompts/tone.md': 'Warm and short.', 'prompts/worker.md': 'You do the work.' }, genes: ['beetle:careful'], apps: ['commit'],
  } });
  assert.equal(made.error, undefined);
  assert.equal(made.check.ok, true, JSON.stringify(made.check));
  assert.deepEqual(made.apps, ['commit']);
  assert.equal('prompts' in made || 'setup' in made, false, 'whole prompts are not sent with a silicon');
  assert.deepEqual(dnaIn('juniper', 'intuit').slice(0, 3), ['prompts/beetle.md', 'genes/careful.md', 'prompts/silicon.md']);
  assert.deepEqual(dnaIn('juniper', 'intuit').slice(-2), ['"Always say \\"hello\\", then work."', 'prompts/tone.md']);
  assert.match(file('juniper'), /isi intuit:\n\s+model = general\n/);
  assert.equal(file('juniper', 'prompts/tone.md'), 'Warm and short.');
  assert.equal(file('juniper', 'prompts/worker.md'), 'You do the work.');
  assert.deepEqual(records.spec('juniper').isis.map((i) => i.modelOptions), [{ effort: 'high', fastMode: true }, undefined, { effort: 'low' }]);
  assert.equal(records.spec('juniper').setup, undefined);
  assert.equal((await call('POST', '/api/silicons/juniper/deploy', {})).ok, true);
  assert.equal((await call('GET', '/api/silicons/juniper/minds')).canUndo, null, 'its first start replaced nothing of its own');

  const older = records.spec('juniper');                                                                                    // deployed before Beetle kept what runs
  delete older.deployedAs;
  records.saveSpec(older);
  assert.equal((await call('PATCH', '/api/silicons/juniper/minds', { files: { 'prompts/tone.md': 'Cold.' } })).pending, true);
  assert.equal((await call('POST', '/api/silicons/juniper/minds/undo')).pending, false, 'back to what runs: nothing waits');
});

test('an edit waits for a deploy, shows what changed, and can be reset, dropped and undone', async () => {
  const made = await call('POST', '/api/silicons', { handle: 'fern', displayName: 'Fern' });
  assert.equal(made.check.ok, true, JSON.stringify(made.check));
  assert.equal((await call('POST', '/api/silicons/fern/deploy', {})).ok, true);
  const first = await call('GET', '/api/silicons/fern/minds');
  assert.equal(first.pending, false);
  assert.equal(first.minds.some((m) => m.changed) || first.files.some((f) => f.changed && f.kind === 'prompt'), false);
  const was = page(first, 'prompts/silicon.md');

  const dna = [...mind(first, 'intuit').dna.map((p) => p.entry), { words: 'Keep it short.' }];
  const edited = await call('PATCH', '/api/silicons/fern/minds', { revision: first.revision, files: { 'prompts/silicon.md': 'You are Fern.\r\nBe kind.' }, dna: { intuit: dna } });
  assert.equal(edited.pending, true);
  assert.deepEqual([page(edited, 'prompts/silicon.md').text, page(edited, 'prompts/silicon.md').inUse, page(edited, 'prompts/silicon.md').default], ['You are Fern.\nBe kind.', was.text, was.text]);
  assert.equal(mind(edited, 'intuit').changed, true);
  assert.equal(file('fern', 'prompts/silicon.md'), was.text, 'nothing reaches it before a deploy');
  assert.equal((await call('PATCH', '/api/silicons/fern/minds', { revision: first.revision, files: {} })).error.code, 'changed');

  const reset = await call('PATCH', '/api/silicons/fern/minds', { files: { 'prompts/silicon.md': was.default } });       // one part, back to how it began
  assert.equal(page(reset, 'prompts/silicon.md').waits, false);
  assert.deepEqual(reset.canUndo, { waiting: true });
  assert.equal(reset.pending, true, 'the DNA still waits');
  assert.equal((await call('POST', '/api/silicons/fern/minds/undo')).pending, false, 'with nothing left to apply, nothing waits');

  await call('PATCH', '/api/silicons/fern/minds', { files: { 'prompts/silicon.md': 'You are Fern.' }, dna: { intuit: dna } });
  assert.equal((await call('POST', '/api/silicons/fern/deploy', {})).ok, true);
  assert.equal(file('fern', 'prompts/silicon.md'), 'You are Fern.');
  assert.equal(dnaIn('fern', 'intuit').at(-1), '"Keep it short."');
  const done = await call('GET', '/api/silicons/fern/minds');
  assert.equal(done.pending, false);
  assert.ok(done.canUndo.at);

  const back = await call('POST', '/api/silicons/fern/minds/undo');                                                         // after a deploy: what it replaced
  assert.equal(back.pending, true);
  assert.equal(page(back, 'prompts/silicon.md').text, was.text);
  assert.equal(mind(back, 'intuit').changed, false);
  assert.equal((await call('POST', '/api/silicons/fern/deploy', {})).ok, true);
  assert.equal(file('fern', 'prompts/silicon.md'), was.text);
});

test('a list an earlier Beetle read too far is read again from the base', async () => {
  const spec = records.spec('fern');
  spec.isis[0].dna = ['prompts/silicon.md', '"main."]     talks_to    = [advisor', 'worker'];
  records.saveSpec(spec);
  assert.equal(mind(await call('GET', '/api/silicons/fern/minds'), 'intuit').changed, false);
});

test('the Home says who follows it, and a list changes for all of them at once', async () => {
  await call('PATCH', '/api/silicons/fern', { models: { worker: 'writing' }, modelOptions: { advisor: { effort: 'low' } } });
  const { silicons } = await call('GET', '/api/home/followers');
  const fern = silicons.find((s) => s.handle === 'fern').minds;
  assert.deepEqual(fern.map((m) => [m.name, m.kind, m.follows]), [['intuit', 'fast', true], ['advisor', 'research', false], ['worker', 'writing', true]]);
  const { categories, newer, models } = await call('GET', '/api/home/routing');
  assert.deepEqual(newer, { revision: '2026-12-23.2', changes: 2 });
  const [fast, code] = ['fast', 'code'].map((id) => categories.find((c) => c.id === id));
  // Dragged from one list to another: both change, or neither.
  const lists = { fast: { revision: fast.revision, models: [...fast.models, code.models[0]] }, code: { revision: code.revision, models: code.models.slice(1) } };
  assert.equal((await call('PUT', '/api/home/routing', { lists: { ...lists, code: { ...lists.code, revision: 'old' } } })).error.code, 'routing_changed');
  assert.deepEqual((await call('GET', '/api/home/routing')).categories.find((c) => c.id === 'fast').models, fast.models);
  assert.equal((await call('PUT', '/api/home/routing', { lists: { fast: { revision: fast.revision, models: ['made/up/rule'] } } })).error.code, 'invalid_input');
  const saved = await call('PUT', '/api/home/routing', { lists });
  assert.deepEqual(saved.categories.map((c) => [c.id, c.custom]), [['fast', true], ['code', true]]);
  assert.equal((await call('PUT', '/api/home/routing', { lists: { fast: { revision: saved.categories[0].revision, models: fast.models } } })).categories[0].custom, false, 'put back by hand, it follows omni again');
  assert.ok(models.length);
});

test('one reset, and one switch to the latest, each shown before it is done', async () => {
  const at = (view, id) => view.categories.find((c) => c.id === id);
  const latest = await call('POST', '/api/home/routing/reset/preview', { to: 'latest' });
  assert.equal(latest.revision, '2026-12-23.2');
  assert.deepEqual(latest.changes.map((c) => [c.id, c.yours]), [['fast', false], ['code', true]], 'only what omni changed, and code is this Home’s own');
  assert.equal((await call('POST', '/api/home/routing/reset', { to: 'latest', only: ['fast'], stamp: 'stale' })).error.code, 'routing_changed');
  const took = await call('POST', '/api/home/routing/reset', { to: 'latest', only: ['fast'], stamp: latest.stamp });
  assert.deepEqual(at(took, 'fast').models, latest.changes[0].after.models);
  assert.equal(at(took, 'fast').custom, false);
  assert.equal(at(took, 'code').custom, true, 'the list this Home changed was left alone');
  assert.equal(took.newer, null);

  const all = await call('POST', '/api/home/routing/reset/preview', {});
  assert.deepEqual(all.changes.map((c) => c.id), ['code']);
  assert.deepEqual(all.changes[0].after.models, ['gpt/astra/latest', 'claude/opus/latest', 'gemini/neon/latest'], 'back to the newest, not to the old ones');
  const done = await call('POST', '/api/home/routing/reset', { to: 'defaults', only: ['code'], stamp: all.stamp });
  assert.equal(done.categories.some((c) => c.custom), false);
  assert.deepEqual((await call('POST', '/api/home/routing/reset/preview', {})).changes, []);
});
