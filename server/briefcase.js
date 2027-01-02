// Silicon Briefcase, as the signed-in carbon: their files, what was shared with them, and who may
// open what. Contract 5: https://docs.briefcase.teamofsilicons.com/openapi.yaml
//
// Without the carbon's Briefcase token, only public links can be read.
import './devservices.js';
import crypto from 'node:crypto';
import * as apps from './access.js';
import { TRANSFER_TIMEOUT } from './config.js';
import { HttpError, id, tryJson } from './util.js';

const BASE = (process.env.BRIEFCASE_API_URL || 'https://backend.briefcase.teamofsilicons.com').replace(/\/$/, '');
const API = `${BASE}/api/v1`;
const SITE = (() => { try { return new URL(process.env.BRIEFCASE_WEB_URL || 'https://briefcase.teamofsilicons.com').origin; } catch { return 'https://briefcase.teamofsilicons.com'; } })();
export const sites = { web: SITE, api: BASE };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const enc = encodeURIComponent;
const pathOf = (owner, names) => [owner, ...names].map(enc).join('/');

export const NEEDS_SIGN_IN = 'briefcase_sign_in';
const needsSignIn = (session) => apps.refusal(session, 'briefcase', NEEDS_SIGN_IN);

const tokenOf = (session, fresh = false) => apps.tokenOf(session, 'briefcase', fresh);
// Whether this sign-in can act in the carbon's Briefcase.
export const available = async (session) => apps.granted(session, 'briefcase') === 'allowed' && !!(await tokenOf(session));

