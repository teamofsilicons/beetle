// A silicon's settings. Its custodian can change its name, photo and description, its apps, its
// models, and under Advanced what each mind reads: its prompts, DNA and genes.
// The shell calls settingsPage(ctx, main, s, section) with
// ctx = { me, home, silicons, go, events, onLeave, patch, dropped, share(s) }.
import { api, h, icon, avatar, toast, oops, spinner, field, modal, debounce, ago } from './ui.js';
import { photoPicker, uploadPhoto, newAvatarSeed, appName, APP_WORDS } from './create.js';
import { providerIcon } from './home.js';
import { logsPanel } from './logs.js';
import { KINDS, firstUp, modelControls, modelSelect, optionSummary } from './model-options.js';
import { askScope } from './model-scope.js';
import { hostStore, mindWords, mindsEditor } from './minds.js';
import { whoPage } from './org-who.js';

const enc = encodeURIComponent;
const url = (s) => `/api/silicons/${enc(s.handle)}`;
const saying = (e) => (e.hint ? `${e.message} ${e.hint}` : e.message || String(e));

const SECTIONS = [
  ['general', 'General', 'identification-card'],
  ['models', 'Models', 'brain'],
  ['apps', 'Apps', 'squares-four'],
  ['who', 'Who can use it', 'users-three'],                 // one of an organization: its guests are on it too
  ['share', 'Share', 'share-network'],
  // Behind "Advanced", which stays open while one of them is.
  ['dna', 'Prompts and DNA', 'file-code', true],
  ['info', 'Info', 'info', true],
  ['logs', 'Logs', 'terminal-window', true],
];
let advancedOpen = false;
const STATE_WORD = { running: 'Running', starting: 'Starting', paused: 'Paused', stopped: 'Stopped', crashed: 'Stopped unexpectedly' };

function switchBox(on, onChange, { disabled = false, label = '' } = {}) {
  const input = h('input', { type: 'checkbox', checked: on, disabled, 'aria-label': label });
  input.addEventListener('change', () => onChange(input.checked, input));
  return h('span', { class: 'switch' }, input, h('i', {}));
}

