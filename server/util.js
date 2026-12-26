import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { config, pathEnv } from './config.js';
import { current } from '../web/endpoints.js';

export class HttpError extends Error {
  // `details`: what another app said beyond its message, passed on as it is (Ring: the state of a call invitation).
  constructor(status, code, message, hint, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.hint = hint;
    this.details = details;
  }
}
export const bad = (message, hint, code = 'invalid_input') => new HttpError(400, code, message, hint);
export const notFound = (message = 'Not found.') => new HttpError(404, 'not_found', message);

// A part of a request's path, decoded. A broken %-escape is the asker's mistake: a 400, not a 500.
export function decoded(text) {
  try { return decodeURIComponent(String(text)); } catch { throw bad('That address is not valid.'); }
}

export const id = (n = 16) => crypto.randomBytes(n).toString('hex');
export const now = () => new Date().toISOString();

export function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

// Written to a temp file first, so a crash mid-write never leaves half a file.
export function writeJson(file, data, mode = 0o600) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 1), { mode });
  fs.renameSync(tmp, file);
}

export function writeText(file, text, mode = 0o644) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, text, { mode });
  fs.renameSync(tmp, file);
}

export function readText(file, fallback = '') {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return fallback;
  }
}

export function appendJsonl(file, obj) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, JSON.stringify(obj) + '\n', { mode: 0o600 });
}

export function readJsonl(file, limit = 500) {
  const text = readText(file);
  if (!text) return [];
  const lines = text.trimEnd().split('\n');
  const out = [];
  for (const line of lines.slice(-limit)) {
    try {
      out.push(JSON.parse(line));
    } catch { /* a torn last line */ }
  }
  return out;
}

// Beetle's environment without its own settings (BEETLE_*, the Interface secret among them): what
// every command it runs gets. None of them needs those. Anything else is passed on, as it always was:
// on a laptop, plugins may read their keys from it. (A walled Home gets none of Beetle's environment:
// the helper gives its processes their own.)
export const plainEnv = () => Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^BEETLE_/i.test(k)));

// Each line of a stream, like readline, from a process Beetle does not trust to be brief (a Home's
// agent, a silicon's runner). A line longer than `maxLine` characters is cut there (`cut`) or ends the
// reading; so does more than `maxRate` characters in ten seconds. Ending it closes the stream and
// calls onTooMuch(why): its owner stops the process. So no Home can fill Beetle's memory, or keep it
// busy reading.
export function eachLine(stream, onLine, { maxLine = 1 << 20, maxRate = 64 << 20, cut = false, onTooMuch = () => {} } = {}) {
  let buf = '';
  let skipping = false;           // the rest of a line already cut
  let over = false;
  let since = Date.now();
  let seen = 0;
  const tooMuch = (why) => {
    if (over) return;
    over = true;
    buf = '';
    stream.removeListener('data', onData);
    stream.destroy();
    onTooMuch(why);
  };
  const emit = (line) => onLine(line.endsWith('\r') ? line.slice(0, -1) : line);
  function onData(chunk) {
    const t = Date.now();
    if (t - since > 10000) { since = t; seen = 0; }
    seen += chunk.length;
    if (seen > maxRate) return tooMuch('it wrote too much, too fast');
    let at = 0;
    for (let nl = chunk.indexOf('\n'); nl !== -1 && !over; nl = chunk.indexOf('\n', at)) {
      const part = chunk.slice(at, nl);
      at = nl + 1;
      if (skipping) { skipping = false; continue; }
      const line = buf + part;
      buf = '';
      if (line.length <= maxLine) emit(line);
      else if (cut) emit(`${line.slice(0, maxLine)}…`);
      else return tooMuch('it wrote a line too long to read');
    }
    if (over || skipping) return;
    buf += chunk.slice(at);
    if (buf.length > maxLine) {
      if (!cut) return tooMuch('it wrote a line too long to read');
      emit(`${buf.slice(0, maxLine)}…`);
      buf = '';
      skipping = true;
    }
  }
  stream.setEncoding('utf8');
  stream.on('data', onData);
  stream.on('end', () => { if (!over && !skipping && buf) emit(buf); buf = ''; });
  stream.on('error', () => {});
}

