// What a monitor or a load balancer asks (server/index.js): whether Beetle runs, and whether it can work.
// Run from the project folder: node --test test/health.test.js
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHost } from './standins/host.js';

let host;
before(async () => { host = await createHost(); });
after(async () => { await host?.close(); });
const ask = async (path, method = 'GET') => { const r = await fetch(host.url + path, { method }); return [r.status, r.headers.get('content-type'), await r.text()]; };

test('it says ok in one word, to anybody, and nothing else', async () => {
  for (const path of ['/healthz', '/health', '/readyz']) {
    assert.deepEqual(await ask(path), [200, 'text/plain; charset=utf-8', 'ok'], path);
    assert.deepEqual(await ask(path, 'HEAD'), [200, 'text/plain; charset=utf-8', ''], path);
  }
  assert.equal((await ask('/healthz', 'POST'))[2] === 'ok', false);
});

test('without a place to write it still runs, but is not ready', { skip: process.getuid?.() === 0 ? 'root may write anywhere' : false }, async () => {
  fs.chmodSync(host.data, 0o500);
  try {
    assert.deepEqual(await ask('/readyz'), [503, 'text/plain; charset=utf-8', 'not ready']);
    assert.equal((await ask('/healthz'))[0], 200);
  } finally { fs.chmodSync(host.data, 0o700); }
});
