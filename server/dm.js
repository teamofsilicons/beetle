// Messages go through Silicon DM. In Interface mode Silicon Accounts issues the carbon an access
// token for the `dm` app, and DM's API takes it as it is: Beetle's chat is then the carbon's own
// DM conversation, the same one they see in every other DM client. Files are Briefcase links.
// GIFs and voice transcripts come from DM.
// Contract 4: https://docs.dm.teamofsilicons.com/reference/api/

import { config } from './config.js';
import { tokenFor, signedIn } from './auth.js';
import { HttpError, api, linkNow, tryJson, webLink } from './util.js';

const HEADERS = { 'x-dm-contract-version': '4' };
const unavailable = () => new HttpError(409, 'dm_unavailable', 'Beetle is not signed in to Silicon DM for you.', 'Sign in again and allow Silicon DM when Silicon Accounts asks.');

// Runs `ask(token)` with the carbon's DM token, once more with a fresh one when it had run out.
async function withToken(session, ask) {
  let token = await tokenFor(session, 'dm');
  if (!token) throw unavailable();
  let r = await ask(token);
  if (r.status === 401) {                                   // the token ran out between refreshes
    token = await tokenFor(session, 'dm', { fresh: true });
    if (token) r = await ask(token);
  }
  return r;
}

async function dm(session, method, path, { type, data, key, timeout, version } = {}) {
  const r = await withToken(session, (token) => api(`${config.dmApiUrl}${path}`, {
    method, timeout,
    json: type ? { type, data } : undefined,
    headers: { Authorization: `Bearer ${token}`, ...HEADERS, ...(key ? { 'Idempotency-Key': key } : {}), ...(version != null ? { 'If-Match': String(version) } : {}) },
  }));
  if (!r.ok) {
    const e = r.data?.data?.error || r.error || {};
    throw new HttpError(r.status || 503, e.code || 'dm_error', e.message || 'Silicon DM did not answer.', e.hint || undefined);
  }
  return r.data && typeof r.data === 'object' && 'data' in r.data ? r.data.data : r.data;
}

// The raw call, for anything DM offers that has no function here yet.
export const request = dm;

const at = (conversation) => `/conversations/${encodeURIComponent(String(conversation))}`;

// Whether the sign-in uses DM. One that carries a DM token does, even while that token can't be
// refreshed (Silicon Accounts slow or away at its 20-minute refresh): DM is late then, not gone.
const carries = (session) => !!(session.mode === 'dev' ? config.devAppTokens.dm : session.tokens?.apps?.dm?.access_token);
export const available = async (session) => carries(session) || !!(await tokenFor(session, 'dm').catch(() => null));

// The direct conversation with one account. DM returns the existing one when there is one.
export const open = (session, account, key) => dm(session, 'POST', '/conversations', { type: 'create_conversation', data: { participant_ids: [account] }, key });

export const conversation = (session, id) => dm(session, 'GET', at(id));

export async function draft(session, conversation) {
  try { return await dm(session, 'GET', `${at(conversation)}/draft`); }
  catch (e) { if (e.status === 404) return null; throw e; }
}

// DM's DELETE is unconditional. Clearing with an empty, versioned PUT protects edits on other devices.
export const putDraft = (session, conversation, version, data) =>
  dm(session, 'PUT', `${at(conversation)}/draft`, { type: 'put_draft', version, data });

// Newest first, as DM returns them.
export const messages = async (session, conversation, limit = 100) => (await dm(session, 'GET', `${at(conversation)}/messages?limit=${limit}`)).items || [];

// One page of a conversation's messages, newest first: { items, next }. `next` is the cursor that
// asks for the page before it (older), or null at the conversation's start.
export async function page(session, conversation, { limit = 100, cursor = '' } = {}) {
  const got = await dm(session, 'GET', `${at(conversation)}/messages?limit=${limit}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`);
  return { items: got?.items || [], next: got?.next_cursor || null };
}

