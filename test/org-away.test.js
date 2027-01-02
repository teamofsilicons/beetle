// Silicon Organizations doesn't answer: everybody goes on chatting by its last word, also over a restart of Beetle, and what would
// change something is refused with words that say so.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createWorld } from './standins/orgs-world.js';

const w = await createWorld();
test.after(() => w.close());
const { ok, as } = w;
const uuid = (id) => w.accounts.get(id).uuid;

test('chatting, lists and pages go on by the last word', async () => {
  for (const who of ['c:dev.acme', 'c:theo.acme']) assert.ok((await ok(who, 'GET', '/api/rail')).items.length);
  const members = (await ok('c:dev.acme', 'GET', '/api/org/members')).members.length;
  await ok('c:dev.acme', 'POST', '/api/dev/orgs', { away: true });
  await w.host.stop();
  await w.host.start();
  for (const who of ['c:dev.acme', 'c:theo.acme']) {
    assert.ok((await ok(who, 'GET', '/api/rail')).items.length, who);
    assert.equal((await ok(who, 'GET', '/api/me')).space.name, 'Acme');
  }
  assert.equal((await ok('c:dev.acme', 'GET', '/api/me')).org.role, 'owner');
  assert.equal((await ok('c:dev.acme', 'GET', '/api/org/members')).members.length, members);
  assert.equal((await as('c:dev.acme', 'GET', '/api/silicons/pebble.acme')).status, 200);
  assert.equal((await as('c:sam', 'GET', '/api/silicons/quill.acme')).status, 200, 'a guest');
});
test('what changes the organization waits, and says so', async () => {
  const no = async (...args) => { const r = await as('c:dev.acme', ...args); return [r.status, r.body.error?.code, r.body.error?.message, r.body.error?.hint]; };
  const words = [503, 'organizations_unavailable', 'Silicon Organizations isn’t answering right now.', 'You can chat as always. Changes to Acme have to wait.'];
  assert.deepEqual(await no('PATCH', '/api/org', { name: 'Acme Labs' }), words);
  assert.deepEqual(await no('POST', '/api/org/teams', { name: 'Shop' }), words);
  assert.deepEqual(await no('PATCH', `/api/org/members/${uuid('c:theo.acme')}`, { admin: true }), words);
  assert.equal((await ok('c:dev.acme', 'GET', '/api/org')).state, 'old', 'asked, and no answer came');
  assert.equal((await ok('c:dev.acme', 'GET', '/api/me')).org.state, 'old');
});
test('and goes on by itself when it answers again', async () => {
  await ok('c:dev.acme', 'POST', '/api/dev/orgs', { away: false });
  assert.equal((await ok('c:dev.acme', 'PATCH', '/api/org', { name: 'Acme Labs' })).org?.name ?? 'Acme Labs', 'Acme Labs');
  assert.equal((await ok('c:dev.acme', 'GET', '/api/me')).space.name, 'Acme Labs');
  assert.equal((await ok('c:dev.acme', 'GET', '/api/org')).state, 'ok');
});
test('the server wrote nothing it wouldn’t want read', () => assert.ok(!/TypeError|ReferenceError|Error:/.test(w.host.output), w.host.output.slice(-2000)));
