// Where a Home's processes run, and the only way Beetle reaches into a Home.
//
// Each Home has one agent (runner/beetle_home.py) and one runner per running silicon
// (runner/beetle_runner.py). Beetle talks to both over their stdin and stdout only:
//   - the agent does everything Beetle needs inside the Home: omni's commands and socket, the
//     silicon apps' commands, and reading and writing the Home's files;
//   - a runner gets its silicon's key and Beetle's tings on stdin, and reports what it does on stdout.
//
// Isolated (BEETLE_ISOLATE=1, a server): each Home is a Linux user of its own (bh-…), and every one
// of its processes runs as that user in a sandbox with its own network, started by the root helper
// deploy/beetle-home through `sudo -n`. One Home can't see another, Beetle's data or Beetle's
// environment. Local (a laptop, dev mode): the same agent and runners, started directly as you, with
// no walls between Homes.
//
// Whatever an agent or runner answers is the Home's word, not Beetle's: it is read as untrusted input.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { config, pathEnv } from './config.js';
import * as records from './records.js';
import { HttpError, eachLine, plainEnv, run, tryJson } from './util.js';

export const isolated = config.isolate;
export const homeDirOf = (carbon) => path.join(config.dataDir, 'homes', records.safe(carbon));
const AGENT = path.join(config.root, 'runner', 'beetle_home.py');
const RUNNER = path.join(config.root, 'runner', 'beetle_runner.py');
// By its full path: Beetle's own PATH starts with the shared tools' folders, where store apps go.
const SUDO = '/usr/bin/sudo';

// What a process Beetle starts on a laptop gets: Beetle's environment without its own settings.
export function cleanEnv(extra = {}) {
  return { ...plainEnv(), PATH: pathEnv(), PYTHONUNBUFFERED: '1', ...extra };
}

// How much Beetle reads from a Home's processes before it stops them (see eachLine). The agent's
// answers carry files (16 MB at most, sent escaped) and command output; it sends none longer than
// 24 MB itself.
export const AGENT_LINES = { maxLine: 32 << 20, maxRate: 256 << 20 };
export const RUNNER_LINES = { maxLine: 4 << 20, maxRate: 64 << 20 };
export const LOG_LINES = { maxLine: 16000, maxRate: 64 << 20, cut: true };

// ---------- the root helper ----------

async function helper(args, { timeout = 60000 } = {}) {
  const r = await run(SUDO, ['-n', config.helper, ...args], { timeout });
  if (!r.ok) {
    const why = (r.stderr || r.stdout || `exit ${r.code}`).split('\n').filter(Boolean).pop() || 'no reason given';
    throw new HttpError(500, 'sandbox_failed', `The Home's sandbox could not ${args[0]}: ${why.replace(/^beetle-home:\s*/, '')}`);
  }
  return tryJson(r.stdout, {}) || {};
}

// The Home's Linux user: bh- and the carbon's handle, numbered when two would be the same. Kept in
// Beetle's record of the Home, so it never changes.
const userStem = (carbon) => `bh-${String(carbon).replace(/^c:/, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24).replace(/-+$/, '') || 'home'}`;
export function userOf(carbon) {
  const rec = records.home(carbon);
  if (rec?.user) return rec.user;
  const taken = new Set(records.homes().map((h) => h.user).filter(Boolean));
  const stem = userStem(carbon);
  let user = stem;
  for (let n = 2; taken.has(user); n += 1) user = `${stem}-${n}`;
  records.changeHome(carbon, { user });
  return user;
}

// Files the helper left with their owner when it handed a folder to a Home: each has another name,
// perhaps outside the Home, so giving it away could give that away too. Someone should look.
function warnKept(carbon, kept) {
  if (!Array.isArray(kept) || !kept.length) return;
  console.warn(`[beetle] ${kept.length} hard-linked file(s) in ${carbon}'s Home were not handed to it (another name may be outside the Home): ${JSON.stringify(kept.slice(0, 5))}${kept.length > 5 ? ' …' : ''}`);
}

