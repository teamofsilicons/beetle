// A thread of messages, as the chat frame shows it.
//
// Two things are threads: the carbon's Silicon DM conversation with one of their silicons
// (dmchat.js adds the model switch and what the silicon is doing), and any other DM conversation:
// with a person, with someone else's silicon, or a group. This file is the part they share, and
// the routes' side of the second kind.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import * as dm from './dm.js';
import * as reactions from './reactions.js';
import * as media from './media.js';
import * as briefcase from './briefcase.js';
import * as social from './social.js';
import * as contacts from './contacts.js';
import { safe } from './records.js';
import * as sandbox from './sandbox.js';
import * as silicons from './silicons.js';
import * as sup from './supervisor.js';
import { HttpError, bad, id, now, readJson, realPhoto, unmark, webLink, writeJson } from './util.js';

const mine = (session, m) => (m.sender?.uuid && m.sender.uuid === session.account.uuid) || m.sender?.id === session.account.id;
const kindOf = (a) => (a?.type === 'silicon' || /^si:/.test(a?.id || '') ? 'silicon' : 'carbon');
const CODE = /^(?:[0-9a-z]{3}|[1-9a-z][0-9a-z]{3,12})$/;          // a DM message code: 000, 00a, 1000
const NONCE = /^[\w-]{8,64}$/;

// The first words of a message, as a quote or a line in the list shows them.
export function snippet(text, n = 160) {
  const s = String(text || '').replace(/\s+/g, ' ').trim();
  return s.length > n ? `${s.slice(0, n - 1)}…` : s;
}

// What a message without words is, in one word.
const LABEL = { gif: 'GIF', image: 'Photo', video: 'Video', audio: 'Audio', link: 'Link' };
export const labelOf = (attachments) => {
  const a = (attachments || [])[0];
  if (!a) return '';
  return a.voice ? 'Voice note' : a.sticker ? a.name : LABEL[a.kind] || 'File';
};

// A quote carries only the links of what was attached, so their kind is read from the link.
function guessLabel(content) {
  const links = Array.isArray(content?.attachments) ? content.attachments : [];
  if (!links.length) return content?.voice_transcript ? 'Voice note' : '';
  const kind = media.kindOfUrl(links[0]);
  return kind === 'audio' ? 'Voice note' : LABEL[kind] || 'File';
}

// What a message answers, as the bubble above it shows it: who said it and how it began. `page`
// holds the messages read with it, where the original says more than DM's quote of it does.
function replyOf(session, r, page) {
  const code = r?.['message-id'];
  if (!code) return null;
  const original = page?.get(code) || null;
  const content = r.content || null;
  const gone = !content || !!original?.deleted_at;
  const who = r.sender || original?.sender || {};
  const words = kindOf(who) === 'silicon' ? unmark(content?.message) : content?.message;
  const text = gone ? '' : snippet(words) || (original ? labelOf(media.fromDm(original)) : guessLabel(content));
  return { id: `dm-${code}`, code, from: { id: who.id || '', name: contacts.nameOf(session, who) || who.display_name || who.id || '', kind: kindOf(who) }, text, gone };
}

// A message pinned for everyone in its chat: { by, at }, else null. Silicon DM says when it was
// pinned and not who by, so `by` is null until it does.
const pinnedOf = (m) => (m.pinned ? { by: m.pinned_by?.id ? { id: m.pinned_by.id, name: m.pinned_by.display_name || m.pinned_by.id } : null, at: m.pinned_at || null } : null);

// Where one of the carbon's own messages has got to: sent, on their devices, or read.
const receiptsOf = (m) => ({
  status: m.read_at ? 'read' : m.delivered_at ? 'delivered' : 'sent',
  ...(m.delivered_at ? { delivered_at: m.delivered_at } : {}),
  ...(m.read_at ? { read_at: m.read_at } : {}),
});
const nonceOf = (m) => {
  const v = m.metadata?.beetle?.nonce;
  return typeof v === 'string' && NONCE.test(v) ? v : '';
};
export const cleanNonce = (v) => (typeof v === 'string' && NONCE.test(v) ? v : '');
// A message passed on from another chat says so, and whether a silicon wrote it (its words are
// Markdown then, whoever passed it on).
const forwardedOf = (m) => {
  const f = m.metadata?.beetle?.forwarded;
  return f && typeof f === 'object' ? { silicon: f.silicon === true } : null;
};
// Whether the carbon looks after the silicon that sent a message: they may delete it then.
const custody = new Map();                // carbon id -> { at, ids }
function looksAfter(session, sender) {
  if (kindOf(sender) !== 'silicon' || !sender?.id) return false;
  let c = custody.get(session.account.id);
  if (!c || Date.now() - c.at > 15000) {
    c = { at: Date.now(), ids: new Set(silicons.mine(session).map((s) => s.id)) };
    custody.set(session.account.id, c);
  }
  return c.ids.has(sender.id);
}

