// Who people are to this carbon: everyone they may mention (their contacts and their chat list), one
// person's card, and saving someone as a contact. Contacts are Silicon DM's, the same in every client.
import { api, h, icon, avatar, modal, toast, spinner } from './ui.js';
import { onSwitch } from './whose.js';
import * as blocks from './blocks.js';
import { report } from './report.js';
import { aiMark, isOwn } from './trust-parts.js';

const enc = encodeURIComponent;
const gone = (node) => !node.isConnected || !!node.closest('.modal-back.closing');
const saying = (e) => (e?.hint ? `${e.message} ${e.hint}` : e?.message || String(e));
const face = (p, size = '') => avatar({ id: p.id, uuid: p.uuid, handle: p.handle || undefined, displayName: p.name || p.id, pfp: p.pfp, seed: p.seed }, size);

// ---------- everyone ----------
// Read once a minute at most, by whichever chat asks first. `saved` and `mine` mark who is shown by
// name in a mention; anyone else is shown by id.
const FRESH = 60000;
let book = null;                            // { who, at, list, reading }
const told = new Set();
onSwitch(() => { book = null; });
// fn() when someone was saved, renamed or forgotten here: the open chats read their names again.
export function onPeople(fn) { told.add(fn); return () => told.delete(fn); }
export function everyone(who) {
  if (book?.who === who && (book.reading || Date.now() - book.at < FRESH)) return book.reading || Promise.resolve(book.list);
  const mine = book = { who, at: Date.now(), list: book?.who === who ? book.list : [], reading: null };
  mine.reading = api('/api/people/mentions?q=').then((r) => { mine.list = r?.items || []; return mine.list; }, (e) => { if (book === mine) mine.at = 0; throw e; }).finally(() => { mine.reading = null; });
  return mine.reading;
}
// What a mention of the ones they know says, as far as it is known now: { id: name }.
export const namedNow = (who) => (book?.who === who ? Object.fromEntries(book.list.filter((p) => p.saved || p.mine).map((p) => [p.id, p.name])) : {});
export function peopleChanged() { if (book) book.at = 0; for (const fn of told) { try { fn(); } catch { /* one chat's trouble */ } } }

// ---------- contacts ----------
export async function saveContact(person, name = '') {
  const got = await api('/api/contacts', { method: 'POST', body: { id: person.id, ...(name ? { name } : {}) } });
  peopleChanged();
  return got.contact;
}
export async function forgetContact(id) {
  await api(`/api/contacts/${enc(id)}`, { method: 'DELETE' });
  peopleChanged();
}
// After someone is let in from Requests: one press saves them, under the name they go by.
export function offerContact(person, { changed = () => {} } = {}) {
  if (!person?.id) return;
  const run = () => saveContact(person).then((c) => { toast(`${c?.name || person.name || person.id} is in your contacts.`, 'good'); changed(); }, (e) => toast(saying(e), 'bad', { action: { label: 'Try again', run } }));
  toast(`Add ${person.name || person.id} to your contacts?`, '', { action: { label: 'Add', run } });
}

// Whether someone is a contact, and changing that: shown at once, and put back with a word why if
// Silicon DM could not. `contact` is what they are saved as, or null. `changed(contact)` after each.
export function contactPart(person, contact, { changed = () => {} } = {}) {
  const node = h('div', { class: 'contact-part' });
  let saved = contact ? { ...contact } : null;
  const attempt = (next, work) => {
    const was = saved;
    saved = next;
    draw();
    work().then((c) => { if (c?.id) { saved = c; if (!gone(node) && !node.contains(document.activeElement)) draw(); } changed(saved); }, (e) => {
      saved = was;
      if (!gone(node)) draw();
      toast(saying(e), 'bad', { action: { label: 'Try again', run: () => attempt(next, work) } });
    });
  };
  function draw() {
    if (!saved) {
      node.replaceChildren(h('button', { class: 'btn', type: 'button', 'data-key': 'contact', onclick: () => attempt({ id: person.id, name: person.name || person.id }, () => saveContact(person, person.name)) }, icon('user-plus'), 'Add to contacts'));
      return;
    }
    const name = h('input', { class: 'input', type: 'text', maxlength: '120', value: saved.name, 'aria-label': 'Name in your contacts', 'data-key': 'contact-name', autocomplete: 'off' });
    const keep = () => { const to = name.value.trim(); if (!to || to === saved?.name) { if (saved) name.value = saved.name; return; } attempt({ ...saved, name: to }, () => saveContact(person, to)); };
    name.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); name.blur(); } });
    name.addEventListener('change', keep);
    node.replaceChildren(h('label', { class: 'contact-name' }, icon('address-book'), name),
      h('button', { class: 'btn ghost', type: 'button', 'data-key': 'contact-off', onclick: () => attempt(null, () => forgetContact(person.id)) }, 'Remove'));
  }
  draw();
  return node;
}
// The same, once it is known whether they are one.
export function contactLine(person, options) {
  const node = h('div', { class: 'contact-line' });
  api('/api/contacts').then((r) => {
    if (gone(node) || r?.available === false) return;
    node.append(contactPart(person, (r.items || []).find((c) => c.id === person.id || (c.uuid && c.uuid === person.uuid)) || null, options));
  }, () => {});
  return node;
}