// The Home's folder exists and belongs to its user, with its slice and network. Once per run of
// Beetle (and again after a failure).
const ensured = new Map();
export function ensureHome(carbon) {
  if (!ensured.has(carbon)) {
    const p = (async () => {
      if (!isolated) { fs.mkdirSync(homeDirOf(carbon), { recursive: true, mode: 0o700 }); return; }
      // An organization's may use more than one person's, and never more than root wrote down for this host (`held` says so).
      const made = await helper(['ensure', userOf(carbon), records.safe(carbon), ...(String(carbon).startsWith('org:') ? [config.orgHome.memory, config.orgHome.cpu] : [])]);
      warnKept(carbon, made.kept);
      if (made.held) console.warn(`[beetle] ${carbon}'s Home asks for more than this host gives one (/etc/beetle/home.conf): ${made.held.join('; ')}.`);
      records.changeHome(carbon, { walled: true });
      await ownLimits(carbon).catch((e) => console.error(`[beetle] ${carbon}'s Home has the usual limits: ${e.message}`));
    })();
    ensured.set(carbon, p);
    p.catch(() => ensured.delete(carbon));
  }
  return ensured.get(carbon);
}

// The memory and processor a Home may use, when its record says something else than what it usually gets (the admin panel
// sets it, admin-actions.js). The helper takes nothing above the ceiling root wrote down for it.
async function ownLimits(carbon) {
  const { memory, cpu } = records.home(carbon)?.limits || {};
  if (memory || cpu) await helper(['limit', userOf(carbon), records.safe(carbon), memory || 'usual', cpu || 'usual']);
}
// Its limits are others now: the usual ones again, and then its own. Throws when the host doesn't take them.
export async function limit(carbon) {
  ensured.delete(carbon);
  await ensureHome(carbon);
  await ownLimits(carbon);
}

// A folder from before Homes (data/silicons/<handle>) handed to its Home's user.
export async function adopt(carbon, dir) {
  if (isolated) warnKept(carbon, (await helper(['adopt', userOf(carbon), records.safe(carbon), dir])).kept);
}

// A silicon's folder moved to Beetle's trash as `name`.
export async function trash(carbon, dir, name) {
  if (isolated) return helper(['trash', userOf(carbon), records.safe(carbon), dir, name]);
  fs.mkdirSync(path.join(config.dataDir, 'trash'), { recursive: true, mode: 0o700 });
  fs.renameSync(dir, path.join(config.dataDir, 'trash', name));
  return { into: path.join(config.dataDir, 'trash', name) };
}

// A Home goes for good, with its folder, its network and its Linux user: only of an account that is being deleted, whose time
// to change their mind is over (trust-leave.js). The helper reads that for itself and refuses anything else.
export async function remove(carbon, uuid) {
  agents.get(carbon)?.stop();
  if (isolated) {
    await ensureHome(carbon);                        // one that was never walled in, or is half gone, is whole first
    await helper(['remove', userOf(carbon), records.safe(carbon), uuid], { timeout: 300000 });
  } else fs.rmSync(homeDirOf(carbon), { recursive: true, force: true, maxRetries: 3 });
  ensured.delete(carbon);
}

// Every unit a Beetle before this one left running is stopped as Beetle starts.
export async function reset() {
  if (isolated) return helper(['reset'], { timeout: 120000 });
  return null;
}

// ---------- the agent ----------

const agents = new Map();         // carbon -> Agent
const stopping = new Map();       // carbon -> its last agent's unit, still being stopped
const ON_DEATH = new Set();
export const onAgentDeath = (fn) => ON_DEATH.add(fn);

// No agent starts while Beetle, booting, is still handing Homes their folders (boot calls
// wallsReady when it is done): an agent sees only the folders its Home had when it started, so one
// started by an early request would miss a silicon's folder from before Homes.
let openWalls = null;
const walls = isolated ? new Promise((resolve) => { openWalls = resolve; }) : Promise.resolve();
export const wallsReady = () => openWalls?.();

class Agent {
  constructor(carbon) {
    this.carbon = carbon;
    this.dir = homeDirOf(carbon);
    this.pending = new Map();
    this.next = 0;
    this.dead = false;
    this.up = false;
    this.used = Date.now();
    this.ready = this.start();
    this.ready.catch(() => {});        // whoever asked for the agent hears why; nobody else has to
  }

