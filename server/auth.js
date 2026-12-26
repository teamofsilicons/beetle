// Who is using the interface. A carbon signs in with Silicon Accounts; Beetle keeps the sign-in
// on the server and gives the browser only a session cookie.
//
// New sign-ins use the registered Silicon Interface (PKCE). Old device sessions can still
// refresh and sign out. Device codes now only grant account management to an existing session.
import crypto from 'node:crypto';
import path from 'node:path';
import { DEFAULTS } from '../web/endpoints.js';
import { config } from './config.js';
import { accountsPage } from './endpoints.js';
import { HttpError, api, id, linkNow, now, readJson, safeEqual, writeJson } from './util.js';

const file = path.join(config.dataDir, 'sessions.json');
const hostFile = path.join(config.dataDir, 'host.json');
// A sign-in is of the Accounts that gave it (`accounts`: its backend's address), and its tokens are only ever sent
// there. Those of another Accounts than the one this Beetle uses now stay in the file and sign nobody in. One from
// before that was written down is of Team of Silicons' own Accounts.
const theirs = {};
const sessions = {};
for (const [sid, s] of Object.entries(readJson(file, {}) || {})) ((s?.accounts || DEFAULTS.accounts.backend) === config.accountsApiUrl ? sessions : theirs)[sid] = s;
for (const s of Object.values(sessions)) if (s?.account?.pfp_url) s.account.pfp_url = linkNow(s.account.pfp_url);
const pending = new Map();          // sign-ins and account management approvals in progress
const DEV = { uuid: '00000000-0000-4000-8000-000000000000', id: 'c:dev', kind: 'carbon', display_name: 'Dev Carbon', pfp_url: null };

const save = () => writeJson(file, { ...theirs, ...sessions });
const A = config.accountsApiUrl;

// Where people sign in: Silicon Accounts' website (endpoints.js). Asked once; while Accounts doesn't answer, again
// the next time.
let page = null;
export async function signInAt() {
  page ||= await accountsPage(config);
  if (page) config.accountsUrl = page;
  else if (A !== DEFAULTS.accounts.backend) throw new HttpError(503, 'accounts_unavailable', 'Silicon Accounts is not answering.', 'Try again in a moment.');
  return config.accountsUrl;
}

// The apps this Beetle's registration asks for (README "Signing in"). Silicon Accounts answers a
// sign-in with a token for each app the carbon allowed and says nothing about the others, so the
// ones it was asked for are written down with the sign-in: one that was asked for and has no token
// was refused; one that is not in that list was never asked about (access.js).
export const ASKED = (process.env.BEETLE_INTERFACE_APPS || 'dm,ring,briefcase,write,calc,present').split(',').map((s) => s.trim()).filter(Boolean);

export function host() {
  return readJson(hostFile, { owners: [] });
}

// An owner runs this host: besides a Home, they may have it install any store app (shared by every
// Home here). BEETLE_OPEN=1 makes everyone a member, never an owner.
export function isOwner(account) {
  if (config.dev) return true;
  if (config.owners.length) return config.owners.includes(account.id);
  return host().owners.includes(account.id);
}

// A member may have a Home here and make silicons. Anyone else who signs in is a guest: they see
// the silicons they were invited to and their chats with people.
export const isMember = (account) => config.open || isOwner(account);

// With no owners set, the first carbon to sign in claims this Beetle.
function claim(account) {
  if (config.owners.length) return;
  const h = host();
  if (!h.owners.length) writeJson(hostFile, { ...h, owners: [account.id], claimed_at: now() });
}

export function setOwners(list) {
  const clean = [...new Set(list.map((s) => String(s).trim()).filter((s) => /^c:[\w.-]+$/.test(s)))];
  if (!clean.length) throw new HttpError(400, 'invalid_input', 'A host needs at least one carbon.');
  writeJson(hostFile, { ...host(), owners: clean });
  return clean;
}

function cookieOf(req) {
  const m = /(?:^|;\s*)beetle_sid=([a-f0-9]{48})/.exec(req.headers.cookie || '');
  return m ? m[1] : null;
}

