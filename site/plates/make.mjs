// Prints the pictures of the field notes (web/site/plates/NAME.jpg) and the one shared links show (web/site/og.jpg).
// Each is a sheet of web/site/scenes.js: where the sun and the beetles are, and how far the night has come.
//
//   npm run dev                                   in another terminal
//   node site/plates/make.mjs [NAME …]            all of them, or these. Needs Google Chrome
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const AT = process.env.SILICON_BEETLE_URL || 'http://127.0.0.1:4748';
const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const web = new URL('../../web/site/', import.meta.url);
const rows = (list, turn) => list.flatMap((y) => [-.81, -.54, -.27, 0, .27, .54, .81].map((x) => [x, y, .235, turn(x, y)]));
// sun: [across, down, radius, halo], beetle: [across, down, length, turn°, wings open], in heights of the sheet, across from its middle.
const PLATES = {
  'what-is-a-silicon': { dark: .32, sun: [0, .02, .36], beetle: [0, .86, .95] },
  'the-beetle-that-carries-the-sun': { dark: .97, stars: 9, sun: [.24, .36, .16, .5], beetle: [-.118, .567, .52, 60] },
  'what-is-an-always-on-ai-agent': { dark: .5, sun: [.66, .5, .17, .5], beetle: [.28, .5, .43, 90], more: [[-.28, .5, .43, 90], [-.84, .5, .43, 90]] },
  'what-is-prompt-injection': { dark: .33, more: rows([.2, .5, .8], (x, y) => (x === .27 && y === .5 ? 205 : 0)) },
  'what-does-an-ai-agent-remember': { dark: .34, beetle: [-.1, .5, 2.3, 74] },
  'what-an-always-on-agent-costs': { dark: .42, sun: [.12, 1.0, .5], beetle: [-.62, .66, .3, 78] },
  'should-an-ai-agent-have-its-own-account': { dark: .34, sun: [0, .5, .08, .8], beetle: [-.42, .5, .62, 90], more: [[.42, .5, .62, -90]] },
  'how-to-hand-work-over-for-the-night': { dark: .62, sun: [-.2, .5, .2, .45], beetle: [-.58, .77, .55, 54] },
  'grok-bot-dots-openclaw-or-beetle': { dark: .3, beetle: [.6, .52, .5, 0, 1], more: [[-.68, .52, .5], [-.27, .52, .5], [.12, .52, .5]] },
};
const OG = { sun: [.5, .2, .37], beetle: [.5, 1.06, .98] };

const wanted = process.argv.slice(2);
const jobs = [...Object.entries(PLATES), ['og', OG]].filter(([name]) => !wanted.length || wanted.includes(name));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'plates-'));
const chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--hide-scrollbars', '--no-first-run', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
try {
  const root = await new Promise((resolve, reject) => { let said = ''; chrome.stderr.on('data', (d) => { said += d; const m = /ws:\/\/([^/]+)\//.exec(said); if (m) resolve(m[1]); }); chrome.on('exit', () => reject(new Error('Chrome did not start.'))); });
  const [tab] = (await (await fetch(`http://${root}/json`)).json()).filter((t) => t.type === 'page');
  const ws = new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((r) => { ws.onopen = r; });
  let n = 0; const waiting = new Map();
  ws.onmessage = (e) => { const m = JSON.parse(e.data); waiting.get(m.id)?.(m); waiting.delete(m.id); };
  const send = (method, params = {}) => new Promise((r) => { waiting.set(++n, r); ws.send(JSON.stringify({ id: n, method, params })); });
  const run = async (expression) => { const r = await send('Runtime.evaluate', { expression, awaitPromise: true }); if (r.result.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || 'It could not be drawn.'); };
  await send('Emulation.setDeviceMetricsOverride', { width: 1200, height: 630, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: `${AT}/blog` });
  await new Promise((r) => setTimeout(r, 1500));
  for (const [name, plate] of jobs) {
    const words = name === 'og' ? '<div style="position:fixed;left:64px;top:196px;font:500 104px/.96 Allo;letter-spacing:-.052em">Go to bed.<br>It carries on.</div><div style="position:fixed;left:68px;top:48px;font:550 34px Allo;letter-spacing:-.04em">Beetle</div>' : '';
    await run(`(async () => { document.body.innerHTML = '<canvas style="position:fixed;inset:0;width:1200px;height:630px;max-width:none"></canvas>${words}'; const s = await import('/site/scenes.js'); await s.sheet(document.querySelector('canvas'), ${JSON.stringify(plate)}); await document.fonts.ready; await new Promise((r) => setTimeout(r, 250)); })()`);
    const shot = await send('Page.captureScreenshot', { format: 'jpeg', quality: 82 });
    const to = new URL(name === 'og' ? 'og.jpg' : `plates/${name}.jpg`, web);
    fs.writeFileSync(to, Buffer.from(shot.result.data, 'base64'));
    console.log(`${path.basename(to.pathname)}  ${Math.round(fs.statSync(to).size / 1024)} KB`);
  }
} finally { chrome.kill(); setTimeout(() => fs.rmSync(profile, { recursive: true, force: true }), 400); }
