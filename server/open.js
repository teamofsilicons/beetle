// Opening things inside Beetle: what a link is, the card a message shows for it, and the bytes the
// viewer draws. A link is told apart by web/open/links.js (the page uses the same file); this adds
// what only a service knows (a file's name and size, a document's title, who owns it), asked as the
// signed-in carbon and never for anyone else.
import crypto from 'node:crypto';
import { Readable } from 'node:stream';
import { config } from './config.js';
import * as briefcase from './briefcase.js';
import * as suite from './suite.js';
import { fetchWeb } from './fetchweb.js';
import { mimeOf, safeHeaders } from './media.js';
import * as apps from './access.js';
import * as previews from './previews.js';
import { HttpError, bad } from './util.js';
import { classify, sitesFrom, opensAs, SITE_NAMES, extOf } from '../web/open/links.js';
import { kindOf } from '../web/open/kinds.js';

const env = process.env;
// Where each service lives. `origin` is this Beetle's own address as the request came in.
export const sitesFor = (origin = '') => sitesFrom({
  briefcase: briefcase.sites.web, briefcaseApi: briefcase.sites.api,
  write: env.WRITE_URL, calc: env.CALC_URL, present: env.PRESENT_URL,
  ring: config.ringUrl, dm: config.dmUrl, beetle: config.publicUrl || origin,
});

export function understand(link, origin) {
  const c = classify(String(link || '').slice(0, 4000), sitesFor(origin));
  if (!c) throw bad('That is not a link Beetle can open.');
  return c;
}

const ICONS = { briefcase: 'briefcase', write: 'pencil-simple-line', calc: 'table', present: 'presentation-chart', ring: 'phone', dm: 'chat-circle', beetle: 'bug-beetle', file: 'file', page: 'link' };
const size = (n) => (!Number.isFinite(n) || n === null ? '' : n < 1024 ? `${n} B` : n < 1048576 ? `${Math.round(n / 1024)} KB` : n < 1073741824 ? `${(n / 1048576).toFixed(1)} MB` : `${(n / 1073741824).toFixed(1)} GB`);
const fileSrc = (web, more = '') => `/api/open/file?u=${encodeURIComponent(web)}${more}`;

// What a file's card can show before anyone opens it (docs/open-natively.md, "Round 6"): what
// kind of file it is, the address one request downloads it from and, for a Briefcase file, a small
// picture (`thumb`) or its first lines (`peek`), each asked for only when the card is looked at.
const THUMB_MAX = 3 * 1048576;             // a picture up to this big is shown as it is, drawn small
const THUMB_HEAD = 131072;                 // how much of a big photograph is read for the small one inside it
const PEEK_BYTES = 4096;
const THUMB_TYPES = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif' };
const PEEK_KINDS = new Set(['text', 'markdown', 'code', 'data', 'table', 'subtitles', 'calendar', 'contact']);
const thumbType = (e) => THUMB_TYPES[extOf(e.name)] || (Object.values(THUMB_TYPES).includes(String(e.mime || '').toLowerCase()) ? String(e.mime).toLowerCase() : '');
// The same file, changed, has another address for its picture: what a client kept is not shown again.
// It is this carbon's own, so an address one browser kept answers nobody else who signs in there.
export const stamp = (session, e) => crypto.createHash('sha1').update(`${session.account.id} ${e.id} ${e.size} ${e.updated}`).digest('base64url').slice(0, 10);

// What Briefcase said about a file a moment ago, per carbon: opening one asks for its card, then its
// bytes (often in several parts), and only the bytes should cost a trip. Briefcase still decides on
// every byte: this only names the file.
const stats = new Map();                   // `${carbon} ${address}` -> { at, entry }
const STAT_FOR = 45000;
async function statOf(session, c, fresh = false) {
  const k = `${session.account.id} ${apps.granted(session, 'briefcase')} ${c.web}`;
  const hit = stats.get(k);
  if (hit && !fresh && Date.now() - hit.at < STAT_FOR) return hit.entry;
  const entry = await briefcase.stat(session, c);
  if (stats.size > 2000) for (const key of [...stats.keys()].slice(0, 500)) stats.delete(key);
  stats.set(k, { at: Date.now(), entry });
  return entry;
}
function fileFacts(out, name, mime) {
  const k = kindOf(name, mime);
  out.file.kind = k.kind;
  out.file.word = k.word;
  out.size = out.file.size;
  out.download = `${out.file.src}&download=1`;
  return k;
}

