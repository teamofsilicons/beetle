// A file card's small picture, and its download: the shell's half. The chat draws them (`carded`
// in tab/tab.js) and asks for each through tabhost.js; see docs/open-natively.md, "Round 6".
//
// A preview is made only when its card nears the screen, costs as little as its kind allows, and is
// kept (the browser's Cache storage) under an address that changes when the file does:
//   a picture        the server's small one (`thumb`), else the picture itself drawn small
//   a video          one frame from near its start: the browser reads only what it needs
//   a PDF            Briefcase's own picture of it (`thumb`) when there is one, else its first page,
//                    drawn in the stage (a frame with no origin, as in the viewer) from only the
//                    parts of the file that page needs
//   text, a table    its first lines or cells (`peek`: the server reads only the file's first 4 KB)
// Anything else, anything too big, and anything that fails keeps its icon.

import { onSwitch } from './whose.js';
import { files, answerPart, warmKind, sparing, WARM_MOST } from './open/files.js';
import { FILES as SUITE } from './open/suite-files.js';

const SIDE = 144;                          // pixels a side; a card shows it at 40, sharp on any screen
const MOST = { image: 20e6, svg: 2e6, pdf: 150e6 };
const STORE = 'beetle-preview-1';
const enc = encodeURIComponent;

async function json(path) {
  let res;
  try { res = await fetch(path, { credentials: 'same-origin' }); } catch { throw new Error('Beetle could not be reached.'); }
  let data = null;
  try { data = await res.json(); } catch { /* not JSON */ }
  if (!res.ok) throw new Error(data?.error?.message || 'That didn’t work.');
  return data;
}
const cardOf = (link) => json(`/api/open/card?u=${enc(String(link || '').slice(0, 4000))}`);

// ---------- kept from one visit to the next ----------
const store = () => ('caches' in window ? caches.open(STORE).catch(() => null) : Promise.resolve(null));
async function kept(key) {
  try { const hit = await (await store())?.match(key); return hit ? await hit.blob() : null; } catch { return null; }
}
async function keep(key, blob) {
  try {
    const c = await store();
    if (!c) return;
    await c.put(key, new Response(blob, { headers: { 'Content-Type': blob.type || 'image/png' } }));
    const keys = await c.keys();
    if (keys.length > 400) for (const k of keys.slice(0, 100)) await c.delete(k);        // the oldest go
  } catch { /* storage is full or off: it is made again next time */ }
}

// ---------- drawing small ----------
const canvasOf = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });
const toBlob = (canvas) => new Promise((done) => { canvas.toBlob((b) => (b && b.type === 'image/webp' ? done(b) : canvas.toBlob(done, 'image/png')), 'image/webp', 0.82); });
// The middle square of a picture or a video frame (`top`: of a page, its top), drawn small.
function square(source, w, h, top = false) {
  if (!w || !h) return null;
  const s = Math.min(w, h);
  const side = Math.max(48, Math.min(SIDE, s));
  const canvas = canvasOf(side, side);
  const g = canvas.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, side, side);
  g.imageSmoothingQuality = 'high';
  g.drawImage(source, (w - s) / 2, top ? 0 : (h - s) / 2, s, s, 0, 0, side, side);
  return toBlob(canvas);
}
async function small(blob, top = false) {
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    return await square(img, img.naturalWidth, img.naturalHeight, top);
  } finally { URL.revokeObjectURL(url); }
}

function poster(src) {
  return new Promise((done) => {
    const v = document.createElement('video');
    let over = false;
    const end = (blob = null) => { if (over) return; over = true; clearTimeout(wait); v.removeAttribute('src'); try { v.load(); } catch { /* gone */ } done(blob); };
    const wait = setTimeout(end, 15000);
    v.muted = true;
    v.playsInline = true;
    v.preload = 'metadata';
    v.addEventListener('error', () => end());
    v.addEventListener('loadedmetadata', () => { try { v.currentTime = Math.min(1, (v.duration || 0) / 3) || 0.01; } catch { end(); } });
    v.addEventListener('seeked', async () => { try { end(await square(v, v.videoWidth, v.videoHeight)); } catch { end(); } });
    v.src = src;
  });
}

