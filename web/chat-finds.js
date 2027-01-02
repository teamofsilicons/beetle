// Finding things again in a chat: what was shared in it, what was said, what is pinned. Each is a
// dialog on Beetle's own page and resolves with the id of a message to go to, or undefined. `base`
// is the chat's address on Beetle ("/api/chats/<id>" or "/api/silicons/<handle>").
import { api, h, icon, modal, spinner, debounce, toast, when, menu } from './ui.js';
import { cardSave } from './preview.js';

const enc = encodeURIComponent;
const gone = (node) => !node.isConnected || !!node.closest('.modal-back.closing');
const saying = (e) => (e?.hint ? `${e.message} ${e.hint}` : e?.message || String(e));

// ---------- small words ----------
const MENTION = /(^|[\s(>])@((?:c|si):[a-z0-9](?:[a-z0-9_.-]*[a-z0-9_])?)(?![\p{L}\p{N}_])/gu;
// A message as one plain line: Markdown's marks gone, a mention as the name it shows in the chat.
export function plainLine(text, named = () => '') {
  return String(text || '').replace(/```[\w-]*\n?/g, ' ').replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/(^|\s)(#{1,6}|>|[-*+])\s+/g, '$1')
    .replace(/(\*\*|__|~~|`)/g, '').replace(MENTION, (m, pre, id) => `${pre}@${named(id) || id}`).replace(/\s+/g, ' ').trim();
}
const KIND = { image: 'Photo', gif: 'GIF', video: 'Video', audio: 'Audio', link: 'Link' };
const lineOf = (e) => {
  const words = plainLine(e.text);
  if (words) return words;
  const a = e.attachments?.[0];
  return a ? (a.voice ? 'Voice note' : a.sticker ? a.name : a.kind === 'file' ? a.name || 'File' : KIND[a.kind] || a.name || 'File') : '';
};
const whoOf = (e, title) => (e.role === 'user' ? 'You' : e.from?.name || title || 'Someone');
const sizeOf = (n) => (!n ? '' : n < 1e6 ? `${Math.max(1, Math.round(n / 1000))} KB` : n < 1e9 ? `${(n / 1e6).toFixed(n < 1e7 ? 1 : 0)} MB` : `${(n / 1e9).toFixed(1)} GB`);
const mmss = (s) => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.floor(Math.max(0, s) % 60)).padStart(2, '0')}`;
function monthOf(iso) {
  const d = new Date(iso);
  const now = new Date();
  if (Number.isNaN(d.getTime())) return '';
  if (d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth()) return 'This month';
  return d.toLocaleDateString([], { month: 'long', ...(d.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }) });
}
// `words` with what was looked for marked in it, begun near the first place it was found.
export function marked(words, q) {
  const low = words.toLowerCase();
  const need = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const first = need.map((w) => low.indexOf(w)).filter((i) => i >= 0).sort((a, b) => a - b)[0] ?? 0;
  const from = first > 36 ? words.lastIndexOf(' ', first - 20) + 1 : 0;
  const shown = `${from ? '… ' : ''}${words.slice(from, from + 220)}`;
  if (!need.length) return [shown];
  const at = new RegExp(`(${need.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'gi');
  return shown.split(at).map((part, i) => (i % 2 ? h('mark', {}, part) : part));
}

