// What the pages about organizations are made of: a field for an id that can be free or taken, the picture of an
// organization with its square cut, the words on what an organization can see, and how an error is told.
import { api, h, icon, avatar, orgAvatar, modal, toast } from './ui.js';

export const saying = (e) => (e?.hint ? `${e.message} ${e.hint}` : e?.message || String(e));
export const bare = (id) => String(id || '').replace(/^(c|si):/, '');
// As Silicon Organizations has both an organization's id and a handle in it.
export const ID = /^[a-z0-9_-]{3,30}$/;
export const slug = (text) => String(text || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+/, '').slice(0, 30).replace(/-+$/, '');
export const faceOf = (p, size = 'sm') => avatar({ id: p.id, uuid: p.uuid, displayName: p.name || p.display_name || p.id, pfp: p.pfp || p.pfp_url || null, seed: p.seed }, size);
export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export const list = (words) => (words.length < 2 ? words[0] || '' : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`);

// "That didn't work", what the server said of it, and the way to do it again.
export const failed = (e, again) => h('div', { class: 'note bad org-failed', role: 'alert' }, h('div', { class: 'grow' }, h('b', {}, 'That didn’t work. '), saying(e)), again ? h('button', { class: 'btn sm', type: 'button', onclick: again }, 'Try again') : null);

// ---------- an id, while it is typed ----------

// `free(v)` asks whether it can be had: { available, why, ideas }. Asked 400 ms after the last key; an answer for older
// words is dropped. `say` is the line that stands there when nothing else has to be said. Without `free` only its letters
// are looked at.
export function idField({ label, value = '', hint = '', before = '', after = '', placeholder = '', fixed = false, free = null, onChange = () => {} }) {
  const input = h('input', { class: 'input', value, maxlength: '30', spellcheck: 'false', autocomplete: 'off', autocapitalize: 'none', placeholder, readonly: fixed });
  const say = h('span', { class: 'field-hint', 'aria-live': 'polite' });
  const node = h('div', { class: 'field id-field' }, h('label', {}, h('span', { class: 'field-label' }, label), h('div', { class: 'prefixed' }, before ? h('span', {}, before) : null, input, after ? h('span', { class: 'after' }, after) : null)), say);
  let ok = false;
  let turn = 0;
  let timer = 0;
  const tell = (tone, ...kids) => { say.className = `field-hint ${tone}`; say.replaceChildren(...kids); input.toggleAttribute('aria-invalid', false); if (tone === 'bad') input.setAttribute('aria-invalid', 'true'); };
  const settle = (yes) => { ok = yes; onChange(); };
  async function ask(v, mine) {
    let got;
    try { got = await free(v); } catch (e) {
      if (mine !== turn) return;
      if (e.status && e.status < 500 && e.status !== 429) { tell('bad', saying(e)); settle(false); return; }
      tell('', 'Couldn’t check. ', h('button', { class: 'link', type: 'button', onclick: () => look() }, 'Try again'));
      settle(false);
      return;
    }
    if (mine !== turn) return;
    if (got.available) { tell('good', `${v} is free. ${hint}`.trim()); settle(true); return; }
    const ideas = got.ideas || [];
    tell('bad', `${got.why || `${v} is taken.`} `, ideas.length ? h('span', { class: 'id-ideas' }, 'Free: ', ideas.map((x) => h('button', { class: 'link', type: 'button', onclick: () => { set(x); input.focus(); me.typed = true; } }, x))) : null);
    settle(false);
  }
  function look(at = 0) {
    clearTimeout(timer);
    turn += 1;
    const v = input.value;
    if (!v) { tell('', hint); settle(false); return; }
    if (!ID.test(v)) { tell(v.length < 3 ? '' : 'bad', 'Use 3 to 30 of a-z, 0-9, - and _.'); settle(false); return; }
    if (!free) { tell('', hint); settle(true); return; }
    tell('', 'Checking…');
    ok = false;
    onChange();
    const mine = turn;
    timer = setTimeout(() => ask(v, mine), at);
  }
  function set(v, { soon = 0 } = {}) { const to = String(v || '').toLowerCase(); if (to === input.value && (ok || fixed)) return; input.value = to; look(soon); }
  input.addEventListener('input', () => {
    me.typed = true;
    const clean = input.value.toLowerCase().replace(/^(c|si):/, '').replace(/\s/g, '-').replace(/[^a-z0-9_-]/g, '');
    if (clean !== input.value) { const at = input.selectionStart; input.value = clean; input.setSelectionRange(at, at); }
    look(400);
  });
  const me = { node, input, typed: false, get value() { return input.value; }, get ok() { return ok; }, set, look, focus: () => input.focus(), problem: (text) => { turn += 1; tell('bad', text); settle(false); input.focus(); } };
  if (fixed) { ok = true; tell('', hint); } else if (value) look(); else tell('', hint);
  return me;
}

// ---------- an organization's picture ----------

const PICTURES = ['image/png', 'image/jpeg', 'image/webp'];
const SIDE = 512;
const drawn = (img, x, y, side) => new Promise((done, no) => {
  const c = Object.assign(document.createElement('canvas'), { width: SIDE, height: SIDE });
  c.getContext('2d').drawImage(img, x, y, side, side, 0, 0, SIDE, SIDE);
  c.toBlob((b) => (b ? done(b) : no(new Error('That picture couldn’t be used.'))), 'image/png');
});
// The square that is used of a picture: it is moved under the frame by dragging or with the arrow keys, and made larger
// with the slider. Answers a PNG, or null when it was given up. One that is square already isn't asked about.
export async function cutSquare(file) {
  if (!PICTURES.includes(file.type)) { toast('Use a PNG, JPEG or WebP.', 'bad'); return null; }
  const src = URL.createObjectURL(file);
  const img = h('img', { src, alt: '', draggable: 'false' });
  try {
    if (!await img.decode().then(() => true, () => false)) { toast('That file isn’t a picture Beetle can show.', 'bad'); return null; }
    const { naturalWidth: w, naturalHeight: ht } = img;
    const short = Math.min(w, ht);
    if (Math.abs(w - ht) / short < 0.02) return await drawn(img, 0, 0, short);
    let zoom = 1;
    let x = (w - short) / 2;                                 // the top left corner of the square, in the picture's own pixels
    let y = (ht - short) / 2;
    const frame = h('div', { class: 'cut', tabindex: '0', role: 'application', 'aria-label': 'Move the picture with the arrow keys' }, img);
    const place = () => {
      const side = short / zoom;
      x = Math.max(0, Math.min(w - side, x));
      y = Math.max(0, Math.min(ht - side, y));
      const k = (frame.clientWidth || 260) / side;
      img.style.cssText = `width:${w * k}px;height:${ht * k}px;transform:translate(${-x * k}px,${-y * k}px)`;
      return k;
    };
    const slide = h('input', { type: 'range', min: '1', max: '4', step: '0.01', value: '1', 'aria-label': 'Larger or smaller' });
    slide.addEventListener('input', () => { const was = short / zoom; zoom = Number(slide.value); const side = short / zoom; x += (was - side) / 2; y += (was - side) / 2; place(); });
    frame.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      frame.focus({ preventScroll: true });
      frame.setPointerCapture(e.pointerId);
      let [px, py] = [e.clientX, e.clientY];
      const move = (ev) => { const k = place(); x -= (ev.clientX - px) / k; y -= (ev.clientY - py) / k; [px, py] = [ev.clientX, ev.clientY]; place(); };
      frame.addEventListener('pointermove', move);
      frame.addEventListener('lostpointercapture', () => frame.removeEventListener('pointermove', move), { once: true });
    });
    frame.addEventListener('keydown', (e) => {
      const [dx, dy] = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key] || [];
      if (dx === undefined) return;
      e.preventDefault();
      x += dx * short * 0.03;
      y += dy * short * 0.03;
      place();
    });
    requestAnimationFrame(place);
    return await modal({ title: 'Choose the part to show', body: h('div', { class: 'cut-box' }, frame, h('label', { class: 'cut-zoom' }, icon('image'), slide, icon('image'))), actions: [{ label: 'Cancel' }, { label: 'Use it', kind: 'primary', run: () => drawn(img, x, y, short / zoom) }] }) || null;
  } finally { URL.revokeObjectURL(src); }
}
// The tile that shows it and changes it. `as` is the account that sends it in; `used(logo)` hears { logo_id, url }, or null
// when it was taken away.
export function logoPicker({ org, as = '', used }) {
  const input = h('input', { type: 'file', accept: PICTURES.join(','), hidden: true });
  const tile = h('button', { class: 'logo-pick', type: 'button' });
  let now = { ...org };
  let busy = false;
  const draw = () => {
    const words = now.logo_url ? 'Change the photo' : 'Add a photo';
    tile.title = words;
    tile.setAttribute('aria-label', words);
    tile.setAttribute('aria-busy', String(busy));
    const some = now.logo_url || now.name;
    tile.replaceChildren(some ? orgAvatar(now, 'xl') : h('span', { class: 'avatar org xl none' }, icon('camera')), ...(busy ? [h('span', { class: 'photo-edit' }, h('span', { class: 'spin' }))] : some ? [h('span', { class: 'photo-edit' }, icon('camera'))] : []));
  };
  tile.addEventListener('click', () => { if (!busy) input.click(); });
  input.addEventListener('change', async () => {
    const file = input.files[0];
    input.value = '';
    if (!file) return;
    const cut = await cutSquare(file).catch((e) => { toast(saying(e), 'bad'); return null; });
    if (!cut) return;
    const was = now;
    const url = URL.createObjectURL(cut);
    now = { ...now, logo_url: url };                       // there at once; the one before is back if it couldn't be sent
    busy = true;
    draw();
    try { const got = await api('/api/orgs/logo', { method: 'POST', body: cut, as }); await used(got); now = { ...now, logo_url: got.url }; } catch (e) { now = was; toast(saying(e), 'bad'); }
    busy = false;
    draw();
  });
  draw();
  return { node: h('span', { class: 'logo-wrap' }, tile, input), tile, show: (o) => { now = { ...now, ...o }; draw(); } };
}

// ---------- what an organization can see ----------

// Always open, never behind a button: what it sees, what it might see, and what it never sees (docs/sensitive-words.md, 7).
export function whatTheySee(name) {
  const line = (title, text) => h('li', {}, h('b', {}, title), ` ${text}`);
  return h('section', { class: 'they-see', 'aria-labelledby': 'they-see' }, h('h2', { id: 'they-see' }, `What ${name} can see`), h('ul', {},
    line('When and how much, not what.', 'Owners and admins see when you use Beetle here, on what kind of device, which silicons you talk to and how much, and when you’re on calls. They don’t see your messages.'),
    line('With one exception.', 'A silicon keeps a log of its work, and what you wrote to it can be in there. Whoever looks after that silicon can open the log, and opening it is noted.'),
    line('Your individual account stays yours.', `${name} sees nothing in it.`)));
}
// One text for a link that ended, was used up, was switched off, or whose maker is gone.
export const OVER = 'This link doesn’t work any more';
export const NOT_IN = 'If you think that’s a mistake, talk to whoever sent you the link.';
export const OVER_TEXT = 'Ask whoever sent it for a new one.';
export const whatTheySeeOfGuest = (name, silicon) => `${name} sees when you talk to ${silicon} and how much, not what. But ${silicon} keeps a log of its work, and what you write to it can be in there. Whoever looks after ${silicon} can open that log.`;

// The silicons of one Home share their files: said wherever somebody decides something by it.
export const oneHome = (name) => `${name}’s silicons share one Home and can read each other’s files.`;
export const tellOnly = 'So tell a silicon only what people who use the others may know too.';
