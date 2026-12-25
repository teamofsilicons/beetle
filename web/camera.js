// The camera: take a photo or record a video, look at it, and only then attach it. It runs on
// Beetle's own page (a chat's frame may not ask for a camera). Resolves with a File, or undefined.
import { h, icon, modal } from './ui.js';

const LONGEST = 10 * 60;                    // seconds of video; it then stops by itself
const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const nameFor = (kind, ext) => { const d = new Date(); const two = (n) => String(n).padStart(2, '0'); return `${kind} ${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}.${two(d.getMinutes())}.${two(d.getSeconds())}.${ext}`; };
const VIDEO = ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];

// What stands in the way, in words: refused, not there, or taken are different things.
function problemOf(e) {
  const name = e?.name || '';
  if (name === 'NotAllowedError' || name === 'SecurityError') return { title: 'The camera isn’t allowed', text: 'Allow it for this site in your browser’s settings, then try again.' };
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return { title: 'No camera found', text: 'Connect one and try again.' };
  if (name === 'NotReadableError' || name === 'AbortError') return { title: 'The camera is busy', text: 'Another app is using it. Close that app and try again.' };
  if (name === 'NotSupported') return { title: 'No camera here', text: 'This browser can’t use a camera on this page.' };
  return { title: 'The camera didn’t start', text: 'Try again in a moment.' };
}

