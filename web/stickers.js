// Stickers of the carbon's own: making one from a picture, and a pack's page (its stickers, who made
// it, and what may be done with it). Both are dialogs on Beetle's own page: a chat's frame only asks
// for them, so the code of a silicon's own interface can't make, change or delete a pack by itself.
import { api, h, icon, field, modal, confirmBox, toast, oops, spinner } from './ui.js';

const SIDE = 400;                                        // a sticker's picture, in pixels; it is shown at 160 points
const LARGEST = 1024;                                    // what a picture is brought down to before it is worked on
const BIGGEST = 4;                                       // how far it can be zoomed in, from the whole of it
const USUAL = ['😀', '😂', '😍', '👍', '❤️', '🎉', '😢', '😡', '🔥', '🙏', '👋', '😴'];

// ---------- the picture ----------

// Takes a plain background out of `px` ({ data, width, height }, as a canvas gives them): what runs in
// from the edges in the edges' own colour becomes clear, and the line around what is left soft.
// Answers false, and changes nothing, when the edges are not of one colour or clear already.
// The Windows and Android apps do the same (PlainBackground.cs, PlainBackground.kt); Apple's can
// tell what the picture is of by themselves.
export function clearBackground({ data, width: w, height: h }) {
  const edge = [];
  for (let x = 0; x < w; x += 1) edge.push(x, (h - 1) * w + x);
  for (let y = 1; y < h - 1; y += 1) edge.push(y * w, y * w + w - 1);
  if (edge.filter((i) => data[i * 4 + 3] < 128).length > edge.length / 5) return false;
  const middle = [0, 1, 2].map((c) => edge.map((i) => data[i * 4 + c]).sort((a, b) => a - b)[edge.length >> 1]);
  const off = (i) => Math.hypot(data[i * 4] - middle[0], data[i * 4 + 1] - middle[1], data[i * 4 + 2] - middle[2]);
  const todo = edge.filter((i) => off(i) < 48);
  if (todo.length < edge.length * 0.6) return false;
  const gone = new Uint8Array(w * h);
  for (const i of todo) gone[i] = 1;
  while (todo.length) {
    const i = todo.pop();
    const x = i % w;
    for (const n of [x ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) if (n >= 0 && n < w * h && !gone[n] && off(n) < 48) { gone[n] = 1; todo.push(n); }
  }
  for (let i = 0; i < w * h; i += 1) {
    if (gone[i]) { data[i * 4 + 3] = 0; continue; }
    const x = i % w;
    if ((x && gone[i - 1]) || (x < w - 1 && gone[i + 1]) || gone[i - w] || gone[i + w]) data[i * 4 + 3] = Math.min(data[i * 4 + 3], Math.round(Math.min(1, off(i) / 120) * 255));
  }
  return true;
}
// The part of it that is not clear: { x, y, w, h }.
export function inkOf({ data, width, height }) {
  let [l, t, r, b] = [width, height, -1, -1];
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) if (data[(y * width + x) * 4 + 3] > 16) { l = Math.min(l, x); r = Math.max(r, x); t = Math.min(t, y); b = Math.max(b, y); }
  return r < 0 ? { x: 0, y: 0, w: width, h: height } : { x: l, y: t, w: r - l + 1, h: b - t + 1 };
}

const canvasOf = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });
async function open(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const by = Math.min(1, LARGEST / Math.max(img.naturalWidth, img.naturalHeight));
    const c = canvasOf(Math.max(1, Math.round(img.naturalWidth * by)), Math.max(1, Math.round(img.naturalHeight * by)));
    c.getContext('2d', { willReadFrequently: true }).drawImage(img, 0, 0, c.width, c.height);
    return c;
  } catch { throw new Error('That picture can’t be read. Try a PNG or a JPEG.'); } finally { URL.revokeObjectURL(url); }
}
const pixels = (c) => c.getContext('2d').getImageData(0, 0, c.width, c.height);

// ---------- one sticker ----------

