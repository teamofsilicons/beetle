// The frame a chat lives in, and calling a silicon.
// A chat is a sandboxed frame. It can do anything inside itself and reaches Beetle only by
// posting messages, which this file answers on behalf of the carbon looking at it. What the frame
// cannot do from in there is done here for it: files, GIFs, emoji search and the microphone.
// `shell` is what app.js lends: { me, home, events(handle, fn) → off, go(hash), patch(view),
// sent(key, entry), back(), find() }, and, when it has them, share(view) and chatInfo(chat).
import * as measure from './measure.js';
import * as counted from './counted.js';
import { api, apiOfNow, float, h, icon, avatar, groupAvatar, lookOf, tint, menu, oops, toast, modal, confirmBox, syncInert, topLayer, refocus, ApiError } from './ui.js';
import { savePart, readParts, forgetParts, holdParts } from './draft-media.js';
import { cardPreview, cardSave, cardWarm } from './preview.js';
import { cameraDialog } from './camera.js';
import { everyone, namedNow, onPeople } from './people.js';
import * as oncall from './oncall.js';
import { callVideo } from './call-video.js';
import { openPast } from './call-past.js';
import { canFilm } from './call-camera.js';
import { company, withWhom, renamed, ringsOf, whatBecame, mayRemove, wasRemoved } from './call-people.js';
import { addToCallDialog } from './social.js';
import { notice, TEXT, CHANGED } from './call-notice.js';
import { mayRing } from './notify.js';
import { EmojiFinder, nameFor } from './emoji-find.js';
import { packDialog, stickerDialog } from './stickers.js';
import * as prefs from './prefs.js';
import * as blocks from './blocks.js';
import { report } from './report.js';
import { aiMark, needsMark } from './trust-parts.js';
import { account, as, onSwitch } from './whose.js';
import { EMPTY as NO_CUSTOM, documentFor, drawChat, drawnFrom, hasStandard, needs } from './tab/document.js';

// Files of Beetle's own the frame is made of. A fetch that failed is not kept: a deploy answers
// 502 for a moment, and that must not break every chat opened afterwards until a reload.
const assets = {};
const fetched = (path, how, init) => fetch(path, init).then((r) => (r.ok ? r[how]() : Promise.reject(new ApiError(r.status))), () => Promise.reject(new ApiError(0)));
const asset = (path) => (assets[path] ||= fetched(path, 'text', { cache: 'no-cache' }).catch((e) => { delete assets[path]; throw e; }));

// The icons (Phosphor) and the typeface are files of Beetle's own. They are handed to the frame
// rather than loaded by it: a sandboxed frame has no origin, and not every browser lets one load
// files from the page around it.
let lent = null;
const lend = () => (lent ||= Promise.all([
  asset('/vendor/phosphor/regular.css'), asset('/vendor/phosphor/fill.css'),
  ...['/vendor/phosphor/regular-Phosphor.woff2', '/vendor/phosphor/fill-Phosphor-Fill.woff2', '/fonts/allo/AlloVariable.woff2'].map((path) => fetched(path, 'arrayBuffer')),
]).then(([regular, fill, a, b, c]) => ({
  css: [regular, fill].map((css) => css.replace(/@font-face\s*{[^}]*}/g, '')).join('\n'),
  fonts: [['Phosphor', a], ['Phosphor-Fill', b], ['Allo', c, { weight: '100 900' }]],
})).catch((e) => { lent = null; throw e; }));

// Silicon UI's parts, and what draws the standard part of an interface: only for a chat that has some.
async function kitFor(custom) {
  const need = needs(custom);
  const [styles, parts, js, css] = await Promise.all([...(need.parts ? ['/vendor/silicon-ui/styles.js', '/tab/sx.js'] : ['', '']), ...(need.standard ? ['/tab/standard.js', '/tab/standard.css'] : ['', ''])].map((p) => (p ? asset(p) : '')));
  return { parts: [styles, parts], standard: { js, css } };
}

function modelsFor(s, st) {
  const live = st?.state === 'running' && st.models && Object.keys(st.models).length ? st.models : null;
  const map = live ? Object.fromEntries(Object.entries(live).filter(([n]) => n !== 'default')) : Object.fromEntries((s.omni?.models || []).map((m) => [m.name, [m.address]]));
  const names = Object.keys(map);
  const same = (a, b) => JSON.stringify(a || []) === JSON.stringify(b || []);
  const def = (live?.default && names.find((n) => same(map[n], live.default))) || (names.includes(s.omni?.default) ? s.omni.default : names[0] || '');
  return { names, map, usable: live ? st.usable || [] : [], default: def };
}

// A photo kept on this host is handed to the tab as data: the tab is a frame with no origin of its
// own, and not every browser lets such a frame load pictures from the host around it.
const photos = new Map();
function ownPhoto(url) {
  if (!url || /^data:/.test(url)) return url || null;
  const abs = new URL(url, location.href);
  if (abs.origin !== location.origin) return abs.href;
  if (!photos.has(abs.href)) {
    photos.set(abs.href, fetch(abs).then((r) => (r.ok ? r.blob() : Promise.reject(new Error('no photo')))).then((blob) => new Promise((ok, no) => {
      const reader = new FileReader();
      reader.onload = () => ok(reader.result);
      reader.onerror = no;
      reader.readAsDataURL(blob);
    })).catch(() => { photos.delete(abs.href); return null; }));
  }
  return photos.get(abs.href);
}


// ---------- emoji: the list, and search by meaning ----------
// The list is GitHub's (gemoji). What is typed after ":" and in the picker is found by emoji-find.js, on
// this device: names first, then what means nearly the same.
const emoji = { db: null };

// Files that never change are kept by the browser, so they are fetched once. Another name when they do.
async function kept(path) {
  try {
    const cache = await caches.open('beetle-emoji-2');
    const hit = await cache.match(path);
    if (hit) return hit;
    const res = await fetch(path);
    if (res.ok) await cache.put(path, res.clone());
    return res;
  } catch {
    return fetch(path);
  }
}
function emojiDb() {
  emoji.db ||= Promise.all([kept('/vendor/emoji/emoji.json').then((r) => r.json()), kept('/vendor/emoji/emoji.find').then((r) => r.arrayBuffer())])
    .then(([data, buf]) => ({ categories: data.categories, items: data.items, finder: new EmojiFinder(buf) }))
    .catch((e) => { emoji.db = null; throw e; });
  return emoji.db;
}
// It is a megabyte the first time. It is fetched once a chat is open and the page is quiet, so the
// first ":" somebody types is answered at once.
let warmed = false;
function warmEmoji() {
  if (warmed) return;
  warmed = true;
  const go = () => { emojiDb().catch(() => {}); globalThis.caches?.delete('beetle-emoji-1').catch(() => {}); };
  if (window.requestIdleCallback) window.requestIdleCallback(go, { timeout: 4000 }); else setTimeout(go, 1500);
}
// `typing`: it is being typed in a message. Words after a space then belong to it only while they
// may be a name or a phrase (":ship it"); past that it is a sentence, and nothing is offered.
async function emojiSearch(query, count = 8, typing = false) {
  const q = String(query || '').slice(0, 60);
  const { items, finder } = await emojiDb();
  if (typing && q.includes(' ') && !finder.begins(q)) return [];
  return finder.find(q, Math.max(1, Math.min(80, Number(count) || 8))).map((i) => ({ emoji: items[i][0], name: nameFor(items[i], q) }));
}

// ---------- a voice note being recorded ----------
// The microphone is used here, in Beetle's own page: the frame is sandboxed and can't ask for it.
// Only the chat on screen can start one, and only right after the carbon pressed something in it
// (a press in the frame counts for this page too), so a silicon's own code can't record by itself.
let recording = null;                     // { finish, cancel, tell }: `tell` reaches the chat recording
let voiceTurn = 0;                        // a start still waiting for the microphone is void once this moves on
const STOPPED = 'The recording stopped when you left this chat.';
const ON_CALL = 'Hang up to record a voice note.';
const voiceProblem = (e) => {
  const name = e?.name || '';
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'Beetle can’t use your microphone. Allow it for this site, then try again.';
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'No microphone was found.';
  if (name === 'NotReadableError') return 'Your microphone is in use by another app.';
  return 'Your microphone could not be started.';
};
// A lifecycle interruption parks the note in the composer. Only the trash button discards it.
function cancelVoice(quiet = false) {
  const rec = recording;
  recording = null;
  if (!rec) return;
  rec.park();
  if (!quiet) rec.tell({ type: 'voice.cancelled' });
}

function voiceTone(ctx, on) {
  try { navigator.vibrate?.(on ? 55 : [45, 70, 45]); } catch { /* unsupported in some frames */ }
  if (!ctx) return;
  try {
    const tone = ctx.createOscillator();
    const volume = ctx.createGain();
    const t = ctx.currentTime;
    tone.frequency.setValueAtTime(on ? 440 : 740, t);
    tone.frequency.exponentialRampToValueAtTime(on ? 740 : 440, t + 0.1);
    volume.gain.setValueAtTime(0, t);
    volume.gain.linearRampToValueAtTime(0.075, t + 0.012);
    volume.gain.linearRampToValueAtTime(0, t + 0.12);
    tone.connect(volume).connect(ctx.destination);
    tone.start(t);
    tone.stop(t + 0.13);
  } catch { /* audio feedback is optional */ }
}

const recordingPrefix = (owner, k) => `beetle:record:${owner}:${encodeURIComponent(k)}:`;
const activeNotes = new Map();
function releaseNote(marker) {
  activeNotes.get(marker)?.();
  activeNotes.delete(marker);
}
function parkNote(owner, k, marker, file = parsed(read(marker))) {
  if (stopped || owner !== keptFor || !file?.local) return;
  const d = draftShown(read(k)) || {};
  const files = d.files || [];
  if (!files.some((a) => a.local === file.local)) {
    if (files.length >= 100) return;
    keepDraft(k, { ...d, files: [...files, file] }, false);
  }
  if (!owed.has(k) && parsed(read(k))?.files?.some((a) => a.local === file.local)) store(marker, null);
  showDraft(k);
}
function recoverNotes(owner, k) {
  return Promise.all(keysFrom(recordingPrefix(owner, k)).map((marker) => {
    if (activeNotes.has(marker)) return;
    // A second window must leave an active microphone alone. The browser releases locks on crash.
    if (navigator.locks) return navigator.locks.request(marker, { ifAvailable: true }, (lock) => {
      if (lock) parkNote(owner, k, marker);
    }).catch(storageWarning);
    parkNote(owner, k, marker);
  }));
}

async function startVoice(tell, still, owner, k) {
  cancelVoice(recording?.tell === tell);
  const turn = ++voiceTurn;
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) throw new Error('This browser can’t record voice notes.');
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); } catch (e) { throw new Error(voiceProblem(e)); }
  const release = () => { for (const t of stream.getTracks()) t.stop(); };
  if (turn !== voiceTurn || !still() || document.hidden) { release(); throw new Error(STOPPED); }
  const type = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'].find((t) => MediaRecorder.isTypeSupported(t)) || '';
  let rec;
  try { rec = new MediaRecorder(stream, type ? { mimeType: type, audioBitsPerSecond: 32000 } : {}); rec.start(250); }
  catch (e) { release(); throw new Error(voiceProblem(e)); }
  const chunks = [];
  const began = performance.now();
  const elapsed = () => Math.round(performance.now() - began);
  const local = newId();
  const marker = recordingPrefix(owner, k) + local;
  const held = new Promise((resolve) => activeNotes.set(marker, resolve));
  navigator.locks?.request(marker, () => held).catch(storageWarning);
  let discarded = false;
  let failed = false;
  let file;
  let last;
  const mime = () => (rec.mimeType || type || 'audio/webm').split(';')[0];
  const ext = () => /mp4/.test(mime()) ? 'm4a' : /ogg/.test(mime()) ? 'ogg' : 'webm';
  rec.ondataavailable = (e) => {
    if (discarded || stopped || !e.data.size) return;
    const index = chunks.push(e.data) - 1;
    file = { local, name: `voice-note.${ext()}`, kind: 'audio', mime: mime(), voice: true, duration: elapsed() };
    store(marker, JSON.stringify(file));
    last = savePart(owner, k, local, index, e.data).catch(() => { failed = true; storageWarning(); });
  };
  let ctx;
  let meter;
  try {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    ctx.resume().catch(() => {});
    voiceTone(ctx, true);
    const hear = ctx.createAnalyser();
    hear.fftSize = 256;
    ctx.createMediaStreamSource(stream).connect(hear);
    const buf = new Uint8Array(hear.fftSize);
    meter = setInterval(() => {
      hear.getByteTimeDomainData(buf);
      let peak = 0;
      for (const b of buf) peak = Math.max(peak, Math.abs(b - 128));
      tell({ type: 'voice.level', level: Math.min(1, peak / 80), ms: elapsed() });
    }, 100);
  } catch { /* recording also works without a meter */ }
  const limit = setTimeout(() => { if (recording?.marker === marker) cancelVoice(); }, 48 * 60 * 60 * 1000);
  const drop = () => {
    releaseNote(marker);
    store(marker, null);
    forgetParts(owner, k, local).catch(storageWarning);
  };
  const done = new Promise((resolve) => {
    rec.onstop = () => {
      if (recording?.marker === marker) cancelVoice();
      resolve();
    };
  });
  async function finish() {
    const ms = elapsed();
    clearInterval(meter);
    clearTimeout(limit);
    if (rec.state !== 'inactive') rec.stop();
    release();
    voiceTone(ctx, false);
    setTimeout(() => ctx?.close().catch(() => {}), 180);
    await done;
    await last;
    if (discarded || !chunks.length) drop();
    const blob = new Blob(chunks, { type: mime() });
    if (failed && !discarded && !stopped) holdParts(owner, k, local, blob);
    return { blob, ms, ext: ext(), local, marker, drop };
  }
  recording = {
    marker, tell, finish,
    cancel() { discarded = true; finish(); },
    async park() {
      await finish();
      if (!discarded) parkNote(owner, k, marker, file);
      releaseNote(marker);
    },
  };
  return true;
}

// ---------- files ----------
// How big a video is and how long it lasts, read from the file before it is sent: the chat that
// gets it keeps its room before any of it has loaded. null when this browser can't read it.
function videoShape(blob) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(blob);
    const v = document.createElement('video');
    const done = (got) => { clearTimeout(t); v.removeAttribute('src'); v.load(); URL.revokeObjectURL(url); resolve(got); };
    const t = setTimeout(() => done(null), 4000);
    v.preload = 'metadata';
    v.muted = true;
    v.onloadedmetadata = () => done(v.videoWidth && v.videoHeight ? { w: v.videoWidth, h: v.videoHeight, duration: Number.isFinite(v.duration) ? Math.round(v.duration * 1000) : 0 } : null);
    v.onerror = () => done(null);
    v.src = url;
  });
}
// `onProgress(sent, total)` hears how much has gone, as it goes; `onStart(stop)` is handed the
// function that stops it (the upload then fails quietly).
async function uploadTo(base, blob, { name = '', account = keptFor, voice = false, duration = 0, onProgress = null, onStart = null } = {}) {
  if (!(blob instanceof Blob)) throw new Error('That is not a file.');
  const q = new URLSearchParams({ account });
  if (voice) { q.set('voice', '1'); q.set('duration', String(Math.round(duration) || 0)); } else if ((blob.type || '').startsWith('video/')) {
    const shape = await videoShape(blob).catch(() => null);
    if (shape) { q.set('w', String(shape.w)); q.set('h', String(shape.h)); if (shape.duration > 0) q.set('duration', String(shape.duration)); }
  }
  const url = `${base}/chat/upload${q.size ? `?${q}` : ''}`;
  const headers = { 'Content-Type': (blob.type || 'application/octet-stream').split(';')[0], 'X-Name': encodeURIComponent(String(name || blob.name || 'file').slice(0, 200)) };
  // A file picked inside the chat's frame is the frame's to read from the disk, not this page's:
  // XMLHttpRequest sends a File by its path, and the browser refuses that from here (the upload
  // fails as if there were no network). A slice of it is plain bytes, which this page may send.
  const body = blob.slice(0, blob.size, blob.type);
  // Plain fetch, as uploads went before they showed their progress: for a browser where the other way fails.
  const plain = async (signal) => {
    let res;
    try { res = await fetch(url, { method: 'POST', credentials: 'same-origin', body, headers, signal }); } catch (e) {
      if (e?.name === 'AbortError') throw Object.assign(new Error('The upload was stopped.'), { quiet: true });
      throw new ApiError(0);
    }
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.attachment) throw new ApiError(res.status, data);
    return data.attachment;
  };
  // XMLHttpRequest, not fetch: it is the one that says how much of the body has gone.
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    const stop = new AbortController();
    x.open('POST', url);
    x.responseType = 'json';
    for (const [k, v] of Object.entries(headers)) x.setRequestHeader(k, v);
    if (onProgress) {
      x.upload.onprogress = (e) => onProgress(e.loaded, e.lengthComputable ? e.total : blob.size);
      x.upload.onload = () => onProgress(blob.size, blob.size);
    }
    x.onload = () => (x.status >= 200 && x.status < 300 && x.response?.attachment ? resolve(x.response.attachment) : reject(new ApiError(x.status, x.response)));
    // Failed without an answer: once more the plain way, when this device is online at all.
    x.onerror = () => { if (navigator.onLine === false || stop.signal.aborted) reject(new ApiError(0)); else plain(stop.signal).then(resolve, reject); };
    x.onabort = () => reject(Object.assign(new Error('The upload was stopped.'), { quiet: true }));
    onStart?.(() => { stop.abort(); x.abort(); });
    x.send(body);
  });
}
// Only files this host handed out, by the reference their attachment carries.
const ownMedia = (url) => /^\/api\/media\?u=[\w.%~-]+$/.test(String(url || ''));
const MAX_INLINE = 100e6;                       // larger recordings stream in the viewer
async function mediaBlob(url) {
  if (!ownMedia(url)) throw new Error('Beetle can’t open that.');
  const res = await fetch(url, { credentials: 'same-origin' });
  if (!res.ok) throw new ApiError(res.status, (await res.json().catch(() => null)) || { error: { message: 'That file could not be loaded.' } });
  if (Number(res.headers.get('content-length')) > MAX_INLINE) {
    res.body?.cancel();
    throw new Error('That file is too big to show here. Download it instead.');
  }
  return res.blob();
}
function download(url, name) {
  measure.feature('download');
  if (!ownMedia(url)) throw new Error('Beetle can’t open that.');
  const a = h('a', { href: `${url}&download=1`, download: String(name || '') });
  document.body.append(a);
  a.click();
  a.remove();
  return true;
}

// ---------- what is typed and not sent yet ----------
// The parent owns the durable composer. Commit each edit immediately. Only network writes
// are coalesced. A null draft with a change id is a pending clear, including while offline.
const NONCE = /^[\w-]{8,64}$/;
const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
const memo = new Map();
const seen = new Map();
const owed = new Set();
const running = new Map();
const again = new Set();
const unasked = new Set();                                // drafts whose newest version could not be read
const scheduled = new Map();
const previews = new Map();
let previewChanged;
let keptFor = '';
let stopped = false;
let warned = false;
let requestedPersistence = false;
function storageWarning() {
  if (!warned) toast('We can’t save on this device right now. Before you close this page, please copy what you wrote, or make some room.');
  warned = true;
}
const parsed = (raw) => { try { const v = JSON.parse(raw); return v && typeof v === 'object' && !Array.isArray(v) ? v : null; } catch { return null; } };
function keysFrom(prefix) {
  const out = [];
  try { for (let i = 0; i < localStorage.length; i += 1) { const k = localStorage.key(i); if (k?.startsWith(prefix)) out.push(k); } } catch { storageWarning(); }
  return out;
}
function store(k, raw) {
  if (stopped) return false;
  try {
    if (raw == null) localStorage.removeItem(k); else localStorage.setItem(k, raw);
    return true;
  } catch { storageWarning(); return false; }
}
function read(k) {
  if (!owed.has(k)) {
    try { return localStorage.getItem(k); } catch { storageWarning(); }
  }
  return memo.get(k) ?? null;
}
function preview(k, d, saved = false) {
  const custom = k.startsWith('beetle:custom-draft:');
  const prefix = `beetle:${custom ? 'custom-' : ''}draft:${keptFor}:`;
  if (!k.startsWith(prefix)) return;
  const key = k.slice(prefix.length);
  const file = d?.files?.[0];
  const text = d?.text?.slice(0, 160).trim() || (file?.voice ? 'Voice note' : file?.name || (file ? 'Attachment' : d?.reply ? 'Reply' : ''));
  const was = previews.get(key);
  if (custom ? text : d?.change || d?.v === 1 || d?.other) previews.set(key, text);
  else previews.delete(key);
  if (saved && !custom && typeof d?.version === 'string' && !d.change) previewChanged?.(key, { draftVersion: d.version, draftPreview: text || null });
  else if (was !== previews.get(key)) previewChanged?.(key);
}
export const draftPreview = (it) => previews.get(it.key) ?? it.draftPreview;

