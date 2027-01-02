// Who is using the interface. A carbon signs in with Silicon Accounts; Beetle keeps the sign-in
// on the server and gives the browser only a session cookie.
//
// New sign-ins use the registered Silicon Interface (PKCE). Old device sessions can still
// refresh and sign out. Device codes now only grant account management to an existing session.
import crypto from 'node:crypto';
import path from 'node:path';
import * as attention from './attention.js';
import { config } from './config.js';
import { HttpError, api, id, now, readJson, safeEqual, writeJson } from './util.js';

const file = path.join(config.dataDir, 'sessions.json');
const hostFile = path.join(config.dataDir, 'host.json');
let sessions = readJson(file, {});
const pending = new Map();          // sign-ins and account management approvals in progress
const DEV = { uuid: '00000000-0000-4000-8000-000000000000', id: 'c:dev', kind: 'carbon', display_name: 'Dev Carbon', pfp_url: null };

const save = () => writeJson(file, sessions);
const A = config.accountsApiUrl;

// The apps this Beetle's registration asks for (README "Signing in"). Silicon Accounts answers a
// sign-in with a token for each app the carbon allowed and says nothing about the others, so the
// ones it was asked for are written down with the sign-in: one that was asked for and has no token
// was refused; one that is not in that list was never asked about (access.js).
export const ASKED = (process.env.BEETLE_INTERFACE_APPS || 'dm,ring,briefcase,write,calc,present,silicon-organizations').split(',').map((s) => s.trim()).filter(Boolean);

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

function cookieOf(req) {
  const m = /(?:^|;\s*)beetle_sid=([a-f0-9]{48})/.exec(req.headers.cookie || '');
  return m ? m[1] : null;
}

// ---------- several accounts on one device ----------
// Each is a sign-in of its own. A browser holds the one used last in `beetle_sid`, as it always did, and the others in
// `beetle_also`, joined with dots. An app holds them itself, and sends the same two where a request is about the device.

