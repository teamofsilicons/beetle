// A stand-in for Silicon Accounts, in memory: the accounts there are, the page where a person picks one, and the sign-ins of
// Beetle's Interface with a token for each app. It keeps to what Accounts documents for the routes Beetle uses, no more.
//
//   const accounts = createAccounts({ interfaceId: 'beetle-standin' });
//   const dev = accounts.add({ id: 'c:dev', display_name: 'Dev' });        an account; its uuid is made from its id unless given
//   accounts.tokens(dev.uuid)                                              what signing in gives: { refresh_token, apps: { dm: { access_token } } }
//   accounts.who(token, 'dm')                                              the account an app's token is for, or null
//   accounts.end(dev.uuid)                                                 every sign-in of theirs is over (invalid_grant)
//   accounts.blocks = (account) => 'ring'                                  an app their organization doesn't allow: no sign-in then
//   accounts.without.add('silicon-organizations')                          sign-ins carry no token for it from now on
//   accounts.handle(req, res, path)                                        answers a request; true when it was one of Accounts'
import crypto from 'node:crypto';
import { uuidOf } from './dm.js';

export const APPS = ['silicon-account-management', 'dm', 'ring', 'briefcase', 'silicon-contacts', 'silicon-organizations'];
const ID = /^(?:c|si):[a-z0-9_-]{3,30}(?:\.[a-z0-9_-]{3,30})?$/;
const hex = (n) => crypto.randomBytes(n).toString('hex');
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

export const send = (res, status, body, headers = {}) => { res.writeHead(status, { 'Content-Type': 'application/json', ...headers }); res.end(body === undefined ? '' : JSON.stringify(body)); return true; };
export const refuse = (res, status, code, message = code, more = {}) => send(res, status, { error: { code, message, request_id: 'standin', ...more } });
export async function bodyOf(req) {
  const parts = [];
  for await (const c of req) parts.push(c);
  const raw = Buffer.concat(parts);
  const type = String(req.headers['content-type'] || '');
  if (/^application\/x-www-form-urlencoded/.test(type)) return Object.fromEntries(new URLSearchParams(raw.toString('utf8')));
  if (type && !/json/.test(type)) return raw;
  try { return JSON.parse(raw.toString('utf8') || '{}'); } catch { return {}; }
}

