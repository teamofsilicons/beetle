// Letting somebody in, in an organization. First whether it is for all of it or for one silicon: shareSilicon() from a silicon,
// inviteTo() from everywhere else. Who may do only one of the two isn't asked. Then, for one silicon, its guests: who waits to
// be let in, a name or an email, its link, and who is in. For all of it the form is org-invite.js'.
import { api, h, icon, modal, orgAvatar, spinner, toast } from './ui.js';
import { act, known, read } from './org-data.js';
import { bare, faceOf, failed, saying } from './org-parts.js';
import { linkChoices, linkMade, linkWords, inviteDialog } from './org-invite.js';
import { answerGuest, askedRow, pickSilicons, shareAt, takeOut } from './org-who.js';
import { letInBox } from './social.js';
import { ROLE } from './accounts-here.js';

const enc = encodeURIComponent;
const WEEK = 7 * 86400000;
const lets = (s) => !!s.can?.guests && s.stage === 'deployed';

// ---------- the question ----------

const which = (org, ways) => modal({ title: 'Who should be let in?', body: (close) => h('div', { class: 'let-ways' }, ways.map(([key, name, text, face]) => h('button', { class: 'start-way', type: 'button', 'data-key': key, onclick: () => close(key) }, h('span', { class: 'let-face', 'aria-hidden': 'true' }, face), h('b', {}, name), h('span', {}, text)))) });
const ALL = (org) => ['all', `All of ${org.name}`, `They become a member, with an account of ${org.name}. They get every silicon that is for everyone, and can write to everyone they know in ${org.name}.`, orgAvatar(org)];
const guest = (org) => `from their own account. They see nothing else of ${org.name}.`;

// From a silicon: its chat, its settings, the list. `guests`: it is asked from the guests themselves.
export async function shareSilicon(ctx, s, { guests = false } = {}) {
  const { org, can } = ctx.me;
  const one = lets(s);
  if (!one && !can.invite) return askSomebody(ctx);
  const way = guests || !can.invite ? 'one' : !one ? 'all' : await which(org, [['one', `Only ${s.displayName}`, `They talk to ${s.displayName} ${guest(org)}`, faceOf({ ...s, name: s.displayName }, '')], ALL(org)]);
  if (way === 'one') return guestsDialog(ctx, s);
  if (way === 'all') return inviteDialog({ me: ctx.me });
  return undefined;
}
// From anywhere else. Answers how many were invited.
export async function inviteTo(ctx) {
  const { org } = ctx.me;
  const silicons = ctx.silicons.filter((s) => s.org?.org_id === org.org_id && lets(s));
  const way = silicons.length ? await which(org, [ALL(org), ['one', 'Only one silicon', `They talk to it ${guest(org)}`, faceOf({ ...silicons[0], name: silicons[0].displayName }, '')]]) : 'all';
  if (way === 'all') return inviteDialog({ me: ctx.me });
  if (way !== 'one') return 0;
  const [handle] = (silicons.length > 1 ? await pickSilicons({ title: 'Which silicon?', silicons, done: 'Next', one: true }) : [silicons[0].handle]) || [];
  if (handle) await guestsDialog(ctx, silicons.find((s) => s.handle === handle));
  return 0;
}

// Who may let nobody in: who can.
function askSomebody(ctx) {
  const { org } = ctx.me;
  const at = h('div', {}, spinner());
  const draw = () => {
    const run = (known('/api/org/members')?.members || []).filter((m) => m.role !== 'member');
    at.replaceChildren(h('div', { class: 'hub-card' }, run.map((m) => h('div', { class: 'hub-row who-row' }, faceOf(m), h('span', { class: 'hub-words' }, h('b', {}, m.name), h('small', {}, ROLE[m.role])),
      h('button', { class: 'btn sm', type: 'button', 'aria-label': `Message ${m.name}`, onclick: () => { shut(); ctx.writeTo(m); } }, 'Message')))));
  };
  let shut = () => {};
  const load = () => read('/api/org/members').then(draw, (e) => { if (!known('/api/org/members')) at.replaceChildren(failed(e, load)); });
  if (known('/api/org/members')) draw();
  load();
  return modal({ title: 'Let someone in', body: (close) => { shut = close; return h('div', { class: 'stack' }, h('p', { class: 'lead' }, `Ask an owner or admin of ${org.name} to let someone in.`), at); } });
}

