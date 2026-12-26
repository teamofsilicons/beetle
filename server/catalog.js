// What a new silicon can be made from: base silicons, genes, apps and models.
// Each list joins what ships with Beetle to what the Silicon registries publish, and keeps
// working (with only the built-ins) when a registry can't be reached.
import fs from 'node:fs';
import path from 'node:path';
import { config, CORE_APPS, DEFAULT_BASE, SUGGESTED_APPS } from './config.js';
import { api, readText } from './util.js';
import { isisOf } from './compose.js';
import * as defaultDna from './defaults.js';
import * as omni from './omni.js';
import { PROVIDERS } from './omni.js';
import * as records from './records.js';
import * as sandbox from './sandbox.js';
import { deployedOptions, tunedSelectors } from './model-options.js';

// Each answer is kept for ttlMs. Whoever asks while it is being worked out waits for that one
// instead of starting another. An answer of undefined, or a failure, is not kept.
const cache = new Map();
function cached(key, ttlMs, fn) {
  const hit = cache.get(key);
  if (hit?.pending) return hit.pending;
  if (hit && hit.until > Date.now()) return Promise.resolve(hit.value);
  const entry = {};
  const mine = () => cache.get(key) === entry;              // not forgotten (forgetModels) since it began
  cache.set(key, entry);
  entry.pending = Promise.resolve().then(fn).then((value) => {
    if (mine()) { if (value === undefined) cache.delete(key); else cache.set(key, { value, until: Date.now() + ttlMs }); }
    return value;
  }, (err) => {
    if (mine()) cache.delete(key);
    throw err;
  });
  return entry.pending;
}

const match = (q, ...fields) => !q || fields.some((f) => String(f || '').toLowerCase().includes(q.toLowerCase()));

function frontMatter(text) {
  const m = /^---\n([\s\S]*?)\n---\n?/.exec(text);
  if (!m) return { meta: {}, body: text };
  const meta = {};
  for (const line of m[1].split('\n')) {
    const kv = /^(\w+):\s*(.*)$/.exec(line);
    if (kv) meta[kv[1]] = kv[2].trim();
  }
  return { meta, body: text.slice(m[0].length) };
}

// ---------- genes ----------

// Beetle's own genes, and which ones a new silicon starts with here: this Beetle's owners may turn one
// on or off (defaults.js).
export function builtinGenes() {
  const on = defaultDna.genes();
  return shippedGenes().map((g) => (Object.hasOwn(on, g.id) ? { ...g, default: on[g.id] } : g));
}
function shippedGenes() {
  if (!fs.existsSync(config.genesDir)) return [];
  return fs.readdirSync(config.genesDir).filter((f) => f.endsWith('.md')).sort().map((f) => {
    const { meta, body } = frontMatter(readText(path.join(config.genesDir, f)));
    const name = f.replace(/\.md$/, '');
    return { id: `beetle:${name}`, name, source: 'builtin', title: meta.title || name, description: meta.description || '', default: meta.default === 'true', content: body.trim() + '\n' };
  });
}

async function registryBlocks(kind, q) {
  return cached(`blocks:${kind}:${q || ''}`, 60000, async () => {
    const r = await api(`${config.starterApiUrl}/api/v1/blocks?kind=${kind}${q ? `&q=${encodeURIComponent(q)}` : ''}`);
    if (!r.ok) return undefined;
    const items = Array.isArray(r.data) ? r.data : r.data.items || [];
    return items;
  });
}

export async function genes(q) {
  const own = builtinGenes().filter((g) => match(q, g.name, g.title, g.description)).map(({ content, ...g }) => g);
  const remote = await registryBlocks('gene', q);
  const fromRegistry = (remote || [])
    .filter((b) => /^(g[.:]|gene:)/.test(b.id || ''))
    .map((b) => {
      const name = String(b.id).replace(/^(g[.:]|gene:)/, '');
      return { id: `g:${name}`, name, source: 'registry', title: b.name || name, description: b.description || '', owner: b.owner, downloads: b.downloads, stars: b.stars, version: b.version };
    });
  return { items: [...own, ...fromRegistry], registry_ok: remote !== undefined };
}

