// News from a person's phone and computer while their silicon is paused, or in the middle of a reply: it is kept,
// comes once, says when it was, and is left out where the silicon may no longer know it. (While it starts or
// restarts, and as Beetle is killed: news.test.js.)
//   node --test test/news-kept.test.js
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { create, until, wait } from './standins/news.js';

let t;
let host, mac, ok, scout, act, state, running, held, heldFile, heard, all, times, once, kinds;
before(async () => { t = await create(); ({ host, mac, ok, scout, act, state, running, held, heldFile, heard, all, times, once, kinds } = t); });
after(async () => { await t?.close(); });

test('paused, it keeps what comes, and hears it in one message when it runs again', async () => {
  assert.equal((await ok('POST', '/api/silicons/scout/deploy', {})).ok, true);
  await running();
  await once('allowed you Terminal');
  const going = [];
  for (const kind of ['question', 'rule', 'action', 'command']) going.push(await kinds[kind](`${kind}Paused`));
  await act('pause');
  for (const happens of going) { const had = held().length; await happens(); assert.ok(await until(() => held().length === had + 1, 5000), JSON.stringify(held())); }
  // Kept over a restart of Beetle too, which leaves a paused one paused.
  await host.stop();
  await host.start();
  assert.ok(await until(async () => (await state()) === 'paused', 10000));
  await wait(300);
  assert.equal(times('questionPaused'), 0);
  // A day goes by.
  const day = new Date(Date.now() - 86400000).toISOString();
  const file = JSON.parse(fs.readFileSync(heldFile(), 'utf8'));
  file.waiting = file.waiting.map((x) => ({ ...x, at: day }));
  fs.writeFileSync(heldFile(), JSON.stringify(file));
  const before = heard().length;
  await act('resume');
  await running();
  await once('questionPaused', 'rulePaused', 'actionPaused', 'commandPaused');
  assert.equal(heard().length, before + 1, all());
  const said = heard().at(-1);
  assert.match(said, /^\[Beetle phone\] c:dev\. 4 things came from their devices while you were stopped or starting, oldest first\./);
  assert.match(said, new RegExp(`2\\. ${day} from iPhone [0-9a-f]{16} \\(then\\): c:dev’s phone: they reached “rulePaused”`));
  assert.match(said, /“\(then\)” says how things were at that time, not now: look again before you act on it\./);
  assert.equal(said.split('(then)').length - 1, 2, 'only the rule is of its moment');
  assert.match(said, new RegExp(`Use beetle-interface phone --carbon c:dev --device [0-9a-f]{16} or beetle-interface computer --carbon c:dev --device ${mac.ref} for this account\\. Your reply shows in their Beetle chat\\.$`));
});

test('one alone that comes late says so, and whether its moment has passed', async () => {
  for (const [kind, words] of [['rule', /\n\(This was at [^ ]+Z, while you were stopped or starting\. It says how things were then, not now: look again before you act on it\.\)$/], ['question', /\n\(This was at [^ ]+Z\. It reaches you late because you were stopped or starting meanwhile\.\)$/]]) {
    const happens = await kinds[kind](`${kind}Late`);
    await running();
    await act('pause');
    await happens();
    const file = JSON.parse(fs.readFileSync(heldFile(), 'utf8'));
    file.waiting[0].at = new Date(Date.now() - 3600000).toISOString();
    fs.writeFileSync(heldFile(), JSON.stringify(file));
    await act('resume');
    await once(`${kind}Late`);
    assert.match(heard().at(-1), words);
  }
});

test('what it may no longer know when it runs again is not told', async () => {
  const rule = await kinds.rule('whereTheyWere');
  const did = await kinds.action('whatTheyPlan');
  const answer = await kinds.question('stillTold');
  await running();
  await act('pause');
  await rule(); await did(); await answer();
  await ok('PUT', '/api/phone/access/silicons/scout', { location: 'no', calendar: 'no' });
  await act('resume');
  await once('stillTold');
  assert.equal(times('c:dev turned off Location and Calendar for you on their phone.'), 1, all());
  assert.equal(times('whereTheyWere') + times('whatTheyPlan'), 0, all());
  await ok('PUT', '/api/phone/access/silicons/scout', { location: 'yes', calendar: 'yes' });
});

test('behind a reply: a stopped reply, a new session or a crash does not lose it', async () => {
  const chat = (text) => ok('POST', '/api/silicons/scout/chat', { text });
  for (const [word, cut] of [['whileStopped', () => ok('POST', '/api/silicons/scout/chat/stop', {})], ['whileFresh', () => ok('POST', '/api/silicons/scout/chat/fresh', {})], ['whileCrashed', async () => {
    const { pid } = (await ok('GET', '/api/silicons/scout')).status;
    process.kill(pid, 'SIGKILL');                                            // this Beetle's own runner
  }]]) {
    const happens = await kinds.question(word);
    await running();
    await until(async () => !(await ok('GET', '/api/silicons/scout/chat')).live, 20000);
    await chat(`Say all of this again: ${'a '.repeat(200)}`);                 // some four seconds of answer
    await wait(300);
    await happens();
    await wait(200);
    assert.equal(times(word), 0, 'it waits for the reply');
    await cut();
    await once(word);
  }
  // The person whose answer was cut off hears whose doing it was.
  const cutOff = (await ok('GET', '/api/silicons/scout/chat')).entries.find((e) => e.cause);
  assert.match(cutOff.error, /^\S+ stopped before it was done\. That wasn’t you\. Please ask it again\.$/);
  assert.equal(cutOff.cause, 'stopped');
});
