// Making a silicon: one page to say who it is, one to check it, then it is deployed.
// Everything else (its base, genes, apps and models) is the usual set, and its apps can be picked
// on the second page; apps and models can be changed later in its settings.
// The shell calls newSilicon(ctx, main), and resumeSilicon(ctx, main, s) for one that was made but
// never deployed. ctx = { me, silicons, home, go, events, onLeave, patch, refresh }.
import { api, ApiError, askApproval, h, icon, avatar, toast, spinner, field, debounce, menu, modal, confirmBox } from './ui.js';
import { newSeed } from './avatar.js';
import { providerIcon } from './home.js';

const enc = encodeURIComponent;
const saying = (e) => (e.hint ? `${e.message} ${e.hint}` : e.message || String(e));
// As Silicon Accounts has it: 3 to 30 characters, starting and ending with a letter or number.
const ID = /^[a-z0-9][a-z0-9_-]{1,28}[a-z0-9]$/;
// Cut to length before the end is tidied, so a long name never leaves a hyphen at the end.
const slug = (name) => String(name || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+/, '').slice(0, 30).replace(/-+$/, '');
const PHOTO_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
// The one thing about an id people can't guess: it is public, and it is for good.
const ID_HINT = 'Its address on Silicon. Can’t be changed later.';

// A new silicon's picture is a pixel creature in colour, drawn here from a seed this page picks.
// Beetle paints the same one into its photo when it is made, so the one shown here is the one every
// app shows.
// A random uuid (v4). crypto.randomUUID is only there on https and localhost.
const uuid4 = () => crypto.randomUUID?.() ?? '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, (c) => (c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (c / 4)))).toString(16));
export const newAvatarSeed = () => newSeed(uuid4);
const creature = (seed) => avatar({ id: 'si:new', seed }, 'xl');

export const APP_WORDS = {
  dm: ['Silicon DM', 'Messages with people and silicons'], ring: ['Ring', 'Voice calls'], 'beetle-interface': ['Beetle', 'Lets it shape its own chat'],
  briefcase: ['Briefcase', 'Opens files shared in chat'], write: ['Write', 'Documents'], present: ['Present', 'Slides'], browser: ['Browser', 'Uses the web'],
  waveform: ['Waveform', 'Speaks and listens'], hook: ['Hook', 'Hears from other services'], remind: ['Remind', 'Reminders on its own clock'], commit: ['Commit', 'Todos and projects'],
  calc: ['Calc', 'Spreadsheets'], ting: ['Ting', 'Notifications'], 'silicon-stream': ['Stream', 'Shows its work live'], 'silicon-accounts': ['Accounts', 'Its identity'], 'silicon-apps': ['Apps', 'Installs and updates apps'],
};
export const appName = (id) => APP_WORDS[id]?.[0] || id;

// A picture someone chose, read for a preview and kept to upload once the silicon exists.
export function photoPicker({ current = null, onPick, size = 'xl', fallback } = {}) {
  const input = h('input', { type: 'file', accept: PHOTO_TYPES.join(','), hidden: true });
  const tile = h('button', { class: `photo-tile ${size}`, type: 'button', title: 'Choose a photo', 'aria-label': 'Choose a photo' });
  const show = (src) => {
    if (src) {
      const img = h('img', { src, alt: '', decoding: 'async', referrerpolicy: 'no-referrer' });
      // A photo that can't be loaded shows what the tile shows without one.
      img.addEventListener('error', () => { if (img.parentNode === tile) show(null); }, { once: true });
      tile.replaceChildren(img, h('span', { class: 'photo-edit' }, icon('camera')));
    } else if (fallback) tile.replaceChildren(fallback(), h('span', { class: 'photo-edit' }, icon('camera')));
    else tile.replaceChildren(h('span', { class: 'photo-empty' }, icon('camera'), h('small', {}, 'Add photo')));
  };
  show(current);
  tile.addEventListener('click', () => input.click());
  let picks = 0;
  input.addEventListener('change', async () => {
    const file = input.files[0];
    input.value = '';
    if (!file) return;
    if (!PHOTO_TYPES.includes(file.type)) { toast('Use a PNG, JPEG, WebP or GIF.', 'bad'); return; }
    if (file.size > 2e6) { toast('That photo is over 2 MB. Choose a smaller one.', 'bad'); return; }
    // A file the browser can't draw (cut off, or not a picture at all) isn't taken: every app would
    // show it broken. The last one picked is the one taken.
    const mine = ++picks;
    const src = URL.createObjectURL(file);
    const ok = await h('img', { src }).decode().then(() => true, () => false);
    if (mine !== picks) { URL.revokeObjectURL(src); return; }
    if (!ok) { URL.revokeObjectURL(src); toast('That file isn’t a photo Beetle can show.', 'bad'); return; }
    show(src);
    onPick?.(file);
  });
  return { node: h('span', { class: 'photo-pick' }, tile, input), show };
}

