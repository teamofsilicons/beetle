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
const until = async (fn, what) => { for (let i = 0; i < 100; i += 1) { const v = await fn(); if (v) return v; await new Promise((r) => { setTimeout(r, 40); }); } throw new Error(`never: ${what}`); };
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