// A DM message as a chat entry. `silicon` marks a chat with one of the carbon's own silicons,
// where the other side is shown as the silicon and Beetle's own /model lines are left out.
export function entryOf(session, m, { silicon = false, page = null } = {}) {
  if (m.deleted_at || (m.message == null && !m.attachments?.length && !m.speech)) return null;
  const own = mine(session, m);
  if (silicon && own && /^\/model\s+\S+\s*$/.test(m.message || '')) return null;      // sent for the model picker
  const attachments = media.fromDm(m);
  const text = m.message || '';
  if (!text && !attachments.length) return null;
  const pfp = webLink(m.sender?.pfp_url) ? realPhoto(m.sender.pfp_url) : null;
  const reply = replyOf(session, m.reply, page);
  const nonce = nonceOf(m);
  const forwarded = forwardedOf(m);
  return {
    id: `dm-${m['message-id']}`, code: m['message-id'], role: own ? 'user' : silicon ? 'silicon' : 'other', text, at: m.created_at, steps: [],
    from: { id: m.sender?.id || '', name: contacts.nameOf(session, m.sender) || m.sender?.display_name || m.sender?.id || '', pfp, kind: kindOf(m.sender) },
    pinned: pinnedOf(m),
    ...(attachments.length ? { attachments } : {}),
    ...(m.updated_at && m.history?.length ? { edited: true, edited_at: m.updated_at } : {}),
    ...(reply ? { reply } : {}),
    ...(forwarded ? { forwarded } : {}),
    ...(own || looksAfter(session, m.sender) ? { deletable: true } : {}),
    ...(own ? receiptsOf(m) : {}),
    ...(nonce ? { nonce } : {}),
    ...(m.reactions?.length ? { reactions: reactionsOf(session, m) } : {}),
    // The sender's custom emoji its words name as ":name:", with their pictures: shown in their place.
    ...(m.custom_emojis?.length ? { emojis: m.custom_emojis.filter((x) => x?.name && webLink(x.image_url)).slice(0, 50).map((x) => ({ name: String(x.name), image: x.image_url })) } : {}),
  };
}

// The reactions a DM message carries, as a chat shows them: [{ emoji, count, mine, names, image? }],
// the first given first. `image` is a custom emoji's picture (its `emoji` is then ":name:").
// `who` says who gave each, earliest first, with their face: [{ id, name, kind, uuid, pfp, seed?, me? }].
export function reactionsOf(session, m) {
  return (Array.isArray(m?.reactions) ? m.reactions : []).filter((r) => r?.emoji).map((r) => {
    const who = Array.isArray(r.accounts) ? r.accounts : [];
    const me = (a) => (a?.uuid && a.uuid === session.account.uuid) || a?.id === session.account.id;
    return {
      emoji: String(r.emoji), count: Number(r.count) || who.length || 1, mine: who.some(me),
      names: who.map((a) => (me(a) ? 'You' : contacts.nameOf(session, a) || a?.display_name || a?.id || '')).filter(Boolean),
      who: who.filter((a) => a?.id).slice(0, 50).map((a) => reactorOf(a, me(a), contacts.nameOf(session, a))),
      ...(webLink(r.image_url) ? { image: r.image_url } : {}),
    };
  });
}
// One who reacted, with the face the chat shows for them (a silicon here that Beetle drew: its seed).
function reactorOf(a, me, saved = '') {
  const out = { id: a.id, name: saved || a.display_name || a.id, kind: kindOf(a), uuid: a.uuid || null, pfp: webLink(a.pfp_url) ? realPhoto(a.pfp_url) : null, ...(me ? { me: true } : {}) };
  if (out.kind !== 'silicon') return out;
  try {
    const handle = String(a.id).replace(/^si:/, '');
    if (silicons.exists(handle)) { const spec = silicons.load(handle); Object.assign(out, { uuid: spec.uuid || out.uuid }, silicons.faceOf(spec)); }
  } catch { /* not on this host */ }
  return out;
}

// The receipt of one of the carbon's own messages, once it has one: { id, status, at }.
export function receiptOf(session, m) {
  if (!m?.['message-id'] || !mine(session, m)) return null;
  const status = m.read_at ? 'read' : m.delivered_at ? 'delivered' : null;
  return status ? { id: `dm-${m['message-id']}`, status, at: m.read_at || m.delivered_at } : null;
}

// Receipts only move forward: a "delivered" that arrives after "read" is not passed on.
const RANK = { sent: 0, delivered: 1, read: 2 };
export function forward(told, id, status) {
  if ((RANK[told.get(id)] ?? -1) >= RANK[status]) return false;
  told.set(id, status);
  if (told.size > 500) told.delete(told.keys().next().value);
  return true;
}

// What changed about one message since it was last shown: { entry, changed } to show,
// { gone, id } to take away, or null when there is nothing new. `seen` remembers what was shown.
export function compare(seen, session, m, opts) {
  const code = m['message-id'];
  const entry = entryOf(session, m, opts);
  const was = seen.get(code);
  if (!entry) {
    seen.set(code, '');
    if (was === '') return null;
    return m.deleted_at || was ? { gone: true, id: `dm-${code}` } : null;
  }
  const is = JSON.stringify([entry.text, entry.attachments || null, entry.reply || null, entry.pinned?.at || !!entry.pinned]);
  if (was === is) return null;
  seen.set(code, is);
  if (seen.size > 500) seen.delete(seen.keys().next().value);
  return { entry, changed: was !== undefined || !!entry.edited };
}

// What a message is made of, checked. Text may be empty when something is attached.
export function contentOf(session, text, attachments, scope) {
  text = String(text || '').trim();
  if (text.length > 40000) throw new HttpError(400, 'too_long', 'That message is too long (40,000 characters at most).');
  const got = media.accept(attachments, session, scope);
  if (got.sticker && (text || got.files.length || got.gif)) throw new HttpError(400, 'sticker_alone', 'A sticker is sent by itself.');
  if (!text && !got.files.length && !got.gif && !got.sticker) throw new HttpError(400, 'empty', 'Write something first.');
  return { text, ...got };
}

