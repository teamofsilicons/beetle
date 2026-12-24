import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const data = fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-dna-test-'));
process.env.BEETLE_DATA = data;
process.env.BEETLE_DEV = '1';

let silicons;
let compose;
let records;
before(async () => {
  [silicons, compose, records] = await Promise.all(['silicons', 'compose', 'records'].map((file) => import(`../server/${file}.js`)));
});
after(() => fs.rmSync(data, { recursive: true, force: true }));

const ACCOUNT = { id: 'c:dna-test', uuid: '00000000-0000-4000-8000-0000000000d1' };

test('classic DNA is visible, editable, and written back to a managed base', async () => {
  const template = fs.readFileSync('bases/classic/classic.silicon', 'utf8');
  const parsed = compose.isisOf(template);
  assert.equal(parsed.length, 3);
  assert.ok(parsed[0].dna.includes('prompts/silicon.md'));
  assert.ok(parsed[0].dna.some((x) => x.startsWith('"The worker runs one session')));

  const spec = silicons.draft({ handle: 'dna-edit', account: ACCOUNT, silicon: { uuid: '00000000-0000-4000-8000-0000000000d2' } });
  Object.assign(spec, {
    base: 'beetle:classic', fileMode: 'managed', entry: 'intuit',
    isis: parsed.map((i) => ({ name: i.name, model: i.model, baseModel: i.model, dna: i.dna })),
  });
  silicons.save(spec);
  await silicons.update(spec, { dna: { intuit: ['prompts/silicon.md', 'prompts/custom.md', '"Keep answers short"'] } });
  const out = compose.composeFromBase(template, silicons.load('dna-edit'), { coreApps: [], anon: true });
  assert.match(out, /isi intuit:[\s\S]*dna\s*=\s*\[prompts\/beetle\.md, prompts\/silicon\.md, prompts\/custom\.md, "Keep answers short"\]/);
});

test('DNA edits reject unsafe or unknown entries', async () => {
  const spec = silicons.load('dna-edit');
  await assert.rejects(silicons.update(spec, { dna: { missing: ['prompts/a.md'] } }), { status: 400 });
  await assert.rejects(silicons.update(spec, { dna: { intuit: ['../secrets'] } }), { status: 400 });
  await assert.rejects(silicons.update(spec, { dna: { intuit: ['line\nnext'] } }), { status: 400 });
  await assert.rejects(silicons.update(spec, { dna: { intuit: [123] } }), { status: 400 });
  assert.equal(records.has('dna-edit'), true);
});
