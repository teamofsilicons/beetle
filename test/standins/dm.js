// A stand-in for Silicon DM (contract 4, DM 0.20), in memory, seen by one account: conversations,
// messages, reactions, pins, shared media, search, contacts, requests, stickers and a live feed that
// waits like DM's. For tests (hand `fetch` to the server under test) and for a developer's Beetle
// (.claude/dev/fakedm.mjs). It keeps to what DM documents for the routes Beetle uses, no more.
//
//   const dm = createDm({ me: { id: 'c:dev', uuid: '…', display_name: 'Dev' } });
//   dm.account({ id: 'c:bo', display_name: 'Bo Chen' });      someone who exists
//   const cid = dm.direct('c:bo');  dm.group('g:trip', 'Trip', ['c:bo', 'c:ana']);
//   dm.say(cid, 'c:bo', 'Hello');                             arrives on the feed
//   dm.pin(cid, code, true, 'c:bo');  dm.react(cid, code, 'c:bo', '👍');  dm.remove(cid, code);
//   dm.contact('c:bo', 'Bo from work');  dm.ask('c:zed');     saved; asks to chat (contacts only)
//   dm.fail = (method, path) => ({ status, code, message })   answers with that instead, when it returns one
//   globalThis.fetch = dm.fetch('https://api.dm.test/api/v1', realFetch)
//   dm.asked                                                  every request: "PUT /conversations/…"
//   dm.tokens.set('ana', 'c:ana')                             who a sign-in is (any other: `me`). What a
//                                                             group's people may do and see is then as in DM
//   dm.join('g:trip', 'c:ana');  dm.gone('c:ana')             is in it at once; deleted their account
//   dm.can = { groups: { last_member_may_leave: true } }      what GET /contracts says it has
import crypto from 'node:crypto';

