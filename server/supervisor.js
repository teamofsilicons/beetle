// Runs the silicons of this host and turns what they do into something a chat can show.
//
// One process per silicon (runner/beetle_runner.py, which is `silicon run` plus an event feed),
// started in its carbon's Home (sandbox.js). Beetle talks to it over its stdin and stdout only.
// Its events become "turns": a message in, the steps the model took, the reply. Turns of a
// Beetle chat are saved per carbon; everything else the silicon does (DMs, calls, heartbeats)
// is kept as recent background activity.
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import * as silicons from './silicons.js';
import * as omni from './omni.js';
import * as homes from './home.js';
import * as records from './records.js';
import { lateWords } from './news.js';
import { deployedOptions } from './model-options.js';
import * as sandbox from './sandbox.js';
import * as logbook from './logbook.js';
import { HttpError, api, appendJsonl, eachLine, id, now, readJsonl, tryJson } from './util.js';

const chatsDir = path.join(config.dataDir, 'chats');
const procs = new Map();          // handle -> state
const BACKOFF = [2000, 5000, 15000, 60000];
const APP_WORDS = { dm: 'Silicon DM', ring: 'Ring', briefcase: 'Briefcase', write: 'Write', remind: 'Remind', commit: 'Commit', browser: 'Browser', calc: 'Calc', ting: 'Ting', present: 'Present', waveform: 'Waveform', hook: 'Hook', starter: 'Starter' };

function stateOf(handle) {
  if (!procs.has(handle)) {
    procs.set(handle, { handle, state: 'stopped', since: now(), child: null, port: 0, info: null, logs: [], turns: new Map(), dm: new Map(), background: [], subs: new Set(), restarts: 0, lastError: '', stopping: false, timer: null });
  }
  return procs.get(handle);
}

const chatFile = (handle, carbon) => path.join(chatsDir, handle, `${records.safe(carbon)}.jsonl`);
const conversationOf = (carbon) => `beetle:${carbon}`;

function publish(s, event) {
  for (const fn of s.subs) {
    try { fn(event); } catch { /* a closed browser tab */ }
  }
}

function log(s, level, line) {
  // Beetle's own tings come from Beetle rather than an app, which the runtime remarks on at every
  // start. It is expected, so it stays out of the log, along with the line of source under it.
  if (/on ting\.beetle\.\w+: no app in apps sends that/.test(line)) { s.skipSource = true; return; }
  if (s.skipSource) { s.skipSource = false; if (/^\s*on ting\.beetle\.\w+:\s*$/.test(line)) return; }
  const entry = { at: now(), level, line };
  s.logs.push(entry);
  if (s.logs.length > 600) s.logs.splice(0, s.logs.length - 600);
  // Every line is also kept on disk (logbook.js): `p` is its place there, for the Logs page.
  const p = logbook.append(s.handle, entry);
  publish(s, { type: 'log', entry: p ? { ...entry, p } : entry });
}

export function status(handle) {
  const s = stateOf(handle);
  const i = s.info || {};
  return {
    state: s.state, since: s.since, pid: s.child?.pid || null, restarts: s.restarts, lastError: s.lastError,
    fake: !!s.fake, isis: i.isis || [], apps: i.apps || [], signedIn: i.signed_in || [], models: i.models || {},
    usable: i.usable || [], default: (i.default || [])[0] || null, accounts: i.accounts || [], streamUrl: i.stream_url || '',
    busy: [...s.turns.keys()].filter((k) => !s.turns.get(k).ended),
    doing: s.doing || null, activityUrl: s.activityUrl || '',
  };
}
// The same for someone it is only shared with: whether it is there and at work, never its logs or models.
export const guestStatus = ({ state, since, doing, activityUrl }) => ({ state, since, doing, activityUrl });

// ---------- at work, for everyone ----------
// What anyone who can see a silicon may know of its work, whoever it is for: that it is at it, in one of the
// runtime's fixed phrases ("Reading a file", "Using git"), which its runner puts beside each event. Never a
// name, a path or a word of what is said. { say, since }, or null while it does nothing.
const OFTEN = 1000;
const PHRASE = /^[A-Z][A-Za-z -]{2,39}$/;
function doing(s, session, say) {
  s.work ||= new Map();
  s.work.delete(session);
  if (say) s.work.set(session, say);                       // the latest of them is what is shown
  const latest = [...s.work.values()].at(-1) || null;
  if ((s.doing?.say || null) === latest) return;
  s.doing = latest && { say: latest, since: s.doing?.since || now() };
  // Told at most once a second: a silicon can go through many files in one.
  s.doingTimer ||= setTimeout(() => {
    s.doingTimer = null;
    s.doingAt = Date.now();
    publish(s, { type: 'doing', doing: s.doing || null });
  }, Math.max(0, OFTEN - (Date.now() - (s.doingAt || 0))));
}
function atWork(s, e) {
  const session = String(e.session || '');
  if (e.update?.sessionUpdate === 'turn_end') return doing(s, session, null);
  if (typeof e.say !== 'string' || !PHRASE.test(e.say) || e.say === 'Finished') return undefined;
  return doing(s, session, e.say === 'Started working' ? 'Working' : e.say);
}
function atRest(s) { for (const session of [...(s.work?.keys() || [])]) doing(s, session, null); }

export function subscribe(handle, fn) {
  const s = stateOf(handle);
  s.subs.add(fn);
  return () => s.subs.delete(fn);
}

export function logs(handle) {
  return stateOf(handle).logs.slice(-400);
}

// ---------- making a step readable ----------

const short = (s, n = 90) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? `${s.slice(0, n - 1)}\u2026` : s; };
const base = (p) => String(p || '').split('/').filter(Boolean).slice(-2).join('/');

