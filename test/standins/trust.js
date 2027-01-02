// A Beetle with people signed in, a Silicon DM and a small Silicon Ring, for the tests of trust, reports, blocks and my-data.
//
//   const t = await startTrust({ people: ['ana', 'bo'], settings: { BEETLE_LIMITS: '…' } });
//   await t.call('ana', 'GET', '/api/trust')  ->  { status, body, headers }        null: not signed in
//   t.silicon('pebble', { owner: 'c:ana' })   one that is there, and not running
import { once } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { mock } from 'node:test';
import { createDm, uuidOf } from './dm.js';

const body = async (req) => { const parts = []; for await (const c of req) parts.push(c); return Buffer.concat(parts).toString(); };
export async function startTrust({ people = ['ana', 'bo'], settings = {}, knows = 'trust' } = {}) {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-trust-'));
  const dm = createDm({ me: { id: `c:${people[0]}`, display_name: people[0] } });
  const ring = { blocks: new Map(), calls: [], said: {}, asked: [], down: false };
  const accounts = { answer: null };      // what Silicon Accounts answers a sign-in with: fn(body)
  const server = http.createServer(async (req, res) => {
    const text = await body(req);
    const u = new URL(req.url, 'http://x');
    const answer = (status, x) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(x === undefined ? '' : JSON.stringify(x)); };
    if (u.pathname === '/v1/interface-auth/token' && accounts.answer) { const got = accounts.answer(JSON.parse(text || '{}')); return got ? answer(200, got) : answer(400, { error: { code: 'invalid_grant', message: 'No.' } }); }
    if (!u.pathname.startsWith('/ring/')) { const got = await dm.answer(req.method, u.pathname, u.searchParams, text ? JSON.parse(text) : null, req.headers); return answer(got.status, got.body); }
    const at = u.pathname.slice(5);
    ring.asked.push(`${req.method} ${at}`);
    if (ring.down) return answer(503, { error: { code: 'down', message: 'Down.' } });
    const who = String(req.headers.authorization || '').replace('Bearer ring-', '');
    const b = /^\/v1\/blocks\/(.+)$/.exec(at)?.[1];
    if (b) { const mine = ring.blocks.get(who) || new Set(); ring.blocks.set(who, mine); if (req.method === 'PUT') mine.add(decodeURIComponent(b)); else mine.delete(decodeURIComponent(b)); return answer(200, {}); }
    if (at === '/v1/calls') return answer(200, { items: ring.calls, next_cursor: null });
    const said = /^\/v1\/calls\/(.+)\/transcript$/.exec(at)?.[1];
    if (said) { const items = u.searchParams.get('after_seq') === '0' ? ring.said[said] || [] : []; return answer(200, { items, next_after_seq: items.at(-1)?.seq || 0 }); }
    return answer(404, { error: { code: 'not_found', message: 'No.' } });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const url = `http://127.0.0.1:${server.address().port}`;
  for (const k of Object.keys(process.env)) if (k.startsWith('BEETLE_')) delete process.env[k];
  Object.assign(process.env, {
    BEETLE_DATA: data, SILICON_HOME: data, BEETLE_DEV: '0', BEETLE_ISOLATE: '0', BEETLE_FAKE_OMNI: '1', BEETLE_PUBLIC_URL: 'https://beetle.test', BEETLE_OPEN: '0', BEETLE_OWNERS: 'c:owner,c:ana',
    BEETLE_BIND: '127.0.0.1', BEETLE_PORT: '0', DM_API_URL: url, DM_URL: url, RING_API_URL: `${url}/ring`, ACCOUNTS_URL: url, BEETLE_INTERPRETER: '', ...settings,
  });
  const sids = {};
  const uuids = {};
  const sessions = {};
  const signIn = (who, i) => {
    const a = dm.accounts.get(`c:${who}`) || dm.account({ id: `c:${who}`, display_name: who.replace(/^./, (c) => c.toUpperCase()) });
    dm.tokens.set(who, a.id);
    sids[who] = (i + 10).toString(16).padStart(2, '0').repeat(24);
    uuids[who] = a.uuid;
    sessions[sids[who]] = { mode: 'interface', created_at: '2027-01-01T00:00:00.000Z', account: { id: a.id, uuid: a.uuid, display_name: a.display_name, kind: 'carbon', timezone: 'Asia/Kolkata' }, tokens: { apps: { dm: { access_token: who }, ring: { access_token: `ring-${who}` } }, refreshed_at: Date.now() } };
  };
  people.forEach(signIn);
  fs.writeFileSync(path.join(data, 'sessions.json'), JSON.stringify(sessions));
  const capture = mock.method(http, 'createServer');
  try { await import('../../server/index.js'); } catch (e) { server.close(); dm.stop(); throw e; }          // else the test would wait for these without end
  const beetle = capture.mock.calls[0].result;
  capture.mock.restore();
  if (!beetle.listening) await once(beetle, 'listening');
  const base = `http://127.0.0.1:${beetle.address().port}`;
  const mod = (name) => import(`../../server/${name}.js`);
  const t = {
    data, dm, ring, accounts, sids, uuids, base, mod, uuidOf,
    async call(who, method, at, json, headers = {}) {
      const cookie = [who && `beetle_sid=${sids[who]}`, headers.cookie].filter(Boolean).join('; ');
      const r = await fetch(base + at, { method, headers: { ...(json ? { 'Content-Type': 'application/json' } : {}), ...(knows ? { 'Beetle-Knows': knows } : {}), ...headers, ...(cookie ? { cookie } : {}) }, body: json ? (Buffer.isBuffer(json) || typeof json === 'string' ? json : JSON.stringify(json)) : undefined });
      const bytes = Buffer.from(await r.arrayBuffer());
      let out = bytes;
      try { out = JSON.parse(bytes.toString()); } catch { /* a file */ }
      return { status: r.status, body: out, headers: r.headers };
    },
    async welcome(...who) { const trust = await mod('trust'); const docs = await mod('trust-docs'); for (const w of who) trust.pretend({ id: `c:${w}`, uuid: uuids[w] }, { age: { ok: true, at: '2027-01-01T00:00:00.000Z', by: 'date' }, agreed: [...docs.AGREED.map((d) => ({ what: d, version: docs.current(d).version, at: '2027-01-01T00:00:00.000Z', on: { platform: 'web' } })), { what: 'ai', version: '1', at: '2027-01-01T00:00:00.000Z', on: { platform: 'web' } }], seen: { remind: new Date().toISOString() } }); },
    silicon(handle, { owner = 'c:ana', guests = [], ...more } = {}) {
      const spec = { handle, id: `si:${handle}`, uuid: uuidOf(`si:${handle}`), displayName: handle.replace(/^./, (c) => c.toUpperCase()), description: 'Helps.', owner, ownerUuid: uuids[owner.slice(2)] || null, guests, stage: 'deployed', desired: 'running', dir: path.join('homes', `c_${owner.slice(2)}`, 'silicons', handle), isis: [], apps: [], genes: [], prompts: {}, fileMode: 'managed', createdAt: '2027-01-01T00:00:00.000Z', ...more };
      fs.mkdirSync(path.join(data, 'records/silicons', handle), { recursive: true });
      fs.writeFileSync(path.join(data, 'records/silicons', handle, 'spec.json'), JSON.stringify(spec));
      fs.mkdirSync(path.join(data, spec.dir, 'memories'), { recursive: true });
      fs.writeFileSync(path.join(data, spec.dir, 'memories', 'about.md'), 'Likes tea.');
      dm.account({ id: spec.id, uuid: spec.uuid, display_name: spec.displayName });
      return spec;
    },
    // What a test woke up goes with it, and before its folder does: a Home that is still starting would find nothing there, be
    // started again and again, and keep the test from ending.
    async stop() {
      const homes = await mod('sandbox');
      await (await mod('supervisor')).shutdown();
      for (let i = 0; i < 100 && homes.carbons().length; i += 1) { homes.stopAll(); await new Promise((r) => { setTimeout(r, 50); }); }
      beetle.closeAllConnections(); beetle.close(); server.closeAllConnections(); server.close(); dm.stop(); fs.rmSync(data, { recursive: true, force: true, maxRetries: 5 });
    },
  };
  return t;
}
