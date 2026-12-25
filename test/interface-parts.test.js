// The ready-made parts (web/tab/sx.js) and what a silicon is told of them (server/interface-components.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as components from '../server/interface-components.js';

const source = fs.readFileSync(new URL('../web/tab/sx.js', import.meta.url), 'utf8');
const elements = [...new Set([...source.slice(source.indexOf('const PARTS')).matchAll(/'(sx-[a-z]+)'/g)].map((m) => m[1]))];

test('every part listed is an element there is, and every element is listed', () => {
  const listed = components.list().parts.map((p) => `sx-${p.name}`);
  assert.ok(listed.length >= 15, listed.join());
  for (const name of listed) assert.ok(elements.includes(name), `${name} is listed, and is no element`);
  const shown = components.PARTS.map((p) => `${p.example}${p.takes}sx-${p.name}`).join('\n');
  for (const name of elements) assert.ok(shown.includes(name), `${name} is an element nobody is told of`);
});

test('each has an example made of parts there are, and every way to ask for one works', () => {
  for (const p of components.PARTS) {
    assert.ok(p.about && p.takes !== undefined && p.example.includes(`<sx-${p.name}`), p.name);
    for (const [, tag] of p.example.matchAll(/<(sx-[a-z]+)/g)) assert.ok(elements.includes(tag), `${p.name}: ${tag}`);
  }
  assert.equal(components.one('sx-card').name, 'card');
  assert.equal(components.one('Card').name, 'card');
  assert.equal(components.one('row').name, 'list');
  assert.equal(components.one('all').parts.length, components.PARTS.length);
  assert.throws(() => components.one('carousel'), (e) => e.status === 404 && /There is no part “carousel”/.test(e.message) && /button, card/.test(e.hint));
});
