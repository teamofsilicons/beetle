// Making a silicon: one page to say who it is, then Create. Everything else is the usual set, and
// "Advanced" unfolds it on the same page: each mind's model, prompts and DNA, genes and apps. What is
// typed is kept until the silicon is made, through leaving the page and through a create that fails.
// The shell calls newSilicon(ctx, main), and resumeSilicon(ctx, main, s) for one that was made but
// never deployed. ctx = { me, silicons, home, go, events, onLeave, patch, refresh }.
import { useField } from './org-who.js';
import { sent } from './org-ask.js';
import { api, ApiError, askApproval, h, icon, avatar, toast, spinner, field, debounce, float, modal, confirmBox } from './ui.js';
import { newSeed } from './avatar.js';
import { onSwitch } from './whose.js';
import { providerIcon } from './home.js';
import { takeFirst } from './site/first.js';
import { makingWith, TRYING } from './making.js';
import { advancedOf, formStore, mindsEditor, mindWords } from './minds.js';
import { firstUp, modelControls, modelSelect, optionSummary } from './model-options.js';

const enc = encodeURIComponent;
const saying = (e) => (e.hint ? `${e.message} ${e.hint}` : e.message || String(e));
// As Silicon Accounts has it: 3 to 30 characters, starting and ending with a letter or number.
const ID = /^[a-z0-9][a-z0-9_-]{1,28}[a-z0-9]$/;
// Cut to length before the end is tidied, so a long name never leaves a hyphen at the end.
const slug = (name) => String(name || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+/, '').slice(0, 30).replace(/-+$/, '');
const PHOTO_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
// The one thing about an id people can't guess: it is public, and it is for good.
const ID_HINT = 'It can’t be changed later.';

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
  const tile = h('button', { 'data-count': 'create.photo', class: `photo-tile ${size}`, type: 'button', title: 'Choose a photo', 'aria-label': 'Choose a photo' });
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
  function close() {
    if (!open) return;
    open = false;
    held.stop();
    box.remove();
    document.removeEventListener('keydown', onKey, true);
    document.removeEventListener('pointerdown', outside, true);
    window.removeEventListener('blur', close);
    at.setAttribute('aria-expanded', 'false');
    onClose?.();
  }
  // Under the +, or over it when there is more room there; it follows the page as it scrolls.
  const held = float(box, at, { clear: true, gone: close });
  at.setAttribute('aria-expanded', 'true');
  document.addEventListener('keydown', onKey, true);
  document.addEventListener('pointerdown', outside, true);
  window.addEventListener('blur', close);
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
  const fail = (key, text, issues = [], error = null) => {
    mark(key, 'bad');
    off();
    problem.replaceChildren(h('div', { class: 'note bad', role: 'alert' }, text),
      issues.length ? h('div', { class: 'issues' }, issues.slice(0, 6).map((i) => h('div', { class: `issue ${i.level}` }, h('b', {}, `line ${i.line}`), h('div', {}, i.message)))) : null);
    return { ok: false, silicon: s, error };
  };

  // A word beside the step that runs; '' takes it away again.
  const noted = (text) => {
    const small = [...rows.values()].find((r) => r.dataset.state === 'run')?.querySelector('small');
    if (small && (text || small.textContent === TRYING)) small.textContent = text;
  };
  const making = makingWith(api, { said: noted });

  if (!s) {
    mark('account', 'run');
    try {
      s = await making.account(ctx.me.org ? `${form.handle}.${ctx.me.org.org_id}` : form.handle, { ...(form.request ? { request: form.request.id } : {}), handle: form.handle, displayName: form.name, description: form.about, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, pfpSeed: form.seed, advanced: advancedOf(form.adv), ...(ctx.me.org && form.use ? { use: form.use } : {}) });
    } catch (e) { return fail('account', saying(e), [], e); }
    if (s.request) return { asked: s.request };              // the admin in whose name they make silicons is signed in nowhere
    ctx.patch(s);
    if (form.photo) {
      try { s = await uploadPhoto(s.handle, form.photo); ctx.patch(s); } catch (e) { toast(`${e.message} You can add it later in settings.`, 'bad'); }
    }
  }
  mark('files', 'run');
  // The apps picked here take the place of the usual ones before its files are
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
  try { r = await making.deploy(s.handle, s.stage === 'deployed' ? s.deployedAt : null); } catch (e) { return fail(order.find((k) => rows.get(k).dataset.state === 'run') || 'files', saying(e)); }
  off();
  if (!r.ok) return fail('check', 'Its files didn’t pass the check, so it wasn’t started.', r.check?.issues || []);
  for (const k of order) mark(k, 'done', '');
  mark('start', 'done');
  ctx.patch(r.silicon);
  const missing = (r.apps || []).filter((a) => !a.ok).map((a) => appName(a.app));
  if (missing.length) toast(`It’s running, but ${missing.join(', ')} couldn’t be installed.`, 'bad');
  return r;
}

