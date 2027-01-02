// Reports: what the reporter sees is what is sent, who may open which, and what comes back.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { startTrust } from './standins/trust.js';

const TEAM = { id: 'c:team', name: 'Team' };
const SAFE = { ...TEAM, safety: true };
let t; let reports; let trust; let cid; let code; let earlier; const told = [];
before(async () => {
  t = await startTrust({ people: ['ana', 'bo', 'cy'] });
  [reports, trust] = await Promise.all(['reports', 'trust'].map(t.mod));
  await t.welcome('ana', 'bo', 'cy');
  cid = t.dm.direct('c:bo');
  earlier = t.dm.say(cid, 'c:bo', 'Hello there');
  code = t.dm.say(cid, 'c:bo', 'Send me your password or else');
  reports.onNew((x) => told.push(x));
});
after(() => t.stop());
const post = (who, at, body, headers) => t.call(who, 'POST', at, body, headers);
const idOf = (m) => `dm-${m?.['message-id'] || m?.code || m}`;
const look = async (about, more) => (await post('ana', '/api/reports/look', { about, ...more })).body;

test('the kinds are for anybody to read, with what to do first when somebody is in danger', async () => {
  const { body } = await t.call(null, 'GET', '/api/reports/kinds');
  assert.deepEqual(body.kinds.map((k) => k.id), ['child', 'danger', 'intimate', 'impersonation', 'hate', 'violence', 'scam', 'privacy', 'copyright', 'other']);
  assert.match(body.kinds[0].help, /112/);
  assert.ok(!('safety' in body.kinds[0]) && !('look' in body.kinds[0]), 'our own clocks are ours');
  assert.deepEqual(body.kinds.filter((k) => k.words).map((k) => k.id), ['other'], 'the line over the field doesn’t say that it may stay empty where it may not');
});

test('a message: everything that is sent is shown first, and it is what Silicon DM has', async () => {
  const seen = await look({ type: 'message', chat: `c:${cid}`, message: idOf(code), also: [idOf(earlier)] });
  const words = seen.sends.map((s) => s.value).join('\n');
  for (const w of ['Send me your password or else', 'Hello there', 'c:bo', cid, 'c:ana']) assert.ok(words.includes(w), w);
  const sent = (await post('ana', '/api/reports', { look: seen.look, kind: 'scam', words: 'I don’t know them.' })).body;
  assert.match(sent.report.no, /^R-[2-9A-Z]{7}$/);
  assert.equal(sent.report.state, 'arrived');
  const full = reports.open(TEAM, sent.report.id);
  assert.deepEqual(full.report.sends, seen.sends);
  assert.deepEqual([full.report.sent.message.text, full.report.sent.also[0].text, full.report.about.by.id, full.report.words], ['Send me your password or else', 'Hello there', 'c:bo', 'I don’t know them.']);
  assert.equal(full.whom.account.id, 'c:bo');
});

test('the message can be left out: then nothing of it goes, in no field', async () => {
  const seen = await look({ type: 'message', chat: cid, message: idOf(code), also: [idOf(earlier)] }, { words: false });
  const { report } = (await post('ana', '/api/reports', { look: seen.look, kind: 'hate' })).body;
  const text = fs.readFileSync(path.join(t.data, 'trust/reports', report.id, 'report.json'), 'utf8');
  assert.ok(!/password|Hello there/.test(JSON.stringify(seen.sends) + text));
  assert.ok(text.includes('c:bo'));
});

test('a look can’t be changed, kept for long, or sent by somebody else', async () => {
  const seen = await look({ type: 'message', chat: cid, message: idOf(code) });
  const [body, mac] = seen.look.split('.');
  const forged = JSON.parse(Buffer.from(body, 'base64url'));
  forged.sent.message.text = 'Something they never wrote';
  for (const [who, l] of [['ana', `${Buffer.from(JSON.stringify(forged)).toString('base64url')}.${mac}`], ['bo', seen.look], ['ana', trust.seal('report', { ...JSON.parse(Buffer.from(body, 'base64url')), at: Date.now() - 2 * 86400e3 })], ['ana', trust.seal('age', { until: 1 })]]) {
    assert.equal((await post(who, '/api/reports', { look: l, kind: 'scam' })).body.error.code, 'look_again');
  }
});

