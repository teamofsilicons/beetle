// Omni runs the models. This is everything Beetle asks of it: which providers are ready, who is
// signed in, signing in from a browser that is not on this machine, and the models on offer.
// It speaks to omni 2 (the one with `omni daemon`), through its command line, and reads what a
// running daemon is doing through its socket. A Home's omni is the Home's own: its commands, its
// socket and its daemon are all reached through the Home's agent (sandbox.js), inside the Home.
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import * as records from './records.js';
import * as sandbox from './sandbox.js';
import { HttpError, api, run, tryJson } from './util.js';
import { listenFor } from './listen.js';

// The three everyone is offered first. Anything else omni has a plugin for is listed under "more".
export const PROVIDERS = [
  { id: 'claude', plugin: 'claude-code', name: 'Claude', product: 'Claude Code', family: 'claude', by: 'Anthropic', method: 'oauth' },
  { id: 'codex', plugin: 'codex', name: 'ChatGPT', product: 'Codex', family: 'gpt', by: 'OpenAI', method: 'device_code' },
  { id: 'agy', plugin: 'antigravity', name: 'Antigravity', product: 'Antigravity', family: 'gemini', by: 'Google', method: 'oauth' },
];
// The other providers omni has, in Beetle's own words: a plugin describes itself to programmers.
const OTHERS = { opencode: ['OpenCode', 'Many companies’ models, with your own keys'], pi: ['Pi', 'A small, quick agent, with your own keys'] };
const HIDDEN_PLUGINS = new Set(['mock']);
const shortOf = (plugin) => PROVIDERS.find((p) => p.plugin === plugin)?.id || plugin.replace(/[^a-z0-9]+/gi, '').toLowerCase().slice(0, 12) || 'acct';

// Every word omni's routing reads as a model family (normalize_family in omni's routing.rs), the
// family's own name first. An account called one of these takes over that family's routing: see
// settleRouting.
const FAMILY_WORDS = [
  ['claude', 'anthropic'], ['gpt', 'openai', 'chatgpt', 'codex'], ['gemini', 'google'], ['kimi', 'moonshot', 'moonshotai'],
  ['deepseek'], ['qwen', 'alibaba'], ['llama', 'meta', 'meta-llama'], ['grok', 'xai', 'x-ai'], ['mistral', 'mistralai'],
  ['glm', 'zhipu', 'z-ai'], ['minimax'],
];
const FAMILY_OF = new Map(FAMILY_WORDS.flatMap((words) => words.map((w) => [w, words])));

const home = os.homedir();
let found;
// Silicon Apps' copy first, then whatever is on PATH, then the copy omni's own service keeps.
export async function bin() {
  if (found !== undefined) return found;
  const candidates = [path.join(process.env.SILICON_HOME || home, '.apps', 'bin', 'omni'), 'omni', path.join(home, '.omni', 'bin', 'omni')];
  for (const exe of candidates) {
    if (exe.includes(path.sep) && !fs.existsSync(exe)) continue;
    const r = await run(exe, ['daemon', '--help'], { timeout: 8000 });
    if (r.ok) { found = exe; return exe; }
  }
  found = null;
  setTimeout(() => { found = undefined; }, 30000).unref();      // it may be installed in a moment
  return null;
}

const missing = () => new HttpError(503, 'no_omni', 'Omni is not installed on this host.', 'Install it: silicon-apps install omni --yes');

// The agent of the Home an omni folder (data/homes/<home>/.omni) belongs to: started, or with
// { start: false } only when it is running already (null when it isn't).
async function homeAgent(omniHome, { start = true } = {}) {
  const carbon = sandbox.carbonOfOmni(omniHome);
  if (!carbon) throw new Error('That omni folder is not a Home’s.');
  return start ? sandbox.agent(carbon) : sandbox.running(carbon);
}

async function omni(args, { omniHome, timeout = 30000 } = {}) {
  const exe = await bin();
  if (!exe) throw missing();
  if (!omniHome) return run(exe, args, { timeout });
  return (await homeAgent(omniHome)).run([exe, '--home', omniHome, ...args], { timeout });
}
async function json(args, opts) {
  const r = await omni([...args, '--json'], opts);
  const data = tryJson(r.stdout);
  if (data == null) throw new HttpError(502, 'omni_failed', (r.stderr || r.stdout || 'Omni gave no answer.').trim().split('\n').pop().replace(/^Error:\s*/, ''));
  return data;
}

export async function version() {
  const exe = await bin();
  if (!exe) return null;
  const r = await run(exe, ['--version'], { timeout: 8000 });
  return r.ok ? r.stdout.trim().split('\n')[0] : null;
}

// ---------- the daemon ----------

const socketOf = (omniHome) => path.join(omniHome || process.env.OMNI_HOME || path.join(home, '.omni'), 'omni.sock');
const listening = (file) => new Promise((resolve) => {
  if (!fs.existsSync(file)) return resolve(false);
  const s = net.connect(file);
  const done = (v) => { s.destroy(); resolve(v); };
  s.once('connect', () => done(true));
  s.once('error', () => done(false));
  setTimeout(() => done(false), 1500).unref();
  return undefined;
});

