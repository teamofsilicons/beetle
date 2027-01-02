// Video in a call (tabhost.js openCall): the camera and screen buttons, the others' pictures, your own in a corner, and
// what goes with them. A call where no camera is on looks as it always did: nothing here shows then but the button.
//
// Three looks, told to call-video.css by the call's own box:
//   nothing          no camera on
//   data-own         yours is on: your picture in a corner of the call as it is
//   data-sharing     your screen is shown to the others (call-screen.js), in place of your camera
//   data-video       somebody else's is on: they fill the screen, several of them as even tiles, and the controls go
//                    away after a while (data-quiet). Made small, or as picture in picture, it shows the other person.
import { h, icon, avatar, menu, modal, toast, tint } from './ui.js';
import { screenShare, canShare } from './call-screen.js';
import { ROOM, camera, camerasIn, othersOn, awaited, hasButton, seenLine, tiles, cornerOf, cornerAfter, isHandheld, canFilm, wayToAllow } from './call-camera.js';

const QUIET = 4000;                                // the controls stay this long after the last move
const CHOICE = 'beetle:camera';                    // the camera chosen on this computer
const still = matchMedia('(prefers-reduced-motion: reduce)');
const remembered = () => { try { const id = localStorage.getItem(CHOICE); return id ? { deviceId: id, maybe: true } : null; } catch { return null; } };
let corner = 'top right';                          // where they like their own picture, until the page is closed

