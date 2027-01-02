// Links that let people into an organization, and who asks to come in by one. Silicon Organizations has only invitations to one
// person. So a link lets somebody in by inviting exactly them with its maker's own sign-in, and accepting with theirs: it can do
// nothing its maker couldn't do by hand, and it ends by itself when they leave or may not invite any more. Where it asks first, or
// its maker is signed in nowhere, people wait, and are let in with the sign-in of whoever says yes.
//
//   data/org-links.json   { links: [{ id, token, org, by: { uuid, id, name }, teams: [], ask, max, used, ends_at, off, made_at, joined: [{ uuid, at }] }],
//     asked: [{ id, link, org, who: { uuid, id, name, pfp }, handle, note, teams, at }],
//     no: [{ link, uuid, at }] }      mode 600: the tokens let people in
//
// `no`: who asked and wasn't let in, until they closed that or 30 days are over. Only that it was a no: not who said it, nor why.
import path from 'node:path';
import * as auth from './auth.js';
import { config } from './config.js';
import * as activity from './org-activity.js';
import * as may from './may.js';
import * as orgs from './orgs.js';
import * as guard from './trust-guard.js';
import { HttpError, bad, id, notFound, now, readJson, realPhoto, writeJson } from './util.js';

const file = path.join(config.dataDir, 'org-links.json');
const read = () => { const d = readJson(file, {}) || {}; return { links: Array.isArray(d.links) ? d.links : [], asked: Array.isArray(d.asked) ? d.asked : [], no: Array.isArray(d.no) ? d.no : [] }; };
const DAY = 86400000;
const KEEP = 30 * DAY;                     // an ended link is shown this long
const WAITING = 200;                       // who may wait for one organization
function write(d) {
  const old = Date.now() - KEEP;
  d.links = d.links.filter((l) => !(l.off && Date.parse(l.off_at || l.made_at) < old) && !(l.ends_at && Date.parse(l.ends_at) < old));
  d.no = d.no.filter((x) => !(Date.parse(x.at) < old) && d.links.some((l) => l.id === x.link));
  writeJson(file, d);
}
const toldNo = (d, l, uuid) => d.no.some((x) => x.link === l.id && x.uuid === uuid && Date.parse(x.at) > Date.now() - KEEP);
const withoutNo = (d, l, uuid) => d.no.filter((x) => !(x.link === l.id && x.uuid === uuid));
export const HANDLE = /^[a-z0-9_-]{3,30}$/;
const TOKEN = /^[a-f0-9]{40}$/;
export const isOver = () => new HttpError(410, 'link_over', 'This link doesn’t work any more.', 'Ask whoever sent it for a new one.');
const urlOf = (origin, token) => `${config.publicUrl || origin || ''}/#/org/join/${token}`;

// ---------- what a link is now ----------

// Whether this person may still let people into these teams (none: the organization alone).
function mayLetIn(org, uuid, teams) {
  const p = orgs.person(org, uuid);
  return !!p && (p.admin || (teams.length > 0 && teams.every((t) => p.team_admin.includes(t))));
}
// The newest sign-in of somebody that can ask Organizations something.
export const signInOf = (uuid) => auth.signIns().filter((s) => s.account.uuid === uuid && auth.hasApp(s, orgs.APP) && !auth.blockedOf(s)).pop() || null;
function stateOf(l, at = Date.now()) {
  if (l.off) return { state: 'off', why: 'off' };
  if (l.ends_at && Date.parse(l.ends_at) <= at) return { state: 'over', why: 'ended' };
  if (l.max && l.used >= l.max) return { state: 'over', why: 'used_up' };
  if (!mayLetIn(l.org, l.by.uuid, l.teams)) return { state: 'off', why: 'maker' };
  return l.ask || signInOf(l.by.uuid) ? { state: 'on' } : { state: 'by_hand', why: 'maker_signed_out' };
}
const teamsOf = (org, ids) => ids.map((t) => ({ id: t, name: orgs.look(org)?.teams?.[t]?.name || t }));
const shown = (l, origin) => ({
  id: l.id, url: urlOf(origin, l.token), teams: teamsOf(l.org, l.teams), by: { uuid: l.by.uuid, id: l.by.id, name: l.by.name }, ask: !!l.ask, max: l.max || null, used: l.used || 0,
  ends_at: l.ends_at || null, ...stateOf(l), made_at: l.made_at,
});
const waiting = (r) => ({ id: r.id, who: { id: r.who.id, name: r.who.name, pfp: realPhoto(r.who.pfp) }, handle: r.handle, note: r.note || '', teams: teamsOf(r.org, r.teams || []), at: r.at, link: r.link });

