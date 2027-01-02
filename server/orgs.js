// Silicon Organizations, as the people signed in here see it: who is in an organization, their role and their teams.
// It is the truth about all of that. Beetle keeps only a short copy (docs/organizations.md, "Asking Silicon Organizations"):
//
//   - what a person is in their own organization (`standing`) is used for a minute, then renewed in the background; before
//     anything that matters it is asked again (`fresh`);
//   - what the organization looks like (`look`) is as the last person who saw all of it saw it: an admin sees everybody, a
//     member only themself, who runs it and their teams;
//   - while Organizations doesn't answer, the last copy goes on for a day, and nothing can be changed.
//
//   data/org-copies.json   { standings: { "<uuid>": {…} }, looks: { "<org_id>": {…} } }: the last answers, so a restart while
//                          Organizations is away locks nobody out
//
// An organization's people are c:<handle>.<org_id>, its silicons si:<handle>.<org_id>. A handle holds no dot, so an id with one
// belongs to an organization, and the part after it says to which.
import path from 'node:path';
import { config } from './config.js';
import * as auth from './auth.js';
import { HttpError, api, id, now, readJson, realPhoto, writeJson } from './util.js';

export const APP = 'silicon-organizations';
export const ORG_ID = /^[a-z0-9_-]{3,30}$/;
export const FRESH = 60000;                // how long a copy is used without asking
const RECENT = 10000;                      // how old one may be before a change
const STALE = 10 * 60000;                  // older than this, a request waits for the answer
const SLOW = 3000;                         // and so long at most, when there is a copy
export const KEEP = 24 * 3600000;          // how long the last answer goes on while Organizations is away

// ---------- ids ----------

export const orgOf = (who) => /^(?:c|si):[a-z0-9_-]+\.([a-z0-9_-]{3,30})$/i.exec(String(who || ''))?.[1]?.toLowerCase() || null;
// The handle inside the organization: alex of c:alex.acme, and of c:alex.
export const shortOf = (who) => String(who || '').replace(/^\w+:/, '').split('.')[0];
// Dev mode has one account, an individual's, and asks nobody.
export const on = () => !config.dev;
export const isWork = (session) => !!orgOf(session?.account?.id);

// ---------- what was last heard ----------

const file = () => path.join(config.dataDir, 'org-copies.json');
let kept = null;
const copies = () => (kept ||= { standings: {}, looks: {}, ...readJson(file(), {}) });
let saving = null;
function save() {
  if (saving) return;
  saving = setTimeout(() => { saving = null; try { writeJson(file(), copies()); } catch (e) { console.error(`[beetle] What Silicon Organizations said was not kept: ${e.message}`); } }, 300);
  saving.unref?.();
}
export function flush() { if (saving) { clearTimeout(saving); saving = null; writeJson(file(), copies()); } }

const listeners = new Set();
// fn({ org, change, uuid? }): something about an organization is known to be different. `gone`: that person is no longer in it;
// `known`: what somebody is there is known for the first time.
export const watch = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
const say = (event) => { for (const fn of listeners) { try { fn(event); } catch (e) { console.error('[beetle] organizations:', e); } } };

// ---------- asking ----------

// Organizations says it in words: its code is the same as for anything else one may not do.
const gone = (r) => r.status === 404 || (r.status === 403 && /not a current member/i.test(String(r.error?.message)));
export const away = (r) => r.status === 0 || r.status >= 500 || r.status === 429;
export const unavailable = (org) => new HttpError(503, 'organizations_unavailable', 'Silicon Organizations isn’t answering right now.', `You can chat as always. Changes to ${org ? nameOf(org) : 'your organization'} have to wait.`);
export const signInAgain = () => new HttpError(409, 'organizations_sign_in', 'To show your organizations, Silicon Accounts asks once more.', 'Sign in again, and allow Silicon Organizations.', { start: '/auth/start?again=1' });
const failed = new Set();                  // uuids of who asked last without an answer
// What any other app's token may ask of Organizations (its integration addresses). The rest needs its own.
const VIA_DM = /^\/orgs\/[^/?]+(\/actions)?$/;

