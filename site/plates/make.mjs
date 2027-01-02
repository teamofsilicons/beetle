// Makes the pictures of the field notes (web/site/plates/NAME.jpg), the one shared links show (web/site/og.jpg) and the
// small portraits of the site's people (web/site/people/NAME.webp, drawn by web/site/people.js). Most are drawn from the
// site's two signs: a person is printed in dots, a silicon is a creature of squares. The note about
// the beetle has the old print, a sheet of web/site/scenes.js.
//
//   npm run dev                                   in another terminal
//   node site/plates/make.mjs [NAME …]            all of them, or these ("people": the portraits). Needs Google Chrome
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const AT = process.env.BEETLE_URL || 'http://127.0.0.1:4747';
const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const web = new URL('../../web/site/', import.meta.url);

// A plate is 1200 by 630. who: a silicon by name; dot: a person; box: a flat block. Each from its top left corner.
const who = (name, x, y, w, more = '') => `<img data-silicon="${name}" style="left:${x}px;top:${y}px;width:${w}px;${more}">`;
const dot = (x, y, w, c = '#ff7426') => `<i style="left:${x}px;top:${y}px;width:${w}px;height:${w}px;border-radius:50%;background:${c}"></i>`;
const person = (name, x, y, w) => `<img src="/site/people/${name}.webp" style="left:${x}px;top:${y}px;width:${w}px;border-radius:50%">`;
const box = (x, y, w, h, c, more = '', in_ = '') => `<i style="left:${x}px;top:${y}px;width:${w}px;height:${h}px;background:${c};${more}">${in_}</i>`;
const row = (n, draw) => Array.from({ length: n }, (_, i) => draw(i)).join('');
const page = (x, y, w, c = '#fff') => box(x, y, w, w * 1.3, c, 'border-radius:10px') + row(5, (i) => box(x + w * .14, y + w * (.2 + i * .19), w * (i === 4 ? .4 : .72), w * .06, '#17171622'));
const card = (x, y, face, name, id) => box(x, y, 400, 250, '#fff', 'border-radius:22px') + face + box(x + 34, y + 158, 340, 70, 'none', 'font:550 34px/1.2 Allo;letter-spacing:-.035em;color:#171716', `${name}<br><span style="font:400 21px ui-monospace,Menlo,monospace;letter-spacing:0;color:#757571">${id}</span>`);
const PLATES = {
  'agents-that-work-with-you': ['#dff3d2', person('ana', 228, 150, 320) + who('kiln', 590, 120, 380)],
  'what-is-a-silicon': ['#fff0c4', who('detour', 310, 60, 540)],
  'what-is-an-always-on-ai-agent': ['#0b251a', row(24, (i) => box(108 + i * 41.5, 430, 30, 30, i === 15 ? '#ff7426' : '#ffc72e')) + who('kiln', 664, 216, 222)],
  'what-is-prompt-injection': ['#d9f0e2', row(21, (i) => who(i === 11 ? 'vermilion' : 'tuesday', 92 + (i % 7) * 148, 84 + Math.floor(i / 7) * 160, 128))],
  'what-does-an-ai-agent-remember': ['#ece4ff', page(690, 176, 210, '#d5c5ff') + page(790, 150, 250, '#e6dbff') + page(880, 118, 300) + who('footnote', 130, 110, 430)],
  'what-an-always-on-agent-costs': ['#ffe2d1', row(20, (i) => box(114 + i * 49, 430, 38, 64, i < 12 ? '#ff7426' : '#ffffff')) + who('errata', 590, 210, 230)],
  'should-an-ai-agent-have-its-own-account': ['#e1f5ef', card(170, 190, person('ana', 200, 218, 116), 'Ana', 'c:ana') + card(630, 190, who('kiln', 656, 206, 132), 'Kiln', 'si:kiln')],
  'how-to-hand-work-over-for-the-night': ['#0b251a', person('ana', 170, 210, 230) + page(506, 196, 180) + who('kiln', 770, 130, 340)],
  'grok-bot-dots-openclaw-or-beetle': ['#f1f1ef', who('errata', 96, 196, 240) + who('tuppence', 356, 196, 240) + who('vermilion', 616, 196, 240) + who('tuesday', 876, 196, 240)],
};
const OG = ['#fff', `<b style="left:0;width:1200px;top:190px;text-align:center;font:500 92px/1.04 Allo;letter-spacing:-.047em">Agents that scale<br>the best in you</b><b style="left:0;width:1200px;top:418px;text-align:center;font:550 34px Allo;letter-spacing:-.035em"><img src="/beetle-192.webp" style="position:static;display:inline-block;width:42px;vertical-align:-9px"> Beetle</b>`
  + who('kiln', 84, 64, 132) + person('ana', 66, 268, 118) + who('detour', 96, 456, 128) + who('footnote', 980, 60, 128) + person('leo', 1018, 266, 118) + who('tuesday', 972, 454, 132) + who('serif', 424, 40, 104) + person('ivy', 676, 42, 98) + person('jon', 420, 496, 98) + who('vermilion', 676, 500, 104)];
