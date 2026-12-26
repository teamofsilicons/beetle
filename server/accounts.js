// Silicon Accounts, as the signed-in carbon: the identity half of creating a silicon.
import crypto from 'node:crypto';
import { config } from './config.js';
import { tokenFor, canManage } from './auth.js';
import { HttpError, api, bad, id } from './util.js';

const A = config.accountsApiUrl;

// The custodian routes. A first-party sign-in uses /v1/me/silicons. A registered Interface holds
// app tokens, which those routes refuse, so it uses the same shapes under /v1/interface-accounts.
// Those work when the carbon allowed "Create and manage your Silicons" as they signed in. When
// they did not, they approve a device code once from inside Beetle instead, and that first-party
// token is used here (auth.js, "account management").
const viaInterface = (session) => session.mode === 'interface' && !canManage(session);
function base(session) {
  return viaInterface(session) ? `${A}/v1/interface-accounts/me/silicons` : `${A}/v1/me/silicons`;
}
const needsApproval = () => new HttpError(403, 'needs_account_approval',
  'Beetle isn’t allowed to create or manage your silicons yet.',
  'Approve the code Beetle shows you, or sign in again and allow “Create and manage your Silicons”.');
// What the Interface routes answer when the carbon has not allowed this (or, on an older
// Accounts, when the routes are not there).
const NOT_ALLOWED = new Set(['insufficient_scope', 'interface_grant_required', 'route_not_found', 'not_found']);

async function call(session, url, init = {}) {
  const interfaceRoutes = viaInterface(session);
  const send = async (fresh) => {
    const token = await tokenFor(session, 'silicon-accounts', { fresh });
    // The kept approval this route was picked for was just dropped (Accounts refused its refresh):
    // the Interface's own token would be refused here too, so the carbon is asked to approve again now.
    if (!interfaceRoutes && !canManage(session)) throw needsApproval();
    if (!token) throw interfaceRoutes ? needsApproval() : new HttpError(403, 'no_accounts_access', 'This sign-in can’t manage silicons.', 'Sign in again.');
    return api(url, { ...init, headers: { Authorization: `Bearer ${token}`, ...(init.headers || {}) } });
  };
  let r = await send(false);
  if (!r.ok && r.status === 401 && interfaceRoutes) r = await send(true);      // an app token lives an hour at most
  if (!r.ok) {
    if (interfaceRoutes && NOT_ALLOWED.has(r.error.code)) throw needsApproval();
    throw new HttpError(r.status === 0 ? 503 : r.status, r.error.code || 'accounts_error', r.error.message || 'Silicon Accounts refused the request.', r.error.hint);
  }
  return r.data;
}

export async function idAvailable(session, sid) {
  if (!/^si:[a-z0-9][a-z0-9_-]{1,28}[a-z0-9]$/.test(sid)) {
    return { id: sid, available: false, reason: 'invalid', message: 'Use 3 to 30 lowercase letters, numbers, hyphens or underscores, starting and ending with a letter or number.', suggestions: [] };
  }
  if (session.mode === 'dev') return { id: sid, available: true, reason: null, message: 'Dev mode: nothing is checked with Silicon Accounts.', suggestions: [] };
  const r = await api(`${A}/v1/ids/available?id=${encodeURIComponent(sid)}`);
  if (!r.ok) return { id: sid, available: true, reason: null, message: 'Could not check with Silicon Accounts right now.', unchecked: true, suggestions: [] };
  return r.data;
}

export async function listSilicons(session) {
  if (session.mode === 'dev') return [];
  const data = await call(session, base(session));
  return (Array.isArray(data) ? data : data.items || data.silicons || []).map((x) => x.silicon || x);
}

// A silicon's picture when it has no photo: Iris draws the same pixel creature for the same seed,
// for anyone, with no sign-in. Accounts' own default is the one for the account's uuid, which is
// only made with the account, so Beetle picks the seed itself: the page shows that creature while
// the silicon is being made, and the account is given its address.
export const PFP_SEED = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
export const irisUrl = (seed) => `https://iris.teamofsilicons.com/pfp/silicon?id=${seed}`;

