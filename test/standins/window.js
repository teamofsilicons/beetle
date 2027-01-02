// A real window for a test: Chrome without a screen, driven over two pipes (no port is opened), with
// nothing kept of it afterwards. For what only a browser can say: where a thing is, and how large.
//
//   const win = await openWindow(url, { width, height, dark });
//   await win.size(320, 300);            the window gets another size
//   await win.run((a) => …, a)           runs in the page; what it answers comes back (a promise is waited for)
//   await win.inFrame('#app', fn, a)     the same in the frame that has such an element: the chat, a file's stage
//   await win.until(fn, a)               waits until it answers something, in the page or ({ frame: '#app' }) a frame
//   await win.move(x, y)  await win.click(x, y, 'right')  await win.press('Escape')
//   await win.picture(file)              a PNG of it
//   win.said                             what the page complained about
//   await win.close();
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { FLAGS, browser } from '../../server/interface-shot.js';

// The most a window is waited for. It goes on as soon as the thing is there: this only ends a test whose thing never comes.
const LONG = 25000;

export const hasBrowser = () => !!browser();
const wait = (ms) => new Promise((done) => { setTimeout(done, ms); });
// The flags of the pictures, without the ones that shut the network off: this one visits a Beetle here.
const ON = FLAGS.filter((f) => !/^--(host-resolver-rules|proxy-|hide-scrollbars)/.test(f));
const KEYS = { Escape: 27, Enter: 13, Tab: 9, ArrowDown: 40, ArrowUp: 38, ArrowLeft: 37, ArrowRight: 39, Home: 36, End: 35 };

