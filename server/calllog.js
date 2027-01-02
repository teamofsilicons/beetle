// The calls of a chat, as its apps show them between the messages: who called, missed or declined, how long, who was
// on it. Silicon Ring keeps every call, its recording and what was said on it, and says who may have them; Beetle
// keeps none of that. It keeps which group a call was placed in (groupcalls.js), and which missed calls were seen.
//
// A call as the apps get it (an "item"):
//   { ringid, at, ended, state, how, mine, video, group, from, people, count, ms, text, note, voicemail }
//   state  ringing | active | voicemail | ended                 at, ended   when it was placed, and over
//   how    going | answered | missed | declined | unanswered (the carbon's own call that nobody took)
//   mine   the carbon placed it                                  group       it is a call of the group, not of two
//   from   who called, and `people` who else was on it (the first 8; `count`: how many): { id, uuid, kind, name, pfp, me? }
//   join   it goes on in the group without them, and Ring lets them onto it (an app offers that where the features say
//          `joinCall`: POST /api/calls/:ringid/join)
//   back   what a button says that calls that chat again. A card in the chat has it where nobody talked
//   text   what it was, in words: "Missed call from Ana". note: what else there is to say: "Bo and Scout · 12 min"
//
// The newest calls of a carbon with a page open (or a phone Beetle wakes) are kept here as Ring's live socket tells
// them (ringing.js), so a chat opened now has its calls without asking Ring. Further back, Ring is asked.
import path from 'node:path';
import { config } from './config.js';
import * as contacts from './contacts.js';
import * as groupcalls from './groupcalls.js';
import * as ring from './ring.js';
import { safe } from './records.js';
import { readJson, realPhoto, writeJson } from './util.js';

const NEWEST = 100;                        // read at once, as a page opens
const KEPT = 300;                          // the most of them kept here
const PAGE = 200;
const PAGES = 5;                           // of Ring's, for one page of a chat
const TOGETHER = 30000;                    // rung into a call this soon after it was placed: called with the others
const when = (iso) => Date.parse(iso || '') || 0;

const logs = new Map();                    // carbon id -> log
const logOf = (carbon) => {
  if (!logs.has(carbon)) logs.set(carbon, { calls: new Map(), from: Infinity, heard: 0, touched: new Map(), reading: null, said: new Map(), missed: new Map() });
  return logs.get(carbon);
};
// Nobody follows the carbon's calls any more: what is kept grows old.
export const forget = (carbon) => logs.delete(carbon);

// ---------- which missed calls were seen ----------
// data/call-log/<carbon>.json: { since, seen: [ringid] }. Calls from before Beetle counted them are no news.

const files = new Map();
export const forgetAccount = (carbon) => { forget(carbon); files.delete(carbon); };      // it left Beetle
const fileOf = (carbon) => path.join(config.dataDir, 'call-log', `${safe(carbon)}.json`);
function seenBy(carbon) {
  if (!files.has(carbon)) {
    const d = readJson(fileOf(carbon), null);
    files.set(carbon, { since: when(d?.since) || Date.now(), seen: new Set(Array.isArray(d?.seen) ? d.seen : []) });
    if (!d) keepSeen(carbon);
  }
  return files.get(carbon);
}
function keepSeen(carbon) {
  const { since, seen } = files.get(carbon);
  for (const id of seen) { if (seen.size <= KEPT) break; seen.delete(id); }
  writeJson(fileOf(carbon), { since: new Date(since).toISOString(), seen: [...seen] });
}
// How many missed calls of a chat weren't seen yet, as its list was last made (into).
export const missedIn = (carbon, key) => logs.get(carbon)?.missed.get(key)?.length || 0;
// The carbon has the chat `key` in front of them: its missed calls are no news any more. True when some were.
export function saw(carbon, key) {
  const missed = (key && logs.get(carbon)?.missed.get(key)) || [];
  return seen(carbon, missed);
}
export function seen(carbon, ringids) {
  const d = seenBy(carbon);
  const fresh = ringids.filter((id) => !d.seen.has(id));
  if (!fresh.length) return false;
  for (const id of fresh) d.seen.add(id);
  keepSeen(carbon);
  return true;
}