// ---------- a list that reads on by itself ----------
// `read(before)` answers { items, older }; `add(items)` draws them. More is read as its end nears.
// A page that failed says so with a way to ask again.
function paged(scroller, read, add, none) {
  const end = h('div', { class: 'finds-end' });
  let older = null;
  let going = false;
  let shown = 0;
  let turn = 0;
  const near = new IntersectionObserver((seen) => { if (seen.some((x) => x.isIntersecting) && older) more(); }, { root: scroller, rootMargin: '240px' });
  near.observe(end);
  async function more(first = false) {
    if (going) return;
    going = true;
    const mine = turn;
    const wait = setTimeout(() => { if (mine === turn) end.replaceChildren(spinner()); }, first ? 160 : 0);
    let got = null;
    let problem = null;
    try { got = await read(first ? '' : older); } catch (e) { problem = e; }
    clearTimeout(wait);
    if (mine !== turn) return;
    going = false;
    if (gone(end)) { near.disconnect(); return; }
    if (problem) {
      end.replaceChildren(h('div', { class: 'finds-problem', role: 'alert' }, h('span', {}, saying(problem)), h('button', { class: 'btn sm', type: 'button', onclick: () => { end.replaceChildren(); more(first); } }, 'Try again')));
      return;
    }
    end.replaceChildren();
    older = got.older || null;
    shown += add(got.items || []) ?? (got.items || []).length;
    if (!shown && !older) end.replaceChildren(h('div', { class: 'finds-none' }, none()));
    else if (older) { near.unobserve(end); near.observe(end); }     // still in sight: it reads on
  }
  return { end, start() { turn += 1; going = false; shown = 0; older = null; end.replaceChildren(); more(true); }, stop() { turn += 1; near.disconnect(); } };
}

// ---------- sound, played where it is ----------
let sounding = null;
const quietAll = () => { sounding?.pause(); sounding = null; };
export { quietAll as quiet };
export function player(src, seconds = 0) {
  let audio = null;
  const play = h('button', { class: 'finds-play', type: 'button', 'aria-label': 'Play' }, icon('play', 'fill'));
  const time = h('span', { class: 'finds-time' }, seconds ? mmss(seconds) : '');
  const line = h('input', { type: 'range', class: 'finds-line', min: '0', max: '1000', value: '0', step: '1', 'aria-label': 'Position', disabled: true });
  const draw = () => {
    const on = !!audio && !audio.paused;
    play.replaceChildren(icon(on ? 'pause' : 'play', 'fill'));
    play.setAttribute('aria-label', on ? 'Pause' : 'Play');
    const total = Number.isFinite(audio?.duration) ? audio.duration : seconds;
    const at = audio?.currentTime || 0;
    line.value = String(total ? Math.round((at / total) * 1000) : 0);
    line.style.setProperty('--at', `${total ? (at / total) * 100 : 0}%`);
    time.textContent = total || at ? mmss(at || total) : '';
  };
  const load = () => {
    if (audio) return;
    audio = new Audio(src);
    for (const t of ['play', 'pause', 'timeupdate', 'loadedmetadata', 'ended']) audio.addEventListener(t, draw);
    audio.addEventListener('playing', () => { play.classList.remove('busy'); line.disabled = false; });
    audio.addEventListener('error', () => { play.classList.remove('busy'); play.disabled = true; time.textContent = 'Can’t be played'; });
  };
  play.addEventListener('click', () => {
    load();
    if (!audio.paused) { audio.pause(); return; }
    if (sounding && sounding !== audio) sounding.pause();
    sounding = audio;
    play.classList.add('busy');
    audio.play().catch(() => play.classList.remove('busy'));
  });
  line.addEventListener('input', () => { if (audio && Number.isFinite(audio.duration)) audio.currentTime = (Number(line.value) / 1000) * audio.duration; });
  // Played from there, in seconds.
  const from = (at) => {
    load();
    const go = () => { audio.currentTime = at; if (audio.paused) play.click(); };
    if (audio.readyState > 0) go(); else { audio.addEventListener('loadedmetadata', go, { once: true }); audio.load(); }
  };
  return { play, line, time, from };
}

