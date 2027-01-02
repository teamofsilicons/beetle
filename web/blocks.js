// Whom they blocked: the question, its Undo, and the list in Settings. What a block does is the server's (docs/trust.md,
// "Blocking"), its words too. Chats and groups ask `has` and hear of a change.
import { api, avatar, h, modal, oops, toast } from './ui.js';
import * as whose from './whose.js';
import { card, note } from './hub-parts.js';
import { failed } from './org-parts.js';
import { aiMark, filled } from './trust-parts.js';

const enc = encodeURIComponent;
const heard = new Set();
let items = [];
let words = null;
let known = false;
whose.onSwitch(() => { items = []; known = false; });
export const onChange = (fn) => { heard.add(fn); return () => heard.delete(fn); };
const tell = () => { for (const fn of heard) { try { fn(); } catch (e) { console.error(e); } } };
export const has = (who) => { const { id, uuid } = typeof who === 'string' ? { id: who } : who || {}; return items.some((x) => (!!id && x.id === id) || (!!uuid && x.uuid === uuid)); };
// What a chat says where one would write, and its button.
export const saysOf = (name) => (words ? { text: filled(words.done, { name }), button: words.unblock.button } : { text: '', button: '' });
export async function load() {
  const turn = whose.turn();
  const got = await api('/api/blocks');
  if (turn !== whose.turn()) return items;
  const was = JSON.stringify(items);
  ({ items, words } = got);
  if (!known || was !== JSON.stringify(items)) { known = true; tell(); }
  return items;
}
const ready = async () => { if (!words || !known) await load(); };

// Asks, blocks, and says what it doesn't undo by itself: their way to silicons of this person. Answers whether it was done.
export async function ask({ id, name }) {
  try { await ready(); } catch (e) { oops(e); return false; }
  const say = (text) => filled(text, { name });
  const w = words.ask;
  let got = null;
  const yes = await modal({ title: say(w.title), body: h('div', { class: 'stack' }, h('p', { class: 'lead' }, say(w.text)), h('p', { class: 'trust-more' }, say(w.more))),
    actions: [{ label: w.cancel }, { label: say(w.button), kind: 'primary', run: async () => { got = await api(`/api/blocks/${enc(id)}`, { method: 'PUT' }); } }] });
  if (!yes || !got) return false;
  await load().catch(() => {});
  toast(say(got.block.calls ? words.done : words.calls), '', { action: { label: words.undo, run: () => undo(id) } });
  for (const g of got.still?.guests || []) {
    const s = (text) => filled(text, { name, silicon: g.name });
    await modal({ title: s(words.still.text), actions: [{ label: s(words.still.leave) }, { label: s(words.still.out), kind: 'primary', run: () => api(`/api/silicons/${enc(g.handle)}/share/guests/${enc(id)}`, { method: 'DELETE', body: {} }) }] });
  }
  return true;
}
async function undo(id) { try { await api(`/api/blocks/${enc(id)}`, { method: 'DELETE' }); await load(); return true; } catch (e) { oops(e); return false; } }
export async function unblock({ id, name }) {
  try { await ready(); } catch (e) { oops(e); return false; }
  const w = words.unblock;
  const say = (text) => filled(text, { name });
  return !!await modal({ title: say(w.title), body: h('p', { class: 'lead' }, say(w.text)), actions: [{ label: w.cancel }, { label: w.button, kind: 'primary', run: async () => { await api(`/api/blocks/${enc(id)}`, { method: 'DELETE' }); await load(); } }] });
}

// ---------- Settings → Blocked ----------
export function blockedPage(ctx, box, t) {
  const draw = () => {
    if (!t.still()) return;
    box.replaceChildren(items.length ? card(items.map((x) => h('div', { class: 'hub-row', 'data-setting': x.id }, avatar({ id: x.id, uuid: x.uuid, displayName: x.name, pfp: x.pfp }),
      h('span', { class: 'hub-words' }, h('b', { dir: 'auto' }, x.name, aiMark(x.id)), h('small', {}, x.id)),
      h('button', { class: 'btn sm', type: 'button', 'data-key': x.id, 'aria-label': `${words.unblock.button} ${x.name}`, onclick: () => unblock(x) }, words.unblock.button)))) : note(words?.none || ''));
  };
  if (known) draw();
  ctx.onLeave(onChange(draw));
  load().then(draw, (e) => { if (t.still() && !known) box.replaceChildren(failed(e, () => blockedPage(ctx, box, t))); });
}
