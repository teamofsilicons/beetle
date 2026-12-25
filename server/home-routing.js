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

// Stand-ins have the same account-specific choices as a real Home, and defaults that got newer.
const standIn = (revision, lists) => ({ revision, categories: Object.fromEntries(catalog.CATEGORIES.map(({ id, about }) => [id, {
  id, label: id[0].toUpperCase() + id.slice(1), description: about, maintained: true,
  models: lists[id] || ['claude/opus/latest', 'gpt/astra/latest', 'gemini/neon/latest'],
}])) });
const STAND_IN = [
  standIn('2026-12-14.1', { fast: ['gpt/sol/latest', 'claude/haiku/latest'] }),
  standIn('2026-12-23.2', { fast: ['gpt/astra/latest', 'gpt/sol/latest', 'claude/haiku/latest'], code: ['gpt/astra/latest', 'claude/opus/latest', 'gemini/neon/latest'] }),
];
export function fakeConfig(rec) {
  const base = STAND_IN.find((x) => x.revision === rec?.fakeDefaults) || STAND_IN[0];
  return {
    categories: { ...structuredClone(base.categories), ...rec?.fakeCategories }, upstreamSnapshot: structuredClone(base.categories),
    upstreamRevision: base.revision, families,
  };
}
const latest = async () => (config.fakeOmni ? STAND_IN[1] : omni.latestDefaults());

