// The chat's own lines: turns that only worked go together as one, a row of choices stays on one line, and
// tabs have one box. The first is read from the chat's frame, which runs alone (web/tab/tab.js); the Mac,
// iPhone, Windows and Android keep the same rule, with the same cases in their own tests.
//   node --test test/timeline.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { into } from '../web/one-line.js';

const src = fs.readFileSync(new URL('../web/tab/tab.js', import.meta.url), 'utf8');
const body = /\/\/ runs:begin\n([\s\S]*?)\/\/ runs:end/.exec(src)?.[1];
const { runsOf, workedWords } = new Function(`${body}; return { runsOf, workedWords };`)();

const step = { tool: 'Bash', summary: 'Ran tests' };
const worked = (id, more = {}) => ({ id, role: 'silicon', text: '', steps: [step], ms: 20000, ...more });
const said = (id, more = {}) => ({ id, role: 'silicon', text: 'Done.', ...more });
const runs = (...list) => runsOf(list).map((r) => r.map((e) => e.id).join('+'));

test('turns that only worked, one after the other, are one line', () => {
  assert.deepEqual(runs(worked('a'), worked('b'), worked('c')), ['a+b+c']);
  assert.deepEqual(runs(), []);
  assert.deepEqual(runs(worked('a')), ['a']);
});

test('a message from anybody, a file, a call and a new session keep them apart', () => {
  const user = { id: 'u', role: 'user', text: 'Hi' };
  assert.deepEqual(runs(worked('a'), worked('b'), user, worked('c'), worked('d')), ['a+b', 'u', 'c+d']);
  assert.deepEqual(runs(worked('a'), said('s'), worked('b')), ['a', 's', 'b']);
  assert.deepEqual(runs(worked('a'), worked('f', { attachments: [{ name: 'plan.pdf' }] }), worked('b')), ['a', 'f', 'b']);
  assert.deepEqual(runs(worked('a'), { id: 'k', role: 'call' }, worked('b')), ['a', 'k', 'b']);
  assert.deepEqual(runs(worked('a'), { id: 'n', role: 'divider' }, worked('b')), ['a', 'n', 'b']);
  // One that worked and then said something is a message with its work, not work.
  assert.deepEqual(runs(worked('a'), said('s', { steps: [step] }), said('t', { steps: [step] })), ['a', 's', 't']);
});

test('a turn that failed or was stopped is seen on its own', () => {
  assert.deepEqual(runs(worked('a'), worked('x', { error: 'No room left' }), worked('b'), worked('c')), ['a', 'x', 'b+c']);
  assert.deepEqual(runs(worked('a'), worked('x', { stopReason: 'cancelled' }), worked('b')), ['a', 'x', 'b']);
  assert.deepEqual(runs(worked('x', { error: 'One' }), worked('y', { error: 'Two' })), ['x', 'y']);
});

test('in a group only turns of the same silicon go together', () => {
  const [nova, sol] = [{ from: { id: 'si:nova' } }, { from: { id: 'si:sol' } }];
  assert.deepEqual(runs(worked('a', nova), worked('b', nova), worked('c', sol), worked('d', nova)), ['a+b', 'c', 'd']);
});

test('the line says the time and the steps of all of them', () => {
  const words = (...ms) => workedWords(ms.map((x, i) => worked(String(i), { ms: x })));
  assert.equal(workedWords([worked('a', { ms: 16000, steps: [step, step] })]), 'Worked 16s · 2 steps');
  assert.equal(workedWords([worked('a', { ms: 400 })]), 'Worked 1s · 1 step');
  assert.equal(words(200000, 160000), 'Worked 6 min · 2 steps');
  assert.equal(words(59400), 'Worked 59s · 1 step');
  assert.equal(words(59600), 'Worked 1 min · 1 step');
  assert.equal(words(90000), 'Worked 2 min · 1 step');
  assert.equal(words(3599000), 'Worked 1 h · 1 step');
  assert.equal(words(3600000, 300000), 'Worked 1 h 5 min · 2 steps');
  assert.equal(words(undefined, undefined), 'Worked · 2 steps', 'an older turn that kept no time');
  assert.equal(words(undefined, 30000), 'Worked 30s · 2 steps');
});

test('a choice is brought into view with a little of the next one, and the row moves no further than it must', () => {
  const row = { from: 0, room: 200, all: 500 };
  assert.equal(into(row, 40, 60, 30), 0, 'in view already');
  assert.equal(into(row, 180, 60, 30), 70, 'cut off at the end: it and the start of the next');
  assert.equal(into(row, 440, 60, 30), 300, 'the last one: to the end and no further');
  assert.equal(into({ ...row, from: 300 }, 200, 60, 30), 170, 'before what is seen');
  assert.equal(into({ ...row, from: 300 }, 0, 60, 30), 0, 'the first one: to the start');
  assert.equal(into({ ...row, from: 100 }, 80, 400, 30), 50, 'wider than the row: its start');
  assert.equal(into({ from: 40, room: 500, all: 300 }, 40, 60, 30), 0, 'a row that fits never moves');
});

test('tabs and a few choices have one box: what is around all of them has no line and no ground', () => {
  const sx = fs.readFileSync(new URL('../web/tab/sx.js', import.meta.url), 'utf8');
  const one = /const ONE_BOX = `([^`]+)`/.exec(sx)?.[1] || '';
  assert.match(one, /\.root, \.listShell \{ border: 0; background: none; \}/);
  assert.match(one, /\.selection \{ border: 0;/);
  for (const name of ['sx-segmented', 'sx-tabs']) assert.match(sx.slice(sx.indexOf(`'${name}': class`)).slice(0, 400), /static own = `[^`]*\$\{ONE_BOX\}/, name);
});
