// The pages of an organization in Settings (#/org and #/org/<section>): the overview, its silicons, and who may see and change
// its Home. org-sections.js says which of them there are for whom, and has the address of each.
import { api, h, icon, avatar, modal, oops, orgAvatar, toast, when } from './ui.js';
import { tightest, usageRings } from './home.js';
import { trouble } from './foot-say.js';
import { every, pick } from './hub-parts.js';
import { inviteDialog } from './org-invite.js';
import { act, known, livePage } from './org-data.js';
import { bare, faceOf, list, oneHome, plural } from './org-parts.js';
import { chosenChips, named, pickWho, runs } from './org-who.js';
import * as wishes from './silicon-requests.js';

const enc = encodeURIComponent;
export const ROLE = { owner: 'Owner', admin: 'Admin', member: 'Member' };
export const head = (title, ...end) => h('h3', { class: 'hub-label' }, h('span', {}, title), end.filter(Boolean).length ? h('span', { class: 'hub-acts' }, end) : null);
export const more = (ctx, label, to) => h('button', { class: 'btn sm ghost', type: 'button', 'data-key': `to:${to}`, onclick: () => ctx.go(to) }, label, icon('caret-right'));
export const note = (text) => h('p', { class: 'hub-note' }, text);
const ours = (ctx) => ctx.silicons.filter((s) => s.org?.org_id === ctx.me.org.org_id);
const running = (s) => ['running', 'starting'].includes(s.status?.state);
const STATE = { running: 'Running', starting: 'Starting', paused: 'Paused', stopped: 'Stopped', crashed: 'Stopped unexpectedly' };

// Everything that waits for this person: who asks to come in, silicons that are asked for, an ownership that is offered.
function waitingFor(ctx, { invites, owners }) {
  return [
    ...(invites?.asked || []).map((a) => h('button', { class: 'hub-row', type: 'button', 'data-key': `asked:${a.id}`, onclick: () => ctx.go('#/org/invites') }, faceOf(a.who),
      h('span', { class: 'hub-words' }, h('b', {}, `${a.who.name} asks to join`), a.note ? h('small', {}, `“${a.note}”`) : h('small', {}, when(a.at))), icon('caret-right', 'tail'))),
    ...wishes.waiting().filter((r) => r.org).map((r) => h('button', { class: 'hub-row', type: 'button', 'data-key': `wish:${r.id}`, onclick: () => wishes.look(r.id) }, avatar({ ...r.silicon, displayName: r.silicon.name }, 'sm'),
      h('span', { class: 'hub-words' }, h('b', {}, r.title), h('small', {}, r.says)), icon('caret-right', 'tail'))),
    ...(owners?.offers || []).filter((o) => o.mine).map((o) => h('button', { class: 'hub-row', type: 'button', 'data-key': `offer:${o.id}`, onclick: () => ctx.go('#/org/owners') }, faceOf(o.by),
      h('span', { class: 'hub-words' }, h('b', {}, `${o.by.name} offers you ownership of ${ctx.me.org.name}`), h('small', {}, 'You decide whether you take it.')), icon('caret-right', 'tail'))),
  ];
}

// ---------- the overview (#/org) ----------

