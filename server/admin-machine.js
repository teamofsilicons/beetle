// The machine Beetle runs on, for the admin panel's page of that name: how much of it is used, by how many, whether the
// services Beetle needs answer, which units failed, which versions of Beetle's apps are out there, what was put here last.
//
// It reads what anybody on the host may read (/proc, the disk, a control group's numbers) and asks systemd for names and
// states only. What can't be told on this kind of machine is left out, and the page says so.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { config } from './config.js';
import * as auth from './auth.js';
import * as push from './push.js';
import * as records from './records.js';
import * as sandbox from './sandbox.js';
import * as versions from './versions.js';
import * as watch from './admin-watch.js';
import * as whose from './admin-whose.js';
import { KINDS, iso, line } from './admin-safe.js';
import { organizationsApi, posthog } from './admin-settings.js';
import { api, readText, run } from './util.js';

const DAY = 86400e3;

// ---------- a Home's share ----------

// Its Linux user's number, by the host's own list.
let users = { at: 0, map: new Map() };
function uidOf(user) {
  if (Date.now() - users.at > 30e3) users = { at: Date.now(), map: new Map(readText('/etc/passwd').split('\n').map((l) => l.split(':')).filter((f) => f[0]?.startsWith('bh-')).map((f) => [f[0], Number(f[2])])) };
  return users.map.get(user) || null;
}
const GROUP = '/sys/fs/cgroup/beetle.slice/beetle-homes.slice';
const number = (text) => { const n = Number(String(text).trim()); return Number.isFinite(n) && String(text).trim() ? n : null; };
export function memoryIn(dir) {
  const used = number(readText(path.join(dir, 'memory.current')));
  if (used === null) return null;
  const kills = Number(/^oom_kill (\d+)/m.exec(readText(path.join(dir, 'memory.events')))?.[1] || 0);
  return { used, max: number(readText(path.join(dir, 'memory.max'))), kills };
}
export function homeMemory(user) {
  const uid = sandbox.isolated && user && uidOf(user);
  return uid ? memoryIn(path.join(GROUP, `beetle-homes-${uid}.slice`)) : null;
}

// What a Home gets unless it is set otherwise, and the most it can be given: root's word (/etc/beetle/home.conf).
const CONF = '/etc/beetle/home.conf';
export const bytes = (size) => { const m = /^(\d+)([KMGT]?)$/.exec(size || ''); return m ? Number(m[1]) * 1024 ** ' KMGT'.indexOf(m[2] || ' ') : null; };
// What a Home may use when nobody set anything for it. `id`: whose it is, as an organization's gets more than one person's.
export function usual(id = '', file = CONF) {
  const c = Object.fromEntries(readText(file).split('\n').map((l) => /^\s*([A-Z_]+)\s*=\s*(\S+)\s*$/.exec(l)).filter(Boolean).map((m) => [m[1], m[2]]));
  const memory = c.HOME_MEMORY_MAX || '1280M';
  const cpu = c.HOME_CPU || '100%';
  const own = whose.kindOf(id) === 'organization' ? config.orgHome : null;
  return { memory: own?.memory || memory, cpu: own?.cpu || cpu, memoryMost: c.HOME_MEMORY_CEILING || memory, cpuMost: c.HOME_CPU_CEILING || cpu };
}

// ---------- the host ----------

function memory() {
  const info = Object.fromEntries([...readText('/proc/meminfo').matchAll(/^(\w+):\s+(\d+) kB$/gm)].map((m) => [m[1], Number(m[2]) * 1024]));
  const total = info.MemTotal || os.totalmem();
  return { total, used: total - (info.MemAvailable ?? os.freemem()) };
}
function disk() {
  try { const s = fs.statfsSync(config.dataDir); return { total: s.blocks * s.bsize, used: (s.blocks - s.bfree) * s.bsize, free: s.bavail * s.bsize }; } catch { return null; }
}

const kept = new Map();                    // what -> { at, value }: nobody waits twice for the same look
async function keep(what, ms, fn) {
  const had = kept.get(what);
  if (had && Date.now() - had.at < ms) return had.value;
  const value = fn();
  kept.set(what, { at: Date.now(), value });
  return value;
}

