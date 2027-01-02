// The stand-in for Silicon DM (dm.js) for several people at once. Each has one of their own, as they see it, and what one of them
// does in a conversation happens for the others in it. Who is who is the stand-in for Silicon Accounts' to say (accounts.js).
//
//   const dms = createDms({ accounts });
//   dms.say('c:ana.acme', 'c:dev.acme', 'Hello')                 a message, now
//   dms.talk('c:ana.acme', 'c:dev.acme', [['c:ana.acme', 'Hi', 90], ['c:dev.acme', 'Hello', 88]], { unread: 1 })     minutes ago
//   dms.group('g:launch', 'Launch', ['c:dev.acme', 'c:ana.acme'])
//   dms.answers = (silicon, text) => 'words'                      what a silicon says to a message, after a moment; null: nothing
//   dms.handle(req, res, path)                                    path: what follows DM's address, /conversations…
import { bodyOf, send } from './accounts.js';
import { createDm } from './dm.js';

export function createDms({ accounts }) {
  const each = new Map();                  // uuid -> their DM
  const asRef = (a) => ({ id: a.id, uuid: a.uuid, type: a.kind, display_name: a.display_name, pfp_url: a.pfp_url, ...(a.custodian ? { custodian: accounts.all.get(a.custodian)?.id } : {}) });

  // Everybody there is, known to this one; somebody with another id than before is the same person in every conversation.
  function learn(dm) {
    for (const a of accounts.all.values()) {
      const had = [...dm.accounts.values()].find((x) => x.uuid === a.uuid);
      if (!had) { dm.account(asRef(a)); continue; }
      if (had.id !== a.id) {
        const was = had.id;
        dm.accounts.delete(was);
        for (const c of dm.convs.values()) {
          c.people = c.people.map((x) => (x === was ? a.id : x));
          for (const m of c.messages) if (m.sender === was) m.sender = a.id;
          if (c.group) { c.group.owners = c.group.owners.map((x) => (x === was ? a.id : x)); c.group.invited = c.group.invited.map((x) => (x === was ? a.id : x)); }
        }
        dm.accounts.set(a.id, had);
      }
      Object.assign(had, asRef(a));
    }
    return dm;
  }
  function of(who) {
    const a = accounts.get(who);
    if (!a) throw new Error(`Nobody has the id ${who}.`);
    if (!each.has(a.uuid)) { const dm = createDm({ me: asRef(a) }); dm.can = { groups: { last_member_may_leave: true } }; each.set(a.uuid, dm); }
    return learn(each.get(a.uuid));
  }
  // The conversation `cid` of `from` as another one in it has it, and made for them where it isn't yet.
  function there(to, from, cid) {
    const dm = of(to);
    if (!dm.convs.has(cid)) {
      const c = from.convs.get(cid);
      if (c.group) { dm.group(cid, c.group.name, c.people.filter((x) => x !== dm.me.id)); Object.assign(dm.convs.get(cid), { group: c.group, people: [...c.people] }); } else dm.direct(from.me.id);
    }
    return dm;
  }
  const others = (from, cid) => { const c = from.convs.get(cid); return c ? [...new Set([...c.people, ...(c.group?.invited || [])])].filter((x) => x !== from.me.id && accounts.get(x)?.kind === 'carbon') : []; };
  const share = (from, cid, fn) => { for (const id of others(from, cid)) fn(there(id, from, cid)); };

  function put(from, cid, content, at) {
    const m = from.put(cid, from.me.id, content, at);
    from.emit({ type: 'message', conversation_id: cid, message_id: m.code });
    share(from, cid, (dm) => { dm.put(cid, from.me.id, content, m.created_at); dm.emit({ type: 'message', conversation_id: cid, message_id: m.code }); });
    return m.code;
  }
  function answerBack(from, cid, text) {
    const c = from.convs.get(cid);
    const other = !c?.group && c?.people.find((x) => x.startsWith('si:'));
    const words = other && self.answers(other, text);
    if (!words) return;
    setTimeout(() => { try { from.receive(cid); } catch { /* gone meanwhile */ } }, 500).unref();
    setTimeout(() => { try { from.say(cid, other, words); } catch { /* the same */ } }, 1500).unref();
  }

  // What somebody did in a conversation, for the others in it.
  function after(from, method, path, body, data) {
    let m = /^\/conversations\/([^/]+)\/(.+)$/.exec(path);
    if (m) {
      const cid = decodeURIComponent(m[1]);
      const rest = m[2];
      const d = body?.data || {};
      if (rest === 'messages') {
        const code = data['message-id'];
        share(from, cid, (dm) => {
          if (dm.convs.get(cid).messages.some((x) => x.code === code)) return;             // sent again with its key
          dm.put(cid, from.me.id, d, data.created_at);
          dm.emit({ type: 'message', conversation_id: cid, message_id: code });
        });
        if (!/^\/model /.test(d.message || '')) answerBack(from, cid, d.message || '');
        return;
      }
      if (rest === 'receipts') { share(from, cid, (dm) => dm.receive(cid)); return; }
      const one = /^messages\/([^/]+)(?:\/(\w+))?$/.exec(rest);
      if (!one) return;
      share(from, cid, (dm) => {
        if (one[2] === 'pin') dm.pin(cid, one[1], method === 'PUT');
        else if (one[2] === 'reactions') { if (method === 'PUT') dm.react(cid, one[1], from.me.id, d.emoji, true, d.image_url); else { const e = data?.reactions || []; const c = dm.convs.get(cid).messages.find((x) => x.code === one[1]); for (const r of [...c.reactions]) if (!e.some((x) => x.emoji === r.emoji && x.accounts.some((a) => a.id === from.me.id))) dm.react(cid, one[1], from.me.id, r.emoji, false); } } else if (method === 'PATCH') dm.edit(cid, one[1], from.me.id, d);
        else if (method === 'DELETE') dm.remove(cid, one[1]);
      });
      return;
    }
    m = /^\/groups(?:\/([^/]+))?/.exec(path);
    if (!m) return;
    const cid = m[1] ? decodeURIComponent(m[1]) : data?.id;
    const c = from.convs.get(cid);
    if (!c) return;
    for (const dm of each.values()) if (dm !== from && dm.convs.has(cid)) { Object.assign(dm.convs.get(cid), { people: [...c.people], group: c.group }); dm.emit({ type: 'conversation', conversation_id: cid, change: 'members_changed' }); }
    share(from, cid, (dm) => dm.emit({ type: 'conversation', conversation_id: cid, change: 'members_changed' }));
  }

  const self = {
    each, of, answers: () => null, away: false,
    say: (a, b, text) => { const from = of(a); return put(from, from.direct(b), { message: text }); },
    talk(a, b, lines, { unread = 0 } = {}) {
      const from = of(a);
      const cid = from.direct(b);
      for (const [who, text, minutes] of lines) {
        const at = new Date(Date.now() - minutes * 60000).toISOString();
        if (accounts.get(who)?.kind === 'silicon') from.put(cid, who, { message: text }, at); else put(of(who), of(who).direct(who === from.me.id ? b : from.me.id), { message: text }, at);
      }
      for (const dm of [from, ...(accounts.get(b)?.kind === 'carbon' ? [of(b)] : [])]) {
        const c = dm.convs.get(cid);
        c.unread = dm === from ? unread : 0;
        c.readTo = c.messages.at(-1 - c.unread)?.code || null;
        for (const m of c.messages) if (m.sender === dm.me.id) { m.delivered_at = m.created_at; m.read_at = m.created_at; }
      }
      return cid;
    },
    group(cid, name, people, owners = [people[0]]) {
      const from = of(people[0]);
      from.group(cid, name, people.slice(1), owners);
      share(from, cid, () => {});
      return { say: (who, text, minutes = 0) => put(there(who, from, cid), cid, { message: text }, new Date(Date.now() - minutes * 60000).toISOString()) };
    },
    async handle(req, res, route) {
      const u = new URL(route, 'http://dm.test');
      if (self.away) return send(res, 503, { type: 'error', data: { error: { code: 'unavailable', message: 'Silicon DM is away.' } } });
      const a = accounts.who((/^Bearer (.+)$/.exec(req.headers.authorization || '') || [])[1], 'dm');
      if (!a) return send(res, 401, { type: 'error', data: { error: { code: 'unauthenticated', message: 'Sign in again.' } } });
      const dm = of(a.uuid);
      const body = req.method === 'GET' ? null : await bodyOf(req);
      const got = await dm.answer(req.method, u.pathname, u.searchParams, body, req.headers);
      if (got.status === 200 && req.method !== 'GET') after(dm, req.method, u.pathname, body, got.body.data);
      // Groups they are only asked into aren't in their list.
      if (u.pathname === '/conversations' && req.method === 'GET' && got.status === 200) got.body = { ...got.body, data: { ...got.body.data, items: got.body.data.items.filter((c) => c.participants.some((p) => p.uuid === a.uuid)) } };
      return send(res, got.status, got.body);
    },
    stop() { for (const dm of each.values()) dm.stop(); },
  };
  return self;
}