export async function settingsPage(ctx, main, s, section = '') {
  document.title = `${s.displayName} settings · Beetle`;
  const has = ([id]) => (id === 'who' ? !!s.org && s.can?.who !== false : id === 'share' ? !s.org : true);
  const SHOWN = SECTIONS.filter(has);
  const current = SHOWN.some(([id]) => id === section) ? section : 'general';
  const body = h('div', { class: 'page-in' });
  const bar = h('div', { class: 'apply-wrap' });
  const who = h('div', { class: 'who' });
  const e = {
    ctx, s,
    // Saves a change and keeps every part of the page on the same copy of the silicon.
    async save(patch) {
      try {
        const next = await api(url(e.s), { method: 'PATCH', body: patch });
        e.took(next);
        return true;
      } catch (err) { oops(err); return false; }
    },
    took(next) { Object.assign(e.s, next); ctx.patch(e.s); drawBar(); drawWho(); },
  };

  function drawWho() {
    who.replaceChildren(avatar(e.s), h('div', { class: 'grow' }, h('b', {}, e.s.displayName), h('small', {}, e.s.id)));
  }

  // Changes to a running silicon wait for it to be restarted with them.
  function drawBar() {
    if (!e.s.pending) { bar.replaceChildren(); return; }
    const apply = h('button', { class: 'btn sm primary', type: 'button' }, 'Apply now');
    apply.addEventListener('click', () => applyNow(apply));
    bar.replaceChildren(h('div', { class: 'apply-bar' }, h('span', {}, icon('info'), 'Saved. Your changes apply when it restarts.'), apply));
  }
  async function applyNow(btn) {
    btn.disabled = true;
    btn.replaceChildren(h('span', { class: 'spin' }), 'Restarting');
    await e.beforeApply?.();                               // text still being typed goes with it
    try {
      const r = await api(`${url(e.s)}/deploy`, { method: 'POST', body: {} });
      if (!r.ok) {
        modal({ title: 'It wasn’t restarted', body: h('div', { class: 'stack' }, h('p', { class: 'lead' }, 'Its files didn’t pass the check, so it keeps running as it was.'),
          h('div', { class: 'issues' }, (r.check?.issues || []).slice(0, 8).map((i) => h('div', { class: `issue ${i.level}` }, h('b', {}, `line ${i.line}`), h('div', {}, i.message))))) });
        if (r.silicon) e.took(r.silicon);
      } else {
        e.took(r.silicon);
        const missing = (r.apps || []).filter((a) => !a.ok).map((a) => appName(a.app));
        toast(missing.length ? `Restarted, but ${missing.join(', ')} couldn’t be installed.` : `${e.s.displayName} restarted with your changes.`, missing.length ? 'bad' : '');
        if (current === 'apps' || current === 'general') draw();
      }
    } catch (err) { oops(err); }
    drawBar();
  }

  if (SHOWN.find(([id]) => id === current)[3]) advancedOpen = true;
  const tab = ([id, label, ic, deep]) => h('button', {
    class: 'nav-item', type: 'button', 'aria-current': id === current ? 'page' : null, 'data-deep': deep || null, hidden: deep && !advancedOpen,
    onclick: () => (id === 'share' ? ctx.share(e.s) : ctx.go(`#/s/${e.s.handle}/settings/${id}`)),
  }, icon(ic), label);
  const more = h('button', { class: 'nav-item more', type: 'button', 'aria-expanded': String(advancedOpen), onclick: () => {
    advancedOpen = !advancedOpen;
    more.setAttribute('aria-expanded', String(advancedOpen));
    for (const b of nav.querySelectorAll('[data-deep]')) b.hidden = !advancedOpen;
    if (advancedOpen) nav.querySelector('[data-deep]').scrollIntoView({ block: 'nearest', inline: 'nearest' });
  } }, icon('caret-down'), 'Advanced');
  const nav = h('nav', { class: 'settings-nav', 'aria-label': 'Settings' },
    h('button', { class: 'nav-item back', type: 'button', onclick: () => ctx.go(`#/s/${e.s.handle}`) }, icon('caret-left'), 'Back to chat'),
    who,
    // On a narrow screen the sections are one row that scrolls sideways on its own, so the way
    // back beside it never scrolls out of reach.
    h('div', { class: 'settings-tabs' }, SHOWN.filter((x) => !x[3]).map(tab), more, SHOWN.filter((x) => x[3]).map(tab)));
  main.replaceChildren(h('div', { class: 'settings' }, nav, h('div', { class: 'settings-body' }, bar, body)));
  // Keep the open section in view (in that row, on a narrow screen).
  nav.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  drawWho();
  drawBar();

  const head = (title) => h('div', { class: 'page-head' }, h('h1', {}, title));
  // In an organization others write to it too, and every opening is noted there: that is said before its log opens.
  let logOpen = false;
  const logWord = () => h('div', { class: 'stack' }, h('p', { class: 'lead' }, `What people wrote to ${e.s.displayName} can be in here. That you opened it is noted in ${ctx.me.org?.name || 'the organization'}’s activity.`),
    h('div', { class: 'row wrap' }, h('button', { class: 'btn', type: 'button', onclick: () => ctx.go(`#/s/${e.s.handle}/settings`) }, 'Go back'),
      h('button', { class: 'btn', type: 'button', onclick: () => { logOpen = true; draw(); body.querySelector('h1')?.setAttribute('tabindex', '-1'); body.querySelector('h1')?.focus(); } }, 'Open the log')));
  function draw() {
    if (current === 'general') body.replaceChildren(head('General'), general(e));
    else if (current === 'models') body.replaceChildren(head('Models'), models(e));
    else if (current === 'dna') body.replaceChildren(head('Prompts and DNA'), dna(e));
    else if (current === 'apps') body.replaceChildren(head('Apps'), apps(e));
    else if (current === 'who') body.replaceChildren(head('Who can use it'), whoPage(e, { still: () => body.isConnected }));
    else if (current === 'info') body.replaceChildren(head('Info'), info(e));
    else if (current === 'logs') body.replaceChildren(head('Logs'), e.s.org && !logOpen ? logWord() : logsPanel(e));
    else body.replaceChildren(head('Share'), h('div', {}, h('button', { class: 'btn primary', type: 'button', onclick: () => ctx.share(e.s) }, icon('share-network'), 'Share this silicon')));
  }
  draw();
  // Its state changes while the page is open.
  ctx.onLeave(ctx.events(e.s.handle, (ev) => {
    if (ev.type !== 'status' && ev.type !== 'doing') return;
    e.s.status = ev.type === 'doing' ? { ...e.s.status, doing: ev.doing } : ev.status;
    body.querySelector('[data-live="status"]')?.replaceWith(statusLine(e));
  }));
}

// ---------- general ----------

function statusLine(e) {
  const { state: st = 'stopped', doing } = e.s.status || {};
  const working = st === 'running' && doing;
  return h('div', { class: 'status-line', 'data-live': 'status', 'data-state': working ? 'working' : st }, h('i', {}), working ? doing.say : STATE_WORD[st] || st,
    e.s.status?.lastError && st !== 'running' ? h('small', {}, e.s.status.lastError) : null);
}