// The card a link is drawn as, and what a click does:
//   { kind, what, how, web, site, icon, title, sub, owner?, file?: { name, mime, size, src }, entry?, needs? }
// `how` is links.js opensAs(): viewer | window | chat | call | web. `needs: 'briefcase_sign_in'` when
// more could be shown had Beetle the carbon's Briefcase. `quick`: from the link alone, asking nobody.
//
// `access` is there when the thing lives in an app this sign-in can't use (access.js): 'not_asked',
// 'denied' or 'unavailable'. Its link is then a plain link to the app's own website (`how: 'web'`).
export async function card(session, link, opts = {}) {
  const c = understand(link, opts.origin || '');
  const app = Object.hasOwn(apps.APPS, c.kind) ? c.kind : '';
  const out = await plainCard(session, c, opts);
  const state = !app ? 'allowed' : opts.quick ? apps.granted(session, app) : await apps.stateOf(session, app);
  if (state === 'allowed') return out;
  out.access = state;
  // DM and Ring links have ways of their own in the chat, which say what is missing.
  if (c.kind !== 'dm' && c.kind !== 'ring') out.how = 'web';
  if (state === 'denied') delete out.needs;
  return out;
}
async function plainCard(session, c, { quick = false } = {}) {
  const out = { kind: c.kind, what: c.what || '', how: opensAs(c), web: c.web, site: SITE_NAMES[c.kind] || '', icon: ICONS[c.kind] || 'link', title: c.name || '', sub: '' };
  if (c.kind === 'file') {
    out.sub = [c.ext.toUpperCase(), hostOf(c.web)].filter(Boolean).join(' · ');
    out.file = { name: c.name, mime: mimeOf(c.name, ''), size: null, src: fileSrc(c.web) };
    fileFacts(out, c.name, '');
    return out;
  }
  if (c.kind === 'page') { out.sub = hostOf(c.web); return out; }
  if (c.kind === 'ring') { out.sub = c.what === 'call' ? 'Ring call' : 'Ring'; out.id = c.id; return out; }
  if (c.kind === 'dm') { out.sub = c.what === 'invite' ? 'Silicon DM' : c.what === 'home' ? '' : 'Chat on Silicon DM'; out.id = c.id; return out; }
  if (c.kind === 'beetle') { out.hash = c.hash; return out; }
  if (c.kind === 'briefcase') {
    out.sub = 'Briefcase';
    const ext = extOf(c.name);
    if (ext) { out.file = { name: c.name, mime: mimeOf(c.name, ''), size: null, src: fileSrc(c.web) }; fileFacts(out, c.name, ''); }
    if (quick) return out;
    try {
      const e = await statOf(session, c, true);
      out.entry = e;
      out.title = c.top ? (e.owner ? `${e.owner}’s Briefcase` : 'Briefcase') : e.name;
      out.owner = e.owner || '';
      if (e.type === 'folder') { out.icon = 'folder'; out.sub = ['Folder', e.owner].filter(Boolean).join(' · '); for (const k of ['file', 'size', 'download']) delete out[k]; }
      else {
        const v = `&v=${stamp(session, e)}`;
        out.file = { name: e.name, mime: mimeOf(e.name, e.mime), size: e.size, src: fileSrc(c.web, v) };
        const k = fileFacts(out, e.name, e.mime);
        out.icon = k.kind === 'unknown' ? 'file' : k.icon;
        out.sub = [extOf(e.name).toUpperCase() || k.word, size(e.size)].filter(Boolean).join(' · ');
        if ((thumbType(e) && e.size !== null && (e.size <= THUMB_MAX || thumbType(e) === 'image/jpeg')) || previews.drawn(k.kind)) {
          // A picture that is small already is its own small one: under one address it is fetched once.
          out.thumb = thumbType(e) && e.size !== null && e.size <= SMALL_ENOUGH ? out.file.src : `/api/open/thumb?u=${encodeURIComponent(c.web)}${v}`;
        }
        else previews.probe(session, e, k.kind);
        if ((PEEK_KINDS.has(k.kind) || previews.officeKind(k)) && e.size) out.peek = `/api/open/peek?u=${encodeURIComponent(c.web)}${v}`;
      }
      if (e.web) out.web = e.web;
    } catch (err) {
      if (err.code === briefcase.NEEDS_SIGN_IN) { out.needs = briefcase.NEEDS_SIGN_IN; delete out.download; }
      else if (err.status === 404) { out.missing = true; out.sub = 'Briefcase · not shared with you'; delete out.download; }
      else if (!(err instanceof HttpError)) throw err;
    }
    return out;
  }
  // Write, Calc, Present.
  out.sub = out.site;
  out.id = c.id;
  if (c.what !== 'doc' && c.what !== 'live') return out;
  if (quick) return out;
  try {
    const about = await suite.about(session, c);
    if (about) {
      out.title = about.title || out.title;
      out.sub = [out.site, about.owner].filter(Boolean).join(' · ');
      out.owner = about.owner || '';
      if (about.thumb) out.thumb = about.thumb;
    }
  } catch (err) {
    if (err.code === suite.NEEDS_SIGN_IN) out.needs = suite.NEEDS_SIGN_IN;
    else if (err.status === 404) out.missing = true;
    else if (!(err instanceof HttpError)) throw err;
  }
  return out;
}
function hostOf(web) { try { return new URL(web).hostname.replace(/^www\./, ''); } catch { return ''; } }

