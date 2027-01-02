// Organizations in Beetle, over HTTP (docs/organizations.md, section 9). Who is in one, their role and their teams are Silicon
// Organizations' and are changed there, with the person's own sign-in, so it refuses what they may not do. What Beetle adds
// (who uses which silicon, who sees the Home, guests, links, activity) is decided by may.js.
import crypto from 'node:crypto';
import * as auth from './auth.js';
import { config } from './config.js';
import { roleOf } from './device-accounts.js';
import * as feed from './feed.js';
import * as links from './org-links.js';
import * as may from './may.js';
import * as activity from './org-activity.js';
import * as orgs from './orgs.js';
import * as people from './people.js';
import * as rail from './rail.js';
import * as settings from './org-settings.js';
import * as requests from './silicon-requests.js';
import * as silicons from './silicons.js';
import * as social from './social.js';
import * as sup from './supervisor.js';
import * as guard from './trust-guard.js';
import { HttpError, bad, decoded, id, notFound, now, readRaw, realPhoto } from './util.js';

const nameOf = (session) => session.account.display_name || session.account.id;
const uuids = (v) => (Array.isArray(v) ? [...new Set(v.filter((x) => typeof x === 'string' && x && x.length <= 80))].slice(0, 2000) : []);
const nextFor = (who) => `/auth/start?add=1&want=${encodeURIComponent(who)}`;

// The organization of the account that asks.
function here(session) {
  const org = orgs.orgOf(session.account.id);
  if (!org) throw new HttpError(403, 'organization_only', 'That is for an organization’s account.', 'Switch to one.');
  return org;
}
function individual(session) {
  if (orgs.isWork(session)) throw new HttpError(403, 'individual_only', 'That is done from your individual account.', 'Use your individual account.');
  return session;
}
const withToken = (session) => { if (!auth.hasApp(session, orgs.APP)) throw orgs.signInAgain(); return session; };
// Organizations' "no" to a handle or an id, as the field it is about can say it.
const onField = (e, code = 'handle_taken') => {
  if (e.code !== 'conflict') return e;
  if (/org id/i.test(e.message)) return new HttpError(409, 'org_taken', 'That id is taken. Choose another one.');
  if (/last owner|without an owner/i.test(e.message)) return new HttpError(409, 'last_owner', 'The organization needs an owner.', 'Hand it on first. Then you can leave, or stop being an owner.');
  if (/pending invite/i.test(e.message)) return new HttpError(409, 'already_invited', 'They are invited already, or that handle is kept for somebody who is.');
  return /handle/i.test(e.message) ? new HttpError(409, code, 'That handle is taken. Choose another one.') : e;
};
const act = (session, body, how) => orgs.act(withToken(session), body, how).catch((e) => { throw onField(e); });

// ---------- people ----------

// What of its organization a person sees: everything for an admin; themself, who runs it and their own teams for anyone else.
function seen(session) {
  const org = here(session);
  const look = orgs.look(org) || { people: {}, teams: {} };
  const own = orgs.person(org, session.account.uuid) || { teams: [], team_admin: [] };
  const all = own.admin;
  const teams = Object.values(look.teams).filter((t) => all || own.teams.includes(t.id));
  const mine = new Set(teams.flatMap((t) => t.members));
  const everyone = Object.values(look.people).filter((p) => p.kind !== 'silicon');
  const runs = (p) => p.owner || p.admin;
  return { org, look, own, all, teams, people: everyone.filter((p) => all || p.uuid === session.account.uuid || runs(p) || mine.has(p.uuid)) };
}
// Whose activity they may look at: null for everybody's, else the uuids.
function reach(session) {
  const { own, look } = seen(session);
  return own.admin ? null : new Set([session.account.uuid, ...own.team_admin.flatMap((t) => look.teams[t]?.members || [])]);
}
function member(p, s, more = {}) {
  const teams = s.teams.filter((t) => t.members.includes(p.uuid)).map((t) => ({ id: t.id, name: t.name, admin: t.admins.includes(p.uuid) }));
  return { uuid: p.uuid, id: p.id, handle: orgs.shortOf(p.id), name: p.name, pfp: realPhoto(p.pfp), role: roleOf(p), manage_admins: !!p.manage_admins, teams, joined_at: p.joined_at, ...more };
}
// When each was last here, and whether Beetle is open for them now. For whoever may see that.
function presence(session, s) {
  const mine = reach(session);
  const last = activity.lastSeen(s.org);
  for (const x of auth.signIns()) if (orgs.orgOf(x.account.id) === s.org && x.seen_at && !(last.get(x.account.uuid) > x.seen_at)) last.set(x.account.uuid, x.seen_at);
  return (p) => (!mine || mine.has(p.uuid) ? { last_seen: last.get(p.uuid) || null, here: feed.isOpenFor(p.id) } : {});
}
function find(s, which) {
  const p = s.people.find((x) => x.uuid === which);
  if (!p) throw notFound('That person isn’t in the organization any more.');
  return p;
}
const specsOf = (org) => silicons.all().filter((x) => x.owner === `org:${org}`);
const short = (spec) => ({ handle: spec.handle, name: spec.displayName || spec.id, ...silicons.faceOf(spec) });
// The silicons of the organization somebody can use, and why each.
const canUse = (org, p) => specsOf(org).map((spec) => ({ ...short(spec), why: may.why({ id: p.id }, spec) })).filter((x) => x.why);
// Where each right to the Home comes from.
function rightsOf(org, p, s) {
  const { rights } = settings.get(org);
  const from = (r) => { if (p.owner || p.admin) return 'admin'; if (rights[r].people.includes(p.uuid)) return 'person'; const t = rights[r].teams.find((x) => s.look.teams[x]?.members.includes(p.uuid)); return t ? `team:${t}` : null; };
  return Object.fromEntries(settings.RIGHTS.map((r) => [r, from(r)]));
}
// Organizations' own times are in seconds.
const iso = (s) => (s ? new Date(Number(s) * 1000).toISOString() : null);