const reading = new Map();                // conversation -> the newest message already marked read
export function markRead(session, conversation, entries) {
  const last = [...entries].reverse().find((e) => e.role !== 'user' && e.code);
  const key = `${session.account.id}|${conversation}`;
  if (!last || reading.get(key) === last.code) return;
  reading.set(key, last.code);
  dm.markRead(session, conversation, last.code).catch(() => { reading.delete(key); });
}

// `peek` reads without marking anything read: a chat read ahead, or read again in the background,
// has not been seen yet. Looking at a chat (the feed's focus) is what marks it read.
// A chat's newest hundred messages, oldest first, or with `before` (the `older` of the page after
// it) the hundred before those: { entries, older }. `older` is null at the chat's start. Reading
// an older page marks nothing read.
export async function historyPage(session, conversation, opts, { peek = false, before = '' } = {}) {
  before = cursorOf(before);
  const { items: page, next } = await dm.page(session, conversation, { limit: 100, cursor: before });
  const byCode = new Map(page.map((m) => [m['message-id'], m]));
  const entries = page.map((m) => entryOf(session, m, { ...opts, page: byCode })).filter(Boolean).reverse();
  if (!peek && !before) markRead(session, conversation, entries);
  return { entries, older: next || null };
}
export const history = async (session, conversation, opts, how) => (await historyPage(session, conversation, opts, how)).entries;
export const cursorOf = (v) => {
  v = String(v ?? '');
  if (v.length > 1000 || /[\s\x00-\x1f]/.test(v)) throw bad('That place in the chat can’t be found.');
  return v;
};

// A reply names the message it answers by its entry id, which over DM is "dm-<code>".
function dmReply(replyTo) {
  if (replyTo == null || replyTo === '') return null;
  const code = /^dm-(.+)$/.exec(String(replyTo))?.[1];
  if (!code || !CODE.test(code)) throw bad('That message can’t be answered here.');
  return { 'message-id': code };
}

// One private copy per signed-in account and conversation. Only sealed uploads and GIFs leave
// a device. In particular a path on one phone must never become an upload on another.
function draftContent(session, scope, draft, change) {
  const { text = '', replyTo, replyFrom, replyText, attachments = [] } = draft || {};
  if (draft != null && (typeof draft !== 'object' || Array.isArray(draft)) ||
      typeof text !== 'string' || text.length > 500000 || !Array.isArray(attachments) || attachments.length > media.MAX_ATTACHMENTS) throw bad('Invalid draft.');
  const { files, gif } = media.accept(attachments, session, scope);
  if (files.length + Number(!!gif) !== attachments.length ||
      files.some((p) => p.k === 'local' || !p.scope || p.scope !== scope || p.c !== (session.account.uuid || session.account.id))) throw bad('A draft file has not finished uploading here.');
  const reply = dmReply(replyTo);
  const meta = { change, refs: files.map(media.seal) };
  if (reply) {
    meta.replyFrom = String(replyFrom || '').slice(0, 300);
    meta.replyText = String(replyText || '').slice(0, 500);
  }
  return { message_content: text, ...media.forDm({ files, gif }), metadata: { beetleDraft: meta },
    ...(reply ? { reply_to_message_id: reply['message-id'] } : {}) };
}

// DM can restart the version at one after a delete. Identify the particular write too.
const draftVersion = (raw) => raw ? hashed(raw.version, raw.updated_at, raw.metadata?.beetleDraft?.change) : '';

export function draftSummary(raw) {
  const text = snippet(raw?.message_content) || (raw?.voice ? 'Voice note' : raw?.gif ? 'GIF'
    : raw?.attachments?.length ? snippet(raw.attachments[0].name) || 'Attachment' : raw?.reply_to_message_id ? 'Reply' : '');
  return { number: raw?.version || 0, draftVersion: draftVersion(raw), draftPreview: text || null };
}

function draftView(session, scope, raw) {
  if (raw === null) return { version: '', draft: null };
  if (!Number.isSafeInteger(raw?.version) || raw.version < 1 || typeof raw.message_content !== 'string' && raw.message_content != null) {
    throw new HttpError(502, 'invalid_draft', 'Silicon DM did not return a draft.');
  }
  const meta = raw.metadata?.beetleDraft;
  const version = draftVersion(raw);
  const text = raw.message_content ?? '';
  const reply = raw.reply_to_message_id;
  const uploads = [...(raw.attachments || []), ...(raw.voice ? [raw.voice] : [])];
  if (uploads.length + Number(!!raw.gif) > media.MAX_ATTACHMENTS || (reply && !CODE.test(reply))) {
    throw new HttpError(409, 'unsupported_draft', 'Open this draft in Silicon DM to see all of it.');
  }
  const attachments = [];
  for (const ref of Array.isArray(meta?.refs) ? meta.refs.slice(0, media.MAX_ATTACHMENTS) : []) {
    // Another host or another route to this DM may have sealed it. Use only DM's link
    // below in that case, never the original file's access grant.
    let p;
    try { p = media.unseal(ref); } catch { continue; }
    if (!['briefcase', 'dm'].includes(p.k) || p.scope !== scope || p.c !== (session.account.uuid || session.account.id)) continue;
    const i = uploads.findIndex((a) => (a.permanent_url || a.url) === p.u);
    if (i < 0) continue;
    uploads.splice(i, 1);
    attachments.push(media.attachmentOf(p));
  }
  // A draft made in DM itself carries ordinary HTTPS links, never permission to grant Briefcase access.
  for (const a of uploads) {
    const u = a.permanent_url || a.url;
    if (!webLink(u)) throw bad('Invalid draft attachment.');
    const p = { k: 'dm', scope, c: session.account.uuid || session.account.id, u, n: a.name || 'file', m: media.mimeOf(a.name, a.content_type), s: a.size };
    if (a === raw.voice) Object.assign(p, { v: 1, d: a.duration_milliseconds, t: raw.voice_transcript || '' });
    attachments.push(media.attachmentOf(p));
  }
  if (raw.gif) {
    const { gif } = media.accept([{ gif: raw.gif }], session, scope);
    if (!gif) throw bad('Invalid draft GIF.');
    attachments.push({ kind: 'gif', name: gif.title || 'GIF', url: gif.url, preview: gif.preview_url || gif.url, gif, ...dm.sizeOf(gif) });
  }
  return { version, draft: text || reply || attachments.length ? { text, attachments,
    ...(reply ? { replyTo: `dm-${reply}`, replyFrom: String(meta?.replyFrom || ''), replyText: String(meta?.replyText || '') } : {}) } : null };
}

