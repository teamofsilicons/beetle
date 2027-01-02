// Calls ringing a carbon, from Silicon Ring, while any of their Beetle pages is open. Ring tells an
// Interface only on its live socket (GET /v1/ws), which takes the carbon's Ring token as a Bearer
// header, so Beetle's server holds it, and the live feed (feed.js) passes on what rings to their pages.
// A page that reloads finds it still open: it stays half a minute after the last page goes.
//
// Each Beetle of theirs is a device to Ring (ring.js), and one Ring can reach has a socket of its own (a
// link, by its sign-in): the ones open now, and the phones Beetle can wake. That is what makes a device
// there to be sent a call. Every socket hears all of what happens to the carbon, so one of them, the lead, is
// listened to for that; the others only for what is said to their own device.
//
// What rings is decided as Ring's own apps decide it: an invitation to this carbon that is ringing,
// not silenced and not expired, on a call that is ringing or on. A device that Ring was told not to ring is
// left out (ringsOn). Listeners hear
//   { type: 'ring', ring }, { type: 'gone', ringid, invitation, reason }
//   { type: 'on', on }                      the calls they are on
//   { type: 'open', open }                  the calls of a group of theirs that go on without them, which they can join:
//        their ring stopped, or they hung up. Each { ringid, cid, since, count, on: [{ id, name, … }], video }
//   { type: 'moved', ringid, device, to, client, install }   one of those went to another of their devices, `to`:
//        { id, name, platform, app }, `device` in a word; `client` and `install`: the Beetle it went to, where it is known
//   { type: 'offer', offer, install }, { type: 'offer.gone', ringid, reason, install }   a call is sent to one of
//        their devices (`offer.to`), which may take it; `install`: the Beetle that is asked, if it is one.
//        reason: taken, declined, withdrawn, expired, ended or replaced
// A call of several rings again, as it is, when who else it rings changes (its banner names them), and any call
// when it becomes a video call. `video` is in each ring, call and offer as Ring says it, true or false; a Ring
// without video says nothing of it, and neither does this.
// And for the calls in the chats (calllog.js): { type: 'log', call }, as Ring has it now; { type: 'log.read', session, again },
// the calls were read anew, `again`: some of them may have gone unheard; { type: 'log.voicemail', voicemail } and
// { type: 'log.recording', ringid }, one that was asked back from Ring's archive.
// `install` is auth.installOf: it stays inside Beetle.
import * as auth from './auth.js';
import { mayJoin as joinable } from './calllog.js';
import * as groupcalls from './groupcalls.js';
import { orgOf } from './orgs.js';
import * as ring from './ring.js';
import { realPhoto } from './util.js';

const followers = new Map();              // carbon id -> follower
const LINGER = 30000;                     // after the last page goes
const PING = 25000;                       // Ring wants a frame from us at least every 60 s
const QUIET = 65000;                      // no frame for this long: the socket is gone, whatever it says
const OPENING = 15000;                    // a socket that has not opened by then never will
const POLL = 4000;                        // without a WebSocket in this Node: reading the calls instead
const KEEP = 5 * 60000;                   // a request now and then keeps the Interface device alive
const REREAD = 60000;                     // the longest wait before a catch-up that failed is tried again
const HANDING = 15000;                    // Ring's own word of a move comes within this of the move

// `sessions()` gives the sign-ins of the carbon's to be there with now (feed.js): one, or several, each as it is
// or as { session, about, open }; `about`: what to call its device in Ring, { name, platform, app_version };
// `open`: false for a phone nobody has Beetle open on.
export function watch(carbon, sessions, listener) {
  let f = followers.get(carbon);
  if (!f) {
    f = follower(carbon);
    followers.set(carbon, f);
  }
  f.sessions = sessions;
  f.listeners.add(listener);
  clearTimeout(f.linger);
  f.linger = null;
  f.start();
  return () => {
    f.listeners.delete(listener);
    if (f.listeners.size || f.linger) return;
    f.linger = setTimeout(() => {
      f.linger = null;
      if (f.listeners.size) return;
      f.stop();
      if (followers.get(carbon) === f) followers.delete(carbon);
    }, LINGER);
    f.linger.unref?.();
  };
}

