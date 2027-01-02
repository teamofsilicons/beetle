// A copy of one's data, and leaving: what is in it, what goes, what stays, and when.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { startTrust } from './standins/trust.js';

const DAY = 86400e3;
const SECRET = 'whsec_test';
let t; let my; let leave; let clean; let trust; let acts; let auth; let phone; let calllog; let blocks; let rail; let people; let cid;
const wait = async (ok) => { for (let i = 0; i < 60 && !(await ok()); i += 1) await new Promise((r) => { setTimeout(r, 50); }); assert.ok(await ok()); };
const here = (...p) => path.join(t.data, ...p);
const known = (f) => people.forget || f !== 'people.json';                    // until people.js can forget somebody (docs/trust.md, "The hooks")
const everywhere = (word) => fs.readdirSync(t.data, { recursive: true }).filter((f) => { const p = here(f); return f.includes(word) || (fs.statSync(p).isFile() && fs.readFileSync(p, 'utf8').includes(word)); });
before(async () => {
  t = await startTrust({ people: ['ana', 'bo', 'cy', 'dee', 'eve', 'fay'], settings: { BEETLE_ACCOUNTS_HOOK_SECRET: SECRET } });
  [my, leave, clean, trust, acts, auth, phone, calllog, blocks, rail, people] = await Promise.all(['my-data', 'trust-leave', 'trust-clean', 'trust', 'trust-acts', 'auth', 'phone', 'calllog', 'trust-blocks', 'rail', 'people'].map(t.mod));
  await t.welcome('ana', 'bo', 'cy', 'eve', 'fay');
  cid = t.dm.direct('c:bo');
  t.dm.say(cid, 'c:bo', 'Lunch at noon?');
  t.dm.say(cid, 'c:ana', 'Yes, at mine');
  await t.call('ana', 'PUT', `/api/chats/${encodeURIComponent(cid)}/chat/draft?account=c%3Aana`, { change: 'change-0001', version: '', draft: { text: 'And bring the' } });
  t.silicon('pebble', { owner: 'c:ana', guests: ['c:bo'] });
  t.silicon('nova', { owner: 'c:bo', guests: ['c:ana', 'c:cy'] });
  t.ring.calls = [{ ringid: 'call-1', state: 'ended', created_at: '2027-01-01T10:00:00Z', participants: [{ id: 'c:ana' }, { id: 'c:bo' }] }];
  t.ring.said['call-1'] = [{ seq: 1, from: 'c:bo', text: 'Can you hear me?' }];
  await t.call('ana', 'PUT', '/api/phone/devices/phone-00000001', { platform: 'ios', name: 'My phone', token: 'a1'.repeat(32) });
  const phones = here('records', 'phones', fs.readdirSync(here('records', 'phones')).find((f) => f.includes('ana')));
  const kept = JSON.parse(fs.readFileSync(phones, 'utf8'));
  kept.devices['phone-00000001'].machine = 'c3'.repeat(32);                    // the mark of a device: kept, and given to nobody
  fs.writeFileSync(phones, JSON.stringify(kept));
  await t.call('ana', 'PUT', '/api/blocks/c%3Acy');
});
after(() => t.stop());
const post = (who, at, body, headers) => t.call(who, 'POST', at, body, headers);

