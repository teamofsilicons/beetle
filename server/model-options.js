// A missing key inherits the next layer. In particular, false overrides a category's Fast mode.
import { bad } from './util.js';

// Only an explicit target can guarantee a provider-specific level. The portable
// selector grammar maps "ultra" to "max" and doesn't understand "persistent".
export const nativeLevels = ['minimal', 'ultra', 'persistent'];
const levels = ['none', 'low', 'medium', 'high', 'xhigh', 'max', ...nativeLevels];

export function modelOptions(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)
      || Object.keys(input).some((k) => k !== 'effort' && k !== 'fastMode')) throw bad('Invalid model options.');
  const out = {};
  if (input.effort != null) {
    if (!levels.includes(input.effort)) throw bad('Choose a supported thinking level.');
    out.effort = input.effort;
  }
  if (input.fastMode != null) {
    if (typeof input.fastMode !== 'boolean') throw bad('Choose On, Off or the default for fast mode.');
    out.fastMode = input.fastMode;
  }
  return out;
}

export function mindOptions(spec) {
  return Object.fromEntries((spec.isis || []).filter((i) => i.modelOptions && Object.keys(i.modelOptions).length)
    .map((i) => [i.name, modelOptions(i.modelOptions)]));
}

export const deployedOptions = (spec) => spec.pending ? spec.deployedOptions || {} : mindOptions(spec);

// Omni gives literal effort and speed in a canonical rule priority over session options.
// Leave the other field alone. Account/model is opaque, even when the model ID has slashes.
export function tunedSelectors(selectors, options, accounts) {
  if (!options || !Object.keys(options).length) return selectors;
  return selectors.map((s) => {
    const parts = s.split('/');
    if (parts.length < 2 || parts.length > 5 || parts[0].startsWith('account:') || accounts.has(parts[0])) return s;
    parts[2] ||= 'latest';
    parts[3] = nativeLevels.includes(options.effort) ? 'default' : options.effort ?? (parts[3] || 'default');
    if (options.fastMode != null) parts[4] = options.fastMode ? 'fast' : 'off';
    return parts.join('/');
  });
}
