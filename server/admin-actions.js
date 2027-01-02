// What the admin panel may change (docs/admin.md). Every change names whom it is about, needs a reason, is checked again
// with Organizations (admin-auth.js) and written in the log before it is done (admin-log.js). Nothing here deletes what is
// somebody's, and nothing gives anybody a way into somebody's account.
//
// What is done to a silicon is a line of its own log too, which its person can read: that Beetle's team did it, not who.
import * as auth from './auth.js';
import { config } from './config.js';
import * as home from './home.js';
import * as logbook from './logbook.js';
import * as records from './records.js';
import * as sandbox from './sandbox.js';
import * as silicons from './silicons.js';
import * as sup from './supervisor.js';
import * as updates from './updates.js';
import * as log from './admin-log.js';
import * as machine from './admin-machine.js';
import * as celebrate from './admin-celebrations.js';
import * as decide from './admin-decide.js';
import * as people from './admin-people.js';
import * as trusted from './admin-trust.js';
import * as watch from './admin-watch.js';
import * as whose from './admin-whose.js';
import { KINDS, Said, bad, kindOf, line, looksLikeKey, notFound, refOf } from './admin-safe.js';
import { now } from './util.js';

const tell = (handle, text) => logbook.append(handle, { at: now(), level: 'stop', line: text });
const nameOf = (s) => line(s.displayName || s.handle, 80);
const deployed = (p) => p.silicons.filter((s) => s.stage === 'deployed');
// What is meant to run: neither paused by its person nor stopped by us.
const runs = (p) => { const not = trusted.stopped(p); return deployed(p).filter((s) => s.desired === 'running' && !not.has(s.id)); };

function siliconOf(p, target) {
  const s = p.silicons.find((x) => x.handle === target);
  if (!s) throw notFound('They have no such silicon.');
  if (s.stage !== 'deployed') throw new Said(409, 'not_deployed', `${nameOf(s)} was never deployed. Only they can do that, in its settings.`);
  return s;
}
// Nothing starts while the account, or this silicon, was stopped for breaking the rules (admin-decide.js), or is leaving.
const notStopped = (p, s) => {
  // In words that don't say how: they are in the log, which members read too.
  if (trusted.stands(p)) throw new Said(409, 'account_stopped', 'This account is stopped.', 'Look at “The account” on their page.');
  if (s && trusted.stopped(p).has(s.id)) throw new Said(409, 'silicon_stopped', `We stopped ${nameOf(s)}.`, 'Look at “The account” on their page.');
};
const notHeld = (p, s) => { notStopped(p, s); if (p.home?.held) throw new Said(409, 'home_paused', 'This Home is paused.', 'Lift the pause first.'); };
const settled = (handles, ms = 20000) => new Promise((resolve) => {
  const until = Date.now() + ms;
  const look = () => {
    const at = handles.map((h) => sup.status(h).state);
    if (Date.now() > until || at.every((s) => s !== 'starting' && s !== 'stopped')) resolve(at); else setTimeout(look, 250);
  };
  look();
});
// How silicons came up, in words without any error's own.
const cameUp = (handles, states) => {
  const not = handles.filter((h, i) => states[i] !== 'running');
  if (!not.length) return handles.length === 1 ? 'It is running.' : `All ${handles.length} silicons are running.`;
  const slow = not.filter((h) => sup.status(h).state === 'starting');
  if (slow.length === not.length) return `${slow.length === 1 && handles.length === 1 ? 'It is' : `${slow.length} of ${handles.length} are`} still starting.`;
  const why = [...new Set(not.map((h) => kindOf(sup.status(h).lastError)).filter(Boolean))].map((k) => KINDS[k]).join('; ');
  throw new Said(502, 'did_not_start', `${handles.length === 1 ? 'It' : `${not.length} of ${handles.length} silicons`} did not come up${why ? `: ${why}` : ''}.`);
};

async function stopHome(p) {
  await Promise.all(p.silicons.map((s) => sup.stop(s.handle)));
  const agent = sandbox.running(p.id);
  if (!agent) return;
  agent.stop();
  for (let i = 0; i < 40 && sandbox.running(p.id) === agent; i += 1) await new Promise((r) => { setTimeout(r, 250); });
  if (sandbox.running(p.id) === agent) agent.die(new Error('it was stopped by Beetle’s team'));
}
const setDesired = (handle, desired) => { const spec = silicons.load(handle); spec.desired = desired; silicons.save(spec); };

