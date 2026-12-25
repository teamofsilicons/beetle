// A chat's interface while people have it open: everyone who sees it hears of a change, and what
// someone does with it (a button, a tick, words typed) is kept, and reaches the silicon that made it.
// What an app sends and reads here is written in docs/standard-interface.md.
import * as custom from './custom.js';
import * as chats from './chats.js';
import * as dm from './dm.js';
import * as dmchat from './dmchat.js';
import * as feed from './feed.js';
import * as history from './interface-history.js';
import * as silicons from './silicons.js';
import * as standard from './interface-standard.js';
import * as sup from './supervisor.js';
import * as whose from './interface-whose.js';
import { HttpError, bad, now } from './util.js';

// ---------- telling the people who see it ----------

const open = new Map();                    // conversation -> the streams open on it: { session, send }

// Follows the interface of a chat for one open stream (/api/chats/:cid/events). Answers what stops it.
export function follow(session, cid, send) {
  const one = { session, send };
  if (!open.has(cid)) open.set(cid, new Set());
  open.get(cid).add(one);
  return () => { const all = open.get(cid); all?.delete(one); if (all && !all.size) open.delete(cid); };
}

// `at`: a place as interface-whose.js answers it. A group's event goes to who is in it now.
export function tell(at, event) {
  const cid = whose.cidOf(at);
  // The page's one stream says which chat with `key`: the value's own key goes as `item` there.
  const paged = { ...event, ...(event.type === 'storage' ? { item: event.key } : {}), cid, key: `c:${cid}` };
  if (!at.group) {
    sup.notify(at.handle, { ...event, carbon: at.carbon });
    if (cid) feed.tell(at.carbon, paged);
  } else for (const m of at.members) if (!m.silicon) feed.tell(m.id, paged);
  for (const one of open.get(cid) || []) {
    if (at.group ? whose.isIn(at, one.session.account) : one.session.account.id === at.carbon) one.send(event);
  }
}
export const changed = (at, version) => tell(at, { type: 'custom', version });

// `from`: the page that wrote it, so it knows its own.
export function store(at, key, value, since = null, from = null) {
  const c = custom.read(at);
  // Written again as it was: nobody is told, so two pages whose scripts answer each other come to rest.
  if (Object.hasOwn(c.storage, key) ? JSON.stringify(c.storage[key]) === JSON.stringify(value) : value == null) return { storage: c.storage, kept: true, mark: c.marks?.[key] };
  const r = custom.setStorage(at, null, key, value, since);
  if (r.kept) tell(at, { type: 'storage', key, value: value ?? null, mark: r.mark, ...(from ? { from } : {}) });
  return r;
}

// What one person's pages may write in a minute: a script there that never stops is told to.
const WRITES = 240;
const wrote = new Map();
export function mayWrite(at, me) {
  const key = `${custom.sameAs(at)}|${me}`;
  const now = Date.now();
  const had = wrote.get(key);
  const w = had && now - had.at < 60000 ? had : { at: now, n: 0 };
  w.n += 1;
  wrote.set(key, w);
  if (wrote.size > 2000) wrote.delete(wrote.keys().next().value);
  if (w.n > WRITES) throw new HttpError(429, 'rate_limited', 'This interface keeps too much, too fast.', 'Try again in a minute.');
}

// ---------- what someone did ----------

const done = new Map();                    // place and person -> taps answered lately, by the id the app gave them
const said = new Map();                    // place and person -> when their last taps reached a silicon
const ID = /^[\w.:-]{6,80}$/;
const MESSAGE = /^[\w.:-]{1,120}$/;
const PER_MINUTE = 30;                     // each one is a turn of the silicon's

const gone = (what) => new HttpError(409, 'changed', `${what} is not there any more.`, 'The interface changed meanwhile. It is read again now.');
const quote = (s, n = 200) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return `“${t.length > n ? `${t.slice(0, n - 1)}…` : t}”`; };

