// Stand-ins for Silicon Briefcase, Write, Calc and Present, on this machine, for tests and for a
// developer's Beetle (server/devservices.js). Each keeps to what the real service documents for the
// routes Beetle uses (docs/open-natively.md) and nothing more. Nothing here runs in the live Beetle.
//
//   const s = await start({ dir });   // dir: a folder of files that becomes c:dev's Briefcase drive
//   s.urls.briefcase | write | calc | present   where each listens (http://127.0.0.1:<port>)
//   s.asked                                      every request made, newest last
//   s.state                                      what the stand-ins hold, to look at or change
//   await s.close()
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import zlib from 'node:zlib';
import { fromMarkdown, pageOf } from './write-doc.js';
import { toMarkdown } from '../../web/open/write-md.js';

export const TOKENS = { briefcase: 'dev-briefcase', write: 'dev-write', calc: 'dev-calc', present: 'dev-present' };
const SITE = 'https://briefcase.teamofsilicons.com';
const OWNER = { id: 'c:dev', uuid: '00000000-0000-4000-8000-000000000000', display_name: 'Dev', kind: 'carbon', pfp_url: null };
const TYPES = { png: 'image/png', jpg: 'image/jpeg', svg: 'image/svg+xml', pdf: 'application/pdf', md: 'text/markdown', txt: 'text/plain', json: 'application/json', mp4: 'video/mp4', mp3: 'audio/mpeg', csv: 'text/csv', html: 'text/html' };

