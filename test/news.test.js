// News from a person's phone and computer reaches their silicon, once, whatever it is doing: answers, a rule that
// fired, what a phone did, a command that ended or asks something. Here it comes while the silicon is only just
// starting, while it restarts, and as Beetle is killed. (While it is paused, or busy: news-kept.test.js.)
//   node --test test/news.test.js
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { create, says, until, wait } from './standins/news.js';

let t;
let host, mac, ok, act, state, running, held, all, times, once, kinds;
before(async () => { t = await create(); ({ host, mac, ok, act, state, running, held, all, times, once, kinds } = t); });
after(async () => { await t?.close(); });

test('right after a deploy, each kind of news reaches it, once, and in order', async () => {
  const going = [];
  for (const kind of Object.keys(kinds)) going.push([kind, `deploy${kind}`, await kinds[kind](`deploy${kind}`)]);
  assert.equal((await ok('POST', '/api/silicons/scout/deploy', {})).ok, true);
  assert.notEqual(await state(), 'running');
  // With no wait at all: it is still starting. The computer says for itself how its two went.
  for (const [,, happens] of going) await happens();
  await until(() => held().length >= going.length, 3000);
  await running();
  await once(...going.slice(0, 4).map(([kind, word]) => says(kind, word)));
  await once('deploycommand');
  await once(says('terminal', 'deployterminal'));
  assert.match(all(), /Your terminal “asks\d+” on MacBook Pro waits for input\./);
  assert.match(all(), /c:dev allowed you [^\n]*location/i);                 // what they allowed before its first start
  // It is told how to follow each up, on the device it is from.
  assert.match(all(), new RegExp(`beetle-interface computer --carbon c:dev --device ${mac.ref}`));
  assert.match(all(), /beetle-interface phone --carbon c:dev --device [0-9a-f]{16}/);
});

test('none is lost while it restarts', async () => {
  const going = [];
  for (let i = 0; i < 3; i += 1) for (const kind of ['question', 'action', 'rule']) going.push([`${kind}Restart${i}`, await kinds[kind](`${kind}Restart${i}`)]);
  const command = await kinds.command('commandRestart');
  const asks = await kinds.terminal('terminalRestart');
  await running();
  const again = act('restart');
  // From before it is told to stop until it is up again.
  let kept = 0;
  for (const [i, [, happens]] of going.entries()) {
    await happens();
    if (i === 2) { await command(); await asks(); }
    kept = Math.max(kept, held().length);
    await wait(120);
  }
  await again;
  assert.ok(kept > 1, 'some came while it was not up');
  await once(...going.map(([word]) => word));
  await once('commandRestart');
  await once(says('terminal', 'terminalRestart'));
});

test('told the moment before it is stopped, it is heard once', async () => {
  for (const word of ['edgeOne', 'edgeTwo', 'edgeThree']) {
    const happens = await kinds.question(word);
    await running();
    await happens();
    await act('restart');
  }
  await once('edgeOne', 'edgeTwo', 'edgeThree');
});

test('Beetle is killed just after it was told, and while it was kept: heard once, also when the phone says it again', async () => {
  for (const [i, pause] of [0, 5, 20, 60, 150].entries()) {
    const [word, other] = [`killedAnswer${i}`, `killedAction${i}`];
    const happens = await kinds.question(word);
    const did = await kinds.action(other);
    await running();
    await Promise.all([happens(), did()]);
    await wait(pause);
    await host.stop('SIGKILL');
    await wait(300);                                                         // its runner sees that, and ends
    await host.start();
    await happens();                                                         // the phone never heard that Beetle had it
    await did();
    await running();
    await once(word);
    await once(other);
  }
  // It is in the conversation, and Beetle dies before it learns that: each is held still in turn to make it so.
  const taken = await kinds.question('takenAlone');
  await running();
  await until(() => !held().length, 10000);
  const { pid } = (await ok('GET', '/api/silicons/scout')).status;           // this Beetle's own runner
  process.kill(pid, 'SIGSTOP');
  try {
    await taken();
    await wait(400);                                                         // Beetle has written it to the runner
    process.kill(host.pid, 'SIGSTOP');
  } finally { process.kill(pid, 'SIGCONT'); }
  assert.ok(await until(() => times('takenAlone') === 1, 10000), all());
  assert.equal(held().length, 1);                                            // Beetle still has it to give
  const wentIn = () => { try { return JSON.parse(fs.readFileSync(path.join(host.data, 'silicons', 'scout', '.silicon', 'anon', 'beetle-news.json'), 'utf8')); } catch { return []; } };
  assert.ok(await until(() => wentIn().includes(held()[0].key), 10000), 'its runner wrote down that it is in');
  await host.stop('SIGKILL');
  await host.start();
  await taken();
  await running();
  await once('takenAlone');

  const happens = await kinds.question('keptThenKilled');
  await running();
  act('restart').catch(() => {});                                            // cut off with Beetle
  await until(async () => (await state()) !== 'running', 5000);
  await happens();
  assert.equal(held().length, 1);
  await host.stop('SIGKILL');
  await host.start();
  await running();
  await once('keptThenKilled');
});