// What rings the carbon now, for a page that just opened.
export const now = (carbon, install) => (ringsOn(carbon, install) ? followers.get(carbon)?.rings() || [] : []);
// Whether Ring rings this Beetle: they can turn that off for each of their devices in Ring, or take one off the list.
export function ringsOn(carbon, install) { const l = followers.get(carbon)?.links.get(install); return !l || (l.rings && !l.removed); }
// Whether Ring's socket tells of the carbon's calls now.
export const hears = (carbon) => !!followers.get(carbon) && [...followers.get(carbon).links.values()].some((l) => l.live);
// What Ring calls this Beetle's device, once it has said.
export const deviceOf = (carbon, install) => followers.get(carbon)?.links.get(install)?.device || null;
// The calls being sent to this Beetle now.
export const offers = (carbon, install) => followers.get(carbon)?.offersTo(install) || [];
export const offerOf = (carbon, call, offer, at) => followers.get(carbon)?.offerOf(call, offer, at) || null;
// Which device a call they are on is on, as Ring last said: { id, name, platform, app }, or null.
export const whereIs = (carbon, ringid) => followers.get(carbon)?.whereIs(String(ringid || '')) || null;
// A page opened: if Ring turned the last token away, this page's sign-in may be one it takes. Also as pages
// come and go, and phones: each has its own link.
export function wake(carbon) { followers.get(carbon)?.start(); }
// This sign-in is not that install's any more (signed out, ended, or its phone has a new one): its link
// ends now, and Ring forgets its device, no other.
export async function left(session) {
  const token = auth.tokenInHand(session, 'ring');
  const f = followers.get(session.account.id);
  // Somebody signed out of an organization, or taken out of it, isn't on its calls any more: the call this sign-in has ends for them.
  if (f && token && orgOf(session.account.id)) {
    const install = auth.installOf(session);
    const device = f.links.get(install)?.device;
    await hangUp(session.account.id, (c) => holder(session.account.id, c.ringid)?.install === install || (!!device && f.whereIs(c.ringid)?.id === device), session, token).catch(() => {});
  }
  f?.leave(auth.installOf(session));
  await ring.goodbye(session, token);
}
auth.onEnd(left);
// The carbon declined a call on one of their pages, and Ring took it (routes-chat.js): it stops ringing
// on all of them now, before Ring's own word of it, and nothing said of the call meanwhile (someone
// more rung into it) rings it again. With no invitation named: theirs on that call.
export function declined(carbon, ringid, invitation) { followers.get(carbon)?.declined(String(ringid || ''), invitation); }

// The calls the carbon is on now, on whichever device, and a call moved to this Beetle (oncall.js).
let holder = () => null;
let letGo = () => {};
export const holderIs = (fn, gone) => { holder = fn; letGo = gone; };
export const ongoing = (carbon) => followers.get(carbon)?.ongoing() || [];
// Ends, for the carbon, the calls they are on that `which(call)` says yes to: Ring lets them go, and their devices hear it from there.
// `as`: the sign-in to do it with, and the token in hand when that one is ending.
export async function hangUp(carbon, which, as = null, token = null) {
  const f = followers.get(carbon);
  const session = as || f?.signIn();
  if (!f || !session) return;
  const done = await Promise.allSettled(f.ongoing().filter(which).map((c) => ring.leave(session, c.ringid, token)));
  const no = done.find((r) => r.status === 'rejected' && ![404, 409, 410].includes(r.reason?.status));
  if (no) throw no.reason;
}
// The calls they can join. And a call was placed in a group: each of `ids` may be told so.
export const open = (carbon) => followers.get(carbon)?.open || [];
export function inGroup(ringid, cid, ids) { groupcalls.placed(ringid, cid, ids); for (const id of ids) followers.get(id)?.tellOpen(); }
// A Beetle (`by`: { client, name, install }) asks Ring for a call that another has. Ring's word of the move may
// come before its answer, so it is known by then who that is. Answers what to call once Ring gave it the call.
export function taking(carbon, ringid, by) { return followers.get(carbon)?.taking(String(ringid || ''), by) || (() => {}); }
export function told(carbon) { followers.get(carbon)?.tellOn(); }

// Ring turned the token away (signed out of Ring, the device lapsed, not a token for Ring), or the
// carbon's Ring account is gone: asking again with the same token changes nothing.
const turnedAway = (e) => (e?.status === 409 && /^(session_expired|unauthenticated|ring_unavailable)$/.test(e.code || '')) || e?.status === 403 || (e?.status === 404 && e.code === 'account_not_found');

// When a token of Silicon Accounts' runs out, as it says itself; 0 when it doesn't say.
function lastsUntil(token) {
  try { return (Number(JSON.parse(Buffer.from(String(token).split('.')[1], 'base64url').toString()).exp) || 0) * 1000; } catch { return 0; }
}

