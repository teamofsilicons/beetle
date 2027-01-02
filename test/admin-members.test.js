// What a member reads in the admin panel of reports, decisions and stopped accounts (docs/admin.md, "Who reads them"): how many
// wait and since when, and nothing else, in any answer. Not how an account was stopped or why, nor that there is a report
// about somebody. A real Beetle with stand-in people (standins/admin.js). Mia is a member; with the right `safety` she reads.
// Run from the project folder: node --test test/admin-members.test.js
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { createHost } from './standins/host.js';
import { createWorld, envFor, raw, seed, seedTrust, signIn } from './standins/admin.js';

const WORDS = 'wombat-marmalade-7731';
const HIDDEN = 'quokka-lantern-4402';
const freePort = () => new Promise((resolve) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); }); });
let world;
before(async () => { world = await createWorld(); });
after(async () => { await world?.close(); });

// A Beetle of its own, and who is signed in to its panel.
async function panel(fill, env = {}) {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-members-'));
  const ids = fill(data);
  const port = await freePort();
  const at = { port, admin: `http://admin.localhost:${port}`, Host: `admin.localhost:${port}` };
  const host = await createHost({ silicons: [], data, port, env: { ...envFor(world, { data, admin: at.admin }), ...env } });
  const who = {};
  for (const w of ['olu', 'ada', 'mia']) who[w] = (await signIn(at, world, w)).cookie;
  const ask = (w, target) => raw(port, 'GET', `/api/admin/${target}`, { Host: at.Host, Cookie: who[w] });
  return {
    ids, data, ask, get: async (w, target) => { const r = await ask(w, target); assert.equal(r.status, 200, `${target}: ${r.text}`); return r.body; },
    log: () => fs.readdirSync(path.join(data, 'records/admin')).filter((f) => f.startsWith('log-')).map((f) => fs.readFileSync(path.join(data, 'records/admin', f), 'utf8')).join(''),
    close: async () => { await host.close(); fs.rmSync(data, { recursive: true, force: true }); },
  };
}
const fill = (data) => { seed(data); return seedTrust(data, { words: WORDS, hidden: HIDDEN }); };

test('a member reads how many wait and since when, and nothing else of them', async () => {
  const p = await panel(fill);
  try {
    const q = await p.get('mia', 'reports');
    assert.deepEqual([q.kept, q.items, q.more], [true, [], false]);
    assert.deepEqual([q.counts.open, q.counts.safety, q.counts.objections, q.counts.stuck], [5, { open: 1 }, 2, 1]);
    assert.ok(Math.abs(Date.now() - Date.parse(q.counts.oldest) - 9 * 86400e3) < 60e3 && Math.abs(Date.now() - Date.parse(q.counts.objected) - 200 * 60e3) < 60e3);
    for (const target of ['reports?state=done', 'decisions', 'leaving']) { const a = await p.get('mia', target); assert.deepEqual([a.kept, a.items.length + (a.holds || []).length + (a.objections || []).length], [true, 0], target); }

    // Opening one is refused before it is said whether there is such a one, and isn't in the log as an opening.
    const before = p.log();
    const answers = [];
    for (const target of [`report?id=${p.ids.hate}`, `report?id=${p.ids.child}&open=1`, 'report?id=r_0000000000000099', 'decision?id=a_0000000000000001', 'decision?id=a_0000000000000099']) { const r = await p.ask('mia', target); assert.equal(r.status, 403, target); answers.push(r.text); }
    assert.equal(new Set(answers).size, 1);
    assert.equal(p.log(), before);

    // Each stopped account in the same words, paused, closed or leaving.
    const says = [];
    for (const id of ['c:june', 'c:hana']) { const a = await p.get('mia', `person?id=${id}`); says.push([a.stands, a.trust, a.findings.filter((f) => /stopped/.test(f.text))]); }
    assert.deepEqual(says[0], says[1]);
    assert.deepEqual(says[0][2], [{ level: 'note', text: 'This account is stopped. An owner or admin can tell you more.' }]);
    assert.deepEqual((await p.get('mia', 'people?show=paused')).items.filter((r) => r.stands).map((r) => r.stands).filter((s) => s !== 'stopped'), []);
    // Somebody known only from a report isn't known to a member at all.
    assert.equal((await p.ask('mia', 'person?id=c:kit')).status, 404);
    assert.equal((await p.ask('olu', 'person?id=c:kit')).status, 200);

    // What was done about them isn't in the log she reads, whatever she searches it for.
    await p.get('olu', `report?id=${p.ids.hate}`);
    assert.equal((await p.get('olu', 'log?type=opened')).items.length, 1);
    for (const target of ['log?limit=200', 'log?type=opened', 'log?q=report']) assert.deepEqual((await p.get('mia', target)).items.filter((e) => !['in', 'out', 'refused'].includes(e.type)), [], target);

    // And in no answer are the words, the numbers of reports, the ids of decisions, or what kind of stop it is.
    for (const target of ['me', 'now', 'celebrations', 'waiting', 'reports', 'decisions', 'leaving', 'people?limit=200', 'machine', 'log?limit=200', ...['june', 'hana', 'kofi', 'gus', 'chika', 'ivo', 'farid'].map((h) => `person?id=c:${h}`)]) {
      // That somebody paused a silicon of their own is theirs to do, and no decision of ours.
      const text = (await p.ask('mia', target)).text.replaceAll('"state":"paused","wanted":false', '');
      for (const s of [WORDS, HIDDEN, 'R-TEST', 'r_00', 'a_00', 'account_', 'silicon_', '"paused"', '"closed"', '"leaving"', 'We paused', 'We closed', 'being deleted']) assert.ok(!text.includes(s) || (s === '"leaving"' && text.includes('"leaving":null')) || (s === '"paused"' && /"paused":\d/.test(text)), `${target} says ${s}`);
    }
  } finally { await p.close(); }
});

test('a member with the right for a child’s safety reads reports, and is given nothing to do', async () => {
  const p = await panel(fill, { BEETLE_ADMIN_SAFETY: world.people.mia.uuid });
  try {
    assert.deepEqual([(await p.get('mia', 'me')).reads, (await p.get('mia', 'me')).may, (await p.get('ada', 'me')).reads], [true, false, true]);
    const x = await p.get('mia', `report?id=${p.ids.hate}`);
    assert.deepEqual([x.whom.id, x.can], ['c:gus', []]);
    assert.ok((await p.get('mia', `report?id=${p.ids.child}&open=1`)).report.words.includes(HIDDEN));
    assert.equal((await p.get('mia', 'person?id=c:june')).trust.state, 'paused');
  } finally { await p.close(); }
});
