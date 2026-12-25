import { h } from './ui.js';

const levels = { none: 'None', minimal: 'Minimal', low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Extra high', max: 'Max', ultra: 'Ultra', persistent: 'Persistent' };
const native = ['minimal', 'ultra', 'persistent'];

// The kinds of work a Home picks models for, as people say them.
export const KINDS = {
  fast: 'Fast', code: 'Good at code', research: 'Careful and thorough', design: 'Good at design', economy: 'Cheapest that does the job', 'open-weight': 'Open models only',
  general: 'General', writing: 'Writing', gpt: 'GPT', gemini: 'Gemini', claude: 'Claude',
};
// Where a kind of work or a mind's next chat runs: the first place omni would use that has not
// run out, else the first.
export const firstUp = (order = []) => order.find((x) => x.healthy) || order[0];

// What a mind thinks with: a kind of work, which the Home decides, or one model of one account.
// `got` is GET /api/home/models, `names` each account's name on the Home page, `base` the mind's default.
export function modelSelect({ name, value, base, got, names = new Map() }) {
  const groups = new Map();
  for (const m of got.models) {
    const key = m.account || m.provider;
    if (!groups.has(key)) groups.set(key, { title: names.get(m.account) || m.accountLabel || m.provider, items: [] });
    groups.get(key).items.push(m);
  }
  const known = new Set([...(got.categories || []).map((c) => c.id), ...got.models.map((m) => m.address)]);
  const kind = (c) => [`${KINDS[c.id] || c.label || c.id}${c.id === base ? ' (default)' : ''}`, firstUp(c.order)?.label].filter(Boolean).join(' · ');
  return h('select', { class: 'select', 'aria-label': `Model for ${name}` },
    h('optgroup', { label: 'Let your Home pick' }, (got.categories || []).map((c) => h('option', { value: c.id, selected: value === c.id }, kind(c)))),
    [...groups.values()].map((g) => h('optgroup', { label: g.title }, g.items.map((m) => h('option', { value: m.address, selected: value === m.address }, m.label || m.name)))),
    value && !known.has(value) ? h('option', { value, selected: true }, `${value} (no longer in your Home)`) : null);
}

// Show the model's actual capabilities for pins. A category may move to another model
// or provider, so its preferences use Omni's common levels.
export function modelControls({ name, options = {}, model, pins, inherited, onChange }) {
  const level = options.effort;
  const fast = options.fastMode;
  const available = model?.efforts;
  const supported = Object.keys(levels).filter((key) => available ? available.includes(key)
    : !native.includes(key) || (pins?.length && pins.every((m) => m?.efforts?.includes(key))));
  const thinking = model?.supportsThinking !== false && supported.length > 0;
  const canFast = model?.supportsFastMode !== false;
  const field = (key, label, value, choices, enabled, current) => {
    const auto = inherited ? ['Home', current].filter(Boolean).join(' · ') : 'Default';
    const select = h('select', { class: 'select', 'data-option': key, 'aria-label': label + ' for ' + name,
      disabled: !enabled && value == null,
      onchange: (ev) => {
        const v = ev.target.value;
        const next = { ...options };
        if (!v) delete next[key];
        else next[key] = key === 'fastMode' ? v === 'true' : v;
        onChange(next, key, ev.target.getAttribute('aria-label'));
      } },
    h('option', { value: '' }, enabled ? auto : 'Unavailable'),
    choices.map(([k, title]) => h('option', { value: k, selected: k === String(value) }, title)),
    value != null && !choices.some(([k]) => k === String(value))
      ? h('option', { value: String(value), disabled: true, selected: true }, (levels[value] || (value ? 'On' : 'Off')) + ' (unavailable)') : null);
    return h('label', {}, h('span', {}, label), select);
  };
  return h('div', { class: 'model-options' },
    field('effort', 'Thinking level', level, thinking ? supported.map((k) => [k, levels[k]]) : [], thinking, levels[inherited?.effort]),
    field('fastMode', 'Fast mode', fast, canFast ? [['true', 'On'], ['false', 'Off']] : [], canFast,
      inherited?.fastMode == null ? '' : inherited.fastMode ? 'On' : 'Off'));
}

export function optionSummary({ effort, fast }, model) {
  const parts = [];
  if (effort && levels[effort] && model?.supportsThinking !== false) {
    const effective = model?.effectiveEfforts?.[effort] || effort;
    parts.push(effective === 'none' ? 'No thinking' : (levels[effective] || effective) + ' thinking');
  }
  if (fast) parts.push(model?.supportsFastMode === false ? 'Fast unavailable' : 'Fast mode');
  return parts.join(' · ');
}
