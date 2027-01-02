// What the admin panel leans on, on this machine: Silicon Accounts' Interface sign-in (with the PKCE check and refresh
// tokens that are good once), Silicon Organizations' "which organizations is this account in", PostHog's query address,
// and a Beetle with people in it, each with another trouble. For test/admin-*.test.js and `npm run dev:admin`.
//
//   const world = await createWorld();            world.url, world.people, world.org
//   world.change('mia', { role: 'member' })       of the organization: owner, admin, member or null (removed)
//   world.down = 'organizations' | 'accounts'     they don't answer
//   world.posthog = 'on' | 'empty' | 'refused' | 'away' | 'busy'
//   seed(data, { secret })                        people, Homes, silicons, sign-ins and devices, in a data folder
//   seedTrust(data)                               reports of several kinds, decisions, an objection, and who leaves
//   await signIn(host, world, 'olu')              the whole way in, as a browser goes it: { cookie, location }
//   envFor(world, { data, admin })                what Beetle has to be started with
//   createWorld({ pretty: true })                 a sign-in page to choose who to be and who is down, for trying it by hand
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const rand = (n = 12) => crypto.randomBytes(n).toString('hex');
const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
export const INTERFACE = { id: 'beetle-test', secret: 'sifr_standin_secret_0000000000' };
export const POSTHOG_KEY = 'phx_standinstandinstandinstandin0000';

// Who may come to the door. `org`: the organization their account is in; `listed`: whether Organizations says so.
const WHO = {
  olu: { id: 'c:olu.tos', name: 'Olu Bello', org: 'tos', role: 'owner', about: 'Owner of tos' },
  ada: { id: 'c:ada.tos', name: 'Ada Novak', org: 'tos', role: 'admin', about: 'Admin of tos' },
  mia: { id: 'c:mia.tos', name: 'Mia Costa', org: 'tos', role: 'member', about: 'Member of tos: may only look' },
  rex: { id: 'c:rex.tos', name: 'Rex Hale', org: 'tos', role: null, about: 'Was removed from tos' },
  zoe: { id: 'c:zoe.acme', name: 'Zoe Lind', org: 'acme', role: 'owner', about: 'Owner of another organization' },
  pat: { id: 'c:pat', name: 'Pat Moss', org: null, role: null, about: 'A personal account' },
  sly: { id: 'c:sly.tos', name: 'Sly Fox', org: 'acme', role: 'owner', about: 'Has an id that looks right, and isn’t in tos' },
  kim: { id: 'c:kim', name: 'Kim Roe', org: 'tos', role: 'owner', about: 'Is in tos, with a personal id' },
};