// How a text file begins, as a small page; a table, as a small grid.
function page(p) {
  const canvas = canvasOf(SIDE, SIDE);
  const g = canvas.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, SIDE, SIDE);
  g.textBaseline = 'middle';
  const rows = p.kind === 'table' && Array.isArray(p.rows) ? p.rows.slice(0, 6) : null;
  if (rows?.length) {
    const cols = Math.max(1, Math.min(3, Math.max(...rows.map((r) => r.length))));
    const w = (SIDE - 16) / cols;
    const h = (SIDE - 16) / 6;
    g.fillStyle = '#f1f1f4';
    g.fillRect(8, 8, SIDE - 16, h);
    g.strokeStyle = '#d8d8de';
    g.lineWidth = 1;
    for (let r = 0; r <= 6; r += 1) { g.beginPath(); g.moveTo(8, 8.5 + Math.round(r * h)); g.lineTo(SIDE - 8, 8.5 + Math.round(r * h)); g.stroke(); }
    for (let c = 0; c <= cols; c += 1) { g.beginPath(); g.moveTo(8.5 + Math.round(c * w), 8); g.lineTo(8.5 + Math.round(c * w), SIDE - 8); g.stroke(); }
    rows.forEach((row, r) => row.slice(0, cols).forEach((cell, c) => {
      g.save();
      g.beginPath();
      g.rect(10 + c * w, 8 + r * h, w - 4, h);
      g.clip();
      g.font = `${r === 0 ? '600 ' : ''}12px system-ui, sans-serif`;
      g.fillStyle = '#2c2c31';
      g.fillText(String(cell), 12 + c * w, 8 + r * h + h / 2 + 1);
      g.restore();
    }));
    return toBlob(canvas);
  }
  const lines = (Array.isArray(p.lines) ? p.lines : []).slice(0, 9);
  if (!lines.some((l) => String(l).trim())) return null;
  lines.forEach((line, i) => {
    const text = String(line);
    const head = /^#{1,6}\s/.test(text);
    g.font = `${head ? '700 ' : ''}12.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`;
    g.fillStyle = head ? '#18181b' : '#45454d';
    g.fillText(text.slice(0, 40), 10, 16 + i * 14.5);
  });
  return toBlob(canvas);
}

// ---------- a PDF's first page: drawn in the stage, never here ----------
let stage = null;                          // { frame, up, asks, n, idle }
function staged() {
  if (stage) return stage;
  const frame = document.createElement('iframe');
  frame.setAttribute('sandbox', 'allow-scripts');
  frame.setAttribute('referrerpolicy', 'no-referrer');
  frame.setAttribute('aria-hidden', 'true');
  frame.tabIndex = -1;
  frame.style.cssText = 'position:fixed;left:0;bottom:0;width:2px;height:2px;border:0;opacity:0;pointer-events:none';
  const mine = { frame, asks: new Map(), loads: new Map(), n: 0, idle: 0 };
  mine.want = (ask, from, to) => { if (from >= 0 && to > from) mine.loads.get(ask)?.(from, to); };
  mine.up = new Promise((ok, no) => {
    const wait = setTimeout(() => no(new Error('slow')), 20000);
    mine.hear = (e) => {
      if (e.source !== frame.contentWindow || e.data?.beetleStage !== 1) return;
      if (e.data.type === 'ready') { clearTimeout(wait); ok(); }
      if (e.data.type === 'part') answerPart(frame, e.data);
      if (e.data.type === 'want') mine.want?.(e.data.ask, e.data.from, e.data.to);
      if (e.data.type === 'small') { const done = mine.asks.get(e.data.ask); mine.asks.delete(e.data.ask); done?.(e.data.failed || !(e.data.buffer instanceof ArrayBuffer) ? null : new Blob([e.data.buffer], { type: 'image/jpeg' })); }
    };
    window.addEventListener('message', mine.hear);
  });
  mine.up.catch(() => unstage());
  frame.src = '/open/stage.html';
  document.body.append(frame);
  stage = mine;
  return mine;
}
function unstage() {
  if (!stage) return;
  window.removeEventListener('message', stage.hear);
  for (const done of stage.asks.values()) done(null);
  stage.frame.remove();
  stage = null;
}
async function firstPage(load) {
  const s = staged();
  await s.up;
  clearTimeout(s.idle);
  const ask = ++s.n;
  const blob = await new Promise((done) => {
    s.asks.set(ask, done);
    setTimeout(() => { if (s.asks.delete(ask)) done(null); }, 30000);
    const say = (msg, more = []) => s.frame.contentWindow?.postMessage({ beetleStage: 1, ask, ...msg }, '*', more);
    s.loads.set(ask, (from, to) => load.range(from, to).then((part) => { const buffer = part.slice().buffer; say({ type: 'bytes', from, buffer }, [buffer]); }, () => { if (s.asks.delete(ask)) done(null); }));
    say({ type: 'small', file: { kind: 'pdf' }, feed: { length: load.total, whole: false }, width: 220 });
  });
  s.loads.delete(ask);
  // The frame, and pdf.js in it, go once no card has asked for a while.
  s.idle = setTimeout(() => { if (stage === s && !s.asks.size) unstage(); }, 60000);
  return blob ? small(blob, true) : null;
}

