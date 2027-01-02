// The table of docs/organizations.md, "Who may do what", as questions to the one place that answers it.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const data = fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-may-'));
Object.assign(process.env, { BEETLE_DATA: data, BEETLE_DEV: '0', BEETLE_OPEN: '1' });
test.after(() => fs.rmSync(data, { recursive: true, force: true }));
const at = Date.now();
const people = {
  owner: { owner: true, admin: true, manage_admins: true }, admin: { admin: true }, lead: { teams: ['t1'], team_admin: ['t1'] }, design: { teams: ['t1'] }, member: {}, maker: {},
};
const uuid = (n) => `u-${n}`;
const account = (n) => ({ uuid: uuid(n), id: `c:${n}.acme`, kind: 'carbon', display_name: n });
const standing = (n) => ({ uuid: uuid(n), id: `c:${n}.acme`, org_id: 'acme', owner: false, admin: false, manage_admins: false, teams: [], team_admin: [], ...people[n], at });
fs.writeFileSync(path.join(data, 'org-copies.json'), JSON.stringify({
  standings: Object.fromEntries(Object.keys(people).map((n) => [uuid(n), standing(n)])),
  looks: { acme: { org_id: 'acme', name: 'Acme', people: Object.fromEntries(Object.keys(people).map((n) => [uuid(n), { uuid: uuid(n), id: `c:${n}.acme`, kind: 'carbon', name: n, owner: !!people[n].owner, admin: !!people[n].admin, manage_admins: !!people[n].manage_admins }])), teams: { t1: { id: 't1', name: 'Design', members: [uuid('lead'), uuid('design')], admins: [uuid('lead')] } }, at, full_at: at } },
}));
const token = { silicon_organizations: 1 };
fs.writeFileSync(path.join(data, 'sessions.json'), JSON.stringify(Object.fromEntries(Object.keys(people).map((n, i) => [String(i).repeat(48), { mode: 'interface', account: account(n), tokens: { refresh_token: 'x', apps: { 'silicon-organizations': { access_token: `t-${n}` } }, refreshed_at: at, ...token } }]))));
const may = await import('../server/may.js');
const settings = await import('../server/org-settings.js');

const as = (n) => ({ sid: 's', account: n === 'guest' ? { uuid: 'u-guest', id: 'c:zoe' } : n === 'stranger' ? { uuid: 'u-str', id: 'c:max' } : n === 'other' ? { uuid: 'u-oth', id: 'c:owner.globex' } : account(n) });
const everybody = ['owner', 'admin', 'lead', 'design', 'member', 'maker', 'guest', 'stranger', 'other'];
const who = (right, spec) => everybody.filter((n) => may.may(as(n), right, spec));
const silicon = (more = {}) => ({ handle: 'pebble.acme', id: 'si:pebble.acme', owner: 'org:acme', maker: { uuid: uuid('maker'), id: 'c:maker.acme', name: 'maker' }, use: { who: null, teams: [], people: [] }, guests: ['c:zoe'], ...more });
const members = ['owner', 'admin', 'lead', 'design', 'member', 'maker'];

test('from the start everyone in the organization uses its silicons, and owners and admins do the rest', () => {
  const s = silicon();
  assert.deepEqual(who('use', s), [...members, 'guest']);
  for (const right of ['manage', 'log', 'who', 'remove', 'guests']) assert.deepEqual(who(right, s), ['owner', 'admin'], right);
  for (const right of ['home', 'usage', 'configure', 'members', 'teams', 'settings', 'security', 'bring']) assert.deepEqual(everybody.slice(0, 6).filter((n) => may.may(as(n), right)), ['owner', 'admin'], right);
  assert.deepEqual(members.filter((n) => may.may(as(n), 'make')), ['owner', 'admin', 'lead']);
  assert.deepEqual(members.filter((n) => may.may(as(n), 'ask')), ['design', 'member', 'maker']);
  assert.deepEqual(members.filter((n) => may.may(as(n), 'invite')), ['owner', 'admin', 'lead']);
  assert.deepEqual(members.filter((n) => may.may(as(n), 'owners')), ['owner']);
});

