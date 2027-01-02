// Draws the pictures of the celebrations: web/celebrate/<look>-<piece>.svg for the web and the same as .png, three times the
// size, for the apps; and server/celebrations-looks.json, which the server reads. By hand, after a change in art/:
//   node tools/celebrations/draw.mjs [look …]      needs rsvg-convert and magick
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { LOOKS } from './looks.mjs';
import { small } from './png.mjs';

const dir = fileURLToPath(new URL('../../web/celebrate/', import.meta.url));
const table = fileURLToPath(new URL('../../server/celebrations-looks.json', import.meta.url));
const wanted = process.argv.slice(2);
const looks = await LOOKS(wanted);
fs.mkdirSync(dir, { recursive: true });
const all = {};
const was = (() => { try { return JSON.parse(fs.readFileSync(table, 'utf8')); } catch { return {}; } })();
for (const { id, pieces, wash, opening, alt, pressedAlt } of looks) {
  const has = {};
  for (const [piece, svg] of Object.entries(pieces)) {
    const v = crypto.createHash('sha1').update(svg).digest('hex').slice(0, 8);
    const file = `${dir}${id}-${piece}`;
    has[piece] = v;
    if (was[id]?.pieces?.[piece] === v && fs.existsSync(`${file}.png`)) continue;
    fs.writeFileSync(`${file}.svg`, svg);
    const [w, h] = /width="(\d+)" height="(\d+)"/.exec(svg).slice(1).map((x) => Number(x) * 3);
    const big = execFileSync('rsvg-convert', ['-z', '3', `${file}.svg`], { maxBuffer: 1e8 });
    fs.writeFileSync(`${file}.png`, small(execFileSync('magick', ['png:-', '-depth', '8', 'rgba:-'], { input: big, maxBuffer: 1e8 }), w, h));
  }
  all[id] = { pieces: has, wash, opening, alt, ...(pressedAlt ? { pressedAlt } : {}) };
}
const next = wanted.length ? { ...was, ...all } : all;
if (!wanted.length) for (const f of fs.readdirSync(dir)) if (!Object.entries(all).some(([id, l]) => Object.keys(l.pieces).some((p) => f.startsWith(`${id}-${p}.`)))) fs.rmSync(dir + f);
fs.writeFileSync(table, `{\n${Object.keys(next).sort().map((id) => `  ${JSON.stringify(id)}: ${JSON.stringify(next[id])}`).join(',\n')}\n}\n`);
console.log(`${looks.length} looks, ${Math.round(fs.readdirSync(dir).reduce((n, f) => n + fs.statSync(dir + f).size, 0) / 1024)} KB`);