// Units that failed: Beetle's own and the host's. A Home's unit is named by whose it is.
function units() {
  return keep('units', 30e3, async () => {
    const r = await run('/usr/bin/systemctl', ['list-units', '--state=failed', '--all', '--no-legend', '--plain', '--no-pager'], { timeout: 8000 });
    if (r.missing || (!r.ok && !r.stdout)) return null;
    const names = r.stdout.split('\n').map((l) => l.trim().split(/\s+/)[0]).filter((n) => /^[\w@.:\\-]+\.\w+$/.test(n || ''));
    const users = new Map(records.homes().map((h) => [uidOf(h.user), h.carbon]));
    return names.slice(0, 50).map((unit) => {
      const m = /^beetle-(home|si)-(\d+)(?:-([a-z0-9_-]+))?\.service$/.exec(unit);
      return m ? { unit: m[1] === 'home' ? 'A Home' : `si:${m[3]}`, home: users.get(Number(m[2])) || null } : { unit, home: null };
    });
  });
}

// The services Beetle leans on. Any answer below 500 is one: what is asked for is whether somebody is there.
const SERVICES = [
  ['Silicon Accounts', 'Signing in, and every silicon’s own sign-in', config.accountsApiUrl],
  ['Silicon DM', 'Chats', config.dmApiUrl],
  ['Silicon Ring', 'Calls', config.ringApiUrl],
  ['Silicon Apps', 'Installing and updating silicons’ apps', config.appsUrl],
  ['Silicon Organizations', 'Who may open this panel', organizationsApi],
  ['PostHog', 'Numbers', posthog.url],
];
function services() {
  return keep('services', 60e3, () => Promise.all(SERVICES.map(async ([name, why, url]) => {
    const began = Date.now();
    const at = (() => { try { return new URL('/healthz', url).href; } catch { return null; } })();
    const r = at ? await api(at, { timeout: 6000 }) : { status: 0 };
    return { name, why, ok: r.status > 0 && r.status < 500, status: r.status || null, ms: Date.now() - began, at: new Date().toISOString() };
  }))).then((list) => [...list, ...pushing()]);
}
// Google and Apple, who carry notices to phones: nobody is asked here, they refuse Beetle's key or not as it sends. Only
// where there is a key.
const pushing = () => [['Google', 'android', 'Android phones'], ['Apple', 'ios', 'iPhones']].filter(([, p]) => push.configured(p))
  .map(([name, p, where]) => ({ name, why: `Notices and calls on ${where}`, push: true, ok: push.enabled(p), status: null, ms: null, at: new Date().toISOString() }));

// Beetle's apps as they are on people's devices: how many of each version, and the newest there is.
function apps(rows) {
  const seen = new Map();
  for (const { x } of rows) for (const d of x.devices) {
    if (d.out || !d.system) continue;
    const key = `${d.system}|${d.version || ''}`;
    const e = seen.get(key) || { system: d.system, version: d.version, devices: 0, behind: !!d.behind };
    e.devices += 1;
    seen.set(key, e);
  }
  return [...seen.values()].sort((a, b) => a.system.localeCompare(b.system) || b.devices - a.devices);
}

