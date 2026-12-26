// Sending files over HTTP, and telling one build of them from another. The server uses it for photos and the apps
// to download, and the pages (pages/serve.js) for everything of theirs. No settings are read here.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.md': 'text/markdown; charset=utf-8', '.wasm': 'application/wasm', '.vec': 'application/octet-stream', '.apk': 'application/vnd.android.package-archive', '.dmg': 'application/x-apple-diskimage', '.zip': 'application/zip', '.exe': 'application/vnd.microsoft.portable-executable', '.msi': 'application/x-msi', '.msix': 'application/msix', '.msixbundle': 'application/msixbundle' };
export const typeOf = (file) => TYPES[path.extname(file)] || 'application/octet-stream';

// A file the browser already has is not sent again: every file is answered with a weak ETag
// (its size and when it changed) and Last-Modified, and a request that names the same answers
// 304 with no body. "no-cache" files are then checked on every load and cost a few bytes.
export const isFile = (file) => { try { const st = fs.statSync(file); return st.isFile() ? st : null; } catch { return null; } };
const validators = (st) => ({ ETag: `W/"${st.size.toString(16)}-${Math.floor(st.mtimeMs).toString(16)}"`, 'Last-Modified': st.mtime.toUTCString() });
const names = (req, etag) => req.headers['if-none-match']?.split(',').some((t) => { t = t.trim(); return t === '*' || t.replace(/^W\//, '') === etag.replace(/^W\//, ''); });
function unchanged(req, st, etag) {
  if (req.headers['if-none-match']) return names(req, etag);
  const since = Date.parse(req.headers['if-modified-since'] || '');
  return !Number.isNaN(since) && Math.floor(st.mtimeMs / 1000) * 1000 <= since;
}
export function sendFile(req, res, file, st, headers) {
  const v = validators(st);
  if (unchanged(req, st, v.ETag)) { res.writeHead(304, { ...headers, ...v }); return res.end(); }
  res.writeHead(200, { ...headers, ...v });
  if (req.method === 'HEAD') return res.end();
  return fs.createReadStream(file).on('error', () => res.destroy()).pipe(res);      // a file that can't be read ends this answer, not Beetle
}
// The same for text that was made just now.
export function sendText(req, res, text, headers, status = 200) {
  const ETag = `"${crypto.createHash('sha1').update(text).digest('base64url').slice(0, 20)}"`;
  if (status === 200 && names(req, ETag)) { res.writeHead(304, { ...headers, ETag }); return res.end(); }
  res.writeHead(status, { ...headers, ETag, 'Content-Length': Buffer.byteLength(text) });
  return res.end(req.method === 'HEAD' ? undefined : text);
}

// ---------- builds ----------
// A build is made of what the files say, not of when they were written, so putting the same Beetle in place
// again, or starting it again, asks nobody to refresh.

const CODE = /\.(js|mjs|css|html|json)$/;
export function filesIn(dir, skip = new Set(), out = []) {
  let list = [];
  try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const d of list.sort((a, b) => (a.name < b.name ? -1 : 1))) {
    if (skip.has(d.name) || d.name.startsWith('.')) continue;
    const file = path.join(dir, d.name);
    if (d.isDirectory()) filesIn(file, new Set(), out); else if (CODE.test(d.name)) out.push(file);
  }
  return out;
}
const sums = new Map();                    // file -> { stamp, sum }: read again only when it changed
function sumOf(file) {
  let st;
  try { st = fs.statSync(file); } catch { return ''; }
  const stamp = `${st.size}-${st.mtimeMs}`;
  let s = sums.get(file);
  if (s?.stamp !== stamp) sums.set(file, s = { stamp, sum: crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex') });
  return s.sum;
}
export const idOf = (root, files, seed = '') => {
  const h = crypto.createHash('sha256').update(seed);
  for (const f of files) h.update(`${path.relative(root, f)}\0${sumOf(f)}\n`);
  return h.digest('hex').slice(0, 12);
};