// Cards are asked for again whenever a message is drawn: one answer is kept a minute per carbon.
const kept = new Map();                    // `${carbon} ${link}` -> { at, card }
export async function cardFor(session, link, opts = {}) {
  // What the sign-in may use is part of the question: signing in again changes the answer at once.
  const may = Object.keys(apps.APPS).map((app) => apps.granted(session, app)[0]).join('');
  const k = `${session.account.id} ${opts.quick ? 'q' : 'f'}${may} ${link}`;
  const hit = kept.get(k);
  if (hit && Date.now() - hit.at < (hit.card.access === 'unavailable' ? 5000 : 60000)) return hit.card;
  const made = await card(session, link, opts);
  if (kept.size > 2000) for (const key of [...kept.keys()].slice(0, 500)) kept.delete(key);
  kept.set(k, { at: Date.now(), card: made });
  return made;
}
// After something changed (a share, a link turned on): what was kept about it is forgotten.
export function forget(session) {
  const mine = `${session.account.id} `;
  for (const k of kept.keys()) if (k.startsWith(mine)) kept.delete(k);
  for (const k of stats.keys()) if (k.startsWith(mine)) stats.delete(k);
}

// ---------- the bytes ----------

const PASS = ['content-length', 'content-range', 'accept-ranges', 'etag'];
// How many files one carbon may have Beetle fetching from the web at once.
const busy = new Map();
const MAX_AT_ONCE = 4;

// Serves what `link` names: a Briefcase file (as the carbon, or by its public link), or a file on
// the web. Always with the headers a file from a stranger gets (media.js safeHeaders): never a page.
//
// `version` is the stamp the file's card gave (`v`). While it is still the file's, the browser may
// keep what it gets (a file never changes under one stamp); once it isn't, the rest of a file already
// half read is refused, so two versions are never put together.
export async function serve(session, link, req, res, { origin = '', download = false, local = false, version = '' } = {}) {
  const c = understand(link, origin);
  const range = /^bytes=\d*-\d*$/.test(req.headers.range || '') ? req.headers.range : '';
  if (c.kind === 'briefcase') {
    let entry = await statOf(session, c);
    if (version && version !== stamp(session, entry)) entry = await statOf(session, c, true);
    const same = !!version && version === stamp(session, entry);
    if (version && !same && /^bytes=[1-9]/.test(range)) throw new HttpError(409, 'changed', 'That file changed while it was being opened.', 'Open it again.');
    // The stamp is the file's own mark too: a browser keeps parts of a file only when it has one.
    const tag = same ? `"${version}"` : '';
    if (tag && !range && req.headers['if-none-match'] === tag) { res.writeHead(304, { ETag: tag, 'Cache-Control': 'private, max-age=604800, immutable', Vary: 'Cookie' }); return res.end(); }
    const from = await briefcase.bytes(session, entry, { range, download });
    const mime = mimeOf(entry.name, entry.mime || from.headers.get('content-type'));
    const headers = { ...safeHeaders({ n: entry.name, m: mime }, download), 'Cache-Control': same ? 'private, max-age=604800, immutable' : 'private, no-store', Vary: 'Cookie', 'X-Open-Name': encodeURIComponent(entry.name), 'X-Open-Type': mime };
    for (const h of PASS) if (from.headers.get(h)) headers[h] = from.headers.get(h);
    if (tag) headers.etag = tag;
    res.writeHead(from.status, headers);
    if (!from.body) return res.end();
    return Readable.fromWeb(from.body).on('error', () => res.destroy()).pipe(res);
  }
  if (c.kind === 'file') {
    const who = session.account.id;
    if ((busy.get(who) || 0) >= MAX_AT_ONCE) throw new HttpError(429, 'busy', 'Beetle is still fetching other files for you.', 'Try again in a moment.');
    busy.set(who, (busy.get(who) || 0) + 1);
    let released = false;
    const release = () => { if (released) return; released = true; const n = (busy.get(who) || 1) - 1; if (n > 0) busy.set(who, n); else busy.delete(who); };
    try {
      const from = await fetchWeb(c.web, { range, local });
      if (from.status >= 400) { from.body.resume(); throw new HttpError(from.status === 404 ? 404 : 502, 'file_unavailable', from.status === 404 ? 'That file isn’t there any more.' : `${hostOf(c.web)} would not hand that file over.`, 'Open it in your browser instead.'); }
      const mime = mimeOf(c.name, String(from.headers['content-type'] || ''));
      const headers = { ...safeHeaders({ n: c.name, m: mime }, download), 'Cache-Control': 'private, max-age=300', 'X-Open-Name': encodeURIComponent(c.name), 'X-Open-Type': mime };
      for (const h of PASS) if (from.headers[h]) headers[h] = String(from.headers[h]);
      res.writeHead(from.status, headers);
      from.body.on('error', () => res.destroy()).on('close', release).pipe(res);
      res.on('close', () => { from.body.destroy(); release(); });
      return undefined;
    } catch (e) { release(); throw e; }
  }
  throw bad('Beetle can’t fetch that.', 'Open it in your browser instead.');
}