// The session's own request. Answers the data; what Organizations refuses is thrown with its words.
export async function ask(session, method, route, { json, key, body, type, timeout = 15000, soft = false } = {}) {
  const send = async (fresh) => {
    let token = await auth.tokenFor(session, APP, { fresh });
    let base = '/v1';
    if (!token && VIA_DM.test(route)) { token = await auth.tokenFor(session, 'dm', { fresh }); base = '/v1/integrations/dm'; }
    if (!token) throw signInAgain();
    return api(`${config.orgsApiUrl}${base}${route}`, {
      method, json, body, timeout,
      headers: { Authorization: `Bearer ${token}`, ...(type ? { 'Content-Type': type } : {}), ...(method === 'GET' ? {} : { 'Idempotency-Key': String(key || `beetle-${id(12)}`) }) },
    });
  };
  let r = await send(false);
  if (r.status === 401) r = await send(true);
  if (away(r)) failed.add(session.account.uuid); else failed.delete(session.account.uuid);
  if (r.ok) return r.data;
  if (soft) return { refused: r };
  if (away(r)) throw unavailable(orgOf(session.account.id));
  throw new HttpError(r.status, r.error?.code || 'organizations_error', r.error?.message || 'Silicon Organizations refused that.', r.error?.hint, r.error?.details);
}
// One of Organizations' actions in the person's own organization. Its answer is the organization as it is then, so the copy is new.
// `key`: the same key does it once, however often it is asked.
export async function act(session, body, { key, change } = {}) {
  const d = await ask(session, 'POST', `/orgs/${orgOf(session.account.id)}/actions`, { json: body, key });
  if (d?.org && d.members) take(session, d);
  if (change) changed(orgOf(session.account.id), change, { by: session.account.uuid });
  return d || {};
}
// The stream that says when something of the person's organization is different (org-listen.js): the response as it opens, or null
// without Organizations' own token, which it takes.
export async function changesOf(session, signal) {
  const open = async (fresh) => {
    const token = await auth.tokenFor(session, APP, { fresh });
    return token ? fetch(`${config.orgsApiUrl}/v1/orgs/${orgOf(session.account.id)}/events`, { signal, headers: { Accept: 'text/event-stream', Authorization: `Bearer ${token}`, 'User-Agent': 'beetle-interface/0.1' } }) : null;
  };
  const r = await open(false);
  if (r?.status !== 401) return r;
  await r.body?.cancel().catch(() => {});
  return open(true);
}
// What anyone may ask: whether an id is free.
export async function askOpen(route) {
  const r = await api(`${config.orgsApiUrl}/v1${route}`, { timeout: 10000 });
  if (r.ok) return r.data;
  if (away(r)) throw unavailable();
  throw new HttpError(r.status, r.error?.code || 'organizations_error', r.error?.message || 'Silicon Organizations refused that.', r.error?.hint);
}

// ---------- a person's organizations ----------

const asInvite = (i) => ({ id: i.id, org_id: i.org_id, org_name: i.org_name || i.org_id, logo_url: i.logo_url || looked(i.org_id)?.logo_url || null, handle: i.handle, teams: i.teams || [], by: { name: i.invited_by?.display_name || i.by?.name || null }, ends_at: i.expires_at ? new Date(Number(i.expires_at) * 1000).toISOString() : null, url: `${config.publicUrl}/#/org/invite/${i.id}`, accept_url: i.acceptance_url || null });
const mineKept = new Map();                // uuid -> { at, value }
// The organizations an individual account is in, and the invitations that wait for it: { orgs, invites }. Asked at most once in ten seconds.
export async function mine(session, { now: again = false } = {}) {
  const had = mineKept.get(session.account.uuid);
  if (had && !again && Date.now() - had.at < RECENT) return had.value;
  const d = await ask(session, 'GET', '/me');
  const value = {
    orgs: (d?.organizations || []).map((o) => ({ org_id: o.org_id, name: o.name, logo_url: o.logo_url || null, work_account: o.work_account ? { id: o.work_account.id, uuid: o.work_account.uuid } : null, role: o.owner ? 'owner' : o.admin ? 'admin' : 'member' })),
    invites: (d?.invites || []).map(asInvite),
  };
  if (mineKept.size > 2000) mineKept.clear();
  mineKept.set(session.account.uuid, { at: Date.now(), value });
  return value;
}
// It is in another one now, or was invited to one: asked anew, and its devices hear of it.
export const mineChanged = (uuid) => { mineKept.delete(uuid); say({ change: 'mine', uuid }); };
export const invite = async (session, which) => { const d = await ask(session, 'GET', `/invites/${encodeURIComponent(which)}`); return { ...asInvite(d), status: d.status, can_accept: d.can_accept }; };
function looked(org) { return copies().looks[org] || null; }

