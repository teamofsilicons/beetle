// Trust where a silicon belongs to an organization: who reads what our team decided and may answer, and what can be reported.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createWorld } from './standins/orgs-world.js';

let w;
before(async () => { w = await createWorld(); });
after(() => w?.close());
// It runs as a Beetle of its own, so what our team does there goes through POST /api/dev/trust (trust-dev.js).
const team = (who, body) => w.ok(who, 'POST', '/api/dev/trust', body);

test('a silicon of an organization: its owners and admins read why it was stopped and may answer, and nobody else', async () => {
  const mine = (await w.ok('c:dev.acme', 'GET', '/api/rail')).items.find((i) => /^si:.+\.acme$/.test(i.id || ''));
  assert.ok(mine, 'there is one');
  await team('c:dev.acme', { to: 'org-silicon', silicon: mine.id });
  const [a] = (await w.ok('c:dev.acme', 'GET', '/api/trust/acts')).items;
  for (const who of ['c:dev.acme', 'c:ana.acme']) {
    const [act] = (await w.ok(who, 'GET', '/api/trust/acts')).items;
    assert.deepEqual([act.id, act.org, act.object.open], [a.id, { id: 'acme', name: 'Acme' }, true], who);
    assert.match(act.title, /^We’ve paused /);
  }
  for (const who of ['c:theo.acme', 'c:ines.acme', 'c:dev', 'c:dev.globex', 'c:sam']) {
    assert.equal((await w.ok(who, 'GET', '/api/trust/acts')).items.length, 0, who);
    assert.equal((await w.as(who, 'POST', `/api/trust/acts/${a.id}/object`, { words: 'Me too' })).status, 404, who);
  }
  const { act } = await w.ok('c:ana.acme', 'POST', `/api/trust/acts/${a.id}/object`, { words: 'They asked us to.' });
  assert.ok(act.object.said.by, 'who of them answered is there for the others');
  assert.equal((await w.ok('c:dev.acme', 'GET', '/api/trust/acts')).items[0].object.said.words, 'They asked us to.');
  await team('c:ana.acme', { to: 'answered', kept: false });
  const [over] = (await w.ok('c:dev.acme', 'GET', '/api/trust/acts')).items;
  assert.deepEqual([over.state, /^We were wrong\. .+ can run again$/.test(over.over.title), over.over.text], ['over', true, 'We’re sorry.']);
});

test('the Home of an organization is stopped: none of its silicons starts, its people go on, and nothing is deleted', async () => {
  const mine = (await w.ok('c:dev.acme', 'GET', '/api/rail')).items.find((i) => /^si:.+\.acme$/.test(i.id || ''));
  await team('c:dev.acme', { to: 'org-paused' });
  const [act] = (await w.ok('c:dev.acme', 'GET', '/api/trust/acts')).items;
  assert.deepEqual([act.title, act.text], ['We’ve paused the silicons of Acme', 'None of them runs for now. Nothing was deleted.']);
  const no = await w.as('c:dev.acme', 'POST', `/api/silicons/${mine.id.slice(3)}/action`, { action: 'start' });
  assert.match(JSON.stringify(no.body), /silicons of Acme/);
  assert.equal((await w.ok('c:dev.acme', 'GET', '/api/trust')).state, 'ok');
  await w.ok('c:dev.acme', 'POST', `/api/trust/acts/${act.id}/object`, { words: 'That was one silicon.' });
  await team('c:dev.acme', { to: 'answered' });
  assert.ok(!/silicons of Acme/.test(JSON.stringify((await w.as('c:dev.acme', 'POST', `/api/silicons/${mine.id.slice(3)}/action`, { action: 'start' })).body)));
});

test('a member reports a silicon of their organization, and one of its messages', async () => {
  const mine = (await w.ok('c:theo.acme', 'GET', '/api/rail')).items.find((i) => /^si:.+\.acme$/.test(i.id || ''));
  assert.ok(mine, 'theirs to use');
  const { look, sends } = await w.ok('c:theo.acme', 'POST', '/api/reports/look', { about: { type: 'silicon', id: mine.id } });
  assert.ok(sends.some((s) => s.label === 'Whose it is' && s.value === 'org:acme'), JSON.stringify(sends));
  const { block } = await w.ok('c:theo.acme', 'POST', '/api/reports', { look, kind: 'scam' });
  assert.equal(block?.id, mine.id);
  const where = await w.as('c:theo.acme', 'POST', '/api/reports/look', { about: { type: 'message', chat: `s:${mine.id.slice(3)}`, message: 'dm-nothing' } });
  assert.equal(where.body.error.code, 'message_gone', 'the chat of a silicon with a dot in its id is found');
});

test('a work account of somebody who passed the steps isn’t asked again on the same device', async () => {
  await team('c:dev.acme', { to: 'new' });
  assert.equal((await w.ok('c:dev.acme', 'GET', '/api/trust')).next, 'age', 'alone it is');
  assert.equal((await w.ok(['c:dev.acme', 'c:dev'], 'GET', '/api/trust')).next, null);
});
