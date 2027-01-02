// Your camera in a call, and whose cameras are on in it. Nothing is drawn here (call-video.js does that) and nothing
// of the page is needed, so all of it is tried without a browser (test/call-camera.test.js).
//
// Beetle opens the camera itself and hands LiveKit the track, rather than letting LiveKit open, mute and reopen it:
// one place then holds it, and every way out (off, hung up, moved away, the page closing, an error halfway) stops it
// there, so its light goes off. Off means taken out of the room, not muted.

// At most 1280×720 at 30 frames a second. A phone held upright sends it upright.
const SIZE = { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30, max: 30 } };
const LONG = 1280;
const SHORT = 720;

// How a room is made for cameras: they arrive no larger than they are drawn, and nobody sends a size nobody watches.
export const ROOM = { adaptiveStream: true, dynacast: true };
// How one goes out: VP8, which every app of Ring's shows, in several sizes. Where there is not enough connection for
// both, the picture gives way before the voice.
export const publishing = (lk) => ({ source: lk.Track.Source.Camera, videoCodec: 'vp8', videoEncoding: { ...lk.VideoPresets.h720.encoding, priority: 'low' }, simulcast: true, backupCodec: false });

// Phones and tablets have a front and a back camera, open one at a time, and stop the camera of a page put away.
// An iPad asks for pages as a Mac does: only its touch points tell.
export const isHandheld = (nav = globalThis.navigator) => /Android|iPhone|iPad|iPod/i.test(nav?.userAgent || '') || (/Macintosh/i.test(nav?.userAgent || '') && nav.maxTouchPoints > 1);
export const canFilm = (nav = globalThis.navigator) => typeof nav?.mediaDevices?.getUserMedia === 'function';

