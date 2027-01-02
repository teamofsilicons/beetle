// Who something in an organization is for: teams and people together, in one choice. The same for who can use a silicon, who may
// see the Home and who is in a team. And the page "Who can use it" of a silicon, with the same question where one is made.
import { api, h, icon, avatar, modal, oops, toast } from './ui.js';
import { act, known, lines, livePage, read, redrawn } from './org-data.js';
import { failed, faceOf, list, oneHome, plural, tellOnly } from './org-parts.js';
import { toggle } from './hub-parts.js';

const enc = encodeURIComponent;
const ROLE = { owner: 'Owner', admin: 'Admin', member: '' };
export const teamFace = (size = 'sm') => h('span', { class: `avatar ${size} team` }, icon('users-three', 'fill'));
export const runs = (m) => m.role === 'owner' || m.role === 'admin';
export const named = (value, teams, people) => [...value.teams.map((id) => teams.find((t) => t.id === id)?.name), ...value.people.map((id) => people.find((p) => p.uuid === id)?.name)].filter(Boolean);

// ---------- choosing them ----------

// Something out of a list, in a dialog. `groups(has)`: what there is, as [{ title, in, rows: [{ id, face, name, about, fixed }] }];
// `in` is the name of the set a row's id goes into, `has(...words)` whether it is looked for. `value`: { [in]: [ids] }.
// `one`: a single thing is chosen, and the first press is the answer's. Answers { [in]: [ids] }, or undefined when given up.
export function pickFrom({ title, text = '', find = 'Find', none = 'Nothing by that name.', groups, value, done = 'Done', min = 0, one = false, many = false, more = null }) {
  const chosen = Object.fromEntries(Object.entries(value).map(([k, ids]) => [k, new Set(ids)]));
  const box = h('div', { class: 'pick-list', role: 'listbox', 'aria-multiselectable': one ? null : 'true', 'aria-label': title });
  const input = h('input', { class: 'input', type: 'search', placeholder: find, 'aria-label': find, autocomplete: 'off', spellcheck: 'false' });
  const press = (set, id) => { const was = set.has(id); if (one) for (const s of Object.values(chosen)) s.clear(); if (was && !one) set.delete(id); else set.add(id); draw(); };
  const row = (set, { id, face, name, about, fixed }) => h('button', { class: 'pick-row', type: 'button', role: 'option', 'data-key': id, 'aria-selected': String(!!fixed || set.has(id)), disabled: !!fixed, onclick: () => press(set, id) },
    face, h('span', { class: 'pick-name' }, name, about ? h('small', {}, about) : null), h('span', { class: 'pick-mark', 'aria-hidden': 'true' }, icon('check')));
  function draw() {
    const q = input.value.trim().toLowerCase();
    const shown = groups((...words) => !q || words.some((w) => String(w || '').toLowerCase().includes(q))).filter((g) => g.rows.length);
    redrawn(box, () => box.replaceChildren(...(shown.length ? shown.flatMap((g) => [g.title ? h('div', { class: 'pick-head' }, g.title) : null, ...g.rows.map((r) => row(chosen[g.in], r))]).filter(Boolean) : [h('p', { class: 'pick-none' }, none)])));
  }
  input.addEventListener('input', draw);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); box.querySelector('.pick-row:not(:disabled)')?.focus(); }
    if (e.key === 'Enter' && !e.isComposing && input.value.trim()) { e.preventDefault(); const first = box.querySelector('.pick-row:not(:disabled)'); if (first) { first.click(); input.value = ''; draw(); } }
  });
  box.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const all = [...box.querySelectorAll('.pick-row:not(:disabled)')];
    const to = all[all.indexOf(document.activeElement) + (e.key === 'ArrowDown' ? 1 : -1)];
    (to || input).focus();
  });
  draw();
  return modal({ title, body: h('div', { class: 'pick' }, text ? h('p', { class: 'lead' }, text) : null, many ? input : null, box, more),
    actions: [{ label: 'Cancel' }, { label: done, kind: 'primary', run: () => {
      const out = Object.fromEntries(Object.entries(chosen).map(([k, set]) => [k, [...set]]));
      if (Object.values(out).flat().length < (one ? 1 : min)) { toast(one ? 'Choose one.' : 'Choose at least one.'); return false; }
      return out;
    } }] }).then((v) => (v && typeof v === 'object' ? v : undefined));
}