// ---------- what a call was ----------

const same = (a, b) => !!a && !!b && (a.uuid && b.uuid ? a.uuid === b.uuid : a.id === b.id);
const byTime = (list) => [...list || []].sort((a, b) => when(a.created_at) - when(b.created_at));
const nameOf = (session, a) => contacts.nameOf(session, a) || a?.display_name || a?.id || 'Someone';
export const person = (session, a) => ({ id: a?.id || '', uuid: a?.uuid || '', kind: a?.kind || (/^si:/.test(a?.id || '') ? 'silicon' : 'carbon'), name: nameOf(session, a), pfp: realPhoto(a?.pfp_url), ...(same(a, session.account) ? { me: true } : {}) });
// Whether Ring lets them onto a call that goes on (its docs/interface.md, `canJoin`): not while it rings for them, nor
// once they were taken off it or their ring was taken back, until somebody rings them again. `mine(account)`: theirs.
export function mayJoin(call, mine) {
  const p = (call.participants || []).find((x) => mine(x.account));
  if (p?.state === 'joined') return false;
  const last = byTime((call.invitations || []).filter((i) => mine(i.to))).at(-1);
  if (last?.state === 'ringing') return false;
  const again = last && p?.left_at && when(last.created_at) >= when(p.left_at);
  return p && !again ? !p.removed : !!last && last.state !== 'cancelled';
}
// Everyone a call is about: who placed it, who was on it, who was rung.
function everyone(call) {
  const out = [];
  for (const a of [call.created_by, ...(call.participants || []).map((p) => p.account), ...(call.invitations || []).flatMap((i) => [i.from, i.to])]) if (a && !out.some((x) => same(x, a))) out.push(a);
  return out;
}

// Where a call belongs: { cid } for a group's, { other } for the chat with that account, null for none.
//   - a group it was placed in from Beetle, for who was in it then;
//   - of two people, their chat;
//   - several rung together (in Ring's own app): the one group of exactly those people, where there is one;
//   - otherwise the chat of the two it began between, or with who rang this carbon into it.
// `groupOf(people)` finds that one group, or null.
export function placeOf(session, call, groupOf = () => null) {
  const me = session.account;
  const cid = groupcalls.groupOf(call.ringid, me.id);
  if (cid) return { cid };
  const all = everyone(call);
  const others = all.filter((a) => !same(a, me));
  if (!others.length || others.length === all.length) return null;
  if (others.length === 1) return { other: others[0] };
  const rung = byTime(call.invitations);
  if (rung.every((i) => when(i.created_at) - when(call.created_at) <= TOGETHER)) {
    const group = groupOf(all);
    if (group) return { cid: group };
  }
  const first = rung[0];
  if (same(call.created_by, me)) return first ? { other: first.to } : { other: others[0] };
  return { other: rung.find((i) => same(i.to, me))?.from || call.created_by || others[0] };
}