// Rail changes are private to this account. Only an open trusted composer needs the full draft.
export function draftChanged(item) {
  const tab = tabs.get(item.key);
  if (!tab || typeof item.draftVersion !== 'string') return;
  const d = parsed(read(`beetle:draft:${keptFor}:${item.key}`));
  if ((d?.version || '') !== item.draftVersion) tab.syncDraft();
}
// Being typed: kept on this device at every key, and a draft to the list and to Beetle once they stop for a moment.
const PAUSE = 1000;
const typed = new Set();
function writeDraft(k, rec, typing = false) {
  const raw = JSON.stringify(rec);
  memo.set(k, raw);
  seen.set(k, raw);
  if (store(k, raw)) owed.delete(k); else owed.add(k);
  if (typing) { typed.add(k); return; }
  typed.delete(k);
  preview(k, rec, true);
}
function readDraft(k) {
  const raw = read(k);
  memo.set(k, raw);
  seen.set(k, raw);
  return raw;
}
function draftShown(raw) {
  const d = parsed(raw);
  if (!d) return null;
  return { text: d.text || '', reply: d.reply || null, files: d.files || [], other: d.other };
}
const sameDraft = (left, right) => left === right || JSON.stringify(draftShown(left)) === JSON.stringify(draftShown(right));
function keepDraft(k, d, fromFrame = true) {
  if (typeof d === 'string') d = { text: d };
  const text = String(d?.text ?? '');
  const reply = d?.reply ? String(d.reply).slice(0, 200) : null;
  const files = Array.isArray(d?.files) ? d.files : [];
  if (!requestedPersistence && fromFrame && k.startsWith('beetle:draft:') && (text || reply || files.length)) {
    requestedPersistence = true;
    navigator.storage?.persist?.().catch(() => {}); // Best effort against automatic browser eviction.
  }
  if (text.length > 500000 || files.length > 100 || JSON.stringify(files).length > 1200000) { storageWarning(); return; }
  const raw = read(k);
  const previous = parsed(raw);
  const changedElsewhere = fromFrame && previous && wireDraft(previous) && seen.has(k) && !sameDraft(seen.get(k), raw);
  const other = changedElsewhere ? previous : previous?.other;
  if (!text && !reply && !files.length && other) {
    writeDraft(k, other);
    showDraft(k);
    scheduleDraft(k);
    return;
  }
  const previousChange = previous?.attempted ? previous.change : previous?.previousChange;
  writeDraft(k, { text, reply, files, version: previous?.version || '', change: newId(), previousChange, other }, fromFrame && !changedElsewhere && !!(text || reply || files.length));
  if (changedElsewhere) showDraft(k);
  if (text || reply || files.length) scheduleDraft(k);
  else syncDraft(k);
}
function sentDraft(k, outAt, sent) {
  // The outbox must be durable before replacing the draft. A different tab's edits stay put.
  if (!NONCE.test(sent?.nonce || '') || !read(outAt + sent.nonce)) return;
  const raw = read(k);
  if (raw && sameDraft(raw, seen.get(k))) keepDraft(k, {});
  else if (raw) showDraft(k);
}
const wireDraft = (d) => d.text || d.reply || d.files?.length ? {
  text: d.text || '', replyTo: d.reply || null, attachments: (d.files || []).map((a) => a.gif ? { gif: a.gif } : { ref: a.ref }),
} : null;
const fromWire = (r) => ({ version: r.version, text: r.draft?.text || '', reply: r.draft?.replyTo || null, files: r.draft?.attachments || [] });
function scheduleDraft(k) {
  if (!k.startsWith('beetle:draft:')) return;
  clearTimeout(scheduled.get(k)); // Each key starts the wait again.
  scheduled.set(k, setTimeout(() => syncDraft(k), PAUSE));
}
function showDraft(k) {
  for (const t of tabs.values()) t.stored(k, read(k), true);
}
function syncDraft(k) {
  clearTimeout(scheduled.get(k));
  scheduled.delete(k);
  if (typed.delete(k)) preview(k, parsed(read(k)), true);
  if (running.has(k)) { again.add(k); return; }
  running.set(k, exchangeDraft(k).finally(() => {
    running.delete(k);
    if (again.delete(k)) syncDraft(k);
  }));
}
// Without Silicon DM a draft is kept on this device only: nothing went wrong, and it is asked about again in a minute.
let noDraftsUntil = 0;
async function exchangeDraft(k) {
  const owner = keptFor;
  const prefix = `beetle:draft:${owner}:`;
  if (stopped || !owner || !k.startsWith(prefix) || Date.now() < noDraftsUntil) return;
  const key = k.slice(prefix.length);
  const base = (key.startsWith('c:') ? '/api/chats/' : '/api/silicons/') + encodeURIComponent(key.slice(2));
  const path = `${base}/chat/draft?account=${encodeURIComponent(owner)}`;
  let raw = read(k);
  const sent = parsed(raw);
  if (sent?.other) return;
  const dirty = !!sent && (!!sent.change || sent.v === 1);
  const status = (failed) => tabs.get(key)?.tell({ type: 'draft.status', failed });
  if (!navigator.onLine) { if (dirty) status(true); return; }
  try {
    const file = sent?.files?.find((a) => a.local);
    if (file) {
      if (tabs.has(key)) return; // An open frame owns its upload and progress indicator.
      const blob = await readParts(owner, k, file.local, file.mime);
      if (stopped || owner !== keptFor || raw !== read(k) || tabs.has(key)) return;
      const got = await uploadTo(base, blob, { ...file, account: owner });
      if (stopped || owner !== keptFor || raw !== read(k)) return;
      keepDraft(k, { ...sent, files: sent.files.map((a) => a === file ? got : a) }, false);
      if (!owed.has(k)) forgetParts(owner, k, file.local).catch(storageWarning);
      showDraft(k);
      return;
    }
    if (dirty && !sent.attempted) {
      sent.change ||= newId();
      sent.attempted = true;
      writeDraft(k, sent);
      raw = read(k);
    }
    const body = dirty && { version: sent.version || '', change: sent.change, previousChange: sent.previousChange, draft: wireDraft(sent) };
    // A short save can finish even if this tab closes. Larger drafts stay in the durable retry queue.
    const result = await api(path, dirty ? { method: 'PUT', body, keepalive: raw.length < 15000 } : {});
    unasked.delete(k);
    if (stopped || owner !== keptFor || typeof result?.version !== 'string' || !('draft' in result)) return;
    if (result.draft !== null && (typeof result.draft?.text !== 'string' || !Array.isArray(result.draft.attachments) ||
        result.draft.attachments.some((a) => a?.local || (!a?.ref && !a?.gif)))) return;
    status(false);
    const current = read(k);
    const now = parsed(current);
    if (current !== raw) {
      if (dirty && !result.conflict && now?.change && now.version === sent.version && now.previousChange === sent.change) {
        writeDraft(k, { ...now, version: result.version, previousChange: undefined });
      }
      if (now?.change) scheduleDraft(k);
      return;
    }
    if (result.conflict && wireDraft(sent)) {
      if (!result.draft) { scheduleDraft(k); return; }
      writeDraft(k, { ...sent, other: fromWire(result) });
    } else if (dirty && !result.conflict) {
      writeDraft(k, { ...sent, version: result.version, change: null, attempted: false, previousChange: undefined, v: 2 });
      return;
    } else {
      if (!dirty && (sent?.version || '') === result.version) return;
      writeDraft(k, fromWire(result));
    }
    showDraft(k);
  } catch (e) {
    if (!dirty) unasked.add(k);
    if (e?.code === 'dm_unavailable') { noDraftsUntil = Date.now() + 60000; status(false); return; }
    if (dirty && !stopped && owner === keptFor) status(true);
  }
}
function resolveDraft(k, useOther) {
  const d = parsed(read(k));
  if (!d?.other) return;
  writeDraft(k, useOther ? d.other : { ...d, other: null, version: d.other.version, change: newId(), attempted: false, previousChange: undefined });
  showDraft(k);
  scheduleDraft(k);
}

// Older customized tabs kept the user's draft and failed sends alongside the silicon's UI.
// Copy the media first. Keep the original until its replacement is durable in this account.
async function importLocalComposer(owner, old, k, oldOut, out) {
  await recoverNotes(owner, old);
  const prior = parsed(read(old));
  if (prior && (prior.text || prior.files?.length || prior.reply) && !parsed(read(k))?.change) {
    // Keep the current DM draft in the field and offer any older browser text as an alternative.
    if (!running.has(k)) syncDraft(k);
    await running.get(k);
  }
  for (const source of [old, ...keysFrom(oldOut)]) {
    const raw = read(source);
    if (!raw) continue;
    const draft = source === old;
    const item = draft ? draftShown(raw) : parsed(raw);
    const files = draft ? item?.files : item?.attachments;
    const target = draft ? k : out + item?.nonce;
    const before = read(target);
    const current = parsed(before);
    if (!Array.isArray(files) || files.length > 100 || typeof item.text !== 'string') continue;
    if (draft && (item.other || current?.other)) continue;
    if (!draft && (before || !NONCE.test(item.nonce) || source !== oldOut + item.nonce)) continue;
    const moved = [];
    try {
      for (const a of files) {
        if (!a.local) continue;
        const ref = newId();
        const blob = await readParts(owner, old, a.local, a.mime);
        await savePart(owner, k, ref, 0, blob);
        moved.push([a.local, ref]);
        a.local = ref;
      }
      if (stopped || owner !== keptFor || read(source) !== raw || read(target) !== before) {
        for (const [, ref] of moved) forgetParts(owner, k, ref).catch(storageWarning);
        continue;
      }
      if (!draft) {
        if (!store(target, JSON.stringify(item))) { storageWarning(); continue; }
      } else if (wireDraft(item) && (!sameDraft(raw, before) || moved.length)) {
        const conflict = current && wireDraft(current);
        if (conflict) {
          writeDraft(k, { ...current, other: { ...item, change: newId(), version: current.version || '' } });
        } else {
          keepDraft(k, item, false);
        }
        const saved = parsed(read(k));
        if (owed.has(k) || !sameDraft(JSON.stringify(item), JSON.stringify(conflict ? saved?.other : saved))) continue;
      }
      if (!store(source, null)) continue;
      memo.delete(source);
      if (draft) preview(k, parsed(read(k)));
      for (const [ref] of moved) forgetParts(owner, old, ref).catch(storageWarning);
    } catch { storageWarning(); }
  }
}
// `all`: also asks for the open chats' newest drafts. Between times the list says when one changed (draftChanged).
function retryDrafts(all = true) {
  if (!keptFor || stopped) return;
  for (const k of owed) if (store(k, memo.get(k))) owed.delete(k);
  const prefix = `beetle:record:${keptFor}:`;
  for (const marker of keysFrom(prefix)) {
    if (activeNotes.has(marker)) continue;
    try {
      const k = decodeURIComponent(marker.slice(prefix.length).split(':')[0]);
      if (k.startsWith(`beetle:draft:${keptFor}:`)) recoverNotes(keptFor, k);
    } catch { /* malformed marker */ }
  }
  for (const k of keysFrom(`beetle:draft:${keptFor}:`)) {
    const d = parsed(read(k));
    if (d?.change || d?.v === 1) syncDraft(k);
  }
  for (const k of unasked) if (tabs.has(k.slice(`beetle:draft:${keptFor}:`.length))) syncDraft(k); else unasked.delete(k);
  for (const t of tabs.values()) t.syncDraft(!all || t !== onScreen);
}
export function resumeDrafts(account, onChange) {
  keptFor = account;
  previewChanged = onChange;
  previews.clear();
  for (const kind of ['draft', 'custom-draft']) {
    for (const k of keysFrom(`beetle:${kind}:${account}:`)) preview(k, parsed(read(k)));
  }
  retryDrafts();
}
addEventListener('online', () => retryDrafts());
addEventListener('pageshow', () => retryDrafts());
setInterval(() => { if (!document.hidden) retryDrafts(false); }, 12000);
document.addEventListener('visibilitychange', () => { if (document.hidden) leaving(); else retryDrafts(); });
addEventListener('pagehide', leaving);

// Unconfirmed messages never expire. A storage limit must not evict an older unsent message.
function keepOut(prefix, item) {
  const nonce = String(item?.nonce || '');
  if (!NONCE.test(nonce)) return false;
  const rec = {
    v: 1, nonce, text: String(item.text ?? ''), model: String(item.model || '').slice(0, 200),
    attachments: Array.isArray(item.attachments) ? item.attachments : [],
    replyTo: item.replyTo ? String(item.replyTo).slice(0, 200) : null, at: new Date().toISOString(), after: item.after ? String(item.after).slice(0, 200) : null,
  };
  const raw = JSON.stringify(rec);
  if (raw.length > 1800000 || rec.attachments.length > 100) { storageWarning(); return false; }
  if (!prefix.startsWith('beetle:out:') && !read(prefix + nonce) && keysFrom(prefix).length >= 50) { storageWarning(); return false; }
  return store(prefix + nonce, raw);
}
const dropOut = (prefix, nonce) => { if (NONCE.test(String(nonce || ''))) store(prefix + nonce, null); };
function outboxOf(prefix) {
  const out = [];
  for (const k of keysFrom(prefix)) {
    const nonce = k.slice(prefix.length);
    if (!NONCE.test(nonce)) continue;
    const rec = parsed(read(k));
    if (rec?.nonce === nonce) out.push(rec);
  }
  return out.sort((a, b) => (Date.parse(a.at) || 0) - (Date.parse(b.at) || 0));
}
addEventListener('storage', (e) => {
  if (!e.key || owed.has(e.key) || !e.key.startsWith('beetle:') || read(e.key) !== e.newValue) return;
  if (memo.has(e.key)) memo.set(e.key, e.newValue);
  if (e.key.startsWith('beetle:draft:') || e.key.startsWith('beetle:custom-draft:')) preview(e.key, parsed(e.newValue), true);
  for (const t of tabs.values()) t.stored(e.key, e.newValue);
});
// What signing out of these accounts would lose: messages that haven't gone out, and drafts their account doesn't have yet.
// A draft typed a moment ago is given a moment to get there.
export async function wouldLose(ids) {
  const mine = ids.includes(keptFor);
  if (mine) {
    retryDrafts(false);
    await Promise.race([Promise.allSettled([...running.values()]), new Promise((r) => { setTimeout(r, 1500); })]);
  }
  const holds = (d) => !!d && !!(d.text || d.reply || d.files?.length || d.other);
  let messages = 0;
  let drafts = 0;
  for (const id of ids) {
    for (const kind of ['out', 'custom-out', 'thread-out']) messages += keysFrom(`beetle:${kind}:${id}:`).length;
    const left = new Set();
    for (const k of keysFrom(`beetle:draft:${id}:`)) { const d = parsed(read(k)); if (holds(d) && (d.change || d.v === 1 || d.other)) left.add(k); }
    for (const k of keysFrom(`beetle:custom-draft:${id}:`)) if (holds(parsed(read(k)))) left.add(k);
    // A voice note that was recorded and never sent.
    for (const k of keysFrom(`beetle:record:${id}:`)) left.add(k);
    drafts += left.size;
  }
  return { messages, drafts };
}
export function forgetKept(id) {
  stopped = true;
  owed.clear();
  memo.clear();
  seen.clear();
  for (const kind of ['draft', 'out', 'record', 'custom-draft', 'custom-out', 'thread-out']) {
    for (const k of keysFrom(`beetle:${kind}:${id}:`)) { try { localStorage.removeItem(k); } catch { storageWarning(); } }
  }
  return forgetParts(id).catch(storageWarning);
}

const PAGE = Math.random().toString(36).slice(2, 12);      // this page's own writes don't come back to it as someone else's
const NO_FEATURES = { dm: false, gifs: false, stickers: false, transcripts: false, people: false, maxBytes: null };
let featuresOnce = null;
const enc = encodeURIComponent;

// ---------- chats kept open ----------
// A chat opened once stays alive in the background for a while, so going back to it is instant:
// its frame, its scroll position and its draft are all still there. The least recently used ones
// close when there are too many.
const MAX_ALIVE = 5;
const MAX_SILICONS_ALIVE = 3;             // a silicon's chat can run code of its own: fewer of those stay
const tabs = new Map();                   // key ("s:<handle>" or "c:<cid>") -> tab
let onScreen = null;
let narrow = false;                       // one pane at a time: a chat then shows a way back to the list

export const keyOf = (target) => (target?.chat ? `c:${target.chat.id}` : `s:${target?.handle}`);

// What a chat shows first, read ahead of time so opening it does not wait. `peek` reads without
// marking anything read: the carbon has not seen it yet. A chat opened from what was read ahead
// reads its thread once more, so it never shows an old read for long. What the feed says about its
// thread meanwhile (`missed`) is told to it as it opens, so the message that made the carbon open
// it is there at once.
const ahead = new Map();                  // key -> { at, p, missed }
const FRESH_MS = 300000;                // the shell reads them again before that (app.js readAhead)
const MAX_MISSED = 200;                   // a read ahead that far behind is not used
function readAhead(key, fetcher) {
  const hit = ahead.get(key);
  if (hit && Date.now() - hit.at < FRESH_MS) return hit.p;
  const p = fetcher();
  ahead.set(key, { at: Date.now(), p, missed: [] });
  // A read that failed, or came back with a problem (Silicon DM had a hiccup), is not kept.
  const forget = () => { if (ahead.get(key)?.p === p) ahead.delete(key); };
  p.then((got) => { if (got?.chat?.problem) forget(); }, forget);
  return p;
}
function takeAhead(key) {
  const hit = ahead.get(key);
  ahead.delete(key);
  return hit && Date.now() - hit.at < FRESH_MS ? hit : null;
}
const siliconAhead = (handle) => {
  const base = `/api/silicons/${enc(handle)}`;
  return Promise.all([api(`${base}/chat?peek=1`), api(`${base}/custom?on=desktop`)]).then(([chat, custom]) => ({ chat, custom }));
};
const chatAhead = (cid) => {
  const base = `/api/chats/${enc(cid)}`;
  return Promise.all([
    api(`${base}/chat?peek=1`).catch((e) => ({ entries: [], problem: e.hint ? `${e.message} ${e.hint}` : e.message })),
    api(base).catch(() => null),
    api(`${base}/custom?on=desktop`).catch(() => null),
  ]).then(([chat, info, custom]) => ({ chat, info, custom }));
};
// The shell calls this for the chats it expects to be opened next: the newest in each list, and
// the one under the pointer.
export function prefetch(item) {
  if (!item || tabs.has(item.key)) return;
  warmChat();
  if (item.handle) { if (item.stage && item.stage !== 'deployed') return; readAhead(item.key, () => siliconAhead(item.handle)); } else if (item.cid) readAhead(item.key, () => chatAhead(item.cid));
}

// What every chat is drawn from (its page's code and styles, the icons and typeface lent to it, what
// this Beetle can do) is fetched once, ahead of the first chat opened.
let chatWarmed = false;
function warmChat() {
  if (chatWarmed) return;
  chatWarmed = true;
  featuresOnce ||= api('/api/chat/features').catch(() => { featuresOnce = null; return NO_FEATURES; });
  Promise.all([asset('/tab/tab.css'), asset('/tab/tab.js'), asset('/tab/calls.js'), lend()]).catch(() => { chatWarmed = false; });
}

// `still()` says whether the route that asked for it is still the one on screen.
export async function openTab(shell, box, target, still) {
  warmEmoji();
  const key = keyOf(target);
  let tab = tabs.get(key);
  if (!tab) {
    tab = makeTab(shell, box, target);
    tabs.set(key, tab);
  } else tab.update(target);
  tab.used = Date.now();
  for (const t of tabs.values()) if (t !== tab) t.hide();
  onScreen = tab;
  evict();
  await tab.show(still);
  return tab;
}
// Nothing in the chat area is on screen (a page is).
export function hideAll() { for (const t of tabs.values()) t.hide(); onScreen = null; }
// A chat that went away: what was read ahead of it is not used for the next one with its key.
export function close(key) { ahead.delete(key); tabs.get(key)?.close(); }
export function closeAll() { for (const t of [...tabs.values()]) t.close(); }
// Another account takes the page over: its chats go, and what was read ahead. What was typed is in the browser under its own
// account (leaving() has sent it on its way), and goes on from there when that account is open again.
onSwitch(() => {
  closeAll();
  onScreen = null;
  for (const t of scheduled.values()) clearTimeout(t);
  for (const k of [ahead, photos, scheduled, running, again, unasked, typed, previews, declined]) k.clear();
  keptFor = '';
  stopped = false;
  noDraftsUntil = 0;
  featuresOnce = null;
  chatWarmed = false;
});
export const has = (key) => tabs.has(key);
// Something from the live feed for one chat of the list, by its key: a message, a receipt,
// someone typing, who is in it. A silicon's chat hears its thread from the silicon's own stream
// while that is open (its chat on screen), and from here while it is out of sight: the feed names
// messages as that stream and a read of the thread do, so nothing shows twice.
const PEOPLE_ONLY = new Set(['message', 'message.gone', 'receipt', 'typing', 'members']);
export function deliver(key, event) {
  if (!key || !event?.type) return;
  const tab = tabs.get(key);
  if (!tab) {
    const hit = ahead.get(key);
    if (hit && Date.now() - hit.at < FRESH_MS && AGAIN.has(event.type) && hit.missed.push(event) > MAX_MISSED) ahead.delete(key);
    return;
  }
  if (tab.silicon && PEOPLE_ONLY.has(event.type) && (tab.streaming() || !AGAIN.has(event.type))) return;
  tab.deliver(event);
}
// Something the page itself knows of an open chat (a message to go to, one unpinned from a list).
export const tellChat = (key, event) => tabs.get(key)?.tell(event);
// Esc pressed outside the chat's frame: what is half done in the chat closes first, if there is anything. False with no chat on screen.
export function escape() { if (!onScreen) return false; onScreen.tell({ type: 'escape' }); return true; }
// The live feed was away, or Silicon DM lost its place: every chat reads its thread again, the one
// on screen now and the others when they are next shown.
export function resync() { for (const t of tabs.values()) t.resync(); }
// On a narrow screen one pane shows at a time, and a chat shows a way back to the list.
export function layout({ narrow: next = false } = {}) {
  if (!!next === narrow) return;
  narrow = !!next;
  for (const t of tabs.values()) t.tell({ type: 'layout', back: narrow });
}
// How they like their chats changed in Settings.
prefs.onChange(() => { for (const t of tabs.values()) t.tell({ type: 'look', ...prefs.chatLook() }); });
blocks.onChange(() => { for (const t of tabs.values()) t.blocksChanged(); });
// Leaving a chat for another place ends a voice note being recorded in it. A call goes on: it is
// ended only from its own screen.
export function leaving() {
  voiceTurn += 1;
  cancelVoice();
  for (const k of scheduled.keys()) syncDraft(k);
}
function evict() {
  const byUse = [...tabs.values()].sort((a, b) => b.used - a.used);
  let silicons = 0;
  byUse.forEach((t, i) => {
    if (t === onScreen) { if (t.silicon) silicons += 1; return; }
    if (i >= MAX_ALIVE || (t.silicon && ++silicons > MAX_SILICONS_ALIVE)) t.close();
  });
}

// Told once more after a thread read again meanwhile: the read may have been made before them.
const AGAIN = new Set(['message', 'message.gone', 'receipt', 'turn.end']);
// What only the chat on screen may ask for: it acts on the page around it, the clipboard or the
// keyboard. A chat kept alive out of sight still runs (a silicon's own code too), so it is refused
// there. Sending and uploading go on: a send begun on screen may finish after the carbon moved on.
const ON_SCREEN = new Set(['copy', 'settings', 'share', 'chatInfo', 'back', 'find', 'count', 'escape', 'download', 'forward', 'edit', 'deleteMessages', 'deleteUnsent', 'inspect', 'react', 'open', 'briefcasePick', 'makeDoc', 'saveLink', 'pin', 'lookIn', 'camera', 'who', 'report', 'unblock', 'block']);