// One request. `token`: the carbon's (null asks as nobody). Answers the fetch Response, unread.
async function send(method, url, { token, json, key, range, stream, boundary, plain, redirect = 'follow', timeout = 30000 } = {}) {
  const headers = { Accept: 'application/json', 'User-Agent': 'beetle-interface/0.1', 'Briefcase-Supported-API-Versions': 'v1' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (key) headers['Idempotency-Key'] = key;
  if (range) headers.Range = range;
  if (plain) headers['Accept-Encoding'] = 'identity';        // its length is passed on
  if (json !== undefined) headers['Content-Type'] = 'application/json';
  if (stream) headers['Content-Type'] = `multipart/form-data; boundary=${boundary}`;
  try {
    const body = stream ? { body: stream, duplex: 'half', redirect: 'error' } : { body: JSON.stringify(json), redirect };
    const res = await fetch(url, { method, headers, ...body, signal: AbortSignal.timeout(timeout) });
    apps.answered('briefcase', ![502, 503, 504].includes(res.status));
    return res;
  } catch (e) {
    if (e instanceof HttpError) throw e;
    if (e.cause instanceof HttpError) throw e.cause;
    apps.answered('briefcase', false);
    throw new HttpError(503, 'briefcase_unreachable', 'Silicon Briefcase could not be reached.', 'Try again in a moment.');
  }
}

async function failure(res, session) {
  const body = tryJson(await res.text().catch(() => ''), null);
  const e = body?.error || {};
  const status = res.status;
  if (status === 404) return new HttpError(404, 'not_found', 'This isn’t in Briefcase any more, or it isn’t shared with you.');
  if (status === 401) return needsSignIn(session);
  if (status === 403) return new HttpError(403, e.code || 'forbidden', e.message || 'Briefcase doesn’t let you do that.');
  if (status === 429) return new HttpError(429, e.code || 'rate_limited', e.message || 'Briefcase is busy.', 'Try again later.');
  return new HttpError(status >= 400 && status < 600 ? status : 502, e.code || 'briefcase_error', e.message || 'Silicon Briefcase did not answer.');
}

// A signed-in request: with the carbon's token, once more with a fresh one when it had run out.
// Answers the Response when it is ok; throws what went wrong.
async function asCarbon(session, method, path, opts = {}) {
  let token = await tokenOf(session);
  if (!token) throw needsSignIn(session);
  let res = await send(method, `${API}${path}`, { ...opts, token });
  // The folder lookup refreshes the token before an upload. A live request body can't be replayed.
  if (res.status === 401 && !opts.stream) {
    token = await tokenOf(session, true);
    if (token) res = await send(method, `${API}${path}`, { ...opts, token });
  }
  if (!res.ok) throw await failure(res, session);
  return res;
}
const json = async (res) => (res.status === 204 ? null : tryJson(await res.text(), null));
const key = () => `beetle-${crypto.randomUUID()}`;

// ---------- an entry, as the page gets it ----------

const ownerIn = (url) => { try { return decodeURIComponent(new URL(url).pathname.split('/')[1] || ''); } catch { return ''; } };
// From Briefcase's Entry (signed in) or PublicEntry (anyone with the link).
export function entryOf(e, { open = false, owner = '' } = {}) {
  if (!e || typeof e !== 'object') return null;
  const can = Array.isArray(e.effective_access) ? e.effective_access : open ? ['read'] : [];
  const web = e.permanent_url || (owner && e.path ? `${SITE}/${pathOf(owner, String(e.path).split('/').filter(Boolean)).replace(/%3A/gi, ':')}` : '');
  return {
    id: String(e.id || ''),
    type: (e.type || e.entry_type) === 'folder' ? 'folder' : 'file',
    name: String(e.name || '').slice(0, 300) || 'Untitled',
    path: String(e.path || ''),
    mime: e.content_type || '',
    size: Number.isFinite(e.size) ? e.size : null,
    render: e.render || null,
    web,
    owner: ownerIn(web) || owner || '',           // whose drive it is in: a c: or si: id when the address says
    drive: e.org_id || '',
    updated: e.updated_at || null,
    can: { read: can.includes('read') || open, write: can.includes('write'), update: can.includes('update'), remove: can.includes('delete'), manage: can.includes('manage_permissions') },
    open,                                          // read without a sign-in: it has "anyone with the link" on
    partial: e.visibility === 'traversal',
  };
}

// What names an entry: { entry: <uuid> } or { owner, path: [names] } (what links.js classify gives).
const byId = (t) => UUID.test(String(t?.entry || ''));
const byPath = (t) => !!t?.owner && Array.isArray(t.path);
function check(t) {
  if (!byId(t) && !byPath(t)) throw new HttpError(400, 'invalid_input', 'That is not a Briefcase address.');
  return t;
}

// The entry itself. Signed in: by id or by address. Otherwise, or when the carbon has no grant on it
// but anyone with the link may read it: the public route, by address only.
export async function stat(session, target) {
  check(target);
  let refusal = null;
  if (await available(session)) {
    try {
      const res = await asCarbon(session, 'GET', byId(target) ? `/entries/${enc(target.entry)}` : `/paths/${pathOf(target.owner, target.path)}`);
      const e = await json(res);
      // The top of a drive answers as its folder; a bare PublicEntry (no `type`) came by the public route.
      return entryOf(e, { owner: target.owner, open: !e?.type && !!e?.entry_type });
    } catch (e) {
      if (![403, 404].includes(e.status) || !byPath(target) || !target.path.length) throw e;
      refusal = e;
    }
  }
  if (!byPath(target) || !target.path.length) throw refusal || needsSignIn(session);
  const res = await send('GET', `${API}/public/${pathOf(target.owner, target.path)}?view=metadata`);
  if (!res.ok) {
    if (res.status === 404 && !refusal && !(await available(session))) {
      throw needsSignIn(session);
    }
    throw refusal || await failure(res, session);
  }
  return entryOf(await json(res), { open: true, owner: target.owner });
}

// What a folder holds: { items, next }. `entry` is what stat() answered for it.
export async function list(session, entry, target, cursor = '') {
  const q = cursor ? `&cursor=${enc(cursor)}` : '';
  if (!entry.open) {
    const got = await json(await asCarbon(session, 'GET', `/entries?parent_id=${enc(entry.id)}&limit=100${q}`));
    return { items: (got?.items || []).map((e) => entryOf(e)).filter(Boolean), next: got?.next_cursor || null };
  }
  const owner = entry.owner || target?.owner;
  const names = String(entry.path || '').split('/').filter(Boolean);
  const res = await send('GET', `${API}/public/${pathOf(owner, names)}?view=contents${q}`);
  if (!res.ok) throw await failure(res);
  const got = await json(res);
  return { items: (got?.items || []).map((e) => entryOf(e, { open: true, owner })).filter(Boolean), next: got?.next_cursor || null };
}

// The carbon's own drive and those of the silicons they look after.
export async function drives(session) {
  const got = await json(await asCarbon(session, 'GET', '/drives'));
  return (got?.items || []).map((d) => ({
    id: d.root_id || '', relation: d.relation === 'custodial' ? 'custodial' : 'own', web: d.permanent_url || '',
    owner: { id: d.owner?.id || '', uuid: d.owner?.uuid || '', name: d.owner?.display_name || d.owner?.id || '', kind: d.owner?.kind || '', pfp: d.owner?.pfp_url || null },
  })).filter((d) => d.id);
}

// What others shared with the carbon, newest first.
export async function shared(session, cursor = '') {
  const got = await json(await asCarbon(session, 'GET', `/shared?limit=50${cursor ? `&cursor=${enc(cursor)}` : ''}`));
  return {
    items: (got?.items || []).map((s) => ({ ...entryOf(s.entry), from: s.owner?.display_name || s.owner?.id || '', at: s.shared_at || null })).filter((s) => s.id),
    next: got?.next_cursor || null,
  };
}

export async function search(session, q) {
  const text = String(q || '').trim().slice(0, 200);
  if (!text) return { items: [] };
  const got = await json(await asCarbon(session, 'GET', `/search?q=${enc(text)}&limit=20`));
  return { items: (got?.items || []).map((r) => ({ ...entryOf(r.entry), snippet: (r.snippets || [])[0] || '' })).filter((r) => r.id) };
}

// ---------- the bytes ----------

export const MAX_BYTES = 5 * 1024 ** 4;  // Briefcase's per-file ceiling

// Only the sender's own root. Two files dropped together can both find the folder missing.
async function uploadFolder(session) {
  const owner = session.account.uuid || session.account.id;
  const lookup = async () => json(await asCarbon(session, 'GET', `/paths/${enc(owner)}/beetle`));
  let folder;
  try { folder = await lookup(); } catch (e) {
    if (e.status !== 404) throw e;
    try {
      folder = await json(await asCarbon(session, 'POST', '/entries', { key: key(), json: { name: 'beetle' } }));
    } catch (err) {
      if (err.status !== 409) throw err;
      folder = await lookup();
    }
  }
  if (folder?.type !== 'folder' || !UUID.test(folder.id)) throw new HttpError(409, 'not_folder', 'Briefcase needs a folder called beetle. Rename the file with that name first.');
  // A public or shared parent could expose even an unsent draft.
  const { shares, link } = await access(session, folder.id);
  if (link.effective || shares.length) throw new HttpError(409, 'shared_folder', 'Your beetle folder is shared. Make it private or rename it before attaching files.');
  return folder.id;
}

// Stream one multipart file with backpressure. Reusing a name would replace the bytes behind
// someone else's earlier grant, so only the chat keeps the original display name.
export async function upload(session, chunks, { name, mime }) {
  const parent = await uploadFolder(session);
  const boundary = `beetle-${id(20)}`;
  const filename = `${id(12)}-${name}`;
  async function* form() {
    yield Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="parent_id"\r\n\r\n${parent}\r\n`
      + `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: ${mime}\r\n\r\n`);
    yield* chunks;
    yield Buffer.from(`\r\n--${boundary}--\r\n`);
  }
  const res = await asCarbon(session, 'POST', '/uploads', { key: key(), stream: form(), boundary, timeout: TRANSFER_TIMEOUT });
  const entry = entryOf(await json(res));
  if (entry?.type !== 'file' || !UUID.test(entry.id) || !entry.web || !entry.path.startsWith('beetle/')) {
    throw new HttpError(502, 'upload_failed', 'Briefcase did not return the saved file.');
  }
  return entry;
}

// A file's bytes, as a fetch Response not read yet. `entry` is what stat() answered. Range is
// passed on, so sound and video seek.
export async function bytes(session, entry, { range = '', download = false } = {}) {
  if (entry.type === 'folder') throw new HttpError(400, 'is_folder', 'That is a folder.');
  if (!entry.open) return asCarbon(session, 'GET', `/entries/${enc(entry.id)}/${download ? 'download' : 'content'}`, { range, timeout: TRANSFER_TIMEOUT });
  const names = String(entry.path || '').split('/').filter(Boolean);
  const res = await send('GET', `${API}/public/${pathOf(entry.owner, names)}?view=${download ? 'attachment' : 'inline'}`, { range, timeout: TRANSFER_TIMEOUT });
  if (!res.ok) throw await failure(res, session);
  return res;
}

// The public file a link in a message names (`…/api/v1/public/<owner>/<path>?view=inline`), read as nobody: whoever sent
// the link chose it, so only Briefcase's own public files are read, also after a redirect (an owner whose id changed).
const PUBLIC = `${API}/public/`;
function publicFile(link) {
  let u;
  let names;
  try {
    u = new URL(link);
    if (!u.href.startsWith(PUBLIC) || u.username || u.password) return null;
    names = u.href.slice(PUBLIC.length).split(/[?#]/)[0].split('/').map(decodeURIComponent);
  } catch { return null; }
  if (names.length < 2 || names.some((n) => !n || n === '.' || n === '..' || /[/\\\u0000-\u001f\u007f]/.test(n))) return null;
  if (!['inline', 'attachment'].includes(u.searchParams.get('view') || 'inline')) return null;
  u.search = '?view=inline';
  u.hash = '';
  return u.href;
}
export async function publicBytes(link, { range = '' } = {}) {
  let url = publicFile(link);
  if (!url) throw new HttpError(400, 'invalid_file_link', 'That is not a public file in Briefcase.');
  for (let hop = 0; ; hop += 1) {
    const res = await send('GET', url, { range, plain: true, redirect: 'manual', timeout: TRANSFER_TIMEOUT });
    if (res.ok) return res;
    if (res.status >= 300 && res.status < 400) {
      res.body?.cancel().catch(() => {});
      try { url = publicFile(new URL(res.headers.get('location'), url).href); } catch { url = null; }
      if (url && hop < 3) continue;
      throw new HttpError(502, 'file_moved', 'Briefcase sent that file somewhere Beetle does not follow.', 'Open the file in Briefcase itself.');
    }
    if ([401, 403, 404, 410].includes(res.status)) {
      res.body?.cancel().catch(() => {});
      throw new HttpError(404, 'file_not_shared', 'That file is no longer shared: its link was turned off, or it was deleted.', 'Ask the sender to send it again.');
    }
    const e = await failure(res);
    throw res.status >= 500 ? new HttpError(502, e.code, e.message, 'Try again in a moment.') : e;
  }
}

// The picture Briefcase made of a file (previews.js says when it is worth showing).
export const preview = (session, entry) => asCarbon(session, 'GET', `/entries/${enc(entry.id)}/preview`, { timeout: 8000 });

// ---------- who may open it ----------

const LEVELS = { view: ['read'], edit: ['read', 'update'], add: ['read', 'write'], full: ['read', 'write', 'update'] };
// A share's rights as one word: view, edit (change it), add (put things in a folder), full (both).
export const levelOf = (access) => {
  const a = new Set(access || []);
  return a.has('write') && a.has('update') ? 'full' : a.has('update') ? 'edit' : a.has('write') ? 'add' : 'view';
};
const shareOf = (i) => ({
  id: String(i.id || ''),
  who: { id: i.principal?.public_id || '', uuid: i.principal?.id || '', kind: i.principal?.type || '', name: i.principal?.name || i.principal?.public_id || '' },
  level: levelOf(i.access), expires: i.expires_at || null, pending: !!i.pending_review,
});
const linkOf = (l) => ({ on: !!l?.enabled, effective: !!l?.effective, inherited: !!l?.inherited_from && !l?.enabled, canManage: !!l?.can_manage, url: l?.url || null, expires: l?.expires_at || null });

function entryId(id) {
  if (!UUID.test(String(id || ''))) throw new HttpError(400, 'invalid_input', 'That is not a Briefcase file.');
  return enc(String(id).toLowerCase());
}

// Everyone it is shared with, and its "anyone with the link" setting.
export async function access(session, id) {
  const at = entryId(id);
  const shares = [];
  let cursor = '';
  for (let page = 0; page < 5; page += 1) {
    const got = await json(await asCarbon(session, 'GET', `/entries/${at}/invitations${cursor ? `?cursor=${enc(cursor)}` : ''}`));
    if (!Array.isArray(got?.items)) throw new HttpError(502, 'access_unknown', 'Briefcase could not confirm who has access.');
    shares.push(...got.items.map(shareOf));
    cursor = got.next_cursor || '';
    if (!cursor) break;
  }
  const link = await json(await asCarbon(session, 'GET', `/entries/${at}/link-access`));
  if (typeof link?.effective !== 'boolean') throw new HttpError(502, 'access_unknown', 'Briefcase could not confirm link access.');
  return { shares, link: linkOf(link) };
}

// What was done with it, newest first: { action, metadata, occurred_at }. Who was let in, and taken out again.
export async function log(session, id) {
  const events = [];
  let cursor = '';
  for (let page = 0; page < 10; page += 1) {
    const got = await json(await asCarbon(session, 'GET', `/entries/${entryId(id)}/logs?limit=100${cursor ? `&cursor=${enc(cursor)}` : ''}`));
    if (!Array.isArray(got?.items)) throw new HttpError(502, 'access_unknown', 'Briefcase could not say what was done with that file.');
    events.push(...got.items);
    cursor = got.next_cursor || '';
    if (!cursor) break;
  }
  return events;
}

// Shares it with a carbon or a silicon by id (c:ada, si:scout). `level`: view | edit | add | full.
export async function share(session, id, { to, level = 'view', requestKey = key() } = {}) {
  const who = String(to || '').trim();
  if (!/^(c|si):[a-z0-9][\w.-]{0,77}$/i.test(who)) throw new HttpError(400, 'invalid_input', 'Give a person’s or a silicon’s id, like c:ana or si:scout.');
  if (!LEVELS[level]) throw new HttpError(400, 'invalid_input', 'That is not a level of access.');
  const res = await asCarbon(session, 'POST', `/entries/${entryId(id)}/invitations`, { key: requestKey, json: { principal: { type: who.startsWith('si:') ? 'silicon' : 'carbon', id: who }, access: LEVELS[level], inherit: true } });
  const invitation = await json(res);
  if (!invitation?.id) throw new HttpError(502, 'share_failed', `Briefcase could not confirm access for ${who}.`);
  const grant = shareOf(invitation);
  if (res.status === 202) grant.pending = true;
  return grant;
}

export async function unshare(session, id, grant) {
  if (!UUID.test(String(grant || ''))) throw new HttpError(400, 'invalid_input', 'That is not a share.');
  await asCarbon(session, 'DELETE', `/entries/${entryId(id)}/invitations/${enc(grant)}`, { key: key() });
  return { ok: true };
}

// Briefcase has no way to change a share's level: the new one is made first, then the old one ends,
// so nobody is left without access in between.
export async function relevel(session, id, grant, { to, level }) {
  const made = await share(session, id, { to, level });
  if (made.id && made.id !== grant) await unshare(session, id, grant).catch(() => {});
  return made;
}

// "Anyone with the link": on (for good, or for `minutes`), or off.
export async function setLink(session, id, { on, minutes = 0 } = {}) {
  const body = { enabled: !!on };
  const m = Math.round(Number(minutes) || 0);
  if (on && m > 0) body.expires_in_minutes = Math.min(43200, m);
  return linkOf(await json(await asCarbon(session, 'PUT', `/entries/${entryId(id)}/link-access`, { key: key(), json: body })));
}
