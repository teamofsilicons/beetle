// A carbon's Home: the one place all their silicons run and all their model accounts live.
//
//   data/homes/<carbon>/          the Home's own folder; with walls, its own Linux user's (sandbox.js)
//     .omni/                      omni's own folder for this Home: its accounts, sign-ins and sessions
//     silicons/<handle>/          its silicons' folders
//   data/records/homes/<carbon>.json   Beetle's record of it: the names the carbon gave its accounts
//
// Every silicon of a carbon runs against their Home's omni, so an account connected once is there
// for all of them, and several accounts of one provider sit side by side.
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import * as omni from './omni.js';
import * as records from './records.js';
import * as sandbox from './sandbox.js';
import { HttpError, now, readJson, writeJson } from './util.js';

export const homeOf = (carbon) => path.join(config.dataDir, 'homes', records.safe(carbon));
// Its omni folder. The record of whose Home it is is made the first time it is needed, so the Home
// can always be found from its omni folder.
const known = new Set();
export function omniHome(carbon) {
  if (!known.has(carbon)) {
    if (records.home(carbon)?.carbon !== carbon) records.changeHome(carbon, {});
    known.add(carbon);
  }
  return path.join(homeOf(carbon), '.omni');
}
const state = (carbon) => ({ labels: {}, created_at: now(), ...(records.home(carbon) || {}) });
const save = (carbon, s) => records.changeHome(carbon, () => s);

// ---------- stand-in mode: no omni, so the accounts are pretend ----------

const FAKE_PLANS = { 'claude-code': 'Claude Max', codex: 'ChatGPT Plus', antigravity: 'Google AI Pro' };
function fakeOverview(carbon) {
  const s = state(carbon);
  const soon = (h) => new Date(Date.now() + h * 3600e3).toISOString();
  const accounts = (plugin) => (s.fake || []).filter((a) => a.plugin === plugin).map((a, i) => ({
    id: a.id, label: a.id, createdAt: a.created_at, connected: !!a.connected,
    plan: a.connected ? { name: FAKE_PLANS[plugin] || '', tier: '', billing: 'subscription' } : null,
    meters: a.connected ? [
      Date.parse(a.limitUntil || '') > Date.now()         // pretended to be at its limit (pretend, below)
        ? { id: '5h', label: '5 hour limit', kind: 'rolling_window', windowSecs: 18000, used: 1, unit: 'ratio', resetAt: a.limitUntil, state: 'active' }
        : { id: '5h', label: '5 hour limit', kind: 'rolling_window', windowSecs: 18000, used: [0.22, 0.71, 0.05][i % 3], unit: 'ratio', resetAt: soon(2.4 + i), state: 'active' },
      { id: '7d', label: 'Weekly limit', kind: 'rolling_window', windowSecs: 604800, used: [0.41, 0.93, 0.12][i % 3], unit: 'ratio', resetAt: soon(70 + 9 * i), state: 'active' },
    ] : [],
    error: '',
  }));
  const key = (slot, name) => ({ slot, method: 'api_key', name: `${name} API Key` });
  const more = [
    { id: 'opencode', plugin: 'opencode', name: 'OpenCode', product: 'OpenCode', by: '', family: '', method: '', known: false, about: 'Many companies’ models, with your own keys', ways: [key('openrouter', 'OpenRouter'), key('anthropic', 'Anthropic'), { slot: 'openai', method: 'device_code', name: 'OpenAI / Codex Device Code' }] },
    { id: 'pi', plugin: 'pi', name: 'Pi', product: 'Pi', by: '', family: '', method: '', known: false, about: 'A small, quick agent, with your own keys', ways: [key('openrouter', 'OpenRouter'), key('groq', 'Groq'), { slot: 'ollama', method: 'local', name: 'Local Ollama Server' }] },
  ];
  const usage24h = {};
  for (const [i, p] of omni.PROVIDERS.entries()) {
    if (!accounts(p.plugin).some((a) => a.connected)) continue;
    const hours = Array.from({ length: 24 }, (_, h) => Math.round(Math.max(0, (Math.sin((h + i) * 1.8) + 1) * (h < 7 ? 1 : 6 - i * 2))));
    const requests = hours.reduce((sum, n) => sum + n, 0);
    usage24h[p.plugin] = { requests, hours, failed: i, tokens: requests * 1038 };
  }
  return {
    omni: true, usage24h,
    providers: [...omni.PROVIDERS.map((p) => ({ ...p, known: true })), ...more].map((p) => ({ ways: [], ...p, ready: true, message: '', hint: '', accounts: accounts(p.plugin) })),
  };
}

