// Reports: somebody tells Beetle's team that something is wrong, with a message, a person, a silicon, a group or an
// invitation. What the team gets is what the reporter was shown, word for word, and nothing more of their chats.
//
//   data/trust/reports/<id>/   report.json    what arrived. Written once and never again
//                              steps.jsonl    what was done with it since, a line each: opened, looking, note, passed, again, done …
//   data/trust/safety/<id>/    the same for a child's safety: opened only by who has the right for it, and kept as the law asks
//
// A look comes first: POST /api/reports/look reads what is reported, with the reporter's own sign-in, and answers the exact
// list that would be sent, signed. POST /api/reports sends that list back with the kind and their words. So what is written
// down is what they saw, and nobody can report words that were never written.
//
// The admin panel calls the functions under "for the admin panel" (docs/trust.md). Nothing of a report goes into an email,
// the server's log or the analytics: who listens (`onNew`) is told its number, its kind and when it has to be looked at.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import * as chats from './chats.js';
import { config } from './config.js';
import * as contacts from './contacts.js';
import * as dm from './dm.js';
import * as dmchat from './dmchat.js';
import * as feed from './feed.js';
import * as groupLinks from './group-links.js';
import * as may from './may.js';
import * as records from './records.js';
import * as silicons from './silicons.js';
import * as social from './social.js';
import * as blocks from './trust-blocks.js';
import * as limits from './trust-limits.js';
import * as trust from './trust.js';
import { HELP, KINDS, REPORT, RESULTS, kindOf } from './trust-words.js';
import { HttpError, appendJsonl, bad, id, notFound, now, readJson, readJsonl } from './util.js';

const DAY = 86400e3;
const HOUR = 3600e3;
const ALSO = 10;                           // more messages of the same chat, if the reporter picks them
const TEXT = 20000;
const AGAIN = 183 * DAY;                   // how long a reporter can say that our decision was wrong
const KEEP = 365 * DAY;                    // after it was settled. A child's safety: after it was last passed on, or settled
const folders = { plain: path.join(config.dataDir, 'trust', 'reports'), safety: path.join(config.dataDir, 'trust', 'safety') };
const ID = /^r_[a-f0-9]{16}$/;
const CID = /^(c:)(?=(g|c|si):)/;          // a chat's key in the list is its address with "c:" in front

export const kinds = () => ({ title: REPORT.title, text: REPORT.text, sent: REPORT.sent, words: REPORT.words, send: REPORT.send, cancel: REPORT.cancel, kinds: KINDS.map(({ id: k, label, about, asks, words }) => ({ id: k, label, about, help: HELP[k] || null, asks: asks || [], ...(words ? { words } : {}) })) });

// No limit stops these: a child's safety, somebody in danger.
export const always = (kind) => kindOf(kind)?.always === true;

// ---------- the look ----------

const line = (label, value, kind = 'text') => ({ label, value: String(value).slice(0, TEXT), kind });
const clean = (s, n) => String(s ?? '').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, ' ').trim().slice(0, n);
const named = (x) => (x?.name && x.name !== x.id ? `${x.name} (${x.id})` : x?.id || '');
const siliconHere = (ref) => { const h = String(ref || '').replace(/^si:/, ''); return records.has(h) ? silicons.load(h) : null; };
const canSee = (session, spec) => !!session && may.may(session, 'use', spec);
const filesOf = (e) => (e.attachments || []).map((a) => ({ name: a.name || chats.labelOf([a]), kind: a.voice ? 'voice note' : a.kind, type: a.mime || null, link: a.link || (/^https:/.test(a.url || '') ? a.url : null), ...(a.transcript ? { said: clean(a.transcript, TEXT) } : {}) }));
const messageOf = (e) => ({ id: e.id, at: e.at, from: { id: e.from?.id || '', name: e.from?.name || '', kind: e.from?.kind || '' }, text: clean(e.text, TEXT), files: filesOf(e) });

