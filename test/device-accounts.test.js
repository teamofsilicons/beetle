// Several accounts on one device (docs/organizations.md, section 8): each request says which one it is for and is never answered as
// another; signing in adds one; one that ended says why; and an app or page from before organizations goes on as it was.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createWorld } from './standins/orgs-world.js';

const w = await createWorld();
test.after(() => w.close());
const { ok } = w;
const three = ['c:dev.acme', 'c:dev', 'c:dev.globex'];
const uuid = (id) => w.accounts.get(id).uuid;

test('a device lists its accounts: what each is, what waits in it, how loud it is', async () => {
  const d = await ok(three, 'GET', '/api/device/accounts');
  assert.equal(d.max, 10);
  assert.deepEqual(d.accounts.map((a) => [a.account.id, a.space.kind, a.space.name, a.role, a.state]), [['c:dev.acme', 'organization', 'Acme', 'owner', 'ok'], ['c:dev', 'individual', 'Individual', null, 'ok'], ['c:dev.globex', 'organization', 'Globex', 'member', 'ok']]);
  const [acme, , globex] = d.accounts;
  assert.ok(acme.unread.chats >= 1);
  assert.deepEqual([acme.notify.muted, globex.notify.muted], [false, true]);
  assert.deepEqual(d.orgs.map((o) => o.org_id), ['northwind'], 'in it, and not signed in here');
  assert.deepEqual(d.invites.map((i) => i.org_id), ['initech']);
});
test('a request is for the account it names, by header, address or page, and never for another one', async () => {
  const id = async (headers, route = '/api/me') => { const r = await w.as(three, 'GET', route, undefined, headers); return r.body.account?.id || r.body.error.code; };
  assert.equal(await id({}), 'c:dev.acme');
  assert.equal(await id({ 'Beetle-Account': 'c:dev' }), 'c:dev');
  assert.equal(await id({}, '/api/me?as=c:dev.globex'), 'c:dev.globex');
  assert.equal(await id({ Referer: `${w.url}/@dev.globex/` }), 'c:dev.globex');
  for (const page of ['/open/?as=c:dev.globex', '/open/suite/sheet.html?x=1&as=c%3Adev.globex']) assert.equal(await id({ Referer: w.url + page }), 'c:dev.globex', 'what a viewer’s page loads');
  for (const page of ['/open/', '/files/?as=c:dev.globex', '/open/?as=']) assert.equal(await id({ Referer: w.url + page }), 'c:dev.acme');
  const posted = await w.as(three, 'PUT', '/api/notify', { mute: null }, { Referer: `${w.url}/open/?as=c:ana.acme` });
  assert.equal(posted.status, 200, 'what changes something says it in the header, never by its page');
  assert.equal(await id({ 'Beetle-Account': 'c:ana.acme' }), 'account_not_here');
  const r = await w.as(three, 'POST', '/api/contacts', { id: 'c:lee' }, { 'Beetle-Account': 'c:ana.acme' });
  assert.deepEqual([r.status, r.body.error.code, r.body.error.details.account], [401, 'account_not_here', 'c:ana.acme']);
});
test('the one "/" opens is the one chosen, and signing out leaves the others', async () => {
  const keep = (r, had) => { const m = new Map(had.split('; ').filter(Boolean).map((c) => c.split('='))); for (const c of r.cookies) { const [k, v] = c.split(';')[0].split('='); if (v) m.set(k, v); else m.delete(k); } return [...m].map(([k, v]) => `${k}=${v}`).join('; '); };
  const a = await w.signIn('c:ines.acme');
  const b = await w.signIn('c:sam', { cookie: a.cookie, add: true, want: 'c:sam' });
  let jar = b.cookie;
  assert.equal(b.via, '/accounts/sign-in', 'the page to choose an account');
  assert.equal((await w.with(jar, 'GET', '/api/me')).body.account.id, 'c:sam');
  const used = await w.with(jar, 'POST', '/api/device/accounts/use', { account: 'c:ines.acme' });
  jar = keep(used, jar);
  assert.equal((await w.with(jar, 'GET', '/api/me')).body.account.id, 'c:ines.acme');
  assert.equal((await w.with(jar, 'POST', '/api/device/accounts/use', { account: 'c:ana.acme' })).body.error.code, 'account_not_here');
  const out = await w.with(jar, 'POST', '/api/auth/logout', {});
  assert.equal(out.body.next, 'c:sam');
  jar = keep(out, jar);
  assert.equal((await w.with(jar, 'GET', '/api/me')).body.account.id, 'c:sam');
  const all = await w.with(jar, 'POST', '/api/auth/logout', { all: true });
  assert.ok(!/beetle_sid=/.test(keep(all, jar)));
});
test('each has the way it notifies to itself, told to its other devices', async () => {
  assert.deepEqual(await ok('c:dev', 'GET', '/api/notify'), { mute: null, quiet: null });
  const until = new Date(Date.now() + 3600000).toISOString();
  const quiet = { days: [1, 2, 3], from: '22:00', to: '07:00', tz: 'Europe/Lisbon', calls: false };
  assert.deepEqual(await ok('c:dev', 'PUT', '/api/notify', { mute: { until, calls: false }, quiet }), { mute: { until, calls: false }, quiet });
  assert.deepEqual(await ok('c:dev.acme', 'GET', '/api/notify'), { mute: null, quiet: null });
  const row = (await ok(three, 'GET', '/api/device/accounts')).accounts.find((a) => a.account.id === 'c:dev');
  assert.deepEqual([row.notify.muted, row.notify.muted_until], [true, until]);
  assert.equal((await w.as('c:dev', 'PUT', '/api/notify', { quiet: { from: '9', to: '10' } })).status, 400);
  assert.deepEqual(await ok('c:dev', 'PUT', '/api/notify', { mute: null, quiet: null }), { mute: null, quiet: null });
});

