// A silicon asks for a new silicon (server/silicon-requests.js): its row among the Requests, its card on top of the
// chat with the silicon that asks, and everything the new one would be, with the answer. The card is Beetle's own, outside
// the chat's frame: what a silicon makes of its chat can't press Create for them.
import { api, h, icon, avatar, modal, oops, spinner, toast, when } from './ui.js';
import * as notify from './notify.js';
import { fillForm } from './create.js';
import { onSwitch } from './whose.js';

const enc = encodeURIComponent;
const at = (id, what = '') => `/api/silicon-requests/${enc(id)}${what}`;
let now = { items: [], blocked: [] };
let shell = null;                           // { go, changed, ctx, member }: the page this is part of (app.js)
let first = true;
let open = null;                            // the request whose dialog is up
const said = new Map();                     // requests they said yes to here -> the address they were at: its chat opens when it is ready

export const box = h('div', { class: 'wish-box', hidden: true });
export function start(s) { shell = s; }
// What waits for them to answer. What they asked an organization for themself waits for somebody else.
export const waiting = () => now.items.filter((r) => r.state === 'waiting' && r.may_answer !== false);
export const blocked = () => now.blocked;
// What this browser remembers of it from last time, until Beetle says what is true now.
export const known = () => now;
export function recall(kept) { if (first && !now.items.length && Array.isArray(kept?.items)) now = { items: kept.items, blocked: kept.blocked || [] }; }

// Read at the start, and whenever the host says one came or was answered. A host from before this has none.
let turn = 0;
export async function load() {
  const mine = ++turn;
  let got;
  try { got = await api('/api/silicon-requests'); } catch { return; }
  if (mine !== turn || !Array.isArray(got?.items)) return;
  took(got);
}
function took(got) {
  const had = new Map(now.items.map((r) => [r.id, r]));
  now = { items: got.items, blocked: got.blocked || [] };
  for (const r of now.items) {
    const was = had.get(r.id);
    const fresh = !was && (!first || Date.now() - Date.parse(r.at) < 600000);
    if (r.state === 'waiting' && r.may_answer !== false && fresh && !r.quiet) notify.show(`wish:${r.id}`, { id: r.id, title: r.title, body: r.says, sticky: true, onOpen: () => { window.focus(); look(r.id); } });
    if (r.state !== 'waiting') notify.clear(`wish:${r.id}`);
    if (said.has(r.id)) finished(r); else if (r.mine && !r.may_answer && was?.state !== r.state && was) answered(r);
  }
  for (const id of had.keys()) if (!now.items.some((r) => r.id === id)) notify.clear(`wish:${id}`);
  first = false;
  shell?.changed();
}
onSwitch((was) => { for (const r of now.items) notify.clear(`wish:${r.id}`, was); turn += 1; now = { items: [], blocked: [] }; first = true; open = null; said.clear(); show(null); });

// What they asked an organization for was answered by one of its owners or admins.
function answered(r) {
  if (r.state === 'made' && r.made) toast(`${r.made.name} is ready.`, 'good', { action: { label: 'Open', run: () => shell.go(`#/s/${r.made.handle}`) } });
  else if (r.state === 'declined') toast(`${r.answeredBy?.name || 'An owner or admin'} said no to ${r.wish.name}.${r.reason ? ` “${r.reason}”` : ''}`, '', { action: { label: 'See', run: () => shell.go('#/org/silicons') } });
}
// One they said yes to on this page: its chat opens when it is ready, unless they went on to something else.
async function finished(r) {
  const openIt = () => shell.go(`#/s/${r.made.handle}`);
  if (r.state === 'made') {
    const from = said.get(r.id);
    said.delete(r.id);
    if (!r.made) return;
    try { shell.ctx.patch(await api(`/api/silicons/${enc(r.made.handle)}`)); } catch { /* its page reads it */ }       // it runs now: its chat, not its review
    if (from === location.hash && !open && !document.querySelector('.modal-back')) { toast(`${r.made.name} is live. Say hello.`); openIt(); } else toast(`${r.made.name} is live.`, 'good', { action: { label: 'Open', run: openIt } });
  } else if (r.stopped) {
    said.delete(r.id);
    toast(`${r.title}. ${r.says}`, 'bad', r.made ? { action: { label: 'Open', run: openIt } } : {});
  }
}

