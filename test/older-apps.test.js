// An app from before organizations, used by one person for themself: every answer it gets is shaped as it was, field for
// field. The shapes are of the last release before organizations (test/standins/older-answers.json). Nobody has to update.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createHost } from './standins/host.js';

const file = path.join(path.dirname(fileURLToPath(import.meta.url)), 'standins', 'older-answers.json');
// What an answer is made of: the fields of an object, what a list holds, and the kind of everything else.
export const shape = (v) => {
  if (v === null) return 'null';
  if (Array.isArray(v)) return v.length ? [[...new Set(v.map((x) => JSON.stringify(shape(x))))].sort().map((x) => JSON.parse(x))] : [];
  if (typeof v === 'object') return Object.fromEntries(Object.keys(v).sort().map((k) => [k, shape(v[k])]));
  return typeof v;
};

export async function walk(host, headers = {}) {
  const call = async (method, route, body, more = {}) => {
    const r = await fetch(host.url + route, { method, headers: { 'Content-Type': 'application/json', ...headers, ...more }, body: body && JSON.stringify(body) });
    return { status: r.status, body: await r.json() };
  };
  const got = {};
  const say = async (name, ...a) => { got[name] = await call(...a); return got[name].body; };
  await say('me', 'GET', '/api/me');
  await say('silicons', 'GET', '/api/silicons');
  await say('home, none yet', 'GET', '/api/home');
  await say('make, no home', 'POST', '/api/silicons', { handle: 'rover', displayName: 'Rover' });
  const { step } = await say('connect', 'POST', '/api/home/connect', { plugin: 'claude-code' });
  await say('sign in', 'POST', '/api/home/auth', { account: step.account, step: step.id, action: 'submit', code: 'x' });
  await say('home', 'GET', '/api/home');
  await say('home models', 'GET', '/api/home/models');
  await say('home targets', 'GET', '/api/home/targets');
  await say('home routing', 'GET', '/api/home/routing');
  await say('blueprint', 'GET', '/api/blueprint');
  await say('make', 'POST', '/api/silicons', { handle: 'rover', displayName: 'Rover', description: 'Finds the way' });
  await say('silicon', 'GET', '/api/silicons/rover');
  await say('change', 'PATCH', '/api/silicons/rover', { description: 'Finds its way' });
  await say('followers', 'GET', '/api/home/followers');
  await say('share', 'GET', '/api/silicons/rover/share');
  await say('link', 'POST', '/api/silicons/rover/share', { action: 'link' });
  await say('list', 'GET', '/api/silicons');
  await say('ids', 'GET', '/api/ids/available?id=si:rover');
  await say('accounts', 'GET', '/api/accounts/silicons');
  await say('whoami', 'GET', '/api/interface/v1/whoami', null, { Authorization: `Bearer ${host.token('scout')}` });
  await say('remove', 'DELETE', '/api/silicons/rover', { confirm: 'si:rover' });
  await say('not there', 'GET', '/api/silicons/rover');
  return got;
}

test('an individual with an app from before organizations gets what they always got', async (t) => {
  const host = await createHost({ silicons: ['scout', 'nova'] });
  t.after(() => host.close());
  const got = await walk(host);
  const is = Object.fromEntries(Object.entries(got).map(([k, v]) => [k, shape(v)]));
  if (process.env.WRITE_OLDER_ANSWERS) fs.writeFileSync(file, `${JSON.stringify(is)}\n`);          // from a checkout of that release, never from this one
  const was = JSON.parse(fs.readFileSync(file, 'utf8'));
  for (const k of Object.keys(was)) assert.deepEqual(is[k], was[k], k);
  assert.equal(got.silicon.body.owner, 'c:dev');
  assert.equal(got.silicon.body.role, 'custodian');
  assert.equal(got.me.body.member, true);
});

test('an app that knows organizations gets the same with what is new beside it', async (t) => {
  const host = await createHost({ silicons: ['scout', 'nova'] });
  t.after(() => host.close());
  const got = await walk(host, { 'Beetle-Knows': 'orgs' });
  const was = JSON.parse(fs.readFileSync(file, 'utf8'));
  for (const k of ['me', 'silicon', 'home', 'make']) {
    assert.equal(got[k].status, was[k].status === 'number' ? got[k].status : 0);
    const have = shape(got[k].body);
    for (const field of Object.keys(was[k].body)) assert.ok(field in have, `${k}.${field}`);
  }
  assert.equal(got.silicon.body.org, null);
  assert.deepEqual(got.silicon.body.can, { use: true, manage: true, log: true, files: true, who: false, guests: true, remove: true });
  assert.equal(got.home.body.made, true);
});

test('nothing is made for somebody new by looking', async (t) => {
  const host = await createHost({ silicons: [] });
  t.after(() => host.close());
  const see = (route) => fetch(host.url + route, { headers: { 'Beetle-Knows': 'orgs' } }).then((r) => r.json());
  const home = await see('/api/home');
  await see('/api/me');
  await see('/api/silicons');
  assert.equal(home.made, false);
  assert.equal(home.ready, false);
  assert.ok(home.providers.length >= 3, 'what can be connected shows');
  assert.deepEqual(fs.readdirSync(path.join(host.data, 'records', 'homes')), []);
});
