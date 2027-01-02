// The admin panel's door on the web (docs/admin.md): what its hostname answers, and that no other hostname answers any
// of it. index.js hands every request here first.
//
//   its hostname          everything is answered here: the pages (admin/), signing in, /api/admin/…; the rest is a 404
//   any other hostname    /admin… and /api/admin… are a plain 404; anything else is Beetle's
//
// Nothing here looks at Beetle's own sign-in, and Beetle's own addresses never look at this one.
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import * as actions from './admin-actions.js';
import * as door from './admin-auth.js';
import * as celebrations from './admin-celebrations.js';
import * as log from './admin-log.js';
import * as machine from './admin-machine.js';
import { news } from './admin-news.js';
import * as numbers from './admin-numbers.js';
import * as notice from './admin-notice.js';
import * as people from './admin-people.js';
import * as trusted from './admin-trust.js';
import * as watch from './admin-watch.js';
import { Said, bad, kindOf, notFound, sealed } from './admin-safe.js';
import { address, isHost, org, reads } from './admin-settings.js';
import { limiter, whence } from './admin-limits.js';

const dir = path.join(config.root, 'admin');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8' };
// Beetle's own look and creatures, out of web/: these files and no other.
const SHARED = new Map(Object.entries({
  '/shared/styles.css': 'styles.css', '/shared/avatar.js': 'avatar.js', '/fonts/allo/AlloVariable.woff2': 'fonts/allo/AlloVariable.woff2',
  '/vendor/phosphor/regular.css': 'vendor/phosphor/regular.css', '/vendor/phosphor/fill.css': 'vendor/phosphor/fill.css', '/vendor/phosphor/regular-Phosphor.woff2': 'vendor/phosphor/regular-Phosphor.woff2', '/vendor/phosphor/fill-Phosphor-Fill.woff2': 'vendor/phosphor/fill-Phosphor-Fill.woff2',
  '/beetle.svg': 'beetle.svg', '/favicon.png': 'favicon.png',
}));

const POLICY = [
  "default-src 'none'", "script-src 'self'", "style-src 'self'", "img-src 'self' data:", "font-src 'self'", "connect-src 'self'",
  "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'", "require-trusted-types-for 'script'", "trusted-types 'none'",
].join('; ');
const HEADERS = {
  'Content-Security-Policy': POLICY, 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex, nofollow, noarchive',
  'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Resource-Policy': 'same-origin', 'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
  'Cache-Control': 'no-store', ...(address?.secure ? { 'Strict-Transport-Security': 'max-age=31536000' } : {}),
};

// ---------- what may be asked ----------
// `quiet=1`: the page asks by itself, which doesn't keep anybody signed in.

const text = (v, n = 200) => String(v ?? '').slice(0, n);
const whole = (v, least, most, or) => { const n = Number(v); return Number.isInteger(n) ? Math.min(most, Math.max(least, n)) : or; };
const LOOKS = {
  me: (q, me) => ({ id: me.id, name: me.name, role: me.role, may: me.role !== 'member', rights: me.rights, reads: reads(me), org, until: me.until }),
  now: async (q, me) => { const rows = people.everyone(me); const all = people.needs(rows); return { at: new Date().toISOString(), news: await news(me, rows), needs: all.slice(0, 50), more: Math.max(0, all.length - 50), counts: people.counts(rows) }; },
  people: (q, me) => people.list(me, { q: text(q.q), show: text(q.show, 20), sort: text(q.sort, 10), limit: whole(q.limit, 1, 200, 50), from: whole(q.from, 0, 1e6, 0) }),
  person: (q, me) => people.person(text(q.id, 90), me),
  waiting: (q, me) => trusted.counts(me),
  reports: (q, me) => trusted.queue(q, me),
  report: (q, me) => trusted.report({ id: text(q.id, 40), open: text(q.open, 1) }, me),
  decisions: (q, me) => trusted.decisions(q, me),
  decision: (q, me) => trusted.opened({ id: text(q.id, 40) }, me),
  leaving: (q, me) => trusted.leavings(q, me),
  celebrations: () => celebrations.look(),
  machine: (q, me) => machine.page(people.everyone(me)),
  numbers: (q) => numbers.part(text(q.part, 20) || 'regulars_now'),
  log: (q, me) => log.read({ all: reads(me), q: text(q.q), home: text(q.home, 90), type: text(q.type, 20), before: text(q.before, 40), limit: whole(q.limit, 1, 200, 50) }),
};
const CHANGES = { check: (body, me) => actions.check(body, me), do: (body, me) => actions.act(me, body) };

