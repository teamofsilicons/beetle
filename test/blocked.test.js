// Whether a silicon can think right now (server/blocked.js): blocked when every account that could
// run its model is signed out or at its limit, fine when one can, cleared when one comes back, and
// what a custodian and a guest are each told.
// Run from the project folder: node --test test/
//
// The accounts are the stand-in's pretend ones (BEETLE_FAKE_OMNI): no omni is asked.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ME = { id: 'c:dev', uuid: '00000000-0000-4000-8000-000000000000', display_name: 'Dev Carbon' };
const BO = { id: 'c:bo', uuid: '11111111-0000-4000-8000-000000000000', display_name: 'Bo' };
const SPEC = { handle: 'scout', id: 'si:scout', owner: ME.id, guests: [BO.id] };
const NOW = Date.UTC(2026, 11, 12, 12, 0, 0);
const at = (mins) => new Date(NOW + mins * 60000).toISOString();
const meter = (used, mins) => ({ id: 'w', used, resetAt: at(mins) });
const account = (id, provider, connected, meters = [meter(0.2, 120)]) => ({ id, provider, connected, meters });

let blocked;
let home;
let data = '';

before(async () => {
  data = fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-blocked-test-'));
  Object.assign(process.env, { BEETLE_DATA: data, BEETLE_DEV: '1', BEETLE_FAKE_OMNI: '1' });
  blocked = await import('../server/blocked.js');
  home = await import('../server/home.js');
});
after(() => {
  fs.rmSync(data, { recursive: true, force: true });
  setTimeout(() => process.exit(0), 50).unref();
});

// ---------- the judgement ----------

test('every account signed out: blocked, naming the providers once each', () => {
  const found = blocked.judge([account('a', 'Claude', false), account('b', 'Claude', false), account('c', 'Codex', false)], { now: NOW });
  assert.deepEqual(found, { reason: 'signed_out', providers: ['Claude', 'Codex'], more: false });
});

test('one of two signed in: nothing is said', () => {
  assert.equal(blocked.judge([account('a', 'Claude', false), account('b', 'Codex', true)], { now: NOW }), null);
  assert.equal(blocked.judge([account('a', 'Claude', true)], { now: NOW }), null);
});

test('no account to judge by (the Home did not answer): nothing is said', () => {
  assert.equal(blocked.judge([], { now: NOW }), null);
});

test('every account at its limit: blocked, back when the first of them is', () => {
  const found = blocked.judge([
    account('a', 'Claude', true, [meter(1, 40), meter(0.5, 600)]),
    account('b', 'Codex', true, [meter(1, 90)]),
  ], { now: NOW });
  assert.deepEqual(found, { reason: 'limit', providers: ['Claude', 'Codex'], more: false, resets: at(40) });
});

test('an account with two windows used up is back when both are', () => {
  const found = blocked.judge([account('a', 'Claude', true, [meter(1, 40), meter(1, 300)])], { now: NOW });
  assert.equal(found.resets, at(300));
});

test('one account under its limit: nothing is said', () => {
  assert.equal(blocked.judge([account('a', 'Claude', true, [meter(1, 40)]), account('b', 'Codex', true, [meter(0.97, 90)])], { now: NOW }), null);
});

test('a limit whose reset time has passed is over, whatever the last reading says', () => {
  const accounts = [account('a', 'Claude', true, [meter(1, 40)])];
  assert.equal(blocked.judge(accounts, { now: NOW }).reason, 'limit');
  assert.equal(blocked.judge(accounts, { now: NOW + 41 * 60000 }), null);
});

test('one signed out and one at its limit: signed out is the one said, since it can be fixed', () => {
  const found = blocked.judge([account('a', 'Claude', true, [meter(1, 40)]), account('b', 'Codex', false)], { now: NOW });
  assert.deepEqual(found, { reason: 'signed_out', providers: ['Codex'], more: false });
});

test('omni saying the account can run this model outweighs a window used up for another', () => {
  assert.equal(blocked.judge([{ ...account('a', 'Claude', true, [meter(1, 40)]), healthy: true }], { now: NOW }), null);
  assert.equal(blocked.judge([{ ...account('a', 'Claude', true, [meter(1, 40)]), healthy: false }], { now: NOW }).reason, 'limit');
});

test('a turn that just failed says it before the accounts do, for a while', () => {
  const failed = { reason: 'signed_out', until: NOW + 60000 };
  assert.equal(blocked.judge([{ ...account('a', 'Claude', true), failed }], { now: NOW }).reason, 'signed_out');
  assert.equal(blocked.judge([{ ...account('a', 'Claude', true), failed }], { now: NOW + 61000 }), null);
  const limit = blocked.judge([{ ...account('a', 'Claude', true), failed: { reason: 'limit', until: NOW + 60000 } }], { now: NOW });
  assert.deepEqual(limit, { reason: 'limit', providers: ['Claude'], more: false, resets: at(1) });
});

