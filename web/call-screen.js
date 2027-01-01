// Your screen in a call, in place of your camera: one of the two goes out, never both. Nothing is drawn here
// (call-video.js does that), so it is tried without a browser (test/call-screen.test.js).
//
// The browser asks which screen, window or tab each time, and shows that it is shared. Stopped there, here or with the
// call, it stops for everyone. A dropped connection keeps it: it goes out again in the next room.

// Small enough to go through, large enough to read: a text stays sharp, and moves at 15 pictures a second at most.
const WHAT = { video: { width: { max: 1920 }, height: { max: 1080 }, frameRate: { max: 15 } }, audio: false, selfBrowserSurface: 'exclude', surfaceSwitching: 'include' };
export const publishing = (lk) => ({ source: lk.Track.Source.ScreenShare, videoCodec: 'vp8', videoEncoding: { maxBitrate: 2500000, maxFramerate: 15, priority: 'low' }, simulcast: false, backupCodec: false });
// A phone's browser can't.
export const canShare = (nav = globalThis.navigator) => typeof nav?.mediaDevices?.getDisplayMedia === 'function';

// `first()`: what must be off before it goes out, once a screen was chosen (the camera). `changed()`: something to draw
// anew. `failed(text)`: it is not shared, and why. Turning the browser's question down says nothing.
export function screenShare({ first = () => {}, changed, failed, media = globalThis.navigator?.mediaDevices }) {
  let lk = null;
  let room = null;
  let track = null;
  let out = null;                                  // { room, track }: as LiveKit has it
  let turn = 0;
  let asking = false;

  function off() {
    turn += 1;
    const was = out;
    if (track) { track.removeEventListener?.('ended', off); track.stop(); }
    const had = !!track;
    track = null;
    out = null;
    if (was && was.room === room) Promise.resolve(was.room.localParticipant.unpublishTrack(was.track, true)).catch(() => {});
    if (had) changed();
  }
  async function send() {
    const [r, t] = [room, track];
    if (!r || !t || out?.room === r) return;
    out = { room: r, track: t };
    try {
      const sent = await r.localParticipant.publishTrack(t, publishing(lk));
      // Stopped, or in another room, while it went out: nobody sees it there.
      if (track !== t || room !== r) { r.localParticipant.unpublishTrack(sent?.track || t, true).catch?.(() => {}); return; }
      out = { room: r, track: sent?.track || t };
      changed();
    } catch {
      if (track !== t || room !== r) return;
      off();
      failed('Your screen could not be shared.');
    }
  }
  return {
    get on() { return !!track; },
    // Only right after a press: the browser asks which one.
    async start() {
      if (track || asking || !room) return;
      asking = true;
      turn += 1;
      const mine = turn;
      let got = null;
      try {
        got = (await media.getDisplayMedia(WHAT)).getVideoTracks()[0];
        if (mine !== turn || !got) { got?.stop(); return; }
        await first();
        if (mine !== turn || got.readyState === 'ended') { got.stop(); return; }
        got.contentHint = 'detail';
        track = got;
        got.addEventListener?.('ended', off);
      } catch (e) {
        got?.stop();
        if (mine !== turn) return;
        if (e?.name === 'NotAllowedError' && /system/i.test(e.message || '')) failed('Your computer doesn’t let this browser show your screen. Allow it in its privacy settings, under Screen Recording.');
        else if (e?.name !== 'NotAllowedError' && e?.name !== 'AbortError') failed('Your screen could not be shared.');
        return;
      } finally { asking = false; }
      changed();
      await send();
    },
    stop: off,
    joined(kit, r) { lk = kit; room = r; return send(); },
    left(r) { if (r && r !== room) return; room = null; out = null; },
    end() { off(); room = null; },
  };
}