// ---------- what was shared ----------
const thumbOf = (link) => `/api/open/thumb?u=${enc(link)}`;
const FILE_ICON = [[/^audio\//, 'music-notes'], [/^video\//, 'video-camera'], [/^image\//, 'image'], [/pdf$/, 'file-pdf'], [/zip|compress|tar/, 'file-zip'], [/csv|sheet|excel/, 'file-xls'], [/word|markdown|^text\//, 'file-text'], [/present|powerpoint/, 'presentation-chart']];
const iconFor = (a) => (FILE_ICON.find(([re]) => re.test(a.mime || '')) || [, 'file'])[1];
// A picture of a file: Briefcase's own preview of it, else (for a picture) the file, else its icon.
function pictureOf(a, sources = [a.link ? thumbOf(a.link) : '', a.kind === 'image' ? a.url : '', a.kind === 'gif' ? a.preview || a.url : '']) {
  const box = h('span', { class: 'finds-pic' }, icon(a.icon || iconFor(a)));
  const left = sources.filter(Boolean);
  const next = () => {
    const src = left.shift();
    if (!src) return;
    const img = h('img', { src, alt: '', loading: 'lazy', decoding: 'async', referrerpolicy: 'no-referrer' });
    img.addEventListener('load', () => { if (img.naturalWidth > 1) box.classList.add('has'); });
    img.addEventListener('error', () => { img.remove(); next(); });
    box.append(img);
  };
  next();
  return box;
}
const URLS = /\bhttps?:\/\/[^\s<>"'`]+/gi;
// The links a message carries, once each, without what only ends its sentence.
export function linksOf(e) {
  const out = [];
  for (let [u] of String(e.text || '').matchAll(URLS)) {
    u = u.replace(/[.,:;!?*_~…]+$/, '');
    while (/[)\]}]$/.test(u) && u.split(/[([{]/).length < u.split(/[)\]}]/).length) u = u.slice(0, -1);
    try { if (new URL(u) && !out.includes(u)) out.push(u); } catch { /* not an address after all */ }
  }
  for (const a of e.attachments || []) if (a.kind === 'link' && a.url && !out.includes(a.url)) out.push(a.url);
  return out;
}
const SHARED = [['all', 'All'], ['files', 'Files'], ['links', 'Links'], ['audio', 'Audio']];
const NONE = { all: 'Nothing shared yet', files: 'No files yet', links: 'No links yet', audio: 'No audio yet' };