export async function geneContent(gid) {
  if (gid.startsWith('beetle:')) {
    const g = builtinGenes().find((x) => x.id === gid);
    return g ? g.content : null;
  }
  const name = gid.replace(/^g:/, '');
  for (const rid of [`g.${name}`, `gene:${name}`]) {
    const r = await api(`${config.starterApiUrl}/api/v1/blocks/${encodeURIComponent(rid)}/content`, { headers: { Accept: 'text/markdown, text/plain, */*' } });
    if (r.ok) return typeof r.data === 'string' ? r.data : r.data.content || r.data.text || JSON.stringify(r.data);
  }
  return null;
}

// ---------- base silicons ----------

export function builtinBases() {
  if (!fs.existsSync(config.basesDir)) return [];
  return fs.readdirSync(config.basesDir).filter((d) => fs.existsSync(path.join(config.basesDir, d, 'base.json'))).sort().map((d) => {
    const meta = JSON.parse(readText(path.join(config.basesDir, d, 'base.json'), '{}'));
    return { id: `beetle:${d}`, name: d, source: 'builtin', ...meta };
  }).sort((a, b) => (a.order || 99) - (b.order || 99));
}

export async function bases(q) {
  const own = builtinBases().filter((b) => match(q, b.name, b.title, b.description));
  const remote = await cached(`starters:${q || ''}`, 60000, async () => {
    const r = await api(`${config.starterApiUrl}/api/v1/${q ? `search?q=${encodeURIComponent(q)}` : 'starters'}`);
    if (!r.ok) return undefined;
    return Array.isArray(r.data) ? r.data : r.data.items || [];
  });
  const fromRegistry = (remote || []).filter((s) => String(s.id || '').startsWith('s.')).map((s) => ({
    id: `s:${s.id.slice(2)}`, name: s.id.slice(2), source: 'registry', title: s.name?.replace(/^s\./, '') || s.id.slice(2),
    description: s.description || '', owner: s.owner, downloads: s.downloads, stars: s.stars, version: s.version, updated_at: s.updated_at,
  }));
  return { items: [...own, ...fromRegistry], registry_ok: remote !== undefined };
}

function shippedFiles(dir) {
  const out = {};
  const walk = (d, rel = '') => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (e.isDirectory()) walk(path.join(d, e.name), `${rel}${e.name}/`);
      else if (e.name !== 'base.json') out[rel + e.name] = readText(path.join(d, e.name));
    }
  };
  walk(dir);
  return out;
}
// What a new silicon would start with had this Beetle's owners changed nothing (defaults.js).
export const shipped = () => ({ files: shippedFiles(path.join(config.basesDir, DEFAULT_BASE.slice(7))), genes: Object.fromEntries(shippedGenes().map((g) => [g.id, g.default])) });

// A base's files: { path: content }. Built-ins come from disk, registry starters from the registry.
// The one every new silicon starts from has the owners' changes in it.
export async function baseFiles(bid) {
  if (bid.startsWith('beetle:')) {
    const dir = path.join(config.basesDir, bid.slice(7));
    if (!fs.existsSync(path.join(dir, 'base.json'))) return null;
    return { files: bid === DEFAULT_BASE ? defaultDna.files(shipped()) : shippedFiles(dir), meta: JSON.parse(readText(path.join(dir, 'base.json'), '{}')) };
  }
  const name = bid.replace(/^s:/, '');
  const r = await api(`${config.starterApiUrl}/api/v1/starters/s.${encodeURIComponent(name)}/files`, { timeout: 30000 });
  if (!r.ok) return null;
  const out = {};
  for (const f of r.data.files || []) if (f.kind === 'file' && typeof f.content === 'string') out[f.path] = f.content;
  return { files: out, meta: { title: name, registry: true, commit: r.data.commit } };
}

// ---------- apps ----------