  async start() {
    try {
      await walls;
      await stopping.get(this.carbon);       // the unit of the agent before it has the same name
      await ensureHome(this.carbon);
    } catch (e) {
      this.die(e);
      throw e;
    }
    const python = isolated ? config.sandboxPython : config.python;
    const child = isolated
      ? spawn(SUDO, ['-n', config.helper, 'run', userOf(this.carbon), records.safe(this.carbon), 'agent', 'agent', '--cwd', this.dir, '--', python, '-I', '-u', AGENT], { stdio: ['pipe', 'pipe', 'pipe'] })
      : spawn(python, ['-u', AGENT], { cwd: this.dir, env: cleanEnv(), stdio: ['pipe', 'pipe', 'pipe'] });
    this.child = child;
    const said = [];
    const tooMuch = (why) => {
      console.error(`[beetle] ${this.carbon}'s Home was stopped: ${why}.`);
      this.die(new Error(why));
    };
    eachLine(child.stderr, (line) => {
      said.push(line);
      if (said.length > 20) said.shift();
      console.error(`[home ${this.carbon}] ${line}`);
    }, { ...LOG_LINES, onTooMuch: tooMuch });
    const hello = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('it did not start in time')), 30000);
      this.greeted = (h) => { clearTimeout(timer); resolve(h); };
      this.failed = (e) => { clearTimeout(timer); reject(e); };
    });
    eachLine(child.stdout, (line) => this.onLine(line), { ...AGENT_LINES, onTooMuch: tooMuch });
    child.on('error', (e) => this.die(e));
    child.on('exit', (code, signal) => this.die(new Error(said.slice(-3).join(' ') || `it exited (${signal || code})`)));
    child.stdin.on('error', () => {});
    try {
      this.hello = await hello;
    } catch (e) {
      this.die(e);
      throw new HttpError(503, 'home_unavailable', `${this.carbon}'s Home did not start: ${e.message}`);
    }
    this.up = true;
    return this;
  }

  onLine(line) {
    const msg = tryJson(line, null);
    if (!msg || typeof msg !== 'object') return;
    if (msg.hello) { this.greeted?.(msg.hello); return; }
    const p = this.pending.get(msg.id);
    if (!p) return;
    this.pending.delete(msg.id);
    clearTimeout(p.timer);
    if (msg.ok) p.resolve(msg.result); else p.reject(new Error(String(msg.error || 'the Home refused')));
  }

  // Its end. A process still running (it did not start in time, or said too much) is ended too, and
  // its unit stopped before another agent of this Home starts: both would have the same name.
  die(err) {
    if (this.dead) return;
    const wasUp = this.up;
    this.dead = true;
    this.up = false;
    const c = this.child;
    if (c && c.exitCode === null && c.signalCode === null) {
      for (const s of [c.stdin, c.stdout, c.stderr]) { try { s.destroy(); } catch { /* gone already */ } }
      try { c.kill('SIGKILL'); } catch { /* gone already */ }
      if (isolated) {
        const carbon = this.carbon;
        const p = helper(['stop', userOf(carbon), records.safe(carbon), 'agent', 'agent'])
          .catch((e) => console.error(`[beetle] ${e.message}`))
          .finally(() => { if (stopping.get(carbon) === p) stopping.delete(carbon); });
        stopping.set(carbon, p);
      }
    }
    this.failed?.(err);
    for (const p of this.pending.values()) { clearTimeout(p.timer); p.reject(new Error(`${this.carbon}'s Home stopped: ${err.message}`)); }
    this.pending.clear();
    if (agents.get(this.carbon) === this) agents.delete(this.carbon);
    for (const fn of ON_DEATH) { try { fn(this.carbon, wasUp); } catch { /* one listener never stops the rest */ } }
  }

  call(op, params = {}, { timeout = 60000 } = {}) {
    if (this.dead) return Promise.reject(new Error(`${this.carbon}'s Home is not running.`));
    this.used = Date.now();
    const id = ++this.next;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error(`${this.carbon}'s Home did not answer ${op} in time.`)); }, timeout);
      this.pending.set(id, { resolve, reject, timer });
      this.child.stdin.write(`${JSON.stringify({ id, op, ...params })}\n`);
    });
  }

  // A command inside the Home, answered like util.run: never rejects, callers read `ok`.
  async run(argv, { cwd, env, input, timeout = 60000 } = {}) {
    try {
      const r = await this.call('run', { argv, cwd, env, input: input ?? null, timeout: timeout / 1000 }, { timeout: timeout + 15000 });
      return { ok: !!r.ok, code: r.code, stdout: String(r.stdout || '').trim(), stderr: String(r.stderr || '').trim(), missing: !!r.missing };
    } catch (e) {
      return { ok: false, code: -1, stdout: '', stderr: e.message, missing: false };
    }
  }

  // Files, read and written as the Home. A file that is not there, or is not a plain file, reads as null.
  async read(file, { max } = {}) { const r = await this.call('read', { path: file, ...(max ? { max } : {}) }); return r ? r.text : null; }
  async readJson(file) { const t = await this.read(file).catch(() => null); return t == null ? null : tryJson(t, null); }
  write(file, text, mode = 0o644) { return this.call('write', { path: file, text: String(text), mode }); }
  writeBytes(file, bytes, mode = 0o644) { return this.call('write', { path: file, base64: Buffer.from(bytes).toString('base64'), mode }, { timeout: 120000 }); }
  mkdir(dir, mode = 0o755) { return this.call('mkdir', { path: dir, mode }); }
  exists(file) { return this.call('exists', { path: file }); }
  stat(file, follow = true) { return this.call('stat', { path: file, follow }); }
  walk(dir) { return this.call('walk', { path: dir }); }
  realpath(file) { return this.call('realpath', { path: file }); }
  remove(file, recursive = false) { return this.call('remove', { path: file, recursive }); }
  rename(from, to) { return this.call('rename', { from, to }); }
  stop() { if (!this.dead) { try { this.child.stdin.write('{"op":"stop"}\n'); this.child.stdin.end(); } catch { /* gone already */ } } }
}

