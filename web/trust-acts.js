// A decision of our team about somebody, or about the organization they run: what it says, why, and the field to answer it
// with, once. The words are the server's (docs/trust.md, "Paused, closed, leaving").
import { api, h, oops } from './ui.js';
import { longDay } from './trust-parts.js';

// Why it was decided: the rule, and our team's words.
export const actWhy = (act, title = '') => h('section', { class: 'act-why' }, title ? h('h2', {}, title) : null,
  h('p', { class: 'act-rule' }, h('a', { href: act.rule.url, target: '_blank', rel: 'noopener' }, act.rule.title)), act.words ? h('p', {}, act.words) : null);

// `label`: a button that opens the field; without it the field is there at once. `changed(act)`: what was written has arrived.
export function objectPart(act, { label = '', changed = () => {} } = {}) {
  const o = act.object;
  const said = o?.said;
  if (said) {
    const a = said.answer;
    return h('section', { class: 'act-said' }, h('blockquote', {}, said.words), h('small', {}, [said.by, longDay(said.at)].filter(Boolean).join(' · ')),
      said.text ? h('p', {}, said.text) : null, a ? h('div', { class: 'act-answer' }, a.title ? h('b', {}, a.title) : null, a.words ? h('p', {}, a.words) : null, a.kept && o.elsewhere ? h('p', { class: 'trust-more' }, o.elsewhere) : null) : null);
  }
  if (!o?.open) return null;
  const field = h('textarea', { class: 'input', rows: '4', maxlength: '4000', 'aria-label': label || o.button, 'aria-describedby': `object-${act.id}` });
  const send = h('button', { class: 'btn primary', type: 'submit', disabled: true }, o.button);
  field.addEventListener('input', () => { send.disabled = field.value.trim().length < 3; });
  const form = h('form', { class: 'act-object', hidden: !!label, onsubmit: async (e) => {
    e.preventDefault();
    if (send.disabled) return;
    send.disabled = true;
    try { changed((await api(`/api/trust/acts/${encodeURIComponent(act.id)}/object`, { method: 'POST', body: { words: field.value.trim() } })).act); } catch (err) { oops(err); send.disabled = false; }
  } }, h('p', { id: `object-${act.id}` }, o.text), field, h('div', { class: 'begin-acts' }, send), o.elsewhere ? h('p', { class: 'trust-more' }, o.elsewhere) : null);
  if (!label) return form;
  const open = h('button', { class: 'btn', type: 'button', onclick: () => { form.hidden = false; open.hidden = true; field.focus(); } }, label);
  return h('section', {}, open, form);
}

// One of them among Settings' rules and reports.
export function actCard(act, changed) {
  const node = h('article', { class: 'hub-card act', 'data-act': act.id });
  const draw = (a) => node.replaceChildren(h('h4', {}, a.over?.title || a.title), h('small', { class: 'act-when' }, [a.org?.name, longDay(a.at)].filter(Boolean).join(' · ')),
    h('p', {}, a.over ? [a.over.text, a.over.words].filter(Boolean).join(' ') : a.text), actWhy(a), objectPart(a, { changed: (next) => { draw(next); changed?.(next); } }) || '');
  draw(act);
  return node;
}
