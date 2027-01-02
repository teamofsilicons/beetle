// Pictures, files, GIFs and voice notes in a chat.
//
// Attachments go into the sender's Briefcase. A send grants read access and carries the link.
// A local chat without app tokens keeps its files on this host.
//
// What the browser gets is an attachment:
//   { kind: 'image'|'gif'|'audio'|'video'|'file'|'link', url, name?, mime?, size?, width?, height?, duration?, transcript?, voice?, ref?, link? }
// `url` is either a public https address (a GIF) or `/api/media?u=…`, which this file serves to
// the signed-in carbon. `ref` names an upload when it is sent with a message: it is signed, so a
// browser can only send what this host handed it. A 'link' is a page or a file on another site,
// which this host doesn't fetch: it is opened where it is, never downloaded through Beetle.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { config } from './config.js';
import { hasApp } from './auth.js';
import * as briefcase from './briefcase.js';
import * as latecomers from './latecomers.js';
import * as dm from './dm.js';
import { HttpError, bad, id, inside, linkNow, readText, slug, webLink, writeText } from './util.js';

const uploadsDir = path.join(config.dataDir, 'uploads');
// A legacy local channel in an isolated Home still copies the whole file through the Home agent.
const localOnly = (session) => session.mode !== 'interface' && !hasApp(session, 'dm') && !hasApp(session, 'briefcase');
export const maxBytes = (session) => config.isolate && localOnly(session) ? 25e6 : briefcase.MAX_BYTES;

// ---------- signed references ----------

let secret = null;
function key() {
  if (secret) return secret;
  const file = path.join(config.dataDir, 'media.key');
  secret = readText(file, '').trim();
  if (!/^[a-f0-9]{64}$/.test(secret)) {
    secret = crypto.randomBytes(32).toString('hex');
    writeText(file, `${secret}\n`, 0o600);
  }
  return secret;
}
const sign = (text) => crypto.createHmac('sha256', key()).update(text).digest('base64url');