function follower(carbon) {
  const f = {
    carbon,
    sessions: null,
    links: new Map(),                     // install -> its link
    listeners: new Set(),
    linger: null,
    calls: new Map(),                     // ringid -> the newest Call Ring gave
    shown: new Map(),                     // invitation id -> the ring the pages were told of
    stopped: new Map(),                   // invitation id -> why it stopped, as Ring said
    me: null,                             // { uuid, id }
    offers: new Map(),                    // ringid -> { offer, ends, timer }: a call sent to a device of theirs
    moves: new Map(),                     // ringid -> the Beetle taking it now (taking)
    on: false,                            // following (from start() until stop())
    timers: {},
    open: [],                             // the calls they can join, as the pages were told
    // A read of Ring's REST API is older than a frame that came while it was on its way, and than
    // a read asked for after it that landed first.
    heard: 0,                             // counts the frames that change what rings
    reading: 0,                           // catch-ups on their way
    touched: new Map(),                   // ringid -> `heard` when a frame last spoke of it, while one is
    reads: 0,                             // catch-ups asked for, counted in order
    landed: 0,                            // the newest of them that was used
  };
  const tell = (event) => { for (const l of f.listeners) { try { l(event); } catch { /* one page's trouble */ } } };
  const clear = (name, of = f) => { clearTimeout(of.timers[name]); clearInterval(of.timers[name]); of.timers[name] = null; };
  // The one listened to for all of them, for as long as its socket lasts.
  let led = null;
  const lead = () => { if (!led?.live) led = [...f.links.values()].find((l) => l.live) || null; return led; };
  const withDevice = (id) => (id ? [...f.links.values()].find((l) => l.device === id) : null);

  // ---------- what rings ----------
  const mine = (acct) => !!acct && (acct.uuid && f.me?.uuid ? acct.uuid === f.me.uuid : acct.id === carbon);
  function ringingNow() {
    const out = new Map();
    if (!f.me) return out;
    const t = Date.now();
    for (const call of f.calls.values()) {
      if (call.state !== 'ringing' && call.state !== 'active') continue;
      for (const inv of call.invitations || []) {
        // Ring never rings an invitation again once it said it stopped, even when the call it is on
        // (a block, say) was read before that.
        if (inv.state !== 'ringing' || inv.silenced || f.stopped.has(inv.invitation_id) || !mine(inv.to)) continue;
        const ends = Date.parse(inv.expires_at || '');
        if (Number.isFinite(ends) && ends <= t) continue;
        out.set(inv.invitation_id, toRing(call, inv, Number.isFinite(ends) ? ends - t : null));
      }
    }
    return out;
  }
  function toRing(call, inv, left) {
    const from = inv.from || call.created_by || {};
    return {
      ringid: call.ringid,
      invitation: inv.invitation_id,
      expires_in_ms: left,                // the page's clock may not be Ring's
      from: { id: from.id || '', uuid: from.uuid || '', kind: from.kind || '', name: from.display_name || from.id || '', pfp: realPhoto(from.pfp_url) },
      ...groupOf(call, from),
      ...videoOf(call),
    };
  }
  const videoOf = (call) => (typeof call.video === 'boolean' ? { video: call.video } : {});
  // A call of several (more than one invitation, as Ring counts them) says so, with who else is on
  // it or still rung for it: never the carbon, nor who rings them. The first 20 are named; `count`
  // says how many there are.
  function groupOf(call, from) {
    const invitations = call.invitations || [];
    if (invitations.length < 2) return {};
    const keyOf = (a) => a?.uuid || a?.id || '';
    const others = new Map();
    const add = (a) => { if (keyOf(a) && !mine(a) && keyOf(a) !== keyOf(from)) others.set(keyOf(a), { id: a.id || '', name: a.display_name || a.id || '' }); };
    for (const p of call.participants || []) if (p.state === 'joined') add(p.account);
    for (const i of invitations) if (i.state === 'ringing') add(i.to);
    return { group: true, count: others.size, others: [...others.values()].slice(0, 20) };
  }
  // A device as the pages are told of it. One of an Interface that never said its name has none.
  const deviceView = (d) => (d ? { id: d.device_id || null, name: d.name && d.name !== 'Silicon Interface' ? d.name : null, platform: d.platform || null, app: d.app || (withDevice(d.device_id) ? 'Beetle' : null) } : null);
  // Who a call is with: { with, group?, count?, others? }.
  function withOf(call) {
    const others = (call.participants || []).filter((p) => p.state === 'joined' && !mine(p.account)).map((p) => p.account);
    const from = others[0] || (call.invitations || []).map((i) => (mine(i.to) ? i.from : i.to)).find((a) => a && !mine(a)) || call.created_by || {};
    return { with: { id: from.id || '', uuid: from.uuid || '', kind: from.kind || '', name: from.display_name || from.id || '', pfp: realPhoto(from.pfp_url) }, ...groupOf(call, from), ...videoOf(call) };
  }
  // The calls this carbon is on, and on which device. Which page or window of a Beetle has it, where one
  // sign-in has several, is oncall.js's to say.
  function onNow() {
    const out = [];
    for (const call of f.calls.values()) {
      if (!['ringing', 'active', 'voicemail'].includes(call.state)) continue;
      const me = (call.participants || []).find((p) => p.state === 'joined' && mine(p.account));
      if (!me) continue;
      const at = deviceView(me.device);
      const beetle = !at || at.app === 'Beetle';
      let has = beetle ? holder(carbon, call.ringid) : null;
      // Not the one that had it before Ring was asked to move it.
      if (has && at && f.links.get(has.install)?.device && f.links.get(has.install).device !== at.id) has = null;
      const name = has?.name || at?.name || null;
      out.push({
        ringid: call.ringid, state: call.state, since: call.answered_at || call.created_at || null,
        ...withOf(call),
        device: at && (name || !beetle) ? { ...at, name } : name ? { id: null, name, platform: null, app: 'Beetle' } : null,
        beetle, client: has?.client || null,
      });
    }
    return out;
  }
  let onSaid = '[]';
  function tellOn() {
    const on = onNow();
    const said = JSON.stringify(on);
    if (said === onSaid) return;
    onSaid = said;
    tell({ type: 'on', on });
  }
  const mayJoin = (call) => joinable(call, mine);
  // Ring goes on telling them of a call after their ring stopped, and lets them onto it until it ends.
  function openNow() {
    const rings = new Set([...ringingNow().values()].map((r) => r.ringid));
    const out = [];
    for (const call of f.calls.values()) {
      if (call.state !== 'active' || rings.has(call.ringid)) continue;
      const cid = mayJoin(call) ? groupcalls.groupOf(call.ringid, carbon) : null;
      const on = cid ? (call.participants || []).filter((p) => p.state === 'joined') : [];
      if (!on.length) continue;
      out.push({ ringid: call.ringid, cid, since: call.answered_at || call.created_at || null, count: on.length, on: on.slice(0, 5).map(({ account: a }) => ({ id: a.id || '', uuid: a.uuid || '', kind: a.kind || '', name: a.display_name || a.id || '', pfp: realPhoto(a.pfp_url) })), ...videoOf(call) });
    }
    return out;
  }
  function tellOpen() {
    const say = (open) => {
      if (JSON.stringify(open) === JSON.stringify(f.open)) return;
      f.open = open;
      tell({ type: 'open', open });
    };
    const session = openNow().length && (lead() || [...f.links.values()][0])?.session;
    if (!session) { say([]); return; }
    // Not every Ring has it. Read again after: the call may be over by then.
    ring.canJoin(session).then((yes) => { if (f.on) say(yes ? openNow() : []); }, () => {});
  }
  // What a banner says changes only as a call of several rings someone more, or someone less, or with video.
  const wordsOf = (r) => JSON.stringify([!!r.group, r.count || 0, r.others || [], !!r.video]);
  const sameWords = (a, b) => wordsOf(a) === wordsOf(b);
  function settle() {
    const want = ringingNow();
    for (const [inv, r] of f.shown) {
      if (want.has(inv)) continue;
      f.shown.delete(inv);
      tell({ type: 'gone', ringid: r.ringid, invitation: inv, reason: f.stopped.get(inv) || 'expired' });
    }
    for (const [inv, r] of want) {
      const was = f.shown.get(inv);
      if (was && sameWords(was, r)) continue;
      f.shown.set(inv, r);
      tell({ type: 'ring', ring: r });
    }
    for (const ringid of [...f.offers.keys()]) if (f.calls.get(ringid)?.state === 'ended') unoffer(ringid, 'ended');
    tellOn();
    tellOpen();
    // Ring sends nothing when a ring runs out: looked at again when the first one should end.
    clear('expiry');
    const next = Math.min(...[...want.values()].map((r) => r.expires_in_ms ?? Infinity));
    if (Number.isFinite(next)) f.timers.expiry = setTimeout(settle, Math.max(250, next + 250));
    // Calls that are over are forgotten after a while; the ones that ring stay.
    if (f.calls.size > 60) for (const [id, c] of f.calls) if (c.state === 'ended' && f.calls.size > 40) f.calls.delete(id);
    if (f.stopped.size > 200) f.stopped.delete(f.stopped.keys().next().value);
  }
  function keep(call) {
    if (!call?.ringid) return;
    f.calls.set(call.ringid, call);
  }
  // Who the carbon is to Ring, and which device a link is, and whether that rings. Every socket's `ready`
  // frame says who, so calls ring even when /v1/me cannot be read; only /v1/me says whether it rings.
  function learn(l, account, device, rings) {
    f.me = { uuid: account?.uuid || f.me?.uuid, id: account?.id || f.me?.id };
    if (device) l.device = device;
    if (typeof rings === 'boolean' && rings !== l.rings) { l.rings = rings; toldRings(l); }
  }
  // Ringing was turned on or off for this device while something rings: it alone hears so.
  function toldRings(l) {
    for (const [inv, r] of f.shown) tell(l.rings ? { type: 'ring', ring: r, install: l.install } : { type: 'gone', ringid: r.ringid, invitation: inv, reason: 'off', install: l.install });
  }
  // `since`: `heard` when /v1/me was asked. A device.updated frame after that is newer.
  const learnMe = (l, me, since) => learn(l, me?.account, me?.device?.device_id, me?.device && l.deviceAt <= since ? me.device.ring_enabled !== false : undefined);

  // ---------- a call sent to another of their devices ----------
  // Ring offers it for a minute; nothing moves until that device takes it. `at`: Ring's clock as it said so.
  function offerOf(call, offer, at) {
    const left = Date.parse(offer.expires_at || '') - (Number.isFinite(Date.parse(at || '')) ? Date.parse(at) : Date.now());
    return { ringid: offer.ringid, ...(call ? withOf(call) : {}), from: deviceView(offer.from), to: deviceView(offer.to), expires_in_ms: Number.isFinite(left) ? Math.max(0, Math.min(left, 60000)) : 60000 };
  }
  function offered(call, offer, at) {
    const { ringid } = offer || {};
    if (!ringid || !offer.to?.device_id) return;
    if (call && !f.calls.has(ringid)) keep(call);
    const view = offerOf(call || f.calls.get(ringid), offer, at);
    const was = f.offers.get(ringid);
    if (was?.until === offer.expires_at && was.offer.to.id === view.to.id) return;      // heard on another socket already
    if (was && was.offer.to.id !== view.to.id) unoffer(ringid, 'replaced');
    else if (was) { clearTimeout(was.timer); f.offers.delete(ringid); }
    if (!view.expires_in_ms) return;
    f.offers.set(ringid, { offer: view, until: offer.expires_at, ends: Date.now() + view.expires_in_ms, timer: setTimeout(() => unoffer(ringid, 'expired'), view.expires_in_ms) });
    tell({ type: 'offer', offer: view, install: withDevice(view.to.id)?.install || null });
  }
  function unoffer(ringid, reason) {
    const was = f.offers.get(ringid);
    if (!was) return;
    clearTimeout(was.timer);
    f.offers.delete(ringid);
    tell({ type: 'offer.gone', ringid, reason, to: was.offer.to, install: withDevice(was.offer.to.id)?.install || null });
  }

  // ---------- a call moved ----------
  // Ring says so to every device; between two pages of one Beetle, which are one device to it, it says
  // nothing, and Beetle does (taking).
  function movedTo(ringid, device) {
    const to = deviceView(device);
    const link = withDevice(to.id);
    const by = f.moves.get(ringid);
    const theirs = by && Date.now() - by.at < HANDING && (f.links.get(by.install)?.device ? f.links.get(by.install).device === to.id : to.app === 'Beetle' || !to.app);
    unoffer(ringid, 'taken');
    // Known now, before the call itself is told again: one that lost it can't have it back meanwhile.
    const p = (f.calls.get(ringid)?.participants || []).find((x) => x.state === 'joined' && mine(x.account));
    if (p) p.device = device;
    if (theirs) {
      if (by.told) return;
      by.told = true;
    } else letGo(carbon, ringid);                                      // to Ring's app, or a Beetle that doesn't say which it is
    const name = (theirs && by.name) || to.name;
    tell({ type: 'moved', ringid, device: name || to.app, to: { ...to, name }, client: (theirs && by.client) || null, install: theirs ? by.install : link?.install || null });
  }

  // ---------- reading: on every (re)connect, and in place of the socket where there is none ----------
  async function catchUp(l) {
    const { session } = l;
    if (!auth.signedIn(session)) return;
    const since = f.heard;
    // What rings and what they are on is the same for all: the lead's to read.
    if (l.live && l !== lead()) {
      const me = await ring.me(session);
      if (f.links.get(l.install) === l) { learnMe(l, me, since); settle(); }
      return;
    }
    const read = ++f.reads;
    f.reading += 1;
    try {
      const [me, list] = await Promise.all([ring.me(session), ring.ringing(session)]);
      if (f.links.get(l.install) === l) learnMe(l, me, since);
      // One asked for later landed first (the socket ended and opened again meanwhile): it is newer.
      if (!f.on || read < f.landed) return;
      f.landed = read;
      // The list is newer than what the socket said before it was asked for, but a call a frame
      // spoke of while it was on its way may have changed since it was read: the frame wins.
      const newer = (id) => (f.touched.get(id) || 0) > since;
      // Calls that rang and are not in the list any more have ended; their state is what it was.
      const seen = new Set();
      for (const c of list?.items || []) {
        if (!c?.ringid) continue;
        seen.add(c.ringid);
        if (!newer(c.ringid)) keep(c);
      }
      let gone = false;
      for (const [id, c] of f.calls) if (!seen.has(id) && !newer(id) && c.state !== 'ended') { f.calls.set(id, { ...c, state: 'ended' }); gone = true; }
      settle();
      tell({ type: 'log.read', session, again: l.live || gone });
    } finally {
      f.reading -= 1;
      if (!f.reading) f.touched.clear();
    }
  }
  // The catch-up after a socket opens. Until one lands, a call that rang before the socket opened
  // is not known, so one that fails is tried again, less and less often, while that socket lasts.
  function reread(l, ws, wait = 2000) {
    clear('read', l);
    catchUp(l).catch(() => {
      if (!f.on || l.ws !== ws) return;
      l.timers.read = setTimeout(() => reread(l, ws, Math.min(REREAD, wait * 2)), wait);
    });
  }
  // What the carbon's list of devices calls it, said again when it changed.
  function describe(l) {
    const about = JSON.stringify(l.about || {});
    if (l.said === about || !l.about) return;
    l.said = about;
    ring.describe(l.session, l.about).then((d) => { if (d?.device_id) l.device = d.device_id; }, () => { if (l.said === about) l.said = null; });
  }

  // ---------- the socket ----------
  function onFrame(l, text) {
    let frame;
    try { frame = JSON.parse(text); } catch { return; }
    const d = frame?.data || {};
    const touch = (ringid) => { if (f.reading && ringid) f.touched.set(String(ringid), ++f.heard); };
    switch (frame?.type) {
      case 'ready':
        learn(l, d.account, d.device_id);
        settle();
        return;
      case 'device.updated':
        if (d.device?.device_id && d.device.device_id === l.device) {
          l.deviceAt = ++f.heard;
          learn(l, null, null, d.device.ring_enabled !== false);
        }
        return;
      case 'call.handoff_offered':        // said again to a device as its socket opens, so not the lead's alone
        offered(d.call, d.offer, frame.at);
        return;
      default: break;
    }
    if (l !== lead()) return;
    switch (frame?.type) {
      case 'call.incoming':
      case 'call.updated':
      case 'call.ended':
        touch(d.call?.ringid);
        keep(d.call);
        settle();
        if (d.call?.ringid) tell({ type: 'log', call: d.call });
        break;
      case 'voicemail.received':
      case 'voicemail.updated':
        if (d.voicemail?.ringid) tell({ type: 'log.voicemail', voicemail: d.voicemail });
        break;
      case 'recording.restored':
        if (d.ringid) tell({ type: 'log.recording', ringid: String(d.ringid) });
        break;
      case 'call.ringing_stopped':
        touch(d.ringid);
        if (d.invitation_id) f.stopped.set(d.invitation_id, d.reason || 'stopped');
        settle();
        break;
      case 'call.handoff':
        if (d.ringid && d.device_id) movedTo(String(d.ringid), d.device || { device_id: d.device_id });
        break;
      case 'call.handoff_withdrawn':
        if (d.ringid) unoffer(d.ringid, d.by?.device_id && d.by.device_id === f.offers.get(d.ringid)?.offer.to.id ? 'declined' : 'withdrawn');
        break;
      default: break;                     // session.revoked: the close (4401) that follows says what to do
    }
  }

  const has = (l) => f.on && f.links.get(l.install) === l;
  async function connect(l) {
    clear('retry', l);
    if (!has(l) || l.ws || l.connecting || l.held !== null) return;
    if (typeof WebSocket !== 'function') { poll(l); return; }
    const { session } = l;
    l.connecting = true;
    let token = null;
    let failed = false;
    try { token = await ring.token(session); } catch { failed = true; } finally { l.connecting = false; }
    if (!has(l) || l.ws) return;
    if (failed) { retry(l); return; }       // Silicon Accounts did not answer: asked again in a while
    if (!token) { l.held = ''; return; }    // no Ring for this sign-in (or not any more)
    let ws;
    try {
      ws = new WebSocket(ring.socketUrl(), { headers: { Authorization: `Bearer ${token}`, 'X-Ring-Device': auth.ringDevice(session), 'User-Agent': 'beetle-interface/0.1' } });
    } catch { retry(l); return; }
    l.ws = ws;
    let opened = false;
    let done = false;
    let last = 0;                           // when this socket last had a frame
    let ping = null;
    // Every way a socket ends comes here, once. Node 22's WebSocket (undici 6) fires only 'error'
    // when Ring turns the handshake away or it fails, never 'close'; newer ones fire both. Once
    // open, 'close' always comes, with Ring's code, except on a connection that went quiet: that
    // may not close for many minutes.
    const ended = (code) => {
      if (done) return;
      done = true;
      clearTimeout(giveUp);
      clearInterval(ping);
      if (l.timers.ping === ping) l.timers.ping = null;
      if (l.ws !== ws) return;              // stopped
      const was = l === lead();
      l.ws = null;
      l.live = false;
      clear('read', l);
      if (!has(l)) return;
      // Another link leads now: what happened between the two is read.
      const next = was && lead();
      if (next) reread(next, next.ws);
      // 4401: signed out of Ring, or the device lapsed. Never opened again with a forced new token
      // (that would undo a sign-out): only with the one Beetle holds, once Ring takes it.
      if (code === 4401 || !opened) { refused(l, token); return; }
      retry(l);
    };
    const giveUp = setTimeout(() => {
      try { ws.close(); } catch { /* it failed already */ }
      ended();
    }, OPENING);
    ws.addEventListener('open', () => {
      if (done) { try { ws.close(1000); } catch { /* gone */ } return; }
      opened = true;
      l.live = true;
      clearTimeout(giveUp);
      l.tries = 0;
      last = Date.now();
      ping = setInterval(() => {
        if (Date.now() - last > QUIET) {   // ended now: its 'close' may not come for many minutes
          ended(1006);
          try { ws.close(); } catch { /* closing */ }
          return;
        }
        try { ws.send('{"type":"ping"}'); } catch { /* closing */ }
      }, PING);
      l.timers.ping = ping;
      l.said = null;                        // a device that was gone meanwhile comes back without its name
      describe(l);
      reread(l, ws);
    });
    ws.addEventListener('message', (e) => {
      if (done || typeof e.data !== 'string') return;
      last = Date.now();
      onFrame(l, e.data);
    });
    ws.addEventListener('error', () => { if (!opened) ended(); });
    ws.addEventListener('close', (e) => ended(e.code));
  }
  // The socket closed or would not open: Ring is asked plainly whether it takes this sign-in. If
  // it does not, nothing is opened again until Beetle holds another token or a page opens.
  async function refused(l, token) {
    let answer = null;
    try { await ring.me(l.session); } catch (e) { answer = e; }
    if (!has(l) || l.ws || l.connecting) return;    // a page that opened meanwhile connected again
    if (turnedAway(answer)) {
      l.held = token;
      // Turned away though its token still had time: the carbon took this device off their list. A phone
      // nobody has Beetle open on doesn't come back to it by itself.
      l.removed = answer.code === 'session_expired' && lastsUntil(token) - Date.now() > 60000;
      return;
    }
    retry(l);
  }
  function retry(l) {
    if (!has(l)) return;
    l.tries += 1;
    const wait = Math.min(30000, 1000 * 2 ** Math.min(l.tries - 1, 5)) * (0.75 + Math.random() * 0.5);
    clear('retry', l);
    l.timers.retry = setTimeout(() => connect(l), wait);
  }
  function poll(l) {
    if (!has(l) || l.timers.poll) return;
    describe(l);
    const go = () => catchUp(l).catch(() => {}).finally(() => { if (has(l) && l.timers.poll !== null) l.timers.poll = setTimeout(go, POLL); });
    l.timers.poll = setTimeout(go, 0);
  }

  // ---------- a link for each Beetle that is there ----------
  function link(install) {
    return {
      install, session: null, about: null, open: true,
      device: null,                       // what Ring calls it
      rings: true,
      deviceAt: 0,                        // `heard` when the device last said whether it rings
      said: null,                         // the last of `about` that Ring was told
      ws: null,
      live: false,                        // its socket is open
      connecting: false,                  // asking for the token, before the socket is made
      tries: 0,
      timers: {},
      held: null,                         // Ring turned this token away: waiting for a new page or token
      removed: false,                     // the carbon removed the device: waiting for them to open Beetle there
    };
  }
  function drop(l) {
    if (f.links.get(l.install) !== l) return;
    const was = l === lead();
    f.links.delete(l.install);
    for (const name of Object.keys(l.timers)) clear(name, l);
    const { ws } = l;
    l.ws = null;
    l.live = false;
    try { ws?.close(1000); } catch { /* gone */ }
    const next = f.on && was && lead();
    if (next) reread(next, next.ws);
  }
  // `woken`: a page opened, so what waited is tried at once.
  function sync(woken) {
    const want = new Map();
    for (const x of [f.sessions?.()].flat()) {
      const one = x?.session ? x : x && { session: x };
      if (!one || !auth.signedIn(one.session)) continue;
      const install = auth.installOf(one.session);
      const had = want.get(install);
      if (!had || (one.open !== false && had.open === false)) want.set(install, { ...one, about: one.about || had?.about });
    }
    for (const [install, x] of want) {
      let l = f.links.get(install);
      if (!l) { l = link(install); f.links.set(install, l); }
      clear('going', l);
      Object.assign(l, { session: x.session, about: x.about || l.about, open: x.open !== false });
      if (woken && l.held !== null && (l.open || !l.removed)) { l.held = null; l.removed = false; }
      if (l.live) describe(l);
      else if (!l.connecting && !l.timers.poll) connect(l);
    }
    // One that is not there any more stays half a minute: a page that loads again finds it open.
    for (const [install, l] of f.links) if (!want.has(install) && !l.timers.going) l.timers.going = setTimeout(() => drop(l), LINGER);
  }

  f.start = () => {
    // A page that opens may bring a sign-in Ring takes, or one waiting to try again (Ring was away) tries at
    // once. The wait after that goes on growing if Ring is still away.
    const first = !f.on;
    f.on = true;
    sync(true);
    if (!first) return;
    clear('keep');
    f.timers.keep = setInterval(() => {
      sync(false);
      for (const l of f.links.values()) keepAlive(l).catch(() => { /* Ring or Silicon Accounts did not answer: asked again next time */ });
    }, KEEP);
    f.timers.keep.unref?.();
  };
  async function keepAlive(l) {
    if (l.timers.going) return;
    if (l.held === null) {
      const since = f.heard;
      const me = await ring.me(l.session);
      if (has(l)) { learnMe(l, me, since); describe(l); settle(); }      // ringing may have been turned on or off unseen
      return;
    }
    if (l.removed && !l.open) return;
    const token = await ring.token(l.session);              // held: a new token from Accounts may be taken
    if (has(l) && token && token !== l.held) { l.held = null; l.removed = false; connect(l); }
  }
  f.stop = () => {
    f.on = false;
    for (const name of Object.keys(f.timers)) clear(name);
    for (const l of [...f.links.values()]) drop(l);
    for (const o of f.offers.values()) clearTimeout(o.timer);
    f.offers.clear();
    f.shown.clear();
    f.open = [];
  };
  f.leave = (install) => { const l = f.links.get(install); if (l) drop(l); };
  f.declined = (ringid, invitation) => {
    const inv = invitation || [...f.shown.values()].find((r) => r.ringid === ringid)?.invitation;
    if (!inv || f.stopped.has(inv)) return;
    f.stopped.set(inv, 'declined');
    settle();
  };
  f.ongoing = onNow;
  f.signIn = () => (lead() || [...f.links.values()].find((l) => l.session))?.session || null;
  f.tellOn = tellOn;
  f.tellOpen = tellOpen;
  f.offerOf = offerOf;
  f.offersTo = (install) => {
    const id = f.links.get(install)?.device;
    return id ? [...f.offers.values()].filter((o) => o.offer.to.id === id).map((o) => ({ ...o.offer, expires_in_ms: Math.max(0, o.ends - Date.now()) })) : [];
  };
  f.whereIs = (ringid) => deviceView((f.calls.get(ringid)?.participants || []).find((p) => p.state === 'joined' && mine(p.account))?.device);
  f.taking = (ringid, by) => {
    const t = { ...by, at: Date.now(), told: false };
    f.moves.set(ringid, t);
    if (f.moves.size > 50) f.moves.delete(f.moves.keys().next().value);
    // Ring gave it the call. Said now unless Ring's own word of it was here first.
    return () => {
      if (t.told) return;
      t.told = true;
      unoffer(ringid, 'taken');
      const device = f.links.get(by.install)?.device || null;
      tell({ type: 'moved', ringid, device: by.name || 'Beetle', to: { id: device, name: by.name || null, platform: null, app: 'Beetle' }, client: by.client || null, install: by.install });
      tellOn();
    };
  };
  f.rings = () => [...f.shown.values()].map((r) => {
    const call = f.calls.get(r.ringid);
    const inv = call?.invitations?.find((i) => i.invitation_id === r.invitation);
    const ends = Date.parse(inv?.expires_at || '');
    return { ...r, expires_in_ms: Number.isFinite(ends) ? Math.max(0, ends - Date.now()) : r.expires_in_ms };
  });
  return f;
}
