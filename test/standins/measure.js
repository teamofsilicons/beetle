#!/usr/bin/env node
// Beetle's answers about counting (docs/analytics.md, "What each app needs"), for working on an app before all of it is in
// Beetle. They are the real ones, from server/measure-window.js, for an account that is made up. Nothing leaves this computer.
//
//   node test/standins/measure.js [--port 4790] [--as ask] [--beetle http://127.0.0.1:4747]
//
//   --as       ask            somewhere where a yes has to come first (the default), after a silicon's first answer
//              new            the same before that answer: no card yet
//              tell           anywhere else
//              yes, no        they answered already
//              organization   its owner turned it off for everyone
//              young          the age step was not passed
//              off            a Beetle that counts nothing
//              visitor        nobody is signed in: our site
//   --beetle   a Beetle that runs here: whatever isn't about counting is passed on to it, so an app can use this address as
//              its Beetle
//
// It prints each answer, each record it took or refused and why, and each event as it would go out. What an app told goes out
// three seconds after the last of it, and not after half an hour. GET /standin is the same as JSON, for tests, and
// POST /standin/as {"as": "tell"} begins again with another kind of somebody.
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const KINDS = ['ask', 'new', 'tell', 'yes', 'no', 'organization', 'young', 'off', 'visitor'];