// `content` is the text, or what DM calls a message: { message, attachments, voice, voice_transcript,
// gif, reply: { "message-id" }, metadata }. The same key with the same content never sends twice.
export const send = (session, conversation, content, key) => dm(session, 'POST', `${at(conversation)}/messages`, { type: 'message.create', data: typeof content === 'string' ? { message: content } : content, key });

// One message as it is now: its content, its receipts, or its tombstone.
export const message = (session, conversation, code) => dm(session, 'GET', `${at(conversation)}/messages/${encodeURIComponent(String(code))}`);

// Changes one of the account's own messages: the new content takes the place of the old, which DM
// keeps in the message's `history`. Only the sender may.
export const edit = (session, conversation, code, data, key) => dm(session, 'PATCH', `${at(conversation)}/messages/${encodeURIComponent(String(code))}`, { type: 'message.updated', data, key });

// Deletes a message for everyone: DM keeps an empty tombstone. Only its sender may, or the
// custodian of the silicon that sent it. One already deleted answers 409.
export const remove = (session, conversation, code, key) => dm(session, 'DELETE', `${at(conversation)}/messages/${encodeURIComponent(String(code))}`, { key });

// The account's reaction to a message: `reaction` is { emoji, replace?, image_url? } (replace makes
// it their only one there). Both answer the message as it is afterwards, and DM hands it to
// everyone in the conversation again, as it does an edit.
export const react = (session, conversation, code, reaction) => dm(session, 'PUT', `${at(conversation)}/messages/${encodeURIComponent(String(code))}/reactions`, { type: 'reaction.add', data: reaction });
export const unreact = (session, conversation, code, emoji) => dm(session, 'DELETE', `${at(conversation)}/messages/${encodeURIComponent(String(code))}/reactions?emoji=${encodeURIComponent(String(emoji))}`);

// A message pinned for everyone in the conversation, or no longer. Anyone in it may. DM answers a
// repeated key with what it answered before and changes nothing, so every press has a key of its own.
const pinAt = (conversation, code) => `${at(conversation)}/messages/${encodeURIComponent(String(code))}/pin`;
export const pin = (session, conversation, code, key) => dm(session, 'PUT', pinAt(conversation, code), { key });
export const unpin = (session, conversation, code, key) => dm(session, 'DELETE', pinAt(conversation, code), { key });

// Pages of messages picked out of the account's conversations, newest first: { items, next }. What is
// pinned in one (newest pin first), what was shared in one (`kind`: all, files, audio or links), and
// the messages with some words in them, in one conversation or in all of them.
async function picked(session, path, params, { cursor = '', limit = 30 } = {}) {
  const q = new URLSearchParams({ ...params, limit: String(limit), ...(cursor ? { cursor } : {}) });
  const got = await dm(session, 'GET', `${path}?${q}`);
  return { items: Array.isArray(got?.items) ? got.items : [], next: got?.next_cursor || null };
}
export const pinned = (session, conversation, how) => picked(session, `${at(conversation)}/pinned-messages`, {}, how);
export const shared = (session, conversation, kind, how) => picked(session, `${at(conversation)}/media`, { kind }, how);
export const search = (session, words, conversation, how) => picked(session, '/search', { q: words, ...(conversation ? { conversation } : {}) }, how);

// The account's saved contacts, a page at a time: { items: [{ account, name, ... }], total }.
export const contacts = (session, offset = 0, limit = 200) => dm(session, 'GET', `/contacts?limit=${limit}&offset=${offset}`);
export const saveContact = (session, data, key) => dm(session, 'POST', '/contacts', { type: 'contact.save', data, key });
export const forgetContact = (session, uuid) => dm(session, 'DELETE', `/contacts/${encodeURIComponent(String(uuid))}`);

// The account's own custom emoji, oldest first: [{ id, name, image_url, created_at }].
export const emojis = async (session) => (await dm(session, 'GET', '/emojis'))?.items || [];

// Everything from others up to one message is read. Receipts never move back, so repeating it is safe.
export const markRead = (session, conversation, upTo) => dm(session, 'POST', `${at(conversation)}/receipts`, { type: 'receipts.read', data: { up_to: String(upTo) } });