// Creates si:handle with the carbon as custodian. Answers the account and its STK, which
// Accounts shows only this once.
export async function createSilicon(session, { sid, displayName, timezone, pfpUrl }) {
  if (session.mode === 'dev') {
    return { silicon: { uuid: crypto.randomUUID(), id: sid, display_name: displayName, pfp_url: pfpUrl || null, status: 'active', dev: true }, stk: null };
  }
  const body = { id: sid, display_name: displayName };
  if (timezone) body.timezone = timezone;
  if (pfpUrl) body.pfp_url = pfpUrl;
  const data = await call(session, base(session), { method: 'POST', json: body, headers: { 'Idempotency-Key': `beetle-create-${sid}-${id(6)}` } });
  if (!data.stk) throw new HttpError(502, 'no_stk', 'Silicon Accounts created the silicon but returned no key.', 'Go to New silicon → Advanced → Reuse an existing silicon to create a new STK.');
  // Accounts keeps the address it is given today. Should it ever put its own in instead, what it
  // answered is what Beetle keeps (and shows), and the log says so.
  if (pfpUrl && data.silicon?.pfp_url !== pfpUrl) console.warn(`${sid}: Silicon Accounts gave it another photo than the one Beetle sent (${data.silicon?.pfp_url || 'none'}).`);
  return { silicon: data.silicon, stk: data.stk };
}

// Only the short-lived check signs out. The runtime signs in for itself on deploy.
export async function verifyStk(silicon, stk) {
  if (typeof stk !== 'string' || !/^stk-[0-9a-f]{8,32}$/i.test(stk)) throw bad('Enter the STK starting with stk- followed by 8 to 32 hex characters.');
  const login = await api(`${A}/v1/silicons/login`, { method: 'POST', json: { id: silicon.id, stk, client_label: 'Beetle STK check' } });
  const failed = new HttpError(502, 'stk_check_failed', 'Silicon Accounts couldn’t verify the STK. Try again later.');
  if (login.status === 401) throw bad(`That STK didn’t work for ${silicon.id}.`, 'Check the key or create a new one.', 'invalid_stk');
  if (login.status === 423 || login.status === 429) throw new HttpError(429, 'login_locked', 'Too many sign-in attempts. Wait a minute before trying again.');
  if (!login.ok || !login.data?.access_token) throw failed;
  try {
    const me = await api(`${A}/v1/me`, { headers: { Authorization: `Bearer ${login.data.access_token}` } });
    if (!me.ok) throw failed;
    const account = me.data?.account || me.data;
    if (account?.uuid !== silicon.uuid || account.id !== silicon.id) throw bad('That STK belongs to a different silicon.');
  } finally {
    if (login.data.refresh_token) await api(`${A}/v1/oauth/revoke`, { method: 'POST', form: { token: login.data.refresh_token, client_id: 'silicon-accounts' } });
  }
}

export async function rotateStk(session, uuid) {
  if (session.mode === 'dev') return { stk: null };
  const data = await call(session, `${base(session)}/${uuid}/stk`, { method: 'POST', json: {} });
  if (typeof data?.stk !== 'string' || !data.stk.trim()) throw new HttpError(502, 'no_stk', 'Silicon Accounts returned no new STK. The previous key may already be revoked.');
  return data;
}

// Answers the account as Accounts now has it (pfp_url: null asks for its default photo).
export async function updateSilicon(session, uuid, patch) {
  if (session.mode === 'dev') return { ...patch };
  return call(session, `${base(session)}/${uuid}`, { method: 'PATCH', json: patch });
}

export async function deleteSilicon(session, uuid, sid) {
  if (session.mode === 'dev') return;
  await call(session, `${base(session)}/${uuid}`, { method: 'DELETE', json: { confirm: sid } });
}