test('a copy: made in the background, whole, readable by another app, and for its person only', async () => {
  const first = (await t.call('ana', 'GET', '/api/my-data')).body;
  assert.equal(first.copy.state, 'none');
  assert.equal((await post('ana', '/api/my-data/copy')).body.copy.state, 'making');
  await my.done(t.uuids.ana);
  const { copy } = (await t.call('ana', 'GET', '/api/my-data')).body;
  assert.equal(copy.state, 'ready');
  assert.ok(Date.parse(copy.until) - Date.now() > 6.9 * DAY);
  const r = await t.call('ana', 'GET', copy.file);
  assert.match(r.headers.get('content-disposition'), /beetle-c-ana-\d{4}-\d\d-\d\d\.zip/);
  assert.equal(r.body.length, copy.size);
  const zip = here('copy.zip');
  fs.writeFileSync(zip, r.body);
  const out = here('unzipped');
  execFileSync('unzip', ['-q', zip, '-d', out]);
  const read = (f) => fs.readFileSync(path.join(out, f), 'utf8');
  const files = fs.readdirSync(out, { recursive: true }).filter((f) => fs.statSync(path.join(out, f)).isFile());
  for (const f of files.filter((x) => x.endsWith('.json'))) JSON.parse(read(f));
  const chat = files.find((f) => /^chats\/\d+-bo/.test(f));
  assert.deepEqual(JSON.parse(read(chat)).messages.map((m) => m.text), ['Yes, at mine', 'Lunch at noon?']);
  assert.equal(JSON.parse(read(chat)).not_sent_yet.text, 'And bring the');
  assert.match(read(files.find((f) => f.startsWith('calls/said/'))), /Can you hear me/);
  assert.equal(JSON.parse(read('blocked.json'))[0].id, 'c:cy');
  assert.equal(JSON.parse(read('how-you-use-beetle.json')).account, t.uuids.ana);
  assert.equal(JSON.parse(read('account.json')).age.ok, true);
  assert.ok('birthday' in JSON.parse(read('account.json')));
  assert.equal(JSON.parse(read('silicons/pebble/settings.json')).id, 'si:pebble');
  assert.ok(files.includes('silicons/pebble/log.txt'));
  for (const p of copy.parts) assert.ok(read('README.md').includes(p.file) && !p.note, `${p.file} ${p.note || ''}`);
  const all = files.map(read).join('\n');
  for (const no of ['a1a1a1a1a1', 'c3c3c3c3c3', t.sids.ana, 'access_token', 'ring-ana']) assert.ok(!all.includes(no), no);
  assert.match(all, /My phone/);
  assert.ok(!files.some((f) => f.includes('nova/')), 'a silicon shared with them is its owner’s');
  assert.equal((await t.call('bo', 'GET', copy.file)).status, 404);
  assert.equal((await t.call(null, 'GET', copy.file)).status, 401);
});

test('a copy is there for seven days, and three may be made in a day', async () => {
  assert.equal(my.sweep(Date.now() + 6.9 * DAY), 0);
  assert.equal(my.sweep(Date.now() + 7.1 * DAY), 1);
  assert.ok(!fs.existsSync(here('trust/copies', `${t.uuids.ana}.zip`)));
  for (let i = 0; i < 2; i += 1) { await post('ana', '/api/my-data/copy'); await my.done(t.uuids.ana); }
  assert.equal((await post('ana', '/api/my-data/copy')).status, 429);
  await t.call('ana', 'DELETE', '/api/my-data/copy');
  assert.equal((await t.call('ana', 'GET', '/api/my-data')).body.copy.state, 'none');
});

test('leaving: confirmed with one’s id, nothing runs, and until the day it can be taken back', async () => {
  const { leave: l } = (await t.call('ana', 'GET', '/api/my-data')).body;
  assert.deepEqual([l.days, l.confirm, l.silicons.map((s) => s.id)], [14, 'c:ana', ['si:pebble']]);
  assert.equal((await post('ana', '/api/my-data/leave', { confirm: 'yes' })).status, 400);
  const { leaving } = (await post('ana', '/api/my-data/leave', { confirm: 'c:ana' })).body;
  assert.ok(Math.abs(Date.parse(leaving.on) - Date.now() - 14 * DAY) < 5000);
  assert.equal(trust.state({ account: { id: 'c:ana', uuid: t.uuids.ana } }, { headers: {} }).state, 'leaving');
  assert.equal((await t.call('ana', 'GET', '/api/rail')).body.error.code, 'account_leaving');
  assert.throws(() => acts.mayRun({ handle: 'pebble', owner: 'c:ana', ownerUuid: t.uuids.ana }));
  assert.equal((await post('ana', '/api/my-data/copy')).status, 429, 'the copy is still open to them');
  await leave.sweep();
  assert.ok(fs.existsSync(here('homes/c_ana/silicons/pebble')));
  assert.equal((await t.call('ana', 'DELETE', '/api/my-data/leave')).body.leaving, null);
  assert.equal((await t.call('ana', 'GET', '/api/rail')).status, 200);
});

test('what an organization has to settle first is said before anything happens', async () => {
  leave.guard((s) => (s.account.id === 'c:eve' ? { code: 'only_owner', message: 'Acme has no other owner.', hint: 'Hand it on first.' } : null));
  assert.equal((await t.call('eve', 'GET', '/api/my-data')).body.leave.blocked.code, 'only_owner');
  assert.deepEqual([(await post('eve', '/api/my-data/leave', { confirm: 'c:eve' })).status, leave.list().length], [409, 0]);
});

