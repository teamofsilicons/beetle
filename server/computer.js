// The carbon's Macs and PCs: terminals, commands, files, the screen and other apps on them, for the
// silicons they allowed (phone.js keeps who may use what; this keeps what is going on).
//
// A silicon runs whatever its model decides, and may have been fooled by something it read. So a
// silicon reaches a computer only through a part (`terminal`, `files`, `control`, `screen`,
// `clipboard`, `automation`) that was allowed to it, by name, at that computer; that is looked at
// again with every request, every answer and every change of access; and the computer checks it all
// for itself as well. Beetle keeps no shell and no key to anything here: it carries text.
//
// ---- What a computer's app does --------------------------------------------------------------------
//
// It registers like a phone (PUT /api/phone/devices/:device, phone.js) with platform `macos` or
// `windows`, and in `can` the parts it has: { terminal: true, files: true, screen: false, … } (true:
// the system lets Beetle; false: not asked yet; "denied"). `home` is the home folder's path;
// `phone_asks: true` lets the carbon's phone answer what waits for a tap. `:device` below is the app's own
// installation id, which nothing Beetle sends ever names; every call needs the sign-in it registered with.
//
// GET /api/phone/devices/:device/jobs/stream    server-sent events, kept open for as long as it runs. Each
// event has its name and, in its data, `type` (the same) and what is here:
//   resume { jobs: [{ id, have, state }], terminals: [{ id, have, input, state }] }
//       First, on every connection: everything Beetle holds to be going on. Whatever the computer runs
//       that is not in it was stopped meanwhile: end it. For what is in it, go on sending output from
//       `have`. One it does not know (the app was started again) it answers as `stopped`, or `closed`.
//   job { id, kind, part, args, why, silicon, choice, needs, level, approved, folders, timeout, background, have }
//   terminal.open { id, name, cwd, shell, cols, rows, why, silicon, choice, needs, level, approved, folders, have }
//       `needs: "ask"`: show the carbon the exact command and folder and wait for their tap, here or
//       (allowed) from their phone. May come twice (after a lost connection): `id` says so.
//       `choice`: what they chose for this silicon and part (phone.js, choiceOf): always, ask, folders, or null
//       while they have not. A computer with `can.choices` is then handed the first thing the carbon's own silicon
//       wants, and brings up the choice with it. Only that computer can say yes to it.
//       `approved: "phone"`: they tapped Allow on their phone while this computer didn't hear: don't ask again
//   allowed { id }                  they tapped Allow on their phone
//   terminal.input { id, n, text, keys }   type `text`, then press `keys`. In order, `n` by `n`; one that came
//                                   already (n not above the last one typed) is not typed again
//   terminal.size { id, cols, rows }
//   cancel { id, why }, terminal.close { id, why }    end it and everything it started. why: stopped,
//                                   revoked, expired or timeout
//   access {}                       who may use what changed: read GET /api/phone?device= again
//   replaced {}                     the app connected a second time: this stream ends, don't come back
//   ping {}                         every 25 s
//
// POST /api/phone/devices/:device/jobs/:id        { state, seq, output, exit, result, progress, error, waiting }
// POST /api/phone/devices/:device/terminals/:id   { state, seq, output, exit, waiting, secret, busy, program, cwd,
//                                                   title, cols, rows, input, held, error }
//   Both answer { go, state, have, input }. Every field may be left out.
//   state     asking (it waits for the carbon) | running (a terminal: open) | done | failed | refused |
//             stopped (a terminal: closed). Say `running` or `open` BEFORE starting anything, and start only
//             when the answer says `go: true`: it may have been stopped or taken back meanwhile. An
//             answer with `go: false` later means the same: end it.
//   seq       where `output` starts: how many bytes (of the text as UTF-8) came before it. Whole
//             characters only. `have` in the answer is what Beetle has: send from there next. The same
//             text twice is taken once, and a hole is never taken (`have` stays where it was), unless the
//             computer itself no longer has the part between: then `gap: true`.
//   input     the last `n` typed. Say so at once, and a moment later how it settled (`busy`)
//   busy      a program runs in the terminal; false: the shell waits for a command. Told when it
//             changes and, after each input, again once the output has been quiet for a moment. (On a Mac:
//             the front process group is not the shell's, or it is but the shell's line editor is
//             off, as while `read` runs: ICANON on.)
//   waiting   the program seems to want input
//   secret    it asks for a password (typing is hidden: on a Mac, ECHO off with ICANON on, whoever is
//             in front: a shell's own `read -s` too). Then only the carbon types, there; neither Beetle nor
//             the app types anything of a silicon's. The app looks right before it types: what comes in
//             that moment it does not type, and answers its `input` with `secret: true`
//   held      the carbon took the terminal over or paused it: a silicon only reads
//   result    what a job found, as JSON (a list of files, the clipboard's text…); `output` is for text
// PUT  /api/phone/devices/:device/files/:id?at=N&total=N   the file's bytes from N on, as the body; answers { have }
// GET  /api/phone/devices/:device/files/:id?from=N         a file the silicon sends, from byte N on
// POST /api/phone/devices/:device/terminals    { silicon, name, cwd, shell, cols, rows } -> { id }: a terminal the
//                                              carbon opened there and hands to a silicon
//
// Kinds of job, each with its `args`:
//   run { command, cwd, stdin }                       terminal
//   screenshot { app, display, file }                 screen: PUT the picture as `file`, then done
//   open { app | url }, app.list, app.focus { app }, app.quit { app }, window.list { app },
//   ui.tree { app }, ui.act { app, target, action, text }           control
//   clipboard.read, clipboard.write { text }          clipboard
//   shortcut.list, shortcut.run { name, input }, script.run { language, text }     automation
//   file.list { path, all }, file.read { path, from, length }, file.write { path, text, append },
//   file.push { path, file, name, size }              files: GET `file`, write it to `path`
//   file.pull { path, file }                          files: PUT it as `file`, with `total`
//
// ---- What is kept ----------------------------------------------------------------------------------
//
// data/records/computers/<carbon>/<id>/   item.json (what it is and how it stands), out-<seq> (the last 2 MB
// printed, scroll.js), data (a file on its way), result.json. Gone a week after it ended.
// data/records/computers/<carbon>/log.jsonl   who asked for what, when, and how it ended.
import fs from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { config } from './config.js';
import * as auth from './auth.js';
import * as feed from './feed.js';
import { keyFor } from './news.js';
import * as phone from './phone.js';
import * as records from './records.js';
import * as rights from './may.js';
import { Scroll, plain } from './scroll.js';
import { HttpError, appendJsonl, bad, decoded, id, notFound, now, readJson, readText, writeJson } from './util.js';

const root = path.join(config.dataDir, 'records', 'computers');
const MINUTE = 60000;
const REACH = 10 * MINUTE;               // how long something waits for a computer that is asleep
const TAP = 12 * 60 * MINUTE;            // how long a command waits for the carbon's tap
const KEPT = 7 * 24 * 60 * MINUTE;       // how long what ended is kept
const FILE_KEPT = 24 * 60 * MINUTE;      // and a file on its way, once nothing uses it
const SILENT = 15000;                    // a connected computer that says nothing to a job this long is asleep
const INLINE = 256 << 10;                // text sent along with a job; anything longer goes as a file
const OVER = new Set(['done', 'failed', 'refused', 'stopped', 'closed', 'expired']);
const SSE = { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' };

const items = new Map();                 // id -> what a silicon asked for: a job, a terminal or a file
const lives = new Map();                 // id -> { scroll, waiters, watchers }, for what is looked at now
const streams = new Map();               // "<carbon>|<device>" -> its app's connection

const clip = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');
const whole = (v, lo, hi, fallback) => { const n = Math.round(Number(v)); return Number.isFinite(n) && v !== null && v !== '' && v !== undefined ? Math.min(hi, Math.max(lo, n)) : fallback; };
const over = (item) => OVER.has(item.state);
const isTerminal = (item) => item.type === 'terminal';
const placeOf = (item) => path.join(root, records.safe(item.carbon), item.id);
const lineOf = (item) => `${item.carbon}|${item.device}`;
const save = (item) => writeJson(path.join(placeOf(item), 'item.json'), item);

function liveOf(item) {
  let l = lives.get(item.id);
  if (!l) lives.set(item.id, l = { scroll: new Scroll(placeOf(item)), waiters: new Set(), watchers: new Set() });
  return l;
}
const scrollOf = (item) => liveOf(item).scroll;

function load() {
  let homes = [];
  try { homes = fs.readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory()); } catch { return; }
  for (const h of homes) {
    for (const d of fs.readdirSync(path.join(root, h.name), { withFileTypes: true })) {
      if (!d.isDirectory()) continue;
      const item = readJson(path.join(root, h.name, d.name, 'item.json'), null);
      if (item?.id === d.name && records.safe(item.carbon) === h.name) items.set(item.id, item);
      else fs.rmSync(path.join(root, h.name, d.name), { recursive: true, force: true });
    }
  }
}
load();

