// The teams of an organization, in Settings (#/org/teams), and one of them (#/org/teams/<id>): who is in it and who looks after
// it, the silicons it can use, and what it may do with the Home. Who looks after a team changes who is in it, and nothing else.
import { api, field, h, icon, modal, oops, toast } from './ui.js';
import { act, known, livePage } from './org-data.js';
import { bare, faceOf, list, plural } from './org-parts.js';
import { inviteDialog } from './org-invite.js';
import { toggle } from './hub-parts.js';
import { pickSilicons, pickWho, runs, teamFace } from './org-who.js';
import { RIGHTS, ROLE, head, more, note } from './org-pages.js';

const enc = encodeURIComponent;
const mayAll = (ctx, org) => ctx.me.can.teams && (ctx.me.org.role === 'owner' || org.admins_manage_teams !== false);
export function teamsPage(ctx, box, t) {
  const at = h('div', { class: 'org-page' });
  box.append(at);
  if (t.at) oneTeam(ctx, at, t, t.at); else allTeams(ctx, at, t);
}

function allTeams(ctx, box, t) {
  const { org, can } = ctx.me;
  const page = livePage(ctx, box, { still: t.still, from: { teams: '/api/org/teams', org: '/api/org', members: '/api/org/members' }, draw: (d) => {
    const { teams } = d.teams;
    const may = mayAll(ctx, d.org);
    return [
      head(plural(teams.length, 'team'), may ? act('New team', () => teamDialog(ctx, { people: d.members.members }).then((made) => made && ctx.go(`#/org/teams/${made.id}`)), { mark: 'plus', key: 'new' }) : null),
      teams.length ? h('div', { class: 'hub-card' }, teams.map((x) => h('button', { class: 'hub-row', type: 'button', 'data-key': x.id, onclick: () => ctx.go(`#/org/teams/${x.id}`) }, teamFace(''),
        h('span', { class: 'hub-words' }, h('b', {}, x.name), x.description ? h('small', {}, x.description) : null),
        h('span', { class: 'hub-end' }, h('span', {}, plural(x.members.length, 'person', 'people')), x.admin_team ? h('small', {}, 'Admins') : null), icon('caret-right', 'tail'))))
        : note(can.teams ? 'No teams yet. With a team you can give a silicon, or a right, to several people at once.' : 'You’re in no team.'),
      org.role === 'owner' ? [head(''), h('div', { class: 'hub-card' }, h('div', { class: 'hub-row' }, h('span', { class: 'hub-words' }, h('b', {}, 'Admins can manage teams'), h('small', {}, 'Off: only owners make and change teams. Who looks after a team still decides who is in it.')),
        toggle(d.org.admins_manage_teams !== false, async (on) => { try { page.set('org', await api('/api/org', { method: 'PATCH', body: { admins_manage_teams: on } })); toast('Saved.'); return true; } catch (e) { oops(e); return false; } }, { label: 'Admins can manage teams', key: 'admins_manage_teams' })))] : null,
    ];
  } });
}

// A new one, or another name for one there is. Answers the team.
function teamDialog(ctx, { team = null, people = [] } = {}) {
  const name = h('input', { class: 'input', value: team?.name || '', maxlength: '60', placeholder: 'Design', autocomplete: 'off' });
  const about = h('input', { class: 'input', value: team?.description || '', maxlength: '200', placeholder: 'How it looks and reads.', autocomplete: 'off' });
  let members = [];
  const who = h('div', { class: 'field-hint' }, 'Nobody yet.');
  const choose = h('button', { class: 'btn sm', type: 'button', onclick: async () => {
    const got = await pickWho({ title: 'Who is in it?', teams: null, people, value: { people: members } });
    if (!got) return;
    members = got.people;
    who.textContent = members.length ? list(members.map((u) => people.find((p) => p.uuid === u)?.name).filter(Boolean)) : 'Nobody yet.';
  } }, icon('plus'), 'Choose people');
  setTimeout(() => { if (matchMedia('(pointer: fine)').matches) name.focus(); });
  return modal({ title: team ? `Change ${team.name}` : 'New team', body: h('div', { class: 'stack' }, field('Name', name), field('What it is for', about, 'You can leave this empty.'), team ? null : h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'People'), who, h('div', {}, choose))),
    actions: [{ label: 'Cancel' }, { label: team ? 'Save' : 'Make team', kind: 'primary', run: () => {
      if (!name.value.trim()) { toast('Give it a name.'); name.focus(); return false; }
      const body = { name: name.value.trim(), description: about.value.trim() };
      return team ? api(`/api/org/teams/${enc(team.id)}`, { method: 'PATCH', body }) : api('/api/org/teams', { method: 'POST', body: { ...body, members } });
    } }] }).then((v) => (v?.id ? v : null));
}