// The chat somebody means: `s:<handle>` for one with a silicon, or its address (`cid`, as in the list).
async function chatOf(session, chat) {
  const v = clean(chat, 400);
  const own = /^s:([a-z0-9][a-z0-9_.-]+)$/.exec(v)?.[1];
  const viaDm = await dm.available(session).catch(() => false);
  if (own) {
    const spec = silicons.reachable(session, own);
    const where = { title: `Your chat with ${spec.displayName || spec.id}`, cid: viaDm ? await dmchat.conversation(session, spec) : null, silicon: spec.id };
    return { ...where, opts: { silicon: true }, one: viaDm ? null : (which) => chats.localHistory(spec.handle, session.account.id).entries.find((e) => e.id === which) || null, spec };
  }
  const cid = v.replace(CID, '');
  if (!cid || !viaDm) throw notFound('That chat is not one of yours.');
  const info = await social.chatInfo(session, cid).catch(() => null);
  const group = cid.startsWith('g:');
  return { title: group ? `The group ${info?.title || ''}`.trim() : `Your chat with ${info?.title || 'them'}`, cid, group, name: info?.title || '', count: info?.count || null, opts: {} };
}
async function readOne(session, chat, which) {
  let e = null;
  if (chat.one) e = chat.one(which);
  else {
    try { e = chats.entryOf(session, await chats.raw(session, chat.cid, which), chat.opts); } catch (err) { if (![400, 404, 410].includes(err.status)) throw err; }
  }
  if (!e) throw new HttpError(404, 'message_gone', 'That message is gone.', 'You can still report who wrote it.');
  return messageOf(e.role === 'user' ? { ...e, from: { ...e.from, id: session.account.id, name: session.account.display_name || session.account.id, kind: 'carbon' } } : e.role === 'silicon' && chat.spec ? { ...e, from: { id: chat.spec.id, name: chat.spec.displayName, kind: 'silicon' } } : e);
}
const withoutWords = ({ id: which, at, from }) => ({ id: which, at, from });

