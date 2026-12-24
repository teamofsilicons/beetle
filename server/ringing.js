// Calls ringing a carbon, from Silicon Ring, while any of their Beetle pages is open. Ring tells an
// Interface only on its live socket (GET /v1/ws), which takes the carbon's Ring token as a Bearer
// header, so Beetle's server holds it, one per carbon, and the live feed (feed.js) passes on what
// rings to their pages. A page that reloads finds it still open: it stays half a minute after the
// last page goes.
//
// What rings is decided as Ring's own apps decide it: an invitation to this carbon that is ringing,
// not silenced and not expired, on a call that is ringing or on, while their Interface device rings.
// Listeners hear { type: 'ring', ring }, { type: 'gone', ringid, invitation, reason } and
// { type: 'moved', ringid, device } (a call this carbon is on went to another of their devices).
// A call of several rings again, as it is, when who else it rings changes (its banner names them).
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

// `session()` gives a sign-in of the carbon's that works now (feed.js asks its pages for one).
export function watch(carbon, session, listener) {
  let f = followers.get(carbon);
  if (!f) {
    f = follower(carbon);
    followers.set(carbon, f);
  }
  f.session = session;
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
  };
}

// What rings the carbon now, for a page that just opened.
export const now = (carbon) => followers.get(carbon)?.rings() || [];
// A page opened: if Ring turned the last token away, this page's sign-in may be one it takes.
export function wake(carbon) { followers.get(carbon)?.start(); }
// The carbon declined a call on one of their pages, and Ring took it (routes-chat.js): it stops ringing
// on all of them now, before Ring's own word of it, and nothing said of the call meanwhile (someone
// more rung into it) rings it again. With no invitation named: theirs on that call.
export function declined(carbon, ringid, invitation) { followers.get(carbon)?.declined(String(ringid || ''), invitation); }

// Ring turned the token away (signed out of Ring, the device lapsed, not a token for Ring), or the
// carbon's Ring account is gone: asking again with the same token changes nothing.
const turnedAway = (e) => (e?.status === 409 && /^(session_expired|unauthenticated|ring_unavailable)$/.test(e.code || '')) || e?.status === 403 || (e?.status === 404 && e.code === 'account_not_found');

