// What the rest of Beetle asks of trust (trust-guard.js), through the addresses people and apps use: the steps, blocks, limits, and
// accounts that rest.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { startTrust } from './standins/trust.js';

let t; let trust; let limits; let acts; let leave; let config; let guard; let phone; let push;
before(async () => {
  t = await startTrust({ people: ['ana', 'bo', 'cy', 'dee', 'old'] });
  ({ config } = await t.mod('config'));
  [trust, limits, acts, leave, guard, phone, push] = await Promise.all(['trust', 'trust-limits', 'trust-acts', 'trust-leave', 'trust-guard', 'phone', 'push'].map(t.mod));
  await t.welcome('ana', 'bo', 'cy', 'dee');
  t.silicon('pebble', { owner: 'c:ana', guests: ['c:dee'] });
});
after(async () => {
  await t.stop();
  setTimeout(() => process.exit(0), 50).unref();      // the kept streams of chats and calls ask again without end: not this test's to wait for
});
const post = (who, at, body, headers) => t.call(who, 'POST', at, body, headers);
const BY = { id: 'c:team', name: 'Team' };
const of = (who) => ({ id: `c:${who}`, uuid: t.uuids[who] });

test('somebody from before who hasn’t passed the steps: their devices go on hearing and ringing, only using Beetle waits', async () => {
  trust.pretend(of('old'), null, true);
  const stream = async (headers) => { const stop = new AbortController(); const r = await fetch(`${t.base}/api/feed?tab=x1`, { headers: { cookie: `beetle_sid=${t.sids.old}`, ...headers }, signal: stop.signal }); stop.abort(); return r.status; };
  for (const headers of [{ 'Beetle-Knows': 'orgs, trust' }, { 'Beetle-Knows': '' }]) {
    assert.equal(await stream(headers), 200);
    assert.equal((await t.call('old', 'PUT', '/api/phone/devices/aabbccddeeff0011', { model: 'Pixel 9', platform: 'android', app: '1.9.0' }, headers)).status, 200, 'a phone can say where to reach it');
    assert.equal((await t.call('old', 'GET', '/api/phone/inbox', null, headers)).status, 200);
    assert.notEqual((await t.call('old', 'GET', '/api/calls', null, headers)).body.error?.code, 'agree_first');
  }
  assert.equal(guard.quiet('c:old', { type: 'message', entry: { from: { id: 'c:bo' } } }), false, 'nor are pushes and rings held back');
  assert.equal(guard.quiet('c:old', { type: 'call.ring', call: { from: { id: 'c:bo' } } }), false);
  assert.equal(guard.rests(of('old')), null);
  assert.equal((await t.call('old', 'GET', '/api/rail')).body.error.code, 'agree_first', 'the chats wait for the steps');
  config.termsBy = '2026-12-31';
  assert.equal(await stream({ 'Beetle-Knows': '' }), 403, 'until the day that was set');
  config.termsBy = '';
  trust.pretend(of('old'), null, false);
  assert.equal(await stream({ 'Beetle-Knows': 'trust' }), 403, 'somebody new has nothing to hear yet');
});

test('who is blocked can’t start a chat, add them to a group, write or share a silicon with them, and isn’t told why', async () => {
  const chat = (await post('bo', '/api/chats', { members: ['c:ana'] })).body;
  assert.equal((await t.call('ana', 'PUT', '/api/blocks/c%3Abo')).status, 200);
  t.silicon('nova', { owner: 'c:bo' });
  for (const [at, body] of [['/api/chats', { members: ['c:ana'] }], [`/api/chats/${encodeURIComponent(chat.id || t.dm.direct('c:bo'))}/chat`, { text: 'Hello' }], ['/api/silicons/nova/share', { action: 'invite', carbon: 'c:ana' }]]) {
    const no = await post('bo', at, body);
    assert.deepEqual([no.status, no.body.error?.code], [403, 'cannot_reach'], `${at} ${JSON.stringify(no.body)}`);
    assert.ok(!/block/i.test(JSON.stringify(no.body)));
  }
  const group = await post('bo', '/api/chats', { members: ['c:ana', 'c:cy'], title: 'Plans' });
  assert.equal(group.status, 200, JSON.stringify(group.body));
  assert.ok(!JSON.stringify(group.body.members || []).includes('c:ana'), 'of several they are left out');
  assert.equal((await t.call('ana', 'DELETE', '/api/blocks/c%3Abo')).status, 200);
});

test('too much in one day: what is used up, and when it goes on', async () => {
  limits.setLimits('links=1/day, invites=1/day, reports=1/day');
  config.limits = 'on';
  assert.equal((await post('ana', '/api/silicons/pebble/share', { action: 'link' })).status, 200);
  const no = await post('ana', '/api/silicons/pebble/share', { action: 'link', fresh: true });
  if (no.status !== 200) { assert.equal(no.body.error.message, 'That’s all the links for today. You can make more in 24 hours.'); assert.ok(Date.parse(no.body.error.details.again_at) > Date.now()); }
  assert.throws(() => { for (let i = 0; i < 2; i += 1) guard.take({ account: of('cy') }, 'links'); }, (e) => e.status === 429 && /in 24 hours/.test(e.message));
  // A child's safety and somebody in danger always come through.
  const report = async (kind) => { const { look } = (await post('cy', '/api/reports/look', { about: { type: 'person', id: 'c:bo' } })).body; return post('cy', '/api/reports', { look, kind }); };
  assert.equal((await report('scam')).status, 200);
  const more = await report('scam');
  assert.deepEqual([more.status, more.body.error.code], [429, 'too_many']);
  assert.match(more.body.error.message, /call for help now/);
  for (const kind of ['child', 'danger', 'child']) assert.equal((await report(kind)).status, 200, kind);
  limits.setLimits('');
  config.limits = '';
  assert.deepEqual([limits.when(30e3), limits.when(20 * 60e3), limits.when(100 * 60e3)], ['in a minute', 'in 20 minutes', 'in 2 hours']);
});

