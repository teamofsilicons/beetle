// Finding things in the carbon's chats: what is pinned in one, the files, links and audio shared in
// it, messages with some words in them (in one chat, or in all of them), and who to mention.
// The messages are Silicon DM's own indexes, a page at a time, newest first; each answers
// { items: [entry], older }, where `older` asks for the page after it (null: that was all).
import * as chats from './chats.js';
import * as contacts from './contacts.js';
import * as dm from './dm.js';
import * as rail from './rail.js';
import * as silicons from './silicons.js';
import * as social from './social.js';
import { realPhoto } from './util.js';

const KINDS = new Set(['all', 'files', 'audio', 'links']);
const PAGE = 30;

// DM's messages as entries. A quote is drawn from the message it answers when that is on the page too.
function entriesOf(session, messages, opts) {
  const byCode = new Map(messages.map((m) => [m['message-id'], m]));
  return messages.map((m) => chats.entryOf(session, m, { ...opts, page: byCode })).filter(Boolean);
}
const how = (before) => ({ cursor: chats.cursorOf(before), limit: PAGE });
const pageOf = (session, got, opts) => ({ items: entriesOf(session, got.items, opts), older: got.next });

export const pins = async (session, cid, before, opts) => pageOf(session, await dm.pinned(session, cid, how(before)), opts);
export const shared = async (session, cid, kind, before, opts) => pageOf(session, await dm.shared(session, cid, KINDS.has(kind) ? kind : 'all', how(before)), opts);

const wordsOf = (q) => String(q || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 200);
export async function search(session, cid, q, before, opts) {
  const words = wordsOf(q);
  if (!words) return { items: [], older: null };
  return pageOf(session, await dm.search(session, words, cid, how(before)), opts);
}

// Every chat at once: { items: [{ chat: { key, title, kind, ... }, entry }], older }. What someone
// wrote who still waits in Requests is left out.
export async function searchAll(session, q, before) {
  const words = wordsOf(q);
  if (!words) return { items: [], older: null };
  const got = await dm.search(session, words, null, how(before));
  const places = new Map();
  for (const m of got.items) if (m?.conversation_id && !places.has(m.conversation_id)) places.set(m.conversation_id, rail.place(session, m.conversation_id).catch(() => null));
  const items = [];
  for (const m of got.items) {
    const chat = await places.get(m?.conversation_id);
    const [entry] = chat ? entriesOf(session, [m], chat.key.startsWith('s:') ? { silicon: true } : undefined) : [];
    if (entry) items.push({ chat, entry });
  }
  return { items, older: got.next };
}

// ---------- who to mention ----------

// Everyone the carbon may mean: who they saved, who is in the chats of their list, and the silicons
// they can talk to here. `saved` marks who has a name of the carbon's own, `mine` one of these
// silicons: a mention of either shows that name, of anyone else their id.
const MOST = 500;
export async function mentions(session, q) {
  const viaDm = await dm.available(session).catch(() => false);
  if (viaDm) await Promise.all([contacts.read(session), rail.ready(session)]);
  const found = new Map();
  const put = (p) => { if (p?.id && p.id !== session.account.id && !found.has(p.id)) found.set(p.id, p); };
  for (const s of silicons.all()) {
    if (s.stage === 'deployed' && (s.owner === session.account.id || silicons.isGuest(s, session))) put({ id: s.id, name: s.displayName || s.id, kind: 'silicon', uuid: s.uuid || null, mine: true, ...silicons.faceOf(s) });
  }
  // The chats' people first (the newest chat's first), then whoever is saved and in none of them.
  if (viaDm) {
    for (const a of rail.people(session)) {
      const p = social.person(a, session);
      if (!p || p.me || p.deleted) continue;
      put({ id: p.id, name: p.name, pfp: p.pfp, kind: p.kind, uuid: p.uuid || null, ...(contacts.saved(session, a) ? { saved: true } : {}) });
    }
    for (const c of contacts.list(session)) if (!c.blocked) put({ id: c.id, name: c.name, pfp: c.pfp ? realPhoto(c.pfp) : null, kind: c.kind, uuid: c.uuid, saved: true });
  }
  const words = String(q || '').trim().toLowerCase().replace(/^@/, '').slice(0, 60);
  if (!words) return { items: [...found.values()].slice(0, MOST) };
  // Best first: a name or handle that begins with what was typed, then a word of the name, then anywhere.
  const rank = (p) => {
    const name = p.name.toLowerCase();
    const handle = p.id.replace(/^(c|si):/, '');
    if (name.startsWith(words) || handle.startsWith(words) || p.id.startsWith(words)) return 0;
    if (name.split(/[\s._-]+/).some((w) => w.startsWith(words))) return 1;
    return name.includes(words) || handle.includes(words) ? 2 : 3;
  };
  const scored = [...found.values()].map((p) => ({ p, r: rank(p) })).filter((x) => x.r < 3);
  return { items: scored.sort((a, b) => a.r - b.r).map((x) => x.p).slice(0, 50) };
}
