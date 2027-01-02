// Who may do what: the one place that answers it, for a silicon and for a Home. Nothing else compares owners.
//
// A silicon belongs to a Home, and its record names the Home by its key (`spec.owner`):
//   c:alex     an individual's. That person may do everything; a guest may talk to it.
//   org:acme   an organization's (docs/organizations.md, "Who may do what"). No account has an id like this, so a place that
//              still compares it with one says no, never yes.
//
// Rights with a silicon:  use, manage, log, who, guests, remove
// Rights without one:     home, usage, configure, make, ask, bring, invite, members, teams, settings, activity, security, owners
import * as auth from './auth.js';
import * as orgs from './orgs.js';
import * as settings from './org-settings.js';
import { HttpError } from './util.js';

// ---------- whose ----------

export const isOrg = (key) => String(key || '').startsWith('org:');
export const orgIn = (key) => (isOrg(key) ? String(key).slice(4).split('/')[0] : null);
// The Home this account works in.
export const keyOf = (session) => keyFor(session.account.id);
export const keyFor = (id) => { const org = orgs.orgOf(id); return org ? `org:${org}` : id; };
// The Home a silicon runs in. A room (one kept apart from the rest) is a Home of its own: org:acme/<room>.
export const homeKey = (spec) => (spec.room && isOrg(spec.owner) ? `${spec.owner}/${spec.room}` : spec.owner);
// Whether this person is the one a silicon belongs to. Nobody is, for an organization's.
export const isCustodian = (spec, id) => !isOrg(spec.owner) && spec.owner === id;
// A Home's name as people read it.
export const nameOfHome = (key) => (isOrg(key) ? orgs.nameOf(orgIn(key)) : String(key));

// ---------- one person ----------

// Who somebody is to the organization that owns this key: { uuid, id, owner, admin, teams, team_admin }, or null for somebody outside.
// `who` is a session's account, or { id } when all that is known is who wrote.
function memberOf(key, who) {
  const org = orgIn(key);
  if (!org || orgs.orgOf(who?.id) !== org) return null;
  const m = orgs.person(org, who.uuid || who.id) || { uuid: who.uuid || null, id: who.id, owner: false, admin: false, manage_admins: false, teams: [], team_admin: [] };
  // Organizations has not said for a day what this person is: they are a member, and no more.
  return who.uuid && !orgs.standing(who.uuid) ? { ...m, owner: false, admin: false, manage_admins: false, team_admin: [] } : m;
}
const given = (right, m) => !!right && (right.people.includes(m.uuid) || right.teams.some((t) => m.teams.includes(t)));

// What one person may do with the Home of an organization.
function rightsOf(org, m) {
  const r = settings.get(org).rights;
  const configure = m.admin || given(r.configure, m);
  return { configure, home: configure || given(r.home, m), usage: configure || given(r.usage, m), make: m.admin || m.team_admin.length > 0 || given(r.make, m) };
}
const madeIt = (spec, m) => !!spec.maker?.uuid && spec.maker.uuid === m.uuid;
const manages = (spec, m) => m.admin || (madeIt(spec, m) && rightsOf(orgIn(spec.owner), m).make);
// Who a silicon is for, as it is now: 'everyone' or 'chosen'.
export const useOf = (spec) => spec.use?.who || settings.get(orgIn(spec.owner)).use;

// Why somebody may use a silicon, or null when they may not.
export function why(who, spec) {
  if (!isOrg(spec.owner)) return spec.owner === who.id ? 'custodian' : (spec.guests || []).includes(who.id) ? 'guest' : null;
  const m = memberOf(spec.owner, who);
  if (!m) return (spec.guests || []).includes(who.id) ? 'guest' : null;
  if (m.owner) return 'owner';
  if (m.admin) return 'admin';
  if (manages(spec, m)) return 'maker';
  if (useOf(spec) === 'everyone') return 'everyone';
  if ((spec.use?.people || []).includes(m.uuid)) return 'person';
  const team = (spec.use?.teams || []).find((t) => m.teams.includes(t));
  return team ? `team:${team}` : null;
}

// ---------- the answer ----------

const WITH = new Set(['use', 'manage', 'log', 'who', 'guests', 'remove']);
const ONLY_ORG = new Set(['ask', 'bring', 'invite', 'members', 'teams', 'settings', 'activity', 'security', 'owners']);

// `who` is a session or an account.
export function may(who, right, spec) {
  const account = who?.account || who;
  if (!account?.id) return false;
  if (WITH.has(right)) {
    if (!spec) return false;
    const reason = why(account, spec);
    if (right === 'use') return !!reason;
    if (!isOrg(spec.owner)) return reason === 'custodian';
    const m = memberOf(spec.owner, account);
    if (!m) return false;
    if (right === 'remove') return m.admin;
    if (right === 'guests') {
      const rule = settings.get(orgIn(spec.owner)).guests;
      return m.admin || (rule === 'managers' && manages(spec, m)) || (rule === 'everyone' && !!reason);
    }
    return manages(spec, m);
  }
  const org = orgs.orgOf(account.id);
  if (!org) return !ONLY_ORG.has(right);                    // an individual's own Home is all theirs
  const m = memberOf(`org:${org}`, account);
  if (['home', 'usage', 'configure', 'make'].includes(right)) return rightsOf(org, m)[right];
  if (right === 'ask') return !rightsOf(org, m).make;
  if (right === 'invite') return m.admin || m.team_admin.length > 0;
  if (right === 'activity') return true;                    // how much of it: `reach`
  if (right === 'owners') return m.owner;
  return ['bring', 'members', 'teams', 'settings', 'security'].includes(right) && m.admin;
}

