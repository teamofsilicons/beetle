// The live feed of a carbon's Beetle pages (GET /api/feed?tab=<id>): one stream per open page,
// all of a carbon's streams fed by one hub. The hub rides the carbon's DM feed (dm.listen, their
// one sync loop) and the runs of their silicons on this host, and tells every page what changed
// in its list of chats, each new message of a chat in the list, receipts, invitations, and who is
// typing in the chat the page has on screen. Without DM it still carries the silicons' runs.
//
// Events, each as `data: <json>` (and `: keep` every 25 s):
//   hello { dm }                                on connect, and again when something may have been missed
//                                               (DM lost the feed's place, or would not say what came):
//                                               each time, read the list and the chat on screen again
//   rail { item, seen? }, rail.gone { key }     an item of the list changed, or left it
//   message { cid, key, entry, changed?, seen? }   a new or edited message of a chat in the list. `seen`: that chat is
//                                               on screen in front of them, here or elsewhere: no notification
//   message.gone { cid, key, id }
//   receipt { cid, key, id, status, at }        one of the carbon's messages was delivered or read
//   invitations { items }                       what waits for their answer changed
//   status { handle, status }                   one of their silicons started, stopped, crashed…
//   typing { cid, key, who, on }                in the chat this page has on screen (see focus)
//   conversation { cid, key, change }           a chat in the list was renamed or its people changed
//   elsewhere { unread }                        unread messages in DM chats that are not in the list
//   calls { ringing, on, offers }               right after hello: the calls ringing the carbon now, the ones they are on,
//                                               and the ones sent to this device
//   call.on { on }                              the calls they are on, as that changes (oncall.js)
//   call.open { open }                          the calls of a group that go on without them, to join, as that changes (ringing.js)
//   call.ring { call }, call.gone { ringid, reason }   a call started or stopped ringing them (ringing.js)
//   call.log { key, cid, call }                 a call of a chat was placed, goes on with others or is over: `call` as GET .../calls
//                                               gives it (calllog.js), put in the chat where it happened
//   call.recording { ringid }                   a recording they asked back from Ring's archive is there
//   call.moved { ringid, device, to, client }   a call they are on went to another of their devices (`client`: the Beetle it went to)
//   call.offer { offer, here }, call.offer.gone { ringid, reason, here }   a call is sent to one of their devices, `here`: this one
//   attention { how, rings }                    how this page or app notifies them from now on: `aloud`, `quiet`
//                                               (shown without sound) or `not`; `rings`: a call sounds here (attention.js)
//   home                                        what the page shows of their Home changed: it reads it again
//   org { change }, me, notify { mute, quiet }  an organization's, for apps that know of them (org-news.js)
//   account.gone { for, name, why }             this account's sign-in ended (the same apps), and its stream with it
//   phone                                       a silicon sent the carbon's phone something, or changed
//                                               its places or rules: the app reads them again
// `cid` is the DM conversation, null for a silicon's chat on Beetle's own channel; `key` is the
// item of the list it belongs to.
//
// A phone that Beetle can push to has a stream of its own here that is never closed (keep): what
// comes for the carbon while no page of theirs is open still reaches it (phone.js).
import crypto from 'node:crypto';
import * as attention from './attention.js';
import * as auth from './auth.js';
import * as dm from './dm.js';
import * as chats from './chats.js';
import * as calllog from './calllog.js';
import * as rail from './rail.js';
import * as whose from './interface-whose.js';
import * as ringing from './ringing.js';
import * as links from './group-links.js';
import * as activity from './org-activity.js';
import * as oncall from './oncall.js';
import * as social from './social.js';
import * as sup from './supervisor.js';
import { bad, id } from './util.js';

