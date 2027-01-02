// What the admin panel has to remember to answer "since when" and "how often": when somebody was last here, a silicon's
// last failures, when it last gave a sign of life, a Home's accounts as they last were. Kept in
// data/records/admin/known.json, so a restart of Beetle loses none of it.
//
// It only listens and looks. It never starts a Home, and it keeps no words of anybody: a failure is its kind and its time
// (admin-safe.js). Somebody who has nothing here any more (no Home, no silicon, no sign-in) is forgotten after 90 days.
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import * as auth from './auth.js';
import * as feed from './feed.js';
import * as home from './home.js';
import * as records from './records.js';
import * as sandbox from './sandbox.js';
import * as silicons from './silicons.js';
import * as sup from './supervisor.js';
import * as versions from './versions.js';
import * as whose from './admin-whose.js';
import { address } from './admin-settings.js';
import { kindOf, line, refOf } from './admin-safe.js';
import { now, readJson, writeJson } from './util.js';

const file = path.join(config.dataDir, 'records', 'admin', 'known.json');
const EVERY = 30e3;
const DAY = 86400e3;
const FORGET = 90 * DAY;
const KEEP = 60;                           // the last failures of one silicon

// { people: { id: { uuid, name, here, seen } }, silicons: { handle: { made, fails: [{ kind, at }], crashes: [at] } },
//   homes: { id: { at, accounts } }, disks: { id: { at, bytes } }, pushes: [{ at, build, commit, pushed }] }
const known = { people: {}, silicons: {}, homes: {}, disks: {}, pushes: [], ...(address ? readJson(file, {}) : {}) };
let dirty = false;
whose.bookIs(() => known.people);

export const pushes = () => known.pushes;
export const silicon = (handle) => ({ fails: known.silicons[handle]?.fails || [], crashes: known.silicons[handle]?.crashes || [], last: live.get(handle)?.last || null });
export const within = (list, ms) => list.filter((x) => Date.now() - Date.parse(typeof x === 'string' ? x : x.at) < ms);

// ---------- silicons ----------

const live = new Map();                    // handle -> { made, off, last, state }
const noteOf = (handle) => (known.silicons[handle] ||= { fails: [], crashes: [] });
function failed(handle, { error, cause, detail }) {
  if (cause === 'stopped') return;                 // it was working when it was stopped: the stop is told of by itself
  const n = noteOf(handle);
  n.fails.push({ kind: kindOf(detail || error), at: now() });
  if (n.fails.length > KEEP) n.fails.shift();
  dirty = true;
}
function onEvent(handle, e) {
  const w = live.get(handle);
  if (!w) return;
  if (/^turn\./.test(e.type) || e.type === 'doing') w.last = Date.now();
  if (e.type === 'turn.end' && e.entry?.error) failed(handle, e.entry);
  if (e.type !== 'status' || e.status.state === w.state) return;
  w.state = e.status.state;
  w.last = Date.now();
  if (w.state !== 'crashed') return;
  const n = noteOf(handle);
  n.crashes.push(now());
  if (n.crashes.length > KEEP) n.crashes.shift();
  const kind = kindOf(e.status.lastError) || 'stopped';
  n.fails.push({ kind: kind === 'other' ? 'stopped' : kind, at: now(), crash: true });
  if (n.fails.length > KEEP) n.fails.shift();
  dirty = true;
}
// supervisor.js forgets a removed silicon, and who listened to it. One made again with its name has another uuid.
function followSilicons() {
  const here = new Set();
  for (const s of silicons.all()) {
    here.add(s.handle);
    const made = s.uuid || s.createdAt;
    const w = live.get(s.handle);
    if (w?.made === made) continue;
    w?.off?.();
    // One made again with an old name is another silicon.
    if (known.silicons[s.handle]?.made && known.silicons[s.handle].made !== made) delete known.silicons[s.handle];
    noteOf(s.handle).made = made;
    const next = { made, last: null, state: sup.status(s.handle).state };
    live.set(s.handle, next);
    next.off = sup.subscribe(s.handle, (e) => { try { onEvent(s.handle, e); } catch { /* never in its way */ } });
  }
  for (const [h, w] of live) if (!here.has(h)) { w.off?.(); live.delete(h); delete known.silicons[h]; dirty = true; }
}

// ---------- people ----------

function followPeople() {
  const t = now();
  const everyone = whose.everyone();
  for (const p of everyone.values()) {
    const k = (known.people[p.id] ||= {});
    const here = feed.isThere(p.id);
    const first = p.signIns.map((s) => s.created_at || '').sort().at(-1) || null;
    const last = here ? t : [k.here, first].filter(Boolean).sort().at(-1) || null;
    if (k.uuid !== p.uuid || (p.name && k.name !== p.name) || k.here !== last) dirty = true;
    Object.assign(k, { uuid: p.uuid, name: p.name, here: last, seen: t });
  }
  for (const [id, k] of Object.entries(known.people)) if (Date.now() - Date.parse(k.seen || 0) > FORGET) { delete known.people[id]; delete known.homes[id]; delete known.disks[id]; dirty = true; }
}

// ---------- a Home's AI accounts ----------

