// What an organization is run with, in Settings: its profile, invitations and links, guests, who is signed in, its owners, and
// the way out (#/org/profile, invites, guests, security, owners, leave). Its people are in org-people.js, its teams in org-teams.js.
import { teamSwitch } from './privacy.js';
import { api, h, icon, menu, modal, oops, orgAvatar, toast } from './ui.js';
import { act, livePage } from './org-data.js';
import { bare, faceOf, list, logoPicker, plural } from './org-parts.js';
import { copy, linkChoices, linkMade, linkWords } from './org-invite.js';
import { pick } from './hub-parts.js';
import { ROLE, head, note } from './org-pages.js';
import { askedRow, pickWho, takeOut } from './org-who.js';
import { inviteTo } from './org-share.js';
import { day, mayEnd, signInRow, signOutAll, signOutOne } from './org-people.js';

const enc = encodeURIComponent;
const pageBox = (box) => { const at = h('div', { class: 'org-page' }); box.append(at); return at; };
const words = (title, about) => h('span', { class: 'hub-words' }, h('b', {}, title), about ? h('small', {}, about) : null);

// ---------- profile ----------

export function profilePage(ctx, box, t) {
  const { can } = ctx.me;
  const page = livePage(ctx, pageBox(box), { still: t.still, from: { org: '/api/org' }, draw: (d) => {
    const { org } = d.org;
    const may = can.settings;
    const save = async (body) => { page.set('org', await api('/api/org', { method: 'PATCH', body })); toast('Saved.'); };
    const name = h('input', { class: 'input', value: org.name, maxlength: '100', 'aria-label': 'Name', 'data-key': 'name', 'data-changes': '' });
    // Saved when the field is left, or with Return.
    name.addEventListener('change', async () => {
      const next = name.value.trim();
      if (!next || next === org.name) { name.value = org.name; return; }
      try { await save({ name: next }); } catch (e) { name.value = org.name; oops(e); }
    });
    name.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); name.blur(); } });
    const logo = may ? logoPicker({ org, used: (got) => save({ logo_id: got.logo_id }) }) : null;
    return [
      h('div', { class: 'org-form-top' }, logo ? logo.node : orgAvatar(org, 'xl'), may ? h('div', { class: 'field grow' }, h('label', {}, h('span', { class: 'field-label' }, 'Name'), name)) : h('div', { class: 'org-top-words' }, h('h2', { class: 'org-name' }, org.name))),
      may && org.logo_url ? h('div', { class: 'org-after' }, act('Take the photo away', () => save({ logo_id: null }), { kind: 'ghost', key: 'no-logo' })) : null,
      h('div', { class: 'hub-card org-card-gap' },
        h('div', { class: 'hub-row' }, words('Organization id', 'It can’t be changed.'), h('span', { class: 'hub-end mono' }, org.org_id), h('button', { class: 'btn icon ghost sm', type: 'button', 'aria-label': 'Copy the id', 'data-key': 'copy', onclick: () => copy(org.org_id, 'Copied') }, icon('copy'))),
        org.made_at ? h('div', { class: 'hub-row' }, words('Made on'), h('span', { class: 'hub-end' }, day(org.made_at))) : null),
      may ? null : note('Owners and admins can change the name and the photo.'),
    ];
  } });
}

// ---------- invitations and links ----------

