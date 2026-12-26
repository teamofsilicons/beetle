// Every address in one file, what wins over it, and sign-ins that stay with the Accounts that gave them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { accountsPage, flagsIn, read, savedIn } from '../server/endpoints.js';
import { DEFAULTS, checked, current, endpoints } from '../web/endpoints.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('a page is <app>. and a backend is backend.<app>.', () => {
  for (const [app, at] of Object.entries(DEFAULTS)) {
    if (at.page) assert.equal(at.page, `https://${app}.teamofsilicons.com`);
    if (at.backend) assert.equal(at.backend, `https://backend.${app}.teamofsilicons.com`);
  }
});

test('nothing else of the server, the pages or the editors’ build spells an address out', () => {
  const files = execFileSync('git', ['ls-files', '-co', '--exclude-standard', 'server', 'pages', 'web', 'tools/suite', 'apps/beetle-interface/src'], { cwd: root, encoding: 'utf8' }).split('\n')
    .filter((f) => /\.(js|mjs|ts|tsx|html|css|json)$/.test(f) && !/^web\/(vendor|docs)\/|^web\/endpoints\.js$|standins\//.test(f) && fs.existsSync(path.join(root, f)));
  assert.ok(files.length > 100);
  const found = files.flatMap((f) => fs.readFileSync(path.join(root, f), 'utf8').split('\n').map((l, i) => [`${f}:${i + 1}`, l]))
    .filter(([, l]) => /[a-z]+\.teamofsilicons\.com/.test(l) && !/^\s*(\/\/|\/?\*)|\/\*.*teamofsilicons\.com.*(\*\/|$)/.test(l));
  assert.deepEqual(found, []);
});

test('a flag wins over the environment, that over what is saved, that over the usual', () => {
  const env = { SILICON_ACCOUNTS_BACKEND_URL: 'https://env.example' };
  const saved = { 'accounts-backend-url': 'https://saved.example', 'dm-backend-url': 'https://dm.example' };
  const usual = { 'dm-backend-url': 'http://127.0.0.1:1', 'beetle-url': 'http://127.0.0.1:2' };
  const at = (args, e, s) => read({ args, env: e, saved: s, usual }).addresses.accounts.backend;
  assert.equal(at(['--accounts-backend-url', 'https://flag.example/'], env, saved), 'https://flag.example');
  assert.equal(at(['--accounts-backend-url=https://flag.example'], env, saved), 'https://flag.example');
  assert.equal(at([], env, saved), 'https://env.example');
  assert.equal(at([], {}, saved), 'https://saved.example');
  assert.equal(at([], {}, {}), 'https://backend.accounts.teamofsilicons.com');
  const { addresses, given } = read({ env, saved, usual });
  assert.deepEqual([addresses.dm.backend, addresses.beetle.page, addresses.dm.page], ['https://dm.example', 'http://127.0.0.1:2', 'https://dm.teamofsilicons.com']);
  assert.deepEqual(given, { SILICON_ACCOUNTS_BACKEND_URL: 'https://env.example', SILICON_DM_BACKEND_URL: 'https://dm.example' });
});

test('an address is https, or this computer, with nothing after it; a mistake stops Beetle', () => {
  for (const ok of ['https://a.example', 'http://localhost:4747', 'http://127.0.0.1:1', 'http://[::1]:9', 'http://beetle.localhost']) assert.equal(checked(ok, 'x'), ok);
  for (const no of ['http://a.example', 'https://a.example/v1', 'https://u:p@a.example', 'https://a.example?x', 'a.example', '', 'javascript:1', 'http://localhost.evil.example']) assert.throws(() => checked(no, 'x'), /takes an address/, no);
  assert.throws(() => flagsIn(['--account-backend-url', 'https://a.example']), /no option/);
  assert.throws(() => read({ env: { ACCOUNTS_URL: 'https://accounts.example' } }), /no longer reads ACCOUNTS_URL. Set SILICON_ACCOUNTS_BACKEND_URL/);
  assert.throws(() => flagsIn(['--dm-url']), /needs an address/);
  assert.throws(() => endpoints((k) => (k === 'dm-url' ? 'http://dm.example' : '')), /SILICON_DM_URL/);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-endpoints-'));
  assert.deepEqual(savedIn(dir), {});
  fs.writeFileSync(path.join(dir, 'addresses.json'), '{"dm_api": "https://dm.example"}');
  assert.throws(() => savedIn(dir), /there is no "dm_api"/);
  fs.rmSync(dir, { recursive: true });
});

test('a file’s link in an old message is read as where that file is now', () => {
  assert.equal(current('https://api.briefcase.teamofsilicons.com/api/v1/public/x/a.png?view=inline'), 'https://backend.briefcase.teamofsilicons.com/api/v1/public/x/a.png?view=inline');
  assert.equal(current('https://api.dm.teamofsilicons.com/api/v1/conversations/1'), 'https://backend.dm.teamofsilicons.com/api/v1/conversations/1');
  assert.equal(current('https://accounts.teamofsilicons.com/v1/photos/ab12'), 'https://backend.accounts.teamofsilicons.com/v1/photos/ab12');
  for (const same of ['https://accounts.teamofsilicons.com/signin', 'https://beetle.teamofsilicons.com/#/s/pebble', 'https://api.briefcase.teamofsilicons.com.evil.example/a', 'https://example.com/https://api.dm.teamofsilicons.com/', '']) assert.equal(current(same), same);
});

test('Accounts says itself where people sign in', async () => {
  const server = http.createServer((req, res) => res.end(req.url === '/.well-known/openid-configuration' ? '{"authorization_endpoint":"https://login.example/oauth/authorize"}' : '{}')).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address();
  const at = (more) => accountsPage(read({ env: { SILICON_ACCOUNTS_BACKEND_URL: `http://127.0.0.1:${port}`, ...more } }));
  assert.equal(await at({}), 'https://login.example');
  assert.equal(await at({ SILICON_ACCOUNTS_URL: 'https://said.example' }), 'https://said.example');
  server.closeAllConnections(); server.close();
  assert.equal(await at({}), null);
});

test('a sign-in is only used with the Accounts that gave it, and never lost', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-signins-'));
  const file = path.join(dir, 'sessions.json');
  const of = (id, accounts) => ({ account: { id, uuid: id }, mode: 'interface', tokens: { refresh_token: 'r', apps: {} }, ...(accounts ? { accounts } : {}) });
  fs.writeFileSync(file, JSON.stringify({ old: of('c:old'), theirs: of('c:theirs', 'https://accounts.example') }));
  const who = (env, then = '') => JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', `const a = await import(${JSON.stringify(path.join(root, 'server/auth.js'))}); ${then} console.log(JSON.stringify(a.carbonsSignedIn()))`], { env: { PATH: process.env.PATH, HOME: process.env.HOME, BEETLE_DATA: dir, ...env }, encoding: 'utf8' }).trim().split('\n').pop());
  assert.deepEqual(who({}), ['c:old'], 'one from before this was written down is of the usual Accounts');
  assert.deepEqual(who({ SILICON_ACCOUNTS_BACKEND_URL: 'https://accounts.example' }, "a.dropRingDevice(a.sessionFor('theirs')); a.ringDevice(a.sessionFor('theirs'));"), ['c:theirs']);
  assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(file, 'utf8'))).sort(), ['old', 'theirs']);
  fs.rmSync(dir, { recursive: true });
});
