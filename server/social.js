// People, groups and sharing. Nothing here is Beetle's own messaging: chats with people, groups
// and their invitations are Silicon DM's, asked for with the carbon's own DM sign-in. What Beetle
// adds is who a silicon was shared with (its guests) and the links that invite them.
//
//   data/invites.json    invite links and pending email invites, and when each guest got in
//   spec.guests          the carbons a silicon was shared with (silicons.js reads it)
import path from 'node:path';
import { config } from './config.js';
import * as contacts from './contacts.js';
import * as dm from './dm.js';
import { countOf, mayOf, permissionsOf } from './group-people.js';
import * as media from './media.js';
import * as silicons from './silicons.js';
import { isOrg, may, nameOfHome, orgIn, why } from './may.js';
import * as activity from './org-activity.js';
import { choices } from './org-links.js';
import * as orgs from './orgs.js';
import * as people from './people.js';
import { tokenFor } from './auth.js';
import * as guard from './trust-guard.js';
import { HttpError, api, bad, decoded, id, notFound, now, readJson, realPhoto, unmark, webLink, writeJson } from './util.js';

const ID = /^(c|si):[a-z0-9][a-z0-9_.-]{0,62}$/;
const EMAIL = /^[^\s@<>"']{1,64}@[^\s@<>"']{1,180}\.[a-z]{2,24}$/i;
const key = (what) => `beetle-${what}-${id(10)}`;
const at = (cid) => encodeURIComponent(String(cid));
const isGroupId = (cid) => String(cid).startsWith('g:');

// ---------- accounts, as Beetle's pages show them ----------

// A person the carbon saved in their contacts is called what they saved them as.
export const pic = (a) => (/^https?:\/\//.test(a?.pfp_url || '') && !a.photo_id ? realPhoto(a.pfp_url) : null);
export function person(a, session) {
  if (!a) return null;
  const kind = a.type || a.kind || (String(a.id).startsWith('si:') ? 'silicon' : 'carbon');
  const out = { id: a.id, name: contacts.nameOf(session, a) || a.display_name || a.id, pfp: pic(a), kind, ...(a.uuid ? { uuid: a.uuid } : {}) };     // uuid: the same colour in the list and the chat
  if (session && ((a.uuid && a.uuid === session.account.uuid) || a.id === session.account.id)) out.me = true;
  if (a.deleted) out.deleted = true;
  if (a.legacy) out.legacy = true;
  if (a.custodian?.id && /^c:/.test(a.custodian.id)) out.custodian = { id: a.custodian.id, name: a.custodian.display_name || a.custodian.id };
  return out;
}

// ---------- the carbon's own photo ----------
// A sign-in does not always carry the carbon's photo (or even their name). Silicon DM has both,
// from when they signed in there, so it is asked now and then and remembered for the sign-in.
// Asking never holds a page up for long: past 1.5 s the account is answered as it is, and the
// photo is there next time.

const photos = new Map();                 // session id -> { at, pfp, name, asking }
const PHOTO_FRESH = 30 * 60000;
const PHOTO_RETRY = 2 * 60000;
const after = (ms) => new Promise((done) => { setTimeout(done, ms).unref?.(); });

function askPhoto(session, known) {
  known.at = Date.now();
  known.asking = (async () => {
    if (!(await dm.available(session))) return;
    const a = (await dm.me(session))?.account || {};
    known.pfp = pic(a) || known.pfp;
    known.name = String(a.display_name || '').trim() || known.name;
  })().catch(() => { known.at = Date.now() - PHOTO_FRESH + PHOTO_RETRY; })     // DM did not answer: ask again in a while
    .finally(() => { known.asking = null; });
}

export async function withPhoto(session) {
  const account = session.account;
  if (account.pfp_url && account.display_name) return account;
  let known = photos.get(session.sid);
  if (!known) {
    known = { at: 0, pfp: null, name: '', asking: null };
    photos.set(session.sid, known);
    if (photos.size > 2000) photos.delete(photos.keys().next().value);      // the oldest sign-ins are asked again if they come back
  }
  if (!known.asking && Date.now() - known.at > PHOTO_FRESH) askPhoto(session, known);
  if (known.asking) await Promise.race([known.asking, after(1500)]);
  return { ...account, pfp_url: account.pfp_url || known.pfp || null, display_name: account.display_name || known.name || account.id };
}
const photoOf = (session) => session.account.pfp_url || photos.get(session.sid)?.pfp || null;

// What a silicon is to this carbon on this host: theirs, shared with them, or neither.
function siliconHere(member, session) {
  const handle = String(member.id).replace(/^si:/, '');
  let here = false;
  let role = null;
  try {
    if (silicons.exists(handle)) {
      const spec = silicons.load(handle);
      here = true;
      role = silicons.roleOf(spec, session);
    }
  } catch { /* not on this host */ }
  return { ...member, handle, here, role };
}

// DM's errors already say what happened. A few are reworded for someone who has never seen DM.
export function plain(e, who = 'This account') {
  if (!(e instanceof HttpError)) return e;
  const said = {
    chat_request_pending: [`${who} only takes messages from contacts.`, 'They have been asked. The chat opens when they accept.'],
    first_contact_limit: ['You have started a lot of new chats in the last hour.', 'Wait a little, then try again.'],
    invitation_pending: ['You have been invited to this group but have not joined yet.', 'Accept the invitation first.'],
    last_owner: ['You are the only owner of this group.', 'Make someone else an owner before you leave.'],
    recipient_deleted: ['That account was deleted, so it can’t be messaged.'],
    dm_unavailable: ['Chats with people use Silicon DM, and Beetle is not signed in to it for you.', 'Sign in again and allow Silicon DM when Silicon Accounts asks.'],
  }[e.code];
  if (said) return new HttpError(e.status, e.code, said[0], said[1]);
  if (e.code === 'validation_error' && /letter or (a )?digit/i.test(e.message)) return new HttpError(400, e.code, 'A group’s name needs at least one letter or number.');
  if (e.code === 'not_found') return new HttpError(404, e.code, e.message || 'That could not be found on Silicon DM.');
  return e;
}
export const ask = async (session, method, p, opts, who) => { try { return await dm.request(session, method, p, opts); } catch (e) { throw plain(e, who); } };

// The one DM call that needs a header dm.request does not send: renaming a group (If-Match).
async function dmWith(session, method, p, { type, data, key: idem, headers }) {
  const call = async (fresh) => {
    const token = await tokenFor(session, 'dm', { fresh });
    if (!token) throw plain(new HttpError(409, 'dm_unavailable', ''));
    return api(`${config.dmApiUrl}${p}`, { method, json: { type, data }, headers: { Authorization: `Bearer ${token}`, 'x-dm-contract-version': '4', 'Idempotency-Key': idem, ...headers } });
  };
  let r = await call(false);
  if (r.status === 401) r = await call(true);
  if (!r.ok) {
    const e = r.data?.data?.error || r.error || {};
    throw plain(new HttpError(r.status || 503, e.code || 'dm_error', e.message || 'Silicon DM did not answer.', e.hint || undefined));
  }
  return r.data && typeof r.data === 'object' && 'data' in r.data ? r.data.data : r.data;
}

// ---------- the inbox: every chat the carbon has on Silicon DM ----------

// What a message with no words says in the chat list: what it carries.
const stickerWord = (m) => (m.sticker.emoji ? `Sticker ${m.sticker.emoji}` : 'Sticker');
const LAST_WORD = { gif: 'GIF', image: 'Photo', video: 'Video', audio: 'Audio', link: 'Link' };
// A mention ("@c:bo") as the chat shows it to this carbon: "@" and the name they know them by (one
// they saved, one of their silicons, or their own), else the id, so they can tell who it is.
const MENTION = /(^|[\s(>])@((?:c|si):[a-z0-9](?:[a-z0-9_.-]*[a-z0-9_])?)(?![\p{L}\p{N}_])/gu;
export function knownAs(session, who, people) {
  if (who === session.account.id) return session.account.display_name || (people || []).find((a) => a?.id === who)?.display_name || who;
  const name = contacts.nameOf(session, { id: who });
  if (name || !who.startsWith('si:')) return name || who;
  try {
    const handle = who.slice(3);
    if (!silicons.exists(handle)) return who;
    const spec = silicons.load(handle);
    return may(session, 'use', spec) && spec.displayName ? spec.displayName : who;
  } catch { return who; }
}
const mentionWords = (text, people, session) => String(text).replace(MENTION, (m, pre, id) => `${pre}@${knownAs(session, id, people)}`);

// Who a chat's newest message is from, with their picture: a notification shows the same face the
// chat does (a silicon here whose picture Beetle drew is drawn from its seed, not from its id).
function senderOf(from) {
  const out = { id: from.id, name: from.name, pfp: from.pfp || null, kind: from.kind, uuid: from.uuid || null };
  if (from.kind !== 'silicon') return out;
  try {
    const handle = String(from.id).replace(/^si:/, '');
    if (silicons.exists(handle)) { const spec = silicons.load(handle); Object.assign(out, { uuid: spec.uuid || out.uuid }, silicons.faceOf(spec)); }
  } catch { /* not on this host */ }
  return out;
}

// `people`: the chat's participants, as DM gives them (the carbon's own name, when the sign-in has none).
export function lastOf(m, session, people) {
  if (!m) return null;
  const from = person(m.sender, session);
  let text = '';
  if (m.deleted_at) text = 'Message deleted';
  else if (from?.me && /^\/model\s+\S+\s*$/.test(m.message || '')) text = '';        // Beetle's own model switch
  else text = (m.sender?.type === 'silicon' || /^si:/.test(m.sender?.id || '') || m.metadata?.beetle?.forwarded?.silicon === true ? unmark(m.message) : m.message) || m.voice_transcript || (m.sticker ? stickerWord(m) : m.gif ? 'GIF' : m.voice ? 'Voice note' : (m.attachments || []).length ? LAST_WORD[media.kindOfUrl(m.attachments[0])] || 'File' : '');
  text = mentionWords(text, people, session).replace(/\s+/g, ' ').trim();
  return { text: text.length > 140 ? `${text.slice(0, 139)}\u2026` : text, at: m.created_at || null, from: from ? senderOf(from) : null, mine: !!from?.me };
}

export function chatOf(c, session) {
  const members = (c.participants || []).map((a) => person(a, session)).filter(Boolean);
  const others = members.filter((m) => !m.me);
  const group = !!c.group || isGroupId(c.id) || members.length > 2;
  const title = c.group?.name || others.map((m) => m.name).join(', ') || 'Just you';
  const one = !group && others.length === 1 ? others[0] : null;
  return {
    id: c.id, kind: group ? 'group' : 'direct', title, named: !!c.group, picture: c.group?.picture_url || null, members,
    last: lastOf(c.last_message, session, c.participants), unread: Number(c.unread_count) || 0, updated_at: c.updated_at || c.created_at || null,
    silicon: one?.kind === 'silicon' ? siliconHere(one, session) : null,
  };
}

const NO_INBOX = () => ({ available: false, chats: [], invitations: [], unread: 0 });

// A contacts-only request can arrive before DM has delivered any words. Only use content
// supplied to the recipient, never a sender's draft or a link fetched on their behalf.
const sameAccount = (a, b) => !!a && !!b && (a.uuid && b.uuid ? a.uuid === b.uuid : !!a.id && a.id === b.id);
function previewOf(message, sender, source) {
  if (!message || message.deleted_at || (message.sender && !sameAccount(message.sender, sender))) return {};
  const text = typeof message === 'string' ? message : message.message;
  const words = typeof text === 'string' && text.trim() ? text : message.voice_transcript;
  const preview = typeof words === 'string' && words.trim() ? words.trim()
    : message.sticker ? stickerWord(message) : message.gif ? 'GIF' : message.voice ? 'Voice note'
    : message.attachments?.length ? LAST_WORD[media.kindOfUrl(message.attachments[0])] || 'File' : '';
  return preview ? { preview, previewAt: message.created_at || null, previewSource: source } : {};
}

// Prior messages are context, distinct from a message attached to a request. Use the
// recipient's existing DM page without opening a conversation or sending read receipts.
export function requestPreviews(session, invitations, conversations) {
  return invitations.map((inv) => {
    if (inv.kind !== 'request' || inv.preview || !inv.with) return inv;
    const direct = conversations.find((c) => !c.group && !isGroupId(c.id) && c.participants?.length === 2
      && c.participants.some((a) => sameAccount(a, session.account))
      && c.participants.some((a) => sameAccount(a, inv.with)) && sameAccount(c.last_message?.sender, inv.with));
    return direct ? { ...inv, ...previewOf(direct.last_message, inv.with, 'history') } : inv;
  });
}

// Invitations and requests that wait for an answer on DM.
export async function invitations(session) {
  const [groups, chats, requests] = await Promise.all([
    dm.request(session, 'GET', '/invitations').catch(() => null),
    dm.request(session, 'GET', '/chat-invitations').catch(() => null),
    dm.request(session, 'GET', '/chat-requests').catch(() => null),
  ]);
  if (!groups && !chats && !requests) return null;
  reconcileMine(session).catch(() => {});                       // email invites someone has answered since
  return [
    ...(requests?.items || []).map((i) => ({
      kind: 'request', id: i.id, title: i.sender?.display_name || i.sender?.id || 'Chat request', with: person(i.sender), at: i.created_at || null,
      ...previewOf(i.message ?? i.last_message, i.sender, 'request'),
    })),
    ...((groups?.items || []).map((i) => ({ kind: 'group', id: i.conversation_id, title: i.name, about: i.description || '', by: person(i.invited_by || (i.owners || [])[0]), at: i.invited_at || null }))),
    ...((chats?.items || []).filter((i) => i.status === 'pending').map((i) => ({ kind: 'chat', id: i.id, title: i.partner?.display_name || i.partner?.id || 'A chat', with: person(i.partner), by: person(i.inviter), at: i.created_at || null }))),
  ];
}

export async function inbox(session) {
  if (!(await dm.available(session))) return NO_INBOX();
  const waiting = invitations(session);                         // never fails: read alongside the list
  let page;
  try { page = await dm.request(session, 'GET', '/conversations?limit=100'); } catch (e) {
    if (e.code === 'dm_unavailable' || e.status === 401) return NO_INBOX();
    throw plain(e);
  }
  return {
    available: true,
    chats: (page.items || []).map((c) => chatOf(c, session)),
    invitations: requestPreviews(session, (await waiting) || [], page.items || []),
    unread: Number(page.unread?.messages) || 0,
  };
}

// ---------- one chat: who is in it ----------

// Other active members, as DM named them. Ring calls a person first when possible.
export function recipients(info) {
  const out = new Map();
  for (const m of info?.members || []) {
    const id = String(m?.id || '');
    if (!/^(c|si):/.test(id) || m.me || m.pending || m.deleted || id === info.me?.id || out.has(id)) continue;
    out.set(id, { id, name: m.name || id, silicon: m.kind === 'silicon' || id.startsWith('si:') });
  }
  const all = [...out.values()];
  return [...all.filter((m) => !m.silicon), ...all.filter((m) => m.silicon)].map(({ id, name }) => ({ id, name }));
}

export async function chatInfo(session, cid) {
  let c;
  let details = null;
  if (isGroupId(cid)) {
    c = await ask(session, 'GET', `/groups/${at(cid)}`);
    details = c.group || null;
  } else {
    c = await ask(session, 'GET', `/conversations/${at(cid)}`);
  }
  const chat = chatOf(c, session);
  if (details?.picture_url) chat.picture = details.picture_url;
  const owners = new Set(((details || c.group)?.owners || []).map((a) => a.uuid || a.id));
  let members = chat.members;
  let group = null;
  if (details) {
    members = (details.members || []).map((a) => ({ ...person(a, session), owner: owners.has(a.uuid || a.id), ...(a.joined_at ? { joined: a.joined_at } : {}) }));
    // Who was invited and hasn't answered is not in it: they come apart from those who are, and never count.
    group = {
      invited: (details.pending_invitations || []).map((a) => ({ ...person(a, session), pending: true, ...(a.invited_at ? { at: a.invited_at } : {}), ...(a.invited_by ? { by: person(a.invited_by, session) } : {}) })),
      permissions: permissionsOf(details), may: mayOf(details, session.account),
    };
  }
  const mine = members.find((m) => m.me);
  const me = { id: session.account.id, name: session.account.display_name || session.account.id, owner: !!mine?.owner };
  return {
    id: chat.id, kind: chat.kind, title: details?.name || chat.title, named: !!(details || c.group), description: (details || c.group)?.description || '',
    pfp: media.picture(chat.picture),                      // the group's picture, so Group info shows it however it was opened
    members, count: countOf(members), me, canManage: !!group?.may.manage, silicon: chat.silicon, ...group,
  };
}

export function cleanIds(list, session) {
  const out = [];
  for (const raw of Array.isArray(list) ? list : []) {
    const v = String(raw || '').trim().toLowerCase();
    if (!ID.test(v)) throw bad(`“${String(raw).slice(0, 60)}” is not an id.`, 'An id looks like c:ana for a person or si:scout for a silicon.');
    if (v !== session.account.id && !out.includes(v)) out.push(v);
  }
  return out;
}

// One other account makes a direct chat. More make a group when it has a name (people accept an
// invitation, and it can be renamed and changed later), or a plain chat of several when it has none.
// Answers DM's conversation as it is; createChat answers it as Beetle's pages show it.
export async function startChat(session, { members, title } = {}) {
  const ids = guard.adding(session, cleanIds(members, session), 'chats', 1);
  if (!ids.length) throw bad('Add at least one person or silicon to chat with.');
  if (ids.length > 99) throw bad('A chat can have up to 100 accounts.');
  const name = String(title || '').trim().slice(0, 120);
  return name
    ? ask(session, 'POST', '/groups', { type: 'create_group', data: { name, member_ids: ids }, key: key('group') })
    : ask(session, 'POST', '/conversations', { type: 'create_conversation', data: { participant_ids: ids }, key: key('chat') }, ids[0]);
}
export const createChat = async (session, body) => chatOf(await startChat(session, body), session);

// Who of these may be rung into a call: a silicon this person can talk to here, and, as for a new chat or a group,
// anybody who has the id. { people: [{ id, name }], notRung: [{ id, name, code, message }] }
export async function callable(session, list) {
  const ids = cleanIds(list, session);
  if (!ids.length || ids.length > 20) throw bad('Add 1 to 20 people or silicons.');
  guard.take(session, 'rung', ids.length);
  const people = [];
  const notRung = [];
  await Promise.all(ids.map(async (v, i) => {
    try {
      guard.refuse(session, v);
      if (v.startsWith('si:')) { people[i] = { id: v, name: silicons.reachable(session, v.slice(3)).displayName || v }; return; }
      const got = await lookup(session, v);
      const name = got.account?.name || v;
      if (got.account?.deleted) notRung.push({ id: v, name, code: 'account_deleted', message: `${name}’s account was deleted.` });
      else if (got.reason === 'unknown') notRung.push({ id: v, name, code: 'account_not_found', message: got.message });
      else people[i] = { id: v, name };
    } catch (e) {
      if (!(e instanceof HttpError)) throw e;
      notRung.push({ id: v, name: v, code: e.code, message: e.message });
    }
  }));
  return { people: people.filter(Boolean), notRung };
}

export const groupOnly = (cid, what) => { if (!isGroupId(cid)) throw bad(`Only a group can ${what}.`, 'A chat between a fixed set of people stays as it is. Start a group to change who is in it.'); };

// A group's picture: a link anyone can open (Beetle keeps the file, see /api/chats/:cid/picture),
// or '' for none. Only its owners can; Silicon DM says so. Answers what it was before, and the chat.
export async function setPicture(session, cid, url) {
  groupOnly(cid, 'have a picture');
  const g = (await ask(session, 'GET', `/groups/${at(cid)}`)).group;
  if (!g) throw notFound('That group could not be read.');
  await dmWith(session, 'PATCH', `/groups/${at(cid)}`, { type: 'update_group', data: { name: g.name, description: g.description || '', picture_url: String(url || '') }, key: key('picture'), headers: { 'If-Match': String(g.version) } });
  return { before: g.picture_url || '', info: await chatInfo(session, cid) };
}

// Removing yourself is leaving.
export async function removeMember(session, cid, who) {
  groupOnly(cid, 'have people removed');
  const v = String(who || '').trim().toLowerCase();
  if (v === session.account.id || v === 'me') {
    await ask(session, 'POST', `/groups/${at(cid)}/leave`, { key: key('leave') });
    return { left: true };
  }
  if (!ID.test(v)) throw bad('Who? Give their id.');
  await ask(session, 'DELETE', `/groups/${at(cid)}/members`, { type: 'remove_group_members', data: { member_ids: [v] }, key: key('remove') });
  return chatInfo(session, cid);
}

// An invitation waiting for the carbon: to a group, or to a chat someone set up for them.
export async function answerInvitation(session, kind, which, accept) {
  if (kind === 'group') {
    if (!isGroupId(which)) throw bad('That is not a group invitation.');
    if (!accept) { await ask(session, 'POST', `/groups/${at(which)}/decline`, {}); return { ok: true }; }
    const c = await ask(session, 'POST', `/groups/${at(which)}/accept`, {});
    return { ok: true, chat: { id: c?.id || which } };
  }
  if (kind === 'request') {
    if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(which)) throw bad('That is not a chat request.');
    const r = await ask(session, 'PUT', `/chat-requests/${at(which)}`, { type: 'chat_request.answer', data: { accept } });
    return { ok: true, chat: accept && r?.conversation_id ? { id: r.conversation_id } : undefined };
  }
  if (kind === 'chat') {
    if (!/^[0-9a-f-]{8,64}$/i.test(which)) throw bad('That is not a chat invitation.');
    const r = await ask(session, 'POST', `/chat-invitations/${at(which)}/${accept ? 'accept' : 'decline'}`, { type: `chat_invitation.${accept ? 'accept' : 'decline'}`, data: {}, key: key('answer') });
    return { ok: true, chat: accept && r?.conversation_id ? { id: r.conversation_id } : undefined };
  }
  throw bad('Invitations are to a group or to a chat.');
}

// ---------- finding people ----------

export async function lookup(session, q) {
  const v = String(q || '').trim().toLowerCase();
  if (!ID.test(v)) return { found: false, reason: 'invalid', message: 'An id looks like c:ana for a person or si:scout for a silicon.' };
  if (await dm.available(session).catch(() => false)) {
    try {
      const p = await dm.request(session, 'GET', `/people/lookup?q=${encodeURIComponent(v)}`);
      if (p?.id) return { found: true, account: person(p, session) };
    } catch (e) {
      if (e.status === 404 || e.code === 'not_found') return { found: false, reason: 'unknown', message: `Nobody has the id ${v}.` };
      /* anything else: fall through to Silicon Accounts */
    }
  }
  // Silicon Accounts says in public whether an id is taken. That is enough to know it exists.
  const r = await api(`${config.accountsApiUrl}/v1/ids/available?id=${encodeURIComponent(v)}`);
  if (!r.ok) return { found: false, reason: 'unchecked', message: 'Could not check that id right now.' };
  if (r.data.available || r.data.reason !== 'taken') return { found: false, reason: 'unknown', message: `Nobody has the id ${v}.` };
  const account = { id: v, name: v, pfp: null, kind: v.startsWith('si:') ? 'silicon' : 'carbon' };
  if (v === session.account.id) account.me = true;
  return { found: true, account };
}

// People the carbon already knows on DM (saved contacts and people they have talked to), in DM's
// order: up to 8 of each kind, or of `kind` ('carbon' or 'silicon') alone. DM is asked for more than
// that, so a silicon is still found when many people share its name, and the other way round. The
// first 8 are the first 8 DM gave, whatever the kind. `stale` when DM did not answer.
const SUGGEST_EACH = 8;
export async function suggest(session, q, kind) {
  if (!(await dm.available(session).catch(() => false))) return { items: [] };
  let r;
  try {
    r = await dm.request(session, 'GET', `/people?limit=50&q=${encodeURIComponent(String(q || '').slice(0, 50))}`);
  } catch { return { items: [], stale: true }; }
  const only = kind === 'carbon' || kind === 'silicon' ? kind : null;
  const taken = { carbon: 0, silicon: 0 };
  const items = [];
  for (const p of (Array.isArray(r?.items) ? r.items : []).map((a) => person(a, session))) {
    const k = p?.kind === 'silicon' || /^si:/.test(p?.id || '') ? 'silicon' : 'carbon';   // as the page tells them apart
    if (!p || p.me || (only && k !== only) || taken[k] >= SUGGEST_EACH) continue;
    taken[k] += 1;
    items.push(p);
  }
  return { items };
}

// ---------- sharing a silicon ----------

const file = path.join(config.dataDir, 'invites.json');
function read() {
  const d = readJson(file, null) || {};
  return { version: 1, invites: Array.isArray(d.invites) ? d.invites : [], guests: d.guests && typeof d.guests === 'object' ? d.guests : {}, asked: Array.isArray(d.asked) ? d.asked : [], no: Array.isArray(d.no) ? d.no : [] };
}
// `no`: [{ invite, handle, who: { uuid, id }, at }], who asked by a link and wasn't let in, until they closed that or 30 days are over.
// Only that it was a no: not who said it, nor why.
const isWho = (a, b) => (a.uuid && b.uuid ? a.uuid === b.uuid : a.id === b.id);
const isNo = (x, inv, account) => x.invite === inv.id && isWho(x.who, account);
const freshNo = (x) => Date.parse(x.at) > Date.now() - 30 * 86400000;
const toldNo = (d, inv, account) => d.no.some((x) => isNo(x, inv, account) && freshNo(x));
const write = (d) => { d.no = d.no.filter((x) => freshNo(x) && d.invites.some((i) => i.id === x.invite)); writeJson(file, d); };                      // mode 600: the tokens in it let people in

export const baseUrl = (origin) => config.publicUrl || origin || '';
const linkOf = (origin, token) => `${baseUrl(origin)}/#/invite/${token}`;
const openLink = (origin, spec) => `${baseUrl(origin)}/#/s/${spec.handle}`;
const who = (session) => ({ uuid: session.account.uuid || null, id: session.account.id, name: session.account.display_name || session.account.id, pfp: photoOf(session) });

// A silicon taken off this host: its invite links stop working, so one made later with the same id
// lets nobody in by them.
export function forget(handle) {
  const d = read();
  const invites = d.invites.filter((i) => i.handle !== handle);
  const asked = d.asked.filter((a) => a.handle !== handle);
  if (invites.length === d.invites.length && asked.length === d.asked.length && !d.guests[handle]) return;
  Object.assign(d, { invites, asked });
  delete d.guests[handle];
  write(d);
}

// Whoever asked to talk to a silicon and goes from Beetle waits no more. Answers the names they gave.
export function forgetAsked({ uuid, id: whose }) {
  const d = read();
  const theirs = d.asked.filter((a) => a.who.uuid === uuid || a.who.id === whose);
  const no = d.no.filter((x) => x.who.uuid !== uuid && x.who.id !== whose);
  if (theirs.length || no.length !== d.no.length) { d.asked = d.asked.filter((a) => !theirs.includes(a)); d.no = no; write(d); }
  return theirs.map((a) => a.who.name);
}
// Somebody of whom nothing may stay (org-forget.js): the links they made to an organization's silicons go, and that they let somebody
// in. That they are a guest themself ends with `removeGuest`. Answers the names they had.
export function forgetPerson({ uuid, id: whose }) {
  const d = read();
  const names = [];
  const is = (x) => !!x && ((!!x.uuid && x.uuid === uuid) || x.id === whose);
  const theirs = d.invites.filter((i) => is(i.by));
  d.invites = d.invites.filter((i) => !theirs.includes(i));
  names.push(...theirs.map((i) => i.by.name));
  for (const list of Object.values(d.guests)) for (const [id_, g] of Object.entries(list)) {
    if (id_ === whose) names.push(g.name);
    if (is(g.by)) { names.push(g.by.name); delete g.by; }
  }
  if (names.length) write(d);
  return names;
}

// The silicon a request began with, read again: null when it was removed while another service was
// asked, or removed and made again with its id (another one: its own uuid and time it was made).
function stillHere(spec) {
  try { const cur = silicons.load(spec.handle); return cur.uuid === spec.uuid && cur.createdAt === spec.createdAt ? cur : null; } catch { return null; }
}

// `self`: they came in by somebody's link, on their own.
function letIn(d, spec, account, via, by = null, self = false) {
  if (why(account, spec)) { if (!(spec.guests || []).includes(account.id)) return false; }
  // One of the organization's own people is no guest of it: who can use a silicon is chosen for them (routes-orgs.js).
  if (isOrg(spec.owner) && orgs.orgOf(account.id) === orgIn(spec.owner)) throw new HttpError(409, 'in_organization', `${account.name || account.id} is in ${nameOfHome(spec.owner)}, and can’t use ${spec.displayName || spec.id} yet.`, 'Change who can use it.', { id: account.id });
  // Read again: it may have changed, been removed, or been made again, while another service was asked.
  const cur = stillHere(spec);
  if (!cur) throw notFound(`${spec.id} is no longer here.`);
  cur.guests = Array.isArray(cur.guests) ? cur.guests : [];
  const fresh = !cur.guests.includes(account.id);
  if (fresh) { cur.guests.push(account.id); silicons.save(cur); }
  spec.guests = cur.guests;
  d.guests[spec.handle] = d.guests[spec.handle] || {};
  if (fresh || !d.guests[spec.handle][account.id]) d.guests[spec.handle][account.id] = { name: account.name || account.id, pfp: account.pfp || null, since: now(), via, ...(by ? { by: { uuid: by.uuid || null, id: by.id, name: by.name || by.id } } : {}) };
  if (fresh) { for (const fn of inside) fn(spec, account.id); moved(spec); }
  if (fresh && isOrg(spec.owner)) activity.log(orgIn(spec.owner), by, 'guest.in', self && by ? `${account.name || account.id} came in by ${by.name || by.id}’s link, to ${spec.displayName || spec.id}.` : `${by?.name || 'Somebody'} let ${account.name || account.id} in to ${spec.displayName || spec.id} as a guest.`, { silicon: spec.handle, guest: account.id, name: account.name || account.id });
  return fresh;
}

// How a link is now: a link can end, be for so many people, ask first, or be switched off. Email invitations have none of it.
export function linkState(i, at = Date.now()) {
  if (i.off) return 'off';
  if ((i.ends_at && Date.parse(i.ends_at) <= at) || (i.max && (i.used || 0) >= i.max)) return 'over';
  return 'on';
}
const guestRows = (spec, meta) => (spec.guests || []).map((g) => ({ id: g, name: meta[g]?.name || g, pfp: realPhoto(meta[g]?.pfp), since: meta[g]?.since || null, via: meta[g]?.via || null }));
function stateOf(d, spec, origin, old = false) {
  const mine = d.invites.filter((i) => i.handle === spec.handle);
  const link = mine.find((i) => i.kind === 'link');
  const meta = d.guests[spec.handle] || {};
  const base = {
    link: link ? linkOf(origin, link.token) : null,
    guests: guestRows(spec, meta),
    invites: mine.map((i) => ({ id: i.id, kind: i.kind, to: i.to || null, created_at: i.created_at, sent: i.kind === 'email' ? !!i.dm?.sent : undefined })),
  };
  if (old) return base;
  return {
    ...base,
    guests: base.guests.map((g) => ({ ...g, by: meta[g.id]?.by || null })),
    invites: base.invites.map((v, n) => (v.kind !== 'link' ? v : { ...v, url: linkOf(origin, mine[n].token), by: { id: mine[n].by?.id, name: mine[n].by?.name }, ends_at: mine[n].ends_at || null, max: mine[n].max || null, used: mine[n].used || 0, ask: !!mine[n].ask, state: linkState(mine[n]) })),
    asked: d.asked.filter((a) => a.handle === spec.handle).map((a) => ({ id: a.id, who: { id: a.who.id, name: a.who.name, pfp: realPhoto(a.who.pfp) }, note: a.note || '', at: a.at })),
  };
}
// A silicon's guests, with who let each in, for the organization it belongs to.
export const guestsOf = (spec) => { const meta = read().guests[spec.handle] || {}; return guestRows(spec, meta).map((g) => ({ ...g, by: meta[g.id]?.by || null })); };
// Who takes a guest out: whoever manages the silicon, whoever let them in, and themself.
export function mayTakeOut(session, spec, guest) {
  return may(session, 'manage', spec) || guest === session.account.id || (!!session.account.uuid && read().guests[spec.handle]?.[guest]?.by?.uuid === session.account.uuid);
}

// Email invites go out through Silicon DM, which also knows when one was answered. Whoever
// accepted becomes a guest; a declined or expired one is dropped.
const checked = new Map();
async function reconcile(session, spec) {
  const waiting = read().invites.filter((i) => i.handle === spec.handle && i.kind === 'email' && i.dm?.id);
  if (!waiting.length || Date.now() - (checked.get(spec.handle) || 0) < 30000) return;
  checked.set(spec.handle, Date.now());
  if (!(await dm.available(session).catch(() => false))) return;
  const done = new Set();
  const accepted = [];
  for (const inv of waiting) {
    let got;
    try { got = await dm.request(session, 'GET', `/chat-invitations/${at(inv.dm.id)}`); } catch (e) {
      if (e.status === 410 || e.status === 404) done.add(inv.id);
      continue;
    }
    if (got.status === 'accepted' && /^c:/.test(got.recipient?.id || '')) {
      accepted.push({ id: got.recipient.id, name: got.recipient.display_name, pfp: pic(got.recipient), by: inv.by });
      done.add(inv.id);
    } else if (got.status === 'declined') {
      done.add(inv.id);
    }
  }
  // Applied to a fresh read: what changed while Silicon DM was asked (another invite, a removal) stays.
  if (!done.size || !stillHere(spec)) return;
  const d = read();
  for (const { by, ...person } of accepted) { try { letIn(d, spec, person, 'email', by); } catch (e) { if (e.code !== 'in_organization') throw e; } }
  d.invites = d.invites.filter((x) => !done.has(x.id));
  write(d);
}
async function reconcileMine(session) {
  const d = read();
  const handles = [...new Set(d.invites.filter((i) => i.kind === 'email' && i.dm?.id).map((i) => i.handle))];
  for (const h of handles) {
    let spec;
    try { spec = silicons.load(h); } catch { continue; }
    if (may(session, 'guests', spec)) await reconcile(session, spec);
  }
}

export async function shareState(session, spec, origin) {
  await reconcile(session, spec).catch(() => {});
  return stateOf(read(), spec, origin, session.old);
}

// The link anyone can use to get in, until it is replaced. It can end, be for so many people, ask first and be switched off
// ({ ends_at, max, ask, off }); an older app says none of that, and its link is open to all for good, as it always was.
export function shareLink(session, spec, origin, { renew = false, ...body } = {}) {
  const d = read();
  let link = d.invites.find((i) => i.handle === spec.handle && i.kind === 'link');
  const before = JSON.stringify(link);
  const had = link;
  if (link && (renew || (session.old && linkState(link) !== 'on'))) { d.invites = d.invites.filter((i) => i !== link); link = null; }
  const limits = Object.keys(body).some((k) => ['ends_at', 'max', 'ask'].includes(k)) ? choices(body, link || had || {}) : null;
  if (!link) {
    guard.take(session, 'links');
    link = { id: id(6), token: id(20), kind: 'link', handle: spec.handle, to: null, by: who(session), created_at: now() };
    if (had && renew) for (const k of ['max', 'ask']) if (had[k]) link[k] = had[k];      // as it was chosen, with a new address
    d.invites.push(link);
  }
  if (limits) Object.assign(link, limits);
  if (body.off !== undefined) link.off = body.off === true;
  for (const k of ['ends_at', 'max', 'ask', 'off']) if (!link[k]) delete link[k];        // one without limits is written as it always was
  if (JSON.stringify(link) !== before) {
    write(d);
    if (isOrg(spec.owner)) activity.log(orgIn(spec.owner), session.account, 'link.silicon', `${link.by.name} ${!had || renew ? 'made' : link.off ? 'switched off' : 'changed'} a link that lets people in to ${spec.displayName || spec.id}.`, { silicon: spec.handle });
  }
  return stateOf(d, spec, origin, session.old);
}

// By id: they are in straight away, and get a DM from the inviter saying where to go.
export async function inviteCarbon(session, spec, carbon, origin) {
  const v = String(carbon || '').trim().toLowerCase();
  if (!/^c:/.test(v) || !ID.test(v)) throw bad('Give a person’s id, like c:ana.', 'Only people can be invited. Silicons message each other on Silicon DM.');
  if (v === spec.owner) throw bad('That is you. You already look after this silicon.');
  const found = await lookup(session, v);
  if (!found.found && found.reason !== 'unchecked') throw new HttpError(404, 'no_such_account', `Nobody has the id ${v}.`, 'Check the spelling, or invite them by email instead.');
  if (found.found && found.account.kind !== 'carbon') throw bad('Only people can be invited.');
  guard.adding(session, [v], 'invites');
  const d = read();
  const fresh = letIn(d, spec, found.account || { id: v }, 'id', who(session));
  write(d);
  let messaged = false;
  if (fresh && await dm.available(session).catch(() => false)) {
    const text = `I’ve invited you to talk to ${spec.displayName} (${spec.id}) on Beetle. Open it here: ${openLink(origin, spec)}`;
    try {
      await dm.request(session, 'POST', '/messages', { type: 'message.create', data: { recipient_id: v, message: text }, key: key('invited') });
      messaged = true;
    } catch { /* they are in either way; the page says the message did not go */ }
  }
  return { ok: true, already: !fresh, messaged, guest: { id: v, name: found.account?.name || v }, ...stateOf(d, spec, origin, session.old) };
}

// By email: Silicon DM sends the invitation (it can reach people who have no account yet). When
// it can't, the answer carries a ready message for the inviter's own mail app instead.
export async function inviteEmail(session, spec, email, origin) {
  const to = String(email || '').trim();
  if (!EMAIL.test(to) || to.length > 254) throw bad('That does not look like an email address.');
  guard.take(session, 'invites');
  const mine = (d) => d.invites.find((i) => i.handle === spec.handle && i.kind === 'email' && i.to.toLowerCase() === to.toLowerCase());
  let d = read();
  let inv = mine(d) || { id: id(6), token: id(20), kind: 'email', handle: spec.handle, to, by: who(session), created_at: now() };
  let reason = '';
  if (!inv.dm?.sent) {
    if (await dm.available(session).catch(() => false)) {
      try {
        const got = await dm.request(session, 'POST', '/chat-invitations', { type: 'chat_invitation.create', data: { to, with: spec.id }, key: key('mail') });
        inv.dm = { id: got.id, url: got.url || null, mail: got.mail_status || 'none', sent: ['queued', 'sent'].includes(got.mail_status) };
        if (!inv.dm.sent) reason = 'Silicon DM stored the invitation but did not send an email.';
      } catch (e) {
        reason = e.code === 'rate_limited' ? 'You have sent a lot of invitations in the last hour.' : e.message || 'Silicon DM could not send the email.';
      }
    } else {
      reason = 'Beetle is not signed in to Silicon DM for you, and DM is what sends invitation emails.';
    }
  }
  // Written from a fresh read: what changed while Silicon DM was asked (another invite, a removal) stays.
  if (!stillHere(spec)) throw notFound(`${spec.id} is no longer here.`);
  d = read();
  const kept = mine(d);
  if (kept) { if (inv.dm) kept.dm = inv.dm; inv = kept; } else d.invites.push(inv);
  write(d);
  const link = linkOf(origin, inv.token);
  const subject = `Talk to ${spec.displayName} on Beetle`;
  const body = `Hi,\n\nI’d like you to meet ${spec.displayName} (${spec.id}), ${isOrg(spec.owner) ? `a silicon of ${nameOfHome(spec.owner)}` : 'a silicon I run'} on Beetle.\n\nOpen this link and sign in with Silicon Accounts (making an account is free) to talk to it:\n\n${link}\n`;
  return {
    ok: true, sent: !!inv.dm?.sent, reason: inv.dm?.sent ? '' : reason, link,
    mailto: `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`,
    invite: { id: inv.id, kind: 'email', to, created_at: inv.created_at },
    ...stateOf(d, spec, origin, session.old),
  };
}

export function removeGuest(session, spec, carbon, origin) {
  const v = decoded(carbon || '');
  const was = (spec.guests || []).includes(v);
  spec.guests = (spec.guests || []).filter((g) => g !== v);
  silicons.save(spec);
  const d = read();
  const name = d.guests[spec.handle]?.[v]?.name || v;
  if (d.guests[spec.handle]) { delete d.guests[spec.handle][v]; write(d); }
  if (was && isOrg(spec.owner)) activity.log(orgIn(spec.owner), session.account, 'guest.out', `${session.account.display_name || session.account.id} took ${name} out of ${spec.displayName || spec.id}.`, { silicon: spec.handle, guest: v, name });
  for (const fn of left) fn(spec, v);
  if (was) moved(spec);
  return stateOf(d, spec, origin, session.old);
}

// Somebody has another id: a guest of silicons here stays one, under it. Who had it before them isn't one by that.
export function renamed(was, id) {
  const d = read();
  let dirty = false;
  for (const spec of silicons.all()) {
    if (!(spec.guests || []).some((g) => g === was || g === id)) continue;
    const theirs = spec.guests.includes(was);
    spec.guests = [...spec.guests.filter((g) => g !== was && g !== id), ...(theirs ? [id] : [])];
    silicons.save(spec);
    const meta = d.guests[spec.handle] || {};
    const row = meta[was];
    delete meta[was];
    delete meta[id];
    if (theirs && row) meta[id] = row;
    dirty = true;
  }
  for (const a of [...d.asked, ...d.no]) if (a.who.id === was) { a.who.id = id; dirty = true; }
  if (dirty) write(d);
}

export function removeInvite(session, spec, which, origin) {
  const d = read();
  const gone = d.invites.find((i) => i.handle === spec.handle && i.id === which);
  if (gone) {
    d.invites = d.invites.filter((i) => i !== gone);
    write(d);
    const name = session.account.display_name || session.account.id;
    if (isOrg(spec.owner)) activity.log(orgIn(spec.owner), session.account, 'link.silicon', gone.kind === 'email' ? `${name} took back an invitation to ${spec.displayName || spec.id}.` : `${name} removed a link that lets people in to ${spec.displayName || spec.id}.`, { silicon: spec.handle, link: gone.id });
  }
  return stateOf(d, spec, origin, session.old);
}

// A silicon that was removed takes its invites with it.
function inviteFor(token, session, { reading = false } = {}) {
  if (!/^[a-f0-9]{40}$/.test(String(token || ''))) throw notFound('That invite link is not valid.');
  const d = read();
  const inv = d.invites.find((i) => i.token === token);
  if (!inv) throw new HttpError(404, 'invite_gone', 'That invite link no longer works.', 'Ask whoever sent it for a new one.');
  let spec;
  try { spec = silicons.load(inv.handle); } catch { throw new HttpError(404, 'invite_gone', 'That silicon is no longer here.'); }
  // One that ended, is used up or switched off: the same words for all of them. Who is in already comes in, and who wasn't let in sees that.
  if (linkState(inv) !== 'on' && !(session && (why(session.account, spec) || (reading && !session.old && toldNo(d, inv, session.account))))) throw !session || session.old ? new HttpError(404, 'invite_gone', 'That invite link no longer works.', 'Ask whoever sent it for a new one.') : new HttpError(410, 'link_over', 'This link doesn’t work any more.', 'Ask whoever sent it for a new one.');
  return { d, inv, spec };
}

// What anyone holding the link may know before signing in: who invites them, to which silicon.
export function inviteInfo(session, token) {
  const { d, inv, spec } = inviteFor(token, session, { reading: true });
  const role = !session ? null : silicons.roleOf(spec, session);
  return {
    valid: true, kind: inv.kind,
    silicon: { id: spec.id, handle: spec.handle, name: spec.displayName, ...silicons.faceOf(spec), uuid: spec.uuid || null, description: String(spec.description || '').slice(0, 240) },
    by: { id: inv.by?.id || spec.owner, name: inv.by?.name || nameOfHome(spec.owner), pfp: realPhoto(inv.by?.pfp) },
    me: session ? { id: session.account.id, role, ...(session.old ? {} : { state: role ? 'in' : d.asked.some((a) => a.invite === inv.id && a.who.uuid === session.account.uuid) ? 'asked' : toldNo(d, inv, session.account) ? 'no' : 'new' }) } : null,
    ...(isOrg(spec.owner) ? { org: { name: nameOfHome(spec.owner), logo_url: orgs.look(orgIn(spec.owner))?.logo_url || null } } : {}), ...(inv.ask ? { ask: true } : {}), ...(inv.ends_at ? { ends_at: inv.ends_at } : {}),
  };
}

export function acceptInvite(session, token, { note } = {}) {
  const { d, inv, spec } = inviteFor(token, session);
  if (session.account.kind && session.account.kind !== 'carbon') throw new HttpError(403, 'carbon_only', 'Only people can accept an invite.');
  const has = silicons.roleOf(spec, session);
  if (has && !silicons.isGuest(spec, session)) return { ok: true, handle: spec.handle, role: has, silicon: { id: spec.id, name: spec.displayName } };
  const me = { uuid: session.account.uuid || null, id: session.account.id, name: session.account.display_name, pfp: photoOf(session) };
  if (inv.ask && !has) {
    if (session.old) throw new HttpError(409, 'ask_first', 'This link asks first.', 'Open it in a browser to ask.');
    if (!d.asked.some((a) => a.handle === spec.handle && a.who.uuid === me.uuid)) {
      if (d.asked.filter((a) => a.handle === spec.handle).length >= 200) throw new HttpError(429, 'too_many', 'A lot of people wait already.', 'Try again later.');
      d.no = d.no.filter((x) => !isNo(x, inv, me));
      d.asked.push({ id: id(6), invite: inv.id, handle: spec.handle, who: me, note: String(note || '').replace(/\s+/g, ' ').trim().slice(0, 200), at: now() });
      write(d);
      for (const fn of asking) fn(spec, d.asked.at(-1));
      moved(spec);
    }
    people.choose(session.account, 'guest');
    return { ok: true, state: 'asked', handle: spec.handle, silicon: { id: spec.id, name: spec.displayName } };
  }
  if (letIn(d, spec, me, inv.kind, inv.by, true) && inv.kind === 'link' && (inv.max || inv.ends_at || inv.ask)) inv.used = (inv.used || 0) + 1;
  d.no = d.no.filter((x) => !isNo(x, inv, me));
  people.choose(session.account, 'guest');
  if (inv.kind === 'email') d.invites = d.invites.filter((i) => i !== inv);        // an emailed link is for one person
  write(d);
  return { ok: true, handle: spec.handle, role: 'guest', silicon: { id: spec.id, name: spec.displayName } };
}
// They ask no more, or have read that it was a no.
export function takeBack(session, token) {
  const d = read();
  const inv = d.invites.find((i) => i.token === token);
  if (!inv) return { ok: true };
  const asked = d.asked.filter((a) => !(a.invite === inv.id && isWho(a.who, session.account)));
  const no = d.no.filter((x) => !isNo(x, inv, session.account));
  const back = asked.length !== d.asked.length;
  if (!back && no.length === d.no.length) return { ok: true };
  Object.assign(d, { asked, no });
  write(d);
  if (back) { try { moved(silicons.load(inv.handle)); } catch { /* it is gone */ } }
  return { ok: true };
}
const asking = new Set();
const inside = new Set();
const left = new Set();
// fn(spec, request): somebody asks to talk to a silicon by a link that asks first. fn(spec, id): somebody became a guest, in
// whatever way; a guest was taken out.
export const onAsked = (fn) => asking.add(fn);
export const onGuestIn = (fn) => inside.add(fn);
const moving = new Set();
const moved = (spec) => { for (const fn of moving) fn(spec); };
// fn(spec): who waits to be let in to a silicon, or who is a guest of it, is different.
export const onGuests = (fn) => moving.add(fn);
export const onGuestOut = (fn) => left.add(fn);
const letThem = new Set();
// fn(spec, { uuid, id, name }): somebody who asked may talk to it now.
export const onLetIn = (fn) => letThem.add(fn);
const refusing = new Set();
// fn(spec, { uuid, id }): somebody who asked wasn't let in.
export const onNotLetIn = (fn) => refusing.add(fn);
// Whoever may let guests in says yes or no to who asked.
export function answerAsked(session, spec, which, yes, origin) {
  const d = read();
  const a = d.asked.find((x) => x.id === which && x.handle === spec.handle);
  if (!a) throw notFound('That was answered already.');
  let fresh = false;
  if (yes) {
    const inv = d.invites.find((i) => i.id === a.invite);
    fresh = letIn(d, spec, a.who, 'link', who(session));
    if (fresh && inv) inv.used = (inv.used || 0) + 1;
  }
  d.asked = d.asked.filter((x) => x !== a);
  d.no = d.no.filter((x) => !(x.invite === a.invite && isWho(x.who, a.who)));
  if (!yes) d.no.push({ invite: a.invite, handle: spec.handle, who: { uuid: a.who.uuid || null, id: a.who.id }, at: now() });
  write(d);
  if (!fresh) moved(spec);                                 // letting them in said so
  if (!yes) for (const fn of refusing) fn(spec, a.who);
  if (yes) for (const fn of letThem) fn(spec, a.who);
  else if (isOrg(spec.owner)) activity.log(orgIn(spec.owner), session.account, 'asked.no', `${session.account.display_name || session.account.id} said no to ${a.who.name || a.who.id}, who asked to talk to ${spec.displayName || spec.id}.`, { silicon: spec.handle, who: a.who.id, name: a.who.name || a.who.id });
  return stateOf(d, spec, origin, session.old);
}