export const number = (n, label) => h('div', { class: 'org-number' }, h('b', {}, n.toLocaleString()), h('small', {}, label));
export function overviewPage(ctx, box, t) {
  const { org, can, account } = ctx.me;
  const sees = can.activity === 'all' || can.activity === 'teams';
  const page = livePage(ctx, box, { still: t.still, from: { org: '/api/org', members: '/api/org/members', invites: can.invite && '/api/org/invites', activity: sees && '/api/org/activity', owners: can.owners ? '/api/org/owners' : { path: '/api/org/owners', or: null } }, draw: (d) => {
    const { counts, me } = d.org;
    const silicons = ours(ctx);
    const people = d.members.members;
    const waiting = waitingFor(ctx, d);
    const facts = [org.org_id, counts.members ? plural(counts.members, 'person', 'people') : null, counts.silicons ? plural(counts.silicons, 'silicon') : null].filter(Boolean).join(' · ');
    const bad = can.home ? trouble({ member: true, home: ctx.home, homeFailed: false }) : '';
    const made = ctx.home?.connected || [];
    const low = made.map((a) => [a, tightest(a)]).filter(([, m]) => m).sort((a, b) => a[1].left - b[1].left)[0];
    const sent = (d.activity?.by_day || []).reduce((n, x) => n + x.sent, 0);
    const calls = (d.activity?.by_day || []).reduce((n, x) => n + x.calls, 0);
    return [
      h('div', { class: 'org-top' }, orgAvatar(org, 'xl'), h('div', { class: 'org-top-words' }, h('h2', {}, org.name), h('p', {}, facts), h('p', {}, `You’re ${{ owner: 'an owner', admin: 'an admin', member: 'a member' }[org.role]}, as ${bare(account.id)}.`)),
        h('div', { class: 'org-top-acts' }, can.invite ? h('button', { class: 'btn', type: 'button', 'data-key': 'invite', onclick: () => inviteDialog({ me: ctx.me }).then((n) => n && page.again()) }, icon('user-plus'), 'Invite people') : null,
          can.make || can.ask ? h('button', { class: 'btn primary', type: 'button', 'data-key': 'new', onclick: () => ctx.go('#/new') }, icon('sparkle'), can.make ? 'New silicon' : 'Ask for a silicon') : null)),
      waiting.length ? [head('Waiting for you'), h('div', { class: 'hub-card' }, waiting)] : null,
      head('Silicons', more(ctx, 'All silicons', '#/org/silicons')),
      silicons.length ? h('div', { class: 'org-faces' }, silicons.slice(0, 8).map((s) => h('button', { type: 'button', 'data-key': `s:${s.handle}`, title: s.description || null, onclick: () => ctx.go(`#/s/${s.handle}`) }, avatar(s, 'lg'), h('b', {}, s.displayName), h('small', {}, running(s) ? 'Running' : s.stage && s.stage !== 'deployed' ? 'Not finished' : STATE[s.status?.state] || 'Stopped'))))
        : note(can.make ? `${org.name} has none yet.` : `${org.name} has no silicons for you yet.`),
      can.home ? [head('Home', can.settings ? more(ctx, 'Who can see it', '#/org/home') : null), h('div', { class: 'hub-card' }, h('button', { class: 'hub-row', type: 'button', 'data-key': 'home', onclick: () => ctx.go('#/settings/home') }, icon('house-simple', 'hub-lead'),
        h('span', { class: 'hub-words' }, h('b', {}, bad || (made.length ? `${plural(made.length, 'model account')} connected` : ctx.home ? 'No model account yet' : 'Looking at the Home…')), h('small', {}, low && ctx.home?.usage !== false ? `${low[0].name}: ${low[1].left}% left of its ${String(low[1].label || 'limit').toLowerCase()}` : 'The model accounts its silicons think with.')),
        can.usage ? h('span', { class: 'org-rings' }, made.slice(0, 4).map((a) => usageRings(a))) : null, icon('caret-right', 'tail'))), note(oneHome(org.name))] : null,
      d.activity ? [head(can.activity === 'teams' ? 'Last 30 days, in the teams you look after' : 'Last 30 days', more(ctx, 'Activity', '#/org/activity')), h('div', { class: 'hub-card org-numbers' }, number(d.activity.people.length, d.activity.people.length === 1 ? 'person was here' : 'people were here'), number(sent, sent === 1 ? 'message to silicons' : 'messages to silicons'), number(calls, calls === 1 ? 'call' : 'calls'))] : null,
      head(d.members.all ? 'People' : 'People you see', more(ctx, 'Members', '#/org/members')),
      h('div', { class: 'org-faces people' }, people.slice(0, 8).map((p) => h('button', { type: 'button', 'data-key': `p:${p.uuid}`, onclick: () => ctx.go(`#/org/members/${p.uuid}`) }, h('span', { class: 'org-face' }, faceOf({ ...p, id: p.id }, 'lg'), p.here ? h('i', { class: 'here', title: 'Here now' }) : null), h('b', {}, p.uuid === me.uuid ? 'You' : p.name), h('small', {}, p.role === 'member' ? (p.teams || []).map((x) => x.name).join(', ') : ROLE[p.role])))),
    ];
  } });
  ctx.onLeave(ctx.onShell(page.show));
}

