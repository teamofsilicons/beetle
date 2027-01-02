// What stands in front of Beetle in tools/dev/trust.mjs and in the tests: the lines of docs/trust.md's hooks that belong in
// index.js's `handle`, done from outside.
import * as auth from '../../server/auth.js';
import register, { start } from '../../server/routes-trust.js';
import * as trust from '../../server/trust.js';
import { HttpError, bad } from '../../server/util.js';

const routes = [];
register((method, pattern, handler, opts = {}) => {
  const names = [];
  const re = new RegExp(`^${pattern.replace(/:(\w+)/g, (_, n) => { names.push(n); return '([^/]+)'; })}$`);
  routes.push({ method, re, names, handler, opts });
});
start();
const read = async (req) => { const parts = []; for await (const c of req) parts.push(c); if (!parts.length) return {}; try { const v = JSON.parse(Buffer.concat(parts)); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch { throw bad('The request body is not JSON.'); } };
const say = (res, status, data) => { res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(data)); };

export const front = (beetle) => async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const at = url.pathname;
  const fail = (e) => say(res, e instanceof HttpError ? e.status : 500, { error: { code: e.code || 'internal', message: e instanceof HttpError ? e.message : String(e.stack), hint: e.hint, details: e.details } });
  const route = routes.find((r) => r.method === req.method && r.re.test(at));
  const session = auth.sessionOf(req);
  if (!route) {
    if (at === '/api/me' && session) {
      // `trust` goes into what Beetle answers.
      const end = res.end.bind(res);
      const head = res.writeHead.bind(res);
      res.writeHead = (status, h) => head(status, h);
      res.end = (text) => end(res.statusCode === 200 && text ? JSON.stringify({ ...JSON.parse(text), trust: trust.brief(session, req) }) : text);
    } else if (at.startsWith('/api/') && at !== '/api/me' && session) { try { trust.pass(session, req, at); } catch (e) { return fail(e); } }
    return beetle.emit('request', req, res);
  }
  try {
    if (req.method !== 'GET' && req.headers.origin && req.headers.origin !== `http://${req.headers.host}` && req.headers.origin !== `https://${req.headers.host}`) throw new HttpError(403, 'origin_not_allowed', 'That request did not come from Beetle.');
    if (!route.opts.open && !session) throw new HttpError(401, 'unauthenticated', 'Sign in first.');
    const params = Object.fromEntries(route.re.exec(at).slice(1).map((v, i) => [route.names[i], v]));
    const body = !route.opts.rawBody && req.method !== 'GET' ? await read(req) : {};
    const out = await route.handler({ req, res, params, query: Object.fromEntries(url.searchParams), body, session, secure: req.headers['x-forwarded-proto'] === 'https', origin: `http://${req.headers.host}` });
    return route.opts.raw ? undefined : say(res, 200, out ?? { ok: true });
  } catch (e) { return res.headersSent ? res.end() : fail(e); }
};
