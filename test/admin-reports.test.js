// Reports and decisions in the admin panel (docs/admin.md, docs/trust.md): who sees which, that nothing about a child's safety
// gets to anybody without the right, to a list or to the log, what each step does, and that an account paused here stops and
// goes on. A real Beetle with stand-in people (standins/admin.js): Olu is an owner and has the right, Ada is an admin without
// it, and Mia a member, who reads none of it.
// Run from the project folder: node --test test/admin-reports.test.js
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { createHost } from './standins/host.js';
import { POSTHOG_KEY, createWorld, envFor, raw, seed, seedTrust, signIn } from './standins/admin.js';

const WORDS = 'wombat-marmalade-7731';     // what a reporter sent us of an ordinary report
const HIDDEN = 'quokka-lantern-4402';      // and of one about a child's safety
const freePort = () => new Promise((resolve) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); }); });
let world, host, data, at, ids, sids;
const who = {};
before(async () => {
  world = await createWorld();
  data = fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-reports-'));
  ({ sids } = seed(data));
  ids = seedTrust(data, { words: WORDS, hidden: HIDDEN });
  const port = await freePort();
  at = { port, admin: `http://admin.localhost:${port}`, Host: `admin.localhost:${port}` };
  host = await createHost({ silicons: [], data, port, env: { ...envFor(world, { data, admin: at.admin }), BEETLE_TEST_EVERY: '0.3' } });
  for (const w of ['olu', 'mia']) who[w] = (await signIn(at, world, w)).cookie;
});
after(async () => { await host?.close(); await world?.close(); fs.rmSync(data, { recursive: true, force: true }); });

const heard = { olu: [], ada: [], mia: [] };
const ask = async (w, method, target, body) => {
  const r = await raw(at.port, method, `/api/admin/${target}`, { Host: at.Host, Cookie: who[w], Origin: at.admin, 'Content-Type': 'application/json' }, body ? JSON.stringify(body) : '');
  heard[w].push({ what: `${method} ${target} ${body?.action || ''}`, text: r.text });
  return r;
};
const get = async (w, target) => { const r = await ask(w, 'GET', target); assert.equal(r.status, 200, `${target}: ${r.text}`); return r.body; };
const act = (w, action, about, value, more = {}) => ask(w, 'POST', 'do', { action, value, confirm: about.home || about.no, ...about, ...more });
const ok = (r) => { assert.equal(r.status, 200, r.text); return r.body; };
const no = (r, code, status) => { assert.equal(r.body?.error?.code, code, r.text); if (status) assert.equal(r.status, status); return r.body.error; };
const logged = () => fs.readdirSync(path.join(data, 'records/admin')).filter((f) => f.startsWith('log-')).map((f) => fs.readFileSync(path.join(data, 'records/admin', f), 'utf8')).join('');
const until = async (what, fn) => { for (let i = 0; i < 100; i += 1) { const v = await fn(); if (v) return v; await new Promise((r) => { setTimeout(r, 100); }); } return assert.fail(`not in time: ${what}`); };
const noOf = (name) => `R-TEST${ids[name].slice(-3)}`;

test('the queue: the most urgent first, with both clocks and what is late', async () => {
  const q = await get('olu', 'reports');
  assert.deepEqual(q.items.map((r) => r.id), [ids.child, ids.intimate, ids.scam, ids.hate, ids.group, ids.again].sort((a, b) => q.items.findIndex((r) => r.id === a) - q.items.findIndex((r) => r.id === b)));
  assert.deepEqual(q.items.slice(0, 2).map((r) => r.id), [ids.child, ids.intimate]);
  const of = (name) => q.items.find((r) => r.id === ids[name]);
  assert.deepEqual([of('intimate').state, of('intimate').late, of('scam').state, of('scam').taken, of('again').again], ['arrived', false, 'looking', 'Ada Novak', true]);
  assert.ok(Math.abs(Date.parse(of('intimate').look_by) - Date.now() - 54 * 60e3) < 60e3, 'two hours from when it came');
  assert.deepEqual([q.counts.open, q.counts.safety.open], [5, 1]);
  assert.deepEqual(of('hate').about, { type: 'message', what: 'A message', name: 'Gus Holm', id: 'c:gus' });
  assert.deepEqual((await get('olu', 'reports?state=done')).items.map((r) => r.id), [ids.fake]);
});

test('one about a child’s safety: in a list only its number and its clock', async () => {
  const mine = (await get('olu', 'reports')).items.find((r) => r.id === ids.child);
  assert.deepEqual(Object.keys(mine).sort(), ['again', 'at', 'id', 'label', 'late', 'look_by', 'no', 'result', 'safety', 'settle_by', 'state', 'taken', 'top']);
  assert.equal((await get('olu', 'person?id=c:ivo')).trust.safety, 1);
});