// How often: a sign-in by who asks and by everybody, a look and a change by who is signed in, and a request nobody is
// signed in for by who asks.
const tries = { start: limiter(20, 600e3), starts: limiter(300, 600e3), look: limiter(300, 60e3), change: limiter(30, 60e3), stranger: limiter(120, 60e3), strangers: limiter(3000, 60e3) };
function count(limit, who) {
  const wait = limit.take(who);
  if (wait) throw Object.assign(new Said(429, 'too_often', 'That was asked too often.', `Try again in ${wait} seconds.`), { wait });
}

// ---------- answering ----------

function send(req, res, status, type, body, more = {}) {
  res.writeHead(status, { ...HEADERS, 'Content-Type': type, ...more });
  res.end(req.method === 'HEAD' ? undefined : body);
}
const json = (req, res, status, answer, more) => send(req, res, status, 'application/json', sealed(answer), more);
function fail(req, res, e) {
  // An error somebody here worded is shown as it is; of any other only the kind leaves.
  const ours = e instanceof Said;
  if (!ours) console.error(`[beetle] admin ${req.method} ${new URL(req.url, 'http://x').pathname}:`, e);
  if (res.headersSent) { res.end(); return; }
  const error = ours ? { code: e.code, message: e.message, hint: e.hint, details: e.details, ...(e.account ? { account: e.account } : {}) } : { code: 'internal', message: `Something went wrong: ${kindOf(e?.message) === 'network' ? 'something Beetle needs could not be reached' : 'Beetle’s own log says what'}.` };
  json(req, res, ours ? e.status : 500, { error }, e?.wait ? { 'Retry-After': String(e.wait) } : {});
}
function body(req, most = 20000) {
  return new Promise((resolve, reject) => {
    if (!/^application\/json\s*(;|$)/i.test(req.headers['content-type'] || '')) { reject(new Said(415, 'not_json', 'Only JSON is taken here.')); return; }
    let had = '';
    req.setEncoding('utf8');
    req.on('data', (c) => { had += c; if (had.length > most) { reject(new Said(413, 'too_large', 'That is too much.')); req.destroy(); } });
    req.on('end', () => { try { const b = JSON.parse(had || '{}'); if (!b || typeof b !== 'object' || Array.isArray(b)) throw new Error('not an object'); resolve(b); } catch { reject(bad('That is not JSON.')); } });
    req.on('error', () => reject(bad('That request was cut off.')));
  });
}
// A change comes from the panel's own pages, or not at all: a browser always says where a POST is from.
function fromHere(req) {
  const site = req.headers['sec-fetch-site'];
  if (req.headers.origin !== address.origin || (site && site !== 'same-origin')) throw new Said(403, 'origin_not_allowed', 'That did not come from the admin panel.');
}

// The pictures of celebrations as Beetle shows them, out of web/celebrate. Their address has the version in it.
const PICTURE = /^\/celebrate\/[a-z0-9-]{1,60}-scene\.svg$/;
function file(req, res, pathname) {
  let from = SHARED.has(pathname) ? path.join(config.webDir, SHARED.get(pathname)) : PICTURE.test(pathname) ? path.join(config.webDir, pathname) : null;
  if (!from) {
    const name = pathname === '/' ? 'index.html' : pathname.slice(1);
    if (!/^[a-z0-9][a-z0-9-]*\.(html|js|css|svg|png|txt)$/.test(name)) return false;
    from = path.join(dir, name);
  }
  let bytes;
  try { bytes = fs.readFileSync(from); } catch { return false; }
  send(req, res, 200, TYPES[path.extname(from)], bytes);
  return true;
}