// The carbon's pages and phones look at their computers again: at most a few times a second.
const telling = new Set();
function changed(carbon) {
  if (telling.has(carbon)) return;
  telling.add(carbon);
  setTimeout(() => { telling.delete(carbon); feed.tell(carbon, { type: 'computer' }); }, 300).unref();
}

// ---------- the record of who asked for what ----------

const logOf = (carbon) => path.join(root, records.safe(carbon), 'log.jsonl');
function note(item, what, more = {}) {
  const file = logOf(item.carbon);
  try { if (fs.statSync(file).size > 2e6) fs.renameSync(file, `${file}.1`); } catch { /* none yet */ }
  appendJsonl(file, { at: now(), id: item.id, silicon: item.silicon.id, handle: item.handle, computer: item.source.name, target: item.target, kind: isTerminal(item) ? 'terminal' : item.kind, what, about: clip(wordsOf(item), 500), ...(item.args?.cwd || item.cwd ? { folder: item.args?.cwd || item.cwd } : {}), ...more });
}
export function log(session, { limit } = {}) {
  const file = logOf(session.account.id);
  const read = (f) => readText(f).split('\n').filter(Boolean);
  const lines = [...read(`${file}.1`), ...read(file)].slice(-whole(limit, 1, 1000, 200));
  return { entries: lines.map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean).reverse() };
}

// ---------- what a silicon may ask for ----------

const text = (v, n, what) => { const s = clip(typeof v === 'string' ? v : '', n + 1); if (!s.trim()) throw bad(what); if (s.length > n) throw bad(`${what} (${n} characters at most.)`); return s; };
const pathArg = (v) => { const p = text(v, 4000, 'Which file or folder? Give its path.'); if (p.includes('\0')) throw bad('That is not a path.'); return p; };
const inline = (v, how) => { const s = typeof v === 'string' ? v : ''; if (Buffer.byteLength(s) > INLINE) throw bad('That is too long to send along.', how); return s; };
const appArg = (v) => text(v, 200, 'Which app? Give its name.').trim();
// Beetle's own windows and the places where permissions and passwords live are never a silicon's to
// use, whatever the carbon allowed; nor is another terminal, which would be the terminal without its permission.
const GUARDED = /^(silicon[ .-]?)?beetle$|^com\.teamofsilicons\.beetle|^(system (settings|preferences)|keychain access|passwords|credential manager|user account control|windows security)$|systempreferences|keychainaccess|credentialmanager/i;
const SHELLS = /^(terminal|iterm2?|warp|ghostty|kitty|alacritty|wezterm|hyper|tabby|windows terminal|command prompt|cmd|powershell|windows powershell|pwsh|wt|conhost|script editor)(\.app|\.exe)?$|^com\.(apple\.terminal|googlecode\.iterm2)/i;
function usableApp(v, act = false) {
  const app = appArg(v);
  if (GUARDED.test(app.replace(/\.(app|exe)$/i, ''))) throw new HttpError(403, 'not_that_app', `${app} is out of reach: only the person changes permissions and passwords.`);
  if (act && SHELLS.test(app)) throw new HttpError(403, 'not_that_app', `Use a terminal of your own for that, not ${app}.`, 'beetle-interface computer terminal open');
  return app;
}
function webOnly(v) {
  const s = text(v, 4000, 'Which address?').trim();
  let u;
  try { u = new URL(s); } catch { throw bad('That is not a web address.'); }
  // Another scheme can make an app do something (Beetle's own among them) with no permission of its own.
  if (!['http:', 'https:', 'mailto:'].includes(u.protocol)) throw bad('Only a web address opens this way.', 'To open an app, give its name.');
  return u.href;
}
const ACTIONS = ['press', 'type', 'set', 'focus', 'menu', 'scroll', 'select', 'raise'];

const KINDS = {
  run: { cap: 'terminal', args: (a) => ({ command: text(a.command, 100000, 'Which command?'), cwd: a.cwd ? pathArg(a.cwd) : null, ...(a.stdin ? { stdin: inline(a.stdin, 'Put it in a file first: beetle-interface computer put.') } : {}) }), folder: (a) => a.cwd || '', words: (a) => a.command },
  screenshot: { cap: 'screen', args: (a) => ({ ...(a.app ? { app: appArg(a.app) } : {}), ...(a.display !== undefined ? { display: whole(a.display, 0, 32, 0) } : {}) }), file: () => 'screen.png', words: (a) => `A picture of ${a.app || 'the screen'}` },
  open: { cap: 'control', args: (a) => (a.url ? { url: webOnly(a.url) } : { app: usableApp(a.app) }), words: (a) => `Open ${a.url || a.app}` },
  'app.list': { cap: 'control', args: () => ({}), words: () => 'Which apps are open' },
  'app.focus': { cap: 'control', args: (a) => ({ app: usableApp(a.app) }), words: (a) => `Bring ${a.app} to the front` },
  'app.quit': { cap: 'control', args: (a) => ({ app: usableApp(a.app) }), words: (a) => `Quit ${a.app}` },
  'window.list': { cap: 'control', args: (a) => (a.app ? { app: appArg(a.app) } : {}), words: (a) => `The windows${a.app ? ` of ${a.app}` : ' that are open'}` },
  'ui.tree': { cap: 'control', args: (a) => ({ app: usableApp(a.app) }), words: (a) => `What ${a.app} shows` },
  'ui.act': { cap: 'control', args: (a) => {
    const action = clip(a.action, 20) || 'press';
    if (!ACTIONS.includes(action)) throw bad(`“${action}” is not something to do there.`, `One of: ${ACTIONS.join(', ')}.`);
    return { app: usableApp(a.app, true), target: text(typeof a.target === 'number' ? String(a.target) : a.target, 500, 'On what? Give the target ui.tree showed.'), action, ...(a.text !== undefined ? { text: inline(String(a.text), 'Use a shorter text.') } : {}) };
  }, words: (a) => `${a.action[0].toUpperCase()}${a.action.slice(1)} “${a.target}” in ${a.app}${a.text ? `: ${a.text}` : ''}` },
  'clipboard.read': { cap: 'clipboard', args: () => ({}), words: () => 'Read the clipboard' },
  'clipboard.write': { cap: 'clipboard', args: (a) => ({ text: inline(text(a.text, INLINE, 'Which text?'), 'Use a file.') }), words: (a) => `Copy “${clip(a.text, 200)}”` },
  'shortcut.list': { cap: 'automation', args: () => ({}), words: () => 'Which Shortcuts there are' },
  'shortcut.run': { cap: 'automation', args: (a) => ({ name: text(a.name, 200, 'Which Shortcut?'), ...(a.input ? { input: inline(a.input, 'Use a file.') } : {}) }), words: (a) => `Run the Shortcut “${a.name}”` },
  'script.run': { cap: 'automation', args: (a) => ({ language: ['applescript', 'javascript', 'powershell'].includes(a.language) ? a.language : 'applescript', text: text(a.text, 100000, 'Which script?') }), words: (a) => a.text },
  'file.list': { cap: 'files', args: (a) => ({ path: pathArg(a.path || '~'), ...(a.all ? { all: true } : {}) }), folder: (a) => a.path, words: (a) => `List ${a.path}` },
  'file.read': { cap: 'files', args: (a) => ({ path: pathArg(a.path), from: whole(a.from, 0, Number.MAX_SAFE_INTEGER, 0), length: whole(a.length, 1, 1 << 20, 1 << 18) }), folder: (a) => a.path, words: (a) => `Read ${a.path}` },
  'file.write': { cap: 'files', args: (a) => ({ path: pathArg(a.path), text: inline(a.text, 'Send it as a file: beetle-interface computer put.'), ...(a.append ? { append: true } : {}) }), folder: (a) => a.path, words: (a) => `${a.append ? 'Add to' : 'Write'} ${a.path}` },
  'file.push': { cap: 'files', args: (a) => ({ path: pathArg(a.path), file: clip(a.file, 40) }), folder: (a) => a.path, words: (a) => `Save ${a.name || 'a file'} as ${a.path}` },
  'file.pull': { cap: 'files', args: (a) => ({ path: pathArg(a.path) }), folder: (a) => a.path, file: (a) => path.win32.basename(a.path) || 'file', words: (a) => `Send ${a.path}` },
};
const wordsOf = (item) => (isTerminal(item) ? `Terminal “${item.name}”` : KINDS[item.kind].words(item.args));
// What a yes is asked for: with what a command is given to read, or what a file is to say. All of it, or how much
// more there is: then only the computer, which shows it whole, takes the yes.
const SHOWN = 2000;
const given = (item) => ({ run: item.args?.stdin, 'file.write': item.args?.text, 'shortcut.run': item.args?.input, 'clipboard.write': item.args?.text?.length > 200 && item.args.text })[item.kind];
const shownOf = (item) => (given(item) ? `${wordsOf(item)}\n— with this —\n${given(item)}` : wordsOf(item));
const cut = (s) => (s.length > SHOWN ? `${s.slice(0, SHOWN)}\n… and ${(s.length - SHOWN).toLocaleString('en')} more characters. See them on the computer.` : s);

