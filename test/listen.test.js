// A sign-in that ends on the carbon's own computer: what Beetle tells an app that can listen there, and nobody else.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const data = fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-listen-'));
Object.assign(process.env, { BEETLE_DATA: data, BEETLE_ISOLATE: '0', BEETLE_FAKE_OMNI: '1', SILICON_HOME: data });
after(() => fs.rmSync(data, { recursive: true, force: true }));
const { listenFor } = await import('../server/listen.js');

const oauth = (redirect, { state = 'abc', mode = 'local_redirect', kind = 'oauth' } = {}) =>
  ({ kind, authorize_url: `https://provider.test/authorize?client_id=1${state ? `&state=${state}` : ''}`, callback: { mode, redirect_uri: redirect } });

test('a sign-in that ends on their own computer says where, and the state to check', () => {
  assert.deepEqual(listenFor(oauth('http://localhost:52952/callback')), { address: 'http://localhost:52952/callback', state: 'abc' });
  assert.deepEqual(listenFor(oauth('http://127.0.0.1:1455/auth/callback', { state: 'a%2Bb' })), { address: 'http://127.0.0.1:1455/auth/callback', state: 'a+b' });
});

test('any other end is not listened for', () => {
  for (const at of ['https://localhost:1455/cb', 'http://provider.test:1455/cb', 'http://localhost.provider.test:1455/cb', 'http://192.168.1.4:1455/cb', 'http://localhost/cb', 'http://localhost:80/cb', 'http://localhost:443/cb', 'http://a@localhost:1455/cb', 'http://localhost:1455/cb?next=1', '', null]) assert.equal(listenFor(oauth(at)), null, String(at));
  assert.equal(listenFor(oauth('http://localhost:1455/cb', { state: '' })), null);       // nothing to check it against
  assert.equal(listenFor(oauth('http://localhost:1455/cb', { mode: 'paste_code' })), null);
  assert.equal(listenFor(oauth('http://localhost:1455/cb', { kind: 'device_code' })), null);
});

test('only an app that says it listens hears of it; the others paste as before', async () => {
  const home = await import('../server/home.js');
  const plain = (await home.connect('c:ana', 'claude-code', {})).step;
  assert.equal(plain.kind, 'oauth');
  assert.equal(plain.paste, true);
  assert.equal(plain.listen, undefined);
  const heard = (await home.connect('c:ana', 'claude-code', { listens: true })).step;
  assert.equal(heard.kind, 'oauth');
  assert.equal(heard.paste, true);
  assert.match(heard.listen.address, /^http:\/\/localhost:5\d{4}\/callback$/);
  assert.ok(heard.listen.state);
});