export async function syncDraft(session, conversation, scope, body, remember) {
  const raw = await dm.draft(session, conversation);
  const current = draftView(session, scope, raw);
  if (body != null && (!cleanNonce(body.change) || typeof body.version !== 'string' || !Object.hasOwn(body, 'draft'))) throw bad('Invalid draft change.');
  const savedChange = raw?.metadata?.beetleDraft?.change;
  const repeated = body && savedChange === body.change;
  // The previous upload may have committed after the device lost its connection.
  const follows = body && cleanNonce(body.previousChange) && savedChange === body.previousChange;
  const conflict = body && !repeated && !follows && body.version !== current.version && current.draft;
  if (!body || repeated || conflict || (!body.draft && !current.draft)) {
    remember(raw);
    return conflict ? { ...current, conflict: true } : current;
  }
  const data = draftContent(session, scope, body.draft, body.change);
  try {
    const saved = await dm.putDraft(session, conversation, raw?.version || 0, data);
    const view = draftView(session, scope, saved);
    remember(saved);
    return view;
  } catch (e) {
    if (e.status !== 409) throw e;
    const latest = await dm.draft(session, conversation);
    const view = draftView(session, scope, latest);
    remember(latest);
    return latest?.metadata?.beetleDraft?.change === body.change ? view : { ...view, conflict: true };
  }
}

// The same nonce always makes the same key, so a send that is tried again never arrives twice.
const sendKey = (session, conversation, nonce) => (nonce
  ? `beetle-${crypto.createHash('sha256').update(`${session.account.id}|${conversation}|${nonce}`).digest('hex').slice(0, 40)}`
  : `beetle-${id(12)}`);
// A send tried again while the first is still on its way (a page refreshed mid-send, then Retry) waits
// for that one rather than racing it to DM.
const onTheWay = new Map();               // send key -> the send DM has not answered yet

// Uploading a draft does not grant anyone access. At Send, use the reachable silicon or DM's
// current members. Repeating the send reuses each file's invitation, even after a partial failure.
async function shareFiles(session, files, target, conversation) {
  if (!files.length) return;
  const people = target ? [{ id: target }] : social.recipients(await social.chatInfo(session, conversation));
  for (const { i } of files) {
    for (const { id: to } of people) {
      const grant = await briefcase.share(session, i, { to, requestKey: `beetle-file-${hashed(i, to)}` });
      if (grant.pending && !(await briefcase.access(session, i)).shares.some((g) => !g.pending && g.who.id === to)) {
        throw new HttpError(409, 'share_pending', `${to} needs to accept the file in Briefcase. Retry sending after they accept.`);
      }
    }
  }
}

async function sendMessage(session, conversation, data, key, opts, files) {
  if (files.length) {
    await shareFiles(session, files, opts?.target, conversation);
    data.metadata ||= { beetle: {} };
    data.metadata.beetle.uploads = media.seal({ chat: conversation, owner: session.account.uuid || session.account.id, files });
  }
  return dm.send(session, conversation, data, key);
}

// `replyTo` is the entry id of the message answered; `nonce` is the page's own name for this send,
// echoed back (and kept with the message on DM) so its waiting bubble can be swapped for the real one.
export async function say(session, conversation, { text, attachments, replyTo, nonce }, opts) {
  const content = contentOf(session, text, attachments, opts?.target || `chat:${conversation}`);
  const reply = dmReply(replyTo);
  const once = cleanNonce(nonce);
  const data = { ...(content.sticker ? {} : { message: content.text }), ...media.forDm(content), ...(reply ? { reply } : {}), ...(once ? { metadata: { beetle: { nonce: once } } } : {}) };
  const key = sendKey(session, conversation, once);
  let going = once ? onTheWay.get(key) : null;
  if (!going) {
    const files = content.files.filter((p) => p.k === 'briefcase').map(({ i, u }) => ({ i, u }));
    going = sendMessage(session, conversation, data, key, opts, files);
    if (once) {
      onTheWay.set(key, going);
      const done = () => { if (onTheWay.get(key) === going) onTheWay.delete(key); };
      going.then(done, done);
    }
  }
  const sent = await going;
  const entry = (sent && sent['message-id'] ? entryOf(session, sent, opts) : null) || { id: `dm-sent-${id(6)}`, role: 'user', text: content.text, at: now(), steps: [], status: 'sent' };
  return once ? { ...entry, nonce: once } : entry;
}

// ---------- one message: passed on, changed, deleted, looked into ----------

const codeOf = (code) => {
  code = String(code || '').replace(/^dm-/, '');
  if (!CODE.test(code)) throw bad('That message can’t be found here.');
  return code;
};
const hashed = (...parts) => crypto.createHash('sha256').update(parts.join('|')).digest('hex').slice(0, 40);

