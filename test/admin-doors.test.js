// Every door of the admin panel (docs/admin.md), tried from outside: a real Beetle, and stand-ins of Silicon Accounts and
// Organizations on this machine. Run from the project folder: node --test test/admin-doors.test.js
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { createHost } from './standins/host.js';
import { createWorld, envFor, raw, seed, signIn } from './standins/admin.js';

const freePort = () => new Promise((resolve) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); }); });
let world, host, data, at, sids;
before(async () => {
  world = await createWorld();
  data = fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-admin-'));
  ({ sids } = seed(data));
  const port = await freePort();
  at = { port, admin: `http://admin.localhost:${port}`, Host: `admin.localhost:${port}` };
  host = await createHost({ silicons: [], data, port, env: { ...envFor(world, { data, admin: at.admin }), BEETLE_ADMIN_SAFETY: `${world.people.mia.uuid}, olu, c:olu.tos` } });
});
after(async () => { await host?.close(); await world?.close(); fs.rmSync(data, { recursive: true, force: true }); });

const get = (target, cookie, headers = {}) => raw(at.port, 'GET', target, { Host: at.Host, ...(cookie ? { Cookie: cookie } : {}), ...headers });
const post = (target, cookie, body, headers = {}) => raw(at.port, 'POST', target, { Host: at.Host, ...(cookie ? { Cookie: cookie } : {}), 'Content-Type': 'application/json', Origin: at.admin, ...headers }, JSON.stringify(body));
const LOOKS = ['me', 'now', 'people', 'person?id=c:ana', 'machine', 'numbers', 'log', 'waiting', 'reports', 'decisions', 'leaving'];
const restart = { action: 'silicon.restart', home: 'c:ana', target: 'pebble', reason: 'They asked', confirm: 'c:ana', despite: true };

test('nobody signed in: the page is there, and nothing behind it', async () => {
  const page = await get('/');
  assert.equal(page.status, 200);
  assert.match(page.headers['content-type'], /text\/html/);
  for (const a of LOOKS) assert.equal((await get(`/api/admin/${a}`)).status, 401, a);
  assert.equal((await post('/api/admin/check', null, restart)).status, 401);
  assert.equal((await post('/api/admin/do', null, restart)).status, 401);
});

test('owners, admins and members get in, and each is what Organizations says', async () => {
  for (const [who, role, may] of [['olu', 'owner', true], ['ada', 'admin', true], ['mia', 'member', false]]) {
    const { cookie, location, back } = await signIn(at, world, who);
    assert.equal(location, '/');
    assert.match(back.cookies.find((c) => c.startsWith('beetle_admin=')), /HttpOnly; SameSite=Strict; Max-Age=28800/);
    const me = (await get('/api/admin/me', cookie)).body;
    assert.deepEqual([me.id, me.role, me.may, me.org], [world.people[who].id, role, may, 'tos']);
    // A right of its own is given to an account by its uuid, and comes with no role.
    assert.deepEqual(me.rights, who === 'mia' ? ['safety'] : []);
  }
});

test('a personal account, another organization, somebody removed, and an id that only looks right stay out', async () => {
  for (const who of ['pat', 'zoe', 'rex', 'sly', 'kim']) {
    const { cookie } = await signIn(at, world, who);
    for (const a of LOOKS) {
      const r = await get(`/api/admin/${a}`, cookie);
      assert.equal(r.status, 403, `${who} ${a}`);
      assert.equal(r.body.error.code, 'not_a_member');
      assert.deepEqual(r.body.error.account, { id: world.people[who].id, name: world.people[who].name });      // the page says which account it was
    }
    assert.equal((await post('/api/admin/do', cookie, restart)).status, 403);
  }
  // Their tokens were given back at once.
  assert.equal(world.revoked.length >= 5, true);
});

test('a member may look at everything and change nothing', async () => {
  const { cookie } = await signIn(at, world, 'mia');
  for (const a of LOOKS) assert.equal((await get(`/api/admin/${a}`, cookie)).status, 200, a);
  for (const a of ['check', 'do']) {
    const r = await post(`/api/admin/${a}`, cookie, restart);
    assert.deepEqual([r.status, r.body.error.code], [403, 'look_only']);
  }
  // Made an admin in Organizations: counts at the next change, without signing in again.
  world.change('mia', { role: 'admin' });
  assert.equal((await post('/api/admin/check', cookie, restart)).status, 200);
  world.change('mia', { role: 'member' });
  assert.equal((await post('/api/admin/check', cookie, restart)).status, 403);
});

