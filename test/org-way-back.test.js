// Going back to a Beetle from before organizations (docs/organizations.md, "The way back"): links with limits wait outside the
// file an older Beetle reads, and come back whole.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-way-back-'));
after(() => fs.rmSync(dir, { recursive: true, force: true }));
const file = path.join(dir, 'invites.json');
const aside = path.join(dir, 'invites-aside.json');
const read = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const run = (...flags) => execFileSync(process.execPath, [path.join(import.meta.dirname, '..', 'deploy', 'links-aside.js'), dir, ...flags], { encoding: 'utf8' }).trim();
const link = (id, handle, more = {}) => ({ id, token: `t-${id}`, kind: 'link', handle, to: null, by: { id: 'c:dev' }, ...more });
const all = {
  version: 1,
  invites: [link('1', 'scout'), link('2', 'nova', { ends_at: '2027-02-01T00:00:00.000Z' }), link('3', 'pebble.acme', { ask: true, max: 3, used: 1 }), link('4', 'quill', { off: true }), { id: '5', kind: 'email', handle: 'scout', to: 'a@example.com' }],
  guests: { scout: { 'c:sam': { name: 'Sam' } } },
  asked: [{ id: 'a1', handle: 'pebble.acme', link: '3', who: { id: 'c:rosa' } }],
};

test('with nothing there, nothing is made', () => {
  assert.equal(run(), 'No link has a limit. Nothing to do.');
  assert.deepEqual(fs.readdirSync(dir), []);
});
test('links with a limit wait outside, and the rest stays', () => {
  fs.writeFileSync(file, JSON.stringify(all), { mode: 0o600 });
  assert.equal(run('--dry-run'), 'Would be put aside: 3 links, 1 person waiting.');
  assert.deepEqual(read(file), all);
  assert.equal(run(), 'Now put aside: 3 links, 1 person waiting.');
  assert.deepEqual(read(file).invites.map((i) => i.id), ['1', '5']);
  assert.deepEqual([read(file).guests, read(file).asked], [all.guests, []]);
  assert.deepEqual(read(aside).invites.map((i) => i.id), ['2', '3', '4']);
  assert.equal(fs.statSync(aside).mode & 0o777, 0o600, 'the addresses in it let people in');
  assert.equal(run(), 'No link has a limit. Nothing to do.');
});
test('with the newer Beetle they are all there again, and one made meanwhile stays', () => {
  const now = read(file);
  now.invites.push(link('6', 'nova'));
  fs.writeFileSync(file, JSON.stringify(now));
  run('--back');
  assert.deepEqual(read(file).invites.map((i) => i.id).sort(), ['1', '3', '4', '5', '6']);
  assert.deepEqual(read(file).invites.find((i) => i.id === '3'), all.invites[2]);
  assert.deepEqual(read(file).asked, all.asked);
  assert.ok(!fs.existsSync(aside));
  assert.equal(run('--back'), 'Nothing waits there.');
});