// Runs a command and resolves with what it printed. Never rejects: callers read `ok`.
export function run(cmd, args = [], { cwd, env, input, timeout = 60000 } = {}) {
  return new Promise((resolve) => {
    let child;
    try {
      child = spawn(cmd, args, { cwd, env: { ...plainEnv(), PATH: pathEnv(), ...env }, stdio: ['pipe', 'pipe', 'pipe'] });
    } catch (e) {
      return resolve({ ok: false, code: -1, stdout: '', stderr: String(e.message || e), missing: true });
    }
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => child.kill('SIGKILL'), timeout);
    child.stdout.on('data', (d) => { stdout += d; if (stdout.length > 4e6) child.kill('SIGKILL'); });
    child.stderr.on('data', (d) => { stderr += d; });
    child.on('error', (e) => {
      clearTimeout(timer);
      resolve({ ok: false, code: -1, stdout, stderr: String(e.message || e), missing: e.code === 'ENOENT' });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ ok: code === 0, code, stdout: stdout.trim(), stderr: stderr.trim() });
    });
    if (input != null) child.stdin.write(input);
    child.stdin.end();
  });
}

export function tryJson(text, fallback = null) {
  try {
    return JSON.parse(text);
  } catch {
    return fallback;
  }
}

// A request to another service, answered as { ok, status, data }. Never throws on HTTP errors.
export async function api(url, { method = 'GET', headers = {}, json, form, body, timeout = 20000 } = {}) {
  const init = { method, headers: { Accept: 'application/json', 'User-Agent': 'beetle-interface/0.1', ...headers }, signal: AbortSignal.timeout(timeout) };
  if (json !== undefined) {
    init.body = JSON.stringify(json);
    init.headers['Content-Type'] = 'application/json';
  } else if (form) {
    init.body = new URLSearchParams(form).toString();
    init.headers['Content-Type'] = 'application/x-www-form-urlencoded';
  } else if (body !== undefined) {
    init.body = body;
    if (body instanceof ReadableStream) Object.assign(init, { duplex: 'half', redirect: 'error' });
  }
  let res;
  try {
    res = await fetch(url, init);
  } catch (e) {
    return { ok: false, status: 0, data: null, error: { code: 'unreachable', message: `Could not reach ${new URL(url).host}: ${e.cause?.code || e.name}` } };
  }
  const text = await res.text();
  const data = tryJson(text, text);
  if (res.ok) return { ok: true, status: res.status, data };
  const err = data && typeof data === 'object' ? data.error : null;
  const error = typeof err === 'string'
    ? { code: err, message: data.error_description || err }
    : err || { code: `http_${res.status}`, message: typeof data === 'string' && data ? data.slice(0, 300) : `HTTP ${res.status}` };
  return { ok: false, status: res.status, data, error };
}

// Anything a person typed that becomes a file or folder name.
export function slug(text, max = 40) {
  return String(text || '').toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, max);
}

export function inside(base, target) {
  const rel = path.relative(base, target);
  return !!rel && !rel.startsWith('..') && !path.isAbsolute(rel);
}

export function rmrf(target) {
  fs.rmSync(target, { recursive: true, force: true });
}

export function safeEqual(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

// The whole body of an upload, as a Buffer. For routes registered with { rawBody: true }.
export function readRaw(req, max = 25e6) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > max) { reject(new HttpError(413, 'too_large', `That file is too large (${Math.round(max / 1e6)} MB at most).`)); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    // One the sender stopped or lost part-way (an upload taken out of the composer): nobody is left to answer.
    req.on('error', () => reject(new HttpError(400, 'cut_off', 'That upload was stopped before it finished.')));
  });
}

