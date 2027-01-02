// What a whole Beetle counts (docs/analytics.md, "The hooks"): real sign-ins, people in an organization, silicons that answer, and
// stand-ins for everything around it, PostHog too. Names, ids and words never arrive there; without a token nothing does; nothing is
// said of an account before its age step and its card; and a PostHog that doesn't answer is noticed by nobody.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createHost } from './standins/host.js';
import { createWorld } from './standins/orgs-world.js';
import { countsTo, createPosthog } from './standins/posthog.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const PAGE = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/143.0.0.0 Safari/537.36';
const TOLD = 'America/New_York';           // somewhere where the card tells, and
const ASKED = 'Asia/Kolkata';              // where it asks
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
const until = async (fn, what) => { for (let i = 0; i < 300; i += 1) { const v = await fn(); if (v) return v; await wait(20); } throw new Error(`Waited in vain for ${what}.`); };

// Where the made-up people live is where nobody is asked first; who is, says so in the test.
function liveThere({ accounts }, dir) {
  for (const a of accounts.all.values()) a.timezone = TOLD;
  const file = path.join(dir, 'sessions.json');
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replaceAll('Europe/Lisbon', TOLD));
}

const [ph, mute, none] = await Promise.all([createPosthog(), createPosthog(), createPosthog()]);
mute.mode = 'silent';
const every = [];                          // all that ever arrived, also what was deleted there later
ph.results = (e) => { every.push(e); return 'ok'; };
// Beside them: one person's Beetle where silicons really take turns, one whose PostHog never answers, and one without a token.
const [w, home, patient, bare] = await Promise.all([
  createWorld({ env: countsTo(ph), before: liveThere }), createHost({ env: countsTo(ph) }), createHost({ env: { ...countsTo(mute), NODE_TEST_CONTEXT: '' } }), createHost({ env: { ...countsTo(none), BEETLE_POSTHOG_TOKEN: '' } }),
]);
test.after(async () => { await Promise.all([w, home, patient, bare].map((x) => x.close())); await Promise.all([ph, mute, none].map((x) => x.close())); });

const uuid = (id) => w.accounts.get(id).uuid;
const of = (who, name) => ph.events.filter((e) => e.distinct_id === who && (!name || e.event === name));
const said = (who, name) => ph.until(() => of(who, name).length, `${name} of them`).then(() => of(who, name).map((e) => e.properties));
const BORN = { birth: '1990-03-04' };
// Somebody passes the age step and has the card in front of them, where it tells.
async function met(who) { await w.ok(who, 'POST', '/api/trust/age', BORN); await w.ok(who, 'PUT', '/api/measure', { shown: 1, zone: TOLD }); }

// One life on the Beetle of one person: connects an AI account, makes a silicon, starts it, writes to one and waits for its answer.
async function life(host, { quiet = false } = {}) {
  const times = [];
  const call = async (method, route, body, want = 200) => {
    const at = performance.now();
    const r = await fetch(host.url + route, { method, headers: { 'Content-Type': 'application/json', 'User-Agent': 'BeetleAndroid/1.4.0 (Android 16)' }, body: body && JSON.stringify(body) });
    const got = await r.json();
    times.push(performance.now() - at);
    assert.ok(r.status === want || (want === 200 && r.status < 300), `${method} ${route}: ${r.status} ${JSON.stringify(got)}`);
    return got;
  };
  await call('POST', '/api/trust/age', BORN);
  const shown = await call('PUT', '/api/measure', { shown: 1, zone: TOLD });
  if (!quiet) assert.equal(shown.counting, true);
  await call('POST', '/api/feed/tab-32345678/here', { here: true });
  const { step } = await call('POST', '/api/home/connect', { plugin: 'claude-code' });
  await call('POST', '/api/home/auth', { account: step.account, step: step.id, action: 'submit', code: 'MARKCODE' });
  await call('POST', '/api/silicons', { handle: 'markrover', displayName: 'MARKROVER', description: 'MARKTEXT' });
  const started = await call('POST', '/api/silicons/markrover/deploy', {});
  await call('POST', '/api/silicons/markrover/deploy', {});                                       // an update: says nothing
  for (const text of ['MARKTEXT one', 'MARKTEXT two']) {
    const before = (await call('GET', '/api/silicons/markrover/chat')).entries.length;
    await call('POST', '/api/silicons/markrover/chat', { text, nonce: `n-${text.slice(9)}-0001` });
    await until(async () => (await call('GET', '/api/silicons/markrover/chat')).entries.length >= before + 2, 'the answer');
  }
  await call('GET', '/api/silicons/nobody', undefined, 404);
  // Its AI account is at its limit: it can't answer.
  await call('POST', `/api/dev/home/accounts/${step.account}`, { limit: 90 });
  await call('POST', '/api/silicons/markrover/chat', { text: 'MARKTEXT three' });
  await until(async () => (await call('GET', '/api/silicons/markrover/chat')).entries.at(-1).error, 'its failure');
  return { times, started };
}
const DEV = '00000000-0000-4000-8000-000000000000';
// All three go on at once, beside what the other Beetle is asked.
const lives = { home: life(home), patient: life(patient), bare: life(bare, { quiet: true }) };
for (const x of Object.values(lives)) x.catch(() => {});            // said by the test that waits for it