// Answers { teams: [id], people: [uuid] }, or undefined when it was given up. `always(person)`: why somebody is in it whatever is
// chosen ("Owner"); they are shown, and can't be taken out. `teams: null` leaves teams out.
export function pickWho({ title, text = '', teams = [], people = [], value = { teams: [], people: [] }, always = () => '', done, min = 0, one = false, more = null }) {
  const find = !teams?.length ? 'Find a person' : people.length ? 'Find a team or person' : 'Find a team';
  return pickFrom({ title, text, find, none: people.length ? 'Nobody by that name.' : 'No team by that name.', value: { teams: value.teams || [], people: value.people || [] }, done, min, one, more, many: people.length + (teams?.length || 0) > 7, groups: (has) => [
    { title: people.length ? 'Teams' : '', in: 'teams', rows: (teams || []).filter((x) => !x.admin_team && has(x.name)).map((x) => ({ id: x.id, face: teamFace(), name: x.name, about: plural(x.members.length, 'person', 'people') })) },
    { title: teams?.length ? 'People' : '', in: 'people', rows: people.filter((x) => has(x.name, x.handle, ...(x.teams || []).map((y) => y.name))).sort((a, b) => !!always(a) - !!always(b) || a.name.localeCompare(b.name))
      .map((x) => ({ id: x.uuid, face: faceOf(x), name: x.name, about: always(x) || (x.teams || []).map((y) => y.name).join(', '), fixed: always(x) })) }] });
}
// Silicons. `about(s)` is the line under a name, `fixed(s)` why one is in it whatever is chosen. Answers their handles.
export const pickSilicons = ({ title, text = '', silicons, value = [], about = (s) => s.description, fixed = () => '', done, min = 0, one = false }) => pickFrom({ title, text, find: 'Find a silicon', none: 'No silicon by that name.', value: { silicons: value }, done, min, one, many: silicons.length > 7,
  groups: (has) => [{ in: 'silicons', rows: silicons.filter((s) => has(s.displayName, s.handle)).map((s) => ({ id: s.handle, face: avatar(s, 'sm'), name: s.displayName, about: fixed(s) || about(s), fixed: fixed(s) })) }] }).then((v) => v?.silicons);

// What is chosen, as chips that can be taken away one by one, and the button that opens the choice.
export function chosenChips({ value, teams, people, add, without, label = 'Add' }) {
  const chip = (face, name, off, key) => h('span', { class: 'chip who-chip', 'data-key': key }, face, h('span', {}, name), h('button', { type: 'button', 'data-changes': '', 'aria-label': `Take ${name} away`, onclick: off }, icon('x')));
  const t = value.teams.map((id) => teams.find((x) => x.id === id)).filter(Boolean);
  const p = value.people.map((id) => people.find((x) => x.uuid === id)).filter(Boolean);
  return h('div', { class: 'chips who-chips' },
    t.map((x) => chip(h('span', { class: 'avatar xs team' }, icon('users-three', 'fill')), x.name, () => without('teams', x.id), x.id)),
    p.map((x) => chip(faceOf(x, 'xs'), x.name, () => without('people', x.uuid), x.uuid)),
    act(label, add, { mark: 'plus', key: 'add-who' }));
}

// ---------- who can use a silicon ----------

const only = (name, org) => `Only these people can talk to ${name}. ${org}’s other silicons can still read its files, so don’t keep secrets in it.`;
// Who can use one whatever is chosen: owners, admins, and who made it. `maker`: { uuid, name, me }, or null when that is one of the first two.
const alwaysCan = (maker) => (m) => (runs(m) ? `${ROLE[m.role]}, always` : m.uuid === maker?.uuid ? `${maker.me ? 'You' : 'Made it'}, always` : '');
const makerOf = (made, people, me) => { const m = made && people.find((p) => p.uuid === made.uuid); return m && !runs(m) ? { uuid: m.uuid, name: m.name, me: m.uuid === me.uuid } : null; };
const always = (maker) => (!maker ? 'Owners and admins can always use it.' : maker.me ? 'You, owners and admins can always use it.' : `Owners, admins and ${maker.name}, who made it, can always use it.`);
// Three ways, as one question. `use` is { who, teams, people }; `now`: what the organization decides for all ("everyone" | "chosen").
function ways({ org, use, now, name, teams, people, maker, set }) {
  const choose = async () => {
    const got = await pickWho({ title: `Who can use ${name || 'it'}?`, teams, people, value: use, always: alwaysCan(maker) });
    if (got) await set({ who: 'chosen', ...got }); else if (use.who !== 'chosen') draw();
  };
  const group = `use-${Math.random().toString(36).slice(2)}`;
  const box = h('div', { class: 'hub-card who-ways', role: 'radiogroup', 'aria-label': 'Who can use it' });
  const way = (who, title, about, more = null) => h('div', { class: 'who-way' }, h('label', { class: 'hub-row' },
    h('input', { type: 'radio', name: group, checked: use.who === who, 'data-changes': '', 'data-key': `use-${who}`, onchange: () => (who === 'chosen' ? choose() : set({ who, teams: [], people: [] })) }),
    h('span', { class: 'hub-words' }, h('b', {}, title), about ? h('small', {}, about) : null)), more);
  const without = (kind, id) => set({ ...use, [kind]: use[kind].filter((x) => x !== id) });
  function draw() {
    box.replaceChildren(
      way(null, `Like the rest of ${org.name}`, now ? `Now: ${now === 'everyone' ? 'everyone' : 'only who is chosen'}.` : 'As its owners and admins decide for new silicons.'),
      way('everyone', `Everyone in ${org.name}`, null),
      way('chosen', 'Only who I choose', null, use.who === 'chosen' ? h('div', { class: 'who-chosen' },
        use.teams.length + use.people.length ? null : h('p', { class: 'field-hint' }, !maker ? 'Nobody yet, so only owners and admins can use it.' : `Nobody yet, so only ${maker.me ? 'you' : maker.name}, owners and admins can use it.`),
        chosenChips({ value: use, teams, people, add: choose, without, label: 'Add teams or people' }),
        h('p', { class: 'field-hint' }, only(name || 'it', org.name))) : null));
  }
  draw();
  return box;
}