// One page of what changed for the account. With a cursor it waits up to `wait` seconds for
// something new; without one it answers at once with a cursor at the head. `conversations` adds
// the events about conversations themselves: made, renamed, left, read elsewhere, invitations.
export function sync(session, cursor, { conversations = false, wait = 25 } = {}) {
  const more = conversations ? '&include=conversations' : '';
  const path = cursor ? `/sync?wait=${wait}&limit=100&cursor=${encodeURIComponent(cursor)}${more}` : `/sync?reset=true${more}`;
  return dm(session, 'GET', path, { timeout: (wait + 15) * 1000 });
}

// The signed-in account as DM knows it, with the photo and name it shared there.
export const me = (session) => dm(session, 'GET', '/me');

// What another account is doing in one conversation: typing, recording a voice note, or nothing.
export const presence = (session, account, conversation) => dm(session, 'GET', `/presence/${encodeURIComponent(String(account))}?conversation=${encodeURIComponent(String(conversation))}`);

// Says what this device is doing, and in which conversation. Null ends it at once.
export const renewPresence = (session, device, { activity = null, conversation } = {}) => dm(session, 'PUT', `/presence/devices/${encodeURIComponent(device)}`, { type: 'renew_presence', data: { activity, ...(conversation ? { conversation_id: String(conversation) } : {}) } });

// ---------- the carbon's DM feed, shared ----------
// Every Beetle page and every open chat of a carbon follows one sync loop: a single long-poll,
// however many listen. It keeps its cursor for half a minute after the last listener leaves, so
// a page that reloads carries on from where it was; then it stops. Each page of events is handed
// to every listener with the reads it needs shared, so a message three listeners want is read once.
//
//   listen(session, fn) -> stop()      `session` may be a function: the sign-in to use now
//   fn({ events, message(cid, code), conversation(cid) })   a page of new events
//   fn({ events: [], reset: true })                         DM lost the place: read everything again
//   fn({ events: [], placed: true })                        a new loop took its first place: it follows DM from now on
//   fn({ events: [], ended: true })                         no sign-in here can read DM any more

const feeds = new Map();                  // carbon id -> { listeners, cursor, ... }
const LINGER = 30000;
const BACKOFF = [1000, 2000, 5000, 10000, 30000, 60000];
const SIGNED_OUT = new Set(['dm_unavailable', 'unauthenticated', 'session_expired']);
const sleep = (ms) => new Promise((done) => { setTimeout(done, ms); });

export function listen(session, fn) {
  const listener = { fn, session };
  const now = signInNow(listener);
  const carbon = now.account.id;
  let feed = feeds.get(carbon);
  if (!feed) {
    feed = { carbon, listeners: new Set(), cursor: '', lost: false, idleSince: 0, last: now, refused: new Set(), seen: new Set(), running: false, placed: false };
    feeds.set(carbon, feed);
  } else if (!feed.running) {
    // It ended for want of a sign-in DM takes, and was kept for those still listening: this one
    // may read it. They missed what came meanwhile, so all read everything again once it has a place.
    feed.refused.clear();
    feed.lost = true;
  }
  feed.listeners.add(listener);
  feed.last = now;
  if (!feed.running) poll(feed);
  return () => {
    if (!feed.listeners.delete(listener) || feed.listeners.size) return;
    feed.idleSince = Date.now();
    if (!feed.running && feeds.get(carbon) === feed) feeds.delete(carbon);    // an ended feed nobody listens to any more
  };
}

// A listener's sign-in: the one it gave, or the one its function names now.
const signInNow = (l) => (typeof l.session === 'function' ? l.session() : l.session);

// The newest sign-in among the listeners that DM still accepts. While nobody listens, the last one used.
function signInOf(feed) {
  const all = [...feed.listeners].map(signInNow).reverse();
  return [...all, feed.last].find((s) => s && !feed.refused.has(s.sid)) || null;
}

// Whether DM refused this sign-in on the carbon's feed: it ended, or may no longer read DM.
export const refused = (session) => !!feeds.get(session.account.id)?.refused.has(session.sid);