test('a silicon for whom was chosen', () => {
  assert.deepEqual(who('use', silicon({ use: { who: 'chosen', teams: ['t1'], people: [] } })), ['owner', 'admin', 'lead', 'design', 'guest']);
  assert.deepEqual(who('use', silicon({ use: { who: 'chosen', teams: [], people: [uuid('member')] }, guests: [] })), ['owner', 'admin', 'member']);
  assert.equal(may.why(account('design'), silicon({ use: { who: 'chosen', teams: ['t1'], people: [] } })), 'team:t1');
  assert.equal(may.why(account('member'), silicon({ use: { who: 'chosen', teams: [], people: [uuid('member')] } })), 'person');
  assert.equal(may.why(account('member'), silicon()), 'everyone');
  assert.equal(may.why({ id: 'c:zoe', uuid: 'u-guest' }, silicon()), 'guest');
  settings.change('acme', { use: 'chosen' }, account('owner'));
  assert.deepEqual(who('use', silicon({ guests: [] })), ['owner', 'admin'], 'as the organization decides');
  assert.deepEqual(who('use', silicon({ guests: [], use: { who: 'everyone', teams: [], people: [] } })), members);
  settings.change('acme', { use: 'everyone' }, account('owner'));
});

test('rights an admin gives, to a person and to a team, and takes back', () => {
  settings.change('acme', { rights: { home: { teams: ['t1'], people: [] }, usage: { teams: [], people: [uuid('member')] }, make: { teams: [], people: [uuid('maker')] } } }, account('admin'));
  assert.deepEqual(members.filter((n) => may.may(as(n), 'home')), ['owner', 'admin', 'lead', 'design']);
  assert.deepEqual(members.filter((n) => may.may(as(n), 'usage')), ['owner', 'admin', 'member']);
  assert.deepEqual(members.filter((n) => may.may(as(n), 'configure')), ['owner', 'admin']);
  assert.deepEqual(who('manage', silicon()), ['owner', 'admin', 'maker'], 'who made it, while they may make silicons');
  assert.deepEqual(who('remove', silicon()), ['owner', 'admin'], 'and still not remove it');
  settings.change('acme', { rights: { configure: { teams: [], people: [uuid('member')] } } }, account('admin'));
  for (const r of ['home', 'usage', 'configure']) assert.ok(may.may(as('member'), r), `changing the Home includes ${r}`);
  settings.change('acme', { rights: { home: {}, usage: {}, configure: {} } }, account('admin'));
  assert.deepEqual(members.filter((n) => may.may(as(n), 'home')), ['owner', 'admin']);
});

test('their silicons are made in the name of who gave the right, while that is an admin signed in here', () => {
  const by = may.makesAs(as('maker'));
  assert.equal(by.as.id, 'c:admin.acme');
  assert.equal(by.session.account.id, 'c:admin.acme');
  assert.equal(may.makesAs(as('owner')).as, null, 'an owner’s are their own');
  settings.change('acme', { rights: { make: { teams: [], people: [] } } }, account('admin'));
  assert.equal(may.makesAs(as('maker')), null);
  settings.change('acme', { rights: { make: { teams: [], people: [uuid('maker')] } } }, account('member'));
  assert.equal(may.makesAs(as('maker')), null, 'given by who is no admin any more');
  settings.change('acme', { rights: { make: {} } }, account('admin'));
});

test('who may let guests in is the organization’s to decide', () => {
  settings.change('acme', { guests: 'everyone' }, account('owner'));
  assert.deepEqual(who('guests', silicon()), members);
  settings.change('acme', { guests: 'managers', rights: { make: { people: [uuid('maker')] } } }, account('owner'));
  assert.deepEqual(who('guests', silicon()), ['owner', 'admin', 'maker']);
  settings.change('acme', { guests: 'admins', rights: { make: {} } }, account('owner'));
  assert.deepEqual(who('guests', silicon()), ['owner', 'admin']);
});