export function sessionOf(req) {
  // One sign-in for all of dev mode; `install` tells its apps and browsers apart where that matters (ringDevice).
  if (config.dev) return { sid: 'dev', account: DEV, mode: 'dev', tokens: {}, install: cookieOf(req) || 'dev' };
  const sid = cookieOf(req);
  const s = sid && sessions[sid];
  if (!s) return null;
  return { sid, ...s };
}

// A sign-in by its id, while it lasts: what Beetle does for the carbon with no request at hand
// (pushing to their phone with the sign-in that phone registered with).
export function sessionFor(sid, install) {
  if (config.dev) return sid ? { sid: 'dev', account: DEV, mode: 'dev', tokens: {}, install: install || 'dev' } : null;
  const s = typeof sid === 'string' && sessions[sid];
  return s ? { sid, ...s } : null;
}

export function requireMember(session) {
  if (!isMember(session.account)) throw new HttpError(403, 'not_member', 'Making silicons here is by invitation for now.', 'You can still talk to silicons you were invited to.');
  return session;
}

export function requireCarbon(req) {
  const s = sessionOf(req);
  if (!s) throw new HttpError(401, 'unauthenticated', 'Sign in first.');
  return s;
}

function create(account, mode, tokens, more = {}) {
  claim(account);
  const sid = id(24);
  sessions[sid] = { account, mode, tokens, accounts: A, created_at: now(), ...more };
  save();
  return sid;
}

// `again`: the browser's present sign-in, when the carbon signs in once more (an app was added since).
// The same carbon keeps it, with the new tokens, so whatever holds on to it (their phone, an open
// tab) goes on; the old tokens are given back.
function open(res, account, mode, tokens, secure, again = null) {
  const old = again && sessions[again];
  const same = old && old.mode === mode && old.account?.uuid && old.account.uuid === account.uuid;
  if (same) {
    giveBack(old);
    sessions[again] = { ...old, account, tokens };
    save();
  } else if (old) sayGoodbye(again, old);                       // someone else signs in here: this is no device of the first one's now
  const sid = same ? again : create(account, mode, tokens);
  res.setHeader('Set-Cookie', `beetle_sid=${sid}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${60 * 60 * 24 * 60}${secure ? '; Secure' : ''}`);
  return sessions[sid];
}

// Tells Silicon Accounts that a sign-in's tokens are done with.
function giveBack(s) {
  if (s.mode === 'device' && s.tokens.refresh_token) {
    api(`${A}/v1/oauth/revoke`, { method: 'POST', form: { token: s.tokens.refresh_token, client_id: 'silicon-accounts' } });
  } else if (s.mode === 'interface' && s.tokens.refresh_token) {
    api(`${A}/v1/interface-auth/revoke`, { method: 'POST', json: { interface_id: config.interfaceId, client_secret: config.interfaceSecret || undefined, refresh_token: s.tokens.refresh_token } });
  }
}

// What this sign-in's install is called in Silicon Ring's list of devices (ring.js). Random, and never made from
// the sign-in's id, which signs the carbon in. Kept with the sign-in; `make: false` only looks.
const devRing = new Map();
export const installOf = (session) => session.install || session.sid;       // inside Beetle only: it is the sign-in's id
export function ringDevice(session, make = true) {
  const at = session.mode === 'dev' ? devRing.get(installOf(session)) || {} : sessions[session.sid] || session;
  if (!at.ring_device && make) {
    at.ring_device = `beetle-${crypto.randomUUID()}`;
    if (session.mode === 'dev') devRing.set(installOf(session), at); else if (sessions[session.sid]) save();
  }
  return at.ring_device || null;
}
export function dropRingDevice(session) {
  const had = ringDevice(session, false);
  if (session.mode === 'dev') devRing.delete(installOf(session));
  else if (sessions[session.sid]?.ring_device) { delete sessions[session.sid].ring_device; save(); }
  return had;
}
// The token for an app as it is in hand, never asked for anew: null when there is none, or it ran out.
export function tokenInHand(session, app) {
  if (session.mode === 'dev') return config.devAppTokens[app] || null;
  const s = sessions[session.sid] || session;
  return s.mode === 'interface' && Date.now() - (s.tokens?.refreshed_at || 0) < 29 * 60000 ? s.tokens.apps?.[app]?.access_token || null : null;
}