// ---------- a card's small picture, and its first lines ----------

const { firstBytes } = previews;

// The small picture a camera puts inside a photograph (Exif, the second directory): the bytes of
// a JPEG of its own, or null. `buf` is the start of the file.
export function exifThumb(buf) {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  let at = 2;
  while (at + 4 <= buf.length && buf[at] === 0xff) {
    const marker = buf[at + 1];
    const len = buf.readUInt16BE(at + 2);
    if (marker === 0xda || len < 2) return null;                      // the picture itself began: no Exif
    if (marker === 0xe1 && buf.toString('latin1', at + 4, at + 10) === 'Exif\0\0') {
      const t = buf.subarray(at + 10, Math.min(buf.length, at + 2 + len));
      const le = t.toString('latin1', 0, 2) === 'II';
      if (!le && t.toString('latin1', 0, 2) !== 'MM') return null;
      const u16 = (o) => (o + 2 <= t.length ? (le ? t.readUInt16LE(o) : t.readUInt16BE(o)) : 0);
      const u32 = (o) => (o + 4 <= t.length ? (le ? t.readUInt32LE(o) : t.readUInt32BE(o)) : 0);
      const first = u32(4);
      const second = u32(first + 2 + u16(first) * 12);                 // where the next directory is
      if (!first || !second) return null;
      let start = 0;
      let size = 0;
      for (let i = 0, n = Math.min(u16(second), 64); i < n; i += 1) {
        const e = second + 2 + i * 12;
        if (u16(e) === 0x0201) start = u32(e + 8);
        if (u16(e) === 0x0202) size = u32(e + 8);
      }
      if (!start || size < 100 || start + size > t.length) return null;
      const small = t.subarray(start, start + size);
      return small[0] === 0xff && small[1] === 0xd8 ? Buffer.from(small) : null;
    }
    at += 2 + len;
  }
  return null;
}

const noPreview = () => new HttpError(404, 'no_preview', 'Nothing small to show for that.');
// A picture of a Briefcase file, small enough to draw in a card: a small picture itself, else what
// Briefcase drew of the file (previews.js), else the picture itself up to 3 MB, else the small one
// inside a photograph. Never anything but a picture, whatever the file says it is. Its address
// carries the file's stamp (`v`), so a page may keep it for good.
const SMALL_ENOUGH = 200 * 1024;
async function pictureOf(session, entry) {
  const type = thumbType(entry);
  const itself = async (most) => ({ type, bytes: await firstBytes(await briefcase.bytes(session, entry), most) });
  if (type && entry.size !== null && entry.size <= SMALL_ENOUGH) return itself(SMALL_ENOUGH);
  const kind = kindOf(entry.name, entry.mime).kind;
  if (previews.drawn(kind)) {
    const p = await previews.made(session, entry).catch(() => null);
    if (p) return p;
    if (!type) previews.learned(kind, false);
  }
  if (!type || entry.size === null) return null;
  if (entry.size <= THUMB_MAX) return itself(THUMB_MAX);
  if (type !== 'image/jpeg') return null;
  const small = exifThumb(await firstBytes(await briefcase.bytes(session, entry, { range: `bytes=0-${THUMB_HEAD - 1}` }), THUMB_HEAD));
  return small && { type, bytes: small };
}
export async function thumb(session, link, res, { origin = '', version = '' } = {}) {
  const c = understand(link, origin);
  if (c.kind !== 'briefcase') throw noPreview();
  // Kept for this carbon only, and only under the stamp their own card gave them.
  const key = version ? `t ${session.account.id} ${version} ${c.web}` : '';
  let p = key && previews.had(key);
  if (!p) {
    const entry = await statOf(session, c);
    p = entry.type === 'folder' ? null : await pictureOf(session, entry);
    if (!p) throw noPreview();
    if (key && version === stamp(session, entry)) previews.keep(key, p);
  }
  res.writeHead(200, { 'Content-Type': p.type, 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "sandbox; default-src 'none'; style-src 'unsafe-inline'", 'Cache-Control': version ? 'private, max-age=2592000, immutable' : 'private, max-age=86400', Vary: 'Cookie', 'Content-Length': String(p.bytes.length) });
  return res.end(p.bytes);
}