export function createAccounts({ interfaceId = 'beetle-standin' } = {}) {
  const all = new Map();                   // uuid -> { uuid, id, kind, display_name, pfp_url, timezone, email, custodian }
  const grants = new Map();                // refresh token -> { uuid, family }
  const access = new Map();                // access token -> { uuid, app, family }
  const codes = new Map();                 // code -> { uuid, challenge, redirect_uri }
  const keys = new Map();                  // silicon uuid -> its STK
  const asked = [];
  const get = (who) => all.get(who) || [...all.values()].find((a) => a.id === who) || null;
  const add = (a) => {
    const full = { uuid: uuidOf(a.id), kind: a.id.startsWith('si:') ? 'silicon' : 'carbon', display_name: a.id.replace(/^\w+:/, ''), pfp_url: null, timezone: 'Europe/Lisbon', ...a };
    all.set(full.uuid, full);
    return full;
  };
  const shown = ({ email, custodian, ...a }) => a;
  // Work accounts go with their organization's answer: self.blocks(account) names the app that isn't allowed.
  const noEntry = (res, a) => refuse(res, 403, 'organization_app_not_allowed', `${a.id.split('.')[1]} doesn’t allow an app Beetle needs.`, { details: { org: a.id.split('.')[1], app_id: self.blocks(a) } });
  function tokens(uuid, family = hex(6)) {
    const refresh_token = `rt_${hex(16)}`;
    grants.set(refresh_token, { uuid, family });
    const apps = {};
    for (const app of APPS) if (!self.without.has(app)) { const t = `at_${app}_${hex(12)}`; access.set(t, { uuid, app, family }); apps[app] = { access_token: t }; }
    return { refresh_token, apps };
  }
  const drop = (family) => { for (const m of [grants, access]) for (const [k, g] of m) if (g.family === family) m.delete(k); };
  const bearer = (req) => (/^Bearer (.+)$/.exec(req.headers.authorization || '') || [])[1] || '';
  const who = (token, app) => { const t = access.get(token); return t && (!app || t.app === app) ? all.get(t.uuid) || null : null; };

  // "Choose your account": every account there is, as buttons. Beetle can't say here which one it means.
  function picker(res, q) {
    const line = (a) => `<button name="as" value="${esc(a.uuid)}"><b>${esc(a.display_name)}</b><span>${esc(a.id)}</span><i>${esc(a.about || (a.id.includes('.') ? 'Work account' : 'Individual account'))}</i></button>`;
    const people = [...all.values()].filter((a) => a.kind === 'carbon');
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(`<!doctype html><html lang="en"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Choose your account</title>
<style>:root{color-scheme:light dark}body{font:16px/1.4 system-ui;max-width:420px;margin:40px auto;padding:0 20px}h1{font-size:22px}p{opacity:.7}button{display:grid;grid-template-columns:1fr auto;width:100%;text-align:left;font:inherit;padding:12px 14px;margin:0 0 8px;border:1px solid #8884;border-radius:12px;background:none;cursor:pointer}button:hover{background:#8881}span{opacity:.6}i{grid-column:1/-1;font-style:normal;font-size:13px;opacity:.6}</style>
<h1>Choose your account</h1><p>A stand-in for Silicon Accounts. Nobody here is real.</p><form action="interface-authorize">${[...q].map(([k, v]) => `<input type="hidden" name="${esc(k)}" value="${esc(v)}">`).join('')}${people.map(line).join('')}</form></html>`);
    return true;
  }
  function authorize(res, q) {
    const a = all.get(q.get('as'));
    if (!a) return picker(res, q);
    const to = new URL(q.get('redirect_uri'));
    to.searchParams.set('state', q.get('state') || '');
    if (self.blocks(a)) { to.searchParams.set('error', 'organization_app_not_allowed'); to.searchParams.set('org', a.id.split('.')[1]); to.searchParams.set('app_id', self.blocks(a)); } else {
      const code = hex(16);
      codes.set(code, { uuid: a.uuid, challenge: q.get('code_challenge'), redirect_uri: q.get('redirect_uri') });
      to.searchParams.set('code', code);
    }
    res.writeHead(302, { Location: String(to) });
    res.end();
    return true;
  }

  const mine = (me) => [...all.values()].filter((a) => a.custodian === me.uuid);
  const self = {
    all, asked, add, get, tokens, who, keys, shown,
    blocks: () => null, without: new Set(), away: false,
    remove(uuid) { self.end(uuid); all.delete(uuid); },
    end(uuid) { for (const m of [grants, access]) for (const [k, g] of m) if (g.uuid === uuid) m.delete(k); },
    newKey(uuid) { const stk = `stk-${hex(12)}`; keys.set(uuid, stk); return stk; },
    async handle(req, res, route) {
      const u = new URL(route, 'http://accounts.test');
      const p = u.pathname;
      if (!/^\/(sign-in|interface-authorize|v1\/)/.test(p)) return false;
      asked.push(`${req.method} ${p}`);
      if (self.away) return refuse(res, 503, 'unavailable', 'Silicon Accounts is away.');
      if (p === '/sign-in') return authorize(res, new URL(u.searchParams.get('return_to') || '/', 'http://accounts.test').searchParams);
      if (p === '/interface-authorize') return authorize(res, u.searchParams);
      const body = req.method === 'GET' ? {} : await bodyOf(req);
      if (p === '/v1/interface-auth/token') {
        if (body.interface_id !== interfaceId) return refuse(res, 400, 'invalid_client', 'No such Interface.');
        let uuid;
        let family;
        if (body.grant_type === 'authorization_code') {
          const c = codes.get(body.code);
          codes.delete(body.code);
          if (!c || c.redirect_uri !== body.redirect_uri || crypto.createHash('sha256').update(String(body.code_verifier)).digest('base64url') !== c.challenge) return refuse(res, 400, 'invalid_grant', 'That code is not valid.');
          uuid = c.uuid;
        } else {
          const g = grants.get(body.refresh_token);
          if (!g || !all.has(g.uuid)) return refuse(res, 400, 'invalid_grant', 'This sign-in is no longer valid.');
          if (self.blocks(all.get(g.uuid))) return noEntry(res, all.get(g.uuid));
          ({ uuid, family } = g);
          drop(family);
        }
        const a = all.get(uuid);
        return self.blocks(a) ? noEntry(res, a) : send(res, 200, { account: shown(a), ...tokens(uuid, family) });
      }
      if (p === '/v1/interface-auth/revoke') { const g = grants.get(body.refresh_token); if (g) drop(g.family); return send(res, 200, { ok: true }); }
      if (p === '/v1/oauth/revoke') return send(res, 200, { ok: true });
      if (p === '/v1/ids/available') {
        const wanted = u.searchParams.get('id') || '';
        const own = wanted.replace(/^\w+:/, '');
        const taken = !!get(wanted);
        const wrong = !ID.test(wanted);
        return send(res, 200, { id: wanted, available: !taken && !wrong, reason: wrong ? 'invalid' : taken ? 'taken' : null, message: wrong ? 'Use 3 to 30 lowercase letters, numbers, hyphens or underscores.' : taken ? `${wanted} is taken.` : '', suggestions: taken ? [`si:${own}-2`, `si:my-${own}`] : [] });
      }
      if (p === '/v1/silicons/login') {
        const a = get(body.id);
        if (!a || keys.get(a.uuid) !== body.stk) return refuse(res, 401, 'invalid_credentials', 'That key did not work.');
        const t = `at_silicon_${hex(12)}`;
        access.set(t, { uuid: a.uuid, app: 'silicon', family: t });
        return send(res, 200, { access_token: t, refresh_token: `rt_${hex(8)}` });
      }
      if (p === '/v1/me') { const a = who(bearer(req)); return a ? send(res, 200, { account: shown(a) }) : refuse(res, 401, 'unauthenticated'); }
      // An individual's own silicons.
      const m = /^\/v1\/interface-accounts\/me\/silicons(?:\/([^/]+)(\/stk)?)?$/.exec(p);
      if (m) {
        const me = who(bearer(req), 'silicon-account-management');
        if (!me) return refuse(res, 401, 'unauthenticated');
        const one = m[1] && mine(me).find((a) => a.uuid === m[1]);
        if (m[1] && !one) return refuse(res, 404, 'not_found', 'You are not its custodian.');
        if (m[2]) return send(res, 200, { stk: self.newKey(one.uuid) });
        if (req.method === 'GET') return send(res, 200, { items: mine(me).map(shown) });
        if (req.method === 'DELETE') { self.remove(one.uuid); return send(res, 200, { ok: true }); }
        if (req.method === 'PATCH') { for (const k of ['display_name', 'pfp_url', 'timezone']) if (body[k] !== undefined) one[k] = body[k]; return send(res, 200, shown(one)); }
        if (!ID.test(body.id) || body.id.includes('.')) return refuse(res, 400, 'invalid_id', 'That id can’t be used.');
        if (get(body.id)) return refuse(res, 409, 'id_taken', `${body.id} is taken.`);
        const a = add({ id: body.id, display_name: body.display_name, pfp_url: body.pfp_url || null, timezone: body.timezone || null, custodian: me.uuid });
        return send(res, 201, { silicon: shown(a), stk: self.newKey(a.uuid) });
      }
      return refuse(res, 404, 'route_not_found', `The stand-in has no ${p}.`);
    },
  };
  return self;
}