async function poll(feed) {
  feed.running = true;
  let failures = 0;
  for (;;) {
    const idle = feed.listeners.size ? 0 : Date.now() - feed.idleSince;
    if (idle >= LINGER) break;
    const session = signInOf(feed);
    if (!session) break;
    feed.last = session;
    try {
      // While nobody listens it only waits out what is left of the half minute.
      const wait = feed.listeners.size ? 25 : Math.max(1, Math.ceil((LINGER - idle) / 1000));
      const page = await sync(session, feed.cursor, { conversations: true, wait });
      failures = 0;
      if (page?.cursor) feed.cursor = page.cursor;
      // The listeners read everything again only once a new place is taken, so nothing that
      // happens after their reading is missed.
      if (feed.lost) { feed.lost = false; feed.placed = true; await hand(feed, session, { events: [], reset: true }); }
      else if (!feed.placed) { feed.placed = true; await hand(feed, session, { events: [], placed: true }); }
      const events = unseen(feed, page?.events);
      if (events.length) await hand(feed, session, { events });
      if (page?.has_more) continue;
    } catch (e) {
      // DM lost the place: a new one is taken at once. A DM that keeps losing it (each time is a
      // hello, and every page reads everything again) is asked again 1, 2, 4 … up to 30 s apart,
      // never after the backoff of an outage before it. A call without a cursor is never told this.
      if (e.code === 'sync_reset_required' && feed.cursor) {
        feed.cursor = '';
        feed.lost = true;
        const gap = Date.now() - (feed.resetAt || 0);
        feed.resets = gap > 60000 ? 0 : (feed.resets || 0) + 1;
        const wait = feed.resets ? Math.min(30000, 1000 * 2 ** (feed.resets - 1)) : 0;
        if (wait) await sleep(wait);
        feed.resetAt = Date.now();
        failures = 0;
        continue;
      }
      if (e.status === 401 || SIGNED_OUT.has(e.code)) {
        feed.refused.add(session.sid);
        // Another of their sign-ins may still read DM. What was read with this one may have been
        // refused too, so the listeners read everything again once the other one has a place.
        if (signInOf(feed)) { feed.lost = true; continue; }
        await hand(feed, session, { events: [], ended: true });
        break;
      }
      // No place yet: what the listeners read when they began may have failed as well, so they read
      // it again once DM answers.
      if (!feed.cursor) feed.lost = true;
      failures += 1;
      await sleep(BACKOFF[Math.min(failures, BACKOFF.length) - 1]);
    }
  }
  feed.running = false;
  // One that ended for want of a sign-in is kept while anyone listens: the next listen() starts it again.
  if (!feed.listeners.size && feeds.get(feed.carbon) === feed) feeds.delete(feed.carbon);
}

// DM may hand an event over twice; each is passed on once.
function unseen(feed, events) {
  const out = [];
  for (const e of Array.isArray(events) ? events : []) {
    if (!e || typeof e !== 'object') continue;
    if (e.event_id) {
      if (feed.seen.has(e.event_id)) continue;
      feed.seen.add(e.event_id);
      if (feed.seen.size > 1000) feed.seen.delete(feed.seen.values().next().value);
    }
    out.push(e);
  }
  return out;
}

// The sign-in a page's reads use: the one its long-poll was made with, which DM just took, while
// it is still signed in; else the newest one still signed in when the read is made.
const reader = (feed, session) => [session, ...[...feed.listeners].map(signInNow).reverse(), feed.last].find((s) => s && !feed.refused.has(s.sid) && signedIn(s)) || session;

async function hand(feed, session, batch) {
  const reads = new Map();
  const once = (key, read) => { if (!reads.has(key)) reads.set(key, read()); return reads.get(key); };
  const page = {
    ...batch,
    message: (cid, code) => once(`m ${cid} ${code}`, () => message(reader(feed, session), cid, code)),
    conversation: (cid) => once(`c ${cid}`, () => conversation(reader(feed, session), cid)),
  };
  await Promise.allSettled([...feed.listeners].map(async (l) => l.fn(page)));
}