// Whether a Home's daemon is up: asked inside the Home. Never starts the Home for this.
async function homeListening(omniHome, { start = false } = {}) {
  const a = await homeAgent(omniHome, { start }).catch(() => null);
  return !!a && !!(await a.call('listening', { path: socketOf(omniHome) }).catch(() => false));
}

// One question to a Home's running daemon, over its socket (newline-delimited JSON-RPC), asked by
// the Home's agent. Never starts one, and never says `initialize`: it isn't needed, and each one
// writes a trace row.
async function ask(omniHome, method, params = {}, timeout = 10000) {
  if (!omniHome) return askHere(omniHome, method, params, timeout);
  const a = await homeAgent(omniHome, { start: false }).catch(() => null);
  if (!a) throw new Error('Omni is not running.');
  return a.call('ask', { path: socketOf(omniHome), method, params, timeout: timeout / 1000 }, { timeout: timeout + 3000 });
}
let asked = 0;
function askHere(omniHome, method, params = {}, timeout = 10000) {
  return new Promise((resolve, reject) => {
    const file = socketOf(omniHome);
    if (!fs.existsSync(file)) { reject(new Error('Omni is not running.')); return; }
    const id = ++asked;
    const s = net.connect(file);
    let buf = '';
    let over = false;
    const done = (err, value) => {
      if (over) return;
      over = true;
      clearTimeout(timer);
      s.destroy();
      if (err) reject(err); else resolve(value);
    };
    const timer = setTimeout(() => done(new Error(`Omni did not answer ${method}.`)), timeout);
    s.setEncoding('utf8');
    s.on('connect', () => s.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`));
    s.on('data', (chunk) => {
      buf += chunk;
      if (buf.length > 16e6) return done(new Error('Omni’s answer is too large.'));
      for (let at = buf.indexOf('\n'); at >= 0; at = buf.indexOf('\n')) {
        const msg = tryJson(buf.slice(0, at));
        buf = buf.slice(at + 1);
        if (msg?.id === id) return done(msg.error ? new Error(msg.error.message || `Omni refused ${method}.`) : null, msg.result);
      }
      return undefined;
    });
    s.on('error', (e) => done(e));
    s.on('close', () => done(new Error('Omni closed the connection.')));
  });
}

// Signing in and running both need omni's daemon. A Home has its own, with no dashboard so that it
// never fights the host's over a port. It runs in the Home's agent and stops with it.
// stopDaemon is only for a Home's omni folder from before Homes had walls, which Beetle still owns.
export async function stopDaemon(omniHome) {
  const pid = Number(String(fs.readFileSync(path.join(omniHome, 'daemon.pid'), 'utf8')).trim());
  if (!pid) return;
  try { process.kill(pid); } catch { return; }
  for (let i = 0; i < 20 && await listening(socketOf(omniHome)); i += 1) await new Promise((r) => setTimeout(r, 150));
}

// Several silicons of one Home start at once; they all wait for the same daemon. A Home's routing
// is put right before anything runs on it (settleRouting), and the conversations it sent elsewhere
// are moved back (moveBack); neither holds a start up for long.
const starting = new Map();
export function ensureDaemon(omniHome) {
  const key = omniHome || '';
  if (!starting.has(key)) {
    const put = () => settleRouting(omniHome).then(() => moveBack(omniHome));
    const settled = (up) => (omniHome ? Promise.race([put(), new Promise((r) => { setTimeout(r, 6000).unref(); })]).then(() => up) : up);
    starting.set(key, startDaemon(omniHome).then(settled).finally(() => starting.delete(key)));
  }
  return starting.get(key);
}
async function startDaemon(omniHome) {
  const sock = socketOf(omniHome);
  if (!omniHome) {
    if (await listening(sock)) return true;
  } else if (await homeListening(omniHome, { start: true })) return true;
  const exe = await bin();
  if (!exe) throw missing();
  const dir = path.dirname(sock);
  const args = [...(omniHome ? ['--home', omniHome] : []), 'daemon', ...(omniHome ? ['--no-dashboard'] : []), '--sleep-after-secs', '0'];
  if (omniHome) {
    const a = await homeAgent(omniHome);
    await a.mkdir(dir, 0o700);
    await a.call('spawn', { argv: [exe, ...args], log: path.join(dir, 'daemon.log') });
  } else {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const log = fs.openSync(path.join(dir, 'daemon.log'), 'a');
    spawn(exe, args, { detached: true, stdio: ['ignore', log, log] }).unref();
    fs.closeSync(log);
  }
  for (let i = 0; i < 40; i += 1) {
    await new Promise((r) => setTimeout(r, 250));
    if (omniHome ? await homeListening(omniHome) : await listening(sock)) return true;
  }
  throw new HttpError(502, 'omni_daemon', 'Omni’s daemon did not start.', `Its log is ${path.join(dir, 'daemon.log')}`);
}

// ---------- providers and their accounts ----------

// Everything about one omni home in one look: each provider omni has a plugin for, whether its
// program is installed here, and its accounts with their plan and how much of it is used.
export async function overview(omniHome, { force = false } = {}) {
  const exe = await bin();
  if (!exe) return { omni: false, providers: PROVIDERS.map((p) => ({ ...p, known: true, ready: false, message: 'Omni is not installed', accounts: [] })) };
  // Ask the running daemon directly. Spawning doctor and limits for every background check
  // also starts a second set of provider processes and slows down the accounts they share.
  const agent = omniHome && await homeAgent(omniHome, { start: false });
  const inspect = async () => {
    const [accounts, plugins] = await Promise.all([ask(omniHome, '_omni/accounts/list'), ask(omniHome, '_omni/plugins/list')]);
    return { accounts, plugins, daemonRunning: true };
  };
  const [doc, limits, usage24h] = await Promise.all([
    (agent ? inspect() : json(['doctor'], { omniHome, timeout: 25000 })).catch(() => null),
    (agent ? ask(omniHome, '_omni/limits/get', { force }, 25000)
      : json(['limits', ...(force ? ['--force'] : [])], { omniHome, timeout: 25000 })).catch(() => null),
    agent ? agent.call('usage', { path: path.join(omniHome, 'traces.db') }, { timeout: 2000 }).catch(() => null) : null,
  ]);
  // A failed doctor must never turn a populated board into an empty one.
  if (!Array.isArray(doc?.accounts) || !Array.isArray(doc.plugins)) throw new HttpError(502, 'home_unavailable', 'Omni couldn’t check your accounts. Try refreshing.');
  const usage = new Map((Array.isArray(limits) ? limits : []).map((l) => [l.accountId, l]));
  if (agent) await Promise.all(doc.accounts.filter((a) => a.enabled !== false && !usage.get(a.id)?.authenticated).map(async (a) => {
    a.status = (await ask(omniHome, '_omni/auth/status', { accountId: a.id }).catch(() => null))?.status;
  }));
  const accountsOf = (plugin) => (doc?.accounts || []).filter((a) => a.pluginId === plugin && a.enabled !== false).map((a) => {
    const l = usage.get(a.id) || {};
    return {
      id: a.id, label: a.label || a.id, createdAt: a.createdAt || null,
      // Some providers don't report limits. In that case use their sign-in status.
      connected: !!l.authenticated || a.status === 'authenticated',
      plan: l.plan ? { name: l.plan.displayName || '', tier: l.plan.tierId || '', billing: l.plan.billingModel || '' } : null,
      meters: (l.meters || []).filter((m) => !m.isOverage && m.state !== 'disabled').slice(0, 4).map((m) => ({
        id: m.id, label: m.label, kind: m.kind, windowSecs: m.windowSecs || null, used: typeof m.usedRatio === 'number' ? Math.max(0, Math.min(1, m.usedRatio)) : null,
        remaining: m.remaining ?? null, unit: m.unit || 'ratio', resetAt: m.resetAt || null, state: m.state || 'active',
      })),
      error: l.error || (limits ? '' : 'Usage unavailable'),
    };
  });
  const out = [];
  const plugins = (doc?.plugins || []).filter((x) => x.manifest?.id && !HIDDEN_PLUGINS.has(x.manifest.id));
  const row = (p, plug) => ({
    ...p, ready: !!plug?.health?.ready,
    message: plug ? plug.health?.message || '' : 'This omni has no such plugin',
    hint: plug && !plug.health?.ready ? plug.manifest?.harness?.install_hint || '' : '',
    accounts: accountsOf(p.plugin),
    ways: waysOf(plug?.authMethods),
  });
  for (const p of PROVIDERS) out.push(row({ ...p, known: true }, plugins.find((x) => x.manifest.id === p.plugin)));
  for (const plug of plugins) {
    if (PROVIDERS.some((p) => p.plugin === plug.manifest.id)) continue;
    const [ours, about] = Object.hasOwn(OTHERS, plug.manifest.id) ? OTHERS[plug.manifest.id] : [];
    const name = ours || String(plug.manifest.name || plug.manifest.id).replace(/\s*\(.*\)\s*$/, '');
    out.push(row({ id: shortOf(plug.manifest.id), plugin: plug.manifest.id, name, product: name, family: '', by: '', method: '', known: false, about: about || plug.manifest.description || '' }, plug));
  }
  return { omni: true, live: !!doc.daemonRunning, limitsAvailable: Array.isArray(limits), providers: out, usage24h };
}

// A manual check bypasses Omni's limits cache for just this account. This does not start a turn.
export async function ping(omniHome, account, plugin) {
  const start = Date.now();
  await ensureDaemon(omniHome);
  const plugins = await ask(omniHome, '_omni/plugins/list');
  const p = plugins.find((x) => x.manifest?.id === plugin);
  if (!p?.health?.ready) return { ok: false, message: 'Provider unavailable', ms: Date.now() - start };
  const hasLimits = p.manifest.capabilities?.limits !== false;
  const params = { accountId: account };
  const [auth, limits] = await Promise.all([
    ask(omniHome, '_omni/auth/status', params),
    hasLimits ? ask(omniHome, '_omni/limits/get', { ...params, force: true }, 25000) : null,
  ]);
  const row = limits?.find((l) => l.accountId === account);
  const signedIn = auth?.status === 'authenticated' || row?.authenticated;
  const exhausted = row?.meters?.some((m) => !m.isOverage && m.state !== 'disabled' && m.usedRatio >= 1 && m.scope?.type === 'account');
  const problem = row?.error || (hasLimits && !row) ? 'Couldn’t read live limits'
    : !signedIn ? 'Sign in again' : exhausted ? 'Account limit reached' : '';
  return { ok: !problem, message: problem || (hasLimits ? 'Sign-in and limits checked' : 'Sign-in checked'), ms: Date.now() - start };
}

// The older shape, one row per provider, for code that only asks "is anything signed in".
export async function providers(omniHome) {
  const o = await overview(omniHome);
  return o.providers.filter((p) => p.known).map((p) => ({ ...p, omni: o.omni, authenticated: p.accounts.some((a) => a.connected), accounts: p.accounts.map((a) => ({ id: a.id, label: a.label, status: a.connected ? 'authenticated' : 'unauthenticated' })) }));
}

// A new, empty account for one provider. Several accounts of the same provider sit side by side.
export async function createAccount(plugin, label, omniHome) {
  if (!/^[a-z0-9][a-z0-9-]{0,40}$/.test(String(plugin || ''))) throw new HttpError(400, 'invalid_input', 'No such provider.');
  const list = await json(['account', 'list'], { omniHome });
  const taken = new Set(list.map((a) => a.id));
  const stem = shortOf(plugin);
  // An account named after a model family ("claude") would take that family's routing over, so
  // those are numbered from the first: claude1, claude2. Ones made before keep their names.
  let n = FAMILY_OF.has(stem) ? 1 : 0;
  let id = n ? `${stem}${n}` : stem;
  while (taken.has(id) || FAMILY_OF.has(id)) { n = Math.max(n + 1, 2); id = `${stem}${n}`; }
  const r = await omni(['account', 'create', id, '--plugin', plugin, '--label', String(label || id).slice(0, 60)], { omniHome });
  if (!r.ok) throw new HttpError(502, 'omni_failed', `Omni could not make that account: ${(r.stderr || r.stdout).trim().split('\n').pop()}`);
  return id;
}

export async function deleteAccount(account, omniHome) {
  if (!ACCOUNT.test(String(account || ''))) throw new HttpError(400, 'invalid_input', 'No such account.');
  await omni(['auth', 'logout', account], { omniHome }).catch(() => {});
  const r = await omni(['account', 'delete', account], { omniHome });
  if (!r.ok) throw new HttpError(502, 'omni_failed', `Omni could not remove that account: ${(r.stderr || r.stdout).trim().split('\n').pop()}`);
  return { ok: true };
}

// The ways to connect a provider, for the page to choose from: whose account or key, and how. One that runs
// models on this computer goes last: a Home on a server has none.
export const waysOf = (methods) => (methods || []).filter((m) => m?.methodId && m.label).map((m) => ({ slot: m.slot || '', method: m.methodId, name: String(m.label).slice(0, 60) }))
  .sort((a, b) => (a.method === 'local') - (b.method === 'local'));

// The sign-in methods a plugin offers: [{ slot, methodId, kind, label }].
export async function authMethods(plugin, omniHome) {
  const list = await json(['plugin', 'list'], { omniHome }).catch(() => []);
  return (list.find((p) => p.manifest?.id === plugin)?.authMethods || []).map((m) => ({ slot: m.slot, method: m.methodId, kind: m.kind, label: m.label }));
}

const FIELD = /^[A-Za-z_]\w{0,40}$/;
// What a step looks like to the browser. Only what it needs. Where a provider sends the browser on their own computer is
// said only to an app that listens there (`listens`).
function step(account, s, listens = false) {
  if (s.kind === 'done') return { account, kind: 'done', status: s.status, message: s.message || '' };
  if (s.kind === 'form') {
    return {
      account, kind: 'form', id: s.step_id, title: s.title || '',
      fields: (s.fields || []).filter((f) => FIELD.test(f.name || '')).map((f) => ({ name: f.name, label: f.label || f.name, placeholder: f.placeholder || '', secret: f.kind === 'secret', required: f.required !== false })),
    };
  }
  return {
    account, kind: s.kind, id: s.step_id, title: s.title || '', description: s.description || '',
    url: s.authorize_url || s.verification_uri || null, userCode: s.user_code || null,
    paste: s.kind === 'oauth', codeOnly: s.callback?.mode === 'paste_code', prompt: s.callback?.paste_prompt || s.callback?.prompt || '', every: s.poll_interval_ms || 2000,
    listen: (listens && listenFor(s)) || undefined,
  };
}

// Starts signing one account in. `method` is one of the plugin's own; with none given it is the
// browser sign-in the provider is known for, or the first one the plugin lists.
export async function signIn(account, { plugin, method, slot, omniHome, listens } = {}) {
  if (!ACCOUNT.test(String(account || ''))) throw new HttpError(400, 'invalid_input', 'No such account.');
  await ensureDaemon(omniHome);
  const known = PROVIDERS.find((p) => p.plugin === plugin);
  let want = /^[a-z_]{2,20}$/.test(String(method || '')) ? method : known?.method;
  const args = ['auth', 'start', account];
  if (!want) {
    const all = await authMethods(plugin, omniHome);
    const first = all.find((m) => m.method !== 'local') || all[0];      // models on this computer only when chosen: a server has none
    if (!first) throw new HttpError(502, 'omni_failed', 'That provider offers no way to sign in here.');
    want = first.method;
    if (first.slot) args.push('--slot', first.slot);
  } else if (slot && /^[a-z0-9_-]{1,30}$/.test(slot)) args.push('--slot', slot);
  return step(account, await json([...args, '--method', want], { omniHome, timeout: 45000 }), listens);
}

const ACCOUNT = /^[A-Za-z0-9][\w.-]{0,63}$/;
const STEP = /^[\w.:-]{1,160}$/;
export async function signInNext({ account, id, code, fields, poll, cancel, omniHome }) {
  if (!ACCOUNT.test(String(account || '')) || !STEP.test(String(id || ''))) throw new HttpError(400, 'invalid_input', 'That sign-in is not one Beetle started.');
  const args = ['auth', 'submit', account, '--step', id];
  if (cancel) args.push('--cancel');
  else if (poll) args.push('--poll');
  else if (fields && typeof fields === 'object') {
    const payload = {};
    for (const [k, v] of Object.entries(fields)) if (FIELD.test(k) && typeof v === 'string' && v.trim() && v.length <= 4000) payload[k] = v.trim();
    if (!Object.keys(payload).length) throw new HttpError(400, 'invalid_input', 'Fill the field in first.');
    args.push('--payload', JSON.stringify(payload));
  } else {
    const text = String(code || '').trim();
    if (!text) throw new HttpError(400, 'invalid_input', 'Paste the code or the address your browser ended up at.');
    args.push(/^https?:\/\//.test(text) ? '--url' : '--code', text);
  }
  // Antigravity checks a pasted code with Google before it answers, which can take a while.
  try { return step(account, await json(args, { omniHome, timeout: 75000 })); } catch (err) {
    // One link takes one code: after a refused code, or a long wait, the sign-in has to start again.
    if (cancel || poll) throw err;
    if (/did not accept that code|invalid_grant|token exchange failed/i.test(err.message)) throw new HttpError(400, 'sign_in_over', 'Google did not accept that code.', 'Get a new link and paste the code it gives you.');
    if (/sign-in has ended|session expired|start sign-in again|missing active/i.test(err.message)) throw new HttpError(400, 'sign_in_over', 'That sign-in has ended.', 'Get a new link and paste the code it gives you.');
    throw err;
  }
}

// ---------- models ----------

export async function models(omniHome) {
  const exe = await bin();
  if (!exe) return null;
  const r = await omni(['models', '--json'], { omniHome, timeout: 30000 });
  const rows = tryJson(r.stdout);
  if (!Array.isArray(rows)) return null;
  const seen = new Set();
  const out = [];
  for (const m of rows) {
    const p = PROVIDERS.find((x) => x.plugin === m.pluginId);
    const c = m.canonical || {};
    const canonical = c.canonicalId || (c.family && c.name ? `${c.family}/${c.name}` : '');
    // The address is omni's own target, account/model: it runs as written, on that account. The canonical id (claude/opus/5.5) is kept only to recognise it:
    // it changes when a sign-in adds versions, and omni hands it to the provider wrongly.
    const address = m.spec || (m.accountId && m.model?.id ? `${m.accountId}/${m.model.id}` : canonical);
    if (!address || seen.has(address)) continue;
    seen.add(address);
    out.push({ provider: p?.id || shortOf(m.pluginId || ''), plugin: m.pluginId, account: m.accountId || '', accountLabel: m.accountLabel || '', name: String(c.name || address.split('/').pop()).replace(/[^\w-]/g, '-'), address, canonical, label: m.model?.name || address,
      efforts: m.model?.efforts, supportsThinking: m.model?.supportsThinking, supportsFastMode: m.model?.supportsFastMode,
      effectiveEfforts: Object.fromEntries((m.model?.effortMap || []).map((x) => [x.requested, x.effective])) });
  }
  return out;
}

// ---------- routing: what each kind of work runs on ----------
//
// omni reads a category entry like "claude/opus/latest/medium/fast" as the exact target
// "<account>/<model>" whenever an account is called "claude", before it reads it as a model
// family (parse_explicit_account_target in omni's routing.rs). Beetle used to call a Home's first
// Claude account "claude", so there every Claude entry named a model Claude Code does not have,
// and omni fell over to the next provider. createAccount no longer makes such names; on Homes that
// have one, those entries are spelt with another name of the same family (anthropic/…), which
// omni reads exactly as it would have read claude/….
//
// Saving omni's routing.json freezes it: omni uses the lists it ships with only while there is
// no file. So omni's own record of those lists (upstreamSnapshot) is left as it is, and every list
// nobody but Beetle changed is taken again from the installed omni's own each time a daemon is
// looked at, then respelt. An omni upgrade still brings its new lists, and a later
// `omni route sync` still merges against the right base.

// One entry as a Home with these accounts should spell it: one that starts with the id of an
// account called after a model family is spelt with another name of that family.
const word = (entry) => String(entry).split('/')[0];
function respeller(accountIds) {
  const taken = new Set(accountIds);
  return (entry) => {
    const names = taken.has(word(entry)) && FAMILY_OF.get(word(entry).toLowerCase());
    const other = names && names.find((w) => !taken.has(w));
    return other ? other + String(entry).slice(word(entry).length) : entry;
  };
}
// Whether a routing has entries that an account's name takes over: ones fixRouting respells.
function misspelt(cfg, accountIds) {
  const respell = respeller(accountIds);
  return Object.values(cfg?.categories || {}).some((cat) => cat.maintained !== false && (cat.models || []).some((x) => respell(x) !== x));
}

// The editor and automatic repairs agree on which categories still follow Omni's defaults.
export function defaultCategory(cat, base) {
  const plain = (list = []) => JSON.stringify([...new Set(list.map((x) => {
    const names = FAMILY_OF.get(word(x).toLowerCase());
    return names ? names[0] + String(x).slice(word(x).length) : String(x);
  }))]);
  return !!cat && cat.maintained !== false && !!base && cat.label === base.label && cat.description === base.description && plain(cat.models) === plain(base.models);
}

// The routing a Home should have, from what its daemon has now, the ids of its accounts, and the
// routing the installed omni ships with (only for a Home that has a routing.json). Null when it is
// right as it is.
export function fixRouting(cfg, accountIds, shipped = null) {
  if (!cfg?.categories) return null;
  const respell = respeller(accountIds);
  const fix = (list = []) => {
    const out = list.map(respell);
    return out.some((x, i) => x !== list[i]) ? [...new Set(out)] : list;
  };
  // omni's daemon and its command line write the same thing with keys in a different order.
  const same = (a, b) => JSON.stringify(a, sorted) === JSON.stringify(b, sorted);
  const next = structuredClone(cfg);
  const take = (id, cat) => {
    next.categories[id] = structuredClone(cat);
    (next.upstreamSnapshot ||= {})[id] = structuredClone(cat);
  };
  if (shipped?.categories && !next.lastSyncedAt) {
    let took = false;
    for (const [id, cat] of Object.entries(shipped.categories)) {
      const base = next.upstreamSnapshot?.[id];
      const newer = base ? !same(base, cat) && defaultCategory(next.categories[id], base) : !next.categories[id];
      if (newer) { take(id, cat); took = true; }
    }
    if (took && shipped.upstreamRevision) next.upstreamRevision = shipped.upstreamRevision;
  }
  // After an `omni route sync`, a list whose only change was this respelling counts as one someone
  // changed: omni kept it and set upstream's aside. It takes upstream's, as an unchanged list does.
  for (const [id, up] of Object.entries(next.upstreamConflicts || {})) {
    if (!defaultCategory(next.categories[id], next.upstreamSnapshot?.[id])) continue;
    take(id, up);
    delete next.upstreamConflicts[id];
  }
  // User-authored lists may intentionally pin an old account named "claude".
  for (const cat of Object.values(next.categories)) if (cat.maintained !== false) cat.models = fix(cat.models);
  return same(next, cfg) ? null : next;
}
const sorted = (k, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : v);

// The routing the installed omni ships with: what it uses while a Home has no routing.json. Read
// from an empty scratch home, once for each version of omni.
let shippedOnce = null;
async function shipped() {
  const exe = await bin();
  if (!exe) return null;
  const v = await version();
  if (shippedOnce && shippedOnce.v === v) return shippedOnce.lists;
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-omni-'));
  try {
    const cfg = tryJson((await run(exe, ['--home', scratch, 'route', 'show', '--json'], { timeout: 20000 })).stdout);
    if (!cfg?.categories) return null;
    shippedOnce = { v, lists: { categories: cfg.categories, upstreamRevision: cfg.upstreamRevision || null } };
    return shippedOnce.lists;
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }
}

// The newest lists omni's makers publish. An installed omni knows only the ones it was built with,
// and takes newer ones when `omni route sync` asks for them; nothing asks by itself. Beetle reads the
// same public file, says so when it is newer, and takes it when someone chooses to (home-routing.js).
const PUBLISHED = 'https://omni.teamofsilicons.com/categories.json';
const later = (a, b) => {
  const [x, y] = [a, b].map((r) => String(r || '').split(/\D+/).filter(Boolean).map(Number));
  for (let i = 0; i < Math.max(x.length, y.length); i += 1) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return false;
};
export { later as newerRevision };
// Only what a list may hold is taken from it: ids, plain words and model names.
export function readDefaults(data) {
  if (!data || !/^[\w.-]{1,40}$/.test(String(data.revision || '')) || !Array.isArray(data.categories)) return null;
  const categories = {};
  for (const c of data.categories.slice(0, 64)) {
    const models = Array.isArray(c?.models) ? c.models : [];
    if (!/^[a-z][\w-]{0,63}$/.test(String(c?.id || '')) || Object.hasOwn(Object.prototype, c.id) || !models.length || models.length > 64
      || !models.every((m) => typeof m === 'string' && /^[a-z][\w.-]*(\/[\w.*<>=-]+){1,4}$/i.test(m))) continue;
    categories[c.id] = { id: c.id, label: String(c.label || c.id).slice(0, 60), description: String(c.description || '').slice(0, 300), models: [...new Set(models)], maintained: true };
  }
  return Object.keys(categories).length ? { revision: String(data.revision), categories } : null;
}
let published = null;                            // { until, value, asking }
export async function latestDefaults() {
  if (published && (published.asking || published.until > Date.now())) return published.asking || published.value;
  const kept = published?.value || null;
  const asking = (async () => {
    const [r, own] = await Promise.all([api(PUBLISHED, { timeout: 8000 }), shipped().catch(() => null)]);
    const from = r.ok ? readDefaults(r.data) : null;
    const mine = own?.upstreamRevision ? { revision: own.upstreamRevision, categories: own.categories } : null;
    const value = [from, mine, kept].filter(Boolean).reduce((best, x) => (!best || later(x.revision, best.revision) ? x : best), null);
    published = { until: Date.now() + (from ? 3600e3 : 300e3), value };
    return value;
  })();
  published = { ...published, asking };
  return asking;
}

// Puts one Home's routing right (fixRouting) through its running daemon: when Beetle finds it up
// (ensureDaemon), and when an account is added or removed (`force`). A Home whose daemon is not
// running is done when it next starts: never start one for this. Each daemon is looked at once.
const settling = new Map();
// Serialise read/modify/write of a Home's complete config, including automatic repairs.
const edits = new Map();
function edit(omniHome, fn) {
  const work = (edits.get(omniHome) || Promise.resolve()).catch(() => {}).then(fn).finally(() => {
    if (edits.get(omniHome) === work) edits.delete(omniHome);
  });
  edits.set(omniHome, work);
  return work;
}
export const routing = (omniHome) => ask(omniHome, '_omni/routing/get');
export const accountIds = async (dir) => new Set((await ask(dir, '_omni/accounts/list')).map((a) => a.id));
export function changeRouting(omniHome, change, onSaved) {
  return edit(omniHome, async () => {
    const [cfg, accounts] = await Promise.all([routing(omniHome), ask(omniHome, '_omni/accounts/list')]);
    // A settings-only change must not freeze Omni's upstream defaults.
    let saved = cfg;
    if (change(cfg) !== false) {
      const next = fixRouting(cfg, accounts.map((a) => a.id)) || cfg;
      saved = await ask(omniHome, '_omni/routing/update', { config: next });
    }
    onSaved?.();
    return saved;
  });
}
export async function settleRouting(omniHome, { force = false } = {}) {
  if (!omniHome) return false;
  const home = await homeAgent(omniHome, { start: false }).catch(() => null);
  if (!home) return false;                       // done when its daemon next starts (ensureDaemon)
  const pid = String((await home.read(path.join(omniHome, 'daemon.pid')).catch(() => null)) || '').trim();
  const last = settling.get(omniHome);
  if (last && !force && last.pid === pid) return last.run;
  const run = edit(omniHome, async () => {
    if (!(await homeListening(omniHome))) throw new Error('Omni is not running.');
    const [accounts, cfg] = await Promise.all([ask(omniHome, '_omni/accounts/list'), ask(omniHome, '_omni/routing/get')]);
    const ids = (Array.isArray(accounts) ? accounts : []).map((a) => a.id);
    const lists = (await home.exists(path.join(omniHome, 'routing.json')).catch(() => false)) && !cfg?.lastSyncedAt ? await shipped() : null;
    const next = fixRouting(cfg, ids, lists);
    // What ran on this routing may have gone to another provider: owed before it is put right, so
    // nothing in between can lose it.
    if (misspelt(cfg, ids)) owe(omniHome);
    if (next) await ask(omniHome, '_omni/routing/update', { config: next });
    return !!next;
  }).catch(() => {
    if (settling.get(omniHome)?.run === run) settling.delete(omniHome);    // tried again next time
    return false;
  });
  settling.set(omniHome, { pid, run });
  return run;
}

// A conversation that failed over while its route named an account where it meant a model family
// stays where it went: omni reads a route again only when a turn fails. So once a Home's routing
// is put right, each conversation on a kind of work that would now run on another model is sent
// along its route again (it keeps everything said in it). One in the middle of a turn waits for the
// next look. Beetle's record of the Home keeps what is owed (moveBack: "all", then the ids still
// waiting), then "done": it is done once. One that fails over later for its own reasons is moved back by
// its silicon's runner, between two turns (beetle_runner.py, settle).
const note = (omniHome, change) => records.changeHomeNamed(records.homeNameOf(omniHome), change);
function owe(omniHome) {
  if (records.homeAt(omniHome)?.moveBack === undefined) note(omniHome, { moveBack: 'all' });
}
const moving = new Map();
function moveBack(omniHome) {
  if (!moving.has(omniHome)) {
    const run = (async () => {
      const owed = records.homeAt(omniHome)?.moveBack;
      if (owed !== 'all' && !Array.isArray(owed)) return;
      const [accounts, cfg] = await Promise.all([ask(omniHome, '_omni/accounts/list'), ask(omniHome, '_omni/routing/get')]);
      if (misspelt(cfg, (Array.isArray(accounts) ? accounts : []).map((a) => a.id))) return;     // not put right yet
      const kinds = new Set(Object.keys(cfg?.categories || {}));
      const due = (x) => x.activeTarget && (owed === 'all' || owed.includes(x.sessionId))
        && (x.routeChain || []).some((sel) => kinds.has(String(sel).replace(/^(category:|@)/, '').trim().toLowerCase()));
      const look = async () => [].concat(await ask(omniHome, '_omni/sessions/list')).filter((x) => x && due(x));
      // Where a conversation's route would start now: its first place that has not run out, with the
      // effort and speed it has (omni keeps those when it moves one).
      const firsts = new Map();
      const first = (x) => {
        const { effort, fastMode } = x.activeTarget;
        const key = JSON.stringify([x.routeChain, effort || null, !!fastMode]);
        if (!firsts.has(key)) {
          firsts.set(key, ask(omniHome, '_omni/routing/resolve', { selectors: x.routeChain, ...(effort ? { effort } : {}), fastMode: !!fastMode })
            .then((r) => (r?.candidates || []).find((c) => c.healthy !== false) || null));
        }
        return firsts.get(key);
      };
      // A daemon's first look at the routes waits on every provider's usage, so they are read first,
      // and the conversations looked at again right before they move, busy as they are then.
      await Promise.all((await look()).map(first));
      const left = [];
      for (const x of await look()) {
        const to = await first(x);
        if (!to || to.model === x.activeTarget.model) continue;   // already on that model (on this account or another)
        if (x.busy) { left.push(x.sessionId); continue; }
        await ask(omniHome, 'session/set_config_option', { sessionId: x.sessionId, configId: 'route', value: JSON.stringify(x.routeChain) })
          .catch(() => left.push(x.sessionId));
      }
      note(omniHome, { moveBack: left.length ? left : 'done' });
    })().catch(() => {}).finally(() => moving.delete(omniHome));    // owed still: tried again next time
    moving.set(omniHome, run);
  }
  return moving.get(omniHome);
}

// What omni would run these selectors on now, best first. Only a look: it moves no round-robin.
export const resolve = (omniHome, selectors, options = {}) => ask(omniHome, '_omni/routing/resolve', { selectors, ...options });
// Every conversation the Home's omni holds: its title, what it runs on now, and its route.
export const sessions = (omniHome) => ask(omniHome, '_omni/sessions/list');

// A Home test is a separate ACP session, with its own empty working directory, no MCP servers,
// no permission grants, and a single pinned target. The client never supplies an Omni session id.
export async function openTest(omniHome, key, address) {
  await ensureDaemon(omniHome);
  const cwd = path.join(omniHome, 'cwd', 'beetle-test-' + key);
  const agent = await homeAgent(omniHome);
  await agent.mkdir(cwd, 0o700);
  let sessionId;
  try {
    ({ sessionId } = await ask(omniHome, 'session/new', { cwd, mcpServers: [] }, 30000));
    if (!sessionId) throw new Error('No test session.');
    const set = (configId, value) => ask(omniHome, 'session/set_config_option', { sessionId, configId, value }, 20000);
    await set('model', address);
    const { configOptions } = await set('permission_mode', 'deny_all');
    const option = (id) => configOptions.find((x) => x.id === id)?.currentValue;
    if (option('model') !== address || option('permission_mode') !== 'deny_all') throw new Error('Could not pin the test model.');
    return { sessionId, cwd };
  } catch (e) {
    await closeTest(omniHome, { sessionId, cwd }).catch(() => {});
    throw e;
  }
}
export const promptTest = (dir, { sessionId }, text) => ask(dir, 'session/prompt', { sessionId, prompt: [{ type: 'text', text }] }, 90000);
export async function closeTest(dir, { sessionId, cwd }, busy = false) {
  if (sessionId && busy) await ask(dir, 'session/cancel', { sessionId }, 1500).catch(() => {});
  if (sessionId) await ask(dir, '_omni/sessions/delete', { sessionId });
  const agent = await homeAgent(dir, { start: false });
  await agent?.remove(cwd, true);
}