export async function uploadPhoto(handle, file, again = false) {
  const res = await fetch(`/api/silicons/${enc(handle)}/photo`, { method: 'PUT', headers: { 'Content-Type': file.type }, body: file, credentials: 'same-origin' });
  const data = await res.json().catch(() => null);
  // Silicon Accounts needs the carbon's approval first: the same step api() shows, then it is sent again.
  if (data?.error?.code === 'needs_account_approval' && !again && await askApproval(data.error)) return uploadPhoto(handle, file, true);
  if (!res.ok) throw new ApiError(res.status, data?.error ? data : { error: { message: 'The photo couldn’t be saved.' } });
  return data;
}

const CHAT_APPS = ['dm', 'ring', 'briefcase'];
const DEFAULT_APPS = [...CHAT_APPS, 'write', 'present', 'browser', 'waveform', 'hook', 'remind', 'commit'];

// ---------- picking its apps ----------

// The store's apps, asked for as the Review page opens and kept a minute, so its + opens with them
// there. A failure isn't kept, nor an answer without the store: the next + asks again. Their names
// and taglines are kept too, for the chips of apps Beetle has no words of its own for (a store's
// name can be any length and its chip cuts it short, so its words on hover start with it).
let store = null;
const storeWords = new Map();
function storeApps() {
  if (store && Date.now() - store.at < 60000) return store.asking;
  const asking = api('/api/catalog/apps').then((r) => {
    if (!r.store_ok && store?.asking === asking) store = null;
    for (const a of r.items || []) {
      const name = String(a.name || a.id).replace(/^Silicon\s+/, '');
      storeWords.set(a.id, [name, [name, a.tagline].filter(Boolean).join(' · ')]);
    }
    return r;
  }, (e) => {
    if (store?.asking === asking) store = null;
    return { items: [], store_ok: false, error: saying(e) };
  });
  store = { at: Date.now(), asking };
  return asking;
}
const appWords = (id) => APP_WORDS[id] || storeWords.get(id) || [id, ''];

