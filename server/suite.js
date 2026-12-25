// Silicon Write, Calc and Present, as the signed-in carbon. None of the three sites lets itself be
// framed, so Beetle reads a document, a sheet or a deck from the service's interface API and draws
// it itself (docs/open-natively.md). Each takes the carbon's Accounts token for that app
// (auth.js tokenFor(session, 'write' | 'calc' | 'present')); what is public by its link is read
// with no token at all.
//
//   Write    https://api.write.teamofsilicons.com/v1        snake_case
//   Calc     https://calc-api.teamofsilicons.com/v1         snake_case
//   Present  https://backend.present.teamofsilicons.com/v1  camelCase
import './devservices.js';
import crypto from 'node:crypto';
import { Readable } from 'node:stream';
import * as apps from './access.js';
import { HttpError, bad, tryJson } from './util.js';

const env = process.env;
const base = (given, usual) => `${String(given || usual).replace(/\/$/, '')}/v1`;
export const API = {
  write: base(env.WRITE_API_URL, 'https://api.write.teamofsilicons.com'),
  calc: base(env.CALC_API_URL, 'https://calc-api.teamofsilicons.com'),
  present: base(env.PRESENT_API_URL, 'https://backend.present.teamofsilicons.com'),
};
const NAMES = { write: 'Silicon Write', calc: 'Silicon Calc', present: 'Silicon Present' };
const enc = encodeURIComponent;

export const NEEDS_SIGN_IN = 'suite_sign_in';
const needsSignIn = (session, app) => apps.refusal(session, app, NEEDS_SIGN_IN);
const tokenOf = (session, app, fresh = false) => apps.tokenOf(session, app, fresh);
export const available = async (session, app) => apps.granted(session, app) === 'allowed' && !!(await tokenOf(session, app));