// Where a silicon is made. `form.use` is what was chosen; teams and people are read when the page opens.
export function useField({ ctx, form }) {
  const { org, account: me } = ctx.me;
  form.use ||= { who: null, teams: [], people: [] };
  const at = h('div', {});
  const can = h('span', { class: 'field-hint' }, always(null));
  const draw = () => {
    const teams = known('/api/org/teams')?.teams;
    const people = known('/api/org/members')?.members;
    if (!teams || !people) { at.replaceChildren(lines(3)); return; }
    can.textContent = always(makerOf(me, people, me));
    redrawn(at, () => at.replaceChildren(ways({ org, use: form.use, now: known('/api/org')?.settings?.use || null, name: form.name.trim(), teams, people, maker: makerOf(me, people, me), set: (use) => { form.use = use; draw(); } })));
  };
  const load = () => Promise.all(['/api/org', '/api/org/teams', '/api/org/members'].map(read)).then(draw, (e) => { if (!known('/api/org/teams')) at.replaceChildren(failed(e, load)); });
  draw();
  load();
  return h('div', { class: 'field use-field' }, h('span', { class: 'field-label' }, 'Who can use it?'), at,
    can, h('span', { class: 'field-hint' }, `${oneHome(org.name)} ${tellOnly}`));
}

// A guest can't be put back with a press: they would have to be asked again. So it is asked first. Answers true when it was done.
export async function takeOut(guest, silicon) {
  const who = guest.name || guest.id;
  return await modal({ title: `Take ${who} out?`, body: h('p', { class: 'lead' }, `${who} can’t talk to ${silicon.displayName} any more. To come back, ${who} needs a new invitation.`), actions: [{ label: 'Cancel' }, { label: 'Take out', kind: 'danger', run: async () => {
    await api(`/api/silicons/${enc(silicon.handle)}/share/guests/${enc(guest.id)}`, { method: 'DELETE', body: {} });
    toast(`${who} can’t talk to ${silicon.displayName} any more.`);
  } }] }) === true;
}

// Somebody who waits to be let in, with what they wrote. `answer(yes)` does it.
export const askedRow = (a, about, answer) => h('div', { class: 'hub-row who-row asked' }, faceOf(a.who), h('span', { class: 'hub-words' }, h('b', {}, a.who.name), about ? h('small', {}, about) : null), a.note ? h('p', { class: 'asked-note' }, `“${a.note}”`) : null,
  h('span', { class: 'asked-acts' }, [false, true].map((yes) => act(yes ? 'Let in' : 'Say no', () => answer(yes), { kind: yes ? 'primary' : '', name: `${yes ? 'Let in' : 'Say no to'} ${a.who.name}`, key: `${yes ? 'yes' : 'no'}:${a.id}` }))));
export const shareAt = (s) => `/api/silicons/${enc(s.handle)}/share`;
// Lets a person in, or says no. Answers the silicon's guests as they are then.
export async function answerGuest(s, a, yes) {
  const got = await api(`${shareAt(s)}/asked/${enc(a.id)}`, { method: 'POST', body: { answer: yes ? 'yes' : 'no' } });
  toast(yes ? `${a.who.name} can talk to ${s.displayName} now.` : `${a.who.name} wasn’t let in.`);
  return got;
}

const WHY = (p, teams, org) => (p.why === 'everyone' ? `Everyone in ${org}` : p.why === 'owner' ? 'Owner' : p.why === 'admin' ? 'Admin' : p.why === 'maker' ? 'Made it' : p.why?.startsWith('team:') ? teams.find((t) => `team:${t.id}` === p.why)?.name || 'In a team' : p.why === 'person' ? 'Chosen' : '');
let everybody = false;                                     // the whole list of who can use one is open