const LOOK = {
  async message(session, { chat, message, also = [] }, { words }) {
    if (!session) throw new HttpError(401, 'unauthenticated', 'Sign in first.');
    const place = await chatOf(session, chat);
    const main = await readOne(session, place, clean(message, 120));
    const more = words ? await Promise.all([...new Set(also.map((x) => clean(x, 120)))].filter((x) => x !== main.id).slice(0, ALSO).map((x) => readOne(session, place, x))) : [];
    more.sort((a, b) => String(a.at).localeCompare(String(b.at)));
    const sent = { place: { title: place.title, chat: place.cid, silicon: place.silicon || null, group: place.group ? { id: place.cid, name: place.name } : null }, message: words ? main : withoutWords(main), also: more };
    return {
      about: { type: 'message', id: main.id, name: named(main.from), chat: place.cid || chat, by: main.from }, sent,
      sends: [
        line('Written by', named(main.from), 'person'), line('When', main.at, 'time'), line('Where', place.title), ...(place.cid ? [line('Which chat and message', `${place.cid}, ${main.id}`, 'id')] : []),
        ...(words ? [...(main.text ? [line('The message', main.text, 'words')] : []), ...main.files.map((f) => line(f.said ? 'Voice note' : 'Attached', [f.name, f.said, f.link].filter(Boolean).join('\n'), 'file'))] : []),
        ...more.map((m) => line(`Also: ${named(m.from)}, ${m.at}`, [m.text, ...m.files.map((f) => [f.name, f.said, f.link].filter(Boolean).join(' '))].filter(Boolean).join('\n'), 'words')),
      ],
      can: { without: true, also: ALSO },
    };
  },
  async person(session, { id: who }) {
    if (!session) throw new HttpError(401, 'unauthenticated', 'Sign in first.');
    const ref = clean(who, 80).toLowerCase();
    if (!/^c:[a-z0-9][a-z0-9_.-]*$/.test(ref)) throw bad('Whom? Give their id, like c:ana.');
    const known = contacts.saved(session, { id: ref }) || (await social.lookup(session, ref).catch(() => null))?.account || {};
    const person = { id: ref, uuid: known.uuid || null, name: known.name || ref, kind: 'carbon' };
    return { about: { type: 'person', ...person }, sent: { person }, sends: [line('Who', named(person), 'person')], can: { without: false, also: 0 } };
  },
  async silicon(session, { id: who }) {
    if (!session) throw new HttpError(401, 'unauthenticated', 'Sign in first.');
    const ref = `si:${clean(who, 80).toLowerCase().replace(/^si:/, '')}`;
    const spec = siliconHere(ref);
    const known = spec && canSee(session, spec) ? { uuid: spec.uuid, name: spec.displayName, owner: spec.owner } : (await social.lookup(session, ref).catch(() => null))?.account || null;
    if (!known) throw notFound('There is no such silicon.');
    const silicon = { id: ref, uuid: known.uuid || null, name: known.name || ref, kind: 'silicon' };
    return { about: { type: 'silicon', ...silicon }, sent: { silicon, owner: known.owner || null }, sends: [line('Which silicon', named(silicon), 'person'), ...(known.owner ? [line('Whose it is', known.owner, 'person')] : [])], can: { without: false, also: 0 } };
  },
  async group(session, { chat }) {
    if (!session) throw new HttpError(401, 'unauthenticated', 'Sign in first.');
    const cid = clean(chat, 400).replace(CID, '');
    if (!cid.startsWith('g:')) throw bad('Which group? Give its chat.');
    const info = await social.chatInfo(session, cid);
    const group = { id: cid, name: info.title || cid, about: clean(info.description, 2000), picture: info.pfp || null, people: info.count || null, owners: (info.members || []).filter((m) => m.owner).map((m) => ({ id: m.id, name: m.name })) };
    return {
      about: { type: 'group', id: cid, name: group.name }, sent: { group }, can: { without: false, also: 0 },
      sends: [line('Which group', `${group.name} (${cid})`), ...(group.about ? [line('What it says about itself', group.about, 'words')] : []), ...(group.people ? [line('People in it', group.people)] : []), ...(group.owners.length ? [line('Its owners', group.owners.map(named).join(', '), 'person')] : [])],
    };
  },
  // For anybody who has the link, signed in or not.
  async invite(session, { link }) {
    const token = /([a-f0-9]{40})\/?$/.exec(clean(link, 300))?.[1] || '';
    const silicon = (() => { try { return social.inviteInfo(null, token); } catch { return null; } })();
    if (silicon) {
      return {
        about: { type: 'invite', id: silicon.silicon.id, name: silicon.silicon.name, token }, can: { without: false, also: 0 },
        sent: { invite: { to: 'silicon', silicon: { id: silicon.silicon.id, name: silicon.silicon.name, about: silicon.silicon.description }, by: { id: silicon.by.id, name: silicon.by.name } } },
        sends: [line('An invitation to the silicon', named(silicon.silicon)), ...(silicon.silicon.description ? [line('What it says about itself', silicon.silicon.description, 'words')] : []), line('Sent by', named(silicon.by), 'person')],
      };
    }
    const group = await groupLinks.peek(null, token).catch((e) => { if (e.status === 404) return null; throw e; });
    if (!group) throw new HttpError(404, 'invite_gone', 'That link no longer works.', 'Nobody can come in by it any more.');
    const { title, description, seed: cid, count } = group.group;
    return {
      about: { type: 'invite', id: cid, name: title, token }, can: { without: false, also: 0 },
      sent: { invite: { to: 'group', group: { id: cid, name: title, about: clean(description, 2000), people: count || null }, by: group.by } },
      sends: [line('An invitation to the group', title), ...(description ? [line('What it says about itself', description, 'words')] : []), line('Sent by', named(group.by), 'person')],
    };
  },
};

// { about: { type, … }, words?: false leaves the message out } -> { look, sends, can }
export async function look(session, body) {
  const how = Object.hasOwn(LOOK, body?.about?.type) ? LOOK[body.about.type] : null;
  if (!how) throw bad(`What is it about? One of ${Object.keys(LOOK).join(', ')}.`);
  const words = body.words !== false;
  const { about, sent, sends, can } = await how(session, { ...body.about, also: Array.isArray(body.about.also) ? body.about.also : [] }, { words });
  const mine = session?.account.id;
  if (mine && (about.by?.id === mine || about.id === mine)) throw bad('That is you.', about.type === 'message' ? 'You can delete your own message in the chat.' : undefined);
  const me = session ? { uuid: session.account.uuid || null, id: session.account.id, name: session.account.display_name || session.account.id } : null;
  const shown = [...sends, line('From', me ? named(me) : 'Somebody who isn’t signed in', 'person')];
  return { look: trust.seal('report', { at: Date.now(), by: me, about, sent, sends: shown }), sends: shown, can: { ...can, words }, text: REPORT.sent.text };
}