// fn(session) as a sign-in ends, before its tokens are given back: who keeps something for it lets go (ringing.js).
const leaving = [];
export const onEnd = (fn) => { leaving.push(fn); };
const sayGoodbye = (sid, s) => Promise.race([
  Promise.allSettled(leaving.map(async (fn) => fn({ sid, ...s }))),
  new Promise((r) => { setTimeout(r, 6000).unref(); }),
]);

export function logout(req, res) {
  const sid = cookieOf(req);
  const s = sid && sessions[sid];
  if (s) {
    sayGoodbye(sid, s).then(() => giveBack(s));                     // the page is not kept waiting for it
    if (s.manage?.refresh_token) api(`${A}/v1/oauth/revoke`, { method: 'POST', form: { token: s.manage.refresh_token, client_id: 'silicon-accounts' } });
    delete sessions[sid];
    save();
  }
  res.setHeader('Set-Cookie', 'beetle_sid=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0');
}

function accountFrom(me) {
  const a = me.account || me;
  return { uuid: a.uuid, id: a.id, kind: a.kind || (String(a.id).startsWith('si:') ? 'silicon' : 'carbon'), display_name: a.display_name || a.name || a.id, pfp_url: a.pfp_url || a.photo_url || null, timezone: a.timezone || null };
}

// ---------- account management for an Interface sign-in ----------
// For a carbon who did not allow "Create and manage your Silicons" when they signed in through
// the Interface: they approve one device code from inside Beetle; that first-party token is kept
// with their session and used only for the custodian routes.

export async function manageStart(session) {
  if (session.mode !== 'interface') throw new HttpError(400, 'not_needed', 'This sign-in can already manage silicons.');
  const r = await api(`${A}/v1/device/authorize`, { method: 'POST', form: { client_id: 'silicon-accounts', client_label: 'Beetle interface' } });
  if (!r.ok) throw new HttpError(502, r.error.code, `Couldn’t request approval from Silicon Accounts. ${r.error.message}`);
  const handle = id(12);
  pending.set(handle, { kind: 'manage', sid: session.sid, device_code: r.data.device_code, expires: Date.now() + (r.data.expires_in || 600) * 1000 });
  return { handle, user_code: r.data.user_code, verification_uri: r.data.verification_uri, verification_uri_complete: r.data.verification_uri_complete, interval: r.data.interval || 5, expires_in: r.data.expires_in || 600 };
}

export async function managePoll(session, handle) {
  const p = pending.get(handle);
  const expired = p?.expires < Date.now();
  if (expired) pending.delete(handle);
  if (expired || p?.kind !== 'manage' || p.sid !== session.sid) {
    throw new HttpError(410, 'expired', 'That approval expired.', 'Start again.');
  }
  const r = await api(`${A}/v1/oauth/token`, { method: 'POST', form: { grant_type: 'urn:ietf:params:oauth:grant-type:device_code', device_code: p.device_code, client_id: 'silicon-accounts' } });
  if (!r.ok) {
    if (r.error.code === 'authorization_pending' || r.error.code === 'slow_down') return { status: 'pending' };
    pending.delete(handle);
    throw new HttpError(r.error.code === 'access_denied' ? 403 : 400, r.error.code, r.error.code === 'access_denied' ? 'Permission was denied.' : `Approval didn’t finish. ${r.error.message}`);
  }
  pending.delete(handle);
  const tokens = { access_token: r.data.access_token, refresh_token: r.data.refresh_token, expires_at: Date.now() + (r.data.expires_in || 1800) * 1000 };
  const me = await api(`${A}/v1/me`, { headers: { Authorization: `Bearer ${tokens.access_token}` } });
  if (!me.ok) throw new HttpError(502, me.error.code, `Couldn’t verify the account. ${me.error.message}`);
  const account = accountFrom(me.data);
  const s = sessions[session.sid];
  if (!s) throw new HttpError(401, 'unauthenticated', 'Sign in again.');
  if (account.uuid !== s.account.uuid) {
    api(`${A}/v1/oauth/revoke`, { method: 'POST', form: { token: tokens.refresh_token, client_id: 'silicon-accounts' } });
    throw new HttpError(403, 'other_account', `That code was approved as ${account.id}, but you are signed in to Beetle as ${s.account.id}.`, 'Approve it with the same account.');
  }
  s.manage = tokens;
  save();
  return { status: 'done' };
}