// Every sign-in of these people that is theirs to end: an id that is good for nothing else, and what it is on.
const pub = (sid) => crypto.createHash('sha256').update(`sign-in:${sid}`).digest('hex').slice(0, 24);
const signInsOf = (uuid) => auth.signIns().filter((x) => x.account.uuid === uuid).map((x) => ({
  sid: x.sid, id: pub(x.sid), device: { kind: x.device?.kind || 'web', app: x.device?.app || null, name: feed.agentOf(x.device?.agent || '')?.name || null }, since: x.created_at || null, last_seen: x.seen_at || x.created_at || null, here: feed.isInUse(x),
}));
// `this`: the very one that asks.
const open = (session) => ({ sid, ...x }) => ({ ...x, this: sid === session.sid });
function mayEnd(session, p) {
  const own = orgs.person(here(session), session.account.uuid);
  if (p.uuid === session.account.uuid) return true;
  if (!own?.admin || p.owner) return false;
  return own.owner || !p.admin || own.manage_admins;
}
const cannotEnd = (p) => new HttpError(403, 'no_right', p.owner ? 'Nobody can sign an owner out.' : 'You can’t sign this person out.', undefined, { right: 'security' });
async function endAll(list, why) { await Promise.all(list.map((x) => auth.end(x.sid, why))); return list.length; }

// Somebody is no longer in the organization: nothing here counts on them any more.
function dropped(org, uuid) {
  orgs.forget(uuid);
  settings.forget(org, uuid);
  links.forget(org, uuid);
  for (const spec of specsOf(org)) if (spec.use?.people?.includes(uuid)) { spec.use.people = spec.use.people.filter((x) => x !== uuid); silicons.save(spec); }
}
orgs.watch(({ org, change, uuid }) => { if (change === 'gone' && uuid) dropped(org, uuid); });

// ---------- teams ----------

const rightsGiven = (org, t) => settings.RIGHTS.filter((r) => settings.get(org).rights[r].teams.includes(t));
const teamView = (org, t) => ({
  id: t.id, name: t.name, description: t.description, members: t.members.filter((u) => orgs.look(org)?.people?.[u]?.kind !== 'silicon'), admins: t.admins, admin_team: t.admin_team,
  silicons: specsOf(org).filter((x) => may.useOf(x) === 'chosen' && x.use?.teams?.includes(t.id)).map((x) => x.handle), rights: rightsGiven(org, t.id),
});
function teamOf(session, which) {
  const s = seen(session);
  const t = s.teams.find((x) => x.id === which);
  if (!t) throw notFound('That team isn’t there any more.');
  return { s, t };
}

// ---------- who can use a silicon ----------

function whoView(session, spec) {
  const s = seen(session);
  const meta = social.guestsOf(spec);
  return {
    use: { who: spec.use?.who ?? null, teams: spec.use?.teams || [], people: spec.use?.people || [] }, org_use: settings.get(s.org).use, open: spec.open === true,
    people: s.people.map((p) => ({ uuid: p.uuid, id: p.id, name: p.name, pfp: realPhoto(p.pfp), why: may.why({ id: p.id }, spec) })).filter((p) => p.why),
    all: s.all, guests: meta,
  };
}
const ofAn = (spec) => { if (!may.isOrg(spec.owner)) throw notFound('This silicon isn’t an organization’s.'); return spec; };
// Who may use a silicon is different than it was (`before`: who could, signed in here): it comes to their lists, or leaves them.
export function useChanged(spec, before = []) {
  for (const carbon of new Set([...before, ...may.audience(spec)])) rail.changed(carbon);
}
// Saves who a silicon is for, and tells everyone it came to or left. Answers the names of who lost it.
function setUse(session, spec, patch) {
  const s = seen(session);
  const had = new Map(s.people.map((p) => [p.uuid, !!may.why({ id: p.id }, spec)]));
  const before = may.audience(spec);
  const use = { who: spec.use?.who ?? null, teams: spec.use?.teams || [], people: spec.use?.people || [] };
  if (patch.use !== undefined) {
    const u = patch.use;
    if (!u || typeof u !== 'object' || ![undefined, null, 'everyone', 'chosen'].includes(u.who)) throw bad('Say who can use it: everyone, or the teams and people you choose.');
    if (u.who !== undefined) use.who = u.who;
    if (u.teams !== undefined) use.teams = uuids(u.teams).filter((t) => s.look.teams[t]);
    if (u.people !== undefined) use.people = uuids(u.people).filter((p) => s.look.people[p]);
  }
  spec.use = use;
  if (patch.open !== undefined) spec.open = patch.open === true;
  silicons.save(spec);
  useChanged(spec, before);
  const lost = s.people.filter((p) => had.get(p.uuid) && !may.why({ id: p.id }, spec)).map((p) => p.name);
  orgs.changed(s.org, 'silicons', { by: session.account.uuid });
  return lost;
}
const whoWords = (org, spec) => {
  if (may.useOf(spec) === 'everyone') return 'everyone';
  const teams = (spec.use?.teams || []).map((t) => orgs.look(org)?.teams?.[t]?.name).filter(Boolean);
  const n = (spec.use?.people || []).length;
  return [...teams, ...(n ? [n === 1 ? orgs.look(org)?.people?.[spec.use.people[0]]?.name || '1 person' : `${n} people`] : [])].join(', ') || 'owners and admins';
};

// ---------- what somebody's leaving means ----------

// What becomes of a person's organizations when they go, for whoever asks before an account is closed (server/trust.js): every
// organization they are in, whether they are its last owner, and what has to happen first. Changes nothing.
//   [{ org_id, name, logo_url, work_account, role, last_owner: true | false | null, others, must: 'offer_ownership' | 'sign_in' | null }]
// An organization never ends because somebody leaves. Its last owner can't leave before someone else took ownership, so
// `offer_ownership` stands in the way of closing that account. `sign_in`: only their work account can say it, and it isn't signed in here.
export async function onLeaving(session) {
  const list = orgs.isWork(session) ? [{ org_id: here(session), name: orgs.nameOf(here(session)), logo_url: orgs.look(here(session))?.logo_url || null, work_account: { id: session.account.id, uuid: session.account.uuid }, role: null }] : (await orgs.mine(withToken(session), { now: true })).orgs;
  return Promise.all(list.map(async (o) => {
    const theirs = o.work_account?.uuid === session.account.uuid ? session : links.signInOf(o.work_account?.uuid);
    if (theirs) await orgs.view(theirs).catch(() => {});
    const everyone = Object.values(orgs.look(o.org_id)?.people || {}).filter((p) => p.kind !== 'silicon');
    const role = o.role || roleOf(orgs.person(o.org_id, session.account.uuid));
    const last_owner = role !== 'owner' ? false : theirs || orgs.look(o.org_id)?.full_at ? !everyone.some((p) => p.owner && p.uuid !== o.work_account?.uuid) : null;
    return { ...o, role, last_owner, others: everyone.length ? everyone.length - 1 : null, must: last_owner ? 'offer_ownership' : last_owner === null ? 'sign_in' : null };
  }));
}

// ---------- the addresses ----------

