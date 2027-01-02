// Settings, General: what Beetle celebrates with them, and their birthday. The words come with GET /api/celebrations
// (server/celebrations-words.js), the same as in Beetle's apps. Only the day is written here, as their language writes a day
// and a month, and never with a year: Beetle doesn't know it, and doesn't ask.
import { api, h, oops, toast } from './ui.js';
import { onSwitch } from './whose.js';
import { pick, seg, toggle } from './hub-parts.js';

let state = null;                          // the last answer
let adding = false;                        // the day is being chosen
onSwitch(() => { state = null; adding = false; });

const dated = (fmt, month, day) => new Intl.DateTimeFormat(undefined, { ...fmt, timeZone: 'UTC' }).format(Date.UTC(2000, month - 1, day));
const inWords = (day) => { const [m, d] = day.split('-').map(Number); return dated({ day: 'numeric', month: 'long' }, m, d); };
const filled = (text) => text.replaceAll('{date}', state.birthday.day ? inWords(state.birthday.day) : '');
// "Change it in your [Silicon Account], and …": what is in the brackets is the link.
const linked = (text, url) => { const [, before, name, after] = /^(.*)\[(.+?)\](.*)$/.exec(text) || [, text]; return name ? [before, h('a', { href: url, target: '_blank', rel: 'noopener' }, name), after] : [text]; };

export async function load(t) {
  adding = false;
  try { state = await api('/api/celebrations'); if (t.still()) t.redraw(); } catch { /* the rows say what there is, and open the next time */ }
}
async function save(body, t) {
  try {
    state = await api('/api/celebrations', { method: 'PUT', body });
    adding = false;
    if (state.said) toast(filled(state.said));
    t.redraw();
    return true;
  } catch (e) { oops(e); t.redraw(); return false; }
}

// The rows, for the group "Look" (hub-sections.js). Until the answer is here they have their names, which the search finds.
export function rows(t) {
  const b = state?.birthday;
  return [
    { id: 'celebrations', title: state?.title || 'Celebrations', words: 'festivals holidays new year national days party decorations off',
      about: state?.choices.find((c) => c.id === state.show)?.text,
      end: () => (state ? seg(state.choices.map((c) => [c.id, c.title]), state.show, (show) => save({ show }, t), { label: state.title }) : null) },
    { id: 'birthday', title: b?.title || 'Celebrate my birthday', words: 'born birth day month cake festive',
      about: b && (b.day ? h('span', {}, filled(b.text), ' ', ...linked(b.change.text, b.change.url)) : b.add?.text),
      end: () => (b ? h('span', { class: 'hub-acts' },
        b.add && !adding ? h('button', { class: 'btn sm', type: 'button', 'data-key': 'birthday-add', onclick: () => { adding = true; t.redraw(); } }, b.add.button) : null,
        toggle(b.on, (on) => save({ birthday: on }, t), { label: b.title, key: 'birthday' })) : null) },
    adding && b?.add ? { node: chooser(b.add, t) } : null,
  ];
}
function chooser(words, t) {
  const days = h('select', { class: 'select hub-pick', 'aria-label': words.day });
  const fill = (month) => {
    const was = Number(days.value) || 1; const count = new Date(Date.UTC(2000, month, 0)).getUTCDate();
    days.replaceChildren(...Array.from({ length: count }, (_, i) => h('option', { value: String(i + 1), selected: i + 1 === Math.min(was, count) }, String(i + 1))));
  };
  const months = pick(Array.from({ length: 12 }, (_, i) => [i + 1, dated({ month: 'long' }, i + 1, 1)]), 1, fill, { label: words.month, key: 'birthday-month' });
  fill(1);
  const two = (n) => String(n).padStart(2, '0');
  return h('form', { class: 'hub-row born', onsubmit: (e) => { e.preventDefault(); save({ day: `${two(months.value)}-${two(days.value)}` }, t); } },
    h('label', {}, words.day, days), h('label', {}, words.month, months), h('button', { class: 'btn sm primary', type: 'submit' }, words.save));
}