// "Inspect": one message with everything Beetle and Silicon DM know of it, for finding out why
// something went the way it did. `shown` is the message as the chat drew it.
const stampOf = (iso) => { const t = Date.parse(iso); return Number.isFinite(t) ? `${new Date(t).toLocaleString([], { dateStyle: 'medium', timeStyle: 'medium' })} · ${iso}` : ''; };
async function inspectDialog(base, code, shown) {
  let got = null;
  let problem = '';
  if (code) try { got = await api(`${base}/chat/messages/${enc(code)}`); } catch (e) { problem = e.message; }
  const m = got?.message || null;
  const files = m ? (m.attachment_details || m.attachments || []).length : (shown?.attachments || []).length;
  const words = String(m?.message ?? shown?.text ?? '');
  const facts = [
    ['Message', m?.['message-id'] || shown?.id],
    ['Conversation', got?.conversation],
    ['From', [m?.sender?.id || shown?.from?.id, m?.sender?.uuid].filter(Boolean).join(' · ')],
    ['Sent', stampOf(m?.created_at || shown?.at)],
    ['Delivered', stampOf(m?.delivered_at || shown?.delivered_at)],
    ['Read', stampOf(m?.read_at || shown?.read_at)],
    ['Edited', m?.updated_at && m.history?.length ? `${stampOf(m.updated_at)} · ${m.history.length} earlier ${m.history.length === 1 ? 'version' : 'versions'}` : ''],
    ['Answers', m?.reply?.['message-id'] || ''],
    ['Routed to', m?.routed_to || ''],
    ['Carries', `${words.length.toLocaleString()} characters${files ? `, ${files} ${files === 1 ? 'file' : 'files'}` : ''}`],
    ['Held by', m ? 'Silicon DM' : 'This Beetle'],
  ].filter(([, v]) => v);
  const json = JSON.stringify({ shown: shown || null, ...(m ? { dm: m } : {}) }, null, 2);
  return modal({
    title: 'Inspect message', wide: true,
    body: h('div', { class: 'inspect' },
      problem ? h('p', { class: 'field-hint' }, `Silicon DM did not hand this message over: ${problem}`) : null,
      h('dl', { class: 'inspect-facts' }, facts.map(([k, v]) => [h('dt', {}, k), h('dd', {}, String(v))])),
      h('pre', { class: 'inspect-json', tabindex: '0' }, json)),
    actions: [{ label: 'Copy JSON', run: async () => { await navigator.clipboard.writeText(json); toast('Copied', 'good'); return false; } }, { label: 'Done', kind: 'primary' }],
  });
}
// The last press on Beetle's own page (one in a chat's frame never reaches it). The browser's mark of
// a press lasts about five seconds from the newest one anywhere on the page, frames included.
const PRESS_MS = 5000;
let ownPressAt = -Infinity;
for (const type of ['keydown', 'mousedown', 'pointerdown', 'pointerup', 'touchend']) addEventListener(type, () => { ownPressAt = performance.now(); }, true);
// A silicon's reply as it is written: what a fresh read's `live` already has.
const TURN_BITS = new Set(['turn.text', 'turn.step']);
const finePointer = matchMedia('(pointer: fine)');