// Who waits, and which links there are, as far as this person looks after them: everything for an admin, their own teams' for a team admin.
function mine(session, teams) { const p = orgs.person(may.orgIn(may.keyOf(session)), session.account.uuid); return !!p && (p.admin || (teams.length > 0 && teams.every((t) => p.team_admin.includes(t)))); }
export function list(session, origin) {
  const org = may.orgIn(may.keyOf(session));
  const d = read();
  return {
    links: d.links.filter((l) => l.org === org && (l.by.uuid === session.account.uuid || mine(session, l.teams))).map((l) => shown(l, origin)).reverse(),
    asked: d.asked.filter((r) => r.org === org && mine(session, r.teams || [])).map(waiting),
  };
}
export const waitingIn = (org) => read().asked.filter((r) => r.org === org).length;

// ---------- made and changed ----------

// What is chosen for a link, here and for one silicon's (social.js): { ends_at, max, ask }.
export function choices(body, had = {}) {
  const out = { ends_at: had.ends_at ?? null, max: had.max ?? null, ask: !!had.ask };
  if (body.ends_at !== undefined) {
    const at = body.ends_at === null ? null : Date.parse(body.ends_at);
    if (at !== null && !(at > Date.now() && at <= Date.now() + 91 * DAY)) throw bad('A link ends within 90 days.');
    out.ends_at = at === null ? null : new Date(at).toISOString();
  }
  if (body.max !== undefined) {
    if (body.max !== null && !(Number.isInteger(body.max) && body.max >= 1 && body.max <= 10000)) throw bad('Say how many people it is for, or leave it open.');
    out.max = body.max;
  }
  if (body.ask !== undefined) out.ask = body.ask === true;
  return out;
}
function readTeams(session, teams) {
  const org = may.orgIn(may.keyOf(session));
  const ids = [...new Set((Array.isArray(teams) ? teams : []).map((t) => String(t?.id || t)))];
  for (const t of ids) if (!orgs.look(org)?.teams?.[t]) throw notFound('That team isn’t there any more.');
  if (!mayLetIn(org, session.account.uuid, ids)) throw new HttpError(403, 'no_right', ids.length ? 'You can invite people only into the teams you look after.' : 'Choose at least one of the teams you look after.', undefined, { right: 'invite' });
  return ids;
}
const me = (session) => ({ uuid: session.account.uuid, id: session.account.id, name: session.account.display_name || session.account.id });
export async function make(session, body, origin) {
  await may.fresh(session);
  may.need(session, 'invite');
  if (!auth.hasApp(session, orgs.APP)) throw orgs.signInAgain();
  const org = may.orgIn(may.keyOf(session));
  const week = body.ends_at === undefined ? { ends_at: new Date(Date.now() + 7 * DAY).toISOString() } : {};
  const l = { id: id(6), token: id(20), org, by: me(session), teams: readTeams(session, body.teams), ...choices({ ...body, ...week }), used: 0, off: false, made_at: now(), joined: [] };
  const d = read();
  guard.take(session, 'links');
  d.links.push(l);
  write(d);
  activity.log(org, session.account, 'link.made', `${l.by.name} made a link that lets people in${l.teams.length ? ` to ${teamsOf(org, l.teams).map((t) => t.name).join(', ')}` : ''}.`, { link: l.id });
  orgs.changed(org, 'invites', { by: session.account.uuid });
  return shown(l, origin);
}
export async function change(session, which, body, origin) {
  await may.fresh(session);
  const org = may.orgIn(may.keyOf(session));
  const d = read();
  const l = d.links.find((x) => x.id === which && x.org === org);
  if (!l) throw notFound('That link isn’t there any more.');
  if (l.by.uuid !== session.account.uuid) may.need(session, 'settings'); else may.need(session, 'invite');
  const name = session.account.display_name || session.account.id;
  if (body.teams !== undefined) l.teams = readTeams(session, body.teams);
  Object.assign(l, choices(body, l));
  if (body.off !== undefined) { l.off = body.off === true; l.off_at = l.off ? now() : null; }
  // A new address, and its maker is who made it new. The old address stops.
  if (body.renew === true) {
    readTeams(session, l.teams);
    Object.assign(l, { token: id(20), by: me(session), used: 0, off: false, off_at: null, joined: [], made_at: now(), ...(body.ends_at === undefined ? { ends_at: new Date(Date.now() + 7 * DAY).toISOString() } : {}) });
  }
  write(d);
  activity.log(org, session.account, body.renew ? 'link.renewed' : l.off ? 'link.off' : 'link.changed', body.renew ? `${name} made a link new.` : l.off ? `${name} switched a link off.` : `${name} changed a link.`, { link: l.id });
  orgs.changed(org, 'invites', { by: session.account.uuid });
  return shown(l, origin);
}
// Somebody is out: what they made lets nobody in any more, and they don't wait for anything.
export function forget(org, uuid) {
  const d = read();
  const n = JSON.stringify(d);
  for (const l of d.links) if (l.org === org && l.by.uuid === uuid && !l.off) Object.assign(l, { off: true, off_at: now() });
  if (JSON.stringify(d) !== n) write(d);
}