export const MOST = 10;                    // accounts on one device
const SID = /^[a-f0-9]{48}$/;
const alsoOf = (req) => (/(?:^|;\s*)beetle_also=([a-f0-9.]{0,500})/.exec(req.headers.cookie || '')?.[1] || '').split('.').filter((x) => SID.test(x));
const sidsOf = (req) => [...new Set([cookieOf(req), ...alsoOf(req)].filter(Boolean))].slice(0, MOST);
// Every account signed in on this device, the one used last first. One account is there once.
export function beside(req) {
  if (config.dev) return [sessionOf(req)];
  const seen = new Set();
  return sidsOf(req).filter((sid) => sessions[sid]).map((sid) => ({ sid, ...sessions[sid] })).filter((s) => !seen.has(s.account.uuid) && seen.add(s.account.uuid));
}
// The account a request names: a header, `?as=` where no header can be given, or the address of the page a picture is on.
function wantedIn(req) {
  const named = req.headers['beetle-account'];
  if (named) return { id: String(named).trim().toLowerCase() };
  const q = String(req.url || '').split('?')[1];
  const as = q && /(?:^|&)as=/.test(q) ? new URLSearchParams(q).get('as') : null;
  if (as) return { id: as.trim().toLowerCase() };
  if (!['GET', 'HEAD', undefined].includes(req.method)) return null;
  const from = req.headers.referer || '';
  const page = /^https?:\/\/[^/]+\/@([\w.-]{1,78})(?:[/?#]|$)/.exec(from);
  if (page) return { id: `c:${page[1].toLowerCase()}`, page: true };
  // A page that shows a file (/open/) has no account in its path: it is opened as /open/?as=c:alex.acme.
  const shown = /^https?:\/\/[^/]+\/open\/[^?#]*\?([^#]*)/.exec(from);
  const whose = shown && new URLSearchParams(shown[1]).get('as');
  return whose ? { id: whose.trim().toLowerCase(), page: true } : null;
}
const cookie = (name, value, secure) => `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${value ? 60 * 60 * 24 * 60 : 0}${secure ? '; Secure' : ''}`;
// What this browser holds from now on: `first` is the one used last.
function keepHere(req, res, first, others, secure) {
  const live = (sid) => (sessions[sid] ? 0 : 1);
  const rest = [...new Set(others)].filter((sid) => sid !== first && (sessions[sid] || endedFor(sid))).sort((a, b) => live(a) - live(b)).slice(0, MOST - 1);
  const one = cookie('beetle_sid', first || '', secure);
  res.setHeader('Set-Cookie', rest.length || (req && alsoOf(req).length) ? [one, cookie('beetle_also', rest.join('.'), secure)] : one);
}
// Makes one of them the account that "/" opens.
export function use(req, res, accountId, secure) {
  const all = beside(req);
  const s = all.find((x) => x.account.id === accountId);
  if (!s) throw notHere(accountId);
  if (!config.dev) keepHere(req, res, s.sid, sidsOf(req), secure);
  return { ok: true };
}
const notHere = (account) => new HttpError(401, 'account_not_here', `${account} isn’t signed in on this device.`, 'Sign in with it again.', { account });

// The sign-in a request is for. It is the account it names or none: never another one's, so nothing goes out from the wrong
// account. One that names none is for the account used last.
export function sessionOf(req) {
  // One sign-in for all of dev mode; `install` tells its apps and browsers apart where that matters (ringDevice).
  if (config.dev) return { sid: 'dev', account: DEV, mode: 'dev', tokens: {}, install: cookieOf(req) || 'dev' };
  const wanted = wantedIn(req);
  if (wanted) return beside(req).find((s) => s.account.id === wanted.id) || null;
  const sid = cookieOf(req);
  const s = sid && sessions[sid];
  // The one used last ended somewhere else: a page opens the one before it. Nothing is changed or sent by it unasked.
  if (!s) return ['GET', 'HEAD'].includes(req.method) ? beside(req)[0] || null : null;
  return { sid, ...s };
}
// Whether a request says which account it is for, other than by the page a picture is on.
export const namesAccount = (req) => { const w = config.dev ? null : wantedIn(req); return !!w && !w.page; };
// Why there is none, for who asked.
export function whyNone(req) {
  const wanted = config.dev ? null : wantedIn(req);
  return wanted ? notHere(wanted.id) : new HttpError(401, 'unauthenticated', 'Sign in first.');
}

// Beside the stand-ins (dev-orgs.js): this browser is signed in with these, the first used last. Each keeps the sign-in it has.
export function signInHere(req, res, got, secure) {
  if (!config.standin) throw new HttpError(404, 'not_found', 'No such endpoint.');
  const sids = got.map(({ account, tokens }) => {
    const had = Object.keys(sessions).find((sid) => sessions[sid].account?.uuid === account.uuid);
    if (had) { Object.assign(sessions[had], { account: accountFrom(account), tokens: { ...tokens, refreshed_at: Date.now() } }); return had; }
    return create(accountFrom(account), 'interface', { ...tokens, refreshed_at: Date.now() }, { device: deviceOf(req.headers['user-agent']), seen_at: now() });
  });
  save();
  keepHere(req, res, sids[0], sids, secure);
  return sids.map((sid) => ({ id: sessions[sid].account.id, sid }));
}

// Beside them too: a sign-in their organization blocked is tried at once, not in half a minute.
export function askAgain(session) { const s = config.standin && sessions[session.sid]; if (s?.blocked) s.blocked.at = 0; }

// What a sign-in is used on: { kind: 'mac' | 'iphone' | 'ipad' | 'android' | 'windows' | 'web', app, agent }.
const KIND = { macos: 'mac', windows: 'windows', android: 'android', web: 'web' };
export function deviceOf(agent = '') {
  const ua = String(agent).slice(0, 200);
  const kind = attention.kindOf(ua);
  return { kind: kind === 'ios' ? (/iPad/.test(ua) ? 'ipad' : 'iphone') : KIND[kind], app: /^Beetle\w+\/([\w.-]{1,20})/.exec(ua)?.[1] || null, agent: ua };
}
// A sign-in was used just now. Written down every ten minutes at most.
const SEEN_EVERY = 10 * 60000;
export function touch(session, req) {
  const s = session && sessions[session.sid];
  if (!s) return;
  const agent = req.headers['user-agent'];
  const at = Date.parse(s.seen_at || '') || 0;
  if (Date.now() - at < SEEN_EVERY && (!agent || s.device?.agent === String(agent).slice(0, 200))) return;
  s.seen_at = now();
  if (agent) s.device = deviceOf(agent);
  save();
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
  if (!s) throw whyNone(req);
  return s;
}

function create(account, mode, tokens, more = {}) {
  claim(account);
  const sid = id(24);
  sessions[sid] = { account, mode, tokens, created_at: now(), ...more };
  save();
  return sid;
}

// `again`: the browser's present sign-in, when the carbon signs in once more (an app was added since).
// The same carbon keeps it, with the new tokens, so whatever holds on to it (their phone, an open
// tab) goes on; the old tokens are given back. `add`: it joins the others on this device. Without, someone else who
// signs in takes the place of the account used last, as ever.
function open(res, account, mode, tokens, secure, req = null, add = false) {
  const here = req ? sidsOf(req) : [];
  const again = req && cookieOf(req);
  const mine = renew(here, account, mode, tokens);
  const old = !mine && !add && again ? sessions[again] : null;
  if (old) sayGoodbye(again, old);                              // someone else signs in here: this is no device of the first one's now
  const sid = mine || create(account, mode, tokens, req ? { device: deviceOf(req.headers['user-agent']), seen_at: now() } : {});
  const others = old ? here.filter((x) => x !== again) : here;
  keepHere(req, res, sid, others, secure);
  if (!mine && add) for (const fn of adding) fn([sid, ...others]);
  return sessions[sid];
}
// fn(sids): an account joined the others of a browser.
const adding = [];
export const onAdded = (fn) => { adding.push(fn); };
// The sign-in this account has here already, with the new tokens. Null when it has none.
function renew(sids, account, mode, tokens) {
  const sid = sids.find((x) => sessions[x]?.mode === mode && sessions[x].account?.uuid && sessions[x].account.uuid === account.uuid);
  if (!sid) return null;
  giveBack(sessions[sid]);
  const { blocked, ...old } = sessions[sid];
  sessions[sid] = { ...old, account, tokens };
  save();
  if (blocked) saidNo(sid, null);
  return sid;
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

// Signs out the account of the request, or with `all` every account of this device. Answers the one used before it.
// `why`: what their other apps and pages are told.
export function logout(req, res, { all = false, secure = false, why = 'signed_out' } = {}) {
  const here = beside(req);
  const one = sessionOf(req);
  for (const { sid } of all ? here : one ? [one] : []) {
    const s = sessions[sid];
    if (!s) continue;
    delete sessions[sid];
    sayGoodbye(sid, { ...s, why }).then(() => giveBack(s));                     // the page is not kept waiting for it
    if (s.manage?.refresh_token) api(`${A}/v1/oauth/revoke`, { method: 'POST', form: { token: s.manage.refresh_token, client_id: 'silicon-accounts' } });
  }
  save();
  // One that had ended already goes from the list.
  const named = wantedIn(req)?.id;
  for (const sid of sidsOf(req)) if (endedFor(sid) && (all || (!one && over[sid].account.id === named))) forgetEnded(sid);
  const next = all ? null : here.find((s) => sessions[s.sid]) || null;
  keepHere(req, res, next?.sid, sidsOf(req), secure);
  return { ok: true, next: next?.account.id || null };
}

// A sign-in that ended somewhere else than on its own device: whose it was, and why. Kept a month under its id, which is good for
// nothing any more, so that device can say it and offer to sign in again.
//   data/ended.json   { "<sid>": { account: { uuid, id, display_name, pfp_url }, why, at } }      why: signed_out | by_admin | removed | ended
const endedFile = path.join(config.dataDir, 'ended.json');
let over = null;
function remember(sid, s, why) {
  over ||= readJson(endedFile, {});
  const { uuid, id: who, display_name, pfp_url } = s.account || {};
  over[sid] = { account: { uuid, id: who, display_name, pfp_url }, why, at: now() };
  const since = Date.now() - 30 * 86400000;
  over = Object.fromEntries(Object.entries(over).filter(([, e]) => Date.parse(e.at) > since).slice(-5000));
  writeJson(endedFile, over);
}
function endedFor(sid) { over ||= readJson(endedFile, {}); return (!sessions[sid] && over[sid]?.account?.id && over[sid]) || null; }
function forgetEnded(sid) { delete over[sid]; writeJson(endedFile, over); }
// Whoever goes from Beetle (org-forget.js). Answers the names they had.
export function forgetEndedOf({ uuid, id: who }) {
  over ||= readJson(endedFile, {});
  const theirs = Object.entries(over).filter(([, e]) => e.account?.uuid === uuid || (!e.account?.uuid && e.account?.id === who));
  for (const [sid] of theirs) delete over[sid];
  if (theirs.length) writeJson(endedFile, over);
  return theirs.map(([, e]) => e.account.display_name);
}
export const endedHere = (req) => (config.dev ? [] : sidsOf(req).map(endedFor).filter(Boolean));
// The organization of a sign-in doesn't allow an app Beetle needs, as of its last renewal: { org, app, at }.
export const blockedOf = (session) => sessions[session?.sid]?.blocked || null;
// fn({ sid, account, app }): an organization stopped allowing that app, or allows it again (`app` null). The sign-in isn't over.
const blocking = [];
export const onBlocked = (fn) => { blocking.push(fn); };
const saidNo = (sid, app) => { for (const fn of blocking) { try { fn({ sid, account: sessions[sid]?.account, app }); } catch (e) { console.error('[beetle] a blocked app:', e); } } };
// Nothing works for such a sign-in until the organization allows the app. Silicon Accounts is asked again at most every `after`.
export async function unblock(session, after = 30000) { if (Date.now() - (blockedOf(session)?.at ?? Infinity) >= after) await refresh(session.sid, after); }
export function needsApps(session) { const no = blockedOf(session); if (no) throw blocked(no); }

// Ends a sign-in from here, whoever asks for it: its person is no longer in the organization, or an admin signed them out.
// `why` is what its devices are told (onEnd).
export async function end(sid, why = 'signed_out') {
  const s = sessions[sid];
  if (!s) return false;
  delete sessions[sid];
  save();
  remember(sid, s, why);
  await sayGoodbye(sid, { ...s, why });
  giveBack(s);
  return true;
}
// Someone's id changed (an organization gave them another handle): their sign-ins say the new one.
export function renamed(uuid, accountId) {
  let had = false;
  for (const s of Object.values(sessions)) if (s?.account?.uuid === uuid && s.account.id !== accountId) { s.account = { ...s.account, id: accountId }; had = true; }
  if (had) save();
  return had;
}

function accountFrom(me) {
  const a = me.account || me;
  return { uuid: a.uuid, id: a.id, kind: a.kind || (String(a.id).startsWith('si:') ? 'silicon' : 'carbon'), display_name: a.display_name || a.name || a.id, pfp_url: a.pfp_url || a.photo_url || null, timezone: a.timezone || null };
}

// What Silicon Accounts says of somebody with each sign-in and each fresh token, for who has to know more of it than is kept
// here (trust.js: whether they are of age). fn(account, said): `said` is its answer as it came, and is written down nowhere.
const hearing = [];
export const onSaid = (fn) => { hearing.push(fn); };
async function heard(account, said) { if (said) for (const fn of hearing) await Promise.resolve(fn(account, said)).catch((e) => console.error(`[beetle] What Silicon Accounts said of an account was not understood: ${e.message}`)); }
// Something of an account is different there: the next thing done with its sign-ins asks for it.
export function askSoon(uuid) { for (const s of Object.values(sessions)) if (s?.account?.uuid === uuid && s.tokens?.refreshed_at) s.tokens.refreshed_at = 0; }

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
// Whether the sign-in with this id stands, for what was written down with it (phone.js). Also yes while the list of sign-ins says
// nothing at all: it couldn't be read, or there never was one. A blocked one stands.
let listed = false;
export const stands = (sid) => { listed ||= Object.keys(sessions).length > 0; return config.dev || !listed || (typeof sid === 'string' && Object.hasOwn(sessions, sid)); };
stands();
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
      const r = withTokens(await api(`${A}/v1/oauth/token`, { method: 'POST', form: { grant_type: 'refresh_token', refresh_token: s.manage.refresh_token, client_id: 'silicon-accounts' } }), 'access_token');
      if (r.ok) s.manage = { access_token: r.data.access_token, refresh_token: r.data.refresh_token || s.manage.refresh_token, expires_at: Date.now() + (r.data.expires_in || 1800) * 1000 };
      else if (isOver(r)) delete s.manage;                     // the approval is gone; Beetle asks again
      else throw new HttpError(503, 'accounts_unavailable', `Silicon Accounts is not answering: ${r.error.message}`);
      save();
    })().finally(() => refreshing.delete(key)));
  }
  await refreshing.get(key);
  return sessions[sid]?.manage?.access_token || null;
}