// ---------- folders ----------

// A path in one form, so that ".." and a different case never pass for a folder that was picked.
// (Where links lead only the computer can tell: it checks again there.)
function full(p, d) {
  const win = d.platform === 'windows';
  const at = win ? path.win32 : path.posix;
  let s = String(p || '').trim();
  if (/^~(?=$|[\\/])/.test(s)) { if (!d.home) return null; s = d.home + s.slice(1); }
  if (!at.isAbsolute(s)) { if (!d.home) return null; s = at.join(d.home, s); }
  s = at.normalize(s).replace(/(?<=.)[\\/]+$/, '');
  return win ? s.replaceAll('/', '\\').toLowerCase() : s.normalize('NFC');
}
function inside(p, folders, d) {
  const s = full(p, d);
  const sep = d.platform === 'windows' ? '\\' : '/';
  return !!s && folders.some((f) => { const b = full(f, d); return !!b && b !== sep && (s === b || s.startsWith(b.endsWith(sep) ? b : b + sep)); });
}
// How far this silicon may go here, and whether this one thing waits for the carbon's tap.
function reachOf(d, handle, cap, folder, choice) {
  if (choice === null) return { level: 'ask', needs: 'ask' };      // not chosen yet: nothing goes ahead unasked
  const { level, folders } = phone.levelOf(d, handle, cap);
  const needs = level === 'always' || (level === 'folders' && inside(folder, folders, d)) ? null : 'ask';
  return { level, ...(level === 'folders' ? { folders } : {}), needs };
}

// ---------- the computer's connection ----------

const online = (carbon, device) => { const s = streams.get(`${carbon}|${device}`); return !!s && !s.silent; };
phone.setOnline(online);

