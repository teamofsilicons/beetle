// What Settings (hub.js) is drawn with: a card of rows, each a name, a line that says what it does, and
// what it is changed with at the end.
import { h, icon } from './ui.js';

export const label = (text, end = null) => h('h3', { class: 'hub-label' }, h('span', {}, text), end);
export const card = (...rows) => h('div', { class: 'hub-card' }, rows);
export const note = (text, tone = '') => h('p', { class: `hub-note ${tone}`.trim() }, text);

// `id` is the setting's own address: #/settings/<section>/<id> scrolls to it. `run` makes the whole row a button.
export function row({ id, lead = null, title, about, end = null, run = null, href = null, danger = false, current = null, key = null }) {
  const text = h('span', { class: 'hub-words' }, h('b', {}, title), about ? h('small', {}, about) : null);
  const kids = [typeof lead === 'string' ? icon(lead, 'hub-lead') : lead, text, end];
  const cls = `hub-row${danger ? ' danger' : ''}`;
  if (href) return h('a', { class: cls, href, 'data-setting': id, 'data-key': key || id, target: /^(https?:|\/)/.test(href) ? '_blank' : null, rel: 'noopener' }, kids, icon(/^(https?:|\/)/.test(href) ? 'arrow-square-out' : 'caret-right', 'tail'));
  if (run) return h('button', { class: cls, type: 'button', 'data-setting': id, 'data-key': key || id, 'aria-current': current, onclick: run }, kids, icon('caret-right', 'tail'));
  return h('div', { class: cls, 'data-setting': id }, kids);
}

export function toggle(on, change, { label: name = '', disabled = false, key = null } = {}) {
  const input = h('input', { type: 'checkbox', role: 'switch', checked: on, disabled, 'aria-label': name, 'data-key': key });
  input.addEventListener('change', async () => { const was = !input.checked; if (await change(input.checked) === false) input.checked = was; });
  return h('span', { class: 'switch' }, input, h('i', {}));
}

export function pick(options, value, change, { label: name = '', key = null } = {}) {
  return h('select', { class: 'select hub-pick', 'aria-label': name, 'data-key': key, onchange: (e) => change(options[e.target.selectedIndex][0]) },
    options.map(([v, text]) => h('option', { value: String(v), selected: v === value }, text)));
}

export function seg(options, value, change, { label: name = '' } = {}) {
  const box = h('div', { class: 'seg', role: 'group', 'aria-label': name });
  box.append(...options.map(([v, text]) => h('button', { type: 'button', 'aria-pressed': String(v === value), onclick: (e) => {
    for (const b of box.children) b.setAttribute('aria-pressed', String(b === e.currentTarget));
    change(v);
  } }, text)));
  return box;
}