test('removed while signed in: the next change is refused, and the sign-in is over', async () => {
  const { cookie } = await signIn(at, world, 'ada');
  assert.equal((await post('/api/admin/check', cookie, restart)).status, 200);
  world.change('ada', { role: null });
  assert.equal((await post('/api/admin/do', cookie, restart)).status, 403);
  assert.equal((await get('/api/admin/people', cookie)).status, 403);      // and no look either
  world.change('ada', { role: 'admin' });
  assert.equal((await get('/api/admin/people', cookie)).status, 403);      // back in only by signing in again
});

test('nobody can be asked: nobody gets in, and who was in waits at the door', async () => {
  const { cookie } = await signIn(at, world, 'olu');
  for (const down of ['organizations', 'accounts']) {
    world.down = down;
    assert.equal((await signIn(at, world, 'olu')).location, '/?trouble=cannot_ask', down);
    if (down === 'accounts') world.expire();
      const r = await post('/api/admin/check', cookie, restart);
    assert.deepEqual([r.status, r.body.error.code], [503, 'cannot_ask'], down);
  }
  world.down = null;
  assert.equal((await post('/api/admin/check', cookie, restart)).status, 200);      // the same sign-in, with new tokens
  assert.equal((await get('/api/admin/me', cookie)).status, 200);
});

test('an app the organization keeps from its people says nothing about who they are', async () => {
  world.excluded = ['dm'];
  const { cookie, location } = await signIn(at, world, 'olu');
  assert.equal(location, '/');
  assert.equal((await get('/api/admin/me', cookie)).body.role, 'owner');
  world.excluded = [];
});

test('an account whose sign-ins were ended is out', async () => {
  const { cookie } = await signIn(at, world, 'olu');
  world.end('olu');
  const r = await post('/api/admin/check', cookie, restart);
  assert.deepEqual([r.status, r.body.error.code], [401, 'signed_out']);
});

test('Beetle’s own sign-in opens nothing here, and this one nothing in Beetle', async () => {
  const beetle = `beetle_sid=${sids.ana}`;
  assert.equal((await get('/api/admin/people', beetle)).status, 401);
  assert.equal((await get('/api/admin/people', beetle.replace('beetle_sid', 'beetle_admin'))).status, 401);
  assert.equal((await get('/api/me', beetle)).status, 404);                 // none of Beetle's own addresses is on this hostname
  for (const a of ['/api/silicons', '/auth/logout', '/all-features', '/hub.js', '/styles.css', '/get', '/guides']) assert.equal((await get(a, beetle)).status, 404, a);
  const { cookie } = await signIn(at, world, 'olu');
  const main = { Host: `127.0.0.1:${at.port}` };
  assert.equal((await raw(at.port, 'GET', '/api/silicons', { ...main, Cookie: cookie.replace('beetle_admin', 'beetle_sid') })).status, 401);
  assert.equal((await raw(at.port, 'GET', '/api/me', { ...main, Cookie: beetle })).body.account.id, 'c:ana');
});

test('on any other hostname there is no panel, whoever asks and whatever else they say', async () => {
  const { cookie } = await signIn(at, world, 'olu');
  for (const Host of [`127.0.0.1:${at.port}`, `localhost:${at.port}`, 'beetle.example.com', `admin.localhost.evil.example:${at.port}`, 'admin.localhost', `xadmin.localhost:${at.port}`]) {
    for (const a of ['/admin', '/admin/', '/admin/index.html', '/api/admin/people', '/api/admin/me', '/api/admin']) {
      const r = await raw(at.port, 'GET', a, { Host, Cookie: cookie, 'X-Forwarded-Host': at.Host, 'X-Forwarded-Server': at.Host, Forwarded: `host=${at.Host}`, 'X-Original-Host': at.Host });
      assert.equal(r.status, 404, `${Host} ${a}`);
      assert.equal(r.text, 'Not found.');
    }
    assert.equal((await raw(at.port, 'POST', '/api/admin/do', { Host, Cookie: cookie, Origin: at.admin, 'Content-Type': 'application/json' }, JSON.stringify(restart))).status, 404);
  }
});