// `refresh()` reads the call again now: somebody's camera came before Ring's word of who they are.
// `small()` makes the call small. `list(names)`: names, as a sentence has them. `press(account, el)`: what can be done
// with somebody on it, shown at their name; null when nothing can.
export function callVideo({ refresh, small, list, press }) {
  const handheld = isHandheld();
  let box = null;
  let call = null;
  let room = null;                                 // joined, sound and all
  let me = '';                                     // this browser, as LiveKit names it
  let mine = null;                                 // and its person, as Ring names them
  let began = false;                               // begun, answered or moved here with their camera on
  let sees = false;                                // silicons on it can see their camera: as the newest grant says
  let lost = false;
  let over = false;
  let used = false;                                // there was a picture on it, theirs or somebody's
  let shared = false;
  let shown = [];                                  // who else is on it: { key, name, silicon, feed }
  let onStage = false;
  let heard = null;                                // who was last heard: the one a small call shows
  let floating = null;                             // whose picture is in picture in picture
  const drawn = new Map();                         // key -> their tile
  const asked = new Set();

  const cam = camera({
    handheld, first: handheld ? null : remembered(),
    changed: () => draw(),
    failed: ({ text, refused, system }) => { if (!over) toast(text, 'bad', refused ? { action: { label: 'How to allow it', run: () => modal({ title: 'Allow the camera', body: h('p', { class: 'lead' }, `${wayToAllow(navigator, system)} Then press Start video.`), actions: [{ label: 'Close' }] }) } } : {}); },
  });

  // One picture goes out: the camera makes way for the screen, and the screen for the camera.
  let maySend = false;                             // Ring takes a screen: as Beetle says
  const screen = screenShare({ first: () => cam.want(false), changed: () => draw(), failed: (text) => { if (!over) toast(text, 'bad'); } });
  const film = (on) => { if (on) screen.stop(); return cam.want(on); };

  // ---------- the buttons ----------
  const share = h('button', { 'data-count': 'call.screen', class: 'btn lg call-share', type: 'button', hidden: true, onclick: () => (screen.on ? screen.stop() : screen.start()) });
  function showShare() {
    const others = room && call?.state === 'active' ? othersOn(call, me, mine) : [];
    share.hidden = over || !(screen.on || (maySend && canShare() && !lost && hasButton({ others, sees, on: false, began: false })));
    const text = screen.on ? 'Stop sharing' : 'Share screen';
    if (share.getAttribute('aria-label') === text) return;
    share.replaceChildren(icon(screen.on ? 'x-square' : 'screencast'), h('span', { class: 'lbl' }, text));
    share.setAttribute('aria-label', text);
    share.title = screen.on ? text : 'Everyone on the call sees what’s on your screen, notifications too.';
  }
  const button = h('button', { 'data-count': 'call.camera', class: 'btn lg call-cam', type: 'button', hidden: true, onclick: () => film(!cam.on) });
  function showButton() {
    const others = room && call?.state === 'active' ? othersOn(call, me, mine) : [];
    // A Ring without video says nothing of it in a call.
    const can = canFilm() && !lost && call?.state !== 'voicemail' && (call ? typeof call.video === 'boolean' : began);
    button.hidden = over || !can || !hasButton({ others, sees, on: cam.on, began });
    const text = cam.on ? 'Stop video' : 'Start video';
    if (button.getAttribute('aria-label') === text) return;
    button.replaceChildren(icon(cam.on ? 'video-camera' : 'video-camera-slash'), h('span', { class: 'lbl' }, text));
    button.setAttribute('aria-label', text);
    button.title = text;
  }

  // ---------- your own picture ----------
  const view = h('video', { class: 'call-own', playsinline: true, autoplay: true, disablepictureinpicture: true, 'aria-hidden': 'true' });
  view.muted = true;
  let cameras = [];
  const other = h('button', { 'data-count': 'call.flip', class: 'btn icon call-other', type: 'button', hidden: true, onclick: () => {
    if (handheld) { cam.use({ facingMode: cam.back ? 'user' : 'environment' }); return; }
    menu(other, cameras.map((d, i) => ({ icon: d.deviceId === cam.deviceId ? 'check' : 'video-camera', label: d.label || `Camera ${i + 1}`, run: () => {
      try { localStorage.setItem(CHOICE, d.deviceId); } catch { /* asked again next time */ }
      cam.use({ deviceId: d.deviceId });
    } })));
  } }, icon('camera-rotate'));
  other.title = handheld ? 'Switch camera' : 'Choose camera';
  other.setAttribute('aria-label', other.title);
  const self = h('div', { class: 'call-self', role: 'group', tabindex: '0', hidden: true, 'aria-label': 'Your camera. Move it with the arrow keys.' }, h('span', { class: 'call-self-wait', 'aria-hidden': 'true' }, icon('video-camera')), view, other);
  self.dataset.corner = corner;
  view.addEventListener('resize', () => { if (view.videoWidth) self.style.setProperty('--shape', String(view.videoWidth / view.videoHeight)); });
  async function findCameras() {
    try { cameras = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput' && d.deviceId); } catch { cameras = []; }
    other.hidden = cameras.length < 2;
  }
  function showSelf() {
    const track = cam.on ? cam.track : null;
    self.hidden = !cam.on;
    if (view.track !== track) {
      view.track = track;
      view.srcObject = track ? new MediaStream([track]) : null;
      if (track) { view.play().catch(() => {}); findCameras(); }
    }
    self.toggleAttribute('data-waiting', !track);
    // As a mirror, but only for them, and never the camera on the back.
    view.toggleAttribute('data-mirrored', !cam.back);
  }
  // It goes to another corner: dragged there, or with the arrow keys.
  function goTo(place) {
    const from = self.getBoundingClientRect();
    corner = place;
    self.style.translate = '';
    self.dataset.corner = place;
    if (still.matches || !self.animate) return;
    const to = self.getBoundingClientRect();
    self.animate([{ transform: `translate(${from.left - to.left}px, ${from.top - to.top}px)` }, { transform: 'none' }], { duration: 240, easing: 'cubic-bezier(.22, 1, .36, 1)' });
  }
  let drag = null;
  self.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || e.target.closest('button')) return;
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false };
    self.setPointerCapture(e.pointerId);
  });
  self.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const [dx, dy] = [e.clientX - drag.x, e.clientY - drag.y];
    if (!drag.moved && Math.hypot(dx, dy) < 5) return;
    drag.moved = true;
    self.toggleAttribute('data-dragging', true);
    self.style.translate = `${dx}px ${dy}px`;
  });
  const letGo = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const { moved } = drag;
    drag = null;
    self.toggleAttribute('data-dragging', false);
    if (moved) goTo(cornerOf(self.getBoundingClientRect(), box.getBoundingClientRect()));
  };
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) self.addEventListener(type, letGo);
  self.addEventListener('keydown', (e) => {
    if (e.target !== self || !/^Arrow/.test(e.key)) return;
    e.preventDefault();
    goTo(cornerAfter(corner, e.key));
  });

  // ---------- the others ----------
  const stage = h('div', { class: 'call-stage', role: 'list', 'aria-label': 'On the call' });
  function tileOf(o) {
    if (drawn.has(o.key)) return drawn.get(o.key);
    const who = { id: o.account.id, uuid: o.account.uuid, displayName: o.name, pfp: o.account.pfp_url || null, seed: o.account.seed };
    const video = h('video', { class: 'call-video', playsinline: true, autoplay: true, 'aria-label': `${o.name}’s camera` });
    video.muted = true;
    const node = tint(h('div', { class: 'call-tile', role: 'listitem', 'aria-label': o.name }, video, h('span', { class: 'call-face' }, h('span', { class: 'call-ring' }, avatar(who, 'xl'))), h('button', { class: 'call-name', type: 'button', onclick: (e) => press(o.account)?.(e.currentTarget) }, o.name)), who);
    const tile = { key: o.key, node, video, track: null, name: node.querySelector('.call-name') };
    // Their picture shows once there is one, and one held upright is shown whole in a wide place.
    for (const type of ['playing', 'loadeddata']) video.addEventListener(type, () => { if (tile.track) node.toggleAttribute('data-playing', true); });
    video.addEventListener('resize', () => node.toggleAttribute('data-upright', video.videoHeight > video.videoWidth));
    video.addEventListener('leavepictureinpicture', () => { if (floating === o.key) { floating = null; draw(); } });
    drawn.set(o.key, tile);
    return tile;
  }
  function plug(tile, feed) {
    const track = feed?.track || null;
    if (tile.track !== track) {
      tile.track?.detach(tile.video);
      tile.track = track;
      tile.node.toggleAttribute('data-playing', false);
      if (track) { track.attach(tile.video); tile.video.play?.().catch(() => {}); }
    }
    // Too poor a connection for the picture: their face, rather than a frozen one. The voice goes on.
    tile.node.toggleAttribute('data-camera', !!track && !feed.paused);
    tile.node.toggleAttribute('data-screen', !!feed?.screen);
  }
  const lead = () => shown.find((o) => o.key === floating) || shown.find((o) => o.feed?.screen) || shown.find((o) => o.key === heard && o.feed) || shown.find((o) => o.feed) || shown[0];
  function showStage() {
    const mini = box.classList.contains('mini');
    const one = lead();
    for (const [key, tile] of drawn) if (!onStage || !shown.some((o) => o.key === key)) { plug(tile, null); tile.node.remove(); drawn.delete(key); }
    if (!onStage) return;
    shown.forEach((o, i) => {
      const tile = tileOf(o);
      tile.node.hidden = mini && o !== one;
      tile.name.disabled = !press(o.account);
      tile.video.setAttribute('aria-label', `${o.name}’s ${o.feed?.screen ? 'screen' : 'camera'}`);
      if (stage.children[i] !== tile.node) stage.insertBefore(tile.node, stage.children[i] || null);
      plug(tile, o.feed);
    });
    stage.dataset.count = String(mini ? 1 : shown.length);
    // A screen has the room; the others are a row under it.
    const screens = mini || shown.length < 2 ? 0 : shown.filter((o) => o.feed?.screen).length;
    stage.toggleAttribute('data-shared', screens > 0);
    stage.style.setProperty('--screens', String(screens));
    layout();
  }
  function layout() {
    if (!onStage || stage.dataset.count === '1' || stage.hasAttribute('data-shared')) { stage.toggleAttribute('data-scrolls', false); return; }
    const css = getComputedStyle(stage);
    const t = tiles(shown.length, stage.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight), stage.clientHeight - parseFloat(css.paddingTop) - parseFloat(css.paddingBottom));
    stage.style.setProperty('--tile-w', `${t.w}px`);
    stage.style.setProperty('--tile-h', `${t.h}px`);
    stage.toggleAttribute('data-scrolls', t.scrolls);
  }
  const sized = new ResizeObserver(layout);

  // ---------- picture in picture, where the browser has it ----------
  const float = h('button', { class: 'btn icon call-pip', type: 'button', title: 'Picture in picture', 'aria-label': 'Picture in picture', hidden: !document.pictureInPictureEnabled || !HTMLVideoElement.prototype.requestPictureInPicture, onclick: async () => {
    const tile = drawn.get(lead()?.key);
    if (!tile?.track) return;
    try { await tile.video.requestPictureInPicture(); } catch { toast('Picture in picture didn’t open.', 'bad'); return; }
    floating = tile.key;
    small();                                       // the picture is over everything now: Beetle can be used under it
    draw();
  } }, icon('picture-in-picture'));

  // ---------- the controls go away, and come back ----------
  let hush = null;
  let byKey = false;                               // the keyboard was used last: the button it is on stays in sight
  let mouse = false;
  let woke = false;                                // this press brought them back
  let wokeAt = -Infinity;
  const isQuiet = () => box.hasAttribute('data-quiet');
  function stir() {
    clearTimeout(hush);
    if (isQuiet()) box.removeAttribute('data-quiet');
    if (onStage && !over && !box.classList.contains('mini')) hush = setTimeout(rest, QUIET);
  }
  function rest() {
    const at = document.activeElement;
    if (document.querySelector('.menu') || (byKey && box.contains(at) && at !== box) || (mouse && box.querySelector('.call-actions:hover, .call-min:hover, .call-pip:hover, .call-self:hover')) || drag) { stir(); return; }
    box.toggleAttribute('data-quiet', true);
  }
  const onMove = (e) => { mouse = e.pointerType === 'mouse'; stir(); };
  const onDown = (e) => {
    byKey = false;
    if (isQuiet()) { woke = true; wokeAt = performance.now(); } else if (performance.now() - wokeAt > 350) woke = false;      // sooner: a double tap
    onMove(e);
  };
  // The press that brings them back presses nothing else: neither what is under a finger now, nor the button the
  // keyboard was left on. A touch on the picture while they show puts them away.
  const onClick = (e) => {
    if (box.classList.contains('mini') || !onStage) return;
    if (woke && e.detail) { if (e.target.closest('button')) { e.preventDefault(); e.stopImmediatePropagation(); } return; }
    if (e.pointerType === 'touch' && stage.contains(e.target)) { clearTimeout(hush); rest(); }
  };
  const onKey = (e) => {
    byKey = true;
    if (isQuiet() && (e.key === 'Enter' || e.key === ' ') && box.contains(e.target)) e.preventDefault();
    stir();
  };

  // ---------- what is said about it ----------
  const line = h('div', { class: 'call-blind', role: 'status' });
  const more = h('span', { class: 'call-unrecorded' }, 'Video is not recorded');
  function showLine() {
    const coming = over ? [] : awaited(call).filter((o) => !shown.some((s) => s.key === o.key));
    const text = seenLine({ others: [...shown, ...coming], sees, on: cam.on || onStage, screen: screen.on }, list);
    if (line.textContent !== text) line.textContent = text;
  }

  // ---------- the screen stays on ----------
  let awake = null;
  let waking = false;
  async function keepAwake() {
    const want = !over && (onStage || cam.on || screen.on) && document.visibilityState === 'visible';
    if (!want) { awake?.release().catch(() => {}); awake = null; return; }
    if (awake || waking || !navigator.wakeLock) return;
    waking = true;
    try {
      const lock = await navigator.wakeLock.request('screen');
      lock.addEventListener('release', () => { if (awake === lock) awake = null; });
      awake = lock;
    } catch { /* low on battery, or not allowed: it darkens as always */ }
    waking = false;
    if (over || !(onStage || cam.on || screen.on)) keepAwake();
  }

  function draw() {
    if (!box || over) return;
    const live = room && call?.state === 'active';
    const on = live ? camerasIn(room) : new Map();
    const others = live ? othersOn(call, me, mine) : [];
    shown = others.map((o) => ({ ...o, name: o.account.display_name || o.account.id, feed: on.get(o.identity) || null })).sort((a, b) => !!b.feed?.screen - !!a.feed?.screen);
    for (const id of on.keys()) if (!others.some((o) => o.identity === id) && !asked.has(id)) { asked.add(id); refresh(); }
    const was = onStage;
    onStage = shown.some((o) => o.feed);
    box.toggleAttribute('data-video', onStage);
    box.toggleAttribute('data-own', cam.on);
    used ||= onStage || cam.on;
    shared ||= screen.on;
    box.toggleAttribute('data-sharing', screen.on);
    box.toggleAttribute('data-pip', onStage && !!floating);
    if (was !== onStage) stir();
    showButton();
    showShare();
    showSelf();
    showStage();
    showLine();
    keepAwake();
  }

  const onLeave = () => { cam.left(); screen.stop(); };      // the page goes: the camera with it, whatever else is still on its way
  return {
    // Into the call's box, once it is made. `button` is put among its other buttons by the call itself.
    button, share, float, line, more,
    used: () => ({ video: used, screen: shared }),
    // Whether Ring takes a screen.
    shares(on) { maySend = on; draw(); },
    mount(el) {
      box = el;
      box.prepend(stage);
      box.append(self);
      sized.observe(stage);
      box.addEventListener('pointermove', onMove);
      box.addEventListener('pointerdown', onDown);
      box.addEventListener('click', onClick, true);
      document.addEventListener('keydown', onKey, true);
      document.addEventListener('visibilitychange', keepAwake);
      window.addEventListener('pagehide', onLeave);
      navigator.mediaDevices?.addEventListener?.('devicechange', findCameras);
      draw();
    },
    room: ROOM,
    // The room, as it is made: what happens to cameras in it.
    watch(lk, r) {
      const again = () => { if (room === r) draw(); };
      const E = lk.RoomEvent;
      for (const type of [E.TrackSubscribed, E.TrackUnsubscribed, E.TrackMuted, E.TrackUnmuted, E.TrackUnpublished, E.TrackStreamStateChanged, E.ParticipantConnected, E.ParticipantDisconnected]) r.on(type, again);
      r.on(E.ActiveSpeakersChanged, (speakers) => {
        if (room !== r) return;
        const talking = new Set(speakers.map((p) => p.identity));
        const by = shown.find((o) => talking.has(o.identity));
        for (const o of shown) drawn.get(o.key)?.node.toggleAttribute('data-speaking', talking.has(o.identity));
        if (by && by.key !== heard) { heard = by.key; if (box.classList.contains('mini')) draw(); }
      });
      r.on(E.Disconnected, () => { if (room === r) room = null; cam.left(r); screen.left(r); draw(); });
    },
    // The voice is out, or can't be: now the camera may start, if they want it.
    joined(lk, r) {
      room = r;
      lost = false;
      me = r.localParticipant.identity || me;
      cam.joined(lk, r);
      screen.joined(lk, r);
      draw();
    },
    // What the call was joined with, each time anew: whether silicons on it can see this person (Ring decides it by
    // what Beetle said when it asked, call-notice.js). One that says nothing of it is a Ring where they can't.
    granted(grant) { sees = grant?.silicon_video === true; draw(); },
    // Their own choice: a video call placed, answered with video, or moved here with the camera on.
    begin() { began = true; film(true); },
    // As Ring says it is now; `account`: this person, as it names them on it.
    show(next, account) {
      call = next;
      mine = account || mine;
      if (call.state === 'voicemail') { cam.want(false); screen.stop(); }      // a message is sound only
      draw();
    },
    // The call's sound was given up.
    gone() { lost = true; cam.want(false); screen.stop(); draw(); },
    // Made small, or whole again.
    sized() { clearTimeout(hush); draw(); stir(); },
    end() {
      if (over) return;
      over = true;
      cam.end();
      screen.end();
      room = null;
      clearTimeout(hush);
      if (floating && document.pictureInPictureElement) document.exitPictureInPicture().catch(() => {});
      for (const tile of drawn.values()) tile.track?.detach(tile.video);
      drawn.clear();
      view.srcObject = null;
      sized.disconnect();
      box?.removeEventListener('pointermove', onMove);
      box?.removeEventListener('pointerdown', onDown);
      box?.removeEventListener('click', onClick, true);
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('visibilitychange', keepAwake);
      window.removeEventListener('pagehide', onLeave);
      navigator.mediaDevices?.removeEventListener?.('devicechange', findCameras);
      keepAwake();
      for (const el of [button, share, float, stage, self, line, more]) el.remove();
      for (const name of ['data-video', 'data-own', 'data-sharing', 'data-pip', 'data-quiet']) box?.removeAttribute(name);
    },
  };
}
