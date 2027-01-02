// The birth date comes from Silicon Accounts: what it says was really given decides, whatever it makes up counts for nothing. Of
// somebody of 18 and over the day and the month stay, the year nowhere (trust.js `told`, auth.js `onSaid`).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { startTrust } from './standins/trust.js';

let t; let auth; let trust; let leave;
const SAID = new Map();                    // what Silicon Accounts says: handle -> { dob, dob_given }
before(async () => {
  t = await startTrust({ people: ['owner', 'ana', 'bo', 'cy', 'dee', 'eve', 'fay'], settings: { BEETLE_INTERFACE_ID: 'beetle-test' } });
  t.accounts.answer = (b) => {
    const who = b.code || String(b.refresh_token).split(':')[1];
    const a = t.dm.accounts.get(`c:${who}`);
    return a ? { account: { uuid: a.uuid, id: a.id, kind: 'carbon', display_name: a.display_name, timezone: 'Asia/Kolkata', ...SAID.get(who) }, refresh_token: `rt:${who}:${Math.random()}`, apps: { dm: { access_token: `dm-${who}` } } } : null;
  };
  [auth, trust, leave] = await Promise.all(['auth', 'trust', 'trust-leave'].map(t.mod));
});
after(() => t.stop());
const years = (n) => `${new Date().getFullYear() - n}-01-01`;
// Signs in as somebody does, and answers what the app asks first.
async function signIn(who) {
  const state = new URL(auth.interfaceStart('https://beetle.test')).searchParams.get('state');
  const cookies = [];
  await auth.interfaceCallback({ state, code: who }, { setHeader: (_, v) => cookies.push(...[].concat(v)) }, true);
  t.sids[who] = /beetle_sid=([a-f0-9]{48})/.exec(cookies.join(';'))[1];
  return t.call(who, 'GET', '/api/trust');
}
const everything = () => fs.readdirSync(t.data, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => fs.readFileSync(path.join(f.parentPath ?? f.path, f.name), 'utf8')).join('\n');
const fresh = (...who) => { for (const w of who) trust.pretend({ id: `c:${w}`, uuid: t.uuids[w] }, null); };

test('a date that was really given, 18 or older: nobody is asked, and only that it is so and the birthday are kept', async () => {
  fresh('bo');
  SAID.set('bo', { dob: '1987-06-05', dob_given: true });
  const { body } = await signIn('bo');
  assert.deepEqual([body.state, body.next, body.must], ['ok', 'terms', true], 'the terms come first');
  const { age } = trust.get(t.uuids.bo);
  assert.deepEqual([age.ok, age.by, Object.keys(age).sort()], [true, 'accounts', ['at', 'by', 'ok']]);
  assert.ok(!/1987|dob/.test(everything()), 'the year is in no file');
  const mine = (await t.call('bo', 'GET', '/api/my-data')).body;
  assert.ok(!/1987|dob/.test(JSON.stringify([body, (await t.call('bo', 'GET', '/api/me')).body, mine])), 'and in no answer');
  assert.ok(!/06-05/.test(JSON.stringify([body, (await t.call('bo', 'GET', '/api/me')).body])), 'the birthday is in their data, and in no other answer');
  assert.deepEqual([mine.birthday.day, trust.birthdayOf({ uuid: t.uuids.bo })], ['06-05', '06-05']);
  const files = fs.readdirSync(t.data, { recursive: true, withFileTypes: true }).filter((f) => f.isFile() && fs.readFileSync(path.join(f.parentPath ?? f.path, f.name), 'utf8').includes('06-05'));
  assert.deepEqual(files.map((f) => f.name), [`${t.uuids.bo}.json`], 'and in one file only, their own');
});

test('a birthday: it follows a correction, a work account has it too, it goes with the account, and off means gone', async () => {
  const account = { id: 'c:bo', uuid: t.uuids.bo, timezone: 'Asia/Kolkata' };
  await trust.told(account, { dob: '1987-06-15', dob_given: true });
  assert.equal(trust.birthdayOf(account), '06-15');
  assert.equal(trust.birthdayOf({ uuid: t.uuids.dee }), null, 'nobody knows it yet');
  const work = { id: 'c:bo.acme', uuid: t.uuidOf('c:bo.acme') };
  assert.ok(trust.follow(work, account));
  assert.deepEqual([trust.passed(work), trust.birthdayOf(work)], [true, '06-15']);
  trust.forget(work.uuid, work.id);
  assert.equal(trust.birthdayOf(work), null);
  // Off: it goes, and the next sign-in doesn't bring it back. On again: the next date counts, or the one they give.
  trust.celebrate(account, false);
  await trust.told(account, { dob: '1987-06-05', dob_given: true });
  assert.deepEqual([trust.birthdayOf(account), trust.celebrates(account), (await t.call('bo', 'GET', '/api/my-data')).body.birthday], [null, false, null]);
  assert.ok(!/06-05/.test(everything()));
  for (const day of ['02-30', '13-01', '1987-06-05', '', undefined, null, 605]) assert.throws(() => trust.setBirthday(account, day), { status: 400 }, `${day}`);
  trust.setBirthday(account, '02-29');
  assert.equal(trust.birthdayOf(account), '02-29');
  assert.throws(() => trust.setBirthday({ id: 'c:nobody', uuid: t.uuidOf('c:nobody') }, '03-04'), { code: 'age_first' });
  trust.celebrate(account, false);
  trust.celebrate(account, true);
  assert.deepEqual([trust.birthdayOf(account), trust.celebrates(account)], [null, true], 'nobody knows it yet');
  await trust.told(account, { dob: '1987-06-05', dob_given: true });
  assert.equal(trust.birthdayOf(account), '06-05');
  trust.celebrate(account, true);
  assert.equal(trust.birthdayOf(account), '06-05', 'on twice changes nothing');
});

