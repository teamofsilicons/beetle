// How loud an account is (server/notify.js), and what a phone with several accounts is sent (server/phone.js): mute and quiet hours
// for each account, one push token for all of them, and its end with a sign-in. No network: a stand-in takes what Google would.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';

const data = fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-notify-test-'));
const sid = (n) => String(n).repeat(48).slice(0, 48);
const ONE = { uuid: 'u-one', id: 'c:jo', display_name: 'Jo' };
const WORK = { uuid: 'u-work', id: 'c:jo.acme', display_name: 'Jo' };
const ELSE = { uuid: 'u-else', id: 'c:kit', display_name: 'Kit' };
const signIns = { [sid('a')]: ONE, [sid('b')]: WORK, [sid('c')]: ELSE, [sid('d')]: ONE, [sid('e')]: WORK };
fs.writeFileSync(path.join(data, 'sessions.json'), JSON.stringify(Object.fromEntries(Object.entries(signIns).map(([k, account]) => [k, { account, mode: 'interface', tokens: { apps: {} }, created_at: '2027-01-01T00:00:00.000Z' }]))));
Object.assign(process.env, { BEETLE_DATA: data, BEETLE_DEV: '0', ACCOUNTS_API_URL: 'http://127.0.0.1:1', DM_API_URL: 'http://127.0.0.1:1', ORGANIZATIONS_API_URL: 'http://127.0.0.1:1' });

let auth; let notify; let phone; let push; let sealed;
const pushed = [];
before(async () => {
  auth = await import('../server/auth.js');
  notify = await import('../server/notify.js');
  phone = await import('../server/phone.js');
  push = await import('../server/push.js');
  sealed = await import('../server/sealed.js');
  push.standInFor((m) => { pushed.push(m); return 'sent'; });
});
after(() => { push.standInFor(null); fs.rmSync(data, { recursive: true, force: true }); setTimeout(() => process.exit(), 50).unref(); });

const at = (s) => Date.parse(s);
const tick = () => new Promise((r) => { setTimeout(r, 20); });
const session = (k) => auth.sessionFor(sid(k));
const TOKEN = 'token-of-this-phone-aaaaaaaaaaaaaaaaaaaa';
const KEY = Buffer.alloc(32, 7).toString('base64url');
const body = (more = {}) => ({ name: 'Pixel 9', platform: 'android', push: TOKEN, hushes: true, words_key: KEY, can: { notify: true, orgs: true }, ...more });
const tokenOf = (carbon, device) => phone.read(carbon).devices[device]?.push ?? null;
const sent = async (fn) => { await tick(); pushed.length = 0; await fn(); await tick(); return pushed.map((m) => m.data); };
const message = (carbon, n) => phone.onFeed(carbon, {}, { type: 'message', cid: 'c:x::c:y', key: `c:chat${n}`, entry: { id: `dm-${n}`, role: 'other', text: 'Hi', at: new Date(Date.now() + n).toISOString(), from: { id: 'c:x', name: 'X' } } });
const ring = (carbon) => phone.onFeed(carbon, {}, { type: 'call.ring', call: { ringid: 'rg_1', expires_in_ms: 30000, from: { id: 'c:x', name: 'X' } } });