test('a forged Host only reaches the same door', async () => {
  const r = await raw(at.port, 'GET', '/api/admin/people', { Host: at.Host.toUpperCase(), 'X-Forwarded-For': '127.0.0.1' });
  assert.equal(r.status, 401);
  // An address written out whole in the request line changes nothing either way: the Host header decides.
  assert.equal((await raw(at.port, 'GET', `http://${at.Host}/api/admin/people`, { Host: 'beetle.example.com' })).status, 404);
  assert.equal((await raw(at.port, 'GET', 'http://beetle.example.com/api/admin/people', { Host: at.Host })).status, 401);
});

test('a change comes from the panel’s own page or not at all', async () => {
  const { cookie } = await signIn(at, world, 'olu');
  const no = async (headers, code = 'origin_not_allowed') => { const r = await post('/api/admin/check', cookie, restart, headers); assert.equal(r.status >= 400, true); assert.equal(r.body.error.code, code); };
  await no({ Origin: 'https://evil.example' });
  await no({ Origin: 'null' });
  await no({ Origin: `http://127.0.0.1:${at.port}` });
  await no({ Origin: '' });
  await no({ 'Sec-Fetch-Site': 'cross-site' });
  await no({ 'Sec-Fetch-Site': 'same-site' });
  await no({ 'Content-Type': 'text/plain' }, 'not_json');
  await no({ 'Content-Type': 'application/x-www-form-urlencoded' }, 'not_json');
  const without = await raw(at.port, 'POST', '/api/admin/check', { Host: at.Host, Cookie: cookie, 'Content-Type': 'application/json' }, JSON.stringify(restart));
  assert.equal(without.status, 403);
  assert.equal((await post('/api/admin/check', cookie, restart, { 'Sec-Fetch-Site': 'same-origin' })).status, 200);
  // Nothing is changed by looking, and nothing is looked at by another site.
  assert.equal((await get('/api/admin/do', cookie)).status, 404);
  assert.equal((await get('/api/admin/people', cookie, { 'Sec-Fetch-Site': 'cross-site' })).status, 403);
  for (const m of ['PUT', 'DELETE', 'PATCH']) assert.equal((await raw(at.port, m, '/api/admin/log', { Host: at.Host, Cookie: cookie, Origin: at.admin })).status, 405);
});

test('a sign-in counts only in the browser that began it, and once', async () => {
  const a = await get('/auth/start');
  const back = new URL(world.approve(a.headers.location, 'olu'));
  const cookie = a.cookies[0].split(';')[0];
  assert.equal(new URL(a.headers.location).searchParams.get('redirect_uri'), `${at.admin}/auth/callback`);
  assert.equal((await get(back.pathname + back.search)).headers.location, '/?trouble=bad_state');                // another browser
  assert.equal((await get(back.pathname + back.search, cookie)).headers.location, '/?trouble=bad_state');        // and by then it is used up
  const b = await get('/auth/start');
  assert.equal((await get('/auth/callback?state=nope&code=nope', b.cookies[0].split(';')[0])).headers.location, '/?trouble=bad_state');
  const state = new URL(b.headers.location).searchParams.get('state');
  assert.equal((await get(`/auth/callback?state=${state}&error=access_denied`, b.cookies[0].split(';')[0])).headers.location, '/?trouble=not_approved');
  assert.equal((await get('/auth/start', null, { 'Sec-Fetch-Dest': 'iframe' })).headers.location, '/?trouble=origin_not_allowed');
});

test('signing out ends it, here and at Silicon Accounts', async () => {
  const { cookie } = await signIn(at, world, 'olu');
  const was = world.revoked.length;
  const r = await post('/api/admin/signout', cookie, {});
  assert.equal(r.status, 200);
  assert.match(r.cookies[0], /^beetle_admin=; .*Max-Age=0/);
  assert.equal((await get('/api/admin/me', cookie)).status, 401);
  await new Promise((done) => { setTimeout(done, 100); });
  assert.equal(world.revoked.length, was + 1);
});