const SIZE = /^[1-9][0-9]{1,5}M$/;
const SHARE = /^[1-9][0-9]{1,3}%$/;
const LEAST = { memory: 256, cpu: 10 };
function limitsOf(p, value) {
  const memory = value?.memory || null;
  const cpu = value?.cpu || null;
  const usual = machine.usual(p.id);
  if (memory && (!SIZE.test(memory) || parseInt(memory, 10) < LEAST.memory)) throw bad(`Memory is a number of megabytes, ${LEAST.memory}M at least.`);
  if (cpu && (!SHARE.test(cpu) || parseInt(cpu, 10) < LEAST.cpu)) throw bad(`The processor is a share of one core, ${LEAST.cpu}% at least.`);
  if (memory && machine.bytes(usual.memoryMost) && machine.bytes(memory) > machine.bytes(usual.memoryMost)) throw bad(`The most memory a Home may have here is ${usual.memoryMost}.`, 'Root sets that: HOME_MEMORY_CEILING in /etc/beetle/home.conf.');
  if (cpu && parseInt(cpu, 10) > parseInt(usual.cpuMost, 10)) throw bad(`The most processor a Home may have here is ${usual.cpuMost}.`, 'Root sets that: HOME_CPU_CEILING in /etc/beetle/home.conf.');
  return { memory, cpu };
}

