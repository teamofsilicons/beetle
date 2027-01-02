// The people of an organization, in Settings: everybody somebody may see (#/org/members), and one of them (#/org/members/<uuid>):
// their role and teams, the silicons and rights they have and where those come from, when they were here, and where they are
// signed in. A change is asked about first only when it can't be put back with a press, or gives much.
import { api, confirmBox, h, icon, modal, oops, toast, when } from './ui.js';
import { act, livePage } from './org-data.js';
import { bare, faceOf, idField, list, plural } from './org-parts.js';
import { inviteDialog } from './org-invite.js';
import { inviteTo } from './org-share.js';
import { toggle } from './hub-parts.js';
import { pickSilicons, pickWho } from './org-who.js';
import { RIGHTS, ROLE, head, more, note, number } from './org-pages.js';
import { onSwitch } from './whose.js';

const enc = encodeURIComponent;
const MORE = 100;
const START = { q: '', role: '', team: '', shown: MORE };
let look = { ...START };
onSwitch(() => { look = { ...START }; });

export const day = (iso, how = { day: 'numeric', month: 'long', year: 'numeric' }) => (iso ? new Date(iso).toLocaleDateString([], how) : '');
export const lastHere = (p) => (p.here ? 'Here now' : p.last_seen ? `Last here ${when(p.last_seen)}` : p.last_seen === null ? 'Not here yet' : '');
const withDot = (p, size) => h('span', { class: 'org-face' }, faceOf(p, size), p.here ? h('i', { class: 'here', title: 'Here now' }) : null);

export function membersPage(ctx, box, t) { if (t.at) onePage(ctx, box, t, t.at); else allPage(ctx, box, t); }

// ---------- everybody ----------

function allPage(ctx, box, t) {
  const { org, can } = ctx.me;
  const at = h('div', { class: 'org-page' });
  const again = () => { look.shown = MORE; page.show(); };
  const input = h('input', { class: 'input', type: 'search', placeholder: 'Find somebody', 'aria-label': 'Find somebody', value: look.q, autocomplete: 'off', spellcheck: 'false', oninput: () => { look.q = input.value; again(); } });
  const role = h('select', { class: 'select', 'aria-label': 'Role', onchange: () => { look.role = role.value; again(); } }, [['', 'All roles'], ['owner', 'Owners'], ['admin', 'Admins'], ['member', 'Members']].map(([v, text]) => h('option', { value: v, selected: v === look.role }, text)));
  const team = h('select', { class: 'select', 'aria-label': 'Team', hidden: true, onchange: () => { look.team = team.value; again(); } });
  const invite = can.invite ? h('button', { class: 'btn primary', type: 'button', onclick: () => (look.team ? inviteDialog({ me: ctx.me, team: look.team }) : inviteTo(ctx)).then((n) => n && page.again()) }, icon('user-plus'), 'Invite') : null;
  box.append(h('div', { class: 'org-tools' }, input, role, team, invite), at);
  let teamsNow = '';
  const page = livePage(ctx, at, { still: t.still, from: { members: '/api/org/members', teams: '/api/org/teams' }, draw: ({ members: { members, all }, teams: { teams } }) => {
    const sig = JSON.stringify(teams.map((x) => [x.id, x.name]));
    if (sig !== teamsNow) {
      teamsNow = sig;
      if (!teams.some((x) => x.id === look.team)) look.team = '';
      team.replaceChildren(h('option', { value: '' }, 'All teams'), ...teams.map((x) => h('option', { value: x.id, selected: x.id === look.team }, x.name)));
      team.hidden = !teams.length;
    }
    const q = look.q.trim().toLowerCase();
    const found = members.filter((m) => (!q || m.name.toLowerCase().includes(q) || m.id.includes(q)) && (!look.role || m.role === look.role) && (!look.team || m.teams.some((x) => x.id === look.team)));
    const sieved = q || look.role || look.team;
    return [
      head(sieved ? `${found.length} of ${plural(members.length, 'person', 'people')}` : all ? plural(members.length, 'person', 'people') : 'People you see'),
      found.length ? h('div', { class: 'hub-card' }, found.slice(0, look.shown).map((m) => h('button', { class: 'hub-row', type: 'button', 'data-key': m.uuid, onclick: () => ctx.go(`#/org/members/${m.uuid}`) }, withDot(m),
        h('span', { class: 'hub-words' }, h('b', {}, m.name, m.uuid === ctx.me.account.uuid ? h('span', { class: 'dim' }, ' (you)') : null), h('small', {}, [bare(m.id), m.teams.map((x) => x.name).join(', ')].filter(Boolean).join(' · '))),
        h('span', { class: 'hub-end' }, m.role === 'member' ? null : h('span', {}, ROLE[m.role]), lastHere(m) ? h('small', { title: lastHere(m) }, m.last_seen && !m.here ? when(m.last_seen) : lastHere(m)) : null), icon('caret-right', 'tail'))),
        found.length > look.shown ? h('button', { class: 'hub-row', type: 'button', 'data-key': 'more', onclick: () => { look.shown += MORE; page.show(); } }, h('span', { class: 'hub-words' }, h('b', {}, `${found.length - look.shown} more`)), icon('caret-down', 'tail')) : null)
        : note('Nobody like that.'),
      all ? null : note(`You see the people in your teams, and who runs ${org.name}.`),
    ];
  } });
}