// The + after its apps: the store's apps in a small panel under it, with a search box. What it has
// already is left out, and so is what every silicon has. Answers the function that closes it.
const RUNTIME = ['silicon', 'omni'];                     // what runs a silicon, not an app it uses
function appPicker(at, { have, onPick, onClose }) {
  const input = h('input', { class: 'input', type: 'search', placeholder: 'Search apps', 'aria-label': 'Search apps', autocomplete: 'off', spellcheck: 'false' });
  const list = h('div', { class: 'app-pick-list' });
  const box = h('div', { class: 'app-pick', role: 'dialog', 'aria-label': 'Add an app', tabindex: '-1' }, h('label', { class: 'search' }, icon('magnifying-glass'), input), list);
  let got = null;
  let open = true;
  // Its logo once it has loaded; until then, or when it can't be, the first letters of its name.
  const logo = (a) => {
    const box = h('span', { class: 'logo' }, String(a.name || a.id).replace(/^Silicon\s+/, '').slice(0, 2));
    if (a.icon) {
      const img = h('img', { src: a.icon, alt: '', decoding: 'async', referrerpolicy: 'no-referrer' });
      img.addEventListener('load', () => box.replaceChildren(img), { once: true });
    }
    return box;
  };
  const row = (a) => h('button', { class: 'app-pick-row', type: 'button', 'data-app': a.id, onclick: () => pick(a) },
    logo(a), h('span', { class: 'grow' }, h('b', {}, a.name || a.id), a.tagline ? h('small', {}, a.tagline) : null));
  // Typing narrows the list at once, the way the server's ?q= does: by id, name or tagline.
  function draw() {
    if (!got) { list.replaceChildren(h('div', { class: 'app-pick-note' }, h('span', { class: 'spin' }))); return; }
    const typed = input.value.trim();
    const q = typed.toLowerCase();
    const mine = new Set(have());
    const fits = (a) => !q || [a.id, a.name, a.tagline].some((f) => String(f || '').toLowerCase().includes(q));
    const offer = got.items.filter((a) => !a.core && !RUNTIME.includes(a.id) && !mine.has(a.id) && fits(a));
    const none = got.error || (!got.store_ok ? 'The app store can’t be reached right now.' : q ? `No app matches “${typed}”.` : 'It has every app already.');
    list.replaceChildren(...(offer.length ? offer.map(row) : [h('div', { class: 'app-pick-note' }, none)]));
  }
  function pick(a) {
    close();
    onPick(a);
    at.focus({ preventScroll: true });
  }
  // Under the +, or over it when there is more room there; it follows the page as it scrolls.
  function place() {
    if (!at.isConnected) { close(); return; }
    const r = at.getBoundingClientRect();
    const w = Math.min(320, innerWidth - 16);
    const below = innerHeight - r.bottom - 14;
    const above = r.top - 14;
    const down = below >= 280 || below >= above;
    Object.assign(box.style, {
      width: `${w}px`,
      left: `${Math.max(8, Math.min(r.left, innerWidth - w - 8))}px`,
      top: down ? `${r.bottom + 6}px` : '',
      bottom: down ? '' : `${innerHeight - r.top + 6}px`,
      maxHeight: `${Math.min(400, down ? below : above)}px`,
      transformOrigin: down ? 'top left' : 'bottom left',
    });
  }
  // Enter takes the first app; the arrows move through the list. Escape or Tab
  // closes it and gives the keyboard back to the +; so does a press anywhere else, minus the focus.
  input.addEventListener('input', draw);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); list.querySelector('.app-pick-row')?.click(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); list.querySelector('.app-pick-row')?.focus(); }
  });
  list.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const rows = [...list.querySelectorAll('.app-pick-row')];
    const i = rows.indexOf(document.activeElement);
    if (e.key === 'ArrowUp' && i <= 0) { input.focus(); return; }
    rows[Math.min(rows.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1))]?.focus();
  });
  const onKey = (e) => {
    if ((e.key !== 'Escape' && e.key !== 'Tab') || e.isComposing) return;
    e.preventDefault();
    e.stopPropagation();
    close();
    at.focus({ preventScroll: true });
  };
  // A press on the + itself is left to the +, which closes it.
  const outside = (e) => { if (!box.contains(e.target) && !at.contains(e.target)) close(); };
  const follow = (e) => { if (!box.contains(e.target)) place(); };
  function close() {
    if (!open) return;
    open = false;
    box.remove();
    document.removeEventListener('keydown', onKey, true);
    document.removeEventListener('pointerdown', outside, true);
    window.removeEventListener('blur', close);
    window.removeEventListener('scroll', follow, true);
    window.removeEventListener('resize', place);
    at.setAttribute('aria-expanded', 'false');
    onClose?.();
  }
  document.body.append(box);
  at.setAttribute('aria-expanded', 'true');
  document.addEventListener('keydown', onKey, true);
  document.addEventListener('pointerdown', outside, true);
  window.addEventListener('blur', close);
  window.addEventListener('scroll', follow, true);
  window.addEventListener('resize', place);
  place();
  draw();
  // A phone would put its keyboard over the list, so there the box waits to be tapped.
  (matchMedia('(pointer: fine)').matches ? input : box).focus({ preventScroll: true });
  storeApps().then((r) => { if (open) { got = r; draw(); } });
  return close;
}

