// Beetle's prompt for a running silicon follows Beetle: when Beetle starts, it is written as the
// silicon's deploy would write it, unless settings wait for that deploy.
// Run from the project folder: node --test test/*.js
//
// Starts a Home's agent (python3, as a dev Beetle does) to write the silicons' files into a
// throwaway data folder.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ACCOUNT = { id: 'c:prompt-test', uuid: '00000000-0000-4000-8000-0000000000b1' };

let silicons;
let sandbox;
let compose;
let config;
let data = '';
before(async () => {
  data = fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-prompt-test-'));
  process.env.BEETLE_DATA = data;
  ({ config } = await import('../server/config.js'));
  silicons = await import('../server/silicons.js');
  sandbox = await import('../server/sandbox.js');
  compose = await import('../server/compose.js');
});
after(() => {
  sandbox?.stopAll();
  fs.rmSync(data, { recursive: true, force: true });
});

let made = 0;
const draft = (handle) => silicons.draft({ handle, account: ACCOUNT, silicon: { uuid: `00000000-0000-4000-8000-${String(made += 1).padStart(12, '0')}` } });
// As Beetle deploys a silicon: its files written, then it counts as deployed.
async function deployed(handle) {
  const spec = draft(handle);
  await silicons.materialize(spec, { serverUrl: 'http://beetle.test' });
  spec.stage = 'deployed';
  return silicons.save(spec);
}
const promptFile = (handle) => path.join(silicons.homeOf(handle), 'prompts', 'beetle.md');
const read = (handle) => fs.readFileSync(promptFile(handle), 'utf8');
const current = (spec) => compose.beetlePrompt(spec, { cli: path.join(config.binDir, 'beetle-interface') });
// What an older Beetle wrote: not a word about the phone.
const older = (spec) => current(spec).replace(/\n\*\*Their phone\.\*\*[\s\S]*$/, '\n');

test('a running silicon gets the prompt this Beetle writes, once', async () => {
  const spec = await deployed('prompt-older');
  assert.equal(read('prompt-older'), current(spec));              // as its deploy wrote it
  fs.writeFileSync(promptFile('prompt-older'), older(spec));
  assert.ok(!read('prompt-older').includes('Their phone'));
  assert.deepEqual(await silicons.refreshPrompt(spec), { written: true });
  assert.equal(read('prompt-older'), current(spec));
  assert.ok(read('prompt-older').includes('keep widgets on their home screen up to date'));
  assert.deepEqual(await silicons.refreshPrompt(spec), { written: false });
});

test('settings waiting for its next deploy keep its prompt as it is till then', async () => {
  const spec = await deployed('prompt-pending');
  const was = older(spec);
  fs.writeFileSync(promptFile('prompt-pending'), was);
  await silicons.update(spec, { description: 'Plans the weekly shop.' });
  assert.equal(spec.pending, true);
  assert.deepEqual(await silicons.refreshPrompt(spec), { written: false });
  assert.equal(read('prompt-pending'), was);
});

test('a silicon not yet deployed, or with no prompt file, is left alone', async () => {
  assert.deepEqual(await silicons.refreshPrompt(draft('prompt-draft')), { written: false });
  const spec = await deployed('prompt-gone');
  fs.rmSync(promptFile('prompt-gone'));
  assert.deepEqual(await silicons.refreshPrompt(spec), { written: false });
  assert.equal(fs.existsSync(promptFile('prompt-gone')), false);
});