// ---------- its silicons (#/org/silicons) ----------

export function siliconsPage(ctx, box, t) {
  const { org, can } = ctx.me;
  const page = livePage(ctx, box, { still: t.still, from: { all: '/api/org/silicons', org: '/api/org', teams: can.settings && '/api/org/teams' }, draw: (d) => {
    const all = d.all.silicons.map((s) => ({ ...s, ...(ctx.silicons.find((x) => x.handle === s.handle) || {}), for: s.for, guests_count: s.guests_count }));
    const mine = all.filter((s) => s.can?.manage);
    const ready = (s) => !s.stage || s.stage === 'deployed';
    const asked = wishes.known().items.filter((r) => r.org && (r.state === 'waiting' || r.mine));
    const who = (s) => (s.use?.who === 'everyone' || (!s.use?.who && d.org.settings?.use !== 'chosen') ? 'Everyone' : s.for || 'Only owners and admins');
    const toAll = (label, action, some) => (some.length > 1 ? act(label, () => every(ctx, action, some, page.show), { kind: 'ghost', key: action }) : null);
    return [
      can.settings ? [h('div', { class: 'hub-card' }, h('div', { class: 'hub-row pick-below' }, h('span', { class: 'hub-words' }, h('b', {}, 'New silicons are for'), h('small', {}, 'Each one can be changed by itself. Owners and admins can always use all of them.')),
        changes(pick([['everyone', `Everyone in ${org.name}`], ['chosen', 'Only who I choose']], d.org.settings?.use || 'everyone', async (use) => { const was = d.org; page.set('org', { ...was, settings: { ...was.settings, use } }); try { await api('/api/org/settings', { method: 'PATCH', body: { use } }); toast('Saved.'); } catch (e) { page.set('org', was); oops(e); } }, { label: 'New silicons are for', key: 'use' }))))] : null,
      asked.length ? [head(can.settings ? 'Waiting for an answer' : 'You asked for'), h('div', { class: 'hub-card' }, asked.map((r) => askRow(ctx, r)))] : null,
      head('Silicons', toAll('Start all', 'resume', mine.filter((s) => ready(s) && !running(s))), toAll('Pause all', 'pause', mine.filter((s) => ready(s) && running(s))),
        can.make || can.ask ? h('button', { class: 'btn sm', type: 'button', 'data-key': 'new', onclick: () => ctx.go('#/new') }, icon('plus'), can.make ? 'New silicon' : 'Ask for one') : null),
      all.length ? h('div', { class: 'hub-card' }, all.map((s) => {
        const manage = s.can?.manage;
        const to = !manage ? `#/s/${s.handle}` : ready(s) ? `#/s/${s.handle}/settings/who` : `#/s/${s.handle}`;
        return h('button', { class: 'hub-row', type: 'button', 'data-key': `s:${s.handle}`, onclick: () => ctx.go(to) }, avatar(s),
          h('span', { class: 'hub-words' }, h('b', {}, s.displayName), h('small', {}, [!ready(s) ? 'Not finished' : running(s) ? null : STATE[s.status?.state] || 'Stopped', s.description].filter(Boolean).join(' · ') || s.id)),
          manage ? h('span', { class: 'hub-end' }, h('span', {}, who(s)), h('small', {}, [s.guests_count ? plural(s.guests_count, 'guest') : '', s.maker ? `by ${s.maker.name}` : ''].filter(Boolean).join(' · '))) : null, icon('caret-right', 'tail'));
      })) : note(can.make ? `${org.name} has none yet. What you make here belongs to ${org.name}.` : `${org.name} has no silicons for you yet.`),
      note(oneHome(org.name)),
      d.all.elsewhere?.length ? [head('Bring one to Beetle'), h('div', { class: 'hub-card' }, d.all.elsewhere.map((s) => h('div', { class: 'hub-row' }, avatar({ id: s.id, uuid: s.uuid, displayName: s.name, pfp: s.pfp }), h('span', { class: 'hub-words' }, h('b', {}, s.name), h('small', {}, s.id)),
        act('Bring', () => bring(ctx, s, page), { name: `Bring ${s.name} to Beetle` })))), note(`${org.name}’s silicons that run somewhere else.`)] : null,
    ];
  } });
  ctx.onLeave(ctx.onShell(page.show));
}
const changes = (n) => { n.dataset.changes = ''; return n; };
function askRow(ctx, r) {
  const face = avatar({ id: r.wish.id, displayName: r.wish.name, seed: r.wish.seed, pfp: r.wish.pfp });
  const by = r.answeredBy?.name || 'An owner or admin';
  if (!r.mine) return h('button', { class: 'hub-row', type: 'button', 'data-key': `wish:${r.id}`, onclick: () => wishes.look(r.id) }, face, h('span', { class: 'hub-words' }, h('b', {}, r.title), h('small', {}, r.says)), icon('caret-right', 'tail'));
  const text = { waiting: 'Owners and admins were asked.', making: r.stopped ? r.says : 'It’s being made.', made: `${by} said yes.`, declined: `${by} said no.${r.reason ? ` “${r.reason}”` : ''}` }[r.state];
  const kids = [face, h('span', { class: 'hub-words' }, h('b', {}, r.made?.name || r.wish.name), h('small', {}, text))];
  return r.made ? h('button', { class: 'hub-row', type: 'button', onclick: () => ctx.go(`#/s/${r.made.handle}`) }, kids, icon('caret-right', 'tail')) : h('div', { class: 'hub-row' }, kids, h('span', { class: 'hub-end' }, when(r.at)));
}
async function bring(ctx, s, page) {
  const yes = await modal({ title: `Bring ${s.name} to Beetle?`, body: h('p', { class: 'lead' }, `It stops where it runs now, because it gets a new key. Then it lives in ${ctx.me.org.name}’s Home.`), actions: [{ label: 'Cancel' }, { label: `Bring ${s.name}`, kind: 'primary', run: async () => (await api('/api/org/silicons/bring', { method: 'POST', body: { uuid: s.uuid } })) }] });
  if (!yes?.handle) return;
  ctx.patch(yes);
  page.again();
  ctx.go(`#/s/${yes.handle}`);
}

