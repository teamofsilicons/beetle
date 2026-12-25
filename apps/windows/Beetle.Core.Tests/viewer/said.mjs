// What Beetle's own viewer page says to the Windows app, taken down for the tests: the real page
// (web/open), a real server in dev mode, the stand-ins for Briefcase, Write, Calc and Present, and the
// app's own bridge (fixtures/open-bridge.js) put into a browser the way WebView2 puts it there.
//
//   node said.mjs <a checkout of Beetle> [folder for pictures]      writes ../fixtures/open-said.jsonl
//
// Everything is on this machine, in a folder of its own that goes afterwards. Chrome is started without a window.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const beetle = path.resolve(process.argv[2] || path.join(here, '../../../..'));
const pictures = process.argv[3] || '';
const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const at = 'http://127.0.0.1:4893';
const room = fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-said-'));
const started = [];
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
async function until(what, so, ms = 20000) { for (let i = 0; i < ms / 50; i += 1) { const got = await so(); if (got) return got; await wait(50); } throw new Error(`It never came: ${what}`); }
function must(so, what) { if (!so) throw new Error(what); console.log('ok   ', what); }

// A drive with a file of each kind that matters here.
const drive = path.join(room, 'drive');
fs.mkdirSync(path.join(drive, 'plans'), { recursive: true });
fs.writeFileSync(path.join(drive, 'plans', 'notes.md'), '# Notes\n\nSee [the site](https://example.com/plan).\n');
fs.writeFileSync(path.join(drive, 'plans', 'report.pdf'), pdf());
function pdf() {
  const text = 'BT /F1 24 Tf 72 700 Td (Third quarter) Tj ET';
  const parts = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>', '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>', `<< /Length ${text.length} >>\nstream\n${text}\nendstream`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  let out = '%PDF-1.4\n';
  const from = parts.map((p, i) => { const n = out.length; out += `${i + 1} 0 obj\n${p}\nendobj\n`; return n; });
  const table = out.length;
  return `${out}xref\n0 6\n0000000000 65535 f \n${from.map((n) => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${table}\n%%EOF\n`;
}