const ENDED = { off: 'Switched off', ended: 'Ended', used_up: 'Used by as many as it was for', maker: 'Off: who made it can’t invite any more' };
let overToo = false;                                        // the links that are over are shown
export function invitesPage(ctx, box, t) {
  const { org, can, account } = ctx.me;
  const page = livePage(ctx, pageBox(box), { still: t.still, from: { all: '/api/org/invites', teams: '/api/org/teams' }, draw: (d) => {
    const { asked, invites, links } = d.all;
    const teams = d.teams.teams.filter((x) => !x.admin_team && (can.members === 'all' || (can.team_admin || []).includes(x.id)));
    const answer = async (a, yes) => {
      const got = await api(`/api/org/asked/${enc(a.id)}`, { method: 'POST', body: { answer: yes ? 'yes' : 'no' } });
      toast(!yes ? `${a.who.name} wasn’t let in.` : got.joined ? `${a.who.name} is in ${org.name}.` : `${a.who.name} isn’t signed in right now. An invitation waits for them.`);
      page.again();
    };
    const resend = async (i) => { await api(`/api/org/invites/${enc(i.id)}/again`, { method: 'POST', body: {} }); toast(`Sent to ${i.to} again.`); page.again(); };
    const back = async (i) => { try { await api(`/api/org/invites/${enc(i.id)}`, { method: 'DELETE', body: {} }); toast(`The invitation for ${i.to} is taken back.`); page.again(); } catch (e) { oops(e); } };
    const STATUS = { expired: 'It ended.', declined: 'They said no.' };
    const invite = (i) => h('div', { class: 'hub-row who-row' }, words(i.to, [`${i.handle}.${org.org_id}`, i.teams.length ? list(i.teams) : null, i.admin ? 'as an admin' : null, STATUS[i.status] || (i.by?.name ? `by ${i.by.name}` : null), i.status === 'pending' && i.ends_at ? `until ${day(i.ends_at, { day: 'numeric', month: 'short' })}` : null].filter(Boolean).join(' · ')),
      i.status === 'pending' ? null : act('Send again', () => resend(i), { name: `Send the invitation to ${i.to} again` }),
      h('button', { class: 'btn icon ghost sm', type: 'button', 'data-key': `i:${i.id}`, 'data-changes': '', 'aria-label': `More about the invitation for ${i.to}`, onclick: (e) => menu(e.currentTarget, [
        i.status === 'pending' ? { label: 'Copy link', icon: 'copy', run: () => copy(i.url) } : null,
        i.status === 'pending' ? { label: 'Send again', icon: 'paper-plane-tilt', run: () => resend(i).catch(oops) } : null, 'sep',
        { label: i.status === 'pending' ? 'Take back' : 'Take off the list', icon: 'x', danger: i.status === 'pending', run: () => back(i) }], { align: 'end' }) }, icon('dots-three')));
    const change = async (l, body, said = 'Saved.') => { await api(`/api/org/links/${enc(l.id)}`, { method: 'PATCH', body }); toast(said); page.again(); };
    const mayLink = (l) => l.by?.uuid === account.uuid || can.settings;
    const gives = (l) => (l.teams.length ? `${org.name}, ${list(l.teams.map((x) => x.name))}` : org.name);
    const edit = async (l) => {
      const choices = linkChoices({ link: l, teams, needsTeam: can.members !== 'all', org });
      await modal({ title: 'Change the link', wide: true, body: choices.node, actions: [{ label: 'Cancel' }, { label: 'Save', kind: 'primary', run: async () => { if (!choices.ok()) { toast('Something is missing.'); return false; } await change(l, choices.read()); return true; } }] });
    };
    const renew = async (l) => {
      const yes = await modal({ title: 'Renew the link?', body: h('p', { class: 'lead' }, 'It gets a new address, and ends 7 days from now. The address it has now stops working.'), actions: [{ label: 'Cancel' }, { label: 'Renew', kind: 'primary', run: () => api(`/api/org/links/${enc(l.id)}`, { method: 'PATCH', body: { renew: true } }) }] });
      if (!yes?.url) return;
      page.again();
      showLink(yes);
    };
    const showLink = (l) => modal({ title: `The link to ${org.name}`, body: linkMade(l.url, { text: linkWords(l), name: org.name }), actions: [{ label: 'Done', value: true }] });
    const link = (l) => {
      const on = l.state === 'on' || l.state === 'by_hand';
      return h('div', { class: 'hub-row who-row' }, icon('link-simple', 'hub-lead'), words(gives(l), on ? [linkWords(l, { gives: false }), l.by?.name ? `by ${l.by.name}` : null].filter(Boolean).join(' · ') : [ENDED[l.why] || 'Over', l.by?.name ? `by ${l.by.name}` : null].filter(Boolean).join(' · ')),
        on ? h('button', { class: 'btn sm', type: 'button', 'data-key': `copy:${l.id}`, 'aria-label': `Copy the link to ${gives(l)}`, onclick: () => copy(l.url) }, 'Copy') : mayLink(l) ? act('Renew', () => renew(l), { key: `renew:${l.id}` }) : null,
        on ? h('button', { class: 'btn icon ghost sm', type: 'button', 'data-key': `l:${l.id}`, 'aria-label': `More about the link to ${gives(l)}`, onclick: (e) => menu(e.currentTarget, [
          { label: 'Show with QR code', icon: 'qr-code', run: () => showLink(l) },
          ...(mayLink(l) ? [{ label: 'Change', icon: 'pencil-simple', run: () => edit(l) }, { label: 'Renew', icon: 'arrows-clockwise', run: () => renew(l) }, 'sep', { label: 'Switch off', icon: 'prohibit', danger: true, run: () => change(l, { off: true }, 'The link is off.').catch(oops) }] : [])], { align: 'end' }) }, icon('dots-three')) : null);
    };
    const live = links.filter((l) => l.state === 'on' || l.state === 'by_hand');
    const over = links.filter((l) => !live.includes(l));
    const hand = live.filter((l) => l.state === 'by_hand');
    const shown = invites.filter((i) => i.status !== 'cancelled' && i.status !== 'accepted');
    return [
      h('div', { class: 'org-tools end' }, h('button', { class: 'btn primary', type: 'button', 'data-key': 'invite', onclick: () => inviteTo(ctx).then((n) => n && page.again()) }, icon('user-plus'), 'Invite people')),
      asked.length ? [head('Waiting to be let in'), h('div', { class: 'hub-card' }, asked.map((a) => askedRow(a, [`wants to be ${a.handle}.${org.org_id}`, a.teams?.length ? list(a.teams.map((x) => x.name || x)) : null].filter(Boolean).join(' · '), (yes) => answer(a, yes))))] : null,
      head('Invitations'),
      shown.length ? h('div', { class: 'hub-card' }, shown.map(invite)) : note('Nobody is invited right now.'),
      head('Links'),
      live.length ? h('div', { class: 'hub-card' }, live.map(link)) : note('No link lets anybody in right now.'),
      hand.map((l) => note(`${l.by?.name || 'Who made it'} is signed out. People who open the link to ${gives(l)} have to be let in by hand.`)),
      over.length ? h('div', { class: 'org-after' }, h('button', { class: 'btn sm ghost', type: 'button', 'data-key': 'over', 'aria-expanded': String(overToo), onclick: () => { overToo = !overToo; page.show(); } }, icon(overToo ? 'caret-down' : 'caret-right'), `${plural(over.length, 'link')} that ${over.length === 1 ? 'doesn’t' : 'don’t'} work any more`)) : null,
      overToo && over.length ? h('div', { class: 'hub-card' }, over.map(link)) : null,
    ];
  } });
}

