// Who may open the admin panel (docs/admin.md): work accounts of one organization, signed in through Silicon Accounts,
// for as long as Silicon Organizations says they belong to it.
//
// Nothing here is shared with Beetle's own sign-in (auth.js): another return address, another cookie, another list,
// kept in memory only. A sign-in lasts 8 hours at most and one hour unused, and a restart of Beetle ends them all.
//
// Two things must both hold, and neither is believed from the other: the id is a work account of the organization
// ("c:someone.tos"), and Organizations, asked with a token of this very sign-in, lists the organization for this very
// account. It is asked again every minute of use and before every change. When nobody can be asked, nobody gets in.
import crypto from 'node:crypto';
import { config } from './config.js';
import { LIFE, address, org, organizationsApi, rights } from './admin-settings.js';
import { Said } from './admin-safe.js';
import { api, id, safeEqual } from './util.js';

const A = config.accountsApiUrl;
const sessions = new Map();                // sha256 of the cookie -> sign-in
const starting = new Map();                // state -> a sign-in on its way
const MANY = 500;
const NAME = address?.secure ? '__Host-beetle_admin' : 'beetle_admin';
const START = address?.secure ? '__Host-beetle_admin_start' : 'beetle_admin_start';
const redirect = () => `${address.origin}/auth/callback`;
const hash = (text) => crypto.createHash('sha256').update(String(text)).digest('hex');

const cookie = (name, value, { site, age }) => `${name}=${value}; Path=/; HttpOnly; SameSite=${site}; Max-Age=${age}${address.secure ? '; Secure' : ''}`;
function cookieOf(req, name) {
  for (const part of String(req.headers.cookie || '').split(';')) {
    const at = part.indexOf('=');
    if (at > 0 && part.slice(0, at).trim() === name) { const v = part.slice(at + 1).trim(); return /^[a-f0-9]{64}$/.test(v) ? v : null; }
  }
  return null;
}

// "c:ana.tos" is a work account of the organization "tos" (Silicon Accounts, work-accounts.md).
export const isWorkId = (account, of = org) => {
  const m = /^c:([a-z0-9][a-z0-9_-]*)\.([a-z0-9_-]+)$/.exec(String(account || ''));
  return !!m && m[2] === of;
};

// ---------- asking Silicon Accounts and Silicon Organizations ----------

const given = (r) => {
  const a = r.data?.account || {};
  const apps = {};
  for (const [app, v] of Object.entries(r.data?.apps || {})) if (typeof v?.access_token === 'string') apps[app] = v.access_token;
  return { account: { uuid: String(a.uuid || ''), id: String(a.id || ''), name: String(a.display_name || a.name || a.id || '').slice(0, 80), kind: a.kind || 'carbon' }, apps, refresh: r.data?.refresh_token || null, at: Date.now() };
};
const secret = () => ({ interface_id: config.interfaceId, client_secret: config.interfaceSecret || undefined });

// Silicon Accounts is told when a sign-in's tokens are done with. Nobody waits for it.
function giveBack(s) {
  const token = s?.refresh;
  if (!token) return;
  s.refresh = null;
  s.apps = {};
  api(`${A}/v1/interface-auth/revoke`, { method: 'POST', timeout: 8000, json: { ...secret(), refresh_token: token } }).catch(() => {});
}

const away = (message = 'Beetle can’t ask whether you belong to the organization right now, so nobody gets in.') => new Said(503, 'cannot_ask', message, 'Try again in a minute. You stay signed in.');
const ended = () => new Said(401, 'signed_out', 'Your sign-in here has ended.', 'Sign in again.');

// New tokens for a sign-in. One at a time: the refresh token is good once.
function renew(s) {
  s.renewing ||= (async () => {
    const r = await api(`${A}/v1/interface-auth/token`, { method: 'POST', headers: { 'Idempotency-Key': id(12) }, timeout: 10000, json: { grant_type: 'refresh_token', ...secret(), refresh_token: s.refresh } });
    if (!r.ok && r.status >= 400 && r.status < 500 && r.error?.code === 'invalid_grant') { s.refresh = null; throw ended(); }      // Accounts' one word for "over"
    if (!r.ok || typeof r.data?.refresh_token !== 'string') throw away();
    const now = given(r);
    // The sign-in of somebody else's account is not this one.
    if (now.account.uuid && now.account.uuid !== s.account.uuid) throw ended();
    Object.assign(s, { refresh: now.refresh, apps: now.apps, at: now.at });
    if (now.account.id) s.account = now.account;
  })().finally(() => { s.renewing = null; });
  return s.renewing;
}