// Reporting and blocking somebody: on their card, and where a chat with them says who is in it. `first` runs before either.
export function aboutActs(p, first = () => {}) {
  const shut = blocks.has(p);
  const at = (text, run) => h('button', { class: 'btn ghost sm', type: 'button', onclick: async () => { await first(); run(); } }, text);
  return h('div', { class: 'person-more' }, at('Report', () => report(/^si:/.test(p.id) ? { type: 'silicon', id: p.id } : { type: 'person', id: p.id })),
    at(shut ? 'Unblock' : 'Block', () => (shut ? blocks.unblock(p) : blocks.ask(p))));
}

// ---------- one person ----------
// Who a mention is. Resolves { open: '#/…' } or { chat: id } to go to, or undefined.
export function personDialog(me, id, { changed = () => {} } = {}) {
  return modal({
    title: /^si:/.test(id) ? 'Silicon' : 'Person',
    body: (close) => {
      const area = h('div', { class: 'person' }, spinner());
      const copyId = async () => { try { await navigator.clipboard.writeText(id); toast('Copied', 'good'); } catch { toast(id); } };
      const draw = (p) => {
        const self = p.id === me;
        const talk = h('button', { class: 'btn primary', type: 'button', autofocus: true }, icon('chat-circle'), 'Message');
        const start = async () => {
          if (p.mine && p.handle) { close({ open: `#/s/${p.handle}` }); return; }
          talk.disabled = true;
          try { const chat = await api('/api/chats', { method: 'POST', body: { members: [p.id], title: '' } }); close({ chat: chat.id }); } catch (e) {
            talk.disabled = false;
            toast(saying(e), 'bad', { action: { label: 'Try again', run: () => { if (!gone(area)) start(); } } });
          }
        };
        talk.addEventListener('click', start);
        area.replaceChildren(face(p, 'xl'), h('b', { class: 'person-name', dir: 'auto' }, self ? `${p.name} (you)` : p.name, aiMark(p.id)),
          h('button', { class: 'person-id mono', type: 'button', title: 'Copy the id', onclick: copyId }, p.id),
          self ? null : h('div', { class: 'person-acts' }, talk, p.mine ? null : contactLine(p, { changed })),
          self || isOwn(p.id) ? null : aboutActs(p, () => close()));
        if (!self) talk.focus({ preventScroll: true });
      };
      const look = async () => {
        const known = (await everyone(me).catch(() => [])).find((p) => p.id === id);
        if (known) return { ...known, handle: known.mine ? id.replace(/^si:/, '') : '' };
        const got = await api(`/api/people/lookup?id=${enc(id)}`);
        if (!got?.found || !got.account) throw new Error(`Nobody has the id ${id}.`);
        return got.account;
      };
      const read = () => look().then((p) => { if (!gone(area)) draw(p); }, (e) => {
        if (gone(area)) return;
        area.replaceChildren(h('p', { class: 'lead' }, saying(e)), h('button', { class: 'btn', type: 'button', onclick: () => { area.replaceChildren(spinner()); read(); } }, 'Try again'));
      });
      read();
      return area;
    },
  });
}
