// The first page of the admin panel (docs/admin.md, "Now"): what matters, the most urgent first, for who may see what; and
// that it is empty while nothing does. A real Beetle with stand-in people (standins/admin.js): Olu is an owner and has the
// right for reports about a child's safety, Ada is an admin, and Mia a member.
// Run from the project folder: node --test test/admin-now.test.js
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
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-now-'));
  const ids = fill(data);
  const port = await freePort();
  const at = { port, admin: `http://admin.localhost:${port}`, Host: `admin.localhost:${port}` };
  const host = await createHost({ silicons: [], data, port, env: { ...envFor(world, { data, admin: at.admin }), ...env } });
  const who = {};
  for (const w of ['olu', 'ada', 'mia']) who[w] = (await signIn(at, world, w)).cookie;
  const ask = (w, method, target, body) => raw(port, method, `/api/admin/${target}`, { Host: at.Host, Cookie: who[w], Origin: at.admin, 'Content-Type': 'application/json' }, body ? JSON.stringify(body) : '');
  return {
    ids, data, now: async (w) => { const r = await ask(w, 'GET', 'now'); assert.equal(r.status, 200, r.text); return r.body; },
    act: async (w, action, more) => { const r = await ask(w, 'POST', 'do', { action, confirm: more.home || more.no, ...more }); assert.equal(r.status, 200, r.text); return r.body; },
    close: async () => { await host.close(); fs.rmSync(data, { recursive: true, force: true }); },
  };
}
// What this computer itself is short of is real, and so is what is celebrated today (admin-celebrations.test.js): not what is tested here.
const ours = (news) => news.filter((n) => !['limit', 'celebration'].includes(n.kind));
const keys = (a) => ours(a.news).map((n) => n.key);

test('what matters, the most urgent first, for who may see what', async () => {
  const p = await panel((data) => { seed(data); return seedTrust(data, { words: WORDS, hidden: HIDDEN }); });
  try {
    const a = await p.now('olu');
    assert.deepEqual(keys(a), ['safety', 'reports', 'again', 'notice', 'objections', 'stuck']);
    const of = (key, from = a) => from.news.find((n) => n.key === key);
    assert.deepEqual([of('safety').level, of('safety').to, of('safety').title], ['bad', `#/reports/${p.ids.child}`, 'A report about a child’s safety']);
    assert.match(of('safety').text, /^Nobody has looked at it yet\. Look at it within 7\d minutes\.$/);
    assert.deepEqual([of('reports').level, of('reports').n, of('reports').title, of('reports').to], ['bad', 3, '3 new reports', '#/reports']);
    assert.match(of('reports').text, /^The oldest came 20 hours ago\. Look at the first within 5\d minutes\.$/);
    assert.deepEqual([of('notice').title, of('notice').text], ['Nobody gets a notice when a report comes in', 'Olu Bello has to sign in to Beetle on a phone first.']);
    for (const n of a.news) assert.ok(n.title && ['bad', 'warn', 'note'].includes(n.level) && !('rank' in n) && (!n.to || n.go), JSON.stringify(n));

    // Who has no right for it hears how many there are, and no way to it.
    const ada = await p.now('ada');
    assert.deepEqual(keys(ada), ['reports', 'again', 'notice', 'objections', 'stuck', 'safety']);
    assert.deepEqual([of('safety', ada).level, of('safety', ada).to, of('safety', ada).text], ['note', undefined, 'It waits for somebody with the right for it.']);

    // A member reads the same numbers, and every way leads to the page that has only those.
    const mia = await p.now('mia');
    assert.deepEqual(keys(mia), keys(ada));
    assert.deepEqual([...new Set(mia.news.map((n) => n.to).filter((to) => to?.startsWith('#/reports')))], ['#/reports']);
    assert.match(of('reports', mia).text, /^The oldest came 20 hours ago\. The first has to be looked at within 5\d minutes\.$/);

    // Nothing of what anybody wrote, and nobody a report is about.
    for (const w of ['olu', 'ada', 'mia']) { const text = JSON.stringify((await p.now(w)).news); for (const s of [WORDS, HIDDEN, 'R-TEST', 'Gus', 'Farid', 'c:ivo', 'June']) assert.ok(!text.includes(s), `${w} reads ${s}`); }

    // Somebody takes it: then it is no longer what everybody has to run to.
    await p.act('olu', 'report.take', { report: p.ids.child, no: 'R-TEST003' });
    const taken = await p.now('olu');
    assert.equal(of('safety', taken).level, 'warn');
    assert.match(of('safety', taken).text, /^Olu Bello looked at it\. Settle it within /);
    assert.deepEqual(keys(taken).slice(0, 2), ['reports', 'safety']);
  } finally { await p.close(); }
});

test('nothing while nothing does', async () => {
  const p = await panel((data) => { seed(data); });
  try { for (const w of ['olu', 'mia']) assert.deepEqual(keys(await p.now(w)).filter((k) => k !== 'notice'), []); } finally { await p.close(); }
});

test('something of Beetle’s fails: a service that is needed, and silicons that crash in several Homes at once', async () => {
  const p = await panel((data) => { seed(data); for (const [home, h] of [['c_ana', 'pebble'], ['c_gus', 'birch']]) fs.writeFileSync(path.join(data, 'homes', home, 'silicons', h, `${h}.silicon`), 'crash\nwords\n'); }, { DM_API_URL: 'http://127.0.0.1:1' });
  try {
    let a;
    for (let i = 0; i < 100; i += 1) { a = await p.now('ada'); if (keys(a).includes('crashes')) break; await new Promise((r) => { setTimeout(r, 200); }); }
    const failing = a.news.filter((n) => n.kind === 'failing');
    assert.deepEqual(failing.map((n) => [n.key, n.level, n.to]), [['crashes', 'bad', '#/machine'], ['service-Silicon DM', 'bad', '#/machine']]);
    assert.deepEqual(failing.map((n) => n.title), ['Silicons crashed in 3 Homes within an hour', 'Silicon DM doesn’t answer']);
    assert.equal(failing[1].text, 'It is needed for: chats.');
  } finally { await p.close(); }
});