async function read(carbon) {
  if (config.fakeOmni) return fakeConfig(records.home(carbon));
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

// `newer`: omni's makers changed their lists since the ones this Home goes by, and how many of this
// Home's lists that would change. Null when there is nothing newer, or it could not be looked up yet.
export async function editor(carbon) {
  const soon = new Promise((r) => { setTimeout(r, 2500, null).unref(); });
  const [cfg, models, newest] = await Promise.all([read(carbon), targets(carbon), Promise.race([latest().catch(() => null), soon])]);
  return { ...view(cfg, records.home(carbon)?.categoryOptions, newest), models };
}
function view(cfg, options, newest) {
  const ids = new Set([...Object.keys(cfg.categories), ...Object.keys(cfg.families || {})]);
  const changes = isNewer(cfg, newest) ? plan(cfg, options, 'latest', newest).length : 0;
  return {
    categories: [...ids].filter(validId).map((id) => describe(cfg, id, options)),
    newer: changes ? { revision: newest.revision, changes } : null,
  };
}

// ---------- back to omni's lists, or on to its newest ----------

const isNewer = (cfg, newest) => !!newest && omni.newerRevision(newest.revision, cfg.upstreamRevision);
const sameList = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// What would change, list by list: how it is now and how it would be. `defaults` puts every list
// back to omni's own, the newest known, and clears thinking and fast mode; `latest` takes what omni
// changed and leaves the rest. `yours`: this Home changed that list itself.
export function plan(cfg, options, to, newest) {
  const from = isNewer(cfg, newest) ? newest.categories : cfg.upstreamSnapshot || {};
  const ids = [...new Set([...Object.keys(cfg.categories || {}), ...Object.keys(from), ...Object.keys(cfg.families || {})])].filter(validId);
  const out = [];
  for (const id of ids) {
    const now = at(cfg.categories, id);
    const base = at(from, id);
    const family = !!at(cfg.families, id);
    if (!base && !(to === 'defaults' && family)) continue;          // a list of someone's own has no default
    if (to === 'latest' && omni.defaultCategory(base, at(cfg.upstreamSnapshot, id))) continue;     // omni left this one as it was
    const opts = at(options, id) || {};
    const own = Object.keys(opts).length > 0 || (!!now && !omni.defaultCategory(now, at(cfg.upstreamSnapshot, id)));
    const after = { models: base?.models || [], options: to === 'defaults' ? {} : opts };
    const alike = base ? !!now && omni.defaultCategory({ ...now, maintained: true, label: base.label, description: base.description }, base) : !now;
    if (alike && sameList(after.options, opts)) continue;
    out.push({ id, label: now?.label || base?.label || at(families, id) || id, about: now?.description || base?.description || '', family, yours: own, added: !now && !!base, now: { models: now?.models || [], options: opts }, after });
  }
  return out;
}
const stampOf = (cfg, options, newest) => digest([cfg.categories, cfg.upstreamSnapshot, options || {}, isNewer(cfg, newest) ? newest.revision : '']);
const whichWay = (to) => { if (to !== 'defaults' && to !== 'latest') throw bad('Choose Omni\u2019s defaults or its latest.'); return to; };

export async function resetPreview(carbon, { to = 'defaults' } = {}) {
  whichWay(to);
  const [cfg, newest] = await Promise.all([read(carbon), latest().catch(() => null)]);
  const options = records.home(carbon)?.categoryOptions;
  const newer = isNewer(cfg, newest);
  return {
    to, newer, revision: newer ? newest.revision : cfg.upstreamRevision || null, current: cfg.upstreamRevision || null,
    stamp: stampOf(cfg, options, newest), changes: to === 'latest' && !newer ? [] : plan(cfg, options, to, newest),
  };
}

// Applies a preview: only the lists picked in it (`only`), and only while nothing changed since.
export async function reset(carbon, { to, only, stamp }) {
  whichWay(to);
  if (!Array.isArray(only) || !only.length || only.length > 128 || only.some((id) => typeof id !== 'string')) throw bad('Choose at least one list.');
  const newest = await latest().catch(() => null);
  const options = () => records.home(carbon)?.categoryOptions;
  let picked = [];
  let revision = null;
  const change = (cfg) => {
    if (stamp !== stampOf(cfg, options(), newest)) throw new HttpError(409, 'routing_changed', 'These lists changed in another window. Look at them again.');
    picked = plan(cfg, options(), to, newest).filter((x) => only.includes(x.id));
    if (picked.length !== new Set(only).size) throw bad('One of those lists has nothing to change.');
    const newer = isNewer(cfg, newest);
    const from = newer ? newest.categories : cfg.upstreamSnapshot || {};
    cfg.upstreamSnapshot ||= {};
    for (const { id } of picked) {
      if (at(from, id)) cfg.categories[id] = structuredClone(from[id]);
      else delete cfg.categories[id];                              // back to omni's family resolver
      delete cfg.upstreamConflicts?.[id];
    }
    if (!newer) return;
    // The newest lists are what every list is compared with from now on, kept ones too. omni marks a
    // sync the same way, which keeps an older omni's own lists from being put back over them.
    for (const [id, cat] of Object.entries(from)) cfg.upstreamSnapshot[id] = structuredClone(cat);
    cfg.upstreamRevision = revision = newest.revision;
    cfg.lastSyncedAt = new Date().toISOString();
  };
  const remember = () => records.changeHome(carbon, (rec) => {
    const categoryOptions = { ...rec.categoryOptions };
    for (const x of picked) if (!Object.keys(x.after.options).length) delete categoryOptions[x.id];
    return { ...rec, categoryOptions };
  });
  await write(carbon, change, remember, () => revision);
  return editor(carbon);
}

// One change to a Home's routing: omni's own file, then Beetle's record beside it, in one turn.
async function write(carbon, change, remember, revision = () => null) {
  const dir = home.omniHome(carbon);
  let cfg;
  if (config.fakeOmni) {
    cfg = fakeConfig(records.home(carbon));
    change(cfg);
    const fakeCategories = Object.fromEntries(Object.entries(cfg.categories).filter(([id, c]) => !sameList(c, cfg.upstreamSnapshot[id])));
    records.changeHome(carbon, { fakeCategories, ...(revision() ? { fakeDefaults: revision() } : {}) });
    remember();
  } else {
    await omni.ensureDaemon(dir);
    cfg = await omni.changeRouting(dir, change, remember);
  }
  catalog.clearCatalog(dir);
  return cfg;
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
  // A model dragged here from another list may be a rule there ("claude/opus/latest"), so what any of
  // this Home's lists or omni's own holds is known; nothing else a browser sends is.
  const known = [cfg.categories, cfg.upstreamSnapshot].flatMap((lists) => Object.values(lists || {}).flatMap((c) => c.models || []));
  const allowed = new Set([...known, ...available.map((m) => m.address)]);
  if (!Array.isArray(list) || list.length < 1 || list.length > 64 || new Set(list).size !== list.length
    || !list.every((x) => typeof x === 'string' && allowed.has(x))) throw bad('Choose up to 64 different models from this Home.');
  return current;
}

export const save = async (carbon, id, body) => (await saveAll(carbon, { [id]: body }))[0];

// Several lists at once, all or none: a model dragged from one to another changes both.
export async function saveAll(carbon, lists) {
  const ids = lists && typeof lists === 'object' && !Array.isArray(lists) ? Object.keys(lists) : [];
  if (!ids.length || ids.length > 64 || ids.some((id) => !lists[id] || typeof lists[id] !== 'object')) throw bad('Choose a list to change.');
  const available = await targets(carbon);
  const options = {};
  const change = (cfg) => {
    let changed = false;
    // Every list is looked at before any is written.
    const was = ids.map((id) => validate(cfg, id, lists[id], available, carbon));
    ids.forEach((id, i) => {
      const [current, body] = [was[i], lists[id]];
      options[id] = current.options;
      if (body.reset === true) {
        const base = at(cfg.upstreamSnapshot, id);
        if (base) cfg.categories[id] = structuredClone(base);
        else delete cfg.categories[id];    // Back to Omni's family resolver.
        changed = true;
      } else if (!sameList(current.models, body.models)) {
        cfg.categories[id] = { id, label: current.label, description: current.about, ...cfg.categories[id], maintained: false, models: body.models };
        // Back to exactly what omni has is following omni again, not a list of one's own.
        const base = at(cfg.upstreamSnapshot, id);
        if (base && omni.defaultCategory({ ...cfg.categories[id], maintained: true }, base)) cfg.categories[id] = structuredClone(base);
        changed = true;
      }
    });
    return changed;
  };
  // Omni cannot encode settings in account/model IDs. Keep the category's defaults in
  // the Home and apply them at session creation. Commit inside the same revision lock.
  const remember = () => records.changeHome(carbon, (rec) => {
    const categoryOptions = { ...rec.categoryOptions };
    for (const id of ids) {
      if (Object.keys(options[id]).length) categoryOptions[id] = options[id];
      else delete categoryOptions[id];
    }
    return { ...rec, categoryOptions };
  });
  const cfg = await write(carbon, change, remember);
  return ids.map((id) => describe(cfg, id, options));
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
