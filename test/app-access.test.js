// What a sign-in may use of the carbon's other apps (server/access.js): told apart at sign-in, kept
// through refreshes and the phone apps' sign-in, and put right by signing in again.
// No network: Silicon Accounts and an app are stand-ins on this machine.
//   node --test test/app-access.test.js
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const ANA = { uuid: '00000000-0000-4000-8000-0000000000b2', id: 'c:ana', kind: 'carbon', display_name: 'Ana' };
const ORIGIN = 'http://beetle.test';
const all = ['dm', 'ring', 'briefcase', 'write', 'calc', 'present'];
const says = { apps: all, account: ANA, status: 200 };     // what Accounts answers with now
const asked = [];
const tokens = (list) => Object.fromEntries(list.map((a) => [a, { access_token: `${a}-token` }]));
const accounts = http.createServer(async (req, res) => {
  let raw = '';
  for await (const chunk of req) raw += chunk;
  const body = raw ? JSON.parse(raw) : {};
  asked.push({ path: req.url, body });
  if (says.raw) { res.writeHead(says.raw[0], { 'Content-Type': 'text/html' }); return res.end(says.raw[1]); }
  res.writeHead(says.status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(says.status === 200 ? { account: says.account, refresh_token: `rt-${asked.length}`, apps: tokens(says.apps) } : { error: { code: 'unavailable', message: 'busy' } }));
});
const calc = http.createServer((req, res) => { res.writeHead(404); res.end('{}'); });

let auth;
let access;
let data = '';
before(async () => {
  await new Promise((done) => { accounts.listen(0, '127.0.0.1', done); });
  await new Promise((done) => { calc.listen(0, '127.0.0.1', done); });
  data = fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-access-test-'));
  const old = { account: ANA, mode: 'interface', tokens: { refresh_token: 'rt-old', apps: tokens(['dm', 'ring']), refreshed_at: Date.now() }, created_at: '2026-10-01T00:00:00Z' };
  fs.writeFileSync(path.join(data, 'sessions.json'), JSON.stringify({ ['a'.repeat(48)]: old, ['b'.repeat(48)]: { account: ANA, mode: 'device', tokens: { access_token: 'x', refresh_token: 'y', expires_at: Date.now() + 1e6 }, created_at: '2026-10-01T00:00:00Z' } }));
  Object.assign(process.env, { BEETLE_DATA: data, ACCOUNTS_URL: `http://127.0.0.1:${accounts.address().port}`, BEETLE_INTERFACE_ID: 'beetle-test', BEETLE_PUBLIC_URL: ORIGIN, BEETLE_OWNERS: 'c:owner', CALC_API_URL: `http://127.0.0.1:${calc.address().port}` });
  delete process.env.BEETLE_DEV;
  auth = await import('../server/auth.js');
  access = await import('../server/access.js');
});
after(() => {
  accounts.close();
  calc.close();
  accounts.closeAllConnections?.();
  calc.closeAllConnections?.();
  fs.rmSync(data, { recursive: true, force: true });
});

// What happens by itself a moment later: waited for, however busy the machine is.
async function until(yes, what) {
  const end = Date.now() + 10000;
  for (;;) {
    const got = yes();
    if (got) return got;
    if (Date.now() > end) assert.fail(`${what}: not within 10 seconds`);
    await new Promise((r) => { setTimeout(r, 10); });
  }
}
const fakeRes = () => { const headers = {}; return { headers, setHeader: (k, v) => { headers[k.toLowerCase()] = v; } }; };
const cookie = (sid) => ({ headers: { cookie: `beetle_sid=${sid}` } });
async function signIn(list, { from = null, back = '', account = ANA } = {}) {
  Object.assign(says, { apps: list, account, status: 200 });
  const state = new URL(auth.interfaceStart(ORIGIN, null, back)).searchParams.get('state');
  const res = fakeRes();
  const got = await auth.interfaceCallback({ state, code: 'c' }, res, true, from && cookie(from));
  return { ...got, sid: /beetle_sid=([a-f0-9]{48})/.exec(res.headers['set-cookie'])[1] };
}
const states = async (sid) => Object.fromEntries(Object.entries((await access.access(auth.sessionFor(sid))).apps).map(([k, v]) => [k, v.state]));

test('allowed and denied are told apart by what the sign-in asked for', async () => {
  const { sid } = await signIn(['dm', 'briefcase', 'write']);
  assert.deepEqual(await states(sid), { briefcase: 'allowed', write: 'allowed', calc: 'denied', present: 'denied', dm: 'allowed', ring: 'denied' });
  const answer = await access.access(auth.sessionFor(sid));
  assert.equal(answer.apps.calc.name, 'Silicon Calc');
  assert.match(answer.signin, /^\/auth\/start\?/);
});

test('a sign-in from before Beetle asked says so, and signing in again fixes it in place', async () => {
  const old = 'a'.repeat(48);
  assert.deepEqual(await states(old), { briefcase: 'not_asked', write: 'not_asked', calc: 'not_asked', present: 'denied', dm: 'allowed', ring: 'allowed' });
  const again = await signIn(['dm', 'ring', 'briefcase', 'write', 'calc'], { from: old, back: '/#/s/scout' });
  assert.equal(again.sid, old, 'the same sign-in goes on: what holds it (a phone, an open tab) keeps working');
  assert.equal(again.back, '/#/s/scout');
  assert.equal((await states(old)).calc, 'allowed');
  assert.equal((await states(old)).ring, 'allowed');
  await until(() => asked.some((r) => r.path === '/v1/interface-auth/revoke' && r.body.refresh_token === 'rt-old'), 'the old tokens are given back');
});

