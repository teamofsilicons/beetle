// Blocking a person or a silicon: nothing of theirs comes through, and nobody is told.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startTrust } from './standins/trust.js';

let t; let blocks; let cid;
before(async () => {
  t = await startTrust({ people: ['ana', 'bo', 'cy'] });
  blocks = await t.mod('trust-blocks');
  await t.welcome('ana', 'bo', 'cy');
  t.silicon('pebble', { owner: 'c:ana', guests: ['c:bo'] });
  t.silicon('nova', { owner: 'c:bo' });
  cid = t.dm.direct('c:bo');
});
after(() => t.stop());
const put = (who, id) => t.call(who, 'PUT', `/api/blocks/${encodeURIComponent(id)}`);
const ana = () => ({ sid: t.sids.ana, account: { id: 'c:ana', uuid: t.uuids.ana } });

test('a block is kept, told to Silicon Ring, and says what it doesn’t undo', async () => {
  const { body } = await put('ana', 'c:bo');
  assert.deepEqual([body.block.id, body.block.name, body.block.uuid, body.block.calls], ['c:bo', 'Bo', t.uuids.bo, true]);
  assert.deepEqual(body.still.guests, [{ handle: 'pebble', name: 'Pebble' }]);
  assert.deepEqual([...t.ring.blocks.get('ana')], [t.uuids.bo]);
  assert.deepEqual((await t.call('ana', 'GET', '/api/blocks')).body.items.map((b) => b.id), ['c:bo']);
  assert.equal((await put('ana', 'c:bo')).body.block.id, 'c:bo');
  assert.equal((await t.call('ana', 'GET', '/api/blocks')).body.items.length, 1);
});

test('oneself and one’s own silicon can’t be blocked; somebody else’s silicon can', async () => {
  assert.equal((await put('ana', 'c:ana')).status, 400);
  assert.equal((await put('ana', 'si:pebble')).status, 400);
  assert.equal((await put('ana', 'nobody')).status, 400);
  assert.equal((await put('ana', 'si:nova')).body.block.kind, 'silicon');
});

test('who is blocked can’t write, invite or call from Beetle, and hears only that it didn’t work', () => {
  const bo = { id: 'c:bo', uuid: t.uuids.bo };
  assert.throws(() => blocks.refuse(bo, ['c:cy', 'c:ana']), (e) => e.code === 'cannot_reach' && !/block/i.test(e.message));
  assert.throws(() => blocks.refuse({ id: 'c:bo.new', uuid: t.uuids.bo }, 'c:ana'), { code: 'cannot_reach' }, 'another name of the same account');
  assert.doesNotThrow(() => blocks.refuse({ id: 'c:cy' }, 'c:ana'));
  assert.throws(() => blocks.refuseChat({ account: bo }, 'c:ana::c:bo'), { code: 'cannot_reach' });
  assert.doesNotThrow(() => blocks.refuseChat({ account: bo }, 'g:trip'));
  assert.deepEqual(blocks.reachable(bo, ['c:ana', 'c:cy']), ['c:cy']);
  assert.throws(() => blocks.refuseSilicon({ id: 'si:nova', uuid: t.uuidOf('si:nova') }, 'c:ana'), { status: 403 });
});

test('nothing rings or shows for what they send, and the rest goes on', () => {
  const from = { id: 'c:bo', uuid: t.uuids.bo };
  assert.equal(blocks.quiet('c:ana', { type: 'message', entry: { from } }), true);
  assert.equal(blocks.quiet('c:ana', { type: 'call.ring', call: { from } }), true);
  assert.equal(blocks.quiet('c:ana', { type: 'message', entry: { from: { id: 'c:cy' } } }), false);
  assert.equal(blocks.quiet('c:ana', { type: 'message.gone', id: 'x' }), false);
  assert.equal(blocks.quiet('c:cy', { type: 'message', entry: { from } }), false);
});

test('in the list of chats they are marked and quiet, and what they ask for is not in it', async () => {
  const later = new Date(Date.now() + 1000).toISOString();
  const view = { items: [{ key: `c:${cid}`, kind: 'carbon', cid, id: 'c:bo', unread: 3, last: { text: 'Hey', at: later, mine: false } }, { key: 'c:g:x', kind: 'group', cid: 'g:x', unread: 2, last: null }], invitations: [{ kind: 'group', id: 'g:y', by: { id: 'c:bo' } }, { kind: 'request', with: { id: 'c:cy' } }], unread: 5 };
  const out = blocks.dress(ana(), view);
  assert.deepEqual([out.items[0].blocked, out.items[0].unread, out.items[0].last, out.unread], [true, 0, null, 2]);
  assert.deepEqual(out.invitations.map((i) => i.kind), ['request']);
  assert.equal(view.items[0].unread, 3, 'the kept list is not changed');
});

test('Ring away: the block holds here at once, and Ring is told later', async () => {
  t.ring.down = true;
  assert.equal((await put('ana', 'c:cy')).body.block.calls, false);
  assert.ok(blocks.has('c:ana', 'c:cy'));
  t.ring.down = false;
  await t.call('ana', 'GET', '/api/blocks');
  for (let i = 0; i < 30 && !t.ring.blocks.get('ana').has(t.uuidOf('c:cy')); i += 1) await new Promise((r) => { setTimeout(r, 50); });
  assert.ok(t.ring.blocks.get('ana').has(t.uuidOf('c:cy')));
});

test('unblocking undoes it here and at Ring; if Ring can’t be told it stays, and says so', async () => {
  t.ring.down = true;
  assert.equal((await t.call('ana', 'DELETE', '/api/blocks/c%3Abo')).body.error.code, 'ring_unavailable');
  assert.ok(blocks.has('c:ana', 'c:bo'));
  t.ring.down = false;
  assert.equal((await t.call('ana', 'DELETE', '/api/blocks/c%3Abo')).status, 200);
  assert.ok(!blocks.has('c:ana', 'c:bo') && !t.ring.blocks.get('ana').has(t.uuids.bo));
});