export async function openWindow(url, { width = 1100, height = 760, dark = false } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-window-'));
  const child = spawn(browser(), [...ON, `--user-data-dir=${dir}`, 'about:blank'], { detached: true, stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
  const sweep = () => { try { process.kill(-child.pid, 'SIGKILL'); } catch { /* gone */ } };
  process.once('exit', sweep);
  const waiting = new Map();
  const heard = new Set();
  let seq = 0;
  let rest = Buffer.alloc(0);
  child.stdio[4].on('data', (d) => {
    rest = Buffer.concat([rest, d]);
    for (let at = rest.indexOf(0); at >= 0; at = rest.indexOf(0)) {
      const m = JSON.parse(rest.subarray(0, at).toString('utf8'));
      rest = rest.subarray(at + 1);
      const w = waiting.get(m.id);
      if (w) { waiting.delete(m.id); if (m.error) w.no(new Error(`${w.method}: ${m.error.message}`)); else w.ok(m.result); } else for (const fn of heard) fn(m);
    }
  });
  child.stdio[3].on('error', () => {});
  child.on('exit', () => { for (const w of waiting.values()) w.no(new Error('The browser is gone.')); waiting.clear(); });
  const call = (method, params = {}, sessionId) => new Promise((ok, no) => {
    seq += 1;
    waiting.set(seq, { ok, no, method });
    child.stdio[3].write(`${JSON.stringify({ id: seq, method, params, ...(sessionId ? { sessionId } : {}) })}\0`);
  });

  let page = null;
  for (let i = 0; i < 100 && !page; i++) { page = (await call('Target.getTargets')).targetInfos.find((t) => t.type === 'page'); if (!page) await wait(50); }
  const { sessionId } = await call('Target.attachToTarget', { targetId: page.targetId, flatten: true });
  const say = (method, params) => call(method, params, sessionId);

  const said = [];
  const places = new Map();                                  // what can be run in: the page, and each frame in it
  heard.add((m) => {
    if (m.method === 'Runtime.executionContextCreated') { const c = m.params.context; if (c.auxData?.isDefault) places.set(c.id, c.auxData.frameId); }
    if (m.method === 'Runtime.executionContextDestroyed') places.delete(m.params.executionContextId);
    if (m.method === 'Runtime.executionContextsCleared') places.clear();
    // "Leave this page?", and the like: yes.
    if (m.method === 'Page.javascriptDialogOpening') say('Page.handleJavaScriptDialog', { accept: true }).catch(() => {});
    if (m.method === 'Runtime.exceptionThrown') said.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') said.push(m.params.args.map((a) => a.value || a.description || '').join(' '));
  });
  await say('Page.enable');
  await say('Runtime.enable');
  const size = (w, h) => say('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false });
  const look = (isDark) => say('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: isDark ? 'dark' : 'light' }, { name: 'prefers-reduced-motion', value: 'reduce' }] });
  await size(width, height);
  await look(dark);

  async function runAt(contextId, fn, args) {
    let late;
    const slow = new Promise((ok, no) => { late = setTimeout(() => no(new Error(`The page did not answer ${String(fn).slice(0, 200)}`)), 12000); });
    const r = await Promise.race([slow, say('Runtime.evaluate', { expression: `(${fn})(${args.map((a) => JSON.stringify(a) ?? 'undefined').join(',')})`, awaitPromise: true, returnByValue: true, userGesture: true, ...(contextId ? { contextId } : {}) })]).finally(() => clearTimeout(late));
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  }
  const run = (fn, ...args) => runAt(null, fn, args);
  // The frame that has `has` in it, the newest of them.
  async function frame(has) {
    for (const [id, f] of [...places].reverse()) {
      if (f === page.targetId) continue;
      if (await runAt(id, (q) => !!document.querySelector(q), [has]).catch(() => false)) return id;
    }
    return null;
  }
  async function until(fn, ...args) {
    const how = args.at(-1)?.frame ? args.pop() : {};
    for (const last = Date.now() + LONG; Date.now() < last; await wait(40)) {
      const at = how.frame ? await frame(how.frame) : null;
      if (how.frame && !at) continue;
      const v = await runAt(at, fn, args).catch(() => null);
      if (v) return v;
    }
    // What was there instead says more than that it took too long.
    const there = await runAt(null, () => [location.hash, ...[...document.querySelectorAll('.modal, .toast, .begin h1, .hub-body')].map((n) => `${n.className}: ${n.innerText.replace(/\s+/g, ' ').slice(0, 200)}`)].join('\n'), []).catch(() => '');
    throw new Error(`Waited too long for ${fn}\nOn the page: ${there}${said.length ? `\nThe page said: ${said.slice(-3).join('\n')}` : ''}`);
  }
  const mouse = (type, x, y, more = {}) => say('Input.dispatchMouseEvent', { type, x, y, ...more });
  const win = {
    size, look, run, until, said, say,
    async go(to) {
      const there = new Promise((done) => { const on = (m) => { if (m.method === 'Page.loadEventFired') { heard.delete(on); done(); } }; heard.add(on); });
      await say('Page.navigate', { url: to });
      await there;
    },
    async inFrame(has, fn, ...args) {
      for (const last = Date.now() + LONG; Date.now() < last; await wait(40)) { const at = await frame(has); if (at) return runAt(at, fn, args); }
      throw new Error(`No frame has ${has}`);
    },
    move: (x, y) => mouse('mouseMoved', x, y),
    async click(x, y, button = 'left') {
      await mouse('mouseMoved', x, y);
      await mouse('mousePressed', x, y, { button, clickCount: 1 });
      await mouse('mouseReleased', x, y, { button, clickCount: 1 });
    },
    async press(key, modifiers = 0) {
      const it = { key, code: key, windowsVirtualKeyCode: KEYS[key], modifiers };
      await say('Input.dispatchKeyEvent', { type: key === 'Enter' ? 'keyDown' : 'rawKeyDown', ...it, ...(key === 'Enter' ? { text: '\r' } : {}) });
      await say('Input.dispatchKeyEvent', { type: 'keyUp', ...it });
    },
    type: (text) => say('Input.insertText', { text }),
    async picture(file) { fs.writeFileSync(file, Buffer.from((await say('Page.captureScreenshot', { format: 'png' })).data, 'base64')); },
    async close() {
      const gone = child.exitCode !== null || child.signalCode ? null : new Promise((done) => { child.once('exit', done); });
      sweep();
      await gone;
      process.off('exit', sweep);
      await fs.promises.rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }).catch(() => {});
    },
  };
  await win.go(url);
  return win;
}