// The part "Who can use it" of a silicon's settings (settings.js). `e` is that page: { ctx, s, took }.
export function whoPage(e, { still }) {
  const { ctx, s } = e;
  const { org, account: me } = ctx.me;
  const box = h('div', { class: 'org-page' });
  const at = `/api/silicons/${enc(s.handle)}/who`;
  livePage(ctx, box, { still, from: { who: at, teams: '/api/org/teams', members: '/api/org/members', share: s.can?.guests && shareAt(s) }, draw: ({ who, share, teams: { teams }, members: { members } }, page) => {
    const { use } = who;
    const maker = makerOf(who.people.find((p) => p.why === 'maker'), members, me);          // only while they may make silicons: the server knows
    // At once, and for ten seconds the way back.
    const save = async (body, back = null) => {
      const was = known(at);
      page.set('who', { ...was, ...body });
      try {
        const got = await api(at, { method: 'PUT', body });
        page.set('who', got);
        ctx.patch({ ...s, use: got.use, open: got.open });
        const lost = got.lost || [];
        const words = lost.length ? `${lost.length > 2 ? `${lost[0]} and ${lost.length - 1} others` : list(lost)} can’t use ${s.displayName} any more.` : 'Saved.';
        toast(words, '', back ? { action: { label: 'Undo', run: () => save(back) }, for: 10000 } : {});
      } catch (err) { page.set('who', was); oops(err); }
    };
    const shown = everybody ? who.people : who.people.slice(0, 6);
    const { length: n } = who.people;
    return [
      ways({ org, use, now: who.org_use, name: s.displayName, teams, people: members, maker, set: (next) => save({ use: next }, { use }) }),
      h('p', { class: 'hub-note' }, always(maker)),
      h('h3', { class: 'hub-label' }, h('span', {}, 'Who that is now'), h('span', {}, who.all === false ? '' : plural(n, 'person', 'people'))),
      h('div', { class: 'hub-card' }, shown.map((p) => h('div', { class: 'hub-row who-row' }, faceOf(p), h('span', { class: 'hub-words' }, h('b', {}, p.name)), h('span', { class: 'hub-end' }, WHY(p, teams, org.name)))),
        n > shown.length ? h('button', { class: 'hub-row', type: 'button', 'data-key': 'everybody', onclick: () => { everybody = true; page.show(); } }, h('span', { class: 'hub-words' }, h('b', {}, `All ${n}`)), icon('caret-down', 'tail')) : null),
      who.all === false ? h('p', { class: 'hub-note' }, 'Others you don’t see may be able to use it too.') : null,
      h('h3', { class: 'hub-label' }, h('span', {}, 'Guests'), s.can?.guests ? act('Invite', () => { ctx.share(s, { guests: true }).then(page.again); }, { mark: 'user-plus', key: 'invite-guest' }) : null),
      share?.asked.length ? h('div', { class: 'hub-card org-card-gap' }, share.asked.map((a) => askedRow(a, `asks to talk to ${s.displayName}`, async (yes) => { page.set('share', await answerGuest(s, a, yes)); page.again(); }))) : null,
      who.guests.length ? h('div', { class: 'hub-card' }, who.guests.map((g) => h('div', { class: 'hub-row who-row' }, avatar({ id: g.id, displayName: g.name || g.id, pfp: g.pfp }, 'sm'), h('span', { class: 'hub-words' }, h('b', {}, g.name || g.id), h('small', {}, [g.id, g.by ? `let in by ${g.by.name}` : ''].filter(Boolean).join(', '))),
        act('Take out', async () => { if (await takeOut(g, s)) page.again(); }, { name: `Take ${g.name || g.id} out` }))))
        : h('p', { class: 'hub-note' }, `Nobody from outside ${org.name} talks to ${s.displayName}.`),
      h('h3', { class: 'hub-label' }, h('span', {}, 'Who can write to it')),
      h('div', { class: 'hub-card' }, h('div', { class: 'hub-row' }, h('span', { class: 'hub-words' }, h('b', {}, 'Anyone'), h('small', {}, who.open ? `Everybody with a Silicon Account can write to ${s.displayName}.` : `Off: only who can use it, its guests and ${org.name}’s other silicons. Anyone else is told so.`)),
        toggle(who.open, (on) => save({ open: on }, { open: !on }), { label: 'Anyone can write to it', key: 'open' }))),
      h('p', { class: 'hub-note' }, oneHome(org.name)),
    ];
  } });
  return box;
}