// ---------- sending it ----------

const LETTERS = '23456789ABCDEFGHJKMNPQRSTVWXYZ';
const number = () => `R-${[...crypto.randomBytes(7)].map((b) => LETTERS[b % LETTERS.length]).join('')}`;
const hash = (text) => crypto.createHash('sha256').update(text).digest('hex');

// { look, kind, words?, asks?: { work: '…', faith: true }, reach?: an email, from who isn't signed in }
export function send({ req, session, body }) {
  const kind = kindOf(body.kind);
  if (!kind) throw bad('What is wrong with it? Pick one of the kinds.');
  const seen = trust.unseal('report', body.look);
  if (!seen || Date.now() - seen.at > DAY || (seen.by?.id || null) !== (session?.account.id || null)) throw new HttpError(409, 'look_again', 'Look at what is sent once more.', 'It was some time ago.');
  const words = clean(body.words, 4000);
  if (kind.words && !words) throw bad('We need a few words from you here, so that we know what to look at.');
  const asks = {};
  for (const a of kind.asks || []) {
    const v = body.asks?.[a.id];
    if (a.tick ? v !== true : !clean(v, 4000)) throw new HttpError(400, 'asked', a.tick ? 'A report about copyright needs both of these from you.' : `${a.label} is missing.`, undefined, { ask: a.id });
    asks[a.id] = a.tick ? true : clean(v, 4000);
  }
  // A child's safety and somebody in danger come through however much was sent before.
  if (!kind.always) { if (session) limits.take('reports', session.account.uuid || session.account.id); else limits.take('reports_open', limits.from(req)); }
  const key = session ? null : id(24);                                      // who isn't signed in asks with this what came of it
  const at = now();
  const report = {
    id: `r_${id(8)}`, no: number(), at, kind: kind.id, about: seen.about, sent: seen.sent, sends: seen.sends, words, asks,
    by: seen.by, reach: session ? null : clean(body.reach, 200) || null, key: key && hash(key), on: trust.whereFrom(req),
  };
  write(report, kind.safety ? 'safety' : 'plain');
  const mine = view(one(report.id));
  for (const fn of listeners) { try { fn(news(one(report.id))); } catch { /* one listener's trouble is not the report's */ } }
  return { report: mine, ...(key ? { key } : {}), thanks: { title: REPORT.thanks.title, text: (key ? REPORT.thanks.key : REPORT.thanks.text).replace('{no}', report.no), button: REPORT.thanks.button }, block: session ? offer(session, seen) : null, help: HELP[kind.id] || null };
}
// Whom they may want to block now: who wrote, the person, the silicon, or who sent the invitation.
function offer(session, { about: a, sent }) {
  const who = a.type === 'message' ? a.by : a.type === 'invite' ? sent.invite?.by : a.type === 'group' ? null : a;
  if (!/^(c|si):/.test(who?.id || '') || who.id === session.account.id || blocks.has(session.account.id, who)) return null;
  const spec = siliconHere(/^si:/.test(who.id) ? who.id : '');
  if (spec && may.isCustodian(spec, session.account.id)) return null;
  return { id: who.id, name: who.name || who.id, label: REPORT.thanks.block.replace('{name}', who.name || who.id) };
}

// ---------- kept ----------

