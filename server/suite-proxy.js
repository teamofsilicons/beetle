// Write, Calc and Present draw themselves in Beetle's viewer with their own front ends
// (web/vendor/suite, built from their repositories by tools/suite). Those talk to `/api/v1/…`, which on
// their own sites is a small server that adds the signed-in person's token and passes the request
// on. This is the same thing for Beetle: /api/open/suite/<app>/v1/… goes to that app's API as the
// signed-in carbon. The rules are the ones in the apps' own lib/server/forward.ts: what describes
// the request is passed on, what signs the browser in to this site never is.
import { Readable } from 'node:stream';
import * as apps from './access.js';
import { API } from './suite.js';
import { HttpError, bad, readRaw, tryJson } from './util.js';

const REQUEST = ['accept', 'accept-language', 'content-type', 'if-match', 'if-none-match', 'if-modified-since', 'if-unmodified-since', 'range', 'idempotency-key', 'x-request-id', 'x-filename'];
const ANSWER = ['content-type', 'content-disposition', 'content-language', 'content-range', 'accept-ranges', 'etag', 'last-modified', 'location', 'retry-after', 'link', 'x-request-id'];
const TIMEOUT = 300000;
const SMALL = 2e6;                         // a body up to this big is held, so it can be sent once more with a fresh token

// What follows the app's name, still %-escaped, or null: nothing that could climb out of /v1 once decoded.
export function upstreamPath(rest) {
  if (!/^v1\/./.test(rest)) return null;
  for (const s of rest.split('/')) {
    if (!s || (/^(?:\.|%2e)+$/i.test(s) && s.replace(/%2e/gi, '.').length <= 2) || /%2f|%5c|\\|%00/i.test(s)) return null;
  }
  return rest;
}

