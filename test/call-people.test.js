// Who is on a call, what became of adding them, and who may be taken off it, without a browser (web/call-people.js).
// Run from the project folder: node --test test/
import test from 'node:test';
import assert from 'node:assert/strict';
import { company, withWhom, renamed, ringsOf, whatBecame, mayRemove, wasRemoved } from '../web/call-people.js';

const a = (id) => ({ id, uuid: `u-${id}`, display_name: id.replace(/^\w+:/, '') });
const [me, ana, bo, scout] = ['c:me', 'c:ana', 'c:bo', 'si:scout'].map(a);
const inv = (to, state, from = me, n = '') => ({ invitation_id: `inv-${to.id}${n}`, to, from, state });
const joined = (...who) => who.map((account) => ({ account, state: 'joined' }));
const ids = (list) => list.map((x) => `${x.who.id}${x.on ? '' : '?'}`);

test('everyone but this carbon: those on it first, then those it rings; nobody twice, nobody who is gone', () => {
  const call = { created_by: ana, participants: [...joined(ana, me, scout), { account: bo, state: 'left' }], invitations: [inv(a('c:cy'), 'ringing', ana), inv(me, 'accepted', ana), inv(bo, 'accepted', ana), inv(scout, 'missed', me), inv(scout, 'accepted', me, 2), inv(a('c:dee'), 'declined')] };
  assert.deepEqual(ids(company(call, me)), ['c:ana', 'si:scout', 'c:cy?']);
  assert.deepEqual(ids(withWhom(company(call, me))), ['c:ana', 'si:scout']);
  const placed = { created_by: me, participants: joined(me), invitations: [inv(ana, 'ringing'), inv(bo, 'ringing')] };
  assert.deepEqual(ids(withWhom(company(placed, me))), ['c:ana?', 'c:bo?'], 'nobody yet: those it rings');
});

test('names and photos as this carbon has them', () => {
  const call = { created_by: me, participants: joined(me, { ...ana, pfp_url: 'https://old' }), invitations: [inv({ ...ana }, 'accepted')] };
  renamed(call, new Map([['c:ana', { name: 'Ana from work', pfp: null, seed: 'x' }]]));
  assert.deepEqual([call.participants[1].account.display_name, call.participants[1].account.pfp_url, call.invitations[0].to.display_name], ['Ana from work', null, 'Ana from work']);
});

test('what became of each one added is said once; of who came, nothing', () => {
  const call = { invitations: [inv(ana, 'declined', me, 1), inv(ana, 'ringing', me, 2), inv(bo, 'ringing'), inv(scout, 'ringing')] };
  const waiting = new Set(ringsOf(call, ['c:ana', 'c:bo', 'si:scout']));
  assert.deepEqual([...waiting].sort(), ['inv-c:ana2', 'inv-c:bo', 'inv-si:scout']);
  assert.deepEqual(whatBecame(call, waiting), []);
  call.invitations[1].state = 'missed';
  call.invitations[2].state = 'accepted';
  call.invitations[3].state = 'busy';
  assert.deepEqual(whatBecame(call, waiting), ['ana didn’t answer.', 'scout is on another call.']);
  assert.deepEqual(whatBecame(call, waiting), []);
  const stopped = { invitations: [inv(bo, 'cancelled')] };
  assert.deepEqual(whatBecame(stopped, new Set(['inv-c:bo'])), [], 'taken back: no word of it');
});

test('whoever placed it may remove anyone, others only whom they invited, and nobody themselves', () => {
  const mine = { created_by: me, invitations: [inv(ana, 'accepted'), inv(scout, 'ringing', ana)] };
  assert.deepEqual([ana, scout, me].map((x) => mayRemove(mine, me, x)), [true, true, false]);
  const theirs = { created_by: ana, invitations: [inv(me, 'accepted', ana), inv(bo, 'accepted', ana), inv(scout, 'ringing', me)] };
  assert.deepEqual([ana, bo, scout].map((x) => mayRemove(theirs, me, x)), [false, false, true]);
  assert.equal(mayRemove(mine, null, ana), false, 'not before it is known who this is');
});

test('taken off it is told from hanging up, and from being back on it', () => {
  const as = (p) => wasRemoved({ participants: [{ account: me, ...p }] }, me);
  assert.deepEqual([as({ state: 'left', removed: true }), as({ state: 'left' }), as({ state: 'joined', removed: true })], [true, false, false]);
  assert.equal(wasRemoved({ participants: [{ account: ana, state: 'left', removed: true }] }, me), false);
});
