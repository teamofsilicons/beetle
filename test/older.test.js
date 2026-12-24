// Older messages of a silicon's chat on Beetle's own channel (no Silicon DM): chats.localHistory
// answers the newest page and an `older` cursor, and each page before it when asked with that cursor.
// Run from the project folder: node --test test/
//
// Nothing written to data/: the chat is kept in a folder of its own.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PAGE = 200;
const CARBON = 'c:dev';
let data;
let chats;
// A chat of `n` messages, written the way the supervisor keeps one: a line each, oldest first.
function write(handle, n) {
  const dir = path.join(data, 'chats', handle);
  fs.mkdirSync(dir, { recursive: true });
  const lines = [];
  for (let i = 0; i < n; i += 1) {
    lines.push(JSON.stringify({ id: `m${String(i).padStart(4, '0')}`, role: i % 2 ? 'silicon' : 'user', text: `message ${i}`, at: new Date(Date.UTC(2026, 10, 1, 0, i)).toISOString() }));
  }
  fs.writeFileSync(path.join(dir, 'c_dev.jsonl'), `${lines.join('\n')}\n`);
}
const ids = (page) => page.entries.map((e) => e.id);

before(async () => {
  data = fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-older-test-'));
  Object.assign(process.env, { BEETLE_DATA: data, BEETLE_DEV: '1', BEETLE_FAKE_OMNI: '1' });
  chats = await import('../server/chats.js');
});
after(() => fs.rmSync(data, { recursive: true, force: true }));

test('a chat shorter than a page is all there, with nothing older', () => {
  write('short', 12);
  const first = chats.localHistory('short', CARBON);
  assert.equal(first.entries.length, 12);
  assert.equal(first.older, null);
  assert.equal(first.entries[0].id, 'm0000');
  assert.ok('live' in first && Array.isArray(first.background), 'the newest page still says what the silicon is doing');
});

test('a chat of exactly one page has nothing older', () => {
  write('exact', PAGE);
  const first = chats.localHistory('exact', CARBON);
  assert.equal(first.entries.length, PAGE);
  assert.equal(first.older, null);
});

test('pages walk back to the first message: oldest first in each, none twice, none missed', () => {
  write('long', 451);
  const first = chats.localHistory('long', CARBON);
  assert.equal(first.entries.length, PAGE);
  assert.equal(first.entries.at(-1).id, 'm0450');
  assert.equal(first.entries[0].id, 'm0251');
  assert.equal(first.older, 'm0251', 'the cursor is the oldest entry shown');

  const second = chats.localHistory('long', CARBON, first.older);
  assert.deepEqual(Object.keys(second).sort(), ['entries', 'older'], 'an older page is only its entries and the next cursor');
  assert.equal(second.entries.length, PAGE);
  assert.equal(second.entries[0].id, 'm0051');
  assert.equal(second.entries.at(-1).id, 'm0250');
  assert.equal(second.older, 'm0051');

  const third = chats.localHistory('long', CARBON, second.older);
  assert.equal(third.entries.length, 51);
  assert.equal(third.entries[0].id, 'm0000');
  assert.equal(third.entries.at(-1).id, 'm0050');
  assert.equal(third.older, null, 'the chat begins here');

  const all = [...ids(third), ...ids(second), ...ids(first)];
  assert.equal(new Set(all).size, 451);
  assert.deepEqual(all, [...all].sort(), 'put together, the pages are the chat in order');
});

test('an older page keeps the receipts of the carbon’s messages: answered ones are read', () => {
  const page = chats.localHistory('long', CARBON, 'm0251');
  const mine = page.entries.filter((e) => e.role === 'user');
  assert.ok(mine.length > 0);
  // Its last message (m0250) is the carbon's, and was answered on the page after it (m0251).
  assert.equal(page.entries.at(-1).role, 'user');
  assert.ok(mine.every((e) => e.status === 'read' && e.read_at));
  // The newest message of the chat, not answered yet, is only sent.
  fs.appendFileSync(path.join(data, 'chats', 'long', 'c_dev.jsonl'), `${JSON.stringify({ id: 'asked', role: 'user', text: 'and now?', at: new Date().toISOString() })}\n`);
  assert.equal(chats.localHistory('long', CARBON).entries.at(-1).status, 'sent');
});

test('a message that came after the first page was read does not shift the page before', () => {
  write('grows', 300);
  const first = chats.localHistory('grows', CARBON);
  fs.appendFileSync(path.join(data, 'chats', 'grows', 'c_dev.jsonl'), `${JSON.stringify({ id: 'late', role: 'user', text: 'one more', at: new Date().toISOString() })}\n`);
  const second = chats.localHistory('grows', CARBON, first.older);
  assert.equal(second.entries.at(-1).id, 'm0099', 'it ends right before the cursor, wherever the chat ends now');
  assert.equal(second.entries.length, 100);
  assert.equal(second.older, null);
});

test('a cursor that is not in the chat is not found', () => {
  assert.throws(() => chats.localHistory('long', CARBON, 'nope'), (e) => e.status === 404 && e.code === 'not_found');
});