// Whoever asked to come in and goes from Beetle waits no more. Answers the names they gave.
export function forgetAsked({ uuid, id: who }) {
  const d = read();
  const theirs = d.asked.filter((r) => r.who.uuid === uuid || r.who.id === who);
  const no = d.no.filter((x) => x.uuid !== uuid);
  if (theirs.length || no.length !== d.no.length) { d.asked = d.asked.filter((r) => !theirs.includes(r)); d.no = no; write(d); }
  return theirs.map((r) => r.who.name);
}
// Somebody of whom nothing may stay (org-forget.js): the links they made go, and that they came in by one.
export function forgetPerson({ uuid }) {
  const d = read();
  const was = JSON.stringify(d);
  const theirs = d.links.filter((l) => l.by.uuid === uuid);
  d.links = d.links.filter((l) => !theirs.includes(l));
  for (const l of d.links) if (l.joined) l.joined = l.joined.filter((j) => j.uuid !== uuid);
  if (JSON.stringify(d) !== was) write(d);
  return theirs.map((l) => l.by.name);
}

// ---------- who opens one ----------

// `uuid`: who wasn't let in by it sees that, also when it ended meanwhile.
function linkFor(token, uuid = null) {
  if (!TOKEN.test(String(token || ''))) throw isOver();
  const d = read();
  const l = d.links.find((x) => x.token === token);
  if (!l || (['off', 'over'].includes(stateOf(l).state) && !(uuid && toldNo(d, l, uuid)))) throw isOver();
  return { d, l };
}
// What a link is known to be for, whoever asks, signed in or not.
export async function peek(session, token) {
  const { d, l } = linkFor(token, session?.account.uuid);
  const look = orgs.look(l.org);
  let mineIn = null;
  if (session) {
    const { account } = session;
    const state = orgs.orgOf(account.id) === l.org ? 'member' : orgs.orgOf(account.id) ? 'individual_only'
      : (await orgs.mine(session).catch(() => ({ orgs: [] }))).orgs.some((o) => o.org_id === l.org) ? 'member' : d.asked.some((r) => r.org === l.org && r.who.uuid === account.uuid) ? 'asked' : toldNo(d, l, account.uuid) ? 'no' : 'new';
    mineIn = { id: account.id, state, handle: d.asked.find((r) => r.org === l.org && r.who.uuid === account.uuid)?.handle || orgs.shortOf(account.id).toLowerCase(), ...(state === 'new' && !auth.hasApp(session, orgs.APP) ? { sign_in: '/auth/start?again=1' } : {}) };
  }
  return {
    org: { org_id: l.org, name: orgs.nameOf(l.org), logo_url: look?.logo_url || null }, by: { name: l.by.name, pfp: realPhoto(look?.people?.[l.by.uuid]?.pfp) },
    teams: teamsOf(l.org, l.teams).map((t) => t.name), ask: !!l.ask || stateOf(l).state === 'by_hand', ends_at: l.ends_at || null, me: mineIn,
  };
}
// Whether a handle is free in an organization, as far as Beetle knows. People and silicons share them.
export function handleIn(org, typed) {
  const handle = String(typed || '').trim().toLowerCase();
  if (!HANDLE.test(handle)) return { handle, available: false, why: 'Use 3 to 30 lowercase letters, numbers, hyphens or underscores.' };
  const taken = Object.values(orgs.look(org)?.people || {}).some((p) => orgs.shortOf(p.id) === handle) || read().asked.some((r) => r.org === org && r.handle === handle);
  return taken ? { handle, available: false, why: `${handle} is taken.` } : { handle, available: true };
}
export const handleAt = (token, typed) => handleIn(linkFor(token).l.org, typed);