const art = (s, cls = '') => {
  const img = h('img', { class: cls, src: s.url, alt: s.emoji || 'Sticker', referrerpolicy: 'no-referrer', decoding: 'async', draggable: 'false' });
  img.addEventListener('error', () => img.replaceWith(h('span', {}, s.emoji || '?')), { once: true });
  return img;
};

// Makes a sticker and resolves with its pack, or undefined. `into`: the pack it is for; without one
// it is asked. `search(words, count)` finds emoji, as the emoji picker does.
export async function stickerDialog({ into = null, search = async () => [] } = {}) {
  let mine = [];
  if (!into) { try { mine = (await api('/api/stickers')).items.filter((p) => p.mine); } catch (e) { oops(e); return undefined; } }
  let whole = null;                                      // the picture as it came, and with its background out
  let cut = null;
  let now = null;                                        // what is drawn: one of the two, and the part that counts
  let zoom = 1;
  let at = { x: 0, y: 0 };                               // the middle of the square, from the middle of that part
  let emoji = '';
  let once = crypto.randomUUID();                        // one sticker, however often sending it is tried

  const stage = Object.assign(canvasOf(SIDE, SIDE), { className: 'stk-stage', tabIndex: 0 });
  stage.setAttribute('role', 'img');
  stage.setAttribute('aria-label', 'Your sticker. Drag to move it, arrow keys too.');
  const pick = h('input', { type: 'file', accept: 'image/*', hidden: true, onchange: () => { if (pick.files[0]) take(pick.files[0]); pick.value = ''; } });
  const empty = h('button', { class: 'stk-empty', type: 'button', onclick: () => pick.click() }, icon('image'), h('b', {}, 'Choose a picture'), h('span', {}, 'or drop one here, or paste it'));
  const size = h('input', { type: 'range', class: 'stk-size', min: '1', max: String(BIGGEST), step: '0.01', value: '1', 'aria-label': 'Size', oninput: () => { zoom = Number(size.value); draw(); } });
  const clear = h('input', { type: 'checkbox', role: 'switch', onchange: () => { now = partOf(clear.checked ? cut : whole); settle(); } });
  const why = h('span', { class: 'field-hint' });
  const tools = h('div', { class: 'stk-tools', hidden: true },
    h('div', { class: 'stk-sizes' }, icon('minus'), size, icon('plus'), h('button', { class: 'btn sm', type: 'button', onclick: () => pick.click() }, 'Another picture')),
    h('label', { class: 'stk-clear' }, h('span', {}, h('b', {}, 'Take out the background'), why), h('span', { class: 'switch' }, clear, h('i', {}))));

  const partOf = (c) => ({ c, ...(c === cut ? inkOf(pixels(c)) : { x: 0, y: 0, w: c.width, h: c.height }) });
  const unit = () => SIDE / Math.max(now.w, now.h);      // at zoom 1 all of it is in the square
  function draw() {
    const g = stage.getContext('2d');
    g.clearRect(0, 0, SIDE, SIDE);
    if (!now) return;
    const by = unit() * zoom;
    // Some of it always stays in the square.
    const far = (long) => (long * by) / 2 + SIDE / 2 - 40;
    at = { x: Math.max(-far(now.w), Math.min(far(now.w), at.x)), y: Math.max(-far(now.h), Math.min(far(now.h), at.y)) };
    g.imageSmoothingQuality = 'high';
    g.drawImage(now.c, SIDE / 2 + at.x - (now.x + now.w / 2) * by, SIDE / 2 + at.y - (now.y + now.h / 2) * by, now.c.width * by, now.c.height * by);
  }
  // A cut-out is shown whole; a photo fills the square.
  function settle() {
    zoom = now.c === cut ? 1 : Math.min(BIGGEST, Math.max(now.w, now.h) / Math.min(now.w, now.h));
    at = { x: 0, y: 0 };
    size.value = String(zoom);
    draw();
  }
  async function take(file) {
    try { whole = await open(file); } catch (e) { toast(e.message); return; }
    once = crypto.randomUUID();
    const px = pixels(whole);
    const clean = clearBackground(px);
    cut = clean ? canvasOf(whole.width, whole.height) : null;
    cut?.getContext('2d').putImageData(px, 0, 0);
    clear.checked = clean;
    clear.disabled = !clean;
    why.textContent = clean ? '' : 'Only a plain background can be taken out here.';
    now = partOf(cut || whole);
    empty.hidden = true;
    stage.hidden = tools.hidden = false;
    settle();
    stage.focus({ preventScroll: true });
  }
  stage.hidden = true;
  let from = null;
  stage.addEventListener('pointerdown', (e) => { stage.setPointerCapture(e.pointerId); from = { x: e.clientX, y: e.clientY, at }; });
  stage.addEventListener('pointermove', (e) => { if (!from) return; const by = SIDE / stage.clientWidth; at = { x: from.at.x + (e.clientX - from.x) * by, y: from.at.y + (e.clientY - from.y) * by }; draw(); });
  for (const end of ['pointerup', 'pointercancel']) stage.addEventListener(end, () => { from = null; });
  stage.addEventListener('wheel', (e) => { e.preventDefault(); zoom = Math.max(1, Math.min(BIGGEST, zoom * Math.exp(-e.deltaY / 400))); size.value = String(zoom); draw(); }, { passive: false });
  stage.addEventListener('keydown', (e) => {
    const go = { ArrowLeft: [-8, 0], ArrowRight: [8, 0], ArrowUp: [0, -8], ArrowDown: [0, 8] }[e.key];
    if (go) { e.preventDefault(); at = { x: at.x + go[0], y: at.y + go[1] }; draw(); }
  });

  const stands = h('span', { class: 'stk-stands', 'aria-hidden': 'true' });
  const row = h('div', { class: 'stk-emoji', role: 'group', 'aria-label': 'Emoji' });
  const chosen = (e) => { emoji = emoji === e ? '' : e; stands.textContent = emoji; for (const b of row.children) b.setAttribute('aria-pressed', String(b.textContent === emoji)); };
  const offer = (list) => row.replaceChildren(...list.map((e) => h('button', { type: 'button', 'aria-pressed': String(e === emoji), onclick: () => chosen(e) }, e)));
  const words = h('input', { class: 'input', type: 'search', placeholder: 'Happy, tired, yes…', 'aria-label': 'Find its emoji', oninput: async () => {
    const q = words.value.trim();
    const got = q ? (await search(q, 24).catch(() => [])).map((x) => x.emoji) : USUAL;
    if (q === words.value.trim()) offer(got);
  } });
  offer(USUAL);

  const NEW = 'new';
  const which = h('select', { class: 'select', 'aria-label': 'Pack', onchange: () => { name.hidden = which.value !== NEW; if (!name.hidden) name.focus(); } }, mine.map((p) => h('option', { value: p.id }, p.name)), h('option', { value: NEW }, 'A new pack'));
  const name = h('input', { class: 'input', placeholder: 'Name of the pack', 'aria-label': 'Name of the pack', maxlength: '64', hidden: mine.length > 0 });
  which.hidden = !mine.length;

  const body = h('div', { class: 'stk', ondragover: (e) => e.preventDefault(), ondrop: (e) => { e.preventDefault(); const f = [...e.dataTransfer.files].find((x) => x.type.startsWith('image/')); if (f) take(f); } },
    h('div', { class: 'stk-square' }, empty, stage), pick, tools,
    h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'What it stands for'), h('div', { class: 'stk-words' }, words, stands), row),
    into ? null : h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'Pack'), which, name));
  const pasted = (e) => { const f = [...(e.clipboardData?.files || [])].find((x) => x.type.startsWith('image/')); if (f) { e.preventDefault(); take(f); } };
  document.addEventListener('paste', pasted);
  const done = await modal({ title: into ? `New sticker in ${into.name}` : 'New sticker', body, actions: [{ label: 'Cancel' }, { label: 'Add sticker', kind: 'primary', run: async () => {
    if (!now) { toast('Choose a picture first.'); return false; }
    const id = into?.id || (which.value === NEW ? '' : which.value);
    if (!id && !name.value.trim()) { toast('Give the pack a name.'); name.focus(); return false; }
    // WebP is a third of the size; a browser that can't write it gives PNG.
    const blob = await new Promise((ok) => { stage.toBlob(ok, 'image/webp', 0.9); });
    const q = new URLSearchParams({ emoji, once, ...(id ? {} : { name: name.value }) });
    const { pack } = await api(`/api/sticker-packs${id ? `/${encodeURIComponent(id)}/stickers` : ''}?${q}`, { method: 'POST', body: blob });
    return pack;
  } }] });
  document.removeEventListener('paste', pasted);
  return done;
}