export const canManage = (session) => session.mode !== 'interface' || !!sessions[session.sid]?.manage;

// Whether a sign-in is still there: not signed out, and not ended by Silicon Accounts.
export const signedIn = (session) => session.mode === 'dev' || !!sessions[session.sid];
// The ids of the carbons signed in here now (carbons.js: who uses this Beetle).
export const carbonsSignedIn = () => [...new Set([...(config.dev ? [DEV.id] : []), ...Object.values(sessions).map((s) => s?.account?.id).filter((x) => typeof x === 'string' && x)])];

// Every sign-in here now, newest last: who is in a group is asked with one of its people's (interface-whose.js).
export const signIns = () => (config.dev ? [sessionFor('dev')] : Object.entries(sessions).filter(([, s]) => s?.account?.id).map(([sid, s]) => ({ sid, ...s })));

// Whether a sign-in holds a token for an app ('ring', 'dm'…): an Interface sign-in where the carbon
// allowed it, as of its last refresh. Dev mode has what a developer lent it.
export const hasApp = (session, app) => (session.mode === 'dev' ? !!config.devAppTokens[app] : !!sessions[session.sid]?.tokens?.apps?.[app]?.access_token);

async function manageToken(sid) {
  const s = sessions[sid];
  if (!s?.manage) return null;
  if (s.manage.expires_at - Date.now() > 60000) return s.manage.access_token;
  const key = `manage:${sid}`;
  if (!refreshing.has(key)) {
    refreshing.set(key, (async () => {
      const r = await api(`${A}/v1/oauth/token`, { method: 'POST', form: { grant_type: 'refresh_token', refresh_token: s.manage.refresh_token, client_id: 'silicon-accounts' } });
      if (r.ok) s.manage = { access_token: r.data.access_token, refresh_token: r.data.refresh_token || s.manage.refresh_token, expires_at: Date.now() + (r.data.expires_in || 1800) * 1000 };
      else if (r.status >= 400 && r.status < 500 && ![408, 409, 425, 429].includes(r.status)) delete s.manage;   // the approval is gone; Beetle asks again (a busy or slow Accounts is not that)
      else throw new HttpError(503, 'accounts_unavailable', `Silicon Accounts is not answering: ${r.error.message}`);
      save();
    })().finally(() => refreshing.delete(key)));
  }
  await refreshing.get(key);
  return sessions[sid]?.manage?.access_token || null;
}

// ---------- registered Interface (PKCE) ----------

// `app`: the sign-in is the Android app's ({ scheme, challenge }), handed back to it at the end.
// `back`: where in Beetle the carbon was, for signing in again from there.
export async function interfaceStart(app = null, back = '') {
  if (!config.interfaceId) throw new HttpError(400, 'not_configured', 'No Silicon Interface is registered for this host.');
  const state = id(16);
  const verifier = crypto.randomBytes(32).toString('base64url');
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  const redirect_uri = `${config.backendUrl}/auth/callback`;             // registered with Silicon Accounts
  const at = await signInAt();
  for (const [k, p] of pending) if (p.expires < Date.now()) pending.delete(k);
  pending.set(state, { kind: 'interface', verifier, redirect_uri, expires: Date.now() + 600000, app, asked: ASKED, back: samePath(back) });
  const q = new URLSearchParams({ interface_id: config.interfaceId, redirect_uri, state, code_challenge: challenge, code_challenge_method: 'S256' });
  return `${at}/interface-authorize?${q}`;
}

