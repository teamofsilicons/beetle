// What a silicon is told it can hide in its tab. The New session button is gone ("/new-session" in the
// chat instead), so "fresh" is no longer offered, but a tab that hid it before still saves, hides and shows.
// Run from the project folder: node --test test/
//
// Nothing written to data/: the tabs are kept in a folder of their own.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

let data;
let custom;
before(async () => {
  data = fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-custom-test-'));
  process.env.BEETLE_DATA = data;
  custom = await import('../server/custom.js');
});
after(() => fs.rmSync(data, { recursive: true, force: true }));

test('"fresh" is still taken, but no longer offered: not in the parts listed, nor in the error that lists them', () => {
  assert.ok(custom.HIDEABLE.includes('fresh'));
  assert.deepEqual(custom.SHOWN_HIDEABLE, custom.HIDEABLE.filter((p) => p !== 'fresh'));
  assert.ok(custom.SHOWN_HIDEABLE.includes('call') && custom.SHOWN_HIDEABLE.includes('nudge'));
  assert.deepEqual(custom.setHidden('catso', 'c:dev', { add: ['fresh', 'call'] }).hidden, ['fresh', 'call']);
  assert.throws(() => custom.setHidden('catso', 'c:dev', { add: ['nope'] }), (e) => e.status === 400 && /Parts of the tab: header, avatar/.test(e.message) && !/fresh/.test(e.message));
});

test('a tab that hid "fresh" goes on hiding and showing; anything else unknown is refused', () => {
  custom.setHidden('catso', 'c:dev', { set: ['fresh', 'model'] });         // as catso's tab was left
  assert.deepEqual(custom.read('catso', 'c:dev').hidden, ['fresh', 'model']);
  custom.setHidden('catso', 'c:dev', { add: ['call'], remove: ['model'] });
  assert.deepEqual(custom.read('catso', 'c:dev').hidden.sort(), ['call', 'fresh']);
  custom.setHidden('catso', 'c:dev', { remove: ['fresh'] });
  assert.deepEqual(custom.read('catso', 'c:dev').hidden, ['call']);
  assert.throws(() => custom.setHidden('catso', 'c:dev', { add: ['sidebar'] }), (e) => e.status === 400 && /Can't hide "sidebar"\. Parts of the tab: header, /.test(e.message) && !/fresh/.test(e.message));
  assert.deepEqual(custom.read('catso', 'c:dev').hidden, ['call']);
});

test('a block beside the chat says no to being made wider or put away; anywhere else there is nothing to say', () => {
  const block = (slot, more) => custom.edit.block(custom.read('catso', 'c:dev'), 'b', { slot, html: 'x', ...more }, 'si:catso').blocks.find((b) => b.id === 'b');
  const plain = { id: 'b', slot: 'sidebar', html: 'x', title: '', order: 0, by: 'si:catso' };
  assert.deepEqual(block('sidebar', {}), plain);
  assert.deepEqual(block('sidebar', { resize: true, toggle: true }), plain);
  assert.deepEqual(block('sidebar', { resize: false, toggle: false }), { ...plain, resize: false, toggle: false });
  assert.deepEqual(block('footer', { resize: false, toggle: false }), { ...plain, slot: 'footer' });
  assert.throws(() => block('sidebar', { toggle: 'never' }), (e) => e.status === 400 && /toggle is true or false \(block b\)/.test(e.message));
});