// One chat. `target` is a silicon (the view the shell holds), or { chat: { id, title, kind } } for
// any other Silicon DM conversation: a person, someone else's silicon, a group.
function makeTab(shell, box, target) {
  const chat = target?.chat ? { ...target.chat } : null;
  let s = chat ? null : { ...target };                    // a copy: the shell's own is never written to
  const handle = s?.handle || '';
  const key = keyOf(target);
  const api = apiOfNow();                                 // this account's chat asks for it alone, whoever has the page by then
  const base = chat ? `/api/chats/${enc(chat.id)}` : `/api/silicons/${enc(handle)}`;
  const me = shell.me.account;
  // Its draft, and the messages on their way, as this browser keeps them for this carbon.
  const privateDraft = `beetle:draft:${me.id}:${key}`;
  const privateOut = `beetle:out:${me.id}:${key}:`;
  const customDraft = `beetle:custom-draft:${me.id}:${key}`;
  const customOut = `beetle:custom-out:${me.id}:${key}:`;
  const threadOut = `beetle:thread-out:${me.id}:${key}:`;
  let draftAt = privateDraft;
  let outAt = privateOut;
  if (keptFor !== me.id) resumeDrafts(me.id);
  let status = s ? s.status : { state: 'running' };
  let frame = null;                                       // the chat on screen
  let loading = null;                                     // the one being drawn to replace it
  let drawing = 0;                                        // draws still reading what they start from
  let shown = false;
  let built = null;
  let known = false;                                      // what the chat starts from has been read once
  let stale = false;                                      // read its thread again when it is next on screen
  let focusLater = false;                                 // the first frame takes the focus once it is drawn
  let closed = false;
  let siliconId = '';                                     // this chat's silicon, once its record is read (a silicon's own chat)
  let building = 0;
  let wait = null;
  let made = NO_CUSTOM;                                   // a silicon's own chat, as it was last drawn
  let drawnWith = '';                                     // and its name, photo and about, as it was drawn with them
  let off = null;                                         // a silicon's own stream, open while its chat is on screen
  let stuck;                                              // whether it can think, as its stream last said (`blocked`); undefined until it has
  let retry = 0;                                          // a read of the thread that failed, tried again soon
  let retryMs = 0;
  let unsent = null;                                      // a voice note not sent yet: { blob, ms, ext, attachment? }
  let uploading = null;                                   // the voice note being uploaded now
  const inFlight = new Set();                             // nonces of messages sent and not answered yet (see methods.send)
  let held = false;                                       // the frame on screen stays out of sight until the one redrawn to replace it is ready
  let askedEarly = [];                                    // what the chat being drawn asked before it was ready: answered once it is on screen
  let replaying = null;                                   // while that is answered: the mark of the storage read it was drawn from
  let replaced = null;                                    // the chat just drawn over: { win, at } (see onMessage)
  let strayed = false;                                    // while a write of that chat is made
  const marks = new Set();                                // messages told while the thread is being read again
  const modelKey = `beetle:model:${me.id}:${handle}`;
  // How much of this chat's top the call banners cover, for the notes it shows up there.
  const inset = () => Math.max(0, ringInset - Math.round(box.getBoundingClientRect().top));
  const nudgeKey = `beetle:nudge:${me.id}:${handle}`;
  const sideKey = `beetle:chat-side:${me.id}:${key}`;
  const sideRead = () => { try { return JSON.parse(localStorage.getItem(sideKey)) || {}; } catch { return {}; } };

  // What is told before a chat is drawn is kept and handed over once it is. While a new frame is
  // drawn to replace the one on screen, both get it: the new one may have been read before it.
  let waiting = [];
  const busy = () => drawing > 0 || !!loading;
  const post = (msg) => {
    if (frame?.contentWindow && told(frame, msg.event)) frame.contentWindow.postMessage({ beetle: 1, ...msg }, '*');
    // swap() reads the latest draft from memo. An older queued copy can hide a recovered draft.
    if (msg.event?.type !== 'draft' && (!frame || busy()) && waiting.length < 2000) {
      waiting.push(/^(draft|outbox|voice)(\.|$)/.test(msg.event?.type) ? { ...msg, scope: draftAt } : msg);
    }
  };
  // Each value of a silicon chat's storage Beetle hands on carries the mark of the write that made
  // it (see custom.setStorage on the server). A chat is told a value only if it is newer than the one
  // it has: the one it was drawn with (`readAt`), was told or wrote (`at`; -1 for a write Beetle may
  // never have made). While its own write of a key is on its way, a value of that key waits for the
  // write's answer, which says which of them is newer.
  function told(f, ev) {
    if (ev?.type !== 'storage' || !f?.store) return true;
    if (ev.from === PAGE) return false;
    const key = String(ev.key);
    if (ev.mark != null && f.readAt != null) {
      if (f.writing.get(key)) {
        const was = f.held.get(key);
        if (!was || was.mark < ev.mark) f.held.set(key, ev);
        return false;
      }
      if (ev.mark <= (f.at.has(key) ? f.at.get(key) : f.readAt)) return false;
      f.at.set(key, ev.mark);
    }
    if (ev.value == null) delete f.store[key];
    else f.store[key] = ev.value;
    return true;
  }
  const tell = (event) => {
    if (marks.size && AGAIN.has(event?.type)) for (const m of marks) m.push(event);
    post({ event });
  };

  // Whether anyone in here can be called with video: a person, or a silicon that can see, on a Ring that has it. Asked
  // once, and told to each frame the chat is drawn in, which then shows the button for it.
  let sees = null;
  function tellVideo() {
    if (!canFilm()) return;
    const now = frame;
    sees ||= api(`${base}/call?silicon_video=1`).then((info) => !!info.video, () => { sees = null; return false; });
    sees.then((on) => { if (on && !closed && frame === now) tell({ type: 'video', on }); });
  }

  // A file drop belongs to one frame. Unlike ordinary events, never replay it on redraw.
  function attachDropped() {
    if (!frame?.dropped) return;
    frame.contentWindow.postMessage({ beetle: 1, event: { type: 'attach.files', files: frame.dropped } }, '*');
    delete frame.dropped;
  }

  function swap() {
    const old = frame;
    const typing = !!old && document.activeElement === old;   // the carbon was in the one it replaces
    frame = loading;
    loading = null;
    if (draftAt !== frame.draftAt) {
      for (const note of notes.values()) releaseNote(note.marker);
      notes.clear();
      if (unsent) releaseNote(unsent.marker);
      unsent = null;
      draftAt = frame.draftAt;
      outAt = frame.outAt;
    }
    held = false;
    frame.removeAttribute('style');
    frame.toggleAttribute('data-away', !shown);
    if (old && old !== frame) {
      replaced = { win: old.contentWindow, at: Date.now() };
      old.remove();
    }
    // A voice note being recorded belonged to the chat as it was: the new one has no way to stop it.
    if (old && recording?.tell === tell) cancelVoice(true);
    wait?.remove();
    wait = null;
    // What it asked while it was being drawn (a block's storage, say) is answered now it is the chat.
    const asked = askedEarly.filter((e) => e.source === frame.contentWindow);
    askedEarly = [];
    // Only the last write of each key is made (an earlier one is answered as made, then written over),
    // and only if nobody wrote that key after the storage it was drawn from was read: Beetle checks.
    const last = new Map();                               // storage key -> the last write of it asked
    for (const e of asked) if (e.data.method === 'storage') last.set(String(e.data.args?.[0]), e);
    replaying = frame.readAt ?? null;
    try {
      for (const e of asked) {
        if (e.data.method === 'storage' && last.get(String(e.data.args?.[0])) !== e) e.source?.postMessage({ beetle: 1, reply: e.data.id, result: true }, '*');
        else onMessage(e);
      }
    } finally {
      replaying = null;
    }
    // Then what was told meanwhile: a value of a key it wrote waits for that write's answer (see told).
    for (const { scope, ...msg } of waiting) {
      if ((!scope || scope === draftAt) && told(frame, msg.event)) frame.contentWindow?.postMessage({ beetle: 1, ...msg }, '*');
    }
    if (!busy()) waiting = [];                            // else a newer draw still needs them
    // Typed in the chat it replaces while it was being drawn: the new one takes that over.
    const draftNow = memo.has(draftAt) ? memo.get(draftAt) : frame.draftRaw;
    if (draftNow !== frame.draftRaw) frame.contentWindow?.postMessage({ beetle: 1, event: { type: 'draft', draft: draftShown(draftNow), mine: true } }, '*');
    attachDropped();
    tellVideo();
    // Sent from the chat it replaces after it read the messages on their way, or let go there since:
    // the new one shows those too, or no more. How one still on its way goes it is told then (see methods.send).
    if (old && old !== frame && frame.outKept) {
      const now = outboxOf(outAt);
      const jobs = now.filter((r) => !frame.outKept.has(r.nonce)).map((r) => (inFlight.has(r.nonce) ? { ...r, sending: true } : r));
      if (jobs.length) frame.contentWindow?.postMessage({ beetle: 1, event: { type: 'outbox.kept', jobs } }, '*');
      const left = new Set(now.map((r) => r.nonce));
      for (const nonce of frame.outKept) if (!left.has(nonce)) frame.contentWindow?.postMessage({ beetle: 1, event: { type: 'outbox.gone', nonce } }, '*');
    }
    // One kept to be sent again, or still uploading, is the chat's: the new one offers it.
    if (old && old !== frame) offerKept();
    if (focusLater || typing) focusFrame();
    focusLater = false;
  }

  // On a computer, the chat on screen takes the focus, so typing goes straight into it, as in
  // iMessage. Not on a touch screen (that would bring the keyboard up), not under a dialog, a call
  // made whole or a menu, and not while the carbon is typing somewhere in the shell. A small call
  // leaves the chat to type in.
  function focusFrame() {
    if (!frame || !shown || closed || !finePointer.matches) return;
    if (document.querySelector('.modal-back:not(.closing), .call:not(.mini), .menu')) return;
    const at = document.activeElement;
    if (at && at !== frame && (at.isContentEditable || at.matches?.('input, textarea, select'))) return;
    frame.focus({ preventScroll: true });
    // A sandboxed frame may not take the focus by itself; once it has it, it hands it to its message
    // box. Told to this frame only, never kept for one drawn later: by then the focus may be elsewhere.
    if (document.activeElement === frame) frame.contentWindow?.postMessage({ beetle: 1, event: { type: 'focus' } }, '*');
  }

  // A quiet spinner, only if drawing the chat takes long enough to notice.
  function spin() {
    if (wait) return;
    const w = h('div', { class: 'tab-wait' }, h('span', { class: 'spin' }));
    wait = w;
    setTimeout(() => { if (wait === w) box.append(w); }, 160);
  }

  // Who is in a chat with people, from what the shell knows and what Beetle says.
  // The uuid picks a person's colour, as it does in the list; a silicon also brings its own pixel
  // avatar and colours, so its face and bubbles look the same in here as in the list.
  const memberOf = (m) => {
    const kind = m.kind || (/^si:/.test(m.id) ? 'silicon' : 'carbon');
    const out = { id: m.id, name: m.name || m.id, pfp: /^https:\/\//.test(m.pfp || '') ? m.pfp : null, kind, ...(m.uuid ? { uuid: m.uuid } : {}) };
    if (kind === 'silicon') { const look = lookOf({ id: m.id, uuid: m.uuid, seed: m.seed }); out.avatar = look.fallback; out.colors = look.colors; }
    if (kind === 'silicon') out.ai = needsMark(m.id);
    if (blocks.has(m)) out.blocked = true;
    return out;
  };
  // The one a chat is with, where there is only one.
  const otherNow = () => {
    if (!chat) return s?.id ? { id: s.id, uuid: s.uuid, name: s.displayName } : null;
    const other = chat.kind === 'group' ? null : chat.members?.find((m) => m.id !== (chat.me || me.id) && m.id !== me.id);
    return other ? { ...other, name: chat.shownTitle || chat.title || other.name } : null;
  };
  // Whether they blocked who it is with: what stands then where one writes.
  const shutNow = () => { const who = otherNow(); return who && blocks.has(who) ? blocks.saysOf(who.name) : null; };
  const blocksChanged = () => {
    if (chat?.members?.length) { chat.members = chat.members.map(({ blocked, ...m }) => (blocks.has(m) ? { ...m, blocked: true } : m)); tell({ type: 'members', members: chat.members }); }
    tell({ type: 'shut', shut: shutNow() });
  };
  // Who is in it changed, or its name: everywhere it shows (the frame, its header, the window title).
  function setPeople({ members, title } = {}) {
    const list = Array.isArray(members) ? members.filter((m) => m?.id).map(memberOf) : null;
    const name = String(title || '').trim();
    if (list) chat.members = list;
    if (name) {
      chat.title = name;
      chat.shownTitle = name;
      for (const f of [frame, loading]) f?.setAttribute('title', name);
      if (shown) document.title = `${name} · Beetle`;
    }
    if (list || name) tell({ type: 'members', ...(list ? { members: list } : {}), title: chat.title });
  }
  async function people() {
    const pre = takeAhead(key);
    let got = pre ? await pre.p.catch(() => null) : null;
    // What was read ahead is used only when it came back whole; it is read once more once open.
    const early = !!got?.info && !got.chat?.problem;
    if (!early) got = await chatAhead(chat.id);
    const { chat: thread, info, custom } = got;
    const members = (info?.members || chat.members || []).map(memberOf);
    const mine = info?.me?.id || me.id;
    const kind = info?.kind || chat.kind || (/^g:/.test(chat.id) ? 'group' : 'direct');
    const other = kind === 'group' ? null : members.find((m) => m.id !== mine && !m.me) || null;
    // The name the list shows is the one the chat shows: the same everywhere, and never blank.
    const title = chat.title || info?.title || other?.name || chat.id;
    Object.assign(chat, { kind, title, members, me: mine });
    return {
      early, missed: early ? pre.missed : [], custom,
      start: {
        history: { entries: thread?.entries || [], live: null, older: thread?.older ?? null }, problem: thread?.problem || '',
        silicon: { id: other?.id || chat.id, uuid: other?.uuid || null, handle: '', name: title, pfp: other?.pfp || (kind === 'group' ? await Promise.resolve(ownPhoto(info?.pfp || chat.pfp)).catch(() => null) : null), avatar: other?.avatar || null, colors: other?.colors || [], description: '' },
        chat: { id: chat.id, kind, title, members, me: mine, request: !!chat.request && kind !== 'group' },
      },
    };
  }

  // Reads the thread again, without marking anything read, and hands it over. Messages that come
  // while it is on its way are handed over once more after it, so the read can't hide them. A
  // silicon's chat also learns whether a reply is being written, and whether its chat changed.
  function catchUp() {
    const meanwhile = [];
    marks.add(meanwhile);
    clearTimeout(retry);
    retry = 0;
    api(`${base}/chat?peek=1`).then((fresh) => {
      marks.delete(meanwhile);
      if (closed) return;
      clearTimeout(retry);
      retry = 0;
      retryMs = 0;
      tell({ type: 'history', entries: fresh?.entries || [], older: fresh?.older ?? null, ...(chat ? {} : { live: fresh?.live || null, blocked: stuck !== undefined ? stuck : fresh?.blocked || null }) });
      for (const ev of meanwhile) tell(ev);
    }, () => { marks.delete(meanwhile); readAgain(); });
    readStorage();
  }
  // Now if what it starts from was read, else once it has been.
  function refresh() {
    if (!known) { stale = true; return; }
    stale = false;
    catchUp();
  }
  // A thread that could not be read (Silicon DM had a hiccup) is read again while the chat is on
  // screen, a little later each time: 2 s, doubling up to 30 s, until a read works. Out of sight,
  // it is read when it is next shown.
  function readAgain() {
    stale = true;
    if (retry || closed) return;
    retryMs = Math.min(30000, retryMs * 2 || 2000);
    retry = setTimeout(() => { retry = 0; if (shown && !closed) refresh(); }, retryMs);
  }
  // A silicon may change its chat, or what it keeps in it, while the chat is out of sight: it is
  // drawn again if the chat changed, and what changed in its storage is handed over.
  function readStorage() {
    api(`${base}/custom?on=desktop`).then((c) => { if (c && !closed) tookCustom(c); }).catch(() => {});
  }
  // A silicon changed what it made of this chat: new buttons and panels go into the chat as it is, so an open
  // panel stays open. A draw under way may have read it just before, and starts again.
  function customChanged() {
    if (drawing) { build().catch(oops); return; }
    api(`${base}/custom?on=desktop`).then((c) => { if (c && !closed) tookCustom(c); }).catch(() => { if (!closed) build().catch(oops); });
  }
  // After a write that failed: at once, then at most every 3 s (a block that writes again whenever
  // it is told a value, into storage that is full, would otherwise read and write without end).
  let rereadAt = 0;
  let reread = 0;
  function readStorageSoon() {
    if (reread) return;
    reread = setTimeout(() => { reread = 0; rereadAt = Date.now(); if (!closed) readStorage(); }, Math.max(0, rereadAt + 3000 - Date.now()));
  }
  const drawnOf = ({ version, updatedAt, storage, readAt, standard, ...rest }) => JSON.stringify([rest, standard?.theme, standard?.hidden]);
  function tookCustom(c) {
    if (drawing) return;                                  // a draw under way reads it itself
    // In a group, what someone who left it wrote as code isn't in it any more (`without`), or is again.
    if ((c.version ?? 0) !== (made.version ?? 0) || String(c.without || '') !== String(made.without || '')) {
      // New buttons and panels go into the chat as it is; anything else is drawn again.
      if (!hasStandard(c) || !hasStandard(made) || drawnOf(c) !== drawnOf(made)) { build().catch(oops); return; }
      made = c;
      tell({ type: 'standard', standard: c.standard, version: c.version });
    }
    const now = c.storage || {};
    const has = frame?.store || {};
    const mark = Number.isFinite(c.readAt) ? c.readAt : null;   // each value is as of this read
    for (const k of new Set([...Object.keys(has), ...Object.keys(now)])) {
      const value = now[k] ?? null;
      if (JSON.stringify(value) === JSON.stringify(has[k] ?? null)) continue;
      tell({ type: 'storage', key: k, value, ...(mark != null ? { mark } : {}) });
    }
  }

  // What a silicon's chat is drawn with that its settings can change: its name, photo and about.
  const faceOf = (v) => JSON.stringify([v.displayName, v.pfp || null, v.seed, v.description || '']);

  async function build() {
    building += 1;
    const mine = building;
    drawing += 1;
    try {
      let init;
      let custom = NO_CUSTOM;
      let early = false;
      let missed = [];
      featuresOnce ||= api('/api/chat/features').catch(() => { featuresOnce = null; return NO_FEATURES; });
      // float.js: where the chat's menus, pickers and notes go. glide.js: the sliding hover of its lists; the chat works without
      // that one. Both are the host page's own, handed over as text.
      const [css, js, features, floatJs, glideJs, states] = await Promise.all([asset('/tab/tab.css'), asset('/tab/tab.js'), featuresOnce, asset('/tab/float.js'), asset('/tab/glide.js').catch(() => ''), shell.appStates?.() || {}]);
      const shared = {
        carbon: { id: me.id, name: me.display_name || me.id }, me: { id: me.id, name: me.display_name || me.id, pfp: /^https:\/\//.test(me.pfp_url || '') ? me.pfp_url : null },
        features: { ...features, briefcase: states.briefcase !== 'denied', write: states.write === 'allowed', calc: states.calc === 'allowed', maxInline: MAX_INLINE, share: !!shell.share, chatInfo: !!shell.chatInfo, forward: !!features.dm && !!shell.forward }, back: narrow, inset: inset(), look: prefs.chatLook(),
        muted: !!shell.muted?.(key),                       // muted in the list
      };
      if (chat) {
        const p = await people();
        if (closed || mine !== building) return;
        early = p.early;
        missed = p.missed;
        made = p.custom || NO_CUSTOM;
        custom = drawnFrom(made, { chat: true });
        init = { mode: 'chat', role: 'member', ...p.start, ...shared, shut: shutNow(), ai: needsMark(otherNow()?.id), side: sideRead(), status, models: { names: [], map: {}, usable: [], default: '' }, model: '', custom, nudge: { open: false } };
      } else {
        // A read ahead that failed is read again. One that worked may be old: a reply it saw being
        // written may be over, so the chat starts without one and the read made below says.
        const pre = takeAhead(key);
        early = !!pre;
        drawnWith = faceOf(s);
        const read = pre ? pre.p.catch(() => { early = false; return siliconAhead(handle); }) : siliconAhead(handle);
        const [{ chat: got, custom: own }, photo] = await Promise.all([read, ownPhoto(s.pfp)]);
        if (closed || mine !== building) return;
        if (early) missed = pre.missed;
        made = own || NO_CUSTOM;
        custom = drawnFrom(made);
        const models = modelsFor(s, status);
        const picked = localStorage.getItem(modelKey) || (shell.me.org ? null : localStorage.getItem(`beetle:model:${handle}`));   // (kept without the account before there were several)
        const look = lookOf(s);
        init = {
          mode: 'silicon', role: s.role || 'custodian', chat: null, ...shared, shut: shutNow(), ai: needsMark(s.id),
          silicon: { id: (siliconId = String(s.id || '')), handle, name: s.displayName, org: !!s.org, pfp: photo, avatar: look.fallback, colors: look.colors, description: s.description },
          side: sideRead(), status, models, model: models.names.includes(picked) ? picked : models.default,
          history: { entries: got?.entries || [], live: early ? null : got?.live || null, older: got?.older ?? null, blocked: stuck !== undefined ? stuck : got?.blocked || null }, custom,
          nudge: { open: !localStorage.getItem(nudgeKey) },
        };
        // What the stream said about the reply being written is in what was just read, or in the read below.
        waiting = waiting.filter((m) => !TURN_BITS.has(m.event?.type));
      }
      // Anything else told meanwhile stays queued: messages and receipts are matched by id in the
      // frame, so one it already has changes nothing. What the feed said while the chat was only
      // read ahead is older than all of that, so it goes first.
      if (missed.length) waiting = [...missed.map((event) => ({ event })), ...waiting];
      known = true;
      // A thread that could not be read is read again soon, while the chat is open.
      if (early || (stale && shown)) { stale = false; catchUp(); } else if (init.problem) readAgain();
      const [callsJs, callsCss] = await Promise.all([asset('/tab/calls.js'), asset('/tab/calls.css')]).catch(() => ['', '']);      // the calls between the messages; none without them
      const kit = { css: `${css}\n${callsCss}`, js, glide: `${floatJs}\n${glideJs}\n${callsJs}`, voice: voiceTone.toString(), ...await kitFor(custom) };
      if (closed || mine !== building) return;
      // Only the conversation runs the silicon's code. Build it before adding any composer data.
      const drawnAs = drawChat(kit, init, custom, { chat: !!chat, threadInit: { outbox: outboxOf(threadOut) } });
      const { scripted, styled, own: ownComposer } = drawnAs;
      init = drawnAs.init;
      const nextDraft = ownComposer ? customDraft : privateDraft;
      const nextOut = ownComposer ? customOut : privateOut;
      if (!chat && !ownComposer) {
        await importLocalComposer(me.id, customDraft, privateDraft, customOut, privateOut);
        if (closed || mine !== building) return;
      }
      if (!ownComposer) init.named = namedNow(me.id);     // what mentions are called; never in a silicon's own code
      init.notes = nextDraft === draftAt ? notesKept() : [];
      recoverNotes(me.id, nextDraft);
      const draftRaw = readDraft(nextDraft);
      init.draft = draftShown(draftRaw);
      // One still on its way, sent from the chat this one replaces, shows as sending (see methods.send).
      init.outbox = outboxOf(nextOut).filter((r) => !notes.has(r.nonce)).map((r) => (inFlight.has(r.nonce) ? { ...r, sending: true } : r));
      const name = custom.title || init.silicon.name;
      const next = h('iframe', { class: 'tab-frame', title: name, sandbox: 'allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox allow-modals allow-downloads', allow: 'clipboard-write' });
      next.srcdoc = documentFor(kit, init, drawnAs.custom);
      next.readAt = Number.isFinite(custom.readAt) ? custom.readAt : null;   // what it writes before it is ready was written from this read
      Object.assign(next, { store: { ...(custom.storage || {}) }, at: new Map(), writing: new Map(), held: new Map() });   // its storage (see told)
      next.siliconCode = scripted;
      next.styled = styled;
      next.draftAt = nextDraft;
      next.outAt = nextOut;
      next.draftRaw = draftRaw;                           // the draft it was drawn with (see swap)
      next.outKept = new Set(init.outbox.map((r) => r.nonce));   // and the messages on their way it shows
      // A chat being drawn stays out of sight until it is ready, so nothing flickers: a redrawn one
      // keeps the old one on screen until then.
      loading?.remove();
      askedEarly = [];                                    // the one it replaces is gone, and what it asked with it
      loading = next;
      Object.assign(next.style, { opacity: '0', pointerEvents: 'none' });
      // Drawn for a chat that is out of sight: out of reach too (keyboard, screen readers) until it is back.
      if (!shown) next.setAttribute('data-away', '');
      box.append(next);
      setTimeout(() => { if (loading === next) swap(); }, 4000);
      if (chat) chat.shownTitle = name;
      if (shown) document.title = `${name} · Beetle`;
    } finally {
      drawing -= 1;
      // A redraw that failed: the frame on screen already has everything kept for the new one.
      if (frame && !busy()) waiting = [];
      // ...and comes back, if it was kept out of sight for the one that failed.
      if (held && !busy()) { held = false; focusLater = false; if (shown && !closed && frame) { frame.removeAttribute('data-away'); wait?.remove(); wait = null; focusFrame(); } }
    }
  }

  const sendable = (list) => {
    if (!Array.isArray(list)) return [];
    if (list.length > 100) throw new Error('Send up to 100 files per message.');
    return list.map((a) => (a?.gif ? { gif: a.gif } : a?.sticker ? { sticker: { id: String(a.sticker.id || '') } } : { ref: String(a?.ref || '') }));
  };
  const notHere = () => { throw new Error('That is not part of this chat.'); };
  // Pressed in this chat just now: the browser's mark of a press (one in the frame counts for this
  // page too), with the focus that press leaves in the frame. A press on Beetle's own that keeps the
  // focus (the search box, a dialog over the chat) doesn't count.
  const pressedHere = () => !!navigator.userActivation?.isActive && document.activeElement === frame;
  // A press on Beetle's own page this recent may be the one that put the focus in this chat (its row in
  // the list, a dialog's Done), and a chat running the silicon's own code could use it. So Beetle asks on
  // its own page first: one question at a time, and not again right after a no (the press on Cancel is
  // one on Beetle's own page too). A chat that runs only Beetle's own code is never asked about.
  let asking = null;                                      // the question on screen: { title, answer }
  let declinedAt = -Infinity;
  const ownCode = () => !!(frame?.siliconCode || loading?.siliconCode);
  // Whether a link is to a Briefcase file this chat's own silicon owns. Its code may then see what
  // the card says and shows: it could read the file itself. Anyone else's file stays behind the wall.
  const owned = new Map();                                // link -> the answer, while this chat is open
  function ownedHere(link) {
    link = String(link || '').slice(0, 4000);
    if (chat || !siliconId || !/^https:\/\/[^/]*briefcase\./i.test(link)) return Promise.resolve(false);
    if (!owned.has(link)) {
      if (owned.size > 500) owned.clear();
      owned.set(link, api(`/api/open/card?u=${enc(link)}`).then((c) => c?.kind === 'briefcase' && !!c.owner && c.owner === siliconId, () => false));
    }
    return owned.get(link);
  }
  // One question at a time. A request for the same thing made while it is open (the carbon's own press
  // on the microphone, right after the chat's code asked) has the same answer, and the newest request
  // then wins, as with no question. null: not asked (another question is open, or a no was just said).
  function sureHere(title, label) {
    if (!ownCode()) return Promise.resolve(true);
    // While a question is open nothing goes ahead without its answer, however old the press that raised it.
    if (asking) return asking.title === title ? asking.answer : Promise.resolve(null);
    if (performance.now() - ownPressAt >= PRESS_MS) return Promise.resolve(true);
    if (performance.now() - declinedAt < PRESS_MS) return Promise.resolve(null);
    const answer = modal({ title, actions: [{ label: 'Cancel' }, { label, kind: 'primary', value: true }] })
      .then((v) => v === true, () => false)
      .then((yes) => { asking = null; if (!yes) declinedAt = performance.now(); return yes; });
    asking = { title, answer };
    return answer;
  }
  // A press in this chat, or one made while its question is open (the question has the focus then).
  const pressedNow = () => pressedHere() || (!!asking && !!navigator.userActivation?.isActive);
  // Who a call from this chat is with, as its screen shows them: the silicon, the person, or the
  // group (Beetle's server reads who is in it from Silicon DM, and rings them all).
  function callee() {
    if (!chat) return s;
    const title = chat.shownTitle || chat.title || '';
    if (chat.kind === 'group') return { id: chat.id, displayName: title || 'Group', title: title || 'Group', pfp: chat.pfp || null, group: true };
    const other = (chat.members || []).find((m) => m.id !== chat.me && m.id !== me.id) || null;
    return { id: other?.id || chat.id, uuid: other?.uuid || '', displayName: title || other?.name || 'this chat', pfp: other?.pfp || chat.pfp || null };
  }
  // A voice note whose upload failed is kept, so it can be sent again rather than recorded again.
  // It goes once it is sent, discarded, or replaced by a new recording, or when the chat closes.
  // A chat drawn again meanwhile has a new frame: it is told of the note, never one drawn after it.
  const offerKept = () => { if (unsent) frame?.contentWindow?.postMessage({ beetle: 1, event: { type: 'voice.kept', sending: unsent === uploading } }, '*'); };
  async function sendVoice(note) {
    unsent = note;
    uploading = note;
    const asked = frame;
    let attachment;
    try {
      attachment = note.attachment || await uploadTo(base, note.blob, { name: `voice-note.${note.ext}`, voice: true, duration: note.ms });
    } catch (e) {
      if (uploading === note) uploading = null;
      if (frame !== asked && !closed) offerKept();        // the frame that asked is gone: its answer goes nowhere
      throw e;
    }
    if (uploading === note) uploading = null;
    // Uploaded, but the frame that would post it was drawn again meanwhile: the new one offers it, and
    // sending it then doesn't upload it again.
    if (frame !== asked) { if (unsent === note && !closed) { unsent = { ...note, attachment }; offerKept(); } return attachment; }
    if (unsent === note) unsent = null;
    note.drop();
    return attachment;
  }
  // A voice note the chat already shows in its thread, under the chat's own name for it (`ref`): kept
  // here, with what the chat needs to show it again, until the chat says it was sent or deleted. So an
  // upload that failed can be tried again with the same recording, and a chat drawn again meanwhile
  // still has it (`notes` in what it starts with, then 'voice.done' or 'voice.failed').
  const notes = new Map();                                // ref -> { ref, blob, ms, ext, meta, going, attachment }
  const notesKept = () => [...notes.values()].map((n) => ({ ref: n.ref, ms: n.ms, ...n.meta, sending: !!n.going, attachment: n.attachment || null }));
  const noteMeta = (m) => ({
    wave: (Array.isArray(m?.wave) ? m.wave : []).slice(0, 60).map((v) => Math.min(1, Math.max(0, Number(v) || 0))),
    replyTo: m?.replyTo ? String(m.replyTo).slice(0, 200) : null,
    at: Number.isNaN(Date.parse(m?.at)) ? new Date().toISOString() : new Date(m.at).toISOString(),
  });
  async function sendNote(note) {
    if (note.attachment) return note.attachment;
    const asked = frame;
    note.going ||= uploadTo(base, note.blob, { name: `voice-note.${note.ext}`, voice: true, duration: note.ms })
      .then((a) => { note.attachment = a; return a; })
      .finally(() => { note.going = null; });
    try {
      const a = await note.going;
      if (frame !== asked && notes.has(note.ref) && !closed) tell({ type: 'voice.done', ref: note.ref, attachment: a });
      return a;
    } catch (e) {
      if (frame !== asked && notes.has(note.ref) && !closed) tell({ type: 'voice.failed', ref: note.ref, problem: e.message });
      throw e;
    }
  }
  // Asked for by a press in this chat just now. `alone`: nothing on Beetle's own page asks before it
  // happens, so it is also refused while a press on Beetle's own page is recent enough for a
  // silicon's own code to ride on (see `copy`).
  const pressedFor = (what, alone = false) => { if (!pressedHere() || (alone && ownCode() && performance.now() - ownPressAt < PRESS_MS)) throw new Error(`Press ${what} first.`); };
  const codesOf = (ids) => {
    const codes = [...new Set((Array.isArray(ids) ? ids : []).map((x) => String(x || '').replace(/^dm-/, '')))].slice(0, 30);
    if (!codes.length || codes.some((c) => !/^[0-9a-z]{3,13}$/.test(c))) throw new Error('That message can’t be found here.');
    return codes;
  };
  let typingSent = 0;
  const uploads = new Map();                              // the chat's name for an upload -> what stops it
  const methods = {
    // The chat that asked may be drawn again before it is answered: the one drawn shows the message too
    // (see build and swap), and is told how it went.
    send: async (text, model, attachments, replyTo, nonce, thread = false) => {
      const once = NONCE.test(String(nonce || '')) ? String(nonce) : '';
      // A silicon's code may send as the carbon only to that silicon. To anyone else it is asked first.
      if (thread && chat && !await confirmBox({ title: `Send this to ${chat.shownTitle || chat.title || 'this chat'}?`, text: String(text ?? '').slice(0, 400), action: 'Send' })) throw Object.assign(new Error('Not sent.'), { quiet: true });
      const asked = frame;
      const prefix = thread ? threadOut : outAt;
      const scope = draftAt;
      const redrawn = () => !!once && prefix === outAt && (frame !== asked || busy());
      if (once) inFlight.add(once);
      const began = performance.now();
      const files = Array.isArray(attachments) ? attachments : [];
      if (!chat) wroteAt = began;
      let entry;
      try {
        if (Array.isArray(attachments) && attachments.some((a) => a.local)) {
          if (thread) return notHere();
          const saved = parsed(read(prefix + once));
          if (!saved) throw new Error('This message is no longer in the outbox.');
          attachments = await Promise.all(saved.attachments.map(async (a) => {
            if (!a.local) return a;
            const blob = await readParts(me.id, scope, a.local, a.mime);
            return uploadTo(base, blob, { name: a.name, voice: a.voice, duration: a.duration, account: me.id });
          }));
          if (!read(prefix + once) || !keepOut(prefix, { ...saved, attachments })) throw new Error('Couldn’t save this message.');
          for (const a of saved.attachments) if (a.local) forgetParts(me.id, scope, a.local).catch(storageWarning);
        }
        entry = await api(`${base}/chat?account=${enc(me.id)}`, { method: 'POST', body: {
          text: String(text ?? ''), ...(chat ? {} : { model: model || '' }), attachments: sendable(attachments),
          ...(replyTo ? { reply_to: String(replyTo) } : {}), ...(once ? { nonce: once } : {}),
        } });
        measure.time('send', performance.now() - began);
        counted.sent(text, files, { ms: performance.now() - began });
      } catch (err) {
        wroteAt = 0;
        counted.sent(text, files, { ms: performance.now() - began, error: err });
        if (redrawn()) tell({ type: 'outbox.failed', nonce: once, problem: err.hint ? `${err.message} ${err.hint}` : err.message || String(err) });
        throw err;
      } finally {
        if (once) inFlight.delete(once);
      }
      typingSent = 0;
      dropOut(prefix, nonce);                             // it went: nothing more to keep, even if its chat is gone by now
      shell.sent?.(key, entry);
      if (redrawn()) tell({ type: 'outbox.sent', nonce: once, entry });
      return entry;
    },
    // The messages before those shown: `before` is the thread's `older` cursor. Answers { entries, older }.
    older: (before) => api(`${base}/chat?before=${enc(String(before || '').slice(0, 1000))}`).then((r) => ({ entries: r?.entries || [], older: r?.older ?? null })),
    typing: (on) => {
      if (!chat) return true;
      // Others see "typing" for ten seconds after each word: say so at most every few seconds.
      const now = Date.now();
      if (on && now - typingSent < 3000) return true;
      if (!on && !typingSent) return true;
      typingSent = on ? now : 0;
      api(`${base}/typing`, { method: 'POST', body: { on: !!on } }).catch(() => {});
      return true;
    },
    files: () => lend(),
    // `meta.ref` is the chat's own name for this upload: with one, the chat hears how it goes
    // (`upload.progress { ref, sent, total }`, a few times a second) and can stop it (uploadStop).
    upload: async (blob, meta) => {
      const ref = NONCE.test(String(meta?.ref ?? '')) ? String(meta.ref) : '';
      if (!ref) return uploadTo(base, blob, { name: meta?.name });
      const scope = draftAt;
      if (blob instanceof Blob) {
        await savePart(me.id, scope, ref, 0, blob).catch(() => {
          if (!stopped && scope === privateDraft) holdParts(me.id, scope, ref, blob);
          storageWarning();
        });
      } else {
        blob = await readParts(me.id, scope, ref, meta.mime);
      }
      if (stopped || draftAt !== scope) throw new Error('The chat changed.');
      let last = 0;
      const tell = (sent, total) => {
        if (sent < total && performance.now() - last < 120) return;
        last = performance.now();
        frame?.contentWindow?.postMessage({ beetle: 1, event: { type: 'upload.progress', ref, sent, total } }, '*');
      };
      return uploadTo(base, blob, { name: meta.name, voice: meta.voice, duration: meta.duration, account: me.id, onProgress: tell, onStart: (stop) => uploads.set(ref, stop) }).finally(() => uploads.delete(ref));
    },
    forgetFile: (ref) => { if (NONCE.test(ref)) forgetParts(me.id, draftAt, ref).catch(storageWarning); return true; },
    uploadStop: (ref) => { uploads.get(String(ref))?.(); return true; },
    media: (url) => mediaBlob(url),
    download: (url, name) => download(url, name),
    stickers: () => api('/api/stickers').then((r) => r.items || []),
    // Making a sticker, and a pack's page: on Beetle's own page (stickers.js). Both answer the pack.
    stickerNew: () => { pressedFor('New sticker'); return stickerDialog({ search: emojiSearch }).then((pack) => (pack?.id ? { changed: true, pack } : { changed: false })); },
    stickerPack: (pack) => { pressedFor('the sticker'); return packDialog(String(pack || ''), { search: emojiSearch }); },
    gifs: (q) => api(`/api/gifs?q=${enc(String(q || '').slice(0, 50))}`).then((r) => r.items || []),
    emoji: (q, count, typing) => emojiSearch(q, count, !!typing),
    emojiAll: () => emojiDb().then((db) => ({ categories: db.categories, items: db.items.map(([e, about, names, cat]) => [e, names, cat, about]) })),
    async voice(what, ref, meta) {
      // `ref`: the chat's name for a note it shows in its thread already (see `notes` above).
      const named = NONCE.test(String(ref ?? '')) ? String(ref) : '';
      if (what === 'drop') {
        const n = notes.get(named);
        if (n && !n.attachment) { dropOut(outAt, named); n.drop(); }
        else if (n && parsed(read(outAt + named))?.attachments?.[0]?.ref) n.drop();
        notes.delete(named);
        return true;
      }
      if (what === 'resend' && named) {
        const note = notes.get(named);
        if (!note) throw new Error('That voice note is gone. Record it again.');
        // Sent again only by a press in the chat, as one is recorded.
        if (!navigator.userActivation) throw new Error('Update your browser to send voice notes.');
        if (!shown || !pressedNow()) throw new Error('Press Try again to send your voice note.');
        const sure = await sureHere(`Send your voice note to ${s?.displayName || chat?.shownTitle || 'this chat'}?`, 'Send');
        if (!sure) throw Object.assign(new Error(sure === false ? 'Your voice note was not sent.' : 'Press Try again in a moment.'), { quiet: sure === false });
        if (!shown || closed || !notes.has(named)) throw new Error(STOPPED);
        return sendNote(note);
      }
      if (what === 'start') {
        if (!navigator.userActivation) throw new Error('Update your browser to send voice notes.');
        if (!shown || !pressedNow()) throw new Error('Press the microphone to record a voice note.');
        // The microphone is the call's while one is on: a note would take in the call too.
        if (onCall()) throw new Error(ON_CALL);
        const asked = frame;
        const sure = await sureHere(`Record a voice note for ${s?.displayName || chat?.shownTitle || 'this chat'}?`, 'Record');
        // A no needs no toast. Right after one the question isn't asked again, so a press then is told to wait.
        if (!sure) throw Object.assign(new Error(sure === false ? 'Nothing was recorded.' : 'Press the microphone again in a moment.'), { quiet: sure === false });
        if (frame !== asked || !shown || closed) throw new Error(STOPPED);
        if (onCall()) throw new Error(ON_CALL);
        unsent = null;
        // A call that starts while the browser asks for the microphone stops the note before it starts.
        return startVoice(tell, () => frame === asked && shown && !closed && !onCall(), me.id, draftAt).catch((e) => { throw onCall() ? new Error(ON_CALL) : e; });
      }
      if (what === 'resend') {
        if (!unsent) { tell({ type: 'voice.cancelled' }); throw new Error('That voice note is gone. Record it again.'); }
        // Sent again only by a press in the chat, as one is recorded: the note outlives a redraw, and
        // the silicon's own code drawn in since must not send it by itself.
        if (!navigator.userActivation) throw new Error('Update your browser to send voice notes.');
        if (!shown || !pressedNow()) throw new Error('Press send to send your voice note.');
        const asked = frame;
        const sure = await sureHere(`Send your voice note to ${s?.displayName || chat?.shownTitle || 'this chat'}?`, 'Send');
        if (!sure) throw Object.assign(new Error(sure === false ? 'Your voice note was not sent.' : 'Press send again in a moment.'), { quiet: sure === false });
        if (frame !== asked || !shown || closed || !unsent) throw new Error(STOPPED);
        return sendVoice(unsent);
      }
      // Only this chat's own recording.
      const rec = recording?.tell === tell ? recording : null;
      if (rec) recording = null;
      if (what === 'save') {
        if (rec) await rec.park();
        if (unsent) {
          releaseNote(unsent.marker);
          unsent = null;
          recoverNotes(me.id, draftAt);
        }
        return true;
      }
      if (what !== 'stop') { rec?.cancel(); unsent?.drop(); unsent = null; return true; }
      // Nothing is kept on these two, so the chat's recorder closes rather than offering a send that can't work.
      // (Named: the chat shows the note already, and takes it out again when nothing is kept: said here, quietly there.)
      const nothing = (words) => { tell({ type: 'voice.cancelled' }); if (named) tell({ type: 'toast', text: words }); return Object.assign(new Error(words), { quiet: !!named }); };
      if (!rec) throw nothing(STOPPED);
      const prefix = outAt;
      const made = await rec.finish();
      if (!made.blob.size) throw nothing('Nothing was recorded. Check your microphone and try again.');
      if (!named) return sendVoice(made);
      const note = { ref: named, ...made, meta: noteMeta(meta), going: null, attachment: null };
      const file = parsed(read(made.marker));
      if (file && keepOut(prefix, { nonce: named, text: '', attachments: [file], replyTo: note.meta.replyTo, model: meta?.model, after: meta?.after })) {
        store(made.marker, null);
        releaseNote(made.marker);
      }
      if (closed || prefix !== outAt || stopped) { releaseNote(made.marker); throw new Error(STOPPED); }
      notes.set(named, note);
      return sendNote(note);
    },
    // The composer as it is now, told on every change: { text, reply, files, uploading }. After a send
    // (`sent`, with what went), the kept draft goes, unless another window wrote a different one since.
    draft: (d, sent) => {
      if (sent) sentDraft(draftAt, outAt, d);
      else {
        const previous = parsed(read(draftAt));
        keepDraft(draftAt, d);
        const kept = parsed(read(draftAt));
        if (!owed.has(draftAt) && !kept?.other) for (const a of previous?.files || []) {
          if (a.local && !kept?.files?.some((f) => f.local === a.local)) methods.forgetFile(a.local);
        }
      }
      return true;
    },
    resolveDraft: (other) => { resolveDraft(draftAt, other); return true; },
    // A message on its way ('keep' it until it is sent), or one sent or let go ('drop' it, by its nonce).
    outbox: (what, item, thread = false) => {
      const prefix = thread ? threadOut : outAt;
      const nonce = what === 'keep' ? item?.nonce : item;
      if (!NONCE.test(nonce)) return false;
      const previous = parsed(read(prefix + nonce));
      if (what === 'keep') { if (!keepOut(prefix, item)) return false; }
      else if (what === 'drop') dropOut(prefix, nonce);
      for (const a of previous?.attachments || []) {
        if (!thread && a.local && !item?.attachments?.some((f) => f.local === a.local)) methods.forgetFile(a.local);
      }
      return true;
    },
    // Only right after a press in the chat, so a silicon's own code can't fill the clipboard by itself,
    // and not while a press on Beetle's own is that recent: a row of the list, or a dialog's Done, puts
    // the focus back in the chat with the browser's mark of that press still on.
    copy: (text) => {
      if (!pressedHere() || performance.now() - ownPressAt < PRESS_MS) throw new Error('Press Copy to copy.');
      return navigator.clipboard.writeText(String(text ?? '')).then(() => true);
    },
    chatInfo: () => { if (chat) shell.chatInfo?.(chat); return true; },
    // One message, or a few picked ones: passed on to other chats (picked on Beetle's own page),
    // its words changed, deleted for everyone (asked first, on Beetle's own page), or looked into.
    // Each only right after a press in the chat, like Copy.
    forward: async (ids) => {
      pressedFor('Forward');
      return (await shell.forward?.(chat ? { cid: chat.id } : { handle }, codesOf(ids))) || null;
    },
    edit: (id, text) => {
      pressedFor('Save', true);
      return api(`${base}/chat/messages/${enc(codesOf([id])[0])}`, { method: 'PATCH', body: { text: String(text ?? '') } });
    },
    // What an edited message said before: [{ text, at, attachments }], oldest first.
    edits: (id) => api(`${base}/chat/messages/${enc(codesOf([id])[0])}/edits`).then((r) => r.versions || []),
    // { emoji } on one message, or none to take the carbon's own away. `id` is the entry's id.
    react: (id, emoji, how) => {
      pressedFor('a reaction');
      id = String(id || '');
      if (!/^[\w.:-]{1,120}$/.test(id)) throw new Error('That message can’t be found here.');
      return api(`${base}/chat/messages/${enc(id)}/reaction`, { method: 'PUT', body: { emoji: emoji || null, ...(how?.remove ? { remove: true } : {}), ...(typeof how?.image === 'string' && how.image ? { image: how.image } : {}) } });
    },
    // The carbon's own custom emoji on Silicon DM. Like their contacts, never handed to a chat that
    // runs a silicon's own code or its own CSS.
    customEmoji: () => (ownCode() || frame?.styled || loading?.styled ? [] : api('/api/emoji/custom').then((r) => r.items || [], () => [])),
    // One that never went out: whether to let it go.
    deleteUnsent: () => { pressedFor('Delete'); return confirmBox({ title: 'Delete this message?', text: 'It hasn’t gone out, so nobody gets it.', keep: 'Keep it', action: 'Delete it', danger: true }); },
    deleteMessages: async (ids) => {
      pressedFor('Delete');
      const codes = codesOf(ids);
      const sure = await confirmBox({ ...deleteWords(codes.length, s ? s.displayName : ''), keep: 'Keep it', danger: true });
      if (!sure) return [];
      tell({ type: 'delete.going', ids: codes.map((c) => `dm-${c}`) });   // out of the thread at once; the answer puts back what did not go
      const gone = [];
      let problem = null;
      for (const code of codes) {
        try { await api(`${base}/chat/messages/${enc(code)}`, { method: 'DELETE' }); gone.push(`dm-${code}`); } catch (e) { problem ||= e; }
      }
      if (problem && !gone.length) throw problem;
      if (problem) toast(problem.message, 'bad');
      return gone;
    },
    inspect: (id, shown) => {
      pressedFor('Inspect');
      let seen = null;
      try { const text = JSON.stringify(shown); if (text && text.length < 400000) seen = JSON.parse(text); } catch { /* not something to show */ }
      const code = /^dm-/.test(String(id || '')) ? codesOf([id])[0] : '';
      inspectDialog(base, code, seen).catch(oops);
      return true;
    },
    // Who to mention: people the carbon knows on Silicon DM, by what was typed after "@". Never handed
    // to a chat that runs the silicon's own code, or its own CSS: either could pass the carbon's contacts
    // on. A search DM did not answer fails, so the chat asks again rather than keep "nobody".
    people: (q) => (ownCode() || frame?.styled || loading?.styled ? [] : api(`/api/people/search?q=${enc(String(q || '').slice(0, 50))}`).then((r) => {
      if (r?.stale) throw new Error('Silicon DM did not answer.');
      return (r.items || []).filter((p) => p?.id && !p.me).slice(0, 8).map(memberOf);
    })),
    // Everyone they may mention: their contacts and whoever is in their chat list, whole, so a list can
    // show with the first letter; `known` are the ones a mention names (saved, or their own silicon).
    // Not for a chat whose message box is the silicon's own code.
    everyone: () => ([frame, loading].some((f) => f?.draftAt === customDraft) ? [] : everyone(me.id).then((list) => list.map((p) => ({ ...memberOf(p), ...(p.saved || p.mine ? { known: true } : {}) })))),
    // Who a mention is: a card on Beetle's own page, from where they can be written to.
    who: (id) => {
      pressedFor('a name');
      if (!/^(c|si):[a-z0-9][a-z0-9_.-]{0,62}$/.test(String(id || ''))) throw new Error('That isn’t someone’s id.');
      shell.who?.(String(id));
      return true;
    },
    // To our team, about one message of somebody else; about whoever it is with; and who they don't want to hear from. All of
    // it is asked on Beetle's own page.
    report: (id) => {
      pressedFor('Report');
      report({ type: 'message', chat: chat ? chat.id : key, message: String(id) });
      return true;
    },
    block: () => { pressedFor('Block'); const who = otherNow(); if (who) blocks.ask(who); return true; },
    unblock: () => { pressedFor('Unblock'); const who = otherNow(); if (who) blocks.unblock(who); return true; },
    // What is pinned in this chat, newest pin first: { items, older }. Pinning is for everyone in it.
    pins: (before) => api(`${base}/chat/pins${before ? `?before=${enc(String(before).slice(0, 1000))}` : ''}`),
    pin: (id, on) => {
      pressedFor(on ? 'Pin' : 'Unpin');
      return api(`${base}/chat/messages/${enc(codesOf([id])[0])}/pin`, { method: on ? 'PUT' : 'DELETE' }).then((r) => r.entry);
    },
    // Finding something in this chat ('search', 'shared' or 'pins'), on Beetle's own page: a message
    // picked there is shown here ('jump').
    lookIn: (what) => {
      pressedFor('the menu');
      if (!['search', 'shared', 'pins'].includes(what)) return notHere();
      shell.lookIn?.({ key, base, title: chat ? chat.title : s.displayName }, what);
      return true;
    },
    // A photo or a video taken now, looked at first, then attached like any file.
    camera: async () => {
      pressedFor('Camera');
      if (onCall()) throw new Error('The camera can be used once your call is over.');
      const file = await cameraDialog();
      if (!file || !shown || closed) return false;
      await self.attach([file]);
      return true;
    },
    // On a narrow screen: back to the list. Cmd/Ctrl+K in the chat: find another one.
    back: () => { shell.back?.(); return true; },
    find: () => { shell.find?.(); return true; },
    // A button of the chat was pressed, by the name it has in our code.
    count: (name) => { if (/^(composer|message|chat)\.[a-z_]{2,20}$/.test(String(name))) measure.control(name); return true; },
    // Esc in the chat: `did` says that it closed something of its own.
    escape: (did) => { shell.escape?.(did === true); return true; },
    // A link, or a file sent here ({ media, name, mime, size }), opened inside Beetle: beside the
    // chat, or as a window (dock.js). Only right after a press in the chat. Answers false when
    // Beetle can't open it, and the chat opens it in a tab as before.
    open: (what) => {
      if (!pressedHere()) throw new Error('Press a link to open it.');
      if (what && typeof what === 'object') return ownMedia(what.media) ? !!shell.open?.({ media: String(what.media), name: String(what.name || ''), mime: String(what.mime || ''), size: Number(what.size) }) : false;
      return !!shell.open?.(String(what || '').slice(0, 4000));
    },
    // What a link is, for its card: a name, a size, whose it is. A chat that runs the
    // silicon's own code or CSS gets only what the address itself says (it could pass the rest on).
    card: async (link) => {
      const u = enc(String(link || '').slice(0, 4000));
      // The silicon's own files are no secret from its own code: those keep their whole card.
      const quick = (ownCode() || frame?.styled || loading?.styled) && !(await ownedHere(link));
      const got = await api(`/api/open/card?u=${u}${quick ? '&quick=1' : ''}`);
      if (!quick) shell.named?.(link, got?.title);
      return got;
    },
    // A file card's small picture, asked for when the card nears the screen, and its download
    // button (preview.js). The picture is not for a chat that runs the silicon's own code or CSS.
    preview: async (link) => ((ownCode() || frame?.styled || loading?.styled) && !(await ownedHere(link)) ? null : cardPreview(String(link || '').slice(0, 4000))),
    // A pointer rests on a file's card: it starts to load (preview.js).
    warm: async (link) => { if (!(ownCode() || frame?.styled || loading?.styled) || await ownedHere(link)) cardWarm(String(link || '').slice(0, 4000)); },
    saveLink: (link) => { if (!pressedHere()) throw new Error('Press Download to download it.'); return cardSave(String(link || '').slice(0, 4000)); },
    // Choosing a Briefcase file to send: answers its link, or null.
    briefcasePick: async () => { if (!pressedHere()) throw new Error('Press Attach first.'); return (await shell.briefcasePick?.()) || null; },
    // A new document ('write') or sheet ('calc'), opened beside the chat: answers its link.
    makeDoc: (kind) => { if (!pressedHere()) throw new Error('Press Attach first.'); return shell.makeDoc?.(String(kind)) || null; },
    // Calling whoever the chat is with: only right after a press in it (its Call button, or Enter on
    // a command typed in it), as a voice note.
    // `how`: 'video' for a video call.
    call: async (how) => {
      const seen = how === 'video';
      const who = callee();
      if (!shown || !who) throw new Error('Open this chat to call.');
      if (!navigator.userActivation) throw new Error('Update your browser to call from Beetle.');
      if (!pressedNow()) throw new Error('Press Call to call.');
      const sure = await sureHere(`${seen ? 'Video call' : 'Call'} ${who.displayName}?`, 'Call');
      if (sure === null) throw new Error('Press Call again in a moment.');                 // right after a no: not asked again yet
      if (!sure) return false;                                                             // a no needs no message
      if (!shown || closed) throw new Error('Open this chat to call.');
      // One is going on in this group: they join it, rather than ring everyone again.
      const going = chat && oncall.going(chat.id);
      if (going && !onCall()) joinCall(going, who, me.id, seen).catch(oops);
      else openCall(who, base, !!shell.me?.host?.interface, null, seen);
      return true;
    },
    // The calls placed in this chat from `since` up to `until`, for the cards between its messages (tab/calls.js).
    calls: (since, until) => api(`${base}/calls?since=${enc(String(since || '').slice(0, 40))}&until=${enc(String(until || '').slice(0, 40))}`).then((r) => r.calls),
    // A card pressed: the call it was is opened on Beetle's own page, or the chat is called ('call': back, or onto the one going on).
    callPast: (what, ringid, video) => {
      if (!pressedHere()) throw new Error('Press the call.');
      if (what === 'call') return methods.call(video ? 'video' : '').catch(oops);
      openPast(String(ringid), { title: chat ? chat.shownTitle || chat.title : s.displayName, callBack: (seen) => {
        const who = callee();
        if (!who || !shown || closed) return;
        const going = chat && oncall.going(chat.id);
        (going && !onCall() ? joinCall(going, who, me.id, seen) : openCall(who, base, !!shell.me?.host?.interface, null, seen)).catch(oops);
      } });
      return true;
    },
    // The bar of a chat that listed itself: 'keep' (Continue chat) or 'remove' (Remove from Beetle).
    request: (what) => (chat && shell.request ? shell.request(chat.id, what === 'remove' ? 'remove' : 'keep') : notHere()),
    // Muting this chat, or not, from inside it: the list shows it at once.
    mute: (on) => (shell.mute ? shell.mute(key, !!on) : notHere()),
    // What the chat on screen writes is made. What a chat wrote while it was being drawn is made only
    // if nobody wrote that key since it was read (`since`); else the newer value stays, and the chat is
    // told it. A chat drawn or being drawn since is told what Beetle keeps, if it has an older value.
    storage: (k, value) => {
      const key = String(k);
      const since = replaying;
      const by = strayed ? null : frame;                // a write of the chat just drawn over is no chat's own
      const mine = !!by?.store;
      if (mine) by.writing.set(key, (by.writing.get(key) || 0) + 1);
      const settle = () => {                            // this write no longer holds values of the key back
        const n = (by.writing.get(key) || 1) - 1;
        if (n) by.writing.set(key, n);
        else by.writing.delete(key);
      };
      const release = () => {                           // all its writes of the key answered: the newest value told meanwhile, if newer
        if (by.writing.get(key)) return;
        const ev = by.held.get(key);
        by.held.delete(key);
        if (ev && by === frame && told(by, ev)) by.contentWindow?.postMessage({ beetle: 1, event: ev }, '*');
      };
      return api(`${base}/custom/storage/${enc(key)}`, { method: 'PUT', body: { value, from: PAGE, ...(since != null ? { since } : {}) } }).then((r) => {
        const kept = r?.kept !== false;
        const mark = Number.isFinite(r?.mark) ? r.mark : null;
        if (mine) {
          if (kept) {                                   // it has what it wrote
            if (value == null) delete by.store[key];
            else by.store[key] = value;
            if (mark != null) by.at.set(key, Math.max(by.at.get(key) ?? -1, mark));
          }
          settle();
        }
        tell({ type: 'storage', key, value: kept ? value ?? null : r?.storage?.[key] ?? null, ...(mark != null ? { mark } : {}) });
        if (mine) release();
        return true;
      }, (err) => {
        // Beetle may not have made it: the chat shows a value older than any it is told, and the
        // storage is read again, so the chat is told what Beetle keeps.
        if (mine) {
          if (value == null) delete by.store[key];
          else by.store[key] = value;
          by.at.set(key, -1);
          settle();
          release();
          readStorageSoon();
        }
        throw err;
      });
    },
    // Something pressed, ticked or typed in the standard part of its interface (tab/standard.js). What it
    // changed is told to the chat like any other value. A chat with a silicon's own code needs a press
    // in it: that code can't say the carbon did something they didn't.
    tap: async (what) => {
      if (ownCode() && !pressedHere()) throw new Error('Press it again.');
      const r = await api(`${base}/custom/tap`, { method: 'POST', body: what && typeof what === 'object' ? what : {} }).catch((e) => { if (e.code === 'changed') readStorageSoon(); throw e; });
      for (const [k, value] of Object.entries(r.storage || {})) tell({ type: 'storage', key: k, value, ...(r.marks?.[k] != null ? { mark: r.marks[k] } : {}) });
      return r;
    },
    // How the column its silicons made beside the messages was left (tab/tab.js): `of` is which, for a chat drawn as two frames.
    side: (of, v) => {
      if (!['panels', 'blocks'].includes(of)) return false;
      try { localStorage.setItem(sideKey, JSON.stringify({ ...sideRead(), [of]: { open: v?.open !== false, width: Math.max(0, Math.min(2000, Math.round(Number(v?.width) || 0))) } })); } catch { /* private window */ }
      return true;
    },
    ...(chat ? { stop: notHere, fresh: notHere, setModel: notHere, settings: notHere, action: notHere, share: notHere, nudge: notHere } : {
      stop: () => api(`${base}/chat/stop`, { method: 'POST', body: {} }),
      // From the chat's menu it asks first: one press there is easily the wrong one.
      fresh: async (check) => {
        if (check && !await confirmBox({ title: 'Start fresh?', text: `${s.displayName} starts over with a clear head. The messages stay here.`, action: 'Start fresh' })) return false;
        return api(`${base}/chat/fresh`, { method: 'POST', body: {} });
      },
      // No name is longer than this: kept longer, it could fill the browser's storage.
      setModel: (name) => { localStorage.setItem(modelKey, String(name).slice(0, 200)); return true; },
      settings: (section) => { shell.go(`#/s/${handle}/settings${section ? `/${enc(section)}` : ''}`); return true; },
      // The Home, where its provider is signed in again or another is connected (a silicon that can't think says so in its chat).
      home: () => { shell.go('#/home'); return true; },
      action: async (name) => { const v = await api(`${base}/action`, { method: 'POST', body: { action: String(name) } }); shell.patch({ ...s, ...v }); return true; },
      share: () => { shell.share?.(s); return true; },
      // The hint to have the chat restyled is shown until it is used or closed, once per carbon and silicon.
      nudge: (what) => { localStorage.setItem(nudgeKey, what === 'used' ? 'used' : 'closed'); return true; },
    }),
  };

  async function onMessage(e) {
    if (!e.data || e.data.beetle !== 1) return;
    const m = e.data;
    const drawn = loading && e.source === loading.contentWindow;      // a chat still being drawn
    if (drawn && m.ready) { swap(); return; }
    // It is answered its files and pictures at once: they only read. Anything else it asks (a block's
    // storage, say) waits until it is the chat on screen: never dropped, or what asked would wait for
    // good. Past 500 it is told it asked too much.
    if (drawn && m.method && m.method !== 'files' && m.method !== 'media') {
      if (askedEarly.length < 500) askedEarly.push(e);
      else e.source?.postMessage({ beetle: 1, reply: m.id, error: 'This chat asked for too much before it was drawn.' }, '*');
      return;
    }
    // A write the chat just drawn over asked as it went (a click right at the swap) is still made, for
    // 2 s, and the chat on screen is told it. Anything else of it is not.
    if (!drawn && m.method === 'storage' && replaced && e.source === replaced.win && Date.now() - replaced.at < 2000) {
      strayed = true;
      try { Promise.resolve(methods.storage(...(Array.isArray(m.args) ? m.args : []))).catch(() => {}); } catch { /* not this chat's */ } finally { strayed = false; }
      return;
    }
    if (!drawn && (!frame || e.source !== frame.contentWindow || m.ready)) return;
    if (!m.method) return;
    const source = e.source;
    const fn = Object.hasOwn(methods, m.method) ? methods[m.method] : null;
    try {
      if (!fn) throw new Error(`Beetle has no "${m.method}".`);
      if (ON_SCREEN.has(m.method) && (!shown || document.hidden)) throw new Error('Open this chat first.');
      const result = await fn(...(Array.isArray(m.args) ? m.args : []));
      source.postMessage({ beetle: 1, reply: m.id, result }, '*');
    } catch (err) {
      source.postMessage({ beetle: 1, reply: m.id, error: err.hint ? `${err.message} ${err.hint}` : err.message || String(err), ...(err.quiet ? { quiet: true } : {}), ...(err.status ? { status: err.status } : {}), ...(err.code ? { code: err.code } : {}) }, '*');
    }
  }
  window.addEventListener('message', onMessage);
  const offPeople = onPeople(() => tell({ type: 'people' }));   // someone saved or renamed: mentions are named again

  // A silicon's own stream: its status, and what it is doing while it answers. Messages of chats
  // with people come from the shell's live feed instead (deliver()). It is open only while the chat
  // is on screen: one that was out of sight reads its thread again when it comes back.
  function onEvent(ev) {
    const type = String(ev?.type || '');
    if (wroteAt && ev.carbon && /^turn\.(step|text|end)$/.test(type)) { measure.time('first_word', performance.now() - wroteAt); wroteAt = 0; }
    if (type === 'status') {
      status = ev.status;
      tell({ type: 'status', status, models: modelsFor(s, status) });
    } else if (type === 'doing') {
      status = { ...status, doing: ev.doing || null };
      tell(ev);
    } else if (type === 'custom') {
      customChanged();
    } else if (type === 'reconnected') {
      refresh();                                          // the stream was away: read what it missed
    } else if (type === 'log' || type === 'deploy') {
      // not for the chat
    } else if (type.startsWith('turn.') && !ev.carbon) {
      // work in a session that isn't this conversation
    } else if (type === 'blocked') {
      stuck = ev.blocked || null;                         // kept: a thread read again is told what the stream said, not an older reading
      tell(ev);
    } else {
      tell(ev);
    }
  }

  let wroteAt = 0;                                       // when they sent something that hasn't been answered yet
  const self = {
    key,
    silicon: !chat,
    used: Date.now(),
    tell,
    blocksChanged,
    inset: () => tell({ type: 'inset', top: inset() }),
    streaming: () => !!off,
    deliver(event) {
      if (event.type === 'request' && chat) { if (!!event.on === !!chat.request) return; chat.request = !!event.on; }
      // What silicons made of this chat changed, or who is in it did (code of one who left goes).
      if (chat && event.type === 'custom') customChanged();
      if (chat && event.type === 'members') readStorage();
      if (event.type === 'members' && chat) setPeople(event); else if (event.type !== 'custom') tell(event);
    },
    resync() { if (shown) { refresh(); self.syncDraft(); } else stale = true; },
    // Another window changed this chat's draft, or let one of its messages go (sent, or deleted).
    syncDraft(retryOnly = false) { if (known && !closed) { if (!retryOnly) syncDraft(draftAt); tell({ type: 'draft.retry' }); } },
    stored(k, raw, mine = false) {
      if (k === draftAt) {
        // Another window can receive the DM update first. Only defer its unsaved edits.
        if (!mine && document.hasFocus() && document.activeElement === frame && parsed(raw)?.change) return;
        seen.set(k, raw);
        tell({ type: 'draft', draft: draftShown(raw), mine: true });
      }
      else if (raw == null && k.startsWith(outAt) && NONCE.test(k.slice(outAt.length))) tell({ type: 'outbox.gone', nonce: k.slice(outAt.length) });
    },
    join: (c) => { const who = callee(); if (who) joinCall(c, who, me.id).catch(oops); },
    // The keyboard comes back to this chat, on screen, from a call or a banner that had it.
    focus: () => focusFrame(),
    update(next) {
      if (!next) return;
      // The list's name for a chat is the one it shows.
      // Whether it still waits to be kept or removed (a chat that listed itself) is the list's to say too.
      if (chat && next.chat && !!next.chat.request !== !!chat.request) { chat.request = !!next.chat.request; tell({ type: 'request', on: chat.request }); }
      if (chat) { const t = String(next.chat?.title || '').trim(); if (t && t !== chat.title) setPeople({ title: t }); return; }
      const was = status;
      s = { ...s, ...next };
      // On screen, its own stream says how it is, and says it sooner than the list this came from.
      if (!off && next.status && JSON.stringify(next.status) !== JSON.stringify(was)) { status = next.status; tell({ type: 'status', status, models: modelsFor(s, status) }); }
      // Renamed, or given a new photo, while its chat was kept: drawn again with them. The one on
      // screen stays until the new one is ready; one that fails is tried again next time.
      // The old one is kept out of sight meanwhile, so nothing is typed into a chat about to go. A voice
      // note kept or still uploading goes over to the new one (swap()).
      if (built && faceOf(s) !== drawnWith) { held = true; build().catch((e) => { drawnWith = ''; oops(e); }); }
    },
    async show(still) {
      const first = !shown;
      shown = true;
      loading?.removeAttribute('data-away');
      if (!chat && !off) off = shell.events(handle, onEvent);
      if (!built) {
        spin();
        built = build().catch((e) => { built = null; wait?.remove(); wait = null; throw e; });
      } else if (frame && !held) {
        frame.removeAttribute('data-away');
        if (first) tell({ type: 'shown' });
      } else { frame?.setAttribute('data-away', ''); if (frame && first) tell({ type: 'shown' }); spin(); }
      if (stale && known) refresh();
      const name = chat ? chat.shownTitle || chat.title : made.title || s.displayName;
      if (name) document.title = `${name} · Beetle`;
      await built;
      // Moved on meanwhile (another chat, a page, or this one opened again): nothing more to do.
      if (!shown || closed || (still && !still())) return;
      self.syncDraft();
      if (frame && !held) focusFrame(); else focusLater = true;
    },
    async attach(files) {
      const dest = loading || frame;
      if (dest?.draftAt === customDraft && dest.siliconCode && !await modal({
        title: `Let ${s.displayName}’s custom chat access these files?`,
        actions: [{ label: 'Cancel' }, { label: 'Attach', kind: 'primary', value: true }],
      })) return;
      await running.get(dest?.draftAt);                  // Append after the cloud draft requested by show().
      if (!shown || closed || !dest || (dest !== frame && dest !== loading)) { toast('Chat changed. Drop your files again.'); return; }
      (dest.dropped ||= []).push(...files);
      if (dest === frame) attachDropped();
    },
    hide() {
      if (!shown) return;
      shown = false;
      if (recording?.tell === tell) cancelVoice();
      focusLater = false;
      frame?.setAttribute('data-away', '');
      loading?.setAttribute('data-away', '');
      wait?.remove();
      wait = null;
      // A silicon's stream is closed while its chat is out of sight; the thread is read again when it is back.
      if (off) { off(); off = null; stale = true; }
    },
    close() {
      closed = true;
      shown = false;
      if (tabs.get(key) === self) tabs.delete(key);
      if (onScreen === self) onScreen = null;
      window.removeEventListener('message', onMessage);
      offPeople();
      off?.();
      off = null;
      clearTimeout(retry);
      if (recording?.tell === tell) cancelVoice(true);
      for (const note of notes.values()) releaseNote(note.marker);
      if (unsent) releaseNote(unsent.marker);
      unsent = null;
      marks.clear();
      frame?.remove();
      loading?.remove();
      wait?.remove();
      wait = null;                                        // a spinner still due must not show up later
    },
  };
  return self;
}

// ---------- calling a silicon ----------
// A call is a Silicon Ring call. Beetle asks Ring to place it, joins the audio Ring hands back,
// and shows what Ring says about it. Ring rings the silicon, and records and transcribes the call.
// A call is ended only from its own screen: going elsewhere in Beetle, or Escape, leaves it on.
let calling = null;                       // the call screen: { over(), close(), end(), focus(), ringid(), moved() }
let placing = null;                       // a call being asked for: an AbortController, aborted when one is answered meanwhile
export const onCall = () => !!calling && !calling.over();

// Ring asks every Interface to say this, and to go on only with a yes, before a person's first
// call: placed ('call'), answered ('answer'), joined ('join') or moved here ('move'). The yes is kept by call-notice.js.
// `gone`: aborted when the call stops ringing (one being answered) or is given up (one being placed),
// which puts the notice away.
function recordingNotice(s, how, gone = null, me = account()) {
  if (notice.agreed(me)) return Promise.resolve(true);
  if (gone?.aborted) return Promise.resolve(false);
  return modal({
    title: notice.before(me) ? 'Before your next call' : 'Before your first call',
    body: (done) => {
      gone?.addEventListener('abort', () => done(undefined), { once: true });
      return [notice.before(me) ? h('p', {}, CHANGED) : null, ...TEXT.map((t) => h('p', { class: 'lead' }, t))];
    },
    actions: [{ label: 'Not now' }, { label: `Agree and ${how}`, kind: 'primary', run: () => { notice.agree(me); return true; } }],
  }).then((v) => v === true);
}

let livekit = null;
function loadLivekit() {
  livekit ||= new Promise((resolve, reject) => {
    if (window.LivekitClient) return resolve(window.LivekitClient);
    const tag = h('script', { src: '/vendor/livekit-client/livekit-client.umd.js' });
    tag.onload = () => (window.LivekitClient ? resolve(window.LivekitClient) : reject(new Error('The call audio could not be loaded.')));
    tag.onerror = () => { livekit = null; reject(new Error('The call audio could not be loaded.')); };
    document.head.append(tag);
    return undefined;
  });
  return livekit;
}

// Mono speech through the browser's echo cancellation, noise suppression and gain control. Voice
// isolation (LiveKit turns it on by default) stays off: it is a much stronger filter that loses quiet
// syllables, which the transcript and a silicon need.
const CAPTURE = { echoCancellation: true, noiseSuppression: true, autoGainControl: true, voiceIsolation: false, channelCount: 1 };

// ---------- what is said while a call's audio connects ----------
// A call joined while it is already on (answered, or joined again) has Ring ask for the pre-roll
// (the grant's `preroll_to`): the microphone starts as the audio connects, and what it hears until
// the published track reaches anyone, often the first words, goes to Ring as LiveKit pre-connect
// audio (16-bit PCM on a byte stream). Ring puts it in front of the live audio in the recording, the
// transcript and what a silicon hears. This is what Ring's own web app does (web/lib/preroll.ts).
const PREROLL = {
  topic: 'lk.agent.pre-connect-audio-buffer',
  rate: 24000,                            // full speech bandwidth, at half the bytes of 48 kHz
  tail: 600,                              // it goes on this long after the track is first heard, so the two overlap
  limit: 4000,                            // and ends this long after the track went out in any case
  most: 24000 * 15,                       // the most kept while the audio connects
  piece: 2400,                            // sent in pieces of about this many samples
};
const PREROLL_WORKLET = `registerProcessor('beetle-preroll', class extends AudioWorkletProcessor {
  process(inputs) { const channel = inputs[0] && inputs[0][0]; if (channel) this.port.postMessage(channel.slice(0)); return true; }
});`;

// Gets ready to listen while the microphone starts. Resolves null where the browser can't.
async function preparePreroll() {
  const Ctx = window.AudioContext || window.webkitAudioContext;
  let ctx = null;
  try {
    try { ctx = new Ctx({ sampleRate: PREROLL.rate }); } catch { ctx = new Ctx(); }
    const url = URL.createObjectURL(new Blob([PREROLL_WORKLET], { type: 'text/javascript' }));
    try { await ctx.audioWorklet.addModule(url); } finally { URL.revokeObjectURL(url); }
    // No outputs: it only listens, and plays nothing.
    const node = new AudioWorkletNode(ctx, 'beetle-preroll', { numberOfInputs: 1, numberOfOutputs: 0, channelCount: 1 });
    // Not waited for: a page that may not start sound yet sends no pre-roll, and the call goes on.
    ctx.resume().catch(() => {});
    return prerollOn(ctx, node);
  } catch {
    ctx?.close().catch(() => {});
    return null;
  }
}
function prerollOn(ctx, node) {
  let pending = [];                        // what was heard and not sent yet, as 16-bit samples
  let count = 0;
  let writer = null;
  let sending = Promise.resolve();
  let limit = 0;
  let stopped = false;
  let source = null;
  const send = (all = false) => {
    const w = writer;
    if (!w || !count || (!all && count < PREROLL.piece)) return;
    const bytes = new Uint8Array(count * 2);
    const view = new DataView(bytes.buffer);
    let at = 0;
    for (const chunk of pending) for (const sample of chunk) { view.setInt16(at, sample, true); at += 2; }
    pending = [];
    count = 0;
    sending = sending.then(() => w.write(bytes)).catch(() => me.stop());
  };
  const close = () => {
    send(true);
    const w = writer;
    writer = null;
    if (w) sending = sending.then(() => w.close()).catch(() => {});
  };
  node.port.onmessage = (e) => {
    if (stopped) return;
    const samples = new Int16Array(e.data.length);
    for (let i = 0; i < e.data.length; i += 1) samples[i] = Math.max(-1, Math.min(1, e.data[i])) * 0x7fff;
    pending.push(samples);
    count += samples.length;
    while (!writer && count > PREROLL.most) count -= pending.shift().length;
    send();
  };
  const me = {
    // Listens to the microphone's track from now on. A browser that can't listen at another rate than
    // the microphone's (Firefox) sends no pre-roll, and the call goes on.
    listen(track) {
      if (stopped) return;
      try {
        source = ctx.createMediaStreamSource(new MediaStream([track]));
        source.connect(node);
      } catch { me.stop(true); }
    },
    // Opens the stream to Ring before the track goes out, so Ring expects the pre-roll by the time the
    // track arrives.
    async open(room, identity) {
      if (stopped) return;
      try {
        writer = await room.localParticipant.streamBytes({ topic: PREROLL.topic, destinationIdentities: [identity], attributes: { sampleRate: String(ctx.sampleRate), channels: '1' } });
      } catch { me.stop(); return; }
      if (stopped) close(); else send();
    },
    // The track went out: the pre-roll ends once it has been heard. LiveKit doesn't say when Ring's
    // recorder (hidden) hears it, so the first one to hear it, or a time limit, ends it.
    published(lk, room) {
      if (stopped) return;
      room.localParticipant.once(lk.ParticipantEvent.LocalTrackSubscribed, () => { setTimeout(() => me.stop(), PREROLL.tail); });
      limit = setTimeout(() => me.stop(), PREROLL.limit);
    },
    // Stops listening and closes the stream with what was heard. `discard`: muted, so what was heard and
    // not sent yet never goes.
    stop(discard = false) {
      if (stopped) return;
      stopped = true;
      clearTimeout(limit);
      node.port.onmessage = null;
      source?.disconnect();
      ctx.close().catch(() => {});
      if (discard) { pending = []; count = 0; }
      close();
    },
  };
  return me;
}

// What is asked before messages are deleted. A silicon has read them, if it was there to.
const deleteWords = (n, reader = '') => ({
  title: n > 1 ? `Delete ${n} messages?` : 'Delete this message?',
  text: reader ? (n > 1 ? `They’re gone from the chat. ${reader} has read them, and may still remember them.` : `It’s gone from the chat. ${reader} has read it, and may still remember it.`)
    : n > 1 ? 'They’re gone for everyone in this chat. Somebody may have read them already.' : 'It’s gone for everyone in this chat. Somebody may have read it already.',
  action: n > 1 ? 'Delete them' : 'Delete it',
});
const micProblem = (e) => {
  const name = e?.name || '';
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'Your browser doesn’t let Beetle use the microphone. Allow it for this site, then call again.';
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'No microphone was found.';
  if (name === 'NotReadableError') return 'Your microphone is in use by another app.';
  return 'Your microphone could not be started.';
};
const clock = (ms) => { const t = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; };
const ENDED = { completed: 'Call ended', cancelled: 'Call cancelled', declined: 'Declined', missed: 'No answer', busy: 'Busy', failed: 'The call didn’t go through. Please try again.', server_restart: 'The call was cut off on our side. Please call again.' };
// A call of several is one with more than one invitation, as Ring counts them. Nobody picking up
// ends it as its last ring did (declined, missed or busy): for several people, no one picked up.
const several = (c) => (c?.invitations?.length || 0) > 1;
const endOf = (c) => (several(c) && !c.answered_at && ['declined', 'missed', 'busy'].includes(c.end_reason) ? 'No one picked up' : ENDED[c.end_reason] || 'Call ended');
// Names as a sentence lists them: "Bo", "Bo and Cy", "Bo, Cy and Dee", "Bo, Cy and 3 others".
// `total`: how many there are, when only the first of them are named.
function listOf(names, total = names.length) {
  if (total <= 1) return names.join('');
  if (total <= 3 && names.length === total) return `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
  return `${names.slice(0, 2).join(', ')} and ${total - 2} others`;
}
// A call that stopped ringing before it was answered here: what Ring says became of it.
const NOT_RINGING = new Map([['accepted', 'Answered on another device'], ['declined', 'Declined on another device'], ['missed', 'Missed call']]);

// Once a call is placed or answered, Beetle reads it, rejoins its audio and leaves it at Ring
// through these, whoever is on the other end.
const callAt = (ringid) => `/api/calls/${encodeURIComponent(ringid)}`;

// Gives the keyboard back from a call or a banner that had it (`from`) as it goes or is made small:
// to where it was before (`el`), else to the chat on screen, else to nothing, so no key lands on a
// button of what is going away.
function giveBack(el, from) {
  refocus(el);
  const at = document.activeElement;
  if (!at || at === document.body || from.contains(at)) onScreen?.focus();
  if (from.contains(document.activeElement)) document.activeElement.blur();
}

// `viaInterface`: this Beetle signs carbons in as a Silicon Interface, so Ring can be allowed at sign-in.
// `answer`: { ringid, invitation, opener } of a call coming in, answered here instead of a call being
// placed (the person agreed to the recording notice already, at the banner). `opener` had the
// keyboard before the banner took it. `answer.me`: a call they are on already, on another device, moved
// here instead (oncall.js); `me` is the carbon's id. With `join` as well, one of their group that goes on without them. `withVideo`: they chose to place or answer it with video.
async function openCall(s, base, viaInterface, answer = null, withVideo = false) {
  if (answer) {
    // Answering takes over this page, as "End and answer" does on a phone: a call being placed is given
    // up (its questions go), and the call on now ends. Ring hears of that while it is asked to answer:
    // neither waits for the other.
    placing?.abort();
    placing = null;
    if (onCall()) calling.end();
  } else {
    if (placing) return undefined;
    if (onCall()) { calling.focus(); return undefined; }                  // one call at a time
  }
  calling?.close();                                                        // a call that is over makes way
  if (answer) loadLivekit().catch(() => {});      // Ring is there: it rang
  else {
    const asking = new AbortController();
    placing = asking;
    try {
      let info;
      try { info = await api(`${base}/call?silicon_video=1`); } catch (e) { if (!asking.signal.aborted) oops(e); return undefined; }
      if (asking.signal.aborted) return undefined;                         // a call was answered meanwhile
      if (!info.available) {
        modal({
          title: `Call ${s.displayName}`,
          body: h('p', { class: 'lead' }, viaInterface
            ? 'Calling needs Silicon Ring. Sign in again and allow Silicon Ring when Silicon Accounts asks. Your drafts stay.'
            : 'Calling from Beetle isn’t set up on this host. You can call from Silicon Ring.'),
          actions: [{ label: 'Close' }, viaInterface ? { label: 'Sign in again', run: () => { location.assign(as(`/auth/start?again=1&back=${enc(location.pathname + location.search + location.hash)}`)); return true; } } : null, info.ringUrl ? { label: 'Open Ring', kind: 'primary', run: () => { window.open(info.ringUrl, '_blank', 'noopener'); return true; } } : null].filter(Boolean),
        });
        return undefined;
      }
      loadLivekit().catch(() => {});              // the audio is ready by the time Ring answers
      withVideo &&= !!info.video;                 // Ring has none now, or nobody here can see: it goes with sound
      if (!(await recordingNotice(s, 'call', asking.signal)) || asking.signal.aborted) return undefined;
      // Their yes could not be kept here: silicons don't see, so it has video only where there is a person.
      if (withVideo && !notice.agreed()) withVideo = await api(`${base}/call`).then((i) => !!i.video, () => false);
      if (asking.signal.aborted) return undefined;
    } finally {
      if (placing === asking) placing = null;
    }
  }
  // The microphone is the call's now: a voice note being recorded ends, so it never takes in the call.
  voiceTurn += 1;
  cancelVoice();

  // Where the keyboard goes back to after: the chat's frame, for a call placed from it.
  const opener = answer ? answer.opener : document.activeElement;
  // The page's key for the call it places: Ring places it once however often it is asked, and a
  // group call hung up before Beetle answered is stopped by it.
  const key = answer ? null : crypto.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  let over = false;
  let closed = false;
  let muted = false;
  let room = null;
  let live = null;                                 // the room the microphone went out in, as `muted` says
  let joined = false;                              // the audio was joined, microphone and all: only then is the call on
  let lost = false;                                // joining the audio again was given up: the call has none
  let preroll = null;
  let call = null;
  let timer = null;
  let tone = null;
  let tries = 0;
  let rejoining = false;
  let joinedAt = 0;
  const pressed = performance.now();
  let began = 0;                                   // since when they hear each other
  let most = 0;                                    // how many were on it at once
  const sounds = [0, 0, 0];                        // how often the connection was good, fair, poor
  let sound = null;

  const phase = h('div', { class: 'phase', 'aria-live': 'polite' });
  const time = h('span', { class: 'call-time' });
  const note = h('div', { class: 'heard', role: 'status' });
  // On a call of several: who else is on it, and who it still rings, a face each, named in its tooltip.
  const people = h('div', { class: 'call-people', role: 'list', 'aria-label': 'On the call' });
  // Each button's word hides when the call is made small; its name stays for screen readers.
  const word = (text) => h('span', { class: 'lbl' }, text);
  const mute = h('button', { 'data-count': 'call.mute', class: 'btn lg', type: 'button', 'aria-pressed': 'false', 'aria-label': 'Mute', onclick: () => setMuted(!muted) }, icon('microphone'), word('Mute'));
  const send = h('button', { 'data-count': 'call.move', class: 'btn lg send', type: 'button', hidden: true, onclick: () => (sending ? takeBack() : sendTo()) });
  const add = h('button', { 'data-count': 'call.add', class: 'btn lg call-add', type: 'button', hidden: true, 'aria-label': 'Add people', onclick: () => addPeople() }, icon('user-plus'), word('Add people'));
  const hang = h('button', { 'data-count': 'call.hang_up', class: 'btn lg hang', type: 'button', 'aria-label': 'Hang up', onclick: () => end() }, icon('phone'), word('Hang up'));
  const shrink = h('button', { 'data-count': 'call.minimise', class: 'btn icon call-min', type: 'button', title: 'Minimise', 'aria-label': 'Minimise', onclick: () => small(true) }, icon('arrows-in-simple'));
  const grow = h('button', { class: 'btn icon call-grow', type: 'button', title: 'Back to the call', 'aria-label': 'Back to the call', onclick: () => small(false) }, icon('arrows-out-simple'));
  const sink = h('div', { hidden: true });
  const video = callVideo({ refresh: () => look(), small: () => small(true), list: listOf, press: (a) => may(a) });
  const title = h('h2', {}, s.displayName, s.group ? null : aiMark(s.id));
  const large = h('div', { class: 'call-ring' }, s.group ? groupAvatar(s, 'xl') : avatar(s, 'xl'));
  const box = tint(h('div', { class: 'call', role: 'dialog', 'aria-modal': 'true', 'aria-label': `Call with ${s.displayName}`, tabindex: '-1' },
    shrink, video.float,
    large,
    h('div', { class: 'call-who' }, title, phase, time, people, note),
    h('div', { class: 'call-actions' }, mute, video.button, video.share, add, send, hang, grow), video.line,
    h('div', { class: 'call-foot' }, h('span', { class: 'rec' }), 'Recorded and transcribed by Silicon Ring', video.more), sink), s);
  video.mount(box);
  document.body.append(box);
  syncInert();
  mute.focus({ preventScroll: true });
  const screen = { over: () => over, close: () => close(), end: () => end(), focus: () => { small(false); (over ? hang : mute).focus({ preventScroll: true }); }, ringid: () => call?.ringid || answer?.ringid, moved: (device) => finish(device ? `Moved to ${device}` : 'Moved to another device'), offered: (offer) => offered(offer), offerGone: (reason) => offerGone(reason) };
  calling = screen;

  // Made small, the call is a card that floats over Beetle, as on Signal: everything else can be
  // used meanwhile. It can be dragged anywhere; a click on it (or Enter) makes it whole again.
  let spot = null;                                 // where it was dragged to, kept for the next time
  let drag = null;
  let dragged = false;                             // the press that ended last moved the card: its click leaves it small
  let grownAt = -Infinity;
  function small(on) {
    // A call that is over isn't made whole again: its card says so, and goes.
    if (closed || box.classList.contains('mini') === on || (!on && over)) return;
    box.classList.toggle('mini', on);
    box.setAttribute('aria-modal', String(!on));
    box.tabIndex = on ? 0 : -1;
    video.sized();
    put();
    syncInert();
    if (on) giveBack(opener, box);                 // straight back to the chat, to type
    else { grownAt = performance.now(); mute.focus({ preventScroll: true }); }
  }
  // Where the small card is: where it was dragged to, else where the CSS puts it. Always whole in the window.
  let held = null;
  function put() {
    if (!box.classList.contains('mini')) { held?.clear(); held = null; return; }
    if (held) { held.place(); return; }
    held = float(box, () => {
      if (spot) return { x: spot.left, y: spot.top };
      box.style.left = box.style.top = box.style.right = '';
      return { x: box.offsetLeft, y: box.offsetTop };
    }, { side: 'on' });
  }
  box.addEventListener('pointerdown', (e) => {
    if (!box.classList.contains('mini')) {
      // What is left of the press that made it whole (a double-click's second press) doesn't move the
      // keyboard either: on Hang up, an Enter would end the call.
      if (performance.now() - grownAt < 500) e.preventDefault();
      return;
    }
    // A press on the small card, its buttons too, leaves the keyboard where it was: in a chat, typing.
    // The card is reached with Tab.
    e.preventDefault();
    if (e.button !== 0 || e.target.closest('button')) return;
    dragged = false;
    // Its way in ends now, so it is held where it is drawn.
    for (const a of box.getAnimations()) if (a.animationName === 'call-small') a.finish();
    const r = box.getBoundingClientRect();
    drag = { id: e.pointerId, dx: e.clientX - r.left, dy: e.clientY - r.top, x: e.clientX, y: e.clientY, moved: false };
    box.setPointerCapture(e.pointerId);
    // A chat is a frame of its own, which would take the pointer as it passes over: not while dragging.
    document.documentElement.classList.add('call-dragging');
  });
  box.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 5) return;
    drag.moved = true;
    box.classList.add('dragging');
    spot = { left: e.clientX - drag.dx, top: e.clientY - drag.dy };
    put();
  });
  const letGo = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    dragged = drag.moved;
    drag = null;
    box.classList.remove('dragging');
    document.documentElement.classList.remove('call-dragging');
    if (spot) spot = { left: parseFloat(box.style.left) || spot.left, top: parseFloat(box.style.top) || spot.top };
  };
  box.addEventListener('pointerup', letGo);
  box.addEventListener('pointercancel', letGo);
  box.addEventListener('lostpointercapture', letGo);
  // A click on the card, not on its buttons, makes it whole: not the click that ends a drag. Then what
  // is left of the press that did it (a double-click's second click, or a tap's click that comes late)
  // can't press what is under it now: the call is never hung up or muted that way.
  box.addEventListener('click', (e) => {
    if (!box.classList.contains('mini')) {
      if (e.detail && performance.now() - grownAt < 500) { e.preventDefault(); e.stopImmediatePropagation(); }
      return;
    }
    if (e.target.closest('button')) return;
    if (dragged) { dragged = false; return; }
    small(false);
  }, true);
  box.addEventListener('keydown', (e) => {
    if (e.target !== box || !box.classList.contains('mini') || (e.key !== 'Enter' && e.key !== ' ')) return;
    e.preventDefault();
    small(false);
  });
  // ---------- to another of their devices ----------
  // The call can be sent to any of them that can be reached; it stays here until that one takes it.
  let places = null;                               // { to, ring } (oncall.js)
  let sending = null;                              // the device asked now: { name }
  let looked = -Infinity;
  function showSend() {
    send.hidden = over || !joined || !(sending || places?.to.length || places?.ring);
    const text = sending ? 'Take back' : 'Send to…';
    if (send.getAttribute('aria-label') === text) return;
    send.replaceChildren(icon(sending ? 'arrow-u-up-left' : 'phone-transfer'), word(text));
    send.setAttribute('aria-label', text);
  }
  async function findPlaces() {
    looked = performance.now();
    try { places = await oncall.places(); } catch { /* as it was: asked again in a while */ }
    if (!over) showSend();
  }
  function sendTo() {
    if (!places) return;
    menu(send, [...places.to.map((d) => ({ icon: d.icon, label: d.label, run: () => offerTo(d) })), 'sep', places.ring ? { icon: 'arrow-square-out', label: 'Open in Ring', run: () => { if (places.ring.id) offerTo({ id: places.ring.id, name: 'Ring' }); location.href = oncall.inRing(call.ringid); } } : null].filter(Boolean));
    findPlaces();
  }
  async function offerTo(d) {
    const mine = { name: d.name };
    sending = mine;
    showSend();
    show(call);
    try { await api(`${callAt(call.ringid)}/send`, { method: 'POST', body: { device: d.id } }); } catch (e) {
      if (over || sending !== mine) return;
      offerGone();
      oops(e);
      findPlaces();
    }
  }
  function takeBack() {
    offerGone();
    api(`${callAt(call.ringid)}/send`, { method: 'DELETE' }).catch(() => { /* it runs out within a minute */ });
  }
  // As Beetle says it, also when another of their devices sent it.
  function offered(offer) { if (over) return; sending = { name: offer.to?.name || offer.to?.app || 'another device' }; showSend(); if (call) show(call); }
  function offerGone(reason) {
    if (over || !sending) return;
    const { name } = sending;
    sending = null;
    showSend();
    if (call) show(call);
    if (reason === 'declined') toast(`Not taken on ${name}.`); else if (reason === 'expired') toast(`No answer on ${name}.`);
  }

  // ---------- more people on it ----------
  let can = {};                                    // a Beetle from before these says nothing of them
  api('/api/chat/features').then((f) => { can = f || {}; video.shares(can.shareScreen === true); if (call && !over) { showAdd(); seat(call); } }, () => {});
  const ended = new AbortController();             // the list to pick from, if it is open, goes with the call
  const waiting = new Set();                       // the invitations made here that still ring
  let told = 0;                                    // counts them: a read of the call from before one doesn't know of it
  // What this page calls the people on it. A call moved here has one name for all of them.
  const known = new Map(s.group || answer?.me ? [] : [[s.id, { name: s.displayName, pfp: s.pfp, seed: s.seed }]]);
  function showAdd() { add.hidden = over || can.addToCall !== true || !['ringing', 'active'].includes(call.state); }
  async function addPeople() {
    const done = await addToCallDialog({
      me: own(call)?.id, on: () => company(call, self).map((x) => x.who.id), gone: ended.signal,
      ring: (people, key) => api(`${callAt(call.ringid)}/invite`, { method: 'POST', body: { to: people.map((p) => p.id), key } }),
    });
    if (!done || over) return;
    const { people, got } = done;
    told += 1;
    for (const p of people) known.set(p.id, p);
    const no = new Set(got.notRung.map((m) => m.id));
    for (const id of ringsOf(got.call, people.map((p) => p.id).filter((id) => !no.has(id)))) waiting.add(id);
    if (no.size) toast(no.size > 3 ? `Couldn’t ring ${listOf(got.notRung.map((m) => m.name || m.id))}.` : got.notRung.map((m) => m.message).join(' '));
    show(got.call);
  }

  // Taking somebody off it, or no longer ringing them: a menu at their face, where they may.
  function may(who) {
    if (over || can.removeFromCall !== true || !call || !mayRemove(call, self, who)) return null;
    return (at) => {
      const name = who.display_name || who.id;
      const on = company(call, self).find((x) => x.who.id === who.id)?.on;
      menu(at, [{ icon: on ? 'user-minus' : 'phone-x', label: on ? `Remove ${name} from the call` : `Stop ringing ${name}`, danger: true, run: () => takeOff(who, name, on) }]);
    };
  }
  async function takeOff(who, name, on) {
    try {
      const got = await api(`${callAt(call.ringid)}/remove`, { method: 'POST', body: { to: who.id } });
      if (over) return;
      told += 1;
      show(got.call);
      if (!over) toast(on ? `${name} was removed from the call.` : `Stopped ringing ${name}.`);
    } catch (e) { if (over) return; if (e.code === 'conflict') look(); else oops(e); }      // gone by themselves meanwhile
  }

  const setPhase = (name, text) => { if (name === 'speaking' && !began) { began = performance.now(); measure.time('join_call', began - pressed); } box.dataset.phase = name; if (phase.textContent !== text) phase.textContent = text; };
  setPhase('thinking', answer ? 'Joining…' : 'Calling…');
  // The time on the call, every second while it is on.
  const showTime = () => {
    const since = Date.parse(call?.answered_at || call?.created_at || '');
    if (!over && joined && !lost && call?.state === 'active' && Number.isFinite(since)) time.textContent = clock(Date.now() - since);
  };
  const tick = setInterval(showTime, 1000);
  // What is wrong with the audio or the microphone, if anything: under the names on the whole
  // screen, and in place of the clock on the small card. `mic`: the microphone's trouble, which goes
  // once it works.
  let micNote = false;
  function setNote(text, mic = false) {
    micNote = !!text && mic;
    if (note.textContent !== text) note.textContent = text;
    box.toggleAttribute('data-trouble', !!text);
  }

  // The ringback is Beetle's own: two soft tones every few seconds until Ring says it was answered.
  function ringback(on) {
    if (!on) { tone?.stop(); tone = null; return; }
    if (tone) return;
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const beep = () => {
      for (const [f, at] of [[440, 0], [480, 0]]) {
        const o = ctx.createOscillator(); const g = ctx.createGain();
        o.frequency.value = f; g.gain.setValueAtTime(0.0001, ctx.currentTime + at);
        g.gain.linearRampToValueAtTime(0.04, ctx.currentTime + at + 0.05);
        g.gain.linearRampToValueAtTime(0.0001, ctx.currentTime + at + 1.6);
        o.connect(g).connect(ctx.destination); o.start(ctx.currentTime + at); o.stop(ctx.currentTime + at + 1.7);
      }
    };
    beep();
    const again = setInterval(beep, 4000);
    tone = { stop: () => { clearInterval(again); ctx.close().catch(() => {}); } };
  }

  function showMuted() {
    mute.replaceChildren(icon(muted ? 'microphone-slash' : 'microphone'), word(muted ? 'Unmute' : 'Mute'));
    mute.setAttribute('aria-label', muted ? 'Unmute' : 'Mute');
    mute.setAttribute('aria-pressed', String(muted));
    box.toggleAttribute('data-muted', muted);
  }
  // The microphone could not start: the call shows as muted, so Unmute tries again, and says why.
  function micFailed(e) {
    muted = true;
    showMuted();
    setNote(micProblem(e), true);
  }
  function setMuted(next) {
    muted = next;
    showMuted();
    if (muted) preroll?.stop(true);                // nothing more is heard once muted, what is still to be sent included
    // While the audio is joined, the microphone goes out as `muted` says once it is.
    const r = room;
    if (!r || r !== live) return;
    r.localParticipant.setMicrophoneEnabled(!muted).then(
      () => { if (micNote && !over && r === room) setNote(''); },
      (e) => { if (!over && r === room && !muted) micFailed(e); },
    );
  }

  // The microphone, started while the audio connects and already listening for the pre-roll; null when
  // it can't start yet (it then starts the usual way once joined, and says why it can't).
  async function earlyMic(lk) {
    const [track, listener] = await Promise.all([lk.createLocalAudioTrack({ ...CAPTURE }).catch(() => null), preparePreroll()]);
    if (!track) { listener?.stop(); return null; }
    listener?.listen(track.mediaStreamTrack);
    return { track, preroll: listener };
  }
  const dropMic = (mic) => { mic?.preroll?.stop(true); mic?.track.stop(); };

  async function join(grant) {
    video.granted(grant);
    const lk = await loadLivekit();
    if (over) return;
    const r = new lk.Room({
      ...video.room, disconnectOnPageLeave: true,
      audioCaptureDefaults: { ...CAPTURE },
      publishDefaults: { audioPreset: { maxBitrate: 32000 }, dtx: false, red: true },
    });
    room = r;
    r.on(lk.RoomEvent.TrackSubscribed, (track) => { if (track.kind === lk.Track.Kind.Audio) sink.append(track.attach()); });
    r.on(lk.RoomEvent.TrackUnsubscribed, (track) => { if (track.kind === lk.Track.Kind.Audio) for (const el of track.detach()) el.remove(); });
    video.watch(lk, r);
    r.on(lk.RoomEvent.ConnectionQualityChanged, (q, who) => { if (who === r.localParticipant) sound = { excellent: 0, good: 1, poor: 2, lost: 2 }[q] ?? null; });
    r.on(lk.RoomEvent.Disconnected, async (reason) => {
      if (over || room !== r) return;
      room = null;
      preroll?.stop();
      // The same person joined from another device: the call went there. Never left from here, as
      // leaving would take them off it there too.
      if (reason === lk.DisconnectReason.DUPLICATE_IDENTITY) { finish('Moved to another device'); return; }
      if (reason === lk.DisconnectReason.ROOM_DELETED || reason === lk.DisconnectReason.PARTICIPANT_REMOVED) {
        const at = oncall.elsewhere(call?.ringid);
        if (!at && reason === lk.DisconnectReason.PARTICIPANT_REMOVED) await look();      // says so, if somebody removed them
        finish(at ? `Moved to ${at}` : 'Call ended');
        return;
      }
      rejoin();
    });
    // A call already on (answered, or joined again) starts the microphone as the room is joined rather
    // than after, for the pre-roll. The room doesn't wait for it, nor for the browser's question; the
    // microphone goes out once both are ready.
    const early = grant.preroll_to && !muted ? earlyMic(lk).catch(() => null) : null;
    try { await r.connect(grant.url, grant.token, { autoSubscribe: true }); } catch (e) { if (room === r) room = null; early?.then(dropMic); throw e; }
    if (over || room !== r) { r.disconnect(); early?.then(dropMic); return; }
    joinedAt = Date.now();
    const mic = early && await early;
    if (over || room !== r) { dropMic(mic); return; }
    let on = false;                                // the microphone as it went out
    try {
      if (mic && !muted) {
        preroll = mic.preroll;
        await preroll?.open(r, grant.preroll_to);
        await r.localParticipant.publishTrack(mic.track, { source: lk.Track.Source.Microphone });
        on = true;
        preroll?.published(lk, r);
      } else {
        dropMic(mic);
        on = !muted;
        await r.localParticipant.setMicrophoneEnabled(on);
      }
    } catch (e) {
      dropMic(mic);
      on = false;
      if (over || room !== r) return;
      micFailed(e);
    }
    if (over || room !== r) return;
    live = r;
    video.joined(lk, r);                           // after the microphone: the voice never waits for a camera
    if (on === muted) setMuted(muted);             // muted, or unmuted, while it went out: as the button says now
    if (!joined || lost) {
      joined = true;
      lost = false;
      if (call) show(call);
    }
  }

  // A dropped connection is joined again with a new grant from Ring: three tries, then it says so.
  async function rejoin() {
    if (over || rejoining) return;
    if (Date.now() - joinedAt > 20000) tries = 0;
    rejoining = true;
    while (!over && !room && tries < 3) {
      tries += 1;
      setNote('The connection dropped. Joining again…');
      await new Promise((done) => { setTimeout(done, 800 * tries); });
      if (over) break;
      try {
        const again = await api(`${callAt(call.ringid)}/media`, { method: 'POST', body: oncall.mine(notice.word()) });
        if (over) break;
        await join(again.media);
        if (room && !micNote) setNote('');
      } catch (e) { if (e.code === 'call_moved') finish(e.details?.device ? `Moved to ${e.details.device}` : 'Moved to another device'); /* else tried again below, or said so */ }
    }
    rejoining = false;
    if (!over && !room) {
      lost = true;
      video.gone();
      time.textContent = '';                       // no clock on a call with no audio
      setNote('The audio could not be joined. Hang up and call again.');
      if (call) show(call);
    }
  }

  // Who is on a call of several, as Ring says: everyone joined or still rung but the carbon, those on
  // it first, each in the order they were rung. A face already there stays as Ring is read again, so
  // nothing flickers. A big call shows FACES places at most, the last a count of the rest: two rows
  // on a phone, so its screen keeps Hang up in view.
  const FACES = 18;
  let self = null;                                 // the carbon, as Ring names them on this call
  const faces = new Map();                         // account -> its face
  const own = (c) => { self ||= (answer?.me ? [c.created_by, ...c.invitations.map((i) => i.to)].find((a) => a?.id === answer.me) : answer ? c.invitations.find((i) => i.invitation_id === answer.invitation)?.to : c.created_by) || null; return self; };
  // The title and the large face: whoever it is with now.
  let largest = s.id;
  function entitle(whom) {
    const text = listOf(whom.map((a) => a.display_name || a.id));
    if (title.textContent !== text) { title.textContent = text; box.setAttribute('aria-label', `Call with ${text}`); }
    if (whom.some((a) => a.id === largest)) return;
    largest = whom[0].id;
    large.replaceChildren(avatar(personOf(whom[0]), 'xl'));
  }
  const personOf = (a) => ({ id: a.id, uuid: a.uuid, displayName: a.display_name || a.id, pfp: a.pfp_url || null, seed: a.seed });
  const more = h('span', { class: 'call-person', role: 'listitem' }, h('button', { type: 'button' }, h('span', { class: 'avatar sm', 'aria-hidden': 'true' })));
  function seat(c) {
    own(c);
    const everybody = company(c, self);
    if (!s.group && self && everybody.length) entitle(withWhom(everybody).map((x) => x.who));
    // With one person only, the large face is theirs.
    if (!several(c) || (!s.group && everybody.length < 2)) { people.replaceChildren(); faces.clear(); return; }
    const all = everybody.map((x) => [x.key, x]);
    const drawn = new Map(all.length > FACES ? all.slice(0, FACES - 1) : all);
    const rest = all.slice(drawn.size).map(([, x]) => x);
    for (const [k, face] of faces) if (!drawn.has(k)) { face.remove(); faces.delete(k); }
    let at = 0;
    for (const [k, { who, on }] of drawn) {
      const name = who.display_name || who.id;
      let face = faces.get(k);
      if (!face) {
        face = h('span', { class: 'call-person', role: 'listitem' }, h('button', { type: 'button' }, avatar(personOf(who), 'sm')));
        faces.set(k, face);
      }
      const press = may(who);
      face.dataset.state = on ? 'on' : 'ringing';
      face.title = on ? name : `${name} · Ringing`;
      face.firstChild.disabled = !press;
      face.firstChild.onclick = () => press?.(face.firstChild);
      face.firstChild.setAttribute('aria-label', on ? name : `${name}, ringing`);
      if (people.children[at] !== face) people.insertBefore(face, people.children[at] || null);
      at += 1;
    }
    if (!rest.length) { more.remove(); return; }
    const names = rest.map(({ who }) => who.display_name || who.id).join(', ');
    const all2 = rest.filter((x) => may(x.who));
    more.firstChild.firstChild.textContent = `+${rest.length}`;
    more.firstChild.disabled = !all2.length;
    more.firstChild.onclick = () => menu(more.firstChild, all2.map(({ who, on }) => { const name = who.display_name || who.id; return { icon: on ? 'user-minus' : 'phone-x', label: on ? `Remove ${name}` : `Stop ringing ${name}`, danger: true, run: () => takeOff(who, name, on) }; }));
    more.dataset.state = rest.some((x) => x.on) ? 'on' : 'ringing';
    more.title = names;
    more.firstChild.setAttribute('aria-label', `${rest.length} more: ${names}`);
    if (people.children[at] !== more) people.insertBefore(more, people.children[at] || null);
  }

  function show(next) {
    call = renamed(next, known);
    seat(call);
    video.show(call, own(call));
    showAdd();
    if (wasRemoved(call, self)) { finish('You were removed from the call'); return; }
    const became = whatBecame(call, waiting);
    if (became.length) toast(became.join(' '));
    if (call.state === 'ringing') { setPhase('thinking', 'Ringing…'); ringback(true); return; }
    ringback(false);
    if (call.state === 'active') {
      // Nobody is told they are on the call before they can be heard on it, nor that it is still
      // joining once that was given up.
      most = Math.max(most, 1 + company(call, self).filter((x) => x.on).length);
      const ringing = company(call, self).filter((x) => !x.on).map((x) => x.who.display_name || x.who.id);
      if (lost) setPhase('error', 'No audio');
      else if (joined) setPhase('speaking', sending ? `Waiting for ${sending.name}…` : ringing.length ? `Ringing ${listOf(ringing)}…` : 'On the call');
      else setPhase('thinking', 'Joining…');
      showTime();
      if (performance.now() - looked > 20000) findPlaces(); else showSend();
    } else if (call.state === 'voicemail') {
      // Ring offers voicemail only on a call to one: from a group of two, that is the one it rang.
      const one = s.group ? call.invitations?.[0]?.to : null;
      setPhase('listening', `${one?.display_name || one?.id || s.displayName} didn’t pick up. Leave a message after the tone, then hang up.`);
    } else {
      finish(endOf(call));
    }
  }

  // How it was on this device, without who it was with (measure.js).
  function countCall(ended, why) {
    const all = sounds[0] + sounds[1] + sounds[2];
    const quality = !all ? 'unknown' : sounds[2] > all / 5 ? 'poor' : sounds[1] + sounds[2] > all / 2 ? 'fair' : 'good';
    const ms = began ? Math.round(performance.now() - began) : 0;
    const { video: seen, screen: shared } = video.used();
    measure.call({ call: seen ? 'video' : 'audio', ms, quality, ended, people: most || undefined, why });
    measure.feature('call', { ms, ...(ended === 'failed' ? { result: 'failed' } : {}) });
    if (seen) measure.feature('video');
    if (shared) measure.feature('screen_share');
  }
  function finish(text, ended = lost ? 'lost' : 'over', why = undefined) {
    if (over) return;
    over = true;
    countCall(ended, why);
    video.end();                                   // the camera first: its light goes off with the call
    clearInterval(timer);
    clearInterval(tick);
    ringback(false);
    preroll?.stop();
    try { room?.disconnect(); } catch { /* already gone */ }
    room = null;
    setPhase('error', text);
    setNote('');
    box.removeAttribute('data-muted');
    const had = box.contains(document.activeElement);
    mute.remove();
    send.remove();
    add.remove();
    ended.abort();
    shrink.remove();
    grow.remove();                                 // a call that is over has nothing to go back to
    hang.replaceChildren(icon('x'), word('Close'));
    hang.setAttribute('aria-label', 'Close');
    hang.className = 'btn lg';
    // Mute, which may have had the keyboard, is gone. A small call leaves it where it is.
    if (had || !box.classList.contains('mini')) hang.focus({ preventScroll: true });
    setTimeout(close, 4000);
  }

  function close() {
    if (closed) return;
    closed = true;
    over = true;
    ended.abort();
    video.end();
    clearInterval(timer);
    clearInterval(tick);
    ringback(false);
    preroll?.stop();
    try { room?.disconnect(); } catch { /* already gone */ }
    room = null;
    document.removeEventListener('keydown', onKey);
    if (drag) { drag = null; document.documentElement.classList.remove('call-dragging'); }
    // The keyboard goes back to the chat only from the call itself: someone typing elsewhere while
    // a small call ends keeps their place.
    const had = box.contains(document.activeElement) || !box.classList.contains('mini');
    box.remove();
    if (calling === screen) calling = null;
    syncInert();
    if (had) giveBack(opener, box);
  }

  // Hang up while it is on; once it is over, the same button puts the screen away.
  async function end() {
    if (over) { close(); return undefined; }
    const ringid = call?.ringid;
    finish('Call ended', lost ? 'lost' : 'left');
    // A group call Beetle is still placing: it rings nobody more, and is left.
    if (!ringid && key && s.group) api(`${base}/call/stop`, { method: 'POST', body: { key } }).catch(() => {});
    if (ringid) { try { await api(`${callAt(ringid)}/leave`, { method: 'POST', body: {} }); } catch { /* Ring ends it when the audio leaves */ } }
    return undefined;
  }
  // Escape makes a call that is on small, and puts away the screen of one that is over. It never
  // hangs up, and does nothing to a call that is small already, or under a dialog.
  const onKey = (e) => {
    if (e.key !== 'Escape' || box.classList.contains('mini') || topLayer() !== box) return;
    e.preventDefault();
    if (over) close(); else small(true);
  };
  document.addEventListener('keydown', onKey);

  async function look() {
    if (over || !call) return;
    const asked = told;
    try {
      const got = await api(`${callAt(call.ringid)}`);
      if (over) return;
      if (began && sound != null) sounds[sound] += 1;
      if (asked === told) show(got.call);
    } catch (e) {
      if (e.status === 404 || e.status === 403) finish('Call ended');
    }
  }

  if (withVideo) video.begin();
  try {
    const placed = answer?.join ? await api(`${callAt(answer.ringid)}/join`, { method: 'POST', body: oncall.mine(notice.word()) })
      : answer?.me ? await api(`${callAt(answer.ringid)}/media`, { method: 'POST', body: oncall.mine({ take: true, ...notice.word() }) })
      : answer ? await api(`${callAt(answer.ringid)}/answer`, { method: 'POST', body: oncall.mine({ invitation: answer.invitation || null, ...notice.word() }) })
        : await api(`${base}/call`, { method: 'POST', body: oncall.mine({ key, ...(withVideo ? { video: true } : {}), ...notice.word() }) });
    if (over) { api(`${callAt(placed.call.ringid)}/leave`, { method: 'POST', body: {} }).catch(() => {}); return undefined; }
    if (placed.handoff?.muted) setMuted(true);     // it was muted where it came from
    if (placed.handoff?.camera) video.begin();     // and their camera was on there
    show(placed.call);
    // Someone in a group Ring couldn't ring (gone, or on another call) doesn't stop the call: it says so.
    const missed = (placed.notRung || []).map((m) => m.name || m.id).filter(Boolean);
    if (missed.length) toast(`Couldn’t ring ${listOf(missed)}.`);
    timer = setInterval(look, 1500);
    if (placed.media) await join(placed.media); else rejoin();
  } catch (e) {
    if (call && !over) rejoin();
    else if (e.code === 'invitation_not_ringing') finish(NOT_RINGING.get(e.details?.state) || 'The call ended');
    else if (e.code === 'invitation_expired' || e.status === 410) finish('Missed call');
    else if (e.code === 'call_ended') finish('The call ended');
    else finish(e.hint ? `${e.message} ${e.hint}` : e.message || 'The call didn’t go through. Please try again.', 'failed', e.status === 0 ? 'no_connection' : 'other');
  }
  return undefined;
}

// ---------- a call coming in ----------
// Ring says someone is calling: a banner over everything at the top of the window, with Decline and
// Answer, and a soft ring while it waits, as on Signal. Answering opens the call screen, joined.
// One banner a call. It goes when the call stops ringing here (answered or declined on another
// device, or given up on), and after a while in any case.
// A ring belongs to an account: the page's own, or another one that is signed in here (`of`). Those go on while the page goes
// over from one to the other, and say whose they are as long as there are several.
const ringing = new Map();                         // "c:alex.acme <ringid>" -> { of, ringid, tell(), drop() }
const at = (ringid, of) => `${of} ${ringid}`;
let hosts = { to: () => {}, place: () => '' };      // told by app.js: `to(id)` has the page go over to that account, `place(id)` what it is called
export const accountsAre = (what) => { hosts = what; };
// The page's account is the one the call is for, before anything is said to Ring. Another call ends first: it is one at a time.
async function goAs(of) {
  if (!of || of === account()) return;
  placing?.abort();
  placing = null;
  if (onCall()) calling.end();
  await hosts.to(of);
}
const declined = new Set();                        // invitations declined here: never shown again, as Ring takes a moment to hear of it
let ringStack = null;
let ringInset = 0;                                 // how far down the window the banners reach (0: none up)
let ringBack = null;                               // where the keyboard was before the banners had it
let chime = null;

// The banners. What they cover at the top of the window is kept in --ringings-bottom, so what sits up
// there makes way for them (styles.css: notes, the call's corner button, its small card).
function banners() {
  if (!ringStack) {
    const stack = h('div', { class: 'ringings' });
    const away = (el) => !!el && el !== document.body && !stack.contains(el);
    // A press on a banner: the keyboard was where it still is. Tab onto one: it was where it came
    // from, if that was on this page and not in a chat's frame (which says nothing of where it was):
    // else where it was as the call rang, or at a press, stands.
    stack.addEventListener('pointerdown', () => { if (away(document.activeElement)) ringBack = document.activeElement; }, true);
    stack.addEventListener('focusin', (e) => { if (away(e.relatedTarget)) ringBack = e.relatedTarget; });
    new ResizeObserver(() => {
      const r = stack.getBoundingClientRect();
      ringInset = r.height ? Math.ceil(r.bottom) : 0;
      document.documentElement.style.setProperty('--ringings-bottom', `${ringInset}px`);
      float.again();
      // A chat's own notes make way too: it is a frame, which this page's CSS doesn't reach.
      for (const t of tabs.values()) t.inset();
    }).observe(stack);
    ringStack = stack;
  }
  // Many at once are more than a small window has room for: they scroll.
  if (!ringStack.isConnected) float(ringStack, null, { side: 'top', edge: 12 });
  return ringStack;
}

// The ring: three rising notes, again every few seconds, while any banner is up. A page nobody has
// pressed anything on yet may not make a sound: the banner says it alone.
function ringtone() {
  if (![...ringing.values()].some((r) => mayRing(r.of))) { chime?.stop(); chime = null; return; }       // it rings where they are (web/notify.js)
  if (chime) return;
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx || navigator.userActivation?.hasBeenActive === false) return;
  const ctx = new Ctx();
  const notes = () => {
    const t = ctx.currentTime + 0.02;
    for (const [f, at] of [[659.25, 0], [830.61, 0.16], [987.77, 0.32], [830.61, 0.9], [987.77, 1.06]]) {
      const o = ctx.createOscillator(); const g = ctx.createGain();
      o.type = 'sine'; o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t + at);
      g.gain.exponentialRampToValueAtTime(0.05, t + at + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + at + 0.7);
      o.connect(g).connect(ctx.destination); o.start(t + at); o.stop(t + at + 0.75);
    }
  };
  notes();
  const again = setInterval(notes, 3200);
  chime = { stop: () => { clearInterval(again); ctx.close().catch(() => {}); } };
}

// `c`: { ringid, invitation, expires_in_ms, from: { id, uuid, kind, name, pfp }, group?, count?,
// others? }, as the host's feed says it (server/ringing.js). A call of several has `group`, and
// `others`: who else is on it or rung for it ({ id, name }), the first 20 of `count`. The feed says it
// again as that changes. `of`: the account that is called.
export function ringIn(c, of = account()) {
  const ringid = c?.ringid;
  if (!ringid || calling?.ringid?.() === ringid || declined.has(c.invitation)) return;
  const key = at(ringid, of);
  if (ringing.has(key)) { ringing.get(key).tell(c); return; }
  const place = hosts.place(of);
  const from = c.from || {};
  const who = { id: from.id || '', uuid: from.uuid || '', displayName: from.name || from.id || 'Someone', pfp: from.pfp || null };
  const ai = () => aiMark(who.id, of === account() ? '' : of);
  const stack = banners();
  if (!stack.contains(document.activeElement)) ringBack = document.activeElement;
  const decline = h('button', { 'data-count': 'call.decline', class: 'btn decline', type: 'button', title: 'Decline', 'aria-label': `Decline the call from ${who.displayName}`, onclick: () => pick(false) }, icon('phone-disconnect', 'fill'));
  const answer = h('button', { 'data-count': 'call.answer', class: 'btn answer', type: 'button', title: 'Answer', 'aria-label': `Answer ${who.displayName}`, onclick: () => pick(true) }, icon('phone', 'fill'));
  const seen = h('button', { 'data-count': 'call.answer_video', class: 'btn answer', type: 'button', hidden: true, title: 'Answer with video', 'aria-label': `Answer ${who.displayName} with video`, onclick: () => pick(true, true) }, icon('video-camera', 'fill'));
  const what = h('span', {});
  // What a screen reader is told as the call comes in: who, and whether it is a group call. It is said
  // again only when a call to one becomes a group call; who else is rung changes as they are rung,
  // answer or decline, and is shown, never read out each time.
  const say = h('span', { class: 'ringing-say', role: 'alert' });
  const node = tint(h('div', { class: 'ringing', role: 'group' },
    h('span', { class: 'call-ring' }, avatar(who)),
    h('span', { class: 'ringing-who' }, h('b', {}, who.displayName, ai(), place ? h('span', { class: 'ringing-at' }, ` · ${place}`) : null), what),
    say, decline, answer, seen), who);
  // Who is calling, and what: a call, or a group call with the others named (people by their first
  // name, the first 20 in full in its tooltip, then how many more).
  function tell(r) {
    const others = (r?.group && Array.isArray(r.others) ? r.others : []).map((o) => ({ id: String(o?.id || ''), name: String(o?.name || o?.id || '') })).filter((o) => o.name);
    const total = Math.max(others.length, Number(r?.count) || 0);
    const short = others.map((o) => (/^c:/.test(o.id) ? o.name.split(/\s+/)[0] : o.name));
    const text = !r?.group ? (r?.video ? 'Video call' : 'Calling…') : `${r.video ? 'Group video call' : 'Group call'}${short.length ? ` with ${listOf(short, total)}` : ''}`;
    if (what.textContent !== text) what.textContent = text;
    if (others.length) what.title = `Group call with ${others.map((o) => o.name).join(', ')}${total > others.length ? ` and ${total - others.length} more` : ''}`; else what.removeAttribute('title');
    const kind = `${r?.group ? (r.video ? 'Group video call' : 'Group call') : r?.video ? 'Video call' : 'Call'} from ${who.displayName}${ai() ? ', AI' : ''}${place ? `, ${place}` : ''}`;
    node.setAttribute('aria-label', kind);
    if (say.textContent !== kind) say.textContent = kind;
    // Two ways to take a video call: with video, or with sound only.
    seen.hidden = !r?.video || !canFilm();
    answer.title = seen.hidden ? 'Answer' : 'Answer with sound only';
    answer.setAttribute('aria-label', seen.hidden ? `Answer ${who.displayName}` : `Answer ${who.displayName} with sound only`);
  }
  tell(c);
  // Ring stops a ring after a minute and says so; the banner goes by itself too, in case that word is lost.
  const left = Number(c.expires_in_ms);
  const expiry = setTimeout(() => me.drop(), (Number.isFinite(left) && left > 0 ? Math.min(left, 120000) : 60000) + 3000);
  const stopped = new AbortController();     // the recording notice, if it is up for this call, goes with it
  const me = {
    of,
    ringid,
    tell,
    drop() {
      clearTimeout(expiry);
      if (ringing.get(key) !== me) return;
      ringing.delete(key);
      stopped.abort();
      ringtone();
      // The keyboard, if it was on the banner, goes back to where it was before.
      if (node.contains(document.activeElement)) giveBack(ringBack, node);
      node.classList.add('leaving');
      const gone = () => node.remove();
      node.addEventListener('animationend', gone, { once: true });
      setTimeout(gone, 220);
    },
  };
  ringing.set(key, me);
  stack.append(node);
  ringtone();

  let deciding = false;
  async function pick(yes, withVideo = false) {
    if (!yes) {
      if (c.invitation) declined.add(c.invitation);
      if (declined.size > 50) declined.delete(declined.values().next().value);
      me.drop();
      api(`${callAt(ringid)}/decline`, { method: 'POST', body: { invitation: c.invitation || null }, as: of, device: true }).catch(() => {});
      return;
    }
    if (deciding) return;
    const opener = ringBack;                  // the call gives the keyboard back there
    // The recording notice first, the first time: the call keeps ringing while it is asked.
    deciding = true;
    const agreed = await recordingNotice(who, 'answer', stopped.signal, of);
    if (!agreed || ringing.get(key) !== me) { deciding = false; return; }          // not now, or it stopped ringing meanwhile
    await goAs(of);
    // The call screen opens, taking the keyboard from the banner, and the banner goes, both before Ring
    // is heard from again: its word that the call was answered (here) may come back before the answer does.
    openCall(who, null, false, { ringid, invitation: c.invitation, opener }, withVideo);
    me.drop();
  }
}
export function ringGone(ringid, of = account()) { ringing.get(at(ringid, of))?.drop(); }

// ---------- a call sent to this device ----------
// They are on it on another of their devices and sent it here: a banner like the one of a call coming in, silent, as
// it is they who asked. It goes when the offer is over: taken, turned down, taken back, or after a minute.
// `o`: { ringid, with, group?, count?, from, expires_in_ms } (server/oncall.js).
const offers = new Map();                          // ringid -> { of, drop() }
export const isAsked = (ringid) => offers.has(ringid);
export function offerIn(o, here, me) {
  if (!o?.ringid) return;
  if (calling?.ringid?.() === o.ringid && !calling.over()) { calling.offered(o); return; }
  if (!here) return;
  offers.get(o.ringid)?.drop();
  const who = { id: o.with?.id || '', uuid: o.with?.uuid || '', displayName: o.with?.name || 'Your call', pfp: o.with?.pfp || null };
  const stack = banners();
  if (!stack.contains(document.activeElement)) ringBack = document.activeElement;
  const place = hosts.place(me);
  const text = `Take your call here?`;
  const node = tint(h('div', { class: 'ringing', role: 'group', 'aria-label': text },
    h('span', { class: 'call-ring' }, avatar(who)),
    h('span', { class: 'ringing-who' }, h('b', {}, who.displayName, place ? h('span', { class: 'ringing-at' }, ` · ${place}`) : null), h('span', {}, text)),
    h('span', { class: 'ringing-say', role: 'alert' }, `${text} ${who.displayName}${place ? `, ${place}` : ''}`),
    h('button', { class: 'btn later', type: 'button', title: 'Not here', 'aria-label': 'Not here', onclick: () => { drop(); api(`${callAt(o.ringid)}/send`, { method: 'DELETE', as: me, device: true }).catch(() => {}); } }, icon('x')),
    h('button', { 'data-count': 'call.move', class: 'btn answer', type: 'button', title: 'Take the call', 'aria-label': 'Take the call', onclick: () => take() }, icon('phone', 'fill'))), who);
  const left = Number(o.expires_in_ms);
  const expiry = setTimeout(() => drop(), Number.isFinite(left) && left > 0 ? Math.min(left, 60000) : 60000);
  const mine = { of: me, drop };
  const over = new AbortController();              // the recording notice, if it is up for this call, goes with the offer
  let deciding = false;
  async function take() {
    if (deciding) return;
    deciding = true;
    const taken = await moveHere(o, me, ringBack, over.signal);
    deciding = false;
    if (taken) drop();
  }
  function drop() {
    clearTimeout(expiry);
    if (offers.get(o.ringid) !== mine) return;
    offers.delete(o.ringid);
    over.abort();
    oncall.look();
    if (node.contains(document.activeElement)) giveBack(ringBack, node);
    node.classList.add('leaving');
    node.addEventListener('animationend', () => node.remove(), { once: true });
    setTimeout(() => node.remove(), 220);
  }
  offers.set(o.ringid, mine);
  stack.append(node);
  oncall.look();
}
export function offerGone(ringid, reason) {
  offers.get(ringid)?.drop();
  if (calling?.ringid?.() === ringid && !calling.over()) calling.offerGone(reason);
}
// The whole set, on every new stream: what is over meanwhile goes.
export function offersNow(list, me) {
  const now = new Set(list.map((o) => o?.ringid));
  for (const [ringid, o] of [...offers]) if (o.of === me && !now.has(ringid)) o.drop();
  for (const o of list) if (!offers.has(o?.ringid)) offerIn(o, true, me);
}
async function agreedTo(who, how, gone = null, me = account()) {
  if (notice.agreed(me)) return true;
  placing?.abort();
  const asking = new AbortController();            // a call answered meanwhile puts it away, as it does one being placed
  placing = asking;
  gone?.addEventListener('abort', () => asking.abort(), { once: true });
  const agreed = await recordingNotice(who, how, asking.signal, me);
  if (placing === asking) placing = null;
  return agreed && !asking.signal.aborted;
}
// A call of a group that goes on without them (`c`, as the feed's `open` has it), joined from its chat.
async function joinCall(c, who, me, withVideo = false) {
  const opener = document.activeElement;
  if (await agreedTo(who, 'join')) openCall(who, null, false, { ringid: c.ringid, me, join: true, opener }, withVideo && c.video !== undefined);
}
export const joinHere = (c) => onScreen?.join(c);
// A group called from its own page (group.js): `g` is { id, title, pfp }. One going on is joined rather than rung again.
export function callGroup(g, me, seen = false) {
  const who = { ...g, displayName: g.title, group: true };
  const going = oncall.going(g.id);
  if (going && !onCall()) joinCall(going, who, me.account.id, seen).catch(oops);
  else openCall(who, `/api/chats/${enc(g.id)}`, !!me.host?.interface, null, seen);
}
// The call they are on on another device, moved to this page. The recording notice first, the first time: the call stays
// where it is while it is asked, and with a no. `gone`: aborted when it is offered here no more.
export async function moveHere(c, me, opener = document.activeElement, gone = null) {
  const who = { id: c.with?.id || '', uuid: c.with?.uuid || '', displayName: `${c.with?.name || 'Your call'}${c.group && c.count > 0 ? ` and ${c.count} other${c.count === 1 ? '' : 's'}` : ''}`, pfp: c.with?.pfp || null };
  if (!await agreedTo(who, 'move', gone, me)) return false;
  await goAs(me);
  openCall(who, null, false, { ringid: c.ringid, me, opener });
  return true;
}
// A call this page is on went to another of the person's devices (`to`: the Beetle it went to, maybe this one).
export function callMoved(ringid, device, to) { if (to !== oncall.client && ringid && calling?.ringid?.() === ringid && !calling.over()) calling.moved(device); }
export function ringsNow(list, of = account()) {
  const now = new Set(list.map((c) => c?.ringid).filter(Boolean));
  for (const r of [...ringing.values()]) if (r.of === of && !now.has(r.ringid)) r.drop();
  for (const c of list) ringIn(c, of);
}
// Only what is for one of these accounts goes on: the others aren't signed in here any more.
export function onlyFor(ids) { for (const r of [...ringing.values(), ...offers.values()]) if (!ids.includes(r.of)) r.drop(); }