// A path of Beetle's own to come back to, or ''.
const samePath = (p) => { const s = String(p || ''); return /^\/(?![/\\])[^\u0000-\u001f\\]{0,2000}$/.test(s) && !/^\/(api|auth)(\/|$)/.test(s) ? s : ''; };

export async function interfaceCallback(query, res, secure, req = null) {
  const p = pending.get(query.state);
  pending.delete(query.state);
  if (!p || p.kind !== 'interface' || p.expires < Date.now()) throw new HttpError(400, 'bad_state', 'That sign-in expired or was already used.');
  if (query.error) throw new HttpError(403, query.error, 'The sign-in was not approved.');
  const r = await api(`${A}/v1/interface-auth/token`, {
    method: 'POST',
    headers: { 'Idempotency-Key': id(12) },
    json: { grant_type: 'authorization_code', interface_id: config.interfaceId, client_secret: config.interfaceSecret || undefined, redirect_uri: p.redirect_uri, code: query.code, code_verifier: p.verifier },
  });
  if (!r.ok) throw new HttpError(502, r.error.code, `Silicon Accounts refused the sign-in: ${r.error.message}`);
  const account = accountFrom(r.data.account || {});
  const apps = {};
  for (const [app, v] of Object.entries(r.data.apps || {})) apps[app] = { access_token: v.access_token, expires_at: v.expires_at || Date.now() + 1500000 };
  const tokens = { refresh_token: r.data.refresh_token, apps, asked: p.asked, refreshed_at: Date.now() };
  if (p.app) return { account, back: handOff(p.app, account, 'interface', tokens) };
  open(res, account, 'interface', tokens, secure, req && cookieOf(req));
  return { account, back: p.back || null };
}

// ---------- the Android app ----------
// The app signs in with the same Interface sign-in, in a browser tab. At the end Beetle keeps the
// new sign-in aside under a one-time code and sends the browser back to the app: its package name
// is the link's scheme. The app trades the code, with the secret its challenge was made from, for
// the sign-in's id, which it sends as the cookie. A code is good once, for two minutes, and only
// with that secret (PKCE: RFC 7636, as RFC 8252 has native apps do it).

export const APPS = ['com.teamofsilicons.beetle', 'com.teamofsilicons.beetle.debug'];
const handoffs = new Map();               // code -> { account, mode, tokens, challenge, expires }

// The app's scheme, when the sign-in `state` names is one of the app's.
export const appFlow = (state) => pending.get(String(state || ''))?.app?.scheme || null;

export const appError = (scheme, e) => `${scheme}://signed-in?error=${encodeURIComponent(e?.code || 'failed')}&message=${encodeURIComponent(e?.message || 'The sign-in did not finish.')}`;

function handOff(app, account, mode, tokens) {
  for (const [k, h] of handoffs) if (h.expires < Date.now()) handoffs.delete(k);
  const code = id(24);
  handoffs.set(code, { account, mode, tokens, challenge: app.challenge, expires: Date.now() + 120000 });
  return `${app.scheme}://signed-in?code=${code}`;
}

// Where the browser goes to sign the app in: Silicon Accounts (or, in dev mode, straight back).
export async function appStart(query) {
  const scheme = String(query.app || '');
  const challenge = String(query.challenge || '');
  if (!APPS.includes(scheme)) throw new HttpError(400, 'unknown_app', 'That app can’t sign in to Beetle.');
  if (!/^[\w-]{43}$/.test(challenge)) throw new HttpError(400, 'invalid_input', 'The sign-in needs the app’s challenge.', 'Start again from the app.');
  if (config.dev) return handOff({ scheme, challenge }, DEV, 'dev', {});
  return interfaceStart({ scheme, challenge });
}

export function appRedeem(body) {
  const code = String(body.code || '');
  const h = handoffs.get(code);
  handoffs.delete(code);
  if (!h || h.expires < Date.now()) throw new HttpError(410, 'expired', 'That sign-in expired or was already used.', 'Sign in again.');
  const made = crypto.createHash('sha256').update(String(body.verifier || '')).digest('base64url');
  if (!safeEqual(made, h.challenge)) throw new HttpError(403, 'wrong_app', 'That sign-in was started somewhere else.', 'Sign in again from the app.');
  // Dev mode has no sign-ins to keep: every request is the dev carbon's.
  if (h.mode === 'dev') return { sid: id(24), account: h.account };
  return { sid: create(h.account, h.mode, h.tokens, { client: 'android' }), account: h.account };
}

