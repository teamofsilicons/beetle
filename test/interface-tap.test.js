// What someone taps reaches the silicon that made it, in words, once: also when it is only just
// starting, restarting, or Beetle itself goes away in between. Its runner is the real one; a stand-in
// answers for the model. The silicon's own log has a line for each message it was given.
//   node --test test/interface-tap.test.js
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createHost } from './standins/host.js';
import { until, wait } from './standins/interfaces.js';

let host;
before(async () => { host = await createHost({ silicons: ['scout'], env: { BEETLE_ISOLATE: '0' } }); });
after(async () => { await host?.close(); });
const api = async (method, route, body) => (await fetch(host.url + route, { method, headers: { 'Content-Type': 'application/json', Origin: host.page }, body: body && JSON.stringify(body) })).json();
const tap = (body) => api('POST', '/api/silicons/scout/custom/tap', { panel: 'trip', ...body });
const write = (word) => tap({ id: `tap-${word}`, part: 'note', value: word, submit: true });
const act = (action) => api('POST', '/api/silicons/scout/action', { action });
const running = () => until(async () => (await api('GET', '/api/silicons/scout')).status?.state === 'running', 40000);
// What went into its conversation, oldest first: the words of each message. One that comes during a reply
// is first said to be "(queued)", which is only in the runtime's memory and is not counted.
const heard = async () => (await api('GET', '/api/silicons/scout/logs?limit=500')).items.filter((l) => l.level === 'send' && l.line.includes('<- [Beetle interface]')).map((l) => /(tapped|wrote) “([^”]*)”/.exec(l.line)?.[2]);
const times = async (word) => (await heard()).filter((w) => w === word).length;
// It is there, and nothing more of it comes.
async function once(...words) {
  assert.ok(await until(async () => { const h = await heard(); return words.every((w) => h.includes(w)); }, 60000), `heard: ${await heard()}; wanted: ${words}`);
  await wait(400);
  for (const w of words) assert.equal(await times(w), 1, `${w}: ${await heard()}`);
}

test('a tap right after a deploy reaches the silicon, in words, once', async () => {
  const file = path.join(host.data, 'trip.json');
  fs.writeFileSync(file, JSON.stringify({ type: 'col', children: [{ type: 'button', id: 'go', label: 'Leaving now', tells: true }, { type: 'input', id: 'note', label: 'Note', button: 'Send', tells: true }] }));
  const put = await host.cli('scout', ['panel', 'put', 'trip', file, '--title', 'Goa']);
  assert.equal(put.code, 0, put.stderr);
  const d = await api('POST', '/api/silicons/scout/deploy', {});
  assert.equal(d.ok, true, JSON.stringify(d));
  const first = await tap({ id: 'tap-go', part: 'go' });                 // with no wait at all: it is still starting
  assert.deepEqual([first.told, first.by], [true, 'si:scout'], JSON.stringify(first));
  assert.deepEqual(await tap({ id: 'tap-go', part: 'go' }), first);      // sent again: heard once
  await once('Leaving now');
  assert.ok(await until(async () => JSON.stringify(await api('GET', '/api/silicons/scout/chat')).includes('[Beetle interface] c:dev (Dev Carbon) tapped “Leaving now” in “Goa”')));
});

test('none is lost while it restarts, and they are heard in order', async () => {
  assert.ok(await running());
  const again = act('restart');
  const words = [];
  let kept = 0;
  // From before it is told to stop until it is up again.
  for (let i = 0; i < 24 && !(kept && words.at(-1)?.direct); i += 1) {
    const word = `word${i}`;
    const r = await write(word);
    assert.equal(r.told, true, `${word}: ${JSON.stringify(r)}`);
    if (r.later) kept += 1;
    words.push({ word, direct: !r.later });
    await wait(300);
  }
  await again;
  assert.ok(kept > 0, 'one came while it was not up');
  await once(...words.map((w) => w.word));
  assert.deepEqual((await heard()).filter((w) => w.startsWith('word')), words.map((w) => w.word));
});

test('one handed over the moment before it is told to stop is heard once too', async () => {
  for (const word of ['edge1', 'edge2']) {
    assert.ok(await running());
    assert.equal((await write(word)).told, true);
    await act('restart');
  }
  await once('edge1', 'edge2');
});

test('a tap kept for it outlives Beetle, and is still heard once', async () => {
  assert.ok(await running());
  act('restart').catch(() => {});                                        // cut off with Beetle
  let n = 0;
  const word = await until(async () => { n += 1; const a = await write(`kept${n}`); return a.later ? `kept${n}` : null; }, 5000);
  assert.ok(word, 'one came while it was not up');
  await host.stop('SIGKILL');
  assert.ok(!(await fetch(host.url).then(() => true, () => false)), 'Beetle is gone');
  await host.start();
  assert.equal((await write(word)).told, true);                          // the app sends it again: Beetle never said it had it
  assert.ok(await running());
  assert.equal((await write(word)).told, true);
  await once(word);
});

test('one that is paused hears nothing, and the person is told', async () => {
  assert.ok(await running());
  const pausing = act('pause');
  const during = await write('during');                                  // as it stops
  await pausing;
  const r = await write('paused');
  assert.deepEqual([r.told, r.later], [false, undefined]);
  assert.match(r.why, /Scout is not running, so it didn’t hear that/);
  await act('resume');
  assert.ok(await running());
  assert.equal((await write('after')).told, true);
  await once('after');
  assert.equal(await times('paused'), 0);
  assert.equal(await times('during'), during.told ? 1 : 0, JSON.stringify(during));      // what was said is what happened
});