// ---------- guests ----------

const MAY = [['admins', 'Owners and admins'], ['managers', 'Whoever looks after the silicon'], ['everyone', 'Everyone who can use it']];
export function guestsPage(ctx, box, t) {
  const { org } = ctx.me;
  const page = livePage(ctx, pageBox(box), { still: t.still, from: { guests: '/api/org/guests', org: '/api/org' }, draw: (d) => {
    const bySilicon = new Map();
    for (const g of d.guests.guests) { const k = g.silicon.handle; if (!bySilicon.has(k)) bySilicon.set(k, { silicon: g.silicon, guests: [] }); bySilicon.get(k).guests.push(g); }
    const set = async (guests) => { const was = d.org; page.set('org', { ...was, settings: { ...was.settings, guests } }); try { await api('/api/org/settings', { method: 'PATCH', body: { guests } }); toast('Saved.'); } catch (e) { page.set('org', was); oops(e); } };
    const choice = pick(MAY, d.org.settings?.guests || 'admins', set, { label: 'Who can let guests in', key: 'guests' });
    choice.dataset.changes = '';
    return [
      h('div', { class: 'hub-card' }, h('div', { class: 'hub-row pick-below' }, words('Who can let guests in', `A guest talks to one silicon from their own account. They aren’t in ${org.name}, and see only its name and that silicon.`), choice)),
      bySilicon.size ? [...bySilicon.values()].map(({ silicon, guests }) => [head(silicon.name), h('div', { class: 'hub-card' }, guests.map((g) => h('div', { class: 'hub-row who-row' }, faceOf(g), words(g.name || g.id, [bare(g.id), g.by?.name ? `let in by ${g.by.name}` : null, g.since ? day(g.since, { day: 'numeric', month: 'short' }) : null].filter(Boolean).join(' · ')),
        act('Take out', async () => { if (await takeOut(g, { handle: silicon.handle, displayName: silicon.name })) page.again(); }, { name: `Take ${g.name || g.id} out` }))))])
        : [head('Guests'), note(`Nobody from outside ${org.name} talks to its silicons. You let somebody in from the silicon itself, under “Who can use it”.`)],
    ];
  } });
}