let standins = null;
let ws = null;
try {
  const { start, TOKENS } = await import(pathToFileURL(path.join(beetle, 'test/standins/services.js')));
  standins = await start({ dir: drive });
  const data = path.join(room, 'data');
  fs.mkdirSync(data);
  fs.writeFileSync(path.join(data, 'dev-services.json'), JSON.stringify({ env: { BRIEFCASE_API_URL: standins.urls.briefcase, WRITE_API_URL: standins.urls.write, CALC_API_URL: standins.urls.calc, PRESENT_API_URL: standins.urls.present }, tokens: TOKENS }));
  const server = spawn(process.execPath, [path.join(beetle, 'server/index.js')], { cwd: beetle, stdio: 'ignore', env: { ...process.env, BEETLE_DEV: '1', BEETLE_FAKE_OMNI: '1', BEETLE_PORT: '4893', BEETLE_DATA: data, BEETLE_DEV_ACCESS: '{"present":"not_asked"}' } });
  started.push(server);
  await until('the server', () => fetch(`${at}/api/me`).then((r) => r.ok, () => false));

  const profile = path.join(room, 'chrome');
  const chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-background-networking', 'about:blank'], { stdio: 'ignore' });
  started.push(chrome);
  const door = await until('Chrome', () => { try { return fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split('\n'); } catch { return null; } });
  ws = new WebSocket(`ws://127.0.0.1:${door[0]}${door[1]}`);
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
  let n = 0;
  const asked = new Map();
  const heard = [];
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id) { const a = asked.get(m.id); asked.delete(m.id); if (m.error) a.no(new Error(m.error.message)); else a.ok(m.result); } else heard.push(m); };
  const call = (method, params = {}, sessionId = undefined) => new Promise((ok, no) => { asked.set(++n, { ok, no }); ws.send(JSON.stringify({ id: n, method, params, sessionId })); });

  const bridge = fs.readFileSync(path.join(here, '../fixtures/open-bridge.js'), 'utf8').replace('https://beetle.test', at);
  const lines = [];

  // One document in a store of its own, as each window has.
  async function open(on, hash, { spent = false, old = false } = {}) {
    const { browserContextId } = await call('Target.createBrowserContext');
    const { targetId } = await call('Target.createTarget', { url: 'about:blank', browserContextId, width: 960, height: 660 });
    const { sessionId } = await call('Target.attachToTarget', { targetId, flatten: true });
    const tab = (method, params) => call(method, params, sessionId);
    await tab('Page.enable');
    await tab('Runtime.enable');
    await tab('Runtime.addBinding', { name: 'toWindows' });
    // WebView2 gives chrome.webview to every frame, and tells the app apart who spoke. So does this.
    await tab('Page.addScriptToEvaluateOnNewDocument', { source: 'window.chrome = window.chrome || {}; window.chrome.webview = { postMessage: (said) => window.toWindows(JSON.stringify({ source: location.href, frame: window !== window.top, said })) };' });
    await tab('Page.addScriptToEvaluateOnNewDocument', { source: bridge });
    // An older browser gets Beetle's plain view of a document, with its own Edit, Done and Save.
    if (old) await tab('Page.addScriptToEvaluateOnNewDocument', { source: 'CSS.supports = () => false;' });
    const { path: way } = await (await fetch(`${at}/api/open/ticket`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).json();
    if (spent) await fetch(at + way, { redirect: 'manual' });
    await tab('Page.navigate', { url: `${at}${way}#${hash}` });
    const mine = () => heard.filter((m) => m.sessionId === sessionId && m.method === 'Runtime.bindingCalled').map((m) => JSON.parse(m.params.payload));
    const said = () => mine().map((m) => ({ ...m, is: JSON.parse(m.said) }));
    const js = async (expression) => { const r = await tab('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
    const this_ = {
      js, tab, said, count: () => said().length,
      act: (what) => js(`window.beetleOpen && window.beetleOpen.act(${JSON.stringify(what)}); null`),
      says: (what, so) => until(`${on}: ${what}`, () => said().findLast((m) => so(m.is))?.is).catch(async (e) => { console.error(said().map((m) => m.said).join('\n')); await this_.shot(); throw e; }),
      key: async (text) => tab('Input.insertText', { text }),
      async shot() { if (!pictures) return; fs.mkdirSync(pictures, { recursive: true }); await wait(700); fs.writeFileSync(path.join(pictures, `${on}.png`), Buffer.from((await tab('Page.captureScreenshot', {})).data, 'base64')); },
      async done() {
        must(mine().every((m) => !m.frame), `${on}: no frame spoke`);
        const inside = await js("[...document.querySelectorAll('iframe')].map((f) => { try { return String(typeof f.contentWindow.BeetleOpen); } catch { return 'closed'; } })");
        must(inside.every((x) => x === 'undefined' || x === 'closed'), `${on}: no frame has the bridge (${inside.length} there)`);
        for (const m of mine()) lines.push(JSON.stringify({ on, source: m.source, said: m.said }));
        await call('Target.closeTarget', { targetId });
        await call('Target.disposeBrowserContext', { browserContextId });
      },
    };
    return this_;
  }
  const link = (u) => `u=${encodeURIComponent(u)}&bare=1&theme=light`;
  const ready = (m) => m.type === 'ready' || m.type === 'title';

  let d = await open('briefcase', 'browse=1&bare=1&theme=light');
  await d.says('its name', (m) => ready(m) && m.title === 'Briefcase');
  await until('the drives', () => d.js("document.querySelectorAll('.op-entry').length > 0"));
  await d.shot();
  await d.js("document.querySelector('.op-entry').click()");
  await d.says('a way back', (m) => ready(m) && m.depth === 2);
  await d.act('back');
  await d.says('the top again', (m) => ready(m) && m.depth === 1 && m.title === 'Briefcase');
  await d.done();

  d = await open('folder', link('https://briefcase.teamofsilicons.com/c:dev/plans'));
  await until('its files', () => d.js("document.querySelectorAll('.op-entry').length > 1"));
  await d.js("[...document.querySelectorAll('.op-entry')].find((e) => e.textContent.includes('notes.md')).click()");
  await d.says('the file in it', (m) => ready(m) && m.title === 'notes.md' && m.depth === 2);
  await d.shot();
  await d.done();

  d = await open('pdf', link('https://briefcase.teamofsilicons.com/c:dev/plans/report.pdf'));
  await d.says('its name', (m) => ready(m) && m.title === 'report.pdf' && m.download);
  await until('the frame it is drawn in', () => d.js("document.querySelectorAll('iframe').length > 0"));
  await wait(1500);
  await d.shot();
  await d.act('download');
  await d.says('where to save it from', (m) => m.type === 'save' && m.url.startsWith(at));
  await d.act('external');
  await d.says('its own site', (m) => m.type === 'external');
  await d.act('share');
  await d.says('its link', (m) => m.type === 'share');
  await d.done();

  d = await open('write', link('https://write.teamofsilicons.com/d/d_plan2026'), { old: true });
  await d.says('Edit', (m) => ready(m) && m.actions.some((a) => a.id === 'edit'));
  await d.shot();
  await d.act('do:edit');
  await d.says('Done and Save', (m) => ready(m) && m.actions.some((a) => a.id === 'save' && a.disabled));
  await until('the caret', () => d.js("!!document.activeElement?.closest?.('[contenteditable=true]')"));
  await d.key('One more line. ');
  await d.says('something to save', (m) => ready(m) && m.actions.some((a) => a.id === 'save' && !a.disabled));
  await d.shot();
  await d.act('do:save');
  await until('it is saved', () => { const b = d.said().filter((m) => ready(m.is)).at(-1).is; return b.actions.some((a) => a.id === 'save' && a.disabled); });
  await wait(2000);
  await d.act('do:done');
  await until('Edit again', () => d.said().filter((m) => ready(m.is)).at(-1).is.actions.some((a) => a.id === 'edit')).catch(async (e) => { console.error(d.said().map((m) => m.said).join('\n')); await d.shot(); throw e; });
  await d.done();

  d = await open('calc', link('https://calc.teamofsilicons.com/s/k3j9xq2mpa7d'));
  await d.says('its name', (m) => ready(m) && m.title === 'Orders');
  await wait(2500);
  await d.shot();
  await d.done();

  d = await open('write-own', link('https://write.teamofsilicons.com/d/d_plan2026'));
  await d.says('its name', (m) => ready(m) && m.title === 'Launch plan');
  await wait(2500);
  await d.shot();
  await d.done();

  d = await open('present', link('https://present.teamofsilicons.com/decks/dk7Hq2mP9xRt'));
  await until('the button', () => d.js("[...document.querySelectorAll('button')].some((b) => b.textContent.trim() === 'Sign in again')"));
  await d.shot();
  await d.js("[...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Sign in again').click()");
  must((await d.says('that signing in again was asked for', (m) => m.type === 'signin')).app === 'present', 'it says for which app');
  await d.done();

  d = await open('spent', link('https://write.teamofsilicons.com/d/d_plan2026'), { spent: true });
  await until('the end of a spent ticket', () => d.js("location.hash === '#expired=1'"));
  await d.says('something', ready);
  await d.done();

  fs.writeFileSync(path.join(here, '../fixtures/open-said.jsonl'), `${lines.join('\n')}\n`);
  console.log(`${lines.length} messages kept`);
} catch (e) {
  console.error('WRONG', e);
  process.exitCode = 1;
} finally {
  try { ws?.close(); } catch { /* closed */ }
  for (const p of started) if (p.exitCode === null) p.kill();
  await Promise.all(started.map((p) => (p.exitCode !== null || p.signalCode ? null : new Promise((ok) => { p.once('exit', ok); setTimeout(() => { p.kill('SIGKILL'); ok(); }, 5000); }))));
  await standins?.close();
  await wait(300);
  fs.rmSync(room, { recursive: true, force: true, maxRetries: 5 });
}
