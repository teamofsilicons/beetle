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
const emit = http.Server.prototype.emit;
http.Server.prototype.emit = function (what, req, res) {
  if (what !== 'request') return emit.apply(this, arguments);
  const at = req.url.split('?')[0];
  const who = req.headers['user-agent'] || '';
  if (at === '/api/rail' && who.startsWith('BeetleWindows/')) res.once('finish', () => console.error(`${who} ${req.method} ${at} ${res.statusCode}`));
  const v = knows ? null : newer();
  if (v && at === '/api/get') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ windows: { ...v, url: `/windows/${v.url}` } }));
    return true;
  }
  if (v && at === `/windows/${v.url}`) { setup(res, path.join('web/windows', v.url)).catch(() => res.destroy()); return true; }
  return emit.apply(this, arguments);
};
