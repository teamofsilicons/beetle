// A picture of an interface as people see it, for the silicon that made it: `beetle-interface
// screenshot`. Beetle draws the chat's own page (web/tab/document.js) in a browser started for that
// one picture and stopped after it, so nothing stays running on a small server.
//
//   one at a time, for at most LIMIT_MS; the next one starts when the last one is really gone
//   no network at all: what a silicon wrote can't reach Beetle, its Homes or the web from there
//   on a server it runs as a passing user that can read none of Beetle's data (deploy/beetle-home, shot)
//
// It shows the silicon's own chat with its own messages in it. A group's, or a draft of one, is shown
// with sample messages: nobody's words end up in a picture.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as auth from './auth.js';
import * as chats from './chats.js';
import { config } from './config.js';
import * as creature from './creature.js';
import * as custom from './custom.js';
import * as dm from './dm.js';
import * as history from './interface-history.js';
import * as standard from './interface-standard.js';
import * as whose from './interface-whose.js';
import { HttpError, bad, readText } from './util.js';
import { siliconLook } from '../web/avatar.js';
import { EMPTY, documentFor, drawChat, drawnFrom } from '../web/tab/document.js';

const SIZES = { desktop: { width: 1120, height: 780, scale: 2 }, mobile: { width: 390, height: 844, scale: 2 } };
const LIMIT_MS = Number(process.env.BEETLE_SHOT_LIMIT_MS) || 25000;
const GONE_MS = 45000;                     // the longest a server's own limit (40 s, deploy/beetle-home) lets one stay
const BROWSERS = {
  linux: ['/opt/google/chrome/chrome', '/usr/bin/chromium'],
  darwin: ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium'],
};
export const browser = () => (process.env.BEETLE_BROWSER ? [process.env.BEETLE_BROWSER] : BROWSERS[process.platform] || []).find((f) => fs.existsSync(f)) || null;

// deploy/beetle-home (shot) starts it with the same ones.
export const FLAGS = ['--headless=new', '--remote-debugging-pipe', '--disable-gpu', '--disable-dev-shm-usage', '--disable-extensions', '--disable-background-networking', '--disable-component-update', '--disable-default-apps',
  '--disable-sync', '--disable-domain-reliability', '--disable-breakpad', '--no-first-run', '--no-default-browser-check', '--no-pings', '--mute-audio', '--hide-scrollbars', '--force-color-profile=srgb', '--password-store=basic', '--use-mock-keychain',
  // One process draws it all, the frames inside too: less memory, and they are the same silicon's. Chrome's
  // own pages and extensions, which nobody sees here, would be four more.
  '--disable-component-extensions-with-background-pages', '--disable-crash-reporter',
  '--disable-site-isolation-trials', '--disable-features=IsolateSandboxedIframes,IsolateOrigins,site-per-process,Translate,OptimizationHints,MediaRouter,SpareRendererForSitePerProcess,AudioServiceOutOfProcess,PreloadTopChromeWebUI,WebUIOmniboxPopup,WebUIOmniboxAimPopup,InitialWebUI,Glic,TabSearch,ReadAnything', '--renderer-process-limit=1',
  // Every address, this machine's own too, goes to a proxy that isn't there.
  '--host-resolver-rules=MAP * ~NOTFOUND', '--proxy-server=http://127.0.0.1:9', '--proxy-bypass-list=<-loopback>', '--force-webrtc-ip-handling-policy=disable_non_proxied_udp'];

// ---------- the browser ----------

const wait = (ms) => new Promise((done) => { setTimeout(done, ms); });