test('opening one is in the log before it is shown, and not at all when it can’t be written down', async () => {
  const door = await get('olu', `report?id=${ids.child}`);
  assert.deepEqual([door.closed, Object.keys(door), door.report.about], [true, ['closed', 'report'], undefined], 'a link alone doesn’t open it');
  assert.ok(!logged().includes(`report ${noOf('child')}`));
  const x = await get('olu', `report?id=${ids.child}&open=1`);
  assert.ok(x.report.words.includes(HIDDEN) && x.report.sends.some((l) => l.value.includes(HIDDEN)));
  assert.deepEqual(x.todo.map((t) => t.key), ['take', 'help', 'stop', 'keep', 'tell', 'passed', 'close', 'settle', 'after']);
  assert.match(x.todo[0].text, /don’t download it/);
  assert.equal(x.whom.id, 'c:ivo');
  const line = (await get('olu', 'log?type=opened')).items[0];
  assert.deepEqual([line.by.id, line.title, line.home], ['c:olu.tos', `report ${noOf('child')}`, null]);
  const folder = path.join(data, 'records/admin');
  const file = path.join(folder, fs.readdirSync(folder).find((f) => f.startsWith('log-')));
  fs.chmodSync(file, 0o400);
  try {
    const r = await ask('olu', 'GET', `report?id=${ids.hate}`);
    no(r, 'log_unwritable', 503);
    assert.ok(!r.text.includes(WORDS));
  } finally { fs.chmodSync(file, 0o600); }
});

test('a report: what was sent, whom it is about, what was there before, and the steps', async () => {
  const x = await get('olu', `report?id=${ids.hate}`);
  assert.deepEqual([x.report.what, x.report.by.id, x.whom.id, x.whom.state], ['A message', 'c:ana', 'c:gus', null]);
  assert.ok(x.report.sends.at(-1).value.includes(WORDS));
  assert.deepEqual(x.todo.map((t) => [t.key, !!t.done]), [['take', false], ['read', false], ['do', false], ['settle', false]]);
  assert.deepEqual([x.others.length, x.others[0].id, x.decisions.map((d) => d.what)], [1, ids.again, ['warned']]);
  assert.deepEqual(x.can.map((c) => c.action), ['trust.warn', 'trust.pause', 'trust.close']);
  // A key in what somebody reported is left out, and the rest is read all the same.
  const s = await get('olu', `report?id=${ids.scam}`);
  assert.match(s.report.words, /forty people\. My key was \[something like a key, left out\]/);
  assert.ok(!JSON.stringify(s).includes(POSTHOG_KEY));
  assert.deepEqual([s.silicon.handle, s.silicon.home, s.report.taken], ['flint', 'c:ben', 'Ada Novak']);
  const g = await get('olu', `report?id=${ids.group}`);
  assert.deepEqual([g.whom.id, g.report.by, g.report.reach, g.report.asks.length], ['c:dev2', null, 'somebody@example.org', 5]);
  // Somebody who has nothing here can be looked at all the same.
  const k = await get('olu', `report?id=${ids.fake}`);
  assert.deepEqual([k.whom.id, k.whom.here], ['c:kit', false]);
  assert.equal((await get('olu', 'person?id=c:kit')).stranger, true);
  assert.equal((await ask('olu', 'GET', 'person?id=c:nobody')).status, 404);
});

