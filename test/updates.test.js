// A new Beetle and the silicons that are here already: they get its default DNA where theirs is still an
// earlier default, and each is told once what changed and what to try. And what everyone may see of a
// silicon at work: that it is, in a few fixed words.
//   node --test test/updates.test.js
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createHost } from './standins/host.js';
import { until, wait } from './standins/interfaces.js';

let host;
before(async () => {
  host = await createHost({ silicons: [], env: { BEETLE_ISOLATE: '0', BEETLE_UPDATE_EVERY_MS: '300' } });
  const { step } = await call('POST', '/api/home/connect', { plugin: 'codex' });
  await call('POST', '/api/home/auth', { account: step.account, action: 'submit', code: 'test' });
  for (const handle of ['scout', 'rover']) await call('POST', '/api/silicons', { handle, displayName: handle });
});
after(async () => { await host?.close(); });

const call = async (method, url, body) => { const r = await fetch(host.url + url, { method, headers: { 'Content-Type': 'application/json', Origin: host.page }, body: body && JSON.stringify(body) }); assert.equal(r.status, 200, `${method} ${url}: ${await r.clone().text()}`); return r.json(); };
const state = async (h) => (await call('GET', `/api/silicons/${h}`)).status?.state;
const is = async (h, want) => assert.ok(await until(async () => (await state(h)) === want, 40000), `${h} is ${want}`);
const folder = (h) => path.join(host.data, JSON.parse(fs.readFileSync(path.join(host.data, 'records', 'silicons', h, 'spec.json'), 'utf8')).dir);
const told = (h) => { try { return fs.readFileSync(path.join(folder(h), '.silicon', 'heard.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter(([, t]) => t.startsWith('[Beetle update]')); } catch { return []; } };
const kept = () => JSON.parse(fs.readFileSync(path.join(host.data, 'updates.json'), 'utf8'));

// Everything one page hears, until `stop`.
async function listen(url) {
  const events = [];
  const quit = new AbortController();
  const r = await fetch(host.url + url, { headers: { Origin: host.page }, signal: quit.signal });
  (async () => {
    let text = '';
    try {
      for await (const chunk of r.body) {
        text += Buffer.from(chunk).toString();
        const parts = text.split('\n\n');
        text = parts.pop();
        for (const p of parts) if (p.startsWith('data: ')) events.push(JSON.parse(p.slice(6)));
      }
    } catch { /* stopped */ }
  })();
  return { events, stop: () => quit.abort() };
}

test('one that was made with this release is told nothing', async () => {
  for (const h of ['scout', 'rover']) {
    const heard = path.join(folder(h), '.silicon', 'heard.jsonl');      // what it hears is written down there
    fs.mkdirSync(path.dirname(heard), { recursive: true });
    fs.writeFileSync(heard, '');
    assert.equal((await call('POST', `/api/silicons/${h}/deploy`, {})).ok, true);
    await is(h, 'running');
  }
  await wait(1200);
  assert.deepEqual([told('scout'), told('rover')], [[], []]);
});

test('everyone hears that it is at work, in a few fixed words, and when it is done', async () => {
  const feed = await listen('/api/feed?tab=updates1');
  const own = await listen('/api/silicons/scout/events');
  try {
    assert.ok(await until(() => feed.events.some((e) => e.type === 'doings'), 5000));
    assert.deepEqual(feed.events.find((e) => e.type === 'doings').doings, {});
    await call('POST', '/api/silicons/scout/chat', { text: 'A secret about Ana' });
    const heard = () => feed.events.filter((e) => e.type === 'doing');
    assert.ok(await until(() => heard().length > 1 && heard().at(-1).doing === null, 20000), JSON.stringify(heard()));
    const words = heard().map((e) => e.doing?.say).filter(Boolean);
    assert.ok(words.length >= 2);
    const FIXED = ['Working', 'Thinking', 'Reading a file', 'Running a command', 'Editing a file', 'Writing'];
    for (const w of words) assert.ok(FIXED.includes(w), w);
    assert.ok(heard().every((e) => e.handle === 'scout'));
    assert.doesNotMatch(JSON.stringify(heard()), /Ana|guide|people|notes/);
    assert.ok(own.events.some((e) => e.type === 'doing' && e.doing?.say));
    assert.equal((await call('GET', '/api/silicons/scout')).status.doing, null);
  } finally { feed.stop(); own.stop(); }
});

test('a new session begun while it works leaves nothing at work behind', async () => {
  const status = async () => (await call('GET', '/api/silicons/scout')).status;
  await call('POST', '/api/silicons/scout/chat', { text: 'Something long' });
  assert.ok(await until(async () => (await status()).doing, 10000), 'it is at work');
  await call('POST', '/api/silicons/scout/chat/fresh', {});
  assert.ok(await until(async () => { const s = await status(); return !s.doing && !s.busy.length; }, 10000), JSON.stringify(await status()));
  await call('POST', '/api/silicons/scout/chat', { text: 'And again' });
  assert.ok(await until(async () => (await status()).doing, 10000), 'the new session is heard as well');
  assert.ok(await until(async () => { const s = await status(); return !s.doing && !s.busy.length; }, 20000), 'and ends');
});

test('someone it is shared with sees the same, and nothing of its logs or models', async () => {
  const sup = await import('../server/supervisor.js');
  const shown = sup.guestStatus({ state: 'running', since: 'x', doing: { say: 'Reading a file', since: 'y' }, activityUrl: 'https://stream.teamofsilicons.com/streams/r', models: { a: 1 }, streamUrl: 'secret', lastError: 'secret', busy: ['main'] });
  assert.deepEqual(shown, { state: 'running', since: 'x', doing: { say: 'Reading a file', since: 'y' }, activityUrl: 'https://stream.teamofsilicons.com/streams/r' });
});

test('one from before gets the new DNA where it was never changed, and hears once what is new', async () => {
  await call('POST', '/api/silicons/rover/action', { action: 'pause' });
  await is('rover', 'paused');
  await host.stop();
  // As an earlier Beetle left them: no word of this release, one prompt with a former default, one changed by hand.
  fs.rmSync(path.join(host.data, 'updates.json'));
  const old = 'What a worker was told before.\n';
  const file = path.join(host.data, 'defaults.json');
  const d = JSON.parse(fs.readFileSync(file, 'utf8'));
  d.given = { ...d.given, 'prompts/worker.md': [...(d.given?.['prompts/worker.md'] || []), crypto.createHash('sha256').update(old).digest('hex')] };
  fs.writeFileSync(file, JSON.stringify(d));
  const worker = path.join(folder('scout'), 'prompts', 'worker.md');
  const intuit = path.join(folder('scout'), 'prompts', 'intuit.md');
  fs.writeFileSync(worker, old);
  fs.writeFileSync(intuit, 'My own words.\n');
  await host.start();
  await is('scout', 'running');
  assert.notEqual(fs.readFileSync(worker, 'utf8'), old);
  assert.equal(fs.readFileSync(intuit, 'utf8'), 'My own words.\n');
  assert.ok(await until(() => told('scout').length === 1, 30000));
  const [[session, words]] = told('scout');
  assert.match(session, /:main$/, 'in the one session it hears everything in');
  assert.match(words, /You were just updated, and so was Beetle/);
  assert.match(words, /Your DNA is newer: prompts\/worker\.md\./);
  assert.match(words, /beetle-interface features/);
  assert.match(words, /Don’t message anyone only because of this/);
  assert.doesNotMatch(words, /undefined|null|\[object/);
  assert.ok(kept().silicons.scout.told && kept().dna);
  assert.equal(told('rover').length, 0, 'a paused one is not woken for it');
});

test('a paused one hears it when it runs again, and nobody hears it twice', async () => {
  await call('POST', '/api/silicons/rover/action', { action: 'resume' });
  await is('rover', 'running');
  assert.ok(await until(() => told('rover').length === 1, 30000));
  await host.stop();
  await host.start();
  await is('scout', 'running');
  await wait(1500);
  assert.deepEqual([told('scout').length, told('rover').length], [1, 1]);
});