// ---------- deploying, with each step shown ----------

const STEPS = [['account', 'Creating its account'], ['files', 'Writing its files'], ['check', 'Checking everything'], ['apps', 'Installing its apps'], ['start', 'Starting it']];

async function deploy(ctx, area, { form, spec, apps }) {
  const rows = new Map(STEPS.filter(([k]) => k !== 'account' || !spec).map(([k, label]) => [k, h('li', { class: 'dep-step', 'data-state': 'wait' }, h('span', { class: 'dep-ic' }), h('span', { class: 'grow' }, label), h('small', {}))]));
  const order = [...rows.keys()];
  const mark = (key, state, detail) => {
    const at = order.indexOf(key);
    order.forEach((k, i) => { const r = rows.get(k); if (i < at && r.dataset.state !== 'bad') r.dataset.state = 'done'; });
    const row = rows.get(key);
    if (!row) return;
    row.dataset.state = state;
    if (detail != null) row.querySelector('small').textContent = detail;
  };
  const problem = h('div', { class: 'stack' });
  area.replaceChildren(h('ol', { class: 'dep' }, [...rows.values()]), problem);
  let s = spec;
  let off = () => {};
  const fail = (key, text, issues = []) => {
    mark(key, 'bad');
    off();
    problem.replaceChildren(h('div', { class: 'note bad' }, text),
      issues.length ? h('div', { class: 'issues' }, issues.slice(0, 6).map((i) => h('div', { class: `issue ${i.level}` }, h('b', {}, `line ${i.line}`), h('div', {}, i.message)))) : null);
    return { ok: false, silicon: s };
  };

  if (!s) {
    mark('account', 'run');
    try {
      s = await api('/api/silicons', { method: 'POST', body: { handle: form.handle, displayName: form.name, description: form.about, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, pfpSeed: form.seed } });
    } catch (e) { return fail('account', saying(e)); }
    ctx.patch(s);
    if (form.photo) {
      try { s = await uploadPhoto(s.handle, form.photo); ctx.patch(s); } catch (e) { toast(`${e.message} You can add it later in settings.`, 'bad'); }
    }
  }
  mark('files', 'run');
  // The apps picked on the Review page take the place of the usual ones before its files are
  // written. Silicon's own are always there, so they aren't sent. One whose base isn't in yet gets
  // the base's apps on top of its own as it deploys, unless it has a pick: so its pick always goes.
  const picked = (apps || []).filter((a) => !(s.coreApps || CHAT_APPS).includes(a));
  const set = (list) => [...new Set(list)].sort().join(' ');
  if (apps && (!s.base || set(picked) !== set(s.apps || []))) {
    try { s = await api(`/api/silicons/${enc(s.handle)}`, { method: 'PATCH', body: { apps: picked } }); } catch (e) { return fail('files', saying(e)); }
    ctx.patch(s);
  }
  off = ctx.events(s.handle, (ev) => {
    if (ev.type !== 'deploy') return;
    if (ev.step === 'done') return;
    mark(ev.step, 'run', ev.step === 'apps' && /^Installing /.test(ev.detail || '') ? ev.detail.replace(/^Installing\s+/, '').replace(/…$/, '') : null);
  });
  let r;
  try { r = await api(`/api/silicons/${enc(s.handle)}/deploy`, { method: 'POST', body: {} }); } catch (e) { return fail(order.find((k) => rows.get(k).dataset.state === 'run') || 'files', saying(e)); }
  off();
  if (!r.ok) return fail('check', 'Its files didn’t pass the check, so it wasn’t started.', r.check?.issues || []);
  for (const k of order) mark(k, 'done', '');
  mark('start', 'done');
  ctx.patch(r.silicon);
  const missing = (r.apps || []).filter((a) => !a.ok).map((a) => appName(a.app));
  if (missing.length) toast(`It’s running, but ${missing.join(', ')} couldn’t be installed.`, 'bad');
  return r;
}