test('a failed turn’s error is read only when it means one thing', () => {
  for (const line of ['API Error: 401 {"type":"error","error":{"type":"authentication_error","message":"OAuth token has expired."}}', 'Invalid API key · Please run /login',
    'session is no longer signed in', 'Your refresh token was already used. Please log out and sign in again.', '401 Unauthorized']) assert.equal(blocked.classify(line), 'signed_out', line);
  for (const line of ['rate limited (claude-code-cli)', 'You’ve hit your usage limit. Try again in 3 hours.', 'Claude usage limit reached. Your limit will reset at 3pm.', 'API Error: 429 {"type":"error","error":{"type":"rate_limit_error"}}',
    'You exceeded your current quota']) assert.equal(blocked.classify(line), 'limit', line);
  for (const line of ['', 'API Error: Can’t reach the API server — check your internet or DNS (ENOTFOUND)', 'could not start a provider (provider failed): claude-code-cli is not available', 'beta exited with 1',
    'Could not start: session not found: fake-1', 'The run stopped: max_tokens', 'the login page did not load', 'context limit', 'The file has 4010 lines']) assert.equal(blocked.classify(line), null, line);
});

test('the custodian can fix it; a guest is told whom to ask', () => {
  const out = { reason: 'signed_out', providers: ['Claude'], more: false };
  assert.deepEqual(blocked.shownTo(out, SPEC, ME), { reason: 'signed_out', providers: ['Claude'], canFix: true });
  assert.deepEqual(blocked.shownTo(out, SPEC, BO), { reason: 'signed_out', providers: ['Claude'], canFix: false, custodian: 'dev' });
  assert.equal(blocked.shownTo(null, SPEC, ME), null);
});

test('at a limit the custodian has something to do only when another provider can be connected', () => {
  const limit = { reason: 'limit', providers: ['Claude'], resets: at(40), more: false };
  assert.deepEqual(blocked.shownTo(limit, SPEC, ME), { reason: 'limit', providers: ['Claude'], resets: at(40), canFix: false });
  assert.equal(blocked.shownTo({ ...limit, more: true }, SPEC, ME).canFix, true);
  assert.equal(blocked.shownTo({ ...limit, more: true }, SPEC, BO).canFix, false);
});

// ---------- with a Home's accounts (the stand-in's) ----------

const signIn = async (plugin, id) => {
  const { step } = await home.connect(ME.id, plugin, id ? { account: id } : {});
  await home.next(ME.id, { account: step.account, action: 'submit', code: 'x' });
  blocked.changed(ME.id);
  return step.account;
};
const pretend = (id, what) => { home.pretend(ME.id, id, what); blocked.changed(ME.id); };

test('a Home’s accounts: signed out blocks, a second one signed in doesn’t, signing in again clears', async () => {
  const claude = await signIn('claude-code');
  assert.equal(await blocked.of(SPEC), null);

  pretend(claude, { connected: false });
  const found = await blocked.of(SPEC);
  assert.equal(found.reason, 'signed_out');
  assert.deepEqual(found.providers, ['Claude']);
  assert.equal(blocked.last(SPEC, { account: ME }).canFix, true);
  const guest = blocked.last(SPEC, { account: BO });
  assert.equal(guest.canFix, false);
  assert.equal(guest.custodian, 'Dev Carbon', 'named as they signed in, once they were seen');

  const codex = await signIn('codex');
  assert.equal(await blocked.of(SPEC), null, 'another provider is signed in');
  assert.equal(blocked.last(SPEC, { account: ME }), null);

  pretend(codex, { connected: false });
  assert.equal((await blocked.of(SPEC)).reason, 'signed_out');
  await signIn('claude-code', claude);
  assert.equal(await blocked.of(SPEC), null, 'signed in again');
  pretend(codex, { connected: true });
});