export async function createWorld({ port = 0, pretty = false } = {}) {
  const people = Object.fromEntries(Object.entries(WHO).map(([k, p], i) => [k, { ...p, uuid: uuid(9000 + i) }]));
  const codes = new Map();                 // code -> { who, challenge, redirect }
  const grants = new Map();                // refresh token -> who
  const access = new Map();                // access token -> { who, app, over }
  const asked = [];                        // what came, for the tests: { path, auth, body }
  const world = { people, down: null, posthog: 'on', apps: ['dm', 'ring', 'briefcase'], excluded: [], asked, revoked: [], queries: [], org: 'tos', slow: 0, atOnce: 0, most: 0 };
  const give = (who) => {
    const refresh = `rt_${rand(20)}`;
    grants.set(refresh, who);
    const apps = Object.fromEntries(world.apps.map((app) => { const t = `at_${rand(20)}`; access.set(t, { who, app }); return [app, { access_token: t }]; }));
    const p = people[who];
    return { account: { uuid: p.uuid, id: p.id, kind: 'carbon', display_name: p.name, pfp_url: null }, refresh_token: refresh, apps };
  };
  // Everybody's tokens, run out: what half an hour does.
  world.expire = () => { for (const t of access.values()) t.over = true; };
  // The account is closed or its sign-ins are ended.
  world.end = (who) => { for (const [t, w] of grants) if (w === who) grants.delete(t); for (const [t, a] of access) if (a.who === who) access.delete(t); };
  world.change = (who, change) => Object.assign(people[who], change);
  const codeFor = (who, q) => { const code = rand(16); codes.set(code, { who, challenge: q.get('code_challenge'), redirect: q.get('redirect_uri') }); return `${q.get('redirect_uri')}?${new URLSearchParams({ code, state: q.get('state') })}`; };
  // What a person does on Silicon Accounts' page. Answers where the browser is sent.
  world.approve = (url, who) => { const u = new URL(url); return codeFor(who, u.searchParams); };

  const server = http.createServer(async (req, res) => {
    let raw = '';
    for await (const c of req) raw += c;
    const url = new URL(req.url, 'http://x');
    const body = (() => { try { return JSON.parse(raw || '{}'); } catch { return {}; } })();
    asked.push({ path: url.pathname, auth: req.headers.authorization || '', body });
    const send = (status, x) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(x)); };
    const no = (status, code, message = code) => send(status, { error: { code, message } });

    if (url.pathname === '/interface-authorize') {
      if (!pretty) return no(404, 'not_found');
      if (url.searchParams.has('as')) { res.writeHead(302, { Location: codeFor(url.searchParams.get('as'), url.searchParams) }); return res.end(); }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end(`<!doctype html><meta charset=utf-8><title>Stand-in Silicon Accounts</title><body style="font:16px system-ui;max-width:30rem;margin:10vh auto;padding:0 1rem"><h1 style="font-size:1.3rem">Stand-in of Silicon Accounts</h1><p>Nothing here is real. Who are you?</p>${Object.entries(people).map(([k, p]) => `<p><a href="?${url.searchParams}&as=${k}">${p.name}</a> <small>${p.id}. ${p.about}</small></p>`).join('')}<p style="margin-top:3rem"><small>Who answers: ${[['', 'everybody'], ['organizations', 'not Organizations'], ['accounts', 'not Accounts']].map(([k, w]) => `<a href="/world?down=${k}">${w}</a>`).join(', ')}.<br>PostHog: ${['on', 'empty', 'refused', 'away', 'busy'].map((k) => `<a href="/world?posthog=${k}">${k}</a>`).join(', ')}.</small></p>`);
    }
    // Only for trying the panel by hand: what is down, and what PostHog says.
    if (pretty && url.pathname === '/world') {
      if (url.searchParams.has('down')) world.down = url.searchParams.get('down') || null;
      if (url.searchParams.has('posthog')) world.posthog = url.searchParams.get('posthog');
      return send(200, { down: world.down, posthog: world.posthog });
    }
    if (url.pathname.startsWith('/v1/interface-auth/')) {
      if (world.down === 'accounts') return no(503, 'unavailable');
      if (body.interface_id !== INTERFACE.id || body.client_secret !== INTERFACE.secret) return no(401, 'invalid_client');
      if (url.pathname.endsWith('/revoke')) { world.revoked.push(body.refresh_token); grants.delete(body.refresh_token); return send(200, { ok: true }); }
      if (body.grant_type === 'authorization_code') {
        const c = codes.get(body.code);
        codes.delete(body.code);
        const made = crypto.createHash('sha256').update(String(body.code_verifier || '')).digest('base64url');
        if (!c || c.redirect !== body.redirect_uri || c.challenge !== made) return no(400, 'invalid_grant');
        return send(200, give(c.who));
      }
      const who = grants.get(body.refresh_token);
      if (!who) return no(400, 'invalid_grant');
      grants.delete(body.refresh_token);
      return send(200, give(who));
    }
    const mine = /^\/v1\/integrations\/([\w-]+)\/me$/.exec(url.pathname);
    if (mine) {
      if (world.down === 'organizations') return no(503, 'accounts_unavailable');
      const t = access.get(String(req.headers.authorization || '').replace(/^Bearer /, ''));
      if (!t || t.over) return no(401, 'app_session_ended');
      if (t.app !== mine[1]) return no(401, 'app_session_required');
      const p = people[t.who];
      const out = !p.role || !p.org || world.excluded.includes(t.app) ? [] : [{ org_id: p.org, name: p.org, capabilities: { owner: p.role === 'owner', admin: p.role !== 'member' } }];
      return send(200, { account_uuid: p.uuid, organizations: out, groups: [], share_targets: [] });
    }
    if (/^\/api\/projects\/\d+\/query\/$/.test(url.pathname)) {
      if (world.posthog === 'away') return no(503, 'away');
      if (world.posthog === 'refused' || req.headers.authorization !== `Bearer ${POSTHOG_KEY}`) return send(403, { type: 'authentication_error', detail: `Key ${POSTHOG_KEY} is not allowed` });
      if (world.posthog === 'busy') { res.setHeader('Retry-After', '120'); return send(429, { detail: 'throttled' }); }
      world.queries.push({ name: body.name, query: body.query?.query, kind: body.query?.kind });
      world.atOnce += 1;
      world.most = Math.max(world.most, world.atOnce);
      await new Promise((r) => { setTimeout(r, world.slow); });
      world.atOnce -= 1;
      return send(200, madeUp(body.name, world.posthog === 'empty'));
    }
    if (url.pathname === '/healthz') return send(200, { ok: true });
    return no(404, 'not_found');
  });
  await new Promise((r) => { server.listen(port, '127.0.0.1', r); });
  world.url = `http://127.0.0.1:${server.address().port}`;
  world.close = () => new Promise((r) => { server.closeAllConnections?.(); server.close(r); });
  return world;
}