test('the steps: taken, noted, settled only with what is so, and who may only look does none', async () => {
  const r = { report: ids.hate, no: noOf('hate') };
  no(await act('mia', 'report.take', r), 'look_only', 403);
  no(await act('olu', 'report.take', { report: ids.hate, no: 'R-OTHER' }), 'not_confirmed');
  ok(await act('olu', 'report.take', r));
  no(await act('olu', 'report.take', r), 'taken', 409);
  ok(await act('olu', 'report.note', r, { words: `Looked at the group too. ${WORDS}` }));
  no(await act('olu', 'report.settle', r, { result: 'warned' }), 'not_done', 409);
  no(await act('olu', 'report.settle', r, { result: 'passed' }), 'not_done', 409);
  const first = ok(await ask('olu', 'POST', 'check', { action: 'trust.warn', home: 'c:gus', report: ids.hate }));
  assert.deepEqual([first.person.id, first.fields.map((f) => f.name), first.fields[0].start, first.kept], ['c:gus', ['rule', 'words'], 'hate', 'decision']);
  assert.match(first.fields[1].begun.of.hate, /Our rule is “No harassment, no hate”/);
  no(await act('olu', 'trust.warn', { home: 'c:gus', report: ids.hate }, { rule: 'hate', words: first.fields[1].begun.of.hate }), 'invalid_input');      // with its gaps still open
  ok(await act('olu', 'trust.warn', { home: 'c:gus', report: ids.hate }, { rule: 'hate', words: 'On 1 January you wrote that you know where somebody lives. Our rule is “No harassment, no hate”.' }));
  ok(await act('olu', 'report.settle', r, { result: 'warned', words: 'Thank you for telling us.' }));
  no(await act('olu', 'report.settle', r, { result: 'nothing' }), 'done', 409);
  const x = await get('olu', `report?id=${ids.hate}`);
  assert.deepEqual([x.report.state, x.steps.filter((s) => s.what !== 'opened').map((s) => s.what)], ['done', ['arrived', 'looking', 'note', 'done']]);
  assert.ok((await get('olu', 'reports?state=done')).items.some((i) => i.id === ids.hate));
});

test('called a child’s safety, it moves for good, to those with the right', async () => {
  const r = { report: ids.group, no: noOf('group') };
  no(await act('olu', 'report.kind', r, { kind: 'child' }), 'invalid_input');
  ok(await act('olu', 'report.kind', r, { kind: 'child', sure: true }));
  assert.equal((await get('olu', 'reports')).counts.safety.open, 2);
  no(await act('olu', 'report.kind', r, { kind: 'scam' }), 'stays', 409);
  ok(await act('olu', 'report.passed', r, { to: 'Cyber cell, Pune', number: '2026/7' }));
  ok(await act('olu', 'report.settle', r, { result: 'passed' }));
  ok(await act('olu', 'report.hold', r, { words: 'Cyber cell, Pune, letter 12', days: '365' }));
});

test('pausing an account: everything of theirs stops, they read why, and lifting it brings back what ran', async () => {
  const person = (w = 'olu') => get(w, 'person?id=c:ana');
  await until('they run', async () => (await person()).silicons.every((s) => s.state === 'running'));
  const first = ok(await ask('olu', 'POST', 'check', { action: 'trust.pause', home: 'c:ana' }));
  assert.deepEqual([first.typed, first.fields.map((f) => f.name)], [true, ['rule', 'days', 'words']]);
  assert.match(first.reads.of[first.fields[1].start].text, /settled/);
  const value = { rule: 'scam', days: '7', words: 'On 1 January your silicon wrote the same message to 400 people. Our rule is “No scams, no spam”.' };
  const warned = await act('olu', 'trust.pause', { home: 'c:ana' }, value);
  if (warned.status !== 200) no(warned, 'in_the_middle', 409);                     // Moss is at work
  if (warned.status !== 200) ok(await act('olu', 'trust.pause', { home: 'c:ana' }, value, { despite: true }));
  const p = await person();
  assert.deepEqual([p.trust.state, p.silicons.map((s) => [s.state, s.ruled]), p.findings[0].level], ['paused', [['stopped', 'rests'], ['stopped', 'rests']], 'note']);
  assert.ok(!p.findings.some((f) => f.level !== 'note'), JSON.stringify(p.findings));
  assert.deepEqual([p.trust.decisions[0].rule.id, p.trust.decisions[0].words, p.trust.decisions[0].by.id], ['scam', value.words, 'c:olu.tos']);
  no(await ask('olu', 'POST', 'do', { action: 'silicon.start', home: 'c:ana', target: 'pebble', confirm: 'c:ana', reason: 'Trying it' }), 'account_stopped', 409);
  no(await ask('olu', 'POST', 'do', { action: 'home.restart', home: 'c:ana', confirm: 'c:ana', reason: 'Trying it' }), 'account_stopped', 409);
  no(await act('olu', 'trust.pause', { home: 'c:ana' }, value), 'stopped', 409);
  assert.equal((await get('olu', 'people?q=c:ana')).items[0].stands, 'paused');
  // Who may not read decisions sees that it is stopped, and nothing of how or why.
  const m = await person('mia');
  assert.deepEqual([m.stands, m.trust, m.findings[0].text, m.silicons.map((s) => s.ruled)], [{ state: 'stopped', until: null }, { state: 'stopped', until: null, kept: true, leaving: null, hold: null, reports: [], decisions: [] }, 'This account is stopped. An owner or admin can tell you more.', ['rests', 'rests']]);
  assert.equal((await get('mia', 'people?q=c:ana')).items[0].stands, 'stopped');
  ok(await act('olu', 'trust.lift', { home: 'c:ana', target: p.trust.decisions[0].id }, { words: 'We looked again: they had all asked for it.' }));
  await until('they run again', async () => (await person()).silicons.every((s) => s.state === 'running'));
  assert.deepEqual([...new Set((await get('mia', 'log?type=changes&home=c:ana')).items.map((x) => `${x.action}: ${x.how}`))], ['home.restart: This account is stopped.', 'silicon.start: This account is stopped.']);
  const e = (await get('olu', 'log?type=changes&home=c:ana')).items.filter((x) => x.kept && x.state === 'done');
  assert.deepEqual(e.map((x) => [x.title, x.kept, x.reason]), [['Lift the pause', 'decision', ''], ['Pause the account', 'decision', '']]);
  assert.equal(e[0].how, 'It is taken back.');
});