// ---------- security ----------

export function securityPage(ctx, box, t) {
  const { org, can } = ctx.me;
  const inner = pageBox(box);
  box.append(teamSwitch(ctx));
  const page = livePage(ctx, inner, { still: t.still, from: { all: '/api/org/sign-ins', org: '/api/org' }, draw: (d) => {
    const everyone = async () => {
      const yes = await modal({ title: `Sign everyone out of ${org.name}?`, body: h('p', { class: 'lead' }, 'Everybody but you has to sign in again. What they wrote but didn’t send may be lost.'), actions: [{ label: 'Cancel' }, { label: 'Sign everyone out', kind: 'danger', run: () => api('/api/org/sign-ins', { method: 'DELETE', body: {} }) }] });
      if (!yes) return;
      toast('Everybody else is signed out.');
      page.again();
    };
    return [
      h('p', { class: 'hub-note first' }, `Where people are signed in to Beetle as somebody from ${org.name}.`),
      d.all.people.map((p) => [
        h('div', { class: 'org-person' }, faceOf(p, 'sm'), h('button', { class: 'as-link', type: 'button', 'data-key': `p:${p.uuid}`, onclick: () => ctx.go(`#/org/members/${p.uuid}`) }, p.name), p.role === 'member' ? null : h('span', { class: 'dim' }, ROLE[p.role]),
          p.may_sign_out && p.items.length > 1 ? act('Sign out everywhere', () => signOutAll(org, p, page.again), { kind: 'ghost', name: `Sign ${p.name} out everywhere` }) : null),
        h('div', { class: 'hub-card' }, p.items.map((i) => signInRow(i, { end: mayEnd(p, i) ? signOutOne({ ...p, me: p.uuid === ctx.me.account.uuid }, i, page.again) : null })))]),
      can.owners && d.all.people.length > 1 ? [head(''), h('div', { class: 'hub-card' }, h('button', { class: 'hub-row danger', type: 'button', 'data-changes': '', 'data-key': 'everyone', onclick: everyone }, icon('sign-out', 'hub-lead'), words('Sign everyone out…'), icon('caret-right', 'tail')))] : null,
      d.org.apps_url ? [head('Apps'), h('div', { class: 'hub-card' }, h('a', { class: 'hub-row', href: d.org.apps_url, target: '_blank', rel: 'noopener' }, icon('squares-four', 'hub-lead'), words('Which apps people may use', 'Opens Silicon Organizations.'), icon('arrow-square-out', 'tail')))] : note('Which apps people may use is set at Silicon Organizations.'),
    ];
  } });
}

// ---------- ownership ----------

