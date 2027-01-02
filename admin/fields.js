// What a decision needs to be told: which rule, for how long, the words somebody will read. The server says what it asks
// for (server/admin-decide.js) and looks at the answers again; here it is drawn.
import { el, swap } from './ui.js';

// An option is [value, text, group]. Those of one group stand together under its name.
function options(f, chosen) {
  const one = ([v, text]) => el('option', { value: v, ...(v === chosen ? { selected: true } : {}) }, text);
  const groups = [...new Set(f.options.map((o) => o[2]).filter(Boolean))];
  return [f.options.filter((o) => !o[2]).map(one), groups.map((label) => el('optgroup', { label }, f.options.filter((o) => o[2] === label).map(one)))];
}

// `list`: the fields. `reads`: what the person sees above our words, shown as they will see it; { by, of } when a field decides. `had`: what was filled in
// before, when somebody closed this by mistake. Answers { nodes, value(), whole(), first }.
export function form(list, { reads, had = {}, changed }) {
  const at = {};
  const own = new Set(Object.keys(had));   // typed by hand: what a rule begins no longer replaces it
  const value = () => Object.fromEntries(list.filter((f) => !at[f.name].box.hidden).map((f) => [f.name, f.kind === 'tick' ? at[f.name].input.checked : at[f.name].input.value.trim()]));
  const begin = (f) => (f.begun ? f.begun.of[at[f.begun.by].input.value] || '' : f.start || '');
  const preview = reads && el('div', { class: 'preview', 'aria-live': 'off' });

  for (const f of list) {
    const id = `ask-${f.name}`;
    const hint = f.hint && el('span', { class: 'field-hint', id: `${id}-hint` }, f.hint);
    const label = el('label', { class: 'field-label', for: id }, f.label, f.optional && el('span', { class: 'dim' }, ' (may stay empty)'));
    const on = { input: () => { if (f.begun) own.add(f.name); again(); } };
    const shared = { id, 'aria-describedby': f.hint ? `${id}-hint` : null, on };
    const input = f.kind === 'choice' ? el('select', { class: 'select', ...shared }, options(f, had[f.name] ?? f.start))
      : f.kind === 'tick' ? el('input', { type: 'checkbox', ...shared })
        // Spelling is looked up by the browser itself, and not by sending the words anywhere.
        : f.kind === 'long' ? el('textarea', { class: 'textarea', rows: f.begun ? 5 : 3, placeholder: f.begun ? 'It begins when you choose a rule' : null, maxlength: f.most || 2000, spellcheck: 'false', value: had[f.name] || '', ...shared })
          : el('input', { class: 'input', type: 'text', maxlength: f.most || 200, autocomplete: 'off', spellcheck: 'false', value: had[f.name] || '', ...shared });
    const box = f.kind === 'tick' ? el('label', { class: 'ask-check' }, input, el('span', {}, f.label)) : el('div', { class: 'field' }, label, input, hint);
    at[f.name] = { f, input, box };
  }

  function again(tell = true) {
    for (const { f, input, box } of Object.values(at)) {
      if (f.when) box.hidden = Object.entries(f.when).some(([k, v]) => at[k].input.value !== v);
      if (f.begun && !own.has(f.name)) input.value = begin(f);
    }
    if (preview) {
      const v = value();
      const rule = list.find((f) => f.name === 'rule')?.options.find(([k]) => k && k === v.rule)?.[1];
      const page = reads.of ? reads.of[v[reads.by] || ''] : reads;
      swap(preview, el('span', { class: 'preview-label' }, 'They see'), el('b', {}, page.title), page.text && el('p', {}, page.text), rule && el('p', { class: 'preview-rule' }, rule), v.words && el('p', {}, v.words));
    }
    if (tell) changed();
  }
  again(false);

  return {
    nodes: [...list.map((f) => at[f.name].box), preview],
    value,
    // What to put back when this is opened again: not the words a rule began, as they follow the rule.
    typed: () => Object.fromEntries(Object.entries(value()).filter(([name]) => !at[name].f.begun || own.has(name))),
    // Everything that has to be there is, and nothing is left open in the words that were begun.
    whole: () => Object.values(at).every(({ f, input, box }) => box.hidden || (f.kind === 'tick' ? input.checked : f.kind === 'choice' ? !f.needed || !!input.value : (f.optional || !!input.value.trim()) && !input.value.includes('…'))),
    first: Object.values(at)[0]?.input,
  };
}
