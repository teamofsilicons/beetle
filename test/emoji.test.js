// The emoji finder (web/emoji-find.js): what a word leads to, by name and by meaning. The apps have the same
// finder and read the same file; they are held to the same finds (standins/emoji-finds.json).
// Run from the project folder: node --test test/emoji.test.js      (FINDS=1 writes the finds anew)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { EmojiFinder, keyOf, nameFor } from '../web/emoji-find.js';

const read = (name) => fs.readFileSync(new URL(name, import.meta.url));
const { items } = JSON.parse(read('../web/vendor/emoji/emoji.json'));
const b = read('../web/vendor/emoji/emoji.find');
const finder = new EmojiFinder(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
const find = (q, most = 12) => finder.find(q, most).map((i) => items[i][0]);
const has = (q, ...all) => { const got = find(q); for (const e of all) assert.ok(got.includes(e), `${q}: ${e} is not in ${got.join(' ')}`); };

test('an exact name is first', () => {
  const missed = [];
  items.forEach((it, i) => it[2].forEach((n) => { if (finder.find(n, 1)[0] !== i) missed.push(n); }));
  assert.equal(missed.length, 1, missed);                 // icecream and ice_cream are 🍦 and 🍨: one of them
  assert.equal(find('+1')[0], '👍');
  assert.equal(find('-1')[0], '👎');
});

test('words people use lead to what they expect', () => {
  has('happy', '😊', '😀', '😄');
  has('party', '🎉', '🥳', '🎊', '🎈');
  has('tired', '😴', '🥱', '😩');
  has('ship it', '🚀', '📦', '🚢');
  has('lol', '😂', '🤣');
  has('thank you', '🙏');
  has('deploy', '🚀');
  has('lawyer', '⚖️');
  has('congrats', '🎉', '👏');
});

test('a word being typed finds from its second letter on', () => {
  has('ha', '😂', '✋');
  assert.equal(find('smi')[0], '😄');
  has('hear', '❤️');
  has('birthd', '🎂');
});

test('case, accents, spaces, _ and - make no difference', () => {
  for (const q of ['Ship It', 'ship_it', 'ship-it', ' ship  it ']) assert.deepEqual(finder.find(q), finder.find('ship it'), q);
  assert.deepEqual(find('shipit', 5), find('ship it', 5));
  assert.equal(keyOf('Café au lait'), 'cafeaulait');
  assert.deepEqual(finder.find('piñata'), finder.find('pinata'));
});

test('words after a space go on only while they may be a phrase', () => {
  for (const q of ['ship i', 'ship it', 'thank y', 'thumbs u', 'red heart']) assert.ok(finder.begins(q), q);
  for (const q of ['done see you', 'fire the', 'cat is on', '']) assert.ok(!finder.begins(q), q);
});

test('nonsense finds nothing', () => {
  for (const q of ['zzzzqq', 'qwx', '', '  ', '?!', '日本']) assert.deepEqual(finder.find(q), [], q);
});

test('the name shown is the one being typed', () => {
  const of = (q) => nameFor(items[finder.find(q, 1)[0]], q);
  assert.equal(of('smi'), 'smile');
  assert.equal(of('thumbsup'), 'thumbsup');
  assert.equal(of('ship it'), 'rocket');
});

test('a search takes well under a frame', () => {
  finder.find('warm');
  const t = performance.now();
  for (let n = 0; n < 100; n += 1) finder.find(['happy', 'ship it', 'th', 'good morning everyone'][n % 4]);
  assert.ok((performance.now() - t) / 100 < 8);
});

test('the finds every app is held to', () => {
  const file = new URL('./standins/emoji-finds.json', import.meta.url);
  const asked = ['happy', 'party', 'tired', 'ship it', 'ha', 'smi', 'smile', 'cat', 'cats', 'heart', 'lol', 'thank you', 'good morning', 'deploy', 'lawyer', 'coffee', '+1', '-1', 'Café', 'see you later', 'thumbs u', 'money', 'rain', 'done', 'no', 'x', 'zzzzqq', 'flag in', 'birthday cake for two'];
  const now = Object.fromEntries(asked.map((q) => [q, find(q, 20)]));
  if (process.env.FINDS) fs.writeFileSync(file, `{\n${Object.entries(now).map(([q, e]) => `  ${JSON.stringify(q)}: ${JSON.stringify(e)}`).join(',\n')}\n}\n`);
  assert.deepEqual(now, JSON.parse(fs.readFileSync(file)));
});
