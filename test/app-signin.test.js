// The Android app's sign-in: the same Interface sign-in as the web, handed back to the app under a
// one-time code that only the app that started it can redeem (PKCE), and never as a cookie.
// Run from the project folder: node --test test/
//
// No network: Silicon Accounts is a stand-in on this machine.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const ANA = { uuid: '00000000-0000-4000-8000-0000000000a2', id: 'c:ana', kind: 'carbon', display_name: 'Ana' };
const APP = 'com.teamofsilicons.beetle';
const ORIGIN = 'https://beetle.test';
const BACKEND = 'https://backend.beetle.test';
const asked = [];
const accounts = http.createServer(async (req, res) => {
  let raw = '';
  for await (const chunk of req) raw += chunk;
  if (req.url === '/v1/device/authorize') return res.end(JSON.stringify({ device_code: 'manage', user_code: 'TEST' }));
  if (req.url === '/v1/oauth/token') {
    assert.equal(new URLSearchParams(raw).get('device_code'), 'manage');
    return res.end(JSON.stringify({ access_token: 'manage-token' }));
  }
  const body = raw ? JSON.parse(raw) : {};
  asked.push({ path: req.url, body });
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ account: ANA, refresh_token: `rt-${body.code}`, apps: { ring: { access_token: 'ring-token' }, dm: { access_token: 'dm-token' } } }));
});

let auth;
let data = '';
before(async () => {
  await new Promise((done) => { accounts.listen(0, '127.0.0.1', done); });
  data = fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-app-signin-test-'));
  Object.assign(process.env, { BEETLE_DATA: data, SILICON_ACCOUNTS_BACKEND_URL: `http://127.0.0.1:${accounts.address().port}`, BEETLE_INTERFACE_ID: 'beetle-test', SILICON_BEETLE_URL: ORIGIN, SILICON_BEETLE_BACKEND_URL: BACKEND, SILICON_ACCOUNTS_URL: 'https://accounts.test', BEETLE_OWNERS: 'c:owner' });
  delete process.env.BEETLE_DEV;
  auth = await import('../server/auth.js');
});
after(() => {
  accounts.close();
  fs.rmSync(data, { recursive: true, force: true });
});

const pair = () => {
  const verifier = crypto.randomBytes(32).toString('base64url');
  return { verifier, challenge: crypto.createHash('sha256').update(verifier).digest('base64url') };
};
const fakeRes = () => { const headers = {}; return { headers, setHeader: (k, v) => { headers[k.toLowerCase()] = v; } }; };

// Signs in as the app does, up to the one-time code: start, Accounts approves, Beetle's callback.
async function codeFor(challenge) {
  const to = new URL(await auth.appStart({ app: APP, challenge }));
  assert.equal(to.pathname, '/interface-authorize');
  assert.equal(to.searchParams.get('redirect_uri'), `${BACKEND}/auth/callback`);     // the Interface's one address, as for the web
  const state = to.searchParams.get('state');
  assert.equal(auth.appFlow(state), APP);
  const res = fakeRes();
  const { back } = await auth.interfaceCallback({ state, code: `code-${state}` }, res, true);
  assert.equal(res.headers['set-cookie'], undefined, 'the browser tab gets no sign-in of its own');
  const m = /^com\.teamofsilicons\.beetle:\/\/signed-in\?code=([a-f0-9]{48})$/.exec(back);
  assert.ok(m, back);
  return m[1];
}

test('only Beetle’s own apps, with a proper challenge, can start', async () => {
  const { challenge } = pair();
  await assert.rejects(auth.appStart({ app: 'com.evil.app', challenge }), (e) => e.code === 'unknown_app');
  await assert.rejects(auth.appStart({ app: APP, challenge: 'short' }), (e) => e.code === 'invalid_input');
  assert.equal(auth.appFlow('no-such-state'), null);
});

test('the app trades its code and secret for a sign-in of its own', async () => {
  const { verifier, challenge } = pair();
  const code = await codeFor(challenge);
  const got = auth.appRedeem({ code, verifier });
  assert.match(got.sid, /^[a-f0-9]{48}$/);
  assert.equal(got.account.id, 'c:ana');
  const s = auth.sessionFor(got.sid);
  assert.equal(s.account.id, 'c:ana');
  assert.equal(s.mode, 'interface');
  assert.equal(s.client, 'android');
  assert.ok(auth.hasApp(s, 'ring') && auth.hasApp(s, 'dm'), 'calls and DM work from the app as from the web');
  // The same cookie the web uses works for it.
  assert.equal(auth.sessionOf({ headers: { cookie: `beetle_sid=${got.sid}` } }).account.id, 'c:ana');
  // A code is good once.
  assert.throws(() => auth.appRedeem({ code, verifier }), (e) => e.status === 410);
});

test('a code without the secret it was started with is refused, and burned', async () => {
  const { verifier, challenge } = pair();
  const code = await codeFor(challenge);
  assert.throws(() => auth.appRedeem({ code, verifier: pair().verifier }), (e) => e.status === 403 && e.code === 'wrong_app');
  assert.throws(() => auth.appRedeem({ code, verifier }), (e) => e.status === 410);
  assert.throws(() => auth.appRedeem({ code: 'nope', verifier }), (e) => e.status === 410);
});

test('a refused sign-in goes back to the app as an error it can show', async () => {
  const { challenge } = pair();
  const state = new URL(await auth.appStart({ app: APP, challenge })).searchParams.get('state');
  const app = auth.appFlow(state);
  let err;
  try { await auth.interfaceCallback({ state, error: 'access_denied' }, fakeRes(), true); } catch (e) { err = e; }
  assert.ok(err);
  const back = new URL(auth.appError(app, err));
  assert.equal(back.protocol, `${APP}:`);
  assert.equal(back.host, 'signed-in');
  assert.equal(back.searchParams.get('error'), 'access_denied');
  assert.match(back.searchParams.get('message'), /not approved/);
});

test('the web sign-in is as it was: a cookie, and back to Beetle', async () => {
  const state = new URL(await auth.interfaceStart()).searchParams.get('state');
  assert.equal(auth.appFlow(state), null);
  const res = fakeRes();
  const { back } = await auth.interfaceCallback({ state, code: 'web-code' }, res, true);
  assert.equal(back, null);
  assert.match(res.headers['set-cookie'], /^beetle_sid=[a-f0-9]{48}; Path=\/; HttpOnly; SameSite=Lax; Max-Age=\d+; Secure$/);
});

test('a management approval applies only to the signed-in session that requested it', async () => {
  const state = new URL(await auth.interfaceStart()).searchParams.get('state');
  const res = fakeRes();
  await auth.interfaceCallback({ state, code: 'web-approval' }, res, true);
  const session = auth.sessionOf({ headers: { cookie: res.headers['set-cookie'] } });
  const { handle } = await auth.manageStart(session);
  await assert.rejects(auth.managePoll({ ...session, sid: 'another' }, handle), { status: 410 });
  assert.equal(auth.canManage(session), false);
  assert.deepEqual(await auth.managePoll(session, handle), { status: 'done' });
  assert.equal(await auth.tokenFor(session), 'manage-token');
  await assert.rejects(auth.managePoll(session, handle), { status: 410 });
});