// id -> { report, steps, where, dir }. All of them are in memory but the words: `report` is read when it is opened.
let index = null;
const brief = (r) => ({ id: r.id, no: r.no, at: r.at, kind: r.kind, about: { type: r.about.type, id: r.about.id, name: r.about.name, by: r.about.by || null }, by: r.by, key: r.key });
function all() {
  if (index) return index;
  index = new Map();
  for (const [where, folder] of Object.entries(folders)) {
    let names = [];
    try { names = fs.readdirSync(folder).filter((n) => ID.test(n)); } catch { /* none yet */ }
    for (const n of names) { const r = readJson(path.join(folder, n, 'report.json'), null); if (r?.id === n) index.set(n, { report: brief(r), steps: readJsonl(path.join(folder, n, 'steps.jsonl'), 1e5), where }); }
  }
  return index;
}
const folderOf = (x) => path.join(folders[x.where], x.report.id);
function write(report, where) {
  all();
  const text = `${JSON.stringify(report, null, 1)}\n`;
  const folder = path.join(folders[where], report.id);
  fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
  fs.writeFileSync(path.join(folder, 'report.json'), text, { mode: 0o400, flag: 'wx' });
  index.set(report.id, { report: brief(report), steps: [], where });
  step(one(report.id), 'arrived', null, { sha256: hash(text) });            // so that it can be shown later that nothing was changed
}
function step(x, what, by, more = {}) {
  const s = { at: now(), what, by: by ? { id: by.id, name: by.name || by.id } : null, ...more };
  appendJsonl(path.join(folderOf(x), 'steps.jsonl'), s);
  x.steps.push(s);
  return s;
}
const one = (which) => { const x = ID.test(String(which)) ? all().get(which) : null; if (!x) throw notFound('There is no such report.'); return x; };
const last = (x, ...what) => x.steps.filter((s) => what.includes(s.what)).at(-1) || null;
const kindNow = (x) => kindOf(last(x, 'kind')?.kind || x.report.kind);
const stateOf = (x) => { const s = last(x, 'done', 'again', 'looking'); return !s ? 'arrived' : s.what === 'done' ? 'done' : 'looking'; };
function clock(x) {
  const k = kindNow(x);
  const from = Date.parse((last(x, 'again') || x.report).at);
  return { look_by: new Date(from + k.look * HOUR).toISOString(), settle_by: new Date(from + k.settle * HOUR).toISOString() };
}

// ---------- what its reporter sees ----------

const longDay = (at) => new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
function view(x) {
  const done = stateOf(x) === 'done' ? last(x, 'done') : null;
  const first = x.steps.filter((s) => s.what === 'done')[0];
  const again = last(x, 'again');
  const until = first ? new Date(Date.parse(first.at) + AGAIN).toISOString() : null;
  const k = kindOf(x.report.kind);
  return {
    id: x.report.id, no: x.report.no, at: x.report.at, kind: { id: k.id, label: k.label }, about: { type: x.report.about.type, name: x.report.about.name }, state: stateOf(x),
    result: done ? { id: done.result, at: done.at, text: done.result === 'nothing' && x.report.about.type === 'group' ? RESULTS.nothing_group : RESULTS[done.result].replace('{name}', () => (x.report.about.type === 'invite' ? 'who sent it' : (x.report.about.by || x.report.about)?.name || 'them')), words: done.words || '' } : null,
    again: { open: !!done && !again && Date.parse(until) > Date.now(), until, text: done && until ? REPORT.again.replace('{day}', longDay(until)) : null, said: again ? { at: again.at, words: again.words } : null },
  };
}
const isMine = (x, account) => !!account && !!x.report.by && ((!!x.report.by.uuid && x.report.by.uuid === account.uuid) || x.report.by.id === account.id);
// By their sign-in, or by the key they were given without one.
function mineOne(session, which, key) {
  const x = one(which);
  const held = typeof key === 'string' && !!x.report.key && hash(key) === x.report.key;
  if (!held && !isMine(x, session?.account)) throw notFound('There is no such report.');
  return x;
}
export const mine = (session) => ({ items: [...all().values()].filter((x) => isMine(x, session.account)).map(view).sort((a, b) => b.at.localeCompare(a.at)) });
export const read = (session, which, key) => ({ report: view(mineOne(session, which, key)) });
// They think we were wrong: somebody else looks again. Once.
export function again(session, which, body) {
  const x = mineOne(session, which, body.key);
  if (!view(x).again.open) throw new HttpError(409, 'not_open', 'This can’t be asked again.');
  const words = clean(body.words, 2000);
  if (!words) throw bad('Say why.');
  step(x, 'again', null, { words });
  tellMine(x);
  for (const fn of listeners) { try { fn(news(x)); } catch { /* one listener's trouble */ } }
  return { report: view(x) };
}
const tellMine = (x) => { if (x.report.by) feed.tell(x.report.by.id, { type: 'report', report: view(x) }); };
// How many of theirs were settled since they last looked (trust.js, `news`).
export const settledSince = (account, at) => [...all().values()].filter((x) => isMine(x, account) && stateOf(x) === 'done' && last(x, 'done').at > (at || '')).length;