export async function apps(q) {
  const list = await cached('apps', 120000, async () => {
    const rows = [];
    for (let offset = 0; offset < 1000; offset += 100) {       // the store answers 100 at a time
      const r = await api(`${config.appsApiUrl}/v1/apps?limit=100&offset=${offset}`);
      if (!r.ok) { if (!rows.length) return undefined; break; }
      rows.push(...(r.data.items || []));
      if (r.data.next_offset == null || !(r.data.items || []).length) break;
    }
    return rows.map((a) => ({
      id: a.app_id || a.id, name: a.name || a.app_id, tagline: a.tagline || '',
      version: a.latest_production?.version || a.latest_development?.version || '', icon: a.logo || null,
      targets: a.targets || [], installs: a.installs || 0,
    }));
  });
  const known = list || [];
  const byId = new Map(known.map((a) => [a.id, a]));
  for (const core of CORE_APPS) {                           // the core apps are listed even with the store unreachable
    const have = byId.get(core.id);
    byId.set(core.id, { id: core.id, name: have?.name || core.id, tagline: have?.tagline || core.why, version: have?.version || '', icon: have?.icon || null, core: true, why: core.why });
  }
  if (!byId.get('beetle-interface').version) Object.assign(byId.get('beetle-interface'), { name: 'Beetle Interface', tagline: 'Lets a silicon shape its own tab in Beetle', local: true });
  const items = [...byId.values()].map((a) => ({ ...a, suggested: SUGGESTED_APPS.includes(a.id) }))
    .filter((a) => match(q, a.id, a.name, a.tagline))
    .sort((a, b) => (b.core ? 2 : b.suggested ? 1 : 0) - (a.core ? 2 : a.suggested ? 1 : 0) || a.id.localeCompare(b.id));
  return { items, store_ok: list !== undefined };
}

// ---------- models (omni) ----------

export { PROVIDERS };
export const CATEGORIES = [
  { id: 'fast', about: 'Quick answers and chat' },
  { id: 'code', about: 'Writing and changing code' },
  { id: 'research', about: 'Long, careful investigation' },
  { id: 'design', about: 'Visual and product work' },
  { id: 'general', about: 'Everyday work' },
  { id: 'writing', about: 'Drafting and editing' },
  { id: 'economy', about: 'Cheapest that still does the job' },
  { id: 'open-weight', about: 'Open-weight models only' },
];
// What Beetle offers when omni's catalog can't be read. Addresses are omni's own
// family/name form, so they keep working as versions move on.
const FALLBACK_MODELS = [
  { provider: 'claude', name: 'fable', address: 'claude/fable', label: 'Claude Fable' },
  { provider: 'claude', name: 'opus', address: 'claude/opus', label: 'Claude Opus' },
  { provider: 'claude', name: 'sonnet', address: 'claude/sonnet', label: 'Claude Sonnet' },
  { provider: 'claude', name: 'haiku', address: 'claude/haiku', label: 'Claude Haiku' },
  { provider: 'codex', name: 'astra', address: 'gpt/astra', label: 'GPT Astra' },
  { provider: 'codex', name: 'sol', address: 'gpt/sol', label: 'GPT Sol' },
  { provider: 'agy', name: 'neon', address: 'gemini/neon', label: 'Gemini Neon' },
];

// The models one omni can run. Each silicon has its own omni, so each has its own list; with no
// omni named it is the host's own.
// Models saved under a canonical id (claude/opus/5.5) are put back on the address that runs
// (claude/opus). Gives the new list, or null when nothing needed changing.
export function settleModels(saved, list) {
  const known = new Set(list.map((m) => m.address));
  let changed = false;
  const out = saved.map((m) => {
    const hit = known.has(m.address) ? null : list.find((x) => x.canonical && x.canonical === m.address);
    if (!hit) return m;
    changed = true;
    return { ...m, address: hit.address, provider: hit.provider };
  });
  return changed ? out : null;
}
// An account was added, signed in or removed: what the Home can run is read again, and its
// routing is put right for the accounts it has now (omni.settleRouting).
export function clearCatalog(omniHome) {
  cache.delete(`models:${omniHome || ''}`);
  cache.delete(`routes:${omniHome}`);
}
export function forgetModels(omniHome) {
  clearCatalog(omniHome);
  if (omniHome && !config.fakeOmni) omni.settleRouting(omniHome, { force: true });
}
export async function models(omniHome) {
  return cached(`models:${omniHome || ''}`, omniHome ? 60000 : 300000, async () => {
    // A Home lists what its connected accounts can run, and nothing else.
    // With stand-in models there is no omni to ask, so the usual ones are listed.
    const fromOmni = config.fakeOmni ? standInModels(omniHome) : await omni.models(omniHome).catch(() => null);
    const catalog = !!fromOmni?.length;
    const list = catalog ? fromOmni : omniHome ? [] : FALLBACK_MODELS;
    return { providers: PROVIDERS, categories: CATEGORIES, models: list, catalog };
  });
}