test('a mute holds until its time, and lets calls through unless told not to', () => {
  const now = at('2027-01-04T12:00:00Z');
  assert.deepEqual(notify.now('c:a', now), { muted: false, quiet: false, rings: true });
  notify.change('c:a', { mute: { until: '2027-01-04T13:00:00Z' } }, { at: now });
  assert.deepEqual(notify.now('c:a', now), { muted: true, quiet: false, rings: true });
  assert.equal(notify.changes('c:a', now), 3600000);
  assert.deepEqual(notify.now('c:a', at('2027-01-04T13:00:01Z')), { muted: false, quiet: false, rings: true });
  assert.equal(notify.get('c:a', at('2027-01-04T13:00:01Z')).mute, null, 'over by itself');
  notify.change('c:a', { mute: { until: null, calls: false } }, { at: now });
  assert.deepEqual(notify.now('c:a', at('2028-01-01T00:00:00Z')), { muted: true, quiet: false, rings: false });
  assert.throws(() => notify.change('c:a', { mute: { until: '2027-01-04T11:00:00Z' } }, { at: now }), /still to come/);
});
test('quiet hours go by the person’s own clock, over midnight, on the days they begin', () => {
  // Monday the 4th of January 2027. Lisbon is on UTC then, Kolkata five and a half hours ahead.
  notify.change('c:b', { quiet: { days: [1], from: '22:00', to: '07:00' } }, { tz: 'Europe/Lisbon' });
  const quiet = (s) => notify.now('c:b', at(s)).quiet;
  assert.deepEqual(['2027-01-04T21:59:00Z', '2027-01-04T22:00:00Z', '2027-01-05T06:59:00Z', '2027-01-05T07:00:00Z', '2027-01-05T22:30:00Z', '2027-01-04T05:00:00Z'].map(quiet), [false, true, true, false, false, false]);
  assert.equal(notify.now('c:b', at('2027-01-04T23:00:00Z')).rings, false);
  assert.equal(notify.within(notify.get('c:b').quiet, at('2027-01-04T23:00:30Z')), 8 * 3600000 - 30000);
  notify.change('c:b', { quiet: { days: [1], from: '22:00', to: '23:00', tz: 'Asia/Kolkata', calls: true } });
  assert.deepEqual(['2027-01-04T16:30:00Z', '2027-01-04T17:30:00Z', '2027-01-04T22:30:00Z'].map(quiet), [true, false, false]);
  assert.equal(notify.now('c:b', at('2027-01-04T16:45:00Z')).rings, true);
  for (const q of [{ from: '22:00', to: '22:00' }, { from: '7', to: '8' }, { from: '22:00', to: '07:00', days: [] }, { from: '22:00', to: '07:00', tz: 'Mars/Base' }]) assert.throws(() => notify.change('c:b', { quiet: q }), (e) => e.status === 400);
  // Summer time begins in Lisbon on the 28th of March: the clock they see counts.
  notify.change('c:b', { quiet: { from: '01:30', to: '03:30', tz: 'Europe/Lisbon' } });
  assert.deepEqual(['2027-03-28T00:59:00Z', '2027-03-28T01:10:00Z', '2027-03-28T02:29:00Z', '2027-03-28T02:31:00Z'].map(quiet), [false, true, true, false]);
});