const LOOKS = new Map();                   // id -> a look on its way
export const mayLook = (id) => config.fakeOmni || !!sandbox.running(id);
const full = (m) => m.used >= 1 || m.remaining === 0;
function accountsOf(id, board) {
  const unfinished = new Set(records.home(id)?.unfinished || []);
  const t = Date.now();
  return board.providers.flatMap((p) => p.accounts.map((a) => {
    const meters = (a.meters || []).map((m) => ({ label: line(m.label, 40), used: typeof m.used === 'number' ? Math.round(m.used * 100) / 100 : null, resets: m.resetAt || null, full: full(m) && !(Date.parse(m.resetAt || '') <= t) }));
    return {
      ref: refOf('ai', id, a.id), provider: line(p.name, 40), plan: line(a.plan, 40), since: a.since || null, meters,
      state: !a.connected ? (unfinished.has(a.id) ? 'unfinished' : 'signed_out') : meters.some((m) => m.full) ? 'limit' : 'connected',
      trouble: a.connected && a.error ? kindOf(a.error) : null,
    };
  }));
}
// { at, accounts, providers, work } as of now, or as they last were. `fresh`: waits for a look, a few seconds at most.
export async function accounts(id, { fresh = false, force = false } = {}) {
  if (fresh && mayLook(id)) {
    if (!LOOKS.has(id)) {
      LOOKS.set(id, home.view(id, { force }).then((b) => {
        known.homes[id] = { at: b.checkedAt, accounts: accountsOf(id, b), limits: b.limitsAvailable !== false, work: b.providers.filter((p) => p.usage).map((p) => ({ provider: line(p.name, 40), requests: p.usage.requests || 0, failed: p.usage.failed || 0, tokens: p.usage.tokens || 0 })).filter((u) => u.requests) };
        dirty = true;
      }).catch(() => {}).finally(() => LOOKS.delete(id)));
    }
    await Promise.race([LOOKS.get(id), new Promise((r) => { setTimeout(r, 6000).unref(); })]);
  }
  return known.homes[id] || null;
}
// The same as they last were, without asking anything.
export const lastAccounts = (id) => known.homes[id] || null;
// The id of an account a reference stands for, now.
export async function accountFor(id, ref) {
  const board = await home.view(id);
  for (const p of board.providers) for (const a of p.accounts) if (refOf('ai', id, a.id) === ref) return { id: a.id, provider: line(p.name, 40) };
  return null;
}
async function followHomes() {
  // A running Home's board is read every minute anyway (home.js): this takes what is there, two at a time.
  const queue = [...whose.everyone().values()].filter((p) => p.home && mayLook(p.id)).map((p) => p.id);
  const worker = async () => { while (queue.length) await accounts(queue.shift(), { fresh: true }); };
  await Promise.all([worker(), worker()]);
}

// ---------- how full a Home is ----------

const measuring = new Map();
export function disk(id) {
  const had = known.disks[id];
  const agent = sandbox.running(id);
  if (agent && !measuring.has(id) && (!had || Date.now() - Date.parse(had.at) > 10 * 60e3)) {
    // Asked inside the Home, as the Home: Beetle itself can't see into it.
    measuring.set(id, agent.run(['du', '-sk', sandbox.homeDirOf(id)], { timeout: 60000 }).then((r) => {
      const kb = Number(/^\s*(\d+)/.exec(r.stdout)?.[1]);
      if (Number.isFinite(kb)) { known.disks[id] = { at: now(), bytes: kb * 1024 }; dirty = true; }
    }).finally(() => measuring.delete(id)));
  }
  return { bytes: had?.bytes ?? null, at: had?.at || null, measuring: measuring.has(id) };
}

// ---------- which Beetle runs, since when ----------
// push.sh leaves /opt/beetle/pushed.json ({ commit, at }) after it put a Beetle there.
function notePush() {
  const build = versions.build();
  const was = known.pushes.at(-1);
  const pushed = readJson(path.join(config.root, 'pushed.json'), null);
  const commit = /^[0-9a-f]{7,40}$/.test(pushed?.commit || '') ? pushed.commit.slice(0, 12) : null;
  known.restarted = now();
  dirty = true;
  if (was?.build === build && (was.commit || null) === commit) return;
  known.pushes.push({ at: now(), build, commit });
  if (known.pushes.length > 20) known.pushes.shift();
}

// ---------- going on ----------

function keep() {
  if (!dirty) return;
  dirty = false;
  try { writeJson(file, known); } catch (e) { dirty = true; console.error(`[beetle] What the admin panel knows could not be kept: ${e.code || e.message}`); }
}
let timer = null;
let busy = false;
async function tick() {
  if (busy) return;
  busy = true;
  try { followSilicons(); followPeople(); await followHomes(); keep(); } catch (e) { console.error(`[beetle] The admin panel could not look around: ${e.message}`); } finally { busy = false; }
}
export const look = tick;
export function start() {
  if (!address || timer) return;
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  notePush();
  tick();
  timer = setInterval(tick, EVERY);
  timer.unref();
}
export function stop() { clearInterval(timer); timer = null; try { followPeople(); } catch { /* going down */ } keep(); }