// ---------- in the list ----------

export const fits = (r, q) => !q || `${r.title} ${r.silicon.id} ${r.wish.id}`.toLowerCase().includes(q);
export function row(r) {
  return h('button', { class: 'chat-row unread', type: 'button', 'data-key': `wish:${r.id}`, title: r.title, 'aria-label': [r.title, 'Request', r.says, when(r.at)].join(', '), onclick: () => look(r.id) },
    h('span', { class: 'pic' }, avatar(r.silicon)),
    h('span', { class: 'chat-words' },
      h('span', { class: 'chat-top' }, h('span', { class: 'chat-name', dir: 'auto' }, r.silicon.name), h('span', { class: 'chat-time' }, when(r.at))),
      h('span', { class: 'chat-sub' }, h('span', { class: 'chat-last', dir: 'auto' }, `Asks to make ${r.wish.name}`))));
}
// Silicons that can't ask any more: a line each at the end of the Requests, with the way back.
export function blockedRow(b) {
  return h('div', { class: 'side-none wish-blocked', 'data-key': `wish-blocked:${b.id}` }, h('span', {}, `${b.name} can’t ask you for silicons.`),
    h('button', { class: 'btn sm ghost', type: 'button', onclick: () => allow(b) }, 'Allow again'));
}
async function allow(b) {
  try { took(await api(`/api/silicon-requests/blocked/${enc(b.id)}`, { method: 'DELETE' })); toast(`${b.name} can ask you for silicons again.`); } catch (e) { oops(e); }
}

// ---------- on top of the chat ----------

const wanted = (r) => ({ id: r.wish.id, displayName: r.wish.name, seed: r.wish.seed, pfp: r.wish.pfp });
let drawn = '';
// The cards for the chat on screen: `id` is who it is with, null for no chat.
export function show(id) {
  const mine = id ? now.items.filter((r) => r.card && r.may_answer !== false && r.silicon.id === id).slice(0, 3) : [];
  const as = JSON.stringify(mine);
  if (as === drawn) return;
  drawn = as;
  box.hidden = !mine.length;
  box.replaceChildren(...mine.map(card));
}
function card(r) {
  const shown = r.made ? { id: r.made.id, displayName: r.made.name, seed: r.made.seed, pfp: r.made.pfp, uuid: r.made.uuid } : wanted(r);
  const button = (label, kind, run) => h('button', { class: `btn sm ${kind}`.trim(), type: 'button', onclick: async (e) => { const b = e.currentTarget; b.disabled = true; try { await run(); } catch (err) { oops(err); } finally { b.disabled = false; } } }, label);
  return h('section', { class: 'wish-card', 'data-state': r.stopped ? 'stopped' : r.state, 'aria-label': r.title },
    avatar(shown),
    h('div', { class: 'grow' }, h('b', { dir: 'auto' }, r.title), h('p', { dir: 'auto' }, r.says)),
    h('div', { class: 'wish-acts' }, r.state === 'waiting'
      ? [button('See all', 'ghost', () => look(r.id)), button('Decline', '', () => decline(r)), button('Change first', '', () => change(r)), button('Create', 'primary', () => create(r).catch((e) => (isStale(e) ? stale(r, e) : oops(e))))]
      : r.state === 'making' && !r.stopped ? h('span', { class: 'spin', 'aria-hidden': 'true' })
        : [r.made ? button('Open', r.state === 'made' ? 'primary' : '', () => shell.go(`#/s/${r.made.handle}`)) : null,
          r.blocked ? button('Allow again', '', () => allow({ id: r.silicon.id, name: r.silicon.name })) : null,
          r.state === 'making' ? null : h('button', { class: 'btn sm icon ghost', type: 'button', 'aria-label': 'Close', onclick: () => api(at(r.id, '/close'), { method: 'POST', body: {} }).then(load, oops) }, icon('x'))]));
}

// ---------- everything it would be ----------