// What Organizations says of this account, by the token of one app: a list of organizations, or why there is none.
async function listed(s, app) {
  const r = await api(`${organizationsApi}/v1/integrations/${encodeURIComponent(app)}/me`, { headers: { Authorization: `Bearer ${s.apps[app]}` }, timeout: 10000 });
  if (r.ok && Array.isArray(r.data?.organizations) && typeof r.data.account_uuid === 'string') {
    if (r.data.account_uuid !== s.account.uuid) return { no: true };
    return { orgs: r.data.organizations };
  }
  if (r.status === 401) return { stale: true };
  if (r.status === 403) return { no: true };
  return { away: true };
}

// Which apps' tokens are asked with, the one that answered last first. The organization may have kept an app to some of
// its people, so an app that doesn't list it leaves the question to the next one.
const FIRST = ['silicon-organizations', 'silicon-accounts', 'silicon-account-management', 'dm', 'ring', 'briefcase'];
const order = (s) => {
  const at = (app) => { const n = app === s.asks ? -1 : FIRST.indexOf(app); return n === -1 && app !== s.asks ? FIRST.length : n; };
  return Object.keys(s.apps).sort((a, b) => at(a) - at(b));
};

async function ask(s) {
  const answers = [];
  for (const app of order(s)) {
    const a = await listed(s, app);
    const mine = a.orgs?.find((o) => o && o.org_id === org);
    if (mine) { s.asks = app; return { member: true, role: mine.capabilities?.owner === true ? 'owner' : mine.capabilities?.admin === true ? 'admin' : 'member' }; }
    answers.push(a);
  }
  if (answers.some((a) => a.away)) return { away: true };
  if (answers.some((a) => a.orgs || a.no)) return { member: false };
  return { stale: true };                  // no token, or none of them good any more
}

// Whether this sign-in's account belongs to the organization, as it is now. Throws when it doesn't or can't be known.
async function check(s) {
  if (!isWorkId(s.account.id)) return { member: false };
  if (Date.now() - s.at > 20 * 60e3) await renew(s);         // a token lasts half an hour
  let a = await ask(s);
  if (a.stale) { await renew(s); a = await ask(s); }
  if (a.away || a.stale) throw away();
  return a;
}

// Asked at most once at a time for a sign-in, and not again while the last answer is younger than `age`.
function belongs(s, age) {
  if (s.asked && Date.now() - s.asked < age) return Promise.resolve();
  s.asking ||= (async () => {
    const began = Date.now();
    const a = await check(s);
    if (!a.member) { refuse(s); throw refusal(s); }
    if (!isWorkId(s.account.id)) { refuse(s); throw refusal(s); }         // renewing may have told of another id
    Object.assign(s, { role: a.role, asked: began });
  })().finally(() => { s.asking = null; });
  return s.asking;
}

// ---------- turned away ----------

// Somebody signed in who has no business here. Their tokens are given back at once; who they are is kept a few minutes,
// so the page can say which account it was.
function refuse(s) {
  giveBack(s);
  s.refused = true;
  s.role = null;
  s.until = Math.min(s.until, Date.now() + LIFE.refused);
}
const refusal = (s) => Object.assign(new Said(403, 'not_a_member', 'This is for the people who look after Beetle.', 'Sign in with your work account.', { accounts: config.accountsUrl }), { account: { id: s.account.id, name: s.account.name } });

// ---------- a sign-in ----------

const tidy = () => {
  const now = Date.now();
  for (const [k, s] of sessions) if (s.until < now || s.seen + LIFE.idle < now) { giveBack(s); sessions.delete(k); }
  for (const [k, p] of starting) if (p.expires < now) starting.delete(k);
};
setInterval(tidy, 60e3).unref();

export function start(res) {
  if (!config.interfaceId) throw new Said(503, 'not_configured', 'Signing in is not set up on this host.');
  tidy();
  if (starting.size >= MANY) throw new Said(429, 'too_many', 'Too many sign-ins at once.', 'Try again in a few minutes.');
  const state = id(16);
  const browser = id(32);
  const verifier = crypto.randomBytes(32).toString('base64url');
  starting.set(state, { verifier, browser: hash(browser), expires: Date.now() + 600e3 });
  // Lax: Silicon Accounts sends the browser back here, and a Strict cookie would stay behind.
  res.setHeader('Set-Cookie', cookie(START, browser, { site: 'Lax', age: 600 }));
  return `${config.accountsUrl}/interface-authorize?${new URLSearchParams({ interface_id: config.interfaceId, redirect_uri: redirect(), state, code_challenge: crypto.createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256' })}`;
}

