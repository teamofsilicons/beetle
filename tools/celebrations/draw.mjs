// Draws the pictures of the celebrations: web/celebrate/<look>-<piece>.svg for the web and the same as .png, three times the
// size, for the apps; and server/celebrations-looks.json, which the server reads. By hand, after a change in art/:
//   node tools/celebrations/draw.mjs [look …]      needs rsvg-convert and magick
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { Worker, isMainThread, parentPort } from 'node:worker_threads';
import { LOOKS } from './looks.mjs';
import { small } from './png.mjs';

const dir = fileURLToPath(new URL('../../web/celebrate/', import.meta.url));
const table = fileURLToPath(new URL('../../server/celebrations-looks.json', import.meta.url));

function png(file, svg) {
  const [w, h] = /width="(\d+)" height="(\d+)"/.exec(svg).slice(1).map((x) => Number(x) * 3);
  const big = execFileSync('rsvg-convert', ['-z', '3', `${file}.svg`], { maxBuffer: 1e8 });
  fs.writeFileSync(`${file}.png`, small(execFileSync('magick', ['png:-', '-depth', '8', 'rgba:-'], { input: big, maxBuffer: 1e8 }), w, h));
}
if (!isMainThread) parentPort.on('message', ({ file, svg }) => { png(file, svg); parentPort.postMessage('next'); });
else {
  const wanted = process.argv.slice(2);
  const looks = await LOOKS(wanted);
  const was = (() => { try { return JSON.parse(fs.readFileSync(table, 'utf8')); } catch { return {}; } })();
  fs.mkdirSync(dir, { recursive: true });
  const all = {}; const jobs = [];
  for (const { id, pieces, wash, opening, alt, pressedAlt } of looks) {
    const has = {};
    for (const [piece, svg] of Object.entries(pieces)) {
      const v = crypto.createHash('sha1').update(svg).digest('hex').slice(0, 8);
      const file = `${dir}${id}-${piece}`;
      has[piece] = v;
      if (was[id]?.pieces?.[piece] === v && fs.existsSync(`${file}.png`)) continue;
      fs.writeFileSync(`${file}.svg`, svg);
      jobs.push({ file, svg });
    }
    all[id] = { pieces: has, wash, opening, alt, ...(pressedAlt ? { pressedAlt } : {}) };
  }
  const count = jobs.length;
  await Promise.all(Array.from({ length: Math.min(jobs.length, Math.max(1, Math.floor(os.availableParallelism() / 2))) }, () => new Promise((done, no) => {
    const w = new Worker(fileURLToPath(import.meta.url));
    const next = () => { const job = jobs.shift(); if (job) w.postMessage(job); else w.terminate().then(done); };
    w.on('message', next).on('error', no);
    next();
  })));
  const next = wanted.length ? { ...was, ...all } : all;
  if (!wanted.length) for (const f of fs.readdirSync(dir)) if (!Object.entries(all).some(([id, l]) => Object.keys(l.pieces).some((p) => f.startsWith(`${id}-${p}.`)))) fs.rmSync(dir + f);
  fs.writeFileSync(table, `{\n${Object.keys(next).sort().map((id) => `  ${JSON.stringify(id)}: ${JSON.stringify(next[id])}`).join(',\n')}\n}\n`);
  console.log(`${looks.length} looks, ${count} pictures drawn, ${Math.round(fs.readdirSync(dir).reduce((n, f) => n + fs.statSync(dir + f).size, 0) / 1024)} KB in all`);
}