function general(e) {
  const { s, ctx } = e;
  const name = h('input', { class: 'input', value: s.displayName, maxlength: '60' });
  const about = h('textarea', { class: 'textarea', rows: '4', maxlength: '400', placeholder: 'What is it for?' });
  about.value = s.description || '';
  const saved = h('span', { class: 'field-hint saved', 'aria-live': 'polite' });
  const save = debounce(async () => {
    if (!name.value.trim()) return;
    if (await e.save({ displayName: name.value.trim(), description: about.value.trim() })) { saved.textContent = 'Saved'; setTimeout(() => { saved.textContent = ''; }, 1600); }
  }, 600);
  name.addEventListener('input', save);
  about.addEventListener('input', save);

  // The tile shows the last photo change asked for: an earlier one's answer doesn't redraw it.
  let asked = 0;
  const photo = photoPicker({
    current: s.pfp || null, size: 'lg', fallback: () => avatar({ ...s, pfp: null }, 'xl'),
    onPick: async (file) => {
      const mine = ++asked;
      try {
        e.took(await uploadPhoto(s.handle, file));
        // Kept here, but Silicon Accounts didn't take it yet: Beetle gives it again when this silicon is next opened.
        if (s.pfpSynced === false) toast('Saved here. Other apps still show the old one.', 'bad'); else toast('Photo saved.');
      } catch (err) { oops(err); if (mine === asked) photo.show(s.pfp || null); }
      offerClear();
    },
  });
  // Taking a chosen photo away brings its pixel creature back. Its creature (drawn by Iris) is
  // already that, so then the button isn't offered.
  const customize = h('button', { 'data-count': 'silicon.picture', class: 'btn sm ghost', type: 'button' }, icon('shuffle'), 'Customize avatar');
  customize.addEventListener('click', () => {
    let seed = newAvatarSeed();
    const face = () => avatar({ ...s, seed, pfp: null }, 'xl');
    const preview = h('div', { class: 'create-photo' }, face());
    const shuffle = h('button', { class: 'btn secondary', type: 'button', onclick: () => {
      seed = newAvatarSeed();
      preview.replaceChildren(face());
    } }, icon('shuffle'), 'Shuffle');
    modal({
      title: 'Pixel avatar', body: h('div', { class: 'create-photo' }, preview, shuffle),
      actions: [{ label: 'Cancel' }, { label: 'Save', kind: 'primary', run: async () => {
        const mine = ++asked;
        shuffle.disabled = true;
        try {
          e.took(await api(`${url(s)}/avatar`, { method: 'PUT', body: { pfpSeed: seed } }));
          if (mine === asked) photo.show(s.pfp || null);
          offerClear();
        } finally { shuffle.disabled = false; }
      } }],
    });
  });
  const clear = h('button', { class: 'btn sm ghost', type: 'button' }, 'Use its pixel face');
  const offerClear = () => { clear.hidden = !s.pfp; };
  offerClear();
  clear.addEventListener('click', async () => {
    const mine = ++asked;
    clear.disabled = true;
    try { e.took(await api(`${url(s)}/photo`, { method: 'DELETE' })); if (mine === asked) photo.show(s.pfp || null); } catch (err) { oops(err); }
    clear.disabled = false;
    offerClear();
  });

  // What each button does shows on hover, so the card stays one line.
  const act = (label, ic, action, kind = '', tip = '') => {
    const b = h('button', { class: `btn sm ${kind}`, type: 'button', title: tip || null }, icon(ic), label);
    b.addEventListener('click', async () => {
      b.disabled = true;
      try { e.took(await api(`${url(s)}/action`, { method: 'POST', body: { action } })); redrawRun(); } catch (err) { oops(err); }
      b.disabled = false;
    });
    return b;
  };
  const run = h('div', { class: 'card run-card' });
  function redrawRun() {
    const st = s.status?.state || 'stopped';
    const on = st === 'running' || st === 'starting';
    run.replaceChildren(statusLine(e),
      h('div', { class: 'row wrap' },
        on ? act('Pause', 'pause', 'pause', '', 'It stops answering until you start it again. Nothing is lost.') : act('Start', 'play', 'resume', 'primary', 'It picks up where it left off.'),
        on ? act('Restart', 'arrow-clockwise', 'restart') : null));
  }
  redrawRun();

  const remove = h('button', { 'data-count': 'silicon.remove', class: 'btn danger', type: 'button' }, icon('trash'), 'Remove this silicon');
  remove.addEventListener('click', () => removeBox(ctx, s));

  return h('div', { class: 'stack' },
    run,
    h('div', { class: 'card' }, h('div', { class: 'create-top' },
      h('div', { class: 'create-photo' }, photo.node, customize, clear),
      h('div', { class: 'stack grow ident-fields' },
        field('Name', name),
        field('Id', h('input', { class: 'input mono', value: s.id, disabled: true, title: 'Its address on Silicon. It can’t be changed.' })),
        field('About', about),
        saved))),
    s.can?.remove === false ? null : h('div', { class: 'remove-row' }, remove));
}

