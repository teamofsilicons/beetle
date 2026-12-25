// For the build machine only: the dev server asks who owns a folder as Linux and macOS answer it.
// On Windows every file says 0.
process.getuid ??= () => 0;
// Why it ended, should it end before the walk is over.
for (const s of ['SIGINT', 'SIGBREAK', 'SIGHUP']) process.on(s, () => console.error(`${new Date().toISOString()} ${s}`));
process.on('exit', (code) => console.error(`${new Date().toISOString()} ended with ${code} after ${Math.round(process.uptime())} s`));

// Which Beetle read the list, and, for a server from before it knew the app for Windows (server/versions.js), what that one
// says of a newer app in web/windows: update.ps1 puts one there and lets Beetle bring itself up to date.
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const knows = fs.existsSync('server/versions.js');
const newer = () => { try { return JSON.parse(fs.readFileSync('web/windows/version.json', 'utf8').replace(/^\uFEFF/, '')); } catch { return null; } };
async function setup(res, file) {
  res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': String(fs.statSync(file).size) });
  // Over a few seconds, as from the internet.
  for await (const piece of fs.createReadStream(file, { highWaterMark: 2 << 20 })) { if (!res.write(piece)) await new Promise((r) => res.once('drain', r)); await new Promise((r) => setTimeout(r, 50)); }
  res.end();
}

// GIFs, stickers and Briefcase are other silicon apps', which the made-up account of a dev server is not in. The walk through the
// message box (Look.cs) opens each: a few plain pictures stand in for them.
const picture = (hue, w, h) => {
  const line = Math.ceil(w * 3 / 4) * 4;
  const b = Buffer.alloc(54 + line * h);
  b.write('BM'); b.writeUInt32LE(b.length, 2); b.writeUInt32LE(54, 10); b.writeUInt32LE(40, 14); b.writeInt32LE(w, 18); b.writeInt32LE(h, 22); b.writeUInt16LE(1, 26); b.writeUInt16LE(24, 28);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < 3; c++) b[54 + y * line + x * 3 + c] = 150 + 100 * Math.sin(hue + c * 2.1 + (x + y) / (w + h) * 2);
  return b;
};
const names = ['Sunrise', 'Wave', 'Well done', 'Coffee', 'Rain', 'Party'];
const stand = (at) => {
  const p = /^\/look\/(\d)\.bmp$/.exec(at);
  if (p) return [200, 'image/bmp', picture(Number(p[1]), 160, 100 + 12 * p[1])];
  const said = {
    '/api/chat/features': { dm: false, gifs: true, stickers: true, transcripts: false, people: false, pins: false, shared: false, search: false, contacts: false, briefcase: true, maxBytes: 26214400 },
    '/api/gifs': { items: names.map((title, i) => ({ provider_id: `look-${i}`, url: `/look/${i}.bmp`, preview_url: `/look/${i}.bmp`, title, width: 160, height: 100 + 12 * i })) },
    '/api/stickers': { items: [{ id: 'look', name: 'Shapes', stickers: names.map((_, i) => ({ id: `s${i}`, url: `/look/${i}.bmp`, emoji: '' })) }] },
  }[at];
  return said && [200, 'application/json', JSON.stringify(said)];
};
const emit = http.Server.prototype.emit;
http.Server.prototype.emit = function (what, req, res) {
  if (what !== 'request') return emit.apply(this, arguments);
  const at = req.url.split('?')[0];
  const who = req.headers['user-agent'] || '';
  if (at === '/api/rail' && who.startsWith('BeetleWindows/')) res.once('finish', () => console.error(`${who} ${req.method} ${at} ${res.statusCode}`));
  const s = req.method === 'GET' && stand(at);
  if (s) { res.writeHead(s[0], { 'Content-Type': s[1] }); res.end(s[2]); return true; }
  const v = knows ? null : newer();
  if (v && at === '/api/get') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ windows: { ...v, url: `/windows/${v.url}` } }));
    return true;
  }
  if (v && at === `/windows/${v.url}`) { setup(res, path.join('web/windows', v.url)).catch(() => res.destroy()); return true; }
  return emit.apply(this, arguments);
};