// `open(what)` opens a link or a file inside Beetle, as a press on it in the chat does.
export function sharedDialog({ base, title = '', kind = 'all', open }) {
  let list = null;
  return modal({
    title: 'Shared', top: true,
    body: (close) => {
      const box = h('div', { class: 'finds-list', tabindex: '-1' });
      const pills = h('div', { class: 'finds-pills', role: 'tablist', 'aria-label': 'What was shared' }, SHARED.map(([value, label]) => h('button', { class: 'side-filter-pill', type: 'button', role: 'tab', 'data-kind': value, onclick: () => show(value) }, label)));
      const opens = (what) => { close(undefined); quietAll(); if (!open?.(what) && typeof what === 'string') window.open(what, '_blank', 'noopener,noreferrer'); };
      const openFile = (a) => opens(a.link || (/^\/api\/media/.test(a.url || '') ? { media: a.url, name: a.name || '', mime: a.mime || '', size: Number(a.size) || 0 } : a.url));
      const jump = (e) => h('button', { class: 'btn ghost icon sm finds-jump', type: 'button', title: 'Show in chat', 'aria-label': 'Show in chat', onclick: (ev) => { ev.stopPropagation(); close(e.id); } }, icon('chat-circle-dots'));
      const about = (e, a) => [whoOf(e, title), when(e.at), sizeOf(a?.size)].filter(Boolean).join(' · ');
      const more = (e, a) => (ev) => {
        ev.preventDefault();
        menu({ x: ev.clientX, y: ev.clientY }, [
          { label: 'Open', icon: 'arrow-square-out', run: () => openFile(a) },
          { label: 'Show in chat', icon: 'chat-circle-dots', run: () => close(e.id) },
          a.link ? { label: 'Download', icon: 'download-simple', run: () => cardSave(a.link).catch((err) => toast(saying(err), 'bad')) } : null,
        ].filter(Boolean));
      };
      const tile = (e, a) => h('div', { class: 'finds-tile', oncontextmenu: more(e, a) },
        h('button', { class: 'finds-open', type: 'button', title: `${a.name || KIND[a.kind]} · ${about(e, a)}`, 'aria-label': `Open ${a.name || KIND[a.kind]}, from ${whoOf(e, title)}`, onclick: () => openFile(a) },
          pictureOf(a), a.kind === 'video' ? h('span', { class: 'finds-badge' }, icon('play', 'fill')) : null), jump(e));
      const fileRow = (e, a) => h('div', { class: 'finds-row', oncontextmenu: more(e, a) },
        h('button', { class: 'finds-open', type: 'button', onclick: () => openFile(a) }, pictureOf(a),
          h('span', { class: 'finds-words' }, h('b', {}, a.name || 'File'), h('small', {}, about(e, a)))), jump(e));
      const soundRow = (e, a) => {
        const p = player(a.url, (a.duration || 0) / 1000);
        return h('div', { class: 'finds-row sound' }, p.play, h('span', { class: 'finds-words' }, h('b', {}, a.voice ? 'Voice note' : a.name || 'Audio'), h('span', { class: 'finds-track' }, p.line, p.time), h('small', {}, about(e, a))), jump(e));
      };
      // A link reads as its address first; what Beetle knows of it (a name, a preview) comes after.
      const linkRow = (e, url) => {
        const u = new URL(url);
        const name = h('b', {}, u.hostname.replace(/^www\./, ''));
        const sub = h('small', {}, `${(u.pathname + u.search).replace(/\/$/, '') || '/'} · ${whoOf(e, title)} · ${when(e.at)}`);
        const pic = h('span', { class: 'finds-pic' }, icon('link-simple'));
        const row = h('div', { class: 'finds-row' }, h('button', { class: 'finds-open', type: 'button', title: url, onclick: () => opens(url) }, pic, h('span', { class: 'finds-words' }, name, sub)), jump(e));
        api(`/api/open/card?u=${enc(url)}`).then((c) => {
          if (gone(row) || !c || c.kind === 'page') return;
          if (c.title) name.textContent = c.title;
          sub.textContent = [c.site || u.hostname, whoOf(e, title), when(e.at)].filter(Boolean).join(' · ');
          pic.replaceWith(pictureOf({ icon: c.icon || 'link-simple' }, [c.thumb || '']));
        }, () => {});
        return row;
      };
      let now = '';
      let month = null;                                      // the part being filled: { name, grid, rows }
      const part = (iso) => {
        const name = monthOf(iso);
        if (month?.name === name) return month;
        month = { name, grid: h('div', { class: 'finds-grid' }), rows: h('div', { class: 'finds-rows' }) };
        list.end.before(h('section', { class: 'finds-part' }, name ? h('h3', { class: 'finds-head' }, name) : null, month.grid, month.rows));
        return month;
      };
      function add(items) {
        let n = 0;
        for (const e of items) {
          const to = part(e.at);
          for (const a of e.attachments || []) {
            if (a.kind === 'link') continue;
            if (now === 'links' || (now === 'audio' && a.kind !== 'audio')) continue;
            if (['image', 'gif', 'video'].includes(a.kind)) to.grid.append(tile(e, a));
            else to.rows.append(a.kind === 'audio' ? soundRow(e, a) : fileRow(e, a));
            n += 1;
          }
          if (now === 'all' || now === 'links') for (const url of linksOf(e)) { to.rows.append(linkRow(e, url)); n += 1; }
        }
        return n;
      }
      list = paged(box, (before) => api(`${base}/chat/shared?kind=${now}${before ? `&before=${enc(before)}` : ''}`), add, () => NONE[now]);
      function show(value) {
        if (value === now) return;
        now = value;
        month = null;
        quietAll();
        for (const b of pills.children) { b.setAttribute('aria-selected', String(b.dataset.kind === now)); b.setAttribute('aria-pressed', String(b.dataset.kind === now)); }
        box.replaceChildren(list.end);
        box.scrollTop = 0;
        queueMicrotask(() => list.start());
      }
      show(kind);
      return h('div', { class: 'finds' }, pills, box);
    },
  }).finally(() => { list?.stop(); quietAll(); });
}

