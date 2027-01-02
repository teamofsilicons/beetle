// A stand-in for Silicon Organizations, in memory, with its rules: who may invite, who may make whom an admin, that an
// organization keeps an owner, votes of three quarters. It keeps to what Organizations documents for the routes Beetle uses.
// Accounts are the other stand-in's (accounts.js): a work account is made there when somebody joins.
//
//   const orgs = createOrganizations({ accounts });
//   const acme = orgs.make('acme', 'Acme', dev, 'dev');                    an organization, and its first owner's work account
//   const ana = orgs.join(acme, accounts.get('c:ana'), 'ana', { admin: true, teams: [design.id] });
//   orgs.team(acme, 'Design', [ana.uuid]);  orgs.silicon(acme, 'pebble', 'Pebble');
//   orgs.remove(acme, uuid);  orgs.note(acme, 'member.removed', by, { member })
//   orgs.away = true                                                       it doesn't answer
//   orgs.live, orgs.say('reconnect')                                       the open streams of changes; one event to all of them
//   orgs.handle(req, res, path)
import crypto from 'node:crypto';
import { bodyOf, refuse, send } from './accounts.js';
import { uuidOf } from './dm.js';

const hex = (n) => crypto.randomBytes(n).toString('hex');
const secs = () => Math.floor(Date.now() / 1000);
const HANDLE = /^[a-z0-9_-]{3,30}$/;
const DAY = 86400;
class No extends Error { constructor(status, code, message) { super(message); Object.assign(this, { status, code }); } }
const denied = (m = 'You cannot do that here.') => new No(403, 'permission_denied', m);
const wrong = (m) => new No(400, 'invalid_request', m);
const conflict = (m) => new No(409, 'conflict', m);
const missing = (m = 'Not found.') => new No(404, 'not_found', m);
const NOT_A_MEMBER = 'This work account is not a current member of this organization.';

