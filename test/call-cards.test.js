// The cards of a chat's calls between its messages (web/tab/calls.js): where each goes, and that the messages never
// wait for them. It runs in the chat's frame, so here in a page that has just enough of one.
// Run from the project folder: node --test test/call-cards.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const code = fs.readFileSync(new URL('../web/tab/calls.js', import.meta.url), 'utf8');
const t = (m) => new Date(Date.UTC(2027, 0, 1, 10, m)).toISOString();
const msg = (id, m) => ({ id, role: 'other', at: t(m) });
const call = (ringid, m, more = {}) => ({ ringid, at: t(m), text: 'Missed call from Ana', note: '', how: 'missed', back: 'Call back', ...more });
const settle = () => new Promise((r) => { setTimeout(r, 5); });

function chat(answer, { join = true } = {}) {
  const asked = [];
  let drawn = 0;
  const el = (tag, attrs, ...kids) => ({ tag, attrs, kids: kids.flat(Infinity).filter((k) => k != null && k !== false) });
  const context = { window: {}, Map, Date, JSON, Math, Infinity, setTimeout: (fn) => { context.later = fn; return 1; }, clearTimeout: () => {} };
  vm.runInNewContext(code, context);
  const calls = context.window.beetleCalls({ el, ic: (name) => ({ tag: 'i', attrs: { name }, kids: [] }), changed: () => { drawn += 1; }, join, ask: async (...a) => { asked.push(a); return answer(...a); } });
  return { calls, asked, context, drawn: () => drawn, order: (entries, older) => Array.from(calls.among(entries, older), (e) => e.id) };
}
const textOf = (n) => (typeof n === 'string' ? n : n.kids.map(textOf).join(' ')).trim();

test('the messages are there at once, and the calls between them once they came', async () => {
  const c = chat(async () => [call('a', 5), call('b', 12), call('c', 30)]);
  const entries = [msg('1', 0), msg('2', 10), msg('3', 20)];
  assert.deepEqual(c.order(entries, null), ['1', '2', '3']);
  assert.deepEqual(c.asked, [['calls', '', '']], 'the whole chat is here: all of its calls');
  await settle();
  assert.equal(c.drawn(), 1);
  assert.deepEqual(c.order(entries, null), ['1', 'call:a', '2', 'call:b', '3', 'call:c']);
  assert.equal(c.asked.length, 1, 'asked once');
});

test('an earlier page of messages brings its own calls, and only those', async () => {
  const c = chat(async (_, since) => (since === t(10) ? [call('b', 12)] : [call('a', 5)]));
  c.order([msg('2', 10), msg('3', 20)], 'cursor');
  await settle();
  assert.deepEqual(c.order([msg('2', 10), msg('3', 20)], 'cursor'), ['2', 'call:b', '3']);
  const all = [msg('1', 0), msg('2', 10), msg('3', 20)];
  c.order(all, 'cursor-2');
  await settle();
  assert.deepEqual(c.asked.map((a) => a.slice(1)), [[t(10), ''], [t(0), t(10)]]);
  assert.deepEqual(c.order(all, 'cursor-2'), ['1', 'call:a', '2', 'call:b', '3']);
});

test('a call from before what is shown waits for its page', () => {
  const c = chat(async () => []);
  c.calls.told({ type: 'call.log', call: call('old', 1) });
  c.calls.told({ type: 'call.log', call: call('new', 15) });
  assert.deepEqual(c.order([msg('2', 10), msg('3', 20)], 'cursor'), ['2', 'call:new', '3']);
});

test('a Ring that is away is asked again', async () => {
  let up = false;
  const c = chat(async () => { if (!up) throw new Error('away'); return [call('a', 5)]; });
  c.order([msg('1', 0)], null);
  await settle();
  c.order([msg('1', 0)], null);
  assert.equal(c.asked.length, 1, 'not at every draw');
  up = true;
  c.context.later();
  c.order([msg('1', 0)], null);
  await settle();
  assert.deepEqual(c.order([msg('1', 0)], null), ['1', 'call:a']);
});

test('a card says what the call was, and offers to call back, or to join one that goes on', () => {
  const c = chat(async () => []);
  const card = (x, on = c) => { const n = on.calls.node({ call: x }); return [n.attrs.class, textOf(n)]; };
  assert.deepEqual(card(call('a', 1, { note: 'Voicemail' })), ['bt-call missed', 'Missed call from Ana Voicemail Call back']);
  assert.deepEqual(card(call('b', 1, { how: 'answered', text: 'Ana called you', note: '4 min' })), ['bt-call answered', 'Ana called you 4 min']);
  const on = call('c', 1, { how: 'going', join: true, text: 'Ana called the group', note: 'Ana is on it', back: undefined });
  assert.equal(card(on)[1], 'Ana called the group Ana is on it Join');
  assert.equal(card(on, chat(async () => [], { join: false }))[1], 'Ana called the group Ana is on it', 'a Ring that can’t');
  assert.equal(c.calls.node({ call: call('a', 1, { note: 'Voicemail' }) }), c.calls.node({ call: call('a', 1, { note: 'Voicemail' }) }), 'the card stays as long as it says the same');
});