async function removeBox(ctx, s) {
  const typed = h('input', { class: 'input mono', placeholder: s.id, spellcheck: 'false', autocomplete: 'off' });
  const also = h('input', { type: 'checkbox' });
  const dev = ctx.me.host.dev;
  const done = await modal({
    title: `Remove ${s.displayName}?`,
    body: h('div', { class: 'stack' },
      h('p', { class: 'lead' }, `It stops, and its memory, its files and ${s.org ? 'every chat with it go too, for everyone who uses it' : 'your chat with it go too'}. You can’t get them back.`),
      dev ? null : h('label', { class: 'check-row' }, also, h('span', {}, h('b', {}, `Give up its id, ${s.id}, too`), h('span', { class: 'field-hint' }, 'Leave this off if you may want to make a silicon with this id again. It would start with an empty memory.'))),
      field(`Type ${s.id} to confirm`, typed)),
    actions: [{ label: 'Keep it' }, { label: `Remove ${s.displayName}`, kind: 'danger', run: async () => {
      if (typed.value.trim() !== s.id) { toast(`Type ${s.id} to confirm.`, 'bad'); return false; }
      await api(url(s), { method: 'DELETE', body: { confirm: s.id, deleteAccount: also.checked } });
      return true;
    } }],
  });
  if (!done) return;
  ctx.dropped(s.handle);
  toast(`${s.displayName} is gone.`);
}

// ---------- models ----------