// ---------- tokens for calls made on the carbon's behalf ----------

const refreshing = new Map();

async function refresh(sid) {
  const s = sessions[sid];
  if (!s) throw new HttpError(401, 'unauthenticated', 'Sign in again.');
  if (refreshing.has(sid)) return refreshing.get(sid);
  const work = (async () => {
    let r;
    if (s.mode === 'device') {
      r = await api(`${A}/v1/oauth/token`, { method: 'POST', form: { grant_type: 'refresh_token', refresh_token: s.tokens.refresh_token, client_id: 'silicon-accounts' } });
      if (r.ok) s.tokens = { access_token: r.data.access_token, refresh_token: r.data.refresh_token || s.tokens.refresh_token, expires_at: Date.now() + (r.data.expires_in || 1800) * 1000 };
    } else {
      r = await api(`${A}/v1/interface-auth/token`, { method: 'POST', headers: { 'Idempotency-Key': id(12) }, json: { grant_type: 'refresh_token', interface_id: config.interfaceId, client_secret: config.interfaceSecret || undefined, refresh_token: s.tokens.refresh_token } });
      if (r.ok) {
        const apps = {};
        for (const [app, v] of Object.entries(r.data.apps || {})) apps[app] = { access_token: v.access_token };
        s.tokens = { refresh_token: r.data.refresh_token, apps, ...(s.tokens.asked ? { asked: s.tokens.asked } : {}), refreshed_at: Date.now() };
      }
    }
    if (!r.ok) {
      if (r.status >= 400 && r.status < 500 && ![408, 409, 425, 429].includes(r.status)) {   // the sign-in itself is gone; a busy or slow Accounts is not that
        if (sessions[sid] !== s) return;                                                      // they signed in again meanwhile: that one stands
        delete sessions[sid];
        save();
        sayGoodbye(sid, s);
        throw new HttpError(401, 'session_expired', 'Your Silicon Accounts sign-in ended.', 'Sign in again.');
      }
      throw new HttpError(503, 'accounts_unavailable', `Silicon Accounts is not answering: ${r.error.message}`);
    }
    save();
  })().finally(() => refreshing.delete(sid));
  refreshing.set(sid, work);
  return work;
}

// The token for one audience: 'silicon-accounts' (first-party) or an app id such as 'dm'.
export async function tokenFor(session, audience = 'silicon-accounts', { fresh = false } = {}) {
  if (session.mode === 'dev') return config.devAppTokens[audience] || null;   // dev mode has no sign-in; a developer may lend it app tokens
  let s = sessions[session.sid];
  if (!s) throw new HttpError(401, 'unauthenticated', 'Sign in again.');
  if (s.mode === 'device') {
    if (audience !== 'silicon-accounts') return null;      // device sign-ins carry no per-app tokens
    if (!s.tokens.expires_at || s.tokens.expires_at - Date.now() < 60000) await refresh(session.sid);
    if (!sessions[session.sid]) throw new HttpError(401, 'unauthenticated', 'Sign in again.');
    return sessions[session.sid].tokens.access_token;
  }
  if (audience === 'silicon-accounts' && s.manage) {
    const token = await manageToken(session.sid);
    if (token) return token;
  }
  const age = Date.now() - (s.tokens.refreshed_at || 0);
  // A token lasts half an hour: while Accounts does not answer, the one in hand goes on being used.
  if (fresh || age > 20 * 60000) await refresh(session.sid).catch((e) => { if (fresh || e.status !== 503 || age > 28 * 60000) throw e; });
  s = sessions[session.sid];
  if (!s) throw new HttpError(401, 'unauthenticated', 'Sign in again.');
  const app = audience === 'silicon-accounts' ? 'silicon-account-management' : audience;
  return s.tokens.apps?.[app]?.access_token || null;
}
