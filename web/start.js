// The pages that fill the window for a moment, because something is decided on them that the rest follows from: how
// Beetle is used, another account, an organization to make, to choose or to join. What they were opened over stays under
// them, as under Settings (hub.js); the address alone opens and closes them (app.js). Each page is in PAGES by the name
// its route has. A page gets a box and `t`, what it can do with the window:
//
//   t.ctx              what every page of the shell gets        t.go(hash)   another page; t.close() back to what was under
//   t.title(text)      the heading, and the name in the tab     t.still()    whether it is still the one on screen
//   t.back(fn|null)    the button at the top left               t.leave(fn)  runs as it goes
//   t.foot(...nodes)   the bar at the foot: one way on, at the right
import { api, h, icon, menu, spinner, topLayer } from './ui.js';
import { card, row, label } from './hub-parts.js';
import * as accounts from './accounts-here.js';
import { failed, list } from './org-parts.js';
import { makePage, welcomePage } from './org-make.js';
import { invitedPage, joinPage } from './org-join.js';

const enc = encodeURIComponent;
const PAGES = { add: addPage, choose: choosePage, orgs: orgsPage, make: makePage, welcome: welcomePage, invited: invitedPage, join: joinPage };
export const isPage = (name) => name in PAGES;

// Whose page this is: the one thing there is beside the page. It opens the accounts.
export function youFoot(ctx) {
  const a = ctx.me?.account;
  if (!a || ctx.me.host.dev) return null;
  const mine = accounts.here() || { account: a, space: ctx.me.space };
  return h('footer', { class: 'begin-foot' }, accounts.accountFace(mine, 'sm'),
    h('span', { class: 'begin-who' }, h('b', {}, a.display_name || a.id), h('small', {}, a.id)),
    h('button', { class: 'btn ghost sm', type: 'button', onclick: (e) => menu(e.currentTarget, accounts.useAnother({ signOut: ctx.signOut }), { side: 'above', align: 'end', label: 'Use another account' }) }, 'Use another account'));
}

export function makeBegin({ root, ctx, close, go }) {
  let node = null;
  let token = 0;
  let can = true;                                           // there is something to go back to
  const leave = [];
  const quit = () => { for (const fn of leave.splice(0)) { try { fn(); } catch (e) { console.error(e); } } };

  // `closable`: whether what is under it can be used. Who hasn't chosen yet has nothing under it.
  function show(r, { closable = true } = {}) {
    quit();
    token += 1;
    const mine = token;
    can = closable;
    const back = h('button', { class: 'btn ghost sm', type: 'button', hidden: true }, icon('caret-left'), 'Back');
    const heading = h('h1', { tabindex: '-1' });
    const box = h('div', { class: 'begin-in' });
    const foot = h('div', { class: 'begin-acts', hidden: true });
    const next = h('div', { class: 'begin', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'begin-title', 'data-page': r.page },
      h('header', { class: 'begin-top' }, back, h('span', { class: 'grow' }),
        closable ? h('button', { class: 'btn icon ghost', type: 'button', title: 'Close (Esc)', 'aria-label': 'Close', onclick: close }, icon('x')) : null),
      h('div', { class: 'begin-body' }, h('div', { class: 'begin-col' }, heading, box, foot)),
      youFoot(ctx));
    heading.id = 'begin-title';
    const first = !node;
    if (node) { next.classList.add('on'); node.replaceWith(next); } else root.append(next);
    node = next;
    for (const n of root.children) if (n !== node) n.inert = true;
    const t = {
      ctx, go, close, r, closable,
      still: () => !!node && mine === token,
      leave: (fn) => leave.push(fn),
      title(text) { heading.textContent = text; document.title = `${text} · Beetle`; node.setAttribute('aria-label', text); },
      back(fn) { back.hidden = !fn; back.onclick = fn || null; },
      foot(...some) { const all = some.flat().filter(Boolean); foot.hidden = !all.length; foot.replaceChildren(...all); },
    };
    PAGES[r.page](box, t);
    // The heading is read out, and the keyboard goes on from there. A page that has a field to start with takes it itself.
    if (!box.contains(document.activeElement)) heading.focus({ preventScroll: true });
    return first;
  }
  function shut() {
    if (!node) return;
    quit();
    token += 1;
    node.remove();
    node = null;
    for (const n of root.children) n.inert = false;
  }
  document.addEventListener('keydown', (e) => {
    if (!node || !can || e.key !== 'Escape' || e.isComposing || e.defaultPrevented || topLayer() || document.querySelector('.menu')) return;
    e.preventDefault();
    close();
  });
  return { get on() { return !!node; }, show, shut };
}