// ---------- the copy ----------

const personOf = (m) => ({
  uuid: m.uuid, id: m.id, kind: m.kind || 'carbon', name: m.display_name || m.id, pfp: realPhoto(m.pfp_url), owner: !!m.owner,
  admin: !!(m.owner || m.admin || m.effective_admin), manage_admins: !!(m.owner || (m.manage_admins && (m.admin || m.effective_admin))), joined_at: m.joined_at ? new Date(Number(m.joined_at) * 1000).toISOString() : null,
});
const teamOf = (t) => ({ id: t.id, name: t.name, description: t.description || '', members: t.members || [], admins: t.admins || [], admin_team: !!t.admin_team });

// Who was in it and isn't any more, for the log and the activity of before: uuid -> { id, name, at }, as long as the log is kept.
const keep = (l, p, at = now()) => { if (p?.name && keeps(p)) (l.left ||= {})[p.uuid] = { id: p.id, name: p.name, at }; };
// Whether anything of somebody ({ uuid, id }) may be written down: handed in by routes-trust.js, which knows who was turned away.
let mayKeep = () => true;
export const keepsOf = (fn) => { mayKeep = fn; };
export const keeps = (p) => mayKeep(p);
export const left = (org, uuid) => look(org)?.left?.[uuid] || null;
export function pruneLeft(before) {
  let any = false;
  for (const l of Object.values(copies().looks)) for (const [uuid, p] of Object.entries(l.left || {})) if (p.at < before) { delete l.left[uuid]; any = true; }
  if (any) save();
}

// Takes in what one person saw. Someone who sees everyone replaces the look; anyone else adds what they see to it.
function take(session, view) {
  const c = copies();
  const org = view.org || view.organization || {};
  const me = session.account.uuid;
  const members = (view.members || []).filter((m) => !m.removed_at).map(personOf);
  const teams = (view.teams || []).map(teamOf);
  const cap = view.capabilities || {};
  const all = !!cap.admin;
  const was = c.looks[org.org_id];
  const people = all ? {} : { ...(was?.people || {}) };
  for (const m of members) people[m.uuid] = m;
  const inTeams = all ? {} : { ...(was?.teams || {}) };
  for (const t of teams) inTeams[t.id] = t;
  const look = {
    org_id: org.org_id, name: org.name || org.org_id, logo_url: org.logo_url || null, created_at: org.created_at || was?.created_at || null, version: org.version ?? null,
    admins_manage_teams: org.admin_team_permissions ? org.admin_team_permissions.enabled !== false : was?.admins_manage_teams ?? true,
    team_permissions: org.admin_team_permissions || was?.team_permissions || null,
    people, teams: inTeams, at: Date.now(), full_at: all ? Date.now() : was?.full_at || 0, left: { ...was?.left },
  };
  if (all) for (const p of Object.values(was?.people || {})) if (!people[p.uuid]) keep(look, p);
  for (const m of members) delete look.left[m.uuid];
  const mine = teams.filter((t) => t.members.includes(me));
  // Somebody who sees part says for sure only what they are themself: a team they left isn't theirs any more.
  if (!all) for (const t of Object.values(look.teams)) if (!mine.some((x) => x.id === t.id) && t.members.includes(me)) t.members = t.members.filter((u) => u !== me);
  const had = c.standings[me];
  c.looks[org.org_id] = look;
  const id = people[me]?.id || session.account.id;
  if (id !== session.account.id) { session.account = { ...session.account, id }; say({ org: org.org_id, change: 'id', uuid: me, id }); }      // they were given another handle
  const standing = {
    uuid: me, id, org_id: org.org_id, owner: !!cap.owner, admin: !!cap.admin, manage_admins: !!cap.manage_admins,
    teams: mine.map((t) => t.id), team_admin: cap.team_admins || [], team_members: !!cap.team_members, team_structure: !!cap.team_structure, team_admins_manage: !!cap.team_admins_manage,
    at: Date.now(), state: auth.hasApp(session, APP) ? 'ok' : 'sign_in',
  };
  c.standings[me] = standing;
  const others = all ? theOthers(org.org_id, look, me) : [];
  save();
  if (!had) say({ org: org.org_id, change: 'known', uuid: me });
  if (had && roleOf(had) !== roleOf(standing)) say({ org: org.org_id, change: 'standing', uuid: me });
  else if (had && JSON.stringify([had.teams, had.team_admin, had.state]) !== JSON.stringify([standing.teams, standing.team_admin, standing.state])) say({ org: org.org_id, change: 'standing', uuid: me });
  for (const uuid of others) say({ org: org.org_id, change: 'standing', uuid });
  if (!was || was.name !== look.name || was.logo_url !== look.logo_url) say({ org: org.org_id, change: 'profile' });
  return { view, standing };
}
// An admin sees what everybody is: it holds for who is signed in here at once, and not only as each asks again. Somebody who isn't
// among them any more is asked about before their next step. Answers whose standing is another one now.
function theOthers(org, look, me) {
  const out = [];
  for (const s of Object.values(copies().standings)) {
    if (s.org_id !== org || s.uuid === me) continue;
    const p = look.people[s.uuid];
    if (!p) { s.at = Math.min(s.at, Date.now() - STALE); continue; }
    if (p.id !== s.id) { s.id = p.id; say({ org, change: 'id', uuid: p.uuid, id: p.id }); }          // given another handle there
    const teams = Object.values(look.teams);
    const now = { owner: p.owner, admin: p.admin, manage_admins: p.manage_admins, teams: teams.filter((t) => t.members.includes(p.uuid)).map((t) => t.id), team_admin: teams.filter((t) => t.admins.includes(p.uuid)).map((t) => t.id) };
    const as = (x) => JSON.stringify([x.owner, x.admin, x.manage_admins, [...x.teams].sort(), [...x.team_admin].sort()]);
    if (as(s) === as(now)) continue;
    Object.assign(s, now);
    out.push(s.uuid);
  }
  return out;
}
const roleOf = (s) => (s?.owner ? 'owner' : s?.admin ? 'admin' : 'member') + (s?.manage_admins ? '+' : '');