// ---------- GIFs ----------

// How big a picture, GIF or video is drawn, when DM says so before it is downloaded: { width, height }
// in pixels, read from the thing itself or from its `dimensions`. Nothing when DM doesn't say.
export function sizeOf(o) {
  const d = o?.dimensions && typeof o.dimensions === 'object' ? o.dimensions : o || {};
  const w = Number(d.width);
  const h = Number(d.height);
  return w > 0 && h > 0 && w < 1e5 && h < 1e5 ? { width: Math.round(w), height: Math.round(h) } : {};
}

// DM searches GIFs itself (it holds the provider's key). No words: what is trending.
export async function gifs(session, q) {
  const words = String(q || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 50);
  const got = await dm(session, 'GET', words ? `/gifs/search?q=${encodeURIComponent(words)}` : '/gifs/trending');
  return (got.items || []).filter((g) => webLink(g.url))
    .map((g) => ({ provider_id: String(g.provider_id), url: g.url, preview_url: webLink(g.preview_url) ? g.preview_url : g.url, title: g.title || '', ...sizeOf(g) }));
}

// The sticker packs the carbon has on Silicon DM, each with its stickers.
export async function stickers(session) {
  const got = await dm(session, 'GET', '/stickers');
  return (got.items || []).map((p) => ({
    id: String(p.id), name: String(p.name || ''),
    stickers: (p.stickers || []).filter((s) => s?.id && webLink(s.image_url)).map((s) => ({ id: String(s.id), url: s.image_url, emoji: s.emoji || '' })),
  })).filter((p) => p.stickers.length);
}

// ---------- speech ----------

// What was said in a recording. Answers an empty transcript when it could not be found out: a
// voice note is still a voice note without its words.
export async function transcribe(session, audio, mime, size) {
  const r = await withToken(session, async (token) => api(`${config.dmApiUrl}/speech/transcriptions`, {
    method: 'POST', body: await audio(), timeout: 5 * 60000,
    headers: { Authorization: `Bearer ${token}`, ...HEADERS, 'Content-Length': String(size), 'Content-Type': mime || 'audio/webm' },
  })).catch(() => null);
  if (!r?.ok) return { transcript: '', error: r?.data?.data?.error?.code || r?.error?.code || 'unavailable' };
  const d = r.data?.data || {};
  return { transcript: String(d.transcript || ''), language: d.language || null, ms: d.duration_milliseconds || null };
}

// Where DM serves a spoken message as audio (WAV).
export const speechUrl = (conversation, messageId) => `${config.dmApiUrl}${at(conversation)}/messages/${encodeURIComponent(String(messageId))}/speech`;

// ---------- files ----------
// DM still serves attachments in older messages and public Briefcase links.
const uploads = `${config.addresses.dm.backend}/api/interface/uploads`;

// A file from a message, as a fetch Response that has not been read yet. `url` is the link the
// message carries, or DM's own address of a spoken message. Range is passed on, so audio seeks.
export async function file(session, link, { range, download } = {}) {
  const url = linkNow(link);               // sealed into an address of Beetle's before DM's own changed
  const own = url.startsWith(`${config.dmApiUrl}/`);
  const target = own ? url : `${uploads}/file?url=${encodeURIComponent(url)}${download ? '&download=1' : ''}`;
  const ask = async (token) => {
    try {
      return await fetch(target, { headers: { Authorization: `Bearer ${token}`, ...HEADERS, ...(range ? { Range: range } : {}) }, signal: AbortSignal.timeout(120000) });
    } catch {
      throw new HttpError(503, 'dm_unreachable', 'Silicon DM could not be reached for that file.');
    }
  };
  const res = await withToken(session, ask);
  if (!res.ok) {
    const body = tryJson(await res.text().catch(() => ''), null);
    const e = body?.error || body?.data?.error || {};
    throw new HttpError(res.status, e.code || 'file_unavailable', e.message || 'That file could not be opened.', e.hint || undefined);
  }
  return res;
}
