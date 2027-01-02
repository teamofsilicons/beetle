// Beetle's chat list and order are per carbon. DM owns messages, membership and pending requests.
// A key is s:<handle> for a silicon on this host, c:<conversation id> for any other chat.
import path from 'node:path';
import { config } from './config.js';
import * as dm from './dm.js';
import * as chats from './chats.js';
import * as calllog from './calllog.js';
import * as contacts from './contacts.js';
import * as dmchat from './dmchat.js';
import * as silicons from './silicons.js';
import { isOrg, may } from './may.js';
import * as social from './social.js';
import * as sup from './supervisor.js';
import { safe } from './records.js';
import * as media from './media.js';
import * as mutes from './mutes.js';
import * as guard from './trust-guard.js';
import { bad, notFound, now, readJson, realPhoto, writeJson } from './util.js';

const dir = path.join(config.dataDir, 'rail');
const fileOf = (carbon) => path.join(dir, `${safe(carbon)}.json`);
const KINDS = new Set(['carbon', 'silicon', 'group']);
const isMe = (a, session) => !!a && ((a.uuid && a.uuid === session.account.uuid) || a.id === session.account.id);
const kindOf = (a) => (a?.type === 'silicon' || /^si:/.test(a?.id || '') ? 'silicon' : 'carbon');
const when = (iso) => Date.parse(iso || '') || 0;

// ---------- who is told when a list changes ----------
// feed.js listens, and tells the carbon's open pages what changed.

const watchers = new Set();
export function watch(fn) {
  watchers.add(fn);
  return () => watchers.delete(fn);
}
export function changed(carbon) {
  for (const fn of watchers) {
    try { fn(carbon); } catch { /* one listener's trouble is not the list's */ }
  }
}

contacts.watch(changed);                  // someone saved, or called something else: the list says so

// ---------- the chats the carbon added ----------

const files = new Map();                  // carbon id -> what is in their file
const validRecord = (r) => r && typeof r.cid === 'string' && r.cid && KINDS.has(r.kind) && typeof r.title === 'string';
function stored(carbon) {
  if (!files.has(carbon)) {
    const d = readJson(fileOf(carbon), null);
    const keys = (list) => Array.isArray(list) ? list.filter((k) => typeof k === 'string') : [];
    files.set(carbon, {
      version: 1,
      // Older Beetles labeled some ordinary conversations as requests.
      chats: Array.isArray(d?.chats) ? d.chats.filter(validRecord).map(({ request, ...r }) => r) : [],
      declined: Array.isArray(d?.declined) ? d.declined.filter((x) => x && typeof x.cid === 'string') : [],
      pins: keys(d?.pins), hidden: keys(d?.hidden),
    });
  }
  return files.get(carbon);
}
function store(carbon, d) {
  writeJson(fileOf(carbon), d);
  files.set(carbon, d);
  changed(carbon);
}
// The chats in a carbon's list that came from DM, for what reads them with no sign-in at hand
// (interface-whose.js: which carbons a silicon has a chat with here).
export const recordsOf = (carbon) => stored(carbon).chats;

// ---------- reading a DM conversation ----------

function shapeOf(c, session) {
  const people = Array.isArray(c?.participants) ? c.participants : [];
  const others = people.filter((a) => !isMe(a, session));
  const group = !!c?.group || /^g:/.test(c?.id || '') || people.length > 2;
  const one = !group && others.length === 1 ? others[0] : null;
  return { people, others, group, one, kind: group ? 'group' : kindOf(one) };
}