// ---------- its apps, as chips ----------

// An X on one takes it off, the + after them adds one from the store. Silicon's own (`core`) stay.
// `apps` is the list itself, changed in place; `onChange` hears of each change.
function appChips(apps, core, onChange) {
  const add = h('button', { 'data-count': 'create.apps', class: 'chip chip-add', type: 'button', title: 'Add an app', 'aria-label': 'Add an app', 'aria-haspopup': 'dialog', 'aria-expanded': 'false' }, icon('plus'));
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
    onChange();
    drawApps(had ? [...apps.slice(at), ...apps.slice(0, at).reverse()].find((x) => !core.has(x)) || '' : undefined);
  }
  add.addEventListener('click', () => {
    if (shut) { shut(); return; }
    shut = appPicker(add, { have: () => apps, onPick: (a) => { if (!still && !apps.includes(a.id)) { apps.push(a.id); onChange(); drawApps(); } }, onClose: () => { shut = null; } });
  });
  drawApps();
  // An app Beetle has no words for shows its id until the store's name for it is in.
  storeApps().then(() => { if (chips.isConnected && !chips.contains(document.activeElement) && apps.some((a) => !APP_WORDS[a] && storeWords.has(a))) drawApps(); });
  return { node: chips, draw: () => drawApps(), shut: () => shut?.(), lock(on) { still = on; drawApps(); } };
}

// ---------- one that exists already: look it over, then deploy ----------