export function seal(payload) {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${body}.${sign(body)}`;
}

export function unseal(ref) {
  const [body, mac] = String(ref || '').split('.');
  const want = body ? sign(body) : '';
  if (!body || !mac || Buffer.byteLength(mac) !== want.length || !crypto.timingSafeEqual(Buffer.from(mac), Buffer.from(want))) throw bad('That file is not one Beetle knows.');
  try { return JSON.parse(Buffer.from(body, 'base64url').toString('utf8')); } catch { throw bad('That file is not one Beetle knows.'); }
}

// ---------- what a file is ----------

const EXT = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', heic: 'image/heic', svg: 'image/svg+xml', mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', wav: 'audio/wav', ogg: 'audio/ogg', oga: 'audio/ogg', weba: 'audio/webm', flac: 'audio/flac', mp4: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', pdf: 'application/pdf', txt: 'text/plain', md: 'text/markdown', csv: 'text/csv', json: 'application/json', zip: 'application/zip' };
const extOf = (name) => (/\.([a-z0-9]{1,5})(?:$|[?#])/i.exec(String(name || '')) || [])[1]?.toLowerCase() || '';
export const mimeOf = (name, given) => {
  const m = String(given || '').split(';')[0].trim().toLowerCase();
  return /^[a-z]+\/[\w.+-]+$/.test(m) && m !== 'application/octet-stream' ? m : EXT[extOf(name)] || 'application/octet-stream';
};
export function kindOf(mime, name = '') {
  const m = mimeOf(name, mime);
  if (m === 'image/gif') return 'gif';
  if (m === 'image/svg+xml') return 'file';                 // never drawn inline: it can carry script
  if (m.startsWith('image/')) return 'image';
  if (m.startsWith('audio/')) return 'audio';
  if (m.startsWith('video/')) return 'video';
  return 'file';
}
const cleanName = (name, mime) => {
  let base = path.basename(String(name || '').replace(/[\u0000-\u001f\u007f]/g, '')).replace(/[/\\:*?"<>|]/g, '-').trim().slice(-120);
  while (Buffer.byteLength(base) > 230) base = base.slice(1);
  base = base.toWellFormed();
  if (base && base !== '.' && base !== '..') return base;
  const ext = Object.entries(EXT).find(([, m]) => m === mime)?.[0] || 'bin';
  return `file.${ext}`;
};
const nameFromUrl = (url) => { try { return decodeURIComponent(new URL(url).pathname.split('/').pop() || '').replace(/^\d{8}-\d{6}-[a-z0-9]+-/, ''); } catch { return ''; } };

// Briefcase answers its public files with a header that stops other sites drawing them, so this
// host reads those itself. Any other https link is shown as it is.
const readHere = (url) => url.startsWith(`${briefcase.sites.api}/api/v1/public/`) || dm.serves(url);

// A file's address on Briefcase's website (https://briefcase.teamofsilicons.com/si:scout/plans/a.png)
// names the same file as Briefcase's public API form (…/api/v1/public/si:scout/plans/a.png), and
// only that form is read here. So: that one website, a drive's owner (a c: or si: id, or a
// uuid) and at least one name below it; no credentials or port, and no empty or dot name or slash
// hidden in one. What follows ? or # is the website's own, so the API form leaves it behind.
// Answers { api, web } (`web` is the link as it was, for opening it), or null for any other link.
const OWNER = /^(?:(?:c|si):[a-z0-9][\w.-]{0,77}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;
export function briefcaseFile(link) {
  let u;
  try { u = new URL(String(link || '')); } catch { return null; }
  if (u.origin !== briefcase.sites.web || u.username || u.password) return null;
  let names;
  try { names = u.pathname.split('/').slice(1).map(decodeURIComponent); } catch { return null; }
  const [owner, ...rest] = names;
  if (!OWNER.test(owner || '') || !rest.length || rest.some((n) => !n || n === '.' || n === '..' || /[/\\\u0000-\u001f\u007f]/.test(n))) return null;
  return { api: `${briefcase.sites.api}/api/v1/public/${owner}/${rest.map(encodeURIComponent).join('/')}?view=inline`, web: u.href };
}

const view = (ref) => `/api/media?u=${encodeURIComponent(ref)}`;
// A read URL needs neither the voice transcript nor the reference that authorizes a send.
// `g` and `e` are the group and the message it came with: who joined since is let in by those (latecomers.js).
const briefcaseView = (i, n, m, c, { g, e } = {}) => view(seal({ k: 'briefcase', i, n, m, c, g, e }));

// A picture's link as the browser gets it: a group's picture set from Silicon DM's own app is a
// public file in someone's Briefcase, so it goes through /api/media like a message's file. Any other
// link stays as it is; none when it is no link.
export function picture(url) {
  url = linkNow(url);
  if (!webLink(url)) return null;
  let name = 'picture';
  try { name = decodeURIComponent(new URL(url).pathname.split('/').pop() || name).slice(0, 120); } catch { /* an odd address keeps the plain name */ }
  if (readHere(url)) return view(seal({ k: 'dm', u: url, n: name, m: '' }));
  const file = briefcaseFile(url);
  return file ? view(seal({ k: 'dm', u: file.api, n: name, m: '' })) : url;
}

// What a link in a message is, from the link alone (all a quote carries): what it holds, or 'link'
// when it is a page or a file somewhere this host doesn't fetch it from.
export function kindOfUrl(url) {
  const link = linkNow(url);
  const kind = kindOf('', link);
  return kind === 'file' && webLink(link) && !readHere(link) && !briefcaseFile(link) ? 'link' : kind;
}

// ---------- taking an upload ----------

// How wide and tall a picture is, in pixels, read from the start of the file: PNG, GIF, WebP and
// JPEG (turned the way its EXIF says, as it is shown). null for anything else. Silicon DM takes a
// sender's word for these, and every chat keeps the picture's room with them before it has loaded.
const sized = (w, h) => (w > 0 && h > 0 && w < 1e5 && h < 1e5 ? { w, h } : null);
// EXIF orientations 5 to 8 lay a photo on its side: a phone held upright.
function onItsSide(t) {
  if (t.length < 14) return false;
  const le = t.toString('latin1', 0, 2) === 'II';
  const u16 = (o) => (le ? t.readUInt16LE(o) : t.readUInt16BE(o));
  const ifd = le ? t.readUInt32LE(4) : t.readUInt32BE(4);
  const n = u16(ifd);
  for (let k = 0; k < n; k += 1) {
    const e = ifd + 2 + k * 12;
    if (u16(e) === 0x0112) { const v = u16(e + 8); return v >= 5 && v <= 8; }
  }
  return false;
}
function jpegSize(b) {
  let turn = false;
  for (let i = 2; i + 9 < b.length;) {
    if (b[i] !== 0xff) { i += 1; continue; }
    const m = b[i + 1];
    if (m === 0xff) { i += 1; continue; }                                  // padding
    if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { i += 2; continue; }
    if (m === 0xd9 || m === 0xda) break;                                   // the picture itself began: no size before it
    const len = b.readUInt16BE(i + 2);
    if (len < 2) break;
    if (m === 0xe1 && b.toString('latin1', i + 4, i + 10) === 'Exif\0\0') { try { turn = onItsSide(b.subarray(i + 10, i + 2 + len)); } catch { /* odd EXIF: as stored */ } }
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
      const h = b.readUInt16BE(i + 5);
      const w = b.readUInt16BE(i + 7);
      return turn ? sized(h, w) : sized(w, h);
    }
    i += 2 + len;
  }
  return null;
}
export function pictureSize(b) {
  try {
    if (!Buffer.isBuffer(b) || b.length < 12) return null;
    if (b.length >= 24 && b.readUInt32BE(0) === 0x89504e47 && b.toString('latin1', 12, 16) === 'IHDR') return sized(b.readUInt32BE(16), b.readUInt32BE(20));
    if (/^GIF8[79]a$/.test(b.toString('latin1', 0, 6))) return sized(b.readUInt16LE(6), b.readUInt16LE(8));
    if (b.length >= 30 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') {
      const kind = b.toString('latin1', 12, 16);
      if (kind === 'VP8X') return sized(1 + b.readUIntLE(24, 3), 1 + b.readUIntLE(27, 3));
      if (kind === 'VP8 ') return sized(b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff);
      if (kind === 'VP8L') { const n = b.readUInt32LE(21); return sized(1 + (n & 0x3fff), 1 + ((n >>> 14) & 0x3fff)); }
      return null;
    }
    if (b[0] === 0xff && b[1] === 0xd8) return jpegSize(b);
  } catch { /* cut short, or not what it says it is */ }
  return null;
}

// `width`, `height` and `duration` (ms) are what the sender's own device measured: used for a
// video, which Beetle does not open. A picture is measured here, whoever sent it.
export async function take(session, scope, source, { name, mime, voice = false, duration = 0, width = 0, height = 0 } = {}) {
  const limit = maxBytes(session);
  const length = Buffer.isBuffer(source) ? source.length : Number(source.headers?.['content-length']);
  const tooLarge = () => new HttpError(413, 'too_large', 'That file is too large.');
  if (length === 0) throw bad('That file is empty.');
  if (length > limit) throw tooLarge();
  mime = mimeOf(name, mime);
  name = cleanName(name, mime);
  const kind = kindOf(mime, name);
  // Retain only image headers or a composer recording small enough for transcription.
  const transcribe = voice && hasApp(session, 'dm');
  const keep = voice ? (transcribe && !(length > 16 << 20) ? 16 << 20 : 0) : kind === 'image' ? 256 << 10 : 0;
  const head = [];
  let size = 0;
  async function* chunks() {
    for await (const chunk of Buffer.isBuffer(source) ? [source] : source) {
      if (size + chunk.length > limit) throw tooLarge();
      if (size < keep) head.push(chunk.subarray(0, keep - size));
      size += chunk.length;
      yield chunk;
    }
    if (!size) throw bad('That file is empty.');
    if (Number.isFinite(length) && length !== size) throw bad('The upload was interrupted.');
  }
  let payload;
  if (!localOnly(session)) {
    const saved = await briefcase.upload(session, chunks(), { name, mime });
    if (!size || (saved.size !== null && saved.size !== size) || !briefcaseFile(saved.web)) {
      throw new HttpError(502, 'upload_failed', 'Briefcase could not confirm the saved file.');
    }
    payload = { k: 'briefcase', i: saved.id, u: saved.web, c: session.account.uuid || session.account.id, scope, n: name, m: mime, s: size };
  } else {
    const rel = path.join(slug(scope, 60) || 'chat', id(8), name);
    const file = path.join(uploadsDir, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    try { await fs.promises.writeFile(file, chunks(), { mode: 0o600 }); } catch (e) {
      await fs.promises.rm(path.dirname(file), { force: true, recursive: true });
      throw e;
    }
    payload = { k: 'local', p: rel, c: session.account.id, n: name, m: mime, s: size };
  }
  const shape = !voice && kind === 'image' ? pictureSize(Buffer.concat(head)) : !voice && kind === 'video' ? sized(Math.round(Number(width) || 0), Math.round(Number(height) || 0)) : null;
  if (shape) Object.assign(payload, shape);
  const lasts = Math.min(172800000, Math.round(Number(duration) || 0));
  if (!voice && (kind === 'video' || kind === 'audio') && lasts > 0) payload.d = lasts;
  if (voice) {
    payload.v = 1;
    payload.d = Math.max(1, Math.min(172800000, Math.round(Number(duration) || 0))) || 1;
    // Stream longer recordings from the private upload instead of keeping a second copy in RAM.
    if (transcribe && size <= 100 * 1024 ** 2) {
      const audio = size <= keep ? () => Buffer.concat(head) : async () => (await briefcase.bytes(session, { id: payload.i })).body;
      payload.t = (await dm.transcribe(session, audio, mime, size)).transcript;
    }
  }
  return attachmentOf(payload);
}

// A sealed upload as the browser's attachment.
export function attachmentOf(payload) {
  const ref = seal(payload);
  const kind = payload.v ? 'audio' : kindOf(payload.m, payload.n);
  return {
    kind, url: payload.k === 'briefcase' ? briefcaseView(payload.i, payload.n, payload.m, payload.c) : view(ref),
    name: payload.n, mime: payload.m, size: payload.s,
    ...(payload.v ? { voice: true, duration: payload.d, transcript: payload.t || '' } : {}),
    ...(!payload.v && payload.w && payload.h ? { width: payload.w, height: payload.h } : {}),
    ...(!payload.v && payload.d ? { duration: payload.d } : {}),
    ref,
  };
}

// What the browser sent back with a message: only uploads this host sealed, and GIFs.
export const MAX_ATTACHMENTS = 100;
export function accept(list, session, scope) {
  if (Array.isArray(list) && list.length > MAX_ATTACHMENTS) throw bad('Send up to 100 files per message.');
  const files = [];
  let gif = null;
  let sticker = null;
  for (const a of Array.isArray(list) ? list : []) {
    if (a?.sticker?.id) { sticker = { id: String(a.sticker.id).slice(0, 64) }; continue; }      // DM knows it by its id
    if (a?.gif && webLink(a.gif.url) && a.gif.provider_id) {
      gif = { provider_id: String(a.gif.provider_id).slice(0, 255), url: String(a.gif.url).slice(0, 8192), title: String(a.gif.title || '').slice(0, 1000) };
      if (webLink(a.gif.preview_url)) gif.preview_url = String(a.gif.preview_url).slice(0, 8192);
      Object.assign(gif, dm.sizeOf(a.gif));               // as the search gave them: DM wants both or neither
      continue;
    }
    if (!a?.ref) continue;
    const p = unseal(a.ref);
    if (p.k === 'local' && p.c !== session.account.id) throw new HttpError(403, 'not_yours', 'That file was sent by someone else.');
    if ((p.k === 'briefcase' || (p.k === 'dm' && p.scope)) && (!p.scope || p.c !== (session.account.uuid || session.account.id) || p.scope !== scope)) {
      throw new HttpError(403, 'wrong_chat', 'Attach that file again in this chat.');
    }
    if (p.k === 'local' || p.k === 'dm' || p.k === 'briefcase') files.push(p);
  }
  return { files, gif, ...(sticker ? { sticker } : {}) };
}

// The same, as Silicon DM takes it in a message.
export function forDm({ files, gif, sticker }) {
  if (sticker) return { sticker };                       // it goes alone
  const out = {};
  const remote = files.filter((p) => p.k === 'dm' || p.k === 'briefcase');
  const voice = remote.find((p) => p.v);
  const rest = remote.filter((p) => p !== voice);
  const link = (p) => ({ permanent_url: p.u, name: p.n, content_type: p.m, size: p.s });
  // How big a picture or a video is, and how long a video or a sound lasts: the receiving chat
  // lays it out before any of it has loaded.
  const laidOut = (p) => ({ ...link(p), ...(p.w && p.h ? { width: p.w, height: p.h } : {}), ...(p.d ? { duration_milliseconds: p.d } : {}) });
  if (rest.length) out.attachments = rest.map(laidOut);
  if (voice) { out.voice = { ...link(voice), duration_milliseconds: voice.d || 1 }; out.voice_transcript = voice.t || null; }
  if (gif) out.gif = gif;
  return out;
}

// For a silicon reached without DM, give the Briefcase URL or the local path.
// `deliver(file, name)`, when given, puts a copy where the silicon can read it (its own folder, in
// its Home) and answers that path: a walled Home can't read Beetle's uploads.
export async function forLocal({ files }, deliver = null) {
  const size = (n) => (n < 1024 ? `${n} B` : n < 1048576 ? `${Math.round(n / 1024)} KB` : `${(n / 1048576).toFixed(1)} MB`);
  const lines = [];
  for (const p of files) {
    if (p.k === 'briefcase') {
      lines.push(`[Attached: ${p.n} (${p.m}, ${size(p.s)}) shared on Briefcase: ${p.u}]`);
      continue;
    }
    if (p.k !== 'local') continue;
    const file = path.join(uploadsDir, p.p);
    if (!inside(uploadsDir, file)) continue;
    const where = deliver ? await deliver(file, p.n) : file;
    lines.push(p.v ? `[Voice note, ${Math.round((p.d || 0) / 1000)} seconds, saved at ${where}. It could not be turned into text here.]` : `[Attached: ${p.n} (${p.m}, ${size(p.s)}) saved at ${where}]`);
  }
  return lines.join('\n');
}

// ---------- reading a message's attachments ----------

// A DM can name any URL. Only this host's signed list for this conversation may turn a
// link into a private file readable by the chat frame, or grant access on a forward.
export function uploadsOf(m) {
  const ref = m.metadata?.beetle?.uploads;
  if (!ref || !m.conversation_id) return [];
  try {
    const saved = unseal(ref);
    if (saved.chat === m.conversation_id && saved.owner === (m.sender?.uuid || m.sender?.id) && Array.isArray(saved.files)) return saved.files;
  } catch { /* metadata from another client */ }
  return [];
}

// A Silicon DM message's files, voice note, GIF and speech as attachments.
export function fromDm(m) {
  const out = [];
  const uploads = uploadsOf(m);
  const voiceUrl = m.voice?.url || null;
  const gifUrl = m.gif?.url || null;
  const details = Array.isArray(m.attachment_details) && m.attachment_details.length ? m.attachment_details : (m.attachments || []).map((url) => ({ kind: url === voiceUrl ? 'voice' : url === gifUrl ? 'gif' : 'attachment', url }));
  for (const d of details) {
    if (!webLink(d.url)) continue;
    // A sticker is a picture shown as it is, small: `sticker` says which, and what it stands for.
    if (d.kind === 'sticker' || d.url === m.sticker?.image_url) {
      const s = m.sticker || {};
      const url = picture(d.url);                          // one of somebody's own is a file in their Briefcase
      out.push({ kind: 'gif', url, preview: url, name: s.emoji ? `Sticker ${s.emoji}` : 'Sticker', sticker: { id: s.id || '', pack: s.pack_id || '', emoji: s.emoji || '' }, ...dm.sizeOf(d) });
      continue;
    }
    if (d.kind === 'gif' || d.url === gifUrl) {
      out.push({ kind: 'gif', url: d.url, preview: m.gif?.preview_url || d.url, name: m.gif?.title || d.name || 'GIF', ...dm.sizeOf(m.gif), ...dm.sizeOf(d) });
      continue;
    }
    const name = d.name || nameFromUrl(d.url) || 'file';
    const mime = mimeOf(name, d.content_type);
    const upload = uploads.find((p) => p.u === d.url);
    const at = upload ? { url: briefcaseView(upload.i, name, mime, undefined, String(m.conversation_id).startsWith('g:') ? { g: m.conversation_id, e: m['message-id'] } : {}) } : wrap(d.url, name, mime);
    if (d.kind === 'voice' || d.url === voiceUrl) {
      out.push({ kind: 'audio', voice: true, ...at, name, mime, size: d.size ?? m.voice?.size, duration: m.voice?.duration_milliseconds || 0, transcript: m.voice_transcript || '' });
      continue;
    }
    const kind = kindOf(mime, name);
    // A file this host can't fetch (a page, or a file on another site) is a link to open there.
    // How big a picture or a video is, when DM says so: the chat keeps its place before it has loaded.
    out.push({ kind: kind === 'file' && !at.url.startsWith('/api/media?') ? 'link' : kind, ...at, name, mime, size: d.size, ...(kind === 'image' || kind === 'video' ? dm.sizeOf(d) : {}), ...((kind === 'video' || kind === 'audio') && d.duration_milliseconds > 0 ? { duration: d.duration_milliseconds } : {}) });
  }
  // A message spoken in the sender's own voice: DM renders the audio, and its words are the transcript.
  if (m.speech && m.speech.status === 'ready' && m.conversation_id && m['message-id']) {
    const url = dm.speechUrl(m.conversation_id, m['message-id']);
    out.push({ kind: 'audio', voice: true, spoken: true, url: view(seal({ k: 'dm', u: url, n: 'spoken.wav', m: 'audio/wav' })), name: m.speech.voice_name ? `In ${m.speech.voice_name}’s voice` : 'Spoken message', mime: 'audio/wav', duration: m.speech.duration_milliseconds || 0, transcript: m.voice_transcript || '' });
  }
  return out;
}
// A message's link as the browser gets it: { url }, which goes through /api/media when this host
// can read it. A Briefcase website link also keeps its address as `link`: that is where the file is opened,
// and it still opens there when Beetle can't show it (a file without "anyone with the link").
function wrap(link, name, mime) {
  const url = linkNow(link);
  if (readHere(url)) return { url: view(seal({ k: 'dm', u: url, n: name, m: mime })) };
  const file = briefcaseFile(url);
  return file ? { url: view(seal({ k: 'dm', u: file.api, n: name, m: mime })), link: file.web } : { url };
}

// ---------- serving one ----------

const INLINE = /^(image\/(png|jpeg|gif|webp|avif)|audio\/|video\/|application\/pdf$)/;
export const safeHeaders = (p, download) => ({
  'Content-Type': INLINE.test(p.m || '') ? p.m : 'application/octet-stream',
  'Content-Disposition': `${!download && INLINE.test(p.m || '') ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(p.n || 'file')}`,
  'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy': "sandbox; default-src 'none'",
  'Cache-Control': 'private, max-age=3600',
});

const fromLink = (session, url, range) => (dm.serves(url) ? dm.file(session, url, { range }) : briefcase.publicBytes(url, { range }));

export async function serve(session, ref, req, res, { download = false } = {}) {
  const p = unseal(ref);
  const range = /^bytes=\d*-\d*$/.test(req.headers.range || '') ? req.headers.range : '';
  if (p.k === 'local') {
    if (p.c !== session.account.id) throw new HttpError(403, 'not_yours', 'That file was sent by someone else.');
    const file = path.join(uploadsDir, p.p);
    if (!inside(uploadsDir, file) || !fs.existsSync(file)) throw new HttpError(404, 'not_found', 'That file is no longer here.');
    const size = fs.statSync(file).size;
    const m = /^bytes=(\d*)-(\d*)$/.exec(range);
    let start = 0;
    let end = size - 1;
    if (m && (m[1] || m[2])) {
      start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
      end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
      if (start > end || start >= size) { res.writeHead(416, { 'Content-Range': `bytes */${size}` }); return res.end(); }
      res.writeHead(206, { ...safeHeaders(p, download), 'Accept-Ranges': 'bytes', 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': String(end - start + 1) });
    } else {
      res.writeHead(200, { ...safeHeaders(p, download), 'Accept-Ranges': 'bytes', 'Content-Length': String(size) });
    }
    return fs.createReadStream(file, { start, end }).on('error', () => res.destroy()).pipe(res);     // unreadable after all: this answer ends, not Beetle
  }
  if (p.k !== 'dm' && p.k !== 'briefcase') throw bad('That file is not one Beetle knows.');
  if (p.c && p.c !== (session.account.uuid || session.account.id)) throw new HttpError(403, 'not_yours', 'That file was sent by someone else.');
  const from = p.k === 'briefcase'
    ? await latecomers.open(session, p, { uploads: uploadsOf, read: () => briefcase.bytes(session, { id: p.i }, { range, download }) })
    : await fromLink(session, linkNow(p.u), range);
  const type = mimeOf(p.n, from.headers.get('content-type') || p.m);
  const headers = safeHeaders({ ...p, m: p.m && p.m !== 'application/octet-stream' ? p.m : type }, download);
  if (p.k === 'briefcase') headers['Cache-Control'] = 'private, no-store';
  for (const h of ['content-length', 'content-range', 'accept-ranges', 'etag']) if (from.headers.get(h)) headers[h] = from.headers.get(h);
  res.writeHead(from.status, headers);
  if (!from.body) return res.end();
  const body = Readable.fromWeb(from.body);
  res.on('close', () => body.destroy());
  return body.on('error', () => res.destroy()).pipe(res);
}