const SSE = { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' };
const TAB = /^[\w-]{1,64}$/;
const CHANGES = new Set(['renamed', 'description_changed', 'picture_changed', 'members_changed', 'owners_changed', 'permissions_changed']);
const TYPING = new Set(['typing', 'recording_voice']);
const LIST_EVERY = 5 * 60000 - 5000;        // the list is read anew this often while a page is open, and when someone is back at one
const hubs = new Map();                   // carbon id -> what is live for them
const focusLater = new Map();             // "<carbon>|<tab>" -> { cid, at }: a focus that arrived before its page's stream

// The list of chats changed (rail.js says so): the pages are told what is different.
rail.watch((carbon) => { const hub = hubs.get(carbon); if (hub) soon(hub); });

// ---------- streams ----------

function write(stream, text) {
  if (stream.sink || stream.closed || stream.res.destroyed) return;
  try { stream.res.write(text); } catch { /* the page went away */ }
}
// A kept stream is handed each event itself; whatever it does with it is its own business.
function hand(stream, event) {
  if (stream.closed) return;
  try { stream.sink(event); } catch (e) { console.error('[beetle] a phone could not take an event:', e); }
}
const send = (stream, event) => (stream.sink ? hand(stream, event) : write(stream, `data: ${JSON.stringify(event)}\n\n`));
function emit(hub, event, only) {
  const text = `data: ${JSON.stringify(event)}\n\n`;
  for (const s of hub.streams) if (s.ready && (!only || only(s))) { if (s.sink) hand(s, event); else write(s, text); }
}
// A chat on screen is seen while someone is there: one left open at an empty desk stays unread.
const focused = (hub, cid) => [...hub.streams].some((s) => s.focus === cid && attention.sees(s));

function open(session, tab, req, res, says = false) {
  res.writeHead(200, SSE);
  res.on('error', () => {});
  const agent = req.headers?.['user-agent'];
  const stream = { tab: TAB.test(String(tab || '')) ? String(tab) : id(6), session, res, agent, kind: attention.kindOf(agent), install: auth.installOf(session), says, focus: null, ready: false, closed: false };
  const hub = hubOf(session);
  // What it last said of itself holds until it says so again: it is not taken for an older app, which says nothing.
  const before = [...hub.streams, ...leftOf(hub)].find((s) => s.tab === stream.tab && !s.sink);
  if (before?.mind) stream.mind = before.mind;
  hub.streams.add(stream);
  // A tab id is one page's own. A stream it opens again replaces the one before, which the host may
  // not have seen die (a laptop asleep, a network change): that one no longer counts for what is on
  // screen, so nothing is marked read or watched for typing because of it.
  for (const old of hub.streams) {
    if (old === stream || old.tab !== stream.tab) continue;
    old.closed = true;
    old.focus = null;
    left(hub, old);
    hub.streams.delete(old);
    old.res.destroy();
    watchTyping(hub);
  }
  // Its DM feed ended for want of a sign-in DM takes: this page's may read it. The hub listens anew
  // (its old listener goes once the new one is in), which starts the kept feed again with a reset.
  if (hub.dm && hub.dmEnded) { hub.dmEnded = false; const old = hub.offDm; listenDm(hub); old?.(); rail.listening(session, true); }
  followRings(hub);
  // A sign-in that ends (signed out on another page, or by Silicon Accounts) ends its streams too:
  // the page asks again, hears 401 and starts over, rather than going on hearing the carbon's events.
  const beat = setInterval(() => {
    if (!auth.signedIn(session)) { clearInterval(beat); res.destroy(); return; }
    write(stream, ': keep\n\n');
  }, 25000);
  req.on('close', () => { stream.closed = true; clearInterval(beat); leave(hub, stream); });
  hub.ready.then(() => {
    if (stream.closed || hub.closed) return;
    send(stream, { type: 'hello', dm: hub.dm });
    const install = auth.installOf(stream.session);
    send(stream, { type: 'calls', ringing: ringing.now(hub.carbon, install), on: oncall.here(hub.carbon, install, ringing.ongoing(hub.carbon)), offers: ringing.offers(hub.carbon, install), open: ringing.open(hub.carbon) });
    send(stream, { type: 'doings', doings: doings(hub) });
    stream.ready = true;
    settle(hub);
    const later = focusLater.get(`${hub.carbon}|${stream.tab}`);
    focusLater.delete(`${hub.carbon}|${stream.tab}`);
    if (later && Date.now() - later.at < 60000) setFocus(hub, stream, later.cid);
  });
}

// A stream for one of the carbon's phones, open until `stop` is called or the sign-in it was made
// with ends (then `ended` is called). `sink(event)` gets every event a page would.
export function keep(session, name, sink, ended = () => {}) {
  const hub = hubOf(session);
  const stream = { tab: `kept:${name}`, session, res: null, sink, focus: null, ready: false, closed: false };
  for (const old of hub.streams) if (old.tab === stream.tab) { old.closed = true; hub.streams.delete(old); }
  hub.streams.add(stream);
  if (hub.dm && hub.dmEnded) { hub.dmEnded = false; const old = hub.offDm; listenDm(hub); old?.(); rail.listening(session, true); }
  followRings(hub);
  let beat = null;
  const stop = () => {
    if (stream.closed) return;
    stream.closed = true;
    clearInterval(beat);
    leave(hub, stream);
  };
  beat = setInterval(() => { if (!auth.signedIn(session)) { stop(); ended(); } }, 60000);
  beat.unref?.();
  hub.ready.then(() => { if (!stream.closed && !hub.closed) stream.ready = true; });
  return stop;
}

// Tells the carbon's open pages (and phones) something, when any are open.
export function tell(carbon, event) {
  const hub = hubs.get(carbon);
  if (hub && !hub.closed) { settle(hub); emit(hub, event); }
}

// Something apps from before organizations don't know: their open pages and apps that do are told.
export function tellNew(carbon, event) {
  const hub = hubs.get(carbon);
  if (hub && !hub.closed) emit(hub, event, (s) => !s.sink && !s.session.old);
}
// The accounts that have Beetle open now, of those `which(id)` says yes to.
export const openOf = (which) => [...hubs.keys()].filter((id) => which(id) && isOpenFor(id));
// How loud an account is changed: each of its pages is told how to notify them now.
export const resettle = (carbon) => { const hub = hubs.get(carbon); if (hub && !hub.closed) settle(hub); };

// A sign-in ended, here or at Silicon Accounts: its pages are told why and close at once, rather than at their next beat.
auth.onEnd(({ sid, account, why }) => {
  const hub = hubs.get(account?.id);
  for (const s of hub ? [...hub.streams] : []) {
    if (s.sink || s.closed || s.session.sid !== sid) continue;
    if (!s.session.old) send(s, { type: 'account.gone', for: account.id, name: account.display_name || account.id, why });
    s.res.end();
  }
});

// The list's item `key` as the carbon's pages were last told it, while any are open.
export function itemOf(carbon, key) {
  const raw = hubs.get(carbon)?.told?.items.get(key);
  return raw ? JSON.parse(raw) : null;
}

// Whether they are using Beetle now, on any of their devices.
export const isThere = (carbon) => [...(hubs.get(carbon)?.streams || [])].some((s) => attention.isHere(s));
// Tells their open pages and apps something about a chat in their list.
export function sayTo(carbon, event) {
  const hub = hubs.get(carbon);
  const key = hub && rail.keyOf(hub.session, event.cid);
  if (key) emit(hub, { ...event, key });
}
// Whether a page (not a phone's kept stream) has this DM conversation on screen.
export const onScreen = (carbon, cid) => !!cid && [...(hubs.get(carbon)?.streams || [])].some((s) => !s.sink && s.focus === cid && attention.sees(s));
// The carbon's list of chats as their pages were last told it, while any are open.
export const listOf = (carbon) => { const t = hubs.get(carbon)?.told; return t && !t.stale ? t.list : null; };

// The list read anew, for the phones to learn what no event told them. It throws when Silicon DM doesn't answer.
export async function reread(carbon) {
  const hub = hubs.get(carbon);
  if (!hub || hub.closed || !hub.dm) return;
  await rail.refresh(signIn(hub));
  await push(hub);
}

// ---------- where the carbon is ----------
// Every page and app says, every half minute and whenever it changes, that they are using it
// (attention.js). Each stream is told how to notify them: { type: 'attention', how, rings }, `aloud`,
// `quiet` or `not`, when it opens and when that changes. The phones wait meanwhile (phone.js).
const leftOf = (hub) => (hub.left = (hub.left || []).filter((s) => Date.now() - s.gone < attention.LEAVING));
// It went (reloaded, or its connection dropped, or by its own `word`): for a moment it counts as there.
function went(hub, s, word = false) {
  hub.left = [...leftOf(hub).filter((x) => x.tab !== s.tab), { tab: s.tab, kind: s.kind, agent: s.agent, install: s.install, session: s.session, mind: { ...s.mind, on: true }, gone: Date.now(), word }];
}
const left = (hub, stream) => { if (attention.isHere({ ...stream, closed: false })) went(hub, stream); };
// fn(carbon) -> { hear, always }: a phone of theirs shows them what comes, so nothing else has to sound; and
// they want it to hear of everything at once, wherever they are.
let phoneSide = () => ({ hear: false, always: false });
export const phoneSideIs = (fn) => { phoneSide = fn; };

function settle(hub) {
  const at = Date.now();
  const { hear, always } = phoneSide(hub.carbon);
  const gone = leftOf(hub);
  const now = { where: attention.place(hub.streams, gone, at), app: attention.hasApp(hub.streams, gone), phones: hear };
  // Ring may have been told not to ring some of them: those keep nobody else quiet.
  const rung = (s) => ringing.ringsOn(hub.carbon, s.install);
  attention.learnBeside(hub.streams, hub.beside, at);
  const ringers = [...hub.streams].filter((s) => !s.sink && rung(s));
  const calls = { beside: hub.beside, left: gone.filter(rung), at };
  for (const s of hub.streams) {
    if (s.sink || !s.ready || s.closed) continue;
    const how = always && attention.isHandheld(s.kind) ? 'aloud' : attention.howFor(s, now);
    const rings = attention.ringsFor(s, ringers, calls);
    if (how === s.how && rings === s.rings) continue;
    s.how = how;
    s.rings = rings;
    send(s, { type: 'attention', how, rings });
  }
}
// The place that speaks now, or null: { kind, install, items, sure }. `sure`: they surely are there.
export function place(carbon) {
  const hub = hubs.get(carbon);
  if (!hub || phoneSide(carbon).always) return null;
  const s = attention.place(hub.streams, leftOf(hub));
  return s ? { kind: s.kind, install: s.install, items: s.mind.items, sure: attention.isSure(s) } : null;
}
// When they last used this place, while it could tell them something, as far as Beetle surely knows. 0: not known.
export const usedAt = (carbon, install) => hubs.get(carbon)?.used.get(install) || 0;
export function here(session, tab, body) {
  if (!TAB.test(String(tab || ''))) throw bad('Which page? Give the tab id its feed was opened with.');
  const hub = hubs.get(session.account.id);
  const stream = hub && [...hub.streams].reverse().find((s) => s.tab === tab && !s.sink);
  if (!stream) return { ok: true, here: false };
  const was = attention.isHere(stream);
  const saw = attention.sees(stream);
  const on = attention.say(stream, body);
  // `known`: a page that only knows of input in the last two minutes says no more than that.
  const idle = Number.isFinite(body?.known) ? body.known : body?.idle;
  if (stream.mind.speaks && Number.isFinite(idle)) hub.used.set(stream.install, Math.max(hub.used.get(stream.install) || 0, Date.now() - Math.max(0, idle) * 1000));
  if (on) hub.left = leftOf(hub).filter((s) => s.tab !== tab);
  else if (was) went(hub, stream, true);
  settle(hub);
  watchTyping(hub);
  if (on && !was && hub.dm && rail.age(hub.session) >= 60000) rail.soon(signIn(hub));
  if (!saw && attention.sees(stream) && stream.focus && stream.ready) readOnSight(hub, stream.focus);     // back in front of the chat left open
  return { ok: true, here: on, how: stream.how || null };
}

function leave(hub, stream) {
  const had = hub.streams.delete(stream);
  if (!stream.sink) { if (had) left(hub, stream); settle(hub); }
  if (hub.streams.size) {
    signIn(hub);
    watchTyping(hub);
    if (hub.offRings) ringing.wake(hub.carbon);
  } else stop(hub);
}

// ---------- the hub: one per carbon, while any of their pages is open ----------

function hubOf(session) {
  const carbon = session.account.id;
  let hub = hubs.get(carbon);
  if (!hub) {
    hub = { carbon, session, streams: new Set(), dm: false, told: null, offDm: null, offRings: null, dmEnded: false, sups: new Map(), roles: new Map(), seen: new Map(), receipts: new Map(), reacted: new Map(), typing: new Map(), used: new Map(), beside: new Map(), unsaw: new Map(), timer: null, every: null, closed: false };
    hubs.set(carbon, hub);
    hub.ready = start(hub);
  }
  hub.session = session;
  return hub;
}

// The sign-in the hub reads DM with: that of the page that last opened its feed or said what it
// has on screen, while that page is open, still signed in and DM takes it; else the newest other
// page's that is. A device that signs out, or whose sign-in runs out, leaves the carbon's other
// pages working. Asked each time DM is, so a page signed out in another tab is never used.
const usable = (s) => auth.signedIn(s) && !dm.refused(s);
function signIn(hub) {
  const still = [...hub.streams].some((s) => s.session.sid === hub.session.sid);
  if (!still || !usable(hub.session)) {
    const next = [...hub.streams].reverse().find((s) => usable(s.session));
    if (next) hub.session = next.session;
  }
  return hub.session;
}

const listenDm = (hub) => { hub.offDm = dm.listen(() => signIn(hub), (page) => onDm(hub, page)); };

async function start(hub) {
  try {
    hub.dm = await dm.available(hub.session).catch(() => false);
    if (hub.closed) return;
    hub.told = await current(hub);                  // what a page that just loaded the list already has
    if (hub.closed) return;
    watchSilicons(hub, hub.told.list);
    hub.every = setInterval(() => {
      soon(hub);
      // DM's feed says what happens in a conversation, but not that someone asks to chat, nor what changed in the
      // contacts. A list DM would not say is asked for again each minute, also with only phones to tell.
      if (hub.dm && (hub.told?.stale || (rail.age(hub.session) >= LIST_EVERY && [...hub.streams].some((s) => !s.sink)))) rail.soon(signIn(hub));
    }, 60000);
    if (hub.dm) {
      listenDm(hub);
      rail.listening(hub.session, true);            // what happened in DM while no page was open was not heard
      rail.refresh(hub.session).catch(() => {});    // a page that was away catches up: what changed is sent as if it were live
    }
  } catch (e) {
    console.error(`[beetle] the live feed of ${hub.carbon} could not start:`, e);
  }
}

function stop(hub) {
  hub.closed = true;
  if (hubs.get(hub.carbon) === hub) hubs.delete(hub.carbon);
  if (hub.dm) rail.listening(hub.session, false);
  clearTimeout(hub.timer);
  clearInterval(hub.every);
  hub.offDm?.();                                    // the DM loop itself stays half a minute, for a page that reloads
  hub.offRings?.();                                 // so does Ring's socket
  hub.offRings = null;
  calllog.forget(hub.carbon);
  for (const off of hub.sups.values()) off();
  hub.sups.clear();
  for (const t of hub.typing.values()) { t.stopped = true; clearTimeout(t.timer); }
  hub.typing.clear();
}

// ---------- calls ringing the carbon ----------
// Started with the first page, on its own: whatever else the hub cannot start, a call still rings.
// Each page that opens also wakes it, as its sign-in may be one Ring takes again.

// Ring is followed with each sign-in that holds a Ring token, as each is a device of the carbon's there:
// those of the pages open now, and of the phones Beetle can wake (phone.js). A carbon signed in on two
// browsers may have allowed Ring on one only.
const ringable = (s) => auth.signedIn(s) && auth.hasApp(s, 'ring');
let phonesOf = () => [];
// fn(carbon) -> [{ session, about, wakes }]: the devices with Beetle's app, as they registered.
export const phonesAre = (fn) => { phonesOf = fn; };
// What a browser is called in the carbon's list of devices ("Chrome on Mac"), as web/oncall.js says it too.
export function agentOf(ua = '') {
  if (!/^Mozilla\//.test(ua)) return null;
  const app = /Edg(iOS|A)?\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /(Firefox|FxiOS)\//.test(ua) ? 'Firefox' : /(Chrome|CriOS)\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
  const on = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Mac/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : /Linux|CrOS/.test(ua) ? 'Linux' : '';
  return { name: on ? `${app} on ${on}` : app, platform: 'web' };
}
function ringSignIns(hub) {
  const phones = phonesOf(hub.carbon);
  const known = new Map(phones.map((p) => [auth.installOf(p.session), p.about]));
  return [
    ...[...hub.streams].filter((s) => !s.sink).map((s) => ({ session: s.session, about: known.get(auth.installOf(s.session)) || agentOf(s.agent) || {} })),
    ...phones.filter((p) => p.wakes).map((p) => ({ session: p.session, about: p.about, open: false })),
  ].filter((x) => ringable(x.session));
}
// Whether Beetle is open anywhere for this account now.
export const isOpenFor = (carbon) => [...hubs.get(carbon)?.streams || []].some((s) => !s.sink && !s.closed);
// Whether a page or an app is open with this sign-in now.
export const isOpen = (session) => [...hubs.get(session.account.id)?.streams || []].some((s) => !s.sink && !s.closed && auth.installOf(s.session) === auth.installOf(session));
// The carbon's phones or pages changed: each that is there has a socket at Ring.
export function installs(carbon) { if (hubs.get(carbon)?.offRings) ringing.wake(carbon); }

function followRings(hub) {
  if (hub.offRings) { ringing.wake(hub.carbon); return; }
  const at = (s, install) => auth.installOf(s.session) === install;
  hub.offRings = ringing.watch(hub.carbon, () => ringSignIns(hub), (e) => {
    if (hub.closed) return;
    // A phone Beetle keeps a stream for (`sink`) is told with the install it is about: it speaks for all of them.
    settle(hub);
    const each = (event, only) => { for (const s of hub.streams) if (s.ready && (!only || s.sink || only(s))) send(s, typeof event === 'function' ? event(s) : event); };
    const about = (s) => (s.sink ? { install: e.install || null } : { here: !!e.install && at(s, e.install) });
    if (e.type === 'ring') each((s) => ({ type: 'call.ring', call: e.ring, ...(s.sink && e.install ? { install: e.install } : {}) }), (s) => (e.install ? at(s, e.install) : ringing.ringsOn(hub.carbon, auth.installOf(s.session))));
    else if (e.type === 'gone') each((s) => ({ type: 'call.gone', ringid: e.ringid, reason: e.reason, ...(s.sink && e.install ? { install: e.install } : {}) }), e.install && ((s) => at(s, e.install)));
    // A Beetle that took it without saying which it is (an app from before `client`) must not let go of it.
    else if (e.type === 'moved') each({ type: 'call.moved', ringid: e.ringid, device: e.device, to: e.to, ...(e.client ? { client: e.client } : {}) }, (s) => e.client || !e.install || !at(s, e.install));
    else if (e.type === 'on') each((s) => ({ type: 'call.on', on: oncall.here(hub.carbon, auth.installOf(s.session), e.on) }));
    else if (e.type === 'open') each({ type: 'call.open', open: e.open });
    else if (e.type === 'offer') each((s) => ({ type: 'call.offer', offer: e.offer, ...about(s) }));
    else if (e.type === 'log.recording') each({ type: 'call.recording', ringid: e.ringid });
    else if (e.type.startsWith('log')) calllog.heard(hub.session, e, (call) => { if (call) logged(hub, call, each); soon(hub); });
    else if (e.type === 'offer.gone') each((s) => ({ type: 'call.offer.gone', ringid: e.ringid, reason: e.reason, to: e.to, ...about(s) }));
  });
  // Ring's socket was still open from before (a page that loaded again): nothing reads the calls for that one.
  if (ringing.hears(hub.carbon)) { const [l] = ringSignIns(hub); if (l) calllog.heard(l.session, { type: 'log.read' }, () => soon(hub)); }
}

// A call changed: the chat it belongs to has it where it happened. Missed with that chat in front of them, it is no news.
function logged(hub, call, each) {
  if (hub.closed) return;
  const place = calllog.placeOf(hub.session, call, rail.groupOfThese(hub.session));
  const chat = rail.chatOfCall(hub.session, place);
  if (!chat) return;
  const item = calllog.view(hub.session, call, place);
  activity.callOver(hub.session.account, item, place?.other?.id);
  if (item.how === 'missed' && chat.cid && focused(hub, chat.cid)) calllog.seen(hub.carbon, [item.ringid]);
  if (calllog.news(hub.carbon, item)) each({ type: 'call.log', ...chat, call: item });
}

// ---------- the list of chats: what changed since the pages were last told ----------

async function current(hub) {
  const v = await rail.view(hub.session, { cached: true, dm: hub.dm });
  return { list: v.items, hidden: JSON.stringify(v.hidden), away: v.hidden, items: new Map(v.items.map((i) => [i.key, JSON.stringify(i)])), invites: v.invitations, invitations: JSON.stringify(v.invitations), elsewhere: v.elsewhere, stale: !!v.stale };
}

function soon(hub) {
  if (hub.timer || hub.closed) return;
  hub.timer = setTimeout(() => { hub.timer = null; push(hub).catch(() => {}); }, 40);
}

async function push(hub) {
  if (!hub.told || hub.closed) return;
  const now = await current(hub);
  // Read while Silicon DM is away, an item says nothing of its last message: the page keeps the one it has.
  for (const item of now.list) if (hub.told.items.get(item.key) !== now.items.get(item.key)) emit(hub, { type: 'rail', item, ...(now.stale ? { stale: true } : {}), ...(item.cid && focused(hub, item.cid) ? { seen: true } : {}) });
  for (const key of hub.told.items.keys()) if (!now.items.has(key)) emit(hub, { type: 'rail.gone', key, hidden: now.away.some((i) => i.key === key) });
  if (now.hidden !== hub.told.hidden) emit(hub, { type: 'rail.hidden', items: now.away });
  if (now.invitations !== hub.told.invitations) emit(hub, { type: 'invitations', items: now.invites });
  if (now.elsewhere !== hub.told.elsewhere) emit(hub, { type: 'elsewhere', unread: now.elsewhere });
  hub.told = now;
  watchSilicons(hub, now.list);
}

// ---------- the carbon's silicons on this host ----------

function watchSilicons(hub, items) {
  const want = new Map(items.filter((i) => i.handle).map((i) => [i.handle, i.role]));
  hub.roles = want;
  for (const [handle, off] of hub.sups) if (!want.has(handle)) { off(); hub.sups.delete(handle); }
  for (const handle of want.keys()) {
    if (hub.sups.has(handle)) continue;
    hub.sups.set(handle, sup.subscribe(handle, (e) => onSilicon(hub, handle, e)));
    emit(hub, { type: 'doing', handle, doing: sup.status(handle).doing });      // also that it is not: it may have ended while nobody listened
  }
}
// The ones at work now, the whole set: { handle: { say, since } }.
const doings = (hub) => Object.fromEntries([...hub.sups.keys()].map((h) => [h, sup.status(h).doing]).filter(([, d]) => d));

// A silicon removed from this host: what the feeds listened to went with it (supervisor.forget), so
// it is let go, and the list, read again, follows one made again with its handle.
export function forget(handle) {
  for (const hub of hubs.values()) {
    const off = hub.sups.get(handle);
    if (!off) continue;
    off();
    hub.sups.delete(handle);
    soon(hub);
  }
}

function onSilicon(hub, handle, e) {
  if (e.type === 'message' || e.type === 'turn.end') settle(hub);
  if (hub.closed) return;
  if (e.type === 'status') {
    const status = hub.roles.get(handle) === 'guest' ? sup.guestStatus(e.status) : e.status;
    emit(hub, { type: 'status', handle, status });
    soon(hub);
    return;
  }
  if (e.type === 'doing') { emit(hub, { type: 'doing', handle, doing: e.doing }); return; }
  if (hub.dm || e.carbon !== hub.carbon) return;    // over DM a chat's messages come from the DM feed
  const key = `s:${handle}`;
  if (e.type === 'message' && e.entry?.role === 'user') emit(hub, { type: 'message', cid: null, key, entry: chats.localEvent(handle, e).entry });
  else if (e.type === 'turn.end' && e.entry?.text) emit(hub, { type: 'message', cid: null, key, entry: e.entry });
  else return;
  soon(hub);
}

// ---------- the carbon's DM feed ----------

const seenOf = (hub, cid) => {
  if (!hub.seen.has(cid)) {
    hub.seen.set(cid, new Map());
    if (hub.seen.size > 200) hub.seen.delete(hub.seen.keys().next().value);
  }
  return hub.seen.get(cid);
};

// A message DM would not say, even when asked again, throws: onDm has the pages read it all again.
// Whether a message not shown before is an old one handed over again: older than the chat's newest
// as the list holds it (the list learns of a page's messages after they are told), or that newest
// one itself, now with reactions or pinned (or no longer: the list had it with them).
function handedAgain(hub, cid, m) {
  const last = rail.kept(hub.session, cid)?.last_message;
  if (!last?.created_at || !m.created_at) return false;
  if (last['message-id'] !== m['message-id']) return String(m.created_at) < String(last.created_at);
  return [m, last].some((x) => x.reactions?.length > 0 || !!x.pinned);
}

// Whether its reactions are others than when it was last told (or it was not told yet).
function reactionsMoved(hub, at, m) {
  const mark = JSON.stringify((m.reactions || []).map((r) => [r.emoji, (r.accounts || []).map((a) => a.uuid || a.id), r.count]));
  const was = hub.reacted.get(at);
  hub.reacted.delete(at);
  hub.reacted.set(at, mark);
  if (hub.reacted.size > 2000) hub.reacted.delete(hub.reacted.keys().next().value);
  return was !== mark;
}

// `only`: the streams that hear of it. One of a chat that waits in Requests goes to the pages alone
// (one may have it open to read): it rings on no phone.
async function onMessage(hub, page, cid, key, code, only) {
  let m;
  try { m = await chats.messageOf(page, signIn(hub), cid, code); } catch (e) {
    if (e.status !== 404 && e.status !== 410) throw e;
    emit(hub, { type: 'message.gone', cid, key, id: `dm-${code}` }, only);
    return;
  }
  const seen = seenOf(hub, cid);
  const unseen = !seen.has(code);
  const how = { silicon: key.startsWith('s:') };
  let got = chats.compare(seen, hub.session, m, how);
  // Someone reacted to it, or took it back: the message again, as it is now.
  const moved = reactionsMoved(hub, `${cid} ${code}`, m);
  if (!got && moved && seen.get(code)) got = { entry: chats.entryOf(hub.session, m, how), changed: true };
  if (!got) return;
  if (got.gone) { emit(hub, { type: 'message.gone', cid, key, id: got.id }, only); return; }
  // DM hands a message over again when someone reacts to it. One this host has not shown before is
  // still not a new message then: nobody is notified of it, and nothing becomes unread.
  const changed = got.changed || (unseen && handedAgain(hub, cid, m));
  settle(hub);
  // `seen`: it is on screen somewhere, in front of them: nothing sounds for it anywhere.
  const seenNow = !only && !changed && got.entry.role !== 'user' && focused(hub, cid);
  emit(hub, { type: 'message', cid, key, entry: changed ? { ...got.entry, changed: true } : got.entry, ...(changed ? { changed: true } : {}), ...(seenNow ? { seen: true } : {}) }, only);
  if (seenNow) { hub.unsaw.delete(cid); chats.markRead(signIn(hub), cid, [got.entry]); }    // it is on screen
  // On screen with nobody at it: read as soon as someone is, which may be before the list has it.
  else if (!only && !changed && got.entry.role !== 'user' && [...hub.streams].some((s) => s.focus === cid)) hub.unsaw.set(cid, got.entry);
}

async function onReceipt(hub, page, cid, key, code) {
  let m;
  try { m = await chats.messageOf(page, signIn(hub), cid, code); } catch (e) {
    if (e.status !== 404 && e.status !== 410) throw e;
    return;
  }
  const r = chats.receiptOf(hub.session, m);
  if (!r || !chats.forward(hub.receipts, `${cid} ${r.id}`, r.status)) return;
  emit(hub, { type: 'receipt', cid, key, ...r });
  rail.patchReceipt(hub.session, cid, m);
}

// One page of the DM feed. Messages of one chat are handled in order, chats side by side.
async function onDm(hub, page) {
  if (hub.closed) return;
  if (page.ended) { hub.dmEnded = true; rail.listening(hub.session, false); return; }
  if (page.placed) { rail.listening(hub.session, true); emit(hub, { type: 'hello', dm: hub.dm }, (s) => s.sink); return; }   // DM's feed follows from here: a leave before its place was never heard    // no sign-in it knew can read DM: the next page to open tries again (its listener stays on the kept feed)
  const session = signIn(hub);
  if (page.reset) {                       // DM lost the feed's place: the pages read what they show again, as on connect
    emit(hub, { type: 'hello', dm: hub.dm });
    rail.listening(session, true);        // what happened before the new place was not heard
    rail.refresh(session).catch(() => {});
    return;
  }
  const byChat = new Map();               // cid -> { key, events }
  let invitations = false;
  let elsewhere = false;
  for (const e of page.events) {
    if (e.type === 'chat_request' || /^chat_request/.test(e.change || '')) invitations = true;
    const cid = e.conversation_id;
    if (!cid) continue;
    if (e.type === 'conversation') {
      if (e.change !== 'read') whose.forget(cid);              // who may see or change a group's interface
      if (/^invit/.test(e.change || '')) invitations = true;
      if (e.change === 'read' && !(Number(e.unread_count) > 0)) hub.unsaw.delete(cid);
      if (e.change === 'read') rail.patchRead(session, cid, e.unread_count, e.last_read_message_id);
      else if (e.change === 'left' || e.change === 'removed') { if (e.change === 'removed') links.sentOut(cid, session.account.id); rail.drop(session, cid); soon(hub); } else {
        const key = rail.keyOf(session, cid);
        if (key && CHANGES.has(e.change)) {
          if (!byChat.has(cid)) byChat.set(cid, { key, events: [] });
          emit(hub, { type: 'conversation', cid, key, change: e.change });
        } else if (!key) elsewhere = true;
      }
      continue;
    }
    if (!['message', 'message_status'].includes(e.type) || !e.message_id) continue;
    let key = rail.keyOf(session, cid);
    if (!key && e.type === 'message') key = await rail.incoming(session, cid, () => page.conversation(cid)).catch(() => null);
    if (!key && e.type === 'message' && rail.waiting(session, cid)) {
      await onMessage(hub, page, cid, `c:${cid}`, e.message_id, (s) => !s.sink).catch(() => {});
      continue;
    }
    if (!key) { elsewhere = true; continue; }
    if (!byChat.has(cid)) byChat.set(cid, { key, events: [] });
    byChat.get(cid).events.push(e);
  }
  let missed = false;
  await Promise.allSettled([...byChat].map(async ([cid, { key, events }]) => {
    try {
      for (const e of events) await (e.type === 'message' ? onMessage : onReceipt)(hub, page, cid, key, e.message_id);
    } catch {
      missed = true;
      if (focused(hub, cid)) chats.history(signIn(hub), cid).catch(() => {});    // on screen: read up to what could not be shown
    }
    try { rail.patch(session, await page.conversation(cid)); } catch { rail.soon(session); }   // read the list again rather than drop the change
  }));
  // DM would not say what came, even when asked twice: the pages read what they show again, as on connect.
  if (missed) {
    emit(hub, { type: 'hello', dm: hub.dm });
    rail.soon(session);
  }
  if (invitations) rail.setInvitations(session, await social.invitations(session));
  if (elsewhere) rail.soon(session);
  soon(hub);
}

// ---------- who is typing, in the chat on screen ----------
// While a page has a direct chat on screen and somebody may be watching it, the other account's presence in
// it is looked at every 2.5 s, once however many pages show the same chat. Not in the chat with a
// silicon here: what it does is said by `doing`.
const watched = (hub, cid) => [...hub.streams].some((s) => s.focus === cid && !s.closed && attention.isWatched(s)) && !rail.isSilicon(hub.session, cid) && !!rail.directOther(hub.session, cid);

export function focus(session, tab, cid) {
  if (!TAB.test(String(tab || ''))) throw bad('Which page? Give the tab id its feed was opened with.');
  const want = typeof cid === 'string' && cid.trim() ? cid.trim().slice(0, 300) : null;
  const hub = hubs.get(session.account.id);
  if (hub) hub.session = session;                   // a sign-in that just asked is one that works
  const stream = hub && [...hub.streams].reverse().find((s) => s.tab === tab && s.ready);
  if (stream) {
    setFocus(hub, stream, want);
  } else {
    focusLater.set(`${session.account.id}|${tab}`, { cid: want, at: Date.now() });
    if (focusLater.size > 500) focusLater.delete(focusLater.keys().next().value);
  }
  return { ok: true };
}

function setFocus(hub, stream, cid) {
  const was = stream.focus;
  if (was === cid) return;
  stream.focus = cid;
  if (cid) stream.looked = Date.now();
  if (cid && attention.sees(stream)) readOnSight(hub, cid);
  const before = was && hub.typing.get(was);
  if (before?.on) send(stream, { type: 'typing', cid: was, key: rail.keyOf(hub.session, was), who: before.who, on: false });
  watchTyping(hub);
  const after = cid && hub.typing.get(cid);
  if (after?.on) send(stream, { type: 'typing', cid, key: rail.keyOf(hub.session, cid), who: after.who, on: true });
}

// A chat that comes on screen is read: what arrived while it was out of sight is marked read, up
// to its newest message. (What arrives while it stays on screen is marked in onMessage.)
function readOnSight(hub, cid) {
  if (calllog.saw(hub.carbon, rail.keyOf(hub.session, cid))) rail.changed(hub.carbon);      // its missed calls
  if (!hub.dm || hub.closed || rail.waiting(hub.session, cid)) return;    // a request: who wrote is not told
  const unsaw = hub.unsaw.get(cid);
  if (unsaw) { hub.unsaw.delete(cid); chats.markRead(signIn(hub), cid, [unsaw]); }
  const c = rail.kept(hub.session, cid);            // patched with every message the feed sees
  if (c && !(Number(c.unread_count) > 0)) return;
  chats.history(signIn(hub), cid).catch(() => {});
}

function watchTyping(hub) {
  const wanted = new Set();
  if (hub.dm && !hub.closed) for (const s of hub.streams) if (s.focus && watched(hub, s.focus)) wanted.add(s.focus);
  for (const [cid, t] of hub.typing) if (!wanted.has(cid)) stopTyping(hub, t);
  for (const cid of wanted) {
    if (hub.typing.has(cid)) continue;
    const t = { cid, on: false, who: null, failures: 0, timer: null, stopped: false };
    hub.typing.set(cid, t);
    lookTyping(hub, t);
  }
}

function stopTyping(hub, t) {
  t.stopped = true;
  clearTimeout(t.timer);
  hub.typing.delete(t.cid);
  if (t.on) emit(hub, { type: 'typing', cid: t.cid, key: rail.keyOf(hub.session, t.cid), who: t.who, on: false }, (s) => s.focus === t.cid);
}

async function lookTyping(hub, t) {
  if (t.stopped) return;
  if (!watched(hub, t.cid)) { stopTyping(hub, t); return; }
  const other = rail.directOther(hub.session, t.cid);
  if (!other) return;
  let on = false;
  try {
    on = TYPING.has((await dm.presence(signIn(hub), other.id, t.cid))?.activity);
    t.failures = 0;
  } catch (e) {
    if ([403, 404].includes(e.status)) return;      // not a chat whose presence this account sees: not asked again until refocused
    t.failures += 1;
  }
  if (t.stopped) return;
  t.who = { id: other.id, name: other.name };
  // Said when it changes, and again every few seconds while it lasts: a page drops dots it has
  // not heard about for 10 s, in case the word that they stopped was lost.
  if (on !== t.on || (on && Date.now() - (t.saidAt || 0) > 5000)) {
    t.on = on;
    t.saidAt = Date.now();
    emit(hub, { type: 'typing', cid: t.cid, key: rail.keyOf(hub.session, t.cid), who: t.who, on }, (s) => s.focus === t.cid);
  }
  t.timer = setTimeout(() => lookTyping(hub, t), t.failures ? Math.min(30000, 2500 * 2 ** t.failures) : 2500);
}

// The carbon is typing in a chat (or stopped): DM tells the others in it. This page is one
// device of theirs, named by a short hash of the sign-in. The same news is not sent again
// within 3 s, and a refusal changes nothing.
const typed = new Map();                  // "<sign-in>|<cid>" -> { on, at }
export function typing(session, cid, on) {
  const key = `${session.sid}|${cid}`;
  const last = typed.get(key);
  if (last && last.on === on && Date.now() - last.at < 3000) return;
  typed.set(key, { on, at: Date.now() });
  if (typed.size > 500) typed.delete(typed.keys().next().value);
  const device = `beetle-${crypto.createHash('sha256').update(String(session.sid)).digest('hex').slice(0, 12)}`;
  dm.renewPresence(session, device, { activity: on ? 'typing' : null, conversation: cid }).catch(() => {});
}

// ---------- routes ----------

const decode = (v) => { try { return decodeURIComponent(v); } catch { throw bad('That is not a chat.'); } };

export function register(on) {
  on('GET', '/api/feed', ({ session, query, req, res }) => open(session, query.tab, req, res, query.says === '1'), { raw: true });
  on('POST', '/api/feed/:tab/focus', ({ session, params, body }) => focus(session, params.tab, body.cid));
  // { here, idle, speaks, front, items, rings }: whether the carbon is using this page or app now, and whether it
  // rings when they are called (attention.js).
  on('POST', '/api/feed/:tab/here', ({ session, params, body }) => here(session, params.tab, body));
  on('POST', '/api/chats/:cid/typing', async ({ session, params, body }) => {
    const cid = decode(params.cid);
    if (await dm.available(session).catch(() => false)) typing(session, cid, body.on === true);
    return { ok: true };
  });
}