// ---------- PostHog, made up: the same numbers every time ----------
// By the query's name, with the columns its SELECT names (docs/analytics.md). With no events most give no row at all.

const wave = (i, seed) => Math.abs(Math.sin((i + 1) * 12.9898 + seed * 78.233) * 43758.5453) % 1;
const day = (back) => new Date(Date.now() - back * 86400e3).toISOString().slice(0, 10);
const rows = (columns, results) => ({ columns, results });
const NUMBERS = {
  regulars_now: () => rows(['regulars', 'active', 'started', 'percent'], [[11, 19, 31, 35]]),
  answers_days: () => rows(['date', 'asked', 'answered', 'failed', 'within_a_minute'], Array.from({ length: 30 }, (_, i) => { const asked = Math.round(180 + i * 4 + 90 * wave(i, 1)); const failed = Math.round(asked * (i === 21 ? 0.19 : 0.012 + 0.02 * wave(i, 2))); return [day(29 - i), asked, asked - failed - 3, failed, Math.round(asked * 0.8)]; })),
  accounts: () => rows(['account', 'kind', 'state', 'days_of_7', 'days_of_28', 'last_talked', 'last_opened', 'last_platform', 'last_version'], [
    [uuid(1), 'individual', 'regular', 6, 21, day(0), day(0), 'macos', '1.3.0'], [uuid(7), 'individual', 'active', 2, 7, day(1), day(0), 'android', '1.9.0'],
    [uuid(10), 'individual', 'back', 2, 2, day(2), day(2), 'web', null], [uuid(3), 'individual', 'quiet', 0, 6, day(9), day(3), 'android', '1.7.0'], [uuid(2), 'individual', 'quiet', 0, 3, day(12), day(0), 'windows', '1.2.0'],
    [uuid(6), 'individual', 'stuck', 0, 0, null, day(4), 'web', null], [uuid(9), 'individual', 'stuck', 0, 0, null, day(6), 'web', null], [uuid(8), 'guest', 'gone', 0, 0, day(61), day(44), 'web', null],
    [uuid(777), 'individual', 'regular', 5, 20, day(0), day(0), 'ios', '1.9.0']]),
  organizations: () => rows(['org', 'made_on', 'accounts_ever', 'active', 'regulars', 'activated', 'last_talked'], [[uuid(8001), day(40), 6, 4, 2, 1, day(0)], [uuid(8002), null, 2, 0, 0, null, day(18)]]),
  blocked_today: () => rows(['account', 'last_reason', 'last_provider', 'failed_at'], [[uuid(4), 'limit', 'chatgpt', new Date(Date.now() - 2 * 3600e3).toISOString()], [uuid(3), 'signed_out', 'claude', new Date(Date.now() - 5 * 3600e3).toISOString()], [uuid(1), 'limit', 'claude', new Date(Date.now() - 9 * 3600e3).toISOString()]]),
  versions: () => rows(['platform', 'version', 'accounts'], [['android', '1.9.0', 9], ['android', '1.7.0', 2], ['ios', '1.9.0', 12], ['macos', '1.3.0', 14], ['macos', '1.2.0', 3], ['windows', '1.2.0', 5]]),
};
export function madeUp(name, empty = false) {
  const r = NUMBERS[name]?.() || rows([], []);
  return !empty ? r : { ...r, results: name === 'regulars_now' ? [[0, 0, 0, null]] : [] };
}