const part = (p) => h('section', { class: 'wish-part' }, h('h3', {}, p.title), p.note ? h('p', { class: 'field-hint' }, p.note) : null,
  p.items.map((i) => (i.text
    ? h('details', { class: 'wish-text', open: p.id === 'instructions' }, h('summary', {}, h('b', { dir: 'auto' }, i.title), i.note ? h('small', {}, i.note) : null, icon('caret-down', 'tail')), h('pre', { dir: 'auto', tabindex: '0' }, i.text))
    : h('div', { class: 'wish-line' }, h('span', { dir: 'auto' }, i.title), i.note ? h('small', {}, i.note) : null))));

export async function look(id) {
  if (open === id) return;
  open = id;
  try {
    const r = await api(at(id));
    if (r.state !== 'waiting') { if (r.made) shell.go(`#/s/${r.made.handle}`); else toast(`${r.title}. ${r.says}`); return; }
    const then = await modal({
      title: r.title, wide: true,
      body: h('div', { class: 'ask-access wish', tabindex: '-1', autofocus: true },     // to read first: Enter doesn't make it
        h('div', { class: 'ask-who' }, avatar(r.silicon, 'lg'), h('div', {}, h('p', { class: 'ask-why', dir: 'auto' }, r.wish.why || (r.silicon.id.startsWith('c:') ? `${r.silicon.name} would like ${shell.ctx.me.org?.name || 'you'} to have this silicon.` : `${r.silicon.name} would like to make this silicon for you.`)), h('small', { class: 'mono muted' }, r.silicon.id))),
        h('div', { class: 'wish-who' }, avatar(wanted(r), 'xl'), h('div', { class: 'grow' }, h('h3', { dir: 'auto' }, r.wish.name), h('div', { class: 'mono muted' }, r.wish.id), h('p', { dir: 'auto' }, r.wish.about))),
        r.parts.map(part),
        h('p', { class: 'note' }, r.note)),
      actions: [
        { label: 'Decline', kind: 'ghost', value: 'decline' },
        { label: 'Change first', value: 'change' },
        { label: 'Create', kind: 'primary', run: () => create(r).then(() => 'made', (e) => { if (isStale(e)) return e; throw e; }) },
      ],
    });
    open = null;
    if (isStale(then)) await stale(r, then); else if (then === 'decline') await decline(r); else if (then === 'change') await change(r);
  } catch (e) { oops(e); } finally { if (open === id) open = null; }
}

// ---------- the answers ----------

// The silicon changed it after they saw it: nothing is made, and they see it as it is now.
const isStale = (e) => e?.code === 'changed';
function stale(r, e) { oops(e); load(); return look(r.id); }

async function create(r) {
  const got = await api(at(r.id, '/create'), { method: 'POST', body: { rev: r.rev, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone } });
  said.set(r.id, location.hash);
  shell.ctx.patch(got.silicon);
  toast(`Making ${r.wish.name}. Its chat opens when it is ready.`);
  load();
}

// The form people make silicons with, filled in with what was asked for.
async function change(r) {
  const d = r.form ? r : await api(at(r.id));
  if (!d.form) { load(); return; }
  let photo = null;
  if (d.form.pfp) {
    const got = await fetch(d.form.pfp, { credentials: 'same-origin' });
    if (got.ok) { const b = await got.blob(); photo = new File([b], 'picture', { type: b.type }); }
  }
  fillForm({ request: d.id, by: d.silicon.name, photo, ...d.form });
  if (location.hash === '#/new') shell.again(); else shell.go('#/new');
}

async function decline(r) {
  const why = h('textarea', { class: 'textarea', rows: '3', maxlength: '500', placeholder: 'I have one for that already.' });
  const never = h('input', { type: 'checkbox' });
  const got = await modal({
    title: `Decline ${r.wish.name}?`,
    body: h('div', { class: 'stack' },
      h('label', { class: 'field' }, h('span', { class: 'field-label' }, `Tell ${r.silicon.name} why, if you like`), why),
      h('label', { class: 'check-row' }, never, h('span', {}, `Don’t let ${r.silicon.name} ask again`, h('span', { class: 'field-hint' }, 'Everything it asked you for is declined, and it can’t ask for more silicons.')))),
    actions: [{ label: 'Cancel' }, { label: 'Decline', kind: 'primary', run: () => api(at(r.id, '/decline'), { method: 'POST', body: { reason: why.value.trim(), block: never.checked } }) }],
  });
  if (got?.items) took(got);
}