test('on the day all of it goes, everywhere; what is other people’s stays', async () => {
  let told = null;
  leave.also((a) => { told = a; });
  calllog.add?.('c:ana', { at: new Date().toISOString(), with: 'c:bo' });
  await t.call('ana', 'GET', '/api/rail');
  await post('ana', '/api/my-data/leave', { confirm: 'c:ana' });
  const real = Date.now;
  leave.hold(t.uuids.ana, { words: 'The police of Bengaluru, letter 12/2027', by: { id: 'c:team' } });
  assert.equal((await leave.sweep(real() + 15 * DAY)).gone, 0, 'held: an authority asked');
  leave.hold(t.uuids.ana, { on: false });
  const done = await leave.sweep(real() + 15 * DAY);
  assert.deepEqual(done, { gone: 1, waits: 0 });
  assert.deepEqual(told, { uuid: t.uuids.ana, id: 'c:ana', why: 'asked' });
  assert.equal(t.dm.convs.get(cid).draft.message_content, '', 'what wasn’t sent is cleared at Silicon DM');
  const left = everywhere('c:ana').concat(everywhere('c_ana'), everywhere(t.uuids.ana), everywhere('a1a1a1a1a1')).filter((f) => !/^(unzipped|copy\.zip)/.test(f));
  assert.deepEqual([...new Set(left)].filter(known), [`trust/gone/${t.uuids.ana}.json`]);
  assert.ok(!fs.existsSync(here('records/silicons/pebble')) && !fs.existsSync(here('homes/c_ana')));
  assert.deepEqual(fs.readdirSync(here('trash')), [], 'nor in the trash');
  assert.deepEqual(JSON.parse(fs.readFileSync(here('records/silicons/nova/spec.json'), 'utf8')).guests, ['c:cy']);
  assert.equal((await t.call('ana', 'GET', '/api/trust')).status, 401);
  await leave.sweep(real() + 179 * DAY);
  assert.ok(fs.existsSync(here('trust/gone', `${t.uuids.ana}.json`)));
  await leave.sweep(real() + 181 * DAY);
  assert.deepEqual(everywhere('c:ana').filter((f) => known(f) && !/^(unzipped|copy\.zip)/.test(f)), []);
});

test('what wasn’t sent is cleared before somebody who leaves signs out of the last place; of nobody else, and a chat that fails holds nothing up', async () => {
  const [one, two] = ['trip-one', 'trip-two'];
  for (const at of [one, two]) t.dm.group(at, at, ['c:eve', 'c:bo']);
  const draft = (at) => t.dm.convs.get(at).draft?.message_content;
  const write = async (at, text) => assert.equal((await t.call('eve', 'PUT', `/api/chats/${encodeURIComponent(at)}/chat/draft?account=c%3Aeve`, { change: `change-${text.length}-${at.length}`, version: '', draft: { text } })).status, 200);
  await write(one, 'Dear Bo'); await write(two, 'Dear Dee, and');
  const eve = () => auth.signIns().find((s) => s.account.id === 'c:eve');
  await leave.signingOut([eve()]);
  assert.equal(draft(one), 'Dear Bo', 'they aren’t leaving');
  await leave.begin({ id: 'c:eve', uuid: t.uuids.eve }, 'asked', Date.now() + 14 * DAY);
  assert.equal(draft(one), 'Dear Bo', 'until the day everything is still there');
  t.dm.fail = (method, at) => (method === 'PUT' && at.includes(encodeURIComponent(two)) && at.endsWith('/draft') ? { status: 500, code: 'broken', message: 'No.' } : null);
  assert.equal((await post('eve', '/api/auth/logout')).status, 200);
  t.dm.fail = null;
  assert.deepEqual([draft(one), draft(two), eve()], ['', 'Dear Dee, and', undefined]);
  assert.equal((await leave.sweep(Date.now() + 15 * DAY)).gone, 1, 'and without a sign-in the rest goes all the same');
});

test('found to be under 18 with things here: two weeks for a copy, then nothing but the mark', async () => {
  trust.pretend({ id: 'c:fay', uuid: t.uuids.fay }, null, true);
  t.silicon('wren', { owner: 'c:fay' });
  const body = (await post('fay', '/api/trust/age', { birth: `${new Date().getFullYear() - 16}-01-01` })).body;
  for (const seen of [body, (await t.call('fay', 'GET', '/api/trust')).body, (await t.call('fay', 'GET', '/api/trust')).body]) {
    assert.deepEqual([seen.state, seen.words.copy, seen.words.out, !!seen.words.button], ['away', 'Get a copy', 'Sign out', false]);
    assert.ok(Math.abs(Date.parse(seen.on) - Date.now() - 14 * DAY) < 5000 && seen.words.text.includes(String(new Date(seen.on).getUTCFullYear())), 'the day, every time');
    assert.ok(seen.words.slip.includes('c:fay'));
  }
  assert.equal((await t.call('fay', 'GET', '/api/rail')).body.error.code, 'too_young');
  assert.equal((await post('fay', '/api/my-data/copy')).body.copy.state, 'making');
  await my.done(t.uuids.fay);
  assert.equal((await t.call('fay', 'DELETE', '/api/my-data/leave')).status, 409, 'not theirs to stop');
  let told = null;
  leave.also((a) => { told = a; });
  assert.equal((await leave.sweep(Date.now() + 15 * DAY)).gone, 1);
  assert.deepEqual(told, { uuid: t.uuids.fay, id: 'c:fay', why: 'age' }, 'an organization keeps nothing of them either, so it has to hear why');
  assert.ok(trust.isAway({ uuid: t.uuids.fay, id: 'c:fay' }) && !trust.isAway({ uuid: t.uuids.bo, id: 'c:bo' }));
  assert.deepEqual([...everywhere('c:fay'), ...everywhere(t.uuids.fay), ...everywhere('wren')].filter(known), []);
  assert.equal(trust.state({ account: { id: 'c:fay', uuid: t.uuids.fay } }, { headers: {} }).state, 'away');
});