// ---------- registered Interface (PKCE) ----------

// `app`: the sign-in is the Android app's ({ scheme, challenge }), handed back to it at the end.
// `back`: where in Beetle the carbon was, for signing in again from there. `add`: it joins the accounts of this device, so
// Silicon Accounts is opened at its own page for choosing one; `want` is the one meant, which it can't be told.
export function interfaceStart(origin, app = null, back = '', { add = false, want = '', from = '', req = null } = {}) {
  if (!config.interfaceId) throw new HttpError(400, 'not_configured', 'No Silicon Interface is registered for this host.');
  const state = id(16);
  const verifier = crypto.randomBytes(32).toString('base64url');
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  const redirect_uri = `${config.publicUrl || origin}/auth/callback`;
  for (const [k, p] of pending) if (p.expires < Date.now()) pending.delete(k);
  pending.set(state, { kind: 'interface', verifier, redirect_uri, expires: Date.now() + 600000, app, asked: ASKED, back: samePath(back), add, want: /^c:[\w.-]{1,78}$/.test(want) ? want : '', from: from || back });
  goes('started', pending.get(state), { req });
  const q = new URLSearchParams({ interface_id: config.interfaceId, redirect_uri, state, code_challenge: challenge, code_challenge_method: 'S256' });
  if (add) {
    const request = JSON.stringify({ interface_id: config.interfaceId, redirect_uri, state, code_challenge: challenge });
    return `${config.accountsUrl}/sign-in?${new URLSearchParams({ return_to: `/interface-authorize?${q}`, interface_id: config.interfaceId, interface_request: request, prompt: 'select_account' })}`;
  }
  return `${config.accountsUrl}/interface-authorize?${q}`;
}