export function ownersPage(ctx, box, t) {
  const { org, can, account } = ctx.me;
  const does = (body) => api('/api/org/owners', { method: 'POST', body });
  const page = livePage(ctx, pageBox(box), { still: t.still, from: { all: '/api/org/owners', members: can.owners && '/api/org/members' }, draw: (d) => {
    const { owners, offers, votes } = d.all;
    const took = async (body, said) => { const got = await does(body); page.set('all', got); toast(said); return got; };
    const offer = async () => {
      const people = d.members.members.filter((m) => m.role !== 'owner' && !offers.some((o) => o.to.uuid === m.uuid));
      const got = await pickWho({ title: `Who else should own ${org.name}?`, text: `They can do everything you can, and can’t be taken out without a vote. Nothing changes until they say yes in Beetle.`, teams: null, people, one: true, done: 'Offer ownership' });
      const who = got && people.find((p) => p.uuid === got.people[0]);
      if (who) await took({ do: 'offer', person: who.uuid }, `${who.name} was asked.`);
    };
    const down = async () => {
      const yes = await modal({ title: `Step down as an owner of ${org.name}?`, body: h('p', { class: 'lead' }, 'You stay in it. Only another owner can make you an owner again.'), actions: [{ label: 'Cancel' }, { label: 'Step down', kind: 'danger', run: () => does({ do: 'step_down' }) }] });
      if (yes) { toast(`You’re not an owner of ${org.name} any more.`); ctx.go('#/org'); }
    };
    const others = owners.filter((o) => o.uuid !== account.uuid).length;
    const vote = async (o) => {
      const needed = Math.ceil((others * 3) / 4);
      const out = h('input', { type: 'checkbox' });
      const until = day(new Date(Date.now() + 7 * 86400000).toISOString(), { weekday: 'long', day: 'numeric', month: 'long' });
      // With two owners there is nobody else to ask: the one yes is enough.
      const alone = others === 1;
      const text = alone ? `You’re the only other owner, so your yes is enough. ${o.name} stops being an owner at once.` : `They vote until ${until}, and ${needed} of ${others} have to say yes, you among them. Nothing changes before that.`;
      const yes = await modal({ title: alone ? `Remove ${o.name} as an owner?` : `Ask the owners to remove ${o.name} as an owner?`, body: h('div', { class: 'stack' }, h('p', { class: 'lead' }, text), h('label', { class: 'check-line' }, out, h('span', {}, `Remove ${o.name} from ${org.name} as well`))),
        actions: [{ label: 'Cancel' }, { label: alone ? 'Remove as an owner' : 'Ask them', kind: 'danger', run: () => does({ do: 'vote', person: o.uuid, also_remove: out.checked }) }] });
      if (yes?.owners) { page.set('all', yes); toast(yes.votes.some((v) => v.about.uuid === o.uuid) ? 'The owners were asked.' : `${o.name} isn’t an owner any more.`); }
    };
    const mine = offers.filter((o) => o.mine);
    const theirs = offers.filter((o) => !o.mine);
    const ends = (v) => day(v.ends_at, { weekday: 'long', day: 'numeric', month: 'long' });
    return [
      mine.map((o) => h('div', { class: 'note org-offer' }, h('div', { class: 'grow' }, h('b', {}, `${o.by.name} offers you ownership of ${org.name}`), h('p', {}, `An owner can do everything in ${org.name}, and can’t be taken out without a vote of the owners.`)),
        h('div', { class: 'row' }, act('Decline', () => took({ do: 'decline', id: o.id }, 'You said no.').then(() => can.owners || ctx.go('#/org'))), act('Become an owner', () => took({ do: 'accept', id: o.id }, `You’re an owner of ${org.name} now.`), { kind: 'primary' })))),
      votes.map((v) => {
        const me = v.about.uuid === account.uuid;
        const said = v.yes.includes(account.uuid) ? 'yes' : v.no.includes(account.uuid) ? 'no' : '';
        const text = me ? `${v.by.name} asked the owners to end your ownership of ${org.name}. They vote until ${ends(v)}. Until then nothing changes.`
          : `${v.mine ? 'You' : v.by.name} asked to remove ${v.about.name} as an owner${v.also_remove ? `, and from ${org.name}` : ''}. ${v.yes.length} of ${v.of} said yes, ${v.needed} have to. It ends on ${ends(v)}.`;
        return h('div', { class: 'note org-offer', 'data-key': `vote:${v.id}` }, h('div', { class: 'grow' }, h('b', {}, me ? 'A vote about your ownership' : `A vote about ${v.about.name}`), h('p', {}, text), said && !v.mine ? h('p', {}, `You said ${said}.`) : null),
          h('div', { class: 'row' }, me ? null : said ? null : [act('No', () => took({ do: 'no', id: v.id }, 'You said no.')), act('Yes, remove', () => took({ do: 'yes', id: v.id }, 'You said yes.'))], v.mine ? act('Stop the vote', () => took({ do: 'cancel', id: v.id }, 'The vote is over. Nothing changed.')) : null));
      }),
      can.owners ? [
        head(plural(owners.length, 'owner'), act('Offer ownership', offer, { mark: 'plus', key: 'offer' })),
        h('div', { class: 'hub-card' }, owners.map((o) => h('div', { class: 'hub-row who-row' }, faceOf(o), words(o.uuid === account.uuid ? `${o.name} (you)` : o.name, bare(o.id)), o.uuid === account.uuid ? (owners.length > 1 ? act('Step down', down, { key: 'down' }) : null) : votes.some((v) => v.about.uuid === o.uuid) ? h('span', { class: 'hub-end' }, 'A vote is on') : act('Ask to remove', () => vote(o), { key: `vote-${o.uuid}`, name: `Ask to remove ${o.name}` })))),
        theirs.length ? [head('Offered'), h('div', { class: 'hub-card' }, theirs.map((o) => h('div', { class: 'hub-row' }, faceOf(o.to), words(o.to.name, `${o.by.name} asked ${day(o.at, { day: 'numeric', month: 'short' })}. Nothing changes until they say yes.`))))] : null,
        note(owners.length === 1 ? `${org.name} always needs an owner. With a second one, nobody is stuck when you’re away.` : 'An owner is taken out only by a vote: three out of four of the others have to say yes.'),
      ] : mine.length ? null : note('Nothing waits for you here any more.'),
    ];
  } });
}