// { say, hear, stop }: its remote control, over pipes. No port is opened.
function start() {
  const bin = browser();
  if (!bin) {
    throw new HttpError(503, 'no_browser', 'This Beetle can’t take pictures: it has no browser to draw them with.',
      process.platform === 'linux' ? 'Whoever runs this server installs it with deploy/setup-server.sh (Google Chrome, about 400 MB). Everything else works without it.' : 'Install Google Chrome on this computer, or set BEETLE_BROWSER to a Chromium. Everything else works without it.');
  }
  const opts = { env: { PATH: '/usr/bin:/bin', HOME: os.tmpdir(), LANG: 'C.UTF-8' }, cwd: '/' };
  let child;
  let dir = null;
  if (config.isolate) {
    // The helper turns the browser's two pipes into its own input and output (systemd passes no others).
    child = spawn('/usr/bin/sudo', ['-n', config.helper, 'shot'], { ...opts, env: { PATH: '/usr/bin:/bin' }, stdio: ['pipe', 'pipe', 'pipe'] });
  } else {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-shot-'));
    child = spawn(bin, [...FLAGS, `--user-data-dir=${dir}`, 'about:blank'], { ...opts, detached: true, stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'] });     // a process group of its own
  }
  const [into, from] = config.isolate ? [child.stdin, child.stdout] : [child.stdio[3], child.stdio[4]];
  const waiting = new Map();
  const heard = new Set();
  let seq = 0;
  let tail = [];
  let problem = '';
  let over = null;
  child.stderr.on('data', (d) => { problem = `${problem}${d}`.slice(-2000); });
  // All of it, at once: a page in an endless loop outlives a browser that is only told to go, and there
  // is nothing in one worth closing well. On a server the browser is another user's, and systemd does this.
  const sweep = () => { if (dir && child.pid) { try { process.kill(-child.pid, 'SIGKILL'); } catch { /* none left */ } } };
  const left = () => { try { process.kill(-child.pid, 0); return true; } catch { return false; } };
  // Beetle stopping in the middle of one leaves nothing behind.
  const quit = () => { sweep(); if (dir) { try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }); } catch { /* the system clears its own temporary folder */ } } };
  process.once('exit', quit);
  let out;
  const gone = new Promise((done) => { out = done; });
  const end = (e) => { over ||= e; for (const w of waiting.values()) w.no(over); waiting.clear(); };
  const clear = async () => {
    sweep();
    for (const last = Date.now() + GONE_MS; dir && child.pid && left() && Date.now() < last;) await wait(40);
    process.off('exit', quit);
    if (dir) await fs.promises.rm(dir, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
    out();
  };
  child.on('error', () => { end(new HttpError(503, 'no_browser', 'The browser that takes pictures could not start.')); if (!child.pid) clear(); });
  child.on('exit', () => {
    clear();
    if (config.isolate && /beetle-home:.*(no such use|no browser)/.test(problem)) return end(new HttpError(503, 'no_browser', 'This Beetle can’t take pictures: its server isn’t set up for it.', 'Whoever runs this server runs deploy/setup-server.sh once more. Everything else works without it.'));
    end(new HttpError(503, 'shot_failed', 'The browser stopped before the picture was taken.', 'Try again. If it goes on, make the page lighter: fewer or smaller pictures, no endless loops.'));
  });
  into.on('error', () => {});
  from.on('error', () => {});
  from.on('data', (chunk) => {
    let at = chunk.indexOf(0);
    let start = 0;
    while (at >= 0) {
      const text = Buffer.concat([...tail, chunk.subarray(start, at)]).toString('utf8');
      tail = [];
      start = at + 1;
      at = chunk.indexOf(0, start);
      let m;
      try { m = JSON.parse(text); } catch { continue; }
      const w = waiting.get(m.id);
      if (w) { waiting.delete(m.id); if (m.error) w.no(new Error(m.error.message)); else w.ok(m.result); } else for (const fn of heard) fn(m);
    }
    if (start < chunk.length) tail.push(chunk.subarray(start));
  });
  const say = (method, params = {}, sessionId) => new Promise((ok, no) => {
    if (over) { no(over); return; }
    seq += 1;
    waiting.set(seq, { ok, no });
    into.write(`${JSON.stringify({ id: seq, method, params, ...(sessionId ? { sessionId } : {}) })}\0`);
  });
  return {
    say,
    hear: (fn) => { heard.add(fn); return () => heard.delete(fn); },
    // Done once it is gone, with all it started: two are never there at once.
    stop() {
      // On a server: told to go, and its pipe closed, which ends one that doesn't listen; its unit's own
      // limit ends whatever is left.
      if (config.isolate && !over) { say('Browser.close').catch(() => {}); into.end(); }
      sweep();
      return Promise.race([gone, new Promise((done) => { setTimeout(done, GONE_MS).unref(); })]);
    },
  };
}