// A path of Beetle's own to come back to, or ''.
const samePath = (p) => { const s = String(p || ''); return /^\/(?![/\\])[^\u0000-\u001f\\]{0,2000}$/.test(s) && !/^\/(api|auth)(\/|$)/.test(s) ? s : ''; };

// How a sign-in goes, for whoever counts it (measure-hooks.js): fn(step, sign-in, { account, fresh, req, res }). `step`: 'started',
// 'finished' (in the browser), 'redeemed' (an app has it), 'refused', 'expired' or 'failed'. `fresh`: no sign-in of theirs was here.
const going = [];
export const onSignIn = (fn) => { going.push(fn); };
const goes = (step, p, more) => { for (const fn of going) fn(step, p, more); };
export async function interfaceCallback(query, res, secure, req = null) {
  const p = pending.get(query.state);
  pending.delete(query.state);
  try { return await finish(p, query, res, secure, req); } catch (e) { goes(e?.code === 'bad_state' ? 'expired' : query.error ? 'refused' : 'failed', p, { req }); throw e; }
}
async function finish(p, query, res, secure, req) {
  if (!p || p.kind !== 'interface' || p.expires < Date.now()) throw new HttpError(400, 'bad_state', 'That sign-in expired or was already used.');
  if (query.error === 'organization_app_not_allowed') throw blocked(query);
  if (query.error) throw new HttpError(403, query.error, 'The sign-in was not approved.');
  const r = await api(`${A}/v1/interface-auth/token`, {
    method: 'POST',
    headers: { 'Idempotency-Key': id(12) },
    json: { grant_type: 'authorization_code', interface_id: config.interfaceId, client_secret: config.interfaceSecret || undefined, redirect_uri: p.redirect_uri, code: query.code, code_verifier: p.verifier },
  });
  if (!r.ok && r.error.code === 'organization_app_not_allowed') throw blocked(r.error.details);
  if (!r.ok) throw new HttpError(502, r.error.code, `Silicon Accounts refused the sign-in: ${r.error.message}`);
  const account = accountFrom(r.data.account || {});
  await heard(account, r.data.account);
  const apps = {};
  for (const [app, v] of Object.entries(r.data.apps || {})) apps[app] = { access_token: v.access_token, expires_at: v.expires_at || Date.now() + 1500000 };
  const tokens = { refresh_token: r.data.refresh_token, apps, asked: p.asked, refreshed_at: Date.now() };
  const fresh = !req || !beside(req).some((s) => s.account.uuid === account.uuid);
  if (p.app) { goes('finished', p, { req, res }); return { account, back: handOff(p.app, account, 'interface', tokens, p) }; }
  if (p.add && req && beside(req).length >= MOST && !beside(req).some((s) => s.account.uuid === account.uuid)) {
    giveBack({ mode: 'interface', tokens });
    throw new HttpError(409, 'too_many_accounts', 'Ten accounts fit on one device.', 'Sign out of one first.');
  }
  open(res, account, 'interface', tokens, secure, req, p.add);
  goes('finished', p, { account, fresh, req, res });
  if (!p.add) return { account, back: p.back || null };
  // Back in the account that was added: its own page address, and said when it is another than the one meant.
  const hash = p.want && p.want !== account.id ? `#/signed-in?want=${encodeURIComponent(p.want)}` : p.back.includes('#') ? p.back.slice(p.back.indexOf('#')) : '';
  return { account, back: `/@${account.id.replace(/^c:/, '')}/${hash}` };
}
// An organization doesn't allow an app Beetle needs: Accounts then gives no sign-in at all.
const APP_NAMES = { dm: 'Silicon DM', ring: 'Ring', briefcase: 'Briefcase', write: 'Silicon Write', calc: 'Silicon Calc', present: 'Silicon Present', 'silicon-organizations': 'Silicon Organizations' };
let orgName = (org) => org;
export const namesOrgs = (fn) => { orgName = fn; };          // what is known of an organization is in orgs.js
export function blocked(d) {
  const app = d?.app_id || d?.app || '';
  const org = d?.org || d?.org_id || '';
  const who = org ? orgName(org) : 'This organization';
  const text = app === 'beetle' ? `${who} hasn’t allowed Beetle yet.` : `${who} hasn’t allowed ${APP_NAMES[app] || 'an app'}${APP_NAMES[app] ? ', and Beetle needs it' : ' that Beetle needs'}.`;
  return new HttpError(403, 'organization_blocks_app', text, 'An owner or admin can turn it on.', { org, app });
}