// ---------- what was said ----------
const saidRow = (e, title, words, onpick) => h('button', { class: 'finds-said', type: 'button', 'data-id': e.id, onclick: onpick },
  h('span', { class: 'finds-said-top' }, h('b', {}, whoOf(e, title)), h('time', {}, when(e.at))), h('span', { class: 'finds-said-text', dir: 'auto' }, words));

export function searchDialog({ base, title = '', q: first = '' }) {
  let list = null;
  return modal({
    title: title ? `Search ${title}` : 'Search', top: true,
    body: (close) => {
      const box = h('div', { class: 'finds-list' });
      const input = h('input', { class: 'input', type: 'search', placeholder: 'Words from a message', 'aria-label': 'Search messages', autocomplete: 'off', enterkeyhint: 'search', maxlength: '200', value: first });
      let q = '';
      list = paged(box, (before) => api(`${base}/chat/search?q=${enc(q)}${before ? `&before=${enc(before)}` : ''}`), (items) => {
        list.end.before(...items.map((e) => saidRow(e, title, marked(lineOf(e), q), () => close(e.id))));
        return items.length;
      }, () => `Nothing with “${q}”`);
      const run = () => {
        const next = input.value.trim();
        if (next === q) return;
        q = next;
        box.replaceChildren(list.end);
        if (q) list.start(); else list.end.replaceChildren();
      };
      input.addEventListener('input', debounce(run, 220));
      input.addEventListener('keydown', (e) => {
        if (e.isComposing) return;
        if (e.key === 'ArrowDown') { e.preventDefault(); box.querySelector('.finds-said')?.focus(); }
        if (e.key === 'Enter') { e.preventDefault(); run(); box.querySelector('.finds-said')?.click(); }
      });
      box.addEventListener('keydown', (e) => {
        if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
        e.preventDefault();
        const to = e.key === 'ArrowDown' ? e.target.nextElementSibling : e.target.previousElementSibling;
        if (to?.matches('.finds-said')) to.focus(); else if (e.key === 'ArrowUp') input.focus();
      });
      if (first) queueMicrotask(run);
      return h('div', { class: 'finds' }, input, box);
    },
  }).finally(() => list?.stop());
}

// ---------- what is pinned ----------
// `unpin(entry)` takes one off for everyone; the row goes at once, and comes back if it did not work.
export function pinsDialog({ base, title = '', unpin }) {
  let list = null;
  return modal({
    title: 'Pinned messages', top: true,
    body: (close) => {
      const box = h('div', { class: 'finds-list short' });
      const row = (e) => {
        const off = h('button', { class: 'btn ghost icon sm finds-jump', type: 'button', title: 'Unpin for everyone', 'aria-label': 'Unpin for everyone' }, icon('push-pin-slash'));
        const node = h('div', { class: 'finds-row said' }, saidRow(e, title, lineOf(e), () => close(e.id)), off);
        off.addEventListener('click', () => {
          const next = node.nextSibling;
          node.remove();
          if (!box.querySelector('.finds-row')) list.end.replaceChildren(h('div', { class: 'finds-none' }, 'Nothing pinned'));
          Promise.resolve(unpin(e)).catch((err) => {
            if (!gone(box)) { list.end.querySelector('.finds-none')?.remove(); box.insertBefore(node, next); }
            toast(saying(err), 'bad', { action: { label: 'Try again', run: () => off.click() } });
          });
        });
        return node;
      };
      list = paged(box, (before) => api(`${base}/chat/pins${before ? `?before=${enc(before)}` : ''}`), (items) => { list.end.before(...items.map(row)); return items.length; }, () => 'Nothing pinned');
      box.append(list.end);
      queueMicrotask(() => list.start());
      return h('div', { class: 'finds' }, box);
    },
  }).finally(() => list?.stop());
}