// Dev only: a pretend account signed out by its provider ({ connected: false }), signed in again
// ({ connected: true }), or at its limit for some seconds ({ limit: 90 }; 0 lifts it). So that what
// a chat says when its silicon can't think (blocked.js) can be seen without a provider.
export function pretend(carbon, account, { connected, limit } = {}) {
  if (!config.fakeOmni) throw new HttpError(404, 'not_found', 'Only in stand-in mode.');
  const s = state(carbon);
  const a = (s.fake || []).find((x) => x.id === account);
  if (!a) throw new HttpError(404, 'not_found', 'No such pretend account.');
  if (typeof connected === 'boolean') a.connected = connected;
  if (limit !== undefined) { if (Number(limit) > 0) a.limitUntil = new Date(Date.now() + Number(limit) * 1000).toISOString(); else delete a.limitUntil; }
  save(carbon, s);
  changed(carbon);
  return { ok: true, account: a.id, connected: !!a.connected, limitUntil: a.limitUntil || null };
}

// ---------- what the Home looks like ----------

const planWord = (plan) => {
  if (!plan?.name) return '';
  return /^\d+x$/i.test(plan.tier || '') && !plan.name.toLowerCase().includes(plan.tier.toLowerCase()) ? `${plan.name} ${plan.tier}` : plan.name;
};

async function readBoard(carbon, force) {
  let o;
  if (config.fakeOmni) o = fakeOverview(carbon);
  else {
    const dir = omniHome(carbon);
    if (await omni.bin()) await omni.ensureDaemon(dir);
    o = await omni.overview(dir, { force });
  }
  const s = state(carbon);
  const providers = o.providers.map((p) => ({
    id: p.id, plugin: p.plugin, name: p.name, product: p.product, by: p.by, known: !!p.known, ready: p.ready, about: p.about || '', ways: p.ways || [],
    usage: o.usage24h ? (Object.hasOwn(o.usage24h, p.plugin) ? o.usage24h[p.plugin] : { requests: 0, failed: 0, tokens: 0, hours: [] }) : null,
    message: p.ready ? '' : p.hint || p.message || 'Not installed on this Home yet',
    accounts: p.accounts.map((a, i) => ({
      id: a.id, connected: a.connected, since: a.createdAt, plan: planWord(a.plan), meters: a.meters, error: a.error,
      // The name it goes by: the one the carbon gave it, or its plan and its place in the column.
      name: s.labels?.[a.id] || `${planWord(a.plan) || p.name} #${i + 1}`,
      named: !!s.labels?.[a.id],
    })),
  }));
  const connected = providers.flatMap((p) => p.accounts.filter((a) => a.connected).map((a) => ({ ...a, provider: p.id, providerName: p.name })));
  // Remembered, so the page for making a silicon knows without asking omni whether the Home comes first (`made`).
  if (o.omni && (config.fakeOmni || o.live) && records.home(carbon)?.carbon === carbon && (s.had !== false) !== (connected.length > 0)) records.changeHome(carbon, { had: connected.length > 0 });
  return { carbon, omni: o.omni, standIn: config.fakeOmni, ready: connected.length > 0, connected, providers,
    live: config.fakeOmni || !!o.live, checkedAt: now(), limitsAvailable: o.limitsAvailable !== false };
}

