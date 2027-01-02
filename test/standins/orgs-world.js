// Beetle with organizations, on this machine alone: the stand-ins for Silicon Accounts, Silicon Organizations and Silicon DM, the
// people and organizations of acme.js, and a Beetle of its own in front of them with real sign-ins. For tests, and for npm run dev:orgs.
//
//   const w = await createWorld();
//   await w.as('c:dev.acme', 'GET', '/api/me')                     -> { status, body, headers }: one account alone
//   await w.as(['c:dev.acme', 'c:dev'], 'GET', '/api/device/accounts')     a device with both, the first used last
//   await w.ok('c:ana.acme', 'GET', '/api/org/members')            the body, when it was a yes
//   await w.signIn('c:noor')                                       through the page of Silicon Accounts, as a browser does: a jar
//   w.holds('c:ana.acme', sid)                                     from now on `as` uses this sign-in for them
//   w.accounts, w.orgs, w.dms                                      the stand-ins, to look at and change
//   await w.silicon('pebble.acme', 'POST', '/silicon-requests', {…})      as the silicon, with its own token
//   const p = await w.page('c:theo.acme')    an open page: await p.heard('org', (e) => e.change === 'teams'), p.events, p.over(), p.close()
//   await w.close()
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { bodyOf, createAccounts, refuse, send } from './accounts.js';
import * as acme from './acme.js';
import { createDms } from './dm-many.js';
import { createHost } from './host.js';
import { createOrganizations } from './organizations.js';

export const { sidOf } = acme;
const ID = 'beetle-standin';
const free = () => new Promise((resolve) => { const s = http.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); }); });

