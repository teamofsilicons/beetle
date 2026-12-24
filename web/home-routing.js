// Only loaded by the web shell. A draft survives account refreshes and switching categories.
import { api, h, icon, spinner, toast, confirmBox } from './ui.js';
import { modelControls, optionSummary } from './model-options.js';

const glyphs = { fast: 'lightning', code: 'code', general: 'chats-circle', design: 'paint-brush', writing: 'pen-nib', research: 'books', economy: 'coins', 'open-weight': 'cube' };
const path = (id) => '/api/home/routing/' + encodeURIComponent(id);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const button = (label, run, cls = 'btn sm', ...kids) => h('button', { class: cls, type: 'button', onclick: run }, ...kids, label);
const friendly = (s) => s.split('/').map((part, i) => {
  if (i === 0 && ['gpt', 'glm'].includes(part)) return part.toUpperCase();
  return i < 2 ? part[0]?.toUpperCase() + part.slice(1) : part;
}).join(' · ');

export function routingEditor(providerIcon) {
  const node = h('section', { class: 'routing', 'aria-label': 'Model routing' });
  const drafts = new Map();
  let selected = 'design';
  let models = [];
  let categories = [];
  let saving = false;
  let reading = 0;

  async function refresh() {
    if (saving) return;
    const seq = ++reading;
    if (!categories.length) node.replaceChildren(spinner('Reading Omni’s routing…'));
    try {
      const data = await api('/api/home/routing');
      if (seq !== reading) return;
      ({ categories, models } = data);
      if (!categories.some((c) => c.id === selected)) selected = categories[0]?.id;
      draw();
    } catch (e) {
      if (categories.length) { toast(e.message, 'bad'); return; }
      node.replaceChildren(h('div', { class: 'note bad' }, e.message), button('Try again', refresh));
    }
  }

  function draw() {
    const cat = categories.find((c) => c.id === selected);
    if (!cat) { node.replaceChildren(h('p', { class: 'note' }, 'Omni has no routing categories available.')); return; }
    const draft = drafts.get(cat.id);
    const rows = draft?.models || cat.models;
    const options = draft?.options || cat.options || {};
    const conflict = draft && draft.revision !== cat.revision;
    const auto = cat.family && !cat.models.length && !rows.length;
    const payload = () => ({ revision: draft?.revision ?? cat.revision, models: rows, options, automatic: auto });
    const byAddress = new Map(models.map((m) => [m.address, m]));
    const pins = rows.map((s) => byAddress.get(s));
    const item = (c) => h('button', { class: 'route-kind', type: 'button', 'aria-pressed': String(c === cat), disabled: saving, onclick: () => {
      selected = c.id;
      draw();
      node.querySelector('.route-kind[aria-pressed="true"]')?.focus({ preventScroll: true });
    } }, icon(glyphs[c.id] || 'stack'), c.label,
    drafts.has(c.id) ? h('small', {}, 'Edited') : c.custom ? icon('sliders-horizontal') : null);
    const group = (family, title) => {
      const list = categories.filter((c) => c.family === family);
      return list.length ? [h('h3', {}, title), list.map(item)] : null;
    };
    const nav = h('nav', { class: 'route-nav', 'aria-label': 'Categories' }, group(false, 'Work'), group(true, 'Model families'));
    const edit = (list, focus, prefs = options) => {
      if (same(list, cat.models) && prefs.effort === cat.options?.effort && prefs.fastMode === cat.options?.fastMode) drafts.delete(cat.id);
      else drafts.set(cat.id, { revision: draft?.revision ?? cat.revision, models: list, options: prefs });
      draw();
      if (focus) node.querySelector(focus)?.focus({ preventScroll: true });
    };
    const move = (i, offset) => {
      const list = [...rows];
      const j = i + offset;
      [list[i], list[j]] = [list[j], list[i]];
      edit(list, '[data-step="' + j + '"]');
    };
    const control = (symbol, name, run, disabled) => h('button', {
      class: 'btn sm icon ghost', type: 'button', disabled: saving || disabled, 'aria-label': name, title: name, onclick: run,
    }, icon(symbol));
    const target = (address, i) => {
      const m = byAddress.get(address);
      const rule = !m && address.match(/^([^/]+\/[^/]+\/[^/]+)\/(default|none|low|medium|high|xhigh|max)(?:\/(fast|off))?$/);
      const name = m ? m.label + ' on ' + m.name : friendly(rule?.[1] || address);
      const detail = optionSummary({ effort: options.effort || rule?.[2], fast: options.fastMode ?? (rule?.[3] === 'fast') }, m);
      return h('li', { class: 'route-target', 'data-step': String(i), tabindex: '-1' },
        h('span', { class: 'route-number' }, String(i + 1)),
        m ? providerIcon(m.provider) : icon('arrows-split'),
        h('div', { class: 'grow', title: address }, h('b', {}, m?.label || name),
          h('small', {}, [m ? m.name + ' · ' + m.providerName : rule?.[1] || address, detail].filter(Boolean).join(' · '))),
        h('div', { class: 'route-actions' },
          control('arrow-up', 'Move ' + name + ' up', () => move(i, -1), i === 0),
          control('arrow-down', 'Move ' + name + ' down', () => move(i, 1), i === rows.length - 1),
          control('x', 'Remove ' + name, () => edit(rows.filter((_, j) => j !== i), '.route-add select'), false)));
    };

    const groups = new Map();
    for (const m of models) {
      if (!groups.has(m.account)) groups.set(m.account, h('optgroup', { label: m.providerName + ' · ' + m.name }));
      groups.get(m.account).append(h('option', { value: m.address, disabled: rows.includes(m.address) }, m.label + ' · ' + m.name));
    }
    const pick = h('select', { class: 'select', 'aria-label': 'Account and model', disabled: saving || !models.length },
      h('option', { value: '' }, models.length ? 'Choose an account and model…' : 'No connected models'), [...groups.values()]);
    const add = button('Add', () => { if (pick.value) edit([...rows, pick.value], '.route-add select'); }, 'btn', icon('plus'));
    add.disabled = true;
    pick.addEventListener('change', () => { add.disabled = !pick.value; });

    const result = h('div', { class: 'route-result', role: 'status' });
    const preview = button('Preview order', async () => {
      preview.disabled = true;
      result.replaceChildren(spinner('Checking available models…'));
      try {
        const { order } = await api(path(cat.id) + '/preview', { method: 'POST', body: payload() });
        result.replaceChildren(order.length ? [
          h('h4', {}, 'Resolved order now'),
          order.map(({ address, healthy, effort, fast }, i) => {
            const m = byAddress.get(address);
            return h('div', { class: 'route-resolved' }, h('span', {}, (i + 1) + '.'),
              h('span', { class: 'grow' }, [m?.label || address, m?.name, optionSummary({ effort, fast }, m)].filter(Boolean).join(' · ')),
              h('small', { class: healthy ? 'good' : 'bad' }, healthy ? 'Ready' : 'Unavailable'));
          }),
        ] : h('p', { class: 'note warn' }, 'No available model matches this order.'));
      } catch (e) { result.replaceChildren(h('p', { class: 'note bad' }, e.message)); }
      finally { preview.disabled = false; }
    }, 'btn sm', icon('list-numbers'));
    preview.disabled = saving || !!conflict || (!auto && !rows.length);
    const commit = async (reset) => {
      if (saving) return;
      if (reset && !await confirmBox({ title: 'Restore ' + cat.label + '?', text: 'This resets the order, thinking level and fast mode to Omni’s defaults.', action: 'Restore default' })) return;
      saving = true;
      reading++;
      draw();
      try {
        const saved = await api(path(cat.id), { method: 'PUT', body: { ...payload(), reset } });
        categories = categories.map((c) => c.id === cat.id ? saved : c);
        drafts.delete(cat.id);
        toast(cat.label + (reset ? ' restored.' : ' routing saved.'));
      } catch (e) {
        toast(e.message, 'bad');
        if (e.code === 'routing_changed') { saving = false; await refresh(); }
      } finally { saving = false; draw(); }
    };
    const save = button(saving ? 'Saving…' : 'Save changes', () => commit(false), 'btn primary', saving ? h('span', { class: 'spin' }) : null);
    save.disabled = saving || !draft || !!conflict || (!auto && !rows.length);
    const form = h('div', { class: 'route-form' },
      h('div', { class: 'row wrap' }, h('h2', {}, cat.label), h('span', { class: 'badge' }, draft ? 'Unsaved' : cat.custom ? 'Custom' : 'Omni default')),
      h('p', {}, cat.about),
      h('p', { class: 'route-hint' }, 'Omni tries these choices in order and skips unavailable accounts. Changes apply to new chats.'),
      modelControls({ name: cat.label, options, pins, model: pins.length === 1 ? pins[0] : undefined,
        onChange: (prefs, key) => edit(rows, '[data-option="' + key + '"]', prefs) }),
      h('p', { class: 'route-hint' }, 'Default keeps each model’s settings. Overrides apply across the order where supported. Fast mode can use more of your plan.'),
      conflict ? h('div', { class: 'note warn' }, 'This category changed elsewhere. Discard your draft to see the saved order.') : null,
      h('div', { class: 'row between' }, h('h3', {}, 'Fallback order'),
        rows.length && models.length && !saving ? button('Clear list', () => edit([], '.route-add select'), 'btn sm ghost') : null),
      rows.length ? h('ol', { class: 'route-list' }, rows.map(target)) :
        h('div', { class: 'route-auto' }, icon('arrows-split'), auto ? 'Omni picks across eligible accounts. Add a model to set a specific order.' : 'Add the first model to try.'),
      h('div', { class: 'route-add' }, pick, add),
      models.length ? null : h('p', { class: 'note warn' }, 'Connect an account to choose a specific model.'),
      h('div', { class: 'row wrap' }, preview, cat.custom && cat.resettable && !saving && !conflict ? button('Restore default', () => commit(true), 'btn sm ghost') : null),
      result,
      h('div', { class: 'route-save' }, draft && !saving ? button('Discard', () => edit(cat.models, null, cat.options || {}), 'btn ghost') : null, save));
    form.inert = saving;
    node.replaceChildren(nav, form);
  }
  refresh();
  return { node, refresh };
}
