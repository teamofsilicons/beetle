// Settings → Your data: a copy of what is somebody's, and deleting their account. The same page opens from the terms, and the
// copy alone where an account was stopped. All words are the server's (docs/trust.md, "One's data, and leaving").
import { api, h, oops, spinner } from './ui.js';
import { as } from './whose.js';
import { card, row } from './hub-parts.js';
import { failed } from './org-parts.js';
import { boldStart, longDay } from './trust-parts.js';

const DATA = '/api/my-data';
const ASK = 4000;                                            // while a copy is made the feed may be closed, so it is asked for
const size = (n) => (n < 1e6 ? `${Math.max(1, Math.round(n / 1e3))} KB` : n < 1e9 ? `${(n / 1e6).toFixed(n < 1e7 ? 1 : 0)} MB` : `${(n / 1e9).toFixed(1)} GB`);
const parts = new Set();
// The feed's word that it is there.
export const changed = () => { for (const fn of parts) fn(); };

// The copy, as it stands now, and then as it goes on. `start`: one is made at once where there is none.
export async function copyPart({ start = false, data = null } = {}) {
  let c = (data || await api(DATA)).copy;
  const w = c.words;
  const node = h('section', { class: 'hub-card data-copy', tabindex: '-1', 'aria-live': 'polite', 'aria-label': w.title });
  let timer = 0;
  const begin = async () => { const got = await api(`${DATA}/copy`, { method: 'POST' }); take(got.copy); };
  const press = (text, kind = '') => h('button', { class: `btn ${kind}`.trim(), type: 'button', 'data-key': 'copy', onclick: async (e) => { const b = e.currentTarget; b.disabled = true; try { await begin(); } catch (err) { oops(err); } b.disabled = false; } }, text);
  const line = (about, end) => h('div', { class: 'hub-row', 'data-setting': 'copy' }, h('span', { class: 'hub-words' }, h('b', {}, w.title), h('small', {}, about)), end);
  function draw() {
    const held = node.contains(document.activeElement) && document.activeElement !== node;
    if (c.state === 'making') node.replaceChildren(line(w.making, h('span', { class: 'spin', 'aria-hidden': 'true' })));
    else if (c.state === 'ready') {
      const notes = (c.parts || []).filter((p) => p.note);
      node.replaceChildren(line([w.ready.replace('{day}', longDay(c.until)), c.size ? `(${size(c.size)})` : ''].filter(Boolean).join(' '), h('a', { class: 'btn primary', href: as(c.file), download: '', 'data-key': 'copy' }, w.get)),
        ...(notes.length ? [h('ul', { class: 'trust-list' }, notes.map((p) => h('li', {}, `${p.file}: ${p.note}`)))] : []));
    } else if (c.state === 'failed') node.replaceChildren(line(w.again, press(w.retry)));
    else node.replaceChildren(line(w.text, press(w.button)));
    if (held) (node.querySelector('.btn') || node).focus({ preventScroll: true });
  }
  function take(next) {
    const was = JSON.stringify(c);
    c = { ...next, words: w };
    if (JSON.stringify(c) !== was) draw();
    clearTimeout(timer);
    if (c.state === 'making') timer = setTimeout(look, ASK);
  }
  async function look() {
    if (!node.isConnected) { parts.delete(look); return; }
    try { take((await api(DATA)).copy); } catch { clearTimeout(timer); timer = setTimeout(look, ASK * 3); }
  }
  parts.add(look);
  draw();
  if (start && ['none', 'failed'].includes(c.state)) await begin(); else if (c.state === 'making') timer = setTimeout(look, ASK);
  return node;
}

// `t`: titled(text) names the page, left() runs once the account is set to leave, still() says whether it is on screen.
export async function dataPage(box, t) {
  box.replaceChildren(spinner('Loading…'));
  let d;
  let copy;
  try { d = await api(DATA); copy = await copyPart({ data: d }); } catch (e) { if (t.still()) box.replaceChildren(failed(e, () => dataPage(box, t))); return; }
  if (!t.still()) return;
  t.titled?.(d.title);
  box.replaceChildren(...[
    d.birthday ? card(row({ id: 'birthday', title: d.birthday.title.replace('{date}', longDay(d.birthday.day)), about: d.birthday.text })) : null,
    copy, leavePart(d, t, () => dataPage(box, t))].filter(Boolean));
}
// What goes, what stays and where, and then the word that does it. It is all there before anything can be pressed.
function leavePart(d, t, again) {
  const l = d.leave;
  const w = l.words;
  const more = h('div', { class: 'leave', id: 'leave-more', hidden: true });
  const open = h('button', { class: 'btn', type: 'button', 'data-key': 'leave', 'aria-expanded': 'false', 'aria-controls': 'leave-more', onclick: () => {
    more.hidden = !more.hidden;
    open.setAttribute('aria-expanded', String(!more.hidden));
    if (!more.hidden) { if (!more.firstChild) fill(); more.querySelector('h4').focus({ preventScroll: true }); more.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
  } }, w.button);
  const list = (items) => h('ul', { class: 'trust-list' }, items.map((x) => h('li', {}, boldStart(x))));
  function fill() {
    let silicons = 'keep';
    const choice = l.silicons.length ? h('fieldset', { class: 'leave-ids' }, h('legend', {}, w.silicons.title), h('small', {}, l.silicons.map((s) => s.name).join(', ')),
      ['keep', 'delete'].map((v) => h('label', {}, h('input', { type: 'radio', name: 'leave-ids', value: v, checked: v === silicons, onchange: () => { silicons = v; } }), w.silicons[v]))) : null;
    const input = h('input', { class: 'input', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false' });
    const go = h('button', { class: 'btn danger', type: 'submit', disabled: true }, w.button);
    const typed = () => input.value.trim().toLowerCase() === l.confirm.toLowerCase();
    input.addEventListener('input', () => { go.disabled = !typed(); });
    const wall = l.blocked || l.orgs.find((o) => o.must)?.must;
    more.replaceChildren(h('h4', { tabindex: '-1' }, w.goes_title), list(w.goes), h('h4', {}, w.stays_title), list(w.stays), ...l.orgs.map((o) => h('p', {}, o.text)),
      ...(wall ? [h('div', { class: 'note' }, h('div', { class: 'grow' }, h('b', {}, `${wall.message} `), wall.hint || ''), h('button', { class: 'btn sm', type: 'button', onclick: () => again() }, 'Try again'))]
        : [h('form', { onsubmit: async (e) => {
          e.preventDefault();
          if (!typed() || go.disabled) return;
          go.disabled = true;
          try { await api(`${DATA}/leave`, { method: 'POST', body: { confirm: l.confirm, ...(choice ? { silicons } : {}) } }); } catch (err) { oops(err); go.disabled = false; return; }
          t.left();
        } }, choice, h('label', { class: 'field' }, h('span', { class: 'field-label' }, w.confirm), input),
        h('div', { class: 'begin-acts' }, go, h('button', { class: 'btn', type: 'button', onclick: () => { more.hidden = true; open.setAttribute('aria-expanded', 'false'); open.focus(); } }, w.keep)))]));
  }
  return h('section', { class: 'hub-card data-leave' }, h('div', { class: 'hub-row', 'data-setting': 'leave' }, h('span', { class: 'hub-words' }, h('b', {}, w.title), h('small', {}, w.text)), open), more);
}