const nothing = (req, res) => send(req, res, 404, 'text/plain; charset=utf-8', 'Not found.');

async function signIn(req, res, url) {
  const q = Object.fromEntries(url.searchParams);
  try {
    if (url.pathname === '/auth/start') {
      count(tries.starts, 'all');
      count(tries.start, whence(req));
      // Only by a click on the panel's own page, or a link somebody opened: never from inside another page.
      if (['iframe', 'frame', 'embed', 'object', 'image', 'script'].includes(req.headers['sec-fetch-dest'])) throw new Said(403, 'origin_not_allowed', 'Open the panel itself.');
      send(req, res, 302, 'text/plain; charset=utf-8', '', { Location: door.start(res) });
      return;
    }
    count(tries.stranger, whence(req));
    const r = await door.finish(req, res, q);
    log.note(r.member ? 'in' : 'refused', { id: r.account.id, name: r.account.name, role: r.role });
    send(req, res, 302, 'text/plain; charset=utf-8', '', { Location: '/' });
  } catch (e) {
    if (!(e instanceof Said)) console.error('[beetle] admin sign-in:', e);
    // Back to the page, which says it in words of its own: one of these codes and nothing from outside.
    const code = e instanceof Said && /^[a-z_]{1,30}$/.test(e.code) ? e.code : 'failed';
    send(req, res, 302, 'text/plain; charset=utf-8', '', { Location: `/?trouble=${code}` });
  }
}

async function answer(req, res, url) {
  const name = url.pathname.slice('/api/admin/'.length);
  const quiet = url.searchParams.get('quiet') === '1';
  try {
    if (req.headers['sec-fetch-site'] && !['same-origin', 'none'].includes(req.headers['sec-fetch-site'])) throw new Said(403, 'origin_not_allowed', 'That did not come from the admin panel.');
    if (req.method === 'POST') {
      fromHere(req);
      if (name === 'signout') { const who = door.end(req, res); if (who) log.note('out', who); json(req, res, 200, { ok: true }); return; }
      if (!Object.hasOwn(CHANGES, name)) throw notFound('No such endpoint.');
      const me = await entered(req, { change: true });
      count(tries.change, me.key);
      json(req, res, 200, await CHANGES[name](await body(req), me));
      return;
    }
    if (!['GET', 'HEAD'].includes(req.method)) throw new Said(405, 'not_allowed', 'That can’t be done here.');
    if (!Object.hasOwn(LOOKS, name)) throw notFound('No such endpoint.');
    const me = await entered(req, { quiet });
    count(tries.look, me.key);
    json(req, res, 200, await LOOKS[name](Object.fromEntries(url.searchParams), me));
  } catch (e) { fail(req, res, e); }
}
// Who asks. Those who aren't let in are counted, so that nobody can go on trying.
async function entered(req, how) {
  try { return await door.member(req, how); } catch (e) {
    if (e.status === 401 || e.status === 403) { count(tries.stranger, whence(req)); count(tries.strangers, 'all'); }
    throw e;
  }
}

// Whether the request was the panel's to answer. Everything on its hostname is; on any other, only that there is nothing.
export function serve(req, res, url) {
  if (!isHost(req.headers.host)) {
    if (!/^\/(api\/)?admin(\/|$)/i.test(url.pathname)) return false;
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' });
    res.end(req.method === 'HEAD' ? undefined : 'Not found.');
    return true;
  }
  const look = ['GET', 'HEAD'].includes(req.method);
  if (url.pathname.startsWith('/api/admin/')) answer(req, res, url);
  else if (look && (url.pathname === '/auth/start' || url.pathname === '/auth/callback')) signIn(req, res, url);
  else if (look && url.pathname === '/robots.txt') send(req, res, 200, TYPES['.txt'], 'User-agent: *\nDisallow: /\n');
  else if (!look || !file(req, res, url.pathname)) nothing(req, res);
  return true;
}

export function start() { watch.start(); notice.start(); }
export function stop() { door.close(); watch.stop(); notice.stop(); }