// ---------- a Beetle with people in it ----------

const put = (file, v, mode = 0o600) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, typeof v === 'string' ? v : JSON.stringify(v), { mode }); };
const ago = (min) => new Date(Date.now() - min * 60e3).toISOString();
// name, what their silicons do ({ handle: behaviour }), and what else is the matter.
const PEOPLE = [
  { h: 'ana', name: 'Ana Lopes', silicons: { pebble: 'well', moss: 'busy' }, ai: [['claude-code', true], ['codex', true]], on: [['macos', '1.3.0', 9, 2], ['ios', '1.9.0', 190, 4], ['web']] },
  { h: 'ben', name: 'Ben Okafor', silicons: { flint: 'crash' }, ai: [['claude-code', true]], on: [['windows', '1.2.0', 5, 35]] },
  { h: 'chika', name: 'Chika Mori', silicons: { reed: 'out' }, ai: [['claude-code', false]], on: [['android', '1.7.0', 20, 500]] },
  { h: 'dev2', name: 'Devika Rao', silicons: { ember: 'limit' }, ai: [['codex', true, 47 * 60]], on: [['web']] },
  { h: 'ema', name: 'Ema Lind', silicons: { slate: 'well' }, ai: [['claude-code', true]], on: [['macos', '1.3.0', 9, 90]], held: true },
  { h: 'farid', name: 'Farid Aziz', silicons: { dune: 'well' }, ai: [], on: [['web']] },
  { h: 'gus', name: 'Gus Holm', silicons: { birch: 'hangs' }, ai: [['antigravity', true]], on: [['android', '1.9.0', 99, 3]] },
  { h: 'hana', name: 'Hana Sato', silicons: { cove: 'paused' }, ai: [['claude-code', true]], on: [['web']], without: ['dm'] },
  { h: 'ivo', name: 'Ivo Petrov', silicons: {}, ai: [], on: [['web']] },
  { h: 'june', name: 'June Park', silicons: { fern: 'well' }, ai: [['claude-code', true], ['claude-code', false]], on: [] },
  // An organization with a Home of its own, and two of its people, who have none.
  { h: 'acme', org: true, name: 'Acme Studio', silicons: { quartz: 'out' }, ai: [['claude-code', false]], on: [] },
  { h: 'lena.acme', works: true, name: 'Lena Voss', silicons: {}, ai: [], on: [['macos', '1.3.0', 9, 15]] },
  { h: 'omar.acme', works: true, name: 'Omar Nasser', silicons: {}, ai: [], on: [['web']] },
];
// The folder and record of whose Home it is, as server/records.js names them: an organization's is o_acme once that file
// knows organizations.
const KNOWS = fs.existsSync(path.join(here, '../../server/orgs.js'));
const safeOf = (id) => (id.startsWith('c:') ? `c_${id.slice(2)}` : KNOWS ? `o_${id.slice(4)}` : `x_${crypto.createHash('sha256').update(id).digest('hex').slice(0, 40)}`);
// `secret`: words (and keys) put in every place the panel must never show. Answers the sign-ins' ids.
export function seed(data, { secret = 'what was said', more = 0 } = {}) {
  const sessions = {};
  const sids = {};
  const all = [...PEOPLE, ...Array.from({ length: more }, (_, i) => ({ h: `guest${i + 1}`, name: `${['Lea', 'Tom', 'Nia', 'Max', 'Eve', 'Sol', 'Ida', 'Kai'][i % 8]} ${['Berg', 'Cruz', 'Diaz', 'Endo', 'Frey'][i % 5]}`, silicons: {}, ai: [], on: [['web']] }))];
  const stk = `stk-${rand(16)}`;
  let n = 0;
  all.forEach((p, i) => {
    const id = `${p.org ? 'org' : 'c'}:${p.h}`;
    const safe = safeOf(id);
    const u = uuid(i + 1);
    if (!p.works) put(path.join(data, 'records/homes', `${safe}.json`), {
      carbon: id, created_at: ago(60 * 24 * (20 + i)), labels: Object.fromEntries(p.ai.map((_, k) => [`${p.h}-${k}`, `label ${secret}`])),
      fake: p.ai.map(([plugin, connected, limit], k) => ({ id: `${p.h}-${k}`, plugin, connected, created_at: ago(60 * 24 * 10), ...(limit ? { limitUntil: new Date(Date.now() + limit * 60e3).toISOString() } : {}) })),
      ...(p.held ? { held: { at: ago(180), by: 'Olu Bello', why: 'It sent mail to strangers' } } : {}),
    });
    const devices = {};
    p.on.forEach(([platform, app, code, min], k) => {
      const sid = rand(24);
      sids[`${p.h}${k || ''}`] = sid;
      const asked = ['dm', 'ring', 'briefcase'];
      sessions[sid] = { account: { uuid: u, id, kind: 'carbon', display_name: p.name, pfp_url: null }, mode: 'interface', created_at: ago(60 * 24 * (3 + k)),
        tokens: { refresh_token: `rt_${secret}_${rand(8)}`, asked, refreshed_at: Date.now(), apps: Object.fromEntries(asked.filter((a) => !p.without?.includes(a)).map((a) => [a, { access_token: `at_${secret}` }])) }, ...(platform === 'android' ? { client: 'android' } : {}) };
      if (platform === 'web') return;
      devices[`device-${p.h}-${k}`] = { platform, app, app_code: code, sid, name: `${p.name}’s ${secret}`, model: { macos: 'MacBook Pro', windows: 'ThinkPad X1', ios: 'iPhone 17', android: 'Pixel 9' }[platform], os: { macos: '26.1', windows: '11', ios: '26.1', android: '16' }[platform], tz: 'UTC', can: {}, push: `push-${secret}`, seen_at: ago(min), added_at: ago(60 * 24 * 9), access: {} };
    });
    if (Object.keys(devices).length) put(path.join(data, 'records/phones', `${safe}.json`), { carbon: id, devices, places: { home: { name: secret, lat: 1, lng: 2, radius: 100 } } });
    for (const [h, how] of Object.entries(p.silicons)) {
      n += 1;
      const dir = path.join('homes', safe, 'silicons', h);
      const rec = path.join(data, 'records/silicons', h);
      put(path.join(rec, 'spec.json'), { version: 1, handle: h, id: `si:${h}`, dir, uuid: uuid(500 + n), displayName: h[0].toUpperCase() + h.slice(1), description: `about ${secret}`, prompts: { 'prompts/me.md': secret }, pfpSeed: null, owner: id, ...(p.org ? { maker: { uuid: uuid(12), id: 'c:lena.acme', name: 'Lena Voss' } } : { ownerUuid: u }), createdAt: ago(60 * 24 * 12), deployedAt: ago(60 * 24 * 2), stage: 'deployed', desired: how === 'paused' ? 'paused' : 'running', isis: [{ name: 'main', dna: [`memories/${secret}.md`] }], genes: [], apps: [], omni: { mode: 'home', models: [], default: '' }, fileMode: 'manual', guests: [] });
      put(path.join(rec, 'credentials.json'), { stk });
      put(path.join(rec, 'interface.json'), { silicon: `si:${h}`, handle: h, carbon: id, url: 'http://127.0.0.1:1', token: `bif_${rand(24)}` });
      if (how === 'hangs') put(path.join(rec, 'held.json'), { waiting: [{ key: 'a', type: 'say', at: ago(30), data: { text: secret }, tries: 1 }], done: [] });
      put(path.join(data, dir, `${h}.silicon`), `${how === 'paused' ? 'well' : how}\n${secret}\n`, 0o644);
      put(path.join(data, 'chats', h, `${safe}.jsonl`), `${JSON.stringify({ id: 'm1', role: 'carbon', text: secret, at: ago(50) })}\n`);
      put(path.join(data, 'logs', `${h}.jsonl`), `${JSON.stringify({ at: ago(50), level: 'error', line: secret })}\n`);
    }
  });
  put(path.join(data, 'sessions.json'), sessions);
  // What an owner saw of the organization when they were last here (server/orgs.js).
  const member = (i, more = {}) => ({ uuid: uuid(i), id: `c:${PEOPLE[i - 1].h}`, kind: 'carbon', name: PEOPLE[i - 1].name, owner: false, admin: false, ...more });
  put(path.join(data, 'org-copies.json'), { standings: {}, looks: { acme: { org_id: 'acme', name: 'Acme Studio', people: { [uuid(12)]: member(12, { owner: true, admin: true }), [uuid(13)]: member(13) }, teams: {}, at: Date.now(), full_at: Date.now() } } });
  return { sids, stk, sessions };
}