// Each: `title` (what the log and the page call it), `about(p, target)` what it will do and to whom, `breaks(p, target)`
// the silicons it would interrupt (null: a whole Home), `heavy`: their id has to be typed, `run` does it and answers how it ended.
export const ACTIONS = {
  'silicon.restart': {
    title: (p, s) => `Restart ${nameOf(s)}`, of: siliconOf, breaks: (p, s) => [s.handle],
    says: (p, s) => `${nameOf(s)} stops and starts again. What it was told stays; what it was in the middle of is cut short.`,
    async run(p, s) { notHeld(p, s); setDesired(s.handle, 'running'); tell(s.handle, 'Beetle’s team restarts it.'); await sup.restart(s.handle); return cameUp([s.handle], await settled([s.handle])); },
  },
  'silicon.start': {
    title: (p, s) => `Start ${nameOf(s)}`, of: siliconOf,
    says: (p, s) => `${nameOf(s)} starts, and runs until somebody pauses it.${s.desired === 'paused' ? ' Its person had paused it.' : ''}`,
    async run(p, s) { notHeld(p, s); setDesired(s.handle, 'running'); tell(s.handle, 'Beetle’s team starts it.'); sup.start(s.handle); return cameUp([s.handle], await settled([s.handle])); },
  },
  'silicon.stop': {
    title: (p, s) => `Stop ${nameOf(s)}`, of: siliconOf, breaks: (p, s) => [s.handle],
    says: (p, s) => `${nameOf(s)} is paused, as if its person had paused it. They can resume it in Beetle.`,
    async run(p, s) { setDesired(s.handle, 'paused'); tell(s.handle, 'Beetle’s team pauses it.'); await sup.stop(s.handle, { paused: true }); return 'It is paused.'; },
  },
  'home.restart': {
    title: () => 'Restart the Home', breaks: () => null,
    says: (p) => `Everything in this Home stops and starts again: ${deployed(p).filter((s) => s.desired === 'running').length} running silicons and what they use.`,
    async run(p) {
      notHeld(p);
      const on = runs(p).map((s) => s.handle);
      for (const h of on) tell(h, 'Beetle’s team restarts its Home.');
      await stopHome(p);
      if (!on.length) { await sandbox.agent(p.id).catch((e) => { throw new Said(502, 'did_not_start', `The Home did not come up: ${KINDS[kindOf(e.message)] || KINDS.other}.`); }); return 'The Home is running. None of its silicons is meant to run.'; }
      for (const h of on) await sup.restart(h);
      return cameUp(on, await settled(on, 40000));
    },
  },
  'home.pause': {
    title: () => 'Pause the Home', heavy: true, breaks: () => null,
    says: () => 'For trouble with the machine: all of its silicons stop, and nobody can start them, not even their person, until the pause is lifted here. Nothing is removed, and they can still use Beetle. Somebody who breaks the rules is stopped with “Pause the account” instead: there they read why, and can answer.',
    async run(p, s, { by, reason }) {
      if (p.home?.held) throw new Said(409, 'home_paused', 'This Home is paused already.');
      if (!p.home) throw notFound('They have no Home.');
      records.changeHome(p.id, { held: { at: now(), by: by.name, why: reason } });
      for (const x of deployed(p)) tell(x.handle, 'Beetle’s team pauses this Home: its silicons stop until the pause is lifted.');
      await stopHome(p);
      return 'The Home is paused, and nothing runs in it.';
    },
  },
  'home.lift': {
    title: () => 'Lift the pause',
    says: (p) => `Their Home works again, and the ${deployed(p).filter((s) => s.desired === 'running').length} silicons that were meant to run start.`,
    async run(p) {
      if (!p.home?.held) throw new Said(409, 'not_paused', 'This Home is not paused.');
      records.changeHome(p.id, (h) => { const { held, ...rest } = h; return rest; });
      const on = trusted.stands(p) ? [] : runs(p).map((s) => s.handle);
      for (const h of on) { tell(h, 'Beetle’s team lifted the pause of this Home.'); await sup.restart(h); }
      return on.length ? cameUp(on, await settled(on, 40000)) : 'The pause is lifted. None of its silicons is meant to run.';
    },
  },
  'home.limit': {
    title: () => 'Set the Home’s limits', takes: limitsOf,
    says: (p, s, v) => `Together, everything in this Home may use ${v.memory || `${machine.usual(p.id).memory} (the usual)`} of memory and ${v.cpu || `${machine.usual(p.id).cpu} (the usual)`} of a processor core. It counts at once; a Home over its memory has its largest process stopped.`,
    async run(p, s, { value }) {
      if (!sandbox.isolated) throw new Said(409, 'no_walls', 'Homes have no limits of their own on this host.');
      if (!p.home) throw notFound('They have no Home.');
      const before = p.home.limits || null;
      const limits = value.memory || value.cpu ? value : null;
      records.changeHome(p.id, (h) => { const { limits: _, ...rest } = h; return limits ? { ...rest, limits } : rest; });
      try { await sandbox.limit(p.id); } catch (e) {
        records.changeHome(p.id, (h) => { const { limits: _, ...rest } = h; return before ? { ...rest, limits: before } : rest; });
        throw new Said(502, 'limit_failed', 'The host did not take these limits. They are as they were.');
      }
      return limits ? `Set to ${[value.memory, value.cpu].filter(Boolean).join(' and ')}.` : 'It has the usual limits again.';
    },
  },
  'limits.refresh': {
    title: () => 'Read the AI accounts again', light: true,
    says: () => 'Beetle asks each provider how much is left. Nothing is used up by it.',
    async run(p) {
      if (!watch.mayLook(p.id)) throw new Said(409, 'home_stopped', 'Their Home is not running, so its accounts can’t be asked.');
      const a = await watch.accounts(p.id, { fresh: true, force: true });
      const list = a?.accounts || [];
      const n = (state) => list.filter((x) => x.state === state).length;
      return list.length ? `${[['connected', 'connected'], ['limit', 'at the limit'], ['signed_out', 'signed out'], ['unfinished', 'not signed in yet']].filter(([k]) => n(k)).map(([k, words]) => `${n(k)} ${words}`).join(', ')}.` : 'There is no AI account in their Home.';
    },
  },
  'account.check': {
    title: (p, a) => `Check their ${a.provider} account`, light: true,
    of: async (p, target) => {
      if (!watch.mayLook(p.id)) throw new Said(409, 'home_stopped', 'Their Home is not running, so its accounts can’t be asked.');
      const a = await watch.accountFor(p.id, String(target || ''));
      if (!a) throw notFound('That account is not in their Home any more.');
      return a;
    },
    says: () => 'Beetle asks the provider whether the account is signed in and has something left. Nothing is used up by it.',
    async run(p, a) {
      const r = await home.ping(p.id, a.id).catch(() => null);
      await watch.accounts(p.id, { fresh: true, force: true });
      if (!r?.ok) throw new Said(502, 'account_trouble', { 'Sign in again': 'The account is signed out.', 'Account limit reached': 'The account is at its limit.', 'Provider unavailable': 'The provider is not available in this Home.' }[r?.message] || 'The provider gave no clear answer.');
      return 'It is signed in and has something left.';
    },
  },
  'apps.update': {
    title: () => 'Update the apps in the Home', light: true,
    says: () => 'The apps this Home installed for its silicons are brought to their newest version. Silicons go on running.',
    async run(p) {
      if (!sandbox.isolated) throw new Said(409, 'no_walls', 'On this host the apps are everyone’s and update themselves.');
      if (p.home?.held) notHeld(p);
      const [r] = await updates.updateApps([p.id]) || [];
      if (r && !r.ok) throw new Said(502, 'update_failed', 'The apps could not be updated.');
      return !r ? 'This Home has no apps of its own.' : r.newer ? `${r.newer} ${r.newer === 1 ? 'app is' : 'apps are'} newer now.` : 'They were all the newest already.';
    },
  },
  'device.signout': {
    title: (p, s) => `Sign out ${s.what}`,
    of: (p, target) => {
      const s = p.signIns.find((x) => refOf('sign-in', x.sid) === target);
      if (!s) throw notFound('That sign-in has ended already.');
      const d = people.deviceOf(p, s);
      return { sid: s.sid, what: d };
    },
    says: (p, s) => `Beetle is signed out on ${s.what}. Their silicons go on running, and they can sign in there again.`,
    async run(p, s) {
      if (config.dev) throw new Said(409, 'dev_mode', 'Dev mode has no sign-ins to end.');
      auth.logout({ headers: { cookie: `beetle_sid=${s.sid}` } }, { setHeader() {} });
      return 'It is signed out. Its pages close within half a minute.';
    },
  },
};