test('a phone with two accounts is pushed for both, and somebody else signing in takes it from them', async () => {
  const both = [session('a'), session('b')];
  phone.register(session('a'), 'phone-aaaaaaaa', body(), both);
  phone.register(session('b'), 'phone-bbbbbbbb', body(), [both[1], both[0]]);
  assert.deepEqual([tokenOf('c:jo', 'phone-aaaaaaaa'), tokenOf('c:jo.acme', 'phone-bbbbbbbb')], [TOKEN, TOKEN]);
  const got = await sent(() => { message('c:jo', 1); message('c:jo.acme', 2); });
  assert.deepEqual(got.map((d) => [d.type, d.for]).sort(), [['message', 'c:jo'], ['message', 'c:jo.acme']]);
  // An app that says nothing of the others is on its own, as ever.
  phone.register(session('c'), 'phone-cccccccc', body(), [session('c')]);
  assert.deepEqual([tokenOf('c:jo', 'phone-aaaaaaaa'), tokenOf('c:jo.acme', 'phone-bbbbbbbb'), tokenOf('c:kit', 'phone-cccccccc')], [null, null, TOKEN]);
  // And back again, both at once.
  phone.register(session('a'), 'phone-aaaaaaaa', body(), both);
  phone.register(session('b'), 'phone-bbbbbbbb', body(), both);
  assert.deepEqual([tokenOf('c:jo', 'phone-aaaaaaaa'), tokenOf('c:jo.acme', 'phone-bbbbbbbb'), tokenOf('c:kit', 'phone-cccccccc')], [TOKEN, TOKEN, null]);
});
test('a muted account sends nothing but calls, or not even those; the other one goes on', async () => {
  notify.change('c:jo.acme', { mute: { until: null } });
  assert.deepEqual((await sent(() => { message('c:jo', 11); message('c:jo.acme', 12); ring('c:jo.acme'); })).map((d) => [d.type, d.for]).sort(), [['call', 'c:jo.acme'], ['message', 'c:jo']]);
  notify.change('c:jo.acme', { mute: { until: null, calls: false } });
  assert.deepEqual(await sent(() => { message('c:jo.acme', 13); ring('c:jo.acme'); phone.tellOf('c:jo.acme', { what: 'asked', title: 'A', open: '/#/' }); }), []);
  notify.change('c:jo.acme', { mute: null });
  assert.deepEqual((await sent(() => { message('c:jo.acme', 14); ring('c:jo.acme'); })).map((d) => d.type).sort(), ['call', 'message']);
});
test('in quiet hours messages come without a sound, and no call rings', async () => {
  phone.register(session('e'), 'phone-eeeeeeee', body({ push: 'token-of-an-app-that-cannot-hush-bbbbbb', hushes: false, name: 'Old' }), [session('e')]);
  const clock = (ms) => new Date(Date.now() + ms).toISOString().slice(11, 16);
  notify.change('c:jo.acme', { quiet: { from: clock(-3600000), to: clock(3600000), tz: 'UTC' } });
  const got = await sent(() => { message('c:jo.acme', 21); ring('c:jo.acme'); });
  assert.deepEqual(got.map((d) => [d.type, d.quiet]), [['message', 'true']], 'the app that can’t be quiet isn’t sent it');
  notify.change('c:jo.acme', { quiet: { from: clock(-3600000), to: clock(3600000), tz: 'UTC', calls: true } });
  assert.equal((await sent(() => ring('c:jo.acme'))).length, 2);
  notify.change('c:jo.acme', { quiet: null });
  assert.deepEqual((await sent(() => message('c:jo.acme', 22))).map((d) => d.quiet), [undefined, undefined]);
  phone.unregister(session('e'), 'phone-eeeeeeee');
});
test('what happens in an organization is sealed, and goes only to apps that know of it', async () => {
  phone.register(session('e'), 'phone-eeeeeeee', body({ push: 'token-of-an-older-app-cccccccccccccccccc', can: { notify: true }, name: 'Old' }), [session('e')]);
  const got = await sent(() => phone.tellOf('c:jo.acme', { what: 'asked', title: 'Rosa wants to join Acme', text: 'Hello', open: '/#/org/invites' }));
  assert.equal(got.length, 1);
  const [d] = got;
  assert.deepEqual([d.type, d.what, d.open, d.for], ['org', 'asked', '/#/org/invites', 'c:jo.acme']);
  assert.ok(!/Rosa|Hello/.test(JSON.stringify(d)));
  assert.deepEqual(sealed.open(KEY, 'c:jo.acme', { key: 'org:asked', at: d.at }, d.words), { title: 'Rosa wants to join Acme', text: 'Hello' });
});
test('when a sign-in ends, its phone is told why once and is sent nothing more; an older app’s is simply not sent any more', async () => {
  const got = await sent(async () => { await auth.end(sid('b'), 'by_admin'); });
  assert.deepEqual(got, [{ type: 'account.gone', why: 'by_admin', for: 'c:jo.acme' }]);
  assert.deepEqual([tokenOf('c:jo.acme', 'phone-bbbbbbbb'), tokenOf('c:jo', 'phone-aaaaaaaa')], [null, TOKEN]);
  assert.equal((await sent(() => message('c:jo.acme', 31))).length, 1, 'the other sign-in of that account goes on');
  assert.deepEqual(await sent(async () => { await auth.end(sid('e'), 'signed_out'); }), []);
  assert.deepEqual(await sent(() => message('c:jo.acme', 32)), []);
  assert.equal((await sent(() => message('c:jo', 33))).length, 1, 'the individual account on the same phone goes on');
});