// Whether there is a Home yet, and whether silicons can think with it: an account was connected when it was last read.
export const exists = (carbon) => records.home(carbon)?.carbon === carbon;
export const made = (carbon) => exists(carbon) && records.home(carbon).had !== false;
// The board of a Home that isn't made yet: what could be connected.
export const unmade = (carbon) => ({ carbon, omni: true, standIn: config.fakeOmni, ready: false, connected: [], providers: omni.PROVIDERS.map((p) => ({
  id: p.id, plugin: p.plugin, name: p.name, product: p.product, by: p.by, known: true, ready: true, about: '', ways: [], usage: null, message: '', accounts: [],
})), live: true, checkedAt: now(), limitsAvailable: true });
// The same board for who may see the Home and not how much of it is used.
export const withoutUsage = (v) => ({ ...v, usage: false, limitsAvailable: false, connected: v.connected.map(({ meters, ...a }) => a),
  providers: v.providers.map((p) => ({ ...p, usage: null, accounts: p.accounts.map(({ meters, ...a }) => a) })) });

// All callers share a reading. Replacing the entry on mutation retires even a check in flight.
const boards = new Map();
const minute = 60000;
const activeFile = path.join(config.dataDir, 'active-homes.json');
let stopping = false;

// A Home can be active even before its first silicon is made. Warm those boards again after
// a service restart. Only Home names are persisted, never provider responses or test messages.
export async function warm() {
  if (config.fakeOmni) return;
  const names = new Set(readJson(activeFile, []));
  const queue = records.homes().filter((h) => h.carbon && (sandbox.running(h.carbon) || names.has(h.name)));
  const worker = async () => {
    while (!stopping && queue.length) await view(queue.shift().carbon).catch(() => {});
  };
  await Promise.all([worker(), worker()]);
}
export function stopChecks() {
  stopping = true;
  for (const e of boards.values()) clearTimeout(e.timer);
  if (!config.fakeOmni) writeJson(activeFile, sandbox.carbons().map(records.safe));
}
function forget(carbon) {
  clearTimeout(boards.get(carbon)?.timer);
  boards.delete(carbon);
}
const watchers = new Set();
// fn(carbon) when what a page shows of their Home beside the list is not what it was.
export const watch = (fn) => { watchers.add(fn); return () => watchers.delete(fn); };
const shownAs = new Map();                // carbon id -> that, as last read
const tell = (carbon) => { for (const fn of watchers) { try { fn(carbon); } catch { /* one listener's trouble */ } } };
function changed(carbon) {
  forget(carbon);
  shownAs.delete(carbon);
  tell(carbon);
}
// Without what moves by itself: when it was read, the hours of the activity graph, the time a limit starts over.
const shownOf = (v) => JSON.stringify([v.omni, v.ready, v.live, v.providers.map((p) => [p.id, p.ready, p.accounts.map((a) => [a.id, a.name, a.connected, a.error, (a.meters || []).map((m) => [m.id, m.state, typeof m.used === 'number' ? Math.round(m.used * 100) : null])])])]);
function read(carbon, value) {
  const is = shownOf(value);
  const was = shownAs.get(carbon);
  shownAs.set(carbon, is);
  if (was !== undefined && was !== is) tell(carbon);
}
sandbox.onAgentDeath(changed);

export function view(carbon, { force = false, maxAge = minute } = {}) {
  const entry = boards.get(carbon) || {};
  if (entry.pending) return entry.pending;
  if (!force && entry.value && Date.now() - entry.at < maxAge) return Promise.resolve(entry.value);
  boards.set(carbon, entry);
  clearTimeout(entry.timer);
  entry.pending = readBoard(carbon, force).then((value) => {
    if (boards.get(carbon) !== entry && !stopping) return view(carbon);
    entry.value = value;
    entry.at = Date.now();
    read(carbon, value);
    return value;
  }).finally(() => {
    entry.pending = null;
    if (stopping || boards.get(carbon) !== entry) return;
    entry.timer = setTimeout(() => {
      if (!sandbox.running(carbon)) return forget(carbon);
      view(carbon, { maxAge: 0 }).catch(() => {});
    }, minute).unref();
  });
  return entry.pending;
}

