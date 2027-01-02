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

// A page that is open: its events so far, and one to wait for.
async function page(who, { old = false } = {}) {
  const stop = new AbortController();
  const r = await fetch(`${w.url}/api/feed?tab=t${Math.random().toString(36).slice(2)}&says=1`, { headers: { cookie: w.jar(who), ...(old ? {} : { 'Beetle-Knows': 'orgs' }) }, signal: stop.signal });
  const events = [];
  const waiting = new Set();
  let over = false;
  (async () => {
    let text = '';
    try { for await (const part of r.body) { text += Buffer.from(part).toString(); const all = text.split('\n\n'); text = all.pop(); for (const x of all) if (x.startsWith('data: ')) { events.push(JSON.parse(x.slice(6))); for (const f of waiting) f(); } } } catch { /* closed */ }
    over = true;
    for (const f of waiting) f();
  })();
  const until = (fn, ms = 4000) => new Promise((yes, no) => { const t = setTimeout(() => { waiting.delete(look); no(new Error(`not heard; heard: ${JSON.stringify(events).slice(0, 600)}`)); }, ms); const look = () => { const got = fn(events, over); if (got) { clearTimeout(t); waiting.delete(look); yes(got); } }; waiting.add(look); look(); });
  await until((e) => e.some((x) => x.type === 'hello'));
  return { events, until, heard: (type, more = () => true) => until((e) => e.find((x) => x.type === type && more(x))), close: () => stop.abort() };
}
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
  await ok(three, 'POST', '/api/dev/orgs', { blocked: false });
  assert.equal((await ok(three, 'GET', '/api/device/accounts')).accounts[0].state, 'ok');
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
test('the server wrote nothing it wouldn’t want read', () => assert.ok(!/TypeError|ReferenceError|Error:/.test(w.host.output), w.host.output.slice(-2000)));