export async function page(rows) {
  const silicons = rows.flatMap((r) => r.x.silicons);
  const fails = new Map();
  for (const s of silicons) for (const f of watch.within(watch.silicon(s.handle).fails, DAY)) { const e = fails.get(f.kind) || { kind: f.kind, words: KINDS[f.kind] || KINDS.other, times: 0, silicons: new Set() }; e.times += 1; e.silicons.add(s.handle); fails.set(f.kind, e); }
  const [failed, answering] = await Promise.all([units(), services()]);
  const homes = rows.map((r) => r.x.home);
  const all = sandbox.isolated ? memoryIn(GROUP) : null;
  return {
    at: new Date().toISOString(),
    counts: {
      people: rows.filter((r) => r.row.kind === 'person').length, organizations: rows.filter((r) => r.row.kind === 'organization').length, here: rows.filter((r) => r.row.here).length, signIns: auth.signIns().length,
      homes: homes.filter((h) => h.state !== 'none').length, homesRunning: homes.filter((h) => h.state === 'running').length, homesPaused: homes.filter((h) => h.state === 'paused').length,
      silicons: silicons.length, running: silicons.filter((s) => s.state === 'running').length, busy: silicons.filter((s) => s.busy).length, crashed: silicons.filter((s) => s.state === 'crashed').length,
    },
    memory: memory(), homes: all, disk: disk(), load: { now: os.loadavg()[0], five: os.loadavg()[1], fifteen: os.loadavg()[2], cores: os.cpus().length },
    up: { machine: Math.round(os.uptime()), beetle: Math.round(process.uptime()) },
    units: failed, services: answering,
    errors: [...fails.values()].map((e) => ({ ...e, silicons: e.silicons.size })).sort((a, b) => b.times - a.times),
    apps: apps(rows), newest: Object.entries({ Mac: versions.release('macos'), Windows: versions.release('windows'), Android: versions.androidRelease(), 'iPhone or iPad': versions.links().iosRelease }).filter(([, r]) => r?.versionName).map(([system, r]) => ({ system, version: line(r.versionName, 20) })),
    build: versions.build(), pushes: [...watch.pushes()].reverse().slice(0, 10).map((p) => ({ at: iso(p.at), build: p.build, commit: p.commit })),
    largest: rows.filter((r) => r.x.home.disk.bytes || r.x.home.memory).map((r) => ({ id: r.p.id, name: r.p.name, disk: r.x.home.disk.bytes, memory: r.x.home.memory?.used ?? null })).sort((a, b) => (b.disk || 0) - (a.disk || 0)).slice(0, 8),
    walls: sandbox.isolated,
  };
}

// Only what is wrong with it, for the first page (admin-news.js): what fails, and what is nearly full.
export async function troubles() {
  const out = [];
  const limit = (key, level, title, text) => out.push({ key, kind: 'limit', level, title, text });
  const fails = (key, level, title, text) => out.push({ key, kind: 'failing', level, title, text });
  const share = (part, of) => `${Math.round((part / of) * 100)}%`;
  const d = disk();
  const m = memory();
  const homes = sandbox.isolated ? memoryIn(GROUP) : null;
  const load = os.loadavg()[1] / os.cpus().length;
  if (d && d.free / d.total < 0.1) limit('disk', d.free / d.total < 0.04 ? 'bad' : 'warn', `The disk is ${share(d.total - d.free, d.total)} full`, `${(d.free / 1e9).toFixed(1)} GB are left. When it is full, nobody’s silicons can write anything.`);
  if (process.platform === 'linux' && m.used / m.total > 0.92) limit('memory', 'warn', `The machine’s memory is ${share(m.used, m.total)} full`, 'When it is full, the largest process is stopped.');
  if (homes?.max && homes.used / homes.max > 0.92) limit('homes', 'warn', `All Homes together use ${share(homes.used, homes.max)} of what they may`, 'When they reach it, one of them loses a process.');
  if (load > 2) limit('load', 'warn', `The machine has ${load.toFixed(1)} times more to do than it can at once`, 'Everything is slower for now.');
  const [failed, answering] = await Promise.all([units(), services()]);
  for (const s of answering.filter((x) => !x.ok)) fails(`service-${s.name}`, s.name === 'PostHog' ? 'warn' : 'bad', s.push ? `${s.name} refuses Beetle’s key` : `${s.name} doesn’t answer`, `It is needed for: ${s.why[0].toLowerCase()}${s.why.slice(1)}.`);
  const ours = (failed || []).filter((u) => u.home || /beetle|caddy/.test(u.unit));
  if (ours.length) fails('units', 'warn', ours.length === 1 ? 'A unit of Beetle’s failed' : `${ours.length} units of Beetle’s failed`, `${ours.slice(0, 3).map((u) => u.unit).join(', ')}${ours.length > 3 ? ' and others' : ''}.`);
  return out;
}