// The board paints its last good reading immediately. A caller that needs an authoritative
// result (the Refresh button, or a follow-up after a stale snapshot) waits for the check.
export async function snapshot(carbon, { refresh, wait } = {}) {
  const reading = view(carbon, { force: refresh === '1' });
  const entry = boards.get(carbon);
  if (entry.value && entry.pending && refresh !== '1' && wait !== '1') {
    reading.catch(() => {});
    return { ...entry.value, refreshing: true };
  }
  return reading;
}

export const ready = async (carbon) => (await view(carbon)).ready;

// ---------- connecting an account ----------

async function pluginOf(carbon, account) {
  const v = await view(carbon);
  for (const p of v.providers) if (p.accounts.some((a) => a.id === account)) return p;
  throw new HttpError(404, 'not_found', 'That account is not in your Home.');
}

export async function ping(carbon, account) {
  const p = await pluginOf(carbon, account);
  if (config.fakeOmni) {
    const a = p.accounts.find((x) => x.id === account);
    const problem = !a.connected ? 'Sign in again' : a.meters.some((m) => m.used === 1) ? 'Account limit reached' : '';
    return { ok: !problem, message: problem || 'Stand-in check passed', ms: 0 };
  }
  try { return await omni.ping(omniHome(carbon), account, p.plugin); }
  catch { throw new HttpError(502, 'ping_failed', 'No response from the provider. Try refreshing Home.'); }
}

// A new account for a provider, and the first step of signing it in. An account that was started
// and never finished is used again rather than leaving empty ones behind.
export async function connect(carbon, plugin, { account, method, slot, listens } = {}) {
  const v = await view(carbon);
  const p = v.providers.find((x) => x.plugin === plugin);
  if (!p) throw new HttpError(400, 'invalid_input', 'No such provider.');
  if (!p.ready) throw new HttpError(409, 'not_installed', `${p.name} is not installed on this Home yet.`, p.message);
  let id = account && p.accounts.some((a) => a.id === account) ? account : p.accounts.find((a) => !a.connected)?.id;
  if (config.fakeOmni) {
    const s = state(carbon);
    s.fake ||= [];
    if (!id) {
      const taken = new Set(s.fake.map((a) => a.id));
      id = p.id;
      for (let n = 2; taken.has(id); n += 1) id = `${p.id}${n}`;
      s.fake.push({ id, plugin, connected: false, created_at: now() });
      save(carbon, s);
      changed(carbon);
    }
    const device = p.plugin === 'codex' || method === 'device_code';
    if (method === 'api_key' || method === 'local') return { provider: p.id, step: { account: id, kind: 'form', id: `fake:${id}`, title: '', fields: [method === 'local' ? { name: 'base_url', label: 'Base URL', placeholder: 'http://localhost:11434', secret: false, required: true } : { name: 'api_key', label: 'API Key', placeholder: '', secret: true, required: true }] } };
    return { provider: p.id, step: { account: id, kind: device ? 'device_code' : 'oauth', id: `fake:${id}`, url: 'https://example.com/sign-in', userCode: device ? 'BTLE-2026' : null, paste: !device, codeOnly: device || !listens, prompt: '', every: 2000, standIn: true,
      listen: !device && listens ? { address: `http://localhost:${50000 + Math.floor(Math.random() * 10000)}/callback`, state: `fake-${id}` } : undefined } };
  }
  if (!id) {
    id = await omni.createAccount(plugin, `${p.name} (Beetle)`, omniHome(carbon));
    const s = state(carbon);                             // remembered until it is signed in, so giving up can take it away again
    s.unfinished = [...new Set([...(s.unfinished || []), id])];
    save(carbon, s);
    changed(carbon);
  }
  return { provider: p.id, step: await omni.signIn(id, { plugin, method, slot, omniHome: omniHome(carbon), listens }) };
}

function finished(carbon, account) {
  const s = state(carbon);
  if (!(s.unfinished || []).includes(account)) return;
  s.unfinished = s.unfinished.filter((x) => x !== account);
  save(carbon, s);
}