// ---------- a pack ----------

// Resolves, once closed, with { changed, pack }: the pack as it is then, null when it was deleted.
export async function packDialog(id, { search } = {}) {
  let pack = null;
  let changed = false;
  const at = `/api/sticker-packs/${encodeURIComponent(id)}`;
  const body = h('div', { class: 'stk' }, spinner());
  let close = () => {};
  const asked = async (go) => { try { pack = (await go()).pack; changed = true; draw(); } catch (e) { oops(e); } };

  function draw() {
    const several = pack.count > 1;
    const name = pack.mine
      ? h('input', { class: 'input', value: pack.name, 'aria-label': 'Name of the pack', maxlength: '64', onchange: () => { const to = name.value.trim(); if (to && to !== pack.name) asked(() => api(at, { method: 'PATCH', body: { name: to } })); else name.value = pack.name; }, onkeydown: (e) => { if (e.key === 'Enter') name.blur(); } })
      : h('b', { class: 'stk-name' }, pack.name);
    body.replaceChildren(
      h('div', { class: 'stk-head' }, name, h('span', { class: 'field-hint' }, [`${pack.count} ${several ? 'stickers' : 'sticker'}`, pack.mine ? 'made by you' : pack.by ? `by ${pack.by}` : 'by Silicon DM'].join(' · ')), pack.about ? h('p', {}, pack.about) : null),
      h('div', { class: 'stk-grid' },
        pack.mine ? h('button', { class: 'stk-add', type: 'button', onclick: async () => { const got = await stickerDialog({ into: pack, search }); if (got?.id) { pack = got; changed = true; draw(); } } }, icon('plus'), 'Add') : null,
        pack.stickers.map((s) => h('div', { class: 'stk-one' }, art(s), s.emoji ? h('span', { class: 'stk-of', 'aria-hidden': 'true' }, s.emoji) : null,
          // A pack keeps one sticker at least: the last goes with the pack.
          pack.mine && several ? h('button', { class: 'stk-out', type: 'button', title: 'Take it out', 'aria-label': `Take out ${s.emoji || 'this sticker'}`, onclick: () => asked(() => api(`${at}/stickers/${encodeURIComponent(s.id)}`, { method: 'DELETE' })) }, icon('x')) : null))),
      h('div', { class: 'stk-foot' }, pack.mine
        ? h('button', { class: 'btn danger', type: 'button', onclick: remove }, icon('trash'), 'Delete pack')
        : pack.added
          ? h('button', { class: 'btn', type: 'button', onclick: () => asked(async () => { await api(`/api/stickers/${encodeURIComponent(id)}`, { method: 'DELETE' }); return { pack: { ...pack, added: false } }; }) }, 'Take off my stickers')
          : h('button', { class: 'btn primary', type: 'button', onclick: () => asked(() => api(`/api/stickers/${encodeURIComponent(id)}`, { method: 'PUT' })) }, icon('plus'), 'Add to my stickers')));
  }
  async function remove() {
    if (!(await confirmBox({ title: `Delete ${pack.name}?`, text: 'Everybody who added it loses it too. Stickers already sent stay in their chats.', action: 'Delete pack', danger: true }))) return;
    try { await api(at, { method: 'DELETE' }); pack = null; changed = true; close(); } catch (e) { oops(e); }
  }
  const shut = modal({ title: 'Sticker pack', body: (done) => { close = done; return body; } });
  api(at).then((r) => { pack = r.pack; draw(); }, (e) => body.replaceChildren(h('p', { class: 'lead' }, e.status === 404 ? 'This pack is gone: whoever made it deleted it.' : e.message)));
  await shut;
  return { changed, pack };
}