// ---------- the first choice (#/start) ----------

// An organization that waits for an answer, with the one thing to do about it.
const invitesCard = (invites, t) => card(invites.map((i) => h('div', { class: 'hub-row' }, accounts.orgFace({ org_id: i.org_id, name: i.org_name, logo_url: i.logo_url }),
  h('div', { class: 'hub-words' }, h('b', {}, `${i.org_name} invited you`), h('small', {}, [i.by?.name ? `From ${i.by.name}` : '', i.teams?.length ? `To ${list(i.teams.map((x) => x.name || x))}` : ''].filter(Boolean).join('. ') || i.handle)),
  h('button', { class: 'btn', type: 'button', 'data-key': `invite:${i.id}`, 'aria-label': `Join ${i.org_name}`, onclick: () => t.go(`#/org/invite/${enc(i.id)}`) }, 'Join'))));

function choosePage(box, t) {
  t.title('How will you use Beetle?');
  const say = h('div', { 'aria-live': 'polite' });
  const waiting = h('div', {});
  let busy = false;
  const way = (key, name, text, mark, run) => h('button', { class: 'start-way', type: 'button', 'data-key': key, onclick: async (e) => {
    if (busy) return;
    const b = e.currentTarget;
    busy = true;
    say.replaceChildren();
    b.setAttribute('aria-busy', 'true');
    try { await run(); } catch (err) { say.replaceChildren(failed(err)); }
    b.removeAttribute('aria-busy');
    busy = false;
  } }, h('span', { class: 'start-mark', 'aria-hidden': 'true' }, icon(mark), h('span', { class: 'spin' })), h('b', {}, name), h('span', {}, text));
  box.replaceChildren(waiting,
    h('div', { class: 'start-ways' },
      way('individual', 'Individual', 'A Home and silicons of your own.', 'user', async () => {
        const got = await api('/api/me/start', { method: 'POST', body: { as: 'individual' } });
        t.ctx.tookMe({ ...t.ctx.me, ...got });             // what the choice changed, not all there is about them
        accounts.load().catch(() => {});
        t.go(t.r.then || '#/');
      }),
      way('organization', 'Organization', 'One Home and silicons shared with your team.', 'buildings', async () => { await accounts.load().catch(() => {}); t.go(accounts.hasOrgs() ? '#/start/org' : '#/org/new'); })),
    h('p', { class: 'start-note' }, 'You can add the other at any time.'), say);
  const draw = () => { const { invites } = accounts.last(); waiting.replaceChildren(...(invites.length ? [invitesCard(invites, t)] : [])); waiting.className = invites.length ? 'start-invites' : ''; };
  draw();
  t.leave(accounts.onChange(draw));
}

// ---------- one's organizations (#/start/org) ----------

// Which one to open: those signed in here, those that only need a sign-in, and those that wait for an answer.
function orgsPage(box, t) {
  t.title('Your organizations');
  t.back(() => (t.closable ? t.close() : t.go('#/start')));
  const more = h('button', { class: 'btn', type: 'button', onclick: () => t.go('#/org/new') }, icon('plus'), 'Make a new organization');
  const draw = (problem) => {
    const now = accounts.last();
    const mine = accounts.all().filter((a) => a.space.kind === 'organization');
    const line = (face, name, about, button, run, key) => h('div', { class: 'hub-row' }, face, h('div', { class: 'hub-words' }, h('b', {}, name), h('small', {}, about)), h('button', { class: 'btn', type: 'button', 'data-key': key, 'aria-label': `${button} ${name}`, onclick: run }, button));
    const about = (id, role) => [id.replace(/^c:/, ''), accounts.ROLE[role]].filter(Boolean).join(' · ');
    const rows = [
      ...mine.map((a) => line(accounts.orgFace(a.space), a.space.name, about(a.account.id, a.role), a.state === 'ok' ? 'Open' : 'Sign in', () => (a.state === 'ok' ? accounts.openOne(a.account.id) : accounts.opened(a)), a.account.id)),
      ...now.orgs.map((o) => line(accounts.orgFace(o), o.name, about(o.work_account.id, o.role), 'Sign in', () => accounts.signInAs(o.work_account.id, { title: `Open ${o.name}` }), o.org_id)),
    ];
    box.replaceChildren(
      ...(problem ? [problem] : []),
      ...(now.invites.length ? [invitesCard(now.invites, t)] : []),
      ...(rows.length ? [card(rows)] : []),
      ...(now.away ? [h('p', { class: 'hub-note' }, 'Silicon Organizations isn’t answering, so some of your organizations may be missing here.')] : []),
    );
    t.foot(more);
  };
  if (accounts.hasOrgs()) draw(); else box.replaceChildren(spinner('Looking for your organizations…'));
  const own = accounts.individual();
  (own ? api('/api/orgs', { as: own.account.id }) : Promise.resolve()).then(() => accounts.load()).then(() => { if (!t.still()) return; if (accounts.hasOrgs()) draw(); else t.go('#/org/new'); }, (e) => { if (t.still()) draw(accounts.askedAgain(e, '#/start/org') || failed(e, () => orgsPage(box, t))); });
}