test('Present opens on its own website, whatever the sign-in was asked or holds', async () => {
  // Every installed phone app takes "denied" as "its links open the website", with nothing to sign in for.
  const { sid } = await signIn(all);
  assert.equal((await states(sid)).present, 'denied');
  assert.equal(access.granted(auth.sessionFor(sid), 'write'), 'allowed');
});

test('signing in again as someone else is a sign-in of its own', async () => {
  const first = await signIn(all);
  const other = await signIn(all, { from: first.sid, account: { ...ANA, uuid: '00000000-0000-4000-8000-0000000000b3', id: 'c:bo' } });
  assert.notEqual(other.sid, first.sid);
  assert.equal(auth.sessionFor(first.sid).account.id, 'c:ana');
});

test('only an address of Beetle’s own is come back to', async () => {
  for (const back of ['//evil.test/x', 'https://evil.test', '/\\evil.test', '/api/me', '/auth/callback', 'x', '/a\nb']) assert.equal((await signIn(all, { back })).back, null, back);
  assert.equal((await signIn(all, { back: '/open/#u=https%3A%2F%2Fx' })).back, '/open/#u=https%3A%2F%2Fx');
});

test('what was asked is kept through a refresh, and an app taken back later is a no', async () => {
  const { sid } = await signIn(all);
  says.apps = all.filter((a) => a !== 'briefcase');
  await auth.tokenFor(auth.sessionFor(sid), 'dm', { fresh: true });
  assert.equal((await states(sid)).briefcase, 'denied');
  assert.equal((await states(sid)).dm, 'allowed');
});

test('the phone apps’ sign-in carries it too', async () => {
  says.apps = ['dm'];
  const verifier = crypto.randomBytes(32).toString('base64url');
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  const state = new URL(auth.appStart(ORIGIN, { app: auth.APPS[0], challenge })).searchParams.get('state');
  const { back } = await auth.interfaceCallback({ state, code: 'c' }, fakeRes(), true);
  const { sid } = auth.appRedeem({ code: /code=(\w+)/.exec(back)[1], verifier });
  assert.equal((await states(sid)).write, 'denied');
});

test('an old device sign-in never carried app tokens: never asked', async () => {
  assert.equal(access.granted(auth.sessionFor('b'.repeat(48)), 'write'), 'not_asked');
});

test('an app that does not answer is unavailable until it does again', async () => {
  const { sid } = await signIn(all);
  access.answered('calc', false);
  assert.equal((await states(sid)).calc, 'allowed', 'it answers again: noticed at once');
  const port = calc.address().port;
  await new Promise((done) => { calc.close(done); calc.closeAllConnections?.(); });
  access.answered('calc', false);
  assert.equal((await states(sid)).calc, 'unavailable');
  await new Promise((done) => { calc.listen(port, '127.0.0.1', done); });
  assert.equal((await states(sid)).calc, 'allowed');
});

test('Accounts not answering is not taken for a no, nor for being signed out', async () => {
  const { sid } = await signIn(all);
  says.status = 503;
  try {
    const s = auth.sessionFor(sid);
    await assert.rejects(access.tokenOf(s, 'calc', true), (e) => e.status === 503);
    s.tokens.refreshed_at = Date.now() - 24 * 60000;            // due, and the token in hand still good
    assert.equal(await access.tokenOf(auth.sessionFor(sid), 'calc'), 'calc-token');
    s.tokens.refreshed_at = Date.now() - 40 * 60000;
    assert.equal((await states(sid)).calc, 'unavailable');
    assert.ok(auth.sessionFor(sid), 'still signed in');
  } finally { says.status = 200; }
});

test('a refusal says which of the three it is, in words for a person', async () => {
  const { sid } = await signIn(['dm']);
  const no = access.refusal(auth.sessionFor(sid), 'calc', 'suite_sign_in');
  assert.deepEqual([no.status, no.code, no.details.state], [403, 'suite_sign_in', 'denied']);
  const old = access.refusal(auth.sessionFor('b'.repeat(48)), 'calc', 'suite_sign_in');
  assert.equal(old.details.state, 'not_asked');
  assert.match(old.message, /^Sign in again/);
});

test('only Accounts saying a sign-in is no longer valid ends it', async () => {
  const { sid } = await signIn(all);
  const no = (code) => JSON.stringify({ error: { code, message: 'x' } });
  const away = [[404, no('not_found')], [404, no('interface_not_found')], [400, no('invalid_request')], [401, no('invalid_client')], [403, no('forbidden')], [410, 'gone'], [500, ''], [502, '<html>'], [503, no('unavailable')], [200, '<html>back soon</html>']];
  try {
    for (const raw of away) {
      says.raw = raw;
      await assert.rejects(auth.tokenFor(auth.sessionFor(sid), 'dm', { fresh: true }), { status: 503, code: 'accounts_unavailable' }, `${raw}`);
      assert.ok(auth.sessionFor(sid), `${raw}`);
    }
    says.raw = null;
    assert.equal(await auth.tokenFor(auth.sessionFor(sid), 'dm', { fresh: true }), 'dm-token', 'it goes on once Accounts is back');
    says.raw = [401, no('invalid_grant')];
    await assert.rejects(auth.tokenFor(auth.sessionFor(sid), 'dm', { fresh: true }), { status: 401, code: 'session_expired' });
    assert.equal(auth.sessionFor(sid), null);
  } finally { says.raw = null; }
});