test('Silicon Accounts says an account is gone: signed, once, and it goes at once', async () => {
  const event = JSON.stringify({ event_id: 'ev-1', type: 'account.deleted', occurred_at: new Date().toISOString(), data: { uuid: t.uuids.cy, membership_id: 'm-1' } });
  const at = Math.floor(Date.now() / 1000);
  const sign = (body, time = at, key = SECRET) => ({ 'Content-Type': 'application/json', 'X-Accounts-Timestamp': String(time), 'X-Accounts-Signature': `v1=${crypto.createHmac('sha256', key).update(`${time}.${body}`).digest('hex')}` });
  const send = (body, headers) => t.call(null, 'POST', '/api/hooks/accounts', body, headers);
  assert.equal((await send(event, {})).status, 401);
  assert.equal((await send(event, sign(event, at, 'other'))).status, 401);
  assert.equal((await send(event, sign(event, at - 3600))).status, 401, 'an old one sent again');
  assert.equal((await send(event.replace('ev-1', 'ev-2'), sign(event))).status, 401);
  assert.ok(fs.existsSync(here('trust/people', `${t.uuids.cy}.json`)));
  assert.deepEqual((await send(event, sign(event))).body, { ok: true });
  assert.deepEqual((await send(event, sign(event))).body, { ok: true, again: true });
  await wait(() => !fs.existsSync(here('trust/people', `${t.uuids.cy}.json`)) && !leave.list().length);
  assert.equal(auth.signIns().filter((s) => s.account.uuid === t.uuids.cy).length, 0);
  const other = event.replace('ev-1', 'ev-3').replace('account.deleted', 'account.renamed');
  assert.equal((await send(other, sign(other))).status, 200, 'one it has no use for is taken all the same');
});

test('what is kept for a time only goes when it is over', async () => {
  const day = (n) => Date.now() - n * DAY;
  for (const n of [`old-${day(31)}`, `old-${day(31)}-record`, `new-${day(29)}`]) fs.mkdirSync(here('trash', n), { recursive: true });
  const log = here('records/computers/c_bo/log.jsonl');
  fs.mkdirSync(path.dirname(log), { recursive: true });
  fs.writeFileSync(log, [400, 300].map((n) => `${JSON.stringify({ at: new Date(day(n)).toISOString(), what: `${n}` })}\n`).join(''));
  const month = (n) => `log-${new Date(day(n)).toISOString().slice(0, 7)}.jsonl`;
  const team = here('records/admin');
  fs.mkdirSync(team, { recursive: true });
  for (const n of [430, 300, 0]) fs.writeFileSync(path.join(team, month(n)), '{}\n');
  const old = () => fs.readdirSync(here('trash')).filter((n) => n.startsWith('old-')).length;
  await clean.sweep();
  assert.equal(old(), 2, 'what lay there before this first ran counts its thirty days from then');
  assert.deepEqual(fs.readdirSync(team).sort(), [month(300), month(0)].sort(), 'and the team’s log goes by whole months, after a year');
  const first = JSON.parse(fs.readFileSync(here('trust/cleaning.json'), 'utf8')).since;
  assert.ok(Math.abs(Date.parse(first) - Date.now()) < 600e3);
  fs.writeFileSync(here('trust/cleaning.json'), JSON.stringify({ since: new Date(day(200)).toISOString() }));
  await clean.sweep();
  assert.deepEqual(fs.readdirSync(here('trash')), [`new-${/new-(\d+)/.exec(fs.readdirSync(here('trash'))[0])[1]}`]);
  assert.ok(!/"400"/.test(fs.readFileSync(log, 'utf8')) && /"300"/.test(fs.readFileSync(log, 'utf8')));
});