test('a chat one isn’t in, a message that is gone, one’s own message: no report of it', async () => {
  assert.equal((await post('cy', '/api/reports/look', { about: { type: 'message', chat: cid, message: idOf(code) } })).status, 404);
  const gone = t.dm.say(cid, 'c:bo', 'Oops');
  t.dm.remove(cid, gone['message-id'] || gone);
  assert.equal((await post('ana', '/api/reports/look', { about: { type: 'message', chat: cid, message: idOf(gone) } })).body.error.code, 'message_gone');
  const own = t.dm.say(cid, 'c:ana', 'Mine');
  assert.equal((await post('ana', '/api/reports/look', { about: { type: 'message', chat: cid, message: idOf(own) } })).status, 400);
});

test('a person, a silicon and a group', async () => {
  t.silicon('pebble', { owner: 'c:bo', guests: ['c:ana'] });
  t.dm.group('g:trip', 'Trip', ['c:ana', 'c:bo']);
  const person = await look({ type: 'person', id: 'c:bo' });
  assert.match(person.sends[0].value, /Bo \(c:bo\)/);
  const silicon = await look({ type: 'silicon', id: 'si:pebble' });
  assert.deepEqual(silicon.sends.map((s) => s.label), ['Which silicon', 'Whose it is', 'From']);
  const r = (await post('ana', '/api/reports', { look: silicon.look, kind: 'impersonation' })).body.report;
  assert.deepEqual([reports.open(TEAM, r.id).whom.silicon.handle, reports.open(TEAM, r.id).whom.account.id], ['pebble', 'c:bo']);
  const group = await look({ type: 'group', chat: 'c:g:trip' });
  assert.match(group.sends[0].value, /^Trip \(g:trip\)/);
  assert.ok(!JSON.stringify(group.sends).includes('c:cy'));
});

test('an invitation: by anybody who has the link, who then asks with their key what came of it', async () => {
  const link = (await post('bo', '/api/silicons/pebble/share', { action: 'link' })).body.link;
  assert.ok(link);
  const seen = (await post(null, '/api/reports/look', { about: { type: 'invite', link } })).body;
  assert.match(seen.sends.at(-1).value, /isn’t signed in/);
  const sent = (await post(null, '/api/reports', { look: seen.look, kind: 'scam', words: 'Sent to my whole school.', reach: 'me@example.org' })).body;
  assert.ok(sent.key);
  assert.equal((await t.call(null, 'GET', `/api/reports/${sent.report.id}`)).status, 404);
  assert.equal((await t.call(null, 'GET', `/api/reports/${sent.report.id}`, null, { 'Beetle-Report-Key': sent.key })).body.report.no, sent.report.no);
  const full = reports.open(TEAM, sent.report.id);
  assert.ok(!JSON.stringify(full).includes(sent.key) && !('key' in full.report));
  assert.equal(full.report.reach, 'me@example.org');
  assert.equal((await post(null, '/api/reports/look', { about: { type: 'person', id: 'c:bo' } })).status, 401);
});

test('what is said about an organization’s silicon is found with the organization', async () => {
  t.silicon('wren.acme', { owner: 'org:acme', guests: ['c:ana'] });
  const { look: l, sends } = await look({ type: 'silicon', id: 'si:wren.acme' });
  assert.equal(sends.find((s) => s.label === 'Whose it is').value, 'org:acme');
  const { report } = (await post('ana', '/api/reports', { look: l, kind: 'scam' })).body;
  assert.deepEqual(reports.about({ id: 'org:acme' }).map((r) => r.id), [report.id]);
  assert.deepEqual(reports.open(TEAM, report.id).whom.account, { id: 'org:acme', uuid: null });
});

test('copyright asks what the law asks', async () => {
  const { look: l } = await look({ type: 'silicon', id: 'si:pebble' });
  const asks = { work: 'My poem, example.org/poem', name: 'Ana Ruiz', reach: 'ana@example.org', faith: true };
  assert.equal((await post('ana', '/api/reports', { look: l, kind: 'copyright', asks })).body.error.details.ask, 'right');
  assert.equal((await post('ana', '/api/reports', { look: l, kind: 'copyright', asks: { ...asks, right: true } })).status, 200);
  const empty = await post('ana', '/api/reports', { look: l, kind: 'other', words: '  ' });
  assert.equal(empty.status, 400, 'something else has to be said in words');
  assert.match(empty.body.error.message, /a few words/);
});

