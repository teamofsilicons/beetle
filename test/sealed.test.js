// The words in a push, sealed for the one phone it goes to (server/sealed.js), and the pushes that carry them (server/phone.js).
// Run from the project folder: node --test test/sealed.test.js
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ME = { id: 'c:dev', uuid: '00000000-0000-4000-8000-000000000000', display_name: 'Dev Carbon' };
const SESSION = { sid: 'dev', mode: 'dev', account: ME, tokens: {} };
const PHONE = 'phone-0000-1111-2222';
const OLD = 'phone-0000-3333-4444';
const SECRET = crypto.randomBytes(32).toString('base64url');
const ANA = { id: 'c:ana', name: 'Ana', kind: 'carbon', pfp: null };
const KEY = 'c:c:ana::c:dev';
const T = Date.parse('2026-12-08T10:00:00Z');

let sealed; let phone; let push;
let data = '';
const pushed = [];
const k = { unread: new Map() };
const tick = () => new Promise((r) => { setTimeout(r, 20); });
const entry = (id, s, text, more = {}) => ({ id, role: 'other', text, at: new Date(T + s * 1000).toISOString(), from: ANA, steps: [], pinned: null, ...more });
const said = (en, more = {}) => phone.onFeed(ME.id, k, { type: 'message', cid: 'c:ana::c:dev', key: KEY, entry: en, ...more });
const opened = (m) => sealed.open(SECRET, ME.id, { key: m.data.key, at: m.data.at }, m.data.words);

before(async () => {
  data = fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-sealed-test-'));
  Object.assign(process.env, { BEETLE_DATA: data, BEETLE_DEV: '1', BEETLE_FAKE_OMNI: '1' });
  sealed = await import('../server/sealed.js');
  push = await import('../server/push.js');
  phone = await import('../server/phone.js');
  push.standInFor((m) => { pushed.push(m); return 'sent'; });
});
after(() => {
  for (const id of Object.keys(phone.read(ME.id).devices)) phone.unregister(SESSION, id);
  push.standInFor(null);
  fs.rmSync(data, { recursive: true, force: true });
});
beforeEach(() => {
  sealed.forgetAllForTests();
  for (const id of Object.keys(phone.read(ME.id).devices)) phone.unregister(SESSION, id);
  phone.register(SESSION, PHONE, { name: 'Pixel 9', push: 'token-aaaaaaaaaaaaaaaaaaaaaaaaaaaa', hushes: true, words_key: SECRET, can: { notify: true } });
  pushed.length = 0;
});

test('the phone can read what was said, and by whom; whoever carries the push can not', async () => {
  said(entry('dm-1', 0, 'Lunch? **now**'));
  await tick();
  const m = pushed.at(-1);
  assert.deepEqual(Object.keys(m.data).sort(), ['at', 'for', 'key', 'type', 'words']);
  assert.ok(!/Lunch|Ana\b/.test(JSON.stringify(m)));
  const got = opened(m);
  assert.deepEqual([got.entries[0].text, got.entries[0].from.name, got.entries[0].at, got.whole], ['Lunch? **now**', 'Ana', '2026-12-08T10:00:00.000Z', true]);
  assert.ok(Object.values(m.data).every((v) => typeof v === 'string'));
});

test('they open with that phone’s key only, and only in the push they were made for', async () => {
  said(entry('dm-1', 0, 'Lunch?'));
  await tick();
  const { key, at, words } = pushed.at(-1).data;
  assert.throws(() => sealed.open(crypto.randomBytes(32).toString('base64url'), ME.id, { key, at }, words));
  assert.throws(() => sealed.open(SECRET, 'c:ana', { key, at }, words));
  assert.throws(() => sealed.open(SECRET, ME.id, { key: 'c:other', at }, words));
  assert.throws(() => sealed.open(SECRET, ME.id, { key, at: String(Number(at) + 1) }, words));
});

test('a phone whose app gave no key is pushed as it always was', async () => {
  phone.register(SESSION, OLD, { name: 'Pixel 4', push: 'token-bbbbbbbbbbbbbbbbbbbbbbbbbbbb', can: { notify: true } });
  said(entry('dm-1', 0, 'Lunch?'));
  await tick();
  assert.deepEqual(pushed.find((m) => m.token.startsWith('token-b')).data, { type: 'message', key: KEY, at: String(T), for: ME.id });
  assert.ok(pushed.find((m) => m.token.startsWith('token-a')).data.words);
  // And one that takes an older app again gives up its key.
  phone.register(SESSION, PHONE, { name: 'Pixel 9', push: 'token-aaaaaaaaaaaaaaaaaaaaaaaaaaaa', hushes: true, can: { notify: true } });
  said(entry('dm-2', 1, 'Or later?'));
  await tick();
  assert.equal(pushed.at(-1).data.words, undefined);
  assert.equal(pushed.at(-2).data.words, undefined);
});