// The name DM gives a chat right now, or '' when this read does not say: a group's own name; for a
// chat of several, the names of the others; for a direct chat, the other's name (never their id).
function nameOf(c, shape) {
  if (shape.group) {
    const name = String(c.group?.name || '').trim();
    if (name || /^g:/.test(c.id)) return name;
    return shape.others.map((a) => a.display_name || a.id).join(', ');
  }
  return String(shape.one?.display_name || '').trim();
}
const pictureOf = (c) => (/^https?:\/\//.test(c?.group?.picture_url || '') ? c.group.picture_url : null);
const peerOf = (a, before) => ({ id: a.id, name: a.display_name || before?.name || a.id, pfp: social.pic(a), uuid: a.uuid || null, kind: kindOf(a) });

function recordFrom(c, session) {
  const shape = shapeOf(c, session);
  return {
    cid: c.id, kind: shape.kind,
    title: nameOf(c, shape) || shape.one?.id || c.id,
    peer: shape.one ? peerOf(shape.one) : null,
    picture: shape.group ? pictureOf(c) : null,
    added_at: now(), at: c.last_message?.created_at || c.updated_at || c.created_at,
  };
}

// What a fresh read changes about a stored chat. A title is only ever replaced by a name DM gave;
// a read without the people in it changes nothing.
function updateOf(r, c, session) {
  const shape = shapeOf(c, session);
  if (!shape.people.length) return null;
  const out = {};
  if (c.id !== r.cid) out.cid = c.id;
  const at = c.last_message?.created_at || c.updated_at || c.created_at;
  if (at && when(at) > when(r.at)) out.at = at;
  if (shape.kind !== r.kind) out.kind = shape.kind;
  const name = nameOf(c, shape);
  if (name && name !== r.title) out.title = name;
  if (shape.one && !shape.one.deleted) {
    const peer = peerOf(shape.one, r.peer);
    if (JSON.stringify(peer) !== JSON.stringify(r.peer)) out.peer = peer;
  }
  if (c.group && pictureOf(c) !== r.picture) out.picture = pictureOf(c);
  return Object.keys(out).length ? out : null;
}

// A direct chat's address is made of the two ids in it, so it changes when one of them does.
// It is found again by the other account's uuid, which never changes.
const directWithUuid = (c, uuid, session) => { const s = shapeOf(c, session); return !!s.one && s.one.uuid === uuid; };

// Brings the stored chats up to date with what DM just said about them.
function learn(session, convs) {
  const d = stored(session.account.id);
  let dirty = admit(session, d, convs);
  for (const r of d.chats) {
    let c = convs.find((x) => x?.id === r.cid);
    if (!c && r.kind !== 'group' && r.peer?.uuid) c = convs.find((x) => x?.id && directWithUuid(x, r.peer.uuid, session));
    const next = c && updateOf(r, c, session);
    if (next?.cid) {
      const from = `c:${r.cid}`, to = `c:${next.cid}`;
      mutes.move(session.account.id, from, to);
      for (const list of [d.pins, d.hidden]) {
        const i = list.indexOf(from);
        if (i >= 0) list[i] = to;
      }
    }
    if (next) { Object.assign(r, next); dirty = true; }
  }
  if (dirty) store(session.account.id, d);
}

// ---------- incoming chats ----------

// Whether a mark (a removed chat) is about this conversation: by its address, or, as a direct chat's
// address changes when an id in it does, by the other account's uuid.
function sameChat(x, c, session) {
  if (x.cid === c.id) return true;
  const one = shapeOf(c, session).one;
  return !!x.uuid && !!one?.uuid && x.uuid === one.uuid;
}
// Whether DM's conversation `c` lists itself now.
function wanted(session, d, c) {
  if (!c?.id) return false;
  const shape = shapeOf(c, session);
  const one = shape.one;
  if (!shape.people.some((a) => isMe(a, session)) || (!shape.group && (!one || one.deleted))) return false;
  if (one && (reachableSilicon(session, one.id) || notForThem(session, one.id))) return false;
  const m = c.last_message;
  const fromThem = (!!m && !m.deleted_at && !!m.sender && !isMe(m.sender, session)) || Number(c.unread_count) > 0;
  if (!fromThem) return false;
  if (d.chats.some((r) => r.cid === c.id || (r.kind !== 'group' && !!r.peer?.uuid && r.peer.uuid === one?.uuid))) return false;
  return !d.declined.some((x) => sameChat(x, c, session));
}
// Puts the conversations of `convs` that list themselves into the carbon's records `d`. True when any was.
function admit(session, d, convs) {
  let added = false;
  for (const c of convs) {
    if (!wanted(session, d, c) || held(session, c)) continue;
    d.chats.push(recordFrom(c, session));
    added = true;
  }
  return added;
}

// ---------- requests ----------
// Someone who is not in the carbon's contacts and writes to them for the first time does not go into
// the list: their chat waits in Requests, where the carbon reads it and accepts or declines. Whoever
// is saved comes straight through, and so does anyone the carbon ever wrote to, their own silicons,
// and everyone in a group (joining one is accepted on its own). The chats already in the list stay.
// No message is ever kept from the carbon for want of an answer: when their contacts can't be read,
// everything comes straight through; when it can't be told whether they wrote there, it waits in Requests.

const lastCode = (c) => String(c?.last_message?.['message-id'] || '');
function strange(session, c) {
  const one = shapeOf(c, session).one;
  if (!one || !contacts.readable(session) || contacts.saved(session, one)) return false;
  return one.custodian?.id !== session.account.id;
}
// Whether a chat that would list itself waits in Requests instead (see judge).
const held = (session, c) => strange(session, c) && !slotOf(session.account.id).wrote.get(c.id)?.yes;

// Finds out whether the carbon ever wrote in the chats strangers started, before the list is brought
// up to date: the newest ones, a few at a time. In a long chat they surely did.
const JUDGED = 40;
async function judge(session, convs) {
  await contacts.read(session);
  if (!contacts.readable(session)) return;
  const slot = slotOf(session.account.id);
  const d = stored(session.account.id);
  const all = convs.filter((c) => wanted(session, d, c) && strange(session, c) && !slot.wrote.get(c.id)?.yes && slot.wrote.get(c.id)?.upTo !== lastCode(c));
  for (const c of all.splice(JUDGED)) slot.wrote.set(c.id, { yes: true });       // far down an old list: as it always was
  const next = async () => {
    for (let c = all.shift(); c; c = all.shift()) {
      const upTo = lastCode(c);
      try {
        const { items, next: more } = await dm.page(session, c.id, { limit: 100 });
        slot.wrote.set(c.id, { upTo, yes: !!more || items.some((m) => isMe(m.sender, session)) });
      } catch { /* not known yet: it waits in Requests, and is looked at again with the next read */ }
    }
  };
  await Promise.all(Array.from({ length: 6 }, next));
}

// The chats waiting for the carbon's word, as the invitations beside them are given: `id` is the
// conversation, which can be read before it is answered.
function requests(session, slot, others) {
  const d = stored(session.account.id);
  return (slot?.page?.items || []).filter((c) => wanted(session, d, c) && held(session, c)).map((c) => {
    const one = shapeOf(c, session).one;
    const last = social.lastOf(c.last_message, session, c.participants);
    const words = last && !last.mine ? last.text : '';
    return {
      kind: 'request', id: c.id, cid: c.id, title: one.display_name || one.id, with: social.person(one, session), at: c.last_message?.created_at || c.created_at || null,
      unread: Number(c.unread_count) || 0, ...(words ? { preview: words, previewAt: last.at, previewSource: 'request' } : {}),
    };
  }).filter((r) => !others.some((o) => o.kind === 'request' && o.with?.id === r.with.id));
}
// Whether a conversation waits in Requests now.
export function waiting(session, cid) {
  const c = kept(session, cid);
  return !!c && wanted(session, stored(session.account.id), c) && held(session, c);
}
// Accepted, the chat goes into the list, and `contact` is who may be saved now. Declined, it does not
// come back by itself; nothing changes on Silicon DM, where searching finds it.
export async function answerRequest(session, cid, accept) {
  const c = kept(session, cid) || await dm.conversation(session, cid).catch((e) => { if ([403, 404].includes(e.status)) throw notMine(); throw social.plain(e); });
  const one = shapeOf(c, session).one;
  if (accept) {
    await add(session, cid, c);
    return { ok: true, chat: { id: cid }, ...offer(session, one) };
  }
  const d = stored(session.account.id);
  if (!d.declined.some((x) => x.cid === cid)) store(session.account.id, { ...d, declined: [...d.declined, { cid, uuid: one?.uuid || null, at: now() }] });
  return { ok: true };
}
// Who accepting a request offers to save: { contact }, or nothing when they are saved already.
export const offer = (session, account) => (account?.id && contacts.readable(session) && !contacts.saved(session, account) ? { contact: social.person(account, session) } : {});
export const invitationOf = (session, kind, id) => slotOf(session.account.id).invitations.find((i) => i.kind === kind && i.id === id) || null;

// A first message on the feed can arrive before the next list refresh.
export async function incoming(session, cid, read) {
  const before = stored(session.account.id);
  if (before.declined.some((x) => x.cid === cid) || before.hidden.includes(chatKey(session, cid))) return null;
  const c = await read();
  if (c?.id !== cid) return keyOf(session, cid);
  await judge(session, [c]);
  const d = stored(session.account.id);
  if (admit(session, d, [c])) store(session.account.id, d);
  else if (wanted(session, d, c)) { note(session, c); changed(session.account.id); }      // it waits in Requests
  return keyOf(session, cid);
}

// Chats removed by older clients stay off the list until explicitly added again.
function decline(session, cid) {
  const carbon = session.account.id;
  const d = stored(carbon);
  const rec = d.chats.find((r) => r.cid === cid);
  if (!rec || d.declined.some((x) => x.cid === cid)) return;
  d.declined = [...d.declined, { cid, uuid: rec.peer?.uuid || null, at: now() }];
}

// ---------- DM's list, kept for a moment ----------
// The first page of the carbon's conversations is read at most every 15 s; an older copy is
// answered straight away while a new one is read (stale-while-revalidate).

const TTL = 15000;
const FIRST_WAIT = 3000;
const pages = new Map();                  // carbon id -> { at, askedAt, page, invitations, failedAt, reading, timer, touched, invitedAt, older, slid, left, listenSince }
const slotOf = (carbon) => {
  if (!pages.has(carbon)) pages.set(carbon, { at: 0, askedAt: 0, page: null, invitations: [], failedAt: 0, reading: null, timer: null, touched: new Map(), drafts: new Map(), invitedAt: 0, slid: new Map(), left: new Set(), wrote: new Map(), listenSince: 0 });
  return pages.get(carbon);
};

// Since when Beetle has followed the carbon's DM feed without a gap (0: it does not now). The feed
// starts following when a page of theirs opens, and starts over when DM lost its place. A chat they
// left while nothing followed was never dropped: what slid and what was read further back are
// forgotten then, and read again before a + settles, as the very first time (see slide and older).
export function listening(session, on) {
  const slot = slotOf(session.account.id);
  slot.listenSince = on ? Date.now() : 0;
  if (!on) return;
  slot.slid.clear();
  if (slot.older) Object.assign(slot.older, { at: 0, items: [] });
}

// The feed changed a conversation of the kept list: `c` as it is now, or null when it left.
// A list read asked for before then must not take that back.
const touch = (slot, cid, c) => slot.touched.set(cid, { at: Date.now(), c });

// A list DM answered, with what the feed changed after it was asked for put back in: that is newer.
function withTouched(slot, items, asked) {
  for (const [cid, t] of slot.touched) {
    if (t.at < asked) { slot.touched.delete(cid); continue; }          // the answer has it
    const i = items.findIndex((x) => x.id === cid);
    if (!t.c) { if (i >= 0) items.splice(i, 1); } else if (i >= 0) items[i] = t.c; else items.unshift(t.c);
  }
  return items;
}

export function refresh(session) {
  const carbon = session.account.id;
  const slot = slotOf(carbon);
  if (slot.reading) return slot.reading;
  slot.reading = (async () => {
    const asked = Date.now();
    try {
      const [page, invitations] = await Promise.all([dm.request(session, 'GET', '/conversations?limit=100'), social.invitations(session)]);
      const items = withTouched(slot, Array.isArray(page?.items) ? page.items : [], asked);
      const at = Date.now();
      // Every leave since the kept page was asked for was heard (and dropped) only if the feed has
      // followed DM since then.
      const heard = !!slot.listenSince && slot.listenSince <= slot.askedAt;
      slide(slot, items, !!page?.next_cursor, at, heard);
      Object.assign(slot, { at, askedAt: asked, page: { ...page, items }, failedAt: 0 });
      if (invitations && slot.invitedAt < asked) slot.invitations = invitations;
      await judge(session, slot.page.items);
      learn(session, slot.page.items);
      changed(carbon);
      await Promise.all(items.map((c) => refreshDraft(session, slot, c)));
    } catch (e) {
      slot.failedAt = Date.now();
      changed(carbon);                    // what is kept is old now: the feed says so
      throw e;
    } finally {
      slot.reading = null;
    }
  })();
  return slot.reading;
}

// What the kept first page had and DM's new one has not has slid further back, behind newer chats
// (one the carbon leaves is dropped as it goes). The + beside a part of the list keeps offering it
// from here until a read further back that began after it slid has it, so DM's pages further back
// need not be read again each time the first page moves. A first page with nothing after it is all
// there is: then nothing slid. Nor when a leave may not have been heard (`heard` false, see
// listening): what left the first page may have left DM's list too.
const SLID = 500;
function slide(slot, items, more, at, heard) {
  if (!more || !heard) { slot.slid.clear(); return; }
  const on = new Set(items.map((x) => x?.id));
  for (const id of on) slot.slid.delete(id);
  for (const c of slot.page?.items || []) {
    if (!c?.id || on.has(c.id)) continue;
    slot.slid.delete(c.id);                                     // newest last
    slot.slid.set(c.id, { at, c });
  }
  for (const id of slot.slid.keys()) { if (slot.slid.size <= SLID) break; slot.slid.delete(id); }
}

async function load(session) {
  const slot = slotOf(session.account.id);
  const age = Date.now() - slot.at;
  if (slot.page && age < TTL) return slot;
  if (Date.now() - slot.failedAt < 10000) return slot;          // DM just failed: not asked again yet
  const reading = refresh(session);
  reading.catch(() => {});
  if (slot.page) return slot;                                   // the older copy now, the new one next time
  await Promise.race([reading.catch(() => {}), new Promise((done) => { setTimeout(done, FIRST_WAIT).unref?.(); })]);
  return slot;
}

// Something happened in a conversation that is not in the list: read the list again soon, so
// the count of what is unread elsewhere stays right, but never more than once per 15 s.
export function soon(session) {
  const slot = slotOf(session.account.id);
  if (slot.timer) return;
  slot.timer = setTimeout(() => { slot.timer = null; refresh(session).catch(() => {}); }, Math.max(0, TTL - (Date.now() - slot.at)));
  slot.timer.unref?.();
}

// How long ago the list was read.
export const age = (session) => Date.now() - slotOf(session.account.id).at;

// A conversation as DM answered it just now, put into the kept list.
export function patch(session, c) {
  if (!c?.id) return;
  const slot = note(session, c);
  learn(session, [c]);
  changed(session.account.id);
  refreshDraft(session, slot, c);
}
function note(session, c) {
  const slot = slotOf(session.account.id);
  let now = c;
  if (slot.page) {
    const items = slot.page.items;
    const at = items.findIndex((x) => x.id === c.id);
    if (at >= 0) now = items[at] = { ...items[at], ...c }; else items.unshift(c);
  }
  slot.slid.delete(c.id);                                       // back on the first page
  touch(slot, c.id, now);
  return slot;
}

// Only this account's list gets a preview. Never put the private text in a conversation,
// its last message, a push notification or the shared chat record on disk.
export function rememberDraft(session, cid) {
  const slot = slotOf(session.account.id);
  const previous = slot.drafts.get(cid);
  return (raw) => {
    const next = chats.draftSummary(raw);
    const current = slot.drafts.get(cid);
    if ((current?.draftVersion || '') === next.draftVersion) return;
    if (current !== previous) { // A read crossed a write. Ask DM which one won.
      dm.draft(session, cid).then(rememberDraft(session, cid)).catch(() => {});
      return;
    }
    slot.drafts.set(cid, next);
    const c = kept(session, cid);
    if (c) { c.draft_version = next.number || null; touch(slot, cid, c); }
    changed(session.account.id);
  };
}

async function refreshDraft(session, slot, c) {
  if (c?.draft_version === undefined || (c.draft_version || 0) === (slot.drafts.get(c.id)?.number || 0)) return;
  const remember = rememberDraft(session, c.id);
  try { remember(c.draft_version ? await dm.draft(session, c.id) : null); }
  catch { /* Keep the preview until DM answers again. */ }
}

// DM's conversation as it was last read or patched here, or null when it is not kept.
export function kept(session, cid) {
  return pages.get(session.account.id)?.page?.items.find((x) => x.id === cid) || null;
}

// The carbon read a conversation somewhere: DM says what is left unread there.
export function patchRead(session, cid, unread, lastRead) {
  const slot = pages.get(session.account.id);
  const c = slot?.page?.items.find((x) => x.id === cid);
  if (!c || !Number.isFinite(Number(unread))) return;
  c.unread_count = Number(unread);
  if (lastRead) c.last_read_message_id = lastRead;
  touch(slot, cid, c);
  changed(session.account.id);
}

// A receipt for one of the carbon's messages: when it is the newest in its chat, the list shows it.
export function patchReceipt(session, cid, m) {
  const slot = pages.get(session.account.id);
  const c = slot?.page?.items.find((x) => x.id === cid);
  if (!c?.last_message || c.last_message['message-id'] !== m['message-id']) return;
  c.last_message = { ...c.last_message, delivered_at: m.delivered_at || null, read_at: m.read_at || null };
  c.last_message_status = m.read_at ? 'read' : m.delivered_at ? 'delivered' : c.last_message_status;
  touch(slot, cid, c);
  changed(session.account.id);
}

export function answered(session, kind, id) {
  const slot = slotOf(session.account.id);
  setInvitations(session, slot.invitations.filter((i) => i.kind !== kind || i.id !== id));
}

export function setInvitations(session, list) {
  if (!list) return;
  const slot = slotOf(session.account.id);
  slot.invitations = list;
  slot.invitedAt = Date.now();
  changed(session.account.id);
}

// ---------- the items ----------

// A silicon on this host the carbon may talk to, by its id; else null.
function reachableSilicon(session, sid) {
  if (!/^si:/.test(sid || '')) return null;
  const handle = sid.slice(3);
  try {
    if (!silicons.exists(handle)) return null;
    const spec = silicons.load(handle);
    return may(session, 'use', spec) ? spec : null;
  } catch { return null; }
}

// An organization's silicon on this host that isn't for them, or isn't any more: its chat stays with Silicon DM, and out of this list.
function notForThem(session, sid) {
  if (!/^si:/.test(sid || '') || !silicons.exists(sid.slice(3))) return false;
  try { const spec = silicons.load(sid.slice(3)); return isOrg(spec.owner) && !may(session, 'use', spec); } catch { return false; }
}

const directWith = (c, sid, session) => shapeOf(c, session).one?.id === sid;

// Every silicon here the carbon made or was invited to, read in one pass over the host's silicons.
const reachableSpecs = (session) => silicons.all().filter((s) => may(session, 'use', s));

function lastOf(c, session) {
  const m = c?.last_message;
  if (!m) return null;
  const last = social.lastOf(m, session, c.participants);
  return { ...last, status: last.mine ? c.last_message_status || (m.read_at ? 'read' : m.delivered_at ? 'delivered' : 'sent') : null };
}

function siliconItem(session, spec, conv, rec, viaDm) {
  let last = viaDm ? lastOf(conv, session) : chats.localLast(spec, session.account);
  // Its own message wears its own face, wherever the message was read from.
  if (last?.from?.id === spec.id) last = { ...last, from: { ...last.from, kind: 'silicon', uuid: spec.uuid || null, ...silicons.faceOf(spec) } };
  return {
    key: `s:${spec.handle}`, kind: 'silicon', href: `#/s/${spec.handle}`,
    cid: conv?.id || (viaDm ? dmchat.known(session, spec) : null) || null,
    title: spec.displayName || spec.id, id: spec.id, uuid: spec.uuid || null, ...silicons.faceOf(spec),
    handle: spec.handle, role: silicons.roleOf(spec, session), stage: spec.stage || null, state: sup.status(spec.handle).state || null,
    last, unread: viaDm ? Number(conv?.unread_count) || 0 : 0,
    at: last?.at || rec?.added_at || spec.createdAt || null,
    ...(mutes.muted(session.account.id, `s:${spec.handle}`) ? { muted: true } : {}),   // silent everywhere (mutes.js)
  };
}

function chatItem(session, rec, conv) {
  const shape = conv ? shapeOf(conv, session) : null;
  const known = shape?.people.length ? shape : null;           // a read without its people says nothing about them
  const kind = known ? known.kind : rec.kind;
  const group = kind === 'group';
  const peer = known?.one && !known.one.deleted ? peerOf(known.one, rec.peer) : rec.peer;
  const last = lastOf(conv, session);
  const called = !group ? contacts.nameOf(session, peer) : known && !conv.group ? known.others.map((a) => contacts.nameOf(session, a) || a.display_name || a.id).join(', ') : '';
  return {
    key: `c:${rec.cid}`, kind, href: `#/c/${encodeURIComponent(rec.cid)}`, cid: rec.cid,
    title: called || rec.title || peer?.name || rec.cid,
    id: group ? rec.cid : peer?.id || rec.cid, uuid: group ? null : peer?.uuid || null,
    pfp: group ? media.picture(conv?.group ? pictureOf(conv) : rec.picture) : realPhoto(peer?.pfp),
    handle: null, role: null, stage: null, state: null,
    last, unread: Number(conv?.unread_count) || 0,
    at: last?.at || rec.at || conv?.updated_at || conv?.created_at || rec.added_at || null,
    ...(mutes.muted(session.account.id, `c:${rec.cid}`) ? { muted: true } : {}),
  };
}

// Whether a DM conversation already has its place in the list.
function listed(session, c, records, reach) {
  if (records.some((r) => r.cid === c.id)) return true;
  const one = shapeOf(c, session).one;
  return !!one && reach.has(one.id);
}

function build(session, page, viaDm) {
  const convs = page?.items || [];
  const specs = reachableSpecs(session);
  const reach = new Map(specs.map((s) => [s.id, s]));
  const { chats: records, pins, hidden } = stored(session.account.id);
  const items = specs.map((spec) => siliconItem(session, spec, viaDm ? convs.find((c) => directWith(c, spec.id, session)) : null, records.find((r) => r.peer?.id === spec.id), viaDm));
  // A sign-in without DM cannot open the chats kept from DM; they come back with it.
  for (const rec of viaDm ? records : []) {
    if (rec.kind !== 'group' && rec.peer && (reach.has(rec.peer.id) || notForThem(session, rec.peer.id))) continue;      // that silicon's own item holds it, or nothing does
    items.push(chatItem(session, rec, convs.find((c) => c.id === rec.cid)));
  }
  const rank = new Map(pins.map((k, i) => [k, i + 1]));
  const away = new Set(hidden);
  const drafts = viaDm && pages.get(session.account.id)?.drafts;
  for (const item of items) {
    if (rank.has(item.key)) item.pin = rank.get(item.key);
    const d = drafts && drafts.get(item.cid);
    item.draftVersion = d?.draftVersion || '';
    item.draftPreview = d?.draftPreview || null;
  }
  calllog.into(session, items, groupOfThese(session));           // missed calls
  // Creating a silicon or group isn't a message. Keep empty chats below conversations.
  items.sort((a, b) => (a.pin || Infinity) - (b.pin || Infinity)
    || when(b.last?.at) - when(a.last?.at) || when(b.at) - when(a.at));
  const d = stored(session.account.id);
  const elsewhere = convs.filter((c) => !listed(session, c, records, reach) && !notForThem(session, shapeOf(c, session).one?.id) && !(wanted(session, d, c) && held(session, c))).reduce((n, c) => n + (Number(c.unread_count) || 0), 0);
  return { items: items.filter((i) => !away.has(i.key)), hidden: items.filter((i) => away.has(i.key)), elsewhere };
}

// The list. `cached` answers from what is kept, without asking DM (the live feed uses it);
// `dm` says whether the carbon has DM, when that is already known.
export async function view(session, { cached = false, dm: viaDm } = {}) {
  if (viaDm === undefined) viaDm = await dm.available(session).catch(() => false);
  const slot = !viaDm ? null : cached ? pages.get(session.account.id) || null : await load(session);
  // Someone saved since: a chat of theirs that waited in Requests comes through.
  if (slot?.page && slot.book !== contacts.list(session)) { slot.book = contacts.list(session); learn(session, slot.page.items); }
  const { items, hidden, elsewhere } = build(session, slot?.page, viaDm);
  const asked = social.requestPreviews(session, slot?.invitations || [], slot?.page?.items || []);
  const invitations = viaDm && slot ? [...requests(session, slot, asked), ...asked] : asked;
  const out = { dm: viaDm, items, hidden, invitations, unread: items.reduce((n, i) => n + (i.muted ? 0 : i.unread), 0), elsewhere };   // a muted chat's unread is its item's alone
  if (viaDm && (!slot?.page || slot.failedAt > slot.at)) out.stale = true;
  return guard.dress(session, out);
}

// How much waits in an account that isn't the one on screen: { chats, calls }, unread messages and missed calls. Without the muted ones.
export async function unreadOf(session) {
  const viaDm = await dm.available(session).catch(() => false);
  const slot = viaDm ? await load(session).catch(() => null) : null;
  const { items } = guard.dress(session, build(session, slot?.page, viaDm));
  return countsOf(session.account.id, items);
}
export function countsOf(carbon, items) {
  const loud = items.filter((i) => !i.muted && !i.blocked);
  const calls = loud.reduce((n, i) => n + calllog.missedIn(carbon, i.key), 0);
  return { chats: loud.reduce((n, i) => n + i.unread, 0) - calls, calls };
}

// An account left Beetle: nothing of its list stays in memory.
export const forgetAccount = (carbon) => { files.delete(carbon); pages.delete(carbon); };

// The list as it is kept, once DM's first page of it was read.
export const ready = (session) => load(session);

// Everyone in the chats of the carbon's list, as DM names them: the newest chat's people first.
export function people(session) {
  const d = stored(session.account.id);
  const on = new Map(d.chats.map((r) => [r.cid, r]));
  const out = [];
  for (const c of pages.get(session.account.id)?.page?.items || []) {
    if (!on.has(c.id)) continue;
    out.push(...shapeOf(c, session).others);
    on.delete(c.id);
  }
  for (const r of on.values()) if (r.kind !== 'group' && r.peer) out.push({ id: r.peer.id, display_name: r.peer.name, uuid: r.peer.uuid, pfp_url: realPhoto(r.peer.pfp), type: r.peer.kind });
  return out;
}

// Which chat a message found by searching is in, listed or not: { key, title, kind, cid, ... } as its
// item has them; null when it still waits in Requests, or can't be read.
export async function place(session, cid) {
  if (waiting(session, cid)) return null;
  const page = pages.get(session.account.id)?.page || null;
  const { items, hidden } = build(session, page, true);
  let item = [...items, ...hidden].find((i) => i.cid === cid);
  if (!item) {
    const key = chatKey(session, cid);
    item = key && [...items, ...hidden].find((i) => i.key === key);
  }
  if (!item) {
    const c = kept(session, cid) || await dm.conversation(session, cid);
    if (!c?.id) return null;
    item = chatItem(session, recordFrom(c, session), c);
  }
  const { key, title, kind, id, uuid, pfp, seed, handle, href } = item;
  return { key, title, kind, cid, id, uuid: uuid || null, pfp: pfp || null, ...(seed ? { seed } : {}), ...(handle ? { handle } : {}), href };
}

// Which item of the list a conversation is: "s:<handle>" for one of the carbon's silicons here,
// "c:<cid>" for a chat they added, or null when it is not in the list.
export function keyOf(session, cid) {
  const key = chatKey(session, cid);
  return stored(session.account.id).hidden.includes(key) ? null : key;
}

function chatKey(session, cid) {
  const rec = stored(session.account.id).chats.find((r) => r.cid === cid);
  if (rec?.kind === 'group') return `c:${rec.cid}`;
  const other = directOther(session, cid);
  const spec = other && reachableSilicon(session, other.id);
  if (spec) return `s:${spec.handle}`;
  return rec && !(other && notForThem(session, other.id)) ? `c:${rec.cid}` : null;
}

// Whether it is the chat with a silicon here, in the list or hidden.
export const isSilicon = (session, cid) => !!chatKey(session, cid)?.startsWith('s:');

// The other account of a direct conversation, { id, name }, or null for a group or a chat of several.
export function directOther(session, cid) {
  const c = pages.get(session.account.id)?.page?.items.find((x) => x.id === cid);
  if (c) {
    const shape = shapeOf(c, session);
    if (shape.people.length) return shape.one ? { id: shape.one.id, name: shape.one.display_name || shape.one.id } : null;
  }
  const rec = stored(session.account.id).chats.find((r) => r.cid === cid);
  if (rec) return rec.kind !== 'group' && rec.peer ? { id: rec.peer.id, name: rec.peer.name || rec.peer.id } : null;
  const ids = String(cid).split('::');                           // a direct address is the two ids
  if (ids.length !== 2) return null;
  const other = ids.find((x) => x !== session.account.id);
  if (!other || ids[0] === ids[1]) return null;
  const spec = reachableSilicon(session, other);
  return { id: other, name: spec?.displayName || other };
}

// ---------- changing the list ----------

const notMine = () => notFound('That chat is not one of yours on Silicon DM.');

// Adds a DM conversation. `conversation` is DM's answer when the caller just had one (a chat
// that was just made); otherwise it is read from DM. Adding one twice changes nothing.
export async function add(session, cid, conversation = null) {
  const want = String(cid || '').trim();
  if (!want || want.length > 300) throw bad('Which chat? Give its conversation id.');
  if (!(await dm.available(session).catch(() => false))) throw chats.needsDm();
  let c = conversation?.id ? conversation : null;
  if (!c) {
    try { c = await dm.conversation(session, want); } catch (e) {
      if ([403, 404].includes(e.status)) { drop(session, want); throw notMine(); }   // not offered again
      throw social.plain(e);
    }
  }
  if (!Array.isArray(c?.participants) || !c.participants.some((a) => isMe(a, session))) throw notMine();
  const carbon = session.account.id;
  const d = stored(carbon);
  const had = d.chats.find((r) => r.cid === c.id);
  // Explicitly adding a chat also restores it.
  const declined = d.declined.filter((x) => !sameChat(x, c, session));
  const key = chatKey(session, c.id);
  const hidden = d.hidden.filter((k) => k !== key);
  if (!had || declined.length !== d.declined.length || hidden.length !== d.hidden.length) {
    store(carbon, { ...d, declined, hidden, chats: had ? d.chats : [...d.chats, recordFrom(c, session)] });
  }
  patch(session, c);
  return itemOf(session, c);
}

// The item a conversation has in the list now.
function itemOf(session, c) {
  const kept = pages.get(session.account.id)?.page?.items || [];
  const { items } = build(session, { items: [c, ...kept.filter((x) => x.id !== c.id)] }, true);
  const key = keyOf(session, c.id);
  return items.find((i) => i.key === key) || items.find((i) => i.cid === c.id) || null;
}

// Takes a chat off the list. Nothing changes on DM: it can be added again, so it is offered in
// New chat at once, and what is unread in it counts as elsewhere.
export function remove(session, key) {
  const k = String(key || '');
  if (k.startsWith('s:')) throw bad('A silicon stays in your list.', 'To take it away, remove the silicon itself in its settings.');
  if (!k.startsWith('c:') || k.length < 3) throw bad('That is not a chat in your list.');
  decline(session, k.slice(2));
  forget(session, k.slice(2));
  return { ok: true, key: k };
}

function forget(session, cid) {
  const carbon = session.account.id;
  const d = stored(carbon);
  if (d.chats.some((r) => r.cid === cid)) store(carbon, {
    ...d, chats: d.chats.filter((r) => r.cid !== cid),
    pins: d.pins.filter((k) => k !== `c:${cid}`), hidden: d.hidden.filter((k) => k !== `c:${cid}`),
  });
  mutes.set(carbon, `c:${cid}`, false);                         // off the list: added again, it is heard again
}

// The carbon left the conversation, or was taken out of it: it goes from the list, and from DM's.
export function drop(session, cid) {
  forget(session, cid);
  const slot = slotOf(session.account.id);
  slot.drafts.delete(cid);
  if (slot.page) slot.page.items = slot.page.items.filter((x) => x.id !== cid);
  if (slot.older) slot.older.items = slot.older.items.filter((x) => x.id !== cid);
  slot.slid.delete(cid);
  if (slot.older?.reading) slot.left.add(cid);                  // nor from a read further back on its way (see older)
  touch(slot, cid, null);
}

// ---------- further back, for one kind ----------
// Search and the picker follow DM's cursors until the last page. Reuse the result for a minute.
const OLDER_TTL = 60000;
function older(session, slot) {
  const from = slot.page?.next_cursor || null;
  if (!from) return Promise.resolve([]);
  const o = slot.older || (slot.older = { at: 0, items: [], failedAt: 0, reading: null });
  if (Date.now() - o.at >= OLDER_TTL && !o.reading && Date.now() - o.failedAt >= 10000) {
    o.reading = (async () => {
      const began = Date.now();
      // It reads on from where DM's first page ends now. A cursor names a chat, not a place: one at
      // the end of an older page would skip chats that moved up past it since, and a burst can move
      // chats up and off the first page within a second, so it is always read again first. And from a
      // first page asked since the feed has followed DM: after one asked before, the next read of the
      // first page cannot say what slid (see refresh), and what slid would be in neither.
      await refresh(session).catch(() => {});
      if (slot.askedAt < slot.listenSince) await refresh(session).catch(() => {});   // the one it joined was asked before
      const pageAt = slot.at;                                   // the first page it reads on from
      const items = [];
      let cursor = slot.page?.next_cursor || null;
      const cursors = new Set();
      while (cursor && !cursors.has(cursor)) {
        cursors.add(cursor);
        const page = await dm.request(session, 'GET', `/conversations?limit=100&cursor=${encodeURIComponent(cursor)}`);
        items.push(...(Array.isArray(page?.items) ? page.items : []));
        cursor = page?.next_cursor || null;
      }
      if (began < slot.listenSince) return null;               // begun before a gap was over: it may have chats left in it
      const kept = slot.left.size ? items.filter((c) => !slot.left.has(c?.id)) : items;   // not those left meanwhile
      Object.assign(o, { at: Date.now(), items: kept, failedAt: 0 });
      for (const [id, s] of slot.slid) if (s.at <= pageAt) slot.slid.delete(id);   // these it has
      return kept;
    })().catch(() => { o.failedAt = Date.now(); return null; }).finally(() => { o.reading = null; slot.left.clear(); });
  }
  if (o.at) return Promise.resolve(o.items);                  // the kept ones now, a new read's next time
  return o.reading || Promise.resolve(null);
}

// What `p` answers, or null when that takes longer than `ms`.
function within(p, ms) {
  let timer;
  const late = new Promise((done) => { timer = setTimeout(done, ms, null); timer.unref?.(); });
  return Promise.race([p, late]).finally(() => clearTimeout(timer));
}

// DM conversations that are not in the list, newest first, to add from. `q` filters by name, and
// `kind` (silicon, carbon or group) to one kind: then it is every one of that kind DM gave, from
// further back than the first page too. The answer says `stale` when DM isn't answering: its first
// page could not be read or its last read failed, or the first read further back failed. It says
// `partial` while more is still on its way from DM (its first page, or the first read further
// back): the page asks again in a moment.
export async function more(session, q, kind) {
  const asked = Date.now();
  if (!(await dm.available(session).catch(() => false))) return { dm: false, items: [] };
  const slot = await load(session);
  // No first page yet: while DM is still being read (and never failed), more is on its way.
  if (!slot?.page) return { dm: true, items: [], ...(slot?.reading && !(slot.failedAt > slot.at) ? { partial: true } : { stale: true }) };
  const words = String(q || '').trim().toLowerCase().slice(0, 100);
  const only = KINDS.has(kind) ? kind : null;
  let convs = slot.page.items;
  let whole = true;
  if (only || words) {
    // The very first read further back is waited for no longer than a first page is, all told.
    const back = await within(older(session, slot), Math.max(0, FIRST_WAIT - (Date.now() - asked)));
    whole = !!back;
    const seen = new Set();
    const slid = slot.page.next_cursor ? [...slot.slid.values()].map((s) => s.c) : [];
    // The first page as it is now, not the copy taken before the wait: the read further back read it
    // again (what moved onto it meanwhile is there), and what the carbon left meanwhile was dropped from it.
    convs = [...slot.page.items, ...slid, ...(back || slot.older?.items || [])].filter((c) => c?.id && !seen.has(c.id) && seen.add(c.id));
  }
  const records = stored(session.account.id).chats;
  const reach = new Map(reachableSpecs(session).map((s) => [s.id, s]));
  const items = convs
    .filter((c) => c?.id && !listed(session, c, records, reach))
    .map((c) => chatItem(session, { ...recordFrom(c, session), added_at: null }, c))
    .filter((i) => (!only || i.kind === only) && (!words || i.title.toLowerCase().includes(words) || String(i.id).toLowerCase().includes(words)))
    .sort((a, b) => when(b.at) - when(a.at));
  // `partial` only while the very first read further back is still on its way: the page asks again
  // in a moment. Pages further back read again on the side are not waited for: with what slid off
  // the first page since, the kept ones already have every chat (DM slow further back, with a first
  // page that keeps moving, would otherwise keep a new read going and the picker busy for good). A
  // first read further back that failed is DM not answering: `stale`, so the picker settles and says so.
  const o = only || words ? slot.older : null;
  const failed = !whole && !o?.reading && o?.failedAt > o?.at;
  return { dm: true, items, ...(slot.failedAt > slot.at || failed ? { stale: true } : {}), ...(!failed && !whole ? { partial: true } : {}) };
}

// ---------- personal chat preferences ----------

function checkKey(session, k) {
  const mine = k.startsWith('s:') ? !!reachableSilicon(session, `si:${k.slice(2)}`)
    : k.startsWith('c:') && stored(session.account.id).chats.some((r) => r.cid === k.slice(2));
  if (!mine) throw notFound('That is not a chat in your list.');
}

// Move just one pin to the target's position, preserving changes from other devices.
export function pin(session, key, { pinned, target } = {}) {
  checkKey(session, key);
  const carbon = session.account.id;
  const d = stored(carbon);
  if (typeof pinned !== 'boolean' || d.hidden.includes(key)) throw bad('Choose a visible chat to pin or unpin.');
  const pins = d.pins.filter((k) => k !== key);
  if (target != null) {
    const position = d.pins.indexOf(target);
    if (!pinned || position < 0 || !d.pins.includes(key)) throw bad('Only pinned chats can be reordered.');
    pins.splice(position, 0, key);
  } else if (pinned) {
    if (d.pins.includes(key)) return { ok: true };
    pins.push(key);
  }
  store(carbon, { ...d, pins });
  return { ok: true };
}

export function hide(session, key, on) {
  checkKey(session, key);
  if (typeof on !== 'boolean') throw bad('Say whether to hide the chat.');
  const carbon = session.account.id;
  const d = stored(carbon);
  if (d.hidden.includes(key) !== on) store(carbon, {
    ...d, hidden: on ? [...d.hidden, key] : d.hidden.filter((k) => k !== key),
    pins: d.pins.filter((k) => k !== key),
  });
  return { ok: true };
}

export function mute(session, key, on) {
  const k = String(key || '');
  if (typeof on !== 'boolean') throw bad('Say whether it is muted: { "muted": true } or { "muted": false }.');
  const carbon = session.account.id;
  checkKey(session, k);
  if (mutes.set(carbon, k, on)) changed(carbon);
  return { ok: true, muted: on };
}

// ---------- routes ----------

const decode = (v) => { try { return decodeURIComponent(v); } catch { throw bad('That is not a chat in your list.'); } };

export function register(on) {
  on('GET', '/api/rail', async ({ session }) => {
    const v = await view(session);
    changed(session.account.id);                  // the carbon's other pages pick up anything new, a new silicon too
    return v;
  });
  on('POST', '/api/rail', ({ session, body }) => add(session, body.cid));
  on('GET', '/api/rail/more', ({ session, query }) => more(session, query.q, query.kind));
  on('DELETE', '/api/rail/:key', ({ session, params }) => remove(session, decode(params.key)));
  on('PUT', '/api/rail/:key/pin', ({ session, params, body }) => pin(session, decode(params.key), body));
  on('PUT', '/api/rail/:key/hidden', ({ session, params, body }) => hide(session, decode(params.key), body.hidden));
  on('PUT', '/api/rail/:key/mute', ({ session, params, body }) => mute(session, decode(params.key), body.muted));
}

// ---------- where a call belongs (calllog.js) ----------

// people -> the one group of theirs with exactly those people in it, or null.
export const groupOfThese = (session) => (people) => {
  const among = (a) => people.some((p) => (p.uuid && a.uuid ? p.uuid === a.uuid : p.id === a.id));
  const found = (pages.get(session.account.id)?.page?.items || []).filter((c) => { const s = shapeOf(c, session); return s.group && s.people.length === people.length && s.people.every(among); });
  return found.length === 1 ? found[0].id : null;
};
// The chat of a call, as its pages know it: { key, cid }, or null when there is none. `place`: { cid } or { other }.
export function chatOfCall(session, place) {
  if (!place) return null;
  const { chats: records } = stored(session.account.id);
  if (place.cid) return { key: `c:${place.cid}`, cid: place.cid };
  const spec = reachableSilicon(session, place.other.id);
  const conv = (pages.get(session.account.id)?.page?.items || []).find((c) => directWith(c, place.other.id, session));
  if (spec) return { key: `s:${spec.handle}`, cid: conv?.id || dmchat.known(session, spec) || null };
  const rec = records.find((r) => r.kind !== 'group' && r.peer && (r.peer.uuid && place.other.uuid ? r.peer.uuid === place.other.uuid : r.peer.id === place.other.id));
  const cid = rec?.cid || conv?.id || null;
  return cid ? { key: `c:${cid}`, cid } : null;
}
