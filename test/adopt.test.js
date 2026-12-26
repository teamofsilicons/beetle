// Real Beetle routes and a throwaway Home. Only Silicon Accounts and the interpreter are stand-ins.
import { test, before, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const data = fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-adopt-'));
const sid = 'a'.repeat(48);
const scout = { id: 'si:scout', uuid: '00000000-0000-4000-8000-000000000001', display_name: 'Scout' };
const other = { id: 'si:river', uuid: '00000000-0000-4000-8000-000000000002', display_name: 'River' };
const hopper = { id: 'si:hopper', uuid: '00000000-0000-4000-8000-000000000003', display_name: 'Hopper' };
const current = 'stk-0123456789ab';
const fresh = 'stk-abcdef123456';
const rotations = [];
const revoked = [];
const patches = [];
let beetle, records, sandbox, duringCreation;

const accounts = http.createServer(async (req, res) => {
  let raw = '';
  for await (const chunk of req) raw += chunk;
  const send = (x) => res.end(JSON.stringify(x));
  if (req.url === '/.well-known/openid-configuration') return send({ authorization_endpoint: 'https://accounts.test/oauth/authorize' });
  if (req.url === '/v1/silicons/login') {
    const { id, stk } = JSON.parse(raw);
    if (id !== scout.id || stk !== current) {
      res.statusCode = 401;
      return send({ error: { code: 'invalid_credentials', message: `Rejected ${stk}` } });
    }
    return send({ access_token: 'check', refresh_token: 'temporary' });
  }
  if (req.url === '/v1/me' && req.headers.authorization === 'Bearer check') return send({ account: scout });
  if (req.url === '/v1/oauth/revoke') {
    revoked.push(new URLSearchParams(raw).get('token'));
    return send({});
  }
  assert.equal(req.headers.authorization, 'Bearer owner');
  if (req.url === '/v1/me/silicons' && req.method === 'GET') return send({ items: [{ silicon: scout }, other, hopper] });
  if (req.url === '/v1/me/silicons' && req.method === 'POST') {
    // A second tab sees Hopper while Accounts is still returning its first key.
    duringCreation = await adopt(hopper, { rotate: true });
    return send({ silicon: hopper, stk: current });
  }
  if (req.url === `/v1/me/silicons/${scout.uuid}` && req.method === 'PATCH') { patches.push(JSON.parse(raw)); return send(JSON.parse(raw)); }
  if (req.url.endsWith('/stk')) { rotations.push(req.url); return send({ stk: fresh }); }
  assert.fail(`Unexpected Accounts request: ${req.method} ${req.url}`);
});

before(async () => {
  accounts.listen(0, '127.0.0.1');
  await once(accounts, 'listening');
  Object.assign(process.env, {
    BEETLE_DATA: data, BEETLE_DEV: '0', BEETLE_ISOLATE: '0', BEETLE_FAKE_OMNI: '1', SILICON_HOME: data,
    BEETLE_OWNERS: 'c:ana', BEETLE_PORT: '0', BEETLE_BIND: '127.0.0.1',
    BEETLE_INTERPRETER: path.join(data, 'check.py'), SILICON_ACCOUNTS_BACKEND_URL: `http://127.0.0.1:${accounts.address().port}`,
  });
  fs.writeFileSync(process.env.BEETLE_INTERPRETER, 'import sys\nprint("custom.silicon:1 error: test failure" if sys.argv[-1].endswith("custom.silicon") else "3 isis, 2 apps")');
  fs.writeFileSync(path.join(data, 'sessions.json'), JSON.stringify({ [sid]: {
    accounts: process.env.SILICON_ACCOUNTS_BACKEND_URL, mode: 'device', account: { id: 'c:ana', uuid: 'ana' }, tokens: { access_token: 'owner', expires_at: Date.now() + 3600000 },
  } }));
  records = await import('../server/records.js');
  sandbox = await import('../server/sandbox.js');
  records.changeHome('c:ana', { fake: [{ id: 'test', plugin: 'codex', connected: true }] });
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

async function post(route, body, method = 'POST') {
  const res = await fetch(`http://127.0.0.1:${beetle.address().port}/api/silicons${route}`, {
    method, headers: { cookie: `beetle_sid=${sid}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  assert.doesNotMatch(text, /stk-[\da-f]{8}|temporary/);
  return JSON.parse(text);
}

const adopt = (s, choice) => post('/adopt', { handle: s.id, uuid: s.uuid, confirm: s.id, ...choice });

test('missing or wrong keys and unconfirmed or stale identities never cause a rotation or a draft', async () => {
  for (const choice of [{}, { stk: '' }, { stk: 'stk-abad1dea' }, { rotate: true, stk: current },
    { rotate: true, confirm: other.id }, { rotate: true, uuid: other.uuid }]) {
    assert.ok((await adopt(scout, choice)).error);
  }
  assert.equal((await adopt({ ...scout, id: 'si:unlisted' }, { rotate: true })).error.code, 'not_custodian');
  assert.deepEqual(rotations, []);
  assert.deepEqual(records.handles(), []);
});

test('a verified STK and existing files survive adoption and in-place reuse', async () => {
  const dir = path.join(data, 'homes/c_ana/silicons/scout');
  const diary = path.join(dir, 'memories/diary.md');
  fs.mkdirSync(path.dirname(diary), { recursive: true });
  fs.writeFileSync(diary, 'My diary');
  const s = await adopt(scout, { stk: ` ${current} ` });
  assert.equal(s.uuid, scout.uuid);
  assert.equal(s.displayName, 'Scout');
  assert.equal(s.hasKey, true);
  assert.equal(records.key('scout'), current);
  const login = records.login('scout');
  fs.writeFileSync(path.join(dir, 'workspace/notes'), 'Keep');
  assert.equal((await adopt(scout, { rotate: true })).error.code, 'exists');
  assert.equal((await adopt(scout, { here: true, stk: 'stk-abad1dea' })).error.code, 'invalid_stk');
  assert.equal((await adopt(scout, { here: true, saved: true })).createdAt, s.createdAt);
  assert.equal(records.key('scout'), current);
  assert.deepEqual(records.login('scout'), login);
  assert.equal(fs.readFileSync(diary, 'utf8'), 'My diary');
  assert.equal(fs.readFileSync(path.join(dir, 'workspace/notes'), 'utf8'), 'Keep');
  assert.deepEqual(revoked, ['temporary', 'temporary']);
  assert.deepEqual(rotations, []);
});

test('only an explicit rotation makes a new key, once even for concurrent requests', async () => {
  const results = await Promise.all([adopt(other, { rotate: true }), adopt(other, { rotate: true })]);
  assert.equal(results.filter((s) => s.hasKey).length, 1);
  assert.deepEqual(rotations, [`/v1/me/silicons/${other.uuid}/stk`]);
  assert.equal(records.key('river'), fresh);
});

test('redeploy checks a hand-written silicon file in place without replacing it', async () => {
  records.saveSpec({ id: 'si:custom', handle: 'custom', owner: 'c:ana', stage: 'deployed', fileMode: 'manual' }, { create: true });
  const file = path.join(data, 'silicons/custom/custom.silicon');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, 'My custom file');
  const result = await post('/custom/deploy', {});
  assert.equal(result.stage, 'check');
  assert.equal(fs.readFileSync(file, 'utf8'), 'My custom file');
  assert.equal(records.spec('custom').fileMode, 'manual');
});

test('reuse cannot revoke the first key while normal creation is still in progress', async () => {
  const s = await post('', { handle: 'hopper', displayName: 'Hopper' });
  assert.equal(s.uuid, hopper.uuid);
  assert.equal(duringCreation.error.code, 'busy');
  assert.equal(records.key('hopper'), current);
  assert.equal(rotations.some((url) => url.includes(hopper.uuid)), false);
});

test('a custodian can replace a pixel avatar after creation and invalid seeds leave it intact', async () => {
  const { pickSeed } = await import('../server/creature.js');
  const { load } = await import('../server/silicons.js');
  const seed = pickSeed();
  const saved = await post('/scout/avatar', { pfpSeed: seed }, 'PUT');
  assert.equal(saved.seed, seed);
  assert.equal(saved.pfp, null);
  assert.ok((await post('/scout/avatar', { pfpSeed: 'bad' }, 'PUT')).error);
  assert.equal(load('scout').pfpSeed, seed);
});

test('a photo kept here that Accounts has under the address before is given to it again, once', async () => {
  const [was, now] = ['https://beetle.teamofsilicons.com', 'https://backend.beetle.teamofsilicons.com'].map((at) => `${at}/pfp/scout-0123456789.png`);
  const file = path.join(data, 'pfp/scout-0123456789.png');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, 'a photo');
  records.saveSpec({ ...records.spec('scout'), pfp: was, pfpOwn: true, pfpFile: 'scout-0123456789.png', pfpSynced: true, pfpSeed: null, pfpMade: false });
  scout.pfp_url = was;
  patches.length = 0;
  const list = () => fetch(`http://127.0.0.1:${beetle.address().port}/api/silicons`, { headers: { cookie: `beetle_sid=${sid}` } }).then((r) => r.text());
  assert.ok((await list()).includes(now), 'and here it shows from the new one at once');
  for (let i = 0; i < 100 && !patches.length; i += 1) await new Promise((r) => setTimeout(r, 20));
  await list();
  assert.deepEqual(patches, [{ pfp_url: now }]);
  assert.equal(fs.readFileSync(file, 'utf8'), 'a photo');
});