function models(e) {
  const { s, ctx } = e;
  const box = h('div', { class: 'stack' }, spinner('Looking at what your Home can run…'));
  // What each mind runs on right now is read beside the Home's list, and written under its picker
  // when it comes: at first, after a change, after it is deployed again, and after its turns (at most
  // every 10 s). One read at a time: asking during one reads once more when it is back.
  let now = null;
  let reading = false;
  let more = false;
  let retried = false;
  let retry = 0;
  const lines = new Map();                                 // a mind's name → the line under its picker
  const tuning = new Set();                                // minds whose thinking and speed are open
  let fill = () => {};
  const refresh = async () => {
    if (reading) { more = true; return; }
    reading = true;
    try {
      do {
        more = false;
        const got = await api(`${url(s)}/models/now`).catch(() => null);
        if (!box.isConnected) return;                      // the page is gone
        now = got;
        for (const isi of s.isis || []) if (lines.has(isi.name)) fill(isi, lines.get(isi.name));
      } while (more);
    } finally { reading = false; }
    // omni couldn't say in time for some mind (it may be reading every provider's usage): once more, a little later.
    const unsure = Object.values(now?.minds || {}).some((m) => m.next === null);
    if (!unsure) { retried = false; clearTimeout(retry); } else if (!retried) { retried = true; retry = setTimeout(refresh, 15000); }
  };
  refresh();
  let last = Date.now();
  let later = 0;
  const again = () => {
    clearTimeout(later);
    const wait = last + 10000 - Date.now();
    if (wait > 0) { later = setTimeout(again, wait); return; }
    last = Date.now();
    refresh();
  };
  ctx.onLeave(ctx.events(s.handle, (ev) => {
    if (!box.isConnected) return;
    if (ev.type === 'reconnected') loadCatalog();
    if (ev.type === 'turn.end' || ev.type === 'reconnected') again();
    else if (ev.type === 'deploy' && ev.step === 'done') refresh();     // Apply now: its picks run now
  }));

  // The live routing lines and the options come from different reads. A new Omni may
  // be serving the Home after a reconnect, even if this page has stayed open throughout.
  let catalogRead = 0;
  let checked = 0;
  let signature = '';
  let saving = false;
  let redraw;
  const foreground = () => {
    if (box.isConnected && !document.hidden && Date.now() - checked >= 60000) loadCatalog();
  };
  document.addEventListener('visibilitychange', foreground);
  ctx.onLeave(() => {
    clearTimeout(later);
    clearTimeout(retry);
    document.removeEventListener('visibilitychange', foreground);
  });
  async function loadCatalog() {
    const seq = ++catalogRead;
    let got;
    try { got = await api('/api/home/models'); } catch (err) {
      if (seq === catalogRead && box.isConnected && !signature) box.replaceChildren(h('div', { class: 'note bad' }, saying(err)));
      return;
    }
    if (seq !== catalogRead || !box.isConnected) return;
    checked = Date.now();
    // Every account of the Home by the name its Home page shows, signed in or not.
    const accounts = new Map((ctx.home?.providers || []).flatMap((p) => p.accounts || []).map((a) => [a.id, a]));
    const names = new Map([...accounts.values()].map((a) => [a.id, a.name]));
    const next = JSON.stringify([got, [...names]]);
    if (next === signature) return;
    signature = next;
    // A silicon made with a list of its own models picks from that list, by name.
    const own = s.omni?.models || [];
    const byAddress = new Map(got.models.map((m) => [m.address, m]));
    const place = (x) => [x.label, names.get(x.account) || x.accountName, optionSummary(x, byAddress.get(x.address))].filter(Boolean).join(' · ');
    // omni passes over an account that has run out or is signed out; the Home knows which.
    const why = (x) => {
      if (x.healthy) return '';
      const a = accounts.get(x.account);
      return !a ? ' (can’t run now)' : a.connected ? ' (used up)' : ' (signed out)';
    };
    // "Now" is the newest conversation of the mind. One started on another setting, or moved to
    // another model when its own ran out, moves to what comes after "then" with a message soon
    // (beetle_runner.py, settle); a silicon with its own list does so by itself. A pick saved while
    // it runs waits for a restart
    // (m.waits): until then the mind runs what it was deployed with, which is what is shown.
    fill = (isi, line) => {
      const m = now?.live && Object.hasOwn(now.minds || {}, isi.name) ? now.minds[isi.name] : null;
      const next = m?.next;                                // null: omni couldn't say in time
      line.title = next?.length ? ['Tries in this order:', ...next.map((x, i) => `${i + 1}. ${place(x)}${why(x)}`)].join('\n') : '';
      const chat = m?.sessions?.find((x) => x.address);
      const upcoming = next?.length && firstUp(next);
      const stays = chat && !own.length && upcoming && (upcoming.address !== chat.address ||
        upcoming.effort !== chat.effort || upcoming.fast !== chat.fast);
      const tail = (text) => [', ', h('span', { class: 'faint' }, text)];
      const picked = !!m?.waits;
      if (!m) line.replaceChildren();
      else if (chat) line.replaceChildren(`Now: ${place(chat)}`, ...(picked ? tail('your pick after it restarts') : stays ? tail(`then ${place(upcoming)}`) : []));
      else if (!next) line.replaceChildren('Couldn’t check right now');
      else if (next.length) line.replaceChildren(`Next chat: ${place(firstUp(next))}`, ...(picked ? tail('your pick after it restarts') : []));
      else line.replaceChildren(picked ? 'Your pick applies after it restarts' : 'Nothing in your Home can run this yet');
    };
    const save = async (patch, focus) => {
      if (saving) return false;
      saving = true;
      box.inert = true;
      box.setAttribute('aria-busy', 'true');
      const ok = await e.save(patch);
      box.inert = false;
      box.removeAttribute('aria-busy');
      saving = false;
      redraw(focus);
      if (ok && box.isConnected) refresh();
      return ok;
    };
    // A model, a thinking level or a speed someone picked can be this silicon's own or the Home's, for
    // every silicon that follows it: it asks which. Going back to the Home's, or to another kind of
    // work, is only ever about this one.
    const kindOf = (id) => got.categories?.find((c) => c.id === id);
    const choose = async (isi, { model = isi.model, options = isi.modelOptions || {} }, focus) => {
      const kind = kindOf(isi.model) || kindOf(isi.baseModel);
      const had = isi.modelOptions || {};
      const pinned = model !== isi.model && !kindOf(model);
      const set = Object.keys(options).some((k) => options[k] !== had[k]);
      if (!own.length && kind && (pinned || (model === isi.model && set))) {
        const scope = await askScope({ s, kind: kind.id, model: pinned || !kindOf(model) ? byAddress.get(model) : null, options });
        if (!scope) { redraw(focus); return; }
        if (scope === 'all') {
          // This one follows the Home like the rest from here on.
          if (isi.model !== kind.id || isi.modelOptions) await save({ models: { [isi.name]: kind.id }, modelOptions: { [isi.name]: {} } }, focus);
          else redraw(focus);
          loadCatalog();
          refresh();
          return;
        }
      }
      const patch = model !== isi.model ? { models: { [isi.name]: model } } : { modelOptions: { [isi.name]: options } };
      if (await save(patch, focus) && kindOf(model) && model !== isi.baseModel && patch.models) toast(`Only ${s.displayName} changed. It now follows your Home’s “${KINDS[model] || model}” list here.`);
    };
    const picker = (isi) => {
      if (own.length) {
        const sel = h('select', { class: 'select', 'aria-label': `Model for ${mindWords(isi.name)[0]}` },
          h('option', { value: '', selected: !own.some((m) => m.name === isi.model) }, `Its default (${s.omni.default || own[0].name})`),
          own.map((m) => h('option', { value: m.name, selected: isi.model === m.name }, `${m.name} · ${m.address}`)));
        return sel;
      }
      return modelSelect({ name: mindWords(isi.name)[0], value: isi.model, base: isi.baseModel, got, names });
    };
    // Most people have never met "Let your Home pick", so it says once what it does.
    const hint = [
      own.length ? null : 'With “Let your Home pick”, it moves to the next model by itself when one runs out. ',
      got.models.length ? h('a', { href: '#/home' }, 'Add an account for more models') : null,
    ].filter(Boolean);
    redraw = (focus) => {
      if (saving || !box.isConnected || signature !== next) return;
      const focused = focus || (box.contains(document.activeElement) ? document.activeElement.getAttribute('aria-label') : null);
      lines.clear();
      box.replaceChildren(...[
        got.models.length ? null : h('div', { class: 'note warn' }, 'No account is connected to your Home, so there are no models to pick from. ', h('a', { href: '#/home' }, 'Open your Home')),
        h('div', { class: 'list' }, (s.isis || []).map((isi) => {
          const [title, text] = mindWords(isi.name);
          const sel = picker(isi);
          const address = own.length ? own.find((m) => m.name === (sel.value || s.omni.default))?.address || own[0].address : sel.value;
          const category = got.categories?.find((c) => c.id === address);
          const top = category && firstUp(category.order);
          const inherited = category && { effort: top?.effort, fastMode: top?.fast, ...category.options };
          const controls = modelControls({ name: title, options: isi.modelOptions, model: byAddress.get(address), inherited,
            onChange: (options, key, focus) => choose(isi, { options }, focus),
          });
          const pick = (model) => save({ models: { [isi.name]: model } }, sel.getAttribute('aria-label'));
          sel.addEventListener('change', () => choose(isi, { model: sel.value }, sel.getAttribute('aria-label')));
          const line = h('div', { class: 'mind-now' });
          // Its thinking and speed are for the few who want them; what is set shows without opening it.
          const set = isi.modelOptions && optionSummary({ effort: isi.modelOptions.effort, fast: isi.modelOptions.fastMode });
          const deep = h('details', { class: 'mind-deep', open: tuning.has(isi.name) }, h('summary', {}, 'Thinking and speed', set ? h('span', { class: 'badge info' }, set) : null), controls);
          deep.addEventListener('toggle', () => { if (deep.open) tuning.add(isi.name); else tuning.delete(isi.name); });
          lines.set(isi.name, line);
          fill(isi, line);
          return h('div', { class: 'mind' },
            h('div', { class: 'grow mind-title' },
              h('div', {}, h('b', { title: `${text} (${isi.name})` }, title)),
              (isi.baseModel && isi.model !== isi.baseModel) || isi.modelOptions
                ? h('button', { class: 'btn sm ghost', type: 'button', 'aria-label': 'Reset the model for ' + title, onclick: () => pick('') }, icon('arrow-counter-clockwise'), 'Reset') : null),
            h('div', { class: 'mind-pick' }, sel, line, deep));
        })),
        hint.length ? h('p', { class: 'field-hint' }, hint) : null,
      ].filter(Boolean));
      if (focused) [...box.querySelectorAll('select')].find((sel) => sel.getAttribute('aria-label') === focused)?.focus({ preventScroll: true });
    };
    redraw();
  }
  loadCatalog();
  return box;
}

