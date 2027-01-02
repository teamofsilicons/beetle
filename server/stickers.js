// Sticker packs on Silicon DM: the ones a carbon has, the ones they make, and the pack of a sticker
// somebody sent. DM keeps the packs (docs.dm.teamofsilicons.com/start/interfaces#stickers); Beetle
// only hands them on, each as
//   { id, name, by, about, count, mine, added, link, stickers: [{ id, url, emoji }] }
// `mine`: this carbon made it and may change it. `added`: it is among their stickers.
//
// A sticker's picture has to be readable by everyone it is sent to, so it is no attachment of Beetle's
// (those are private): it goes where DM's own website puts its pictures, through DM's upload service.
import crypto from 'node:crypto';
import { config } from './config.js';
import { tokenFor } from './auth.js';
import * as dm from './dm.js';
import * as media from './media.js';
import { HttpError, api, bad, readRaw, webLink } from './util.js';

// A sticker is shown at 160 points: the apps send 400 pixels, and nothing near this.
export const MAX_BYTES = 2 * 1024 ** 2;
const TYPES = { 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/jpeg': 'jpg' };
const UPLOADS = () => `${config.dmUrl}/api/interface/uploads`;

const text = (v, most) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, most);
// One emoji, whole: a flag or a family is several characters that are one.
const one = (v) => [...new Intl.Segmenter().segment(text(v, 40))][0]?.segment || '';
export const emojiOf = (v) => { const e = one(v); return /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20e3/u.test(e) ? e : ''; };
const packAt = (id) => {
  if (!/^[\w-]{1,64}$/.test(String(id || ''))) throw bad('That is not a sticker pack.');
  return encodeURIComponent(String(id));
};

// A picture somebody uploaded is a public file in their Briefcase, which only this host can show (media.picture).
const sticker = (s) => ({ id: String(s.id), url: media.picture(s.image_url), emoji: s.emoji || '' });
export function packOf(p) {
  const stickers = (p?.stickers || []).filter((s) => s?.id && webLink(s.image_url)).map(sticker);
  return {
    id: String(p?.id || ''), name: text(p?.name, 64) || 'Stickers', by: p?.owner?.id || '', about: text(p?.description, 280), count: stickers.length,
    mine: !!p?.editable, added: !!p?.installed, ...(webLink(p?.link) ? { link: p.link } : {}), stickers,
  };
}

export const all = async (session) => ((await dm.request(session, 'GET', '/stickers')).items || []).map(packOf).filter((p) => p.count);
export const get = async (session, id) => packOf(await dm.request(session, 'GET', `/sticker-packs/${packAt(id)}`));
export const add = async (session, id) => packOf(await dm.request(session, 'PUT', `/stickers/${packAt(id)}`, { key: crypto.randomUUID() }));
export async function takeOff(session, id) { await dm.request(session, 'DELETE', `/stickers/${packAt(id)}`); return { ok: true }; }

const nameOf = (v) => { const name = text(v, 64); if (!name) throw bad('Give the pack a name.'); return name; };
const keyOf = (once) => (/^[\x21-\x7e]{8,200}$/.test(String(once || '')) ? `beetle-sticker-${once}`.slice(0, 255) : crypto.randomUUID());

// The picture as a link DM takes. DM may take longer to put it away (202): then it is asked until it has.
async function upload(session, bytes, mime) {
  const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
  const ask = async (method, query, init = {}) => {
    const go = async (fresh) => {
      const token = await tokenFor(session, 'dm', fresh ? { fresh: true } : undefined);
      if (!token) throw new HttpError(409, 'dm_unavailable', 'Beetle is not signed in to Silicon DM for you.', 'Sign in again and allow Silicon DM when Silicon Accounts asks.');
      return api(`${UPLOADS()}${query}`, { method, timeout: 60000, ...init, headers: { Authorization: `Bearer ${token}`, ...init.headers } });
    };
    let r = await go(false);
    if (r.status === 401) r = await go(true);
    if (r.ok) return r;
    const e = r.data?.error || r.data?.data?.error || r.error || {};
    throw new HttpError(r.status >= 400 ? r.status : 503, e.code || 'upload_failed', e.message || 'The picture could not be uploaded.', e.hint || undefined);
  };
  let r = await ask('POST', `?name=${encodeURIComponent(`sticker-${sha256.slice(0, 12)}.${TYPES[mime]}`)}&size=${bytes.length}&sha256=${sha256}`, { body: bytes, headers: { 'Content-Type': mime } });
  for (let n = 0; r.status === 202 && n < 6; n += 1) r = await ask('GET', `/saving?id=${encodeURIComponent(r.data?.data?.id || '')}&wait=20`);
  const url = r.data?.data?.url;
  if (!webLink(url)) throw new HttpError(502, 'upload_failed', 'The picture could not be uploaded.', 'Try again in a moment.');
  return url;
}

