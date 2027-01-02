// What Settings (hub.js) is drawn with: a card of rows, each a name, a line that says what it does, and
// what it is changed with at the end.
import { api, confirmBox, h, icon, oops } from './ui.js';

export const label = (text, end = null) => h('h3', { class: 'hub-label' }, h('span', {}, text), end);
export const card = (...rows) => h('div', { class: 'hub-card' }, rows);
export const note = (text, tone = '') => h('p', { class: `hub-note ${tone}`.trim() }, text);

// `id` is the setting's own address: #/settings/<section>/<id> scrolls to it. `run` makes the whole row a button. `below`:
// what it is changed with is wide, and stands under the words on a narrow screen.
export function row({ id, lead = null, title, about, end = null, run = null, href = null, danger = false, current = null, key = null, below = false }) {
  const text = h('span', { class: 'hub-words' }, h('b', {}, title), about ? h('small', {}, about) : null);
  const kids = [typeof lead === 'string' ? icon(lead, 'hub-lead') : lead, text, end];
  const cls = `hub-row${danger ? ' danger' : ''}${below ? ' pick-below' : ''}`;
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

// Starts or pauses all of some silicons, after a word about it.
export async function every(ctx, action, list, done) {
  if (action === 'pause' && !await confirmBox({ title: `Pause all ${ctx.me.org ? `of ${ctx.me.org.name}’s` : 'your'} silicons?`, text: 'They stop answering until you start them again. Nothing is lost.', action: 'Pause all' })) return;
  const all = await Promise.allSettled(list.map((s) => api(`/api/silicons/${encodeURIComponent(s.handle)}/action`, { method: 'POST', body: { action } }).then((v) => ctx.patch(v))));
  const bad = all.find((r) => r.status === 'rejected');
  if (bad) oops(bad.reason);
  done();
}