export function cameraDialog() {
  let shut = () => {};
  return modal({
    title: 'Camera', top: true,
    body: (close) => {
      let mode = 'photo';
      let stream = null;
      let facing = matchMedia('(pointer: coarse)').matches ? 'environment' : 'user';
      let turn = 0;
      let recorder = null;
      let tick = 0;
      let took = null;                                       // { file, url }
      const view = h('video', { class: 'cam-view', autoplay: true, playsinline: true });
      view.muted = true;
      const shade = h('div', { class: 'cam-shade' });
      const clock = h('span', { class: 'cam-clock', hidden: true, role: 'timer' });
      const stage = h('div', { class: 'cam-stage' }, view, shade, clock);
      const flip = h('button', { class: 'btn ghost icon', type: 'button', title: 'Other camera', 'aria-label': 'Use the other camera', hidden: true, onclick: () => { facing = facing === 'user' ? 'environment' : 'user'; start(); } }, icon('camera-rotate'));
      const shutter = h('button', { class: 'cam-shutter', type: 'button', disabled: true, onclick: () => (mode === 'photo' ? shoot() : recorder ? recorder.stop() : record()) }, h('i', {}));
      const modes = h('div', { class: 'cam-modes', role: 'group', 'aria-label': 'What to take' }, [['photo', 'Photo'], ['video', 'Video']].map(([value, label]) => h('button', { class: 'side-filter-pill', type: 'button', 'data-mode': value, onclick: () => { if (mode === value || recorder) return; mode = value; draw(); if (stream) start(); } }, label)));
      const bar = h('div', { class: 'cam-bar' });
      const area = h('div', { class: 'cam' }, stage, bar);

      const say = (title, text, ...more) => { shade.hidden = false; shade.replaceChildren(h('b', {}, title), text ? h('p', {}, text) : null, ...more); };
      const stopStream = () => { for (const t of stream?.getTracks() || []) t.stop(); stream = null; view.srcObject = null; };
      // A phone's own camera app, or a file: the way that always works.
      const other = () => {
        const pick = h('input', { type: 'file', accept: 'image/*,video/*', capture: 'environment', hidden: true, onchange: () => { if (pick.files[0]) close(pick.files[0]); } });
        return [h('button', { class: 'btn', type: 'button', onclick: () => pick.click() }, 'Choose a file'), pick];
      };
      function draw() {
        for (const b of modes.children) b.setAttribute('aria-pressed', String(b.dataset.mode === mode));
        shutter.classList.toggle('video', mode === 'video');
        shutter.classList.toggle('on', !!recorder);
        shutter.setAttribute('aria-label', mode === 'photo' ? 'Take the photo' : recorder ? 'Stop recording' : 'Record');
        shutter.title = shutter.getAttribute('aria-label');
        for (const b of modes.children) b.disabled = !!recorder;
        flip.disabled = !!recorder;
        clock.hidden = !recorder;
        if (!took) bar.replaceChildren(modes, shutter, h('span', { class: 'cam-end' }, flip));
      }
      async function start() {
        turn += 1;
        const mine = turn;
        stopStream();
        shutter.disabled = true;
        if (!navigator.mediaDevices?.getUserMedia) { fail({ name: 'NotSupported' }); return; }
        // Only a browser that will ask says so; one already allowed starts without a word.
        const state = await navigator.permissions?.query({ name: 'camera' }).then((p) => p.state, () => '') ?? '';
        if (mine !== turn) return;
        if (state === 'prompt') say('Allow the camera', 'Your browser is asking.'); else say('', '');
        const video = { facingMode: facing, width: { ideal: 1920 }, height: { ideal: 1080 } };
        let got = null;
        let silent = false;
        try {
          got = await navigator.mediaDevices.getUserMedia({ video, audio: mode === 'video' });
        } catch (e) {
          // No microphone, or not allowed: the picture may still work, and the video then has no sound.
          if (mode === 'video') got = await navigator.mediaDevices.getUserMedia({ video }).then((s) => { silent = true; return s; }, () => null);
          if (!got) { if (mine === turn) fail(e); return; }
        }
        if (mine !== turn || took) { for (const t of got.getTracks()) t.stop(); return; }
        stream = got;
        view.srcObject = got;
        view.classList.toggle('mirror', (got.getVideoTracks()[0]?.getSettings?.().facingMode || facing) === 'user');
        await view.play().catch(() => {});
        if (mine !== turn) return;
        shade.hidden = true;
        shutter.disabled = false;
        if (silent) { clock.hidden = false; clock.textContent = 'No sound: the microphone isn’t allowed'; }
        shutter.focus({ preventScroll: true });
        got.getVideoTracks()[0]?.addEventListener('ended', () => { if (stream === got) { recorder?.stop(); if (!took) fail({ name: 'NotReadableError' }); } });
        const cams = await navigator.mediaDevices.enumerateDevices().then((all) => all.filter((d) => d.kind === 'videoinput').length, () => 1);
        flip.hidden = cams < 2;
      }
      function fail(e) {
        const p = problemOf(e);
        shutter.disabled = true;
        flip.hidden = true;
        say(p.title, p.text, h('div', { class: 'row' }, e?.name === 'NotSupported' ? null : h('button', { class: 'btn primary', type: 'button', onclick: start }, 'Try again'), other()));
      }
      function shoot() {
        const w = view.videoWidth;
        const hgt = view.videoHeight;
        if (!w || !hgt) return;
        const canvas = h('canvas', { width: w, height: hgt });
        canvas.getContext('2d').drawImage(view, 0, 0, w, hgt);
        view.pause();
        canvas.toBlob((blob) => { if (blob) show(new File([blob], nameFor('Photo', 'jpg'), { type: 'image/jpeg' })); else { view.play().catch(() => {}); } }, 'image/jpeg', 0.92);
      }
      function record() {
        if (!window.MediaRecorder) { say('No video here', 'This browser can’t record video. You can still take a photo.'); return; }
        const type = VIDEO.find((t) => MediaRecorder.isTypeSupported(t));
        const parts = [];
        const rec = new MediaRecorder(stream, { ...(type ? { mimeType: type } : {}), videoBitsPerSecond: 4e6 });
        recorder = rec;
        rec.addEventListener('dataavailable', (e) => { if (e.data?.size) parts.push(e.data); });
        rec.addEventListener('stop', () => {
          clearInterval(tick);
          if (recorder !== rec) return;                      // closed meanwhile
          recorder = null;
          const mime = (rec.mimeType || type || 'video/webm').split(';')[0];
          const blob = new Blob(parts, { type: mime });
          draw();
          if (blob.size) show(new File([blob], nameFor('Video', mime === 'video/mp4' ? 'mp4' : 'webm'), { type: mime }));
        });
        rec.start(1000);
        const began = performance.now();
        const say2 = () => { const s = (performance.now() - began) / 1000; clock.textContent = mmss(s); if (s >= LONGEST && rec.state !== 'inactive') rec.stop(); };
        say2();
        tick = setInterval(say2, 250);
        draw();
      }
      // What was taken, to look at before it goes anywhere.
      function show(file) {
        turn += 1;
        took = { file, url: URL.createObjectURL(file) };
        stopStream();
        shade.hidden = true;
        clock.hidden = true;
        const still = file.type.startsWith('image/');
        const seen = still ? h('img', { class: 'cam-took', src: took.url, alt: 'The photo you took' }) : h('video', { class: 'cam-took', src: took.url, controls: true, playsinline: true });
        stage.append(seen);
        view.hidden = true;
        const again = h('button', { class: 'btn', type: 'button', onclick: () => { URL.revokeObjectURL(took.url); took = null; seen.remove(); view.hidden = false; draw(); start(); } }, 'Retake');
        const use = h('button', { class: 'btn primary', type: 'button', onclick: () => close(file) }, 'Attach');
        bar.replaceChildren(again, use);
        use.focus({ preventScroll: true });
      }
      shut = () => { turn += 1; clearInterval(tick); const rec = recorder; recorder = null; if (rec && rec.state !== 'inactive') rec.stop(); stopStream(); if (took) URL.revokeObjectURL(took.url); };
      draw();
      start();
      return area;
    },
  }).finally(() => shut());
}