// What a silicon wrote, as it reads without the Markdown it is drawn with: for the line under a chat
// in the list, a quote over a reply, and (`copy`) what Copy puts on the clipboard. It takes out only
// what the chat itself does not show: the marks of a heading, a quote, emphasis, a code fence, a
// table's rule. Everything else stays as it was written: a list's numbers are never counted again
// ("8)" stays "8)"), code and addresses are left alone, and a mark that is no mark ("2 * 3 * 4",
// snake_case, "a | b") is kept. A bullet's mark becomes "•", as the chat draws it; a link is its
// words (`copy`: and its address after them). web/tab/tab.js has the same function, for the frame:
// test/text.test.js checks that the two answer alike.
export function unmark(text, { copy = false } = {}) {
  const keep = [];
  const put = (s) => `\u0000${keep.push(s) - 1}\u0000`;
  const ROW = /^\s*\|.*\|\s*$/;
  const cells = (l) => l.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map((c) => c.trim()).join(copy ? '\t' : ' ');
  const lines = String(text || '').replace(/\u0000/g, '').replace(/\r/g, '')
    .replace(/^[ \t]*```[^`\n]*(?:\n([\s\S]*?))?(?:\n[ \t]*```[ \t]*$|(?![\s\S]))/gm, (_, code) => put(code || ''))
    .replace(/`([^`\n]+)`/g, (_, code) => put(code))
    .replace(/\\([*_`~#|>[\]])/g, (_, mark) => put(mark))
    .replace(/\[([^[\]\n]+)\]\((https?:\/\/(?:[^\s()<]|\([^\s()<]*\))+)(?:\s+"[^"\n]*")?\)/gi, (_, words, url) => (/:\/\/|^\s*www\./i.test(words) ? put(url) : `${words}${copy ? put(` (${url})`) : ''}`))
    .replace(/<(https?:\/\/[^\s<>]+)>/gi, (_, url) => put(url))
    .replace(/(^|[\s(["'*_~>])((?:https?:\/\/|www\.)[^\s<]+)/gi, (_, pre, url) => pre + put(url))
    .split('\n');
  const out = [];
  for (let i = 0; i < lines.length; i += 1) {
    const l = lines[i];
    if (/^#{1,4}\s+/.test(l)) out.push(l.replace(/^#{1,4}\s+/, ''));
    else if (/^\s*([-*_])\s*\1\s*\1[\s\-*_]*$/.test(l)) continue;
    else if (/^\s*>\s?/.test(l)) out.push(l.replace(/^\s*>\s?/, ''));
    else if (ROW.test(l) && /^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1] || '')) {
      out.push(cells(l));
      i += 1;
      while (ROW.test(lines[i + 1] || '')) { i += 1; out.push(cells(lines[i])); }
    } else out.push(l.replace(/^(\s*)[-*+]\s+/, '$1• '));
  }
  return out.join('\n')
    .replace(/\*\*(?!\s)([^*\n]+?)(?<!\s)\*\*/g, '$1')
    .replace(/(^|[^\w*])\*(?!\s)([^*\n]+?)(?<!\s)\*(?!\w)/g, '$1$2')
    .replace(/(^|[^\w_])_(?!\s)([^_\n]+?)(?<!\s)_(?!\w)/g, '$1$2')
    .replace(/~~(?!\s)([^~\n]+?)(?<!\s)~~/g, '$1')
    .replace(/\u0000(\d+)\u0000/g, (_, i) => keep[i]);
}

// A link a browser may be sent to load: https, or in dev mode a server on this machine (a stand-in DM).
export const webLink = (u) => /^https:\/\//.test(String(u || '')) || (config.dev && /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//.test(String(u || '')));

// A silicon's photo as its account has it, or null when that is only Iris's default picture.
// Silicon Accounts never shows that address: it draws a silicon without a photo as the creature of
// its uuid, and so do Beetle's pages and app. So a silicon looks the same here as there.
const IRIS_DEFAULT = `${config.addresses.iris.page}/pfp/silicon`;
const isDefault = (url) => url === IRIS_DEFAULT || url.startsWith(`${IRIS_DEFAULT}?`);
export const realPhoto = (url) => (typeof url === 'string' && url && !isDefault(url) ? linkNow(url) : null);

// Where something saved under an address from before the backends had their own is now: another service's
// (web/endpoints.js), or a photo kept here, saved while this Beetle's pages and server had one address.
export const linkNow = (url) => {
  const text = String(url || '');
  return text.startsWith(`${config.pageUrl}/pfp/`) ? config.backendUrl + text.slice(config.pageUrl.length) : current(text);
};