// ---------- what is drawn ----------

const web = (...p) => path.join(config.root, 'web', ...p);
const text = (...p) => readText(web(...p));
const b64 = (...p) => { try { return fs.readFileSync(web(...p)).toString('base64'); } catch { return ''; } };
const kit = () => ({ css: text('tab', 'tab.css'), js: text('tab', 'tab.js'), glide: `${text('tab', 'float.js')}\n${text('tab', 'glide.js')}`, voice: 'function voiceTone() {}', parts: [text('vendor', 'silicon-ui', 'styles.js'), text('tab', 'sx.js')], standard: { js: text('tab', 'standard.js'), css: text('tab', 'standard.css') } });

const ago = (minutes) => new Date(Date.now() - minutes * 60000).toISOString();
const SAMPLE = [
  ['them', 'Good morning. Here is where things stand.', 46], ['me', 'Thanks. What is next?', 44],
  ['them', 'Two things are left, and both can be done today:\n\n- the first one takes a few minutes\n- the second one can wait until **this afternoon**', 43], ['me', 'Let’s start with the first.', 20], ['them', 'Done. I will tell you when the second is ready.', 4],
];
// Sample messages, between people who aren't there.
function samples(at, spec) {
  const others = [{ id: spec.id, name: spec.displayName, kind: 'silicon' }, { id: 'c:sample', name: 'Sam', kind: 'carbon' }];
  return SAMPLE.map(([who, said, minutes], i) => (who === 'me' ? { id: `sample-${i}`, role: 'user', text: said, at: ago(minutes), status: 'read' }
    : at.group ? { id: `sample-${i}`, role: 'other', from: others[i === 4 ? 1 : 0], text: said, at: ago(minutes) } : { id: `sample-${i}`, role: 'silicon', text: said, at: ago(minutes) }));
}
// The silicon's own chat with this carbon, as it is: { entries } or null when it can't be read now.
async function messagesOf(at, spec) {
  const cid = whose.cidOf(at);
  const session = auth.signIns().filter((s) => s.account.id === at.carbon).pop();
  try {
    const here = at.carbon === spec.owner || (spec.guests || []).includes(at.carbon) ? chats.localHistory(at.handle, at.carbon).entries : [];
    if (!cid || !session || !(await dm.available(session))) return here.length ? here : null;
    const { entries } = await chats.historyPage(session, cid, { silicon: true, target: spec.id }, { peek: true });
    return entries.length ? entries : null;
  } catch { return null; }
}
function photoOf(spec) {
  const file = path.basename(String(spec.pfp || ''));
  const type = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' }[file.split('.').pop()];
  try { if (type && /^[\w-]+\.\w+$/.test(file)) return `data:${type};base64,${fs.readFileSync(path.join(config.dataDir, 'pfp', file)).toString('base64')}`; } catch { /* drawn below */ }
  try { return `data:image/png;base64,${creature.creaturePng(spec.pfpSeed || spec.uuid, 96).toString('base64')}`; } catch { return null; }
}