test('the key is never told again, and nonsense is no key', () => {
  assert.equal(phone.read(ME.id).devices[PHONE].words_key, SECRET);
  assert.ok(!JSON.stringify(phone.stateFor(ME.id, SESSION, PHONE)).includes(SECRET));
  for (const bad of ['short', 42, null, `${SECRET}x`, SECRET.replace(/.$/, '!')]) assert.equal(sealed.keyFrom(bad), null);
  assert.equal(sealed.seal(null, ME.id, { key: KEY, at: T }, { kind: 'carbon', title: 'Ana' }), null);
});

test('several in a row: a push tells of all from its moment on, as they are now', () => {
  for (let i = 0; i < 3; i++) sealed.keep(ME.id, KEY, entry(`dm-${i}`, i, `Number ${i}`));
  const read = (at) => sealed.open(SECRET, ME.id, { key: KEY, at }, sealed.seal(SECRET, ME.id, { key: KEY, at }, null));
  assert.deepEqual(read(T).entries.map((e) => e.text), ['Number 0', 'Number 1', 'Number 2']);
  assert.deepEqual(read(T + 1000).entries.map((e) => e.text), ['Number 1', 'Number 2']);
  // One that came before Beetle started is not at hand: the phone is told that this is not all.
  assert.deepEqual([read(T - 5000).entries.length, read(T - 5000).whole, read(T).whole], [3, false, true]);
  sealed.edited(ME.id, KEY, entry('dm-1', 1, 'Edited'));
  sealed.gone(ME.id, KEY, 'dm-2');
  assert.deepEqual(read(T).entries.map((e) => e.text), ['Number 0', 'Edited']);
  sealed.forget(ME.id, KEY);
  assert.equal(sealed.seal(SECRET, ME.id, { key: KEY, at: T }, null), null);
});

test('edited, taken back or read: what a later push says follows', async () => {
  said(entry('dm-1', 0, 'Frist')); said(entry('dm-1', 0, 'First'), { changed: true }); said(entry('dm-2', 1, 'Second'));
  phone.onFeed(ME.id, k, { type: 'message.gone', cid: 'c:ana::c:dev', key: KEY, id: 'dm-2' });
  const now = () => sealed.seal(SECRET, ME.id, { key: KEY, at: T }, null);
  assert.deepEqual(sealed.open(SECRET, ME.id, { key: KEY, at: T }, now()).entries.map((e) => e.text), ['First']);
  phone.onFeed(ME.id, k, { type: 'rail', item: { key: KEY, cid: 'c:ana::c:dev', unread: 0, last: { at: new Date(T + 1000).toISOString() } } });
  assert.equal(now(), null);
});

test('the chat’s own name and face go along: a group, and a silicon’s creature', () => {
  const group = { key: 'c:g:club', cid: 'g:club', kind: 'group', title: 'Club', id: 'g:club', pfp: 'https://x.test/club.png', unread: 1, last: { text: 'secret of the list' } };
  const of = (item) => sealed.open(SECRET, ME.id, { key: item.key, at: T }, sealed.seal(SECRET, ME.id, { key: item.key, at: T }, item));
  assert.deepEqual(of(group).chat, { key: 'c:g:club', kind: 'group', title: 'Club', id: 'g:club', uuid: null, seed: null, pfp: 'https://x.test/club.png' });
  assert.equal(of(group).whole, false);
  assert.deepEqual([of({ key: 's:scout', kind: 'silicon', title: 'Scout', id: 'si:scout', seed: 'abc' }).chat.seed], ['abc']);
});

test('a push never grows past what Google takes, however much was said', async () => {
  const long = '🪲 "quoted"\n'.repeat(400);
  for (let i = 0; i < 12; i++) said(entry(`dm-${i}`, i, `${i} ${long}`, { attachments: [{ kind: 'audio', name: 'n'.repeat(300), voice: true, transcript: long }] }));
  await tick();
  for (const m of pushed) assert.ok(Object.entries(m.data).reduce((n, [a, b]) => n + Buffer.byteLength(a + b), 0) < 4000);
  const got = opened(pushed.at(-1));
  assert.ok(got.entries.at(-1).text.startsWith('11 🪲'));
  assert.ok(got.entries.at(-1).text.endsWith('…'));
  assert.ok(got.entries.at(-1).text.isWellFormed());
});

test('a message that does not say when it came is not given a time it never had', async () => {
  said({ ...entry('dm-1', 0, 'Hi'), at: null });
  await tick();
  assert.equal(pushed.at(-1).data.at, undefined);
  assert.equal(opened(pushed.at(-1)).entries[0].text, 'Hi');
});
