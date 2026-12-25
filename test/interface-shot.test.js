// Pictures of an interface (server/interface-shot.js), taken by a stand-in for the browser: what is
// drawn, one browser at a time, and nothing left behind whatever happens to it. A real one takes one
// in test/interface-picture.test.js.
//   node --test test/interface-shot.test.js
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FLAGS } from '../server/interface-shot.js';
import { create } from './standins/interfaces.js';

let t;
let work;
let log;
const LIMIT = 6000;
before(async () => {
  work = fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-shots-'));
  log = path.join(work, 'log');
  const bin = path.join(work, 'browser');
  fs.writeFileSync(bin, `#!/bin/sh\nexec "${process.execPath}" "${fileURLToPath(new URL('./standins/browser.js', import.meta.url))}" "--log=${log}" "$@"\n`, { mode: 0o755 });
  t = await create({ silicons: ['scout', 'nova'], env: { BEETLE_BROWSER: bin, BEETLE_SHOT_LIMIT_MS: String(LIMIT) } });
});
after(async () => {
  await t?.close();
  fs.rmSync(work, { recursive: true, force: true });
});
const lines = (kind) => { try { return fs.readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((l) => l.kind === kind); } catch { return []; } };
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const shoot = (query = '', who = 'scout') => t.asks(who, 'GET', `/screenshot${query}`);
const put = (route, body, query = '') => t.asks('scout', 'PUT', `${route}${query}`, body);
// Every browser started so far, what it started, and its folder: gone.
async function nothingLeft() {
  const started = lines('start');
  const left = () => started.flatMap((l) => [l.pid, l.helper].filter(alive).concat(fs.existsSync(l.dir) ? [l.dir] : []));
  for (const end = Date.now() + 10000; left().length && Date.now() < end;) await new Promise((r) => { setTimeout(r, 50); });
  assert.deepEqual(left(), []);
  return started.length;
}

test('a server’s browser is started with the same words as this one', () => {
  const helper = fs.readFileSync(new URL('../deploy/beetle-home', import.meta.url), 'utf8');
  const list = helper.slice(helper.indexOf('SHOT_FLAGS = ['), helper.indexOf('\n]', helper.indexOf('SHOT_FLAGS = ['))).replace(/"\n\s+"/g, '');
  assert.deepEqual([...list.matchAll(/"([^"]+)"/g)].map((m) => m[1]).filter((f) => !f.startsWith('--user-data-dir')).sort(), [...FLAGS].sort());
});

test('it draws what is live, the draft when asked, at each size, for whoever it is', async () => {
  await put('/title', { title: 'Scout HQ' });
  await put('/blocks/new', { slot: 'banner', html: '<b>Only in the draft</b>' }, '?draft=1');
  const live = await shoot();
  assert.equal(live.status, 200, JSON.stringify(live.body));
  assert.deepEqual([live.body.showing, live.body.size, live.body.whose], ['what is live', 'desktop', 'Dev (c:dev)']);
  assert.equal(Buffer.from(live.body.png, 'base64').subarray(1, 4).toString(), 'PNG');
  assert.equal((await shoot('?draft=1&size=mobile')).body.showing, 'your draft');
  assert.equal((await shoot('?draft=1')).status, 200);
  const [a, b, c] = lines('page').map((l) => l.page);
  assert.ok(a.includes('Scout HQ') && !a.includes('Only in the draft'));
  assert.ok(!b.includes('Only in the draft'), 'phones never run a silicon’s HTML');
  assert.ok(c.includes('Only in the draft'));
  assert.deepEqual(lines('size').map((l) => [l.width, l.height, l.mobile]), [[1120, 780, false], [390, 844, true], [1120, 780, false]]);
  assert.equal((await shoot('?size=watch')).status, 400);
  assert.equal((await shoot('?open=nowhere')).status, 400);
  assert.equal(await nothingLeft(), 3);                                  // a refused one starts none
});

test('a group’s picture has sample messages, and is only for who is in it', async () => {
  const r = await shoot('?group=g:team', 'nova');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.ok(r.body.notes.includes('The messages are samples.'));
  assert.ok(lines('page').at(-1).page.includes('Good morning. Here is where things stand.'));
  assert.equal((await shoot('?group=g:garden')).status, 403);
  await nothingLeft();
});

test('many asked for at once are taken one after the other, and none is turned away', async () => {
  const had = lines('start').length;
  const all = await Promise.all(Array.from({ length: 6 }, (_, i) => shoot(i % 2 ? '?size=mobile' : '', i % 3 ? 'scout' : 'nova')));
  assert.deepEqual(all.map((r) => r.status), Array(6).fill(200), JSON.stringify(all.map((r) => r.body.error)));
  const started = lines('start').slice(had);
  assert.equal(started.length, 6);
  assert.deepEqual(started.map((l) => l.beside), Array(6).fill(0), 'none starts while anything of the last one is there');
  await nothingLeft();
});

test('one that dies, and one that never ends, leave nothing behind, and the next one works', async () => {
  await put('/custom/js', { content: '/* stand-in:crash */' }, '?draft=1');
  const dead = await shoot('?draft=1');
  assert.deepEqual([dead.status, dead.body.error.code], [503, 'shot_failed']);
  await nothingLeft();
  await put('/custom/js', { content: '/* stand-in:loop */' }, '?draft=1');
  const [stuck, next] = await Promise.all([shoot('?draft=1'), shoot('', 'nova')]);
  assert.deepEqual([stuck.status, stuck.body.error.code], [504, 'too_slow']);
  assert.match(stuck.body.error.hint, /loop/);
  assert.equal(next.status, 200, JSON.stringify(next.body));
  assert.equal(lines('start').at(-1).beside, 0);
  await nothingLeft();
});

test('Beetle stopping in the middle of one leaves none behind', async () => {
  const had = lines('page').length;
  const asked = shoot('?draft=1').catch(() => null);                     // the one that never ends
  for (const end = Date.now() + LIMIT; lines('page').length === had && Date.now() < end;) await new Promise((r) => { setTimeout(r, 30); });
  assert.ok(alive(lines('start').at(-1).pid));
  await t.host.stop();
  await asked;
  await nothingLeft();
});