export async function createMeasure({ as = 'ask', port = 0, beetle = '', log = () => {}, soon = 3000 } = {}) {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-measure-standin-'));
  for (const k of Object.keys(process.env)) if (k.startsWith('BEETLE_')) delete process.env[k];
  Object.assign(process.env, { BEETLE_DATA: data, BEETLE_OPEN: '1' });
  const measure = await import('../../server/measure.js');
  const windows = await import('../../server/measure-window.js');
  const people = await import('../../server/measure-people.js');
  const site = await import('../../server/site.js');
  const { createPosthog } = await import('./posthog.js');
  const ph = await createPosthog();
  const s = { as, asked: [], data, session: null };
  measure.know({ pages: ['/', '/power-users', '/about', '/all-features', '/get', '/guides', '/blog', ...[...site.guides(), ...site.posts()].map((x) => x.path)] });
  people.ageIs(() => s.as !== 'young');

  function begin(kind) {
    if (!KINDS.includes(kind)) throw new Error(`--as is one of ${KINDS.join(', ')}.`);
    s.as = kind;
    s.asked = [];
    ph.events = [];
    measure.setup({ token: kind === 'off' ? '' : ph.token, sendUrl: ph.url, url: ph.url, project: ph.project, deleteKey: ph.key, readKey: ph.key, dev: true, strict: true, show: false, every: 50, secondDelete: 200 });
    const account = { uuid: crypto.randomUUID(), id: 'c:standin', kind: 'carbon', display_name: 'Stand-in', pfp_url: null, timezone: null };
    s.session = kind === 'visitor' ? null : { sid: 'standin', mode: 'interface', account, tokens: {} };
    if (kind === 'visitor') return;
    people.meet(account, 'home');
    if (kind === 'ask') people.of(account).answered = true;
    if (kind === 'yes' || kind === 'no') measure.answer(account, kind, { words: 1, platform: 'web', first: true });
    const org = crypto.randomUUID();
    people.whoseIs(() => (kind === 'organization' ? { account: 'work', org } : null));
    if (kind === 'organization') people.setOrg(org, true);
  }
  // Which of the two cards: the stand-in says so, and not where this computer is.
  const zoneFor = { ask: 'Europe/Berlin', new: 'Europe/Berlin', yes: 'Europe/Berlin', no: 'Europe/Berlin' };
  const routes = [];
  windows.register((method, at, fn) => routes.push([method, at, fn]));
  begin(as);

  let ending = null;
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    const say = (status, body, type = 'application/json') => { res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' }); res.end(typeof body === 'string' ? body : JSON.stringify(body)); };
    const [, , fn] = routes.find(([m, at]) => m === req.method && at === url.pathname) || [];
    if (!fn && !url.pathname.startsWith('/standin')) { if (beetle) passOn(req, res); else say(404, { error: { code: 'not_found', message: 'The stand-in only knows /api/measure. Start it with --beetle for the rest.' } }); return; }
    const parts = [];
    for await (const c of req) parts.push(c);
    let body = {};
    try { if (parts.length) body = JSON.parse(Buffer.concat(parts)); } catch { say(400, { error: { code: 'bad_request', message: 'That is not JSON.' } }); return; }
    if (url.pathname === '/standin/as') { try { begin(body.as); say(200, { ok: true, as: s.as }); log(`\n${s.as}`); } catch (e) { say(400, { error: { code: 'bad_request', message: e.message } }); } return; }
    if (url.pathname.startsWith('/standin')) { say(200, { as: s.as, asked: s.asked, events: ph.events.map((e) => ({ event: e.event, properties: e.properties })) }); return; }
    const query = Object.fromEntries(url.searchParams);
    const missing = (req.method === 'GET' && url.pathname === '/api/measure' && !query.zone) || (req.method === 'PUT' && !body.zone) || (req.method === 'POST' && !body.about?.zone);
    if (s.as !== 'visitor') { const zone = zoneFor[s.as] || 'America/New_York'; if (query.zone) query.zone = zone; if (body.zone) body.zone = zone; }
    let status = 200;
    let answer;
    try { answer = await fn({ session: s.session, req, res, body, query, params: {} }); } catch (e) { status = e.status || 500; answer = { error: { code: e.code || 'internal', message: e.message } }; }
    s.asked.push({ method: req.method, at: url.pathname, body: req.method === 'GET' ? query : body, status, answer, noZone: missing });
    log(`${req.method} ${url.pathname} ${parts.length ? JSON.stringify(body) : ''}\n  ${status} ${JSON.stringify({ ...answer, text: undefined, events: undefined, names: undefined, counted: undefined })}${missing ? '\n  ! no time zone was given: then a yes always has to come first' : ''}`);
    for (const why of answer.refused || []) log(`  ! refused: ${why}`);
    say(status, answer);
    clearTimeout(ending);
    ending = setTimeout(out, soon);
  });
  async function out() {
    windows.close();
    await measure.flush();
    for (const e of ph.events.splice(0, ph.events.length, ...ph.events.map((x) => ({ ...x, seen: true })))) if (!e.seen) log(`-> ${e.event} ${JSON.stringify(e.properties)}`);
  }
  function passOn(req, res) {
    const to = http.request(new URL(req.url, beetle), { method: req.method, headers: req.headers }, (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
    to.on('error', () => { if (!res.headersSent) res.writeHead(502); res.end(); });
    res.on('close', () => to.destroy());
    req.pipe(to);
  }
  server.on('upgrade', (req, socket, head) => {
    if (!beetle) { socket.destroy(); return; }
    const { hostname, port: at } = new URL(beetle);
    const to = net.connect(Number(at || 80), hostname, () => {
      to.write(`${req.method} ${req.url} HTTP/1.1\r\n${req.rawHeaders.map((v, i, all) => (i % 2 ? '' : `${v}: ${all[i + 1]}\r\n`)).join('')}\r\n`);
      to.write(head);
      to.pipe(socket).pipe(to);
    });
    for (const x of [to, socket]) x.on('error', () => { to.destroy(); socket.destroy(); });
  });
  await new Promise((r) => { server.listen(port, '127.0.0.1', r); });
  return Object.assign(s, {
    ph, begin, out, url: `http://127.0.0.1:${server.address().port}`,
    close: async () => { clearTimeout(ending); windows.close(); await measure.close(0); server.closeAllConnections(); await new Promise((r) => { server.close(r); }); await ph.close(); fs.rmSync(data, { recursive: true, force: true }); },
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const given = (name, other) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? other : process.argv[i + 1]; };
  const m = await createMeasure({ as: given('as', 'ask'), port: Number(given('port', 4790)), beetle: given('beetle', ''), log: console.log }).catch((e) => { console.error(e.message); process.exit(1); });
  console.log(`Counting, as somebody who is "${given('as', 'ask')}": ${m.url}/api/measure`);
  for (const sign of ['SIGINT', 'SIGTERM']) process.on(sign, async () => { await m.close(); process.exit(0); });
}