// ---------- one of them ----------

const BY = { owner: 'as an owner', admin: 'as an admin', maker: 'made it', everyone: 'for everyone', person: 'let in' };
const because = (why, teams) => BY[why] || (why?.startsWith('team:') ? `by the team ${teams.find((x) => `team:${x.id}` === why)?.name || ''}`.trim() : '');

// Where somebody is signed in: the same row here and under Security.
const KIND = { mac: ['Mac', 'laptop'], windows: ['Windows computer', 'desktop'], iphone: ['iPhone', 'device-mobile'], ipad: ['iPad', 'device-tablet'], android: ['Android phone', 'device-mobile'], web: ['Browser', 'globe'] };
export const kindName = (kind) => KIND[kind]?.[0] || 'Device';
export function signInRow(i, { end = null } = {}) {
  const [name, mark] = KIND[i.device?.kind] || ['Device', 'globe'];
  const own = i.device?.name?.name || i.device?.name;
  return h('div', { class: 'hub-row' }, icon(mark, 'hub-lead'), h('span', { class: 'hub-words' }, h('b', {}, typeof own === 'string' ? own : name), h('small', {}, [i.device?.app ? `Beetle ${i.device.app}` : null, lastHere(i), i.since ? `signed in ${day(i.since, { day: 'numeric', month: 'short' })}` : null].filter(Boolean).join(' · '))), end);
}
// `here` says that it is in use now. One's own that is in use may be this very one: that is ended from the account menu.
export const mayEnd = (ctx, who, i) => who.may_sign_out && !(who.uuid === ctx.me.account.uuid && i.here);
export const signOutOne = (who, i, done) => act('Sign out', async () => { await api(`/api/org/members/${enc(who.uuid)}/sign-ins/${enc(i.id)}`, { method: 'DELETE', body: {} }); toast(`${who.name} is signed out there.`); done(); }, { name: `Sign ${who.name} out there` });
export async function signOutAll(org, who, done) {
  const yes = await modal({ title: `Sign ${who.name} out everywhere?`, body: h('p', { class: 'lead' }, `${who.name} stays a member and can sign in again right away. To keep ${who.name} out, remove ${who.name} from ${org.name}.`), actions: [{ label: 'Cancel' }, { label: `Sign ${who.name} out`, kind: 'danger', run: async () => { await api(`/api/org/members/${enc(who.uuid)}/sign-ins`, { method: 'DELETE', body: {} }); } }] });
  if (yes) { toast(`${who.name} is signed out everywhere.`); done(); }
}

