import { h } from './ui.js';

const levels = { none: 'None', minimal: 'Minimal', low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Extra high', max: 'Max', ultra: 'Ultra', persistent: 'Persistent' };
const native = ['minimal', 'ultra', 'persistent'];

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
