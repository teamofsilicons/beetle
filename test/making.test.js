// A create or a first deploy whose asker never heard back, asked again: real Beetle routes, a throwaway Home, and a
// Silicon Accounts and an interpreter that answer when they are told to.
import { test, before, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const data = fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-making-'));
const ana = 'a'.repeat(48), ben = 'b'.repeat(48);
const made = [], renamed = [];                       // what Silicon Accounts was asked to make, and to call it
let hold = null;                                     // what its answer waits for
let beetle, sandbox, silicons, seed;

const accounts = http.createServer(async (req, res) => {
  let raw = '';
  for await (const chunk of req) raw += chunk;
  const send = (x) => res.end(JSON.stringify(x));
  if (req.url === '/v1/me/silicons' && req.method === 'POST') {
    const ask = JSON.parse(raw);
    made.push(ask.id || ask.handle);
    await hold;
    return send({ silicon: { id: `si:${String(ask.id || ask.handle).replace(/^si:/, '')}`, uuid: `00000000-0000-4000-8000-00000000000${made.length}`, display_name: ask.display_name }, stk: 'stk-0123456789ab' });
  }
  if (req.method === 'PATCH') { renamed.push(JSON.parse(raw).display_name); return send(JSON.parse(raw)); }
  return send({ items: [] });
});

const gate = () => { let open; const wait = new Promise((r) => { open = r; }); return { wait, open }; };

before(async () => {
  accounts.listen(0, '127.0.0.1');
  await once(accounts, 'listening');
  Object.assign(process.env, {
    BEETLE_DATA: data, BEETLE_DEV: '0', BEETLE_ISOLATE: '0', BEETLE_FAKE_OMNI: '1', SILICON_HOME: data,
    BEETLE_OWNERS: 'c:ana,c:ben', BEETLE_PORT: '0', BEETLE_BIND: '127.0.0.1',
    BEETLE_INTERPRETER: path.join(data, 'check.py'), ...Object.fromEntries(['ACCOUNTS_URL', 'SILICON_APPS_URL', 'STARTER_API_URL', 'RING_URL', 'RING_API_URL', 'DM_URL', 'DM_API_URL', 'BRIEFCASE_API_URL']
      .map((k) => [k, `http://127.0.0.1:${accounts.address().port}`])),      // nothing of this leaves the computer
  });
  // Its check waits while a file named `wait` is there, and it stops at the check, so nothing is started here.
  fs.writeFileSync(process.env.BEETLE_INTERPRETER, `import os, sys, time
open(os.path.join(${JSON.stringify(data)}, 'checks'), 'a').write('x')
while os.path.exists(os.path.join(${JSON.stringify(data)}, 'wait')): time.sleep(0.02)
print("scout.silicon:1 error: test failure")`);
  // Never the real one: it would read the live app store.
  fs.mkdirSync(path.join(data, '.apps/bin'), { recursive: true });
  fs.writeFileSync(path.join(data, '.apps/bin/silicon-apps'), '#!/bin/sh\necho "[]"\n', { mode: 0o755 });
  const signedIn = (name) => ({ mode: 'device', account: { id: `c:${name}`, uuid: name }, tokens: { access_token: name, expires_at: Date.now() + 3600000 } });
  fs.writeFileSync(path.join(data, 'sessions.json'), JSON.stringify({ [ana]: signedIn('ana'), [ben]: signedIn('ben') }));
  const records = await import('../server/records.js');
  sandbox = await import('../server/sandbox.js');
  silicons = await import('../server/silicons.js');
  const creature = await import('../server/creature.js');
  do seed = creature.pickSeed(); while (!creature.isColourful(seed));
  for (const c of ['c:ana', 'c:ben']) records.changeHome(c, { fake: [{ id: 'test', plugin: 'codex', connected: true }] });
  const capture = mock.method(http, 'createServer');
  await import('../server/index.js');
  beetle = capture.mock.calls[0].result;
  capture.mock.restore();
  if (!beetle.listening) await once(beetle, 'listening');
});

after(() => {
  beetle?.close();
  accounts.close();
  sandbox?.stopAll();
  fs.rmSync(data, { recursive: true, force: true });
});

const ask = async (route, body, { sid = ana, signal } = {}) => {
  const res = await fetch(`http://127.0.0.1:${beetle.address().port}/api/silicons${route}`, {
    method: 'POST', headers: { cookie: `beetle_sid=${sid}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal,
  });
  return res.json();
};
const pebble = (more) => ({ handle: 'pebble', displayName: 'Pebble', description: 'Reads.', pfpSeed: seed, ...more });
const until = async (what) => { for (let i = 0; i < 400; i++) { if (await what()) return; await new Promise((r) => setTimeout(r, 10)); } assert.fail('It never came to that.'); };

test('a create asked again while it is under way joins it: one silicon, the same answer', async () => {
  const g = gate();
  hold = g.wait;
  const gone = new AbortController();
  const first = ask('', pebble(), { signal: gone.signal }).catch((e) => e.name);
  await until(() => made.length === 1);
  gone.abort();                                      // the app's patience, or its line, ended here
  assert.equal(await first, 'AbortError');
  const again = ask('', pebble());
  assert.equal((await ask('', pebble(), { sid: ben })).error.code, 'busy');      // someone else's wish is not the same one
  g.open();
  hold = null;
  const s = await again;
  assert.equal(s.id, 'si:pebble');
  assert.equal(s.stage, 'setup');
  assert.equal(made.length, 1);
});

test('asked again once it is made, it is that silicon, as the form says now', async () => {
  const s = await ask('', pebble({ displayName: 'Pebble Two' }));
  assert.equal(s.id, 'si:pebble');
  assert.equal(s.displayName, 'Pebble Two');
  assert.equal(made.length, 1);
  await until(() => renamed.includes('Pebble Two'));
  // Another form (another picture), or someone else, still hears that the name is taken.
  assert.equal((await ask('', pebble({ pfpSeed: undefined }))).error.code, 'exists');
  assert.equal((await ask('', pebble(), { sid: ben })).error.code, 'exists');
});

test('a first deploy asked again joins the one that runs; a later one is told that one is on', async () => {
  const wait = path.join(data, 'wait');
  const checks = () => fs.existsSync(path.join(data, 'checks')) ? fs.readFileSync(path.join(data, 'checks'), 'utf8').length : 0;
  const was = checks();
  fs.writeFileSync(wait, '');
  const first = ask('/pebble/deploy', {});
  await until(() => checks() > was);
  const again = ask('/pebble/deploy', {});
  await new Promise((r) => setTimeout(r, 50));
  fs.rmSync(wait);
  const [a, b] = await Promise.all([first, again]);
  assert.equal(a.stage, 'check');
  assert.deepEqual(b, a);
  assert.equal(checks(), was + 1);

  silicons.save({ ...silicons.load('pebble'), stage: 'deployed' });
  fs.writeFileSync(wait, '');
  const redeploy = ask('/pebble/deploy', {});
  await until(() => checks() > was + 1);
  assert.equal((await ask('/pebble/deploy', {})).error.code, 'busy');
  fs.rmSync(wait);
  assert.equal((await redeploy).stage, 'check');
});
