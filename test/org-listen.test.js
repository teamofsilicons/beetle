// What is changed at Silicon Organizations' own site holds here within seconds, while somebody of the organization has Beetle open
// (server/org-listen.js): with one stream for an organization, an admin's where there is one, and never more than so many.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createWorld } from './standins/orgs-world.js';

const w = await createWorld({ env: { BEETLE_ORG_STREAMS: '2', BEETLE_ORG_LINGER: '150' } });
test.after(() => w.close());
const { ok, page } = w;
const uuid = (id) => w.accounts.get(id).uuid;
const acme = w.orgs.get('acme');
const team = (name) => [...acme.teams.values()].find((t) => t.name === name);
const until = async (fn, what) => { for (const end = Date.now() + 30000; Date.now() < end;) { const v = await fn(); if (v) return v; await new Promise((r) => { setTimeout(r, 40); }); } throw new Error(`never: ${what}`); };
const as = () => [...w.orgs.live].map((s) => s.id).sort();
// Done at Silicon Organizations, past Beetle: by whom, and what.
const there = async (who, body) => { const r = await fetch(`${w.base}/orgs/v1/orgs/acme/actions`, { method: 'POST', headers: { Authorization: `Bearer ${w.accounts.tokens(uuid(who)).apps['silicon-organizations'].access_token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); assert.equal(r.status, 200, await r.text()); };

test('one stream while somebody has Beetle open, an admin’s as soon as one is there, and none after', async () => {
  assert.deepEqual(as(), []);
  const theo = await page('c:theo.acme');
  await until(() => as().join() === 'c:theo.acme', 'a member’s stream');
  const ana = await page('c:ana.acme');
  await until(() => as().join() === 'c:ana.acme', 'the admin’s in its place');
  const ines = await page('c:ines.acme');
  await new Promise((r) => { setTimeout(r, 100); });
  assert.deepEqual(as(), ['c:ana.acme']);
  ana.close();
  await until(() => as().length === 1 && as()[0] !== 'c:ana.acme', 'somebody else’s again');
  theo.close(); ines.close();
  await until(() => !as().length, 'none');
});
for (const who of ['c:ana.acme', 'c:bochen.acme']) test(`a role, a team and a silicon follow what was done there, heard by ${who}’s stream`, async () => {
  const [listens, theo] = await Promise.all([page(who), page('c:theo.acme')]);
  await until(() => as().includes(who) || as().includes('c:theo.acme'), 'a stream');
  const list = async () => (await ok('c:theo.acme', 'GET', '/api/rail')).items.map((i) => i.key);
  assert.ok(!(await list()).includes('s:atlas.acme'));
  theo.events.length = 0;
  listens.events.length = 0;
  await there('c:dev.acme', { action: 'team_member_add', team: team('Design').id, member: uuid('c:theo.acme') });
  await theo.heard('me');
  await theo.heard('rail', (e) => e.item.key === 's:atlas.acme');
  await listens.heard('org', (e) => e.change === 'teams');
  assert.ok((await ok('c:theo.acme', 'GET', '/api/me')).org.teams.some((t) => t.name === 'Design'));
  theo.events.length = 0;
  await there('c:dev.acme', { action: 'team_member_remove', team: team('Design').id, member: uuid('c:theo.acme') });
  await theo.heard('rail.gone', (e) => e.key === 's:atlas.acme');
  assert.equal((await w.as('c:theo.acme', 'GET', '/api/silicons/atlas.acme')).status, 403);
  await there('c:dev.acme', { action: 'admin_set', member: uuid('c:theo.acme'), admin: true });
  await theo.heard('rail', (e) => e.item.key === 's:ledger.acme');
  assert.equal((await ok('c:theo.acme', 'GET', '/api/me')).org.role, 'admin');
  await there('c:dev.acme', { action: 'admin_set', member: uuid('c:theo.acme'), admin: false });
  await theo.heard('rail.gone', (e) => e.key === 's:ledger.acme');
  listens.close(); theo.close();
  await until(() => !as().length, 'none');
});
test('a stream that ends is opened again, and what was missed meanwhile is read', async () => {
  const ana = await page('c:ana.acme');
  await until(() => as().length, 'a stream');
  for (const how of ['reconnect', 'unavailable']) {
    const [was] = w.orgs.live;
    w.orgs.say(how);
    ana.events.length = 0;
    await there('c:dev.acme', { action: 'team_create', name: `After ${how}` });
    await until(() => w.orgs.live.size && !w.orgs.live.has(was), `another after ${how}`);
    await ana.heard('org', (e) => e.change === 'teams');
  }
  ana.events.length = 0;
  await there('c:dev.acme', { action: 'invite', target: 'pia@example.com', handle: 'pia', teams: [] });
  await ana.heard('org', (e) => e.change === 'invites');
  ana.close();
  await until(() => !as().length, 'none');
});
test('who is taken out there is signed out of all their devices here, and who leaves too', async () => {
  const [ana, bo, lee] = await Promise.all([page('c:ana.acme'), page('c:bochen.acme'), page('c:lee')]);
  await until(() => as().join() === 'c:ana.acme', 'the admin’s stream');
  await there('c:dev.acme', { action: 'member_remove', member: uuid('c:bochen.acme') });
  assert.deepEqual((({ for: f, why }) => [f, why])(await bo.heard('account.gone')), ['c:bochen.acme', 'removed']);
  await until(() => bo.over(), 'its stream ends');
  assert.equal((await w.as('c:bochen.acme', 'GET', '/api/rail')).status, 401);
  await ana.heard('org', (e) => e.change === 'members');
  assert.ok(!lee.events.some((e) => e.type === 'org' || e.type === 'account.gone'));
  // The one whose stream it is: it says so, and another’s goes on.
  const ines = await page('c:ines.acme');
  await there('c:dev.acme', { action: 'member_remove', member: uuid('c:ana.acme') });
  await ana.heard('account.gone');
  await until(() => as().join() === 'c:ines.acme', 'Inès’ stream');
  ines.close(); lee.close();
  await until(() => !as().length, 'none');
});
test('there are never more streams than set, one that waits takes the place of one that ended, and a full house is tried again', async () => {
  const a = await page('c:theo.acme');
  const g = await page('c:dev.globex');
  await until(() => as().length === 2, 'two');
  const again = await page(['c:dev', 'c:dev.acme'], { beside: true });
  await until(() => as().join() === 'c:dev.acme,c:dev.globex', 'an account beside the one in use counts');
  for (const p of [a, g, again]) p.close();
  await until(() => !as().length, 'none');
  w.orgs.most = 0;
  const p = await page('c:theo.acme');
  await until(() => w.orgs.asked.filter((x) => x === 'GET /v1/orgs/acme/events').length, 'asked');
  assert.equal((await w.as('c:theo.acme', 'GET', '/api/me')).status, 200, 'without a stream all goes on');
  w.orgs.most = 128;
  await until(() => as().join() === 'c:theo.acme', 'let in later');
  p.close();
});
test('another handle given there is theirs here at once, with all that was theirs', async () => {
  const INES = 'c:ines.acme';
  const NEW = 'c:inesm.acme';
  const device = { name: 'Her phone', platform: 'android', push: 'token-of-ines-aaaaaaaaaaaaaaaaaaaaaaaa', can: { notify: true, orgs: true, choices: true } };
  await ok(INES, 'PUT', '/api/phone/devices/phone-ines', device);
  const phone = (await ok(INES, 'GET', '/api/phone')).devices[0].id;
  const bids = (id, method, route, body) => w.silicon('pebble.acme', method, `${route}&carbon=${id}`, body);
  await bids(INES, 'POST', `/phone/requests?device=${phone}`, { caps: ['notify'], why: 'To help' });
  await ok(INES, 'PUT', '/api/phone/access/silicons/pebble.acme', { target: phone, notify: 'yes' });
  await ok(INES, 'PUT', '/api/notify', { mute: null, quiet: { days: [1], from: '22:00', to: '07:00', tz: 'Europe/Lisbon', calls: false } });
  const ask = await ok(INES, 'POST', '/api/org/silicon-requests', { name: 'Moss', about: 'Keeps the plants.' });
  const list = await ok(INES, 'GET', '/api/rail');
  const dev = await page('c:dev.acme');
  await until(() => as().includes('c:dev.acme'), 'the owner’s stream');
  await there('c:dev.acme', { action: 'member_rename', member: uuid(INES), handle: 'inesm' });
  await until(async () => (await ok(INES, 'GET', '/api/me')).account.id === NEW, 'the new id');
  const now = await ok(INES, 'GET', '/api/phone');
  assert.deepEqual(now.devices.map((d) => [d.id, d.name]), [[phone, 'Her phone']], 'the same phone, under the same reference');
  assert.equal((await bids(NEW, 'POST', `/phone/notify?device=${phone}`, { title: 'Hello', text: 'Still here.' })).status, 200, 'and what she allowed');
  assert.equal((await bids(INES, 'POST', `/phone/notify?device=${phone}`, { title: 'Hello', text: 'Who?' })).status >= 400, true, 'nobody has the old one');
  assert.equal((await ok(INES, 'GET', '/api/notify')).quiet.from, '22:00');
  assert.deepEqual((await ok(INES, 'GET', '/api/rail')).items.map((i) => i.key).sort(), list.items.map((i) => i.key).sort());
  assert.equal((await ok('c:dev.acme', 'GET', '/api/silicon-requests')).items.find((x) => x.id === ask.id).silicon.id, NEW);
  dev.close();
});
test('the server wrote nothing it wouldn’t want read', () => assert.ok(!/TypeError|ReferenceError|Error:/.test(w.host.output), w.host.output.slice(-2000)));