const uuidOf = (text) => { const h = crypto.createHash('sha1').update(text).digest('hex'); return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`; };
const send = (res, status, body, headers = {}) => { res.writeHead(status, { 'Content-Type': 'application/json', ...headers }); res.end(body === undefined ? '' : JSON.stringify(body)); };
const refuse = (res, status, code, message = code) => send(res, status, { error: { code, message, request_id: 'standin' } });
const bodyOf = (req) => new Promise((ok) => { const parts = []; req.on('data', (c) => parts.push(c)); req.on('end', () => { try { ok(JSON.parse(Buffer.concat(parts).toString('utf8') || '{}')); } catch { ok({}); } }); });
const bearer = (req) => (/^Bearer (.+)$/.exec(req.headers.authorization || '') || [])[1] || '';

// A picture with nothing but colour, for a slide.
export function png(w, h, [r, g, b]) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) { const edge = x < 12 || y < 12 || x >= w - 12 || y >= h - 12; raw.set(edge ? [255, 255, 255] : [r, g, b], y * (w * 3 + 1) + 1 + x * 3); }
  const table = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (buf) => { let c = 0xffffffff; for (const x of buf) c = table[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

// ---------- Briefcase ----------
// What Briefcase answers for a file's preview until it can draw the format (its domain/preview.rs).
const placeholder = (e) => `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360" viewBox="0 0 640 360" role="img" aria-label="${e.name} preview">
  <defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#172033"/><stop offset="1" stop-color="#34476b"/></linearGradient></defs>
  <rect width="640" height="360" rx="22" fill="url(#bg)"/>
  <text x="40" y="184" class="title">${e.name}</text>
  <text x="40" y="224" class="kind">${e.content_type}</text>
</svg>`;
function briefcase(dir, state, asked) {
  const rootId = uuidOf('root');
  const invitations = new Map();                       // idempotency key -> invitation
  const ids = new Map([[rootId, '']]);                // entry id -> path inside the drive ('' is the top)
  const idOf = (rel) => { if (!rel) return rootId; const id = uuidOf(`entry:${rel}`); ids.set(id, rel); return id; };
  const real = (rel) => { const f = path.join(dir, rel); return f === dir || f.startsWith(dir + path.sep) ? f : null; };
  const statOf = (rel) => { try { return fs.statSync(real(rel)); } catch { return null; } };
  const entry = (rel, open = false) => {
    const st = statOf(rel);
    if (!st) return null;
    const name = rel ? path.basename(rel) : 'c:dev';
    const basic = { id: idOf(rel), name, path: rel, content_type: st.isDirectory() ? null : TYPES[path.extname(rel).slice(1).toLowerCase()] || 'application/octet-stream', size: st.isDirectory() ? null : st.size, updated_at: st.mtime.toISOString() };
    if (open) return { ...basic, entry_type: st.isDirectory() ? 'folder' : 'file' };
    return { ...basic, type: st.isDirectory() ? 'folder' : 'file', org_id: OWNER.uuid, permanent_url: `${SITE}/c:dev${rel ? `/${rel.split('/').map(encodeURIComponent).join('/')}` : ''}`, effective_access: ['read', 'write', 'update', 'delete', 'manage_permissions'] };
  };
  const kids = (rel) => fs.readdirSync(real(rel)).filter((n) => !n.startsWith('.')).sort().map((n) => (rel ? `${rel}/${n}` : n));
  const walk = (rel = '') => kids(rel).flatMap((k) => (statOf(k).isDirectory() ? [k, ...walk(k)] : [k]));
  walk().forEach(idOf);
  // "Anyone with the link" on an entry reaches everything inside it.
  const isOpen = (rel) => { const parts = rel.split('/'); for (let i = parts.length; i > 0; i -= 1) if (state.links.get(idOf(parts.slice(0, i).join('/')))) return true; return false; };
  const page = (list, q) => { const limit = Math.max(1, Math.min(100, Number(q.get('limit')) || 100)); const from = Number(q.get('cursor')) || 0; return { items: list.slice(from, from + limit), next_cursor: from + limit < list.length ? String(from + limit) : null }; };
  const bytes = (req, res, rel, download) => {
    const st = statOf(rel);
    if (!st || st.isDirectory()) return refuse(res, 404, 'not_found');
    const type = TYPES[path.extname(rel).slice(1).toLowerCase()] || 'application/octet-stream';
    const head = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Content-Disposition': `${download ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(path.basename(rel))}`, 'Cross-Origin-Resource-Policy': 'same-origin', 'Set-Cookie': 'briefcase=1' };
    const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    if (m && (m[1] || m[2])) {
      const start = m[1] ? Number(m[1]) : Math.max(0, st.size - Number(m[2]));
      const end = m[1] && m[2] ? Math.min(Number(m[2]), st.size - 1) : st.size - 1;
      res.writeHead(206, { ...head, 'Content-Range': `bytes ${start}-${end}/${st.size}`, 'Content-Length': String(end - start + 1) });
      return fs.createReadStream(real(rel), { start, end }).pipe(res);
    }
    res.writeHead(200, { ...head, 'Content-Length': String(st.size) });
    return fs.createReadStream(real(rel)).pipe(res);
  };
  const linkOf = (id) => ({ enabled: !!state.links.get(id), effective: isOpen(ids.get(id) || ''), inherited_from: null, can_manage: true, url: state.links.get(id) ? `${SITE}/c:dev/${ids.get(id)}` : null, expires_at: null });

  return async (req, res) => {
    const u = new URL(req.url, 'http://briefcase.test');
    const p = u.pathname.replace(/^\/api\/v1/, '');
    asked.push({ app: 'briefcase', method: req.method, path: u.pathname, query: u.search, auth: req.headers.authorization || '', key: req.headers['idempotency-key'] || '', range: req.headers.range || '' });
    let parts;
    try { parts = p.split('/').filter(Boolean).map(decodeURIComponent); } catch { return refuse(res, 400, 'invalid_input'); }
    // Anyone with the link.
    if (parts[0] === 'public') {
      const rel = parts.slice(2).join('/');
      if (parts[1] !== 'c:dev' || !rel || !statOf(rel) || !isOpen(rel)) return refuse(res, 404, 'not_found');
      const view = u.searchParams.get('view') || 'metadata';
      if (view === 'metadata') return send(res, 200, entry(rel, true));
      if (view === 'contents') return statOf(rel).isDirectory() ? send(res, 200, page(kids(rel).map((k) => entry(k, true)), u.searchParams)) : refuse(res, 400, 'not_a_folder');
      return bytes(req, res, rel, view === 'attachment');
    }
    if (bearer(req) !== TOKENS.briefcase) return refuse(res, 401, 'unauthorized');
    if (req.method !== 'GET' && !req.headers['idempotency-key']) return refuse(res, 400, 'idempotency_key_required');
    if (parts[0] === 'drives') return send(res, 200, { items: [{ root_id: rootId, relation: 'own', permanent_url: `${SITE}/c:dev`, owner: OWNER }] });
    if (parts[0] === 'shared') return send(res, 200, { items: state.shared.map((rel) => ({ entry: entry(rel), owner: { id: 'c:ana', display_name: 'Ana' }, shared_at: '2026-12-01T10:00:00Z' })).filter((s) => s.entry), next_cursor: null });
    if (parts[0] === 'search') { const q = (u.searchParams.get('q') || '').toLowerCase(); return send(res, 200, { items: walk().filter((k) => path.basename(k).toLowerCase().includes(q)).slice(0, 20).map((k) => ({ entry: entry(k), snippets: [] })) }); }
    if (parts[0] === 'paths') {
      if (parts[1] !== OWNER.id && parts[1] !== OWNER.uuid) return refuse(res, 404, 'not_found');
      const e = entry(parts.slice(2).join('/'));
      return e ? send(res, 200, e) : refuse(res, 404, 'not_found');
    }
    if (p === '/entries' && req.method === 'POST') {
      const { name } = await bodyOf(req);
      if (name !== 'beetle') return refuse(res, 422, 'invalid_input');
      if (statOf(name)) return refuse(res, 409, 'name_taken');
      fs.mkdirSync(real(name));
      return send(res, 201, entry(name));
    }
    if (p === '/uploads' && req.method === 'POST') {
      const form = await new Response(req, { headers: req.headers }).formData();
      const file = form.get('file');
      const parent = ids.get(form.get('parent_id'));
      if (parent !== 'beetle' || !file?.name || file.name !== path.basename(file.name) || form.has('drive') || form.has('path')) return refuse(res, 422, 'invalid_input');
      const rel = `${parent}/${file.name}`;
      fs.writeFileSync(real(rel), Buffer.from(await file.arrayBuffer()), { flag: 'wx' });
      return send(res, 201, { ...entry(rel), content_type: file.type });
    }
    if (parts[0] === 'entries' && parts.length === 1) {
      const rel = ids.get(u.searchParams.get('parent_id') || '');
      if (rel === undefined || !statOf(rel)?.isDirectory()) return refuse(res, 404, 'not_found');
      return send(res, 200, page(kids(rel).map((k) => entry(k)), u.searchParams));
    }
    if (parts[0] === 'entries') {
      const id = parts[1];
      const rel = ids.get(id);
      if (rel === undefined || !statOf(rel)) return refuse(res, 404, 'not_found');
      if (parts.length === 2) return send(res, 200, entry(rel));
      // Its picture of the file: the placeholder it answers with today, or what a test put there.
      if (parts[2] === 'preview') { const p = state.preview || { type: 'image/svg+xml', bytes: Buffer.from(placeholder(entry(rel))) }; res.writeHead(200, { 'Content-Type': p.type, 'Cache-Control': 'private, no-store' }); return res.end(p.bytes); }
      if (parts[2] === 'content' || parts[2] === 'download') return bytes(req, res, rel, parts[2] === 'download');
      if (parts[2] === 'link-access') {
        if (req.method === 'PUT') { const b = await bodyOf(req); state.links.set(id, !!b.enabled); }
        return send(res, 200, linkOf(id));
      }
      if (parts[2] === 'invitations') {
        const list = state.shares.get(id) || [];
        state.shares.set(id, list);
        if (req.method === 'GET') return send(res, 200, { items: list, next_cursor: null });
        if (req.method === 'POST') {
          const b = await bodyOf(req);
          const key = req.headers['idempotency-key'];
          if (invitations.has(key)) return send(res, 201, invitations.get(key));
          if (!/^(c|si):/.test(b.principal?.id || '') || !Array.isArray(b.access)) return refuse(res, 422, 'invalid_input');
          const made = { id: crypto.randomUUID(), principal: { type: b.principal.type, id: uuidOf(b.principal.id), public_id: b.principal.id, name: b.principal.id.split(':')[1] }, access: b.access, expires_at: null, pending_review: state.review === b.principal.id };
          list.push(made);
          invitations.set(key, { ...made });
          return send(res, made.pending_review ? 202 : 201, made);
        }
        if (req.method === 'DELETE') { const at = list.findIndex((g) => g.id === parts[3]); if (at < 0) return refuse(res, 404, 'not_found'); list.splice(at, 1); res.writeHead(204); return res.end(); }
      }
    }
    return refuse(res, 404, 'not_found');
  };
}

// ---------- Write ----------
const WRITE_FORMATS = ['md', 'txt', 'docx', 'doc', 'odt', 'rtf', 'html', 'pdf'];
// The one file of a multipart upload (the part named "file"), as bytes.
const fileOf = (req) => new Promise((ok) => {
  const parts = [];
  req.on('data', (c) => parts.push(c));
  req.on('end', () => {
    const all = Buffer.concat(parts);
    const boundary = /boundary=("?)([^";]+)\1/.exec(req.headers['content-type'] || '')?.[2];
    if (!boundary) return ok(null);
    const from = all.indexOf('\r\n\r\n', all.indexOf(`--${boundary}`));
    const to = all.indexOf(`\r\n--${boundary}`, from);
    return ok(from < 0 || to < 0 || !/name="file"/.test(all.subarray(0, from).toString('latin1')) ? null : all.subarray(from + 4, to));
  });
});
const account = (id, name) => ({ uuid: uuidOf(id), id, kind: id.startsWith('si:') ? 'silicon' : 'carbon', display_name: name, pfp_url: null });
function write(state, asked) {
  return async (req, res) => {
    const u = new URL(req.url, 'http://write.test');
    const parts = u.pathname.split('/').filter(Boolean);
    asked.push({ app: 'write', method: req.method, path: u.pathname, auth: req.headers.authorization || '' });
    const signed = bearer(req) === TOKENS.write;
    // A picture in a doc: public, for whoever can open a doc that shows it.
    if (parts[0] === 'v1' && parts[1] === 'assets' && req.method === 'GET') {
      const a = state.assets.get(parts[2]);
      if (!a) return refuse(res, 404, 'not_found');
      res.writeHead(200, { 'Content-Type': a.type, 'Content-Length': a.bytes.length });
      return res.end(a.bytes);
    }
    if (parts[0] !== 'v1' || parts[1] !== 'docs') return refuse(res, 404, 'not_found');
    const d = state.docs.get(parts[2]);
    const readable = d && (signed || d.public_access !== 'none');
    if (!readable) return signed ? refuse(res, 404, 'not_found') : refuse(res, 401, 'unauthorized', 'Sign in to Silicon Write first.');
    const doc = () => ({ id: d.id, title: d.title, kind: 'doc', owner: account('c:dev', 'Dev'), role: signed ? d.role : 'viewer', public_access: d.public_access, seq: d.seq, updated_at: '2026-12-10T09:00:00Z', url: `https://write.teamofsilicons.com/d/${d.id}` });
    if (parts.length === 3 && req.method === 'GET') return send(res, 200, doc());
    if (parts[3] === 'markdown' && req.method === 'GET') return send(res, 200, { seq: d.seq, markdown: d.markdown, title: d.title });
    // The editor's own shape of it, for read-only rendering.
    if (parts[3] === 'prosemirror' && req.method === 'GET') return send(res, 200, { seq: d.seq, doc: fromMarkdown(d.markdown) });
    if (parts[3] === 'export') {
      const format = u.searchParams.get('format') || 'md';
      if (!WRITE_FORMATS.includes(format)) return refuse(res, 400, 'invalid_input', 'format must be one of md, txt, docx, doc, odt, rtf, html, pdf.');
      res.writeHead(200, { 'Content-Type': format === 'html' ? 'text/html; charset=utf-8' : 'application/octet-stream', 'Content-Disposition': `attachment; filename="${d.title}.${format}"` });
      // A web page of it stands on its own, as Write's does (its pictures inside it).
      // Pandoc puts the document's own pictures inside the page.
      const picture = (src) => { const a = state.assets.get(String(src).split('/assets/')[1]); return a && a.doc === d.id ? `data:${a.type};base64,${Buffer.from(a.bytes).toString('base64')}` : null; };
      return res.end(format === 'html' ? pageOf(d.title, d.markdown, picture) : d.markdown);
    }
    if (!signed) return refuse(res, 401, 'unauthorized');
    if (parts.length === 3 && req.method === 'PATCH') {
      if (!['owner', 'editor'].includes(d.role)) return refuse(res, 403, 'forbidden', 'You can only read this document.');
      const b = await bodyOf(req);
      if (typeof b.title === 'string' && b.title.trim()) d.title = b.title.trim();
      return send(res, 200, doc());
    }
    if (parts[3] === 'assets' && req.method === 'POST') {
      if (!['owner', 'editor'].includes(d.role)) return refuse(res, 403, 'forbidden');
      const file = await fileOf(req);
      const type = !file ? '' : file[0] === 0x89 && file.subarray(1, 4).toString() === 'PNG' ? 'image/png' : file[0] === 0xff && file[1] === 0xd8 ? 'image/jpeg' : file.subarray(0, 4).toString() === 'GIF8' ? 'image/gif' : file.subarray(0, 4).toString() === 'RIFF' && file.subarray(8, 12).toString() === 'WEBP' ? 'image/webp' : /^\s*<(\?xml|svg)/.test(file.subarray(0, 200).toString()) ? 'image/svg+xml' : '';
      if (!type) return refuse(res, 415, 'unsupported_format', 'That is not an image Write can keep.');
      const id = `a_${crypto.randomBytes(8).toString('hex')}`;
      state.assets.set(id, { type, bytes: file, doc: d.id });
      return send(res, 201, { id, url: `https://write.teamofsilicons.com/assets/${id}` });
    }
    if (parts[3] === 'markdown' && req.method === 'PUT') {
      if (d.role === 'viewer') return refuse(res, 403, 'forbidden', 'You can only read this document.');
      const b = await bodyOf(req);
      if (typeof b.markdown !== 'string') return refuse(res, 422, 'invalid');
      // Kept the way Write keeps it: read into a doc, and written back as Write writes Markdown.
      d.markdown = toMarkdown(fromMarkdown(b.markdown)); d.seq += 1; d.lastBase = b.base_seq;
      return send(res, 200, { seq: d.seq, markdown: d.markdown, suggested: d.role === 'commenter', conflicts: [] });
    }
    if (parts[3] === 'sharing') {
      if (req.method === 'GET') return send(res, 200, { owner: account('c:dev', 'Dev'), public_access: d.public_access, members: d.members });
      if (req.method === 'POST') { const b = await bodyOf(req); const m = { id: `m_${crypto.randomBytes(6).toString('hex')}`, account: /@/.test(b.to) ? null : account(b.to, b.to.split(':')[1]), email: /@/.test(b.to) ? b.to : null, role: b.role, via: 'doc', pending: /@/.test(b.to) }; d.members.push(m); return send(res, 201, m); }
      const at = d.members.findIndex((m) => m.id === parts[4]);
      if (at < 0) return refuse(res, 404, 'not_found');
      if (req.method === 'PATCH') { d.members[at].role = (await bodyOf(req)).role; return send(res, 200, d.members[at]); }
      if (req.method === 'DELETE') { d.members.splice(at, 1); res.writeHead(204); return res.end(); }
    }
    if (parts[3] === 'public' && req.method === 'PUT') { d.public_access = (await bodyOf(req)).access || 'none'; return send(res, 200, doc()); }
    return refuse(res, 404, 'not_found');
  };
}