function standInModels(dir) {
  const accounts = dir && records.homeAt(dir)?.fake?.filter((a) => a.connected);
  if (!accounts?.length) return FALLBACK_MODELS;
  return accounts.flatMap((a) => FALLBACK_MODELS.filter((m) => m.provider === PROVIDERS.find((p) => p.plugin === a.plugin)?.id)
    .map((m) => ({ ...m, plugin: a.plugin, account: a.id, accountLabel: a.id, canonical: m.address, address: a.id + '/' + m.name,
      efforts: m.provider === 'codex' ? ['low', 'medium', 'high', 'xhigh', 'max', 'ultra', ...(m.name === 'astra' ? ['persistent'] : [])] : ['low', 'medium', 'high'],
      supportsFastMode: m.provider === 'codex' || m.name === 'opus' })));
}

// Include categories the installed Omni or the Home added, even when Beetle has no local label.
async function kindsOf(dir) {
  const categories = config.fakeOmni ? records.homeAt(dir)?.fakeCategories : (await omni.routing(dir).catch(() => null))?.categories;
  const configured = Object.keys(records.homeAt(dir)?.categoryOptions || {});
  const extra = Object.entries({ ...Object.fromEntries(configured.map((id) => [id, {}])), ...categories })
    .filter(([id]) => /^[a-z][\w.-]{0,63}$/.test(id) && !CATEGORIES.some((c) => c.id === id));
  return CATEGORIES.concat(extra.map(([id, c]) => ({ id, label: c.label || id, about: c.description || '' })));
}

// ---------- what the models run on now (omni) ----------
// Read from a Home's running omni, which is never started just to show this. With stand-in
// models there is nothing to read.

// Match the runner's per-session options, sharing the lookup across tuned minds.
function resolver(dir) {
  const defaults = records.homeAt(dir)?.categoryOptions;
  let context;
  return async (route, overrides) => {
    const options = { ...at(defaults, route[0]), ...overrides };
    if (!Object.keys(options).length) return omni.resolve(dir, route);
    context ||= Promise.all([omni.routing(dir), omni.accountIds(dir)]);
    const [cfg, ids] = await context;
    const list = route.flatMap((s) => at(cfg.categories, s)?.models || [s]);
    return omni.resolve(dir, tunedSelectors(list, options, ids), options);
  };
}

// What each kind of work runs on in one Home right now, best first: omni's own order, which it
// also falls back along. Kept for half a minute.
export async function routes(omniHome, categories) {
  if (config.fakeOmni || !omniHome) return {};
  const got = await cached(`routes:${omniHome}`, 30000, async () => {
    await omni.settleRouting(omniHome);                  // never shown (or kept) before it is put right
    const out = {};
    const resolve = resolver(omniHome);
    await Promise.all((categories || await kindsOf(omniHome)).map(async (c) => {
      const r = await resolve([c.id]).catch(() => null);
      if (r) out[c.id] = Array.isArray(r.candidates) ? r.candidates : [];
    }));
    return Object.keys(out).length ? out : undefined;    // an omni that isn't running is asked again next time
  });
  return got || {};
}