test('every route something is said of is one there is', async () => {
  const { spokenOf } = await import('../server/measure-hooks.js');
  const code = fs.readdirSync(path.join(root, 'server')).filter((f) => f.endsWith('.js')).map((f) => fs.readFileSync(path.join(root, 'server', f), 'utf8')).join('\n');
  const routes = new Set([...code.matchAll(/\bon\('([A-Z]+)', '([^']+)'/g)].map((m) => `${m[1]} ${m[2]}`));
  for (const r of spokenOf()) assert.ok(routes.has(r), r);
});

test('somebody reads our site, signs in and passes the steps: nothing of them before the last one, and then all of it', async () => {
  const kim = uuid('c:kim');
  let jar = '';
  const keep = (r) => { assert.ok(r.status < 300, JSON.stringify(r.body)); const m = new Map(jar.split('; ').filter(Boolean).map((c) => c.split('='))); for (const c of r.cookies) { const [k, v] = c.split(';')[0].split('='); if (v) m.set(k, v); else m.delete(k); } jar = [...m].map(([k, v]) => `${k}=${v}`).join('; '); return r.body; };
  const page = (method, body, route = '/api/measure') => w.with(jar, method, route, body, { 'User-Agent': PAGE }).then(keep);
  assert.equal((await page('GET', undefined, `/api/measure?zone=${TOLD}`)).card, 'tell');
  await page('PUT', { shown: 1, zone: TOLD });
  assert.equal((await page('POST', { front: 20, about: { device: 'computer', system: 'macos', browser: 'chrome', zone: TOLD }, came: { from: 'duckduckgo.com' }, did: [{ page: '/guides' }] })).counting, true);
  assert.match(jar, /beetle_visitor=/);
  const got = await w.signIn('c:kim', { cookie: jar, back: '/guides', agent: PAGE });
  assert.ok(/beetle_sid=/.test(got.cookie) && !/beetle_visitor=/.test(got.cookie), 'they are nobody’s visitor any more');
  jar = got.cookie;
  await page('POST', { as: 'individual' }, '/api/me/start');
  await page('POST', { to: 'new' }, '/api/dev/trust');                                            // beside the stand-ins everybody has passed the steps
  assert.equal((await page('GET', undefined, `/api/measure?zone=${TOLD}`)).settled, 'age');
  const { version } = await page('POST', BORN, '/api/trust/age');
  await page('POST', { version, ticks: ['terms', 'ai'] }, '/api/trust/agree');
  await page('POST', { here: true }, '/api/feed/tab-12345678/here');
  const before = await page('GET', undefined, `/api/measure?zone=${TOLD}`);
  assert.deepEqual([before.card, before.counting], ['tell', false]);
  await wait(200);
  assert.deepEqual(ph.events.filter((e) => e.distinct_id === kim || e.event === '$identify'), []);
  await page('PUT', { shown: 1, zone: TOLD });
  const [first] = await said(kim, 'signed_in');
  assert.deepEqual([first.visit, first.door, first.source, first.site, first.account, first.platform], ['first', 'guides', 'search', 'duckduckgo.com', 'individual', 'web']);
  const [joined] = of(kim, '$identify');
  assert.equal(ph.events.find((e) => e.event === 'site_visited').distinct_id, joined.properties.$anon_distinct_id);
  await page('POST', { here: true, notices: 'on' }, '/api/feed/tab-12345678/here');
  assert.equal((await said(kim, 'beetle_opened'))[0].notices, 'on');
});

test('signing in again on a device says nothing; an app is a door of its own', async () => {
  w.accounts.add({ id: 'c:markjo', display_name: 'MARKJO', timezone: TOLD });
  const jo = uuid('c:markjo');
  // As an app does it: in a tab of the browser, and with the secret it kept.
  const verifier = 'v'.repeat(43);
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  const tab = { 'User-Agent': 'Mozilla/5.0 (Linux; Android 16) AppleWebKit/537.36 Chrome/143.0.0.0 Mobile Safari/537.36', cookie: 'beetle_count=shown.1.20270101' };
  const go = async (url, headers = tab) => (await fetch(url, { redirect: 'manual', headers })).headers.get('location');
  const back = await go(`${await go(`${w.url}/auth/app?app=com.teamofsilicons.beetle&challenge=${challenge}`)}&as=${jo}`, {});
  const { searchParams: q } = new URL(await go(back));
  const app = { 'User-Agent': 'BeetleAndroid/1.4.0 (Android 16)' };
  const { sid } = (await w.with('', 'POST', '/api/auth/app/redeem', { code: q.get('code'), verifier }, app)).body;
  w.holds('c:markjo', sid);
  await w.ok('c:markjo', 'PUT', '/api/measure', { shown: 1, zone: TOLD }, app);
  assert.deepEqual((await said(jo, 'signed_in')).map((p) => [p.visit, p.door, p.platform, p.version]), [['first', 'app', 'android', '1.4.0']]);
  const here = (await w.signIn('c:markjo', { agent: PAGE })).cookie;
  await ph.until(() => of(jo, 'signed_in').length === 2, 'the other device');
  assert.deepEqual([of(jo, 'signed_in')[1].properties.visit, of(jo, 'signed_in')[1].properties.platform], ['again', 'web']);
  await w.signIn('c:markjo', { cookie: here, agent: PAGE });
  await wait(150);
  assert.equal(of(jo, 'signed_in').length, 2);
});

test('where a yes comes first: the card comes with a silicon’s first answer, and nothing is said before the yes', async () => {
  const sam = uuid('c:sam');
  w.dms.answers = (silicon, text) => `You said MARKTEXT: ${text}`;
  const how = () => w.ok('c:sam', 'GET', `/api/measure?zone=${ASKED}`);
  await w.ok('c:sam', 'POST', '/api/trust/age', BORN);
  const first = await how();
  assert.deepEqual([first.card, first.settled, first.on], [null, null, false]);
  const feed = await fetch(`${w.url}/api/feed?tab=tab-22345678`, { headers: { cookie: w.jar('c:sam'), 'Beetle-Knows': 'orgs' } });
  await w.ok('c:sam', 'POST', '/api/silicons/quill.acme/chat', { text: 'MARKTEXT please' });
  await until(async () => (await how()).card === 'ask', 'the card after the answer');
  await wait(150);
  assert.deepEqual(of(sam), []);
  await w.ok('c:sam', 'PUT', '/api/measure', { answer: 'yes', words: 1, zone: ASKED });
  await w.ok('c:sam', 'POST', '/api/silicons/quill.acme/chat', { text: 'MARKTEXT again' });
  assert.deepEqual((await said(sam, 'silicon_talked')).map((p) => [p.way, p.whose, p.account, p.org]), [['chat', 'shared', 'individual', undefined]]);
  await feed.body.cancel();
});

test('an organization, as its owner sets it up: each change once, by a role and a random id', async () => {
  const dev = uuid('c:dev.acme');
  await met('c:dev.acme');
  await w.ok('c:dev.acme', 'POST', '/api/org/teams', { name: 'MARKTEAM', members: [] });
  await w.ok('c:dev.acme', 'PATCH', '/api/org/settings', { guests: 'admins', rights: { home: { teams: [], people: [uuid('c:ines.acme')] } } });
  await w.ok('c:dev.acme', 'POST', '/api/org/invites', { people: [{ to: 'c:rosa' }] });
  await w.ok('c:dev.acme', 'PUT', '/api/silicons/pebble.acme/who', { who: 'chosen', people: [uuid('c:ana.acme')] });
  await w.ok('c:dev.acme', 'PATCH', `/api/org/members/${uuid('c:mila.acme')}`, { admin: true });
  assert.equal((await w.as('c:dev.acme', 'PATCH', `/api/org/members/${uuid('c:mila.acme')}`, { handle: '!' })).status, 400, 'and one that was refused says nothing');
  await ph.until(() => of(dev, 'organization_changed').length >= 6, 'the changes');
  const all = of(dev, 'organization_changed').map((e) => e.properties);
  assert.deepEqual(all.map((p) => p.what), ['team_made', 'right_changed', 'setting_changed', 'member_invited', 'silicon_shared', 'role_changed']);
  assert.deepEqual([...new Set(all.map((p) => `${p.role} ${p.account} ${p.platform} ${p.version}`))], ['owner work macos 1.5.0']);
  assert.match(all[0].org, /^[0-9a-f-]{36}$/);
  assert.deepEqual(of(dev, 'invite_made').map((e) => e.properties.what), ['organization']);

  // Rosa takes the invitation up, and is a member once their work account is used.
  const rosa = uuid('c:rosa');
  await met('c:rosa');
  const waiting = (await w.ok('c:rosa', 'GET', '/api/device/accounts')).invites.find((i) => i.org_id === 'acme');
  const { work_account: work } = await w.ok('c:rosa', 'POST', `/api/org-invites/${waiting.id}/accept`);
  assert.deepEqual((await said(rosa, 'invite_accepted')).map((p) => [p.what, p.account]), [['organization', 'individual']]);
  const { cookie } = await w.signIn(work.id);
  w.holds(work.id, /beetle_sid=(\w+)/.exec(cookie)[1]);
  await wait(100);
  assert.deepEqual(of(work.uuid), []);
  await met(work.id);
  const [joined] = await said(work.uuid, 'organization_changed');
  assert.deepEqual([joined.what, joined.role, joined.org], ['member_joined', 'member', all[0].org]);

  // In a work account Settings says that this is one thing and what the organization sees another. In one's own it has no need to.
  const below = async (who) => (await w.ok(who, 'GET', `/api/measure?zone=${TOLD}`)).text.settings.about;
  assert.match(await below(work.id), /calls or files\. This is for Beetle’s team\. What Acme’s admins see is separate, and this switch doesn’t change it\.$/);
  assert.match(await below('c:rosa'), /calls or files\.$/);

  // Its owner turns it off for everyone: what there was goes, of all of them, and nobody can turn it on for themself.
  assert.equal((await w.as(work.id, 'PUT', '/api/measure/organization', { on: false })).status, 403);
  assert.equal((await w.ok('c:dev.acme', 'GET', '/api/measure/organization')).on, true);
  assert.equal((await w.ok('c:dev.acme', 'PUT', '/api/measure/organization', { on: false })).on, false);
  await ph.until(() => !of(dev).length && !of(work.uuid).length, 'the deletion');
  assert.ok(of(rosa).length, 'their own account is their own');
  assert.equal((await w.ok(work.id, 'PUT', '/api/measure', { answer: 'yes', words: 1, zone: TOLD })).settled, 'organization');
  await w.ok('c:dev.acme', 'DELETE', `/api/org/members/${work.uuid}`);
  await wait(100);
  assert.deepEqual([...of(dev), ...of(work.uuid)], []);
});

test('one person’s Beetle: connecting, making, starting and the turns of a silicon; what is added up goes when it stops', async () => {
  const { started } = await lives.home;
  await ph.until(() => of(DEV, 'silicon_talked').length, 'an answer');
  const names = of(DEV).map((e) => e.event);
  assert.deepEqual(names.filter((x) => x === 'silicon_talked').length, 1, 'once a day');
  assert.deepEqual(of(DEV, 'ai_account_tried').map((e) => [e.properties.outcome, e.properties.provider]), [['connected', 'claude']]);
  assert.deepEqual(of(DEV, 'silicon_started').map((e) => [e.properties.outcome, e.properties.source]), [[started.ok ? 'running' : 'failed', 'form']]);
  await ph.until(() => of(DEV, 'answer_failed').length, 'the one that failed');
  assert.deepEqual(of(DEV, 'answer_failed').map((e) => e.properties.reason), ['limit']);
  assert.ok(names.includes('beetle_opened'), names.join(' '));
  await ph.until(() => of(DEV, 'features_used').length, 'the features they use');
  const sums = ph.events.length;
  await home.stop();
  const late = ph.events.slice(sums);
  const turns = late.filter((e) => e.event === 'turns_ended').flatMap((e) => e.properties.turns);
  assert.deepEqual(turns.map((t) => [t.way, t.whose, t.outcome]), [['chat', 'own', 'answered'], ['chat', 'own', 'answered'], ['chat', 'own', 'failed']]);
  assert.ok(turns.every((t) => t.ms > 0 && !(t.first_ms > t.ms)), JSON.stringify(turns));
  const requests = late.filter((e) => e.event === 'requests').map((e) => e.properties);
  assert.ok(requests.some((p) => p.result === 'ok' && p.route === 'all' && p.times > 5), JSON.stringify(requests));
  assert.ok(requests.some((p) => p.result === 'refused') && requests.every((p) => p.result !== 'broken'), JSON.stringify(requests));
});

test('no name, id, word or file of anybody ever arrives', async () => {
  await w.host.stop();
  const all = JSON.stringify(every);
  assert.ok(every.length > 25, `${every.length} events`);
  for (const x of [/MARK/i, /\bc:|\bsi:|@/, /acme|globex|northwind/i, /\bkim\b|berg|rosa|\bsam\b|marlow|quill|pebble|scout|rover/i, /\b127\.0\.0\.1|tab-\d/]) assert.ok(!x.test(all), `${x}: ${all.slice(Math.max(0, all.search(x) - 120), all.search(x) + 60)}`);
  assert.ok(!/TypeError|ReferenceError|Counting went wrong|Not counted/.test(w.host.output + home.output), w.host.output.slice(-1500) + home.output.slice(-1500));
});

test('a PostHog that never answers: nothing waits for it, and Beetle still stops in a moment', async () => {
  const [slow, plain] = await Promise.all([lives.patient, lives.bare]);
  const sum = (t) => t.reduce((a, b) => a + b, 0) / t.length;
  assert.ok(mute.calls > 0, 'it was asked');
  assert.ok(sum(slow.times) < sum(plain.times) + 25, `${sum(slow.times).toFixed(1)} ms for each request, and ${sum(plain.times).toFixed(1)} ms without counting`);
  const at = Date.now();
  await patient.stop();
  assert.ok(Date.now() - at < 4000, `${Date.now() - at} ms to stop`);
  assert.ok(fs.readFileSync(path.join(patient.data, 'measure', 'queue.jsonl'), 'utf8').includes('silicon_talked'), 'what it could not send waits in a file');
});

test('without a token nothing is sent, asked or shown', async () => {
  const state = await fetch(`${bare.url}/api/measure?zone=${TOLD}`).then((r) => r.json());
  assert.deepEqual([state.card, state.counting, state.settled], [null, false, 'not_here']);
  await lives.bare;
  await bare.stop();
  assert.equal(none.calls, 0);
  assert.equal(none.requests.length, 0);
});