test('nobody outside gets in by a name that looks alike', () => {
  for (const id of ['c:owner', 'c:owner.globex', 'c:acme', 'org:acme', 'c:owner.acme.x', '', null, 'si:owner.acme']) for (const r of ['manage', 'remove', 'log']) assert.equal(may.may({ id, uuid: 'u-x' }, r, silicon()), false, `${id} ${r}`);
  assert.equal(may.may({ id: 'c:owner.globex', uuid: uuid('owner') }, 'manage', silicon()), false);
  assert.throws(() => may.need(as('member'), 'manage', silicon()), (e) => e.status === 403 && e.code === 'no_right' && e.details.right === 'manage');
});

test('an individual’s silicon is as it was: theirs, and their guests’ to talk to', () => {
  const s = { handle: 'scout', id: 'si:scout', owner: 'c:max', guests: ['c:zoe', 'c:member.acme'] };
  assert.deepEqual(who('use', s), ['member', 'guest', 'stranger']);
  for (const r of ['manage', 'log', 'guests', 'remove']) assert.deepEqual(who(r, s), ['stranger'], r);
  assert.throws(() => may.need(as('guest'), 'manage', s), (e) => e.code === 'not_custodian');
  assert.throws(() => may.need(as('owner'), 'use', s), (e) => e.code === 'not_invited');
  assert.deepEqual(may.audience(s), ['c:max', 'c:zoe', 'c:member.acme']);
  assert.equal(may.keyOf(as('guest')), 'c:zoe');
  assert.equal(may.keyOf(as('member')), 'org:acme');
  for (const r of ['home', 'usage', 'configure', 'make']) assert.ok(may.may(as('stranger'), r));
  for (const r of ['members', 'teams', 'settings', 'security', 'owners', 'invite', 'activity']) assert.ok(!may.may(as('stranger'), r), r);
});

test('who hears of a silicon: everyone signed in here who may use it, and its guests', () => {
  assert.deepEqual(may.audience(silicon({ use: { who: 'chosen', teams: ['t1'], people: [] } })).sort(), ['c:admin.acme', 'c:design.acme', 'c:lead.acme', 'c:owner.acme', 'c:zoe']);
  assert.deepEqual(may.audience(silicon(), 'manage').sort(), ['c:admin.acme', 'c:owner.acme']);
  assert.deepEqual(may.homeAudience('org:acme').sort(), ['c:admin.acme', 'c:owner.acme']);
  assert.deepEqual(may.homeAudience('c:max'), ['c:max']);
});

test('a copy is old when Organizations didn’t answer, not when nobody asked', async () => {
  const orgs = await import('../server/orgs.js');
  orgs.standing(uuid('owner')).at = Date.now() - 5 * 60000;
  assert.equal(orgs.stateOf({ sid: '0'.repeat(48), account: account('owner'), tokens: { apps: { 'silicon-organizations': { access_token: 't' } } } }), 'ok');
  assert.equal(orgs.stateOf({ sid: 's', account: account('owner'), tokens: { apps: {} } }), 'sign_in');
  orgs.standing(uuid('owner')).at = Date.now();
});

test('what was last heard of a person counts for a day, and after that only that they are a member', async () => {
  const orgs = await import('../server/orgs.js');
  orgs.flush();
  const copies = orgs.look('acme');
  const old = Date.now() - 25 * 3600000;
  for (const n of ['owner', 'admin']) orgs.standing(uuid(n)).at = old;
  assert.ok(copies);
  assert.equal(may.may(as('owner'), 'manage', silicon()), false);
  assert.equal(may.may(as('owner'), 'use', silicon()), true);
  assert.equal(may.why({ id: 'c:owner.acme' }, silicon()), 'owner', 'by the name alone, as an admin last saw them');
});