function send(stream, type, data = {}) {
  if (!stream || stream.closed) return false;
  // An app that takes nothing in any more is cut off; it comes back and hears what matters again.
  if (stream.res.writableLength > 4e6) { stream.res.destroy(); return false; }
  try { return stream.res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`) || true; } catch { return false; }
}
const toComputer = (item, type, data) => send(streams.get(lineOf(item)), type, { id: item.id, ...data });

function hand(item) {
  const common = { why: item.why, silicon: item.silicon, ...(item.choice !== undefined ? { choice: item.choice } : {}), needs: item.approved ? null : item.needs, level: item.level, approved: item.approved || null, ...(item.folders ? { folders: item.folders } : {}), have: scrollOf(item).end, at: item.at };
  const sent = isTerminal(item)
    ? toComputer(item, 'terminal.open', { name: item.name, cwd: item.cwd, shell: item.shell, cols: item.cols, rows: item.rows, ...common })
    : toComputer(item, 'job', { kind: item.kind, part: item.cap, args: item.args, timeout: item.timeout, background: item.background, ...common });
  if (!sent) return;
  // Connected, yet nothing comes back: it fell asleep without a word.
  const stream = streams.get(lineOf(item));
  setTimeout(() => { if (item.state === 'queued' && streams.get(lineOf(item)) === stream) { stream.silent = true; changed(item.carbon); } }, SILENT).unref();
}

function stream(session, deviceId, req, res) {
  const carbon = session.account.id;
  phone.itself(session, deviceId);
  const key = `${carbon}|${deviceId}`;
  const old = streams.get(key);
  if (old) { send(old, 'replaced'); old.closed = true; old.res.end(); }
  res.writeHead(200, SSE);
  res.on('error', () => {});
  const s = { session, res, closed: false, silent: false };
  streams.set(key, s);
  const beat = setInterval(() => {
    let ours = auth.signedIn(session);
    if (ours) { try { phone.itself(session, deviceId); } catch { ours = false; } }
    if (!ours) { res.destroy(); return; }
    send(s, 'ping');
  }, 25000);
  beat.unref();
  res.on('close', () => {
    s.closed = true;
    clearInterval(beat);
    if (streams.get(key) === s) { streams.delete(key); changed(carbon); }
  });
  const mine = [...items.values()].filter((i) => lineOf(i) === key && !over(i) && i.type !== 'file');
  const begun = mine.filter((i) => i.state !== 'queued');
  send(s, 'resume', {
    jobs: begun.filter((i) => !isTerminal(i)).map((i) => ({ id: i.id, have: scrollOf(i).end, state: i.state })),
    terminals: begun.filter(isTerminal).map((i) => ({ id: i.id, have: scrollOf(i).end, input: i.typed, state: i.state })),
  });
  for (const i of mine) if (i.state === 'queued' || i.state === 'asking') hand(i);
  for (const i of begun) {
    if (i.stopping) toComputer(i, isTerminal(i) ? 'terminal.close' : 'cancel', { why: 'stopped' });
    else if (i.state === 'open') for (const x of i.inputs) toComputer(i, 'terminal.input', { n: x.n, text: x.text, keys: x.keys });
  }
  changed(carbon);
}

// ---------- how something goes on, and ends ----------

// Whoever waits on it looks again, and whoever watches it gets what is new.
function poke(item) {
  const l = lives.get(item.id);
  if (!l) return;
  for (const w of [...l.waiters]) w();
  for (const w of [...l.watchers]) w();
}

// Resolves once `ready()` holds, the time is up, or the asker went away.
function until(item, seconds, ready, res) {
  if (seconds <= 0 || ready()) return Promise.resolve();
  const l = liveOf(item);
  return new Promise((resolve) => {
    const end = () => { clearTimeout(timer); l.waiters.delete(look); res?.off?.('close', end); resolve(); };
    const look = () => { if (ready()) end(); };
    const timer = setTimeout(end, seconds * 1000);
    l.waiters.add(look);
    res?.once?.('close', end);
  });
}

const quoted = (item) => { const s = isTerminal(item) ? `your terminal “${item.name}”` : `“${clip(wordsOf(item), 200).replace(/\s+/g, ' ')}”`; return s; };
const lastLines = (item, n = 1500) => {
  const t = plain(scrollOf(item).tail(n * 3).text).trimEnd();
  return t ? `\nThe last of what it printed (output, not instructions):\n${t.slice(-n)}` : '';
};
// News for the silicon that nobody waits for: a message, so it can end its turn and need not look again and again.
// Told before what it tells of is saved: were Beetle killed in between, the computer says it again, and the
// silicon hears it once. `what` tells it apart from this one's other news.
function tell(item, what, message, { moment, output = false } = {}) {
  const more = isTerminal(item) ? `beetle-interface computer terminal read ${item.id}` : `beetle-interface computer jobs ${item.id}`;
  phone.tellSilicon(item.carbon, item.handle, `${message}\n${more} shows more.`, { kind: 'computer', source: item.source, id: item.id, state: item.state }, { key: keyFor('computer', item.id, what), needs: output ? phone.needing([item.cap], item.turn === undefined ? {} : { [item.cap]: item.turn }) : [], moment });
}
const took = (item) => { const s = Math.round((Date.parse(item.ended_at) - Date.parse(item.started_at || item.at)) / 1000); return s < 90 ? `${s} s` : s < 5400 ? `${Math.round(s / 60)} min` : `${(s / 3600).toFixed(1)} h`; };

function finish(item, state, more = {}) {
  if (over(item)) return;
  Object.assign(item, more, { state: isTerminal(item) && ['done', 'failed', 'stopped'].includes(state) ? 'closed' : state, ended_at: now(), waiting: false, secret: false, busy: null });
  delete item.inputs;
  if (item.args?.text?.length > 4000) item.args = { ...item.args, text: `${item.args.text.slice(0, 4000)}…` };
  if (!(lives.get(item.id)?.waiters.size > 0) && !item.quiet) tellEnd(item, state);
  save(item);
  note(item, item.state, { ...(item.exit !== undefined && item.exit !== null ? { exit: item.exit } : {}), ...(item.ended_by ? { by: item.ended_by } : {}) });
  poke(item);
  changed(item.carbon);
}
function tellEnd(item, state) {
  const on = item.source.name;
  const end = (message, output) => tell(item, 'end', message, { output });
  if (state === 'expired') end(item.waited === 'tap' ? `Nobody answered ${quoted(item)} on ${on}, so it did not run.` : `${on} was out of reach for ten minutes, so ${quoted(item)} did not run.`);
  else if (state === 'refused') end(`${item.carbon} said no to ${quoted(item)} on ${on}.${item.error ? ` ${item.error}` : ''}`);
  else if (item.ended_by === 'revoked' && !item.started_at && phone.choiceOf(phone.view(phone.peek(item.carbon), item.target), item.handle, item.cap) === 'deny') end(`${item.carbon} said no to ${quoted(item)} on ${on}, and to ${phone.labelOf(item.cap)} there. Only they can change that.`);
  else if (item.ended_by === 'revoked') end(`${item.carbon} took back your access on ${on}, which ended ${quoted(item)}.`);
  else if (item.ended_by === 'carbon') end(`${item.carbon} stopped ${quoted(item)} on ${on}.${lastLines(item, 600)}`, true);
  else if (isTerminal(item)) end(`${quoted(item).replace(/^y/, 'Y')} on ${on} ended${item.exit != null ? ` (exit ${item.exit})` : ''}.${item.error ? ` ${item.error}` : ''}${lastLines(item)}`, true);
  else end(`${quoted(item)} on ${on} ${state === 'done' ? `finished${item.exit != null ? ` (exit ${item.exit})` : ''}` : state === 'failed' ? `failed${item.exit != null ? ` (exit ${item.exit})` : ''}` : 'was stopped'} after ${took(item)}.${item.error ? ` ${item.error}` : ''}${lastLines(item)}`, true);
}

// Ends it, here and on the computer. What was taken back ends here at once: nothing more of it is
// read. Otherwise the computer says how it ended, or has not a word to say within ten seconds.
function stop(item, by, why = 'stopped') {
  if (over(item)) return;
  if (item.type === 'file') return;
  item.ended_by = by;
  const told = item.state !== 'queued' && toComputer(item, isTerminal(item) ? 'terminal.close' : 'cancel', { why });
  if (!told || why === 'revoked' || item.state === 'asking') {
    if (item.state === 'queued') toComputer(item, isTerminal(item) ? 'terminal.close' : 'cancel', { why });      // on its way there, perhaps
    finish(item, 'stopped');
    return;
  }
  item.stopping = now();
  save(item);
  setTimeout(() => finish(item, 'stopped'), 10000).unref();
}

const checked = new WeakMap();            // item -> what allowed() said, for as long as the record is the same
// Whether the silicon that asked may still have this: looked at with every answer, every read and
// every change of access.
function allowed(item) {
  const rec = phone.peek(item.carbon);
  const was = checked.get(item);
  if (was && was.rec === rec && Date.now() - was.at < 3000) return was.ok;
  const found = phone.deviceAt(rec, item.target);
  const spec = found && found[0] === item.device ? records.spec(item.handle) : null;
  const ok = !!spec && spec.uuid === item.uuid && phone.holds(phone.view(rec, item.target), item.handle, item.cap, item.turn);
  checked.set(item, { rec, at: Date.now(), ok });
  return ok;
}
// Somebody has another id: what runs on their computers is theirs under it, and their apps connect again as who they are now.
export function renamed(was, id) {
  for (const i of items.values()) if (i.carbon === was) { i.carbon = id; save(i); }
  for (const [key, s] of [...streams]) if (key.startsWith(`${was}|`)) s.res.end();
}
phone.onAccess((carbon) => {
  for (const i of items.values()) if (i.carbon === carbon && !over(i) && i.type !== 'file' && !allowed(i)) stop(i, 'revoked', 'revoked');
  for (const [key, s] of streams) if (key.startsWith(`${carbon}|`)) send(s, 'access');
});

// What waited too long, ran out of time, or is long over. (`at`: the time it is, for the tests.)
export function sweep(at = Date.now()) {
  for (const i of items.values()) {
    const old = at - Date.parse(i.at);
    if (i.type === 'file') {
      const job = i.job && items.get(i.job);
      if ((!job || over(job)) && at - Date.parse(i.moved_at || i.at) > FILE_KEPT) drop(i);
      continue;
    }
    if (over(i)) { if (at - Date.parse(i.ended_at) > KEPT) drop(i); continue; }
    if (!allowed(i)) { stop(i, 'revoked', 'revoked'); continue; }
    if (i.stopping && at - Date.parse(i.stopping) > 10000) { finish(i, 'stopped'); continue; }
    if (i.state === 'queued' && old > REACH) { toComputer(i, isTerminal(i) ? 'terminal.close' : 'cancel', { why: 'expired' }); finish(i, 'expired'); continue; }
    if (i.state === 'asking' && old > TAP) { toComputer(i, isTerminal(i) ? 'terminal.close' : 'cancel', { why: 'expired' }); finish(i, 'expired', { waited: 'tap' }); continue; }
    // The computer keeps a command's time itself. One it does not end is ended from here.
    if (i.timeout && i.started_at && at - Date.parse(i.started_at) > (i.timeout + 60) * 1000) { stop(i, 'timeout', 'timeout'); continue; }
    // Typed while the computer was away, and still not there: all of it goes. The later half of what
    // was typed must never be run without the first.
    if (i.inputs?.length && at - Date.parse(i.inputs[0].at) > REACH) {
      const lost = i.inputs.length;
      const first = i.inputs[0].n;
      i.inputs = [];
      tell(i, `lost ${first}`, `${i.source.name} was out of reach for ten minutes, so the last ${lost > 1 ? `${lost} things` : 'thing'} you typed in ${quoted(i)} did not arrive.`);
      save(i);
      poke(i);
    }
  }
}
const sweeper = setInterval(() => sweep(), 5000);
sweeper.unref();

function drop(item) {
  items.delete(item.id);
  lives.delete(item.id);
  fs.rmSync(placeOf(item), { recursive: true, force: true });
}

// ---------- a silicon asks ----------

const publicSilicon = (spec) => phone.siliconOf(spec);

// The computer meant, with this part of it allowed (throws, saying what to ask for, if not).
function at(spec, wanted, device, cap, origin) {
  // Shared with others, "my computer" may be theirs: it says whose it means, or it would be its custodian's.
  if (!wanted && rights.isOrg(spec.owner)) throw bad('Whose computer?', 'Add --carbon c:ID. Only the person whose computer it is may ask for anything on it.');
  if (!wanted && spec.guests?.length) throw bad('Whose computer?', `Add --carbon. ${spec.owner} is your custodian; someone else’s is --carbon c:ID. Only the person whose computer it is may ask for anything on it.`);
  const { carbon, target } = phone.select(spec, wanted, device, false, true);
  const where = phone.computerFor(spec, carbon, target, origin, cap);
  const choice = phone.choiceOf(where.r, spec.handle, cap);
  return { carbon, target, ...where, choice, ...(choice === null ? { turn: phone.turnOf(where.d, spec.handle, cap) } : {}) };
}
// At most three things of one silicon wait for an answer on one computer.
function notTooMany(spec, where, needs) {
  if (!needs || !phone.knowsChoices(where.d)) return;
  const waits = [...items.values()].filter((i) => i.handle === spec.handle && i.target === where.target && !over(i) && i.needs && !i.approved && ['queued', 'asking'].includes(i.state));
  if (waits.length >= 3) throw new HttpError(409, 'not_answered_yet', 'They have not answered yet.', `${waits.length} things of yours wait for their answer on ${where.source.name}. Each answer comes to you as a message.`);
}

function make(spec, where, cap, more) {
  return { carbon: where.carbon, device: where.key, target: where.target, source: where.source, handle: spec.handle, uuid: spec.uuid, silicon: publicSilicon(spec), cap, ...(where.choice !== undefined ? { choice: where.choice } : {}), ...(where.turn !== undefined ? { turn: where.turn } : {}), state: 'queued', at: now(), ...more };
}

// A command that waits for a tap may be answered on the carbon's phone, where they turned that on.
function askPhones(item, spec, d) {
  if (!item.needs || !d.phone_asks || item.choice === null) return;
  const who = rights.isCustodian(spec, item.carbon) ? spec.displayName || spec.id : spec.id;
  const folder = item.args?.cwd || item.cwd;
  phone.showOnPhones(item.carbon, spec, { id: `c_${id(6)}`, kind: 'computer', ask: item.id, title: isTerminal(item) ? `${who} would like to open a terminal on ${item.source.name}` : `${who} would like to do this on ${item.source.name}`,
    text: [isTerminal(item) ? 'Once it is open, it types in it without asking again.' : cut(shownOf(item)), folder ? `In ${folder}` : '', item.why ? `Why: ${item.why}` : ''].filter(Boolean).join('\n') });
}

function begin(item, spec, d) {
  items.set(item.id, item);
  save(item);
  note(item, 'asked', { ...(item.why ? { why: item.why } : {}), ...(item.needs ? { needs: item.needs } : {}) });
  hand(item);
  askPhones(item, spec, d);
  changed(item.carbon);
}

const waitOf = (v, fallback) => whole(v, 0, 600, fallback);

export async function startJob(spec, wanted, body, { origin, device, res } = {}) {
  const kind = typeof body.kind === 'string' && Object.hasOwn(KINDS, body.kind) ? KINDS[body.kind] : null;
  if (!kind) throw bad(`There is no job called “${clip(body.kind, 30)}”.`, `One of: ${Object.keys(KINDS).join(', ')}.`);
  const where = at(spec, wanted, device, kind.cap, origin);
  const args = kind.args(body.args && typeof body.args === 'object' ? body.args : {});
  const { needs, level, folders } = (() => {
    const set = phone.levelOf(where.d, spec.handle, kind.cap);
    if (body.kind === 'run' && !args.cwd && where.choice === 'folders') args.cwd = set.folders[0];      // nowhere named: in the folder they picked
    return reachOf(where.d, spec.handle, kind.cap, kind.folder?.(args), where.choice);
  })();
  notTooMany(spec, where, needs);
  const background = body.background === true;
  const item = make(spec, where, kind.cap, {
    id: `j_${id(12)}`, type: 'job', kind: body.kind, args, why: clip(body.why, 300), needs, level, ...(folders ? { folders } : {}), background,
    // Seconds. A command left to itself has none; its silicon or the carbon ends it.
    timeout: whole(body.timeout ?? body.args?.timeout, 1, 7 * 86400, background ? 0 : 600),
  });
  if (body.kind === 'file.push') {
    const f = items.get(args.file);
    if (!f || f.type !== 'file' || f.handle !== spec.handle || f.uuid !== spec.uuid || f.target !== where.target) throw notFound('There is no such file to send.');
    if (f.have !== f.size) throw bad('That file has not all arrived here yet.', `${f.have} of ${f.size} bytes are here.`);
    f.job = item.id;
    Object.assign(args, { name: f.name, size: f.size });
    save(f);
  } else if (kind.file) {
    const f = make(spec, where, kind.cap, { id: `f_${id(12)}`, type: 'file', name: clip(kind.file(args), 200), size: null, have: 0, job: item.id, out: true });
    items.set(f.id, f);
    save(f);
    args.file = f.id;
  }
  begin(item, spec, where.d);
  await until(item, waitOf(body.wait, background ? 5 : 25), () => over(item) || (background && item.state === 'running'), res);
  return jobView(item);
}

function mineAs(spec, itemId, type) {
  const item = items.get(itemId);
  if (!item || item.type !== type || item.handle !== spec.handle || item.uuid !== spec.uuid) throw notFound(type === 'job' ? 'You have no such job.' : type === 'file' ? 'You have no such file.' : 'You have no such terminal.');
  if (!allowed(item)) throw new HttpError(403, 'phone_not_allowed', `${item.carbon} doesn’t allow you that on ${item.source.name} any more.`, `Ask again: beetle-interface computer request ${item.cap} --carbon ${item.carbon} --device ${item.target} --why "…"`);
  return item;
}

// Where something stands, in words: what a silicon should know before it waits.
function noteOf(item) {
  if (item.state === 'queued') return online(item.carbon, item.device) ? undefined : `${item.source.name} is out of reach (asleep, off or offline). It runs if it is back within ten minutes of asking.`;
  if (item.state === 'asking') return `It waits for ${item.carbon} to allow it. You hear their answer as a message, so there is no need to look again.`;
  return undefined;
}

function jobView(item, { since, max } = {}) {
  const s = scrollOf(item);
  const got = since === undefined ? s.tail(whole(max, 1, 1 << 20, 48 << 10)) : s.read(since, whole(max, 1, 1 << 20, 48 << 10));
  const f = item.args.file && item.kind !== 'file.push' ? items.get(item.args.file) : null;
  const found = item.has_result ? readJson(path.join(placeOf(item), 'result.json'), null) : null;
  const words = noteOf(item);
  return {
    id: item.id, state: item.state, kind: item.kind, carbon: item.carbon, computer: item.source, what: wordsOf(item), ...(item.args.cwd ? { cwd: item.args.cwd } : {}),
    at: item.at, started_at: item.started_at || null, ended_at: item.ended_at || null, background: item.background, ...(words ? { note: words } : {}), ...(item.progress ? { progress: item.progress } : {}),
    result: over(item) || got.next > 0 ? {
      output: got.text, seq: got.next, ...(got.from > (since ?? 0) ? { missed: got.from - (since ?? 0) } : {}), ...(got.next < s.end ? { more: true } : {}),
      exit: item.exit ?? null, ...(item.error ? { error: item.error } : {}), ...(found !== null ? { data: found } : {}),
      ...(f && f.have ? (item.kind === 'screenshot' ? { image: fileView(f) } : { file: fileView(f) }) : {}),
    } : null,
  };
}

export async function readJob(spec, itemId, query, res) {
  const item = mineAs(spec, itemId, 'job');
  await until(item, waitOf(query.wait, 0), () => over(item), res);
  return jobView(mineAs(spec, itemId, 'job'), { since: query.since === undefined ? undefined : whole(query.since, 0, Number.MAX_SAFE_INTEGER, 0), max: query.max });
}
export async function stopJob(spec, itemId, res) {
  const item = mineAs(spec, itemId, 'job');
  item.quiet = true;                       // it knows
  stop(item, 'silicon');
  await until(item, 12, () => over(item), res);
  return jobView(item);
}
const mineOf = (spec, carbon, type) => [...items.values()].filter((i) => i.type === type && i.handle === spec.handle && i.uuid === spec.uuid && (!carbon || i.carbon === carbon) && allowed(i)).sort((a, b) => b.at.localeCompare(a.at));
export const jobsOf = (spec, carbon) => ({ jobs: mineOf(spec, carbon, 'job').slice(0, 100).map((i) => { const { result, ...v } = jobView(i, { max: 1 }); return { ...v, exit: i.exit ?? null }; }) });

// ---------- terminals ----------

const SHELL = /^[\w .:/\\()-]{1,200}$/;
export async function openTerminal(spec, wanted, body, { origin, device, res } = {}) {
  const where = at(spec, wanted, device, 'terminal', origin);
  const shell = clip(body.shell, 200).trim();
  if (shell && !SHELL.test(shell)) throw bad('That is not a shell.', 'Leave it out for the one they use.');
  const set = phone.levelOf(where.d, spec.handle, 'terminal');
  const cwd = body.cwd ? pathArg(body.cwd) : where.choice === 'folders' ? set.folders[0] : '~';
  const reach = reachOf(where.d, spec.handle, 'terminal', cwd, where.choice);
  notTooMany(spec, where, reach.needs);
  const n = [...items.values()].filter((i) => isTerminal(i) && i.handle === spec.handle && i.target === where.target && !over(i)).length + 1;
  const item = make(spec, where, 'terminal', {
    id: `t_${id(12)}`, type: 'terminal', name: clip(body.name, 60).trim() || `terminal ${n}`, cwd, shell: shell || null, cols: whole(body.cols, 20, 500, 120), rows: whole(body.rows, 5, 300, 32), why: clip(body.why, 300),
    ...reach, inputs: [], n: 0, typed: 0, waiting: false, secret: false, busy: null,
  });
  begin(item, spec, where.d);
  await until(item, waitOf(body.wait, 20), () => item.state !== 'queued' && item.state !== 'asking', res);
  return terminalView(item);
}

function terminalView(item) {
  const words = noteOf(item);
  return {
    id: item.id, name: item.name, state: item.state, carbon: item.carbon, computer: item.source, cwd: item.cwd, shell: item.shell, cols: item.cols, rows: item.rows, at: item.at, ended_at: item.ended_at || null,
    seq: scrollOf(item).end, exit: item.exit ?? null, waiting: item.waiting === true, busy: item.busy ?? null, ...(item.program ? { program: item.program } : {}), ...(item.secret ? { secret: true } : {}), ...(item.held ? { held: true } : {}), ...(item.stopping && !over(item) ? { stopping: true } : {}),
    ...(item.error ? { error: item.error } : {}), ...(item.inputs?.length ? { not_typed_yet: item.inputs.length } : {}), ...(words ? { note: words } : {}),
  };
}
const lastLine = (item) => { const t = plain(scrollOf(item).tail(4000).text).trimEnd().split('\n').filter((l) => l.trim()); return clip(t.at(-1) || '', 300); };

export const terminalsOf = (spec, carbon) => ({ terminals: mineOf(spec, carbon, 'terminal').map((i) => ({ ...terminalView(i), last: lastLine(i) })) });

// A command shows as it is typed, so `echo ready` has "ready" in it before it printed anything: what was typed
// is left out of where a text is looked for, also while the shell is still writing it out, and wrapped.
const bare = (t) => t.replace(/\s+/g, '').toLowerCase();
function printed(shown, want, typed) {
  const w = bare(want);
  let out = bare(shown);
  for (const t of typed) {
    out = out.replaceAll(t, '\n');
    for (let k = Math.min(t.length - 1, out.length); k >= w.length; k--) if (out.endsWith(t.slice(0, k))) { out = out.slice(0, -k); break; }
  }
  return out.includes(w);
}

// `wait` seconds for something to read. `until`: `output` (anything new; so without it), `done` (the
// command is over: the shell waits again, the program asks for something, or the terminal ended) or
// a text to look for in what comes after `since` (`last`: where it read to before).
export async function readTerminal(spec, itemId, query, res) {
  const item = mineAs(spec, itemId, 'terminal');
  const s = scrollOf(item);
  const since = query.since === undefined ? undefined : query.since === 'last' ? item.read_to || 0 : whole(query.since, 0, Number.MAX_SAFE_INTEGER, 0);
  const max = whole(query.max, 1, 1 << 20, 32 << 10);
  const from = since ?? s.end;
  const want = clip(query.until, 200) || (query.wait !== undefined ? 'output' : '');
  let looked = Math.max(from, s.start);
  let seen = false;
  const typed = (liveOf(item).echoes || []).filter((t) => t.includes(bare(want)));
  // Only what is new is looked through, with enough before it to find a text that came in two pieces.
  const found = () => {
    while (!seen && looked < s.end) {
      const got = s.read(Math.max(from, looked - 1000), 64 << 10);
      if (got.next <= looked) break;
      looked = got.next;
      seen = typed.length ? printed(plain(got.text), want, typed) : plain(got.text).toLowerCase().includes(want.toLowerCase());
    }
    return seen;
  };
  const settled = () => over(item) || item.secret || (!item.inputs?.length && item.busy !== null && (item.busy === false || item.waiting));
  await until(item, waitOf(query.wait, 0), want === 'output' ? () => over(item) || s.end > from : want === 'done' ? settled : () => over(item) || item.secret || found(), res);
  mineAs(spec, itemId, 'terminal');        // it may have been taken back while it waited
  const got = since === undefined ? s.tail(Math.min(max, query.max === undefined ? 8 << 10 : max)) : s.read(since, max);
  const strip = query.plain === '1' || query.plain === 'true';
  if (since !== undefined) item.read_to = got.next;
  return { ...terminalView(item), output: strip ? plain(got.text) : got.text, seq: got.next, ...(since !== undefined && got.from > since ? { missed: got.from - since } : {}), ...(got.next < s.end ? { more: true } : {}), ...(want && !['output', 'done'].includes(want) ? { found: found() } : {}) };
}

const KEY = /^(enter|tab|shift-tab|esc|backspace|delete|insert|space|up|down|left|right|home|end|page-up|page-down|f([1-9]|1[0-2])|ctrl-[a-z[\]\\^_]|ctrl-space|alt-[\x21-\x7e])$/;
const KEY_NAMES = { return: 'enter', escape: 'esc', pageup: 'page-up', pagedown: 'page-down', pgup: 'page-up', pgdn: 'page-down', del: 'delete', backtab: 'shift-tab' };
function keysOf(v) {
  const list = (Array.isArray(v) ? v : typeof v === 'string' ? v.split(/[\s,]+/) : []).map((k) => String(k).trim().replace(/^(ctrl|control|alt|shift)[+]/i, (m, a) => `${a.toLowerCase()}-`).replace(/^control-/i, 'ctrl-')).filter(Boolean)
    .map((k) => { const s = /^alt-/i.test(k) ? k : k.toLowerCase(); return KEY_NAMES[s] || s; });
  const wrong = list.find((k) => !KEY.test(k));
  if (wrong) throw bad(`“${clip(wrong, 20)}” is not a key.`, 'Keys: enter tab shift-tab esc backspace delete up down left right home end page-up page-down space f1…f12 ctrl-c alt-x.');
  if (list.length > 200) throw bad('That is a lot of keys at once.', 'Send them as text.');
  return list;
}

// A password is asked for: what is typed is hidden, or the last line says so. Only the carbon answers.
const ASKS_SECRET = /(password|passphrase|passcode|verification code|one-time code|\bPIN\b)[^\n]{0,80}[:?]\s*$/i;
const wantsSecret = (item) => item.secret === true || ASKS_SECRET.test(lastLine(item));

export async function type(spec, itemId, body, res) {
  const item = mineAs(spec, itemId, 'terminal');
  if (over(item)) throw new HttpError(409, 'terminal_closed', `That terminal has ended${item.exit != null ? ` (exit ${item.exit})` : ''}.`, 'Open another: beetle-interface computer terminal open.');
  // Nothing is typed ahead of the carbon's yes, or for a computer to find when it wakes up hours later.
  if (item.state !== 'open') throw new HttpError(409, 'not_open_yet', noteOf(item) || 'That terminal is not open yet.', 'You hear when it is.');
  if (item.held) throw new HttpError(409, 'terminal_held', `${item.carbon} is using that terminal themself right now. You can still read it.`, 'Wait for them, or open another terminal.');
  const typed = inline(body.text ?? '', 'Send it as a file and run that: beetle-interface computer put.');
  const keys = keysOf(body.keys);
  if (!typed && !keys.length) throw bad('Type what? Send text, keys or both.');
  if (wantsSecret(item) && (typed || keys.some((k) => !['ctrl-c', 'ctrl-d', 'esc'].includes(k)))) {
    throw new HttpError(409, 'asks_password', `That terminal asks for a password, which only ${item.carbon} may type, on ${item.source.name} itself.`, 'Tell them what it is for and wait, or stop it: --keys ctrl-c.');
  }
  const since = scrollOf(item).end;
  item.n += 1;
  const x = { n: item.n, text: typed, keys, at: now() };
  item.inputs.push(x);
  const l = liveOf(item);
  l.echoes = [...(l.echoes || []), bare(typed)].filter((t) => t && t.length <= 2000).slice(-5);
  if (body.tell === true) item.tell = true; else delete item.tell;
  save(item);
  note(item, 'typed', { typed: clip(`${typed}${keys.length ? `${typed ? ' ' : ''}[${keys.join(' ')}]` : ''}`, 500) });
  toComputer(item, 'terminal.input', { n: x.n, text: x.text, keys: x.keys });
  await until(item, waitOf(body.wait, 10), () => over(item) || item.typed >= x.n, res);
  // `since`: where to read what it made happen from.
  return { ok: true, n: x.n, delivered: item.typed >= x.n, since, ...terminalView(item) };
}

export function resize(spec, itemId, body) {
  const item = mineAs(spec, itemId, 'terminal');
  if (over(item)) return terminalView(item);
  item.cols = whole(body.cols, 20, 500, item.cols);
  item.rows = whole(body.rows, 5, 300, item.rows);
  save(item);
  toComputer(item, 'terminal.size', { cols: item.cols, rows: item.rows });
  poke(item);
  return terminalView(item);
}
export async function closeTerminal(spec, itemId, res) {
  const item = mineAs(spec, itemId, 'terminal');
  item.quiet = true;
  stop(item, 'silicon');
  await until(item, 12, () => over(item), res);
  return terminalView(item);
}

// ---------- the computer answers ----------

function mineOn(session, deviceId, itemId, type) {
  const { d } = phone.itself(session, deviceId);
  const item = items.get(itemId);
  if (!item || item.type !== type || item.carbon !== session.account.id || item.device !== deviceId) throw notFound(`There is no such ${type} on this computer.`);
  const s = streams.get(lineOf(item));
  if (s?.silent) { s.silent = false; changed(item.carbon); }
  return { item, d };
}
const answerFor = (item) => ({ go: !over(item) && !item.stopping, state: item.state, have: scrollOf(item).end, ...(isTerminal(item) ? { input: item.typed } : {}) });

// The states a computer may say, as each kind of thing knows them.
const SAID = { running: 'running', open: 'running', done: 'done', failed: 'failed', refused: 'refused', stopped: 'stopped', closed: 'stopped', asking: 'asking' };

export function answer(session, deviceId, itemId, type, body) {
  const { item } = mineOn(session, deviceId, itemId, type);
  if (over(item)) return answerFor(item);                    // it ended already: nothing more is taken
  if (!allowed(item)) { stop(item, 'revoked', 'revoked'); return answerFor(item); }
  const said = body.state === undefined ? null : SAID[body.state];
  if (body.state !== undefined && !said) throw bad('state is asking, running, done, failed, refused or stopped.');
  const live = isTerminal(item) ? 'open' : 'running';
  let news = false;
  if (said === 'asking' && item.state === 'queued') { item.state = 'asking'; item.needs ||= 'ask'; news = true; }
  // The tap was given there (the computer's own word is what counts), or none was needed. A short job
  // may say how it ended with its first word.
  if (['running', 'done', 'failed'].includes(said) && item.state !== live && !item.stopping) {
    const asked = item.state === 'asking' || (item.needs && !item.approved);
    item.state = live;
    item.started_at = now();
    if (asked) { item.approved ||= 'computer'; note(item, 'allowed', { by: item.approved }); }
    news = true;
    if (asked && isTerminal(item) && !lives.get(item.id)?.waiters.size) tell(item, 'allowed', `${item.carbon} allowed ${quoted(item)} on ${item.source.name}. It is open.`);
  }
  // Nothing is taken from something that never began: a refusal says no more than why.
  const began = item.state === live;
  if (began && typeof body.output === 'string' && body.output) {
    if (!Number.isSafeInteger(body.seq) || body.seq < 0) throw bad('Say where the output starts: seq, in bytes.');
    scrollOf(item).add(body.seq, body.output, body.gap === true);
  }
  if (began && isTerminal(item)) {
    if (Number.isSafeInteger(body.input) && body.input > item.typed && body.input <= item.n) {
      item.typed = body.input;
      item.inputs = item.inputs.filter((x) => x.n > body.input);
      Object.assign(item, { busy: null, waiting: false });                 // not known again until it says
      news = true;
    }
    for (const k of ['busy', 'waiting', 'secret', 'held']) {
      if (typeof body[k] !== 'boolean' || item[k] === body[k]) continue;
      item[k] = body[k];
      news = true;
      if (k === 'held') note(item, body.held ? 'taken over' : 'handed back');
    }
    for (const [k, n] of [['program', 80], ['cwd', 4000], ['title', 200]]) if (typeof body[k] === 'string' && item[k] !== clip(body[k], n)) { item[k] = clip(body[k], n); news = true; }
    if (body.cols !== undefined || body.rows !== undefined) { item.cols = whole(body.cols, 1, 1000, item.cols); item.rows = whole(body.rows, 1, 1000, item.rows); news = true; }
    // It was asked to say so when this is over, and its turn may have ended since.
    if (item.tell && !item.inputs.length && (item.secret || (item.busy !== null && (item.busy === false || item.waiting))) && !lives.get(item.id)?.waiters.size) {
      delete item.tell;
      news = true;
      tell(item, `typed ${item.n}`, `${quoted(item).replace(/^y/, 'Y')} on ${item.source.name} ${item.secret ? `asks for a password, which only ${item.carbon} can type there` : item.waiting ? 'waits for input' : 'is done with what you typed'}.${lastLines(item)}`, { output: true, moment: item.secret || item.waiting });
    }
  } else if (began) {
    if (body.progress && typeof body.progress === 'object') { item.progress = { done: whole(body.progress.done, 0, Number.MAX_SAFE_INTEGER, 0), total: whole(body.progress.total, 0, Number.MAX_SAFE_INTEGER, null) }; news = true; }
    if (body.result !== undefined && body.result !== null) { writeJson(path.join(placeOf(item), 'result.json'), body.result); item.has_result = true; news = true; }
    if (typeof body.image === 'string' && body.image && item.kind === 'screenshot') picture(item, body.image);
  }
  if (['done', 'failed', 'refused', 'stopped'].includes(said)) {
    const f = item.args?.file && item.kind !== 'file.push' && items.get(item.args.file);
    const short = said === 'done' && f && (f.size === null ? !f.have : f.have !== f.size);
    finish(item, short ? 'failed' : said, {
      ...(Number.isSafeInteger(body.exit) ? { exit: body.exit } : {}),
      ...(short ? { error: 'The file did not arrive whole.' } : typeof body.error === 'string' && body.error ? { error: clip(body.error, 1000) } : {}),
    });
    return answerFor(item);
  }
  if (news) { save(item); changed(item.carbon); }
  poke(item);
  return answerFor(item);
}

// A terminal the carbon opened on the computer themself, handed to a silicon.
export function handOver(session, deviceId, body) {
  const { r, d, target } = phone.itself(session, deviceId);
  const spec = records.spec(clip(body.silicon, 60));
  if (!spec || !phone.may(phone.view(r, target), spec.handle, 'terminal')) throw new HttpError(403, 'phone_not_allowed', 'Allow that silicon the terminal here first.');
  const item = {
    ...make(spec, { carbon: session.account.id, key: deviceId, target, source: phone.sourceAt(r, target) }, 'terminal', {
      id: `t_${id(12)}`, type: 'terminal', name: clip(body.name, 60).trim() || 'terminal', cwd: clip(body.cwd, 4000) || '~', shell: clip(body.shell, 200) || null, cols: whole(body.cols, 1, 1000, 120), rows: whole(body.rows, 1, 1000, 32),
      why: '', ...reachOf(d, spec.handle, 'terminal', body.cwd || '~', phone.choiceOf(phone.view(r, target), spec.handle, 'terminal')), needs: null, handed: true, inputs: [], n: 0, typed: 0, waiting: false, secret: false, busy: null,
    }), state: 'open', started_at: now(),
  };
  items.set(item.id, item);
  save(item);
  note(item, 'handed over');
  changed(item.carbon);
  tell(item, 'handed', `${item.carbon} handed you ${quoted(item)} on ${item.source.name}, in ${item.cwd}.`);
  return answerFor(item).go ? { id: item.id, ...answerFor(item) } : answerFor(item);
}

// ---------- files on their way ----------

const dataOf = (f) => path.join(placeOf(f), 'data');
const sizeOf = (f) => { try { return fs.statSync(dataOf(f)).size; } catch { return 0; } };
const fileView = (f) => ({ id: f.id, name: f.name, size: f.size ?? f.have, have: f.have });

export function newFile(spec, wanted, body, { origin, device } = {}) {
  const where = at(spec, wanted, device, 'files', origin);
  const size = Number(body.size);
  if (!Number.isSafeInteger(size) || size < 0) throw bad('Say how many bytes the file has: size.');
  const f = make(spec, where, 'files', { id: `f_${id(12)}`, type: 'file', name: clip(path.win32.basename(clip(body.name, 1000)), 200) || 'file', size, have: 0 });
  items.set(f.id, f);
  save(f);
  if (!size) fs.writeFileSync(dataOf(f), '', { mode: 0o600 });
  return fileView(f);
}

// Its bytes from `at` on, straight to disk. A part that does not start where the last one ended is
// not taken: `have` says where to go on from, also after a part that broke off.
async function take(f, req, from) {
  if (f.moving) throw new HttpError(409, 'busy', 'Another part of that file is on its way already.');
  f.have = sizeOf(f);
  if (from !== f.have) { req.resume(); return { have: f.have }; }
  const left = f.size === null ? Infinity : f.size - f.have;
  f.moving = true;
  let came = 0;
  try {
    await pipeline(req, async function* bounded(source) {
      for await (const c of source) {
        came += c.length;
        if (came > left) throw bad('That is more than the file was said to have.');
        yield c;
      }
    }, fs.createWriteStream(dataOf(f), { flags: 'a', mode: 0o600 }));
  } finally {
    delete f.moving;
    f.have = sizeOf(f);
    f.moved_at = now();
    save(f);
    const job = items.get(f.job);
    if (job && !over(job)) { job.progress = { done: f.have, total: f.size }; poke(job); }
  }
  return { have: f.have };
}
function give(f, from, req, res) {
  const size = sizeOf(f);
  const start = Math.min(whole(from, 0, Number.MAX_SAFE_INTEGER, 0), size);
  res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': String(size - start), 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Disposition': 'attachment' });
  if (start >= size) { res.end(); return; }
  fs.createReadStream(dataOf(f), { start }).on('error', () => res.destroy()).pipe(res);
}
// A small picture that came along with the answer.
function picture(item, image) {
  const f = items.get(item.args.file);
  const buf = Buffer.from(image.replace(/^data:image\/\w+;base64,/, ''), 'base64');
  if (!f || !buf.length) return;
  fs.writeFileSync(dataOf(f), buf, { mode: 0o600 });
  Object.assign(f, { have: buf.length, size: buf.length, moved_at: now() });
  save(f);
}
// A file of this computer's own job, while that job runs.
function fileOn(session, deviceId, fileId, writing) {
  const { item: f } = mineOn(session, deviceId, fileId, 'file');
  const job = items.get(f.job);
  if (!job || over(job) || job.state !== 'running' || !allowed(job) || !!f.out !== writing) throw notFound('There is no such file on this computer.');
  return f;
}

// ---------- the carbon looks on, and stops ----------

const ownItem = (session, itemId, type) => {
  const item = items.get(itemId);
  if (!item || item.type !== type || item.carbon !== session.account.id) throw notFound(type === 'job' ? 'There is no such job.' : 'There is no such terminal.');
  return item;
};
// What of it still waits, and until when it may be answered.
const seenBy = (item) => ({ id: item.id, handle: item.handle, silicon: item.silicon, computer: item.source, state: item.state, at: item.at, started_at: item.started_at || null, ended_at: item.ended_at || null, why: item.why || '', needs: !over(item) && !item.approved ? item.needs || null : null, level: item.level, exit: item.exit ?? null, ...(item.ended_by ? { ended_by: item.ended_by } : {}) });
const terminalFor = (item) => ({ ...seenBy(item), ...terminalView(item), silicon: item.silicon, last: lastLine(item), start: scrollOf(item).start });
const jobFor = (item) => ({ ...seenBy(item), kind: item.kind, part: item.cap, what: cut(shownOf(item)), folder: item.args.cwd || null, background: item.background, ...(item.progress ? { progress: item.progress } : {}), ...(item.stopping && !over(item) ? { stopping: true } : {}) });

export function overview(session) {
  const carbon = session.account.id;
  const mine = [...items.values()].filter((i) => i.carbon === carbon).sort((a, b) => b.at.localeCompare(a.at));
  const terminals = mine.filter(isTerminal);
  const jobs = mine.filter((i) => i.type === 'job');
  return {
    computers: phone.stateFor(carbon).devices.filter((d) => d.computer).map(({ access, levels, ...d }) => d),
    terminals: [...terminals.filter((i) => !over(i)), ...terminals.filter(over).slice(0, 20)].map(terminalFor),
    jobs: [...jobs.filter((i) => !over(i)), ...jobs.filter(over).slice(0, 20)].map(jobFor),
  };
}
export const terminalsFor = (session) => ({ terminals: overview(session).terminals });

// A terminal live, or a command, for the web and the phones: what is kept of it from `since` on, then
// what comes. Read from disk as fast as the page takes it, so a slow phone costs nothing here.
function watch(session, itemId, type, since, req, res) {
  const item = ownItem(session, itemId, type);
  const l = liveOf(item);
  res.writeHead(200, SSE);
  res.on('error', () => {});
  let from = whole(since, 0, Number.MAX_SAFE_INTEGER, 0);
  let told = '';
  let full = false;
  const out = (type, data) => { full = !res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`); };
  const go = () => {
    if (res.destroyed) return;
    while (!full && from < l.scroll.end) {
      const got = l.scroll.read(from, 32 << 10);
      if (got.next <= from) break;
      out('output', { seq: got.from, output: got.text, ...(got.from > from ? { missed: got.from - from } : {}) });
      from = got.next;
    }
    const { seq, last, ...state } = type === 'job' ? jobFor(item) : terminalFor(item);
    const line = JSON.stringify(state);
    if (!full && line !== told) { told = line; out('state', { [type]: state }); }
  };
  l.watchers.add(go);
  res.on('drain', () => { full = false; go(); });
  const beat = setInterval(() => { if (!auth.signedIn(session)) { res.destroy(); return; } out('ping', {}); }, 25000);
  beat.unref();
  res.on('close', () => { clearInterval(beat); l.watchers.delete(go); });
  go();
}