test('one silicon stopped for a rule: only it, and nobody starts it', async () => {
  const words = 'On 1 January Pebble wrote to people who had said no. Our rule is “What silicons may not be used for”.';
  ok(await act('olu', 'trust.silicon', { home: 'c:ana', target: 'pebble' }, { what: 'silicon_paused', rule: 'ai', words }, { despite: true }));
  const m = await get('mia', 'person?id=c:ana');
  assert.deepEqual([m.trust.state, m.silicons.find((s) => s.handle === 'pebble').ruled, m.findings.find((f) => f.text.startsWith('Pebble')).text], [null, 'stopped', 'Pebble is stopped. An owner or admin can tell you more.']);
  const p = await get('olu', 'person?id=c:ana');
  const pebble = p.silicons.find((s) => s.handle === 'pebble');
  assert.deepEqual([p.trust.state, pebble.ruled, pebble.wanted, p.silicons.find((s) => s.handle === 'moss').ruled], [null, 'paused', false, null]);
  no(await ask('olu', 'POST', 'do', { action: 'silicon.start', home: 'c:ana', target: 'pebble', confirm: 'c:ana', reason: 'Trying it' }), 'silicon_stopped', 409);
  ok(await act('olu', 'trust.lift', { home: 'c:ana', target: p.trust.decisions.find((d) => d.on && d.what === 'silicon_paused').id }, { words: 'We were wrong about this one.' }));
  await until('Pebble runs', async () => (await get('mia', 'person?id=c:ana')).silicons.find((s) => s.handle === 'pebble').state === 'running');
});

test('an organization can be paused and not closed', async () => {
  no(await ask('olu', 'POST', 'check', { action: 'trust.close', home: 'org:acme' }), 'not_for_organizations', 409);
  assert.equal(ok(await ask('olu', 'POST', 'check', { action: 'trust.pause', home: 'org:acme' })).title, 'Pause the organization');
});