test('a Home’s accounts: all at their limit blocks with the time, one lifted clears, signed out goes first', async () => {
  const v = await home.view(ME.id);
  const [claude, codex] = v.connected.map((a) => a.id);
  pretend(claude, { limit: 600 });
  assert.equal(await blocked.of(SPEC), null, 'the other account is under its limit');
  pretend(codex, { limit: 1200 });
  const found = await blocked.of(SPEC);
  assert.equal(found.reason, 'limit');
  assert.deepEqual(found.providers.sort(), ['Claude', 'ChatGPT'].sort());
  assert.ok(Math.abs(Date.parse(found.resets) - (Date.now() + 600000)) < 5000, 'back when the first of them is');
  assert.equal(found.more, true, 'a provider with nothing signed in could be connected');

  pretend(codex, { connected: false });
  const mixed = await blocked.of(SPEC);
  assert.equal(mixed.reason, 'signed_out');
  assert.deepEqual(mixed.providers, ['ChatGPT']);
  assert.equal(mixed.resets, undefined);
  pretend(codex, { connected: true });

  pretend(claude, { limit: 0 });
  assert.equal(await blocked.of(SPEC), null);
  pretend(codex, { limit: 0 });
});

test('a turn failing with the provider’s sign-in error blocks before the accounts say it; one that works clears it', async () => {
  const v = await home.view(ME.id);
  const ids = v.connected.map((a) => a.id);
  assert.equal(await blocked.of(SPEC), null);
  for (const id of ids) blocked.turnEnded(SPEC, { model: `${id}/some-model`, text: '', error: 'API Error: 401 {"type":"error","error":{"type":"authentication_error"}}' });
  assert.equal((await blocked.of(SPEC)).reason, 'signed_out');
  blocked.turnEnded(SPEC, { model: `${ids[0]}/some-model`, text: 'Hello.' });
  assert.equal(await blocked.of(SPEC), null);
  blocked.turnEnded(SPEC, { model: `${ids[0]}/some-model`, text: '', error: 'API Error: 401 authentication_error' });
  assert.equal((await blocked.of(SPEC)).reason, 'signed_out');
  blocked.changed(ME.id);                                   // the Home's accounts changed: what a failure said is forgotten
  assert.equal(await blocked.of(SPEC), null);
  blocked.turnEnded(SPEC, { model: `${ids[0]}/some-model`, text: '', error: 'beta exited with 1' });
  assert.equal(await blocked.of(SPEC), null, 'any other failure blocks nothing');
  // A turn that doesn't say which account it ran on says nothing while two could have run it…
  blocked.turnEnded(SPEC, { model: 'sonnet', text: '', error: '401 Unauthorized' });
  assert.equal(await blocked.of(SPEC), null);
  // …and is the one account's when it is the only one. The silicon's work for itself never counts so.
  pretend(ids[1], { connected: false });
  blocked.turnEnded(SPEC, { text: '', error: 'rate limited (claude-code-cli)' }, { chat: false });
  assert.equal(await blocked.of(SPEC), null);
  blocked.turnEnded(SPEC, { text: '', error: 'rate limited (claude-code-cli)' });
  const found = await blocked.of(SPEC);
  assert.equal(found.reason, 'signed_out', 'the signed-out account is the one to act on');
  assert.deepEqual(found.providers, ['ChatGPT']);
  blocked.turnEnded(SPEC, { text: 'Hello.' });
  assert.equal(await blocked.of(SPEC), null);
  pretend(ids[1], { connected: true });
});

test('a chat on screen hears it once at the start, when it is blocked, and when it clears, with no reload', async () => {
  const v = await home.view(ME.id);
  const ids = v.connected.map((a) => a.id);
  const heard = [];
  const guestHeard = [];
  const until = async (list, n) => { for (let i = 0; i < 100 && list.length < n; i += 1) await new Promise((r) => { setTimeout(r, 30); }); assert.ok(list.length >= n, `heard ${list.length} of ${n}`); };
  const off = blocked.watch(SPEC, { account: ME }, (e) => heard.push(e));
  const offGuest = blocked.watch(SPEC, { account: BO }, (e) => guestHeard.push(e));
  await until(heard, 1);
  assert.deepEqual(heard[0], { type: 'blocked', blocked: null });

  for (const id of ids) pretend(id, { connected: false });
  await until(heard, 2);
  assert.deepEqual(heard[1], { type: 'blocked', blocked: { reason: 'signed_out', providers: ['Claude', 'ChatGPT'], canFix: true } });
  await until(guestHeard, 2);
  assert.deepEqual(guestHeard[1], { type: 'blocked', blocked: { reason: 'signed_out', providers: ['Claude', 'ChatGPT'], canFix: false, custodian: 'Dev Carbon' } });

  await signIn('codex', ids[1]);
  await until(heard, 3);
  assert.deepEqual(heard[2], { type: 'blocked', blocked: null });
  off();
  offGuest();
  pretend(ids[1], { connected: false });
  await new Promise((r) => { setTimeout(r, 600); });
  assert.equal(heard.length, 3, 'a chat that closed hears nothing more');
});
