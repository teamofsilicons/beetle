// A voicemail, and a request from a silicon's representative on a call, reach it once, also when it is
// restarted, or Beetle is killed, just as it is told; a call is told again by its next run for as long as it
// rings. Ring is a stand-in: a command that says what the test wrote down.
//   node --test test/news-ring.test.js
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHost } from './standins/host.js';
import { until, wait } from './standins/interfaces.js';

let host;
let apps;
const call = async (method, url, body) => (await fetch(host.url + url, { method, headers: { 'Content-Type': 'application/json', Origin: host.page }, body: body && JSON.stringify(body) })).json();
const act = (action) => call('POST', '/api/silicons/scout/action', { action });
const running = async () => assert.ok(await until(async () => (await call('GET', '/api/silicons/scout')).status?.state === 'running', 40000));
const folder = () => path.join(host.data, 'silicons', 'scout', '.silicon');
const heard = () => fs.readFileSync(path.join(folder(), 'heard.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)[1]);
const times = (word) => heard().filter((t) => t.includes(word)).length;
const logs = async () => (await call('GET', '/api/silicons/scout/logs?limit=500')).items.map((l) => l.line);
const says = (what, items) => { const file = path.join(apps, `${what}.json`); fs.writeFileSync(`${file}.new`, JSON.stringify({ items })); fs.renameSync(`${file}.new`, file); };
const at = () => new Date().toISOString();
const me = { id: 'si:scout' };
const ana = { id: 'c:ana' };

before(async () => {
  apps = fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-ring-'));
  fs.mkdirSync(path.join(apps, '.apps', 'bin'), { recursive: true });
  fs.writeFileSync(path.join(apps, '.apps', 'bin', 'ring'), `#!/bin/sh\ncat "${apps}/$1.json"\n`, { mode: 0o755 });
  for (const what of ['call', 'voicemail', 'delegation']) says(what, []);
  host = await createHost({ silicons: ['scout'], env: { BEETLE_ISOLATE: '0', BEETLE_RING_WATCH: '1', SILICON_HOME: apps } });
  fs.mkdirSync(path.join(folder(), 'anon', 'home', '.ring'), { recursive: true });
  fs.writeFileSync(path.join(folder(), 'anon', 'home', '.ring', 'session.json'), '{}');
  fs.writeFileSync(path.join(folder(), 'heard.jsonl'), '');
  assert.equal((await call('POST', '/api/silicons/scout/deploy', {})).ok, true);
  await running();
});
after(async () => {
  await host?.close();
  if (apps) fs.rmSync(apps, { recursive: true, force: true });
});

test('a voicemail told the moment before it stops, or Beetle dies, is heard once', async () => {
  const left = [];
  for (const [i, cut] of ['restart', 'restart', 'kill', 'kill'].entries()) {
    left.push({ voicemail_id: `vm_${i}x`, ringid: `r${i}`, from: ana, to: me, reason: 'no_answer', transcript: 'Call me back.', read: false, created_at: at() });
    says('voicemail', left);
    await act('restart');                                                    // each run looks at once
    assert.ok(await until(async () => (await logs()).filter((l) => l.includes('left a voicemail')).length > i, 30000), (await logs()).slice(-8).join('\n'));
    if (cut === 'kill') { await host.stop('SIGKILL'); await wait(300); await host.start(); } else await act('restart');
    await running();
    assert.ok(await until(() => times(`vm_${i}x`), 20000), JSON.stringify(heard()));
  }
  await wait(1500);
  for (const i of [0, 1, 2, 3]) assert.equal(times(`vm_${i}x`), 1, JSON.stringify(heard()));
});

test('a request on a call is heard once, and a call again by the next run while it rings', async () => {
  says('voicemail', []);
  says('delegation', [{ delegation_id: 'dg_1x', status: 'open', ringid: 'r9', request: 'May I agree to Friday?', created_at: at() }]);
  says('call', [{ ringid: 'r9', state: 'active', participants: [{ state: 'joined', account: me }, { state: 'joined', account: ana }], invitations: [] },
    { ringid: 'r10', state: 'ringing', participants: [], invitations: [{ invitation_id: 'inv_1x', to: me, from: ana, state: 'ringing', expires_at: new Date(Date.now() + 300000).toISOString() }] }]);
  await act('restart');
  assert.ok(await until(() => times('inv_1x') && times('dg_1x'), 30000), JSON.stringify(heard()));
  await act('restart');
  assert.ok(await until(() => times('inv_1x') === 2, 30000), JSON.stringify(heard()));
  says('call', []);                                                          // it rings no more
  await act('restart');
  await running();
  await wait(2500);
  assert.deepEqual([times('inv_1x'), times('dg_1x')], [2, 1], JSON.stringify(heard()));
});