export function createOrganizations({ accounts, url = 'https://organizations.test' }) {
  const all = new Map();                   // org id -> { org_id, name, logo_url, created_at, version, settings, perms, members: Map, teams: Map, invites: [], offers: [], votes: [], events: [], kept: Map }
  const logos = new Map();
  const made = new Map();                  // idempotency key -> the answer it got
  const asked = [];

  // The streams of changes (GET /orgs/:org/events): each says `refresh` when something changed that its person may see, `closed` when
  // they are out. Silicon Organizations looks at who may see what again before each; here it is enough that they are still in.
  const live = new Set();                  // { o, uuid, res, due }
  function hint(o) {
    for (const s of live) if (s.o === o && !s.due) s.due = setImmediate(() => { s.due = null; if (o.members.has(s.uuid)) s.say('refresh'); else { s.say('closed'); s.res.end(); } });
  }
  function listen(req, res, o, me) {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store, no-transform' });
    const s = { o, uuid: me.uuid, id: me.id, res, due: null, say: (event, data = {}) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`) };
    live.add(s);
    const beat = setInterval(() => res.write(':\n\n'), 10000);
    res.on('close', () => { clearInterval(beat); clearImmediate(s.due); live.delete(s); });
    s.say('ready', { session_id: hex(8), account_uuid: me.uuid, org_id: o.org_id });
    return true;
  }

  const note = (o, kind, actor, { member = null, team = null, at = secs(), ...data } = {}) => { o.events.push({ id: String(o.events.length + 1).padStart(8, '0'), occurred_at: at, kind, actor, member, team, app: null, data }); hint(o); };
  const mail = (m) => { const a = accounts.get(m.uuid); return { uuid: m.uuid, id: a?.id || m.id, kind: m.kind, display_name: a?.display_name || m.id, pfp_url: a?.pfp_url || null, timezone: a?.timezone || null }; };
  const inTeams = (o, uuid) => [...o.teams.values()].filter((t) => t.members.includes(uuid));
  const isAdmin = (o, m) => !!m && (m.owner || m.admin || inTeams(o, m.uuid).some((t) => t.admin_team));
  function powers(o, uuid) {
    const m = o.members.get(uuid);
    const admin = isAdmin(o, m);
    const may = (k) => !!m?.owner || (admin && o.perms.enabled && o.perms[k]);
    return { owner: !!m?.owner, admin, manage_admins: !!m?.owner || (admin && !!m?.manage_admins), team_admins: [...o.teams.values()].filter((t) => t.admins.includes(uuid)).map((t) => t.id), team_structure: may('structure'), team_members: may('members'), team_admins_manage: may('admins'), team_settings: may('settings') };
  }
  const owners = (o) => [...o.members.values()].filter((m) => m.owner);
  const taken = (o, handle) => [...o.members.values()].some((m) => m.handle === handle) || (o.kept.get(handle) || 0) > secs();
  const pending = (i) => i.status === 'pending' && i.expires_at > secs();

  // What one member sees of it: an admin everything, anyone else themself, who runs it and their own teams.
  function view(o, uuid) {
    const can = powers(o, uuid);
    const mine = new Set(inTeams(o, uuid).flatMap((t) => t.members));
    const sees = (m) => can.admin || m.uuid === uuid || isAdmin(o, m) || mine.has(m.uuid);
    const members = [...o.members.values()].filter(sees).map((m) => ({ ...mail(m), org_id: o.org_id, owner: m.owner, admin: m.admin, manage_admins: m.manage_admins, effective_admin: isAdmin(o, m), settings: {}, joined_at: m.joined_at, removed_at: null }));
    return {
      org: { org_id: o.org_id, name: o.name, logo_url: o.logo_url, created_at: o.created_at, version: o.version, settings: {}, admin_team_permissions: { ...o.perms } },
      members, teams: [...o.teams.values()].filter((t) => can.admin || t.members.includes(uuid)).map((t) => ({ ...t, settings: {} })),
      invites: o.invites.filter((i) => can.admin || i.invited_by === uuid), owner_offers: o.offers.filter((x) => can.owner || x.member === uuid),
      votes: o.votes.filter((v) => v.target !== uuid && (can.owner || v.electorate.includes(uuid))), capabilities: can,
    };
  }

  // ---------- made by hand ----------

  function member(o, { handle, person = null, kind = 'carbon', display_name, owner = false, admin = false, manage_admins = false, teams = [], team_admins = [], at = secs(), uuid, pfp_url }) {
    const id = `${kind === 'silicon' ? 'si' : 'c'}:${handle}.${o.org_id}`;
    const a = accounts.add({ id, uuid: uuid || uuidOf(id), kind, display_name: display_name || person?.display_name || handle, pfp_url: pfp_url ?? person?.pfp_url ?? null, timezone: person?.timezone || 'Europe/Lisbon' });
    o.members.set(a.uuid, { uuid: a.uuid, id, kind, handle, person: person?.uuid || null, owner, admin, manage_admins, joined_at: at });
    for (const t of teams) o.teams.get(t)?.members.push(a.uuid);
    for (const t of team_admins) o.teams.get(t)?.admins.push(a.uuid);
    return a;
  }
  function make(org_id, name, person, handle, { logo_url = null, at = secs() } = {}) {
    const o = { org_id, name, logo_url, created_at: at, version: 1, perms: { enabled: true, structure: true, members: true, admins: true, settings: true }, members: new Map(), teams: new Map(), invites: [], offers: [], votes: [], events: [], kept: new Map() };
    all.set(org_id, o);
    o.first = member(o, { handle, person, owner: true, admin: true, manage_admins: true, at });
    note(o, 'org.created', o.first.uuid, { at, name });
    return o;
  }
  const join = (o, person, handle, how = {}) => { const a = member(o, { handle, person, ...how }); note(o, 'member.joined', a.uuid, { member: a.uuid, at: how.at }); return a; };
  const silicon = (o, handle, display_name, how = {}) => { const a = member(o, { handle, kind: 'silicon', display_name, ...how }); accounts.newKey(a.uuid); for (const kind of ['silicon.created', 'member.joined']) note(o, kind, how.by || o.first.uuid, { member: a.uuid, at: how.at }); return a; };
  const team = (o, name, members = [], how = {}) => { const t = { id: `t_${uuidOf(`${o.org_id}/${name}`).slice(0, 8)}`, name, description: '', members: [...members], admins: [], admin_team: false, ...how }; o.teams.set(t.id, t); note(o, 'team.created', o.first.uuid, { team: t.id, name, at: how.at }); return t; };
  function remove(o, uuid) {
    const m = o.members.get(uuid);
    o.members.delete(uuid);
    if (m) o.kept.set(m.handle, secs() + 10 * DAY);
    for (const t of o.teams.values()) { t.members = t.members.filter((x) => x !== uuid); t.admins = t.admins.filter((x) => x !== uuid); }
    accounts.remove(uuid);
    hint(o);
  }

  // ---------- what somebody does in it ----------

  const str = (v, n, what) => { const s = String(v ?? '').trim(); if (!s || s.length > n) throw wrong(`${what} needs 1 to ${n} characters.`); return s; };
  function act(o, me, b) {
    const can = powers(o, me.uuid);
    const own = (x) => { if (!x) throw denied(); };
    const who = (uuid) => { const m = o.members.get(uuid); if (!m) throw missing('This member is not in the organization.'); return m; };
    const teamOf = (id) => { const t = o.teams.get(id); if (!t) throw missing('This team does not exist.'); return t; };
    const into = (teams = []) => { for (const t of teams) teamOf(t); if (!can.admin && !(teams.length && teams.every((t) => can.team_admins.includes(t)))) throw denied('You can invite people only into the teams you administer.'); };
    const free = (handle) => {
      if (!HANDLE.test(String(handle))) throw wrong('A handle has 3 to 30 lowercase letters, numbers, hyphens or underscores.');
      if (taken(o, handle)) throw conflict('This handle is already used by a member.');
    };
    const tell = (kind, more) => note(o, kind, me.uuid, more);
    o.version += 1;
    switch (b.action) {
      case 'update': {
        own(can.admin);
        if (b.admin_team_permissions) { own(can.owner); o.perms = { ...o.perms, ...b.admin_team_permissions }; }
        if (b.name !== undefined) o.name = str(b.name, 100, 'A name');
        if (b.logo_url !== undefined) o.logo_url = b.logo_url || null;
        if (b.logo_id) o.logo_url = logos.get(b.logo_id)?.logo_url || o.logo_url;
        return tell('org.updated');
      }
      case 'invite': {
        into(b.teams);
        if (b.admin && !can.manage_admins) throw denied('You cannot invite admins.');
        const target = String(b.target || '').toLowerCase();
        if (!/^c:[a-z0-9_-]{3,30}$/.test(target) && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(target)) throw wrong('Enter an account like c:alex, or an email address.');
        const a = accounts.get(target) || [...accounts.all.values()].find((x) => x.email === target) || null;
        if (target.startsWith('c:') && !a) throw missing('This account does not exist.');
        if (a && [...o.members.values()].some((m) => m.person === a.uuid)) throw conflict('This person is already a member.');
        free(b.handle);
        if (o.invites.some((i) => pending(i) && (i.target === target || (a && i.target_uuid === a.uuid) || i.handle === b.handle))) throw conflict('A pending invite already reserves this target or handle.');
        const i = { id: hex(12), target, target_uuid: a?.uuid || null, handle: b.handle, teams: b.teams || [], team_admins: b.team_admins || [], admin: !!b.admin, manage_admins: !!b.manage_admins, settings: {}, invited_by: me.uuid, created_at: secs(), expires_at: secs() + 14 * DAY, status: 'pending', accepted_by: null };
        i.acceptance_url = `${url}/invite/${i.id}`;
        o.invites.push(i);
        tell('invite.sent', { target });
        return { invite: i.id, acceptance_url: i.acceptance_url };
      }
      case 'invite_resend': case 'invite_cancel': {
        const i = o.invites.find((x) => x.id === b.invite);
        if (!i || (!can.admin && i.invited_by !== me.uuid)) throw missing('This invitation does not exist.');
        if (i.status !== 'pending') throw conflict('This invitation is no longer pending or has expired.');
        if (b.action === 'invite_cancel') i.status = 'cancelled'; else i.expires_at = secs() + 14 * DAY;
        tell(b.action === 'invite_cancel' ? 'invite.cancelled' : 'invite.resent');
        return { invite: i.id };
      }
      case 'member_rename': {
        own(can.admin);
        const m = who(b.member);
        free(b.handle);
        o.kept.set(m.handle, secs() + 10 * DAY);
        m.handle = b.handle;
        m.id = `${m.kind === 'silicon' ? 'si' : 'c'}:${b.handle}.${o.org_id}`;
        accounts.get(m.uuid).id = m.id;
        return tell('member.renamed', { member: m.uuid, handle: b.handle });
      }
      case 'member_remove': {
        const m = who(b.member);
        own(can.admin);
        if (m.owner) throw denied('Owners are removed by a vote.');
        if (isAdmin(o, m) && !can.manage_admins) throw denied('You cannot remove an admin.');
        tell('member.removed', { member: m.uuid });
        remove(o, m.uuid);
        return undefined;
      }
      case 'leave': {
        if (can.owner && owners(o).length === 1) throw conflict('The last owner cannot leave. Add another owner first.');
        tell('member.left');
        remove(o, me.uuid);
        return { left: true, org_id: o.org_id };
      }
      case 'admin_set': {
        if (!can.manage_admins) throw denied('You cannot change admins.');
        const m = who(b.member);
        if (m.owner) throw conflict('Owners are always admins.');
        m.admin = !!b.admin;
        m.manage_admins = m.admin && !!(b.manage_admins ?? m.manage_admins);
        return tell('admin.changed', { member: m.uuid, admin: m.admin });
      }
      case 'team_create': {
        if (!can.team_structure) throw denied('You cannot create teams.');
        const name = str(b.name, 100, 'A team');
        if ([...o.teams.values()].some((t) => t.name.toLowerCase() === name.toLowerCase())) throw conflict('A team with this name already exists.');
        const t = { id: `t_${hex(5)}`, name, description: String(b.description || ''), members: [], admins: [], admin_team: false };
        o.teams.set(t.id, t);
        tell('team.created', { team: t.id, name });
        return { team: t.id };
      }
      case 'team_update': {
        const t = teamOf(b.team);
        own(can.team_structure);
        if (b.name !== undefined) t.name = str(b.name, 100, 'A team');
        if (b.description !== undefined) t.description = String(b.description);
        return tell('team.updated', { team: t.id });
      }
      case 'team_delete': { const t = teamOf(b.team); own(can.team_structure); o.teams.delete(t.id); return tell('team.deleted', { team: t.id, name: t.name }); }
      case 'team_member_add': case 'team_member_remove': {
        const t = teamOf(b.team);
        const m = who(b.member);
        own(can.team_members || can.team_admins.includes(t.id));
        t.members = t.members.filter((x) => x !== m.uuid);
        if (b.action === 'team_member_add') t.members.push(m.uuid); else t.admins = t.admins.filter((x) => x !== m.uuid);
        return tell(b.action === 'team_member_add' ? 'team.member_add' : 'team.member_remove', { team: t.id, member: m.uuid });
      }
      case 'team_admin_set': {
        const t = teamOf(b.team);
        const m = who(b.member);
        own(can.team_admins_manage || can.team_admins.includes(t.id));
        if (!t.members.includes(m.uuid)) throw conflict('Add them to the team first.');
        t.admins = t.admins.filter((x) => x !== m.uuid);
        if (b.admin) t.admins.push(m.uuid);
        return tell('team.admin_set', { team: t.id, member: m.uuid, admin: !!b.admin });
      }
      case 'silicon_create': {
        into(b.teams);
        free(b.handle);
        const a = member(o, { handle: b.handle, kind: 'silicon', display_name: str(b.display_name, 100, 'A name'), teams: b.teams || [] });
        for (const kind of ['silicon.created', 'member.joined']) tell(kind, { member: a.uuid });      // as Organizations writes it
        return { stk: accounts.newKey(a.uuid), account: accounts.shown(a) };
      }
      case 'silicon_update': {
        const m = who(b.member);
        own(can.admin);
        const a = accounts.get(m.uuid);
        for (const k of ['display_name', 'pfp_url', 'timezone']) if (b[k] !== undefined) a[k] = b[k] || null;
        return tell('silicon.updated', { member: m.uuid });
      }
      case 'silicon_rotate': { const m = who(b.member); own(can.admin && m.kind === 'silicon'); tell('silicon.stk_rotated', { member: m.uuid }); return { stk: accounts.newKey(m.uuid) }; }
      case 'owner_offer': {
        own(can.owner);
        const m = who(b.member);
        if (m.owner) throw conflict('They are an owner already.');
        if (m.kind !== 'carbon') throw wrong('Only people can be owners.');
        if (owners(o).length + o.offers.filter((x) => x.status === 'pending').length >= 10) throw conflict('An organization has up to ten owners.');
        const offer = { id: hex(8), member: m.uuid, offered_by: me.uuid, created_at: secs(), status: 'pending' };
        o.offers.push(offer);
        tell('owner.offered', { member: m.uuid });
        return { offer: offer.id };
      }
      case 'owner_accept': case 'owner_decline': {
        const x = o.offers.find((y) => y.id === b.offer && y.member === me.uuid && y.status === 'pending');
        if (!x) throw missing('This offer is no longer there.');
        x.status = b.action === 'owner_accept' ? 'accepted' : 'declined';
        if (b.action === 'owner_accept') Object.assign(o.members.get(me.uuid), { owner: true, admin: true, manage_admins: true });
        return tell(b.action === 'owner_accept' ? 'owner.added' : 'owner.declined');
      }
      case 'owner_step_down': {
        own(can.owner);
        if (owners(o).length === 1) throw conflict('The last owner cannot step down. Add another owner first.');
        o.members.get(me.uuid).owner = false;
        return tell('owner.stepped_down');
      }
      case 'vote_start': {
        own(can.owner);
        const m = who(b.member);
        if (!m.owner || m.uuid === me.uuid) throw wrong('A vote is about another owner.');
        if (o.votes.some((v) => v.status === 'open' && v.target === m.uuid)) throw conflict('There is a vote about them already.');
        const v = { id: hex(8), target: m.uuid, started_by: me.uuid, also_remove: b.also_remove !== false, electorate: owners(o).filter((x) => x.uuid !== m.uuid).map((x) => x.uuid), ballots: { [me.uuid]: true }, created_at: secs(), expires_at: secs() + 7 * DAY, status: 'open' };
        o.votes.push(v);
        tell('vote.started', { member: m.uuid });
        return { vote: v.id, immediate: settle(o, v, me) };
      }
      case 'vote_cast': case 'vote_cancel': {
        const v = o.votes.find((x) => x.id === b.vote && x.status === 'open');
        if (!v) throw missing('This vote is over.');
        if (b.action === 'vote_cancel') { if (v.started_by !== me.uuid) throw denied('Only who started a vote calls it off.'); v.status = 'cancelled'; return tell('vote.cancelled', { member: v.target }); }
        if (!v.electorate.includes(me.uuid)) throw denied('You have no vote here.');
        v.ballots[me.uuid] = !!b.yes;
        tell('vote.cast', { member: v.target });
        settle(o, v, me);
        return { vote: v.id };
      }
      default: throw wrong(`The stand-in has no action ${b.action}.`);
    }
  }
  function settle(o, v, me) {
    const need = Math.ceil((v.electorate.length * 3) / 4);
    const yes = Object.values(v.ballots).filter(Boolean).length;
    const no = Object.values(v.ballots).length - yes;
    if (yes < need) { if (no > v.electorate.length - need) { v.status = 'failed'; note(o, 'vote.failed', me.uuid, { member: v.target }); } return false; }
    v.status = 'passed';
    note(o, 'vote.passed', me.uuid, { member: v.target });
    if (v.also_remove) remove(o, v.target); else { o.members.get(v.target).owner = false; note(o, 'owner.removed', me.uuid, { member: v.target }); }
    return true;
  }

  // ---------- over http ----------

  const asInvite = (o, i, me) => ({ can_accept: i.target_uuid ? i.target_uuid === me.uuid : !!me.email && i.target === me.email, linking_required: false, id: i.id, org_id: o.org_id, org_name: o.name, logo_url: o.logo_url, handle: i.handle, status: i.status === 'pending' && !pending(i) ? 'expired' : i.status, expires_at: i.expires_at, acceptance_url: i.acceptance_url });
  const findInvite = (id) => { for (const o of all.values()) { const i = o.invites.find((x) => x.id === id); if (i) return { o, i }; } throw missing('This invitation does not exist.'); };
  function start(me, b) {
    if (me.id.includes('.')) throw denied('Use a personal account to create an organization.');
    const org_id = String(b.org_id || '');
    if (!HANDLE.test(org_id)) throw wrong('An org ID has 3 to 30 lowercase letters, numbers, hyphens or underscores.');
    if (all.has(org_id)) throw conflict('This org ID is already in use. Choose another one.');
    if (!HANDLE.test(String(b.handle))) throw wrong('A handle has 3 to 30 lowercase letters, numbers, hyphens or underscores.');
    const o = make(org_id, str(b.name, 100, 'A name'), me, b.handle, { logo_url: logos.get(b.logo_id)?.logo_url || null });
    return { ...view(o, o.first.uuid), work_account: accounts.shown(o.first), switch_account_required: true };
  }
  async function answer(req, route, me, viaDm) {
    const u = new URL(route, 'http://organizations.test');
    const p = u.pathname;
    let m;
    if (p === '/me') {
      const theirs = [...all.values()].flatMap((o) => [...o.members.values()].filter((x) => x.person === me.uuid || x.uuid === me.uuid).map((x) => ({ org_id: o.org_id, name: o.name, logo_url: o.logo_url, work_account: accounts.shown(accounts.get(x.uuid)), owner: x.owner, admin: isAdmin(o, x) })));
      const invites = [...all.values()].flatMap((o) => o.invites.filter((i) => pending(i) && asInvite(o, i, me).can_accept).map((i) => ({ id: i.id, org_id: o.org_id, org_name: o.name, handle: i.handle, expires_at: i.expires_at, acceptance_url: i.acceptance_url })));
      return { account: accounts.shown(me), organizations: theirs, invites };
    }
    const key = req.headers['idempotency-key'];
    if (key && made.has(`${me.uuid}|${key}`)) return made.get(`${me.uuid}|${key}`);
    const keep = (v) => { if (key) made.set(`${me.uuid}|${key}`, v); return v; };
    if (p === '/creations/status') { const d = made.get(`${me.uuid}|${u.searchParams.get('key')}`); return d?.org ? { status: 'complete', org_id: d.org.org_id } : { status: 'none', org_id: null }; }
    if (p === '/logos' && req.method === 'POST') {
      const body = await bodyOf(req);
      const id = `l_${hex(8)}`;
      logos.set(id, { type: req.headers['content-type'], body, logo_url: `${self.base}/logo/${id}` });
      return { id, logo_url: `${self.base}/logo/${id}`, width: 512, height: 512, expires_at: secs() + DAY };
    }
    if (p === '/orgs' && req.method === 'POST') return keep(start(me, await bodyOf(req)));
    if ((m = /^\/invites\/([^/]+)(?:\/(accept|decline))?$/.exec(p))) {
      const { o, i } = findInvite(m[1]);
      if (!m[2]) return asInvite(o, i, me);
      if (!asInvite(o, i, me).can_accept) throw denied('This invitation is for another account.');
      if (!pending(i)) throw conflict('This invitation is no longer pending or has expired.');
      if (m[2] === 'decline') { i.status = 'declined'; note(o, 'invite.declined', 'invitation-recipient'); return { declined: true }; }
      if (taken(o, i.handle)) throw conflict('This handle is already used by a member.');
      const a = join(o, me, i.handle, { admin: i.admin, manage_admins: i.manage_admins, teams: i.teams.filter((t) => o.teams.has(t)), team_admins: i.team_admins });
      Object.assign(i, { status: 'accepted', accepted_by: a.uuid });
      note(o, 'invite.accepted', a.uuid, { member: a.uuid });
      return keep({ accepted: true, work_account: accounts.shown(a), org_id: o.org_id, switch_account_required: true });
    }
    if ((m = /^\/orgs\/([^/]+)(?:\/(actions|logs))?$/.exec(p))) {
      const o = all.get(m[1]);
      if (!o) throw missing('This organization does not exist.');
      if (!o.members.has(me.uuid)) throw denied(NOT_A_MEMBER);
      if (!m[2]) return view(o, me.uuid);
      if (m[2] === 'actions') {
        const got = act(o, me, await bodyOf(req)) || {};
        return keep(got.left ? got : { ...view(o, me.uuid), ...got });
      }
      if (viaDm) throw denied();
      const can = powers(o, me.uuid);
      if (!can.admin && !can.team_admins.length) throw denied('Only admins see the log.');
      const q = u.searchParams;
      const limit = Number(q.get('limit')) || 50;
      const mine = new Set(can.team_admins.flatMap((t) => o.teams.get(t).members));
      const list = o.events.filter((e) => (can.admin || can.team_admins.includes(e.team) || mine.has(e.member) || mine.has(e.actor)) && (!q.get('member') || [e.member, e.actor].includes(q.get('member'))) && (!q.get('team') || e.team === q.get('team')) && (!q.get('before') || e.id < q.get('before'))).sort((a, b) => b.id.localeCompare(a.id));
      return { events: list.slice(0, limit), next_cursor: list[limit - 1]?.id || null, has_more: list.length > limit };
    }
    throw missing(`The stand-in has no ${p}.`);
  }

  const self = {
    live, hint, say(event) { for (const s of [...live]) { s.say(event); if (event !== 'refresh') s.res.end(); } },
    all, asked, logos, base: '', away: false, denied: null, most: 128, make, join, silicon, team, remove, note, view, member,
    get: (id) => all.get(id),
    async handle(req, res, route) {
      const at = route.split('?')[0];
      asked.push(`${req.method} ${at}`);
      if (self.away) return refuse(res, 503, 'unavailable', 'Silicon Organizations is away.');
      const logo = /^\/logo\/(l_[0-9a-f]+)$/.exec(at);
      if (logo) { const l = logos.get(logo[1]); if (!l) return refuse(res, 404, 'not_found'); res.writeHead(200, { 'Content-Type': l.type, 'Access-Control-Allow-Origin': '*' }); res.end(l.body); return true; }
      const free = /^\/v1\/orgs\/availability\/([^/]+)$/.exec(at);
      if (free) return send(res, 200, { available: HANDLE.test(free[1]) && !all.has(free[1]) });
      const viaDm = route.startsWith('/v1/integrations/dm');
      const token = (/^Bearer (.+)$/.exec(req.headers.authorization || '') || [])[1];
      const me = accounts.who(token, viaDm ? 'dm' : 'silicon-organizations');
      if (!me) return refuse(res, 401, 'unauthenticated', 'Sign in again.');
      const stream = !viaDm && /^\/v1\/orgs\/([^/]+)\/events$/.exec(at);
      if (stream) {
        const o = all.get(stream[1]);
        if (!o?.members.has(me.uuid)) return o ? refuse(res, 403, 'permission_denied', NOT_A_MEMBER) : refuse(res, 404, 'not_found', 'This organization does not exist.');
        if (live.size >= self.most) return refuse(res, 429, 'live_session_limit', 'Too many live views are open.');
        return listen(req, res, o, me);
      }
      try { return send(res, 200, await answer(req, route.replace(/^\/v1(\/integrations\/dm)?/, ''), me, viaDm)); } catch (e) {
        if (!(e instanceof No)) throw e;
        return refuse(res, e.status, e.code, e.message);
      }
    },
  };
  return self;
}