// Back from Silicon Accounts. The sign-in counts only in the browser that began it. Answers who came, and whether they
// may look; somebody who may not gets a cookie too, which opens nothing but the page that says so.
export async function finish(req, res, query) {
  const p = starting.get(String(query.state || ''));
  starting.delete(String(query.state || ''));
  const browser = cookieOf(req, START);
  if (!p || p.expires < Date.now() || !browser || !safeEqual(hash(browser), p.browser)) throw new Said(400, 'bad_state', 'That sign-in expired, or was started in another browser.', 'Start again.');
  if (query.error) throw new Said(403, 'not_approved', 'The sign-in was not approved.', 'Start again.');
  const r = await api(`${A}/v1/interface-auth/token`, { method: 'POST', headers: { 'Idempotency-Key': id(12) }, timeout: 15000,
    json: { grant_type: 'authorization_code', ...secret(), redirect_uri: redirect(), code: String(query.code || ''), code_verifier: p.verifier } });
  if (!r.ok) throw r.status >= 400 && r.status < 500 ? new Said(400, 'not_signed_in', 'Silicon Accounts did not accept the sign-in.', 'Start again.') : away();
  const now = Date.now();
  const s = { ...given(r), role: null, asked: 0, asks: null, since: now, seen: now, until: now + LIFE.most };
  if (!s.account.uuid || !s.account.id) { giveBack(s); throw away(); }
  let out = { account: s.account, member: true };
  try { await belongs(s, 0); } catch (e) {
    if (e.code !== 'not_a_member') { giveBack(s); throw e; }
    out = { account: s.account, member: false };
  }
  tidy();
  end(req);                                  // whoever was signed in here before, in this browser
  // Never more sign-ins than this many people could need: the oldest goes.
  if (sessions.size >= MANY) { const [k, old] = sessions.entries().next().value; giveBack(old); sessions.delete(k); }
  const sid = id(32);
  sessions.set(hash(sid), s);
  res.setHeader('Set-Cookie', [cookie(NAME, sid, { site: 'Strict', age: Math.round((s.until - now) / 1000) }), cookie(START, '', { site: 'Lax', age: 0 })]);
  return { ...out, role: s.role };
}

// The sign-in a request comes with, if the one it belongs to may look right now. `change`: it is about to change
// something, so the answer has to be from this moment, and they have to be an owner or an admin.
// `quiet`: the page asked by itself, which keeps nobody signed in.
export async function member(req, { change = false, quiet = false } = {}) {
  const sid = cookieOf(req, NAME);
  const key = sid && hash(sid);
  const s = key && sessions.get(key);
  const now = Date.now();
  if (!s || s.until < now || s.seen + LIFE.idle < now) {
    if (s) { giveBack(s); sessions.delete(key); }
    throw new Said(401, 'signed_out', 'Sign in first.');
  }
  if (!quiet) s.seen = now;
  if (s.refused) throw refusal(s);
  try { await belongs(s, change ? LIFE.change : LIFE.look); } catch (e) {
    if (e.code === 'signed_out') sessions.delete(key);
    throw e;
  }
  if (sessions.get(key) !== s || s.refused) throw ended();         // signed out while it was asked
  if (change && !['owner', 'admin'].includes(s.role)) throw new Said(403, 'look_only', 'You can look at everything here, and change nothing.', `Only owners and admins of ${org} can make changes.`);
  return { key, id: s.account.id, uuid: s.account.uuid, name: s.account.name, role: s.role, rights: Object.keys(rights).filter((r) => rights[r].has(s.account.uuid)), since: new Date(s.since).toISOString(), until: new Date(Math.min(s.until, s.seen + LIFE.idle)).toISOString() };
}

// Ends the sign-in a request comes with. Answers whose it was.
export function end(req, res) {
  const sid = cookieOf(req, NAME);
  const s = sid && sessions.get(hash(sid));
  if (s) { giveBack(s); sessions.delete(hash(sid)); }
  res?.setHeader('Set-Cookie', cookie(NAME, '', { site: 'Strict', age: 0 }));
  return s && !s.refused ? { id: s.account.id, name: s.account.name } : null;
}

// The name of somebody of the team who is signed in here, by the uuid of their account.
export const nameOf = (uuid) => [...sessions.values()].find((s) => s.account.uuid === uuid && !s.refused)?.account.name || null;

// Beetle stops: nobody is signed in any more.
export function close() {
  for (const s of sessions.values()) giveBack(s);
  sessions.clear();
}
