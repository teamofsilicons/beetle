// The small card above the foot of the chats: terms that are about to change, and every three months a reminder of the rules.
// One at a time, never over anything, and not while the card for counting stands there. What it says comes from the server
// (docs/trust.md, "While they use Beetle"); `news` of it is a dot on Settings' rules and reports.
import { api, h, oops } from './ui.js';
import * as whose from './whose.js';
import { linked } from './trust-parts.js';

const place = h('div', { class: 'trust-place', role: 'region', 'aria-label': 'Terms and rules', hidden: true });
let state = null;
let shown = '';
const heard = new Set();
whose.onSwitch(() => { state = null; draw(); });

export const card = () => place;
export const last = () => state;
export const news = () => (state?.news?.reports || 0) + (state?.news?.acts || 0);
export const onNews = (fn) => { heard.add(fn); return () => heard.delete(fn); };
export function took(t) { if (t?.state !== 'ok' || t.must) return; state = t; draw(); for (const fn of heard) fn(); }
export async function read() {
  const turn = whose.turn();
  const t = await api('/api/trust').catch(() => null);
  if (t && turn === whose.turn()) took(t);
  return t;
}
export async function seen(what) { took(await api('/api/trust/seen', { method: 'POST', body: { what } })); }

function draw() {
  const what = state?.coming?.items?.length ? 'coming' : state?.remind ? 'remind' : '';
  const mark = what ? JSON.stringify(state[what]) : '';
  if (mark === shown) return;
  shown = mark;
  place.hidden = !what;
  if (!what) { place.replaceChildren(); return; }
  const c = state[what];
  const ok = h('button', { class: 'btn sm', type: 'button', onclick: async () => { ok.disabled = true; try { await seen(what); } catch (e) { oops(e); } ok.disabled = false; } }, c.button);
  place.replaceChildren(h('section', { class: 'trust-card' }, what === 'remind'
    ? [h('h2', {}, c.title), h('p', {}, linked(c.text, c.links))]
    : c.items.map((it) => [h('h2', {}, it.title), h('p', {}, c.text), h('ul', { class: 'trust-list' }, it.changes.map((x) => h('li', {}, x))), h('p', {}, h('a', { href: it.url, target: '_blank', rel: 'noopener' }, c.read))]),
  what === 'coming' ? h('p', {}, c.after) : null, ok));
}
