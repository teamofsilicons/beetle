// An organization in Beetle, from making one to leaving it (docs/organizations.md, sections 3 and 9), against a stand-in for Silicon
// Organizations that keeps its rules. Who may ask for what is one table here: every address, for everybody there is.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createWorld } from './standins/orgs-world.js';

const w = await createWorld();
test.after(() => w.close());
const uuid = (id) => w.accounts.get(id).uuid;
const acme = w.orgs.get('acme');
const team = (name) => [...acme.teams.values()].find((t) => t.name === name).id;
const no = async (who, method, route, body, status, code) => { const r = await w.as(who, method, route, body); assert.equal(r.status, status, `${method} ${route} as ${who}: ${JSON.stringify(r.body).slice(0, 300)}`); if (code) assert.equal(r.body.error.code, code, `${method} ${route} as ${who}`); return r.body.error; };
const ok = (...a) => w.ok(...a);
const logged = async (what) => (await ok('c:dev.acme', 'GET', '/api/org/log?limit=50')).items.find((e) => e.what === what);

// ---------- who may ask for what ----------

const OWNER = 'c:dev.acme'; const ADMIN = 'c:ana.acme'; const LEAD = 'c:ines.acme'; const MAKER = 'c:mila.acme'; const MEMBER = 'c:theo.acme'; const GUEST = 'c:sam';
const ALL = [OWNER, ADMIN, LEAD, MAKER, MEMBER, GUEST];
// 2: yes. 3: 403 no_right. o: 403 organization_only.
const TABLE = {
  'GET /api/org': '22222o', 'GET /api/org/members': '22222o', 'GET /api/org/teams': '22222o', 'GET /api/org/silicons': '22222o', 'GET /api/org/activity': '22222o',
  'GET /api/org/invites': '22233o', 'GET /api/org/log': '22233o', 'GET /api/org/log.csv': '22233o',
  'GET /api/org/guests': '22323o',                                                  // Mila made Quill and looks after it
  'GET /api/org/sign-ins': '22333o', 'GET /api/org/owners': '23333o',
  'GET /api/home': '223232', 'GET /api/home/models': '223232', 'GET /api/blueprint': '222232',
  'GET /api/silicons/pebble.acme/who': '22333x', 'GET /api/silicons/quill.acme/who': '22323x', 'GET /api/silicons/quill.acme/share': '22323x',
  'GET /api/silicons/atlas.acme': '22333x', 'GET /api/silicons/pebble.acme': '22222x', 'GET /api/silicons/quill.acme': '222222',
  'GET /api/silicons/pebble.acme/logs': '22333x', 'GET /api/silicons/pebble.acme/files': '22333x',
  'PATCH /api/org {}': '22333o', 'PATCH /api/org/settings {}': '22333o', 'POST /api/org/teams {"name":""}': '44333o', 'POST /api/org/invites {}': '44433o',
  'POST /api/org/silicons/bring {"uuid":"x"}': '44333o', 'PUT /api/silicons/atlas.acme/who {}': '22333x', 'POST /api/silicons/atlas.acme/share {"to":""}': '44333x',
};
test('every address, for everybody there is', async () => {
  const wrong = [];
  await Promise.all(Object.entries(TABLE).map(async ([ask, want]) => {
    const [method, route, ...json] = ask.split(' ');
    for (const [i, who] of ALL.entries()) {
      const r = await w.as(who, method, route, json.length ? JSON.parse(json.join(' ')) : undefined);
      const code = r.body?.error?.code;
      const fits = { 2: r.status === 200, 3: r.status === 403 && ['no_right', 'not_custodian'].includes(code), o: r.status === 403 && code === 'organization_only', x: [403, 404].includes(r.status), 4: [400, 404].includes(r.status) }[want[i]];
      if (!fits) wrong.push(`${who} ${ask}: wanted ${want[i]}, got ${r.status} ${code || ''}`);
    }
  }));
  assert.deepEqual(wrong, []);
});
test('somebody of another organization sees nothing of this one', async () => {
  for (const h of ['pebble.acme', 'quill.acme', 'atlas.acme']) assert.ok([403, 404].includes((await w.as('c:dev.globex', 'GET', `/api/silicons/${h}`)).status), h);
  const { members } = await ok('c:dev.globex', 'GET', '/api/org/members');
  assert.ok(members.every((m) => m.id.endsWith('.globex')));
  assert.equal((await w.as('c:dev.globex', 'GET', `/api/org/members/${uuid(MEMBER)}`)).status, 404);
});
test('a member reads the log about themself alone, and not who did it', async () => {
  const mine = `person=${uuid(MEMBER)}`;
  await ok(ADMIN, 'PUT', `/api/org/members/${uuid(MEMBER)}/silicons/atlas.acme`);
  const line = async (who) => (await ok(who, 'GET', `/api/org/log?${mine}`)).items.find((e) => e.what === 'silicon.who');
  assert.deepEqual((({ by, text }) => [by.id, text])(await line(ADMIN)), [ADMIN, 'Ana Ruiz let Theo Park use Atlas.']);
  assert.deepEqual((({ by, text }) => [by, text])(await line(MEMBER)), [{ uuid: null, id: null, name: 'Somebody' }, 'Somebody let Theo Park use Atlas.']);
  const { items, missing, why } = await ok(MEMBER, 'GET', `/api/org/log?${mine}`);
  assert.deepEqual([missing, why], ['organizations', 'admins_only']);
  for (const e of items) assert.ok([null, uuid(MEMBER)].includes(e.by?.uuid ?? null) && [e.by?.uuid, e.about.person].includes(uuid(MEMBER)), JSON.stringify(e));
  assert.ok(!/Ana|Dev Marlow/.test(JSON.stringify(items)));
  const csv = await w.as(MEMBER, 'GET', `/api/org/log.csv?${mine}`);
  assert.equal(csv.status, 200);
  assert.ok(!/Ana Ruiz|c:ana/.test(JSON.stringify(csv.body)));
  for (const q of ['', `?person=${uuid(ADMIN)}`, `?team=${team('Design')}`, `?${mine}&person=${uuid(ADMIN)}`]) for (const at of ['log', 'log.csv']) await no(MEMBER, 'GET', `/api/org/${at}${q}`, undefined, 403, 'no_right');
  await ok(ADMIN, 'DELETE', `/api/org/members/${uuid(MEMBER)}/silicons/atlas.acme`);
});
test('a member sees themself, who runs it and their teams, and of others no activity', async () => {
  const { members, all } = await ok('c:bochen.acme', 'GET', '/api/org/members');
  assert.equal(all, false);
  assert.ok(!members.some((m) => m.id === MEMBER), 'not in a team of theirs');
  const ana = members.find((m) => m.id === ADMIN);
  assert.ok(ana && !('last_seen' in ana) && !('here' in ana));
  const one = await ok('c:bochen.acme', 'GET', `/api/org/members/${ana.uuid}`);
  assert.ok(!('sign_ins' in one) && !('activity' in one) && !('rights' in one));
  assert.ok(!one.silicons.some((x) => x.handle === 'ledger.acme'), 'not the name of a silicon they can’t use');
  assert.deepEqual((await ok('c:bochen.acme', 'GET', '/api/org/activity')).people.map((p) => p.id), ['c:bochen.acme']);
});
test('a team’s admin sees the activity of their team alone', async () => {
  const { people } = await ok(LEAD, 'GET', '/api/org/activity');
  assert.deepEqual(people.map((p) => p.id).sort(), [LEAD, MEMBER].sort());
  const log = await ok(LEAD, 'GET', '/api/org/log?limit=200');
  const theirs = new Set([uuid(LEAD), uuid(MEMBER)]);
  assert.ok(log.items.length && log.items.every((e) => theirs.has(e.by?.uuid) || theirs.has(e.about?.person) || e.about?.team === team('Support')));
});