// ---------- prompts and DNA ----------

// Each change is saved as it is made and waits for a restart, like the rest of these pages.
function dna(e) {
  const { s, ctx } = e;
  const box = h('div', { class: 'stack' }, spinner('Reading its prompts…'));
  const at = `${url(s)}/minds`;
  let editor = null;
  const bar = h('div', { class: 'row wrap parts-bar' });
  const saved = h('span', { class: 'field-hint', 'aria-live': 'polite' });
  const took = (v, justSaved) => {
    const dnaOf = new Map(v.minds.map((m) => [m.name, m.dna.map((p) => p.entry)]));
    e.took({ pending: v.pending, genes: v.genes.filter((g) => g.on).map((g) => ({ ref: g.id })), isis: (s.isis || []).map((i) => ({ ...i, dna: dnaOf.get(i.name) || i.dna })) });
    drawBar(v);
    if (!justSaved) return;
    saved.textContent = 'Saved';
    setTimeout(() => { saved.textContent = ''; }, 1600);
  };
  const store = hostStore(at, { running: s.stage === 'deployed', took, clash: (patch) => editor.clash(patch) });
  // Undo is what waits, dropped; once nothing waits, what the last restart replaced, put back.
  function drawBar(view) {
    const waits = !!view.canUndo?.waiting;
    const undo = !store.locked && view.canUndo ? h('button', { class: 'btn sm', type: 'button', onclick: async () => {
      await editor.flush();
      undo.disabled = true;
      try { store.take(await api(`${at}/undo`, { method: 'POST' })); editor.draw(); toast(waits ? 'Your changes were dropped.' : 'What it had before is back. It applies when it restarts.'); } catch (err) { oops(err); }
      undo.disabled = false;
    } }, icon('arrow-u-up-left'), waits ? 'Undo my changes' : `Go back to before ${view.canUndo.by === 'default' ? 'the new default' : new Date(view.canUndo.at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}`) : null;
    bar.replaceChildren(...[h('p', { class: 'grow' }, `What ${s.displayName} is told, part by part. A mind is one of the ways it thinks; its DNA is the list it reads first.`), saved, undo].filter(Boolean));
  }
  (async () => {
    try { await store.load(); } catch (err) { box.replaceChildren(h('div', { class: 'note bad' }, saying(err))); return; }
    if (!box.isConnected) return;
    editor = mindsEditor(store);
    box.replaceChildren(...[
      store.locked ? h('p', { class: 'note' }, 'This silicon has a hand-written file. Edit that file directly to change what it reads.') : null,
      bar, editor.node].filter(Boolean));
  })();
  ctx.onLeave(() => editor?.flush());
  // Applied, here or elsewhere: what was waiting is in use now.
  ctx.onLeave(ctx.events(s.handle, async (ev) => {
    if (ev.type !== 'deploy' || ev.step !== 'done' || !editor || !box.isConnected) return;
    try { await store.load(); if (!editor.node.contains(document.activeElement)) editor.draw(); } catch { /* the next change reads it again */ }
  }));
  e.beforeApply = () => editor?.flush();
  return box;
}