// Someone can share a document that asks for an email first. Calc and Write answer that visit with a
// receipt for the one document, which goes along with later requests; Present is told the email
// itself. Their own sites keep these in a cookie the page can't read; here they are kept for the
// carbon who typed the email, and never answered to the page. A restart asks for the email again.
const VISITS = {
  calc: { path: /^v1\/sheets\/([a-z0-9]+)\/visits$/, grant: /^[a-f0-9]{64}$/, header: 'x-calc-view-grants' },
  write: { path: /^v1\/docs\/(d_[A-Za-z0-9]+)\/visits$/, grant: /^[A-Za-z0-9_]{20,100}$/, header: 'x-write-view-grants' },
};
const EMAIL = 'x-present-viewer-email';
const DAY = 24 * 3600 * 1000;
const kept = new Map();                    // "app carbon" -> Map(document -> receipt), or { email, until }
function keep(key, value) { kept.delete(key); kept.set(key, value); if (kept.size > 5000) kept.delete(kept.keys().next().value); }
function visitorHeaders(app, session) {
  const mine = kept.get(`${app} ${session.account.id}`);
  if (!mine) return {};
  if (app === 'present') return mine.until > Date.now() ? { [EMAIL]: mine.email } : {};
  return { [VISITS[app].header]: [...mine.values()].join(',') };
}
function keepGrant(app, session, doc, grant) {
  if (typeof grant !== 'string' || !VISITS[app].grant.test(grant)) return;
  const mine = kept.get(`${app} ${session.account.id}`) || new Map();
  mine.delete(doc);
  mine.set(doc, grant);
  for (const k of mine.keys()) { if (mine.size <= 20) break; mine.delete(k); }
  keep(`${app} ${session.account.id}`, mine);
}
// What Present's own site takes for an email (its lib/viewer-email.ts).
export function viewerEmail(value) {
  const email = typeof value === 'string' ? value.trim().toLowerCase() : '';
  const [local, domain, extra] = email.split('@');
  if (!local || !domain || extra !== undefined || email.length > 254 || local.length > 64) return null;
  if (!/^[a-z0-9!#$%&'*+\-/=?^_`{|}~.]+$/.test(local) || local.startsWith('.') || local.endsWith('.') || local.includes('..')) return null;
  const labels = domain.split('.');
  return labels.length > 1 && labels.every((l) => l.length <= 63 && /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(l)) ? email : null;
}
async function leaveEmail({ session, req, res }) {
  const email = viewerEmail(tryJson((await readRaw(req, 2048)).toString('utf8'), {})?.email);
  if (!email) throw new HttpError(400, 'invalid_email', 'Enter a valid email address, such as name@example.com.');
  keep(`present ${session.account.id}`, { email, until: Date.now() + DAY });
  res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store' });
  return res.end('{"ok":true}');
}

export async function pass({ session, params, req, res }) {
  const app = params.app;
  if (!Object.hasOwn(API, app)) throw bad('That is not an app Beetle opens.');
  const url = new URL(req.url, 'http://x');
  if (app === 'present' && req.method === 'POST' && url.pathname === '/api/open/suite/present/viewer-email') return leaveEmail({ session, req, res });
  const path = upstreamPath(url.pathname.slice(`/api/open/suite/${app}/`.length));
  if (!path) throw bad('That address is not one of the app’s.');
  const method = req.method;
  const headers = { 'User-Agent': 'beetle-interface/0.1', 'Accept-Encoding': 'identity', ...visitorHeaders(app, session) };
  for (const h of REQUEST) if (typeof req.headers[h] === 'string') headers[h] = req.headers[h];
  const length = Number(req.headers['content-length']);
  const has = method !== 'GET' && method !== 'HEAD' && (length > 0 || !!req.headers['transfer-encoding']);
  const held = has && length <= SMALL ? await readRaw(req, SMALL) : null;
  const gone = new AbortController();
  res.on('close', () => gone.abort());
  const live = /text\/event-stream/.test(headers.accept || '') || /\/(live|events)$/.test(path);
  const ask = async (token) => {
    try {
      const r = await fetch(`${API[app]}/${path.slice(3)}${url.search}`, {
        method,
        headers: { ...headers, ...(has && !held ? { 'content-length': req.headers['content-length'] } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        ...(has ? { body: held || Readable.toWeb(req), duplex: 'half' } : {}),
        redirect: 'manual',
        // A stream of changes stays open for as long as the page does.
        signal: live && method === 'GET' ? gone.signal : AbortSignal.any([gone.signal, AbortSignal.timeout(TIMEOUT)]),
      });
      apps.answered(app, ![502, 503, 504].includes(r.status));
      return r;
    } catch {
      if (gone.signal.aborted) return null;
      apps.answered(app, false);
      throw new HttpError(503, 'service_unreachable', `${apps.APPS[app]} could not be reached.`, 'Try again in a moment.');
    }
  };
  let token = await apps.tokenOf(session, app);
  let from = await ask(token);
  if (from?.status === 401 && token && (held || !has)) {
    from.body?.cancel().catch(() => {});
    token = await apps.tokenOf(session, app, true);
    from = await ask(token);
  }
  if (!from) return undefined;
  // Without a token only what is public can be read; anything else is about the sign-in.
  if (from.status === 401) { from.body?.cancel().catch(() => {}); const no = apps.refusal(session, app, 'signed_out'); throw new HttpError(401, no.code, no.message, no.hint, no.details); }
  const visit = method === 'POST' && VISITS[app]?.path.exec(path);
  if (visit && from.ok) {
    keepGrant(app, session, visit[1], tryJson(await from.text(), {})?.view_grant);
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store' });
    return res.end('{"ok":true}');
  }
  const out = {
    // A picture in a deck or a doc never changes under its id; everything else is asked for each time.
    'Cache-Control': from.status === 200 && method === 'GET' && /^v1\/assets\/[\w-]+$/.test(path) ? 'private, max-age=86400' : 'private, no-store',
    Vary: 'Cookie',
    'X-Content-Type-Options': 'nosniff',
    // Whatever it is, it is never a page of Beetle's: opened by itself, nothing in it runs.
    'Content-Security-Policy': "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:; media-src 'self'",
    ...(live ? { 'X-Accel-Buffering': 'no' } : {}),
  };
  for (const h of ANSWER) { const v = from.headers.get(h); if (v !== null) out[h] = v; }
  if (!from.headers.get('content-encoding') && from.headers.get('content-length')) out['content-length'] = from.headers.get('content-length');
  res.writeHead(from.status, out);
  if (method === 'HEAD' || !from.body) return res.end();
  if (live) res.flushHeaders();
  const body = Readable.fromWeb(from.body);
  res.on('close', () => body.destroy());
  return body.on('error', () => res.destroy()).pipe(res);
}

export default function register(on) {
  for (const method of ['GET', 'POST', 'PUT', 'PATCH', 'DELETE']) on(method, '/api/open/suite/:app/:path*', pass, { raw: true, rawBody: true });
}
