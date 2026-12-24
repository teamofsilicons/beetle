// What a silicon wrote, as the list of chats, a quote and Copy show it: never changed, only without
// the Markdown the chat draws it with. The chat frame has its own copy of the function (it runs
// alone in a sandboxed frame): both are checked here, and must answer alike.
// Run from the project folder: node --test test/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { unmark as onServer } from '../server/util.js';

const src = fs.readFileSync(new URL('../web/tab/tab.js', import.meta.url), 'utf8');
const body = /\/\/ unmark:begin\n([\s\S]*?)\/\/ unmark:end/.exec(src)?.[1];
const inFrame = new Function(`${body}; return unmark;`)();

const both = (text, opts) => {
  const a = onServer(text, opts);
  assert.equal(inFrame(text, opts), a, `the frame and the server differ on ${JSON.stringify(text)}`);
  return a;
};

test('the frame carries the same function', () => { assert.ok(body && body.includes('function unmark')); });

test('a list keeps the marks it was written with', () => {
  assert.equal(both('8) Optional: 1 tsp vanilla'), '8) Optional: 1 tsp vanilla');
  assert.equal(both('3. three\n4. four\n10. ten'), '3. three\n4. four\n10. ten');
  assert.equal(both('1. a\n1. b\n1. c'), '1. a\n1. b\n1. c');
  assert.equal(both('- one\n* two\n+ three\n  - inside'), '• one\n• two\n• three\n  • inside');
  assert.equal(both('2024. A year'), '2024. A year');
});

test('what is no mark is left alone', () => {
  assert.equal(both('2 * 3 * 4 = 24'), '2 * 3 * 4 = 24');
  assert.equal(both('a ** b ** c'), 'a ** b ** c');
  assert.equal(both('snake_case_name and __init__'), 'snake_case_name and __init__');
  assert.equal(both('run ls | grep x || true'), 'run ls | grep x || true');
  assert.equal(both('C# and #1 and a > b'), 'C# and #1 and a > b');
  assert.equal(both('-5 degrees, +1, 3.14, 1.5) x'), '-5 degrees, +1, 3.14, 1.5) x');
  assert.equal(both('C:\\Users\\me and \\d+\\.\\d and \\(x\\)'), 'C:\\Users\\me and \\d+\\.\\d and \\(x\\)');
  assert.equal(both('see https://x.dev/_a_/*b*/ now'), 'see https://x.dev/_a_/*b*/ now');
});

test('code is as written, without its fence or ticks', () => {
  assert.equal(both('use `__init__` and `a*b*c`'), 'use __init__ and a*b*c');
  assert.equal(both('so:\n```py title\ndef __init__(self):\n    x = a * b * c\n```\ndone'), 'so:\ndef __init__(self):\n    x = a * b * c\ndone');
  assert.equal(both('```\nnever closed'), 'never closed');
});

test('the marks the chat does not show are taken out', () => {
  assert.equal(both('**Done**, *really* _yes_ ~~no~~'), 'Done, really yes no');
  assert.equal(both('# Title\n## Sub\n> quoted\n---\nend'), 'Title\nSub\nquoted\nend');
  assert.equal(both('5 \\* 3 and \\_x\\_ and \\# no'), '5 * 3 and _x_ and # no');
  assert.equal(both('| a | b |\n|---|:-:|\n| 1 | 2 \\| 3 |\nafter | this'), 'a b\n1 2 | 3\nafter | this');
});

test('a link is its words, and with `copy` its address too', () => {
  assert.equal(both('read [the spec](https://docs.example/a_b) first'), 'read the spec first');
  assert.equal(both('read [the spec](https://docs.example/a_b) first', { copy: true }), 'read the spec (https://docs.example/a_b) first');
  assert.equal(both('[https://a.example](https://a.example/x)', { copy: true }), 'https://a.example/x');
  assert.equal(both('<https://a.example/x_y_z>'), 'https://a.example/x_y_z');
  assert.equal(both('| a | b |\n|---|---|\n| 1 | 2 |', { copy: true }), 'a\tb\n1\t2');
});