function onePage(ctx, box, t, uuid) {
  const { org, can } = ctx.me;
  const at = h('div', { class: 'org-page' });
  box.append(at);
  const path = `/api/org/members/${enc(uuid)}`;
  const owner = org.role === 'owner';
  const page = livePage(ctx, at, { still: t.still, gone: { title: `This person isn’t in ${org.name} any more.`, to: '#/org/members' }, from: { who: path, org: '/api/org', teams: '/api/org/teams', own: '/api/org/silicons' }, draw: (d) => {
    const { who } = d;
    const { teams } = d.teams;
    t.titled(who.name);
    // An admin can look after members; other admins only with "manages admins". Nobody changes an owner here.
    const mayRole = !who.me && who.role !== 'owner' && (owner || org.manage_admins);
    const may = !who.me && can.settings && who.role !== 'owner' && (who.role === 'member' || mayRole);
    const mayTeams = can.teams && (owner || d.org.admins_manage_teams !== false);
    const byTeam = who.role === 'admin' && who.teams.map((x) => teams.find((y) => y.id === x.id)).find((x) => x?.admin_team);
    const change = async (body, said = 'Saved.') => { page.set('who', await api(path, { method: 'PATCH', body })); toast(said); };
    const setRole = async (e) => {
      const admin = e.target.value === 'admin';
      e.target.value = who.role;
      const yes = await confirmBox(admin ? { title: `Make ${who.name} an admin?`, text: `Admins change ${org.name}’s settings, invite and remove members, see everybody’s activity, and can use every silicon.`, action: 'Make admin' }
        : { title: `Make ${who.name} a member again?`, text: `${who.name} keeps their teams, and the silicons and rights that are given to them or to everyone.`, action: 'Make member' });
      if (yes) await change({ admin }, `${who.name} is ${admin ? 'an admin' : 'a member'} now.`).catch(oops);
    };
    const pickTeams = async () => {
      const had = who.teams.map((x) => x.id);
      const got = await pickWho({ title: `${who.name}’s teams`, teams, people: [], value: { teams: had } });
      if (got) await change({ teams: got.teams });
    };
    const mine = d.own.silicons.filter((s) => s.can?.manage);
    const free = mine.filter((s) => !who.silicons.some((x) => x.handle === s.handle));
    const letUse = async () => {
      const got = await pickSilicons({ title: `What else can ${who.name} use?`, silicons: free, min: 1 });
      if (!got) return;
      for (const s of got) page.set('who', { ...who, silicons: (await api(`${path}/silicons/${enc(s)}`, { method: 'PUT', body: {} })).silicons });
      toast(`${who.name} can use ${list(got.map((x) => free.find((s) => s.handle === x).displayName))} now.`);
    };
    const back = (s) => act('Take back', async () => { page.set('who', { ...who, silicons: (await api(`${path}/silicons/${enc(s.handle)}`, { method: 'DELETE', body: {} })).silicons }); toast(`${who.name} can’t use ${s.name} any more.`); }, { name: `Take ${s.name} back from ${who.name}` });
    const person30 = who.activity?.people?.[0];
    const shown = who.silicons.map((s) => ({ ...s, own: mine.find((x) => x.handle === s.handle) }));
    return [
      h('div', { class: 'org-top' }, withDot(who, 'xl'), h('div', { class: 'org-top-words' }, h('h2', {}, who.name), h('p', {}, [bare(who.id), who.joined_at ? `joined ${day(who.joined_at)}` : null].filter(Boolean).join(' · ')), lastHere(who) ? h('p', {}, lastHere(who)) : null),
        h('div', { class: 'org-top-acts' }, who.me ? null : h('button', { class: 'btn', type: 'button', 'data-key': 'write', onclick: () => ctx.writeTo(who) }, icon('chat-circle'), 'Message'))),

      head('Role and teams'),
      h('div', { class: 'hub-card' },
        h('div', { class: 'hub-row' }, h('span', { class: 'hub-words' }, h('b', {}, 'Role'), byTeam ? h('small', {}, `By the team ${byTeam.name}, where everyone is an admin.`) : who.role === 'owner' && owner ? h('small', {}, 'Changed under Ownership.') : null),
          mayRole && !byTeam ? h('select', { class: 'select hub-pick', 'aria-label': 'Role', 'data-changes': '', 'data-key': 'role', onchange: setRole }, [['member', 'Member'], ['admin', 'Admin']].map(([v, text]) => h('option', { value: v, selected: v === who.role }, text))) : h('span', { class: 'hub-end' }, ROLE[who.role])),
        owner && who.role === 'admin' && !byTeam ? h('div', { class: 'hub-row' }, h('span', { class: 'hub-words' }, h('b', {}, 'Manages admins'), h('small', {}, 'Can make others admins, and take it back.')), toggle(who.manage_admins, (on) => change({ manage_admins: on }).then(() => true, (e) => { oops(e); return false; }), { label: 'Manages admins', key: 'manage_admins' })) : null,
        h('div', { class: 'hub-row' }, h('span', { class: 'hub-words' }, h('b', {}, 'Teams'), h('small', {}, who.teams.length ? who.teams.map((x) => `${x.name}${x.admin ? ' (team admin)' : ''}`).join(', ') : 'In no team.')), mayTeams && teams.some((x) => !x.admin_team) ? act('Change', pickTeams, { key: 'teams', name: 'Change teams' }) : null)),

      head('Silicons', free.length ? act('Let them use another…', letUse, { mark: 'plus', key: 'let-use' }) : null),
      shown.length ? h('div', { class: 'hub-card' }, shown.map((s) => h('div', { class: 'hub-row' }, ctx.faceOfSilicon(s), h('span', { class: 'hub-words' }, h('b', {}, s.name), h('small', {}, because(s.why, teams))),
        s.own && s.why === 'person' ? back(s) : s.own && (s.why === 'everyone' || s.why?.startsWith('team:')) ? h('button', { class: 'btn sm ghost', type: 'button', 'data-key': `who:${s.handle}`, 'aria-label': `Change who can use ${s.name}`, onclick: () => ctx.go(`#/s/${s.handle}/settings/who`) }, 'Change') : null)))
        : note(`${who.me ? 'You' : who.name} can’t use any yet.`),

      who.rights ? [head('Rights to the Home', can.settings ? more(ctx, 'Change', '#/org/home') : null), h('div', { class: 'hub-card' }, RIGHTS.map(([right, title]) => h('div', { class: 'hub-row' }, h('span', { class: 'hub-words' }, h('b', {}, title)), h('span', { class: `hub-end${who.rights[right] ? '' : ' dim'}` }, who.rights[right] === 'person' ? 'Given to them' : who.rights[right] === 'admin' ? 'As an admin' : who.rights[right] ? `By the team ${teams.find((x) => `team:${x.id}` === who.rights[right])?.name || ''}` : 'No'))))] : null,

      person30 ? [head('Last 30 days', more(ctx, 'All', who.me ? '#/settings/privacy' : `#/org/activity/${who.uuid}`)), h('div', { class: 'hub-card org-numbers' }, number(person30.days, person30.days === 1 ? 'day here' : 'days here'), number(person30.sent, person30.sent === 1 ? 'message to silicons' : 'messages to silicons'), number(person30.calls, person30.calls === 1 ? 'call' : 'calls'))] : null,

      who.sign_ins ? [head('Signed in on', who.may_sign_out && who.sign_ins.length > 1 && !who.me ? act('Sign out everywhere', () => signOutAll(org, who, page.again), { kind: 'ghost', key: 'out-all' }) : null),
        who.sign_ins.length ? h('div', { class: 'hub-card' }, who.sign_ins.map((i) => signInRow(i, { end: mayEnd(ctx, who, i) ? signOutOne(who, i, page.again) : null }))) : note('Nowhere now.')] : null,

      may ? [head(''), h('div', { class: 'hub-card' },
        h('button', { class: 'hub-row', type: 'button', 'data-changes': '', 'data-key': 'handle', onclick: () => rename(ctx, who, page) }, icon('identification-card', 'hub-lead'), h('span', { class: 'hub-words' }, h('b', {}, 'Change handle'), h('small', {}, `Now ${bare(who.id)}`)), icon('caret-right', 'tail')),
        h('button', { class: 'hub-row danger', type: 'button', 'data-changes': '', 'data-key': 'remove', onclick: () => remove(ctx, who) }, icon('user-minus', 'hub-lead'), h('span', { class: 'hub-words' }, h('b', {}, `Remove from ${org.name}`)), icon('caret-right', 'tail')))] : null,
      who.me ? [head(''), h('div', { class: 'hub-card' }, h('button', { class: 'hub-row', type: 'button', onclick: () => ctx.go('#/org/leave') }, icon('sign-out', 'hub-lead'), h('span', { class: 'hub-words' }, h('b', {}, `Leave ${org.name}`)), icon('caret-right', 'tail')))] : null,
    ];
  } });
}