export async function createWorld({ port, standinPort = 0, env = {}, before = () => {} } = {}) {
  const at = port || await free();
  const url = `http://127.0.0.1:${at}`;
  const accounts = createAccounts({ interfaceId: ID });
  accounts.without.add('ring');            // nobody can be called here: no stand-in for Silicon Ring knows several people
  accounts.without.add('briefcase');
  const orgs = createOrganizations({ accounts });
  const dms = createDms({ accounts });
  const blocked = new Map();               // org id -> the app it doesn't allow
  accounts.blocks = (a) => blocked.get(a.id.split('.')[1]) || null;
  const world = { accounts, orgs, dms, blocked, url };
  const server = http.createServer(async (req, res) => {
    try {
      const [, name, rest] = /^\/(\w+)(\/.*)?$/.exec(req.url) || [];
      if (name === 'accounts' && await accounts.handle(req, res, rest || '/')) return;
      if (name === 'orgs' && await orgs.handle(req, res, rest || '/')) return;
      if (name === 'dm' && rest?.startsWith('/api/v1')) { await dms.handle(req, res, rest.slice(7)); return; }
      if (name === 'control' && req.method === 'POST') { const v = await control(world, await bodyOf(req)); send(res, 200, v ?? { ok: true }); return; }
      refuse(res, 404, 'not_found', `The stand-ins have no ${req.url}.`);
    } catch (e) { console.error('[stand-ins]', req.method, req.url, e); if (!res.headersSent) refuse(res, 500, 'internal', e.message); else res.destroy(); }
  });
  await new Promise((done, no) => { server.once('error', no); server.listen(standinPort, '127.0.0.1', done); });
  const base = `http://127.0.0.1:${server.address().port}`;
  orgs.base = `${base}/orgs`;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-orgs-'));
  acme.people(world);
  acme.files({ accounts, orgs, dir, url });
  await before(world, dir);
  const host = await createHost({
    silicons: [], port: at, data: dir,
    env: {
      BEETLE_DEV: '0', BEETLE_STANDIN: '1', BEETLE_STANDIN_URL: base, BEETLE_OPEN: '1', BEETLE_ISOLATE: '0', BEETLE_OWNERS: '', BEETLE_INTERFACE_ID: ID, BEETLE_PUBLIC_URL: url, BEETLE_PLACES: 'off', BEETLE_BROWSER: '/nowhere/chrome',
      ACCOUNTS_URL: `${base}/accounts`, ACCOUNTS_API_URL: `${base}/accounts`, ORGANIZATIONS_URL: `${base}/orgs`, ORGANIZATIONS_API_URL: `${base}/orgs`, DM_URL: `${base}/dm`, DM_API_URL: `${base}/dm/api/v1`,
      RING_URL: `${base}/ring`, RING_API_URL: `${base}/ring`, SILICON_APPS_URL: `${base}/apps`, STARTER_API_URL: `${base}/starter`, ...env,
    },
  });
  const held = new Map();                 // who signed in again since it began, with what
  const jar = (who) => { const sids = [who].flat().map((x) => (/^c:/.test(x) ? held.get(x) || sidOf(x) : x)); return [`beetle_sid=${sids[0]}`, ...(sids.length > 1 ? [`beetle_also=${sids.slice(1).join('.')}`] : [])].join('; '); };
  const read = async (r) => { const text = await r.text(); let body = text; try { body = JSON.parse(text); } catch { /* not JSON */ } return { status: r.status, body, headers: r.headers, cookies: r.headers.getSetCookie() }; };
  Object.assign(world, {
    host, data: dir, base, sidOf, jar, holds: (id, sid) => held.set(id, sid),
    async as(who, method, route, body, headers = {}) {
      const plain = body === undefined || body instanceof Uint8Array || typeof body === 'string';
      return read(await fetch(url + route, { method, redirect: 'manual', headers: { ...(who ? { cookie: jar(who) } : {}), 'Beetle-Knows': 'orgs', 'User-Agent': 'BeetleMac/1.5.0 (macOS 26.2)', Origin: url, ...(plain ? {} : { 'Content-Type': 'application/json' }), ...headers }, body: plain ? body : JSON.stringify(body) }));
    },
    async ok(...args) { const r = await world.as(...args); if (r.status >= 300) throw new Error(`${args.slice(1, 3).join(' ')} as ${args[0]}: ${r.status} ${JSON.stringify(r.body)}`); return r.body; },
    async silicon(handle, method, route, body) { return read(await fetch(`${url}/api/interface/v1${route}`, { method, headers: { Authorization: `Bearer ${host.token(handle)}`, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) })); },
    // What a browser does to sign in: Beetle sends it to Silicon Accounts, they pick an account there, it comes back.
    async signIn(id, { cookie = '', add = false, want = '', back = '', agent = '' } = {}) {
      const headers = { cookie, ...(agent ? { 'User-Agent': agent } : {}) };
      const start = await fetch(`${url}/auth/start?${new URLSearchParams({ ...(add ? { add: '1' } : {}), ...(want ? { want } : {}), ...(back ? { back } : {}) })}`, { redirect: 'manual', headers });
      const picked = new URL(start.headers.get('location'));
      const q = picked.pathname.endsWith('/sign-in') ? new URL(picked.searchParams.get('return_to'), base).searchParams : picked.searchParams;
      const yes = await fetch(`${base}/accounts/interface-authorize?${q}&as=${accounts.get(id).uuid}`, { redirect: 'manual' });
      const home = await fetch(yes.headers.get('location'), { redirect: 'manual', headers });
      const held = new Map(cookie.split('; ').filter(Boolean).map((c) => c.split('=')));
      for (const c of home.headers.getSetCookie()) { const [k, v] = c.split(';')[0].split('='); if (v) held.set(k, v); else held.delete(k); }
      return { to: home.headers.get('location'), cookie: [...held].map(([k, v]) => `${k}=${v}`).join('; '), via: picked.pathname };
    },
    async with(cookie, method, route, body, headers = {}) { return read(await fetch(url + route, { method, redirect: 'manual', headers: { cookie, 'Beetle-Knows': 'orgs', Origin: url, 'Content-Type': 'application/json', ...headers }, body: body && JSON.stringify(body) })); },
    // A page or an app that is open, with its live feed: what it heard so far, and a way to wait for more. `who`: as for `as`.
    async page(who, { old = false, beside = false, agent = 'BeetleMac/1.5.0 (macOS 26.2)', tab = `t${Math.random().toString(36).slice(2)}` } = {}) {
      const stop = new AbortController();
      const r = await fetch(`${url}/api/feed?tab=${tab}&says=1${beside ? '&beside=1' : ''}`, { headers: { cookie: jar(who), 'User-Agent': agent, ...(old ? {} : { 'Beetle-Knows': 'orgs' }) }, signal: stop.signal });
      const events = [];
      const waiting = new Set();
      let over = false;
      (async () => {
        let text = '';
        try { for await (const part of r.body) { text += Buffer.from(part).toString(); const all = text.split('\n\n'); text = all.pop(); for (const x of all) if (x.startsWith('data: ')) { events.push(JSON.parse(x.slice(6))); for (const f of waiting) f(); } } } catch { /* closed */ }
        over = true;
        for (const f of waiting) f();
      })();
      const until = (fn, ms = 30000) => new Promise((yes, no) => { const t = setTimeout(() => { waiting.delete(look); no(new Error(`not heard; heard: ${JSON.stringify(events).slice(0, 600)}`)); }, ms); const look = () => { const got = fn(events, over); if (got) { clearTimeout(t); waiting.delete(look); yes(got); } }; waiting.add(look); look(); });
      await until((e) => e.some((x) => x.type === 'hello'));
      return { tab, events, until, over: () => over, heard: (type, more = () => true) => until((e) => e.find((x) => x.type === type && more(x))), close: () => stop.abort() };
    },
    async close() { dms.stop(); await host.close(); server.closeAllConnections?.(); await new Promise((r) => { server.close(r); }); fs.rmSync(dir, { recursive: true, force: true }); },
  });
  await acme.begin(world);
  return world;
}