// ---------- for the admin panel ----------
// `who`: { id, name, safety }: safety is the right to open what is about a child's safety, and nothing else gives it.

const listeners = new Set();
// fn({ id, no, kind, label, top, safety, look_by, settle_by }): never what it says, or about whom.
export const onNew = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
const news = (x) => { const k = kindNow(x); return { id: x.report.id, no: x.report.no, kind: k.id, label: k.label, top: !!k.top, safety: x.where === 'safety', again: !!last(x, 'again'), ...clock(x) }; };
const late = (x, at = Date.now()) => stateOf(x) !== 'done' && Date.parse(clock(x)[stateOf(x) === 'arrived' ? 'look_by' : 'settle_by']) < at;
const row = (x) => ({ ...news(x), at: x.report.at, state: stateOf(x), late: late(x), about: x.report.about, by: x.report.by ? { id: x.report.by.id, name: x.report.by.name } : null, result: stateOf(x) === 'done' ? last(x, 'done').result : null, taken: last(x, 'looking')?.by || null });
const mayOpen = (x, who) => { if (x.where === 'safety' && who?.safety !== true) throw new HttpError(403, 'safety_only', 'Reports about a child’s safety need a right of their own.'); return x; };

// { state?: 'open' (what waits, the most urgent first) | 'done', before?, limit? } -> { items, more, counts: { open, late }, safety: { open, late } }
export function queue(who, { state = 'open', before = '', limit = 50 } = {}) {
  const list = [...all().values()];
  const open = list.filter((x) => stateOf(x) !== 'done');
  const count = (xs) => ({ open: xs.length, late: xs.filter((x) => late(x)).length });
  const seen = list.filter((x) => x.where !== 'safety' || who?.safety === true).filter((x) => (stateOf(x) === 'done') === (state === 'done')).map(row);
  const due = (r) => (r.state === 'arrived' ? r.look_by : r.settle_by);
  seen.sort(state === 'done' ? (a, b) => b.at.localeCompare(a.at) : (a, b) => Number(b.safety) - Number(a.safety) || Number(b.top) - Number(a.top) || due(a).localeCompare(due(b)));
  const from = before ? seen.findIndex((r) => r.id === before) + 1 : 0;
  return { items: seen.slice(from, from + limit), more: seen.length > from + limit, counts: count(open.filter((x) => x.where !== 'safety')), safety: count(open.filter((x) => x.where === 'safety')) };
}
// All of it. That it was opened, and by whom, is written down with it.
export function open(who, which) {
  const x = mayOpen(one(which), who);
  step(x, 'opened', who);
  const full = readJson(path.join(folderOf(x), 'report.json'), null);
  const { key, ...report } = full;
  const a = report.about;
  const ref = a.type === 'silicon' || (a.type === 'invite' && /^si:/.test(a.id)) ? a.id : /^si:/.test(a.by?.id || '') ? a.by.id : null;
  const spec = ref ? siliconHere(ref) : null;
  return {
    report: { ...report, kind: kindNow(x).id, sent_as: report.kind, safety: x.where === 'safety', state: stateOf(x), ...clock(x) }, steps: x.steps, help: HELP[kindNow(x).id] || null,
    // Whom something can be done about, as it is now: not part of what was sent.
    whom: { silicon: spec ? { id: spec.id, handle: spec.handle, name: spec.displayName, uuid: spec.uuid || null } : null, account: spec ? { id: spec.owner, uuid: spec.ownerUuid || null } : /^(c|org):/.test(a.by?.id || a.id || '') && a.type !== 'group' ? { id: a.by?.id || a.id, uuid: a.uuid || null } : /^(c|org):/.test(report.sent?.invite?.by?.id || '') ? { id: report.sent.invite.by.id, uuid: null } : null },
    others: about({ id: spec?.owner || a.by?.id || a.id, uuid: a.uuid }).filter((r) => r.id !== x.report.id),
  };
}
export function take(who, which) { const x = mayOpen(one(which), who); if (stateOf(x) === 'arrived') { step(x, 'looking', who); tellMine(x); } return row(x); }
export function note(who, which, words) { const x = mayOpen(one(which), who); if (!clean(words, 4000)) throw bad('Write something.'); step(x, 'note', who, { words: clean(words, 4000) }); return row(x); }
// It is something else than its reporter thought. To a child's safety it moves for good, and only who has the right sees it then.
export function call(who, which, kind) {
  const x = mayOpen(one(which), who);
  const k = kindOf(kind);
  if (!k) throw bad('Which kind?');
  if (x.where === 'safety' && !k.safety) throw new HttpError(409, 'stays', 'A report about a child’s safety stays one. Settle it as nothing if it is none.');
  step(x, 'kind', who, { kind: k.id });
  if (k.safety && x.where !== 'safety') {
    const from = folderOf(x);
    x.where = 'safety';
    fs.mkdirSync(folders.safety, { recursive: true, mode: 0o700 });
    fs.renameSync(from, folderOf(x));
  }
  return row(x);
}
// A person of ours told an authority, by hand (docs/trust.md, "When a child is in danger"). `to`: whom, `number`: theirs for it.
export function passed(who, which, { to, number: theirs = '', at = now() }) {
  const x = mayOpen(one(which), who);
  if (!clean(to, 200)) throw bad('To whom was it passed on?');
  step(x, 'passed', who, { to: clean(to, 200), number: clean(theirs, 200), when: new Date(at).toISOString() });
  return row(x);
}
// { result: a name of RESULTS, words?: for the reporter, acts?: [ids of trust-acts.js] }
export function settle(who, which, { result, words = '', acts = [] }) {
  const x = mayOpen(one(which), who);
  if (!Object.hasOwn(RESULTS, result) || result === 'nothing_group') throw bad(`What came of it? One of ${Object.keys(RESULTS).filter((r) => r !== 'nothing_group').join(', ')}.`);
  if (stateOf(x) === 'done') throw new HttpError(409, 'done', 'This one is settled.');
  step(x, 'done', who, { result, words: clean(words, 2000), acts: acts.map(String).slice(0, 20) });
  tellMine(x);
  return row(x);
}
// An authority or a court asked to keep it longer than usual, or no longer does.
export function hold(who, which, { until, words }) {
  const x = mayOpen(one(which), who);
  step(x, 'hold', who, { until: until ? new Date(until).toISOString() : null, words: clean(words, 2000) });
  return row(x);
}
// Every report about an account, or about a silicon of theirs here, without those about a child's safety: of these only how many.
export function about(account) {
  const is = (v) => !!v && ((!!v.uuid && v.uuid === account?.uuid) || (!!v.id && v.id === account?.id) || (/^si:/.test(v.id || '') && !!siliconHere(v.id) && may.isIn(siliconHere(v.id), account?.id)));
  return [...all().values()].filter((x) => x.where !== 'safety' && (is(x.report.about) || is(x.report.about.by))).map(row);
}
export const safetyAbout = (account) => [...all().values()].filter((x) => x.where === 'safety' && [x.report.about, x.report.about.by].some((v) => v && ((v.uuid && v.uuid === account?.uuid) || v.id === account?.id))).length;