// ---------- leaving ----------

export function leavePage(ctx, box, t) {
  const { org, can, account } = ctx.me;
  const mine = bare(account.id);
  livePage(ctx, pageBox(box), { still: t.still, from: { org: '/api/org', owners: can.owners && '/api/org/owners' }, draw: (d) => {
    if (d.owners && d.owners.owners.length === 1) return [h('h2', { class: 'org-name' }, `${org.name} needs an owner`), h('p', { class: 'hub-note first' }, 'Hand it on first, then you can leave.'), h('div', {}, h('button', { class: 'btn primary', type: 'button', onclick: () => ctx.go('#/org/owners') }, 'Offer ownership'))];
    const typed = h('input', { class: 'input', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', placeholder: mine, id: 'leave-typed' });
    const go = act(`Leave ${org.name}`, async () => { await ctx.leave(typed.value.trim()); }, { kind: 'danger', big: true });
    go.disabled = true;
    typed.addEventListener('input', () => { const v = typed.value.trim().toLowerCase().replace(/^c:/, ''); go.disabled = v !== mine && v !== mine.split('.')[0]; });
    typed.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !go.disabled) go.click(); });
    return [h('h2', { class: 'org-name' }, `Leave ${org.name}?`),
      h('p', { class: 'hub-note first' }, `You lose ${org.name}’s chats and silicons, and the silicons you made stay with ${org.name}. ${mine} can’t come back: if you join again, you get a new id. Your individual account stays as it is.`),
      h('div', { class: 'field' }, h('label', { class: 'field-label', for: 'leave-typed' }, `Type ${mine} to leave`), typed),
      h('div', { class: 'row org-after' }, h('button', { class: 'btn', type: 'button', onclick: () => ctx.go('#/org') }, 'Stay'), go)];
  } });
}
