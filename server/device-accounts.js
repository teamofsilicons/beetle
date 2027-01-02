// Several accounts on one device: which are signed in here, what each is, and which was used last. Each is a sign-in of its
// own (auth.js, "several accounts on one device"); they are never merged.
import * as auth from './auth.js';
import * as home from './home.js';
import * as may from './may.js';
import * as notify from './notify.js';
import * as orgs from './orgs.js';
import * as people from './people.js';
import * as rail from './rail.js';
import { realPhoto } from './util.js';

// Where an account works: an organization, or on its own.
export function spaceOf(account) {
  const org = orgs.orgOf(account.id);
  return org ? { kind: 'organization', name: orgs.nameOf(org), org_id: org, logo_url: orgs.look(org)?.logo_url || null } : { kind: 'individual', name: 'Individual' };
}
export const roleOf = (p) => (!p ? null : p.owner ? 'owner' : p.admin ? 'admin' : 'member');
const roleHere = (account) => { const org = orgs.orgOf(account.id); return org ? roleOf(orgs.standing(account.uuid)) || 'member' : null; };

// What GET /api/me adds for an app that knows organizations.
export function aboutMe(session) {
  const { account } = session;
  const org = orgs.orgOf(account.id);
  const s = org ? orgs.standing(account.uuid) : null;
  const look = org ? orgs.look(org) : null;
  return {
    start: people.start(session),
    space: spaceOf(account),
    org: org ? {
      org_id: org, name: orgs.nameOf(org), logo_url: look?.logo_url || null, role: roleOf(s) || 'member', manage_admins: !!s?.manage_admins,
      teams: (s?.teams || []).map((t) => ({ id: t, name: look?.teams[t]?.name || t, admin: s.team_admin.includes(t) })),
      state: auth.blockedOf(session) ? 'blocked' : orgs.stateOf(session), fresh_at: orgs.seenAt(account.uuid),
    } : null,
    can: may.can(session),
    home_made: home.made(may.keyOf(session)),
  };
}

const short = (a) => ({ uuid: a.uuid || null, id: a.id, kind: 'carbon', display_name: a.display_name || a.id, pfp_url: realPhoto(a.pfp_url) });
const late = (ms, v) => new Promise((r) => { setTimeout(r, ms, v).unref(); });

// What an individual account says of the organizations its person is in, and the invitations that wait for them. Never waited for long.
export async function inOrgs(session, wait = 3000) {
  const none = { orgs: [], invites: [] };
  if (!session || orgs.isWork(session) || !auth.hasApp(session, orgs.APP)) return none;
  return Promise.race([orgs.mine(session).catch(() => ({ ...none, away: true })), late(wait, { ...none, away: true })]);
}

async function list(req) {
  const here = auth.beside(req);
  await Promise.race([Promise.allSettled(here.filter(auth.blockedOf).map((s) => auth.unblock(s, 5000))), late(2000)]);          // is it allowed now?
  const accounts = await Promise.all(here.map(async (s) => {
    const blocked = auth.blockedOf(s);
    return {
      account: short(s.account), space: spaceOf(s.account), role: roleHere(s.account), chosen: orgs.isWork(s) || people.choseOf(s.account) === 'individual',
      state: blocked ? 'blocked' : 'ok', ...(blocked ? { why: blocked.app || null } : {}), unread: blocked ? { chats: 0, calls: 0 } : await rail.unreadOf(s), notify: notify.brief(s.account.id), last_used: s.seen_at || null,
    };
  }));
  // Signed out from somewhere else: they can sign in with it again from the list. Silicon Accounts only says that it ended; who was
  // taken out of the organization is told that.
  const whyOf = (e) => (e.why === 'ended' && orgs.isOut(orgs.orgOf(e.account.id), e.account.uuid, e.at) ? 'removed' : e.why);
  const ended = auth.endedHere(req).filter((e) => !here.some((s) => s.account.uuid === e.account.uuid))
    .map((e) => ({ account: short(e.account), space: spaceOf(e.account), role: null, chosen: true, state: 'ended', why: whyOf(e), unread: { chats: 0, calls: 0 }, notify: { muted: false, muted_until: null, quiet_now: false }, last_used: e.at }));
  const one = here.find((s) => !orgs.isWork(s)) || null;
  const theirs = await inOrgs(here.find((s) => !orgs.isWork(s) && auth.hasApp(s, orgs.APP)));
  return {
    max: auth.MOST, accounts: [...accounts, ...ended],
    orgs: theirs.orgs.filter((o) => !here.some((s) => s.account.id === o.work_account?.id)), invites: theirs.invites, ...(theirs.away ? { away: true } : {}),
    individual: one && people.choseOf(one.account) !== 'individual' ? { id: one.account.id, chosen: false } : null,
  };
}

export function routes(on) {
  on('GET', '/api/device/accounts', ({ req }) => list(req), { open: true, device: true });
  // Which one "/" opens, in a browser.
  on('POST', '/api/device/accounts/use', ({ req, res, body, secure }) => auth.use(req, res, String(body.account || '').toLowerCase(), secure), { open: true, device: true });
  on('GET', '/api/notify', ({ session }) => notify.get(session.account.id));
  on('PUT', '/api/notify', ({ session, body }) => notify.change(session.account.id, body, { tz: session.account.timezone }));
}