// ---------- asking first, then doing ----------

async function prepared(body) {
  const a = Object.hasOwn(ACTIONS, String(body.action)) ? ACTIONS[body.action] : null;
  if (!a) throw bad('There is no such change.');
  const p = whose.ID.test(String(body.home)) ? whose.one(body.home) : null;
  if (!p) throw notFound('Nobody here has that id.');
  const target = a.of ? await a.of(p, String(body.target || '')) : null;
  const value = a.takes ? a.takes(p, body.value) : null;
  const handles = a.breaks ? a.breaks(p, target) : undefined;
  const mid = handles === undefined ? { working: [], calls: 0 } : people.midst(p, handles);
  const warnings = [
    ...(mid.working.length ? [`${mid.working.join(', ')} ${mid.working.length === 1 ? 'is' : 'are'} at work right now. It is cut short.`] : []),
    ...(mid.calls ? ['They are on a call right now.'] : []),
  ];
  return { a, p, target, value, warnings, title: a.title(p, target) };
}

// Decisions and celebrations ask for more than a reason, and prepare themselves.
const own = (action) => [decide, celebrate].find((m) => m.is(action));

// What a change would do, and what it would interrupt: for the page that asks.
export async function check(body, me) {
  const m = own(body.action);
  if (m) return { action: body.action, ...m.shown(m.prepared(me, body)) };
  const { a, p, target, value, warnings, title } = await prepared(body);
  return { action: body.action, title, person: { id: p.id, name: p.name, kind: p.kind }, says: a.says(p, target, value), warnings, typed: !!a.heavy, light: !!a.light };
}

function reasonOf(body) {
  const reason = line(body.reason, 500);
  if (reason.length < 3) throw bad('Say why. It goes in the log.', undefined, 'reason_missing');
  if (looksLikeKey(reason)) throw bad('That looks like a key. Leave it out: everyone here can read the log.', undefined, 'reason_key');
  return reason;
}
// Every change goes this way: confirmed, warned, one at a time for whom it is about, and in the log before and after.
const going = new Set();
async function carry(by, body, { on, confirm, warnings, title, entry }, run) {
  if (body.confirm !== confirm) throw bad(`Confirm with the id of what it is about: ${confirm}.`, undefined, 'not_confirmed');
  if (warnings.length && body.despite !== true) throw new Said(409, 'in_the_middle', warnings.join(' '), 'Confirm once more to do it all the same.', { warnings });
  if (going.has(on)) throw new Said(409, 'busy', 'Somebody is changing something here right now.', 'Look at the log, and try again in a moment.');
  going.add(on);
  try {
    const key = log.begin(by, { action: body.action, ...entry, despite: warnings.length > 0 });
    try {
      const how = await run();
      log.end(key, true, how);
      return { ok: true, title, how };
    } catch (e) {
      const known = e instanceof Said;
      if (!known) console.error(`[beetle] admin ${body.action}:`, e);
      const how = known ? e.message : `It failed: ${KINDS[kindOf(e.message)] || KINDS.other}.`;
      log.end(key, false, how);
      throw new Said(known ? e.status : 502, known ? e.code : 'failed', how, known ? e.hint : undefined);
    }
  } finally { going.delete(on); }
}
export async function act(by, body) {
  const m = own(body.action);
  if (m) {
    const x = m.prepared(by, body);
    const reason = x.kept ? '' : reasonOf(body);
    return carry(by, body, { on: x.key, confirm: x.confirm, warnings: x.warnings, title: x.title, entry: { title: x.line, home: x.home, target: x.target?.handle ? `si:${x.target.handle}` : null, ...(x.kept ? { kept: x.kept } : { reason }) } }, () => m.run(by, x, { reason }));
  }
  const reason = reasonOf(body);
  const { a, p, target, value, warnings, title } = await prepared(body);
  return carry(by, body, { on: p.id, confirm: p.id, warnings, title, entry: { title, home: { id: p.id, name: p.name }, target: target?.handle ? `si:${target.handle}` : target?.what || target?.provider || null, reason } }, () => a.run(p, target, { by, reason, value }));
}