// Somebody is in the organization no more: what was known of them goes, and their sign-ins here end (index.js).
export function out(session) {
  const { uuid, id } = session.account;
  const org = orgOf(id);
  const had = !!copies().standings[uuid];
  delete copies().standings[uuid];
  failed.delete(uuid);
  const look = copies().looks[org];
  if (look?.people?.[uuid]) { keep(look, look.people[uuid]); delete look.people[uuid]; for (const t of Object.values(look.teams)) t.members = t.members.filter((u) => u !== uuid); }
  save();
  say({ org, change: 'gone', uuid, id, sid: session.sid, had });
}

const loading = new Map();                 // uuid -> the answer to come
const asked = new Map();                   // uuid -> since when it is waited for
// Asks Organizations now, for what this person is and sees. `{ view, standing }`.
export function load(session) {
  const me = session.account.uuid;
  if (loading.has(me)) return loading.get(me);
  const work = (async () => {
    const org = orgOf(session.account.id);
    const got = await ask(session, 'GET', `/orgs/${org}`, { soft: true });
    if (got?.refused) {
      const r = got.refused;
      if (gone(r)) {
        const look = copies().looks[org];
        out(session);
        throw new HttpError(403, 'not_in_organization', `You’re no longer in ${look?.name || org}.`, `Its chats and silicons are closed to you now. Your individual account is as it was. If you have questions, ask an owner or admin of ${look?.name || org}.`);
      }
      if (/app_not_allowed|app_access/.test(String(r.error?.code))) throw auth.blocked({ org, app_id: r.error?.details?.app_id || APP });
      if (away(r)) throw unavailable(org);
      throw new HttpError(r.status, r.error?.code || 'organizations_error', r.error?.message || 'Silicon Organizations refused that.', r.error?.hint);
    }
    return take(session, got);
  })().finally(() => { loading.delete(me); asked.delete(me); });
  loading.set(me, work);
  asked.set(me, Date.now());
  return work;
}

// Before a request of a work account is answered: what they are is known. Waits only when nothing is, or it is old. `now`: what is
// asked for is the organization itself, so it is read as it is now.
export async function ready(session, { now: page = false } = {}) {
  if (!on() || !isWork(session)) return;
  const s = copies().standings[session.account.uuid];
  const age = s ? Date.now() - s.at : Infinity;
  if (age < (page ? RECENT : FRESH)) return;
  const work = load(session);
  if (age < STALE && !page) { work.catch(() => {}); return; }
  const late = new Promise((r) => { setTimeout(r, s ? SLOW : 8000).unref(); });
  try { await Promise.race([work, late]); } catch (e) {
    if (e.code === 'not_in_organization') throw e;      // the rest is said by what needs it
  }
  work.catch(() => {});
}
// Before a change: asked again unless it was a moment ago. No answer, no change.
export async function fresh(session) {
  const s = copies().standings[session.account.uuid];
  if (s && Date.now() - s.at < RECENT) return s;
  return (await load(session)).standing;
}
// Everything the person sees of their organization, as Organizations has it now.
export const view = async (session) => (await load(session)).view;