function follower(carbon) {
  const f = {
    carbon,
    session: null,
    listeners: new Set(),
    linger: null,
    calls: new Map(),                     // ringid -> the newest Call Ring gave
    shown: new Map(),                     // invitation id -> the ring the pages were told of
    stopped: new Map(),                   // invitation id -> why it stopped, as Ring said
    me: null,                             // { uuid, id, device, rings }
    ws: null,
    on: false,                            // following (from start() until stop())
    tries: 0,
    timers: {},
    held: null,                           // Ring turned this token away: waiting for a new page or token
    connecting: false,                    // asking for the token, before the socket is made
    // A read of Ring's REST API is older than a frame that came while it was on its way, and than
    // a read asked for after it that landed first.
    heard: 0,                             // counts the frames that change what rings
    reading: 0,                           // catch-ups on their way
    touched: new Map(),                   // ringid -> `heard` when a frame last spoke of it, while one is
    deviceAt: 0,                          // `heard` when the device last said whether it rings
    reads: 0,                             // catch-ups asked for, counted in order
    landed: 0,                            // the newest of them that was used
  };
  const tell = (event) => { for (const l of f.listeners) { try { l(event); } catch { /* one page's trouble */ } } };
  const clear = (name) => { clearTimeout(f.timers[name]); clearInterval(f.timers[name]); f.timers[name] = null; };

  // ---------- what rings ----------
  const mine = (acct) => !!acct && (acct.uuid && f.me?.uuid ? acct.uuid === f.me.uuid : acct.id === carbon);
  function ringingNow() {
    const out = new Map();
    if (!f.me || f.me.rings === false) return out;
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
    };
  }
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
  // What a banner says changes only as a call of several rings someone more, or someone less.
  const sameWords = (a, b) => JSON.stringify([!!a.group, a.count || 0, a.others || []]) === JSON.stringify([!!b.group, b.count || 0, b.others || []]);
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
  // Who the carbon is to Ring, and whether their Interface device rings. Every socket's `ready`
  // frame says who, so calls ring even when /v1/me cannot be read; only /v1/me says whether it rings.
  function learn(account, device, rings) {
    f.me = {
      uuid: account?.uuid || f.me?.uuid,
      id: account?.id || f.me?.id,
      device: device || f.me?.device,
      rings: typeof rings === 'boolean' ? rings : f.me?.rings ?? true,
    };
  }
  // `since`: `heard` when /v1/me was asked. A device.updated frame after that is newer.
  const learnMe = (me, since) => learn(me?.account, me?.device?.device_id, me?.device && f.deviceAt <= since ? me.device.ring_enabled !== false : undefined);

  // ---------- reading: on every (re)connect, and in place of the socket where there is none ----------
  async function catchUp() {
    const session = f.session?.();
    if (!session) return;
    const since = f.heard;
    const read = ++f.reads;
    f.reading += 1;
    try {
      const [me, list] = await Promise.all([ring.me(session), ring.ringing(session)]);
      // One asked for later landed first (the socket ended and opened again meanwhile): it is newer.
      if (!f.on || read < f.landed) return;
      f.landed = read;
      learnMe(me, since);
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
      for (const [id, c] of f.calls) if (!seen.has(id) && !newer(id) && (c.state === 'ringing' || c.state === 'active')) f.calls.set(id, { ...c, state: 'ended' });
      settle();
    } finally {
      f.reading -= 1;
      if (!f.reading) f.touched.clear();
    }
  }
  // The catch-up after a socket opens. Until one lands, a call that rang before the socket opened
  // is not known, so one that fails is tried again, less and less often, while that socket lasts.
  function reread(ws, wait = 2000) {
    clear('read');
    catchUp().catch(() => {
      if (!f.on || f.ws !== ws) return;
      f.timers.read = setTimeout(() => reread(ws, Math.min(REREAD, wait * 2)), wait);
    });
  }

  // ---------- the socket ----------
  function onFrame(text) {
    let frame;
    try { frame = JSON.parse(text); } catch { return; }
    const d = frame?.data || {};
    const touch = (ringid) => { if (f.reading && ringid) f.touched.set(String(ringid), ++f.heard); };
    switch (frame?.type) {
      case 'ready':
        learn(d.account, d.device_id);
        settle();
        break;
      case 'call.incoming':
      case 'call.updated':
      case 'call.ended':
        touch(d.call?.ringid);
        keep(d.call);
        settle();
        break;
      case 'call.ringing_stopped':
        touch(d.ringid);
        if (d.invitation_id) f.stopped.set(d.invitation_id, d.reason || 'stopped');
        settle();
        break;
      case 'device.updated':
        if (f.me && d.device?.device_id && d.device.device_id === f.me.device) {
          f.deviceAt = ++f.heard;
          f.me.rings = d.device.ring_enabled !== false;
          settle();
        }
        break;
      case 'call.handoff':
        if (f.me && d.device_id && d.device_id !== f.me.device) tell({ type: 'moved', ringid: d.ringid, device: d.device?.name || null });
        break;
      case 'session.revoked':
        break;                            // the close (4401) that follows says what to do
      default: break;
    }
  }

  async function connect() {
    clear('retry');
    if (!f.on || f.ws || f.connecting || f.held !== null) return;
    if (typeof WebSocket !== 'function') { poll(); return; }
    const session = f.session?.();
    f.connecting = true;
    let token = null;
    let failed = false;
    try { token = session && await ring.token(session); } catch { failed = true; } finally { f.connecting = false; }
    if (!f.on || f.ws) return;
    if (failed) { retry(); return; }        // Silicon Accounts did not answer: asked again in a while
    if (!token) { f.held = ''; return; }    // no Ring for this sign-in (or not any more)
    let ws;
    try {
      ws = new WebSocket(ring.socketUrl(), { headers: { Authorization: `Bearer ${token}`, 'User-Agent': 'beetle-interface/0.1' } });
    } catch { retry(); return; }
    f.ws = ws;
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
      if (f.timers.ping === ping) f.timers.ping = null;
      if (f.ws !== ws) return;              // stopped
      f.ws = null;
      clear('read');
      if (!f.on) return;
      // 4401: signed out of Ring, or the device lapsed. Never opened again with a forced new token
      // (that would undo a sign-out): only with the one Beetle holds, once Ring takes it.
      if (code === 4401 || !opened) { refused(session, token); return; }
      retry();
    };
    const giveUp = setTimeout(() => {
      try { ws.close(); } catch { /* it failed already */ }
      ended();
    }, OPENING);
    ws.addEventListener('open', () => {
      if (done) { try { ws.close(1000); } catch { /* gone */ } return; }
      opened = true;
      clearTimeout(giveUp);
      f.tries = 0;
      last = Date.now();
      ping = setInterval(() => {
        if (Date.now() - last > QUIET) {   // ended now: its 'close' may not come for many minutes
          ended(1006);
          try { ws.close(); } catch { /* closing */ }
          return;
        }
        try { ws.send('{"type":"ping"}'); } catch { /* closing */ }
      }, PING);
      f.timers.ping = ping;
      reread(ws);
    });
    ws.addEventListener('message', (e) => {
      if (done || typeof e.data !== 'string') return;
      last = Date.now();
      onFrame(e.data);
    });
    ws.addEventListener('error', () => { if (!opened) ended(); });
    ws.addEventListener('close', (e) => ended(e.code));
  }
  // The socket closed or would not open: Ring is asked plainly whether it takes this sign-in. If
  // it does not, nothing is opened again until Beetle holds another token or a page opens.
  async function refused(session, token) {
    let answer = null;
    try { await ring.me(session); } catch (e) { answer = e; }
    if (!f.on || f.ws || f.connecting) return;      // a page that opened meanwhile connected again
    if (turnedAway(answer)) { f.held = token; return; }
    retry();
  }
  function retry() {
    if (!f.on) return;
    f.tries += 1;
    const wait = Math.min(30000, 1000 * 2 ** Math.min(f.tries - 1, 5)) * (0.75 + Math.random() * 0.5);
    clear('retry');
    f.timers.retry = setTimeout(() => connect(), wait);
  }
  function poll() {
    if (!f.on || f.timers.poll) return;
    const go = () => catchUp().catch(() => {}).finally(() => { if (f.on && f.timers.poll !== null) f.timers.poll = setTimeout(go, POLL); });
    f.timers.poll = setTimeout(go, 0);
  }

  f.start = () => {
    f.held = null;                        // a page that opens may bring a sign-in Ring takes
    // Waiting to try again (Ring was away): a page that opens tries at once. The wait after that
    // goes on growing if Ring is still away.
    if (f.on) { if (!f.ws && !f.timers.poll && !f.connecting) connect(); return; }
    f.on = true;
    f.tries = 0;
    connect();
    clear('keep');
    f.timers.keep = setInterval(async () => {
      const s = f.session?.();
      if (!s) return;
      try {
        if (f.held === null) {
          const since = f.heard;
          const me = await ring.me(s);
          if (f.on) { learnMe(me, since); settle(); }      // ringing may have been turned on or off unseen
          return;
        }
        const token = await ring.token(s);                    // held: a new token from Accounts may be taken
        if (f.on && token && token !== f.held) { f.held = null; connect(); }
      } catch { /* Ring or Silicon Accounts did not answer: asked again next time */ }
    }, KEEP);
  };
  f.stop = () => {
    f.on = false;
    for (const name of Object.keys(f.timers)) clear(name);
    try { f.ws?.close(1000); } catch { /* gone */ }
    f.ws = null;
    f.shown.clear();
  };
  f.declined = (ringid, invitation) => {
    const inv = invitation || [...f.shown.values()].find((r) => r.ringid === ringid)?.invitation;
    if (!inv || f.stopped.has(inv)) return;
    f.stopped.set(inv, 'declined');
    settle();
  };
  f.rings = () => [...f.shown.values()].map((r) => {
    const call = f.calls.get(r.ringid);
    const inv = call?.invitations?.find((i) => i.invitation_id === r.invitation);
    const ends = Date.parse(inv?.expires_at || '');
    return { ...r, expires_in_ms: Number.isFinite(ends) ? Math.max(0, ends - Date.now()) : r.expires_in_ms };
  });
  return f;
}