// What stood in the way, in one line. `refused`: there is a way to allow it, which the page offers.
export function wordsOf(e) {
  const name = e?.name || '';
  if (name === 'NotAllowedError' || name === 'SecurityError') return { text: 'Your browser doesn’t let Beetle use the camera.', refused: true, system: /system/i.test(e.message || '') };
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return { text: 'No camera was found.' };
  if (name === 'NotReadableError' || name === 'AbortError') return { text: 'Your camera is in use by another app.' };
  if (name === 'Unplugged') return { text: 'Your camera was unplugged.' };
  if (name === 'Stopped') return { text: 'Your camera stopped.' };
  return { text: 'Your camera could not be started.' };
}
// Where a person allows it again: each browser has its own place for that, and a page can open none of them.
export function wayToAllow(nav = globalThis.navigator, system = false) {
  const ua = nav?.userAgent || '';
  if (system) return `Open ${/Windows/.test(ua) ? 'Settings, then Privacy & security' : 'System Settings, then Privacy & Security'}, then Camera, and allow your browser.`;
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && nav.maxTouchPoints > 1)) return /CriOS|FxiOS|EdgiOS/.test(ua) ? 'Open Settings, choose this browser, and turn on Camera.' : 'Press the page menu in the address bar, choose Website Settings, and allow the camera.';
  if (/Android/.test(ua)) return 'Press the icon before the address, then Permissions, and allow the camera.';
  if (/Firefox\//.test(ua)) return 'Press the camera icon in the address bar and take the block away.';
  if (/Safari\//.test(ua) && !/Chrome\//.test(ua)) return 'In the Safari menu, choose Settings for this website, and allow the camera.';
  return 'Press the icon before the address and turn on Camera.';
}
const named = (name) => Object.assign(new Error(name), { name });

// `changed()`: something to draw anew. `failed({ text, refused })`: the camera is off, or the one chosen could not be
// used, and why.
export function camera({ changed, failed, media = globalThis.navigator?.mediaDevices, permissions = globalThis.navigator?.permissions, doc = globalThis.document, handheld = isHandheld(), first = null }) {
  let lk = null;
  let room = null;                                 // the room it goes out in; none: it waits
  let wanted = false;                              // their choice: only want() turns it on
  let over = false;
  let track = null;                                // the camera, open. let go of only by release()
  let out = null;                                  // { room, track }: as LiveKit has it
  let choice = first;                              // { deviceId } or { facingMode }; `maybe`: any other will do too
  let next = null;                                 // another camera, asked for
  let turn = 0;                                    // each opening is one: given up meanwhile, it stops what it got
  let busy = null;

  const away = () => handheld && doc?.visibilityState === 'hidden';
  const may = () => wanted && !over && !!room && !away();
  const stop = (t) => { if (!t) return; t.removeEventListener?.('ended', ended); t.stop(); };

  // The light goes off here, at once, whatever else is still on its way; the others are told as well.
  function release() {
    turn += 1;
    stop(track);
    track = null;
    Promise.resolve(out?.track?.mute?.()).catch(() => {});
  }

  async function open(how) {
    if (typeof media?.getUserMedia !== 'function') throw named('NotFoundError');
    const which = how?.deviceId ? { deviceId: how.maybe ? { ideal: how.deviceId } : { exact: how.deviceId } } : { facingMode: how?.facingMode || 'user' };
    const got = (await media.getUserMedia({ video: { ...SIZE, ...which } })).getVideoTracks()[0];
    if (!got) throw named('NotFoundError');
    // Some cameras know only larger pictures, which Ring doesn't take.
    const { width = 0, height = 0 } = got.getSettings?.() || {};
    if (Math.max(width, height) > LONG || Math.min(width, height) > SHORT) {
      const wide = width >= height;
      await got.applyConstraints?.({ width: { max: wide ? LONG : SHORT }, height: { max: wide ? SHORT : LONG }, frameRate: { max: 30 } }).catch(() => {});
    }
    return got;
  }

  // Unplugged, taken by the system, or its permission taken back. A stop of Beetle's own says nothing.
  async function ended() {
    const was = track;
    if (!was) return;
    const { deviceId } = was.getSettings?.() || {};
    release();
    wanted = false;
    changed();
    settle();
    const [there, state] = await Promise.all([
      Promise.resolve().then(() => media.enumerateDevices()).then((all) => all.some((d) => d.kind === 'videoinput' && (!deviceId || d.deviceId === deviceId)), () => true),
      Promise.resolve().then(() => permissions.query({ name: 'camera' })).then((p) => p.state, () => ''),
    ]);
    if (!over) failed(wordsOf(named(state === 'denied' ? 'NotAllowedError' : there ? 'Stopped' : 'Unplugged')));
  }

  async function start() {
    turn += 1;
    const mine = turn;
    const r = room;
    const stale = () => mine !== turn || r !== room || !may();
    let got = null;
    try {
      got = await open(choice);
      if (stale()) return;
      track = got;
      got.addEventListener?.('ended', ended);
      changed();                                   // their own picture, before anyone else has it
      const sent = await r.localParticipant.publishTrack(got, publishing(lk));
      out = { room: r, track: sent?.track || got };
      if (!stale()) changed();
    } catch (e) {
      if (stale()) return;                         // off, or gone, while it started: no trouble of theirs
      release();
      wanted = false;
      changed();
      failed(wordsOf(e));
    } finally {
      if (got && got !== track) stop(got);
    }
  }

  // The room has it no more. A room that is gone let go of it by itself.
  async function takeOut() {
    const was = out;
    if (track) release();
    out = null;
    if (was.room === room) { try { await was.room.localParticipant.unpublishTrack(was.track, true); } catch { /* the room is going */ } }
  }

  // Another camera in place of this one, the others seeing no gap. The old one goes first: a phone opens one at a
  // time. One that can't be used gives the old one back.
  async function swap() {
    const how = next;
    next = null;
    turn += 1;
    const mine = turn;
    const r = room;
    const stale = () => mine !== turn || r !== room || !may();
    const before = { deviceId: track.getSettings?.().deviceId, ...(track.getSettings?.().deviceId ? {} : { facingMode: facing() }) };
    let got = null;
    let trouble = null;
    stop(track);
    try {
      try { got = await open(how); } catch (e) {
        if (stale()) return;
        trouble = e;
        got = await open(before);
      }
      if (stale()) return;
      await out.track.replaceTrack(got, true);
      if (stale()) return;
      track = got;
      got.addEventListener?.('ended', ended);
      if (!trouble) choice = how;
    } catch (e) {
      if (stale()) return;
      trouble ||= e;
      release();
      wanted = false;
    } finally {
      if (got && got !== track) stop(got);
    }
    changed();
    if (trouble) failed(wordsOf(trouble));
  }

  // Brings what goes out to what is wanted, one change at a time. What is asked for meanwhile is done next.
  function settle() {
    if (busy) return busy;
    let done = false;                              // it may have nothing to wait for
    const work = (async () => {
      try {
        for (;;) {
          if (may() && track && out) { if (!next) return; await swap(); } else if (out) await takeOut(); else if (may()) await start(); else return;
        }
      } finally { done = true; busy = null; }
    })();
    if (!done) busy = work;
    return work;
  }

  const facing = () => track?.getSettings?.().facingMode || choice?.facingMode || 'user';
  // A phone put away: its camera pauses, and comes back with the page, unless they turned it off.
  const seen = () => { if (away() && track) { release(); changed(); } settle(); };
  if (handheld) doc?.addEventListener?.('visibilitychange', seen);

  return {
    get on() { return wanted && !over; },
    // The camera, open now, to show them their own picture.
    get track() { return track; },
    // It looks away from them: not shown mirrored.
    get back() { return facing() === 'environment'; },
    get deviceId() { return track?.getSettings?.().deviceId || null; },
    want(on) {
      if (over || wanted === !!on) return busy || Promise.resolve();
      wanted = !!on;
      next = null;
      if (!on) release();
      changed();
      return settle();
    },
    // { deviceId } on a computer, { facingMode } on a phone.
    use(how) {
      if (!track || over) return Promise.resolve();
      next = how;
      return settle();
    },
    // The call's sound is on, in this room: only now may the camera start.
    joined(kit, r) {
      lk = kit;
      room = r;
      return settle();
    },
    // That room is gone. The next one starts the camera again.
    left(r) {
      if (r && r !== room) return;
      room = null;
      release();
      out = null;
      changed();
    },
    end() {
      if (over) return;
      over = true;
      wanted = false;
      release();
      room = null;
      out = null;
      doc?.removeEventListener?.('visibilitychange', seen);
    },
  };
}

// ---------- whose cameras are on ----------
// On means published, of the kind `camera`, and not muted. `paused`: the connection is too poor for it now. Somebody
// showing their screen is seen with that (`screen`), whatever their camera does.
export function camerasIn(room) {
  const on = new Map();                            // LiveKit identity -> { track, paused, screen? }
  for (const p of room?.remoteParticipants?.values() || []) {
    for (const source of ['camera', 'screen_share']) {
      const pub = p.getTrackPublication(source);
      if (pub && !pub.isMuted && pub.track) on.set(p.identity, { track: pub.track, paused: pub.track.streamState === 'paused', ...(source === 'camera' ? {} : { screen: true }) });
    }
  }
  return on;
}

// Who else is on a call, as Ring says: { key, identity, account, silicon }. `mine`: this browser's identity in the
// room, "carbon:<uuid>:<device>", which tells their own entry on another device too; `me`: their account.
export function othersOn(call, mine, me = null) {
  const uuid = me?.uuid || String(mine || '').split(':')[1] || '';
  const out = new Map();
  for (const p of call?.participants || []) {
    const a = p.account;
    const key = a?.uuid || a?.id;
    if (p.state !== 'joined' || !key || (uuid && a.uuid === uuid) || (me?.id && a.id === me.id) || (mine && p.media_identity === mine)) continue;
    out.set(key, { key, identity: p.media_identity || '', account: a, silicon: a.kind === 'silicon' || /^si:/.test(a.id || '') });
  }
  return [...out.values()];
}

// The silicons it still rings for, or that picked up and are about to be on it. They see from the moment they join, which
// this page hears a little later: so they are named from the first ring on.
export function awaited(call) {
  const been = new Set((call?.participants || []).map((p) => p.account?.uuid || p.account?.id));
  const silicon = (a) => a?.kind === 'silicon' || /^si:/.test(a?.id || '');
  return (call?.invitations || []).filter((i) => silicon(i.to) && (i.state === 'ringing' || (i.state === 'accepted' && !been.has(i.to.uuid || i.to.id))))
    .map((i) => ({ key: i.to.uuid || i.to.id, name: i.to.display_name || i.to.id, silicon: true }));
}

// Whether there is a camera button: once somebody is on it who can see, a person or, with `sees` (what the newest grant
// says of silicons), a silicon; before that, for a call begun with video. A camera that is on can always be turned off.
export const hasButton = ({ others, sees, on, began }) => on || (others.length ? sees || others.some((o) => !o.silicon) : began);
// What is said of the silicons on it while any camera is on, or while this person shows their screen (`screen`).
// `list(names)`: names, as a sentence has them.
export function seenLine({ others, sees, on, screen = false }, list) {
  const silicons = others.filter((o) => o.silicon).map((o) => o.name);
  if (screen) return `You’re sharing your screen${silicons.length ? `. ${list(silicons)} ${sees ? 'can' : 'can’t'} see it` : ''}`;
  return on && silicons.length ? `${list(silicons)} ${sees ? 'can' : 'can’t'} see your video` : '';
}

// ---------- where they go ----------
// Even tiles for `n` people in `w`×`h`, `gap` apart, with as much room for a face as they can have: the largest square
// in one wins. Below `least` they keep that size and the rest is scrolled to.
export function tiles(n, w, h, { gap = 8, least = 120 } = {}) {
  let best = { cols: 1, rows: Math.max(1, n), w, h };
  let most = -1;
  for (let cols = 1; cols <= Math.max(1, n); cols += 1) {
    const rows = Math.ceil(n / cols);
    const tw = (w - gap * (cols - 1)) / cols;
    const th = (h - gap * (rows - 1)) / rows;
    const size = Math.min(tw, th);
    if (size > most + 0.5) { most = size; best = { cols, rows, w: tw, h: th }; }
  }
  if (best.h >= least) return { ...best, w: Math.floor(best.w), h: Math.floor(best.h), scrolls: false };
  const cols = Math.max(1, Math.min(n, Math.floor((w + gap) / ((least * 4) / 3 + gap))));
  const rows = Math.ceil(n / cols);
  return { cols, rows, w: Math.floor((w - gap * (cols - 1)) / cols), h: least, scrolls: rows * (least + gap) - gap > h };
}

// The corner of `area` that `box` is nearest to: "top right", as its CSS names it.
export const cornerOf = (box, area) => `${box.top + box.height / 2 > area.top + area.height / 2 ? 'bottom' : 'top'} ${box.left + box.width / 2 < area.left + area.width / 2 ? 'left' : 'right'}`;
export const cornerAfter = (corner, key) => {
  const [y, x] = corner.split(' ');
  return `${{ ArrowUp: 'top', ArrowDown: 'bottom' }[key] || y} ${{ ArrowLeft: 'left', ArrowRight: 'right' }[key] || x}`;
};