async function send(app, method, path, { token, json, form, timeout = 30000 } = {}) {
  const headers = { Accept: 'application/json', 'User-Agent': 'beetle-interface/0.1' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (json !== undefined) headers['Content-Type'] = 'application/json';
  if (json !== undefined && app === 'present') headers['Idempotency-Key'] = `beetle-${crypto.randomUUID()}`;
  try {
    const res = await fetch(`${API[app]}${path}`, { method, headers, body: form || (json !== undefined ? JSON.stringify(json) : undefined), signal: AbortSignal.timeout(timeout) });
    apps.answered(app, ![502, 503, 504].includes(res.status));
    return res;
  } catch {
    apps.answered(app, false);
    throw new HttpError(503, 'suite_unreachable', `${NAMES[app]} could not be reached.`, 'Try again in a moment.');
  }
}
// One request as the carbon; with no token, as nobody (what is public still answers). Answers the
// Response when it is ok.
async function call(app, session, method, path, opts = {}) {
  let token = await tokenOf(session, app);
  let res = await send(app, method, path, { ...opts, token });
  if (res.status === 401 && token) {
    token = await tokenOf(session, app, true);
    if (token) res = await send(app, method, path, { ...opts, token });
  }
  if (res.ok) return res;
  const body = tryJson(await res.text().catch(() => ''), null);
  const e = body?.error || {};
  // Signed out of this app, a private thing looks the same as a missing one.
  if (!token && [401, 403, 404].includes(res.status)) throw needsSignIn(session, app);
  if (res.status === 401) throw needsSignIn(session, app);
  if (res.status === 404) throw new HttpError(404, 'not_found', 'That isn’t there, or it wasn’t shared with you.');
  if (res.status === 403) throw new HttpError(403, e.code || 'forbidden', e.message || `${NAMES[app]} doesn’t let you do that.`);
  if (res.status === 409) throw new HttpError(409, e.code || 'conflict', e.message || 'Someone changed it meanwhile.', 'Open it again and redo your change.');
  if (res.status === 429) throw new HttpError(429, 'rate_limited', `${NAMES[app]} is busy.`, 'Try again in a moment.');
  throw new HttpError(res.status >= 400 && res.status < 600 ? res.status : 502, e.code || 'suite_error', e.message || `${NAMES[app]} did not answer.`);
}
const get = async (app, session, path) => tryJson(await (await call(app, session, 'GET', path)).text(), null) || {};
const put = async (app, session, method, path, json) => { const res = await call(app, session, method, path, { json }); return res.status === 204 ? {} : tryJson(await res.text(), null) || {}; };

const person = (a) => (a ? { id: a.id || '', name: a.display_name || a.displayName || a.id || '', kind: a.kind || '' } : { id: '', name: '', kind: '' });
const canOf = (role) => ({ edit: role === 'owner' || role === 'editor', comment: role === 'owner' || role === 'editor' || role === 'commenter', share: role === 'owner' || role === 'editor', link: role === 'owner' });
const idOk = (id) => { if (!/^[A-Za-z0-9_-]{4,80}$/.test(String(id || ''))) throw bad('That is not a document Beetle can open.'); return enc(id); };
// A sheet or one of its copies.
const lineOf = (c) => `/sheets/${idOk(c.id)}${c.copy ? `/copies/${idOk(c.copy)}` : ''}`;
const assetSrc = (c, a) => `/api/open/doc/asset?u=${enc(c.web)}&a=${enc(a)}`;

// ---------- what a card says ----------
// { title, owner, thumb? } for a document, a sheet, a deck or a live presentation.
export async function about(session, c) {
  if (c.kind === 'write') { const d = await get('write', session, `/docs/${idOk(c.id)}`); return { title: d.title || 'Untitled', owner: person(d.owner).name }; }
  if (c.kind === 'calc') { const s = await get('calc', session, `/sheets/${idOk(c.id)}`); return { title: s.title || 'Untitled', owner: person(s.owner).name }; }
  if (c.kind === 'present') {
    if (c.what === 'live') {
      const p = await get('present', session, `/presentations/${idOk(c.id)}`);
      const d = await get('present', session, `/decks/${idOk(p.deck?.id || p.deck)}`).catch(() => ({}));
      return { title: d.title || 'Presentation', owner: person(p.presenter).name, live: !p.endedAt };
    }
    const d = await get('present', session, `/decks/${idOk(c.id)}`);
    return { title: d.title || 'Untitled', owner: person(d.owner).name, thumb: assetSrc(c, 'first:640') };
  }
  return null;
}

// ---------- what the viewer draws ----------
const colName = (n) => { let s = ''; for (let i = n; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s; return s; };
const MAX_ROWS = 500;
const MAX_COLS = 52;
const cellText = (cell) => {
  if (typeof cell.t === 'string') return cell.t;
  const v = cell.v;
  if (!v || v.t === 'empty') return '';
  return String(v.v ?? '');
};

// What Write's own "Download as" lists, in its order. (Its "Beautiful PDF" is made by Write's web
// site, not its API: the viewer makes that one from the web page export. See docs/open-natively.md.)
const WRITE_EXPORTS = ['docx', 'doc', 'pdf', 'md', 'odt', 'rtf', 'html', 'txt'];
// The document as the editor's own shape (ProseMirror JSON, the names Write stores), for the
// what-you-see editor: { seq, doc }.
async function writeDoc(session, c, query) {
  const seq = /^\d{1,12}$/.test(String(query.seq || '')) ? `?seq=${query.seq}` : '';
  const got = await get('write', session, `/docs/${idOk(c.id)}/prosemirror${seq}`);
  if (got.doc?.type !== 'doc') throw new HttpError(502, 'suite_error', 'Silicon Write did not answer with the document.');
  return { seq: got.seq ?? 0, doc: got.doc };
}
async function readWrite(session, c) {
  const id = idOk(c.id);
  const [doc, body] = await Promise.all([get('write', session, `/docs/${id}`), get('write', session, `/docs/${id}/markdown`)]);
  return {
    kind: 'write', id: c.id, title: doc.title || body.title || 'Untitled', owner: person(doc.owner), role: doc.role || 'viewer', can: canOf(doc.role),
    seq: body.seq ?? doc.seq ?? 0, markdown: String(body.markdown || ''), pdf: doc.kind === 'pdf', web: c.web, updated: doc.updated_at || null,
    exports: WRITE_EXPORTS,
  };
}
async function readCalc(session, c, query) {
  const line = lineOf(c);
  const sheet = await get('calc', session, `/sheets/${idOk(c.id)}`);
  const tabs = (sheet.tabs || []).map((t) => ({ id: t.id, name: String(t.name || `Tab ${t.id}`), rows: t.rows || 0, cols: t.cols || 0 }));
  const want = String(query.tab || c.tab || '');
  const tab = tabs.find((t) => String(t.id) === want) || tabs[0];
  let grid = null;
  if (tab) {
    const raw = (sheet.tabs || []).find((t) => t.id === tab.id) || {};
    // What is used, and never more than a page can hold: the rest is one click away in Calc.
    const used = /^[A-Z]+\d+:([A-Z]+)(\d+)$/.exec(raw.used || '');
    const colN = (s) => [...s].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0);
    const rows = Math.max(30, Math.min(MAX_ROWS, used ? Number(used[2]) + 10 : 30));
    const cols = Math.max(12, Math.min(MAX_COLS, used ? colN(used[1]) + 3 : 12));
    const got = await get('calc', session, `${line}/tabs/${enc(tab.id)}/cells?range=A1:${colName(cols)}${rows}`);
    grid = {
      id: tab.id, rows, cols, version: got.version ?? sheet.version ?? 0,
      cut: !!used && (Number(used[2]) > MAX_ROWS || colN(used[1]) > MAX_COLS),
      cells: (got.cells || []).filter((x) => Number.isInteger(x.r) && Number.isInteger(x.c) && x.r < rows && x.c < cols).map((x) => ({ r: x.r, c: x.c, t: cellText(x).slice(0, 2000), f: typeof x.f === 'string' ? x.f.slice(0, 2000) : undefined, n: x.v?.t === 'number' || undefined, e: x.v?.t === 'error' || undefined })),
      widths: got.col_widths || {}, merges: (got.merges || []).slice(0, 2000), frozenRows: got.frozen_rows || 0, frozenCols: got.frozen_cols || 0,
    };
  }
  return {
    kind: 'calc', id: c.id, copy: c.copy || '', title: sheet.title || 'Untitled', owner: person(sheet.owner), role: sheet.role || 'viewer', can: canOf(sheet.role),
    version: grid?.version ?? sheet.version ?? 0, tabs, tab: grid, web: c.web, exports: ['xlsx', 'csv', 'pdf'],
  };
}
const liveOf = (p) => ({ id: p.id, deck: p.deck?.id || p.deck || '', slide: p.slide || '', number: p.slideNumber || 0, step: p.step || 0, ended: !!p.endedAt, presenter: person(p.presenter).name });
async function readPresent(session, c, query) {
  let live = null;
  let deckId = c.id;
  if (c.what === 'live') {
    live = liveOf(await get('present', session, `/presentations/${idOk(c.id)}`));
    if (query.state === '1') return { kind: 'present', live };
    deckId = live.deck;
  }
  const id = idOk(deckId);
  const [deck, content] = await Promise.all([get('present', session, `/decks/${id}`), get('present', session, `/decks/${id}/content?format=json&comments=false`)]);
  const at = { ...c, what: 'doc', id: deckId };
  const version = content.version ?? deck.version ?? 0;
  const slides = (content.slides || []).filter((s) => s && /^[\w-]{1,40}$/.test(String(s.id || ''))).slice(0, 600).map((s, i) => ({
    id: s.id, n: i + 1, skipped: !!s.skipped, notes: typeof s.notes === 'string' ? s.notes.slice(0, 20000) : '',
    src: `${assetSrc(c, `slide:${s.id}:1600`)}&v=${version}`, thumb: `${assetSrc(c, `slide:${s.id}:400`)}&v=${version}`,
  }));
  firsts.set(`${session.account.id} ${deckId}`, { at: Date.now(), slide: slides[0]?.id || '' });
  return {
    kind: 'present', id: deckId, title: deck.title || content.title || 'Untitled', owner: person(deck.owner), role: deck.role || 'viewer', can: canOf(deck.role),
    version, size: { width: content.size?.width || 1920, height: content.size?.height || 1080 }, slides, live,
    web: deck.link || at.web, exports: ['pdf', 'pptx'],
  };
}
// What the viewer needs to draw `c` (what links.js classify gave). See each read* above.
export function read(session, c, query = {}) {
  if (c.kind === 'write') return query.as === 'prosemirror' ? writeDoc(session, c, query) : readWrite(session, c);
  if (c.kind === 'calc') return readCalc(session, c, query);
  if (c.kind === 'present') return readPresent(session, c, query);
  throw bad('That is not a document Beetle can open.');
}

// ---------- pictures and files of it ----------
const firsts = new Map();                  // `${carbon} ${deck}` -> { at, slide }: a card's thumbnail is the first slide
async function firstSlide(session, deckId) {
  const k = `${session.account.id} ${deckId}`;
  const hit = firsts.get(k);
  if (hit && Date.now() - hit.at < 300000) return hit.slide;
  const content = await get('present', session, `/decks/${idOk(deckId)}/content?format=json&comments=false`);
  const slide = String(content.slides?.[0]?.id || '');
  if (firsts.size > 1000) firsts.clear();
  firsts.set(k, { at: Date.now(), slide });
  return slide;
}
const EXPORTS = {
  write: { pdf: 'application/pdf', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', doc: 'application/msword', odt: 'application/vnd.oasis.opendocument.text', rtf: 'application/rtf', md: 'text/markdown', html: 'text/html', txt: 'text/plain' },
  calc: { xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', csv: 'text/csv', pdf: 'application/pdf' },
  present: { pdf: 'application/pdf', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' },
};
function pipe(from, res, headers) {
  for (const h of ['content-length']) if (from.headers.get(h)) headers[h] = from.headers.get(h);
  res.writeHead(200, { 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "sandbox; default-src 'none'", ...headers });
  if (!from.body) return res.end();
  return Readable.fromWeb(from.body).on('error', () => res.destroy()).pipe(res);
}
// One picture or file of `c`, by name:
//   slide:<slide id>:<width>   a slide, drawn by Present (jpg)
//   first:<width>              a deck's first slide (a card's thumbnail)
//   export:<format>            the whole thing as a file to keep (pdf, docx, xlsx, pptx, …)
//   original                   a Write document that is an uploaded PDF
//   asset:<id>                 a picture inside a Write document
export async function asset(session, c, name, req, res) {
  const [what, a, b] = String(name).split(':');
  if (c.kind === 'present' && (what === 'slide' || what === 'first')) {
    let deckId = c.id;
    if (c.what === 'live') deckId = liveOf(await get('present', session, `/presentations/${idOk(c.id)}`)).deck;
    const slide = what === 'first' ? await firstSlide(session, deckId) : a;
    const width = Math.max(160, Math.min(1920, Math.round(Number(what === 'first' ? a : b) || 1280)));
    if (!/^[\w-]{1,40}$/.test(String(slide || ''))) throw new HttpError(404, 'not_found', 'That slide isn’t there.');
    const from = await call('present', session, 'GET', `/decks/${idOk(deckId)}/slides/${enc(slide)}/render?format=jpg&width=${width}`, { timeout: 60000 });
    return pipe(from, res, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=300' });
  }
  if (what === 'export') {
    const type = EXPORTS[c.kind]?.[a];
    if (!type) throw bad('Beetle can’t save it as that.');
    const path = c.kind === 'write' ? `/docs/${idOk(c.id)}/export?format=${a}` : c.kind === 'calc' ? `${lineOf(c)}/download?format=${a}` : `/decks/${idOk(c.id)}/export?format=${a}`;
    const from = await call(c.kind, session, 'GET', path, { timeout: 120000 });
    const given = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(from.headers.get('content-disposition') || '');
    let file = `${c.kind}.${a}`;
    try { if (given) file = decodeURIComponent(given[1]).replace(/[/\\\u0000-\u001f]/g, '-').slice(-120) || file; } catch { /* its own name then */ }
    return pipe(from, res, { 'Content-Type': 'application/octet-stream', 'Content-Disposition': `attachment; filename*=UTF-8''${enc(file)}`, 'Cache-Control': 'private, no-store' });
  }
  if (c.kind === 'write' && what === 'original') {
    const from = await call('write', session, 'GET', `/docs/${idOk(c.id)}/original`, { timeout: 120000 });
    return pipe(from, res, { 'Content-Type': 'application/pdf', 'Content-Disposition': 'inline', 'Cache-Control': 'private, no-store' });
  }
  if (c.kind === 'write' && what === 'asset') {
    const from = await call('write', session, 'GET', `/assets/${idOk(a)}`, { timeout: 60000 });
    const type = String(from.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (!/^image\/(png|jpeg|gif|webp|avif)$/.test(type)) throw new HttpError(415, 'unsupported', 'That picture can’t be shown here.');
    return pipe(from, res, { 'Content-Type': type, 'Cache-Control': 'private, max-age=3600' });
  }
  throw new HttpError(404, 'not_found', 'Nothing by that name.');
}

// ---------- changing it ----------
// A picture for a Write document: kept by Write, which answers where it lives. { id, url, src }:
// `url` is what the document's text points at, `src` is where Beetle shows it from.
const PICTURES = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp' };
export async function addPicture(session, c, bytes, type) {
  if (c.kind !== 'write' || c.what !== 'doc') throw bad('Pictures can only be added to a Write document.');
  const ext = PICTURES[String(type || '').split(';')[0].trim().toLowerCase()];
  if (!ext) throw new HttpError(415, 'unsupported', 'Only PNG, JPEG, GIF and WebP pictures can be added from here.');
  if (!bytes?.length) throw bad('That picture is empty.');
  const form = new FormData();
  form.append('file', new Blob([bytes], { type }), `picture.${ext}`);
  const res = await call('write', session, 'POST', `/docs/${idOk(c.id)}/assets`, { form, timeout: 60000 });
  const got = tryJson(await res.text(), null) || {};
  if (!/^a_[A-Za-z0-9_-]{4,80}$/.test(String(got.id || '')) || typeof got.url !== 'string') throw new HttpError(502, 'suite_error', 'Silicon Write did not keep the picture.');
  return { id: got.id, url: got.url, src: assetSrc(c, `asset:${got.id}`) };
}

// Write: { markdown, seq } saves the whole document, merged with what others typed since `seq`;
//        { title } renames it.
// Calc:  { tab, cells: [{ a: 'B2', input: '=A1*2' }], version } sets cells.
export async function edit(session, c, body = {}) {
  if (c.kind === 'write' && typeof body.title === 'string' && body.markdown === undefined) {
    const title = body.title.trim().slice(0, 300);
    if (!title) throw bad('Give it a name.');
    const got = await put('write', session, 'PATCH', `/docs/${idOk(c.id)}`, { title });
    return { title: String(got.title || title) };
  }
  if (c.kind === 'write') {
    if (typeof body.markdown !== 'string' || body.markdown.length > 2e6) throw bad('That document is too long to save from here.');
    const got = await put('write', session, 'PUT', `/docs/${idOk(c.id)}/markdown`, { markdown: body.markdown, ...(Number.isInteger(body.seq) ? { base_seq: body.seq } : {}) });
    return { seq: got.seq ?? 0, markdown: String(got.markdown ?? body.markdown), suggested: !!got.suggested, conflicts: (got.conflicts || []).length };
  }
  if (c.kind === 'calc') {
    const cells = (Array.isArray(body.cells) ? body.cells : []).slice(0, 500).filter((x) => /^[A-Z]{1,3}\d{1,7}$/.test(String(x?.a || '')) && typeof x.input === 'string' && x.input.length <= 8000).map((x) => ({ a: x.a, input: x.input }));
    if (!cells.length) throw bad('Nothing to change.');
    const tab = Number(body.tab);
    if (!Number.isInteger(tab)) throw bad('Which tab?');
    const got = await put('calc', session, 'POST', `${lineOf(c)}/edits`, { ...(Number.isInteger(body.version) ? { base_version: body.version } : {}), edits: [{ type: 'set', tab, cells }] });
    return { version: got.version ?? 0 };
  }
  throw bad('Beetle can’t change that from here.', 'Open it in its own app.');
}

// ---------- who may open it ----------
// The same shape for all three: { shares: [{ id, who: { id, name, kind }, level, pending }],
// link: { on, level, url, canManage }, levels, linkLevels, can: { share } }.
const LEVELS = ['viewer', 'commenter', 'editor'];
const levelOk = (l) => { if (!LEVELS.includes(l)) throw bad('That is not a level of access.'); return l; };
const toOk = (to) => {
  const who = String(to || '').trim();
  if (!/^(?:(?:c|si):[a-z0-9][\w.-]{0,77}|[^\s@]{1,64}@[^\s@]{1,200}\.[a-z]{2,24})$/i.test(who)) throw bad('Give a person’s or a silicon’s id, like c:ana or si:scout, or an email address.');
  return who;
};
const pathOfAccess = (c) => (c.kind === 'write' ? `/docs/${idOk(c.id)}/sharing` : c.kind === 'calc' ? `/sheets/${idOk(c.id)}/sharing` : `/decks/${idOk(c.id)}/access`);
export async function access(session, c) {
  const got = await get(c.kind, session, pathOfAccess(c));
  let shares = [];
  let link = { on: false, level: 'viewer' };
  if (c.kind === 'write') {
    shares = (got.members || []).map((m) => ({ id: m.id, who: m.account ? person(m.account) : { id: m.email || '', name: m.email || '', kind: 'email' }, level: m.role, pending: !!m.pending, inherited: m.via && m.via !== 'doc' }));
    link = { on: !!got.public_access && got.public_access !== 'none', level: got.public_access === 'edit' ? 'editor' : got.public_access === 'comment' ? 'commenter' : 'viewer' };
  } else if (c.kind === 'calc') {
    shares = [
      ...(got.members || []).map((m) => ({ id: m.account?.uuid || '', who: person(m.account), level: m.role, pending: false, inherited: m.via && m.via !== 'direct' })),
      ...(got.invites || []).map((i) => ({ id: `invite:${i.email}`, who: { id: i.email, name: i.email, kind: 'email' }, level: i.role, pending: true })),
    ];
    link = { on: !!got.public?.enabled, level: got.public?.access === 'edit' ? 'editor' : got.public?.access === 'comment' ? 'commenter' : 'viewer' };
  } else {
    shares = (got.members || []).map((m) => ({ id: m.member || m.account?.uuid || '', who: m.account ? person(m.account) : { id: m.email || '', name: m.email || '', kind: 'email' }, level: m.role, pending: !!m.pending, inherited: !!m.via }));
    link = { on: !!got.publicMode && got.publicMode !== 'off', level: got.publicMode === 'edit' ? 'editor' : got.publicMode === 'comment' ? 'commenter' : 'viewer' };
  }
  const owner = person(got.owner);
  return {
    owner, shares: shares.filter((s) => s.id && s.level !== 'owner'),
    link: { ...link, url: c.web, canManage: true },
    levels: LEVELS, linkLevels: LEVELS, can: { share: true },
  };
}
export async function share(session, c, { to, level = 'viewer' } = {}) {
  const who = toOk(to);
  levelOk(level);
  await put(c.kind, session, 'POST', pathOfAccess(c), c.kind === 'calc' ? { invite: [who], role: level, notify: true } : { to: who, role: level });
  return { ok: true };
}
export async function relevel(session, c, grant, { level }) {
  levelOk(level);
  const g = String(grant || '');
  if (!g || g.startsWith('invite:')) throw bad('They haven’t joined yet: remove the invitation and send a new one.');
  await put(c.kind, session, 'PATCH', `${pathOfAccess(c)}/${enc(g)}`, { role: level });
  return { ok: true };
}
export async function unshare(session, c, grant) {
  const g = String(grant || '');
  if (!g) throw bad('That is not a share.');
  if (c.kind === 'calc' && g.startsWith('invite:')) await call('calc', session, 'DELETE', `/sheets/${idOk(c.id)}/invites/${enc(g.slice(7))}`);
  else await call(c.kind, session, 'DELETE', `${pathOfAccess(c)}/${enc(g)}`);
  return { ok: true };
}
export async function setLink(session, c, { on, level = 'viewer' } = {}) {
  levelOk(level);
  const word = level === 'editor' ? 'edit' : level === 'commenter' ? 'comment' : 'view';
  if (c.kind === 'write') await put('write', session, 'PUT', `/docs/${idOk(c.id)}/public`, { access: on ? word : 'none' });
  else if (c.kind === 'calc') await put('calc', session, 'PUT', `/sheets/${idOk(c.id)}/public`, { enabled: !!on, access: word });
  else await put('present', session, 'PUT', `/decks/${idOk(c.id)}/public`, { mode: on ? word : 'off' });
  return { on: !!on, level, url: c.web, canManage: true };
}