// What was said in a message picked from its menu, when it can be read.
async function messageText(session, at, id) {
  try {
    if (/^dm-/.test(id)) {
      const cid = whose.cidOf(at) || dmchat.known(session, silicons.load(at.handle));
      return cid ? String((await dm.message(session, cid, id.slice(3)))?.message || '') : '';
    }
    return at.handle ? String(chats.localHistory(at.handle, session.account.id).entries.find((e) => e.id === id)?.text || '') : '';
  } catch { return ''; }
}

// What it did in words, and what is kept of it. Throws when the part is not there, or can't hold it.
async function read(session, at, body) {
  const live = custom.read(at);
  const std = live.standard;
  const me = session.account.id;
  if (body.action !== undefined) {
    const a = std.actions.find((x) => x.id === String(body.action));
    if (!a) throw gone('That button');
    if (!a.tells) throw bad('That button is not one the silicon hears of.');
    let on = '';
    const message = a.place === 'message' ? String(body.message || '') : '';
    if (a.place === 'message') {
      if (!MESSAGE.test(message)) throw bad('Which message? Give its id.');
      const text = await messageText(session, at, message);
      on = ` on the message ${message.replace(/^dm-/, '')}${text ? `, ${quote(text)}` : ''}`;
    }
    return { item: a, tells: true, words: `tapped ${quote(a.label)}${on}`, data: { kind: 'action', action: a.id, label: a.label, ...(message ? { message: message.replace(/^dm-/, '') } : {}) } };
  }
  const panel = std.panels.find((p) => p.id === String(body.panel ?? ''));
  if (!panel) throw gone('That panel');
  const part = standard.partIn(panel, String(body.part ?? ''));
  if (!part) throw gone('That part');
  const inside = ` in ${quote(panel.title)}`;
  const base = { item: panel, data: { panel: panel.id, part: part.id } };
  const kept = part.key !== undefined ? live.storage[part.key] : undefined;
  if (part.type === 'list') {
    const what = String(body.do || '');
    const { rows, row, same } = standard.changeRows(part, kept, { do: what, item: body.item, text: body.text, value: body.value }, me, now());
    const verb = { add: `added ${quote(row?.text)} to`, remove: `removed ${quote(row?.text)} from`, check: `${body.value ? 'ticked' : 'unticked'} ${quote(row?.text)} in` }[what];
    return { ...base, key: part.key, value: rows, same, tells: !!part.tells && !same, words: `${verb} ${quote(panel.title)}`, data: { ...base.data, kind: 'list', key: part.key, do: what, row: row || null } };
  }
  if (part.type === 'button' || part.type === 'tap') {
    if (!part.tells) throw bad('That button is not one the silicon hears of.');
    return { ...base, tells: true, words: `tapped ${quote(part.label || part.icon || part.id)}${inside}`, data: { ...base.data, kind: 'button', label: part.label || part.id } };
  }
  if (!['check', 'toggle', 'select', 'input'].includes(part.type)) throw bad('That part is only to look at.');
  const value = standard.valueOf(part, body.value);
  const name = part.text || part.label || part.placeholder || part.id;
  if (part.type === 'input' && body.submit === true) {
    if (!part.button) throw bad('That field has no button.');
    if (value === null) throw bad('Write something first.');
    return { ...base, tells: true, ...(part.key ? { key: part.key, value: null } : {}), words: `wrote ${quote(value, 1000)} in ${quote(name)}${inside}`, data: { ...base.data, kind: 'input', value } };
  }
  if (!part.key) throw bad('That field is handed over with its button.');
  const words = part.type === 'check' ? `${value ? 'ticked' : 'unticked'} ${quote(name)}` : part.type === 'toggle' ? `turned ${value ? 'on' : 'off'} ${quote(name)}`
    : part.type === 'select' ? `chose ${quote(part.options.find((o) => o.value === value)?.label)} for ${quote(name)}` : value === null ? `cleared ${quote(name)}` : `wrote ${quote(value, 1000)} in ${quote(name)}`;
  const same = JSON.stringify(kept ?? null) === JSON.stringify(value);
  return { ...base, key: part.key, value, same, tells: !!part.tells && !same, words: `${words}${inside}`, data: { ...base.data, kind: part.type, key: part.key, value } };
}