// ---------- the two pages ----------

function reviewPage(ctx, main, { form, spec, back, reuse = false }) {
  const name = spec ? spec.displayName || spec.id : form.name;
  const id = spec?.id || `si:${form.handle}`;
  const about = spec?.description ?? form?.about;
  // Its apps, as chips: an X on one takes it off, the + after them adds one from the store. Silicon's
  // own (DM, Ring and Briefcase) stay. A new silicon's are kept on its form, through Back and Continue; one
  // being resumed starts from what it has, with the usual ones too while its base isn't in yet.
  const core = new Set([...CHAT_APPS, ...(spec?.coreApps || [])]);
  const defaults = spec?.base || spec?.appsPicked || spec?.stage === 'deployed' ? CHAT_APPS : DEFAULT_APPS;
  const apps = form ? (form.apps ||= [...DEFAULT_APPS]) : [...new Set([...defaults, ...(spec.apps || [])])];
  let sendApps = spec?.stage !== 'deployed';            // Leave an existing app list alone unless edited here.
  const add = h('button', { class: 'chip chip-add', type: 'button', title: 'Add an app', 'aria-label': 'Add an app', 'aria-haspopup': 'dialog', 'aria-expanded': 'false' }, icon('plus'));
  const chips = h('div', { class: 'chips app-chips' }, add);
  let shut = null;                                       // closes the picker while it is open
  let still = false;                                     // while it deploys, its apps stay as they are
  // `focus`: the app whose X takes the keyboard after, or '' for the +.
  function drawApps(focus) {
    for (const c of [...chips.children]) if (c !== add) c.remove();
    add.before(...apps.map((a) => {
      const [label, what] = appWords(a);
      if (core.has(a)) return h('span', { class: 'chip', 'data-app': a, title: what ? `${what}. Every silicon needs it.` : 'Every silicon needs it.' }, label);
      return h('span', { class: 'chip', 'data-app': a, title: what || null }, h('span', {}, label),
        still ? null : h('button', { class: 'chip-x', type: 'button', 'aria-label': `Remove ${label}`, onclick: () => drop(a) }, icon('x')));
    }));
    add.disabled = still;
    if (focus !== undefined) (chips.querySelector(`[data-app="${CSS.escape(focus)}"] .chip-x`) || add).focus({ preventScroll: true });
  }
  // The keyboard stays in the list: on the app that took its place, else the one before, else the +.
  function drop(a) {
    const at = apps.indexOf(a);
    if (at < 0 || still) return;
    const had = chips.contains(document.activeElement);
    apps.splice(at, 1);
    sendApps = true;
    drawApps(had ? [...apps.slice(at), ...apps.slice(0, at).reverse()].find((x) => !core.has(x)) || '' : undefined);
  }
  add.addEventListener('click', () => {
    if (shut) { shut(); return; }
    shut = appPicker(add, { have: () => apps, onPick: (a) => { if (!still && !apps.includes(a.id)) { apps.push(a.id); sendApps = true; drawApps(); } }, onClose: () => { shut = null; } });
  });
  drawApps();
  // An app Beetle has no words for shows its id until the store's name for it is in.
  storeApps().then(() => { if (chips.isConnected && !chips.contains(document.activeElement) && apps.some((a) => !APP_WORDS[a] && storeWords.has(a))) drawApps(); });
  const accounts = ctx.home?.connected || [];
  const pic = form?.photo ? h('span', { class: 'avatar xl' }, h('img', { src: URL.createObjectURL(form.photo), alt: '' }))
    : spec ? avatar(spec, 'xl') : creature(form.seed);
  const area = h('div', { class: 'stack' });
  const go = h('button', { class: 'btn primary lg', type: 'button' }, icon('rocket-launch'), spec?.stage === 'deployed' ? 'Redeploy' : 'Deploy');
  let key = reuse && !ctx.me.host.dev ? stkChoice(spec, go) : null;
  ctx.onLeave?.(() => { shut?.(); key?.clear(); });
  const backBtn = back ? h('button', { class: 'btn ghost lg', type: 'button', onclick: () => { key?.clear(); back(); } }, icon('caret-left'), 'Back') : null;
  const foot = h('div', { class: 'create-foot' }, backBtn, go);
  function busy(on) {
    go.disabled = on;
    if (backBtn) backBtn.disabled = on;
    if (key) key.node.inert = on;
    still = on;
    drawApps();
  }
  go.addEventListener('click', async () => {
    if (key?.rotate.checked && !await confirmBox({
      title: `Create a new STK for ${id}?`,
      text: 'This revokes all previous STKs and signs this silicon out everywhere. Other copies will need the new key, even if deployment fails.',
      action: 'Create STK and deploy', danger: true,
    })) return;
    shut?.();
    busy(true);
    if (key) {
      area.replaceChildren(spinner(key.rotate.checked ? 'Creating a new STK…' : 'Checking the STK…'));
      try {
        spec = await api('/api/silicons/adopt', { method: 'POST', body: { handle: spec.handle, uuid: spec.uuid, here: !!spec.stage, confirm: id, ...key.choice() } });
      } catch (e) {
        busy(false);
        area.replaceChildren(h('div', { class: 'note bad', role: 'alert' }, saying(e)));
        return;
      }
      key.clear();
      key.node.remove();
      key = null;                           // Retry only the deploy after the key has been saved.
      ctx.patch(spec);
    }
    const result = await deploy(ctx, area, { form, spec, apps: sendApps ? apps : null });
    if (result.ok) {
      toast(`${result.silicon.displayName} is live. Say hello.`);
      ctx.refresh?.();
      ctx.go(`#/s/${result.silicon.handle}`);
      return;
    }
    // It may have been made before the step that failed: from here on it is that silicon being resumed.
    if (result.silicon) { spec = result.silicon; form = null; backBtn?.remove(); }
    busy(false);
    go.replaceChildren(icon('arrow-clockwise'), 'Try again');
  });
  main.replaceChildren(h('div', { class: 'page create-page' }, h('div', { class: 'page-in narrow' },
    h('div', { class: 'page-head' }, h('h1', {}, reuse ? `Reuse ${id}?` : 'Review'),
      reuse ? h('p', {}, spec.stage
        ? 'Beetle will redeploy this silicon in your Home with its existing files, memories and settings.'
        : 'This silicon keeps its account and Briefcase files. Files stored only on another machine stay there.') : null),
    h('div', { class: 'review' },
      h('div', { class: 'review-who' }, pic, h('div', { class: 'grow' }, h('h2', {}, name), h('div', { class: 'mono muted' }, id), about ? h('p', {}, about) : null)),
      key?.node,
      h('dl', { class: 'facts' },
        h('dt', {}, 'Made from'), spec?.fileMode === 'manual' ? h('dd', {}, 'Custom silicon file')
          : spec?.base && spec.base !== 'beetle:classic' ? h('dd', {}, spec.base)
          : h('dd', { title: 'One mind talks with you, one thinks hard problems through, one does the work.' }, 'Classic', h('span', { class: 'muted' }, ' · three minds')),
        h('dt', {}, 'Apps'), h('dd', {}, chips),
        h('dt', {}, 'Thinks with'), h('dd', {}, accounts.length
          ? h('div', { class: 'chips' }, accounts.map((a) => h('span', { class: 'chip' }, providerIcon(a.provider), a.name)))
          : h('span', { class: 'muted' }, 'The accounts in your Home')),
        h('dt', { title: 'Who looks after it, and can change or remove it' }, 'Custodian'), h('dd', {}, 'You'))),
    area, foot)));
}