// ---------- the guests of one silicon ----------

function guestsDialog(ctx, s) {
  const { org } = ctx.me;
  const name = s.displayName;
  const at = shareAt(s);
  return modal({ title: `Let people in to ${name}`, top: true, body: () => {
    const waiting = h('div', {});
    const link = h('div', {});
    const people = h('div', {}, spinner());
    const said = h('div', { class: 'field-hint', role: 'status', hidden: true });
    const say = (tone, ...kids) => { said.hidden = false; said.className = `field-hint ${tone}`.trim(); said.replaceChildren(...kids); };
    let now = null;
    let choosing = false;                                    // what a new link gives is being chosen
    let asked = 0;
    let shown = 0;
    // Every answer carries all of it. One older than what is on screen never replaces it.
    const ask = (path, opts) => { const n = ++asked; return api(path, opts).then((r) => { if (n > shown) { shown = n; now = r; draw(); } return r; }); };
    const post = (body) => ask(at, { method: 'POST', body });

    // Who is in the organization and can't use it yet comes first, and is no guest.
    let members = [];
    const out = async () => {
      if (!s.can?.who) return [];
      const [all, who] = await Promise.all([read('/api/org/members'), api(`/api/silicons/${enc(s.handle)}/who`)]);
      members = all.members;
      return who.all === false ? [] : members.filter((m) => !who.people.some((p) => p.uuid === m.uuid)).map((m) => ({ ...m, kind: 'carbon' }));
    };
    let few = null;
    const find = letInBox({ name, url: at, ask, say, few: () => (few ||= out().catch(() => [])), fewHead: `In ${org.name}, and can’t use ${name} yet`,
      taken: (a) => !!now?.guests.some((g) => g.id === a.id),
      own: async (a) => {
        const m = members.find((x) => x.id === a.id);
        if (!m) return false;
        if (!(await few).some((x) => x.id === a.id)) { say('good', `${a.name} is in ${org.name} and can use ${name} already.`); return true; }
        const yes = await modal({ title: `Let ${a.name} use ${name}?`, body: h('p', { class: 'lead' }, `${a.name} is in ${org.name}, so they use it from there and not as a guest.`), actions: [{ label: 'Cancel' }, { label: `Let them use ${name}`, kind: 'primary', run: () => api(`/api/org/members/${enc(m.uuid)}/silicons/${enc(s.handle)}`, { method: 'PUT', body: {} }) }] });
        if (!yes) return true;
        few = null;
        say('good', `${a.name} can use ${name} now.`);
        return true;
      } });

    function drawLink() {
      const l = now.invites.find((i) => i.kind === 'link');
      if (choosing) { link.replaceChildren(chooseNew(l)); return; }
      if (!l || l.state !== 'on') {
        link.replaceChildren(h('div', { class: 'link-none' }, l ? h('p', { class: 'field-hint' }, l.state === 'off' ? 'The link is switched off.' : 'The last link doesn’t work any more.') : null, h('button', { class: 'btn', type: 'button', onclick: () => { choosing = true; drawLink(); link.querySelector('select')?.focus(); } }, icon('link-simple'), l ? 'Make a new link' : 'Make a link')));
        return;
      }
      link.replaceChildren(linkMade(l.url, { text: linkWords(l), name, title: `Talk to ${name} on Beetle` }), h('div', { class: 'row wrap link-acts' },
        act('Change', () => change(l), { kind: 'ghost' }), act('Renew', () => renew(), { kind: 'ghost' }), act('Switch off', async () => { await post({ action: 'link', off: true }); toast('The link is off.'); }, { kind: 'ghost' })));
    }
    function chooseNew(was) {
      const choices = linkChoices({ change: () => { make.disabled = !choices.ok(); } });
      const make = h('button', { class: 'btn primary', type: 'button', onclick: async () => {
        make.disabled = true;
        try { const body = choices.read(); choosing = false; await post({ action: 'link', ...(was ? { renew: true } : {}), ...body }); link.querySelector('.btn.primary')?.focus(); } catch (e) { choosing = true; make.disabled = false; toast(saying(e), 'bad'); }
      } }, 'Make link');
      return h('div', { class: 'stack' }, choices.node, h('div', { class: 'row end' }, h('button', { class: 'btn', type: 'button', onclick: () => { choosing = false; drawLink(); link.querySelector('button')?.focus(); } }, 'Cancel'), make));
    }
    async function change(l) {
      const choices = linkChoices({ link: l });
      await modal({ title: 'Change the link', wide: true, body: choices.node, actions: [{ label: 'Cancel' }, { label: 'Save', kind: 'primary', run: async () => { if (!choices.ok()) { toast('Something is missing.'); return false; } await post({ action: 'link', ...choices.read() }); return true; } }] });
    }
    const renew = () => modal({ title: 'Renew the link?', body: h('p', { class: 'lead' }, 'It gets a new address, and ends 7 days from now. The address it has now stops working. Who is in stays in.'), actions: [{ label: 'Cancel' }, { label: 'Renew', kind: 'primary', run: () => post({ action: 'link', renew: true, ends_at: new Date(Date.now() + WEEK).toISOString() }) }] });

    function draw() {
      waiting.replaceChildren(...(now.asked.length ? [h('div', { class: 'way' }, h('div', { class: 'way-head' }, 'Waiting to be let in'), h('div', { class: 'hub-card' }, now.asked.map((a) => askedRow(a, bare(a.who.id), async (yes) => { now = await answerGuest(s, a, yes); draw(); }))))] : []));
      if (!choosing) drawLink();
      const mail = now.invites.filter((i) => i.kind === 'email');
      const end = (label, run, about) => act(label, run, { kind: 'ghost', name: about });
      people.replaceChildren(now.guests.length + mail.length ? h('div', { class: 'hub-card' },
        now.guests.map((g) => h('div', { class: 'hub-row who-row' }, faceOf(g), h('span', { class: 'hub-words' }, h('b', {}, g.name), h('small', {}, [bare(g.id), g.by?.name ? `let in by ${g.by.name}` : null].filter(Boolean).join(' · '))), end('Take out', async () => { if (await takeOut(g, s)) await ask(at); }, `Take ${g.name} out`))),
        mail.map((i) => h('div', { class: 'hub-row who-row' }, h('span', { class: 'avatar sm', 'data-tone': 'blue' }, icon('envelope-simple', 'fill')), h('span', { class: 'hub-words' }, h('b', {}, i.to), h('small', {}, 'Invited')), end('Take back', () => ask(`${at}/invites/${enc(i.id)}`, { method: 'DELETE', body: {} }), `Take back the invitation for ${i.to}`))))
        : h('p', { class: 'field-hint' }, `Nobody from outside ${org.name} talks to ${name}.`));
    }
    const load = () => ask(at).catch((e) => { if (!now) people.replaceChildren(failed(e, load)); });
    load();
    return h('div', { class: 'stack share' },
      h('p', { class: 'lead' }, `They talk to ${name} ${guest(org)}`),
      waiting,
      h('div', { class: 'way' }, h('div', { class: 'way-head' }, 'Invite someone'), find.node, said),
      h('div', { class: 'way' }, h('div', { class: 'way-head' }, 'Or send a link'), link),
      h('div', { class: 'way' }, h('div', { class: 'way-head' }, 'Guests'), people));
  } });
}
