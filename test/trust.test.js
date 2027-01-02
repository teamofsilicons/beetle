// The age step, agreeing, and the door: who may use Beetle, and what is kept of it.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startTrust } from './standins/trust.js';

let config; let t; let trust; let docs; let acts; let limits;
before(async () => {
  t = await startTrust({ people: ['ana', 'bo', 'cy', 'dee', 'eve', 'fay', 'gus'], settings: { BEETLE_LIMITS: 'age=3/hour' } });
  ({ config } = await t.mod('config'));
  [trust, docs, acts, limits] = await Promise.all(['trust', 'trust-docs', 'trust-acts', 'trust-limits'].map(t.mod));
  for (const w of ['bo', 'cy', 'dee', 'eve', 'gus']) trust.pretend({ id: `c:${w}`, uuid: t.uuids[w] }, null);          // new here
});
after(() => t.stop());
const files = () => fs.readdirSync(path.join(t.data, 'trust'), { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => path.join(f.parentPath ?? f.path, f.name));
const everything = () => files().map((f) => fs.readFileSync(f, 'utf8')).join('\n');

test('somebody new is asked for their age, then for the terms, and gets nothing else before', async () => {
  const first = (await t.call('bo', 'GET', '/api/trust')).body;
  assert.deepEqual([first.state, first.next, first.must], ['ok', 'age', true]);
  assert.ok(!/18|old enough|adult/i.test(JSON.stringify(first.words)), 'the step says nothing about the right answer');
  assert.deepEqual((await t.call('bo', 'GET', '/api/me')).body.trust, { state: 'ok', next: 'age', must: true });
  const no = await t.call('bo', 'GET', '/api/rail');
  assert.deepEqual([no.status, no.body.error.code, no.body.error.details.next], [403, 'agree_first', 'age']);
  assert.equal((await t.call('bo', 'POST', '/api/trust/agree', { version: first.version, ticks: ['terms', 'ai'] })).body.error.code, 'age_first');
  const then = (await t.call('bo', 'POST', '/api/trust/age', { birth: '1990-03-04' })).body;
  assert.equal(then.next, 'terms');
  assert.deepEqual(then.words.ticks.map((x) => x.id), ['terms', 'ai']);
  const half = await t.call('bo', 'POST', '/api/trust/agree', { version: then.version, ticks: ['terms'] });
  assert.deepEqual([half.status, half.body.error.details.ticks], [400, ['ai']]);
  assert.equal((await t.call('bo', 'POST', '/api/trust/agree', { version: '2020-01-01', ticks: ['terms', 'ai'] })).body.error.code, 'newer_terms');
  const done = (await t.call('bo', 'POST', '/api/trust/agree', { version: then.version, ticks: ['terms', 'ai'] }, { 'User-Agent': 'BeetleiOS/1.4.0 (iOS 27.0; iPhone)' })).body;
  assert.deepEqual([done.state, done.next, done.must, done.version], ['ok', null, false, then.version]);
  assert.equal((await t.call('bo', 'GET', '/api/rail')).status, 200);
  const kept = trust.get(t.uuids.bo);
  assert.deepEqual(kept.agreed.map((a) => [a.what, a.version, a.on]), [['terms', then.version, { platform: 'ios', app: '1.4.0' }], ['rules', docs.current('rules').version, { platform: 'ios', app: '1.4.0' }], ['ai', '1', { platform: 'ios', app: '1.4.0' }]]);
});

test('the year somebody was born is kept nowhere, nor an age: only the day and the month, for a birthday', () => {
  assert.ok(!/1990/.test(everything()));
  assert.equal(trust.get(t.uuids.bo).birthday, '03-04');
  assert.equal(everything().split('03-04').length, 2, 'in one place');
  assert.deepEqual(Object.keys(trust.get(t.uuids.bo).age).sort(), ['at', 'by', 'from', 'ok'].filter((k) => k !== 'from').sort());
});

test('a date that can’t be one may be corrected, and not guessed at without end', async () => {
  for (const birth of ['1990-02-30', '2031-01-01', '1801-01-01']) assert.equal((await t.call('cy', 'POST', '/api/trust/age', { birth })).body.error.code, 'bad_date');
  const no = await t.call('cy', 'POST', '/api/trust/age', { birth: 'soon' });
  assert.equal(no.status, 429);
  assert.ok(Date.parse(no.body.error.details.again_at) > Date.now());
  limits.setLimits('');
});

test('eighteen is counted where somebody is, to the day', () => {
  const at = Date.parse('2027-01-02T20:00:00Z');                                // the 3rd already in India
  assert.equal(trust.ageOn('2009-01-03', 'Asia/Kolkata', at), 18);
  assert.equal(trust.ageOn('2009-01-03', 'America/New_York', at), 17);
  assert.equal(trust.ageOn('2009-01-03', 'Not/AZone', at), 17);
  assert.equal(trust.ageOn('2008-02-29', 'UTC', Date.parse('2026-02-28T12:00:00Z')), 17);
});

test('under 18: turned away kindly, signed out, and not able to try again on that account or device', async () => {
  const no = await t.call('dee', 'POST', '/api/trust/age', { birth: `${new Date().getFullYear() - 15}-06-01` });
  assert.deepEqual([no.status, no.body.state, no.body.next], [200, 'away', null]);
  assert.ok(no.body.keep && !/\{\w+\}/.test(JSON.stringify(no.body.words)));
  assert.ok(no.body.words.slip.includes('c:dee') && no.body.words.button && !no.body.words.copy && no.body.on === null);
  const cookies = no.headers.getSetCookie();
  assert.ok(cookies.some((c) => /^beetle_age=.+HttpOnly/.test(c)) && cookies.some((c) => /^beetle_sid=;/.test(c)));
  assert.equal((await t.call('dee', 'GET', '/api/trust')).status, 401, 'signed out');
  // The same account, signed in anew.
  const session = { sid: 'x', account: { id: 'c:dee', uuid: t.uuids.dee } };
  assert.equal(trust.state(session, { headers: {} }).state, 'away');
  const res = { setHeader() {} };
  assert.equal((await trust.age({ req: { headers: {} }, res, session, body: { birth: '1980-01-01' }, secure: true })).state, 'away');
  assert.throws(() => trust.pass(session, { headers: {} }, '/api/rail'), { code: 'too_young' });
  // Another account on the same device: by the cookie, or by what the app was given to keep.
  const cookie = cookies.find((c) => c.startsWith('beetle_age=')).split(';')[0];
  assert.equal((await t.call('eve', 'GET', '/api/trust', null, { cookie })).body.state, 'away');
  assert.equal((await t.call('eve', 'GET', '/api/trust', null, { 'Beetle-Age': no.body.keep })).body.state, 'away');
  assert.equal((await t.call('eve', 'GET', '/api/trust', null, { 'Beetle-Age': `${no.body.keep}x` })).body.next, 'age', 'one that Beetle didn’t make counts for nothing');
  // Somebody who passed already keeps using the family's computer.
  assert.equal((await t.call('bo', 'GET', '/api/trust', null, { cookie })).body.state, 'ok');
});

test('nothing about them is kept but a mark that only recognises them', async () => {
  for (let i = 0; i < 40 && fs.readdirSync(path.join(t.data, 'trust/leaving')).length; i += 1) await new Promise((r) => { setTimeout(r, 100); });
  const all = everything();
  assert.ok(!all.includes('c:dee') && !all.includes(t.uuids.dee) && !/Dee/.test(all));
  const marks = JSON.parse(fs.readFileSync(path.join(t.data, 'trust/away.json'), 'utf8'));
  assert.equal(Object.keys(marks).length, 2);
  assert.ok(trust.believe('c:dee'), 'a slip can be put right');
  assert.equal(trust.state({ account: { id: 'c:dee', uuid: t.uuids.dee } }, { headers: {} }).next, 'age');
});

test('what the phone’s system or store says counts as knowing it', async () => {
  const ok = (await t.call('eve', 'POST', '/api/trust/age', { signal: 'adult', from: 'app_store' })).body;
  assert.equal(ok.next, 'terms');
  assert.deepEqual([trust.get(t.uuids.eve).age.by, trust.get(t.uuids.eve).age.from], ['signal', 'app_store']);
  assert.equal((await t.call('eve', 'POST', '/api/trust/age', { signal: 'minor', from: 'app_store' })).body.state, 'away');
});

test('somebody who was here before: an app that knows the steps shows them, an older one goes on', async () => {
  assert.deepEqual((await t.call('fay', 'GET', '/api/me')).body.trust, { state: 'ok', next: 'age', must: true });
  assert.equal((await t.call('fay', 'GET', '/api/rail')).status, 403);
  assert.equal((await t.call('fay', 'GET', '/api/rail', null, { 'Beetle-Knows': '' })).status, 200);
  config.termsBy = '2026-12-31';
  assert.equal((await t.call('fay', 'GET', '/api/rail', null, { 'Beetle-Knows': '' })).status, 403, 'until the day that was set');
  config.termsBy = '';
  assert.equal((await t.call('gus', 'GET', '/api/rail', null, { 'Beetle-Knows': '' })).status, 403, 'somebody new never');
});

test('a change in substance is told before, and agreed to when its day has come; a small one isn’t', async () => {
  const day = (n) => docs.today(Date.now() + n * 86400e3);
  docs.pretend([{ doc: 'terms', from: day(40), changes: ['You can pay for more.'] }]);
  const told = (await t.call('bo', 'GET', '/api/trust')).body;
  assert.equal(told.next, null);
  assert.deepEqual([told.coming.items[0].changes, told.coming.items[0].url], [['You can pay for more.'], `/terms/${day(40)}`]);
  assert.equal((await t.call('bo', 'POST', '/api/trust/seen', { what: 'coming' })).body.coming, null);
  docs.pretend([{ doc: 'terms', version: '2099-01-01', from: day(0), changes: ['You can pay for more.'] }]);
  const again = (await t.call('bo', 'GET', '/api/trust')).body;
  assert.deepEqual([again.next, again.words.title, again.words.changes, again.words.ticks.map((x) => x.id)], ['terms', 'We’ve changed our terms', ['You can pay for more.'], ['terms']]);
  docs.pretend([{ doc: 'terms', version: '2099-01-01', from: day(0), kind: 'small' }]);
  assert.equal((await t.call('bo', 'GET', '/api/trust')).body.next, null);
  docs.pretend([]);
});

test('the rules are brought to mind every three months', async () => {
  const p = trust.get(t.uuids.bo);
  p.seen.remind = new Date(Date.now() - 91 * 86400e3).toISOString();
  assert.ok((await t.call('bo', 'GET', '/api/trust')).body.remind.text);
  assert.equal((await t.call('bo', 'POST', '/api/trust/seen', { what: 'remind' })).body.remind, null);
});

test('an account our team paused: nothing works but reading why, answering, and one’s own data', async () => {
  const by = { id: 'c:team', name: 'Team' };
  const whom = { id: 'c:bo', uuid: t.uuids.bo };
  await assert.rejects(acts.act('account_paused', { whom, rule: 'scam', words: 'no', by }), /Say why/);
  const a = await acts.act('account_paused', { whom, rule: 'scam', words: 'The same message went to many people.', by });
  const s = (await t.call('bo', 'GET', '/api/trust')).body;
  assert.deepEqual([s.state, s.must, s.act], ['paused', true, a.id]);
  assert.equal((await t.call('bo', 'GET', '/api/rail', null, { 'Beetle-Knows': '' })).body.error.code, 'account_paused');
  assert.throws(() => acts.mayRun({ id: 'si:x', owner: 'c:bo', ownerUuid: t.uuids.bo }), { code: 'account_stopped' });
  const mine = (await t.call('bo', 'GET', '/api/trust/acts')).body.items[0];
  assert.deepEqual([mine.words, mine.rule.id, mine.automatic, mine.object.open], ['The same message went to many people.', 'scam', false, true]);
  assert.ok(!JSON.stringify(mine).includes('c:team'), 'they aren’t told who of us it was');
  assert.equal((await t.call('cy', 'POST', `/api/trust/acts/${a.id}/object`, { words: 'Me too' })).status, 404, 'another’s decision isn’t there');
  const said = (await t.call('bo', 'POST', `/api/trust/acts/${a.id}/object`, { words: 'They were my customers.' })).body.act;
  assert.deepEqual([said.object.open, said.object.said.words], [false, 'They were my customers.']);
  assert.equal(acts.objections()[0].id, a.id);
  await acts.answer(a.id, { kept: false, words: 'You are right, we were wrong.', by: { id: 'c:other' } });
  const back = (await t.call('bo', 'GET', '/api/trust')).body;
  assert.deepEqual([back.state, back.must, back.news.acts], ['ok', false, 1]);
  assert.equal((await t.call('bo', 'POST', '/api/trust/seen', { what: 'acts' })).body.news.acts, 0);
});