function rename(ctx, who, page) {
  const { org } = ctx.me;
  const say = h('p', { class: 'lead' });
  const was = bare(who.id).split('.')[0];
  const id = idField({ label: 'Handle', value: was, after: `.${org.org_id}`, onChange: () => { if (id) say.textContent = `${who.name}’s id becomes c:${id.value || '…'}.${org.org_id}. People who know the old one have to be told.`; } });
  say.textContent = `Now c:${was}.${org.org_id}. People who know it have to be told of a new one.`;
  modal({ title: `Change ${who.name}’s handle`, body: h('div', { class: 'stack' }, id.node, say), actions: [{ label: 'Cancel' }, { label: 'Change', kind: 'primary', run: async () => {
    if (!id.ok) { id.focus(); return false; }
    if (id.value === was) return true;
    try { page.set('who', await api(`/api/org/members/${enc(who.uuid)}`, { method: 'PATCH', body: { handle: id.value } })); } catch (e) { if (e.code !== 'handle_taken') throw e; id.problem(e.message); return false; }
    toast(`${who.name} is ${id.value}.${org.org_id} now.`);
    return true;
  } }] });
}
async function remove(ctx, who) {
  const { org } = ctx.me;
  const yes = await modal({ title: `Remove ${who.name} from ${org.name}?`, body: h('p', { class: 'lead' }, `${who.name} is signed out everywhere and loses ${org.name}’s chats and silicons. What ${who.name} made stays. Beetle tells ${who.name} that they’re no longer in ${org.name}, but not why, so a word from you helps.`),
    actions: [{ label: 'Cancel' }, { label: `Remove ${who.name}`, kind: 'danger', run: async () => { await api(`/api/org/members/${enc(who.uuid)}`, { method: 'DELETE', body: {} }); } }] });
  if (!yes) return;
  toast(`${who.name} isn’t in ${org.name} any more.`);
  ctx.go('#/org/members');
}