// What a person is in their organization, from the copy; null when nothing is known, or it is too old to go by.
export function standing(uuid) {
  const s = copies().standings[uuid];
  return s && Date.now() - s.at < KEEP ? s : null;
}
// How good the copy is: 'ok', 'old' (Organizations didn't answer the last time it was asked, or lets one wait), 'sign_in' (no token to
// change anything with). A copy that is old because nobody asked is 'ok': the next step asks.
export function stateOf(session) {
  const me = session.account.uuid;
  if (!auth.hasApp(session, APP)) return 'sign_in';
  return failed.has(me) || Date.now() - (asked.get(me) ?? Infinity) >= SLOW ? 'old' : 'ok';
}
export const standings = (org) => Object.values(copies().standings).filter((s) => s.org_id === org);
export const seenAt = (uuid) => { const s = copies().standings[uuid]; return s ? new Date(s.at).toISOString() : null; };

// What is known of an organization: its name, its people and teams, as far as anyone here sees them.
export const look = (org) => copies().looks[org] || null;
export const nameOf = (org) => look(org)?.name || org;
auth.namesOrgs(nameOf);
// A person of it by uuid or id, signed in here or not: as they said themself, else as an admin last saw them.
export function person(org, who) {
  const l = look(org);
  const m = l?.people?.[who] || Object.values(l?.people || {}).find((p) => p.id === who) || null;
  const s = standing(m?.uuid || who);
  if (s && s.org_id === org) return { uuid: s.uuid, id: m?.id || s.id, owner: s.owner, admin: s.admin, manage_admins: s.manage_admins, teams: s.teams, team_admin: s.team_admin };
  if (!m) return null;
  const teams = Object.values(l.teams);
  return { uuid: m.uuid, id: m.id, owner: m.owner, admin: m.admin, manage_admins: m.manage_admins, teams: teams.filter((t) => t.members.includes(m.uuid)).map((t) => t.id), team_admin: teams.filter((t) => t.admins.includes(m.uuid)).map((t) => t.id) };
}

// Whether somebody is known to be out of an organization: an admin has seen everybody in it since `when`, and not them.
export const isOut = (org, uuid, when) => { const l = look(org); return !!l?.full_at && l.full_at >= Date.parse(when) && !l.people[uuid]; };

// Something changed: the next look is a new one, and whoever has Beetle open hears of it. `by` has seen it already; `known`: the copy
// has it already, for everybody.
export function changed(org, change, { by, known = false } = {}) {
  if (change !== 'settings' && !known) for (const s of Object.values(copies().standings)) if (s.org_id === org && s.uuid !== by && s.at > Date.now() - FRESH) s.at = Date.now() - FRESH;
  say({ org, change, by });
}
// Somebody has another handle from now on: their sign-ins, and what goes by their id, follow.
export const idChanged = (org, uuid, id) => say({ org, change: 'id', uuid, id });
// Somebody of whom nothing may stay, in any organization (org-forget.js). Answers the names they had.
export function forgetPerson({ uuid }) {
  const c = copies();
  const names = [c.standings[uuid]?.id];
  delete c.standings[uuid];
  failed.delete(uuid);
  mineKept.delete(uuid);
  for (const l of Object.values(c.looks)) {
    for (const p of [l.people?.[uuid], l.left?.[uuid]]) if (p) names.push(p.name, p.id);
    delete l.people?.[uuid];
    delete l.left?.[uuid];
    for (const t of Object.values(l.teams || {})) { t.members = t.members.filter((u) => u !== uuid); t.admins = t.admins.filter((u) => u !== uuid); }
  }
  save();
  flush();
  return names;
}
// A person who is out: nothing of them is gone by any more.
export function forget(uuid) {
  const s = copies().standings[uuid];
  delete copies().standings[uuid];
  const l = s && look(s.org_id);
  if (l) { keep(l, l.people[uuid]); delete l.people[uuid]; for (const t of Object.values(l.teams)) { t.members = t.members.filter((u) => u !== uuid); t.admins = t.admins.filter((u) => u !== uuid); } }
  save();
}
export { now };