const SAYS = {
  use: ['not_invited', (s) => `You have not been invited to ${s.id}.`],
  manage: ['not_custodian', (s) => `You are not the custodian of ${s.id}.`],
};
const WORDS = {
  use: 'You can’t use this silicon.', manage: 'Only who manages this silicon can do that.', log: 'Only who manages this silicon can open its work log.',
  who: 'Only who manages this silicon decides who can use it.', guests: 'You can’t let guests in to this silicon.', remove: 'Only owners and admins can remove a silicon.',
  home: 'You can’t see this Home.', usage: 'You can’t see this Home’s usage.', configure: 'You can’t change this Home.', make: 'You can’t make silicons here.',
};
export function refuse(who, right, spec) {
  const org = spec ? isOrg(spec.owner) : !!orgs.orgOf((who?.account || who)?.id);
  if (!org && spec) { const [code, text] = SAYS[right === 'use' ? 'use' : 'manage']; return new HttpError(403, code, text(spec)); }
  return new HttpError(403, 'no_right', WORDS[right] || 'Only owners and admins can do that.', 'Ask an owner or admin.', { right });
}
// Throws when they may not. Answers the spec, when it is about one.
export function need(who, right, spec) {
  if (!may(who, right, spec)) throw refuse(who, right, spec);
  return spec;
}

// Before a change in an organization: what they are is asked again at Silicon Organizations.
export async function fresh(session) {
  if (orgs.on() && orgs.isWork(session)) await orgs.fresh(session);
  return session;
}

// What an app shows and hides by, without a silicon: GET /api/me `can`.
export function can(session) {
  const me = session.account;
  const org = orgs.orgOf(me.id);
  const member = auth.isMember(me);
  if (!org) return { home: member, usage: member, configure: member, make: member, ask: false, invite: false, members: null, teams: false, team_admin: [], settings: false, activity: null, security: false, owners: false, bring: false };
  const m = memberOf(`org:${org}`, me);
  const r = rightsOf(org, m);
  return {
    home: r.home, usage: r.usage, configure: r.configure, make: r.make, ask: !r.make, invite: may(me, 'invite'), members: m.admin ? 'all' : 'some', teams: m.admin, team_admin: m.team_admin,
    settings: m.admin, activity: m.admin ? 'all' : m.team_admin.length ? 'teams' : 'own', security: m.admin, owners: m.owner, bring: m.admin,
  };
}
// The same with one: `can` of a silicon.
export function canWith(session, spec) {
  const manage = may(session, 'manage', spec);
  return { use: may(session, 'use', spec), manage, log: manage, files: manage, who: isOrg(spec.owner) && manage, guests: may(session, 'guests', spec), remove: may(session, 'remove', spec) };
}

// Whose sign-in makes and looks after an organization's silicons at Silicon Organizations, which takes that only from admins,
// and from team admins for their own teams. Anyone else who may make them here does it in the name of the admin who gave
// them the right: { session, as: that admin }. Null when nobody's sign-in can do it now.
export function makesAs(session) {
  const org = orgs.orgOf(session.account.id);
  const m = memberOf(`org:${org}`, session.account);
  if (m.admin || m.team_admin.length) return { session, as: null };
  const { teams, people, by } = settings.get(org).rights.make;
  for (const k of [...people.filter((p) => p === m.uuid), ...teams.filter((t) => m.teams.includes(t))]) {
    const as = by[k];
    const theirs = as && orgs.standing(as.uuid)?.admin ? auth.signIns().filter((s) => s.account.uuid === as.uuid && auth.hasApp(s, orgs.APP)).pop() : null;
    if (theirs) return { session: theirs, as: { uuid: as.uuid, id: theirs.account.id, name: theirs.account.display_name || as.name } };
  }
  return null;
}

// ---------- everyone ----------

// The ids signed in here that may do this, guests included: who hears of it (feed, list, pushes).
export function audience(spec, right = 'use') {
  if (!isOrg(spec.owner)) return right === 'use' ? [...new Set([spec.owner, ...(spec.guests || [])])] : [spec.owner];
  const ids = [...new Set([...auth.carbonsSignedIn().filter((id) => orgs.orgOf(id) === orgIn(spec.owner)), ...(spec.guests || [])])];
  return ids.filter((id) => may({ id }, right, spec));
}
// Who hears that a Home changed: its person, or everyone signed in here who has that right in the organization.
export function homeAudience(key, right = 'home') {
  if (!isOrg(key)) return [key];
  return auth.carbonsSignedIn().filter((id) => orgs.orgOf(id) === orgIn(key) && may({ id }, right));
}