// One line of a table kept as text, as its cells.
function cellsOf(line, by) {
  const out = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (quoted) { if (ch === '"' && line[i + 1] === '"') { cell += '"'; i += 1; } else if (ch === '"') quoted = false; else cell += ch; }
    else if (ch === '"' && !cell) quoted = true;
    else if (ch === by) { out.push(cell); cell = ''; }
    else cell += ch;
  }
  out.push(cell);
  return out;
}
// How a Briefcase file made of text begins: { kind: 'text' | 'table', lines, rows?, cut }. Only
// its first few thousand bytes are ever read.
export async function peek(session, link, { origin = '' } = {}) {
  const c = understand(link, origin);
  if (c.kind !== 'briefcase') throw noPreview();
  const entry = await statOf(session, c);
  const k = kindOf(entry.name, entry.mime);
  const office = entry.type === 'folder' ? '' : previews.officeKind(k);
  if (office) {
    const words = await previews.officePeek(office, entry.size, previews.partsOf(session, entry));
    if (!words) throw noPreview();
    return words;
  }
  if (entry.type === 'folder' || !PEEK_KINDS.has(k.kind)) throw noPreview();
  const buf = await firstBytes(await briefcase.bytes(session, entry, { range: `bytes=0-${PEEK_BYTES - 1}` }), PEEK_BYTES);
  const more = entry.size === null ? buf.length >= PEEK_BYTES : entry.size > buf.length;
  let text = new TextDecoder('utf-8').decode(buf);
  if (text.includes('\u0000')) throw noPreview();                    // not text after all
  if (more) text = text.replace(/\uFFFD+$/, '');                      // a letter cut in half at the end
  const all = text.split(/\r\n|\r|\n/);
  if (more && all.length > 1) all.pop();                              // the last line is not whole
  const clean = (line) => line.replace(/[\u0001-\u0008\u000b-\u001f\u007f]/g, '');
  const out = { kind: k.kind === 'table' ? 'table' : 'text', lines: all.slice(0, 12).map((l) => clean(l).replace(/\t/g, '  ').slice(0, 160)), cut: more || all.length > 12 };
  if (out.kind === 'table') out.rows = all.filter((l) => l.trim()).slice(0, 8).map((l) => cellsOf(clean(l), k.ext === 'tsv' ? '\t' : ',').slice(0, 6).map((x) => x.trim().slice(0, 60)));
  return out;
}

// ---------- a web view in one of Beetle's phone apps ----------
// The app holds the carbon's sign-in and sends it with every request; a web view of the viewer
// (/open/) needs it as a cookie. The app asks for a ticket (with its sign-in), and the web view
// opens /auth/open?t=<ticket>: good once, for a minute, and only ever leading to the viewer.
const tickets = new Map();                 // ticket -> { sid, expires }
export function ticket(session) {
  for (const [k, t] of tickets) if (t.expires < Date.now()) tickets.delete(k);
  const t = crypto.randomBytes(24).toString('base64url');
  tickets.set(t, { sid: session.sid, expires: Date.now() + 60000 });
  return { ticket: t, path: `/auth/open?t=${t}`, expires_in: 60 };
}
export function redeem(t) {
  const hit = tickets.get(String(t || ''));
  tickets.delete(String(t || ''));
  if (!hit || hit.expires < Date.now()) throw new HttpError(410, 'expired', 'That link expired or was already used.', 'Open it again from the app.');
  return hit.sid;
}