// ---------- another account (#/accounts/add) ----------

// What an invitation's address says, whoever's Beetle it was copied from: the page that opens it, or null.
export function linkIn(text) {
  const m = /#\/(org\/join|org\/invite|invite|join)\/([\w.~%-]{6,200})/.exec(String(text || '').trim());
  return m ? `#/${m[1]}/${m[2]}` : null;
}

function addPage(box, t) {
  t.title('Add an account');
  const own = accounts.individual();
  const draw = () => {
    const now = accounts.last();
    const full = accounts.ready().length >= now.max;
    if (full) { box.replaceChildren(h('div', { class: 'note', role: 'status' }, 'Ten accounts fit on one device. Sign out of one first.')); return; }
    const orgs = now.orgs.map((o) => row({
      lead: accounts.orgFace(o), title: o.name, about: [o.work_account.id.replace(/^c:/, ''), accounts.ROLE[o.role]].filter(Boolean).join(' · '),
      key: `org:${o.org_id}`, run: () => accounts.signInAs(o.work_account.id, { title: `Open ${o.name}` }),
    }));
    const invites = now.invites.map((i) => row({
      lead: accounts.orgFace({ org_id: i.org_id, name: i.org_name, logo_url: i.logo_url }), title: `${i.org_name} invited you`, about: i.by?.name ? `From ${i.by.name}` : null,
      key: `invite:${i.id}`, run: () => t.go(`#/org/invite/${enc(i.id)}`),
    }));
    const mine = now.individual;                           // signed in with it, but it was never used as a Beetle of its own
    box.replaceChildren(
      ...(invites.length ? [label('Invitations'), card(invites)] : []),
      ...(orgs.length ? [label('Your organizations'), card(orgs)] : []),
      ...(now.away ? [h('p', { class: 'hub-note' }, 'Silicon Organizations isn’t answering, so organizations you aren’t signed in to may be missing here.')] : []),
      ...(orgs.length || invites.length ? [label('Or')] : []),
      card([
        row({ lead: 'buildings', title: 'Make a new organization', about: 'One Home and silicons shared with your team.', key: 'make', run: () => t.go('#/org/new') }),
        linkRow(t),
        own && own.chosen !== false ? null : row({
          lead: 'user', title: 'Your individual account', about: mine ? `A Home and silicons of your own, as ${mine.id.replace(/^c:/, '')}.` : 'A Home and silicons of your own.', key: 'individual',
          run: () => (mine ? accounts.startIndividual(mine.id) : accounts.signInOther({ individual: true })),
        }),
        row({ lead: 'user-plus', title: 'Another Silicon Account', about: 'Sign in with one you have, or make a new one.', key: 'other', run: () => accounts.signInOther({}) }),
      ]),
    );
  };
  draw();
  t.leave(accounts.onChange(() => { if (t.still() && !box.contains(document.activeElement?.closest?.('input'))) draw(); }));
  accounts.load().catch(() => {});
}
// A link somebody sent, pasted here. It opens as if it had been pressed.
function linkRow(t) {
  const field = h('input', { class: 'input', type: 'url', placeholder: 'Paste the link', 'aria-label': 'The link you were sent', autocomplete: 'off', spellcheck: 'false', enterkeyhint: 'go' });
  const say = h('span', { class: 'field-hint bad', role: 'alert', hidden: true }, 'That isn’t an invitation to Beetle.');
  const open = () => {
    const to = linkIn(field.value);
    say.hidden = !!to || !field.value.trim();
    if (to) t.go(to); else field.focus();
  };
  field.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); open(); } });
  field.addEventListener('paste', () => setTimeout(() => { if (linkIn(field.value)) open(); }));
  field.addEventListener('input', () => { say.hidden = true; });
  return h('div', { class: 'hub-row begin-link' }, icon('link-simple', 'hub-lead'),
    h('div', { class: 'hub-words' }, h('b', {}, 'Join with a link'), h('div', { class: 'begin-paste' }, field, h('button', { class: 'btn', type: 'button', onclick: open }, 'Open')), say));
}
