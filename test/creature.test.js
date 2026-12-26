// A new silicon's picture: a creature in colour, painted into a real photo. And telling a real
// photo from Iris's placeholder, which every app draws for itself.
import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { SEED, pickSeed, isColourful, creaturePng } from '../server/creature.js';
import { realPhoto } from '../server/util.js';
import { config } from '../server/config.js';
import { siliconCells } from '../web/avatar.js';

test('a seed picked for a new silicon is a uuid and never grey', () => {
  for (let i = 0; i < 500; i += 1) {
    const s = pickSeed();
    assert.match(s, SEED);
    assert.ok(isColourful(s));
  }
});

test('the creature is painted into a png of its own colours', () => {
  const seed = pickSeed();
  const png = creaturePng(seed, 64);
  assert.deepEqual([...png.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  assert.equal(png.readUInt32BE(16), 64);
  assert.equal(png.readUInt32BE(20), 64);
  // Its pixels: the same seed paints the same picture, another seed another one.
  assert.deepEqual(creaturePng(seed, 64), png);
  assert.notDeepEqual(creaturePng(pickSeed(), 64), png);
  // Every cell of the creature is in it, in its own colour.
  const idat = png.subarray(png.indexOf('IDAT') + 4, png.indexOf('IEND') - 8);
  const raw = zlib.inflateSync(idat);
  const seen = new Set();
  for (let y = 0; y < 64; y += 1) for (let x = 0; x < 64; x += 1) {
    const o = y * (64 * 3 + 1) + 1 + x * 3;
    seen.add(`#${raw.subarray(o, o + 3).toString('hex')}`);
  }
  for (const c of siliconCells(seed).cells) assert.ok(seen.has(c.color.toLowerCase()), c.color);
});

test('Iris’s placeholder is no photo; a picture of its own is', () => {
  assert.equal(realPhoto('https://iris.teamofsilicons.com/pfp/silicon?id=abc'), null);
  assert.equal(realPhoto('https://iris.teamofsilicons.com/pfp/silicon'), null);
  assert.equal(realPhoto(''), null);
  assert.equal(realPhoto(null), null);
  assert.equal(realPhoto('https://beetle.example/pfp/pebble-0123456789.png'), 'https://beetle.example/pfp/pebble-0123456789.png');
  assert.equal(realPhoto('https://iris.teamofsilicons.com/pfp/custom/abc.png'), 'https://iris.teamofsilicons.com/pfp/custom/abc.png');
});

test('a photo saved under an address from before is the same one where it is now', () => {
  assert.equal(realPhoto('https://accounts.teamofsilicons.com/v1/photos/ab12'), 'https://backend.accounts.teamofsilicons.com/v1/photos/ab12');
  assert.equal(realPhoto(`${config.pageUrl}/pfp/pebble-0123456789.png`), `${config.backendUrl}/pfp/pebble-0123456789.png`);
});