// ---------- who may see and change the Home (#/org/home) ----------

export const RIGHTS = [
  ['home', 'See the Home', 'Its model accounts by name, its silicons and its models. Not how much is used.', 'eye'],
  ['usage', 'See usage', 'Limits, and how much is used.', 'gauge'],
  ['configure', 'Change the Home', 'Connect and remove model accounts, and choose models. Includes the two above.', 'sliders-horizontal'],
  ['make', 'Make silicons', 'And look after the ones they made.', 'sparkle'],
];
const open = new Set();                                     // the rights whose people are shown
// Who has a right now, with the reason: owners and admins, and the people and teams it was given to. Who may change the Home sees it and its usage too.
function whoNow(page, right, { rights, teams, people }) {
  const given = [rights[right], ...(right === 'home' || right === 'usage' ? [rights.configure] : [])];
  const why = (p) => {
    if (runs(p)) return ROLE[p.role];
    if (right === 'make' && (p.teams || []).some((x) => x.admin)) return 'Team admin';
    if (given.some((g) => g.people.includes(p.uuid))) return 'Chosen';
    return teams.find((x) => given.some((g) => g.teams.includes(x.id)) && x.members.includes(p.uuid))?.name || '';
  };
  const now = people.map((p) => [p, why(p)]).filter(([, y]) => y);
  const on = open.has(right);
  return h('div', { class: 'who-now' }, h('button', { class: 'btn sm ghost', type: 'button', 'data-key': `now:${right}`, 'aria-expanded': String(on), onclick: () => { if (on) open.delete(right); else open.add(right); page.show(); } }, icon(on ? 'caret-down' : 'caret-right'), `${plural(now.length, 'person', 'people')} now`),
    on ? h('ul', {}, now.map(([p, y]) => h('li', {}, faceOf(p, 'xs'), h('span', {}, p.name), h('small', {}, y)))) : null);
}
export function rightsPage(ctx, box, t) {
  const { org } = ctx.me;
  livePage(ctx, box, { still: t.still, from: { org: '/api/org', teams: '/api/org/teams', members: '/api/org/members' }, draw: (d, page) => {
    const { rights } = d.org.settings;
    const { teams } = d.teams;
    const people = d.members.members;
    const save = async (right, next) => {
      const was = known('/api/org');
      const back = { teams: rights[right].teams, people: rights[right].people };
      const put = (v) => api('/api/org/settings', { method: 'PATCH', body: { rights: { [right]: v } } });
      page.set('org', { ...was, settings: { ...was.settings, rights: { ...rights, [right]: { ...rights[right], ...next } } } });
      try { const got = await put(next); page.set('org', { ...known('/api/org'), settings: got.settings }); toast('Saved.', '', { action: { label: 'Undo', run: () => save(right, back) }, for: 10000 }); } catch (e) { page.set('org', was); oops(e); }
    };
    const made = ctx.home?.connected || [];
    return [
      h('div', { class: 'hub-card' }, h('button', { class: 'hub-row', type: 'button', 'data-key': 'open', onclick: () => ctx.go('#/settings/home') }, icon('house-simple', 'hub-lead'), h('span', { class: 'hub-words' }, h('b', {}, `Open ${org.name}’s Home`), h('small', {}, made.length ? list(made.slice(0, 3).map((a) => a.name)) + (made.length > 3 ? ` and ${made.length - 3} more` : '') : 'The model accounts its silicons think with, and what is left of them.')), icon('caret-right', 'tail'))),
      note(oneHome(org.name)),
      head('Who can also'),
      h('p', { class: 'hub-note first' }, 'Owners and admins always can. Give a right to teams or to single people.'),
      h('div', { class: 'hub-card' }, RIGHTS.map(([right, title, about, mark]) => {
        const value = { teams: rights[right].teams, people: rights[right].people };
        const give = async () => { const got = await pickWho({ title: `Who can ${title[0].toLowerCase()}${title.slice(1)}?`, text: right === 'make' ? MADE_IN : '', teams, people, value, always: (m) => (runs(m) ? `${ROLE[m.role]}, always` : '') }); if (got) await save(right, got); };
        return h('div', { class: 'hub-row who-right', 'data-setting': right }, icon(mark, 'hub-lead'), h('div', { class: 'hub-words' }, h('b', {}, title), h('small', {}, about),
          chosenChips({ value, teams, people, add: give, without: (kind, id) => save(right, { ...value, [kind]: value[kind].filter((x) => x !== id) }) }),
          right === 'make' && named(value, teams, people).length ? h('small', {}, MADE_IN) : null,
          whoNow(page, right, { rights, teams, people })));
      })),
    ];
  } });
}
const MADE_IN = 'At Silicon Organizations it’ll say that you made them. Beetle notes who asked.';