test('an objection: while there is one admin they answer it themself, and somebody else as soon as there is one', async () => {
  who.olu = (await signIn(at, world, 'olu')).cookie;                         // one sign-in makes 30 changes a minute at most
  const d = await get('olu', 'decisions');
  const june = d.objections.find((a) => a.whom.id === 'c:june');
  assert.deepEqual([d.objections.length, june.mine, june.others], [2, true, []]);
  assert.match(ok(await ask('olu', 'POST', 'check', { action: 'trust.answer', home: 'c:june', target: june.id })).says, /nobody else who could right now/);
  // Ada signs in, an admin too: now it is hers to answer.
  who.ada = (await signIn(at, world, 'ada')).cookie;
  assert.deepEqual((await get('olu', 'decisions')).objections.find((a) => a.id === june.id).others, [{ id: 'c:ada.tos', name: 'Ada Novak' }]);
  // She has no right for what is about a child's safety: how many there are, and not one of them.
  const before = logged();
  const q = await get('ada', 'reports');
  assert.ok(!q.items.some((r) => r.safety || r.id === ids.child));
  assert.deepEqual(q.counts.safety, { open: 1 });
  for (const name of ['child', 'group']) { const r = await ask('ada', 'GET', `report?id=${ids[name]}`); no(r, 'safety_only', 403); assert.ok(!r.text.includes('R-TEST')); }
  assert.equal(logged(), before);
  assert.equal((await get('ada', 'person?id=c:ivo')).trust.safety, undefined);
  const same = no(await ask('olu', 'POST', 'check', { action: 'trust.answer', home: 'c:june', target: june.id }), 'same_person', 409);
  assert.match(same.hint, /Ada Novak/);
  no(await act('ada', 'trust.lift', { home: 'c:june', target: june.id }, { words: 'We were wrong, and are sorry.' }), 'objected', 409);
  ok(await act('ada', 'trust.answer', { home: 'c:june', target: june.id }, { kept: 'no', words: 'You were right: they had asked for it. We’re sorry.' }));
  const p = await get('ada', 'person?id=c:june');
  assert.deepEqual([p.trust.state, p.trust.decisions[0].object.answer.kept, p.trust.decisions[0].object.answer.by], [null, false, 'Ada Novak']);
  // The one that comes from a child's safety: Ada hasn't the right, so it stays with Olu, and she hears only that there is one.
  const left = await get('ada', 'decisions');
  assert.deepEqual([left.objections.length, left.closely], [0, { all: 1, waiting: 1 }]);
  assert.ok(!left.items.some((a) => a.whom.id === 'c:chika'), 'not in a list either');
  // On Chika's page she sees that Reed is stopped, as she would else look for what is wrong with it, and nothing of why.
  const shown = (await get('ada', 'person?id=c:chika')).trust.decisions[0];
  assert.deepEqual([shown.what, shown.hidden, shown.may, shown.id, shown.rule, shown.words, shown.report, shown.object], ['silicon_paused', true, false, null, null, null, null, null]);
  const close = (await get('olu', 'decisions')).items.find((a) => a.whom.id === 'c:chika');
  no(await ask('ada', 'GET', `decision?id=${close.id}`), 'safety_only', 403);
  no(await act('ada', 'trust.answer', { home: 'c:chika', target: close.id }, { kept: 'yes', words: 'It stays as it is.' }), 'safety_only', 403);
  // Who has the right opens it, which is written down too.
  const mine = (await get('olu', 'decisions')).objections[0];
  assert.deepEqual([mine.hidden, mine.may, mine.words], [true, true, null]);
  assert.ok((await get('olu', `decision?id=${close.id}`)).object.words.includes(HIDDEN));
  assert.equal((await get('olu', 'log?type=opened')).items[0].title, `decision ${close.id}`);
});

test('who leaves, what is stuck, a hold, and a birth date that was a slip', async () => {
  const l = await get('ada', 'leaving');
  assert.deepEqual(l.items.map((x) => [x.id, x.why, x.stuck]), [['c:kofi', 'closed', 'their Home'], ['c:hana', 'asked', null]]);
  assert.deepEqual([l.holds.length, l.holds[0].words], [1, null], 'who asked for it is for who has the right');
  assert.match((await get('olu', 'leaving')).holds[0].words, /letter 2026\/118/);
  const hana = await get('ada', 'person?id=c:hana');
  assert.deepEqual([hana.trust.state, hana.trust.leaving.words], ['leaving', 'They asked for it']);
  ok(await act('ada', 'trust.hold', { home: 'c:hana' }, { words: 'Court of Pune, order 77', days: '90' }));
  assert.equal((await get('ada', 'leaving')).items.find((x) => x.id === 'c:hana').held, true);
  no(await act('ada', 'trust.release', { home: 'c:hana' }), 'reason_missing');
  ok(await act('ada', 'trust.release', { home: 'c:hana' }, {}, { reason: 'The court no longer needs it' }));
  assert.equal((await get('ada', 'leaving')).items.find((x) => x.id === 'c:hana').held, false);
  no(await act('ada', 'trust.believe', { home: 'c:new.one' }, {}, { reason: 'They wrote to us' }), 'not_turned_away', 404);
});

test('nothing about a child’s safety reached anybody without the right, a list, or the log', async () => {
  for (const w of ['ada', 'mia']) for (const target of ['now', 'reports', 'reports?state=done', 'decisions', 'leaving', 'people?limit=200', 'person?id=c:ivo', 'person?id=c:chika', 'person?id=c:ana', 'log?limit=200', 'waiting']) await get(w, target);
  for (const w of ['ada', 'mia']) for (const a of heard[w]) assert.ok(!a.text.includes(HIDDEN) && !a.text.includes(noOf('child')) || (a.what.startsWith('GET log') && !a.text.includes(HIDDEN)), `${w}: ${a.what}`);
  for (const target of ['now', 'reports', 'decisions', 'people?limit=200', 'person?id=c:ivo', 'person?id=c:chika', 'log?limit=200', 'waiting']) assert.ok(!JSON.stringify(await get('olu', target)).includes(HIDDEN), target);
  const log = logged();
  for (const s of [HIDDEN, WORDS, 'child', 'hate', 'Cyber cell', 'Court of Pune', '400 people']) assert.ok(!log.includes(s), `the log has “${s}”`);
  assert.ok(!host.output.includes(HIDDEN) && !host.output.includes(WORDS), host.output);
});