// ---------- the Android app ----------
// The app signs in with the same Interface sign-in, in a browser tab. At the end Beetle keeps the
// new sign-in aside under a one-time code and sends the browser back to the app: its package name
// is the link's scheme. The app trades the code, with the secret its challenge was made from, for
// the sign-in's id, which it sends as the cookie. A code is good once, for two minutes, and only
// with that secret (PKCE: RFC 7636, as RFC 8252 has native apps do it).

export const APPS = ['com.teamofsilicons.beetle', 'com.teamofsilicons.beetle.debug'];
const handoffs = new Map();               // code -> { account, mode, tokens, challenge, expires, p: the sign-in it comes from }

// The app's scheme, when the sign-in `state` names is one of the app's.
export const appFlow = (state) => pending.get(String(state || ''))?.app?.scheme || null;

export const appError = (scheme, e) => `${scheme}://signed-in?error=${encodeURIComponent(e?.code || 'failed')}&message=${encodeURIComponent([e?.message, e?.hint].filter(Boolean).join(' ') || 'The sign-in did not finish.')}`;

function handOff(app, account, mode, tokens, p = null) {
  for (const [k, h] of handoffs) if (h.expires < Date.now()) handoffs.delete(k);
  const code = id(24);
  handoffs.set(code, { account, mode, tokens, challenge: app.challenge, expires: Date.now() + 120000, p });
  return `${app.scheme}://signed-in?code=${code}`;
}