export function resumeSilicon(ctx, main, s) {
  document.title = `${s.displayName} · Beetle`;
  reviewPage(ctx, main, { spec: s });
}

export function newSilicon(ctx, main, keep = null) {
  document.title = 'New silicon · Beetle';
  const form = keep || { name: '', handle: '', about: '', photo: null, touched: false };
  form.seed ||= newAvatarSeed();                           // its creature, kept through Back and Next
  const name = h('input', { class: 'input', value: form.name, maxlength: '60', placeholder: 'Pebble', autocomplete: 'off', autofocus: true });
  const handle = h('input', { class: 'input', value: form.handle, maxlength: '30', placeholder: 'pebble', spellcheck: 'false', autocomplete: 'off', autocapitalize: 'none', 'aria-label': 'Id' });
  const about = h('textarea', { class: 'textarea', rows: '3', maxlength: '400', placeholder: 'Helps me plan my week and keeps track of what I promised people.' });
  about.value = form.about;
  const idHint = h('span', { class: 'field-hint' }, ID_HINT);
  const next = h('button', { class: 'btn primary lg', type: 'button', disabled: true }, 'Continue', icon('arrow-right'));
  let idOk = false;
  let seq = 0;
  const settle = () => { next.disabled = !(name.value.trim() && idOk); };
  const setHint = (text, tone = '') => { idHint.className = `field-hint ${tone}`; idHint.textContent = text; };
  const checkId = debounce(async () => {
    const v = handle.value.trim();
    const mine = seq;
    if (!ID.test(v)) return;
    try {
      const r = await api(`/api/ids/available?id=${enc(`si:${v}`)}`);
      if (mine !== seq) return;
      idOk = r.available !== false;
      setHint(idOk ? `si:${v} is free.` : r.message || `si:${v} is taken. Try another.`, idOk ? 'good' : 'bad');
    } catch {
      if (mine !== seq) return;
      idOk = true;                                    // it is checked again when the account is made
      setHint('Couldn’t check it right now. It’s checked again when you deploy.');
    }
    settle();
  }, 350);
  const onId = () => {
    seq += 1;
    idOk = false;
    const v = handle.value.trim();
    if (!v) setHint(ID_HINT);
    else if (!ID.test(v)) setHint('Use 3 to 30 lowercase letters, numbers, - or _, starting and ending with a letter or number.', 'bad');
    else { setHint('Checking…'); checkId(); }
    settle();
  };
  name.addEventListener('input', () => {
    form.name = name.value;
    if (!form.touched) { handle.value = slug(name.value); form.handle = handle.value; onId(); }
    settle();
  });
  handle.addEventListener('input', () => {
    form.touched = true;
    const clean = handle.value.toLowerCase().replace(/^si:/, '').replace(/[^a-z0-9_-]/g, '-');
    if (clean !== handle.value) handle.value = clean;
    form.handle = clean;
    onId();
  });
  about.addEventListener('input', () => { form.about = about.value; });
  // Until a photo is chosen the tile shows its creature; the button beside it gives another.
  const photo = photoPicker({ current: form.photo ? URL.createObjectURL(form.photo) : null, fallback: () => creature(form.seed), onPick: (file) => { form.photo = file; } });
  const shuffle = h('button', { class: 'btn sm icon ghost photo-shuffle', type: 'button', title: 'Another picture', 'aria-label': 'Another picture' }, icon('shuffle'));
  shuffle.addEventListener('click', () => {
    if (form.photo) form.photo = null;                    // a chosen photo makes way for the creature it had
    else form.seed = newAvatarSeed();
    photo.show(null);
  });
  next.addEventListener('click', () => {
    form.name = name.value.trim();
    form.handle = handle.value.trim();
    form.about = about.value.trim();
    reviewPage(ctx, main, { form, back: () => newSilicon(ctx, main, form) });
  });

  main.replaceChildren(h('div', { class: 'page create-page' }, h('div', { class: 'page-in narrow' },
    h('div', { class: 'page-head' }, h('h1', {}, 'New silicon')),
    h('div', { class: 'create-form' },
      h('div', { class: 'create-top' },
        h('div', { class: 'create-photo' }, photo.node, shuffle),
        h('div', { class: 'stack grow' },
          field('Name', name),
          h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Id'), h('div', { class: 'prefixed' }, h('span', {}, 'si:'), handle), idHint))),
      field('About', about)),
    h('div', { class: 'create-foot' },
      h('button', { class: 'btn ghost', type: 'button', 'aria-haspopup': 'menu', onclick: (e) => menu(e.currentTarget, [
        { label: 'Reuse an existing silicon', icon: 'arrows-clockwise', run: () => bringDialog(ctx, main, form) },
      ]) }, 'Advanced', icon('caret-down')),
      next))));
  if (form.handle) onId();
  settle();
}

// Selecting an account only opens Review. Its key is left alone until Deploy.
async function bringDialog(ctx, main, form) {
  const picked = await modal({
    title: 'Reuse an existing silicon',
    body: (close) => {
      const box = h('div', { class: 'stack' }, spinner('Looking at your silicons…'));
      (async () => {
        const mine = ctx.silicons.filter((s) => s.role === 'custodian');
        let choices = mine;
        try {
          if (!ctx.me.host.dev) {
            const { items } = await api('/api/accounts/silicons');
            choices = items.map((x) => {
              if (x.here) return mine.find((s) => s.uuid === x.uuid && s.id === x.id);
              const handle = String(x.id || '').replace(/^si:/, '');
              if (!x.uuid || !ID.test(handle)) return null;
              return { id: x.id, uuid: x.uuid, displayName: x.display_name || x.id, pfp: x.pfp_url, handle };
            }).filter(Boolean);
          }
        } catch (e) { box.replaceChildren(h('div', { class: 'note bad', role: 'alert' }, saying(e))); return; }
        if (!choices.length) { box.replaceChildren(h('p', { class: 'lead' }, 'You have no silicons available to reuse.')); return; }
        box.replaceChildren(
          h('p', { class: 'lead' }, 'Choose a silicon you look after. You’ll review it before deploying.'),
          h('div', { class: 'list reuse-list' }, choices.map((s) => h('div', { class: 'item' }, avatar(s),
            h('div', { class: 'grow' }, h('b', {}, s.displayName), h('p', {}, h('span', { class: 'mono' }, s.id), s.stage ? ' · In your Home' : null)),
            h('button', { class: 'btn sm', type: 'button', 'aria-label': `Use ${s.id}`, onclick: () => close(s) }, 'Use')))));
      })();
      return box;
    },
  });
  if (picked) reviewPage(ctx, main, { spec: picked, reuse: true, back: () => newSilicon(ctx, main, form) });
}

function stkChoice(spec, go) {
  const radio = (checked = false) => h('input', { type: 'radio', name: 'stk', checked });
  const saved = radio(spec.hasKey);
  const have = radio(!spec.hasKey);
  const rotate = radio();
  const input = h('input', { class: 'input mono', type: 'password', autocomplete: 'off', spellcheck: 'false', autocapitalize: 'none', placeholder: 'stk-…', 'aria-label': `STK for ${spec.id}` });
  const node = h('div', { class: 'stack', role: 'radiogroup', 'aria-label': 'Silicon sign-in' },
    saved.checked ? h('label', { class: 'check-row' }, saved, 'Use the STK saved in Beetle') : null,
    h('label', { class: 'check-row' }, have, 'I have the current STK'),
    input,
    h('label', { class: 'check-row' }, rotate, h('span', {}, 'Create a new STK',
      h('span', { class: 'field-hint' }, 'Revokes all previous STKs and signs this silicon out everywhere.'))));
  function update() {
    input.hidden = !have.checked;
    if (input.hidden) input.value = '';
    go.disabled = have.checked && !input.value.trim();
  }
  node.addEventListener('input', update);
  update();
  return {
    node, rotate, clear: () => { input.value = ''; },
    choice: () => rotate.checked ? { rotate: true } : saved.checked ? { saved: true } : { stk: input.value.trim() },
  };
}