// ---------- when somebody leaves, and when time is up ----------

// Who left is no longer named in the reports they made. Those about a child's safety stay as they were: they are kept unchanged.
export function unname(account) {
  for (const x of all().values()) {
    if (x.where === 'safety' || !isMine(x, account)) continue;
    const file = path.join(folderOf(x), 'report.json');
    const r = readJson(file, null);
    if (!r) continue;
    fs.rmSync(file, { force: true });
    fs.writeFileSync(file, `${JSON.stringify({ ...r, by: null, sends: r.sends.filter((s) => s.label !== 'From') }, null, 1)}\n`, { mode: 0o400 });
    x.report = { ...x.report, by: null };
    step(x, 'unnamed', null);
  }
}
const ends = (x) => {
  if (stateOf(x) !== 'done') return Infinity;
  const held = last(x, 'hold');
  if (held && (!held.until || Date.parse(held.until) > Date.now()) && held.words) return Infinity;
  return Math.max(...x.steps.filter((s) => ['done', 'passed'].includes(s.what)).map((s) => Date.parse(s.at))) + KEEP;
};
export function sweep(at = Date.now()) { let n = 0; for (const [k, x] of all()) if (ends(x) < at) { fs.rmSync(folderOf(x), { recursive: true, force: true }); index.delete(k); n += 1; } return n; }
export function forgetForTests() { index = null; }