// Where the browser goes to sign the app in: Silicon Accounts (or, in dev mode, straight back).
export function appStart(origin, query, req = null) {
  const scheme = String(query.app || '');
  const challenge = String(query.challenge || '');
  if (!APPS.includes(scheme)) throw new HttpError(400, 'unknown_app', 'That app can’t sign in to Beetle.');
  if (!/^[\w-]{43}$/.test(challenge)) throw new HttpError(400, 'invalid_input', 'The sign-in needs the app’s challenge.', 'Start again from the app.');
  if (config.dev) return handOff({ scheme, challenge }, DEV, 'dev', {});
  return interfaceStart(origin, { scheme, challenge }, '', { add: query.add === '1', want: String(query.want || ''), req });
}

// `req`: an app that has accounts already sends their sign-ins with it. One that is there already is renewed, not made twice.
export function appRedeem(body, req = null) {
  const code = String(body.code || '');
  const h = handoffs.get(code);
  handoffs.delete(code);
  if (!h || h.expires < Date.now()) throw new HttpError(410, 'expired', 'That sign-in expired or was already used.', 'Sign in again.');
  const made = crypto.createHash('sha256').update(String(body.verifier || '')).digest('base64url');
  if (!safeEqual(made, h.challenge)) throw new HttpError(403, 'wrong_app', 'That sign-in was started somewhere else.', 'Sign in again from the app.');
  // Dev mode has no sign-ins to keep: every request is the dev carbon's.
  if (h.mode === 'dev') return { sid: id(24), account: h.account };
  const device = req ? { device: deviceOf(req.headers['user-agent']), seen_at: now() } : {};
  const renewed = renew(req ? sidsOf(req) : [], h.account, h.mode, h.tokens);
  const sid = renewed || create(h.account, h.mode, h.tokens, { client: 'android', ...device });
  goes('redeemed', h.p, { account: h.account, fresh: !renewed, req });
  return { sid, account: h.account };
}

