// How a new Beetle reaches the silicons that are here already. Their file, Beetle's own part of what they
// read, their runtime and omni are the new ones whenever they start (supervisor.boot). The rest is here,
// once for each release (features.js, RELEASE):
//
//   DNA    before they start, every part that is still as an earlier Beetle made it becomes today's default.
//          What its custodian or the silicon changed stays (default-dna.js, update)
//   apps   the ones a Home installed itself are brought up to date, and again every day: no updater is left
//          running in a Home. The host's apps keep themselves up to date
//   news   each silicon is told what changed under it and what is worth trying, in one message in its own
//          session and nobody's chat, while it has nothing else to do. One after another, so a small host
//          is never asked for all of them at once. A paused one hears it when it runs again
//
// A silicon made after the release came here starts with all of it, and is told nothing.
import path from 'node:path';
import { appsLine } from './compose.js';
import { CORE_APPS, config } from './config.js';
import { RELEASE, address } from './features.js';
import * as blocked from './blocked.js';
import * as catalog from './catalog.js';
import * as defaultDna from './default-dna.js';
import * as defaults from './defaults.js';
import * as records from './records.js';
import * as sandbox from './sandbox.js';
import * as silicons from './silicons.js';
import * as sup from './supervisor.js';
import { now, readJson, run, tryJson, writeJson } from './util.js';

const file = path.join(config.dataDir, 'updates.json');
const EVERY = Number(process.env.BEETLE_UPDATE_EVERY_MS) || 45000;
const DAY = 86400000;
const say = (line) => console.log(`[beetle] ${line}`);

// { came: { release: when it first ran here }, dna: a digest of the default DNA they were given, silicons: { handle: { told, had } } }
const read = () => ({ came: {}, dna: '', silicons: {}, ...readJson(file, {}) });
function change(fn) { const s = read(); fn(s); writeJson(file, s); return s; }

// ---------- before they start ----------

export async function beforeStart(alone) {
  const s = change((x) => { x.came[RELEASE.id] ||= now(); });
  const ships = defaults.digest(JSON.stringify(catalog.shipped()));
  if (s.dna === ships) return;
  const { updated, failed } = await defaultDna.update(alone, { count: false });
  if (updated) say(`${updated} silicon${updated === 1 ? ' has' : 's have'} the new default DNA. What was changed by hand stays.`);
  if (failed) say(`${failed} could not be given the new default DNA. They are tried again at the next start.`);
  else change((x) => { x.dna = ships; });
}

// ---------- the apps of each Home ----------

const inHome = { env: { SILICON_APPS_NO_DAEMON: '1' }, timeout: 300000 };
const versions = (r) => (tryJson(r?.stdout || '')?.items || []).filter((i) => i.app_id && i.version);
const homesHere = () => [...new Set(silicons.all().filter((x) => x.stage === 'deployed' && x.desired === 'running').map((x) => x.owner))];

export async function updateApps(owners = homesHere()) {
  const went = [];                                         // [{ owner, ok, newer }] of the Homes that have apps of their own
  if (!sandbox.isolated) return went;                     // no Homes of their own: the host's apps are everyone's
  for (const owner of owners) {
    try {
      const home = await sandbox.agent(owner);
      const cwd = sandbox.homeDirOf(owner);
      if (!await home.exists(path.join(cwd, '.apps', 'installed.json'))) continue;
      const before = new Map(versions(await home.run(['silicon-apps', 'installed', '--json'], { cwd, ...inHome })).map((i) => [i.app_id, i.version]));
      const r = await home.run(['silicon-apps', 'update', '--json'], { cwd, ...inHome });
      if (!r.ok) { say(`The apps in ${owner}’s Home could not be updated: ${(r.stderr || r.stdout || '').split('\n').filter(Boolean).pop() || 'no reason given'}`); went.push({ owner, ok: false, newer: 0 }); continue; }
      const newer = versions(await home.run(['silicon-apps', 'installed', '--json'], { cwd, ...inHome })).filter((i) => before.get(i.app_id) !== i.version);
      if (newer.length) say(`In ${owner}’s Home: ${newer.map((i) => `${i.app_id} ${before.get(i.app_id) || ''} → ${i.version}`).join(', ')}.`);
      went.push({ owner, ok: true, newer: newer.length });
    } catch (e) { say(`The apps in ${owner}’s Home could not be updated: ${e.message}`); went.push({ owner, ok: false, newer: 0 }); }
  }
  return went;
}

// ---------- telling them ----------