// A key of a plain object read from a file or omni, never one every object has (constructor).
const at = (o, k) => (o && Object.hasOwn(o, k) ? o[k] : undefined);
// The names the carbon gave their accounts (Beetle's record of the Home).
const accountNames = (omniHome) => (omniHome && records.homeAt(omniHome)?.labels) || {};
const WORDS = { gpt: 'GPT', glm: 'GLM' };
const titled = (w) => WORDS[w] || String(w).replace(/(^|-)(\w)/g, (_, a, b) => a + b.toUpperCase());
// A model's short name: what the Home's list calls it, else its family, name and version. A
// conversation started while an account was called "claude" has a target like
// claude/opus/latest/medium/fast; its next turn moves to that model, so it is named after it.
function labelOf(address, canonical, list) {
  const [account, ...rest] = address.split('/');
  const m = list.find((x) => x.address === address) || (rest.length > 1 ? list.find((x) => x.address === `${account}/${rest[0]}`) : null);
  if (m?.label && m.label !== m.address) return m.label.replace(/\s*\(latest\)\s*$/i, '');
  if (canonical?.family && canonical?.name) return [titled(canonical.family), titled(canonical.name), canonical.version].filter(Boolean).join(' ');
  return rest.join('/') || address;
}
// One place a kind of work can run: a model on an account, as the settings page shows it.
const placeOf = (c, list, names) => ({
  address: c.spec, label: labelOf(c.spec, c.canonical, list), account: c.accountId, accountName: at(names, c.accountId) || c.accountLabel || c.accountId,
  effort: c.effort || null, fast: !!c.fastMode, healthy: c.healthy !== false, known: list.some((x) => x.address === c.spec),
});

// The Home's models and its kinds of work, each with the order omni would run it in now. A daemon
// slow to answer never holds the pickers up: the kinds then come without their order.
export async function homeModels(omniHome) {
  if (!config.fakeOmni) await omni.ensureDaemon(omniHome);
  const categories = await kindsOf(omniHome);
  const late = new Promise((r) => { setTimeout(r, 4000, {}).unref(); });
  const [m, orders] = await Promise.all([models(omniHome), Promise.race([routes(omniHome, categories), late])]);
  const list = m.catalog ? m.models : [];
  const names = accountNames(omniHome);
  const defaults = records.homeAt(omniHome)?.categoryOptions;
  if (config.fakeOmni) {
    const { fakeConfig } = await import('./home-routing.js');      // which reads this file, so it is asked for here
    for (const [id, c] of Object.entries(fakeConfig(records.homeAt(omniHome)).categories)) {
      orders[id] = c.models.flatMap((spec) => list.filter((x) => x.address === spec || (x.account && spec === `${x.canonical}/latest`)).map((x) => ({ spec: x.address, accountId: x.account, ...at(defaults, id) })));
    }
  }
  return { models: list, categories: categories.map((c) => ({ ...c, options: at(defaults, c.id) || {}, order: (at(orders, c.id) || []).map((x) => placeOf(x, list, names)) })) };
}