// ---------- made ----------

test('an organization is made once, from an individual account, and its work account signs in', async () => {
  const noor = 'c:noor';
  assert.deepEqual((await ok(noor, 'GET', '/api/orgs/available?name=Blue%20Fern!')).id, 'blue-fern');
  const taken = await ok(noor, 'GET', '/api/orgs/available?id=acme');
  assert.equal(taken.available, false);
  assert.ok(taken.ideas.length && taken.ideas.every((x) => x !== 'acme'));
  assert.equal((await ok(noor, 'GET', '/api/orgs/available?id=ab')).available, false);
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  const logo = await ok(noor, 'POST', '/api/orgs/logo', new Uint8Array(png), { 'Content-Type': 'image/png' });
  assert.match(logo.url, /^http/);
  await no(noor, 'POST', '/api/orgs/logo', 'x', 415);
  assert.deepEqual(await ok(noor, 'GET', '/api/orgs/making?key=making-fern-1'), { state: 'none' });
  const body = { key: 'making-fern-1', org_id: 'fern', name: 'Blue Fern', handle: 'noor', logo_id: logo.logo_id };
  await no(noor, 'POST', '/api/orgs', { ...body, org_id: 'acme', key: 'making-fern-0' }, 409, 'org_taken');
  await no(noor, 'POST', '/api/orgs', { ...body, key: '' }, 400);
  await no(OWNER, 'POST', '/api/orgs', body, 403, 'individual_only');
  const r = await w.as(noor, 'POST', '/api/orgs', body);
  assert.equal(r.status, 201);
  assert.deepEqual([r.body.org.org_id, r.body.org.logo_url, r.body.work_account.id, r.body.next], ['fern', logo.url, 'c:noor.fern', '/auth/start?add=1&want=c%3Anoor.fern']);
  assert.deepEqual((await ok(noor, 'POST', '/api/orgs', body)).work_account, r.body.work_account, 'the same key: the same one');
  const again = await ok(noor, 'GET', '/api/orgs/making?key=making-fern-1');
  assert.deepEqual([again.state, again.org.name, again.work_account.id], ['complete', 'Blue Fern', 'c:noor.fern']);
  assert.equal((await ok(noor, 'GET', '/api/me')).start, null, 'not asked again how they use Beetle');
  // The sign-in through Silicon Accounts puts the work account beside the individual one.
  const got = await w.signIn('c:noor.fern', { cookie: w.jar(noor), add: true, want: 'c:noor.fern', back: '/#/org/new' });
  assert.match(got.to, /^\/@noor\.fern\//);
  const me = (await w.with(got.cookie, 'GET', '/api/me')).body;
  assert.deepEqual([me.account.id, me.org.role, me.can.owners, me.home_made, me.space.name], ['c:noor.fern', 'owner', true, false, 'Blue Fern']);
  const here = (await w.with(got.cookie, 'GET', '/api/device/accounts')).body;
  assert.deepEqual(here.accounts.map((a) => a.account.id).sort(), ['c:noor', 'c:noor.fern']);
  assert.deepEqual((await w.with(got.cookie, 'GET', '/api/me', undefined, { 'Beetle-Account': noor })).body.account.id, noor);
});

// ---------- its name, its settings ----------

test('its name changes once: whoever saw an older one is told', async () => {
  const { org } = await ok(ADMIN, 'GET', '/api/org');
  const next = await ok(ADMIN, 'PATCH', '/api/org', { name: 'Acme Labs', version: org.version });
  assert.equal(next.org.name, 'Acme Labs');
  await no(ADMIN, 'PATCH', '/api/org', { name: 'Else', version: org.version }, 409, 'changed');
  assert.equal((await ok(MEMBER, 'GET', '/api/me')).space.name, 'Acme Labs');
  await no(ADMIN, 'PATCH', '/api/org', { admins_manage_teams: false }, 403, 'no_right');
  assert.equal((await ok(OWNER, 'PATCH', '/api/org', { admins_manage_teams: false })).admins_manage_teams, false);
  assert.equal((await ok(OWNER, 'PATCH', '/api/org', { admins_manage_teams: true, name: 'Acme' })).admins_manage_teams, true);
});
test('a right to the Home is given to a team, and taken back at once', async () => {
  await no(MEMBER, 'GET', '/api/home', undefined, 403, 'no_right');
  const { settings } = await ok(ADMIN, 'PATCH', '/api/org/settings', { rights: { home: { teams: [team('Support'), team('Operations'), 't_nowhere'], people: [] } } });
  assert.deepEqual(settings.rights.home.teams, [team('Support'), team('Operations')]);
  const home = await ok(MEMBER, 'GET', '/api/home');
  assert.deepEqual([home.key_name, home.usage, home.can.configure], ['Acme’s Home', false, false]);
  assert.equal((await ok(MEMBER, 'GET', '/api/me')).can.home, true);
  assert.equal((await ok(ADMIN, 'GET', `/api/org/members/${uuid(MEMBER)}`)).rights.home, `team:${team('Support')}`);
  await no(MEMBER, 'PUT', '/api/home/routing', {}, 403, 'no_right');
  await ok(ADMIN, 'PATCH', '/api/org/settings', { rights: { home: { teams: [team('Operations')], people: [] } } });
  await no(MEMBER, 'GET', '/api/home', undefined, 403, 'no_right');
  assert.match((await logged('settings.rights')).text, /^Ana Ruiz set who may see the Home: Operations\.$/);
});

// ---------- who can use a silicon ----------

test('a silicon is for everyone, or for who is chosen', async () => {
  const mine = async (who) => (await ok(who, 'GET', '/api/silicons')).items?.map((x) => x.handle) || (await ok(who, 'GET', '/api/silicons')).map((x) => x.handle);
  assert.ok((await mine(MEMBER)).includes('pebble.acme'));
  const got = await ok(ADMIN, 'PUT', '/api/silicons/pebble.acme/who', { use: { who: 'chosen', teams: [team('Design')] } });
  assert.ok(got.lost.includes('Theo Park') && !got.people.some((p) => p.id === MEMBER));
  assert.equal(got.people.find((p) => p.id === 'c:bochen.acme').why, `team:${team('Design')}`);
  assert.ok(!(await mine(MEMBER)).includes('pebble.acme'));
  await no(MEMBER, 'GET', '/api/silicons/pebble.acme', undefined, 403);
  await no(MEMBER, 'POST', '/api/silicons/pebble.acme/chat', { text: 'Hello' }, 403);
  // One person, from their own page.
  assert.equal((await ok(ADMIN, 'PUT', `/api/org/members/${uuid(MEMBER)}/silicons/pebble.acme`)).silicons.find((x) => x.handle === 'pebble.acme').why, 'person');
  assert.ok((await mine(MEMBER)).includes('pebble.acme'));
  assert.ok(!(await ok(ADMIN, 'DELETE', `/api/org/members/${uuid(MEMBER)}/silicons/pebble.acme`)).silicons.some((x) => x.handle === 'pebble.acme'));
  assert.equal((await no(ADMIN, 'DELETE', `/api/org/members/${uuid('c:bochen.acme')}/silicons/pebble.acme`, undefined, 409, 'by_team_or_everyone')).details.why, `team:${team('Design')}`);
  assert.deepEqual((await ok(ADMIN, 'PUT', '/api/silicons/pebble.acme/who', { use: { who: null, teams: [], people: [] }, open: false })).lost, []);
  assert.ok((await mine(MEMBER)).includes('pebble.acme'));
  await no(ADMIN, 'PUT', '/api/silicons/pebble.acme/who', { use: { who: 'some' } }, 400);
});

// ---------- making silicons ----------

test('a silicon is made into the organization, by who may and in the name of who let them', async () => {
  await no(MEMBER, 'POST', '/api/silicons', { handle: 'mine', displayName: 'Mine' }, 403, 'no_right');
  const ids = await ok(ADMIN, 'GET', '/api/ids/available?id=si:birch');
  assert.deepEqual([ids.id, ids.available], ['si:birch.acme', true]);
  const a = await ok(ADMIN, 'POST', '/api/silicons', { handle: 'birch', displayName: 'Birch', use: { who: 'chosen', teams: [team('Support')], people: [] } });
  assert.deepEqual([a.handle, a.owner, a.maker.id, a.role, a.org.org_id], ['birch.acme', 'org:acme', ADMIN, 'custodian', 'acme']);
  assert.equal((await ok(MEMBER, 'GET', '/api/silicons/birch.acme')).why, `team:${team('Support')}`);
  await no(ADMIN, 'POST', '/api/silicons', { handle: 'pebble', displayName: 'Other' }, 409);
  // Mila's team may make them, and Dev gave it that right.
  const b = await ok(MAKER, 'POST', '/api/silicons', { handle: 'cedar', displayName: 'Cedar' });
  assert.deepEqual([b.maker.id, b.maker.as.id, b.can.manage, b.can.remove], [MAKER, OWNER, true, false]);
  assert.match((await logged('silicon.made')).text, /^Mila Novak made Cedar in Dev Marlow’s name\.$/);
  await no(MAKER, 'DELETE', '/api/silicons/cedar.acme', { confirm: 'cedar.acme' }, 403, 'no_right');
});
test('a member asks, and an admin’s yes makes it', async () => {
  const asked = await ok(MEMBER, 'POST', '/api/org/silicon-requests', { name: 'Heron', about: 'Reads the news for Support.' });
  assert.equal(asked.state, 'waiting');
  assert.equal((await ok(MEMBER, 'POST', '/api/org/silicon-requests', { name: 'Heron', about: 'Again' })).id, asked.id, 'once');
  const { items } = await ok(ADMIN, 'GET', '/api/silicon-requests');
  const one = items.find((x) => x.id === asked.id);
  assert.deepEqual([one.may_answer, one.mine, one.silicon.name, one.title], [true, false, 'Theo Park', 'Theo Park asks to make Heron']);
  const theirs = async (id) => (await ok(MEMBER, 'GET', '/api/silicon-requests')).items.find((x) => x.id === id);
  assert.deepEqual([(await theirs(asked.id)).title, (await theirs(asked.id)).says], ['You asked for Heron', 'It waits for one of Acme’s owners and admins.']);
  const made = await w.as(ADMIN, 'POST', '/api/silicons', { request: asked.id, rev: one.rev, handle: 'heron', displayName: 'Heron', description: 'Reads the news for Support.' });
  assert.ok([200, 201].includes(made.status), JSON.stringify(made.body).slice(0, 300));
  assert.equal(made.body.handle, 'heron.acme');
  const after = (await ok(MEMBER, 'GET', '/api/silicon-requests')).items.find((x) => x.id === asked.id);
  assert.notEqual(after?.state, 'waiting');
  const second = await ok(MEMBER, 'POST', '/api/org/silicon-requests', { name: 'Stork', about: 'Brings the post.' });
  await ok(ADMIN, 'POST', `/api/silicon-requests/${second.id}/decline`, { reason: 'Heron can do that too.' });
  const no = await theirs(second.id);
  assert.deepEqual([no.title, no.says, no.reason], [`${no.answeredBy.name} declined Stork`, 'They told you: “Heron can do that too.”', 'Heron can do that too.'], 'to who asked');
  const said = async (who) => { const x = (await ok(who, 'GET', '/api/silicon-requests')).items.find((i) => i.id === second.id); return [x.title, x.says]; };
  assert.deepEqual(await said(ADMIN), ['You declined Stork', 'You told Theo Park: “Heron can do that too.”'], 'to who answered');
  assert.deepEqual(await said(OWNER), [`${no.answeredBy.name} declined Stork`, 'They told Theo Park: “Heron can do that too.”'], 'to another owner');
});
test('a silicon of the organization asks its owners and admins', async () => {
  const mine = (await ok(ADMIN, 'GET', '/api/silicon-requests')).items.find((x) => x.silicon.handle === 'pebble.acme');
  assert.deepEqual([mine.wish.name, mine.may_answer, mine.org], ['Porter', true, 'acme'], 'asked as the stand-in began');
  assert.ok(!(await ok(MEMBER, 'GET', '/api/silicon-requests')).items.some((x) => x.id === mine.id));
  await ok(ADMIN, 'POST', `/api/silicon-requests/${mine.id}/decline`, { reason: 'Not now.' });
  const theirs = (await w.silicon('pebble.acme', 'GET', '/silicon-requests')).body.items[0];
  assert.deepEqual([theirs.state, theirs.reason], ['declined', 'Not now.']);
});
test('whoever let somebody make silicons is away: it becomes a question', async () => {
  await ok(OWNER, 'DELETE', `/api/org/members/${uuid(OWNER)}/sign-ins`);
  const r = await w.as(MAKER, 'POST', '/api/silicons', { handle: 'elm', displayName: 'Elm', description: 'Plants trees.' });
  assert.deepEqual([r.status, r.body.request.state], [202, 'waiting']);
  const one = (await ok(ADMIN, 'GET', '/api/silicon-requests')).items.find((x) => x.id === r.body.request.id);
  assert.deepEqual([one.wish.name, one.wish.id, one.silicon.id], ['Elm', 'si:elm.acme', MAKER]);
  const { accounts } = (await w.as(null, 'POST', '/api/dev/accounts', { accounts: [OWNER] })).body;
  w.holds(OWNER, accounts[0].sid);
  await ok(OWNER, 'GET', '/api/org');
});
test('one in the organization that isn’t in Beetle is brought, with a new key', async () => {
  const { elsewhere } = await ok(ADMIN, 'GET', '/api/org/silicons');
  assert.deepEqual(elsewhere.map((x) => x.id), ['si:echo.acme']);
  assert.ok(!('elsewhere' in await ok(MEMBER, 'GET', '/api/org/silicons')));
  const got = await ok(ADMIN, 'POST', '/api/org/silicons/bring', { uuid: elsewhere[0].uuid });
  assert.equal(got.handle, 'echo.acme');
  assert.deepEqual((await ok(ADMIN, 'GET', '/api/org/silicons')).elsewhere, []);
});

// ---------- people and teams ----------

test('people are invited, and an invitation is accepted, declined, sent again and taken back', async () => {
  const sam = { to: 'c:sam', handle: 'sam', teams: [team('Support')] };
  const { results } = await ok(ADMIN, 'POST', '/api/org/invites', { key: 'k1', people: [sam, { to: 'lou@example.com' }, { to: 'nonsense' }, { to: 'c:noor', handle: 'theo' }] });
  assert.deepEqual(results.map((r) => r.ok), [true, true, false, false]);
  assert.deepEqual([results[1].invite.handle, results[3].error.code], ['lou', 'handle_taken']);
  assert.equal((await ok(ADMIN, 'POST', '/api/org/invites', { key: 'k1', people: [sam] })).results[0].invite.id, results[0].invite.id, 'the same key invites once');
  await no(LEAD, 'POST', '/api/org/invites', { people: [] }, 400);
  assert.equal((await ok(LEAD, 'POST', '/api/org/invites', { people: [{ to: 'pia@example.com', teams: [team('Design')] }] })).results[0].ok, false, 'into their own teams only');
  const which = results[0].invite.id;
  await no('c:rosa', 'GET', `/api/org-invites/${which}`, undefined, 403, 'other_account');
  assert.deepEqual((({ org_name, handle }) => [org_name, handle])(await ok('c:sam', 'GET', `/api/org-invites/${which}`)), ['Acme', 'sam']);
  assert.equal((await ok('c:sam', 'GET', '/api/orgs')).invites.length, 1);
  const yes = await ok('c:sam', 'POST', `/api/org-invites/${which}/accept`);
  assert.deepEqual([yes.work_account.id, yes.org.org_id], ['c:sam.acme', 'acme']);
  await no('c:sam', 'POST', `/api/org-invites/${which}/accept`, {}, 410, 'link_over');
  assert.deepEqual((await ok(ADMIN, 'GET', `/api/org/members/${yes.work_account.uuid}`)).teams.map((t) => t.name), ['Support']);
  const lou = results[1].invite.id;
  assert.equal((await ok(ADMIN, 'POST', `/api/org/invites/${lou}/again`)).invite.id, lou);
  await ok(ADMIN, 'DELETE', `/api/org/invites/${lou}`);
  assert.equal((await ok(ADMIN, 'GET', '/api/org/invites')).invites.find((i) => i.id === lou).status, 'cancelled');
  const globex = (await ok('c:dev', 'GET', '/api/orgs')).invites[0];
  await ok('c:dev', 'POST', `/api/org-invites/${globex.id}/decline`);
  assert.deepEqual((await ok('c:dev', 'GET', '/api/orgs')).invites, []);
});
test('a role and teams change for somebody at once, and a new handle keeps everything that is theirs', async () => {
  const bo = uuid('c:bochen.acme');
  await no(MEMBER, 'PATCH', `/api/org/members/${bo}`, { admin: true }, 404);
  await no('c:bochen.acme', 'PATCH', `/api/org/members/${bo}`, { admin: true }, 403, 'no_right');
  assert.equal((await ok(ADMIN, 'PATCH', `/api/org/members/${bo}`, { admin: true })).role, 'admin');
  assert.equal((await ok('c:bochen.acme', 'GET', '/api/me')).can.settings, true, 'in their very next answer');
  await ok(ADMIN, 'PATCH', `/api/org/members/${bo}`, { admin: false, teams: [team('Design'), team('Support')], team_admin: [team('Design')] });
  const me = await ok('c:bochen.acme', 'GET', '/api/me');
  assert.deepEqual([me.can.settings, me.org.teams.map((t) => `${t.name}${t.admin ? '*' : ''}`).sort()], [false, ['Design*', 'Support']]);
  await ok('c:bochen.acme', 'PUT', '/api/notify', { mute: { until: null } });
  await no(ADMIN, 'PATCH', `/api/org/members/${bo}`, { handle: 'theo' }, 409, 'handle_taken');
  assert.equal((await ok(ADMIN, 'PATCH', `/api/org/members/${bo}`, { handle: 'bo-chen' })).id, 'c:bo-chen.acme');
  const jar = w.jar('c:bochen.acme');
  assert.equal((await w.with(jar, 'GET', '/api/me')).body.account.id, 'c:bo-chen.acme');
  assert.equal((await w.with(jar, 'GET', '/api/notify')).body.mute.until, null, 'still muted');
  assert.ok((await ok(ADMIN, 'GET', '/api/silicons/atlas.acme/who')).people.some((p) => p.id === 'c:bo-chen.acme'));
});
test('a team is made, changed and taken away, and says which silicons were only for it', async () => {
  const t = await ok(ADMIN, 'POST', '/api/org/teams', { name: 'Sales', description: 'Sells.', members: [uuid(MEMBER)] });
  assert.deepEqual([t.name, t.members], ['Sales', [uuid(MEMBER)]]);
  const r = await w.as(ADMIN, 'POST', '/api/org/teams', { name: 'Sales' });
  assert.equal(r.status, 409);
  const u = await ok(ADMIN, 'PATCH', `/api/org/teams/${t.id}`, { name: 'Sales and success', add: [uuid(LEAD)], admins: [uuid(MEMBER)] });
  assert.deepEqual([u.name, u.members.length, u.admins], ['Sales and success', 2, [uuid(MEMBER)]]);
  await no(MEMBER, 'PATCH', `/api/org/teams/${t.id}`, { name: 'Mine' }, 403, 'no_right');
  assert.equal((await ok(MEMBER, 'PATCH', `/api/org/teams/${t.id}`, { remove: [uuid(LEAD)] })).members.length, 1, 'its admin decides who is in it');
  await ok(ADMIN, 'PUT', '/api/silicons/birch.acme/who', { use: { who: 'chosen', teams: [t.id], people: [] } });
  assert.deepEqual(await ok(ADMIN, 'DELETE', `/api/org/teams/${t.id}`), { ok: true, silicons: ['birch.acme'] });
  await no(MEMBER, 'GET', '/api/silicons/birch.acme', undefined, 403);
});

// ---------- signing out, guests ----------

test('an admin signs somebody out, on one device or all', async () => {
  const { items, may_sign_out } = await ok(ADMIN, 'GET', `/api/org/members/${uuid(LEAD)}/sign-ins`);
  assert.ok(items.length && may_sign_out);
  const own = (await ok(ADMIN, 'GET', `/api/org/members/${uuid(ADMIN)}/sign-ins`)).items;
  assert.deepEqual([own.filter((i) => i.this).length, items.some((i) => i.this)], [1, false], 'which one is this very one');
  const chrome = await w.signIn(MEMBER, { agent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36' });
  const inChrome = (await ok(ADMIN, 'GET', '/api/org/sign-ins')).people.find((p) => p.id === MEMBER).items.find((i) => i.device.name === 'Chrome on Mac');
  assert.deepEqual([inChrome?.device.kind, inChrome?.this], ['web', false]);
  await ok(ADMIN, 'DELETE', `/api/org/members/${uuid(MEMBER)}/sign-ins/${inChrome.id}`);
  assert.equal((await w.with(chrome.cookie, 'GET', '/api/org')).status, 401);
  assert.equal((await logged('signed_out')).text, 'Ana Ruiz signed Theo Park out on Chrome on Mac.');
  assert.match((await ok(ADMIN, 'GET', '/api/org')).apps_url, /\/orgs\/\?org=acme&section=access$/);
  assert.ok(!('apps_url' in await ok(MEMBER, 'GET', '/api/org')));
  const sid = w.sidOf(LEAD);
  assert.ok(!JSON.stringify(items).includes(sid), 'never the sign-in itself');
  await no(MEMBER, 'GET', `/api/org/members/${uuid(LEAD)}/sign-ins`, undefined, 403, 'no_right');
  await no(ADMIN, 'DELETE', `/api/org/members/${uuid(OWNER)}/sign-ins`, undefined, 403, 'no_right');
  for (const i of items) await ok(ADMIN, 'DELETE', `/api/org/members/${uuid(LEAD)}/sign-ins/${i.id}`);
  await no(LEAD, 'GET', '/api/me', undefined, 200);
  const dead = await w.as(LEAD, 'GET', '/api/org');
  assert.equal(dead.status, 401);
  const list = (await w.with(w.jar(LEAD), 'GET', '/api/device/accounts')).body;
  assert.deepEqual([list.accounts[0].state, list.accounts[0].why, list.accounts[0].account.id], ['ended', 'by_admin', LEAD]);
  assert.match((await logged('signed_out')).text, /^Ana Ruiz signed Inès Moreau out/);
});
test('a guest is let in and taken out again, and goes with nothing', async () => {
  const before = (await ok(ADMIN, 'GET', '/api/org/guests')).guests;
  assert.deepEqual(before.map((g) => [g.id, g.silicon.handle]), [[GUEST, 'quill.acme']]);
  await ok(ADMIN, 'DELETE', `/api/org/guests/${encodeURIComponent(GUEST)}`);
  await no(GUEST, 'GET', '/api/silicons/quill.acme', undefined, 403);
  await no(ADMIN, 'DELETE', `/api/org/guests/${encodeURIComponent(GUEST)}`, undefined, 404);
});

// ---------- owners, and going ----------

test('closing an account asks first what becomes of its organizations', async () => {
  const of = async (who) => Object.fromEntries((await ok(who, 'GET', '/api/dev/leaving')).orgs.map((o) => [o.org_id, [o.role, o.last_owner, o.must]]));
  assert.deepEqual(await of('c:dev'), { acme: ['owner', false, null], globex: ['member', false, null], northwind: ['admin', false, null] });
  assert.deepEqual(await of('c:noor'), { fern: ['owner', true, 'offer_ownership'] }, 'its only owner hands it on first');
  assert.deepEqual(await of('c:lee'), { globex: ['owner', null, 'sign_in'] }, 'only their work account can say it');
  assert.deepEqual(await of(MEMBER), { acme: ['member', false, null] });
});
test('ownership is offered and accepted, and the last owner stays', async () => {
  const offer = await ok(OWNER, 'POST', '/api/org/owners', { do: 'offer', person: uuid(ADMIN) });
  assert.equal(offer.offers[0].to.id, ADMIN);
  const theirs = await ok(ADMIN, 'GET', '/api/org/owners');
  assert.deepEqual([theirs.offers[0].mine, theirs.votes], [true, []]);
  await no(MEMBER, 'GET', '/api/org/owners', undefined, 403, 'no_right');
  const after = await ok(ADMIN, 'POST', '/api/org/owners', { do: 'accept', id: theirs.offers[0].id });
  assert.ok(after.owners.some((o) => o.id === ADMIN));
  const v = await ok(OWNER, 'POST', '/api/org/owners', { do: 'vote', person: uuid('c:omar.acme') });
  assert.deepEqual([v.votes[0].about.id, v.votes[0].needed, v.votes[0].of, v.votes[0].mine], ['c:omar.acme', 2, 2, true]);
  const end = await ok(ADMIN, 'POST', '/api/org/owners', { do: 'yes', id: v.votes[0].id });
  assert.ok(!end.owners.some((o) => o.id === 'c:omar.acme') && !end.votes.length);
  assert.equal((await ok(ADMIN, 'GET', `/api/org/members`)).members.some((m) => m.id === 'c:omar.acme'), false, 'and out of it');
  await ok(ADMIN, 'POST', '/api/org/owners', { do: 'step_down' });
  await no(OWNER, 'POST', '/api/org/owners', { do: 'step_down' }, 409, 'last_owner');
  await no(OWNER, 'POST', '/api/org/leave', { handle: 'dev' }, 409, 'last_owner');
  await no(OWNER, 'POST', '/api/org/owners', { do: 'dance' }, 400);
});
test('somebody removed is out everywhere at once, and so is who leaves', async () => {
  const mila = uuid(MAKER);
  await no(MEMBER, 'DELETE', `/api/org/members/${mila}`, undefined, 403, 'no_right');
  await no(ADMIN, 'DELETE', `/api/org/members/${uuid(ADMIN)}`, undefined, 400);
  await ok(ADMIN, 'DELETE', `/api/org/members/${mila}`);
  assert.equal((await w.as(MAKER, 'GET', '/api/org')).status, 401);
  const ledger = await ok(ADMIN, 'GET', '/api/silicons/ledger.acme/who');
  assert.ok(!ledger.use.people.includes(mila), 'nothing counts on them any more');
  assert.ok((await ok(ADMIN, 'GET', '/api/silicons/quill.acme')).handle, 'what they made stays the organization’s');
  await no(MEMBER, 'POST', '/api/org/leave', { handle: 'somebody' }, 400);
  assert.deepEqual(await ok(MEMBER, 'POST', '/api/org/leave', { handle: 'theo' }), { ok: true, next: null });
  assert.equal((await w.as(MEMBER, 'GET', '/api/org')).status, 401);
  assert.ok(!(await ok(ADMIN, 'GET', '/api/org/members')).members.some((m) => m.id === MEMBER));
});
test('the log and the activity keep the name of who left, and say a thing once', async () => {
  const all = [];
  for (let before = '', i = 0; before !== null && i < 50; i += 1) { const p = await ok(ADMIN, 'GET', `/api/org/log?limit=7&before=${encodeURIComponent(before)}`); all.push(...p.items); before = p.before; }
  const texts = all.map((e) => e.text);
  assert.equal(new Set(all.map((e) => e.id)).size, all.length);
  assert.ok(texts.includes('Theo Park left.') && texts.includes('Ana Ruiz removed Mila Novak.'), texts.slice(0, 12).join('\n'));
  assert.ok(!texts.some((t) => /Somebody who left|undefined/.test(t)), texts.join('\n'));
  for (const name of ['Cedar', 'Heron', 'Pebble', 'Quill']) assert.equal(texts.filter((t) => t.includes(`made ${name}`) || t === `${name} joined.`).length, 1, `${name} once:\n${texts.filter((t) => t.includes(name)).join('\n')}`);
  assert.equal(texts.filter((t) => /made Acme/.test(t)).length, 1);
  const people = (await ok(ADMIN, 'GET', '/api/org/activity')).people.filter((p) => [MEMBER, MAKER].includes(p.id));
  assert.deepEqual(people.map((p) => p.name).sort(), ['Mila Novak', 'Theo Park']);
});
test('an owner signs everyone else out', async () => {
  await no(ADMIN, 'DELETE', '/api/org/sign-ins', undefined, 403, 'no_right');
  const { ended } = await ok(OWNER, 'DELETE', '/api/org/sign-ins');
  assert.ok(ended >= 1);
  assert.equal((await w.as(ADMIN, 'GET', '/api/org')).status, 401);
  assert.equal((await ok(OWNER, 'GET', '/api/org/sign-ins')).people.length, 1);
});
test('the server wrote nothing it wouldn’t want read', () => assert.ok(!/TypeError|ReferenceError|Error:/.test(w.host.output), w.host.output.slice(-2000)));