// The rest of a sign-in: what was pasted, "has it gone through yet", or giving up.
export async function next(carbon, body) {
  const action = String(body.action || '');
  if (config.fakeOmni) {
    const s = state(carbon);
    const a = (s.fake || []).find((x) => x.id === body.account);
    if (!a) throw new HttpError(400, 'invalid_input', 'That sign-in is not one Beetle started.');
    if (action === 'cancel') {
      if (!a.connected) { s.fake = s.fake.filter((x) => x !== a); save(carbon, s); changed(carbon); }
      return { account: a.id, kind: 'done', status: 'cancelled' };
    }
    // The stand-in takes any code; a device code "goes through" on the second look.
    if (action === 'poll') { a.polls = (a.polls || 0) + 1; if (a.polls < 2) { save(carbon, s); return { account: a.id, kind: 'pending' }; } }
    a.connected = true;
    delete a.polls;
    save(carbon, s);
    changed(carbon);
    return { account: a.id, kind: 'done', status: 'authenticated' };
  }
  const base = { account: body.account, id: body.step, omniHome: omniHome(carbon) };
  let r;
  if (action === 'submit') r = await omni.signInNext({ ...base, code: body.code, fields: body.fields });
  else if (action === 'poll') r = await omni.signInNext({ ...base, poll: true });
  else if (action === 'cancel') {
    r = await omni.signInNext({ ...base, cancel: true }).catch(() => ({ account: body.account, kind: 'done', status: 'cancelled' }));
    // An account this sign-in made, and that was never signed in, is not left behind as an empty card.
    // One that was signed in before and has only been signed out stays.
    const s = state(carbon);
    if ((s.unfinished || []).includes(body.account)) {
      const p = await pluginOf(carbon, body.account).catch(() => null);
      if (p && !p.accounts.find((a) => a.id === body.account)?.connected) await omni.deleteAccount(body.account, omniHome(carbon)).catch(() => {});
      finished(carbon, body.account);
    }
  }
  else throw new HttpError(400, 'invalid_input', 'Actions are submit, poll and cancel.');
  if (r.kind === 'done') changed(carbon);
  if (r.kind === 'done' && action !== 'cancel' && !/cancel|fail|error|expire|denied/i.test(r.status || '')) finished(carbon, body.account);
  return r;
}

export function rename(carbon, account, label) {
  const s = state(carbon);
  s.labels ||= {};
  const clean = String(label || '').replace(/\s+/g, ' ').trim().slice(0, 40);
  if (clean) s.labels[account] = clean; else delete s.labels[account];
  save(carbon, s);
  changed(carbon);
  return { ok: true };
}

export async function remove(carbon, account) {
  await pluginOf(carbon, account);
  if (config.fakeOmni) {
    const s = state(carbon);
    s.fake = (s.fake || []).filter((a) => a.id !== account);
    delete s.labels?.[account];
    save(carbon, s);
  } else {
    await omni.deleteAccount(account, omniHome(carbon));
    const s = state(carbon);
    if (s.labels?.[account]) { delete s.labels[account]; save(carbon, s); }
  }
  changed(carbon);
  return { ok: true };
}

// ---------- moving in ----------

// Before Homes, each silicon kept its own omni folder. The first time a carbon's Home is needed,
// the folder of one of their silicons that has accounts in it becomes the Home's, so nobody has to
// connect again. `folders` are those silicons' .omni folders. Only for folders Beetle still owns:
// never once a Home has walls (sandbox.js), whose folders are its own user's.
export async function adopt(carbon, folders) {
  if (records.home(carbon)?.walled) return false;
  const target = omniHome(carbon);
  if (fs.existsSync(path.join(target, 'accounts.json'))) return false;
  for (const dir of folders) {
    const list = readJson(path.join(dir, 'accounts.json'), null);
    const accounts = Array.isArray(list) ? list : list?.accounts || list;
    if (!accounts || !Object.keys(accounts).length) continue;
    await omni.stopDaemon(dir).catch(() => {});
    fs.mkdirSync(homeOf(carbon), { recursive: true, mode: 0o700 });
    fs.rmSync(target, { recursive: true, force: true });
    fs.renameSync(dir, target);
    for (const f of ['omni.sock', 'daemon.pid']) fs.rmSync(path.join(target, f), { force: true });
    return true;
  }
  return false;
}