// sun: [across, down, radius, halo], beetle: [across, down, length, turn°, wings open], in heights of the sheet, across from its middle.
const PRINTS = { 'the-beetle-that-carries-the-sun': { dark: .97, stars: 9, sun: [.24, .36, .16, .5], beetle: [-.118, .567, .52, 60] } };

const wanted = process.argv.slice(2);
const portraits = !wanted.length || wanted.includes('people');
const jobs = [...Object.entries(PLATES), ...Object.entries(PRINTS), ['og', OG]].filter(([name]) => !wanted.length || wanted.includes(name));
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
  if (portraits) {
    const list = JSON.parse((await send('Runtime.evaluate', { expression: "import('/site/people.js').then((m) => JSON.stringify(m.PERSONS))", awaitPromise: true })).result.result.value);
    fs.mkdirSync(new URL('people/', web), { recursive: true });
    for (const name of list) {                                    // closer than on a call: a face has to read at 24 pixels
      await run(`(async () => { document.body.innerHTML = '<canvas width="440" height="440" style="position:fixed;left:-60px;top:-36px;max-width:none"></canvas>'; const { person } = await import('/site/people.js'); person(document.querySelector('canvas').getContext('2d'), ${JSON.stringify(name)}, 440); })()`);
      const shot = await send('Page.captureScreenshot', { format: 'webp', quality: 86, clip: { x: 0, y: 0, width: 320, height: 320, scale: 1 } });
      fs.writeFileSync(new URL(`people/${name}.webp`, web), Buffer.from(shot.result.data, 'base64'));
      console.log(`${name}.webp`);
    }
  }
  for (const [name, plate] of jobs) {
    const sheet = '<canvas style="position:fixed;inset:0;width:1200px;height:630px;max-width:none"></canvas>';
    const drawn = Array.isArray(plate) && `<style>html{background:${plate[0]}}body>:not(style){position:fixed;display:block;max-width:none;font-style:normal}</style>${plate[1]}`;
    await run(`(async () => { document.body.innerHTML = ${JSON.stringify(drawn || sheet)}; ${drawn
      ? "const { siliconLook } = await import('/avatar.js'); const { seedOf } = await import('/site/first.js'); for (const i of document.querySelectorAll('[data-silicon]')) i.src = siliconLook(seedOf(i.dataset.silicon)).src;"
      : `const s = await import('/site/scenes.js'); await s.sheet(document.querySelector('canvas'), ${JSON.stringify(plate)});`} await document.fonts.ready; await new Promise((r) => setTimeout(r, 250)); })()`);
    const shot = await send('Page.captureScreenshot', { format: 'jpeg', quality: 88 });
    const to = new URL(name === 'og' ? 'og.jpg' : `plates/${name}.jpg`, web);
    fs.writeFileSync(to, Buffer.from(shot.result.data, 'base64'));
    console.log(`${path.basename(to.pathname)}  ${Math.round(fs.statSync(to).size / 1024)} KB`);
  }
} finally { chrome.kill(); setTimeout(() => { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 }); process.exit(); }, 400); }