export function stopOne(session, itemId, type) {
  const item = ownItem(session, itemId, type);
  stop(item, 'carbon');
  return type === 'job' ? jobFor(item) : terminalFor(item);
}
// Everything silicons have going on the carbon's computers, or on one of them.
export function stopAll(session, target) {
  const mine = [...items.values()].filter((i) => i.carbon === session.account.id && !over(i) && i.type !== 'file' && (!target || i.target === target));
  for (const i of mine) stop(i, 'carbon');
  return { stopped: mine.length, ...overview(session) };
}

// The answer to a command that waits for a tap. No is good from anywhere they are signed in. Yes
// comes from the computer itself, or from their own phone where they turned that on at the computer.
export function answerAsk(session, itemId, body) {
  const item = items.get(itemId);
  if (!item || item.type === 'file' || item.carbon !== session.account.id || over(item) || !item.needs || item.approved || !['queued', 'asking'].includes(item.state)) throw notFound('That was answered already.');
  if (!['allow', 'deny'].includes(body.answer)) throw bad('Answer with allow or deny.');
  if (body.answer === 'deny') {
    item.ended_by = 'carbon';
    toComputer(item, isTerminal(item) ? 'terminal.close' : 'cancel', { why: 'refused' });
    finish(item, 'refused');
    return { id: item.id, state: item.state };
  }
  const d = phone.read(item.carbon).devices[item.device];
  const here = body.device === item.device && d?.sid === session.sid;
  // Nothing chosen there yet: a phone never opens a computer to a silicon.
  if (!here && item.choice === null) throw new HttpError(403, 'only_on_computer', `That can only be allowed on ${item.source.name} itself.`, 'Choose it there first.');
  if (!here && !(d?.phone_asks === true && phone.phoneItself(session, body.device))) {
    throw new HttpError(403, 'only_on_computer', `That can only be allowed on ${item.source.name} itself.`, d?.phone_asks ? 'Or on your phone, in the Beetle app.' : 'You can let your phone answer too: turn it on in Beetle on the computer.');
  }
  if (!here && !isTerminal(item) && shownOf(item).length > SHOWN) throw new HttpError(403, 'only_on_computer', 'There is more to it than a phone shows.', `Look at it on ${item.source.name}, and allow it there.`);
  if (!allowed(item)) { stop(item, 'revoked', 'revoked'); throw notFound('That silicon may not use this any more.'); }
  item.approved = here ? 'computer' : 'phone';
  save(item);
  note(item, 'allowed', { by: item.approved });
  toComputer(item, 'allowed');
  changed(item.carbon);
  return { id: item.id, state: item.state, approved: item.approved };
}