// The page the browser opens: the chat's frame, sandboxed as Beetle's own page has it, and what
// answers it. It is given Beetle's icons and typeface; everything else it asks for is not there.
const hostPage = (srcdoc, kitFiles, storage) => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><style>html,body{margin:0;height:100%;background:#fff}iframe{display:block;width:100%;height:100%;border:0}</style><body><script>
window.shot = { ready: false, files: 0 };
const bytes = (b) => Uint8Array.from(atob(b), (c) => c.charCodeAt(0)).buffer;
const lent = ${JSON.stringify(kitFiles).replace(/</g, '\\u003c')};
addEventListener('message', (e) => {
  const m = e.data;
  if (!m || m.beetle !== 1) return;
  if (m.ready) { shot.ready = true; return; }
  if (!m.method) return;
  const answer = (o) => e.source.postMessage({ beetle: 1, reply: m.id, ...o }, '*');
  if (m.method === 'files') { shot.files += 1; answer({ result: { css: lent.css, fonts: lent.fonts.map(([f, b, a]) => [f, bytes(b), a]) } }); }
  else if (m.method === 'media' || m.method === 'card' || m.method === 'preview' || m.method === 'upload') answer({ error: 'Not in a picture.' });
  else if (['gifs', 'emoji', 'people', 'customEmoji'].includes(m.method)) answer({ result: [] });
  else answer({ result: null });
});
const f = document.createElement('iframe');
f.sandbox = 'allow-scripts allow-forms';
f.srcdoc = ${JSON.stringify(srcdoc).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029')};
document.body.append(f);
</script>`;

function draw(spec, at, content, { size, entries, open }) {
  const phone = size === 'mobile';
  const raw = { ...custom.read(at), ...content };
  const seen = phone ? { ...EMPTY, version: raw.version, title: raw.title, storage: raw.storage, standard: standard.shownOn(raw.standard, 'mobile') } : { ...raw, standard: standard.shownOn(raw.standard, 'desktop') };
  const drawn = drawnFrom(seen, { chat: !!at.group });
  const photo = photoOf(spec);
  const look = siliconLook(spec.pfpSeed || spec.uuid || spec.id);
  const me = at.group ? { id: 'c:you', name: 'You' } : { id: at.carbon, name: at.name };
  const init = {
    role: 'custodian', carbon: me, me: { ...me, pfp: null }, features: { dm: true, gifs: true, transcripts: true, people: false, share: false, forward: false }, back: phone, inset: 0, muted: false,
    status: { state: 'running' }, model: 'auto', models: { names: at.group ? [] : ['auto'], map: {}, usable: [], default: at.group ? '' : 'auto' }, nudge: { open: false },
    history: { entries: entries.slice(-30), live: null, older: null }, draft: null, notes: [], outbox: [],
    ...(at.group ? {
      mode: 'chat', silicon: { id: at.group, uuid: null, handle: '', name: at.name, pfp: null, avatar: null, colors: [], description: '' },
      chat: { id: at.group, kind: 'group', title: at.name, me: me.id, members: [{ id: spec.id, name: spec.displayName, kind: 'silicon', pfp: photo, colors: look.colors }, { id: 'c:sample', name: 'Sam', kind: 'carbon', pfp: null }, { ...me, kind: 'carbon', pfp: null }, ...at.members.filter((m) => m.id !== spec.id).map((m) => ({ id: m.id, name: m.name, kind: m.silicon ? 'silicon' : 'carbon', pfp: null }))] },
    } : { mode: 'silicon', chat: null, silicon: { id: spec.id, handle: spec.handle, name: spec.displayName, pfp: photo, avatar: null, colors: look.colors, description: spec.description || '' } }),
    ...(open ? { open } : {}),
  };
  const files = kit();
  const as = drawChat(files, init, drawn, { chat: !!at.group, threadInit: { outbox: [] } });
  return { srcdoc: documentFor(files, as.init, as.custom), frames: as.threaded ? 2 : 1 };
}
const lent = () => ({
  css: ['regular', 'fill'].map((n) => text('vendor', 'phosphor', `${n}.css`).replace(/@font-face\s*{[^}]*}/g, '')).join('\n'),
  fonts: [['Phosphor', b64('vendor', 'phosphor', 'regular-Phosphor.woff2')], ['Phosphor-Fill', b64('vendor', 'phosphor', 'fill-Phosphor-Fill.woff2')], ['Allo', b64('fonts', 'allo', 'AlloVariable.woff2'), { weight: '100 900' }]],
});

// ---------- one picture ----------

async function picture(b, page, frames, { width, height, scale }, phone) {
  const wrong = [];
  const { targetInfos } = await b.say('Target.getTargets');
  const targetId = targetInfos.find((t) => t.type === 'page')?.targetId || (await b.say('Target.createTarget', { url: 'about:blank' })).targetId;
  const { sessionId } = await b.say('Target.attachToTarget', { targetId, flatten: true });
  const say = (method, params) => b.say(method, params, sessionId);
  const problem = (t) => { const one = String(t || '').split('\n')[0].slice(0, 240); if (one && wrong.length < 8 && !wrong.includes(one)) wrong.push(one); };
  b.hear((m) => {
    if (m.method === 'Runtime.exceptionThrown') { const x = m.params.exceptionDetails; problem(x.exception?.description || x.text); }
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') problem(m.params.args.map((a) => a.value ?? a.description ?? '').join(' '));
    if (m.method === 'Page.javascriptDialogOpening') say('Page.handleJavaScriptDialog', { accept: false }).catch(() => {});   // alert() would hold the picture up
  });
  await say('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: scale, mobile: phone });
  if (phone) await say('Emulation.setTouchEmulationEnabled', { enabled: true });
  await Promise.all([say('Page.enable'), say('Runtime.enable')]);
  const run = async (expression) => (await say('Runtime.evaluate', { expression, returnByValue: true })).result?.value;
  await run(`document.open(); document.write(${JSON.stringify(page)}); document.close();`);
  const until = Date.now() + 9000;
  let at = {};
  while (Date.now() < until) {
    at = JSON.parse(await run('JSON.stringify(window.shot || {})') || '{}');
    if (at.ready && at.files >= frames) break;
    await wait(120);
  }
  if (!at.ready) problem('The chat did not finish drawing within 9 seconds.');
  await wait(1100);                                       // the typeface, and what moves into place
  const { data } = await say('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  return { png: data, wrong };
}

let line = Promise.resolve();
// `left`: whether who asked has gone since, so nothing is started for nobody.
export async function take(spec, at, query = {}, left = () => false) {
  const size = String(query.size || 'desktop');
  if (!SIZES[size]) throw bad(`“${size}” is not a size.`, 'desktop or mobile.');
  const which = query.version || (query.draft === '1' ? 'draft' : 'live');
  const { content, name } = history.pick(at, which, spec.id);
  const phone = size === 'mobile';
  const open = query.open ? String(query.open).slice(0, 60) : '';
  const std = standard.shownOn(content.standard, size);
  const written = [content.page, content.js, content.head, ...content.blocks.map((b) => b.html)].join('\n');
  if (open && !std.panels.some((p) => p.id === open) && !std.actions.some((a) => a.id === open && a.opens) && (phone || !written.includes(open))) {
    throw bad(`There is no panel “${open}” ${phone ? 'on phones' : 'here'}.`, std.panels.length ? `Panels: ${std.panels.map((p) => p.id).join(', ')}.` : 'Add one with: beetle-interface panel put <id> -f panel.json');
  }
  const real = at.group ? null : await messagesOf(at, spec);
  const notes = [];
  if (!real) notes.push('The messages are samples.');
  if (phone && standard.isEmpty(std)) notes.push('Phones show nothing of yours yet: they draw what you add with beetle-interface panel and action.');
  else if (phone) notes.push('Phones draw this with their own controls, so small details differ.');
  if (phone && (content.css || content.js || content.page || content.blocks.length)) notes.push('Your HTML and CSS are the web’s own, so they are not on phones.');
  if (/https:\/\/[^\s"')]+\.(png|jpe?g|gif|webp|svg)/i.test(`${written}${content.css}${JSON.stringify(std.panels)}`)) notes.push('Pictures from the web are left out: nothing is loaded while this is taken.');
  // One at a time: the next one starts when this one's browser is gone, which the answer doesn't wait for.
  const before = line;
  let gone;
  line = new Promise((done) => { gone = done; });
  await before;
  let b = null;
  let timer;
  try {
    if (left()) throw new HttpError(499, 'left', 'Nobody is waiting for this picture any more.');
    const { srcdoc, frames } = draw(spec, at, content, { size, entries: real || samples(at, spec), open });
    b = start();
    const late = new Promise((_, no) => { timer = setTimeout(() => no(new HttpError(504, 'too_slow', 'The picture took too long.', 'Something in it may never finish: look for a loop, or try again.')), LIMIT_MS); });
    const { png, wrong } = await Promise.race([picture(b, hostPage(srcdoc, lent()), frames, SIZES[size], phone), late]);
    return { whose: whose.words(at), showing: which === 'draft' ? 'your draft' : which === 'live' ? 'what is live' : name, size, width: SIZES[size].width, height: SIZES[size].height, png, notes, errors: wrong };
  } catch (e) {
    throw e instanceof HttpError ? e : new HttpError(503, 'shot_failed', 'The picture could not be taken.', 'Try again in a moment. Your change is kept.');
  } finally {
    clearTimeout(timer);
    (b ? b.stop() : Promise.resolve()).then(gone, gone);
  }
}