// ---------- apps ----------

function apps(e) {
  const { s } = e;
  // The always-on apps stay hidden until the store answers, so an empty box never shows.
  const core = h('div', { class: 'list app-list', hidden: true });
  const rest = h('div', { class: 'list app-list' }, h('div', { class: 'item' }, spinner('Loading apps')));
  const coreLabel = h('div', { class: 'section-label', hidden: true }, 'Always on');
  const note = h('div', {});
  let q = '';
  const logo = (a) => h('span', { class: 'logo', style: a.icon ? { backgroundImage: `url("${encodeURI(a.icon)}")` } : null }, a.icon ? '' : (a.name || a.id).replace(/^Silicon\s+/, '').slice(0, 2));
  const row = (a) => {
    const base = (s.baseApps || []).includes(a.id);
    return h('div', { class: 'item' }, logo(a),
      h('div', { class: 'grow' }, h('b', {}, a.name || a.id), h('p', {}, a.core ? a.why || a.tagline : a.tagline || APP_WORDS[a.id]?.[1] || '')),
      h('div', { class: 'item-actions' },
        !a.core && base ? h('span', { class: 'badge', title: 'Comes with Classic' }, 'Default') : null,
        a.core ? switchBox(true, () => {}, { disabled: true, label: a.name })
          : switchBox(s.apps.includes(a.id), (on, input) => e.save({ apps: on ? [...s.apps, a.id] : s.apps.filter((x) => x !== a.id) }).then((ok) => { if (!ok) input.checked = !on; }), { label: a.name })));   // put back if it was not saved
  };
  async function load() {
    let r;
    try { r = await api(`/api/catalog/apps${q ? `?q=${enc(q)}` : ''}`); } catch (err) { rest.replaceChildren(h('div', { class: 'item' }, err.message)); return; }
    note.replaceChildren(r.store_ok ? '' : h('div', { class: 'note' }, 'The app store can’t be reached right now. These are the apps it already has.'));
    const c = r.items.filter((a) => a.core);
    const o = r.items.filter((a) => !a.core && !['silicon', 'omni'].includes(a.id));
    for (const id of s.apps) if (!q && !o.some((a) => a.id === id)) o.unshift({ id, name: appName(id), tagline: 'Not in the store right now' });
    // What it has first, then everything else it could have.
    o.sort((a, b) => Number(s.apps.includes(b.id)) - Number(s.apps.includes(a.id)));
    core.replaceChildren(...c.map(row));
    core.hidden = !c.length || !!q;
    coreLabel.hidden = core.hidden;
    rest.replaceChildren(...(o.length ? o.map(row) : [h('div', { class: 'item muted' }, q ? `No app matches “${q}”.` : 'No other apps in the store.')]));
  }
  const search = h('input', { class: 'input', type: 'search', placeholder: 'Search apps', 'aria-label': 'Search apps' });
  search.addEventListener('input', debounce(() => { q = search.value.trim(); load(); }, 250));
  load();
  return h('div', { class: 'stack' },
    h('label', { class: 'search' }, icon('magnifying-glass'), search), note,
    rest,
    h('div', {}, coreLabel, core));
}