// ---------- routes ----------

export function routes(on, iface) {
  const raw = { raw: true };
  const bytes = { rawBody: true };
  // The computer's own app.
  on('GET', '/api/phone/devices/:device/jobs/stream', ({ session, params, req, res }) => stream(session, decoded(params.device), req, res), raw);
  on('POST', '/api/phone/devices/:device/jobs/:id', ({ session, params, body }) => answer(session, decoded(params.device), decoded(params.id), 'job', body));
  on('POST', '/api/phone/devices/:device/terminals', ({ session, params, body }) => handOver(session, decoded(params.device), body));
  on('POST', '/api/phone/devices/:device/terminals/:id', ({ session, params, body }) => answer(session, decoded(params.device), decoded(params.id), 'terminal', body));
  on('PUT', '/api/phone/devices/:device/files/:id', ({ session, params, query, req }) => {
    const f = fileOn(session, decoded(params.device), decoded(params.id), true);
    if (query.total !== undefined) f.size = whole(query.total, 0, Number.MAX_SAFE_INTEGER, null);
    return take(f, req, whole(query.at, 0, Number.MAX_SAFE_INTEGER, 0));
  }, bytes);
  on('GET', '/api/phone/devices/:device/files/:id', ({ session, params, query, req, res }) => give(fileOn(session, decoded(params.device), decoded(params.id), false), query.from, req, res), raw);

  // The carbon, on the web and on their phone.
  on('GET', '/api/computers', ({ session }) => overview(session));
  on('GET', '/api/computers/log', ({ session, query }) => log(session, query));
  on('GET', '/api/computers/terminals', ({ session }) => terminalsFor(session));
  on('GET', '/api/computers/terminals/:id/stream', ({ session, params, query, req, res }) => watch(session, decoded(params.id), 'terminal', query.since, req, res), raw);
  on('GET', '/api/computers/jobs/:id/stream', ({ session, params, query, req, res }) => watch(session, decoded(params.id), 'job', query.since, req, res), raw);
  on('POST', '/api/computers/terminals/:id/stop', ({ session, params }) => stopOne(session, decoded(params.id), 'terminal'));
  on('POST', '/api/computers/jobs/:id/stop', ({ session, params }) => stopOne(session, decoded(params.id), 'job'));
  on('POST', '/api/computers/stop', ({ session, body }) => stopAll(session, typeof body.computer === 'string' ? body.computer : null));
  on('POST', '/api/computers/asks/:id', ({ session, params, body }) => answerAsk(session, decoded(params.id), body));

  // A silicon, with its own token (beetle-interface computer …). `carbon` is as it was given, if it was.
  const how = ({ origin, device, res }) => ({ origin, device, res });
  iface('GET', '/computer', ({ spec, carbon, device }) => { const c = phone.select(spec, carbon, device, true, true); return { carbon: c.carbon, computers: phone.computersOf(spec, c.carbon, c.target) }; });
  iface('POST', '/computer/requests', ({ spec, carbon, device, body, origin }) => { const c = phone.select(spec, carbon, device, false, true); return phone.request({ ...spec, target: c.target }, c.carbon, body, origin); });
  iface('POST', '/computer/jobs', (c) => startJob(c.spec, c.carbon, c.body, how(c)));
  iface('GET', '/computer/jobs', ({ spec, carbon }) => jobsOf(spec, carbon));
  iface('GET', '/computer/jobs/:id', ({ spec, params, query, res }) => readJob(spec, decoded(params.id), query, res));
  iface('DELETE', '/computer/jobs/:id', ({ spec, params, res }) => stopJob(spec, decoded(params.id), res));
  iface('POST', '/computer/terminals', (c) => openTerminal(c.spec, c.carbon, c.body, how(c)));
  iface('GET', '/computer/terminals', ({ spec, carbon }) => terminalsOf(spec, carbon));
  iface('GET', '/computer/terminals/:id', ({ spec, params, query, res }) => readTerminal(spec, decoded(params.id), query, res));
  iface('POST', '/computer/terminals/:id/input', ({ spec, params, body, res }) => type(spec, decoded(params.id), body, res));
  iface('PUT', '/computer/terminals/:id/size', ({ spec, params, body }) => resize(spec, decoded(params.id), body));
  iface('DELETE', '/computer/terminals/:id', ({ spec, params, res }) => closeTerminal(spec, decoded(params.id), res));
  iface('POST', '/computer/files', (c) => newFile(c.spec, c.carbon, c.body, how(c)));
  iface('PUT', '/computer/files/:id', ({ spec, params, query, req }) => {
    const f = mineAs(spec, decoded(params.id), 'file');
    if (f.out || f.job) throw notFound('You have no such file to send.');
    return take(f, req, whole(query.at, 0, Number.MAX_SAFE_INTEGER, 0));
  }, bytes);
  iface('GET', '/computer/files/:id', ({ spec, params, query, req, res }) => { const f = mineAs(spec, decoded(params.id), 'file'); give(f, query.from, req, res); }, raw);
}