function reviewPage(ctx, main, { spec, back, reuse = false }) {
  const id = spec.id;
  // It starts from the apps it has, with the usual ones too while its base isn't in yet.
  const defaults = spec.base || spec.appsPicked || spec.stage === 'deployed' ? CHAT_APPS : DEFAULT_APPS;
  const apps = [...new Set([...defaults, ...(spec.apps || [])])];
  let sendApps = spec.stage !== 'deployed';             // Leave an existing app list alone unless edited here.
  const chips = appChips(apps, new Set([...CHAT_APPS, ...(spec.coreApps || [])]), () => { sendApps = true; });
  const accounts = ctx.home?.connected || [];
  const area = h('div', { class: 'stack' });
  const go = h('button', { class: 'btn primary lg', type: 'button' }, icon('rocket-launch'), spec.stage === 'deployed' ? 'Redeploy' : 'Deploy');
  let key = reuse && !ctx.me.host.dev ? stkChoice(spec, go) : null;
  ctx.onLeave?.(() => { chips.shut(); key?.clear(); });
  const backBtn = back ? h('button', { class: 'btn ghost lg', type: 'button', onclick: () => { key?.clear(); back(); } }, icon('caret-left'), 'Back') : null;
  const foot = h('div', { class: 'create-foot' }, backBtn, go);
  function busy(on) {
    go.disabled = on;
    if (backBtn) backBtn.disabled = on;
    if (key) key.node.inert = on;
    chips.lock(on);
  }
  go.addEventListener('click', async () => {
    if (key?.rotate.checked && !await confirmBox({
      title: `Give ${id} a new key?`,
      text: 'Its old keys stop working at once, and it’s signed out everywhere. Wherever else it runs, it needs the new one.',
      keep: 'Keep the old one', action: 'Make a new key', danger: true,
    })) return;
    chips.shut();
    busy(true);
    if (key) {
      area.replaceChildren(spinner(key.rotate.checked ? 'Making a new key…' : 'Checking the STK…'));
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
    const result = await deploy(ctx, area, { spec, apps: sendApps ? apps : null });
    if (result.ok) { itIsLive(ctx, result.silicon); return; }
    spec = result.silicon;
    backBtn?.remove();
    busy(false);
    go.replaceChildren(icon('arrow-clockwise'), 'Try again');
  });
  main.replaceChildren(h('div', { class: 'page create-page' }, h('div', { class: 'page-in narrow' },
    h('div', { class: 'page-head' }, h('h1', {}, reuse ? `Reuse ${id}?` : 'Review'),
      reuse ? h('p', {}, spec.stage
        ? 'Beetle will redeploy this silicon in your Home with its existing files, memories and settings.'
        : 'This silicon keeps its account and Briefcase files. Files stored only on another machine stay there.') : null),
    h('div', { class: 'review' },
      h('div', { class: 'review-who' }, avatar(spec, 'xl'), h('div', { class: 'grow' }, h('h2', {}, spec.displayName || id), h('div', { class: 'mono muted' }, id), spec.description ? h('p', {}, spec.description) : null)),
      key?.node,
      h('dl', { class: 'facts' },
        h('dt', {}, 'Made from'), spec.fileMode === 'manual' ? h('dd', {}, 'Custom silicon file')
          : spec.base && spec.base !== 'beetle:classic' ? h('dd', {}, spec.base)
          : h('dd', { title: 'One mind talks with you, one thinks hard problems through, one does the work.' }, 'Classic', h('span', { class: 'muted' }, ' · three minds')),
        h('dt', {}, 'Apps'), h('dd', {}, chips.node),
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

function itIsLive(ctx, s) {
  toast(`${s.displayName} is live. Say hello.`);
  ctx.refresh?.();
  ctx.go(`#/s/${s.handle}`);
}

// ---------- a new one ----------

// The full version of the form: what a silicon gets when nothing is said, open to change, each part
// with its default and a way back to it. All of it lives on `form`, so nothing is lost by folding it
// away, leaving the page or a create that fails.
function advancedForm(ctx, form, { reuse }) {
  const adv = form.adv;
  const sections = {};
  const section = (key, title, about, body) => {
    const reset = h('button', { class: 'btn sm ghost', type: 'button', hidden: true }, icon('arrow-counter-clockwise'), 'Reset');
    const node = h('section', {}, h('header', {}, h('h2', {}, title), reset, h('p', {}, about)), body);
    sections[key] = { node, reset };
    return node;
  };
  const drop = (name, ...keys) => {
    const m = adv.minds?.[name];
    if (!m) return;
    for (const k of keys) delete m[k];
    if (!Object.keys(m).length) delete adv.minds[name];
  };
  const mine = (name) => adv.minds?.[name] || {};
  const settle = () => {
    sections.models.reset.hidden = !Object.values(adv.minds || {}).some((m) => m.model || m.modelOptions);
    sections.dna.reset.hidden = !(Object.values(adv.minds || {}).some((m) => m.dna) || Object.keys(adv.files || {}).length || adv.genes);
    sections.apps.reset.hidden = same([...form.apps].sort(), [...DEFAULT_APPS].sort());
    for (const s of Object.values(sections)) { s.node.classList.remove('wrong'); s.node.querySelector(':scope > .note.bad')?.remove(); }
  };

  const models = h('div', { class: 'list' }, h('div', { class: 'item' }, spinner('Looking at what your Home can run…')));
  const dna = h('div', {}, spinner('Reading how a new silicon starts…'));
  const chips = appChips(form.apps, new Set(CHAT_APPS), () => settle());
  const node = h('div', { class: 'create-more' },
    section('models', 'What it thinks with', 'It has three minds. Your Home picks each one’s model unless you do.', models),
    section('dna', 'Prompts and DNA', 'What each mind is told. Its DNA is the list it reads first, in order.', dna),
    section('apps', 'Apps', 'What it can use. Messages, calls and shared files are always there.', chips.node),
    section('reuse', 'Bring one you already have', 'One you made before, here or somewhere else, instead of a new one.', h('div', {}, h('button', { class: 'btn', type: 'button', onclick: reuse }, icon('arrows-clockwise'), 'Reuse an existing silicon'))));
  sections.apps.reset.addEventListener('click', () => { form.apps.splice(0, Infinity, ...DEFAULT_APPS); chips.draw(); settle(); });

  let bp = null;
  let got = null;
  let editor = null;
  const tuning = new Set();
  function drawModels(focus) {
    const byAddress = new Map(got.models.map((m) => [m.address, m]));
    const names = new Map((ctx.home?.providers || []).flatMap((p) => p.accounts || []).map((a) => [a.id, a.name]));
    models.replaceChildren(...bp.minds.map((m) => {
      const [title, about] = mindWords(m.name);
      const model = mine(m.name).model || m.model;
      const options = mine(m.name).modelOptions || {};
      const put = (key, value) => {
        if (value) ((adv.minds ||= {})[m.name] ||= {})[key] = value; else drop(m.name, key);
        settle();
      };
      const sel = modelSelect({ name: title, value: model, base: m.model, got, names });
      sel.addEventListener('change', () => {
        put('model', sel.value === m.model ? null : sel.value);
        put('modelOptions', null);                          // they were for the model before
        drawModels(sel.getAttribute('aria-label'));
      });
      const kind = got.categories.find((c) => c.id === model);
      const top = kind && firstUp(kind.order);
      const controls = modelControls({ name: title, options, model: byAddress.get(model), inherited: kind && { effort: top?.effort, fastMode: top?.fast, ...kind.options },
        onChange: (next, key, label) => { put('modelOptions', Object.keys(next).length ? next : null); drawModels(label); } });
      const set = optionSummary({ effort: options.effort, fast: options.fastMode });
      const deep = h('details', { class: 'mind-deep', open: tuning.has(m.name) }, h('summary', {}, 'Thinking and speed', set ? h('span', { class: 'badge info' }, set) : null), controls);
      deep.addEventListener('toggle', () => { if (deep.open) tuning.add(m.name); else tuning.delete(m.name); });
      const changed = mine(m.name).model || mine(m.name).modelOptions;
      return h('div', { class: 'mind' },
        h('div', { class: 'grow mind-title' }, h('div', {}, h('b', { title: `${about} (${m.name})` }, title)),
          changed ? h('button', { class: 'btn sm ghost', type: 'button', 'aria-label': `Reset the model for ${title}`, onclick: () => { drop(m.name, 'model', 'modelOptions'); settle(); drawModels(sel.getAttribute('aria-label')); } }, icon('arrow-counter-clockwise'), 'Reset') : null),
        h('div', { class: 'mind-pick' }, sel, deep));
    }));
    if (focus) [...models.querySelectorAll('select')].find((s) => s.getAttribute('aria-label') === focus)?.focus({ preventScroll: true });
  }
  sections.models.reset.addEventListener('click', () => { for (const m of bp.minds) drop(m.name, 'model', 'modelOptions'); settle(); drawModels(); });
  sections.dna.reset.addEventListener('click', async () => {
    await editor.flush();
    const was = structuredClone({ minds: adv.minds, files: adv.files, genes: adv.genes });
    for (const m of bp.minds) drop(m.name, 'dna');
    delete adv.files;
    delete adv.genes;
    settle();
    editor.draw();
    toast('Its prompts and DNA are the usual ones again.', '', { action: { label: 'Undo', run: () => {
      for (const [n, m] of Object.entries(was.minds || {})) if (m.dna) ((adv.minds ||= {})[n] ||= {}).dna = m.dna;
      if (was.files) adv.files = was.files;
      if (was.genes) adv.genes = was.genes;
      settle();
      editor.draw();
    } } });
  });
  async function load() {
    try {
      [bp, got] = await Promise.all([api('/api/blueprint'), api('/api/home/models')]);
    } catch (e) {
      models.replaceChildren(h('div', { class: 'item' }, h('div', { class: 'grow' }, saying(e)), h('button', { class: 'btn sm', type: 'button', onclick: load }, 'Try again')));
      dna.replaceChildren();
      return;
    }
    drawModels();
    editor = mindsEditor(formStore(bp, adv, settle));
    dna.replaceChildren(editor.node);
    settle();
  }
  load();
  settle();
  return {
    node, shut: () => chips.shut(), flush: () => editor?.flush(),
    // Where a refused create says the mistake is ("intuit.dna", "apps"): that part, in view.
    point(at, text) {
      const [mind, what] = at.includes('.') ? at.split('.') : [null, at];
      const s = sections[{ model: 'models', prompts: 'dna', genes: 'dna' }[what] || what];
      if (!s) return;
      settle();
      if (what === 'dna') editor?.show(mind);
      s.node.classList.add('wrong');
      s.node.querySelector('header').after(h('div', { class: 'note bad' }, text));
      s.node.scrollIntoView({ block: 'start' });
    },
  };
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

let kept = null;                                           // the form, until its silicon is made
let aside = null;                                          // the one they were filling in when they took up a silicon's request
onSwitch(() => { kept = null; aside = null; });

// What a silicon asked for (silicon-requests.js), in the form to be changed before it is made.
export function fillForm({ request, by, name, handle, about, seed, photo, apps, advanced }) {
  if (kept && !kept.request) aside = kept;
  const all = [...new Set([...CHAT_APPS, ...apps])];
  kept = { request: { id: request, by }, name, handle, about, photo, touched: true, apps: all, adv: structuredClone(advanced || {}), open: !!advanced || !same([...all].sort(), [...DEFAULT_APPS].sort()), seed };
}

export function newSilicon(ctx, main) {
  document.title = 'New silicon · Beetle';
  const first = kept ? null : takeFirst();                  // the name they gave it on the front page (web/site/first.js)
  const form = (kept ||= { name: first?.name || '', handle: first ? slug(first.name) : '', about: '', photo: null, touched: false, apps: [...DEFAULT_APPS], adv: {}, open: false, seed: first?.seed || newAvatarSeed() });
  const name = h('input', { class: 'input', value: form.name, maxlength: '60', placeholder: 'Pebble', autocomplete: 'off', autofocus: true });
  const handle = h('input', { class: 'input', value: form.handle, maxlength: '30', placeholder: 'pebble', spellcheck: 'false', autocomplete: 'off', autocapitalize: 'none', 'aria-label': 'Id' });
  const about = h('textarea', { class: 'textarea', rows: '3', maxlength: '400', placeholder: 'Helps me plan my week and keeps track of what I promised people.' });
  about.value = form.about;
  // Its id comes from its name, so it is a line to read; the field shows for who wants another, and
  // when the one from the name can't be had.
  const { org = null } = ctx.me;                             // in an organization it is the organization's, and has its name
  const full = (v) => `si:${v}${org ? `.${org.org_id}` : ''}`;
  const idHint = h('span', { class: 'field-hint', 'aria-live': 'polite' });
  const idField = h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Id'), h('div', { class: 'prefixed' }, h('span', {}, 'si:'), handle, org ? h('span', { class: 'after' }, `.${org.org_id}`) : null));
  const idEdit = h('button', { type: 'button', onclick: () => { form.idOpen = true; showId(); handle.focus(); } }, 'Change');
  const showId = () => { idField.hidden = !form.idOpen; idEdit.hidden = form.idOpen || !handle.value; };
  const next = h('button', { 'data-count': 'create.make', class: 'btn primary lg', type: 'button', disabled: true }, 'Create');
  let idOk = false;
  let seq = 0;
  let making = false;
  const settle = () => { next.disabled = making || !(name.value.trim() && idOk); };
  const setHint = (text, tone = '') => {
    idHint.className = `field-hint ${tone}`;
    idHint.textContent = text;
    showId();
  };
  const checkId = debounce(async () => {
    const v = handle.value.trim();
    const mine = seq;
    if (!ID.test(v)) return;
    try {
      const r = await api(`/api/ids/available?id=${enc(`si:${v}`)}`);
      if (mine !== seq) return;
      idOk = r.available !== false;
      if (!idOk) form.idOpen = true;
      setHint(idOk ? `${full(v)} is free. ${ID_HINT}` : r.message || `${full(v)} is taken. Try another.`, idOk ? '' : 'bad');
    } catch {
      if (mine !== seq) return;
      idOk = true;                                    // it is checked again when the account is made
      setHint(`${full(v)} couldn’t be checked right now. It’s checked again when you create it.`);
    }
    settle();
  }, 350);
  const onId = () => {
    seq += 1;
    idOk = false;
    const v = handle.value.trim();
    if (!v && form.name.trim()) { form.idOpen = true; setHint(`Give it an id too. ${ID_HINT}`); }
    else if (!v) setHint('');
    else if (!form.touched && v.length < 3) setHint('Its id needs at least 3 letters or numbers.');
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
  const shuffle = h('button', { 'data-count': 'create.picture', class: 'btn sm icon ghost photo-shuffle', type: 'button', title: 'Another picture', 'aria-label': 'Another picture' }, icon('shuffle'));
  shuffle.addEventListener('click', () => {
    if (form.photo) form.photo = null;                    // a chosen photo makes way for the creature it had
    else form.seed = newAvatarSeed();
    photo.show(null);
  });
  // The full version unfolds under the simple one, and folds away with everything in it kept.
  let more = null;
  const moreBtn = h('button', { 'data-count': 'create.more', class: 'btn ghost adv-btn', type: 'button', 'aria-expanded': 'false' }, 'Advanced', icon('caret-down'));
  const moreAt = h('div', {});
  function unfold(open) {
    form.open = open;
    if (open && !more) { more = advancedForm(ctx, form, { reuse: () => bringDialog(ctx, main) }); moreAt.append(more.node); }
    if (more) more.node.hidden = !open;
    moreBtn.setAttribute('aria-expanded', String(open));
  }
  moreBtn.addEventListener('click', () => {
    unfold(!form.open);
    if (form.open) more.node.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  });
  ctx.onLeave?.(() => { more?.shut(); more?.flush(); });

  const area = h('div', { class: 'stack', 'aria-live': 'polite' });
  const fields = h('div', { class: 'create-form' },
    h('div', { class: 'create-top' },
      h('div', { class: 'create-photo' }, photo.node, shuffle),
      h('div', { class: 'stack grow' }, field('Name', name), idField, h('div', { class: 'create-id' }, idHint, idEdit))),
    field('What is it for?', about),
    org ? useField({ ctx, form }) : null);
  const busy = (on) => {
    making = on;
    fields.inert = moreAt.inert = on;
    moreBtn.disabled = on;
    next.replaceChildren(...(on ? [h('span', { class: 'spin' }), 'Creating…'] : ['Create']));
    settle();
  };
  next.addEventListener('click', async () => {
    form.name = name.value.trim();
    form.handle = handle.value.trim();
    form.about = about.value.trim();
    more?.shut();
    await more?.flush();
    busy(true);
    const work = deploy(ctx, area, { form, spec: null, apps: form.apps });
    area.scrollIntoView({ block: 'nearest' });
    const result = await work;
    if (result.silicon || result.asked) { kept = aside; aside = null; }   // it exists now, with all of this
    if (result.asked) { sent(ctx, main, form.name); return; }
    if (result.ok) { itIsLive(ctx, result.silicon); return; }
    if (result.silicon) {
      // Made, and stopped on the way: from here it is that silicon, tried again.
      moreBtn.remove();
      let spec = result.silicon;
      const again = h('button', { class: 'btn primary lg', type: 'button' }, icon('arrow-clockwise'), 'Try again');
      again.addEventListener('click', async () => {
        again.disabled = true;
        const r = await deploy(ctx, area, { spec, apps: form.apps });
        if (r.ok) { itIsLive(ctx, r.silicon); return; }
        spec = r.silicon;
        again.disabled = false;
      });
      next.replaceWith(again);
      again.focus();
      return;
    }
    // Refused before anything was made: only the reason is left, here and beside what it is about.
    busy(false);
    const why = saying(result.error);
    area.replaceChildren(h('div', { class: 'note bad', role: 'alert' }, why));
    const at = result.error?.details?.at;
    if (at) { unfold(true); more.point(at, why); } else area.scrollIntoView({ block: 'nearest' });
    if (result.error?.code === 'exists') { form.idOpen = true; showId(); setHint(why, 'bad'); handle.focus(); return; }
    next.focus({ preventScroll: true });
  });

  main.replaceChildren(h('div', { class: 'page create-page' }, h('div', { class: 'page-in narrow' },
    ctx.silicons.length ? null : ctx.firstSteps?.(2),     // the first one: after the Home it lives in
    h('div', { class: 'page-head' }, h('h1', {}, 'New silicon'), org ? h('p', {}, `It belongs to ${org.name}.`) : null,
      form.request ? h('p', {}, `${form.request.by} asked for this one. Change what you like, then create it. `, h('button', { class: 'btn sm ghost', type: 'button', onclick: () => { kept = aside; aside = null; newSilicon(ctx, main); } }, 'Start an empty one')) : null),
    fields, moreAt, area,
    h('div', { class: 'create-foot' }, moreBtn, next))));
  if (form.open) unfold(true);
  onId();
  settle();
}

// Selecting an account only opens Review. Its key is left alone until Deploy.
async function bringDialog(ctx, main) {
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
  if (picked) reviewPage(ctx, main, { spec: picked, reuse: true, back: () => newSilicon(ctx, main) });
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
    h('label', { class: 'check-row' }, rotate, h('span', {}, 'Make a new key',
      h('span', { class: 'field-hint' }, 'Its old keys stop working at once, and it’s signed out everywhere.'))));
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