// ---------- tokens for calls made on the carbon's behalf ----------

const refreshing = new Map();

// Only Silicon Accounts saying so ends a sign-in: `invalid_grant`, its one word for "no longer valid". An Accounts that is
// away, busy or moved (no answer, 404, 502, 503, another page) leaves everyone signed in.
const isOver = (r) => r.status >= 400 && r.status < 500 && r.error.code === 'invalid_grant';
const withTokens = (r, key) => (r.ok && typeof r.data?.[key] !== 'string' ? { ok: false, status: 502, data: null, error: { code: 'bad_answer', message: 'It answered without a token.' } } : r);

async function refresh(sid, after = 30000) {
  const s = sessions[sid];
  if (!s) throw new HttpError(401, 'unauthenticated', 'Sign in again.');
  if (refreshing.has(sid)) return refreshing.get(sid);
  if (Date.now() - (s.blocked?.at || 0) < after) throw blocked(s.blocked);
  const work = (async () => {
    let r;
    if (s.mode === 'device') {
      r = withTokens(await api(`${A}/v1/oauth/token`, { method: 'POST', form: { grant_type: 'refresh_token', refresh_token: s.tokens.refresh_token, client_id: 'silicon-accounts' } }), 'access_token');
      if (r.ok) s.tokens = { access_token: r.data.access_token, refresh_token: r.data.refresh_token || s.tokens.refresh_token, expires_at: Date.now() + (r.data.expires_in || 1800) * 1000 };
    } else {
      r = withTokens(await api(`${A}/v1/interface-auth/token`, { method: 'POST', headers: { 'Idempotency-Key': id(12) }, json: { grant_type: 'refresh_token', interface_id: config.interfaceId, client_secret: config.interfaceSecret || undefined, refresh_token: s.tokens.refresh_token } }), 'refresh_token');
      if (r.ok) {
        const apps = {};
        for (const [app, v] of Object.entries(r.data.apps || {})) apps[app] = { access_token: v.access_token };
        s.tokens = { refresh_token: r.data.refresh_token, apps, ...(s.tokens.asked ? { asked: s.tokens.asked } : {}), refreshed_at: Date.now() };
        heard(s.account, r.data.account);
      }
    }
    if (r.ok) { if (s.blocked) { delete s.blocked; if (sessions[sid] === s) saidNo(sid, null); } }
    else {
      if (isOver(r)) {
        if (sessions[sid] !== s) return;                                                      // they signed in again meanwhile: that one stands
        delete sessions[sid];
        save();
        remember(sid, s, 'ended');
        sayGoodbye(sid, { ...s, why: 'ended' });
        throw new HttpError(401, 'session_expired', 'Your Silicon Accounts sign-in ended.', 'Sign in again.');
      }
      if (r.error.code === 'organization_app_not_allowed') {                 // it isn't over: it goes on once the organization allows the app
        const no = blocked(r.error.details);
        const before = !!s.blocked;
        s.blocked = { ...no.details, at: Date.now() };
        save();
        if (!before && sessions[sid] === s) saidNo(sid, s.blocked.app || 'an app');
        throw no;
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