export default function routes(on, { bring }) {
  // ---------- making and joining one: from an individual account ----------

  on('GET', '/api/orgs', async ({ session }) => orgs.mine(withToken(individual(session)), { now: true }));
  on('GET', '/api/orgs/available', async ({ query }) => {
    const named = (v) => String(v || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30);
    const wanted = String(query.id || '').trim().toLowerCase() || named(query.name);
    if (!orgs.ORG_ID.test(wanted)) return { id: wanted, available: false, why: 'Use 3 to 30 lowercase letters, numbers, hyphens or underscores.', ideas: [] };
    const free = async (x) => orgs.ORG_ID.test(x) && (await orgs.askOpen(`/orgs/availability/${encodeURIComponent(x)}`)).available === true;
    if (await free(wanted)) return { id: wanted, available: true, ideas: [] };
    const tries = [`${wanted.slice(0, 27)}-hq`, `${wanted.slice(0, 25)}-team`, `the-${wanted.slice(0, 26)}`, `${wanted.slice(0, 27)}-io`];
    const ok = await Promise.all(tries.map((x) => free(x).catch(() => false)));
    return { id: wanted, available: false, why: `${wanted} is taken.`, ideas: tries.filter((_, i) => ok[i]).slice(0, 3) };
  });
  on('POST', '/api/orgs/logo', async ({ session, req }) => {
    const type = String(req.headers['content-type'] || '').split(';')[0].trim();
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(type)) throw new HttpError(415, 'bad_picture', 'A photo is a PNG, JPEG or WebP.');
    const body = await readRaw(req, 2 * 1024 * 1024);
    if (!body.length) throw bad('That file is empty.');
    const d = await orgs.ask(withToken(session), 'POST', '/logos', { body, type, timeout: 60000 });
    return { logo_id: d.id, url: d.logo_url, ends_at: iso(d.expires_at) };
  }, { rawBody: true });
  on('POST', '/api/orgs', async ({ session, body, res }) => {
    withToken(individual(session));
    const key = String(body.key || '');
    if (!/^[\w.-]{8,120}$/.test(key)) throw bad('Making an organization needs a key, so it is made once.');
    const input = { org_id: String(body.org_id || '').trim().toLowerCase(), name: String(body.name || '').trim(), handle: String(body.handle || '').trim().toLowerCase(), ...(body.logo_id ? { logo_id: String(body.logo_id) } : {}) };
    if (!orgs.ORG_ID.test(input.org_id)) throw bad('An organization’s id is 3 to 30 lowercase letters, numbers, hyphens or underscores.');
    if (!links.HANDLE.test(input.handle)) throw bad('A handle is 3 to 30 lowercase letters, numbers, hyphens or underscores.');
    if (!input.name || input.name.length > 100) throw bad('Give it a name of 1 to 100 characters.');
    const d = await orgs.ask(session, 'POST', '/orgs', { json: input, key, timeout: 60000 }).catch((e) => { throw onField(e); });
    people.choose(session.account, 'organization');
    orgs.mineChanged(session.account.uuid);
    activity.log(input.org_id, { uuid: d.work_account.uuid, id: d.work_account.id, name: nameOf(session) }, 'org.made', `${nameOf(session)} made ${input.name} in Beetle.`);
    res.statusCode = 201;
    return { org: { org_id: d.org.org_id, name: d.org.name, logo_url: d.org.logo_url || null }, work_account: { id: d.work_account.id, uuid: d.work_account.uuid }, next: nextFor(d.work_account.id) };
  });
  on('GET', '/api/orgs/making', async ({ session, query }) => {
    const d = await orgs.ask(withToken(individual(session)), 'GET', `/creations/status?key=${encodeURIComponent(String(query.key || ''))}`);
    if (d.status !== 'complete') return { state: d.status === 'pending' ? 'pending' : 'none' };
    const o = (await orgs.mine(session, { now: true })).orgs.find((x) => x.org_id === d.org_id);
    return { state: 'complete', org: { org_id: d.org_id, name: o?.name || d.org_id, logo_url: o?.logo_url || null }, work_account: o?.work_account || null, next: o?.work_account ? nextFor(o.work_account.id) : null };
  });
  const inviteFor = async (session, which) => {
    const i = await orgs.invite(withToken(individual(session)), decoded(which));
    if (i.can_accept === false && i.status === 'pending') throw new HttpError(403, 'other_account', 'This invitation is for another account.', 'Use the account it was sent to.');
    if (i.status && i.status !== 'pending') throw links.isOver();
    return i;
  };
  on('GET', '/api/org-invites/:id', async ({ session, params }) => { const { can_accept, status, ...i } = await inviteFor(session, params.id); return i; });
  on('POST', '/api/org-invites/:id/accept', async ({ session, params }) => {
    const i = await inviteFor(session, params.id);
    const d = await orgs.ask(session, 'POST', `/invites/${encodeURIComponent(i.id)}/accept`, { json: {}, key: `beetle-accept-${i.id}-${session.account.uuid}` }).catch((e) => { throw e.code === 'conflict' && !/handle/i.test(e.message) ? links.isOver() : onField(e); });
    people.choose(session.account, 'organization');
    orgs.mineChanged(session.account.uuid);
    orgs.changed(i.org_id, 'members');
    return { org: { org_id: i.org_id, name: i.org_name, logo_url: i.logo_url }, work_account: { id: d.work_account.id, uuid: d.work_account.uuid }, next: nextFor(d.work_account.id) };
  });
  on('POST', '/api/org-invites/:id/decline', async ({ session, params }) => {
    const i = await inviteFor(session, params.id);
    await orgs.ask(session, 'POST', `/invites/${encodeURIComponent(i.id)}/decline`, { json: {} });
    orgs.mineChanged(session.account.uuid);
    orgs.changed(i.org_id, 'invites');
    return { ok: true };
  });
  on('GET', '/api/org-links/:token', ({ session, params, req }) => { slowly(req); return links.peek(session, params.token).catch((e) => { missed(req, e); throw e; }); }, { open: true });
  on('GET', '/api/org-links/:token/handle', ({ params, query, req }) => { slowly(req); return links.handleAt(params.token, query.handle); });
  on('POST', '/api/org-links/:token/join', async ({ session, params, body, req }) => {
    slowly(req);
    const got = await links.join(session, params.token, body).catch((e) => { missed(req, e); throw e; });
    people.choose(session.account, 'organization');
    return got;
  });
  on('DELETE', '/api/org-links/:token/join', ({ session, params }) => links.takeBack(session, params.token));

  // ---------- the organization ----------

  const overview = (session) => {
    const s = seen(session);
    const set = settings.get(s.org);
    const { rights: { make, ...rights }, use, guests } = set;
    return {
      org: { org_id: s.org, name: orgs.nameOf(s.org), logo_url: s.look.logo_url || null, made_at: iso(s.look.created_at), version: s.look.version ?? null },
      me: member(s.look.people[session.account.uuid] || { ...s.own, name: nameOf(session), pfp: session.account.pfp_url, joined_at: null }, s), can: may.can(session),
      ...(may.may(session, 'settings') ? { settings: { use, guests, rights: { ...rights, make } } } : {}),
      counts: {
        members: s.all ? s.people.length : null, teams: s.teams.length, silicons: specsOf(s.org).filter((x) => may.may(session, 'use', x)).length,
        guests: s.all ? specsOf(s.org).reduce((n, x) => n + (x.guests || []).length, 0) : null, waiting: may.may(session, 'invite') ? links.list(session).asked.length : 0,
      },
      ...(s.own.admin ? { apps_url: `${config.organizationsUrl}/?org=${s.org}&section=access` } : {}),
      admins_manage_teams: s.look.admins_manage_teams !== false, state: auth.blockedOf(session) ? 'blocked' : orgs.stateOf(session),
    };
  };
  on('GET', '/api/org', ({ session }) => { here(session); return overview(session); });
  on('PATCH', '/api/org', async ({ session, body }) => {
    const org = here(session);
    await may.fresh(session);
    may.need(session, 'settings');
    if (body.version !== undefined && body.version !== null && Number(body.version) !== orgs.look(org)?.version) throw new HttpError(409, 'changed', 'Somebody else changed it.', 'Read it again, then change it.');
    const patch = {};
    if (body.name !== undefined) { patch.name = String(body.name || '').trim(); if (!patch.name || patch.name.length > 100) throw bad('Give it a name of 1 to 100 characters.'); }
    if (body.logo_id !== undefined) { if (body.logo_id === null) patch.logo_url = ''; else patch.logo_id = String(body.logo_id); }
    if (body.admins_manage_teams !== undefined) {
      may.need(session, 'owners');
      const on = body.admins_manage_teams === true;
      patch.admin_team_permissions = { structure: true, members: true, admins: true, settings: true, ...orgs.look(org)?.team_permissions, enabled: on };
    }
    if (Object.keys(patch).length) await act(session, { action: 'update', ...patch }, { change: 'profile' });
    return overview(session);
  });
  on('PATCH', '/api/org/settings', async ({ session, body }) => {
    const org = here(session);
    await may.fresh(session);
    may.need(session, 'settings');
    const had = settings.get(org);
    const before = new Map(specsOf(org).map((spec) => [spec.handle, may.audience(spec)]));
    const look = orgs.look(org);
    for (const v of Object.values(body.rights || {})) { if (v?.teams) v.teams = uuids(v.teams).filter((t) => look?.teams?.[t]); if (v?.people) v.people = uuids(v.people).filter((p) => look?.people?.[p]); }
    const next = settings.change(org, body, { uuid: session.account.uuid, id: session.account.id, name: nameOf(session) });
    for (const spec of specsOf(org)) useChanged(spec, before.get(spec.handle));
    const words = { home: 'see the Home', usage: 'see usage', configure: 'change the Home', make: 'make silicons' };
    const names = (v) => [...v.teams.map((t) => look?.teams?.[t]?.name), ...v.people.map((p) => look?.people?.[p]?.name)].filter(Boolean).join(', ') || 'only owners and admins';
    if (body.use !== undefined && next.use !== had.use) activity.log(org, session.account, 'settings.use', `${nameOf(session)} set that silicons are for ${next.use === 'everyone' ? 'everyone' : 'who is chosen'}.`);
    if (body.guests !== undefined && next.guests !== had.guests) activity.log(org, session.account, 'settings.guests', `${nameOf(session)} set who may let guests in: ${{ admins: 'owners and admins', managers: 'whoever manages the silicon', everyone: 'everyone who can use it' }[next.guests]}.`);
    for (const r of Object.keys(body.rights || {})) if (JSON.stringify(next.rights[r]) !== JSON.stringify(had.rights[r])) activity.log(org, session.account, 'settings.rights', `${nameOf(session)} set who may ${words[r]}: ${names(next.rights[r])}.`, { right: r });
    orgs.changed(org, 'settings', { by: session.account.uuid });
    return { settings: { use: next.use, guests: next.guests, rights: next.rights } };
  });

  // ---------- members ----------

  on('GET', '/api/org/members', ({ session, query }) => {
    const s = seen(session);
    const q = String(query.q || '').trim().toLowerCase();
    const at = presence(session, s);
    const all = s.people.map((p) => member(p, s, at(p)));
    const rank = { owner: 0, admin: 1, member: 2 };
    const members = all.filter((m) => (!q || m.name.toLowerCase().includes(q) || m.id.includes(q)) && (!query.team || m.teams.some((t) => t.id === query.team)) && (!query.role || m.role === query.role))
      .sort((a, b) => rank[a.role] - rank[b.role] || a.name.localeCompare(b.name));
    return { members, all: s.all };
  });
  const personView = (session, which) => {
    const s = seen(session);
    const p = find(s, which);
    const mine = reach(session);
    const visible = !mine || mine.has(p.uuid);
    const self = p.uuid === session.account.uuid;
    const wide = s.own.admin || self;
    const days = activity.span({});
    return {
      ...member(p, s, presence(session, s)(p)), me: self,
      // What a silicon is called that they may not see themself isn't told.
      silicons: canUse(s.org, p).filter((x) => wide || may.may(session, 'use', silicons.load(x.handle))), ...(wide ? { rights: rightsOf(s.org, p, s) } : {}),
      ...(wide ? { sign_ins: signInsOf(p.uuid).map(open(session)), may_sign_out: mayEnd(session, p) } : {}),
      ...(visible ? { activity: activity.of(s.org, { ...days, may: (u) => u === p.uuid, who: () => ({}), nameOf: named }) } : {}),
    };
  };
  const named = (handle) => { try { return silicons.load(handle).displayName || handle; } catch { return handle; } };
  on('GET', '/api/org/members/:uuid', ({ session, params }) => personView(session, params.uuid));
  on('PATCH', '/api/org/members/:uuid', async ({ session, params, body }) => {
    const org = here(session);
    await may.fresh(session);
    const s = seen(session);
    const p = find(s, params.uuid);
    const only = ['teams', 'team_admin'];
    if (!may.may(session, 'members') && !(s.own.team_admin.length && Object.keys(body).every((k) => only.includes(k)))) throw may.refuse(session, 'members');
    const to = (action, more = {}) => act(session, { action, member: p.uuid, ...more }, { change: action.startsWith('team') ? 'teams' : 'members' });
    if (body.handle !== undefined && String(body.handle).toLowerCase() !== orgs.shortOf(p.id)) {
      const { handle, available, why } = links.handleIn(org, body.handle);
      if (!links.HANDLE.test(handle)) throw bad(why);
      if (!available) throw new HttpError(409, 'handle_taken', why);
      await to('member_rename', { handle });
      orgs.idChanged(org, p.uuid, `c:${handle}.${org}`);
    }
    if (body.admin !== undefined || body.manage_admins !== undefined) await to('admin_set', { admin: body.admin !== undefined ? body.admin === true : p.admin, ...(body.manage_admins !== undefined ? { manage_admins: body.manage_admins === true } : {}) });
    const inTeams = () => Object.values(orgs.look(org)?.teams || {}).filter((t) => t.members.includes(p.uuid));
    if (body.teams !== undefined) {
      const want = uuids(body.teams);
      const had = inTeams().map((t) => t.id);
      // A team admin decides about their own teams alone; the others stay as they are.
      const mine = (t) => s.own.admin || s.own.team_admin.includes(t);
      for (const t of want.filter((x) => !had.includes(x) && mine(x))) await to('team_member_add', { team: t });
      for (const t of had.filter((x) => !want.includes(x) && mine(x))) await to('team_member_remove', { team: t });
    }
    if (body.team_admin !== undefined) {
      const want = uuids(body.team_admin);
      for (const t of inTeams()) if (t.admins.includes(p.uuid) !== want.includes(t.id) && (s.own.admin || s.own.team_admin.includes(t.id))) await to('team_admin_set', { team: t.id, admin: want.includes(t.id) });
    }
    return personView(session, p.uuid);
  });
  const letUse = (session, params, on) => {
    const s = seen(session);
    const p = find(s, params.uuid);
    const spec = ofAn(silicons.need(session, 'who', params.h));
    const why = may.why({ id: p.id }, spec);
    const list = spec.use?.people || [];
    if (on ? !why : list.includes(p.uuid)) {
      setUse(session, spec, { use: { people: on ? [...list, p.uuid] : list.filter((x) => x !== p.uuid) } });
      activity.log(s.org, session.account, 'silicon.who', on ? `${nameOf(session)} let ${p.name} use ${spec.displayName || spec.id}.` : `${nameOf(session)} took ${spec.displayName || spec.id} back from ${p.name}.`, { person: p.uuid, name: p.name, silicon: spec.handle });
    } else if (!on && why) throw new HttpError(409, 'by_team_or_everyone', why === 'everyone' ? `${spec.displayName || spec.id} is for everyone.` : `${p.name} can use ${spec.displayName || spec.id} by ${why.startsWith('team:') ? `the team ${s.look.teams[why.slice(5)]?.name}` : 'their role'}.`, 'Change who can use it.', { why });
    return { silicons: canUse(s.org, p) };
  };
  on('PUT', '/api/org/members/:uuid/silicons/:h', async ({ session, params }) => { await may.fresh(session); return letUse(session, params, true); });
  on('DELETE', '/api/org/members/:uuid/silicons/:h', async ({ session, params }) => { await may.fresh(session); return letUse(session, params, false); });
  on('DELETE', '/api/org/members/:uuid', async ({ session, params }) => {
    const org = here(session);
    await may.fresh(session);
    may.need(session, 'members');
    const p = find(seen(session), params.uuid);
    if (p.uuid === session.account.uuid) throw bad('To go yourself, leave the organization.');
    await act(session, { action: 'member_remove', member: p.uuid }, { change: 'members' });
    await endAll(signInsOf(p.uuid), 'removed');
    dropped(org, p.uuid);
    return { ok: true };
  });

  // ---------- who is signed in ----------

  on('GET', '/api/org/members/:uuid/sign-ins', ({ session, params }) => {
    const p = find(seen(session), params.uuid);
    if (p.uuid !== session.account.uuid) may.need(session, 'security');
    return { items: signInsOf(p.uuid).map(open(session)), may_sign_out: mayEnd(session, p) };
  });
  const signOut = async (session, which, one) => {
    const org = here(session);
    if (which !== session.account.uuid) await may.fresh(session);
    const p = find(seen(session), which);
    if (!mayEnd(session, p)) throw cannotEnd(p);
    const list = signInsOf(p.uuid).filter((x) => !one || x.id === one);
    if (one && !list.length) throw notFound('That sign-in ended already.');
    const self = p.uuid === session.account.uuid;
    const ended = await endAll(list, self ? 'signed_out' : 'by_admin');
    if (ended) activity.log(org, session.account, 'signed_out', self ? `${nameOf(session)} signed themself out${one ? ' on one device' : ' everywhere'}.` : `${nameOf(session)} signed ${p.name} out${one ? ` on ${list[0].device.name || 'one device'}` : ' everywhere'}.`, { person: p.uuid, name: p.name });
    orgs.changed(org, 'members', { by: session.account.uuid });
    return { ok: true, ended };
  };
  on('DELETE', '/api/org/members/:uuid/sign-ins', ({ session, params }) => signOut(session, params.uuid));
  on('DELETE', '/api/org/members/:uuid/sign-ins/:id', ({ session, params }) => signOut(session, params.uuid, params.id));
  on('GET', '/api/org/sign-ins', ({ session }) => {
    here(session);
    may.need(session, 'security');
    const s = seen(session);
    return { people: s.people.map((p) => ({ uuid: p.uuid, id: p.id, name: p.name, pfp: realPhoto(p.pfp), role: roleOf(p), may_sign_out: mayEnd(session, p), items: signInsOf(p.uuid).map(open(session)) })).filter((p) => p.items.length).sort((a, b) => a.name.localeCompare(b.name)) };
  });
  on('DELETE', '/api/org/sign-ins', async ({ session }) => {
    const org = here(session);
    await may.fresh(session);
    may.need(session, 'owners');
    const all = auth.signIns().filter((x) => orgs.orgOf(x.account.id) === org && x.account.uuid !== session.account.uuid);
    const ended = await endAll(all, 'by_admin');
    activity.log(org, session.account, 'signed_out_all', `${nameOf(session)} signed everyone else out.`);
    orgs.changed(org, 'members', { by: session.account.uuid });
    return { ok: true, ended };
  });

  // ---------- teams ----------

  on('GET', '/api/org/teams', ({ session }) => { const s = seen(session); return { teams: s.teams.map((t) => teamView(s.org, t)).sort((a, b) => a.name.localeCompare(b.name)) }; });
  on('POST', '/api/org/teams', async ({ session, body, res }) => {
    const org = here(session);
    await may.fresh(session);
    may.need(session, 'teams');
    const d = await act(session, { action: 'team_create', name: String(body.name || '').trim(), description: String(body.description || '') }, { change: 'teams' });
    for (const m of uuids(body.members)) await act(session, { action: 'team_member_add', team: d.team, member: m }, { change: 'teams' });
    res.statusCode = 201;
    return teamView(org, orgs.look(org).teams[d.team]);
  });
  on('PATCH', '/api/org/teams/:id', async ({ session, params, body }) => {
    const org = here(session);
    await may.fresh(session);
    const { s, t } = teamOf(session, params.id);
    if (!may.may(session, 'teams') && !(s.own.team_admin.includes(t.id) && body.name === undefined && body.description === undefined)) throw may.refuse(session, 'teams');
    const to = (action, more) => act(session, { action, team: t.id, ...more }, { change: 'teams' });
    if (body.name !== undefined || body.description !== undefined) await to('team_update', { ...(body.name !== undefined ? { name: String(body.name).trim() } : {}), ...(body.description !== undefined ? { description: String(body.description) } : {}) });
    for (const m of uuids(body.add).filter((x) => !t.members.includes(x))) await to('team_member_add', { member: m });
    for (const m of uuids(body.remove).filter((x) => t.members.includes(x))) await to('team_member_remove', { member: m });
    if (body.admins !== undefined) {
      const want = uuids(body.admins);
      const cur = orgs.look(org).teams[t.id];
      for (const m of cur.members) if (cur.admins.includes(m) !== want.includes(m)) await to('team_admin_set', { member: m, admin: want.includes(m) });
    }
    return teamView(org, orgs.look(org).teams[t.id]);
  });
  on('DELETE', '/api/org/teams/:id', async ({ session, params }) => {
    const org = here(session);
    await may.fresh(session);
    may.need(session, 'teams');
    const { t } = teamOf(session, params.id);
    const its = specsOf(org).filter((x) => x.use?.teams?.includes(t.id));
    const before = new Map(its.map((x) => [x.handle, may.audience(x)]));
    const alone = its.filter((x) => may.useOf(x) === 'chosen' && x.use.teams.length === 1 && !(x.use.people || []).length).map((x) => x.handle);
    await act(session, { action: 'team_delete', team: t.id }, { change: 'teams' });
    for (const x of its) { x.use.teams = x.use.teams.filter((y) => y !== t.id); silicons.save(x); useChanged(x, before.get(x.handle)); }
    settings.forget(org, t.id);
    return { ok: true, silicons: alone };
  });

  // ---------- invitations and links ----------

  const inviteView = (s, i) => ({
    id: i.id, org_id: s.org, org_name: orgs.nameOf(s.org), logo_url: s.look.logo_url || null, handle: i.handle, teams: (i.teams || []).map((t) => s.look.teams[t]?.name || t), by: { name: s.look.people[i.invited_by]?.name || null },
    ends_at: iso(i.expires_at), url: `${config.publicUrl}/#/org/invite/${i.id}`, to: i.target, status: i.status === 'pending' && i.expires_at * 1000 <= Date.now() ? 'expired' : i.status, admin: !!i.admin, sent_at: iso(i.created_at),
  });
  // Somebody who is signed in here hears that an invitation waits for them, or doesn't any more.
  const invited = (to) => { const s = auth.signIns().find((x) => x.account.id === to); if (s) orgs.mineChanged(s.account.uuid); };
  on('GET', '/api/org/invites', async ({ session, origin }) => {
    here(session);
    may.need(session, 'invite');
    const v = await orgs.view(session);
    const s = seen(session);
    const old = Date.now() / 1000 - 30 * 86400;
    return { invites: (v.invites || []).filter((i) => i.status !== 'accepted' && i.created_at > old).map((i) => inviteView(s, i)).sort((a, b) => String(b.sent_at).localeCompare(a.sent_at)), ...links.list(session, origin) };
  });
  on('POST', '/api/org/invites', async ({ session, body }) => {
    here(session);
    await may.fresh(session);
    may.need(session, 'invite');
    const key = String(body.key || id(8)).replace(/[^\w.-]/g, '').slice(0, 100);
    const list = Array.isArray(body.people) ? body.people : [];
    if (!list.length || list.length > 20) throw bad('Invite 1 to 20 people at a time.');
    const results = [];
    for (const [n, one] of list.entries()) {
      const to = String(one?.to || '').trim().toLowerCase();
      const handle = String(one?.handle || to.replace(/^c:/, '').split('@')[0].replace(/[^a-z0-9_-]/g, '-')).toLowerCase();
      try {
        if (!links.HANDLE.test(handle)) throw bad('A handle is 3 to 30 lowercase letters, numbers, hyphens or underscores.');
        guard.take(session, 'invites');
        const d = await act(session, { action: 'invite', target: to, handle, teams: uuids(one.teams), ...(one.admin === true ? { admin: true } : {}) }, { key: `beetle-invite-${key}-${n}`, change: 'invites' });
        const i = (d.invites || []).find((x) => x.id === d.invite);
        invited(to);
        results.push({ to, ok: true, invite: i ? inviteView(seen(session), i) : { id: d.invite, handle } });
      } catch (e) {
        if (!(e instanceof HttpError) || e.status === 503 || e.code === 'organizations_sign_in') throw e;
        results.push({ to, ok: false, error: { code: e.code, message: e.message, hint: e.hint } });
      }
    }
    return { results };
  });
  on('POST', '/api/org/invites/:id/again', async ({ session, params }) => {
    here(session);
    await may.fresh(session);
    may.need(session, 'invite');
    const d = await act(session, { action: 'invite_resend', invite: decoded(params.id) }, { change: 'invites' });
    return { invite: inviteView(seen(session), (d.invites || []).find((x) => x.id === decoded(params.id))) };
  });
  on('DELETE', '/api/org/invites/:id', async ({ session, params }) => {
    here(session);
    await may.fresh(session);
    may.need(session, 'invite');
    await act(session, { action: 'invite_cancel', invite: decoded(params.id) }, { change: 'invites' });
    return { ok: true };
  });
  on('POST', '/api/org/links', async ({ session, body, origin, res }) => { here(session); const l = await links.make(session, body, origin); res.statusCode = 201; return l; });
  on('PATCH', '/api/org/links/:id', ({ session, params, body, origin }) => { here(session); return links.change(session, params.id, body, origin); });
  on('POST', '/api/org/asked/:id', ({ session, params, body }) => {
    here(session);
    if (!['yes', 'no'].includes(body.answer)) throw bad('Answer yes or no.');
    return links.answer(session, params.id, body.answer === 'yes');
  });

  // ---------- silicons ----------

  on('GET', '/api/org/silicons', async ({ session }) => {
    const org = here(session);
    const wide = may.may(session, 'settings');
    const list = specsOf(org).filter((x) => may.may(session, 'use', x)).map((x) => ({ ...silicons.view(x, sup.status(x.handle), session), ...(may.may(session, 'who', x) ? { use: { who: x.use?.who ?? null, teams: x.use?.teams || [], people: x.use?.people || [] }, for: whoWords(org, x), guests_count: (x.guests || []).length } : {}) }));
    const here_ = new Set(silicons.all().map((x) => x.uuid));
    const elsewhere = wide ? Object.values(orgs.look(org)?.people || {}).filter((p) => p.kind === 'silicon' && !here_.has(p.uuid)).map((p) => ({ uuid: p.uuid, id: p.id, name: p.name, pfp: realPhoto(p.pfp) })) : undefined;
    return { silicons: list, ...(elsewhere ? { elsewhere } : {}) };
  });
  on('POST', '/api/org/silicons/bring', async (ctx) => {
    const org = here(ctx.session);
    may.need(ctx.session, 'bring');
    const p = orgs.look(org)?.people?.[String(ctx.body.uuid || '')];
    if (!p || p.kind !== 'silicon') throw notFound('That silicon isn’t in the organization any more.');
    return bring(ctx.session, p);
  });
  on('POST', '/api/org/silicon-requests', ({ session, body }) => { here(session); return requests.askAsPerson(session, body); });
  on('GET', '/api/silicons/:h/who', ({ session, params }) => whoView(session, ofAn(silicons.need(session, 'who', params.h))));
  on('PUT', '/api/silicons/:h/who', async ({ session, params, body }) => {
    await may.fresh(session);
    const spec = ofAn(silicons.need(session, 'who', params.h));
    const was = JSON.stringify(spec.use);
    const openWas = spec.open === true;
    const lost = setUse(session, spec, body);
    const org = here(session);
    if (JSON.stringify(spec.use) !== was) activity.log(org, session.account, 'silicon.who', `${nameOf(session)} set who can use ${spec.displayName || spec.id}: ${whoWords(org, spec)}.`, { silicon: spec.handle });
    if ((spec.open === true) !== openWas) activity.log(org, session.account, 'silicon.open', spec.open ? `${nameOf(session)} let anyone write to ${spec.displayName || spec.id}.` : `${nameOf(session)} closed ${spec.displayName || spec.id} to people who weren’t let in.`, { silicon: spec.handle });
    return { ...whoView(session, spec), lost };
  });

  // ---------- guests ----------

  on('GET', '/api/org/guests', ({ session }) => {
    const org = here(session);
    const wide = may.may(session, 'settings');
    const mine = specsOf(org).filter((x) => wide || may.may(session, 'manage', x));
    if (!wide && !mine.length) throw may.refuse(session, 'settings');
    return { guests: mine.flatMap((x) => social.guestsOf(x).map((g) => ({ id: g.id, name: g.name, pfp: g.pfp, silicon: short(x), by: g.by || null, since: g.since }))).sort((a, b) => String(b.since).localeCompare(String(a.since))) };
  });
  on('DELETE', '/api/org/guests/:id', async ({ session, params, query, origin }) => {
    const org = here(session);
    await may.fresh(session);
    const who = decoded(params.id);
    const its = specsOf(org).filter((x) => (x.guests || []).includes(who) && (!query.silicon || x.handle === query.silicon));
    if (!its.length) throw notFound('They aren’t a guest any more.');
    for (const x of its) { if (!social.mayTakeOut(session, x, who)) throw may.refuse(session, 'guests', x); }
    for (const x of its) social.removeGuest(session, x, who, origin);
    return { ok: true };
  });

  // ---------- activity and the log ----------

  on('GET', '/api/org/activity', ({ session, query }) => {
    const s = seen(session);
    const mine = reach(session);
    const team = query.team ? s.look.teams[query.team] : null;
    if (query.team && !team) throw notFound('That team isn’t there any more.');
    const allowed = (u) => (!mine || mine.has(u)) && (!query.person || u === query.person) && (!team || team.members.includes(u));
    const who = (uuid, was) => { const p = s.look.people[uuid] || orgs.left(s.org, uuid); return { id: p?.id || was, name: p?.name || was, pfp: realPhoto(p?.pfp) }; };
    const days = activity.span(query);
    return { ...days, ...activity.of(s.org, { ...days, may: allowed, who, nameOf: named }) };
  });
  // Beetle's own lines and Silicon Organizations', as one list, newest first. `before` is where the page before it ended.
  async function logPage(session, query, limit) {
    const s = seen(session);
    // A member reads what is there about themself, without who did it: nobody else's, and not the whole list.
    const me = session.account.uuid;
    const themself = !s.own.admin && !s.own.team_admin.length;
    if (themself && query.person !== me) throw may.refuse(session, 'activity');
    const mine = reach(session);
    const team = query.team ? s.look.teams[query.team]?.members || [] : null;
    const about = (e, ok) => ok(e.by?.uuid) || ok(e.about?.person);
    const allowed = (e) => (!mine || about(e, (u) => mine.has(u))) && (!query.person || about(e, (u) => u === query.person)) && (!team || about(e, (u) => team.includes(u)) || e.about?.team === query.team);
    const [ours, theirs] = String(query.before || '').split('~');
    const own = ours === 'end' ? [] : activity.logged(s.org, { before: ours || undefined, limit, may: allowed }).map((e) => ({ ...e, from: 'beetle' }));
    let missing;
    let refused = false;
    let other = [];
    let more = false;
    if (theirs !== 'end') {
      const q = new URLSearchParams({ order: 'desc', limit: String(limit), ...(theirs ? { before: theirs } : {}), ...(query.person ? { member: query.person } : {}), ...(query.team ? { team: query.team } : {}) });
      try { const d = await orgs.ask(session, 'GET', `/orgs/${s.org}/logs?${q}`); const twice = activity.already(s.org, allowed); other = (d.events || []).map((e) => ({ ...activity.fromOrganizations(s.org, e), twice: twice(e) })); more = d.has_more; } catch (e) {
        refused = themself && e.status === 403;                // Organizations shows its own list to admins alone
        if (!(e instanceof HttpError) || !(refused || ['organizations_unavailable', 'organizations_sign_in'].includes(e.code))) throw e;
        missing = 'organizations';
      }
    }
    const items = [...own, ...other].sort((a, b) => b.at.localeCompare(a.at)).slice(0, limit);
    const lastOwn = items.filter((e) => e.from === 'beetle').at(-1)?.id || ours;
    const lastOther = items.filter((e) => e.from !== 'beetle').at(-1)?.id.slice(1) || theirs;
    const ownLeft = own.length === limit || own.some((e) => !items.includes(e));
    const otherLeft = more || other.some((e) => !items.includes(e));
    // What is in both lists is left out only here: where a page ends goes by everything that was read.
    return { items: items.filter((e) => !e.twice).map(({ twice, ...e }) => (themself ? activity.forThem(s.org, e, me) : e)), before: ownLeft || otherLeft ? `${ownLeft ? lastOwn || '' : 'end'}~${otherLeft ? lastOther || '' : 'end'}` : null, ...(missing ? { missing } : {}), ...(refused ? { why: 'admins_only' } : {}) };
  }
  on('GET', '/api/org/log', ({ session, query }) => { here(session); return logPage(session, query, Math.min(200, Math.max(1, Number(query.limit) || 100))); });
  on('GET', '/api/org/log.csv', async ({ session, query, res }) => {
    const org = here(session);
    const all = [];
    let before = '';
    for (let i = 0; i < 50; i += 1) { const p = await logPage(session, { ...query, before }, 200); all.push(...p.items); before = p.before; if (!before) break; }
    // A cell that begins like a formula is text in a spreadsheet, not one.
    const cell = (v) => `"${String(v ?? '').replace(/^([=+\-@\t\r])/, "'$1").replace(/"/g, '""')}"`;
    const text = ['when,who,id,what,text,from', ...all.map((e) => [e.at, e.by?.name, e.by?.id, e.what, e.text, e.from].map(cell).join(','))].join('\n');
    res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${org}-log-${now().slice(0, 10)}.csv"`, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    res.end(`\ufeff${text}\n`);
  }, { raw: true });

  // ---------- owners, and leaving ----------

  const ownersView = async (session) => {
    const v = await orgs.view(session);
    const s = seen(session);
    const person = (uuid) => { const p = s.look.people[uuid]; return p ? member(p, s) : { uuid, name: orgs.left(s.org, uuid)?.name || 'Somebody who left' }; };
    return {
      owners: s.people.filter((p) => p.owner).map((p) => member(p, s)),
      offers: (v.owner_offers || []).filter((o) => o.status === 'pending').map((o) => ({ id: o.id, to: person(o.member), by: person(o.offered_by), at: iso(o.created_at), mine: o.member === session.account.uuid })),
      votes: (v.votes || []).filter((x) => x.status === 'open').map((x) => ({ id: x.id, about: person(x.target), by: person(x.started_by), yes: Object.entries(x.ballots).filter(([, y]) => y).map(([u]) => u), no: Object.entries(x.ballots).filter(([, y]) => !y).map(([u]) => u), needed: Math.ceil((x.electorate.length * 3) / 4), of: x.electorate.length, also_remove: x.also_remove, ends_at: iso(x.expires_at), mine: x.started_by === session.account.uuid })),
    };
  };
  on('GET', '/api/org/owners', async ({ session }) => {
    here(session);
    const v = await ownersView(session);
    if (!may.may(session, 'owners') && !v.offers.some((o) => o.mine)) throw may.refuse(session, 'owners');
    return may.may(session, 'owners') ? v : { ...v, offers: v.offers.filter((o) => o.mine), votes: [] };
  });
  on('POST', '/api/org/owners', async ({ session, body, req, res, secure }) => {
    const org = here(session);
    await may.fresh(session);
    const DO = {
      offer: { action: 'owner_offer', member: body.person }, accept: { action: 'owner_accept', offer: body.id }, decline: { action: 'owner_decline', offer: body.id }, step_down: { action: 'owner_step_down' },
      vote: { action: 'vote_start', member: body.person, also_remove: body.also_remove !== false }, yes: { action: 'vote_cast', vote: body.id, yes: true }, no: { action: 'vote_cast', vote: body.id, yes: false }, cancel: { action: 'vote_cancel', vote: body.id },
    };
    if (!Object.hasOwn(DO, body.do)) throw bad('Say what to do about ownership.');
    if (!['accept', 'decline'].includes(body.do)) may.need(session, 'owners');
    const were = Object.values(orgs.look(org)?.people || {}).filter((p) => p.owner);
    await act(session, DO[body.do], { change: 'owners' });
    // A vote that passed may have taken somebody out of the organization as well.
    for (const p of were) if (!orgs.look(org)?.people?.[p.uuid]) { await endAll(signInsOf(p.uuid), 'removed'); dropped(org, p.uuid); }
    if (body.do === 'offer') for (const fn of offered) fn(org, body.person, session.account);
    return may.may(session, 'owners') ? ownersView(session) : { owners: seen(session).people.filter((p) => p.owner).map((p) => member(p, seen(session))), offers: [], votes: [] };
  });
  on('POST', '/api/org/leave', async ({ session, body, req, res, secure }) => {
    const org = here(session);
    await may.fresh(session);
    if (String(body.handle || '').trim().toLowerCase().replace(/^c:/, '').split('.')[0] !== orgs.shortOf(session.account.id)) throw bad('Type your handle to leave.');
    const { uuid } = session.account;
    await act(session, { action: 'leave' });
    const others = signInsOf(uuid).filter((x) => x.sid !== session.sid);
    const out = auth.logout(req, res, { secure, why: 'left' });
    await endAll(others, 'left');
    dropped(org, uuid);
    orgs.changed(org, 'members');
    return out;
  });
}
const offered = new Set();
// fn(org, uuid, by): ownership was offered to somebody.
export const onOffered = (fn) => offered.add(fn);

// ---------- guessing a link ----------

const TRIES = 30;
const misses = new Map();                  // address -> { n, since }
const from = (req) => String(req.headers['x-real-ip'] || String(req.headers['x-forwarded-for'] || '').split(',').pop().trim() || req.socket?.remoteAddress || '');
function slowly(req) {
  const m = misses.get(from(req));
  if (m && Date.now() - m.since > 3600000) misses.delete(from(req)); else if (m && m.n >= TRIES) throw new HttpError(429, 'too_many', 'Too many links that don’t work were tried from here.', 'Try again in an hour.', { again_at: new Date(m.since + 3600000).toISOString() });
}
function missed(req, e) {
  if (e.code !== 'link_over') return;
  const m = misses.get(from(req)) || { n: 0, since: Date.now() };
  m.n += 1;
  if (misses.size > 10000) misses.clear();
  misses.set(from(req), m);
}
export const sayNoMore = { slowly, missed };
