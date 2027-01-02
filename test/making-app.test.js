// Waiting for a silicon to be made, however long it takes and whatever the line does: the page's half (web/making.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makingWith, TRYING } from '../web/making.js';

const fault = (status, code, message = '') => Object.assign(new Error(message), { status, code });

// A Beetle whose work goes on whoever waits for it, on a clock of its own (seconds). Its line can be cut, a proxy on the
// way can stop waiting, and an `older` one says "busy" or that the name is taken where a newer one joins what runs.
function slowBeetle({ makes = 60, deploys = 90, older = false, proxy = Infinity, gone = null } = {}) {
  const b = { clock: 0, gone, made: 0, deployed: 0, heard: [] };
  let making = null, deploying = null;                   // when each is done
  const answer = (done) => {
    if (b.gone && b.gone[0] <= done && b.clock <= b.gone[1]) { b.clock = Math.max(b.clock, b.gone[0]); throw fault(0); }
    if (done > b.clock + proxy) { b.clock += proxy; throw fault(504); }
    b.clock = Math.max(b.clock, done);
  };
  const silicon = () => { const up = deploying != null && b.clock >= deploying; return { handle: 'scout', role: 'custodian', stage: up ? 'deployed' : 'setup', deployedAt: up ? 'then' : null }; };
  const ask = async (path, { method = 'GET' } = {}) => {
    b.heard.push(`${method} ${path}`);
    if (method === 'GET') { answer(b.clock); if (making == null || b.clock < making) throw fault(404, 'not_found'); return silicon(); }
    if (b.gone && b.clock >= b.gone[0] && b.clock <= b.gone[1]) throw fault(0);
    if (path === '/api/silicons') {
      if (older && making != null) { answer(b.clock); throw fault(409, b.clock < making ? 'busy' : 'exists'); }
      if (making == null) { making = b.clock + makes; b.made += 1; }
      answer(making);
      return silicon();
    }
    if (older && deploying != null && b.clock < deploying) { answer(b.clock); throw fault(409, 'busy'); }
    if (deploying == null || b.clock >= deploying) { deploying = b.clock + deploys; b.deployed += 1; }
    answer(deploying);
    return { ok: true, silicon: silicon() };
  };
  b.page = (said) => makingWith(ask, { said, wait: async (ms) => { b.clock += ms / 1000; }, now: () => b.clock * 1000, open: new Set() });
  return b;
}

test('a create and a deploy that take minutes are each asked for once', async () => {
  const b = slowBeetle({ makes: 70 });
  const m = b.page();
  assert.equal((await m.account('scout', {})).stage, 'setup');
  assert.equal((await m.deploy('scout', null)).ok, true);
  assert.deepEqual(b.heard, ['POST /api/silicons', 'POST /api/silicons/scout/deploy']);
});

test('a line that drops is picked up again, with an older Beetle too', async () => {
  for (const older of [false, true]) {
    const b = slowBeetle({ older, gone: [10, 22] });
    const words = [];
    const m = b.page((w) => words.push(w));
    await m.account('scout', {});
    assert.equal(words[0], TRYING);
    assert.equal(words.at(-1), '');
    b.gone = [b.clock + 6, b.clock + 25];
    assert.equal((await m.deploy('scout', null)).silicon.stage, 'deployed');
    assert.deepEqual([b.made, b.deployed], [1, 1]);
  }
});

test('a proxy that stops waiting is no failure', async () => {
  const b = slowBeetle({ older: true, proxy: 30 });
  const m = b.page();
  await m.account('scout', {});
  await m.deploy('scout', null);
  assert.deepEqual([b.made, b.deployed], [1, 1]);
});

test('giving up says so, and trying again goes on from there', async () => {
  const b = slowBeetle({ older: true, gone: [10, 200] });
  const words = [];
  const m = b.page((w) => words.push(w));
  await assert.rejects(m.account('scout', {}), (e) => e.unfinished && e.hint.endsWith('It goes on from where it stopped.'));
  assert.ok(b.clock < 90);
  assert.equal(words.at(-1), '');
  b.clock = 300;
  assert.equal((await m.account('scout', {})).handle, 'scout');
  assert.equal(b.made, 1);
});

test('what Beetle refuses is said at once, and an earlier deploy is not taken for this one', async () => {
  let asked = 0;
  const refusing = makingWith(async () => { asked += 1; throw fault(502, 'accounts_unreachable'); }, { wait: async () => {}, open: new Set() });
  await assert.rejects(refusing.account('scout', {}), { code: 'accounts_unreachable' });
  assert.equal(asked, 1);
  let clock = 0;
  asked = 0;
  const again = makingWith(async (path, { method } = {}) => {
    if (!method) return { stage: 'deployed', deployedAt: clock < 20 ? 'before' : 'now' };
    throw (asked += 1) === 1 ? fault(0) : fault(409, 'busy');
  }, { wait: async (ms) => { clock += ms / 1000; }, now: () => clock * 1000, open: new Set() });
  assert.equal((await again.deploy('scout', 'before')).silicon.deployedAt, 'now');
});