test('the step says why it asks, and to a work account nothing of silicons of its own', async () => {
  fresh('eve');
  const why = (id) => trust.state({ account: { id, uuid: t.uuids.eve } }, { headers: { 'beetle-knows': 'trust' } }).words.why;
  assert.match(why('c:eve').text, /festive for you, and your own silicons know about it\. You can turn/);
  assert.match(why('c:eve.acme').text, /festive for you\. You can turn/);
  assert.deepEqual(Object.keys(why('c:eve')), ['link', 'text']);
});

test('a made-up date, or an older Silicon Accounts that says nothing of it: Beetle’s own step, as ever', async () => {
  for (const [who, said] of [['cy', { dob: years(18), dob_given: false }], ['dee', { dob: years(12) }], ['eve', {}]]) {
    fresh(who);
    SAID.set(who, said);
    const { body } = await signIn(who);
    assert.deepEqual([body.state, body.next], ['ok', 'age'], who);
    assert.equal((await t.call(who, 'POST', '/api/trust/age', { birth: '1990-03-04' })).body.next, 'terms');
    assert.deepEqual([trust.get(t.uuids[who]).age.by, trust.birthdayOf({ uuid: t.uuids[who] })], ['date', '03-04']);
  }
  assert.ok(!everything().includes(years(12)));
});

test('a given date under 18: turned away as by Beetle’s own step, and signed out', async () => {
  fresh('ana');
  SAID.set('ana', { dob: years(15), dob_given: true });
  const no = await signIn('ana');
  assert.deepEqual([no.status, no.body.state, no.body.must], [200, 'away', true]);
  assert.ok(no.body.keep && no.body.words.button && !/\{\w+\}/.test(JSON.stringify(no.body.words)));
  assert.match(no.body.words.text, /in your Silicon Account\. Beetle hasn’t kept it/, 'their account has the date, so the page doesn’t say that nobody does');
  const [, whom] = /Write to \[(\w+)\] with your id, c:ana/.exec(no.body.words.slip);
  assert.match(no.body.words.links[whom], /^mailto:.+@/, 'and there is somebody to write to');
  assert.equal((await t.call('ana', 'GET', '/api/trust')).status, 401);
  for (let i = 0; i < 40 && leave.list().length; i += 1) await new Promise((r) => { setTimeout(r, 100); });
  assert.ok(!everything().includes(years(15)));
  assert.equal(trust.get(t.uuids.ana), null);
  // Silicon Accounts corrected the date: that is followed.
  SAID.set('ana', { dob: years(30), dob_given: true });
  assert.deepEqual([(await signIn('ana')).body.next, trust.get(t.uuids.ana).age.by], ['terms', 'accounts']);
});

test('who was turned away by what they said here isn’t let in by another date elsewhere, until our team believes them', async () => {
  fresh('fay');
  SAID.set('fay', { dob: years(18), dob_given: false });
  await signIn('fay');
  assert.equal((await t.call('fay', 'POST', '/api/trust/age', { birth: years(14) })).body.state, 'away');
  SAID.set('fay', { dob: years(40), dob_given: true });
  assert.equal((await signIn('fay')).body.state, 'away');
  trust.believe('c:fay');
  assert.equal((await signIn('fay')).body.next, 'terms');
});

test('a date that turns out to be under 18 later: two weeks for who has things here; a correction keeps them', async () => {
  const account = { id: 'c:bo', uuid: t.uuids.bo, timezone: 'Asia/Kolkata' };
  t.silicon('nova', { owner: 'c:bo' });
  await trust.told(account, { dob: years(16), dob_given: true });
  assert.deepEqual(leave.list().map((l) => [l.id, l.why]), [['c:bo', 'age']]);
  assert.equal(trust.birthdayOf(account), null, 'nothing of somebody under 18 is kept');
  assert.equal(trust.state({ account }, { headers: {} }).state, 'away');
  await trust.told(account, { dob: years(16), dob_given: true });
  assert.equal(leave.list().length, 1, 'said twice is the same');
  await trust.told(account, { dob: years(26), dob_given: true });
  assert.equal(leave.list().length, 0);
  assert.equal(trust.state({ account }, { headers: {} }).state, 'ok');
  // The same when our team believes them.
  await trust.told(account, { dob: years(16), dob_given: true });
  assert.ok(trust.believe(t.uuids.bo));
  assert.equal(leave.list().length, 0, 'what they have here stays');
});

test('nothing odd is taken for a date', async () => {
  fresh('eve');
  const account = { id: 'c:eve', uuid: t.uuids.eve };
  for (const said of [undefined, {}, { dob: null, dob_given: true }, { dob: 'x', dob_given: true }, { dob: '1990-02-31', dob_given: true }, { dob: '1990-02-03', dob_given: 'true' }, { dob: '1990-02-03', dob_given: 1 }]) await trust.told(account, said);
  assert.equal(trust.get(t.uuids.eve)?.age?.ok === true, false);
});