// What each of a silicon's minds runs on right now. Its conversations are found through the
// runtime's own map of them (sessions.json in its state folder: "intuit:main" → omni's session),
// never by title, which also finds ones it left behind. Only the keys and omni's ids are read.
// `route` is what a fresh conversation of the mind gets, and `next` where omni would run it: null
// when omni did not say in time, which is not the same as nothing being able to run it ([]).
// A pick saved while it runs waits for a restart: until then a mind's route is the one it was
// deployed with, and `waits` says its saved pick routes it elsewhere. A deploy keeps the models it
// deployed (deployedModels). One by an older Beetle didn't, so they are read from the file it runs.
// The runtime's files are in the silicon's folder, so they are read by its Home's agent, as the Home.
export async function minds(spec, { omniHome, stateDir, file }) {
  if (config.fakeOmni) return { live: false, minds: {} };
  // A daemon slow to answer holds this up for 8 s at most. Its first look after a quiet while waits
  // for every provider's usage, which usually takes a few seconds.
  const late = new Promise((r) => { setTimeout(r, 8000).unref(); });
  const held = await omni.sessions(omniHome).catch(() => null);
  const home = sandbox.running(spec.owner);
  if (!Array.isArray(held) || !home) return { live: false, minds: {} };
  const asObject = (x) => (x && typeof x === 'object' && !Array.isArray(x) ? x : {});
  const map = asObject(await home.readJson(path.join(stateDir, 'sessions.json')));
  // A model name goes through what this device renamed (models.json) and the silicon's own list.
  const renamed = asObject(await home.readJson(path.join(stateDir, 'models.json')));
  const own = Object.fromEntries((spec.omni?.models || []).map((x) => [x.name, x.address]));
  if (spec.omni?.models?.length) own.default = spec.omni.default || spec.omni.models[0].name;
  const expand = (name, seen = []) => {
    const to = at(renamed, name) || at(own, name);
    return to && !seen.includes(name) ? [].concat(to).flatMap((x) => expand(String(x), [...seen, name])) : [name];
  };
  const dflt = spec.omni?.models?.length ? 'default' : 'fast';
  const isis = spec.isis || [];
  const picked = isis.map((isi) => expand(isi.model || dflt));
  // Its file (silicons.fileOf) is written again only by a deploy while its settings wait for one.
  const ran = !spec.pending ? {} : spec.deployedModels
    || Object.fromEntries(isisOf((file && (await home.read(file).catch(() => null))) || '').map((x) => [x.name, x.model]));
  const paths = isis.map((isi, i) => (Object.hasOwn(ran, isi.name) ? expand(ran[isi.name] || dflt) : picked[i]));
  const same = (a, b) => a.length === b.length && a.every((x, j) => x === b[j]);
  // Every mind at once: a kind of work is read with the others (routes), anything else on its own.
  const kinds = routes(omniHome).catch(() => ({}));
  const deployed = deployedOptions(spec);
  const resolve = resolver(omniHome);
  const nextOf = async (route, options) => {
    const known = !options && route.length === 1 && CATEGORIES.some((c) => c.id === route[0]) ? at(await kinds, route[0]) : undefined;
    if (known) return known;
    const r = await resolve(route, options).catch(() => null);
    return Array.isArray(r?.candidates) ? r.candidates : null;
  };
  const [m, orders] = await Promise.all([models(omniHome), Promise.all(paths.map((route, i) => Promise.race([nextOf(route, at(deployed, isis[i].name)), late])))]);
  const list = m.catalog ? m.models : [];
  const names = accountNames(omniHome);
  const byId = new Map(held.map((x) => [x.sessionId, x]));
  const out = {};
  for (const [i, isi] of isis.entries()) {
    const route = paths[i];
    const order = Array.isArray(orders[i]) ? orders[i] : null;
    const sessions = [];
    for (const [key, rec] of Object.entries(map)) {
      const x = key.startsWith(`${isi.name}:`) && byId.get(at(rec, 'omni'));
      if (!x) continue;
      const t = x.activeTarget;
      const address = t ? `${t.accountId}/${t.model}` : '';
      sessions.push({
        name: key.slice(isi.name.length + 1), address, label: address ? labelOf(address, null, list) : '', account: t?.accountId || '',
        accountName: t ? at(names, t.accountId) || list.find((y) => y.account === t.accountId)?.accountLabel || t.accountId : '',
        effort: t?.effort || null, fast: !!t?.fastMode, route: x.routeChain || [], busy: !!x.busy, turns: x.turnCount || 0, at: x.updatedAt || null,
      });
    }
    sessions.sort((a, b) => String(b.at || '').localeCompare(String(a.at || '')));
    const waits = !same(route, picked[i]) || JSON.stringify(at(deployed, isi.name) || {}) !== JSON.stringify(isi.modelOptions || {});
    out[isi.name] = { route, waits, next: order && order.map((c) => placeOf(c, list, names)), sessions: sessions.slice(0, 12) };
  }
  return { live: true, minds: out };
}

// Every Home's routing put right when Beetle starts. One whose omni is not running is done when
// it next starts (omni.ensureDaemon).
export function settleHomes() {
  if (config.fakeOmni) return;
  for (const h of records.homes()) omni.settleRouting(path.join(config.dataDir, 'homes', h.name, '.omni')).catch(() => {});
}