// What a message is made of, in the shape DM takes to send it again: its words, files, voice note
// and GIF. A Briefcase link can require a separate grant.
export function carry(m) {
  if (m.sticker?.id) return { sticker: { id: m.sticker.id } };
  const data = { message: m.message || '' };
  const files = (Array.isArray(m.attachment_details) ? m.attachment_details : []).filter((d) => d.kind === 'attachment' && webLink(d.url));
  // How it is laid out goes with it: an edit or a forward that left it out would lose it.
  const layout = (d) => ({ ...(d.width > 0 && d.height > 0 ? { width: d.width, height: d.height } : {}), ...(d.duration_milliseconds > 0 ? { duration_milliseconds: d.duration_milliseconds } : {}) });
  if (files.length) data.attachments = files.map((d) => (d.name || d.width || d.duration_milliseconds ? { permanent_url: d.url, ...(d.name ? { name: d.name } : {}), ...(d.content_type ? { content_type: d.content_type } : {}), ...(Number.isInteger(d.size) ? { size: d.size } : {}), ...layout(d) } : d.url));
  const v = m.voice;
  if (v && webLink(v.permanent_url || v.url) && v.duration_milliseconds) {
    data.voice = { permanent_url: v.permanent_url || v.url, ...(v.name ? { name: v.name } : {}), ...(v.content_type ? { content_type: v.content_type } : {}), ...(Number.isInteger(v.size) ? { size: v.size } : {}), duration_milliseconds: v.duration_milliseconds };
    data.voice_transcript = m.voice_transcript || null;
  } else if (!data.message && m.speech && m.voice_transcript) data.message = m.voice_transcript;      // spoken in the sender's voice: its words go on
  if (m.gif?.url && m.gif.provider_id) data.gif = { provider_id: m.gif.provider_id, url: m.gif.url, ...(m.gif.preview_url ? { preview_url: m.gif.preview_url } : {}), ...(m.gif.title ? { title: m.gif.title } : {}), ...(m.gif.width > 0 && m.gif.height > 0 ? { width: m.gif.width, height: m.gif.height } : {}) };
  return data;
}
const hasContent = (data) => !!(data.message || data.attachments?.length || data.voice || data.gif || data.sticker);

// The messages `codes` of one conversation, as DM holds them now, oldest first.
async function originals(session, conversation, codes) {
  const list = [...new Set((Array.isArray(codes) ? codes : []).map(codeOf))].slice(0, 30);
  if (!list.length) throw bad('Choose a message first.');
  const got = await Promise.all(list.map((code) => dm.message(session, conversation, code)));
  return got.filter((m) => m && !m.deleted_at).sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
}

// Passes messages on to another conversation, as new messages of the carbon's. `stamp` names this
// forward, so one tried again arrives once. Returns the entries sent, as that chat shows them.
export async function passOn(session, from, codes, to, stamp, opts) {
  const sent = [];
  for (const m of await originals(session, from, codes)) {
    const data = carry(m);
    if (!hasContent(data)) continue;
    const silicon = kindOf(m.sender) === 'silicon' || forwardedOf(m)?.silicon === true;
    data.metadata = { beetle: { forwarded: { silicon } } };
    const links = new Set((data.attachments || []).map((a) => a.permanent_url || a));
    if (data.voice) links.add(data.voice.permanent_url);
    const files = mine(session, m) ? media.uploadsOf(m).filter((p) => links.has(p.u)) : [];
    const got = await sendMessage(session, to, data, `beetle-fwd-${hashed(session.account.id, from, m['message-id'], to, stamp)}`, opts, files);
    const entry = got?.['message-id'] ? entryOf(session, got, opts) : null;
    if (entry) sent.push(entry);
  }
  if (!sent.length) throw bad('There is nothing in that message to forward.');
  return sent;
}

// New words for one of the carbon's own messages. What was attached stays.
export async function edit(session, conversation, code, text, opts) {
  code = codeOf(code);
  text = String(text || '').trim();
  if (text.length > 40000) throw new HttpError(400, 'too_long', 'That message is too long (40,000 characters at most).');
  const m = await dm.message(session, conversation, code);
  if (!mine(session, m)) throw new HttpError(403, 'not_yours', 'Only the one who sent a message can change it.');
  const data = { ...carry(m), message: text, metadata: m.metadata && typeof m.metadata === 'object' ? m.metadata : {} };
  if (m.reply?.['message-id']) data.reply = { 'message-id': m.reply['message-id'] };
  if (!hasContent(data)) throw new HttpError(400, 'empty', 'Write something, or delete the message.');
  const got = await dm.edit(session, conversation, code, data, `beetle-edit-${hashed(session.account.id, conversation, code, text)}`);
  return entryOf(session, got?.['message-id'] ? got : { ...m, message: text, updated_at: now(), history: [...(m.history || []), {}] }, opts);
}