test('what every answer says to the browser', async () => {
  const { cookie } = await signIn(at, world, 'olu');
  for (const a of ['/', '/admin.css', '/shared/styles.css', '/api/admin/people', '/api/admin/nope', '/nope', '/auth/start', '/robots.txt']) {
    const { headers: h } = await get(a, cookie);
    assert.equal(h['cache-control'], 'no-store', a);
    assert.match(h['x-robots-tag'], /noindex/, a);
    assert.match(h['content-security-policy'], /default-src 'none'; script-src 'self'; style-src 'self';/, a);
    assert.match(h['content-security-policy'], /frame-ancestors 'none'/, a);
    assert.doesNotMatch(h['content-security-policy'], /unsafe|\*/, a);
    assert.deepEqual([h['x-content-type-options'], h['x-frame-options'], h['referrer-policy'], h['cross-origin-resource-policy']], ['nosniff', 'DENY', 'no-referrer', 'same-origin'], a);
    assert.equal(h['access-control-allow-origin'], undefined);
  }
  // No inline script or style, and nothing from elsewhere.
  const page = (await get('/')).text;
  assert.doesNotMatch(page, /<script(?![^>]*\bsrc=)|\son\w+=|\sstyle=|<style|https?:\/\//i);
  // Files of the server never go out, however they are asked for.
  for (const a of ['/../server/admin.js', '/%2e%2e/server/admin.js', '/shared/../hub.js', '/shared/app.js', '/README.md', '/admin.js/../../package.json', '/.env']) assert.equal((await get(a)).status, 404, a);
});

test('the pages have every file they ask for, and put nothing in as HTML', async () => {
  const dir = new URL('../admin/', import.meta.url);
  const files = fs.readdirSync(dir).filter((f) => /\.(html|js|css)$/.test(f));
  const asked = new Set();
  for (const f of files) {
    const text = fs.readFileSync(new URL(f, dir), 'utf8');
    for (const m of text.matchAll(/(?:from|import|href=|src=|src:|href:)\s*['"](\.?\/[\w./-]+\.\w+)['"]/g)) asked.add(new URL(m[1], 'http://x/').pathname);
    assert.equal((await get(`/${f}`)).status, 200, f);
    if (f.endsWith('.js')) assert.doesNotMatch(text, /innerHTML|outerHTML|insertAdjacentHTML|document\.write|DOMParser|createContextualFragment|\beval\(|new Function|setAttribute\('style|localStorage/, f);
  }
  assert.ok(asked.size > 12, [...asked].join(' '));
  for (const a of asked) assert.equal((await get(a)).status, 200, a);
});

test('it can only be tried so often', async () => {
  const from = { 'X-Forwarded-For': '203.0.113.9' };
  const seen = [];
  for (let i = 0; i < 24; i += 1) seen.push((await get('/auth/start', null, from)).headers.location.startsWith('/?trouble=too_often'));
  assert.deepEqual([seen[19], seen[20], seen[23]], [false, true, true]);
  assert.match((await get('/auth/start', null, { 'X-Forwarded-For': '203.0.113.9, 203.0.113.10' })).headers.location, /interface-authorize/);      // somebody else isn't kept out
  let last;
  for (let i = 0; i < 125; i += 1) last = await get('/api/admin/me', `beetle_admin=${'0'.repeat(64)}`, from);
  assert.equal(last.status, 429);
  assert.equal(Number(last.headers['retry-after']) > 0, true);
});

test('a restart of Beetle signs everybody out', async () => {
  const { cookie } = await signIn(at, world, 'olu');
  await host.stop();
  await host.start();
  assert.equal((await get('/api/admin/me', cookie)).status, 401);
  // Nobody's tokens were written down anywhere.
  const files = fs.readdirSync(path.join(data, 'records', 'admin')).map((f) => fs.readFileSync(path.join(data, 'records', 'admin', f), 'utf8')).join('');
  assert.doesNotMatch(files, /rt_|at_[0-9a-f]{20}/);
  assert.match(files, /"type":"refused"/);
});
