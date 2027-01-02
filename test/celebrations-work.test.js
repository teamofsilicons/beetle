// Birthdays where others are near (docs/celebrations.md): one's own silicons hear of it once, an organization's silicons and its
// people never do, and a work account has a switch of its own.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { createWorld } from './standins/orgs-world.js';

const ONE = ['scout', 'pebble.acme', 'atlas.acme'];        // these talk with everybody in one session, as silicons made now do
let w;
before(async () => {
  w = await createWorld({
    env: { BEETLE_DAY: '2027-03-04', BEETLE_COUNTRY: 'DE' },
    before: (world, dir) => { for (const handle of ONE) { const f = path.join(dir, `records/silicons/${handle}/spec.json`); fs.writeFileSync(f, JSON.stringify({ ...JSON.parse(fs.readFileSync(f, 'utf8')), oneSession: true })); } },
  });
});
after(() => w?.close());

// The files of this Beetle that have these words in them.
const where = (words) => fs.readdirSync(w.data, { recursive: true }).filter((f) => { try { return words.test(fs.readFileSync(path.join(w.data, f), 'utf8')); } catch { return false; } });
const TOLD = /whose birthday it is|’s birthday/;
// Long enough for somebody who shouldn't be told to be told after all, also on a computer that is busy.
const settled = () => new Promise((done) => { setTimeout(done, 1500); });
const until = async (what, yes) => { for (const end = Date.now() + 20000; Date.now() < end;) { if (yes()) return; await new Promise((done) => { setTimeout(done, 50); }); } assert.fail(what); };

test('somebody’s own silicon hears of their birthday, and the others don’t', async () => {
  assert.equal((await w.ok('c:dev', 'PUT', '/api/celebrations', { day: '03-04' })).birthday.day, '03-04');
  const day = await w.ok('c:dev', 'GET', '/api/today?zone=Europe/Berlin');
  assert.equal(day.look.title, 'Happy birthday');
  assert.equal(day.place[0].kind, 'birthday');
  await until('Scout was told', () => where(TOLD).length);
  await settled();
  const told = where(TOLD);
  assert.ok(told.every((f) => f.includes('scout')), `only Scout: ${told}`);
  const times = () => told.map((f) => fs.readFileSync(path.join(w.data, f), 'utf8').split('Today is Dev’s birthday').length - 1);
  const first = times();
  await w.ok('c:dev', 'GET', '/api/today?zone=Europe/Berlin');
  await settled();
  assert.deepEqual(times(), first, 'once that day');
  const said = told.map((f) => fs.readFileSync(path.join(w.data, f), 'utf8')).join('\n');
  assert.match(said, /Don’t write the day down: Beetle tells you again when it comes\./);
  assert.match(said, /It’s for them alone\. Don’t mention it to anybody else\./);
});

test('a work account has the day too, with a switch of its own, and nobody there hears of it', async () => {
  const before = await w.ok('c:dev.acme', 'GET', '/api/celebrations');
  assert.equal(before.birthday.day, null, 'what the individual account said stays there');
  const mine = await w.ok('c:dev.acme', 'PUT', '/api/celebrations', { day: '03-04' });
  assert.match(mine.birthday.text, /Acme’s silicons aren’t told/);
  assert.ok(!/your own silicons/.test(mine.birthday.text));
  const ana = await w.page('c:ana.acme');
  assert.equal((await w.ok('c:dev.acme', 'GET', '/api/today?zone=Europe/Berlin')).look.title, 'Happy birthday');
  await settled();
  assert.ok(where(TOLD).every((f) => f.includes('scout')), 'none of Acme’s silicons');
  for (const route of ['/api/me', '/api/org', '/api/org/members', '/api/rail', '/api/silicons', '/api/today?zone=Europe/Berlin', '/api/celebrations']) {
    const seen = JSON.stringify(await w.ok('c:ana.acme', 'GET', route));
    assert.ok(!/"03-04"|happy birthday/i.test(seen), route);
  }
  assert.ok(!JSON.stringify(ana.events).match(/birthday|"03-04"/i), 'nor over the feed');
  ana.close();
  const kept = where(/"03-04"/);
  assert.ok(kept.length && kept.every((f) => f.startsWith('trust')), `the day is kept in one place: ${kept}`);

  await w.ok('c:dev.acme', 'PUT', '/api/celebrations', { birthday: false });
  assert.equal((await w.ok('c:dev.acme', 'GET', '/api/today?zone=Europe/Berlin')).look, null);
  assert.equal((await w.ok('c:dev', 'GET', '/api/today?zone=Europe/Berlin')).look.title, 'Happy birthday', 'the other account’s choice stays');
});
