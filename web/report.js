// Reporting a message, a person, a silicon, a group or an invitation: what is wrong, what our team will see of it, thank you.
// And Settings → Rules and reports: what came of them, and what was decided about oneself. Words and kinds are the server's
// (docs/trust.md, "Reporting"); what is sent is what it showed, sealed, so nothing else can go along.
import { api, h, icon, modal, oops, spinner, toast } from './ui.js';
import { card, label, row } from './hub-parts.js';
import { failed, saying } from './org-parts.js';
import * as blocks from './blocks.js';
import * as trustCard from './trust-card.js';
import { actCard } from './trust-acts.js';
import { longDay } from './trust-parts.js';

// `about` as the server wants it: { type: 'message', chat, message } and the others. `signedIn: false` for an invitation
// that is looked at before signing in: its reporter gets a key to ask with.
export async function report(about, { signedIn = true } = {}) {
  let k;
  try { k = await api('/api/reports/kinds'); } catch (e) { oops(e); return; }
  await modal({ title: k.title, body: (close) => {
    const area = h('div', { class: 'report' });
    const titled = (text) => { const box = area.closest('.modal'); box?.setAttribute('aria-label', text); const top = box?.querySelector('h2'); if (top) top.textContent = text; };
    const screen = (title, ...kids) => { titled(title); area.replaceChildren(...kids.flat().filter(Boolean)); const at = area.querySelector('[data-first]') || area; at.tabIndex = at.tabIndex < 0 ? -1 : at.tabIndex; at.focus({ preventScroll: true }); const scroller = area.closest('.modal-body') || area; scroller.scrollTop = 0; };
    const acts = (...all) => h('div', { class: 'report-acts' }, all);

    function kinds(had = null) {
      screen(k.title, h('p', { class: 'lead', tabindex: '-1', 'data-first': '' }, k.text),
        h('div', { class: 'hub-card' }, k.kinds.map((x) => h('button', { class: 'hub-row', type: 'button', 'data-kind': x.id, 'aria-current': had === x.id ? 'true' : null, onclick: () => look(x) },
          h('span', { class: 'hub-words' }, h('b', {}, x.label), h('small', {}, x.about)), icon('caret-right', 'tail')))));
    }
    // What is there of their own words stays when it is looked at again.
    async function look(kind, { words = true, typed = {} } = {}) {
      screen(k.sent.title, kind.help ? h('p', { class: 'report-help', tabindex: '-1', 'data-first': '' }, kind.help) : null, spinner('Loading…'));
      let got;
      try { got = await api('/api/reports/look', { method: 'POST', body: { about, words, ...(signedIn ? {} : { kind: kind.id }) } }); } catch (e) {
        if (area.isConnected) screen(k.sent.title, kind.help ? h('p', { class: 'report-help' }, kind.help) : null, failed(e, () => look(kind, { words, typed })), acts(h('button', { class: 'btn', type: 'button', onclick: () => kinds(kind.id) }, 'Back')));
        return;
      }
      if (area.isConnected) sent(kind, got, { words, typed });
    }
    function sent(kind, got, { words, typed }) {
      const now = { ...typed };
      const problem = h('p', { class: 'trust-say', role: 'alert' });
      const field = (key, text, { long = false, type = 'text' } = {}) => h('label', { class: 'field' }, h('span', { class: 'field-label' }, text),
        h(long ? 'textarea' : 'input', { class: 'input', ...(long ? { rows: '3' } : { type }), maxlength: '4000', 'data-ask': key, value: now[key] || '', oninput: (e) => { now[key] = e.target.value; } }));
      const asks = (kind.asks || []).map((a) => (a.tick
        ? h('div', { class: 'tick' }, h('input', { type: 'checkbox', id: `ask-${a.id}`, 'data-ask': a.id, checked: !!now[a.id], onchange: (e) => { now[a.id] = e.target.checked; } }), h('label', { for: `ask-${a.id}` }, a.label))
        : field(a.id, a.label, { long: a.long })));
      const value = (s) => (s.kind === 'time' && !Number.isNaN(Date.parse(s.value)) ? new Date(s.value).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : s.value);
      const send = h('button', { class: 'btn primary', type: 'button', onclick: async () => {
        if (send.disabled) return;
        send.disabled = true;
        problem.textContent = '';
        try {
          done(await api('/api/reports', { method: 'POST', body: { look: got.look, kind: kind.id, words: now.words || '', asks: Object.fromEntries((kind.asks || []).map((a) => [a.id, now[a.id] ?? (a.tick ? false : '')])) } }));
        } catch (e) {
          send.disabled = false;
          if (e.code === 'look_again') { await look(kind, { words, typed: now }); toast(saying(e)); return; }
          problem.textContent = saying(e);
          if (e.details?.ask) area.querySelector(`[data-ask="${CSS.escape(e.details.ask)}"]`)?.focus();
        }
      } }, k.send);
      // A kind with a line of its own over the field needs words: until there are some, there is nothing to send.
      const ready = () => { send.disabled = !!kind.words && !now.words?.trim(); };
      if (kind.words) area.oninput = ready; else area.oninput = null;
      ready();
      screen(k.sent.title, kind.help ? h('p', { class: 'report-help', tabindex: '-1', 'data-first': '' }, kind.help) : null,
        h('p', { class: 'lead', tabindex: '-1', ...(kind.help ? {} : { 'data-first': '' }) }, got.text),
        h('dl', { class: 'report-sent' }, got.sends.map((s) => h('div', { 'data-kind': s.kind || null }, h('dt', {}, s.label), h('dd', { dir: 'auto' }, String(value(s)))))),
        got.can?.without && words ? h('button', { class: 'btn sm', type: 'button', onclick: () => look(kind, { words: false, typed: now }) }, k.sent.without) : null,
        asks, field('words', kind.words || k.words, { long: true }), problem,
        acts(h('button', { class: 'btn', type: 'button', onclick: () => close() }, k.cancel), send));
    }
    function done({ thanks, block, help, key }) {
      screen(thanks.title, h('p', { class: 'lead', tabindex: '-1', 'data-first': '' }, thanks.text), help ? h('p', { class: 'report-help' }, help) : null,
        key ? h('button', { class: 'person-id mono', type: 'button', onclick: async () => { try { await navigator.clipboard.writeText(key); toast('Copied', 'good'); } catch { toast(key); } } }, key) : null,
        acts(block ? h('button', { class: 'btn', type: 'button', onclick: () => { close(); blocks.ask(block); } }, block.label) : null, h('button', { class: 'btn primary', type: 'button', onclick: () => close() }, thanks.button)));
    }
    queueMicrotask(() => kinds());
    return area;
  } });
}
// The quiet button where somebody decides about an invitation.
export const reportLink = (about, how) => h('button', { class: 'link report-link', type: 'button', onclick: () => report(about, how) }, 'Report');

