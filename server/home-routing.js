// Edit one category at a time. Omni owns the rest of routing.json, including any unrelated
// rules, tier overrides and upstream merge state. No arbitrary selectors come from the browser.
import crypto from 'node:crypto';
import { config } from './config.js';
import * as home from './home.js';
import * as catalog from './catalog.js';
import * as omni from './omni.js';
import * as records from './records.js';
import { modelOptions, nativeLevels, tunedSelectors } from './model-options.js';
import { bad, HttpError } from './util.js';

const families = { claude: 'Claude', gpt: 'GPT', gemini: 'Gemini' };
const validId = (id) => /^[a-z][\w.-]{0,63}$/.test(id) && !Object.hasOwn(Object.prototype, id);
const at = (obj, key) => obj && Object.hasOwn(obj, key) ? obj[key] : undefined;
const digest = (row) => crypto.createHash('sha256').update(JSON.stringify(row ?? null)).digest('hex');

// Stand-ins have the same account-specific choices as a real Home.
function fakeConfig(carbon) {
  const defaults = Object.fromEntries(catalog.CATEGORIES.map(({ id, about }) => [id, {
    id, label: id[0].toUpperCase() + id.slice(1), description: about, maintained: true,
    models: id === 'fast' ? ['gpt/sol/latest', 'claude/haiku/latest'] : ['claude/opus/latest', 'gpt/astra/latest', 'gemini/neon/latest'],
  }]));
  return { categories: { ...defaults, ...records.home(carbon)?.fakeCategories }, upstreamSnapshot: defaults, families };
}

async function read(carbon) {
  if (config.fakeOmni) return fakeConfig(carbon);
  const dir = home.omniHome(carbon);
  await omni.ensureDaemon(dir);
  return omni.routing(dir);
}

export async function targets(carbon) {
  const dir = home.omniHome(carbon);
  const board = await home.view(carbon);
  const accounts = new Map(board.connected.map((a) => [a.id, a]));
  const list = (await catalog.models(dir)).models;
  return list.filter((m) => accounts.has(m.account) && m.address.startsWith(m.account + '/')).map((m) => ({
    address: m.address, label: m.label, account: m.account, name: accounts.get(m.account).name,
    provider: m.provider, providerName: accounts.get(m.account).providerName, canonical: m.canonical,
    efforts: m.efforts, supportsFastMode: m.supportsFastMode, supportsThinking: m.supportsThinking, effectiveEfforts: m.effectiveEfforts,
  }));
}

function describe(cfg, id, defaults) {
  if (!validId(id)) throw bad('Unknown category.');
  const cat = at(cfg.categories, id);
  const family = !!at(cfg.families, id);
  if (!cat && !family) throw bad('Unknown category.');
  const base = at(cfg.upstreamSnapshot, id);
  const options = at(defaults, id) || {};
  return {
    id, label: cat?.label || at(families, id) || id, family,
    about: cat?.description || 'Choose which accounts and models to try for this family.',
    models: cat?.models || [], options, revision: digest([cat, options]),
    custom: !!Object.keys(options).length || (!!cat && !omni.defaultCategory(cat, base)),
    resettable: !!base || family,
  };
}

export async function editor(carbon) {
  const [cfg, models] = await Promise.all([read(carbon), targets(carbon)]);
  const ids = new Set([...Object.keys(cfg.categories), ...Object.keys(cfg.families || {})]);
  const defaults = records.home(carbon)?.categoryOptions;
  return { models, categories: [...ids].filter(validId).map((id) => describe(cfg, id, defaults)) };
}

function validate(cfg, id, body, available, carbon) {
  const current = describe(cfg, id, records.home(carbon)?.categoryOptions);
  if (body.revision !== current.revision) throw new HttpError(409, 'routing_changed', 'This category changed in another window. Reload it before saving.');
  if (body.reset === true) {
    if (!current.resettable) throw bad('This category has no default.');
    return { ...current, options: {} };
  }
  if (body.options !== undefined) current.options = modelOptions(body.options);
  const list = body.models;
  const level = current.options.effort;
  if (nativeLevels.includes(level) && (!Array.isArray(list) || !list.length || list.length > 64 ||
    list.some((address) => !available.some((m) => m.address === address && m.efforts?.includes(level))))) {
    throw bad('Every model in this order must support that thinking level. Choose a shared level or pin compatible models.');
  }
  if (body.automatic === true && current.family && !current.models.length && Array.isArray(list) && !list.length) return current;
  const allowed = new Set([...current.models, ...available.map((m) => m.address)]);
  if (!Array.isArray(list) || list.length < 1 || list.length > 64 || new Set(list).size !== list.length
    || !list.every((x) => typeof x === 'string' && allowed.has(x))) throw bad('Choose up to 64 different models from this Home.');
  return current;
}

export async function save(carbon, id, body) {
  const dir = home.omniHome(carbon);
  const available = await targets(carbon);
  let options;
  const change = (cfg) => {
    const current = validate(cfg, id, body, available, carbon);
    options = current.options;
    if (body.reset === true) {
      const base = at(cfg.upstreamSnapshot, id);
      if (base) cfg.categories[id] = structuredClone(base);
      else delete cfg.categories[id];    // Back to Omni's family resolver.
    } else if (JSON.stringify(current.models) === JSON.stringify(body.models)) {
      return false;
    } else {
      cfg.categories[id] = { id, label: current.label, description: current.about, ...cfg.categories[id], maintained: false, models: body.models };
    }
  };
  // Omni cannot encode settings in account/model IDs. Keep the category's defaults in
  // the Home and apply them at session creation. Commit inside the same revision lock.
  const remember = () => records.changeHome(carbon, (rec) => {
    const categoryOptions = { ...rec.categoryOptions };
    if (Object.keys(options).length) categoryOptions[id] = options;
    else delete categoryOptions[id];
    return { ...rec, categoryOptions };
  });
  let cfg;
  if (config.fakeOmni) {
    cfg = fakeConfig(carbon);
    change(cfg);
    records.changeHome(carbon, { fakeCategories: Object.fromEntries(Object.entries(cfg.categories).filter(([, c]) => !c.maintained)) });
    remember();
  } else {
    await omni.ensureDaemon(dir);
    cfg = await omni.changeRouting(dir, change, remember);
  }
  catalog.clearCatalog(dir);
  return describe(cfg, id, { [id]: options });
}

export async function preview(carbon, id, body) {
  const [cfg, available] = await Promise.all([read(carbon), targets(carbon)]);
  const { options } = validate(cfg, id, body, available, carbon);
  const selectors = body.reset === true ? (at(cfg.upstreamSnapshot, id)?.models || [id + '/*/latest'])
    : body.models.length ? body.models : [id + '/*/latest'];
  if (config.fakeOmni) {
    const matches = selectors.flatMap((s) => available.filter((m) => s === m.address || s.startsWith(m.canonical + '/') || s === m.canonical.split('/')[0] + '/*/latest'));
    return { order: [...new Map(matches.map((m) => [m.address, { address: m.address, healthy: true, effort: options.effort, fast: !!options.fastMode && !!m.supportsFastMode }])).values()] };
  }
  const dir = home.omniHome(carbon);
  const ids = Object.keys(options).length ? await omni.accountIds(dir) : null;
  const result = await omni.resolve(dir, tunedSelectors(selectors, options, ids), options);
  return { order: (result?.candidates || []).slice(0, 64).map((c) => ({ address: c.spec, healthy: c.healthy !== false, effort: c.effort, fast: !!c.fastMode })) };
}