test('an app’s web view goes over to the account the app is in, and holds no other', async () => {
  const opened = async (jar, as, headers) => { const { path } = await ok(as, 'POST', '/api/open/ticket', {}); const r = await fetch(w.url + path, { redirect: 'manual', headers: { cookie: jar, ...headers } }); return [r.headers.get('location'), r.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ')]; };
  const jar = w.jar(['c:dev', 'c:dev.globex']);
  assert.deepEqual(await opened(jar, 'c:dev.acme', { 'Beetle-Knows': 'orgs' }), ['/open/', `beetle_sid=${w.sidOf('c:dev.acme')}; beetle_also=`]);
  assert.deepEqual(await opened(jar, 'c:dev.acme', {}), ['/open/#expired=1', ''], 'a link somebody made swaps nobody’s account');
  assert.deepEqual(await opened('', 'c:dev.acme', {}), ['/open/', `beetle_sid=${w.sidOf('c:dev.acme')}`], 'an app from before');
});

// ---------- what open pages hear ----------

const { page } = w;
test('open pages hear that something of the organization changed, and that they themselves are another', async () => {
  const [theo, ana, old, sam] = await Promise.all([page('c:theo.acme'), page('c:ana.acme'), page('c:theo.acme', { old: true }), page('c:sam')]);
  await ok('c:dev.acme', 'PATCH', '/api/org', { name: 'Acme Labs' });
  await Promise.all([theo, ana].map((p) => p.heard('org', (e) => e.change === 'profile')));
  await ok('c:dev.acme', 'PATCH', `/api/org/members/${uuid('c:theo.acme')}`, { admin: true });
  await theo.heard('me');
  await ana.heard('org', (e) => e.change === 'members');
  assert.equal((await ok('c:theo.acme', 'GET', '/api/me')).org.role, 'admin');
  await ok('c:dev.acme', 'PATCH', `/api/org/members/${uuid('c:theo.acme')}`, { admin: false });
  await ok('c:theo.acme', 'PUT', '/api/notify', { mute: { until: null } });
  assert.deepEqual((await theo.heard('notify')).mute, { until: null, calls: true });
  await ok('c:theo.acme', 'PUT', '/api/notify', { mute: null });
  assert.ok(![...old.events, ...sam.events].some((e) => ['org', 'me', 'notify'].includes(e.type)), 'not an older app, nor somebody outside');
  for (const p of [theo, ana, old, sam]) p.close();
});
test('what is sent from the stand-in for an app to try arrives', async () => {
  const me = await page('c:dev.acme');
  await ok('c:dev.acme', 'POST', '/api/dev/orgs/event', { type: 'ring' });
  await me.heard('call.ring');
  await ok('c:dev.acme', 'POST', '/api/dev/orgs/event', { type: 'message', text: 'From the stand-in' });
  await me.heard('message', (e) => /From the stand-in/.test(JSON.stringify(e.entry)));
  await ok('c:dev.acme', 'POST', '/api/dev/orgs/event', { type: 'accounts' });
  await me.heard('accounts');
  assert.equal((await w.as('c:dev.acme', 'POST', '/api/dev/orgs/event', { type: 'nothing' })).status, 400);
  me.close();
});

// ---------- one stream for all of them ----------

const at = (p, who, here = {}) => ok(who, 'POST', `/api/feed/${p.tab}/here`, { here: true, idle: 0, speaks: true, front: true, ...here });
const from = (who) => (e) => e.for === who;
const say = (account, text, by) => ok('c:dev.acme', 'POST', '/api/dev/orgs/event', { type: 'message', account, text, ...(by ? { from: by } : {}) });
test('a page has one stream: all of the account in use, and what the others notify of', async () => {
  const p = await page(['c:dev', 'c:dev.acme', 'c:dev.globex'], { beside: true });
  const unread = await p.heard('rail.unread', from('c:dev.acme'));
  const row = (await ok(three, 'GET', '/api/device/accounts')).accounts.find((a) => a.account.id === 'c:dev.acme');
  assert.deepEqual([unread.chats, unread.calls], [row.unread.chats, row.unread.calls]);
  assert.deepEqual((await p.heard('calls', from('c:dev.acme'))).ringing, []);
  await p.heard('rail.unread', from('c:dev.globex'));
  await say('c:dev.acme', 'For the work account');
  const m = await p.heard('message', (e) => e.entry?.text === 'For the work account');
  assert.deepEqual([m.for, m.chat.key, m.chat.kind, m.chat.muted, typeof m.chat.title], ['c:dev.acme', m.key, 'carbon', false, 'string']);
  await p.heard('rail.unread', (e) => e.for === 'c:dev.acme' && e.chats === unread.chats + 1);
  await say('c:dev', 'For the individual one', 'c:ana');
  assert.ok(!('for' in await p.heard('message', (e) => e.entry?.text === 'For the individual one')));
  await p.heard('rail');
  const others = p.events.filter((e) => e.for).map((e) => e.type);
  assert.ok(others.every((t) => ['calls', 'rail.unread', 'attention', 'message', 'receipt', 'invitations'].includes(t)), others.join(' '));
  assert.equal(p.events.filter((e) => e.type === 'hello').length, 1);
  assert.ok(!p.events.some((e) => !e.for && /For the work account/.test(JSON.stringify(e))), 'nothing of theirs without saying whose');
  p.close();
});
test('a message of another account says which chat it is of, also where that one is new, and in the words of the list; a request says that it is one', async () => {
  const p = await page(['c:dev.globex', 'c:dev'], { beside: true });
  await p.heard('rail.unread', from('c:dev'));
  const heard = (text) => p.heard('message', (e) => e.for === 'c:dev' && e.entry?.text === text);
  // The list has a message a moment after the pages heard of it.
  const inList = async (key, starts) => {
    for (const last = Date.now() + 15000; ; await new Promise((r) => { setTimeout(r, 50); })) {
      const it = (await ok('c:dev', 'GET', '/api/rail')).items.find((i) => i.key === key);
      if (it?.last?.text?.startsWith(starts)) return it;
      if (Date.now() > last) throw new Error(`The list never had "${starts}": ${JSON.stringify(it)}`);
    }
  };
  const kim = await ok('c:dev', 'POST', '/api/contacts', { id: 'c:kim' });
  await say('c:dev', 'The first I write to you', 'c:kim');
  const first = await heard('The first I write to you');
  const { title, kind, id, uuid: of } = await inList(first.key, 'The first I write');
  assert.deepEqual(first.chat, { key: first.key, kind, title, id, uuid: of, seed: null, pfp: null, muted: false, says: 'The first I write to you' });
  assert.deepEqual([first.chat.id, first.request], ['c:kim', undefined], JSON.stringify(kim));

  const marked = '**Two** new ones, says @c:kim:\n\n- by the `park`';
  await say('c:dev', marked, 'si:scout');
  const scout = await heard(marked);
  assert.equal(scout.chat.says, (await inList('s:scout', 'Two new ones, says')).last.text);
  assert.ok(scout.chat.says.startsWith('Two new ones, says @Kim'), scout.chat.says);
  const dm = w.dms.of('c:dev');
  const cid = dm.direct('c:kim');
  const { code } = dm.put(cid, 'c:kim', { message: '', attachments: ['https://files.example/garden.jpg'] });
  dm.emit({ type: 'message', conversation_id: cid, message_id: code });
  const photo = await p.heard('message', (e) => e.for === 'c:dev' && e.entry?.attachments?.length);
  assert.deepEqual([photo.entry.text, photo.chat.says], ['', 'Photo']);

  await say('c:dev', 'We have not met', 'c:noor');
  const asked = await heard('We have not met');
  assert.deepEqual([asked.request, 'chat' in asked], [true, false]);
  p.close();
});
test('nothing is said of what somebody they blocked writes, also where another account is in use', async () => {
  const p = await page(['c:dev.globex', 'c:dev'], { beside: true });
  await p.heard('rail.unread', from('c:dev'));
  await ok('c:dev', 'PUT', '/api/blocks/c%3Aana');
  await say('c:dev', 'Why don’t you answer?', 'c:ana');
  await say('c:dev', 'The plants are in', 'si:scout');
  await p.heard('message', (e) => e.entry?.text === 'The plants are in');
  await ok('c:dev', 'GET', '/api/rail');
  await new Promise((r) => { setTimeout(r, 300); });
  assert.ok(!p.events.some((e) => /Why don’t you answer/.test(JSON.stringify(e))));
  await ok('c:dev', 'DELETE', '/api/blocks/c%3Aana');
  await say('c:dev', 'Thank you', 'c:ana');
  await p.heard('message', (e) => e.for === 'c:dev' && e.entry?.text === 'Thank you');
  p.close();
});
test('without asking for the others a page hears of one account, as before', async () => {
  const p = await page(['c:dev', 'c:dev.acme']);
  await say('c:dev.acme', 'Nobody here listens');
  await say('c:dev', 'This one is heard', 'c:ana');
  await p.heard('message', (e) => e.entry?.text === 'This one is heard');
  assert.ok(!p.events.some((e) => e.for || /Nobody here/.test(JSON.stringify(e))));
  p.close();
});
test('somebody at a device is there for all its accounts, and each is as loud as it is set to', async () => {
  const p = await page(['c:dev', 'c:dev.acme', 'c:dev.globex'], { beside: true, agent: 'BeetleiOS/1.0 (iOS 26.1; iPhone18,1)' });
  const how = (who, want, rings) => p.until((l) => { const e = l.filter((x) => x.type === 'attention' && x.for === who).at(-1); return e?.how === want && e.rings === rings; });
  const other = await page('c:dev.acme');
  await at(other, 'c:dev.acme', { idle: 30 });
  await how('c:dev.acme', 'quiet', true);
  await at(p, 'c:dev');
  await Promise.all([how(undefined, 'aloud', true), how('c:dev.acme', 'aloud', true), how('c:dev.globex', 'not', true)]);
  await other.until((l) => l.filter((x) => x.type === 'attention').at(-1).how === 'quiet');
  other.close();
  // Muted from another device, calls too.
  await ok('c:dev.acme', 'PUT', '/api/notify', { mute: { until: null, calls: false } });
  assert.deepEqual((await p.heard('notify', from('c:dev.acme'))).mute, { until: null, calls: false });
  await how('c:dev.acme', 'not', false);
  // Quiet hours that hold now: shown, without a sound.
  const clock = (ms) => new Date(Date.now() + ms).toISOString().slice(11, 16);
  await ok('c:dev.acme', 'PUT', '/api/notify', { mute: null, quiet: { days: [1, 2, 3, 4, 5, 6, 7], from: clock(-3600000), to: clock(3600000), tz: 'UTC' } });
  await how('c:dev.acme', 'quiet', false);
  await ok('c:dev.acme', 'PUT', '/api/notify', { quiet: null });
  await how('c:dev.acme', 'aloud', true);
  assert.equal(p.events.filter((x) => x.type === 'attention' && !x.for).at(-1).how, 'aloud', 'the one in use is as it was');
  p.close();
});
test('while nothing happens, each account asks Silicon DM for no more than the one in use does', async () => {
  const p = await page(['c:dev', 'c:dev.acme', 'c:dev.globex'], { beside: true });
  await p.heard('rail.unread', from('c:dev.globex'));
  await new Promise((r) => { setTimeout(r, 1500); });
  const asked = ['c:dev', 'c:dev.acme', 'c:dev.globex'].map((id) => w.dms.of(id).asked);
  for (const a of asked) a.length = 0;
  await new Promise((r) => { setTimeout(r, 3000); });
  for (const a of asked) assert.ok(a.length <= 1 && a.every((x) => x.startsWith('GET /sync')), a.join(', '));
  p.close();
});
test('when the account in use changes, the same page opens its stream anew and the old one is over', async () => {
  const p = await page(['c:dev', 'c:dev.acme'], { beside: true });
  await p.heard('calls', from('c:dev.acme'));
  const now = await page(['c:dev.acme', 'c:dev'], { beside: true, tab: p.tab });
  await p.until((l, over) => over);
  await now.heard('rail.unread', from('c:dev'));
  await say('c:dev.acme', 'In use now');
  assert.ok(!(await now.heard('message', (e) => e.entry?.text === 'In use now')).for);
  await say('c:dev', 'Beside it now', 'c:ana');
  assert.equal((await now.heard('message', (e) => e.entry?.text === 'Beside it now')).for, 'c:dev');
  assert.equal(now.events.filter((e) => e.type === 'message' && e.entry.text === 'In use now').length, 1);
  now.close();
});
test('the list of accounts is read again when one joins, or is something else now', async () => {
  const first = await w.signIn('c:ines.acme');
  const p = await page([/beetle_sid=(\w+)/.exec(first.cookie)[1]], { beside: true });
  const both = await w.signIn('c:noor', { cookie: first.cookie, add: true, want: 'c:noor' });
  await p.heard('accounts');
  await p.heard('calls', from('c:noor'));
  p.events.length = 0;
  await ok('c:dev.acme', 'PATCH', `/api/org/members/${uuid('c:ines.acme')}`, { admin: true });
  await p.heard('accounts');
  p.events.length = 0;
  await ok('c:ana.acme', 'POST', '/api/org/invites', { people: [{ to: 'c:noor', handle: 'noor' }] });
  await p.heard('accounts');
  const list = (await w.with(both.cookie, 'GET', '/api/device/accounts')).body;
  assert.deepEqual([list.accounts.find((a) => a.account.id === 'c:ines.acme').role, list.invites.map((i) => i.org_id)], ['admin', ['acme']]);
  p.close();
});
test('one that ends goes from the stream, which goes on; the one in use takes it along', async () => {
  const jar = (await w.signIn('c:bochen.acme', { cookie: (await w.signIn('c:noor')).cookie, add: true })).cookie;
  const sids = [/beetle_also=(\w+)/.exec(jar)[1], /beetle_sid=(\w+)/.exec(jar)[1]];
  const p = await page(sids, { beside: true });
  await p.heard('calls', from('c:bochen.acme'));
  const admin = await ok('c:dev.acme', 'GET', `/api/org/sign-ins?person=${uuid('c:bochen.acme')}`);
  for (const d of admin.people.find((x) => x.id === 'c:bochen.acme').items) assert.equal(d.here, false, 'open beside another account isn’t using it');
  await ok('c:dev.acme', 'DELETE', `/api/org/members/${uuid('c:bochen.acme')}/sign-ins`);
  const gone = await p.heard('account.gone');
  assert.deepEqual([gone.for, gone.why, typeof gone.name], ['c:bochen.acme', 'by_admin', 'string']);
  p.events.length = 0;
  await say('c:noor', 'Still here', 'c:ana');
  await p.heard('message', (e) => e.entry?.text === 'Still here');
  assert.ok(!p.over());
  await w.with(`beetle_sid=${sids[0]}`, 'POST', '/api/auth/logout', {});
  assert.deepEqual([(await p.heard('account.gone')).for, await p.until((l, over) => over)], ['c:noor', true]);
  w.holds('c:bochen.acme', /beetle_sid=(\w+)/.exec((await w.signIn('c:bochen.acme')).cookie)[1]);
});
// ---------- the stand-in's sign-ins ----------

test('a browser is signed in with the accounts it asks for, and an app is given them', async () => {
  const all = (await w.as(null, 'GET', '/api/dev/accounts')).body.accounts;
  assert.ok(all.length > 12 && all.every((a) => a.id && a.name));
  const r = await w.as(null, 'GET', '/api/dev/accounts?as=c:mila.acme,c:dev&to=/%23/org');
  assert.deepEqual([r.status, r.headers.get('location')], [302, '/#/org']);
  const jar = r.cookies.map((c) => c.split(';')[0]).join('; ');
  assert.deepEqual((await w.with(jar, 'GET', '/api/device/accounts')).body.accounts.map((a) => a.account.id), ['c:mila.acme', 'c:dev']);
  const { accounts } = (await w.as(null, 'POST', '/api/dev/accounts', { accounts: ['c:theo.acme'] })).body;
  assert.equal(accounts[0].id, 'c:theo.acme');
  assert.equal((await w.with(`beetle_sid=${accounts[0].sid}`, 'GET', '/api/me')).body.account.id, 'c:theo.acme');
  assert.equal((await w.as(null, 'POST', '/api/dev/accounts', { accounts: ['c:nobody'] })).status, 400);
});

// ---------- older apps ----------

test('an older app chats in an organization, and is as it was for an individual', async () => {
  const as = async (who, route) => (await w.as(who, 'GET', route, undefined, { 'Beetle-Knows': '' })).body;
  const work = await as('c:dev.acme', '/api/me');
  assert.deepEqual([work.member, 'org' in work, 'can' in work, 'start' in work], [false, false, false, false]);
  const list = await as('c:dev.acme', '/api/silicons');
  const pebble = (list.items || list).find((x) => x.handle === 'pebble.acme');
  assert.deepEqual([pebble.role, pebble.owner], ['guest', 'c:dev.acme']);
  const me = await as('c:dev', '/api/me');
  assert.deepEqual([me.member, 'org' in me, 'space' in me], [true, false, false]);
  assert.deepEqual([(await as('c:dev', '/api/silicons/scout')).role, 'can' in await as('c:dev', '/api/silicons/scout')], ['custodian', false]);
});

// ---------- Organizations doesn't answer, or refuses ----------

test('while Organizations doesn’t answer, chatting goes on and changes wait', async () => {
  await ok('c:dev.acme', 'POST', '/api/dev/orgs', { away: true });
  assert.equal((await ok('c:dev.acme', 'GET', '/api/me')).org.role, 'owner');
  assert.ok((await ok('c:dev.acme', 'GET', '/api/rail')).items.length);
  const r = await w.as('c:dev.acme', 'POST', '/api/org/teams', { name: 'Later' });
  assert.deepEqual([r.status, r.body.error.code], [503, 'organizations_unavailable']);
  assert.ok((await ok('c:dev.acme', 'GET', '/api/org/members')).members.length > 5, 'as it was last seen');
  assert.equal((await ok('c:dev.acme', 'GET', '/api/org/log')).missing, 'organizations');
  assert.equal((await ok(three, 'GET', '/api/device/accounts')).accounts.length, 3);
  await ok('c:dev.acme', 'POST', '/api/dev/orgs', { away: false });
  assert.equal((await w.as('c:dev.acme', 'POST', '/api/org/teams', { name: 'Later' })).status, 201);
});
test('a sign-in from before organizations is asked once more, and goes on chatting until then', async () => {
  await ok('c:bochen.acme', 'POST', '/api/dev/orgs', { sign_in: true });
  assert.equal((await ok('c:bochen.acme', 'GET', '/api/me')).org.state, 'sign_in');
  assert.ok((await ok('c:bochen.acme', 'GET', '/api/rail')).items.length);
  const r = await w.as('c:bochen.acme', 'GET', '/api/orgs');
  assert.equal(r.body.error.code, 'individual_only');
  await ok('c:bochen.acme', 'POST', '/api/dev/orgs', { sign_in: false });
  assert.equal((await ok('c:bochen.acme', 'GET', '/api/me')).org.state, 'ok');
});
test('an organization that doesn’t allow one of Beetle’s apps is said, and the other accounts go on', async () => {
  await ok(three, 'POST', '/api/dev/orgs', { blocked: 'silicon-contacts' });
  const list = await ok(three, 'GET', '/api/device/accounts');
  assert.deepEqual(list.accounts.map((a) => a.state), ['blocked', 'ok', 'ok']);
  assert.equal(list.accounts[0].why, 'silicon-contacts');
  assert.equal((await ok('c:dev', 'GET', '/api/me')).account.id, 'c:dev');
  // Nothing of Beetle is open to that account, and it says why. It is no sign-in that ended.
  const no = await w.as(three, 'GET', '/api/rail');
  assert.deepEqual([no.status, no.body.error.code, no.body.error.message.replace(' Labs', ''), no.body.error.hint], [403, 'organization_blocks_app', 'Acme hasn’t allowed an app that Beetle needs.', 'An owner or admin can turn it on.']);
  const me = await ok(three, 'GET', '/api/me');
  assert.deepEqual([me.account.id, me.org.state], ['c:dev.acme', 'blocked']);
  await ok(three, 'POST', '/api/dev/orgs', { blocked: false });
  assert.equal((await ok(three, 'GET', '/api/device/accounts')).accounts[0].state, 'ok');
  assert.ok((await ok(three, 'GET', '/api/rail')).items.length);
});
test('a page open while that happens goes on with the other accounts, and has it back once it is allowed', async () => {
  const mine = await page('c:dev.acme');
  const other = await page(['c:dev', 'c:dev.acme'], { beside: true });
  await ok('c:dev.acme', 'POST', '/api/dev/orgs', { blocked: 'ring' });
  await mine.until((e, over) => over);
  const gone = (p) => p.events.filter((e) => e.type === 'account.gone').map((e) => [e.for, e.why]);
  assert.deepEqual(gone(mine), [['c:dev.acme', 'blocked']]);
  await other.heard('account.gone');
  assert.deepEqual(gone(other), [['c:dev.acme', 'blocked']]);
  assert.equal(other.over(), false);
  assert.match((await w.as('c:dev.acme', 'GET', '/api/rail')).body.error.message, /^Acme( Labs)? hasn’t allowed Ring, and Beetle needs it\.$/);
  await ok('c:dev.acme', 'POST', '/api/dev/orgs', { blocked: false });
  await other.heard('accounts');
  await other.until((all) => all.slice(all.findIndex((e) => e.type === 'accounts')).some((e) => e.type === 'rail.unread' && e.for === 'c:dev.acme'));
  mine.close(); other.close();
});
test('who was removed at Organizations’ own site is out here as well, and is told why', async () => {
  const mila = await page('c:mila.acme');
  await w.as('c:mila.acme', 'POST', '/api/dev/orgs', { removed: true });
  await mila.until((e, over) => over);
  assert.equal((await w.as('c:mila.acme', 'GET', '/api/org')).status, 401);
  await ok('c:dev.acme', 'GET', '/api/org/members');
  const row = (await w.with(w.jar('c:mila.acme'), 'GET', '/api/device/accounts')).body.accounts[0];
  assert.deepEqual([row.state, row.why, row.account.id], ['ended', 'removed', 'c:mila.acme']);
  mila.close();
});
test('who gets another handle has it on all their open pages', async () => {
  const jar = (await w.signIn('c:theo.acme', { cookie: (await w.signIn('c:noor')).cookie, add: true })).cookie;
  const p = await page([/beetle_also=(\w+)/.exec(jar)[1], /beetle_sid=(\w+)/.exec(jar)[1]], { beside: true });
  await p.heard('calls', from('c:theo.acme'));
  const own = await page('c:theo.acme');
  const u = uuid('c:theo.acme');
  await ok('c:dev.acme', 'PATCH', `/api/org/members/${u}`, { handle: 'theodor' });
  await p.heard('accounts');
  await p.heard('calls', from('c:theodor.acme'));
  await own.until((l, over) => over);
  p.close();
});
test('the server wrote nothing it wouldn’t want read', () => assert.ok(!/TypeError|ReferenceError|Error:/.test(w.host.output), w.host.output.slice(-2000)));