// ---------- Calc ----------
const colN = (s) => [...s].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
const colName = (n) => { let s = ''; for (let i = n + 1; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s; return s; };
function worked(tab, a, seen = new Set()) {
  const input = tab.cells.get(a) ?? '';
  if (!input.startsWith('=')) { const n = Number(input); return input !== '' && Number.isFinite(n) ? n : input; }
  if (seen.has(a)) return '#REF!';
  seen.add(a);
  const val = (ref) => { const v = worked(tab, ref, new Set(seen)); return typeof v === 'number' ? v : Number(v) || 0; };
  const sum = /^=SUM\(([A-Z]+)(\d+):([A-Z]+)(\d+)\)$/i.exec(input);
  if (sum) { let t = 0; for (let r = Number(sum[2]); r <= Number(sum[4]); r += 1) for (let c = colN(sum[1].toUpperCase()); c <= colN(sum[3].toUpperCase()); c += 1) t += val(`${colName(c)}${r}`); return t; }
  const op = /^=([A-Z]+\d+|\d+(?:\.\d+)?)\s*([-+*/])\s*([A-Z]+\d+|\d+(?:\.\d+)?)$/i.exec(input);
  if (op) { const [x, y] = [op[1], op[3]].map((t) => (/^[A-Z]/i.test(t) ? val(t.toUpperCase()) : Number(t))); return op[2] === '+' ? x + y : op[2] === '-' ? x - y : op[2] === '*' ? x * y : y === 0 ? '#DIV/0!' : x / y; }
  return '#NAME?';
}
function calc(state, asked) {
  return async (req, res) => {
    const u = new URL(req.url, 'http://calc.test');
    const parts = u.pathname.split('/').filter(Boolean);
    asked.push({ app: 'calc', method: req.method, path: u.pathname, query: u.search, auth: req.headers.authorization || '' });
    if (bearer(req) !== TOKENS.calc) return refuse(res, 401, 'signed_out');
    if (parts[0] !== 'v1' || parts[1] !== 'sheets') return refuse(res, 404, 'not_found');
    const s = state.sheets.get(parts[2]);
    if (!s) return refuse(res, 404, 'not_found');
    const used = (t) => { let r = 0; let c = 0; for (const a of t.cells.keys()) { const m = /^([A-Z]+)(\d+)$/.exec(a); r = Math.max(r, Number(m[2])); c = Math.max(c, colN(m[1]) + 1); } return r ? `A1:${colName(c - 1)}${r}` : null; };
    const tabOf = (t, i) => ({ id: t.id, name: t.name, index: i, rows: 1000, cols: 26, used: used(t), frozen_rows: 0, frozen_cols: 0 });
    if (parts.length === 3) return send(res, 200, { id: s.id, title: s.title, owner: account('c:dev', 'Dev'), role: s.role, public: s.public, version: s.version, tabs: s.tabs.map(tabOf) });
    if (parts[3] === 'tabs' && parts[5] === 'cells') {
      const t = s.tabs.find((x) => String(x.id) === parts[4]);
      if (!t) return refuse(res, 404, 'not_found');
      const cells = [...t.cells.entries()].filter(([, input]) => input !== '').map(([a, input]) => {
        const m = /^([A-Z]+)(\d+)$/.exec(a);
        const v = worked(t, a);
        return { a, r: Number(m[2]) - 1, c: colN(m[1]), v: typeof v === 'number' ? { t: 'number', v } : /^#/.test(v) ? { t: 'error', v } : { t: 'text', v }, t: typeof v === 'number' ? String(Math.round(v * 100) / 100) : String(v), ...(input.startsWith('=') ? { f: input } : {}) };
      });
      return send(res, 200, { version: s.version, tab: tabOf(t, 0), range: u.searchParams.get('range') || '', cells, styles: {}, col_widths: t.widths || {}, merges: t.merges || [], frozen_rows: 0, frozen_cols: 0 });
    }
    if (parts[3] === 'download') { res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Disposition': `attachment; filename="${s.title}.${u.searchParams.get('format')}"` }); return res.end('sheet'); }
    if (parts[3] === 'edits' && req.method === 'POST') {
      if (s.role === 'viewer') return refuse(res, 403, 'forbidden');
      const b = await bodyOf(req);
      for (const e of b.edits || []) { const t = s.tabs.find((x) => x.id === e.tab); if (e.type !== 'set' || !t) return refuse(res, 422, 'invalid'); for (const c of e.cells || []) t.cells.set(c.a, String(c.input)); }
      s.version += 1; s.lastBase = b.base_version;
      return send(res, 200, { version: s.version, changes: [], overwrote: [], skipped: 0 });
    }
    if (parts[3] === 'sharing') {
      if (req.method === 'GET') return send(res, 200, { owner: account('c:dev', 'Dev'), members: s.members, invites: s.invites, public: s.public });
      if (req.method === 'POST') { const b = await bodyOf(req); for (const to of b.invite || []) { if (/@/.test(to)) s.invites.push({ email: to, role: b.role }); else s.members.push({ account: account(to, to.split(':')[1]), role: b.role, via: 'direct' }); } return send(res, 200, { ok: true }); }
      const at = s.members.findIndex((m) => m.account.uuid === parts[4]);
      if (at < 0) return refuse(res, 404, 'not_found');
      if (req.method === 'PATCH') { s.members[at].role = (await bodyOf(req)).role; return send(res, 200, s.members[at]); }
      if (req.method === 'DELETE') { s.members.splice(at, 1); res.writeHead(204); return res.end(); }
    }
    if (parts[3] === 'invites' && req.method === 'DELETE') { s.invites = s.invites.filter((i) => i.email !== decodeURIComponent(parts[4])); res.writeHead(204); return res.end(); }
    if (parts[3] === 'public' && req.method === 'PUT') { const b = await bodyOf(req); s.public = { enabled: !!b.enabled, access: b.access || 'view' }; return send(res, 200, { ...s.public, url: `https://calc.teamofsilicons.com/s/${s.id}` }); }
    return refuse(res, 404, 'not_found');
  };
}

// ---------- Present ----------
const COLOURS = [[52, 96, 240], [13, 184, 121], [244, 129, 32], [119, 71, 255], [237, 78, 157], [5, 98, 239]];
function present(state, asked) {
  return async (req, res) => {
    const u = new URL(req.url, 'http://present.test');
    const parts = u.pathname.split('/').filter(Boolean);
    asked.push({ app: 'present', method: req.method, path: u.pathname, query: u.search, auth: req.headers.authorization || '', key: req.headers['idempotency-key'] || '' });
    const signed = bearer(req) === TOKENS.present;
    const acct = (id, name) => ({ uuid: uuidOf(id), id, kind: 'carbon', displayName: name, pfp: null });
    if (parts[0] !== 'v1') return refuse(res, 404, 'not_found');
    if (parts[1] === 'presentations') {
      const p = state.presentations.get(parts[2]);
      if (!p) return refuse(res, 404, 'presentation_not_found');
      const d = state.decks.get(p.deck);
      // The presenter moves on every few seconds, so a follower has something to follow.
      const i = p.fixed ?? Math.floor((Date.now() - p.started) / 4000) % d.slides.length;
      return send(res, 200, { id: p.id, deck: p.deck, presenter: acct('c:ana', 'Ana'), slide: d.slides[i].id, slideNumber: i + 1, step: 0, startedAt: new Date(p.started).toISOString(), endedAt: p.ended ? new Date().toISOString() : null, followUrl: `https://present.teamofsilicons.com/p/${p.id}` });
    }
    if (parts[1] !== 'decks') return refuse(res, 404, 'not_found');
    const d = state.decks.get(parts[2]);
    if (!d || (!signed && d.publicMode === 'off')) return signed ? refuse(res, 404, 'deck_not_found') : refuse(res, 401, 'sign_in_required');
    if (parts.length === 3) return send(res, 200, { id: d.id, title: d.title, owner: acct('c:dev', 'Dev'), publicMode: d.publicMode, role: signed ? d.role : 'viewer', version: d.version, link: `https://present.teamofsilicons.com/decks/${d.id}` });
    if (parts[3] === 'content') return send(res, 200, { id: d.id, title: d.title, version: d.version, size: { width: 1920, height: 1080 }, slides: d.slides.map((s) => ({ id: s.id, notes: s.notes, skipped: false, elements: [] })) });
    if (parts[3] === 'slides' && parts[5] === 'render') {
      const i = d.slides.findIndex((s) => s.id === parts[4]);
      if (i < 0) return refuse(res, 404, 'slide_not_found');
      const w = Math.max(160, Math.min(1920, Number(u.searchParams.get('width')) || 1920));
      const body = png(w, Math.round(w * 9 / 16), COLOURS[i % COLOURS.length]);
      res.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': String(body.length) });
      return res.end(body);
    }
    if (parts[3] === 'export') { res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Disposition': `attachment; filename="${d.title}.${u.searchParams.get('format')}"` }); return res.end('deck'); }
    if (!signed) return refuse(res, 401, 'sign_in_required');
    if (parts[3] === 'access') {
      if (req.method === 'GET') return send(res, 200, { owner: acct('c:dev', 'Dev'), publicMode: d.publicMode, role: d.role, members: d.members });
      if (req.method === 'POST') { const b = await bodyOf(req); const a = acct(b.to, b.to.split(':')[1] || b.to); d.members.push({ member: a.uuid, account: a, email: null, pending: false, role: b.role, via: null }); return send(res, 201, { ok: true }); }
      const at = d.members.findIndex((m) => m.member === parts[4]);
      if (at < 0) return refuse(res, 404, 'not_found');
      if (req.method === 'PATCH') { d.members[at].role = (await bodyOf(req)).role; return send(res, 200, d.members[at]); }
      if (req.method === 'DELETE') { d.members.splice(at, 1); res.writeHead(204); return res.end(); }
    }
    if (parts[3] === 'public' && req.method === 'PUT') { d.publicMode = (await bodyOf(req)).mode || 'off'; return send(res, 200, { publicMode: d.publicMode }); }
    return refuse(res, 404, 'not_found');
  };
}

// What the stand-ins start with.
function fresh() {
  const cells = new Map(Object.entries({ A1: 'Item', B1: 'Qty', C1: 'Price', D1: 'Total', A2: 'Pens', B2: '12', C2: '1.5', D2: '=B2*C2', A3: 'Paper', B3: '5', C3: '4.25', D3: '=B3*C3', A4: 'Ink', B4: '2', C4: '19.99', D4: '=B4*C4', A6: 'Sum', D6: '=SUM(D2:D4)' }));
  return {
    links: new Map(), shares: new Map(), shared: [], assets: new Map(),
    docs: new Map([
      ['d_plan2026', { id: 'd_plan2026', title: 'Launch plan', role: 'owner', public_access: 'none', seq: 7, members: [], markdown: '# Launch plan\n\nWhat ships, and **when**. See [the site](https://example.com/plan).\n\n- [x] Viewer\n- [ ] Phone sheet\n\n| Week | Goal |\n| --- | --- |\n| 1 | Cards |\n| 2 | Side window |\n\n```js\nconst ready = true;\n```\n' }],
      ['d_public01', { id: 'd_public01', title: 'Public notes', role: 'viewer', public_access: 'view', seq: 2, members: [], markdown: '# Public notes\n\nAnyone with the link can read this.\n' }],
      ['d_private1', { id: 'd_private1', title: 'Private', role: 'owner', public_access: 'none', seq: 1, members: [], markdown: 'secret\n' }],
    ]),
    sheets: new Map([['k3j9xq2mpa7d', { id: 'k3j9xq2mpa7d', title: 'Orders', role: 'editor', version: 4, public: { enabled: false, access: 'view' }, members: [], invites: [], tabs: [{ id: 1, name: 'Orders', cells, merges: [] }, { id: 2, name: 'Empty', cells: new Map(), merges: [] }] }]]),
    decks: new Map([['dk7Hq2mP9xRt', { id: 'dk7Hq2mP9xRt', title: 'Quarterly review', role: 'owner', publicMode: 'off', version: 3, members: [], slides: ['s_aaa111', 's_bbb222', 's_ccc333', 's_ddd444', 's_eee555'].map((id, i) => ({ id, notes: i === 0 ? 'Welcome everyone.' : '' })) }]]),
    presentations: new Map([['pr8Kq2mP9xRt', { id: 'pr8Kq2mP9xRt', deck: 'dk7Hq2mP9xRt', started: Date.now(), ended: false }]]),
  };
}

export async function start({ dir, ports = {} } = {}) {
  const state = fresh();
  const asked = [];
  const made = { briefcase: briefcase(dir, state, asked), write: write(state, asked), calc: calc(state, asked), present: present(state, asked) };
  const servers = {};
  const urls = {};
  for (const [name, handler] of Object.entries(made)) {
    const server = http.createServer((req, res) => { Promise.resolve(handler(req, res)).catch((e) => { if (!res.headersSent) refuse(res, 500, 'standin_broke', String(e?.message || e)); else res.destroy(); }); });
    await new Promise((ok, no) => { server.once('error', no); server.listen(ports[name] || 0, '127.0.0.1', ok); });
    servers[name] = server;
    urls[name] = `http://127.0.0.1:${server.address().port}`;
  }
  return { urls, state, asked, close: () => Promise.all(Object.values(servers).map((s) => new Promise((ok) => { s.closeAllConnections?.(); s.close(ok); }))) };
}