const taken = (e) => (e.code === 'conflict' && /handle/i.test(e.message) ? new HttpError(409, 'handle_taken', 'That handle is taken. Choose another one.') : e);
export const welcome = (session, org, work) => ({ state: 'in', org: { org_id: org, name: orgs.nameOf(org), logo_url: orgs.look(org)?.logo_url || null }, work_account: work ? { id: work.id, uuid: work.uuid } : null, next: `/auth/start?add=1&want=${encodeURIComponent(work?.id || '')}` });
// Both halves: invited with `by`'s sign-in, accepted with theirs when it is here. Answers the work account, or null when the invitation waits for them.
async function bringIn(by, theirs, { who, handle, teams, key }) {
  let had = null;                          // somebody invited them already: that invitation is the one they accept
  const d = await orgs.act(by, { action: 'invite', target: who.id, handle, teams }, { key, change: 'invites' }).catch(async (e) => {
    had = e.code === 'conflict' ? (await orgs.view(by).catch(() => null))?.invites?.find((i) => i.status === 'pending' && i.expires_at * 1000 > Date.now() && (i.target === who.id || i.target_uuid === who.uuid)) : null;
    if (!had) throw taken(e);
    return { invite: had.id };
  });
  if (!theirs) return null;
  try {
    const got = await orgs.ask(theirs, 'POST', `/invites/${encodeURIComponent(d.invite)}/accept`, { json: {}, key: `${key}-yes` });
    orgs.mineChanged(theirs.account.uuid);
    await orgs.view(by).catch(() => {});
    return got.work_account || { id: `c:${handle}.${orgs.orgOf(by.account.id)}`, uuid: null };
  } catch (e) {
    // They can't accept it now: no invitation is left behind that nobody knows of.
    if (!had) await orgs.act(by, { action: 'invite_cancel', invite: d.invite }, { change: 'invites' }).catch(() => {});
    throw taken(e);
  }
}
const coming = new Map();                  // link id -> how many are on their way in, so a last place is given once
export async function join(session, token, { handle: typed, note } = {}) {
  const { d, l } = linkFor(token);
  const { account } = session;
  if (orgs.isWork(session)) throw new HttpError(403, 'individual_only', 'Links are for your individual account.', 'Use your individual account.');
  if (!auth.hasApp(session, orgs.APP)) throw orgs.signInAgain();
  if ((await orgs.mine(session, { now: true })).orgs.some((o) => o.org_id === l.org)) throw new HttpError(409, 'already_member', `You’re in ${orgs.nameOf(l.org)} already.`);
  const { handle, available, why } = handleIn(l.org, typed);
  if (!HANDLE.test(handle)) throw bad(why);
  const mineAlready = d.asked.find((r) => r.org === l.org && r.who.uuid === account.uuid);
  if (!available && mineAlready?.handle !== handle) throw new HttpError(409, 'handle_taken', why);
  const name = account.display_name || account.id;
  const by = signInOf(l.by.uuid);
  if (l.ask || !by) {
    const cur = read();
    cur.asked = cur.asked.filter((r) => !(r.org === l.org && r.who.uuid === account.uuid));
    if (cur.asked.filter((r) => r.org === l.org).length >= WAITING) throw new HttpError(429, 'too_many', 'A lot of people wait to come in already.', 'Try again later.');
    cur.asked.push({ id: id(6), link: l.id, org: l.org, who: { uuid: account.uuid, id: account.id, name, pfp: account.pfp_url || null }, handle, note: String(note || '').replace(/\s+/g, ' ').trim().slice(0, 200), teams: l.teams, at: now() });
    cur.no = withoutNo(cur, l, account.uuid);
    write(cur);
    orgs.changed(l.org, 'invites');
    for (const fn of askers) fn(l.org, cur.asked.at(-1));
    return { state: 'asked' };
  }
  const on = coming.get(l.id) || 0;
  if (l.max && l.used + on >= l.max) throw isOver();
  coming.set(l.id, on + 1);
  try {
    const work = await bringIn(by, session, { who: account, handle, teams: l.teams, key: `beetle-link-${l.id}-${account.uuid}-${id(4)}` });
    const cur = read();
    const link = cur.links.find((x) => x.id === l.id);
    if (link) { link.used = (link.used || 0) + 1; link.joined = [...(link.joined || []), { uuid: work.uuid, at: now() }].slice(-1000); }
    cur.asked = cur.asked.filter((r) => !(r.org === l.org && r.who.uuid === account.uuid));
    cur.no = withoutNo(cur, l, account.uuid);
    write(cur);
    activity.log(l.org, { uuid: work.uuid, id: work.id, name }, 'link.joined', `${name} came in by ${l.by.name}’s link.`, { person: work.uuid, who: account.id, name, link: l.id });
    orgs.changed(l.org, 'members');
    return welcome(session, l.org, work);
  } finally { if (coming.get(l.id) > 1) coming.set(l.id, coming.get(l.id) - 1); else coming.delete(l.id); }
}
// They ask no more, or have read that it was a no.
export function takeBack(session, token) {
  const d = read();
  const l = d.links.find((x) => x.token === token);
  const n = d.asked.length;
  d.asked = d.asked.filter((r) => !(r.who.uuid === session.account.uuid && (!l || r.org === l.org)));
  const no = l ? withoutNo(d, l, session.account.uuid) : d.no;
  const closed = no.length !== d.no.length;
  d.no = no;
  if (d.asked.length !== n || closed) write(d);
  if (d.asked.length !== n && l) orgs.changed(l.org, 'invites');
  return { ok: true };
}
const askers = new Set();
const answered = new Set();
// fn(org, request): somebody asks to come in. fn(org, request, yes, work): who asked was answered.
export const onAsked = (fn) => askers.add(fn);
// Whether this account of the organization is one of those who answer a request to come in.
export const mayAnswer = (id, r) => { const p = orgs.person(r.org, id); return !!p && (p.admin || (r.teams?.length > 0 && r.teams.every((t) => p.team_admin.includes(t)))); };
export const onAnswered = (fn) => answered.add(fn);