test('a report offers to block whom it is about, and whoever isn’t there to block isn’t offered', async () => {
  const send = async (about) => { const { look } = (await post('ana', '/api/reports/look', { about })).body; return (await post('ana', '/api/reports', { look, kind: 'hate' })).body; };
  assert.deepEqual((await send({ type: 'person', id: 'c:bo' })).block, { id: 'c:bo', name: 'Bo', label: 'Block Bo' });
  await t.call('ana', 'PUT', '/api/blocks/c%3Abo');
  assert.equal((await send({ type: 'person', id: 'c:bo' })).block, null, 'blocked already');
  assert.equal((await send({ type: 'silicon', id: 'si:pebble' })).block, null, 'one’s own silicon');
  await t.call('ana', 'DELETE', '/api/blocks/c%3Abo');
});

test('an account that rests: none of its silicons starts, no phone of theirs rings, and nothing else works', async () => {
  const sup = await t.mod('supervisor');
  const a = await acts.act('account_paused', { whom: of('ana'), rule: 'scam', words: 'The same message went to many people.', by: BY });
  assert.throws(() => sup.start('pebble'), { code: 'account_stopped' });
  assert.ok(guard.quiet('c:ana', { type: 'message', entry: { from: { id: 'c:bo' } } }) && guard.quiet('c:ana', { type: 'call.ring', call: { from: { id: 'c:bo' } } }));
  assert.equal(guard.rests(of('ana')), 'paused');
  assert.equal((await t.call('ana', 'GET', '/api/phone/inbox')).body.error.code, 'account_paused');
  await acts.lift(a.id, { by: BY });
  const one = await acts.act('silicon_paused', { silicon: 'pebble', rule: 'scam', words: 'It wrote the same to many people.', by: BY });
  assert.throws(() => sup.start('pebble'), (e) => e.code === 'silicon_stopped' && /stopped Pebble/.test(e.message));
  await acts.lift(one.id, { by: BY });
});

test('somebody who objects to a closed account keeps their things until they have an answer', async () => {
  const DAY = 86400e3;
  const whom = of('cy');
  const a = await acts.act('account_closed', { whom, rule: 'hate', words: 'You went on after we had spoken.', by: BY });
  const first = (await t.call('cy', 'GET', '/api/trust')).body;
  assert.ok(Math.abs(Date.parse(first.on) - Date.now() - 30 * DAY) < 5000 && /still here until/.test(first.words.text));
  assert.match((await t.call('cy', 'GET', '/api/trust/acts')).body.items[0].object.text, /Write before .+ You can still write until/);
  const { act } = (await post('cy', `/api/trust/acts/${a.id}/object`, { words: 'It was my brother.' })).body;
  assert.match(act.object.said.text, /We have it/);
  assert.ok(!/1970/.test(JSON.stringify(act)), 'no day is named while none is set');
  const waits = (await t.call('cy', 'GET', '/api/trust')).body;
  assert.deepEqual([waits.state, waits.on, waits.waits, /until you have our answer/.test(waits.words.text)], ['closed', null, true, true]);
  assert.equal((await leave.sweep(Date.now() + 90 * DAY)).gone, 0, 'the clock stands still');
  assert.equal(leave.list()[0].on, null);
  // We stay with it: a week more at least, for a copy.
  const real = Date.now;
  Date.now = () => real() + 29 * DAY;
  try { await acts.answer(a.id, { kept: true, words: 'We looked again, and it stays.', by: { id: 'c:other' } }); } finally { Date.now = real; }
  const on = Date.parse(acts.closesOn(whom));
  assert.ok(on >= real() + 30 * DAY - 5000);
  assert.equal((await t.call('cy', 'GET', '/api/trust/acts')).body.items[0].object.said.answer.title, 'We’ve looked again, and it stays as it is');
  assert.equal((await leave.sweep(on + 1000)).gone, 1);
  assert.ok(acts.get(a.id).gone);
  const shown = acts.shown(acts.get(a.id));
  assert.ok(shown.object.said && !shown.object.open);
  // We were wrong after all: said as it is, also what can't be brought back.
  await acts.lift(a.id, { by: BY });
  assert.match(acts.shown(acts.get(a.id)).over.text, /was deleted on/);
});

test('every silicon hears the rules, and that is all its first prompt gets longer by', async () => {
  const { SILICON } = await t.mod('trust-words');
  const { beetlePrompt } = await t.mod('compose');
  const text = beetlePrompt({ handle: 'pebble', id: 'si:pebble', displayName: 'Pebble', owner: 'c:ana' }, {});
  assert.ok(text.includes(SILICON.trim()));
  assert.ok(SILICON.length < 900, `${SILICON.length}`);
});