// ---------- info ----------

function info(e) {
  const { s, ctx } = e;
  const accounts = ctx.home?.connected || [];
  const date = (iso) => (iso ? new Date(iso).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : '');
  const st = s.status || {};
  const baseWord = String(s.base || '').replace(/^(beetle|s):/, '');
  const baseName = baseWord ? baseWord[0].toUpperCase() + baseWord.slice(1) : 'Nothing: it was written by hand';
  const files = h('div', { class: 'stack' }, spinner('Reading its files…'));
  const view = h('pre', { class: 'file' });
  let open = '';
  const show = async (path, node) => {
    open = path;
    files.querySelectorAll('.file-tab').forEach((b) => b.setAttribute('aria-pressed', String(b === node)));
    view.textContent = 'Loading…';
    try {
      const r = path === '' ? await api(`${url(s)}/file`) : await api(`${url(s)}/files/${path.split('/').map(enc).join('/')}`);
      if (open === path) view.textContent = r.text || '(empty)';
    } catch (err) { if (open === path) view.textContent = saying(err); }
  };
  (async () => {
    let list = [];
    try { list = (await api(`${url(s)}/files`)).items; } catch { /* the main file is still shown */ }
    const tab = (path, label, tip) => {
      const b = h('button', { class: 'file-tab', type: 'button', 'aria-pressed': 'false', title: tip || null }, label);
      b.addEventListener('click', () => show(path, b));
      return b;
    };
    // Few people know what a .silicon file is, so its tab says so on hover.
    const first = tab('', `${s.handle}.silicon`, 'The silicon itself: its minds, what they read, and what happens when something arrives. Beetle writes it from its base and these settings.');
    files.replaceChildren(
      h('div', { class: 'file-tabs' }, first, list.filter((f) => !/\.silicon$/.test(f.path || f)).map((f) => tab(f.path || f, f.path || f))),
      view);
    show('', first);
  })();
  return h('div', { class: 'stack' },
    h('div', { class: 'card' }, h('dl', { class: 'facts' },
      h('dt', {}, 'Id'), h('dd', { class: 'mono' }, s.id),
      h('dt', {}, 'Custodian'), h('dd', { class: 'mono' }, s.owner),
      h('dt', {}, 'Made from'), h('dd', {}, baseName, baseName === 'Classic' ? h('span', { class: 'muted' }, ' · three minds') : null),
      h('dt', {}, 'Minds'), h('dd', {}, h('div', { class: 'chips' }, (s.isis || []).map((i) => h('span', { class: 'chip' }, [i.name, KINDS[i.model] || i.model || (s.omni?.default ? `${s.omni.default} unless changed` : '')].filter(Boolean).join(' · '))))),
      h('dt', {}, 'Genes'), h('dd', {}, (s.genes || []).length ? h('div', { class: 'chips' }, s.genes.map((g) => h('span', { class: 'chip' }, String(g.ref).replace(/^\w+:/, '')))) : 'None'),
      h('dt', {}, 'Apps'), h('dd', {}, h('div', { class: 'chips' }, [...new Set([...(s.coreApps || []), ...(s.apps || [])])].map((a) => h('span', { class: 'chip' }, appName(a))))),
      h('dt', {}, 'Thinks with'), h('dd', {}, accounts.length ? h('div', { class: 'chips' }, accounts.map((a) => h('span', { class: 'chip' }, providerIcon(a.provider), a.name))) : h('span', { class: 'muted' }, 'No account in your Home is signed in')),
      h('dt', {}, 'Created'), h('dd', {}, date(s.createdAt)),
      h('dt', {}, 'Last deployed'), h('dd', {}, s.deployedAt ? `${date(s.deployedAt)} · ${ago(s.deployedAt)}` : 'Never'),
      h('dt', {}, 'State'), h('dd', {}, `${STATE_WORD[st.state] || st.state || 'Stopped'}${st.since ? ` since ${date(st.since)}` : ''}`),
      st.streamUrl ? [h('dt', {}, 'Live work'), h('dd', {}, h('a', { href: st.streamUrl, target: '_blank', rel: 'noopener' }, 'Watch on Silicon Stream'), h('span', { class: 'muted' }, ' · everything it does, only for you'))] : null,
      st.activityUrl ? [h('dt', {}, 'For everyone'), h('dd', {}, h('a', { href: st.activityUrl, target: '_blank', rel: 'noopener' }, 'See when it’s at work'), h('span', { class: 'muted' }, ' · only that it reads a file or uses git, never which or for whom'))] : null)),
    h('div', {}, h('div', { class: 'section-label' }, 'Files'), files));
}

// ---------- logs ----------
// The Logs page is logs.js (logsPanel).
