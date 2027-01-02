// What a silicon types to ask for a new one (apps/beetle-interface/src/silicons.js): through the real command and a
// whole Beetle in dev mode, which installs nothing. What may be asked is tested in silicon-requests.test.js.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createHost } from './standins/host.js';

let host;
const cli = (...args) => host.cli('scout', ['silicon', ...args]);
const ok = async (...args) => { const r = await cli(...args); assert.equal(r.code, 0, `${args.join(' ')}\n${r.stdout}\n${r.stderr}`); return r.stdout.trimEnd(); };
const api = async (method, route, body) => (await fetch(`${host.url}/api/silicon-requests${route}`, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body && JSON.stringify(body) })).json();
const file = (name, text) => { const at = path.join(host.data, name); fs.writeFileSync(at, text); return at; };

before(async () => { host = await createHost({ silicons: ['scout'], env: { SILICON_APPS_URL: 'http://127.0.0.1:1' } }); });
after(async () => { await host?.close(); });

test('asks, lists, changes and takes back', async () => {
  assert.match(await ok('requests'), /asked for no silicons/);
  const said = await ok('request', '--name', 'Pebble', '--about', 'Plans the week.', '--why=You asked.', '--instructions', file('p.md', 'Plan it.'), '--file', `prompts/tone.md=${file('t.md', 'Warm.')}`, '--file', `memories/a.md=${file('a.md', 'Tea.')}`,
    '--app', 'calc', '--without-app', 'present', '--model', 'worker=research', '--model', 'intuit=code', '--colours', 'teal');
  assert.match(said, /^Asked: sr_[a-f0-9]{12} {2}Pebble \(si:pebble\) for c:dev: waiting for their answer\n.*Nothing is made unless they say yes/);
  const id = /sr_[a-f0-9]{12}/.exec(said)[0];
  const { form } = await api('GET', `/${id}`);
  assert.deepEqual(form.advanced.files, { 'prompts/instructions.md': 'Plan it.', 'prompts/tone.md': 'Warm.', 'memories/a.md': 'Tea.' });
  assert.equal(form.advanced.minds.worker.model, 'research');
  assert.ok(form.apps.includes('calc') && !form.apps.includes('present'));
  assert.match(await ok('change', 'si:pebble', '--name', 'Cobble', '--file', `prompts/tone.md=${file('t.md', 'Dry.')}`), /^Changed: .*Cobble/);
  const now = (await api('GET', `/${id}`)).form;
  assert.deepEqual([now.name, now.advanced.files['prompts/tone.md'], now.advanced.files['memories/a.md'], now.advanced.minds.intuit.model], ['Cobble', 'Dry.', 'Tea.', 'code']);
  assert.match(await ok('cancel', id), /^Taken back/);
  assert.match(await ok('requests'), /asked for no silicons/);
});

test('says plainly what is wrong', async () => {
  const no = async (re, ...args) => { const r = await cli(...args); assert.notEqual(r.code, 0); assert.match(r.stderr, re); };
  await no(/What is it called/, 'request');
  await no(/What is it for/, 'request', '--name', 'Pebble');
  await no(/c:cy doesn’t use this Beetle[^]*sign in to Beetle/, 'request', '--name', 'Pebble', '--about', 'x', '--carbon', 'c:cy');
  await no(/needs a name and a value/, 'request', '--name', 'Pebble', '--about', 'x', '--model', 'fast');
  await no(/Can't read its instructions/, 'request', '--name', 'Pebble', '--about', 'x', '--instructions', '/nowhere.md');
  await no(/A group can’t make/, 'request', '--group', 'g:club');
  await no(/no request/, 'cancel', 'sr_000000000000');
  await no(/Say request, requests/, 'make');
});

test('a request as JSON, what there is to choose, and the answers in the list', async () => {
  const start = JSON.parse(await ok('start', '--json'));
  const dna = start.minds.find((m) => m.name === 'intuit').dna;           // the usual list may be sent back as it is
  await ok('request', '--from', file('r.json', JSON.stringify({ name: 'Moss', about: 'Waters plants.', minds: { intuit: { dna } } })));
  assert.match(await ok('start'), /Colours: .*teal.*Shapes: .*ghost/);
  const [one] = (await api('GET', '')).items;
  await api('POST', `/${one.id}/decline`, { reason: 'Not now.' });
  assert.match(await ok('requests'), /Moss \(si:moss\) for c:dev: declined: “Not now\.”/);
});

test('the chat commands read their words as before', async () => {
  const r = await host.cli('scout', ['--help']);
  assert.match(r.stdout, /beetle-interface silicon request --name NAME/);
  assert.equal((await host.cli('scout', ['whoami'])).code, 0);
});