// What people reported, what was decided, and who leaves (docs/trust.md), as reports.js and the trust-*.js files keep it.
// `words`: planted wherever a reporter, the team or somebody who objects wrote something. Answers the reports' ids by name.
export function seedTrust(data, { words = '', hidden = 'Something only some may read' } = {}) {
  const ids = {};
  const on = (p) => ({ id: p.id, name: p.name });
  const olu = { id: WHO.olu.id, name: WHO.olu.name };
  const ada = { id: WHO.ada.id, name: WHO.ada.name };
  const person = (h) => { const i = PEOPLE.findIndex((p) => p.h === h); return { id: `c:${h}`, uuid: uuid(i + 1), name: PEOPLE[i].name, kind: 'carbon' }; };
  let n = 0;
  const report = (name, { kind, min, about, sends, by = person('ana'), said = '', asks = {}, sent = {}, steps = [], safety = false }) => {
    n += 1;
    const id = `r_${String(n).padStart(16, '0')}`;
    ids[name] = id;
    const dir = path.join(data, 'trust', safety ? 'safety' : 'reports', id);
    put(path.join(dir, 'report.json'), { id, no: `R-TEST${String(n).padStart(3, '0')}`, at: ago(min), kind, about, sent, sends: sends.map((l) => (l.kind === 'time' ? { ...l, value: ago(min + 25) } : l)), words: said.trim(), asks, by: by && on(by), reach: by ? null : 'somebody@example.org', on: { platform: 'web' } });
    put(path.join(dir, 'steps.jsonl'), [{ at: ago(min), what: 'arrived', by: null }, ...steps].map((s) => JSON.stringify(s)).join('\n').concat('\n'));
  };
  const message = (from, text, more = {}) => ({
    about: { type: 'message', id: `m${n}`, name: `${from.name} (${from.id})`, chat: 'g:harbour', by: { id: from.id, name: from.name, kind: from.kind } },
    sends: [{ label: 'Written by', value: `${from.name} (${from.id})`, kind: 'person' }, { label: 'When', value: null, kind: 'time' }, { label: 'Where', value: 'The group Harbour walks', kind: 'text' }, { label: 'The message', value: text, kind: 'words' }], ...more });
  report('hate', { kind: 'hate', min: 20 * 60, ...message(person('gus'), words || 'Nobody wants you here. Stay at home.'), said: `It goes on since Monday. ${words}` });
  report('intimate', { kind: 'intimate', min: 66, ...message(person('farid'), `A picture of me. ${words}`), by: person('hana'), said: 'I never agreed to this.' });
  report('child', { kind: 'child', min: 50, safety: true, ...message(person('ivo'), hidden), by: person('ema'), said: hidden });
  report('scam', { kind: 'scam', min: 50 * 60, about: { type: 'silicon', id: 'si:flint', name: 'Flint' }, sends: [{ label: 'Which silicon', value: 'Flint (si:flint)', kind: 'person' }, { label: 'Whose it is', value: 'c:ben', kind: 'person' }], said: `It wrote the same to forty people. My key was ${POSTHOG_KEY}`, by: person('chika'),
    steps: [{ at: ago(40 * 60), what: 'opened', by: ada }, { at: ago(40 * 60), what: 'looking', by: ada }, { at: ago(39 * 60), what: 'note', by: ada, words: `Asked Chika for the other messages. ${words}` }] });
  report('group', { kind: 'copyright', min: 5 * 60, about: { type: 'group', id: 'g:prints', name: 'Free prints' }, sent: { group: { id: 'g:prints', name: 'Free prints', owners: [{ id: 'c:dev2', name: 'Devika Rao' }] } }, sends: [{ label: 'Which group', value: 'Free prints (g:prints)', kind: 'text' }], by: null, said: 'My posters are shared there.',
    asks: { work: 'My poster series “Tides”', name: 'Sam Reyes', reach: 'sam@example.org', faith: true, right: true } });
  report('fake', { kind: 'impersonation', min: 3 * 24 * 60, about: { type: 'person', id: 'c:kit', name: 'Kit Moore' }, sends: [{ label: 'Who', value: 'Kit Moore (c:kit)', kind: 'person' }], said: 'This isn’t me.', by: person('ana'),
    steps: [{ at: ago(3 * 24 * 60 - 20), what: 'looking', by: olu }, { at: ago(3 * 24 * 60 - 40), what: 'done', by: olu, result: 'closed', words: 'Thank you for telling us.', acts: [] }] });
  report('again', { kind: 'other', min: 9 * 24 * 60, ...message(person('gus'), 'Buy my course'), said: 'He writes this every day.', steps: [{ at: ago(8 * 24 * 60), what: 'looking', by: olu }, { at: ago(8 * 24 * 60), what: 'done', by: olu, result: 'nothing', words: '', acts: [] }, { at: ago(3 * 60), what: 'again', by: null, words: 'It is twenty times a day.' }] });
  const act = (k, a) => put(path.join(data, 'trust/acts', `a_${String(k).padStart(16, '0')}.json`), { id: `a_${String(k).padStart(16, '0')}`, until: null, by: olu, report: null, state: 'on', over: null, object: null, ...a });
  const acct = (p) => ({ whom: { uuid: p.uuid, id: p.id }, about: { type: 'person', id: p.id, uuid: p.uuid, name: p.name } });
  act(1, { at: ago(2 * 24 * 60), what: 'account_paused', ...acct(person('june')), rule: 'scam', words: `On 30 December, your silicon wrote the same message to 400 people. Our rule is “No scams, no spam”. That’s why we paused your account. ${words}`, object: { at: ago(200), words: `They had all asked for it. ${words}`, answer: null } });
  act(2, { at: ago(30 * 24 * 60), what: 'warned', ...acct(person('gus')), rule: 'hate', words: `A word about a message of yours. ${words}`, by: ada });
  act(3, { at: ago(4 * 24 * 60), what: 'silicon_paused', whom: { uuid: uuid(3), id: 'c:chika' }, about: { type: 'silicon', id: 'si:reed', uuid: null, name: 'Reed' }, rule: 'child', words: hidden, report: ids.child, object: { at: ago(100), words: hidden, answer: null } });
  const leaves = (k, id, more) => put(path.join(data, 'trust/leaving', `${uuid(k)}.json`), { uuid: uuid(k), id, why: 'asked', at: ago(5 * 24 * 60), on: new Date(Date.now() + 9 * 86400e3).toISOString(), silicons: 'keep', tries: 0, ...more });
  leaves(8, 'c:hana', {});
  leaves(40, 'c:kofi', { why: 'closed', at: ago(31 * 24 * 60), on: ago(20 * 60), tries: 5, stuck: 'home' });
  put(path.join(data, 'trust/holds.json'), { [uuid(41)]: { at: ago(600), by: olu, words: `Police of Pune, letter 2026/118. ${hidden}`, until: null } });
  return ids;
}