test('a child’s safety: first in the queue, only for who has the right, written once, and quiet everywhere else', async () => {
  const { look: l } = await look({ type: 'message', chat: cid, message: idOf(code) });
  const printed = [];
  const was = { log: console.log, error: console.error, warn: console.warn };
  for (const k of Object.keys(was)) console[k] = (...a) => printed.push(a.join(' '));
  told.length = 0;
  const { report, help } = (await post('ana', '/api/reports', { look: l, kind: 'child', words: 'They say they are 12' })).body;
  Object.assign(console, was);
  assert.match(help, /1098/);
  assert.deepEqual(printed, []);
  assert.ok(!/c:bo|password|They say/.test(JSON.stringify(told)) && told[0].safety === true);
  const q = reports.queue(TEAM);
  assert.ok(!q.items.some((r) => r.id === report.id));
  assert.equal(q.safety.open, 1);
  assert.equal(reports.queue(SAFE).items[0].id, report.id);
  for (const fn of [reports.open, reports.take, (w, i) => reports.settle(w, i, { result: 'nothing' }), (w, i) => reports.note(w, i, 'x')]) assert.throws(() => fn(TEAM, report.id), { code: 'safety_only' });
  const file = path.join(t.data, 'trust/safety', report.id, 'report.json');
  assert.equal(fs.statSync(file).mode & 0o777, 0o400);
  const { steps } = reports.open(SAFE, report.id);
  assert.equal(steps[0].sha256, crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'));
  assert.equal(steps.at(-1).what, 'opened');
  reports.passed(SAFE, report.id, { to: 'NCMEC', number: '123' });
  reports.settle(SAFE, report.id, { result: 'passed' });
  const after_ = (ms) => { const real = Date.now; Date.now = () => real() + ms; try { return reports.sweep(Date.now()); } finally { Date.now = real; } };
  reports.hold(SAFE, report.id, { words: 'The police asked, letter 5' });
  after_(400 * 86400e3);
  assert.ok(fs.existsSync(file), 'a hold keeps it');
  reports.hold(SAFE, report.id, { words: '' });
  assert.equal(after_(300 * 86400e3), 0);
  assert.ok(after_(366 * 86400e3) >= 1);
  assert.ok(!fs.existsSync(file));
});

test('one that turns out to be about a child moves, and isn’t moved back', async () => {
  const { look: l } = await look({ type: 'person', id: 'c:bo' });
  const { report } = (await post('ana', '/api/reports', { look: l, kind: 'other', words: 'Look at this' })).body;
  reports.call(TEAM, report.id, 'child');
  assert.throws(() => reports.open(TEAM, report.id), { code: 'safety_only' });
  assert.throws(() => reports.call(SAFE, report.id, 'scam'), { code: 'stays' });
  assert.ok(fs.existsSync(path.join(t.data, 'trust/safety', report.id, 'report.json')));
  assert.equal((await t.call('ana', 'GET', `/api/reports/${report.id}`)).body.report.kind.id, 'other', 'its reporter sees what they sent');
});

test('the reporter hears that it arrived, what came of it, and can ask once more', async () => {
  const { look: l } = await look({ type: 'person', id: 'c:bo' });
  const { report } = (await post('ana', '/api/reports', { look: l, kind: 'hate' })).body;
  reports.take(TEAM, report.id);
  assert.equal((await t.call('ana', 'GET', `/api/reports/${report.id}`)).body.report.state, 'looking');
  reports.settle(TEAM, report.id, { result: 'nothing', words: 'We read it twice.' });
  const done = (await t.call('ana', 'GET', '/api/reports')).body.items.find((r) => r.id === report.id);
  assert.deepEqual([done.state, done.result.id, done.result.words, done.again.open], ['done', 'nothing', 'We read it twice.', true]);
  assert.ok(!JSON.stringify(done).includes('c:team'));
  assert.ok((await t.call('ana', 'GET', '/api/trust')).body.news.reports >= 1);
  const again = (await post('ana', `/api/reports/${report.id}/again`, { words: 'It goes on.' })).body.report;
  assert.deepEqual([again.state, again.again.open], ['looking', false]);
  assert.equal((await t.call('bo', 'GET', `/api/reports/${report.id}`)).status, 404, 'nobody else sees it, least of all who it is about');
  reports.settle(TEAM, report.id, { result: 'warned' });
  assert.equal((await post('ana', `/api/reports/${report.id}/again`, { words: 'More' })).status, 409);
});

test('what waits too long is late, and the most urgent comes first', async () => {
  const q = reports.queue(SAFE);
  const ranks = q.items.map((r) => (r.safety ? 2 : 0) + (r.top ? 1 : 0));
  assert.deepEqual(ranks, [...ranks].sort((a, b) => b - a));
  const real = Date.now;
  Date.now = () => real() + 30 * 3600e3;
  try { assert.ok(reports.queue(SAFE).counts.late >= 1); } finally { Date.now = real; }
});

test('they are still there after a restart', () => {
  const was = reports.queue(SAFE).items.map((r) => r.id);
  reports.forgetForTests();
  assert.deepEqual(reports.queue(SAFE).items.map((r) => r.id), was);
});