// ---------- Settings → Rules and reports ----------

const STATE = { arrived: 'We have it', looking: 'We’re looking at it', done: 'Answered' };
function reportCard(r, changed) {
  const node = h('article', { class: 'hub-card act', 'data-report': r.id });
  const said = r.again?.said;
  const field = r.again?.open ? h('textarea', { class: 'input', rows: '3', maxlength: '4000', 'aria-label': r.again.text }) : null;
  const send = field && h('button', { class: 'btn', type: 'submit', disabled: true }, 'Send');
  field?.addEventListener('input', () => { send.disabled = field.value.trim().length < 3; });
  node.append(h('h4', {}, `${r.kind.label}: ${r.about.name}`), h('small', { class: 'act-when' }, [longDay(r.at), r.no, STATE[r.state]].filter(Boolean).join(' · ')));
  if (r.result) node.append(h('p', {}, r.result.text), ...(r.result.words ? [h('p', {}, r.result.words)] : []));
  if (said) node.append(h('section', { class: 'act-said' }, h('blockquote', {}, said.words || said)));
  if (field) node.append(h('form', { class: 'act-object', onsubmit: async (e) => {
    e.preventDefault();
    if (send.disabled) return;
    send.disabled = true;
    try { changed((await api(`/api/reports/${encodeURIComponent(r.id)}/again`, { method: 'POST', body: { words: field.value.trim() } })).report); } catch (err) { oops(err); send.disabled = false; }
  } }, h('p', {}, r.again.text), field, h('div', { class: 'begin-acts' }, send)));
  return node;
}
const PAGES = [['/terms', 'Terms'], ['/rules', 'Rules'], ['/privacy', 'Privacy'], ['/delete-account', 'Deleting your account']];
const open = new Set();
export const changed = () => { for (const fn of open) fn(); };
export function rulesPage(ctx, box, t) {
  box.replaceChildren(spinner('Loading…'));
  let shown = '';
  const draw = async () => {
    let got;
    try { got = await Promise.all([api('/api/reports'), api('/api/trust/acts'), api('/api/trust')]); } catch (e) { if (t.still() && !shown) box.replaceChildren(failed(e, () => rulesPage(ctx, box, t))); return; }
    if (!t.still()) return;
    const [{ items: reports }, { items: acts }, trust] = got;
    const now = JSON.stringify([reports, acts]);
    if (now === shown || [...box.querySelectorAll('textarea')].some((f) => f.value.trim())) return;      // being written in: it stays
    shown = now;
    const redraw = () => { for (const f of box.querySelectorAll('textarea')) f.value = ''; draw(); };
    box.replaceChildren(...[
      acts.length ? [label('About your account'), ...acts.map((a) => actCard(a))] : [],
      reports.length ? [label('What you reported'), ...reports.map((r) => reportCard(r, redraw))] : [],
      label('What counts here'), card(PAGES.map(([href, title]) => row({ id: title.toLowerCase(), title, href })),
        ...Object.entries(CONTACT).filter(([key]) => trust.contact?.[key]).map(([key, title]) => h('a', { class: 'hub-row', href: `mailto:${trust.contact[key]}`, 'data-setting': key }, h('span', { class: 'hub-words' }, h('b', {}, title), h('small', {}, trust.contact[key]))))),
    ].flat());
    // Read now: the dot for news goes.
    for (const what of ['reports', 'acts']) if (trust.news?.[what]) trustCard.seen(what).catch(() => {});
  };
  open.add(draw);
  ctx.onLeave(() => open.delete(draw));
  draw();
}
const CONTACT = { abuse: 'Write to us about a report', safety: 'Write to us about safety', privacy: 'Write to us about your data', grievance: 'Grievance officer' };
