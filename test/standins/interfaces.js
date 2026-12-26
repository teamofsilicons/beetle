// A Beetle for the tests of what silicons make of chats (interface*.test.js): three carbons (Dev, Ana
// and Bo) signed in, silicons of Dev's, and a stand-in for Silicon DM that knows who is in a group.
//
//   const t = await create({ silicons: ['scout', 'nova'], records: { 'rail/c_ana.json': {…} } });
//   await t.ok('scout', 'title', 'Hi', '--group', 'g:team')   the app, as a silicon runs it; t.no expects a refusal
//   await t.asks('scout', 'PUT', '/title?group=g:team', { title: 'Hi' })     the same with no process: { status, body }
//   await t.as('ana', 'GET', '/api/…')                         a person's Beetle: { status, body }; t.read gives the body
//   t.groups['g:team'].in                                      who is in it, to change
import assert from 'node:assert/strict';
import { once } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createHost } from './host.js';
import { uuidOf } from './dm.js';

const people = { dev: { id: 'c:dev', name: 'Dev' }, ana: { id: 'c:ana', name: 'Ana Ruiz' }, bo: { id: 'c:bo', name: 'Bo Chen' } };
const sids = { dev: 'd'.repeat(48), ana: 'a'.repeat(48), bo: 'b'.repeat(48) };
const ref = (id) => ({ id, uuid: uuidOf(id), display_name: Object.values(people).find((p) => p.id === id)?.name || id });
export const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
export const TEAM = '/api/chats/g%3Ateam/custom';

export async function create({ silicons, records = {}, env = {} }) {
  const groups = {
    'g:team': { name: 'Launch team', in: ['c:dev', 'c:ana', 'si:scout', 'si:nova'], invited: ['si:sol'] },
    'g:garden': { name: 'Garden', in: ['c:bo', 'si:nova'] },
  };
  const t = { groups, dmDown: false };
  const conv = (cid) => { const g = groups[cid]; const all = [...g.in, ...(g.invited || [])].map(ref); return { id: cid, created_at: '2026-12-01T00:00:00Z', participants: all, group: { name: g.name, members: all, pending_invitations: (g.invited || []).map(ref) } }; };
  const dm = http.createServer((req, res) => {
    const me = `c:${/dm-(\w+)/.exec(req.headers.authorization || '')?.[1]}`;
    const say = (status, data) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ data })); };
    const u = new URL(req.url.replace(/^\/api\/v1(?=\/)/, ''), 'http://dm');
    const cid = decodeURIComponent(/^\/groups\/([^/]+)$/.exec(u.pathname)?.[1] || '');
    if (t.dmDown) return say(503, { error: { code: 'unavailable', message: 'busy' } });
    if (cid) return groups[cid]?.in.includes(me) ? say(200, conv(cid)) : say(404, { error: { code: 'not_found', message: 'No such group.' } });
    if (u.pathname === '/conversations' && req.method === 'GET') return say(200, { items: Object.keys(groups).filter((g) => groups[g].in.includes(me)).map(conv) });
    return say(404, { error: { code: 'not_found', message: 'Not here.' } });
  });
  dm.listen(0, '127.0.0.1');
  await once(dm, 'listening');
  const url = `http://127.0.0.1:${dm.address().port}`;
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-interface-'));
  const put = (file, v) => { fs.mkdirSync(path.dirname(path.join(data, file)), { recursive: true }); fs.writeFileSync(path.join(data, file), JSON.stringify(v)); };
  put('sessions.json', Object.fromEntries(Object.entries(people).map(([k, p]) => [sids[k], { mode: 'interface', account: { id: p.id, uuid: uuidOf(p.id), kind: 'carbon', display_name: p.name }, tokens: { apps: { dm: { access_token: `dm-${k}` } }, refreshed_at: Date.now() } }])));
  for (const [file, v] of Object.entries(records)) put(file, v);
  const host = await createHost({ silicons, data, env: { BEETLE_DEV: '0', BEETLE_ISOLATE: '0', BEETLE_OWNERS: 'c:dev', SILICON_DM_BACKEND_URL: url, BEETLE_BROWSER: '/nowhere/chrome', ...env } });

  const run = (who, ...args) => host.cli(who, args.filter((a) => typeof a === 'string'), { input: args.find((a) => typeof a === 'object')?.input });
  const answer = async (res) => ({ status: res.status, body: await res.json().catch(() => null) });
  return Object.assign(t, {
    host, data,
    ok: async (who, ...args) => { const r = await run(who, ...args); assert.equal(r.code, 0, `${who} ${args.join(' ')}\n${r.stdout}${r.stderr}`); return r.stdout; },
    no: async (who, ...args) => { const r = await run(who, ...args); assert.notEqual(r.code, 0, `${who} ${args.join(' ')} was let through:\n${r.stdout}`); return r.stderr; },
    asks: async (who, method, route, body) => answer(await fetch(`${host.url}/api/interface/v1${route}`, { method, headers: { Authorization: `Bearer ${host.token(who)}`, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) })),
    as: async (who, method, route, body) => answer(await fetch(host.url + route, { method, headers: { cookie: `beetle_sid=${sids[who]}`, 'Content-Type': 'application/json', Origin: host.page }, body: body && JSON.stringify(body) })),
    read: async (who, route) => { const r = await t.as(who, 'GET', route); assert.equal(r.status, 200, `${route}: ${JSON.stringify(r.body)}`); return r.body; },
    // The events a person's open chat gets.
    async listen(who, cid) {
      const stop = new AbortController();
      const res = await fetch(`${host.url}/api/chats/${encodeURIComponent(cid)}/events`, { headers: { cookie: `beetle_sid=${sids[who]}` }, signal: stop.signal });
      const got = [];
      (async () => { let rest = ''; const d = new TextDecoder(); try { for await (const chunk of res.body) { rest += d.decode(chunk, { stream: true }); const parts = rest.split('\n\n'); rest = parts.pop(); for (const p of parts) if (p.startsWith('data: ')) got.push(JSON.parse(p.slice(6))); } } catch { /* closed */ } })();
      return { got, of: (type) => got.filter((e) => e.type === type), close: () => stop.abort() };
    },
    async close() {
      await host.close();
      dm.close();
      dm.closeAllConnections?.();
      fs.rmSync(data, { recursive: true, force: true });
    },
  });
}
// Waits for something to be so, on a machine that may be busy.
export async function until(fn, ms = 20000) {
  for (const end = Date.now() + ms; Date.now() < end;) { const v = await fn(); if (v) return v; await wait(100); }
  return null;
}