// ---------- which of these a file gets ----------
async function draw(c) {
  const f = c.file;
  const size = Number.isFinite(c.size) ? c.size : null;
  // The picture the service has of it, of whatever kind it is.
  if (c.thumb && !/\.svg$/i.test(f.name || '')) {
    const res = await fetch(c.thumb, { credentials: 'same-origin' }).catch(() => null);
    if (res?.ok) { const made = await small(await res.blob(), f.kind !== 'image' && f.kind !== 'video').catch(() => null); if (made) return made; }
  }
  if (f.kind === 'image') {
    const svg = /\.svg$/i.test(f.name || '');
    if (size === null || size > (svg ? MOST.svg : MOST.image)) return null;
    const buffer = await files.get(f.src, { size, most: svg ? MOST.svg : MOST.image }).all();
    // A drawing is only ever shown as a picture, which runs nothing in it.
    return small(new Blob([buffer], { type: svg ? 'image/svg+xml' : f.mime && /^image\//.test(f.mime) ? f.mime : 'image/png' }));
  }
  if (f.kind === 'video') return poster(f.src);
  if (f.kind === 'pdf') return size && size <= MOST.pdf ? firstPage(files.get(f.src, { size, most: MOST.pdf })) : null;
  if (c.peek) return page(await json(c.peek));
  return null;
}

const made = new Map();                    // link -> its picture, or null, while this page lives
onSwitch(() => made.clear());
// The small picture for the card of `link` (a Briefcase file), as a Blob; null when it has none.
export function cardPreview(link) {
  const key = String(link || '');
  if (!made.has(key)) {
    const work = (async () => {
      const c = await cardOf(key);
      if (c?.kind !== 'briefcase' || !c.file || c.needs || c.missing) return null;
      const at = `/__preview/${enc(c.thumb || c.peek || `${c.file.src}&v=${c.size}.${c.entry?.updated || ''}`)}`;
      const had = await kept(at);
      if (had) return had;
      const blob = await draw(c);
      if (blob) keep(at, blob);
      return blob || null;
    })().catch(() => null);
    made.set(key, work);
    // What failed may work later (a sign-in, a file that came back): asked again after a while.
    work.then((b) => { if (!b) setTimeout(() => made.delete(key), 120000); });
  }
  return made.get(key);
}

// A pointer rests on the card of `link`: what opens it, and the file itself when it isn't big, are
// fetched now, so the press finds them here. Only a Briefcase file, and nothing on a connection
// that is paid for by the byte.
let warming = 0;
export async function cardWarm(link) {
  if (sparing() || warming >= 2) return;
  // Write and Calc: their front end is the slow part of opening one the first time.
  const app = /^https:\/\/(write|calc)\./.exec(link)?.[1];
  if (app && SUITE[app]) { for (const href of Object.values(SUITE[app])) if (!document.querySelector(`link[href="${href}"]`)) document.head.append(Object.assign(document.createElement('link'), { rel: 'prefetch', href })); return; }
  const c = await cardOf(link).catch(() => null);
  if (c?.kind !== 'briefcase' || !c.file || c.needs || c.missing || c.access) return;
  warmKind(c.file.kind);
  if (c.size && c.size <= WARM_MOST && !['video', 'audio', 'unknown'].includes(c.file.kind)) { warming += 1; files.warm(c.file.src, { size: c.size }).finally(() => { warming -= 1; }); }
}

function hand(url, name) {
  const a = Object.assign(document.createElement('a'), { href: url, download: name || '' });
  document.body.append(a);
  a.click();
  a.remove();
}
// Downloads what the card of `link` is for. Resolves once the file is saved or, for a big one,
// once the browser has taken the download over; rejects with words to show when it can't be had.
export async function cardSave(link) {
  const c = await cardOf(link);
  if (!c?.download || c.missing) throw new Error(c?.missing ? 'That file isn’t there any more, or it wasn’t shared with you.' : 'Beetle can’t download that.');
  // Opened a moment ago: it is here already.
  const had = c.file?.src && files.had(c.file.src);
  if (had) {
    const url = URL.createObjectURL(new Blob([had.buf], { type: 'application/octet-stream' }));
    hand(url, c.file.name || c.title || 'file');
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    return true;
  }
  let res;
  try { res = await fetch(c.download, { credentials: 'same-origin' }); } catch { throw new Error('Beetle could not be reached.'); }
  if (!res.ok) {
    let data = null;
    try { data = await res.json(); } catch { /* not JSON */ }
    throw new Error(data?.error?.message || 'That didn’t download.');
  }
  const total = Number(res.headers.get('content-length')) || 0;
  const name = c.file?.name || c.title || 'file';
  // A big file, or one of unknown size, is the browser's own download: it shows its progress.
  if (!total || total > 80e6) { res.body?.cancel().catch(() => {}); hand(c.download, name); return true; }
  const url = URL.createObjectURL(await res.blob());
  hand(url, name);
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  return true;
}