// Somebody who may says yes or no. They are let in with that person's own sign-in.
export async function answer(session, which, yes) {
  await may.fresh(session);
  const org = may.orgIn(may.keyOf(session));
  const r = read().asked.find((x) => x.id === which && x.org === org);
  if (!r) throw notFound('That was answered already.');
  if (!mine(session, r.teams || [])) throw may.refuse(session, 'invite');
  let work = null;
  if (yes) {
    if (!auth.hasApp(session, orgs.APP)) throw orgs.signInAgain();
    const teams = (r.teams || []).filter((t) => orgs.look(org)?.teams?.[t]);
    work = await bringIn(session, signInOf(r.who.uuid), { who: r.who, handle: r.handle, teams, key: `beetle-asked-${r.id}` });
  }
  const d = read();
  d.asked = d.asked.filter((x) => x.id !== which);
  const l = d.links.find((x) => x.id === r.link);
  if (!yes && l) d.no = [...withoutNo(d, l, r.who.uuid), { link: l.id, uuid: r.who.uuid, at: now() }];
  if (yes && l) { l.used = (l.used || 0) + 1; if (work) l.joined = [...(l.joined || []), { uuid: work.uuid, at: now() }].slice(-1000); }
  write(d);
  const name = session.account.display_name || session.account.id;
  activity.log(org, session.account, yes ? 'asked.yes' : 'asked.no', yes ? `${name} let ${r.who.name} in.` : `${name} said no to ${r.who.name}.`, { link: r.link, who: r.who.id, name: r.who.name, ...(work ? { person: work.uuid } : {}) });
  orgs.changed(org, yes ? 'members' : 'invites', { by: session.account.uuid });
  for (const fn of answered) fn(org, r, yes, work);
  return { ok: true, joined: !!work };
}
export const forgetForTests = () => coming.clear();