// The carbon's reaction to a message of a chat they are in: an emoji beside any they gave it before
// (`remove`: that one taken back), or none to take all of theirs away. They are Silicon DM's:
// everyone in the chat is handed the message again. A custom emoji (":name:") is the one of that
// name the message already carries (joined with its picture, or `image` when given), else the
// carbon's own of that name.
export async function react(session, conversation, code, emoji, { remove = false, image = '' } = {}) {
  code = codeOf(code);
  emoji = reactions.emojiOf(emoji, { custom: true });
  const mineIn = (r) => (r.accounts || []).some((a) => (a?.uuid && a.uuid === session.account.uuid) || a?.id === session.account.id);
  const custom = reactions.CUSTOM.test(emoji);
  let m;
  try {
    if (emoji && remove) m = await dm.unreact(session, conversation, code, emoji);
    else if (emoji && !custom) m = await dm.react(session, conversation, code, { emoji });
    else {
      m = await dm.message(session, conversation, code);
      if (m?.deleted_at) throw new HttpError(404, 'not_found', 'That message was deleted.');
      if (emoji) {
        const picture = (m.reactions || []).find((r) => r.emoji === emoji)?.image_url || (/^https:\/\//.test(String(image)) ? String(image).slice(0, 2048) : '');
        m = await dm.react(session, conversation, code, { emoji, ...(picture ? { image_url: picture } : {}) });
      } else {
        for (const r of (m.reactions || []).filter(mineIn)) m = (await dm.unreact(session, conversation, code, r.emoji)) || m;
      }
    }
  } catch (e) {
    if (e.code === 'reaction_limit') throw new HttpError(409, e.code, 'That message has all the different reactions it can take. Join one it has.');
    if (e.status === 409) throw new HttpError(404, 'not_found', 'That message was deleted.');
    if (e.status === 404 && custom && !remove) throw new HttpError(404, 'no_such_emoji', `You have no emoji called ${emoji}.`);
    throw e;
  }
  return { ok: true, id: `dm-${code}`, reactions: reactionsOf(session, m) };
}

// The carbon's own custom emoji on Silicon DM, for the picker: [{ emoji: ":name:", name, image }].
export async function customEmoji(session) {
  if (!(await dm.available(session).catch(() => false))) return [];
  return (await dm.emojis(session)).filter((e) => e?.name && webLink(e.image_url)).map((e) => ({ emoji: `:${e.name}:`, name: e.name, image: e.image_url }));
}

// Deletes a message for everyone in the chat. DM says who may: its sender, or the custodian of
// the silicon that sent it. One that is already gone is fine.
export async function remove(session, conversation, code) {
  code = codeOf(code);
  try { await dm.remove(session, conversation, code, `beetle-del-${hashed(session.account.id, conversation, code)}`); } catch (e) {
    if (e.status !== 409 && e.status !== 410) throw e;
  }
  return { ok: true, id: `dm-${code}` };
}

// Pins a message for everyone in the chat, or takes its pin off: { entry }, as it is now. Anyone in
// the chat may. Everyone's open pages are handed the message again, as after an edit.
export async function pin(session, conversation, code, on, opts) {
  code = codeOf(code);
  let m;
  try { m = await (on ? dm.pin : dm.unpin)(session, conversation, code, `beetle-pin-${id(12)}`); } catch (e) {
    if (e.status === 409 || e.status === 410) throw new HttpError(404, 'not_found', 'That message was deleted.');
    throw e;
  }
  if (!m?.['message-id']) m = await dm.message(session, conversation, code);
  const entry = entryOf(session, m, opts);
  if (!entry) throw new HttpError(404, 'not_found', 'That message was deleted.');
  return { entry };
}

// A message as Silicon DM holds it, for "Inspect".
export const raw = async (session, conversation, code) => dm.message(session, conversation, codeOf(code));

// What an edited message said before, as Silicon DM kept it: { versions: [{ text, at, attachments }] },
// the oldest first and what it says now last. `at` is when those words became the message's.
export async function edits(session, conversation, code) {
  const m = await dm.message(session, conversation, codeOf(code));
  if (m.deleted_at) throw new HttpError(404, 'gone', 'That message was deleted.');
  const was = (Array.isArray(m.history) ? m.history : []).slice(-50);
  const one = (v, at) => ({ text: String(v?.message || ''), at: at || null, attachments: Array.isArray(v?.attachments) ? v.attachments.length : 0 });
  return { versions: [...was.map((v, i) => one(v, v?.created_at || (i ? null : m.created_at))), ...(was.length ? [one(m, m.updated_at)] : [one(m, m.created_at)])] };
}

const sleep = (ms) => new Promise((done) => { setTimeout(done, ms); });

// One message of a page of the DM feed. When DM fails to say (not that it is gone), it is asked
// once more a second later with `session`, outside the page's shared read.
export async function messageOf(page, session, cid, code) {
  try { return await page.message(cid, code); } catch (e) {
    if (e.status === 404 || e.status === 410) throw e;
    await sleep(1000);
    return dm.message(session, cid, code);
  }
}

// Follows one conversation on the carbon's shared DM feed (dm.listen) and hands over each new or
// changed message, each one deleted, and the receipts of the carbon's own. `conversation` may be
// a function, for a conversation that is only known once it is opened. Returns the function that stops it.
export function follow(session, conversation, send, opts) {
  let open = true;
  let off = null;
  const seen = new Map();                 // message code -> what was last shown of it
  const reacted = new Map();              // message code -> its reactions as last told
  let newest = '';                        // when the newest message told as new was sent
  const told = new Map();                 // entry id -> the receipt last passed on
  const tell = (event) => { if (open) send(event); };

  async function onPage(cid, page) {
    if (!open) return;
    // The feed lost its place, or DM would not say what came even when asked twice: the thread is read again.
    const again = async () => tell({ type: 'history', ...(await historyPage(session, cid, opts, { peek: true })) });    // { entries, older }
    if (page.reset) return again();
    for (const e of page.events) {
      if (e.conversation_id !== cid || !['message', 'message_status'].includes(e.type) || !e.message_id) continue;
      let m;
      try { m = await messageOf(page, session, cid, e.message_id); } catch (err) {
        if (err.status !== 404 && err.status !== 410) return again();
        tell({ type: 'message.gone', id: `dm-${e.message_id}` });
        continue;
      }
      if (e.type === 'message_status') {
        const r = receiptOf(session, m);
        if (r && forward(told, r.id, r.status)) tell({ type: 'receipt', ...r });
        continue;
      }
      const unseen = !seen.has(e.message_id);
      const got = compare(seen, session, m, opts);
      if (got?.gone) { tell({ type: 'message.gone', id: got.id }); continue; }
      const shown = reactionsOf(session, m);
      const mark = JSON.stringify(shown);
      if (got) {
        // DM hands a message over again when someone reacts to it: one not shown here before is
        // still not a new one when it carries reactions, is pinned, or is older than what came already.
        const again = got.changed || (unseen && (shown.length > 0 || !!m.pinned || (!!newest && String(m.created_at || '') < newest)));
        if (!again && String(m.created_at || '') > newest) newest = String(m.created_at || '');
        reacted.set(e.message_id, mark);
        if (reacted.size > 500) reacted.delete(reacted.keys().next().value);
        tell({ type: 'message', carbon: session.account.id, entry: again ? { ...got.entry, changed: true } : got.entry });
      } else if (seen.get(e.message_id) && reacted.get(e.message_id) !== mark) {     // only its reactions changed
        reacted.set(e.message_id, mark);
        tell({ type: 'reaction', id: `dm-${e.message_id}`, reactions: shown });
      }
    }
    // Nothing is marked read here: a stream can be open while its chat is out of sight. The
    // feed marks read what arrives in the chat a page has on screen (feed.js, focus).
  }

  (async () => {
    let cid = '';
    for (let tries = 0; open && !cid; tries += 1) {
      try {
        cid = typeof conversation === 'function' ? await conversation() : conversation;
      } catch (e) {
        if (e.status === 401 || e.code === 'dm_unavailable') return;       // the sign-in ended
        await sleep(Math.min(60000, 5000 * 2 ** tries));
      }
    }
    if (open && cid) off = dm.listen(session, (page) => onPage(cid, page).catch(() => {}));
  })();
  return () => { open = false; off?.(); };
}

// ---------- chats with people and groups ----------

export const enabled = (session) => dm.available(session);
export const needsDm = () => new HttpError(409, 'dm_unavailable', 'Chats with people go through Silicon DM, and this Beetle is not signed in to it for you.', 'Sign in again and allow Silicon DM when Silicon Accounts asks.');

// ---------- a silicon reached without DM ----------
// Beetle's own channel carries text only. What was attached, and the message a reply answers, are
// kept on this host: the silicon reads where each file is and a quote line, in the message it
// reads, and the carbon is shown the files and the quote themselves.

const chatsDir = path.join(config.dataDir, 'chats');
const notesFile = (handle, carbon) => path.join(chatsDir, handle, `${safe(carbon)}.media.json`);
const pending = new Map();                // "<handle>|<carbon>|<text the silicon reads>" -> what the carbon sees
const sentOnce = new Map();               // "<handle>|<carbon>|<nonce>" -> the send it made, so a retry is answered, not sent again
const dress = (entry, shown) => {
  const attachments = [...(shown.files || []).map(media.attachmentOf), ...(shown.gif ? [{ kind: 'gif', url: shown.gif.url, preview: shown.gif.preview_url || shown.gif.url, name: shown.gif.title || 'GIF' }] : [])];
  return { ...entry, text: shown.text, ...(attachments.length ? { attachments } : {}), ...(shown.reply ? { reply: shown.reply } : {}) };
};

// A message to a silicon on this channel is read once the silicon has answered after it. A run
// that only failed is not an answer.
export const answers = (e) => e?.role === 'silicon' && !(e.error && !e.text);
function withReceipts(entries) {
  let answered = null;
  for (let i = entries.length - 1; i >= 0; i -= 1) {
    const e = entries[i];
    if (answers(e)) answered = e.at || answered;
    else if (e.role === 'user') entries[i] = { ...e, status: answered ? 'read' : 'sent', ...(answered ? { read_at: answered } : {}) };
  }
  return entries;
}

// `before` (an entry's id, the `older` of the page after it) asks for the page before that entry.
const LOCAL_PAGE = 200;
export function localHistory(handle, carbon, before = '') {
  const h = sup.history(handle, carbon, 1e6);
  const end = before ? h.entries.findIndex((e) => e.id === String(before)) : h.entries.length;
  if (end < 0) throw new HttpError(404, 'not_found', 'That place in the chat can’t be found.');
  const start = Math.max(0, end - LOCAL_PAGE);
  const page = h.entries.slice(start, end);
  const notes = readJson(notesFile(handle, carbon), {});
  // Receipts are read through to the chat's end: a message at the end of an older page was answered on the page after it.
  const entries = reactions.dress({ id: carbon }, reactions.localPlace(handle, carbon), withReceipts(h.entries.slice(start)).slice(0, page.length).map((e) => (notes[e.id] ? dress(e, notes[e.id]) : e)));
  const older = start > 0 ? page[0]?.id || null : null;
  return before ? { entries, older } : { ...h, entries, older };
}

// The same on Beetle's own channel: a reaction to one of this chat's messages.
export function localReact(handle, session, entry, emoji, { remove = false } = {}) {
  emoji = reactions.emojiOf(emoji);
  const carbon = session.account.id;
  if (!sup.history(handle, carbon, 1e6).entries.some((e) => e.id === String(entry) && ['user', 'silicon'].includes(e.role))) throw new HttpError(404, 'not_found', 'That message is no longer in this chat.');
  return reactions.set(session.account, reactions.localPlace(handle, carbon), String(entry), emoji, { remove });
}

// The message a reply answers, from this chat's own history.
function localReply(handle, session, replyTo) {
  const carbon = session.account.id;
  const original = sup.history(handle, carbon, 1e6).entries.find((e) => e.id === String(replyTo));
  if (!original || !['user', 'silicon'].includes(original.role)) throw bad('That message is no longer in this chat.');
  const notes = readJson(notesFile(handle, carbon), {});
  const shown = notes[original.id] ? dress(original, notes[original.id]) : original;
  let from = { id: carbon, name: session.account.display_name || carbon, kind: 'carbon' };
  if (original.role === 'silicon') {
    const spec = silicons.load(handle);
    from = { id: spec.id, name: spec.displayName || spec.id, kind: 'silicon' };
  }
  return { id: original.id, code: null, from, text: snippet(original.role === 'silicon' ? unmark(shown.text) : shown.text) || labelOf(shown.attachments), gone: false };
}

export function localSay(handle, session, { text, attachments, replyTo, nonce }, model) {
  const once = cleanNonce(nonce);
  const mark = `${handle}|${session.account.id}|${once}`;
  const prior = once && sentOnce.get(mark);
  if (prior && Date.now() - prior.at < 600000) return prior.sent;
  const sent = sendLocal(handle, session, { text, attachments, replyTo, nonce: once }, model);
  if (once) {
    sentOnce.set(mark, { at: Date.now(), sent });
    sent.catch(() => sentOnce.delete(mark));
    if (sentOnce.size > 300) sentOnce.delete(sentOnce.keys().next().value);
  }
  return sent;
}

async function sendLocal(handle, session, { text, attachments, replyTo, nonce }, model) {
  const target = `si:${handle}`;
  const content = contentOf(session, text, attachments, target);
  if (content.sticker) throw new HttpError(409, 'dm_unavailable', 'Stickers come from Silicon DM, and this chat isn’t on it.');
  const reply = replyTo ? localReply(handle, session, replyTo) : null;
  await shareFiles(session, content.files.filter((p) => p.k === 'briefcase'), target);
  const quote = reply ? `> ${reply.from.name}: ${reply.text}` : '';
  // A walled Home can't read Beetle's uploads: each file is copied into the silicon's own folder.
  const deliver = sandbox.isolated ? async (file, name) => {
    const spec = silicons.load(handle);
    const to = path.join(silicons.homeOf(handle), 'attachments', id(6), path.basename(String(name || 'file')).replace(/^\.+/, '') || 'file');
    await (await sandbox.agent(spec.owner)).writeBytes(to, fs.readFileSync(file), 0o600);
    return to;
  } : null;
  const extra = [await media.forLocal(content, deliver), content.gif ? `[GIF: ${content.gif.title || 'untitled'} ${content.gif.url}]` : ''].filter(Boolean).join('\n');
  const full = [quote, content.text, extra].filter(Boolean).join('\n\n');
  const shown = { text: content.text, files: content.files, gif: content.gif, ...(reply ? { reply } : {}) };
  const key = `${handle}|${session.account.id}|${full}`;
  pending.set(key, { ...shown, nonce });
  try {
    const entry = await sup.say(handle, session.account, full, model);
    if (content.files.length || content.gif || reply) {
      const file = notesFile(handle, session.account.id);
      writeJson(file, { ...readJson(file, {}), [entry.id]: shown });
    }
    return { ...dress(entry, shown), status: 'sent', ...(nonce ? { nonce } : {}) };
  } finally {
    pending.delete(key);
  }
}

// The event of a message just sent, as the carbon should see it.
export function localEvent(handle, event) {
  if (event.type !== 'message' || event.entry?.role !== 'user') return event;
  const shown = pending.get(`${handle}|${event.carbon}|${event.entry.text}`);
  if (!shown) return { ...event, entry: { ...event.entry, status: event.entry.status || 'sent' } };
  const { nonce, ...rest } = shown;
  return { ...event, entry: { ...dress(event.entry, rest), status: 'sent', ...(nonce ? { nonce } : {}) } };
}

// The words of a message as the list of chats shows them.
export const saysOf = (e) => snippet(e.role === 'user' ? e.text : unmark(e.text), 140) || labelOf(e.attachments);
// The newest message of a silicon's chat on this channel, for the list of chats. Read again
// only when the chat's files changed.
const lasts = new Map();                  // chat file -> { stamp, last }
export function localLast(spec, account) {
  const file = path.join(chatsDir, spec.handle, `${safe(account.id)}.jsonl`);
  let stamp;
  try {
    const st = fs.statSync(file);
    const notes = fs.statSync(notesFile(spec.handle, account.id), { throwIfNoEntry: false });
    stamp = `${st.mtimeMs}:${st.size}:${notes?.mtimeMs || 0}`;
  } catch { return null; }
  const hit = lasts.get(file);
  if (hit?.stamp === stamp) return hit.last;
  const e = localHistory(spec.handle, account.id).entries.reverse().find((x) => ['user', 'silicon'].includes(x.role) && (x.text || x.attachments?.length));
  const own = e?.role === 'user';
  const last = e ? {
    text: saysOf(e), at: e.at || null, mine: own,
    from: own ? { id: account.id, name: account.display_name || account.id } : { id: spec.id, name: spec.displayName || spec.id },
    status: own ? e.status || 'sent' : null,
  } : null;
  lasts.set(file, { stamp, last });
  return last;
}
