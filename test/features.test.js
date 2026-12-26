// /all-features, the same as plain text, and what a silicon sees its own carbon use.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHost } from './standins/host.js';
import { createPages } from './standins/pages.js';
import * as features from '../server/features.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let host;
let pages;
before(async () => { [host, pages] = await Promise.all([createHost({ silicons: ['scout', 'fern'] }), createPages()]); });
after(() => Promise.all([host.close(), pages.close()]));
const get = (where, accept) => fetch(`${pages.url}${where}`, { headers: { accept } });

test('people get a page, silicons the same list as plain text', async () => {
  const page = await get('/all-features', 'text/html,application/xhtml+xml');
  assert.equal(page.status, 200);
  assert.match(page.headers.get('content-type'), /text\/html/);
  const html = await page.text();
  assert.ok(!html.includes('{{'));
  for (const [where, accept] of [['/all-features', '*/*'], ['/all-features.md', 'text/html'], ['/all-features/', 'text/plain']]) {
    const r = await get(where, accept);
    assert.match(r.headers.get('content-type'), /text\/markdown/);
    const text = await r.text();
    for (const s of features.SECTIONS) {
      assert.ok(html.includes(`id="${s.id}"`) && text.includes(`## ${s.name}`));
      for (const x of s.items) assert.ok(text.includes(`**${x.name}**`), x.name);
    }
  }
});

test('the list is sound: ids once, real dates, commands that exist', () => {
  const ids = features.ids();
  assert.equal(new Set(ids).size, ids.length);
  const help = ['beetle-interface.js', 'interface.js', 'computer.js', 'phone-parts.js'].map((f) => fs.readFileSync(path.join(root, 'apps/beetle-interface/src', f), 'utf8')).join('\n');
  for (const x of features.SECTIONS.flatMap((s) => s.items)) {
    if (x.since) assert.ok(!Number.isNaN(Date.parse(x.since)), x.id);
    const own = /^beetle-interface ([a-z]+)(?: ([a-z]+))?/.exec(x.how || '');
    if (own) assert.ok(help.includes(own[0]), `${x.id}: ${own[0]}`);
  }
});

test('what is new is said for a month', () => {
  assert.ok(features.markdown({ now: Date.parse('2026-12-26') }).includes('**Pinned messages** (new)'));
  assert.ok(!features.markdown({ now: Date.parse('2027-03-01') }).includes('(new)'));
});

test('a silicon sees what its custodian uses, and what not yet', async () => {
  const plain = await host.cli('scout', ['features']);
  assert.equal(plain.code, 0, plain.stderr);
  assert.match(plain.stdout, /\[x\] \*\*A team of silicons\*\*.*They have: /);
  assert.match(plain.stdout, /\[ \] \*\*Buttons and panels\*\*/);
  assert.match(plain.stdout, /\[ \] \*\*A terminal for your silicon\*\*/);
  assert.match(plain.stdout, /\[\?\] \*\*Voice notes\*\*/);
  assert.match(plain.stdout, /\/all-features/);
  assert.equal((await host.cli('scout', ['action', 'put', 'hi', '--label', 'Hi', '--sends', 'Hi'])).code, 0);
  const { used } = JSON.parse((await host.cli('scout', ['features', '--json'])).stdout);
  assert.equal(used.panels, '1 button or panel from you');
  for (const id of Object.keys(used)) assert.ok(features.ids().includes(id), id);
});