// What Beetle's own addresses for trying things out (server/dev-orgs.js) ask of the stand-ins.
function control({ accounts, orgs, dms, blocked }, b) {
  const a = b.account && accounts.get(b.account);
  const org = a && orgs.get(a.id.split('.')[1]);
  switch (b.do) {
    case 'who': return { accounts: [...accounts.all.values()].filter((x) => x.kind === 'carbon').map((x) => ({ id: x.id, name: x.display_name, about: x.about || null })) };
    case 'sign_in': return a ? { account: accounts.shown(a), tokens: accounts.tokens(a.uuid) } : { error: `Nobody has the id ${b.account}.` };
    case 'away': orgs.away = b.on === true; return null;
    case 'blocked': if (b.on) blocked.set(org.org_id, b.on === true ? 'silicon-contacts' : String(b.on)); else blocked.delete(org.org_id); return null;
    case 'without': if (b.on) accounts.without.add('silicon-organizations'); else accounts.without.delete('silicon-organizations'); return null;
    case 'role': { const m = org.members.get(a.uuid); Object.assign(m, { owner: b.role === 'owner', admin: b.role !== 'member', manage_admins: b.role === 'owner' || (b.role === 'admin' && b.manage_admins === true) }); orgs.hint(org); return null; }
    case 'removed': orgs.remove(org, a.uuid); return null;
    case 'back': { const person = accounts.get(a?.id || `c:${b.account.slice(2).split('.')[0]}`); const o = orgs.get(b.account.split('.')[1]); if (!accounts.get(b.account)) orgs.join(o, person, b.account.slice(2).split('.')[0], {}); return null; }
    case 'say': { const from = accounts.get(b.from); const to = accounts.get(b.to); if (!from || !to) return { error: 'Say `from` and `to`: two accounts there are.' }; if (from.kind === 'silicon') { const dm = dms.of(to.id); dm.say(dm.direct(from.id), from.id, String(b.text || 'Hello')); } else dms.say(from.id, to.id, String(b.text || 'Hello')); return null; }
    case 'invite': { const o = orgs.get(b.org); const i = { id: crypto.randomBytes(12).toString('hex'), target: a.id, target_uuid: a.uuid, handle: a.id.slice(2), teams: [], team_admins: [], admin: false, manage_admins: false, settings: {}, invited_by: o.first.uuid, created_at: Math.floor(Date.now() / 1000), expires_at: Math.floor(Date.now() / 1000) + 14 * 86400, status: 'pending', accepted_by: null }; o.invites.push(i); return { id: i.id }; }
    default: return { error: `The stand-ins can’t ${b.do}.` };
  }
}