function oneTeam(ctx, box, t, id) {
  const { org, can } = ctx.me;
  const path = `/api/org/teams/${enc(id)}`;
  const page = livePage(ctx, box, { still: t.still, from: { teams: '/api/org/teams', org: '/api/org', members: '/api/org/members', own: '/api/org/silicons' }, draw: (d) => {
    const team = d.teams.teams.find((x) => x.id === id);
    if (!team) return h('div', { class: 'welcome' }, h('div', { class: 'welcome-in' }, h('h1', {}, 'That team isn’t there any more.'), h('div', { class: 'row' }, h('button', { class: 'btn', type: 'button', onclick: () => ctx.go('#/org/teams') }, 'Back'))));
    t.titled(team.name);
    const all = mayAll(ctx, d.org);
    const may = all || (can.team_admin || []).includes(id);
    const took = (next) => page.set('teams', { ...d.teams, teams: d.teams.teams.map((x) => (x.id === id ? next : x)) });
    const change = async (body) => { took(await api(path, { method: 'PATCH', body })); };
    const people = d.members.members;
    const inIt = team.members.map((u) => people.find((p) => p.uuid === u)).filter(Boolean).sort((a, b) => team.admins.includes(b.uuid) - team.admins.includes(a.uuid) || a.name.localeCompare(b.name));
    const add = async () => {
      const got = await pickWho({ title: `Who is in ${team.name}?`, teams: null, people, value: { people: team.members } });
      if (!got) return;
      const plus = got.people.filter((u) => !team.members.includes(u));
      const minus = team.members.filter((u) => !got.people.includes(u));
      if (plus.length || minus.length) { await change({ add: plus, remove: minus }); toast('Saved.'); }
    };
    const out = (p) => act('', async () => { await change({ remove: [p.uuid] }); toast(`${p.name} isn’t in ${team.name} any more.`, '', { action: { label: 'Undo', run: () => change({ add: [p.uuid] }).catch(oops) }, for: 10000 }); }, { kind: 'icon ghost', mark: 'x', name: `Take ${p.name} out of ${team.name}` });
    const setAdmin = (p) => async (e) => {
      const on = e.target.value === 'admin';
      try { await change({ admins: on ? [...team.admins, p.uuid] : team.admins.filter((u) => u !== p.uuid) }); toast(on ? `${p.name} looks after ${team.name} now.` : 'Saved.'); } catch (err) { e.target.value = on ? '' : 'admin'; oops(err); }
    };
    // Its silicons: the ones it was chosen for. One that is for everyone needs no team.
    const silicons = d.own.silicons;
    const its = team.silicons.map((x) => silicons.find((s) => s.handle === x)).filter(Boolean);
    const mine = silicons.filter((s) => s.can?.manage);
    const forAll = (s) => s.use?.who === 'everyone' || (!s.use?.who && d.org.settings?.use === 'everyone');
    const choose = async () => {
      const got = await pickSilicons({ title: `What can ${team.name} use?`, silicons: mine, value: team.silicons, fixed: (s) => (forAll(s) ? `For everyone in ${org.name}` : '') });
      if (!got) return;
      for (const s of mine.filter((x) => !forAll(x) && got.includes(x.handle) !== team.silicons.includes(x.handle))) {
        const on = got.includes(s.handle);
        const at = `/api/silicons/${enc(s.handle)}/who`;
        const { use } = known(at) || { use: s.use };
        await api(at, { method: 'PUT', body: { use: { who: 'chosen', people: use?.people || [], teams: on ? [...(use?.teams || []), id] : (use?.teams || []).filter((x) => x !== id) } } });
      }
      toast('Saved.');
      page.again();
    };
    const rights = d.org.settings?.rights;
    const setRight = (right) => async (on) => {
      const was = rights[right];
      const teams = on ? [...was.teams, id] : was.teams.filter((x) => x !== id);
      try { const got = await api('/api/org/settings', { method: 'PATCH', body: { rights: { [right]: { teams, people: was.people } } } }); page.set('org', { ...d.org, settings: got.settings }); toast('Saved.'); return true; } catch (e) { oops(e); return false; }
    };
    return [
      h('div', { class: 'org-top' }, teamFace('xl'), h('div', { class: 'org-top-words' }, h('h2', {}, team.name), team.description ? h('p', {}, team.description) : null, team.admin_team ? h('p', {}, `Everyone in it is an admin of ${org.name}.`) : null),
        h('div', { class: 'org-top-acts' }, all ? h('button', { class: 'btn', type: 'button', 'data-changes': '', 'data-key': 'change', onclick: () => teamDialog(ctx, { team }).then((v) => v && took(v)) }, 'Change') : null,
          may && can.invite ? h('button', { class: 'btn', type: 'button', 'data-key': 'invite', onclick: () => inviteDialog({ me: ctx.me, team: id }).then((n) => n && page.again()) }, icon('user-plus'), 'Invite') : null)),

      head(plural(team.members.length, 'person', 'people'), may ? act('Add or remove', add, { mark: 'plus', key: 'people' }) : null),
      inIt.length ? h('div', { class: 'hub-card' }, inIt.map((p) => h('div', { class: 'hub-row team-person' }, faceOf(p), h('button', { class: 'hub-words as-link', type: 'button', 'data-key': `p:${p.uuid}`, onclick: () => ctx.go(`#/org/members/${p.uuid}`) }, h('b', {}, p.name), h('small', {}, [bare(p.id), runs(p) ? ROLE[p.role] : null].filter(Boolean).join(' · '))),
        may ? h('select', { class: 'select hub-pick', 'aria-label': `What ${p.name} is in ${team.name}`, 'data-changes': '', 'data-key': `is:${p.uuid}`, onchange: setAdmin(p) }, h('option', { value: '', selected: !team.admins.includes(p.uuid) }, 'Member'), h('option', { value: 'admin', selected: team.admins.includes(p.uuid) }, 'Team admin')) : team.admins.includes(p.uuid) ? h('span', { class: 'hub-end' }, 'Team admin') : null,
        may ? out(p) : null))) : note('Nobody is in it yet.'),
      may ? note('A team admin decides who is in the team, can invite people into it and make silicons, and sees when its people were here.') : null,

      head('Silicons', mine.some((s) => !forAll(s)) ? act('Change', choose, { key: 'silicons', name: 'Change its silicons' }) : null),
      its.length ? h('div', { class: 'hub-card' }, its.map((s) => h('button', { class: 'hub-row', type: 'button', 'data-key': `s:${s.handle}`, onclick: () => ctx.go(s.can?.manage ? `#/s/${s.handle}/settings/who` : `#/s/${s.handle}`) }, ctx.faceOfSilicon(s), h('span', { class: 'hub-words' }, h('b', {}, s.displayName), s.description ? h('small', {}, s.description) : null), icon('caret-right', 'tail')))) : null,
      note(its.length ? `And every silicon that is for everyone in ${org.name}.` : `The silicons that are for everyone in ${org.name}, and no others.`),

      rights ? [head('Rights to the Home', more(ctx, 'All rights', '#/org/home')), h('div', { class: 'hub-card' }, RIGHTS.map(([right, title, about]) => h('div', { class: 'hub-row' }, h('span', { class: 'hub-words' }, h('b', {}, title), h('small', {}, about)), team.admin_team ? h('span', { class: 'hub-end' }, 'As admins') : toggle(rights[right].teams.includes(id), setRight(right), { label: title, key: `right:${right}` }))))]
        : team.rights?.length ? [head('Rights to the Home'), note(`${list(RIGHTS.filter(([r]) => team.rights.includes(r)).map(([, title]) => title))}.`)] : null,

      all ? [head(''), h('div', { class: 'hub-card' }, h('button', { class: 'hub-row danger', type: 'button', 'data-changes': '', 'data-key': 'delete', onclick: () => gone(ctx, team, silicons) }, icon('trash', 'hub-lead'), h('span', { class: 'hub-words' }, h('b', {}, 'Delete team')), icon('caret-right', 'tail')))] : null,
    ];
  } });
}
async function gone(ctx, team, silicons) {
  const alone = silicons.filter((s) => s.use?.who === 'chosen' && s.use.teams.length === 1 && s.use.teams[0] === team.id && !s.use.people.length);
  const yes = await modal({ title: `Delete ${team.name}?`, body: h('div', { class: 'stack' }, h('p', { class: 'lead' }, `Its people stay in ${ctx.me.org.name}, and lose what they had only by this team.`), alone.length ? h('p', { class: 'lead' }, `${alone.length === 1 ? `${alone[0].displayName} is` : `${alone.length} silicons are`} only for this team. After this, only owners and admins can use ${alone.length === 1 ? 'it' : 'them'}.`) : null),
    actions: [{ label: 'Cancel' }, { label: 'Delete team', kind: 'danger', run: async () => { await api(`/api/org/teams/${enc(team.id)}`, { method: 'DELETE', body: {} }); } }] });
  if (!yes) return;
  toast(`${team.name} is gone.`);
  ctx.go('#/org/teams');
}