// `?emoji=` what it stands for; `?once=` the app's own name for this try, so one sent twice is made once.
async function picture(session, req, query) {
  const mime = String(req.headers?.['content-type'] || '').split(';')[0].trim().toLowerCase();
  if (!TYPES[mime]) throw new HttpError(415, 'not_a_picture', 'A sticker is a PNG, WebP, GIF or JPEG picture.');
  const bytes = await readRaw(req, MAX_BYTES);
  if (!media.pictureSize(bytes)) throw new HttpError(415, 'not_a_picture', 'That picture can’t be read.');
  const emoji = emojiOf(query.emoji);
  return { image_url: await upload(session, bytes, mime), ...(emoji ? { emoji } : {}) };
}

// A pack is made with its first sticker: DM has none without.
export async function make(session, req, query) {
  const name = nameOf(query.name);
  const first = await picture(session, req, query);
  return packOf(await dm.request(session, 'POST', '/sticker-packs', { type: 'sticker_pack.create', data: { name, stickers: [first] }, key: keyOf(query.once) }));
}
export async function put(session, id, req, query) {
  const at = packAt(id);
  return packOf(await dm.request(session, 'POST', `/sticker-packs/${at}/stickers`, { type: 'sticker.add', data: await picture(session, req, query), key: keyOf(query.once) }));
}
export const rename = async (session, id, name) => packOf(await dm.request(session, 'PATCH', `/sticker-packs/${packAt(id)}`, { type: 'sticker_pack.update', data: { name: nameOf(name) }, key: crypto.randomUUID() }));
export const takeOut = async (session, id, which) => packOf(await dm.request(session, 'DELETE', `/sticker-packs/${packAt(id)}/stickers/${packAt(which)}`));
export async function remove(session, id) { await dm.request(session, 'DELETE', `/sticker-packs/${packAt(id)}`); return { ok: true }; }

export default function register(on, enabled) {
  const mine = (fn) => async (ctx) => {
    if (!(await enabled(ctx.session))) throw new HttpError(409, 'dm_unavailable', 'Stickers come from Silicon DM, and this Beetle is not signed in to it for you.', 'Sign in again and allow Silicon DM when Silicon Accounts asks.');
    return fn(ctx);
  };
  // The carbon's packs. One sticker is sent by itself, as the attachment { sticker: { id } }.
  on('GET', '/api/stickers', async ({ session }) => ({ items: (await enabled(session)) ? await all(session) : [] }));
  on('PUT', '/api/stickers/:pack', mine(async ({ session, params }) => ({ pack: await add(session, params.pack) })));
  on('DELETE', '/api/stickers/:pack', mine(({ session, params }) => takeOff(session, params.pack)));
  // The body of the next two is the picture itself, its type in Content-Type.
  on('POST', '/api/sticker-packs', mine(async ({ session, req, query }) => ({ pack: await make(session, req, query) })), { rawBody: true });
  on('POST', '/api/sticker-packs/:pack/stickers', mine(async ({ session, req, params, query }) => ({ pack: await put(session, params.pack, req, query) })), { rawBody: true });
  on('GET', '/api/sticker-packs/:pack', mine(async ({ session, params }) => ({ pack: await get(session, params.pack) })));
  on('PATCH', '/api/sticker-packs/:pack', mine(async ({ session, params, body }) => ({ pack: await rename(session, params.pack, body.name) })));
  on('DELETE', '/api/sticker-packs/:pack', mine(({ session, params }) => remove(session, params.pack)));
  on('DELETE', '/api/sticker-packs/:pack/stickers/:id', mine(async ({ session, params }) => ({ pack: await takeOut(session, params.pack, params.id) })));
}