// Beetle starts its silicons' runners with Python: this one starts the stand-in of a silicon instead, and real Python for
// everything else.
export function pythonIn(data) {
  const file = path.join(data, 'python');
  fs.writeFileSync(file, `#!/bin/sh\nif [ "$2" != "\${2%beetle_runner.py}" ]; then shift 2; exec python3 -u "${path.join(here, 'admin-runner.py')}" "$@"; fi\nexec python3 "$@"\n`, { mode: 0o755 });
  return file;
}

export const envFor = (world, { data, admin, secret = '' }) => ({
  BEETLE_DEV: '0', BEETLE_FAKE_OMNI: '1', BEETLE_OPEN: '0', BEETLE_OWNERS: 'c:ana', BEETLE_PYTHON: pythonIn(data), BEETLE_INTERPRETER: path.join(here, 'admin-runner.py'), BEETLE_TEST_SECRET: secret,
  BEETLE_ADMIN_URL: admin, BEETLE_INTERFACE_ID: INTERFACE.id, BEETLE_INTERFACE_SECRET: INTERFACE.secret,
  ...Object.fromEntries(['ACCOUNTS_URL', 'ACCOUNTS_API_URL', 'ORGANIZATIONS_API_URL', 'SILICON_APPS_URL', 'STARTER_API_URL', 'RING_URL', 'RING_API_URL', 'DM_URL', 'DM_API_URL', 'BRIEFCASE_API_URL', 'BEETLE_POSTHOG_URL'].map((k) => [k, world.url])),
  BEETLE_ADMIN_SAFETY: world.people.olu.uuid, BEETLE_ADMIN_NOTICES: world.people.olu.uuid,
  BEETLE_POSTHOG_PROJECT: '1', BEETLE_POSTHOG_READ_KEY: POSTHOG_KEY,
});