// The Home's agent, started if it isn't running.
export async function agent(carbon) {
  if (!carbon) throw new HttpError(500, 'no_home', 'That silicon has no Home.');
  let a = agents.get(carbon);
  if (!a || a.dead) {
    a = new Agent(carbon);
    agents.set(carbon, a);
  }
  return a.ready;
}
// The Home's agent only if it is already running: for looks that should never start a Home.
export function running(carbon) {
  const a = agents.get(carbon);
  return a && a.up && !a.dead ? a : null;
}
export const carbons = () => [...agents.keys()];
export function stopAll() {
  for (const a of agents.values()) a.stop();
}

// The Home an omni folder (data/homes/<home>/.omni) belongs to, by its record.
export function carbonOfOmni(omniHome) {
  return records.homeAt(omniHome)?.carbon || null;
}

// ---------- runners ----------

// Starts a silicon's runner in its Home. Answers the child process: write its key line first.
export function startRunner(carbon, handle, { file, cwd, fake = false, env = {} }) {
  if (!config.interpreter) throw new HttpError(503, 'no_interpreter', 'Silicon is not installed on this host.', 'Install it: silicon-apps install silicon --yes');
  const args = [RUNNER, file, '--interpreter', config.interpreter, '--stdio', ...(fake ? ['--fake'] : [])];
  if (isolated) {
    const extra = Object.entries(env).flatMap(([k, v]) => ['-e', `${k}=${v}`]);
    return spawn(SUDO, ['-n', config.helper, 'run', userOf(carbon), records.safe(carbon), 'silicon', handle, '--cwd', cwd, ...extra, '--', config.sandboxPython, '-I', '-u', ...args], { stdio: ['pipe', 'pipe', 'pipe'] });
  }
  return spawn(config.python, ['-u', ...args], { cwd, env: cleanEnv(env), stdio: ['pipe', 'pipe', 'pipe'] });
}

// Stops a runner that did not stop when asked.
export async function stopRunner(carbon, handle, child) {
  if (isolated) {
    await helper(['stop', userOf(carbon), records.safe(carbon), 'silicon', handle]).catch((e) => console.error(`[beetle] ${e.message}`));
  }
  try { child?.kill('SIGKILL'); } catch { /* gone already */ }
}
