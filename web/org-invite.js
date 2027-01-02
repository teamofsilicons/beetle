// Inviting people into an organization: by email or id, line by line, or with a link. The same form stands on the page after
// an organization was made, under Settings → Invitations and links, and in a dialog anywhere else. What a link gives and for
// how long is chosen in linkChoices(), which a link for one silicon has too.
import { api, h, icon, modal, toast } from './ui.js';
import { seg, toggle } from './hub-parts.js';
import { ID, failed, list, plural, saying, slug } from './org-parts.js';
import { qrCode } from './qr.js';

const MOST = 20;
const DAY = 86400000;
const newKey = () => `invite-${crypto.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`}`;
// The handle somebody gets unless another is typed: what stands before the @, or their own id.
const handleFrom = (to) => slug(String(to || '').trim().replace(/^c:/, '').split('@')[0].split('.')[0]);
const isWho = (to) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to) || /^(c:)?[a-z0-9][\w.-]{1,78}$/i.test(to);

export async function copy(text, said = 'Link copied') {
  try { await navigator.clipboard.writeText(text); toast(said, 'good'); return true; } catch { toast('Select the link and copy it.', 'bad'); return false; }
}

// The teams somebody is put in. A team admin lets people only into their own, and into one of them at least.
function teamChips({ teams, chosen, change, label = 'Teams' }) {
  const box = h('div', { class: 'chips team-chips', role: 'group', 'aria-label': label });
  box.append(...teams.map((t) => h('button', { class: 'chip', type: 'button', 'aria-pressed': String(chosen.has(t.id)), onclick: (e) => {
    if (chosen.has(t.id)) chosen.delete(t.id); else chosen.add(t.id);
    e.currentTarget.setAttribute('aria-pressed', String(chosen.has(t.id)));
    change?.();
  } }, icon('check'), t.name)));
  return box;
}

// { node, sent, onSent }. `open`: 'mail' or 'link', the part that shows first. `team`: the team it was opened from.
export function inviteBox({ me, open = 'mail', team = null }) {
  const { org, can } = me;
  const body = h('div', { class: 'invite-part' });
  const all = can.members === 'all';
  const box = { node: null, sent: 0, onSent: () => {} };
  let teams = [];
  let at = open;
  const needsTeam = () => !all;
  const mine = (t) => all || (can.team_admin || []).includes(t.id);
  const drawn = { mail: null, link: null };
  const draw = () => { drawn[at] ||= at === 'mail' ? byMail() : byLink(); body.replaceChildren(drawn[at]); };
  const tabs = seg([['mail', 'By email or id'], ['link', 'With a link']], at, (v) => { at = v; draw(); }, { label: 'How to invite' });
  box.node = h('div', { class: 'invite-box' }, tabs, body);
  // The teams there are. Until they are known the form is there without them.
  const known = api('/api/org/teams').then((r) => { teams = r.teams.filter((t) => !t.admin_team && mine(t)); }, () => {});
  known.then(() => { drawn.link = null; for (const row of lines) row.teams(); if (at === 'link') draw(); });
  const lines = new Set();

  // ---------- by email or id ----------

  function byMail() {
    const rows = h('div', { class: 'invite-lines' });
    const more = h('button', { class: 'btn ghost sm', type: 'button', onclick: () => add().focus() }, icon('plus'), 'Add another');
    const send = h('button', { 'data-count': 'org.invite', class: 'btn primary', type: 'button', disabled: true }, 'Send');
    const say = h('div', { 'aria-live': 'polite' });
    const mayAdmin = org.role === 'owner' || (org.role === 'admin' && org.manage_admins);
    const open = () => [...lines].filter((l) => !l.done);
    const settle = () => {
      const some = open().filter((l) => l.to.value.trim());
      send.disabled = !some.length;
      send.textContent = some.length > 1 ? `Send ${some.length} invitations` : 'Send';
      more.hidden = lines.size >= MOST;
      for (const l of lines) l.alone(open().length === 1);
    };
    function add(value = '') {
      const to = h('input', { class: 'input', type: 'text', inputmode: 'email', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', placeholder: 'Email or c:id', 'aria-label': 'Email or id', value });
      const handle = h('input', { class: 'input', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', maxlength: '30', 'aria-label': `Their handle in ${org.name}`, placeholder: 'handle' });
      const say = h('div', { class: 'field-hint', role: 'status' });
      const teamsAt = h('span', { class: 'invite-teams' });
      const role = mayAdmin ? h('select', { class: 'select', 'aria-label': 'Role' }, h('option', { value: '' }, 'Member'), h('option', { value: 'admin' }, 'Admin')) : null;
      const x = h('button', { class: 'btn icon ghost sm', type: 'button', 'aria-label': 'Take this line away', onclick: () => { const next = [...lines][[...lines].indexOf(l) + 1] || [...lines][[...lines].indexOf(l) - 1]; lines.delete(l); l.node.remove(); settle(); next?.focus(); } }, icon('x'));
      const chosen = new Set(team ? [team] : []);
      let typed = false;
      const l = {
        to, done: false,
        node: h('div', { class: 'invite-line' }, h('div', { class: 'invite-fields' }, to, h('div', { class: 'prefixed' }, handle, h('span', { class: 'after' }, `.${org.org_id}`)), teamsAt, role, x), say),
        focus: () => to.focus(),
        // What is missing on this line, if anything.
        lacks: () => (!isWho(to.value.trim()) ? [to, 'Type an email address, or an id like c:bea.']
          : !ID.test(handle.value) ? [handle, `${handle.value ? 'Their handle needs' : 'Type a handle for them:'} 3 to 30 of a-z, 0-9, - and _.`]
            : needsTeam() && !chosen.size ? [teamsAt.querySelector('select'), 'Choose a team.'] : null),
        // Said once the line was left, and when it is sent as it is. True: nothing is missing.
        look() { const no = l.lacks(); if (no) l.problem(no[1], no[0]); return !no; },
        alone: (on) => { x.hidden = on; },
        read: () => ({ to: to.value.trim(), handle: handle.value, ...(chosen.size ? { teams: [...chosen] } : {}), ...(role?.value === 'admin' ? { admin: true } : {}) }),
        teams() {
          if (!teams.length) { teamsAt.replaceChildren(); return; }
          if (needsTeam() && !chosen.size && teams.length === 1) chosen.add(teams[0].id);
          const pick = h('select', { class: 'select', 'aria-label': 'Team', onchange: () => { chosen.clear(); clear(); if (pick.value) chosen.add(pick.value); settle(); } },
            needsTeam() ? h('option', { value: '', disabled: true, selected: !chosen.size }, 'Team') : h('option', { value: '' }, 'No team'), teams.map((t) => h('option', { value: t.id, selected: chosen.has(t.id) }, t.name)));
          teamsAt.replaceChildren(pick);
          settle();
        },
        problem(text, at = to) { clear(); say.className = 'field-hint bad'; say.textContent = text; at?.setAttribute('aria-invalid', 'true'); },
        // It went out: what is left of the line says to whom, and has the link to send it oneself.
        went(invite) {
          l.done = true;
          const url = invite?.url;
          l.node.replaceChildren(h('div', { class: 'invite-sent' }, icon('check-circle', 'fill'), h('div', { class: 'grow' }, h('b', {}, to.value.trim()), h('small', {}, `${handle.value}.${org.org_id}`)), url ? h('button', { class: 'btn sm', type: 'button', onclick: () => copy(url) }, 'Copy link') : h('span', { class: 'dim' }, 'Sent')));
        },
      };
      const clear = () => { say.textContent = ''; for (const n of l.node.querySelectorAll('[aria-invalid]')) n.removeAttribute('aria-invalid'); };
      to.addEventListener('input', () => { clear(); if (!typed) handle.value = handleFrom(to.value); settle(); });
      to.addEventListener('blur', () => { if (to.value.trim() && !l.done && l.lacks()?.[0] !== teamsAt.querySelector('select')) l.look(); });
      // A list pasted into one line becomes a line for each.
      to.addEventListener('paste', (e) => {
        const some = (e.clipboardData?.getData('text') || '').split(/[\s,;<>]+/).filter(isWho);
        if (some.length < 2) return;
        e.preventDefault();
        to.value = some[0];
        to.dispatchEvent(new Event('input'));
        const rest = some.slice(1, MOST - lines.size + 1).map((one) => add(one));
        for (const one of [l, ...rest]) if (one.lacks()?.[0] !== one.node.querySelector('.invite-teams select')) one.look();
        settle();
      });
      to.addEventListener('keydown', (e) => { if (e.key !== 'Enter' || e.isComposing) return; e.preventDefault(); if (e.metaKey || e.ctrlKey || lines.size > 1) send.click(); else if (l.look() && lines.size < MOST) add().focus(); });
      handle.addEventListener('input', () => { typed = true; clear(); const v = handle.value.toLowerCase().replace(/[^a-z0-9_-]/g, ''); if (v !== handle.value) handle.value = v; settle(); });
      if (value) handle.value = handleFrom(value);
      lines.add(l);
      rows.append(l.node);
      l.teams();
      settle();
      return l;
    }
    let key = newKey();
    send.addEventListener('click', async () => {
      const some = open().filter((l) => l.to.value.trim());
      const no = some.filter((l) => !l.look());
      if (no.length) { no[0].lacks()[0]?.focus(); return; }
      send.disabled = true;
      send.textContent = 'Sending…';
      say.replaceChildren();
      try {
        const { results } = await api('/api/org/invites', { method: 'POST', body: { key, people: some.map((l) => l.read()) } });
        key = newKey();
        let n = 0;
        some.forEach((l, i) => { const r = results[i] || results.find((x) => x.to === l.read().to); if (r?.ok) { l.went(r.invite); n++; } else l.problem(saying(r?.error || { message: 'It wasn’t sent.' })); });
        box.sent += n;
        if (n) { box.onSent(); if (!open().length) add(); }
      } catch (e) { say.replaceChildren(failed(e)); }
      settle();
    });
    add();
    return h('div', { class: 'stack' }, rows, h('div', { class: 'invite-acts' }, more, h('span', { class: 'grow' }), send), say,
      h('p', { class: 'field-hint' }, 'Silicon Organizations sends the email. You can also copy the link and send it yourself.'));
  }

  // ---------- with a link ----------

  function byLink() {
    const say = h('div', { 'aria-live': 'polite' });
    const choices = linkChoices({ teams, needsTeam: needsTeam(), team, org, change: () => { make.disabled = !choices.ok(); } });
    const make = h('button', { 'data-count': 'org.link', class: 'btn primary', type: 'button' }, 'Make link');
    make.disabled = !choices.ok();
    make.addEventListener('click', async () => {
      make.disabled = true;
      say.replaceChildren();
      try {
        const link = await api('/api/org/links', { method: 'POST', body: choices.read() });
        box.sent += 1;
        drawn.link = h('div', { class: 'stack' }, linkMade(link.url, { text: linkWords(link), name: org.name }), h('div', {}, h('button', { class: 'btn ghost sm', type: 'button', onclick: () => { drawn.link = null; draw(); } }, icon('plus'), 'Make another')));
        draw();
        box.onSent();
      } catch (e) { say.replaceChildren(failed(e)); make.disabled = false; }
    });
    return h('div', { class: 'stack' }, choices.node, h('div', { class: 'invite-acts' }, h('span', { class: 'grow' }), make), say);
  }
  draw();
  return box;
}

// ---------- what a link gives, and for how long ----------

const ENDS = [['1', '1 day'], ['7', '7 days'], ['30', '30 days'], ['date', 'On a date…']];
const dayOf = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
// `link`: one that is being changed. `teams` is left out where a link gives no teams (one silicon's).
export function linkChoices({ link = null, teams = null, needsTeam = false, team = null, org = null, change = () => {} }) {
  const chosen = new Set(link ? (link.teams || []).map((t) => t.id) : [team || (needsTeam && teams?.length === 1 ? teams[0].id : null)].filter(Boolean));
  const ends = h('select', { class: 'select', 'aria-label': 'Ends' }, link ? h('option', { value: 'keep', selected: true }, link.ends_at ? new Date(link.ends_at).toLocaleDateString([], { day: 'numeric', month: 'long' }) : 'Never') : null, ENDS.map(([v, text]) => h('option', { value: v, selected: !link && v === '7' }, text)));
  const date = h('input', { class: 'input', type: 'date', hidden: true, 'aria-label': 'The day it ends', min: dayOf(new Date(Date.now() + DAY)), max: dayOf(new Date(Date.now() + 90 * DAY)), value: dayOf(new Date(Date.now() + 14 * DAY)) });
  const many = h('select', { class: 'select', 'aria-label': 'For how many people' }, h('option', { value: '' }, 'Any number'), h('option', { value: 'n', selected: !!link?.max }, 'Only…'));
  const max = h('input', { class: 'input', type: 'number', min: '1', max: '10000', hidden: !link?.max, value: link?.max || 10, 'aria-label': 'How many people' });
  const state = { ask: !!link?.ask };
  ends.addEventListener('change', () => { date.hidden = ends.value !== 'date'; if (!date.hidden) date.focus(); change(); });
  many.addEventListener('change', () => { max.hidden = !many.value; if (!max.hidden) { max.focus(); max.select(); } change(); });
  for (const n of [date, max]) n.addEventListener('input', change);
  const row = (title, about, ...end) => h('div', { class: 'hub-row' }, h('div', { class: 'hub-words' }, h('b', {}, title), about ? h('small', {}, about) : null), h('div', { class: 'link-pick' }, end));
  const node = h('div', { class: 'hub-card link-choices' },
    teams ? h('div', { class: 'hub-row link-gives' }, h('div', { class: 'hub-words' }, h('b', {}, 'What it gives'), h('small', {}, needsTeam ? 'A place in one of your teams, always as a member.' : `${org.name}, always as a member.${teams.length ? ' You can add teams.' : ''}`)), teams.length ? teamChips({ teams, chosen, change }) : null) : null,
    row('It ends', null, ends, date),
    row('How many people', null, many, max),
    row('Ask me first', 'You let in each person yourself.', toggle(state.ask, (on) => { state.ask = on; change(); }, { label: 'Ask me first' })));
  return {
    node,
    ok: () => !(needsTeam && !chosen.size) && (ends.value !== 'date' || !!date.value) && (!many.value || (Number(max.value) >= 1 && Number(max.value) <= 10000)),
    read() {
      const at = ends.value === 'keep' ? undefined : ends.value === 'date' ? new Date(`${date.value}T23:59:00`).toISOString() : new Date(Date.now() + Number(ends.value) * DAY).toISOString();
      return { ...(teams ? { teams: [...chosen] } : {}), ...(at ? { ends_at: at } : {}), max: many.value ? Math.round(Number(max.value)) : null, ask: state.ask };
    },
  };
}

const left = (iso) => { const n = Date.parse(iso) - Date.now(); return n < 3600000 ? 'within the hour' : n < DAY ? `in ${plural(Math.round(n / 3600000), 'hour')}` : `in ${plural(Math.round(n / DAY), 'day')}`; };
// One line about a link: "Design. Used 3 of 10. Ends in 4 days. Asks first."
export const linkWords = (l, { gives = true } = {}) => [
  gives && l.teams?.length ? `Into ${list(l.teams.map((t) => t.name))}` : null, l.max ? `Used ${l.used || 0} of ${l.max}` : l.used ? `Used ${plural(l.used, 'time')}` : null,
  l.ends_at ? (Date.parse(l.ends_at) > Date.now() ? `Ends ${left(l.ends_at)}` : 'Ended') : 'Doesn’t end', l.ask ? 'Asks first' : null,
].filter(Boolean).join(' · ');

// The link itself: to copy, to share where the device can, and as a QR code.
export function linkMade(url, { text = '', name = '', title = `Join ${name} on Beetle` } = {}) {
  const field = h('input', { class: 'input mono', readonly: true, value: url, 'aria-label': 'The link', onfocus: (e) => e.target.select() });
  const code = h('div', { class: 'link-qr', hidden: true });
  const show = h('button', { class: 'btn sm', type: 'button', 'aria-expanded': 'false', onclick: () => { if (!code.firstChild) code.append(qrCode(url, `QR code of the link to ${name}`)); code.hidden = !code.hidden; show.setAttribute('aria-expanded', String(!code.hidden)); } }, icon('qr-code'), 'QR code');
  return h('div', { class: 'link-made' }, h('div', { class: 'link-line' }, field, h('button', { class: 'btn primary', type: 'button', onclick: () => copy(url) }, 'Copy')), text ? h('p', { class: 'field-hint' }, text) : null,
    h('div', { class: 'row wrap' }, navigator.share ? h('button', { class: 'btn sm', type: 'button', onclick: () => navigator.share({ url, title }).catch(() => {}) }, icon('share-network'), 'Share') : null, show), code);
}

// The same in a dialog, from anywhere in an organization.
export function inviteDialog({ me, team = null, open = 'mail' }) {
  const invite = inviteBox({ me, team, open });
  return modal({ title: `Invite people to ${me.org.name}`, wide: true, body: invite.node, actions: [{ label: 'Done', value: true }] }).then(() => invite.sent);
}