// Who hears it: the silicon that made that button or panel, while it is in the group; else the one
// that changed the interface last.
function hearer(at, by) {
  if (at.handle) return at.handle;
  const here = (id) => id && at.members.some((m) => m.id === id) && silicons.exists(id.slice(3));
  const others = history.open(at).ix.moves.map((m) => m.by).reverse();
  const id = [by, ...others, ...at.members.filter((m) => m.silicon).map((m) => m.id)].find(here);
  return id ? id.slice(3) : null;
}

async function pass(session, at, did, id) {
  const handle = hearer(at, did.item.by);
  if (!handle) return { told: false, why: 'The silicon that made this is not in the group any more.' };
  const spec = silicons.load(handle);
  const me = session.account;
  const key = `${custom.sameAs(at)}|${me.id}`;
  const recent = (said.get(key) || []).filter((t) => Date.now() - t < 60000);
  if (recent.length >= PER_MINUTE) return { told: false, why: `That is a lot at once. ${spec.displayName || spec.id} hears of the next one in a minute.` };
  said.set(key, [...recent, Date.now()]);
  const conversation = whose.cidOf(at) || (await dmchat.enabled(session).catch(() => false) ? await dmchat.conversation(session, spec).catch(() => null) : null);
  const where = at.group ? `the interface of the group “${at.name}” (${at.group})` : `your interface for them`;
  const target = at.group ? `--group ${at.group}` : `--carbon ${me.id}`;
  const how = conversation ? `To answer, DM them in this chat: dm messages send ${conversation} --text '…'. If nothing needs saying, reply "no reply needed".` : 'Your reply shows in their Beetle chat.';
  try {
    const { later } = await sup.interfaceTing(handle, me.id, `${me.id} (${me.display_name || me.id}) ${did.words}, on ${where}.\nWhat it shows and keeps: beetle-interface show ${target}. ${how}`, { ...did.data, carbon: me.id, ...(at.group ? { group: at.group } : {}) }, conversation, `${key}|${id}`);
    return { told: true, by: spec.id, ...(later ? { later } : {}) };
  } catch (e) {
    return { told: false, by: spec.id, why: e.code === 'not_running' ? `${spec.displayName || spec.id} is not running, so it didn’t hear that.` : e.message };
  }
}

export async function tap(session, at, body) {
  if (!at) throw gone('That');
  const id = String(body.id || '');
  if (!ID.test(id)) throw bad('Each tap needs an id of its own: a new random one.');
  const key = `${custom.sameAs(at)}|${session.account.id}`;
  if (!done.has(key)) {
    done.set(key, new Map());
    if (done.size > 2000) done.delete(done.keys().next().value);
  }
  const mine = done.get(key);
  if (mine.has(id)) return mine.get(id);
  const work = (async () => {
    const did = await read(session, at, body);
    const out = { ok: true, told: false, storage: {}, marks: {} };
    if (did.key !== undefined) {
      // Read again just before it is written, so two taps at once both count (nothing waits in between).
      const again = did.data.kind === 'list' ? standard.changeRows(partNow(at, body), custom.read(at).storage[did.key], { do: did.data.do, item: body.item, text: body.text, value: body.value }, session.account.id, did.data.row?.at || now()).rows : did.value;
      const r = did.same ? { mark: undefined } : store(at, did.key, again);
      out.storage[did.key] = again ?? null;
      if (r.mark !== undefined) out.marks[did.key] = r.mark;
    }
    if (did.tells) {
      const r = await pass(session, at, did, id);
      out.told = r.told;
      if (r.by) out.by = r.by;
      if (r.later) out.later = true;
      if (r.why) out.why = r.why;
    }
    return out;
  })();
  mine.set(id, work);
  if (mine.size > 200) mine.delete(mine.keys().next().value);
  work.catch(() => mine.delete(id));       // one that failed may be tried again
  return work;
}
const partNow = (at, body) => {
  const part = standard.partIn(custom.read(at).standard.panels.find((p) => p.id === String(body.panel)), String(body.part));
  if (!part) throw gone('That part');
  return part;
};