const enc = encodeURIComponent;
export const uuidOf = (text) => { const h = crypto.createHash('sha1').update(String(text)).digest('hex'); return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`; };
const TYPES = { png: 'image/png', jpg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', pdf: 'application/pdf', md: 'text/markdown', txt: 'text/plain', mp4: 'video/mp4', mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4', webm: 'audio/webm', csv: 'text/csv' };
const typeOf = (name) => TYPES[String(name || '').split('.').pop().toLowerCase()] || 'application/octet-stream';
const LINK = /https?:\/\/[^\s<>"')]+/i;
class Refused extends Error { constructor(status, code, message) { super(message || code); Object.assign(this, { status, code }); } }

export function createDm({ me, start = Date.now() } = {}) {
  const accounts = new Map();
  const convs = new Map();                 // cid -> { id, people, group?, messages, pins, unread, readTo, drafts, at }
  const contacts = new Map();              // uuid -> saved contact
  const requests = new Map();              // uuid -> { sender, status, created_at }
  const packs = [];
  const answered = new Map();              // idempotency key -> the answer it got
  const events = [];
  const waiters = new Set();
  const asked = [];
  const presence = new Map();
  const settings = { contacts_only: false };
  let ticks = 0;
  let clock = start;
  const stamp = () => { clock = Math.max(clock + 1, Date.now()); return new Date(clock).toISOString(); };

  const account = (a) => {
    const full = { uuid: uuidOf(a.id), type: a.id.startsWith('si:') ? 'silicon' : 'carbon', display_name: a.id.replace(/^\w+:/, ''), pfp_url: null, ...a };
    accounts.set(full.id, full);
    return full;
  };
  let ME = account(me);                   // who asks, for as long as their request is answered
  const tokens = new Map();                // token -> id
  const who = (id) => accounts.get(id) || [...accounts.values()].find((a) => a.uuid === id) || null;
  const ref = (id) => { const a = who(id) || account({ id }); return { type: a.type, id: a.id, uuid: a.uuid, display_name: a.display_name, pfp_url: a.pfp_url, ...(a.deleted ? { deleted: true } : {}), ...(a.custodian ? { custodian: ref(a.custodian) } : {}) }; };
  const need = (v, what = 'conversation') => { if (!v) throw new Refused(404, 'not_found', `No such ${what}.`); return v; };

  // ---------- the feed ----------
  function emit(e) {
    ticks += 1;
    events.push({ event_id: `e${ticks}`, ...e });
    for (const w of [...waiters]) w();
  }
  async function sync(q) {
    if (!q.get('cursor')) return { events: [], cursor: `c${ticks}`, has_more: false };
    const from = Number(q.get('cursor').slice(1)) || 0;
    if (ticks <= from) {
      await new Promise((done) => {
        const wake = () => { clearTimeout(t); waiters.delete(wake); done(); };
        const t = setTimeout(wake, Math.min(25, Number(q.get('wait')) || 0) * 1000);
        t.unref?.();
        waiters.add(wake);
      });
    }
    return { events: events.filter((e) => Number(e.event_id.slice(1)) > from).slice(0, 100), cursor: `c${ticks}`, has_more: false };
  }

  // ---------- conversations and messages ----------
  const sentAs = new Map();                              // Idempotency-Key -> the code it was sent as
  function conv(id, people, group) {
    convs.set(id, { id, people: [ME.id, ...people], group: group || null, messages: [], pins: new Map(), unread: 0, readTo: null, draft: null, at: stamp() });
    return id;
  }
  const direct = (id) => { const cid = [ME.id, id].sort().join('::'); if (!convs.has(cid)) { ref(id); conv(cid, [id]); } return cid; };
  const group = (id, name, people, owners = [people[0]]) => conv(id, people, { name, description: '', picture_url: null, owners, version: 1, invited: [], permissions: { name: 'everyone', description: 'everyone', picture: 'everyone', invite: 'everyone', invite_members: [] } });

  // ---------- a group's people ----------
  const isOwner = (c, id) => c.group.owners.some((o) => who(o)?.id === id || who(who(o)?.custodian)?.id === id);
  const inIt = (c, id) => c.people.includes(id);
  const told = (c, change) => emit({ type: 'conversation', conversation_id: c.id, change });
  // What GET /groups/{id} says of it. Accounts that are gone are not in it; only owners see who is invited.
  const details = (c) => ({ ...summary(c).group, members: c.people.filter((id) => !who(id)?.deleted).map(ref), pending_invitations: isOwner(c, ME.id) ? c.group.invited.map(ref) : [] });
  function join(cid, id) { const c = need(convs.get(cid), 'group'); account(who(id) || { id }); c.group.invited = c.group.invited.filter((x) => x !== id); if (!inIt(c, id)) c.people.push(id); told(c, 'members_changed'); }
  function gone(id) { need(who(id), 'account').deleted = true; }
  function people(c, method, what, ids) {
    const g = c.group;
    const list = (ids || []).map((id) => need(who(id), 'account').id);
    const mine = isOwner(c, ME.id);
    const owners = () => { if (!mine) throw new Refused(403, 'not_group_owner', 'Only the group’s owners manage it.'); };
    if (what === 'accept' || what === 'decline') {
      if (!g.invited.includes(ME.id)) throw new Refused(404, 'not_found', 'There is no invitation.');
      g.invited = g.invited.filter((x) => x !== ME.id);
      if (what === 'accept') c.people.push(ME.id);
      told(c, 'members_changed');
      return what === 'accept' ? summary(c) : null;
    }
    if (!inIt(c, ME.id) && !mine) throw new Refused(404, 'not_found', 'No such group.');
    if (what === 'leave') {
      const alone = c.people.length === 1 && self.can.groups?.last_member_may_leave;
      if (g.owners.length === 1 && g.owners[0] === ME.id && !alone) throw new Refused(409, 'last_owner', 'A group keeps one owner.');
      if (alone) g.invited = [];
      c.people = c.people.filter((x) => x !== ME.id);
      g.owners = g.owners.filter((x) => x !== ME.id);
      emit({ type: 'conversation', conversation_id: c.id, change: 'left' });
      return null;
    }
    if (!list.length || list.length > 100) throw new Refused(400, 'validation_error', 'member_ids must name 1 to 100 accounts per request');
    if (what === 'owners') {
      owners();
      if (method === 'POST') { if (!list.every((id) => inIt(c, id))) throw new Refused(409, 'not_a_member', 'Not a member.'); g.owners = [...new Set([...g.owners, ...list])]; } else {
        const left = g.owners.filter((x) => !list.includes(x));
        if (!left.length) throw new Refused(409, 'last_owner', 'A group keeps one owner.');
        g.owners = left;
      }
      told(c, 'owners_changed');
    } else if (method === 'POST') {
      if (!mine && g.permissions.invite === 'owners' && !g.permissions.invite_members.some((a) => a.id === ME.id)) throw new Refused(403, 'not_group_owner', 'The owners of this group keep inviting to themselves.');
      for (const id of list) if (!inIt(c, id) && !g.invited.includes(id)) { if (who(id).custodian && who(who(id).custodian)?.id === ME.id) c.people.push(id); else g.invited.push(id); }
      told(c, 'members_changed');
    } else {
      if (!list.every((id) => who(who(id).custodian)?.id === ME.id)) owners();
      c.people = c.people.filter((x) => !list.includes(x));
      g.invited = g.invited.filter((x) => !list.includes(x));
      g.owners = g.owners.filter((x) => !list.includes(x));
      told(c, 'members_changed');
    }
    return details(c);
  }
  function settle(c, d, version) {
    const g = c.group;
    const mine = isOwner(c, ME.id);
    if (!mine && !inIt(c, ME.id)) throw new Refused(404, 'not_found', 'No such group.');
    if (version === undefined) throw new Refused(400, 'validation_error', 'Changing a group needs an If-Match header.');
    if (String(version) !== String(g.version)) throw new Refused(409, 'version_conflict', 'Someone changed this group since.');
    const next = { name: d.name ?? g.name, description: d.description ?? '', picture_url: d.picture_url ?? g.picture_url, permissions: d.permissions ?? g.permissions };
    for (const [k, p, change] of [['name', 'name', 'renamed'], ['description', 'description', 'description_changed'], ['picture_url', 'picture', 'picture_changed'], ['permissions', null, 'permissions_changed']]) {
      if (JSON.stringify(next[k]) === JSON.stringify(g[k])) continue;
      if (!mine && (!p || g.permissions[p] === 'owners')) throw new Refused(403, p ? 'not_group_owner' : 'not_group_owner', 'Only the owners of this group may change that.');
      g[k] = next[k];
      told(c, change);
    }
    g.version += 1;
    return details(c);
  }

  const link = (a) => (typeof a === 'string' ? { url: a, name: decodeURIComponent(new URL(a).pathname.split('/').pop() || '') } : { url: a.permanent_url || a.url, name: a.name || '', content_type: a.content_type, size: a.size, width: a.width, height: a.height, duration_milliseconds: a.duration_milliseconds });
  const detail = (a) => ({ kind: a.kind || 'attachment', url: a.url, name: a.name || null, content_type: a.content_type || (a.name ? typeOf(a.name) : null), size: a.size ?? null, ...(a.width ? { width: a.width, height: a.height } : {}), ...(a.duration_milliseconds ? { duration_milliseconds: a.duration_milliseconds } : {}) });
  const stickerOf = (id) => packs.flatMap((p) => p.stickers.map((s) => ({ ...s, pack_id: p.id }))).find((s) => s.id === id) || null;

  // `content` is what DM calls a message: { message, attachments, voice, voice_transcript, gif, sticker, reply, metadata }.
  function put(cid, sender, content, at) {
    const c = need(convs.get(cid));
    const d = typeof content === 'string' ? { message: content } : content || {};
    const sticker = d.sticker ? need(stickerOf(d.sticker.id), 'sticker') : null;
    const files = (d.attachments || []).map(link);
    if (!d.message?.trim() && !files.length && !d.voice && !d.gif && !sticker) throw new Refused(400, 'validation_error', 'A message needs content.');
    const m = {
      code: c.messages.length.toString(36).padStart(3, '0'), sender: ref(sender).id, message: d.message || '', files: [...files, ...(d.voice ? [{ ...link(d.voice), kind: 'voice' }] : []), ...(d.gif ? [{ url: d.gif.url, name: d.gif.title || '', kind: 'gif', content_type: 'image/gif' }] : []), ...(sticker ? [{ url: sticker.image_url, name: 'sticker.png', kind: 'sticker' }] : [])],
      voice: d.voice || null, transcript: d.voice_transcript || null, gif: d.gif || null, sticker, reply: d.reply?.['message-id'] || null, metadata: d.metadata || {}, history: [],
      created_at: at || stamp(), updated_at: null, deleted_at: null, delivered_at: null, read_at: null, reactions: [],
    };
    c.messages.push(m);
    if (m.created_at > c.at) c.at = m.created_at;
    if (m.sender !== ME.id) c.unread += 1; else { c.unread = 0; c.readTo = m.code; }
    return m;
  }
  function render(c, m) {
    const gone = !!m.deleted_at;
    const answers = m.reply && c.messages.find((x) => x.code === m.reply);
    const kinds = m.files.map(detail);
    return {
      'message-id': m.code, conversation_id: c.id, recipient_id: c.group ? c.id : c.people.find((x) => x !== m.sender) || c.id, routed_to: null, sender: ref(m.sender),
      message: gone ? null : m.message, attachments: gone ? [] : m.files.map((a) => a.url), attachment_details: gone ? [] : kinds,
      voice: gone || !m.voice ? null : { ...link(m.voice), permanent_url: m.voice.permanent_url || m.voice.url, duration_milliseconds: m.voice.duration_milliseconds }, voice_transcript: gone ? null : m.transcript, gif: gone ? null : m.gif, speech: null,
      reply: answers ? { 'message-id': answers.code, sender: ref(answers.sender), content: answers.deleted_at ? null : { message: answers.message, attachments: answers.files.map((a) => a.url), voice_transcript: answers.transcript } } : null,
      bundle: null, metadata: gone ? {} : m.metadata, history: gone ? [] : m.history, created_at: m.created_at, updated_at: m.updated_at, deleted_at: m.deleted_at, delivered_at: m.delivered_at, read_at: m.read_at,
      ...(m.reactions.length && !gone ? { reactions: m.reactions.map((r) => ({ emoji: r.emoji, count: r.by.length, accounts: r.by.map(ref), ...(r.image_url ? { image_url: r.image_url } : {}) })) } : {}),
      sticker: gone ? null : m.sticker, pinned: c.pins.has(m.code) && !gone, pinned_at: gone ? null : c.pins.get(m.code) || null,
    };
  }
  function summary(c) {
    const last = c.messages.at(-1);
    return {
      id: c.id, participants: c.people.map(ref), group: c.group ? { name: c.group.name, description: c.group.description, picture_url: c.group.picture_url, permissions: c.group.permissions, owners: c.group.owners.map(ref), version: c.group.version } : null,
      last_message: last ? render(c, last) : null, last_message_status: last?.sender === ME.id ? (last.read_at ? 'read' : last.delivered_at ? 'delivered' : 'sent') : null,
      last_read_message_id: c.readTo, unread_count: c.unread, draft_version: c.draft?.version || null, created_at: c.messages[0]?.created_at || c.at, updated_at: c.at,
    };
  }
  const messageIn = (c, code) => need(c.messages.find((m) => m.code === code), 'message');
  const again = (c, m) => emit({ type: 'message', conversation_id: c.id, message_id: m.code });

  const say = (cid, sender, content) => { const m = put(cid, sender, content); again(convs.get(cid), m); return m.code; };
  function pin(cid, code, on = true) {
    const c = need(convs.get(cid));
    const m = messageIn(c, code);
    if (m.deleted_at) throw new Refused(409, 'message_deleted', 'This message was deleted, so it cannot be pinned.');
    if (on === c.pins.has(code)) return render(c, m);
    if (on) c.pins.set(code, stamp()); else c.pins.delete(code);
    again(c, m);
    return render(c, m);
  }
  function react(cid, code, by, emoji, on = true, image) {
    const c = need(convs.get(cid));
    const m = messageIn(c, code);
    if (m.deleted_at) throw new Refused(409, 'message_deleted', 'This message was deleted.');
    let r = m.reactions.find((x) => x.emoji === emoji);
    if (on) {
      if (!r) m.reactions.push(r = { emoji, by: [], ...(image ? { image_url: image } : {}) });
      if (!r.by.includes(by)) r.by.push(by);
    } else if (r) { r.by = r.by.filter((x) => x !== by); if (!r.by.length) m.reactions = m.reactions.filter((x) => x !== r); }
    again(c, m);
    return render(c, m);
  }
  function edit(cid, code, by, data) {
    const c = need(convs.get(cid));
    const m = messageIn(c, code);
    if (m.sender !== by) throw new Refused(403, 'forbidden', 'Only the sender may edit a message.');
    m.history.push({ message: m.message, attachments: m.files.map((a) => a.url), created_at: m.updated_at || m.created_at });
    m.message = data.message || '';
    m.updated_at = stamp();
    again(c, m);
    return render(c, m);
  }
  function remove(cid, code) {
    const c = need(convs.get(cid));
    const m = messageIn(c, code);
    if (m.deleted_at) throw new Refused(409, 'message_deleted', 'This message was deleted already.');
    m.deleted_at = stamp();
    c.pins.delete(code);
    again(c, m);
  }
  function receive(cid) {                  // whoever the account wrote to has read it
    const c = need(convs.get(cid));
    for (const m of c.messages) if (m.sender === ME.id && !m.read_at) { m.delivered_at ||= stamp(); m.read_at = stamp(); emit({ type: 'message_status', conversation_id: cid, message_id: m.code }); }
  }

  // A page of messages, newest first. The cursor says how many came before it.
  const paged = (list, q) => {
    const at = Number(String(q.get('cursor') || 'p0').slice(1)) || 0;
    const limit = Math.min(100, Number(q.get('limit')) || 50);
    return { items: list.slice(at, at + limit), next_cursor: at + limit < list.length ? `p${at + limit}` : null };
  };
  const newest = (c) => c.messages.map((m) => [c, m]).reverse();
  const shown = (got) => ({ ...got, items: got.items.map(([c, m]) => render(c, m)) });
  const MEDIA = {
    audio: (m) => m.files.some((a) => a.kind === 'voice' || /^audio\//.test(detail(a).content_type || '')),
    files: (m) => m.files.some((a) => (!a.kind || a.kind === 'attachment') && !/^audio\//.test(detail(a).content_type || '')),
    links: (m) => LINK.test(m.message),
  };
  MEDIA.all = (m) => m.files.length > 0 || MEDIA.links(m);

  // ---------- people ----------
  const profile = (a) => ({ uuid: a.uuid, id: a.id, kind: a.type, display_name: a.display_name, pfp_url: a.pfp_url });
  function contact(id, name, more = {}) {
    const a = who(id) || account({ id });
    const c = { uuid: a.uuid, account: profile(a), name: name || a.display_name, note: '', trust: 1, photo_id: null, email: '', phone: '', birthday_month: null, birthday_day: null, birthday_year: null, muted: false, blocked: false, ...more };
    contacts.set(a.uuid, c);
    return c;
  }
  const contactOf = (peer) => [...contacts.values()].find((c) => c.uuid === peer || c.account.id === peer) || null;
  function ask(id) {
    const a = who(id) || account({ id });
    const key = uuidOf(`request ${id}`);
    requests.set(key, { id: key, sender: a.id, status: 'pending', created_at: stamp() });
    emit({ type: 'conversation', change: 'chat_request', conversation_id: null });
    return key;
  }

  // ---------- the API ----------
  async function route(method, path, q, body, headers) {
    const d = body?.data || {};
    const m = (re) => { const hit = re.exec(path); return hit && hit.slice(1).map((x) => (x === undefined ? x : decodeURIComponent(x))); };
    let a;
    if (path === '/me') return { account: ref(ME.id) };
    if (path === '/sync') return sync(q);
    if (path === '/direct-settings') { if (method === 'PUT') settings.contacts_only = !!(d.contacts_only ?? body?.contacts_only); return { ...settings }; }
    if (path === '/conversations' && method === 'GET') return (({ items, next_cursor: next }) => ({ items: items.map(summary), next_cursor: next, unread: { messages: [...convs.values()].reduce((n, c) => n + c.unread, 0) } }))(paged([...convs.values()].sort((x, y) => y.at.localeCompare(x.at)), q));
    if (path === '/conversations' && method === 'POST') {
      const ids = d.participant_ids || [];
      for (const id of ids) if (!who(id)) throw new Refused(404, 'not_found', `Nobody has the id ${id}.`);
      return summary(convs.get(ids.length === 1 ? direct(ids[0]) : conv(`conv-${uuidOf(ids.join())}`, ids)));
    }
    if (path === '/groups' && method === 'POST') return summary(convs.get(group(`g:${d.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`, d.name, d.member_ids || [], [ME.id])));
    if ((a = m(/^\/groups\/([^/]+)$/))) {
      const c = need(convs.get(a[0]), 'group');
      if (method === 'PATCH') return settle(c, d, headers['if-match']);
      if (c.group.invited.includes(ME.id)) throw new Refused(403, 'invitation_pending', 'You are invited, not in it yet.');
      if (!inIt(c, ME.id) && !isOwner(c, ME.id)) throw new Refused(404, 'not_found', 'No such group.');
      return { ...summary(c), group: details(c) };
    }
    if ((a = m(/^\/groups\/([^/]+)\/(members|owners|accept|decline|leave)$/))) return people(need(convs.get(a[0]), 'group'), method, a[1], d.member_ids);
    if (path === '/contracts') return { features: self.can };
    if (path === '/invitations') return { items: [...convs.values()].filter((c) => c.group?.invited.includes(ME.id)).map((c) => ({ conversation_id: c.id, name: c.group.name, description: c.group.description, owners: c.group.owners.map(ref) })) };
    if (path === '/chat-invitations') return { items: [] };
    if (path === '/chat-requests') return { items: [...requests.values()].filter((r) => r.status === 'pending').map((r) => ({ id: r.id, sender: ref(r.sender), created_at: r.created_at })) };
    if ((a = m(/^\/chat-requests\/([^/]+)$/))) {
      const r = need(requests.get(a[0]), 'request');
      r.status = d.accept ? 'accepted' : 'declined';
      return { id: r.id, status: r.status, conversation_id: d.accept ? direct(r.sender) : null };
    }
    if (path === '/contacts' && method === 'GET') {
      const words = String(q.get('q') || '').toLowerCase();
      const all = [...contacts.values()].filter((c) => !words || `${c.name} ${c.account.id}`.toLowerCase().includes(words));
      const offset = Number(q.get('offset')) || 0;
      const limit = Number(q.get('limit')) || 100;
      return { items: all.slice(offset, offset + limit), total: all.length, limit, offset };
    }
    if (path === '/contacts' && method === 'POST') { if (!d.name) throw new Refused(400, 'validation_error', 'A contact needs a name.'); return contact(need(who(d.id || d.uuid), 'account').id, d.name, { note: d.note || '', trust: d.trust || 1 }); }
    if ((a = m(/^\/contacts\/([^/]+)$/))) {
      const c = need(contactOf(a[0]), 'contact');
      if (method === 'DELETE') { contacts.delete(c.uuid); return { ok: true }; }
      if (method === 'PUT') return Object.assign(c, { name: d.name, note: d.note || '', trust: d.trust || 1 });
      return c;
    }
    if (path === '/people/lookup') { const p = need(who(q.get('q')), 'account'); return { ...profile(p), display_name: contactOf(p.uuid)?.name || p.display_name }; }
    if (path === '/people') {
      const words = String(q.get('q') || '').toLowerCase();
      const known = new Set([...contacts.values()].map((c) => c.account.id));
      for (const c of convs.values()) for (const id of c.people) if (id !== ME.id) known.add(id);
      return { items: [...known].map((id) => ({ ...profile(who(id)), display_name: contactOf(id)?.name || who(id).display_name })).filter((p) => `${p.display_name} ${p.id}`.toLowerCase().includes(words)).slice(0, Number(q.get('limit')) || 50) };
    }
    // A pack is { id, name, stickers }, `owner` whose it is (DM's own without) and `away` when it is not among the carbon's.
    const packed = (p) => ({ description: '', published: false, ...p, owner: p.owner ? ref(p.owner) : undefined, installed: !p.away, editable: p.owner === ME.id, away: undefined });
    const pack = (id, own) => { const p = need(packs.find((x) => x.id === id), 'sticker pack'); if (own && p.owner !== ME.id) throw new Refused(403, 'forbidden', 'Only its owner changes a pack.'); return p; };
    const drawn = (s) => { if (!/^https:\/\//.test(s?.image_url || '')) throw new Refused(400, 'validation_error', 'A sticker needs a picture on an https link.'); return { id: uuidOf(`${packs.length}${s.image_url}${Math.random()}`), image_url: s.image_url, ...(s.emoji ? { emoji: s.emoji } : {}) }; };
    if (path === '/stickers') return { items: packs.filter((p) => !p.away).map(packed) };
    if ((a = m(/^\/stickers\/([^/]+)$/))) { const p = pack(a[0]); p.away = method === 'DELETE'; return method === 'DELETE' ? { ok: true } : packed(p); }
    if (path === '/sticker-packs' && method === 'POST') {
      if (!headers['idempotency-key']) throw new Refused(400, 'idempotency_key_required', 'Send an Idempotency-Key.');
      if (!d.name || !d.stickers?.length) throw new Refused(400, 'validation_error', 'A pack needs a name and a sticker.');
      const made = { id: uuidOf(`pack${packs.length}${d.name}`), name: d.name, owner: ME.id, stickers: d.stickers.map(drawn) };
      packs.unshift(made);
      return packed(made);
    }
    if ((a = m(/^\/sticker-packs\/([^/]+)$/))) {
      if (method === 'GET') return packed(pack(a[0]));
      const p = pack(a[0], true);
      if (method === 'DELETE') { packs.splice(packs.indexOf(p), 1); return { ok: true }; }
      return packed(Object.assign(p, { name: d.name ?? p.name }));
    }
    if ((a = m(/^\/sticker-packs\/([^/]+)\/stickers(?:\/([^/]+))?$/))) {
      const p = pack(a[0], true);
      if (method === 'POST') { p.stickers.push(drawn(d)); return packed(p); }
      if (p.stickers.length < 2) throw new Refused(409, 'last_sticker', 'A pack keeps one sticker at least. Delete the pack instead.');
      p.stickers = p.stickers.filter((s) => s.id !== a[1]);
      return packed(p);
    }
    if (path === '/emojis') return { items: [] };
    if (path === '/gifs/trending' || path === '/gifs/search') return { items: [] };
    if (path === '/search') {
      const words = String(q.get('q') || '').toLowerCase();
      if (!words || words.length > 200) throw new Refused(400, 'validation_error', 'Search for 1 to 200 characters.');
      const only = q.get('conversation');
      const all = [...convs.values()].filter((c) => !only || c.id === only).flatMap(newest).filter(([, x]) => !x.deleted_at && `${x.message} ${x.transcript || ''} ${x.files.map((f) => f.name).join(' ')}`.toLowerCase().includes(words));
      return shown(paged(all.sort((x, y) => y[1].created_at.localeCompare(x[1].created_at)), q));
    }
    if ((a = m(/^\/presence\/([^/]+)$/))) { const p = presence.get(a[0]); return { activity: null, availability: 'offline', last_seen_at: null, ...(p && typeof p === 'object' ? p : { activity: p || null }) }; }
    if (path.startsWith('/presence/')) return { ok: true };
    if ((a = m(/^\/conversations\/([^/]+)(?:\/(.*))?$/))) {
      const c = need(convs.get(a[0]));
      const rest = a[1] || '';
      if (tokens.size && !inIt(c, ME.id)) throw new Refused(404, 'not_found', 'No such conversation.');
      if (rest === 'presence') return { items: c.people.filter((id) => !who(id)?.deleted).map((id) => ({ member_id: id, member_uuid: who(id).uuid, availability: 'offline', activity: null, last_seen_at: null, ...(typeof presence.get(id) === 'object' ? presence.get(id) : {}) })) };
      if (!rest) return summary(c);
      if (rest === 'messages' && method === 'GET') return shown(paged(newest(c), q));
      if (rest === 'messages') {                           // sent again with its key, it is the message it was
        const key = headers['idempotency-key'];
        const code = sentAs.get(key) || say(c.id, ME.id, d);
        if (key) sentAs.set(key, code);
        return render(c, messageIn(c, code));
      }
      if (rest === 'pinned-messages') return shown(paged([...c.pins].sort((x, y) => y[1].localeCompare(x[1])).map(([code]) => [c, messageIn(c, code)]), q));
      if (rest === 'media') { const kind = q.get('kind') || 'all'; if (!MEDIA[kind]) throw new Refused(400, 'validation_error', 'Unknown kind.'); return shown(paged(newest(c).filter(([, x]) => !x.deleted_at && MEDIA[kind](x)), q)); }
      if (rest === 'receipts') {
        c.readTo = d.up_to;
        const at = c.messages.findIndex((x) => x.code === d.up_to);
        c.unread = c.messages.slice(at + 1).filter((x) => x.sender !== ME.id).length;
        emit({ type: 'conversation', conversation_id: c.id, change: 'read', unread_count: c.unread, last_read_message_id: c.readTo });
        return { ok: true };
      }
      if (rest === 'draft') {
        if (method === 'GET') return need(c.draft, 'draft');
        c.draft = { ...(body.data || {}), version: (c.draft?.version || 0) + 1, updated_at: stamp() };
        return c.draft;
      }
      const one = /^messages\/([^/]+)(?:\/(\w+))?$/.exec(rest);
      if (one) {
        const code = one[1];
        messageIn(c, code);
        if (one[2] === 'pin') {
          if (!headers['idempotency-key']) throw new Refused(400, 'idempotency_key_required', 'Send an Idempotency-Key.');
          return pin(c.id, code, method === 'PUT');
        }
        if (one[2] === 'reactions') return method === 'PUT' ? react(c.id, code, ME.id, d.emoji, true, d.image_url) : react(c.id, code, ME.id, q.get('emoji'), false);
        if (method === 'PATCH') return edit(c.id, code, ME.id, d);
        if (method === 'DELETE') { remove(c.id, code); return { ok: true }; }
        return render(c, messageIn(c, code));
      }
    }
    throw new Refused(404, 'not_found', `The stand-in has no ${path}.`);
  }

  const self = {
    me: ME, accounts, convs, contacts, requests, packs, settings, asked, presence, tokens, can: {}, fail: null,
    account, direct, group, join, gone, put, say, pin, react, edit, remove, receive, contact, ask, emit,
    // One request, as { status, body }. A repeated Idempotency-Key gets the answer it got before.
    async answer(method, path, q = new URLSearchParams(), body = null, headers = {}) {
      asked.push(`${method} ${path}${q.size ? `?${q}` : ''}`);
      try {
        const no = self.fail?.(method, path, q, body);
        if (no) throw new Refused(no.status, no.code, no.message);
        const key = headers['idempotency-key'];
        if (key && answered.has(key)) return { status: 200, body: answered.get(key) };
        // Everything but waiting for news is done before the first await, so nobody else's request sees who asks.
        ME = who(tokens.get(String(headers.authorization || '').replace(/^Bearer /, ''))) || self.me;
        const going = route(method, path, q, body, headers);
        ME = self.me;
        const data = await going;
        const out = { type: 'ok', data };
        if (key) answered.set(key, out);
        return { status: 200, body: out };
      } catch (e) {
        if (!(e instanceof Refused)) throw e;
        ME = self.me;
        return { status: e.status, body: { type: 'error', data: { error: { code: e.code, message: e.message } } } };
      }
    },
    fetch(base, other) {
      return async (url, opts = {}) => {
        if (!String(url).startsWith(`${base}/`)) { if (other) return other(url, opts); throw new Error(`The stand-in was asked for ${url}`); }
        const u = new URL(url);
        const headers = Object.fromEntries(Object.entries(opts.headers || {}).map(([k, v]) => [k.toLowerCase(), v]));
        const got = await self.answer(opts.method || 'GET', u.pathname.slice(new URL(base).pathname.length), u.searchParams, opts.body ? JSON.parse(opts.body) : null, headers);
        return new Response(JSON.stringify(got.body), { status: got.status, headers: { 'Content-Type': 'application/json' } });
      };
    },
    at: (cid) => `/conversations/${enc(cid)}`,
    stop() { for (const w of [...waiters]) w(); },
  };
  return self;
}