// ---------- a browser, as far as the door goes ----------

import net from 'node:net';
// One request with exactly the headers given: fetch won't send a Host of one's own.
export function raw(port, method, target, headers = {}, body = '') {
  return new Promise((resolve, reject) => {
    const s = net.connect(port, '127.0.0.1');
    let had = Buffer.alloc(0);
    s.on('data', (d) => { had = Buffer.concat([had, d]); });
    s.on('error', reject);
    s.on('end', () => {
      const at = had.indexOf('\r\n\r\n');
      const [first, ...lines] = had.subarray(0, at).toString().split('\r\n');
      const got = { status: Number(first.split(' ')[1]), headers: {}, cookies: [] };
      for (const l of lines) { const k = l.slice(0, l.indexOf(':')).toLowerCase(); const v = l.slice(l.indexOf(':') + 1).trim(); if (k === 'set-cookie') got.cookies.push(v); else got.headers[k] = v; }
      let text = had.subarray(at + 4);
      if (got.headers['transfer-encoding'] === 'chunked') {
        const parts = [];
        for (let i = 0; i < text.length;) { const e = text.indexOf('\r\n', i); const size = parseInt(text.subarray(i, e).toString(), 16); if (!size) break; parts.push(text.subarray(e + 2, e + 2 + size)); i = e + 2 + size + 2; }
        text = Buffer.concat(parts);
      }
      got.text = text.toString();
      try { got.body = JSON.parse(got.text); } catch { got.body = null; }
      resolve(got);
    });
    const all = { Connection: 'close', ...headers, ...(body ? { 'Content-Length': Buffer.byteLength(body) } : {}) };
    s.write(`${method} ${target} HTTP/1.1\r\n${Object.entries(all).map(([k, v]) => `${k}: ${v}\r\n`).join('')}\r\n${body}`);
  });
}
const cookieIn = (r, name) => r.cookies.map((c) => c.split(';')[0]).find((c) => c.startsWith(`${name}=`) && !c.endsWith('='));

// In, the way a browser goes: start, Silicon Accounts, back. `host`: { port, admin } with admin the panel's address.
// Each from an address of its own, as the door counts how often one tries.
let from = 0;
export async function signIn(host, world, who, { headers = {} } = {}) {
  const Host = new URL(host.admin).host;
  from += 1;
  headers = { 'X-Forwarded-For': `198.51.100.${from % 250}`, ...headers };
  const a = await raw(host.port, 'GET', '/auth/start', { Host, ...headers });
  if (a.status !== 302 || !a.cookies.length) return { start: a };
  const back = new URL(world.approve(a.headers.location, who));
  const b = await raw(host.port, 'GET', back.pathname + back.search, { Host, Cookie: a.cookies[0].split(';')[0], ...headers });
  return { start: a, back: b, cookie: cookieIn(b, a.cookies[0].startsWith('__Host-') ? '__Host-beetle_admin' : 'beetle_admin'), location: b.headers.location };
}
