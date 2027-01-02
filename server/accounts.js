// Silicon Accounts, as the signed-in carbon: the identity half of creating a silicon.
import crypto from 'node:crypto';
import { config } from './config.js';
import * as auth from './auth.js';
import { tokenFor, canManage } from './auth.js';
import * as may from './may.js';
import * as orgs from './orgs.js';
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

// ---------- an organization's silicons ----------
// Their custodian is the organization, so they are made and changed at Silicon Organizations, by its admins (may.js, makesAs).

const MAKER_AWAY = () => new HttpError(409, 'maker_away', 'The admin who let you make silicons isn’t signed in to Beetle.', 'Ask an owner or admin to make it, or to give you the right again.');
function asMaker(session) {
  const by = may.makesAs(session);
  if (!by) throw MAKER_AWAY();
  return by;
}
const theirs = (e) => (e.code === 'conflict' && /handle/i.test(e.message) ? new HttpError(409, 'handle_taken', 'That id is taken in this organization.') : e);
const member = (view, uuid) => (view.members || []).find((m) => m.uuid === uuid) || null;
const asSilicon = (m) => ({ uuid: m.uuid, id: m.id, display_name: m.display_name, pfp_url: m.pfp_url || null, timezone: m.timezone || null });
async function createForOrg(session, { sid, displayName, timezone, pfpUrl, teams }) {
  const { session: by, as } = asMaker(session);
  const own = orgs.standing(by.account.uuid);
  // A team admin makes them into the teams they look after; an admin's are in none until they say so.
  const into = own?.admin ? [] : (teams || []).filter((t) => own?.team_admin.includes(t));
  const body = { action: 'silicon_create', handle: orgs.shortOf(sid), display_name: displayName, ...(own?.admin ? {} : { teams: into.length ? into : (own?.team_admin || []).slice(0, 1) }) };
  const d = await orgs.act(by, body, { key: `beetle-create-${sid}-${id(6)}`, change: 'silicons' }).catch((e) => { throw theirs(e); });
  if (!d.stk) throw new HttpError(502, 'no_stk', 'Silicon Organizations created the silicon but returned no key.', 'An owner or admin can bring it to Beetle, which gives it a new one.');
  const silicon = asSilicon(d.account || member(d, d.account?.uuid));
  // Its picture and time zone are its profile, which only admins change. A picture that isn't taken now is given to it later.
  if (pfpUrl || timezone) {
    await orgs.act(by, { action: 'silicon_update', member: silicon.uuid, ...(pfpUrl ? { pfp_url: pfpUrl } : {}), ...(timezone ? { timezone } : {}) })
      .then(() => { if (pfpUrl) silicon.pfp_url = pfpUrl; }).catch(() => {});
  }
  return { silicon, stk: d.stk, as };
}
async function updateForOrg(session, silicon, patch) {
  const d = await orgs.act(asMaker(session).session, { action: 'silicon_update', member: silicon.uuid, ...patch, ...(patch.pfp_url === null ? { pfp_url: '' } : {}) }, { change: 'silicons' });
  const m = member(d, silicon.uuid);
  return m ? asSilicon(m) : { ...patch };
}

export async function idAvailable(session, sid) {
  const org = session.account ? orgs.orgOf(session.account.id) : null;
  if (org) {                                              // in an organization the same id is asked about with its name after it
    const own = String(sid).replace(/^si:/, '').replace(new RegExp(`\\.${org}$`), '');
    const full = `si:${own}.${org}`;
    if (!/^[a-z0-9][a-z0-9_-]{1,28}[a-z0-9]$/.test(own)) return { ...(await idAvailable({}, `si:${own}`)), id: full };
    const taken = Object.values(orgs.look(org)?.people || {}).some((p) => orgs.shortOf(p.id) === own);      // people and silicons there share their handles
    return taken ? { id: full, available: false, reason: 'taken', message: `${own} is taken in this organization.`, suggestions: [`${own}-2`, `${own}-ai`, `my-${own}`].filter((x) => x.length <= 30).map((x) => `si:${x}.${org}`) }
      : { id: full, available: true, reason: null, message: '', suggestions: [] };
  }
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
  if (orgs.isWork(session)) return ((await orgs.view(session)).members || []).filter((m) => m.kind === 'silicon' && !m.removed_at).map(asSilicon);
  const data = await call(session, base(session));
  return (Array.isArray(data) ? data : data.items || data.silicons || []).map((x) => x.silicon || x);
}

// Creates si:handle with the carbon as custodian. Answers the account and its STK, which
// Accounts shows only this once. In an organization: `teams` it is made into, and `as`, the admin it is made in the name of.
export async function createSilicon(session, { sid, displayName, timezone, pfpUrl, teams }) {
  if (session.mode === 'dev') {
    return { silicon: { uuid: crypto.randomUUID(), id: sid, display_name: displayName, pfp_url: pfpUrl || null, status: 'active', dev: true }, stk: null };
  }
  if (orgs.isWork(session)) return createForOrg(session, { sid, displayName, timezone, pfpUrl, teams });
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

export async function rotateStk(session, { uuid }) {
  if (session.mode === 'dev') return { stk: null };
  const data = orgs.isWork(session) ? await orgs.act(session, { action: 'silicon_rotate', member: uuid })
    : await call(session, `${base(session)}/${uuid}/stk`, { method: 'POST', json: {} });
  if (typeof data?.stk !== 'string' || !data.stk.trim()) throw new HttpError(502, 'no_stk', 'Silicon Accounts returned no new STK. The previous key may already be revoked.');
  return data;
}

// Answers the account as Accounts now has it (pfp_url: null asks for its default photo).
export async function updateSilicon(session, silicon, patch) {
  if (session.mode === 'dev') return { ...patch };
  if (may.isOrg(silicon.owner)) return updateForOrg(session, silicon, patch);
  return call(session, `${base(session)}/${silicon.uuid}`, { method: 'PATCH', json: patch });
}

export async function deleteSilicon(session, silicon) {
  if (session.mode === 'dev') return;
  if (may.isOrg(silicon.owner)) await orgs.act(session, { action: 'member_remove', member: silicon.uuid }, { change: 'silicons' });
  else await call(session, `${base(session)}/${silicon.uuid}`, { method: 'DELETE', json: { confirm: silicon.id } });
}