const listed = (names, more = 0) => {
  const all = more > 0 ? [...names, more === 1 ? '1 other' : `${more} others`] : names;
  return all.length < 2 ? all[0] || '' : `${all.slice(0, -1).join(', ')} and ${all.at(-1)}`;
};
const few = (names) => (names.length > 4 ? listed(names.slice(0, 3), names.length - 3) : listed(names));
export function lasted(ms) {
  const s = Math.max(1, Math.round(ms / 1000));
  if (s < 60) return `${s} sec`;
  const min = Math.floor(s / 60);
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} hr${min % 60 ? ` ${min % 60} min` : ''}`;
}

export function view(session, call, place) {
  const me = session.account;
  const mine = same(call.created_by, me);
  const invitations = byTime(call.invitations);
  const toMe = invitations.filter((i) => same(i.to, me));
  const from = (!mine && toMe[0]?.from) || call.created_by || {};
  const on = (call.participants || []).filter((p) => p.account);
  const others = on.filter((p) => !same(p.account, me));
  const wasOn = on.some((p) => same(p.account, me));
  const live = call.state !== 'ended';
  const answered = mine ? others.length > 0 : wasOn;
  const how = live ? 'going' : mine ? (answered ? 'answered' : 'unanswered') : answered ? 'answered' : toMe.at(-1)?.state === 'declined' ? 'declined' : 'missed';
  const group = !!place?.cid;
  const ms = !live && on.length > 1 && when(call.answered_at) && when(call.ended_at) ? Math.max(0, when(call.ended_at) - when(call.answered_at)) : null;
  const first = (a) => (same(a, me) ? 'you' : nameOf(session, a));
  // Who was on it, whoever placed it left out: they are in the words already.
  const rest = [...on.filter((p) => !same(p.account, call.created_by) && !same(p.account, me)), ...on.filter((p) => same(p.account, me) && !mine)].map((p) => p.account);
  const video = call.video === true;
  const to = group ? 'the group' : mine ? nameOf(session, place?.other || invitations[0]?.to) : 'you';
  const text = how === 'missed' ? `Missed ${video ? 'video ' : ''}call from ${nameOf(session, from)}`
    : how === 'declined' ? `You declined a ${video ? 'video ' : ''}call from ${nameOf(session, from)}`
      : `${mine ? 'You' : nameOf(session, from)} called ${to}${video ? ' with video' : ''}`;
  const note = () => {
    if (call.state === 'ringing') return 'Ringing…';
    if (call.state === 'voicemail') return 'Leaving a voicemail…';
    if (live) {
      const now = on.filter((p) => p.state === 'joined').map((p) => p.account);
      if (!group && now.length < 3) return 'Going on now';
      const names = [...now.filter((a) => !same(a, me)), ...now.filter((a) => same(a, me))].map(first);
      return now.length ? `${few(names)} ${now.length > 1 || names[0] === 'you' ? 'are' : 'is'} on it` : 'Going on now';
    }
    const bits = [];
    if (on.length > 1 && group) bits.push(few(rest.map(first)));
    else if (on.length > 2) bits.push(`With ${few(others.filter((p) => !same(p.account, place?.other)).map((p) => first(p.account)))}`);
    if (ms !== null && (how === 'answered' || group)) bits.push(lasted(ms));
    if (how === 'unanswered') {
      const ends = invitations.map((i) => i.state);
      bits.push(call.voicemail_id ? 'You left a voicemail' : ends.length && ends.every((s) => s === 'declined') ? 'Declined' : ends.length && ends.every((s) => s === 'busy') ? 'Busy' : 'No answer');
    } else if (call.voicemail_id) bits.push('Voicemail');
    return bits.filter(Boolean).join(' · ');
  };
  return {
    ringid: call.ringid, at: call.created_at, ended: live ? null : call.ended_at || null, state: call.state, how, mine, video, group,
    from: person(session, from), people: rest.slice(0, 8).map((a) => person(session, a)), count: rest.length, ms,
    text, note: note(), ...(live ? {} : { back: group ? 'Call group' : mine ? 'Call again' : 'Call back' }), voicemail: !!call.voicemail_id, ...(group && call.state === 'active' && mayJoin(call, (a) => same(a, me)) ? { join: true } : {}),
  };
}

// ---------- what Ring's socket tells ----------

function put(log, call) {
  log.calls.set(call.ringid, call);
  if (log.calls.size <= KEPT) return;
  const oldest = [...log.calls.values()].reduce((a, b) => (when(a.created_at) <= when(b.created_at) ? a : b));
  log.calls.delete(oldest.ringid);
  log.from = when(oldest.created_at) + 1;  // from there on, they are all here
}

// An event of ringing.js about a call that is, or was. `tell(call)`: this one changed.
//   { type: 'log', call }                    Ring said this of it
//   { type: 'log.read', session, again }     the socket is open, maybe after a while without one
//   { type: 'log.voicemail', voicemail }     one was left, or changed
export function heard(session, e, tell) {
  const log = logOf(session.account.id);
  const told = (call) => {
    log.heard += 1;
    if (log.reading) log.touched.set(call.ringid, log.heard);
    put(log, call);
    tell(call);
  };
  if (e.type === 'log' && e.call?.ringid) told(e.call);
  else if (e.type === 'log.voicemail') {
    const call = log.calls.get(e.voicemail?.ringid);
    if (call && call.voicemail_id !== e.voicemail.voicemail_id) told({ ...call, voicemail_id: e.voicemail.voicemail_id });
  } else if (e.type === 'log.read' && (e.again || log.from === Infinity)) catchUp(e.session || session, log, tell);
}
async function catchUp(session, log, tell, tries = 0) {
  if (log.reading) return;
  log.touched.clear();
  log.reading = ring.history(session, { limit: String(NEWEST) }, { fresh: false });
  let got = null;
  try { got = await log.reading; } catch { /* asked again below */ } finally { log.reading = null; }
  if (logs.get(session.account.id) !== log) return;
  if (!Array.isArray(got?.items)) {
    if (tries < 6) setTimeout(() => { if (logs.get(session.account.id) === log) catchUp(session, log, tell, tries + 1); }, 2000 * 2 ** tries).unref?.();
    return;
  }
  const first = log.from === Infinity;
  const items = got.items.filter((c) => c?.ringid);
  const from = got.next_cursor && items.length ? Math.min(...items.map((c) => when(c.created_at))) : 0;
  // What was kept from before this page may have a hole after it.
  for (const [id, c] of log.calls) if (when(c.created_at) < from && !log.touched.has(id)) log.calls.delete(id);
  log.from = from;
  for (const c of items) {
    const was = log.calls.get(c.ringid);
    if (log.touched.has(c.ringid)) continue;                  // the socket spoke of it meanwhile: that is newer
    put(log, c);
    if (!first && JSON.stringify(was) !== JSON.stringify(c)) tell(c);
  }
  tell(null);
}
// Whether what an app would be told of a call is new.
export function news(carbon, item) {
  const { said } = logOf(carbon);
  const text = JSON.stringify(item);
  if (said.get(item.ringid) === text) return false;
  said.delete(item.ringid);
  said.set(item.ringid, text);
  if (said.size > KEPT) said.delete(said.keys().next().value);
  return true;
}

// ---------- in the list of chats ----------
// A missed call is its chat's last line for as long as nothing came after it, and is unread until the chat is
// opened: older apps show it too. `last.call` says that it is a call, and `said` when the last message was.

export function into(session, items, groupOf) {
  const log = logs.get(session.account.id);
  if (!log) return;
  log.missed.clear();
  if (!log.calls.size) return;
  const chats = new Map();
  for (const i of items) for (const k of i.kind === 'group' ? [i.cid] : [i.uuid, i.id]) if (k) chats.set(k, i);
  const { since, seen: known } = seenBy(session.account.id);
  const newest = new Set();
  for (const call of [...log.calls.values()].sort((a, b) => when(b.created_at) - when(a.created_at))) {
    const place = placeOf(session, call, groupOf);
    const item = place && (place.cid ? chats.get(place.cid) : chats.get(place.other.uuid) || chats.get(place.other.id));
    if (!item) continue;
    const top = !newest.has(item);
    newest.add(item);
    if (call.state !== 'ended') continue;
    const v = view(session, call, place);
    if (v.how !== 'missed') continue;
    if (when(call.created_at) > since && !known.has(call.ringid)) {
      item.unread += 1;
      log.missed.set(item.key, [...log.missed.get(item.key) || [], call.ringid]);
    }
    if (!top || when(call.created_at) <= when(item.last?.at)) continue;
    item.said = item.last?.at || null;
    item.last = { text: v.text, at: v.at, mine: false, status: null, call: { ringid: call.ringid, video: v.video } };
    item.at = v.at;
  }
}

// ---------- a chat's calls ----------

async function pages(session, query) {
  const out = [];
  let cursor = '';
  for (let i = 0; i < PAGES; i += 1) {
    const got = await ring.history(session, { ...query, limit: String(PAGE), cursor });
    out.push(...got?.items || []);
    cursor = got?.next_cursor || '';
    if (!cursor) break;
  }
  return out;
}
// The items of a chat, oldest first, of a stretch of time (ms): [since, until). `where`: as placeOf answers.
// `current`: the calls kept here are as Ring has them now.
export async function of(session, where, { since = 0, until = Infinity, groupOf, current = false, others = async () => [] } = {}) {
  const me = session.account;
  const log = logs.get(me.id);
  const here = (call) => {
    const at = when(call.created_at);
    if (at < since || at >= until) return null;
    const place = placeOf(session, call, groupOf);
    return place && (where.cid ? place.cid === where.cid : same(place.other, where.other)) ? view(session, call, place) : null;
  };
  let calls;
  if (log && current && since >= log.from) calls = [...log.calls.values()];
  else {
    const stretch = { ...(since ? { since: new Date(since).toISOString() } : {}), ...(Number.isFinite(until) ? { until: new Date(until).toISOString() } : {}) };
    const who = where.cid ? (await others())[0] : where.other;
    const found = new Map((who?.id ? await pages(session, { with: who.id, ...stretch }) : []).map((c) => [c.ringid, c]));
    // A group's calls are known one by one: not each of them had the same person on it.
    const more = where.cid ? groupcalls.placedIn(where.cid, me.id, since, until + 60000).filter((id) => !found.has(id)).slice(-60) : [];
    const turn = async () => { for (let id = more.pop(); id; id = more.pop()) { const c = log?.calls.get(id) || await ring.read(session, id).catch((e) => { if (e.status === 404 || e.status === 403) return null; throw e; }); if (c) found.set(id, c); } };
    await Promise.all(Array.from({ length: 6 }, turn));
    calls = [...found.values()];
  }
  return calls.map(here).filter(Boolean).sort((a, b) => when(a.at) - when(b.at));
}

// ---------- one call, opened ----------

// Every line Ring has of it, as far as this carbon may read.
async function lines(session, ringid) {
  const out = [];
  for (let after = 0, i = 0; i < 100; i += 1) {
    const got = await ring.transcript(session, ringid, after);
    const items = got?.items || [];
    out.push(...items);
    const next = Number(got?.next_after_seq) || items.at(-1)?.seq || 0;
    if (!items.length || next <= after) break;
    after = next;
  }
  return out;
}
// Who was on it: when each came and went, and what became of who never was.
function people(session, call, said) {
  const all = everyone(call).map((a) => ({ ...person(session, a), account: a, stays: [] }));
  const of = (a) => all.find((p) => same(p.account, a));
  const comes = (a, at) => { const p = of(a); if (p && at && !(p.stays.length && !p.stays.at(-1).to)) p.stays.push({ from: at, to: null }); };
  const goes = (a, at) => { const p = of(a); const last = p?.stays.at(-1); if (last && !last.to) last.to = at; };
  for (const e of said) {
    if (e.kind === 'call_started') comes(e.actor, e.at);
    else if (e.kind === 'answered' || e.kind === 'joined') comes(e.actor, e.at);
    else if (e.kind === 'left') goes(e.actor, e.at);
  }
  for (const p of call.participants || []) {
    const one = of(p.account);
    if (!one.stays.length && p.joined_at) one.stays.push({ from: p.joined_at, to: p.left_at || null });
    if (p.removed) one.removed = true;
  }
  const WORD = { declined: 'Declined', busy: 'Busy', missed: 'No answer', cancelled: 'No answer', ringing: 'Ringing…' };
  for (const p of all) {
    const last = p.stays.at(-1);
    if (last && !last.to && call.state === 'ended') last.to = call.ended_at || null;
    if (!p.stays.length) p.note = WORD[byTime(call.invitations).filter((i) => same(i.to, p.account)).at(-1)?.state] || '';
    if (same(p.account, call.created_by)) p.placed = true;
    delete p.account;
  }
  // Who placed it first, then as they came, then who never did.
  const first = (p) => (p.placed ? 0 : p.stays.length ? when(p.stays[0].from) : Infinity);
  return all.sort((a, b) => first(a) - first(b));
}

// How a recording is: { state, ms, ready_by, until }. state: ready (it plays), making (in a moment), archived (it
// has to be asked back), restoring (that was done: it comes by `ready_by`), failed or none.
export function recordingOf(r) {
  if (!r || !r.status || r.status === 'none') return null;
  const state = r.status === 'recording' || r.status === 'processing' ? 'making' : r.status !== 'ready' ? 'failed' : r.storage === 'archived' ? 'archived' : r.storage === 'restoring' ? 'restoring' : r.url ? 'ready' : 'making';
  return { state, ms: Number(r.duration_ms) || null, ...(r.ready_by ? { ready_by: r.ready_by } : {}), ...(r.available_until ? { until: r.available_until } : {}) };
}
const may = (e) => { if (e?.status === 403 || e?.status === 404 || e?.status === 409) return null; throw e; };      // Ring: not theirs, or there is none

// { call, people, recording, voicemail, lines }. Ring is asked with the carbon's own sign-in, so each is there as far
// as Ring lets them have it. What is said on a call is shown once it is over, never while it goes on.
export async function past(session, ringid, { opus = false, groupOf } = {}) {
  const call = await ring.read(session, ringid);
  const over = call.state === 'ended';
  const vm = call.voicemail_id ? ring.voicemail(session, call.voicemail_id, opus).catch(may) : null;
  const recorded = over && call.recording?.status && call.recording.status !== 'none';
  const [said, recording, voicemail] = await Promise.all([
    over ? lines(session, ringid).catch(may) : [],
    recorded ? ring.recording(session, ringid, opus).then(recordingOf).catch((e) => { if (may(e) === null) return null; }) : null,
    vm,
  ]);
  return {
    call: view(session, call, placeOf(session, call, groupOf)),
    people: people(session, call, said || []),
    recording,
    voicemail: voicemail ? { ms: Number(voicemail.duration_ms) || null, text: voicemail.transcript || '', waiting: voicemail.transcript_status === 'pending', ready: voicemail.audio_status === 'ready', from: person(session, voicemail.from), mine: same(voicemail.from, session.account), heard: !!voicemail.read } : null,
    lines: (said || []).filter((e) => e.kind === 'speech' && String(e.text || '').trim()).map((e) => ({ id: e.seq, at: e.at, ms: Number(e.offset_ms) || 0, from: person(session, e.actor), text: String(e.text).trim() })),
  };
}

// A playing recording asks for its parts one by one: where it is, is asked of Ring once in a while.
const links = new Map();                   // "<carbon> <what> <opus>" -> { url, mime, until }
export async function audio(session, ringid, what, opus) {
  const key = `${session.account.id} ${what} ${ringid} ${opus ? 1 : 0}`;
  const had = links.get(key);
  if (had && had.until > Date.now()) return had;
  links.delete(key);
  let got;
  if (what === 'voicemail') {
    const { voicemail_id: id } = await ring.read(session, ringid);
    const vm = id ? await ring.voicemail(session, id, opus) : null;
    got = vm?.audio_url ? { url: vm.audio_url, mime: vm.mime_type } : null;
    if (vm && !vm.read && same(vm.to, session.account)) ring.voicemailHeard(session, id).catch(() => {});
  } else {
    const r = await ring.recording(session, ringid, opus);
    got = r?.url ? { url: r.url, mime: r.mime_type } : null;
  }
  if (!got) return null;
  for (const [k, l] of links) if (l.until <= Date.now() || links.size > 500) links.delete(k);
  const link = { ...got, until: Date.now() + 8 * 60000 };
  links.set(key, link);
  return link;
}