async function versionsFor(spec) {
  const hostApps = run('silicon-apps', ['installed', '--json'], { timeout: 30000 }).then(versions, () => []);
  const own = sandbox.isolated ? await sandbox.agent(spec.owner).then(async (a) => (await a.exists(path.join(sandbox.homeDirOf(spec.owner), '.apps', 'installed.json'))
    ? versions(await a.run(['silicon-apps', 'installed', '--json'], { cwd: sandbox.homeDirOf(spec.owner), ...inHome })) : [])).catch(() => []) : [];
  const uses = new Set(['silicon', 'omni', ...appsLine(spec, CORE_APPS), ...own.map((i) => i.app_id)]);
  return Object.fromEntries([...await hostApps, ...own].filter((i) => uses.has(i.app_id)).map((i) => [i.app_id, i.version]));
}

const NAMES = { silicon: 'your runtime (silicon)', omni: 'omni' };
export function words({ has = {}, had = null, dna = [], origin = '' }) {
  const apps = Object.entries(has).filter(([id, v]) => !had || had[id] !== v).map(([id, v]) => `${NAMES[id] || id} ${had?.[id] ? `${had[id]} → ` : ''}${v}`);
  return [
    'You were just updated, and so was Beetle. This is from Beetle itself, not from a person: nobody waits for an answer. If you were in the middle of something, the restart cut it short: go on with it.',
    [
      apps.length ? `- ${had ? 'Newer now' : 'You now run on'}: ${apps.join(', ')}.` : '',
      dna.length ? `- Your DNA is newer: ${dna.join(', ')}. Read them again. What you or your custodian had changed was kept.` : '',
    ].filter(Boolean).join('\n'),
    `Worth trying, when there is a use for it:\n${RELEASE.tries.map((t) => `- ${t}`).join('\n')}`,
    `Now: run \`beetle-interface features\` once. It lists everything Beetle can do (also at ${address(origin)}), marked with what your carbon already uses. Write into your memories the few things that would really help them. Don’t message anyone only because of this: offer one of them the next time it fits what you two are doing. Then you are done here.`,
  ].filter(Boolean).join('\n\n');
}

// Which silicons have not heard of this release: those that were here before it.
function due() {
  const s = read();
  const came = s.came[RELEASE.id] || now();
  return silicons.all().filter((x) => x.stage === 'deployed' && (x.createdAt || '') < came && s.silicons[x.handle]?.told !== RELEASE.id).map((x) => x.handle);
}

async function tell(handle) {
  const spec = silicons.load(handle);
  const s = read();
  const had = s.silicons[handle]?.had || null;
  const has = await versionsFor(spec);
  const last = spec.lastApply;
  const renewed = last?.by === 'default' && last.at >= s.came[RELEASE.id] ? [...Object.keys(last.files || {}), ...Object.keys(last.lists || {}).map((m) => `what your ${m} reads`)] : [];
  await sup.updateTing(handle, words({ has, had, dna: renewed }), `update:${RELEASE.id}`);
  change((x) => { x.silicons[handle] = { told: RELEASE.id, at: now(), had: has }; });
}

// Up for a while, and doing nothing. One whose accounts are signed out or at their limit would never answer it, and
// the runtime doesn't give it again: it waits until one of them can (blocked.js).
const free = (handle) => { const st = sup.status(handle); return st.state === 'running' && !st.busy.length && Date.now() - Date.parse(st.since) > Math.min(EVERY, 60000); };
let going = false;
async function next() {
  if (going) return;
  going = true;
  try {
    const left = due();
    if (!left.length) { clearInterval(timer); timer = null; return; }
    let handle = null;
    for (const h of left.filter(free)) if (!await blocked.of(silicons.load(h)).catch(() => null)) { handle = h; break; }
    if (!handle) return;
    await tell(handle);
    say(`si:${handle} was told what is new (${left.length - 1} to go).`);
  } catch (e) { say(`A silicon could not be told what is new yet: ${e.message}`); } finally { going = false; }
}

let timer = null;
let daily = null;
export function start() {
  updateApps().catch((e) => say(`The Homes’ apps could not be updated: ${e.message}`)).finally(() => {
    if (!timer) { timer = setInterval(next, EVERY); timer.unref(); }
  });
  daily ||= setInterval(() => updateApps().catch(() => {}), DAY);
  daily.unref();
}
// One removed from here: one made again with its name is another silicon.
export const forget = (handle) => { if (read().silicons[handle]) change((x) => { delete x.silicons[handle]; }); };