export function describe(update) {
  const raw = update.rawInput && typeof update.rawInput === 'object' ? update.rawInput : {};
  const title = String(update.title || '').trim();
  const file = raw.file_path || raw.path || raw.abs_path || raw.filename || update.locations?.[0]?.path || '';
  const command = raw.command || raw.cmd || (Array.isArray(raw.argv) ? raw.argv.join(' ') : '');
  const kind = update.kind || (command ? 'execute' : file ? 'read' : 'other');
  // `tool` and `brief` are the short form a chat shows while the silicon works: "bash • git status".
  if (kind === 'execute' || command) {
    const cmd = String(command || title).replace(/^SILICON_HOME='[^']*'\s+/, '').replace(/^(bash|sh|zsh) -l?c\s+/, '');
    const first = (cmd.trim().split(/\s+/)[0] || '').split('/').pop();      // by name, however it was called
    const rest = short(cmd.trim().replace(/^\S+\s*/, ''), 160);
    if (first === 'beetle-interface') return { kind: 'interface', tool: 'interface', brief: rest, label: 'Updating this interface', detail: short(cmd, 300) };
    if (first === 'silicon-apps') {
      const m = /silicon-apps\s+(install|search|uninstall|update)\s+(.+)/.exec(cmd);
      if (m) return { kind: 'app', tool: 'apps', brief: rest, label: { install: 'Installing the app', search: 'Looking for an app:', uninstall: 'Removing the app', update: 'Updating the app' }[m[1]] + ` ${short(m[2].split(/\s*(?:[|;&<>]|\d>)/)[0].replace(/--\S+/g, '').replace(/["']/g, '').trim(), 40)}`, detail: short(cmd, 300) };
      return { kind: 'app', tool: 'apps', brief: rest, label: 'Using Silicon Apps', detail: short(cmd, 300) };
    }
    if (first === 'dm' && /messages\s+send/.test(cmd)) return { kind: 'app', tool: 'dm', brief: rest, label: 'Sending a DM', detail: short(cmd, 300) };
    if (APP_WORDS[first]) return { kind: 'app', tool: first, brief: rest, label: `Using ${APP_WORDS[first]}`, detail: short(cmd, 300) };
    return { kind: 'execute', tool: 'bash', brief: short(cmd, 160), label: 'Running a command', detail: short(cmd, 300) };
  }
  const named = (words) => short(title.replace(words, ''), 60);
  if (kind === 'read') return { kind, tool: 'read', brief: base(file) || named(/^read\s+/i), label: `Reading ${base(file) || named(/^read\s+/i) || 'a file'}`, detail: file || title };
  if (kind === 'edit') {
    const writing = /^(write|create)/i.test(title);
    return { kind, tool: writing ? 'write' : 'edit', brief: base(file) || named(/^(edit|write|create)\s+/i), label: `${writing ? 'Writing' : 'Editing'} ${base(file) || named(/^(edit|write|create)\s+/i) || 'a file'}`, detail: file || title };
  }
  if (kind === 'delete') return { kind, tool: 'delete', brief: base(file), label: `Deleting ${base(file) || 'a file'}`, detail: file || title };
  if (kind === 'move') return { kind, tool: 'move', brief: base(file) || short(title, 60), label: `Moving ${base(file) || 'a file'}`, detail: title };
  if (kind === 'search') {
    const what = short(raw.pattern || raw.query || title.replace(/^(search|grep|find)\s+/i, ''), 60);
    return { kind, tool: 'search', brief: what ? `"${what}"` : '', label: `Searching for ${what || 'something'}`, detail: title };
  }
  if (kind === 'fetch') {
    const where = short(String(raw.url || title).replace(/^https?:\/\//, ''), 80);
    return { kind, tool: 'fetch', brief: where, label: `Fetching ${short(where, 60)}`, detail: raw.url || title };
  }
  if (kind === 'think') return { kind, tool: 'think', brief: '', label: 'Thinking', detail: title };
  return { kind: 'other', tool: 'work', brief: short(title, 100), label: short(title, 70) || 'Working', detail: title };
}

// ---------- events -> turns ----------

function turnFor(s, session, create) {
  let t = s.turns.get(session);
  if ((!t || t.ended) && create) {
    t = { id: id(8), session, startedAt: now(), steps: [], text: '', ended: false };
    s.turns.set(session, t);
  }
  return t && !t.ended ? t : null;
}

function carbonOf(session) {
  const m = /^[^:]+:beetle:(.+)$/.exec(session || '');
  return m ? m[1] : null;
}

// A session is also a carbon's when it is their Silicon DM conversation with the silicon (the
// chat runs over DM when their sign-in allows it). The session is named after the conversation.
// A base like classic answers every DM in one session ("main"), so there the carbon is found per
// turn instead: the message that started the turn names its conversation.
const dmOf = (s, session) => s.dm.get(String(session || '').replace(/^[^:]+:/, '')) || s.turns.get(session)?.dmCarbon || null;
const ownerOf = (s, session) => carbonOf(session) || dmOf(s, session);
function dmCarbonIn(s, text) {
  if (!s.dm.size) return null;
  for (const m of String(text || '').matchAll(/"conversation_id":\s*"([^"]+)"/g)) {
    const carbon = s.dm.get(m[1]);
    if (carbon) return carbon;
  }
  return null;
}

export function bindDm(handle, conversation, carbon) {
  stateOf(handle).dm.set(String(conversation), carbon);
}

function onOmni(s, session, u) {
  let carbon = ownerOf(s, session);
  const out = (type, extra) => publish(s, { type, session, carbon, ...extra });
  const kind = u.sessionUpdate;
  if (kind === 'prompt') {
    const fresh = !turnFor(s, session, false);
    const t = turnFor(s, session, true);
    t.input = u.text;
    if (!carbon) { t.dmCarbon = dmCarbonIn(s, u.text); carbon = t.dmCarbon; }
    // A line in its log for each turn, without what was said: who it works for, or which session.
    if (fresh) log(s, 'turn', `Turn started ${turnWords(carbon, session)}.`);
    return out('turn.start', { turn: { id: t.id, startedAt: t.startedAt }, input: carbon ? undefined : shortInput(u.text) });
  }
  const t = turnFor(s, session, kind !== 'turn_end');
  if (!t) return undefined;
  if (kind === 'agent_thought_chunk') {
    const text = u.content?.text || '';
    let step = t.steps[t.steps.length - 1];
    if (!step || step.kind !== 'think' || step.status === 'completed') {
      for (const x of t.steps) if (x.kind === 'think') x.status = 'completed';
      step = { id: id(4), kind: 'think', label: 'Thinking', detail: '', status: 'in_progress', at: now() };
      t.steps.push(step);
    }
    step.detail = (step.detail + text).slice(-4000);
    return out('turn.step', { turnId: t.id, step });
  }
  if (kind === 'tool_call') {
    for (const x of t.steps) if (x.kind === 'think') x.status = 'completed';
    const step = { id: u.toolCallId || id(4), ...describe(u), status: u.status || 'in_progress', at: now() };
    t.steps.push(step);
    return out('turn.step', { turnId: t.id, step });
  }
  if (kind === 'tool_call_update') {
    const step = t.steps.find((x) => x.id === u.toolCallId);
    if (!step) return undefined;
    if (u.status) step.status = u.status;
    if (u.title || u.rawInput) Object.assign(step, describe({ kind: u.kind || step.kind, title: u.title || step.detail, rawInput: u.rawInput, locations: u.locations }));
    return out('turn.step', { turnId: t.id, step });
  }
  if (kind === 'agent_message_chunk') {
    const text = u.content?.text || '';
    for (const x of t.steps) if (x.kind === 'think') x.status = 'completed';
    t.text += text;
    if (!carbonOf(session) && dmOf(s, session)) return undefined;      // over DM the reply is the message it sends, not these words
    return out('turn.text', { turnId: t.id, delta: text });
  }
  if (kind === 'inject') {
    const step = { id: id(4), kind: 'note', label: 'Read your new message', detail: short(u.text, 300), status: 'completed', at: now() };
    t.steps.push(step);
    return out('turn.step', { turnId: t.id, step });
  }
  if (kind === 'plan' && Array.isArray(u.entries)) {
    const step = { id: 'plan', kind: 'plan', label: 'Planning', detail: u.entries.map((e) => `${e.status === 'completed' ? '\u2713' : '\u2022'} ${e.content}`).join('\n'), status: 'completed', at: now() };
    const at = t.steps.findIndex((x) => x.id === 'plan');
    if (at >= 0) t.steps[at] = step; else t.steps.push(step);
    return out('turn.step', { turnId: t.id, step });
  }
  if (kind === 'model') {
    t.model = (u.models || [])[0];
    return undefined;
  }
  if (kind === 'turn_end') return endTurn(s, session, { stopReason: u.stopReason, error: u.error });
  return undefined;
}

const shortInput = (text) => short(String(text || '').replace(/^\[Beetle chat\][^\n]*\n/, ''), 160);
// Whose turn it is, for its lines in the log: the carbon it answers, else the session it runs in.
const turnWords = (carbon, session) => (carbon ? `for ${carbon}` : `in the background (${short(String(session || 'no session'), 60)})`);

function endTurn(s, session, { stopReason, error }) {
  const t = s.turns.get(session);
  if (!t || t.ended) return;
  t.ended = true;
  // A turn the carbon stopped comes back from some providers as a failure with their own error
  // text (Claude Code: "ede_diagnostic ..."). It was asked for, so it is shown as stopped.
  if ((error || stopReason === 'error') && Date.now() - (s.haltedAt || 0) < 20000) { stopReason = 'cancelled'; error = undefined; }
  const carbon = ownerOf(s, session);
  {
    const took = Math.max(0, Math.round((Date.now() - Date.parse(t.startedAt)) / 100) / 10);
    const how = error ? `failed: ${short(error, 300)}` : stopReason === 'cancelled' ? 'stopped' : stopReason && stopReason !== 'end_turn' ? `stopped: ${stopReason}` : 'ended';
    log(s, error ? 'error' : 'turn', `Turn ${how} ${turnWords(carbon, session)}: ${t.steps.length} step${t.steps.length === 1 ? '' : 's'}, ${took}s${t.model ? `, ${t.model}` : ''}.`);
  }
  for (const x of t.steps) if (x.status !== 'failed') x.status = 'completed';
  // Over DM the reply is the message the silicon sends there. What is left of the turn here is
  // the work it took, shown above that message, or nothing when there was none.
  if (dmOf(s, session) && !carbonOf(session)) {
    const failed = error || (stopReason && !['end_turn', 'cancelled'].includes(stopReason) ? `The run stopped: ${stopReason}` : undefined);
    const work = t.steps.length || failed
      ? { id: t.id, role: 'silicon', text: '', steps: t.steps, startedAt: t.startedAt, at: now(), ms: Date.now() - Date.parse(t.startedAt), model: t.model, stopReason: stopReason || 'end_turn', error: failed }
      : null;
    s.turns.delete(session);
    return publish(s, { type: 'turn.end', session, carbon, entry: work });
  }
  const entry = {
    id: t.id, role: 'silicon', text: t.text.trim(), steps: t.steps, startedAt: t.startedAt, at: now(),
    ms: Date.now() - Date.parse(t.startedAt), model: t.model, stopReason: stopReason || 'end_turn',
    error: error || (stopReason && !['end_turn', 'cancelled'].includes(stopReason) ? `The run stopped: ${stopReason}` : undefined),
  };
  if (carbon) {
    appendJsonl(chatFile(s.handle, carbon), entry);
  } else {
    s.background.push({ ...entry, session, input: shortInput(t.input) });
    if (s.background.length > 40) s.background.shift();
  }
  s.turns.delete(session);
  publish(s, { type: 'turn.end', session, carbon, entry: carbon ? entry : { ...entry, input: shortInput(t.input) } });
}

function onLog(s, e) {
  // Where anyone may watch it work, once its public room is open. The runtime itself says so (`start`).
  const open = e.level === 'start' && /^public activity: (\S+)$/.exec(e.line || '');
  if (open && open[1].startsWith(config.streamWatchUrl)) { s.activityUrl = open[1]; publish(s, { type: 'status', status: status(s.handle) }); }
  const failed = /^beetle-failed\|([^|]*)\|([^|]*)\|(.*)$/.exec(e.line || '');
  if (failed) {
    const [, where, what, error] = failed;
    const carbon = where.startsWith('beetle:') ? where.slice(7) : null;
    if (carbon) {
      const live = [...s.turns.keys()].find((k) => carbonOf(k) === carbon);
      if (live) return endTurn(s, live, { stopReason: 'error', error });
      const entry = { id: id(8), role: 'silicon', text: '', steps: [], at: now(), error: what === 'send' ? `Could not start: ${error}` : error };
      appendJsonl(chatFile(s.handle, carbon), entry);
      publish(s, { type: 'turn.end', carbon, session: where, entry });
    }
    return log(s, 'error', `${what} failed${where ? ` in ${where}` : ''}: ${error}`);
  }
  log(s, e.level || 'log', e.line || '');
  // The runtime let go of this session (a new session was asked for, or a send failed): the end of its turn, if one
  // comes at all, no longer comes under its name. The Beetle chat's own failed send is ended above.
  const over = (e.level === 'session' && /^(\S+) restarted$/.exec(e.line || '')) || (e.level === 'error' && /^send to (\S+) failed: /.exec(e.line || ''));
  if (!over) return undefined;
  doing(s, over[1], null);
  if (e.level === 'session') endTurn(s, over[1], { stopReason: 'cancelled' });
  else if (!carbonOf(over[1])) endTurn(s, over[1], { stopReason: 'error', error: e.line.slice(over[0].length) });
  return undefined;
}

function onEvent(s, e) {
  if (!e || typeof e !== 'object') return undefined;
  if (e.kind === 'omni') { atWork(s, e); return onOmni(s, e.session, e.update || {}); }
  if (e.kind === 'log') return onLog(s, e);
  if (e.kind === 'news') return onNews(s, e);
  if (e.kind === 'out') {
    const line = String(e.line || '');
    if (!/^\d\d:\d\d:\d\d \[/.test(line) && line.trim()) log(s, 'out', line);     // stamped lines also arrive as events
    return undefined;
  }
  if (e.kind === 'exit') {
    s.exitCode = Number.isInteger(e.code) ? e.code : null;
    return undefined;
  }
  if (e.kind === 'listening') {
    s.port = e.port;
    s.stateDir = e.state_dir || '';
    return undefined;
  }
  if (e.kind === 'started') {
    s.info = e;
    s.state = 'running';
    s.since = now();
    s.healthy = setTimeout(() => { s.restarts = 0; }, 60000);
    handOver(s);
    log(s, 'start', `si:${s.handle} is running${s.child?.pid ? ` (process ${s.child.pid})` : ''}.`);
    tingStep(s, () => attachTing(s)).catch((err) => log(s, 'error', `Could not set up notifications: ${err.message}`));
    try { watchRing(s, silicons.load(s.handle)); } catch { /* removed while it started */ }
    return publish(s, { type: 'status', status: status(s.handle) });
  }
  return undefined;
}

// ---------- notifications (Ting) ----------
// Ring calls, and anything else an app sends the silicon through Ting, arrive at the runtime's
// /ting address. Ting's receiver on this host delivers them there, so every start signs the
// silicon in to Ting (once) and points its hook at the port it is listening on now. When it stops,
// the hook is detached again: Ting keeps what comes meanwhile for its next start, rather than
// sending it to a port nothing listens on, or that another silicon is given next.

// SILICON_HOME for the silicon's apps: their sign-ins, kept in the runtime's state folder.
const appHome = (s) => path.join(s.stateDir || path.join(silicons.homeOf(s.handle), '.silicon', (silicons.anonMode() ? 'anon' : `si:${s.handle}`).replace(/[^\w.-]/g, '_')), 'home');
// Its Home's agent, which runs the silicon's apps' commands (Ting, Ring, Silicon Accounts) as the
// Home, inside it: the apps' sign-ins are in the silicon's folder, and the runtime they point Ting
// at listens only inside the Home.
const ownerOf_ = (s) => s.owner || silicons.load(s.handle).owner;
const homeAgent = (s) => sandbox.agent(ownerOf_(s));
const hookUrl = (h) => String(h.url || h.destination || h.local_url || '');
const localHook = (h) => /^http:\/\/127\.0\.0\.1:\d+\/ting$/.test(hookUrl(h));

// One silicon's hook changes run one after another, so a detach never undoes the attach after it.
function tingStep(s, step) {
  const done = (s.tingSteps || Promise.resolve()).then(step);
  s.tingSteps = done.catch(() => {});
  return done;
}
// A stop waits for them, but never more than a few seconds: Ting being slow holds nothing up.
const tingSettled = (s) => Promise.race([s.tingSteps, new Promise((resolve) => { setTimeout(resolve, 5000).unref(); })]);

async function detachTing(s) {
  if (config.dev || config.fakeOmni || s.tingAttached === false) return;
  const home = await homeAgent(s);
  const env = { SILICON_HOME: appHome(s) };
  if (!(await home.exists(path.join(env.SILICON_HOME, '.ting', 'session.json')))) return;     // never signed in to Ting here
  // Only Ting's receiver in its Home knows where a hook leads. While it is down (each restart of
  // Beetle ends it) every hook is listed with no address, and none would look like this silicon's.
  // So it is started first, which needs no sign-in. A hook still listed with no address leaves the
  // question open: the next stop asks again.
  if ((await home.run(['ting', 'daemon', 'start', '--json'], { env, timeout: 15000 })).missing) return;
  const listed = await home.run(['ting', 'webhook', 'list', '--json'], { env, timeout: 10000 });
  const hooks = tryJson(listed.stdout, {})?.items;
  if (!listed.ok || !Array.isArray(hooks)) return;
  const open = hooks.filter((x) => x && x.state !== 'detached');
  let left = 0;
  for (const h of open.filter(localHook)) {
    if (!(await home.run(['ting', 'unhook', String(h.id || h.hook_id), '--json'], { env, timeout: 10000 })).ok) left += 1;
  }
  if (left) log(s, 'warning', 'Could not detach its notifications: Ting may send them to the port it had until it starts again.');
  else if (open.some((h) => !hookUrl(h))) log(s, 'warning', 'Could not detach its notifications: Ting’s receiver here did not say where they go. Beetle tries again when it next stops.');
  else s.tingAttached = false;
}

async function attachTing(s) {
  if (config.dev || s.fake || !s.port || !s.stateDir) return;
  const port = s.port;
  const home = await homeAgent(s);
  const env = { SILICON_HOME: path.join(s.stateDir, 'home') };
  const ting = (args, input) => home.run(['ting', ...args, '--json'], { env, input, timeout: 30000 });
  const said = (r) => tryJson(r.stdout, null)?.error?.message || r.stderr || r.stdout || 'no answer';

  let r = await ting(['login', 'status']);
  if (r.missing) {
    log(s, 'error', 'Ting is not installed on this host, so calls and notifications can’t reach this silicon. Install it: silicon-apps install ting --yes');
    return;
  }
  if (!tryJson(r.stdout, {})?.authenticated) {
    const slt = await home.run(['silicon-accounts', 'login', '--app', 'ting', '--quiet'], { env, timeout: 30000 });
    const token = slt.stdout.split('\n').pop().trim();
    if (!slt.ok || !token) { log(s, 'error', `Could not sign in to Ting: ${said(slt)}`); return; }
    r = await ting(['login', '--token-stdin'], `${token}\n`);
    if (!r.ok) { log(s, 'error', `Could not sign in to Ting: ${said(r)}`); return; }
  }
  if (s.port !== port || !s.child) return;                // it restarted meanwhile; that start does this

  const url = `http://127.0.0.1:${port}/ting`;
  const listed = tryJson((await ting(['webhook', 'list'])).stdout, {});
  const hooks = Array.isArray(listed?.items) ? listed.items : [];
  const mine = hooks.find(localHook) || (hooks.length === 1 ? hooks[0] : null);
  const hookId = mine?.id || mine?.hook_id || '';
  r = await ting(['webhook', url, ...(hookId ? ['--id', String(hookId)] : [])]);
  if (!r.ok && hookId) r = await ting(['webhook', url, '--id', String(hookId), '--takeover']);
  if (!r.ok) { log(s, 'error', `Could not attach notifications: ${said(r)}`); return; }
  s.tingAttached = true;
  await ting(['daemon', 'reconnect']);
  log(s, 'start', 'Notifications are attached: calls and messages from apps reach this silicon.');
}

// ---------- calls, while Ring's tings can't get through ----------
// Silicon Ring names its tings in three parts (ring.call.incoming), and Ting has refused such names
// since 0.4.0, so no call, voicemail or request from a call's representative reaches a silicon through
// Ting. Until Ring has two-part names, Beetle asks Ring itself, as the silicon, and hands the runtime
// each new one as Ring would have, plus `by`: the runtime names the sender from it, where Ring's
// `from` is an account.

const TING_API = (process.env.TING_API_URL || 'https://backend.ting.teamofsilicons.com').replace(/\/$/, '');
const CALLS_EVERY = 4000;
const VOICEMAIL_EVERY = 30000;
const GATE_EVERY = 600e3;
const ringGate = { at: 0, fixed: false, asking: null };
// The tings the watch stands in for, by the words of their names.
const STOOD_IN = [['call', 'incoming'], ['voicemail', 'received'], ['delegation', 'created']];

// Ring's tings get through once Ting lists a two-part type of Ring's for each of those
// (ring.callIncoming, with the words in any case or order). Any other new type of Ring's says nothing
// about these. Asked every ten minutes, by whichever watch asks first; a check that gets no answer
// keeps the last one and is tried again in five.
function ringFixed() {
  if (Date.now() - ringGate.at < GATE_EVERY) return Promise.resolve(ringGate.fixed);
  ringGate.asking ||= (async () => {
    let fixed = null;
    try {
      const found = new Set();
      for (let page = 0, cursor = ''; page < 5; page += 1) {
        const r = await api(`${TING_API}/v1/apps/ring/types?limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`, { timeout: 15000 });
        if (!r.ok || !Array.isArray(r.data?.items)) { fixed = null; break; }
        for (const t of r.data.items) {
          const [app, name, ...more] = String(t?.type || '').toLowerCase().split('.');
          if (app !== 'ring' || !name || more.length) continue;
          STOOD_IN.forEach(([a, b], i) => { if (name === a + b || name === b + a) found.add(i); });
        }
        fixed = found.size === STOOD_IN.length;
        cursor = String(r.data.next_cursor || '');
        if (fixed || !cursor) break;
      }
    } catch { fixed = null; }
    ringGate.fixed = fixed ?? ringGate.fixed;
    ringGate.at = fixed === null ? Date.now() - GATE_EVERY / 2 : Date.now();
  })().finally(() => { ringGate.asking = null; });
  return ringGate.asking.then(() => ringGate.fixed);
}
// Whether to watch: as BEETLE_RING_WATCH says, or else for as long as Ring's tings can't get through.
const watchNeeded = () => (config.ringWatch === 'auto' ? ringFixed().then((fixed) => !fixed) : Promise.resolve(config.ringWatch === 'always'));

const remember = (seen, key) => { seen.add(key); if (seen.size > 500) seen.delete(seen.values().next().value); };

// What the watch told a silicon is kept in Beetle's record of it, so a restart of Beetle neither tells a
// voicemail again nor loses one left while it was down. `since`: when Beetle began watching for it,
// less two minutes for a message being recorded then. Anything older is not news. For a silicon it has
// kept nothing for, that is when this Beetle started, paused or not: Ring's tings would have reached
// it from then on, a paused one's at its next start. It is cleared while Ring's own tings get through,
// since those reach the silicon without Beetle.
const BOOTED = Date.now();
function seenOf(s) {
  if (!s.ringSeen) {
    const got = records.ringSeen(s.handle);
    const kept = got && typeof got === 'object' ? got : {};
    const ids = (list) => (Array.isArray(list) ? list.filter((x) => typeof x === 'string').slice(-500) : []);
    const since = Date.parse(kept.since);
    const saved = Number.isFinite(since) || kept.since === null;
    s.ringSeen = { since: Number.isFinite(since) ? since : saved ? null : BOOTED - 120000, saved, voicemail: new Set(ids(kept.voicemail)), delegations: new Set(ids(kept.delegations)) };
  }
  return s.ringSeen;
}
function keepSeen(s) {
  if (!s.ringSeen) return;
  const { since, voicemail, delegations } = s.ringSeen;
  try {
    // Removed meanwhile: never written back into being.
    if (records.saveRingSeen(s.handle, { since: since === null ? null : new Date(since).toISOString(), voicemail: [...voicemail], delegations: [...delegations] })) s.ringSeen.saved = true;
  } catch { /* kept in memory, and written with the next one */ }
}
// Sets its `since`, when given, and writes it down at the first chance, so a later restart of Beetle
// does not move it on.
function keepSince(s, since) {
  const seen = seenOf(s);
  if (since !== undefined && since !== seen.since) Object.assign(seen, { since, saved: false });
  if (!seen.saved) keepSeen(s);
}

// While the silicon is signed in to Ring, asks it for invitations ringing the silicon and requests
// from its representative on a call it took (every 4 s), and for new voicemail (every 30 s), one ask
// at a time, for as long as this run of it lasts. A call is told once per run, since a new run did
// not hear it; a voicemail or a request only once.
function watchRing(s, spec) {
  unwatchRing(s);
  const w = { child: s.child, timer: null, calls: new Set(), voicemailAt: 0, failures: 0, said: false, saidRequests: false };
  s.ringWatch = w;
  const seen = seenOf(s);
  const env = { SILICON_HOME: appHome(s) };
  const live = () => s.ringWatch === w && s.child === w.child && !!s.child;
  const isMe = (a) => !!a && (a.id === spec.id || (!!spec.uuid && a.uuid === spec.uuid));
  // Asked as the silicon, in its Home, where its Ring sign-in is. What Ring answers through it is
  // read as the Home's word: only these fields, and only as data.
  const ring = async (args) => {
    const r = await (await homeAgent(s)).run(['ring', ...args, '--json'], { env, timeout: 20000 });
    if (r.missing) throw Object.assign(new Error('Ring is not installed on this host.'), { missing: true });
    const out = tryJson(r.stdout, null);
    if (!r.ok || !out) throw new Error(tryJson(r.stderr, null)?.error?.message || r.stderr.split('\n').pop() || `ring exited (${r.code})`);
    return out;
  };
  // A call is only worth something while it rings, so one it did not hear is told again by its next run,
  // if it still rings. The rest is kept until it has it (`key`).
  const tell = async (type, data, line, key, moment) => {
    if (!live()) return false;
    if (!key) await ting(s, type, data);
    else if (!keep(s, { key, type, data, moment })) return true;
    else if (isUp(s)) hand(s, [key], type, data);
    log(s, 'event', line);
    return true;
  };
  // Not from before Beetle began watching for it.
  const news = (at) => seen.since !== null && Date.parse(at) >= seen.since;
  const calls = async () => {
    for (const call of (await ring(['call', 'history', '--state', 'ringing,active', '--limit', '20'])).items || []) {
      const joined = (call.participants || []).filter((p) => p.state === 'joined');
      for (const inv of call.invitations || []) {
        if (!isMe(inv.to) || inv.state !== 'ringing' || inv.silenced || !(Date.parse(inv.expires_at) > Date.now()) || w.calls.has(inv.invitation_id)) continue;
        const data = { ringid: call.ringid, invitation_id: inv.invitation_id, from: inv.from, participants: joined.map((p) => p.account), expires_at: inv.expires_at, hint: `ring call accept ${call.ringid} --start …`, to: inv.to.id, by: inv.from?.id || '' };
        if (await tell('ring.call.incoming', data, `${inv.from?.id || 'Someone'} is calling on Ring.`)) remember(w.calls, inv.invitation_id);
      }
      if (call.ringid && call.state === 'active' && joined.some((p) => isMe(p.account))) await requests(call, joined);
    }
  };
  // On a call it took, its representative asks it for help with a delegation. Each is told once, as
  // a ring.delegation.created, so it reaches the session the call went to.
  const requests = async (call, joined) => {
    let open;
    try {
      open = (await ring(['delegation', 'ls', call.ringid, '--status', 'open'])).items || [];
    } catch (e) {
      if (e.missing) throw e;
      if (!w.saidRequests) { w.saidRequests = true; log(s, 'warning', `Could not check Ring for requests on a call: ${e.message}`); }
      return;                                     // asked again on the next round; calls are not held up
    }
    const other = joined.map((p) => p.account).find((a) => a && !isMe(a))?.id || '';
    for (const d of open) {
      if (d.status !== 'open' || seen.delegations.has(d.delegation_id) || !news(d.created_at)) continue;
      const data = { ringid: d.ringid || call.ringid, delegation_id: d.delegation_id, request: d.request ?? null, context: d.context || [], to: spec.id, by: other };
      if (await tell('ring.delegation.created', data, `Its representative on the call${other ? ` with ${other}` : ''} asked for help.`, `ring|${d.delegation_id}`, true)) { remember(seen.delegations, d.delegation_id); keepSeen(s); }
    }
  };
  const voicemail = async () => {
    for (const vm of (await ring(['voicemail', 'ls', '--limit', '20'])).items || []) {
      if (vm.read || seen.voicemail.has(vm.voicemail_id) || !news(vm.created_at)) continue;
      const data = { voicemail_id: vm.voicemail_id, ringid: vm.ringid, from: vm.from, reason: vm.reason, transcript: vm.transcript ?? null, to: vm.to?.id || spec.id, by: vm.from?.id || '' };
      if (await tell('ring.voicemail.received', data, `${vm.from?.id || 'Someone'} left a voicemail on Ring.`, `ring|${vm.voicemail_id}`)) { remember(seen.voicemail, vm.voicemail_id); keepSeen(s); }
    }
  };
  const signedIn = path.join(env.SILICON_HOME, '.ring', 'session.json');
  const next = (wait) => { if (live()) w.timer = setTimeout(() => { tick().catch(() => {}); }, wait); };
  const tick = async () => {
    if (!live()) return;
    // Not signed in to Ring (or its Home is not up just now): nothing can ring it. Looked at again soon.
    const home = await homeAgent(s).catch(() => null);
    if (!home || !(await home.exists(signedIn).catch(() => false))) { next(60000); return; }
    try {
      if (!(await watchNeeded())) {
        // Ring's own tings get through (or this host does not watch): what comes now is not Beetle's
        // to tell. Asked again in a while, in case that changes.
        if (!live()) return;
        if (w.said) { w.said = false; log(s, 'start', 'Silicon Ring notifies silicons through Ting again, so Beetle stopped watching for calls.'); }
        keepSince(s, null);
        next(GATE_EVERY);
        return;
      }
      if (!live()) return;
      keepSince(s, seen.since ?? Date.now() - 120000);
      if (!w.said) { w.said = true; log(s, 'start', 'Silicon Ring can’t notify silicons through Ting yet; Beetle is watching for calls itself.'); }
      await calls();
      if (Date.now() - w.voicemailAt >= VOICEMAIL_EVERY) { await voicemail(); w.voicemailAt = Date.now(); }
      w.failures = 0;
      next(CALLS_EVERY);
    } catch (e) {
      if (!live()) return;
      if (e.missing) { log(s, 'warning', `${e.message} Calls reach this silicon only once it is.`); unwatchRing(s, w); return; }
      w.failures += 1;
      if (w.failures === 1) log(s, 'warning', `Could not check Ring for calls: ${e.message}`);
      next(Math.min(CALLS_EVERY * 2 ** w.failures, 300000));
    }
  };
  next(0);
}

function unwatchRing(s, w = s.ringWatch) {
  if (!w) return;
  clearTimeout(w.timer);
  if (s.ringWatch === w) s.ringWatch = null;
}

// ---------- processes ----------

// Home defaults are handed to every running silicon so its runner can update live and new sessions.
export function refreshModelOptions(owner) {
  const categoryOptions = records.home(owner)?.categoryOptions || {};
  for (const s of procs.values()) {
    if (s.owner === owner && s.child?.stdin.writable && !s.stopping) {
      s.child.stdin.write(JSON.stringify({ categoryOptions }) + '\n');
    }
  }
}

export function start(handle) {
  const spec = silicons.load(handle);
  const s = stateOf(handle);
  if (s.child) return status(handle);
  if (!config.interpreter) throw new HttpError(503, 'no_interpreter', 'Silicon is not installed on this host.', 'Install it: silicon-apps install silicon --yes');
  clearTimeout(s.timer);
  s.timer = null;
  s.fake = config.fakeOmni;
  s.owner = spec.owner;
  // It runs in its carbon's Home, on the Home's omni, where their accounts are. The Home's agent has
  // to be up first, and with real models its omni daemon too, or the runtime would start one of its
  // own. Start comes back here once they are.
  if (!s.homeReady) {
    s.stopping = false;
    if (!s.waitingHome) {
      s.waitingHome = true;
      Object.assign(s, { state: 'starting', since: now(), stopping: false, lastError: '' });
      publish(s, { type: 'status', status: status(handle) });
      let notDeployed = false;
      (async () => {
        const home = await sandbox.agent(spec.owner);
        if (!(await home.exists(silicons.fileOf(handle)))) throw new HttpError(409, 'not_deployed', `${spec.id} has no silicon file yet.`, 'Deploy it first.');
        if (!s.fake) await omni.ensureDaemon(homes.omniHome(spec.owner)).catch((e) => log(s, 'error', e.hint ? `${e.message} ${e.hint}` : e.message));
      })().then(() => { s.homeReady = true; }, (e) => {
        s.lastError = e.message;
        notDeployed = e?.code === 'not_deployed';
        log(s, 'error', `Could not start: ${e.message}`);
      }).finally(() => {
        s.waitingHome = false;
        if (s.stopping) return;
        if (s.homeReady) {
          try { start(handle); } catch (e) { s.lastError = e.message; }
          return;
        }
        // Its Home could not be made ready: tried again as a crash would be, while it should run. One
        // with no silicon file is not: that only changes when it is deployed, which starts it.
        s.state = 'crashed';
        s.since = now();
        const again = !notDeployed && silicons.exists(handle) && silicons.load(handle).desired === 'running';
        if (again) {
          const wait = BACKOFF[Math.min(s.restarts, BACKOFF.length - 1)];
          s.restarts += 1;
          s.timer = setTimeout(() => { try { start(handle); } catch (e) { s.lastError = e.message; } }, wait);
        }
        publish(s, { type: 'status', status: status(handle) });
      });
    }
    return status(handle);
  }
  Object.assign(s, { state: 'starting', since: now(), stopping: false, info: null, port: 0, lastError: '', exitCode: null });
  s.turns.clear();
  let child;
  try {
    child = sandbox.startRunner(spec.owner, handle, {
      file: silicons.fileOf(handle), cwd: silicons.homeOf(handle), fake: s.fake,
      env: { BEETLE_SILICON: spec.id, OMNI_HOME: homes.omniHome(spec.owner) },
    });
  } catch (e) {
    s.homeReady = false;
    s.state = 'crashed';
    throw e;
  }
  s.child = child;
  s.handed = null;                                  // nothing given to this run yet (handOver)
  // Its key is the first line it reads: never in its arguments or its environment, where others on
  // this host could see it.
  child.stdin.on('error', () => {});
  child.stdin.write(JSON.stringify({
    token: silicons.keyOf(handle) || '', token_env: `SI_${handle.replace(/\W/g, '_').toUpperCase()}_TOKEN`,
    mindOptions: deployedOptions(spec), categoryOptions: records.home(spec.owner)?.categoryOptions || {},
  }) + '\n');
  log(s, 'start', `Starting ${spec.id}${s.fake ? ' (stand-in mode: no models)' : ''}`);
  // What it writes is read in bounded lines: a runner (or anything in its Home) that writes more
  // than Beetle reads is stopped, as a crash.
  const tooMuch = (why) => {
    log(s, 'error', `${spec.id} was stopped: ${why}.`);
    sandbox.stopRunner(spec.owner, handle, child);
  };
  eachLine(child.stdout, (line) => {
    let e;
    // A line that is not one of the runner's events (something printed straight to its output) is
    // kept in the log as it came, rather than dropped.
    try { e = JSON.parse(line); } catch { if (line.trim()) log(s, 'out', line); return; }
    try { onEvent(s, e); } catch (err) { console.error(`[beetle] ${spec.id}: an event from its runner could not be taken:`, err); }
  }, { ...sandbox.RUNNER_LINES, onTooMuch: tooMuch });
  const errLines = [];
  eachLine(child.stderr, (line) => {
    if (!line.trim()) return;
    errLines.push(line);
    if (errLines.length > 20) errLines.shift();
    log(s, 'error', line);
  }, { ...sandbox.LOG_LINES, onTooMuch: tooMuch });
  child.on('error', (e) => { s.lastError = `Could not start: ${e.message}`; });
  child.on('exit', (exited, signal) => {
    const code = s.exitCode ?? exited;                // what the runner said, past sudo and systemd-run
    clearTimeout(s.healthy);
    s.child = null;
    s.homeReady = false;
    unwatchRing(s);
    tingStep(s, () => detachTing(s)).catch(() => {});
    for (const key of [...s.turns.keys()]) endTurn(s, key, { stopReason: 'error', error: 'The silicon stopped while it was working.' });
    atRest(s);
    s.activityUrl = '';
    const wanted = s.stopping;
    const never = s.state === 'starting';
    s.since = now();
    if (wanted) {
      s.state = s.pausedByCarbon ? 'paused' : 'stopped';
      log(s, 'stop', `${spec.id} ${s.pausedByCarbon ? 'is paused' : 'stopped'}${code || signal ? ` (${signal || `exit ${code}`})` : ''}.`);
    } else {
      s.state = 'crashed';
      crashedOn(s);
      const last = [...s.logs].reverse().find((l) => l.level === 'error' || l.level === 'out');
      s.lastError = errLines.slice(-3).join('\n') || (never && last ? last.line : '') || `It exited (${signal || `code ${code}`}).`;
      log(s, 'error', `${spec.id} stopped unexpectedly (${signal || `exit ${code}`}).`);
      // A file that does not check never starts: retrying would only repeat the same error.
      const again = silicons.exists(handle) && silicons.load(handle).desired === 'running' && !(never && code === 1);
      if (again) {
        const wait = BACKOFF[Math.min(s.restarts, BACKOFF.length - 1)];
        s.restarts += 1;
        log(s, 'start', `Starting it again in ${wait / 1000}s.`);
        s.timer = setTimeout(() => { try { start(handle); } catch (e) { s.lastError = e.message; } }, wait);
      }
    }
    publish(s, { type: 'status', status: status(handle) });
  });
  publish(s, { type: 'status', status: status(handle) });
  return status(handle);
}

export function stop(handle, { paused = false } = {}) {
  const s = stateOf(handle);
  clearTimeout(s.timer);
  s.timer = null;
  unwatchRing(s);
  s.pausedByCarbon = paused;
  if (!s.child) {
    if (s.waitingHome) s.stopping = true;               // it was about to start: don't
    s.state = paused ? 'paused' : 'stopped';
    publish(s, { type: 'status', status: status(handle) });
    tingStep(s, () => detachTing(s)).catch(() => {});    // a hook an earlier run left attached
    return tingSettled(s);
  }
  s.stopping = true;
  // Why it stops is a line of its log: its custodian paused it, Beetle itself is stopping (a restart
  // or an update of Beetle), or it was asked to stop (a restart from its settings, a deploy, its removal).
  log(s, 'stop', closing ? 'Stopping: Beetle itself is stopping or restarting. It starts again when Beetle does.' : paused ? 'Pausing: asked by its custodian.' : 'Stopping: asked by Beetle (a restart, a deploy or its removal).');
  const child = s.child;
  const owner = s.owner;
  return new Promise((resolve) => {
    // Asked to stop over its stdin, as Ctrl-C would; stopped outright if it hasn't in 8 seconds.
    const kill = setTimeout(() => { sandbox.stopRunner(owner, handle, child); }, 8000);
    child.once('exit', () => { clearTimeout(kill); tingSettled(s).then(resolve); });     // its hook is detached as it exits
    try { child.stdin.write('{"stop":true}\n'); } catch { /* going already */ }
  });
}

export async function restart(handle) {
  await stop(handle);
  stateOf(handle).restarts = 0;
  return start(handle);
}

export function forget(handle) {
  procs.delete(handle);
  logbook.forget(handle);
}

// ---------- the chat ----------

export function history(handle, carbon, limit = 200) {
  const s = stateOf(handle);
  const entries = readJsonl(chatFile(handle, carbon), limit);
  const live = [...s.turns.values()].find((t) => ownerOf(s, t.session) === carbon && !t.ended);
  return { entries, live: live ? { id: live.id, startedAt: live.startedAt, steps: live.steps, text: live.text } : null, background: s.background.slice(-15) };
}

// A ting for the runtime, handed over its stdin: its local port is reachable only inside its Home.
// `once`: the keys of what it is, which its runner answers for (onNews).
async function ting(s, type, data, once) {
  if (!s.child || !s.port) throw new HttpError(409, 'not_running', 'This silicon is not running.', 'Start it, then try again.');
  const pipe = s.child.stdin;
  if (!pipe || pipe.destroyed || !pipe.writable) throw new HttpError(503, 'not_reachable', 'The silicon did not take the message.', 'Restart it from its settings.');
  pipe.write(`${JSON.stringify({ ting: { type, id: id(8), data, ...(once ? { once } : {}) } })}\n`);
}

// What a person did or wrote here (a tap on an interface, a message in the Beetle chat), news from their phone
// or computer, and what Ring says while Beetle watches for it, must not be lost because
// it came while the silicon starts, restarts, is being deployed or gets over a crash, or while Beetle itself
// does. It is written down with the silicon's record first, handed over in order while it is up, and struck
// off when its runner says it is in the conversation it is for (runner/beetle_runner.py, follow_news). What
// had not got there when it stopped is handed over at its next start, however long that takes.
//   { key, type, at, tries, moment, data }   a ting as it goes, or, in place of data:
//   { news: { carbon, message, data, needs, chat } }   worded, and given a chat, as it goes (newsWords)
// `moment`: it was only worth something then, which one that comes late says.
const isUp = (s) => !!s.child && s.state === 'running' && !s.stopping && !!s.child.stdin?.writable;
function isComing(s) {
  const spec = silicons.exists(s.handle) ? silicons.load(s.handle) : null;
  return spec?.stage === 'deployed' && spec.desired === 'running' && !(s.state === 'crashed' && !s.timer);
}
const TAKES = 30000;                       // a runtime its runner can't follow: running on this long, it took it
const KEYS = 500;                          // how many keys of what it took are remembered
// Written down, unless it is already, or it took it before: an app may send a thing again.
function keep(s, one) {
  const { waiting, done } = records.held(s.handle);
  if (done.includes(one.key) || waiting.some((x) => x.key === one.key)) return false;
  return records.saveHeld(s.handle, { waiting: [...waiting, { ...one, at: now(), tries: 0 }], done });
}
async function give(s, type, data, key) {
  const { waiting, done } = records.held(s.handle);
  if (done.includes(key)) return { later: false };         // the app sent it again
  if (waiting.some((x) => x.key === key)) return { later: !isUp(s) };
  // Paused, or told to pause: what is written to it now is read by nobody.
  if (!isUp(s) && !isComing(s)) throw new HttpError(409, 'not_running', 'This silicon is not running.', 'Start it, then try again.');
  keep(s, { key, type, data });
  if (!isUp(s)) return { later: true };
  hand(s, [key], type, data);
  return { later: false };
}
function hand(s, keys, type, data) {
  const child = s.child;
  const it = { keys, waits: false };
  s.handed ||= new Map();
  for (const k of keys) s.handed.set(k, it);
  if (!s.info?.news) setTimeout(() => { if (s.child === child && !s.stopping) strike(s, keys); }, TAKES).unref();
  ting(s, type, data, keys).catch((e) => log(s, 'error', `Something kept for it could not be handed over: ${e.message}`));
}
function strike(s, keys) {
  const { waiting, done } = records.held(s.handle);
  const gone = waiting.filter((x) => keys.includes(x.key)).map((x) => x.key);
  for (const k of gone) s.handed?.delete(k);
  if (gone.length) records.saveHeld(s.handle, { waiting: waiting.filter((x) => !gone.includes(x.key)), done: [...done, ...gone].slice(-KEYS) });
}
// Behind a reply it is only in the runtime's memory, so it stays written down until it goes in. One that
// could not be sent (the log says why) stays too, for its next start; not a chat message, whose writer was told.
function onNews(s, e) {
  const keys = Array.isArray(e.keys) ? e.keys.filter((k) => s.handed?.has(k)) : [];
  for (const k of keys) s.handed.get(k).waits = true;
  if (e.state === 'in') strike(s, keys);
  if (e.state === 'failed') strike(s, records.held(s.handle).waiting.filter((x) => x.type === 'beetle.message' && keys.includes(x.key)).map((x) => x.key));
}
// It takes them one by one, so it crashed on the first it had not said a word of. One it stops on three times is let go.
function crashedOn(s) {
  const it = [...(s.handed?.values() || [])].find((x) => !x.waits);
  if (!it) return;
  const { waiting, done } = records.held(s.handle);
  const left = waiting.map((x) => (it.keys.includes(x.key) ? { ...x, tries: (x.tries || 0) + 1 } : x));
  records.saveHeld(s.handle, { waiting: left.filter((x) => !(x.tries >= 3)), done });
  if (left.some((x) => x.tries >= 3)) log(s, 'error', 'Something kept for it was let go: it stopped each time it was given it.');
}
function handOver(s) {
  s.handed = new Map();
  if (Array.isArray(s.info?.news)) strike(s, s.info.news);            // in already, as Beetle was killed or cut off
  if (!isUp(s)) return;                                               // told to stop while it started
  const { waiting } = records.held(s.handle);
  for (const one of waiting.filter((x) => !x.news)) hand(s, [one.key], one.type, { ...one.data, message: [one.data.message, lateWords(one)].filter(Boolean).join('\n') });
  handNews(s, waiting.filter((x) => x.news));
}

// phone.js words news, and finds the chat it goes to: (handle, ones) -> [{ keys, carbon, conversation, message,
// data }], or only its keys and `not`, why it is not to be told any more.
let wording = async () => [];
export const newsWords = (fn) => { wording = fn; };
// One after another, so it hears them as they happened. What it stops before it is given stays kept.
function handNews(s, ones) {
  const { child } = s;
  if (!ones.length) return;
  s.newsLine = (s.newsLine || Promise.resolve()).then(async () => {
    for (const x of await wording(s.handle, ones)) {
      if (s.child !== child || !isUp(s)) return;
      if (x.not) { strike(s, x.keys); log(s, 'event', `Not told something from a phone or computer: ${x.not}`); continue; }
      hand(s, x.keys, 'beetle.phone', { from: x.carbon, message: x.message, conversation_id: x.conversation || conversationOf(x.carbon), phone: x.data, trust: 255 });
    }
  }).catch((e) => log(s, 'error', `News kept for it could not be handed over yet: ${e.message}`));
}

export async function say(handle, account, text, model) {
  const s = stateOf(handle);
  const carbon = account.id;
  text = String(text || '').trim();
  if (!text) throw new HttpError(400, 'empty', 'Write something first.');
  if (text.length > 40000) throw new HttpError(400, 'too_long', 'That message is too long (40,000 characters at most).');
  const entry = { id: id(8), role: 'user', text, at: now(), model: model || undefined };
  // Dev only: a stand-in whose pretend accounts are all out fails the turn as a provider would (blocked.js).
  const refused = s.fake && refusal ? await refusal(silicons.load(handle), model) : null;
  if (!refused) await give(s, 'beetle.message', { from: carbon, message: text, conversation_id: conversationOf(carbon), model: model || '', trust: 255 }, entry.id);
  appendJsonl(chatFile(handle, carbon), entry);
  publish(s, { type: 'message', carbon, entry });
  if (refused) {
    const session = `standin:${conversationOf(carbon)}`;
    onOmni(s, session, { sessionUpdate: 'prompt', text });
    setTimeout(() => onOmni(s, session, { sessionUpdate: 'turn_end', stopReason: 'error', error: refused }), 900);
  }
  return entry;
}
let refusal = null;
export function standInRefusal(fn) { refusal = fn; }

const halting = (handle, account) => { const s = stateOf(handle); s.haltedAt = Date.now(); log(s, 'stop', `${account.id} stopped the reply in progress.`); return s; };
export const halt = (handle, account) => ting(halting(handle, account), 'beetle.stop', { from: account.id, conversation_id: conversationOf(account.id) });

// The same two controls for a session named by something else, such as a DM conversation.
// A base that answers everyone in one session ("main") is stopped and restarted by that name, and
// only its custodian starts it afresh: it is everybody's memory of the conversation, not one chat's.
const sessionOf = (handle, conversation) => (silicons.load(handle).oneSession ? 'main' : String(conversation));
export const haltSession = (handle, account, conversation) => ting(halting(handle, account), 'beetle.stop', { from: account.id, conversation_id: sessionOf(handle, conversation) });
export function freshSession(handle, account, conversation) {
  const spec = silicons.load(handle);
  if (spec.oneSession && spec.owner !== account.id) throw new HttpError(403, 'custodian_only', 'Only its custodian can start a new session.');
  return ting(stateOf(handle), 'beetle.fresh', { from: account.id, conversation_id: sessionOf(handle, conversation) });
}

export async function fresh(handle, account) {
  const s = stateOf(handle);
  await ting(s, 'beetle.fresh', { from: account.id, conversation_id: conversationOf(account.id) });
  const entry = { id: id(8), role: 'divider', text: 'New session', at: now() };
  appendJsonl(chatFile(handle, account.id), entry);
  publish(s, { type: 'message', carbon: account.id, entry });
  return entry;
}

// Something from the carbon's phone or computer (the Beetle app): a rule the silicon set that fired, their
// answer to something, a command that ended. It goes into the carbon's chat with the silicon: their DM chat
// when there is one, else the Beetle chat, whose reply they read. One that is not up, paused too, hears it at
// its next start. `key` is the thing's own, so it is heard once also when it is told here twice; `needs`: the
// parts of the device it tells of, which the silicon must still be allowed when it hears.
export function phoneTing(handle, carbon, message, data, { key = id(12), needs, moment, chat } = {}) {
  const s = stateOf(handle);
  if (!keep(s, { key, type: 'beetle.phone', moment, news: { carbon, message: String(message), data, needs, chat } })) return;
  const up = isUp(s);
  log(s, 'event', `From ${carbon}’s ${data.kind === 'computer' ? 'computer' : `phone: ${data.kind}`}${up ? '' : ' (kept until it is up)'}`);
  if (up) handNews(s, records.held(handle).waiting.filter((x) => x.key === key));
}

// What someone did with an interface it made (interface-live.js): in the session of the chat it is in.
// A silicon whose file was written before there was a handler for these hears it as from the phone.
// `key` is this tap's own. Answers { later }: whether it waits for the silicon to be up.
export async function interfaceTing(handle, carbon, message, data, conversation, key) {
  const s = stateOf(handle);
  const text = await silicons.readFile(silicons.load(handle)).then((f) => f.text, () => '');
  const known = !text || /^on\s+ting\.beetle\.interface\s*:/m.test(text);
  const given = await give(s, known ? 'beetle.interface' : 'beetle.phone', { from: carbon, message: known ? String(message) : `(from your Beetle interface, not a phone) ${message}`, conversation_id: conversation || conversationOf(carbon), interface: data, trust: 255 }, key);
  log(s, 'event', `${carbon} used its interface: ${data.kind}${given.later ? ' (kept until it is up)' : ''}`);
  return given;
}

// What changed under it with a new Beetle, and what to try (updates.js): where it hears everything else when
// that is one session, and otherwise in a session of its own. Nobody's chat shows it. `key`: heard once.
export async function updateTing(handle, message, key) {
  const s = stateOf(handle);
  const spec = silicons.load(handle);
  const text = await silicons.readFile(spec).then((f) => f.text, () => '');
  const known = !text || /^on\s+ting\.beetle\.update\s*:/m.test(text);
  const given = await give(s, known ? 'beetle.update' : 'beetle.phone', { from: spec.owner, message: known ? message : `(from Beetle itself, not a phone) ${message}`, conversation_id: spec.oneSession ? 'main' : 'beetle-update', trust: 255 }, key);
  log(s, 'event', 'It was told what changed with this Beetle.');
  return given;
}

// A message the silicon sends on its own, through the beetle-interface app.
export function fromSilicon(handle, carbon, text) {
  const s = stateOf(handle);
  const entry = { id: id(8), role: 'silicon', text: String(text).slice(0, 40000), steps: [], at: now(), unprompted: true };
  appendJsonl(chatFile(handle, carbon), entry);
  publish(s, { type: 'turn.end', carbon, entry });
  return entry;
}

export function notify(handle, event) {
  publish(stateOf(handle), event);
}

// A silicon deployed by an older Beetle starts on the file this one writes for it, when that checks,
// and on this Beetle's prompt. Whatever goes wrong here, it still starts.
async function refreshFile(spec) {
  const s = stateOf(spec.handle);
  const say = (level, line) => { log(s, level, line); console.log(`[beetle] ${spec.id}: ${line}`); };
  try {
    const r = await silicons.refreshFile(spec);
    if (r.written) say('start', 'Its silicon file was brought up to date with this Beetle.');
    if (r.error) say('warning', `Its silicon file was kept as it was: the one this Beetle writes does not check (${r.error}).`);
  } catch (e) {
    say('warning', `Its silicon file was kept as it was: ${e.message}`);
    if (['home_unavailable', 'sandbox_failed'].includes(e.code)) return;       // its Home does not come up: not asked twice more
  }
  try {
    if ((await silicons.refreshPrompt(spec)).written) say('start', 'Its Beetle prompt was brought up to date with this Beetle.');
  } catch (e) {
    say('warning', `Its Beetle prompt was kept as it was: ${e.message}`);
  }
  try {
    if (await silicons.refreshLogin(spec)) say('start', `Its beetle-interface app now reaches Beetle at ${silicons.interfaceUrl()}.`);
  } catch (e) {
    say('warning', `Its beetle-interface login could not be brought up to date: ${e.message}`);
  }
}

const ownedByBeetle = (dir) => { try { return fs.lstatSync(dir).uid === process.getuid(); } catch { return false; } };

// `before`: what is brought up to date before any of them starts (updates.js). They start whatever comes of it.
export async function boot(before = async () => {}) {
  // No Home's agent starts before this is done (wallsReady), even for a request that comes in
  // meanwhile: an agent sees only the folders its Home had when it started.
  try {
    await prepare();
  } catch (e) {
    // Each step catches its own failures; this is for one nobody foresaw. Silicons still start:
    // the helper keeps the walls whatever was left undone, and a folder not yet handed over fails
    // only its own silicon's start.
    console.error(`[beetle] Getting the Homes ready stopped partway: ${e.stack || e.message}`);
  } finally {
    sandbox.wallsReady();
  }
  // Each silicon is started, or kept paused, once its file is up to date, by its settings as they are
  // then: Beetle already answers while files are checked, so its custodian may have paused, resumed or
  // removed it meanwhile.
  await before().catch((e) => console.error(`[beetle] Not everything could be brought up to date before the silicons start: ${e.stack || e.message}`));
  const specNow = (handle) => { try { return silicons.exists(handle) ? silicons.load(handle) : null; } catch { return null; } };
  for (const { handle } of silicons.all()) {
    const was = specNow(handle);
    if (was?.stage === 'deployed') await refreshFile(was);
    const spec = specNow(handle);
    if (spec?.stage !== 'deployed') continue;
    const s = stateOf(handle);
    if (config.ringWatch !== 'never') keepSince(s);          // so a restart before it runs keeps where watching began
    if (spec.desired === 'running') {
      try { start(handle); } catch (e) { s.lastError = e.message; }
    } else if (spec.desired === 'paused' && !s.child && !s.waitingHome) {
      s.state = 'paused';
      tingStep(s, () => detachTing(s)).catch(() => {});      // a paused silicon keeps no hook attached
    }
  }
}

// What a boot does before any Home runs.
async function prepare() {
  // Whatever a Beetle before this one left running in a Home is stopped first.
  await sandbox.reset().catch((e) => console.error(`[beetle] ${e.message}`));
  // Records that used to be in silicons' folders, and Homes' notes, move into Beetle's own data.
  try {
    const moved = records.moveIn(silicons.siliconsDir);
    if (moved.length) console.log(`[beetle] Moved Beetle's records of ${moved.map((h) => `si:${h}`).join(', ')} out of their folders.`);
    const notes = records.moveHomeNotesIn();
    if (notes.length) console.log(`[beetle] Moved the notes of ${notes.length} Home(s) into Beetle's records.`);
  } catch (e) {
    console.error(`[beetle] Could not move records into Beetle's data: ${e.message}`);
  }
  // Silicons made before Homes kept their own omni folder. The first one of each carbon that has
  // accounts in it becomes their Home's, so nobody connects again.
  const byOwner = new Map();
  for (const spec of silicons.all()) byOwner.set(spec.owner, [...(byOwner.get(spec.owner) || []), path.join(silicons.homeOf(spec.handle), '.omni')]);
  for (const [owner, folders] of byOwner) {
    try { if (await homes.adopt(owner, folders)) console.log(`[beetle] ${owner}'s Home took over the accounts of one of their silicons.`); } catch (e) { console.error('[beetle] Could not move accounts into a Home:', e.message); }
  }
  // With walls between Homes, each Home and the folders of its silicons from before Homes (still in
  // data/silicons/) are handed to the Home's own user, once. Their paths stay as they are, so the
  // sign-ins and conversations omni keeps by path carry on.
  if (sandbox.isolated) {
    for (const spec of silicons.all()) {
      const dir = silicons.homeOf(spec.handle);
      const legacy = dir === path.join(silicons.siliconsDir, spec.handle);
      // Done once, unless its folder was handed back to Beetle since (beetle-home release-all).
      if (spec.walled && !(legacy && ownedByBeetle(dir))) continue;
      try {
        await sandbox.ensureHome(spec.owner);
        if (legacy) await sandbox.adopt(spec.owner, dir);
        const cur = silicons.load(spec.handle);
        cur.walled = true;
        silicons.save(cur);
        console.log(`[beetle] ${spec.id} now runs inside ${spec.owner}'s Home.`);
      } catch (e) {
        console.error(`[beetle] Could not move ${spec.id} into ${spec.owner}'s Home: ${e.message}`);
      }
    }
  }
}

let closing = false;
export async function shutdown() {
  closing = true;
  await Promise.all([...procs.keys()].map((h) => stop(h)));
  sandbox.stopAll();
}

// A Home's agent stopped (it is started again when next needed): its silicons wait for it again
// before they next start, and so does its omni daemon, which ran in it. If some of them are running
// on models, the daemon is brought back at once: a silicon that finds none starts one of its own,
// inside its own unit, which would go when that silicon stops. (Not after an agent that never came up:
// that is tried again when next needed.)
sandbox.onAgentDeath((carbon, wasUp) => {
  let onModels = false;
  for (const s of procs.values()) {
    if (s.owner !== carbon) continue;
    s.homeReady = false;
    if (s.child && !s.fake) onModels = true;
  }
  if (!onModels || !wasUp || closing) return;
  setTimeout(() => {
    if (closing) return;
    omni.ensureDaemon(homes.omniHome(carbon)).catch((e) => console.error(`[beetle] ${carbon}'s omni could not be started again: ${e.message}`));
  }, 1000).unref();
});
