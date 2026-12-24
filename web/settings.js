// A silicon's settings. Its custodian can change its name, photo and description, its apps, its
// models, and the managed DNA entries each mind reads. The selected base and genes stay fixed.
// The shell calls settingsPage(ctx, main, s, section) with
// ctx = { me, home, silicons, go, events, onLeave, patch, dropped, share(s) }.
import { api, h, icon, avatar, toast, oops, spinner, field, modal, debounce, ago } from './ui.js';
import { photoPicker, uploadPhoto, newAvatarSeed, appName, APP_WORDS } from './create.js';
import { providerIcon } from './home.js';
import { logsPanel } from './logs.js';
import { modelControls, optionSummary } from './model-options.js';

const enc = encodeURIComponent;
const url = (s) => `/api/silicons/${enc(s.handle)}`;
const saying = (e) => (e.hint ? `${e.message} ${e.hint}` : e.message || String(e));

const SECTIONS = [
  ['general', 'General', 'identification-card'],
  ['models', 'Models', 'brain'],
  ['dna', 'DNA', 'file-code'],
  ['apps', 'Apps', 'squares-four'],
  ['share', 'Share', 'share-network'],
  ['info', 'Info', 'info'],
  ['logs', 'Logs', 'terminal-window'],
];
const STATE_WORD = { running: 'Running', starting: 'Starting', paused: 'Paused', stopped: 'Stopped', crashed: 'Stopped unexpectedly' };
// What each mind of a Classic silicon does, for people who have never heard the word "isi".
// The first words are the row's title; the rest shows on hover.
const MINDS = {
  intuit: ['Talks with you', 'Reads every message and answers. Quick by default.'],
  advisor: ['Thinks things through', 'Called in for hard questions and plans. Careful by default.'],
  worker: ['Does the work', 'Runs tasks from start to end: files, code, the web.'],
  main: ['Its one mind', 'Talks with you and does the work.'],
};
const KINDS = {
  fast: 'Fast', code: 'Good at code', research: 'Careful and thorough', design: 'Good at design', economy: 'Cheapest that does the job', 'open-weight': 'Open models only',
  general: 'General', writing: 'Writing', gpt: 'GPT', gemini: 'Gemini', claude: 'Claude',
};

function switchBox(on, onChange, { disabled = false, label = '' } = {}) {
  const input = h('input', { type: 'checkbox', checked: on, disabled, 'aria-label': label });
  input.addEventListener('change', () => onChange(input.checked, input));
  return h('span', { class: 'switch' }, input, h('i', {}));
}

export async function settingsPage(ctx, main, s, section = '') {
  document.title = `${s.displayName} settings · Beetle`;
  const current = SECTIONS.some(([id]) => id === section) ? section : 'general';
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

  const nav = h('nav', { class: 'settings-nav', 'aria-label': 'Settings' },
    h('button', { class: 'nav-item back', type: 'button', onclick: () => ctx.go(`#/s/${e.s.handle}`) }, icon('caret-left'), 'Back to chat'),
    who,
    // On a narrow screen the sections are one row that scrolls sideways on its own, so the way
    // back beside it never scrolls out of reach.
    h('div', { class: 'settings-tabs' }, SECTIONS.map(([id, label, ic]) => h('button', {
      class: 'nav-item', type: 'button', 'aria-current': id === current ? 'page' : null,
      onclick: () => (id === 'share' ? ctx.share(e.s) : ctx.go(`#/s/${e.s.handle}/settings/${id}`)),
    }, icon(ic), label))));
  main.replaceChildren(h('div', { class: 'settings' }, nav, h('div', { class: 'settings-body' }, bar, body)));
  // Keep the open section in view (in that row, on a narrow screen).
  nav.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  drawWho();
  drawBar();

  const head = (title) => h('div', { class: 'page-head' }, h('h1', {}, title));
  function draw() {
    if (current === 'general') body.replaceChildren(head('General'), general(e));
    else if (current === 'models') body.replaceChildren(head('Models'), models(e));
    else if (current === 'dna') body.replaceChildren(head('DNA'), dna(e));
    else if (current === 'apps') body.replaceChildren(head('Apps'), apps(e));
    else if (current === 'info') body.replaceChildren(head('Info'), info(e));
    else if (current === 'logs') body.replaceChildren(head('Logs'), logsPanel(e));
    else body.replaceChildren(head('Share'), h('div', {}, h('button', { class: 'btn primary', type: 'button', onclick: () => ctx.share(e.s) }, icon('share-network'), 'Share this silicon')));
  }
  draw();
  // Its state changes while the page is open.
  ctx.onLeave(ctx.events(e.s.handle, (ev) => {
    if (ev.type !== 'status') return;
    e.s.status = ev.status;
    body.querySelector('[data-live="status"]')?.replaceWith(statusLine(e));
  }));
}

// ---------- general ----------

function statusLine(e) {
  const st = e.s.status?.state || 'stopped';
  return h('div', { class: 'status-line', 'data-live': 'status', 'data-state': st }, h('i', {}), STATE_WORD[st] || st,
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
  const customize = h('button', { class: 'btn sm ghost', type: 'button' }, icon('shuffle'), 'Customize avatar');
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

  const remove = h('button', { class: 'btn danger', type: 'button' }, icon('trash'), 'Remove this silicon');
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
    h('div', { class: 'remove-row' }, remove));
}

async function removeBox(ctx, s) {
  const typed = h('input', { class: 'input mono', placeholder: s.id, spellcheck: 'false', autocomplete: 'off' });
  const also = h('input', { type: 'checkbox' });
  const dev = ctx.me.host.dev;
  const done = await modal({
    title: `Remove ${s.displayName}?`,
    body: h('div', { class: 'stack' },
      h('p', { class: 'lead' }, 'It’s stopped and taken out of your Home. Its conversations in Beetle go with it.'),
      dev ? null : h('label', { class: 'check-row' }, also, h('span', {}, h('b', {}, `Also delete the account ${s.id}`), h('span', { class: 'field-hint' }, 'Gone for good. Leave this off to bring it back later.'))),
      field(`Type ${s.id} to confirm`, typed)),
    actions: [{ label: 'Cancel' }, { label: 'Remove', kind: 'danger', run: async () => {
      if (typed.value.trim() !== s.id) { toast(`Type ${s.id} to confirm.`, 'bad'); return false; }
      await api(url(s), { method: 'DELETE', body: { confirm: s.id, deleteAccount: also.checked } });
      return true;
    } }],
  });
  if (!done) return;
  ctx.dropped(s.handle);
  toast(`${s.displayName} was removed.`);
}

// ---------- models ----------

// Where a kind of work or a mind's next chat runs: the first place omni would use that has not
// run out, else the first.
const firstUp = (order = []) => order.find((x) => x.healthy) || order[0];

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
    // another model when its own ran out, stays there until a fresh chat; a silicon with its own
    // list moves its conversations along by itself. A pick saved while it runs waits for a restart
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
      else if (chat) line.replaceChildren(`Now: ${place(chat)}`, ...(picked ? tail('your pick after it restarts') : stays ? tail('until a fresh chat') : []));
      else if (!next) line.replaceChildren('Couldn’t check right now');
      else if (next.length) line.replaceChildren(`Next chat: ${place(firstUp(next))}`, ...(picked ? tail('your pick after it restarts') : []));
      else line.replaceChildren(picked ? 'Your pick applies after it restarts' : 'Nothing in your Home can run this yet');
    };
    const byAccount = new Map();
    for (const m of got.models) {
      const key = m.account || m.provider;
      if (!byAccount.has(key)) byAccount.set(key, { title: names.get(m.account) || m.accountLabel || m.provider, items: [] });
      byAccount.get(key).items.push(m);
    }
    const save = async (patch, focus) => {
      if (saving) return;
      saving = true;
      box.inert = true;
      box.setAttribute('aria-busy', 'true');
      const ok = await e.save(patch);
      box.inert = false;
      box.removeAttribute('aria-busy');
      saving = false;
      redraw(focus);
      if (ok && box.isConnected) refresh();
    };
    const picker = (isi) => {
      if (own.length) {
        const sel = h('select', { class: 'select', 'aria-label': `Model for ${isi.name}` },
          h('option', { value: '', selected: !own.some((m) => m.name === isi.model) }, `Its default (${s.omni.default || own[0].name})`),
          own.map((m) => h('option', { value: m.name, selected: isi.model === m.name }, `${m.name} · ${m.address}`)));
        return sel;
      }
      const known = new Set([...(got.categories || []).map((c) => c.id), ...got.models.map((m) => m.address)]);
      // Each kind of work says what it runs on now.
      const kind = (c) => [`${KINDS[c.id] || c.label || c.id}${c.id === isi.baseModel ? ' (default)' : ''}`, firstUp(c.order)?.label].filter(Boolean).join(' · ');
      const sel = h('select', { class: 'select', 'aria-label': `Model for ${isi.name}` },
        h('optgroup', { label: 'Let your Home pick' }, (got.categories || []).map((c) => h('option', { value: c.id, selected: isi.model === c.id }, kind(c)))),
        [...byAccount.values()].map((g) => h('optgroup', { label: g.title }, g.items.map((m) => h('option', { value: m.address, selected: isi.model === m.address }, m.label || m.name)))),
        isi.model && !known.has(isi.model) ? h('option', { value: isi.model, selected: true }, `${isi.model} (no longer in your Home)`) : null);
      return sel;
    };
    // Most people have never met "Let your Home pick", so it says once what it does.
    const hint = [
      own.length ? null : 'Choose Home to follow the category’s settings as it switches between accounts. ',
      'Changes apply to new chats after you use Apply now. Fast mode can use more of your plan. ',
      got.models.length ? h('a', { href: '#/home' }, 'Add an account for more models') : null,
    ].filter(Boolean);
    redraw = (focus) => {
      if (saving || !box.isConnected || signature !== next) return;
      const focused = focus || (box.contains(document.activeElement) ? document.activeElement.getAttribute('aria-label') : null);
      lines.clear();
      box.replaceChildren(...[
        got.models.length ? null : h('div', { class: 'note warn' }, 'No account is connected to your Home, so there are no models to pick from. ', h('a', { href: '#/home' }, 'Open your Home')),
        h('div', { class: 'list' }, (s.isis || []).map((isi) => {
          const [title, text] = MINDS[isi.name] || [isi.name, 'One of this silicon’s minds.'];
          const sel = picker(isi);
          const address = own.length ? own.find((m) => m.name === (sel.value || s.omni.default))?.address || own[0].address : sel.value;
          const category = got.categories?.find((c) => c.id === address);
          const top = category && firstUp(category.order);
          const inherited = category && { effort: top?.effort, fastMode: top?.fast, ...category.options };
          const controls = modelControls({ name: isi.name, options: isi.modelOptions, model: byAddress.get(address), inherited,
            onChange: (options, key, focus) => save({ modelOptions: { [isi.name]: options } }, focus),
          });
          const pick = (model) => save({ models: { [isi.name]: model } }, sel.getAttribute('aria-label'));
          sel.addEventListener('change', () => pick(sel.value));
          const line = h('div', { class: 'mind-now' });
          lines.set(isi.name, line);
          fill(isi, line);
          return h('div', { class: 'mind' },
            h('div', { class: 'grow mind-title' },
              h('div', { title: text }, h('b', {}, title), h('span', { class: 'mind-name mono' }, isi.name)),
              (isi.baseModel && isi.model !== isi.baseModel) || isi.modelOptions
                ? h('button', { class: 'btn sm ghost', type: 'button', 'aria-label': 'Reset model and options for ' + isi.name, onclick: () => pick('') }, icon('arrow-counter-clockwise'), 'Reset') : null),
            h('div', { class: 'mind-pick' }, sel, controls, line));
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

// ---------- DNA ----------

function dna(e) {
  const { s } = e;
  const minds = Array.isArray(s.isis) ? s.isis : [];
  if (!minds.length) return h('p', { class: 'note' }, 'This silicon has no managed minds to edit.');
  const manual = s.fileMode === 'manual';
  const areas = new Map();
  const cards = minds.map((isi) => {
    const [title, about] = MINDS[isi.name] || [isi.name, 'Instructions read by this mind.'];
    const area = h('textarea', { class: 'textarea mono', rows: '6', spellcheck: 'false', disabled: manual, 'aria-label': `DNA for ${isi.name}` });
    area.value = (isi.dna || []).join('\n');
    areas.set(isi.name, area);
    return h('div', { class: 'card stack' },
      h('div', { class: 'row between' }, h('div', {}, h('h2', {}, title), h('p', { class: 'field-hint' }, about)), h('span', { class: 'badge' }, isi.name)),
      field('One DNA entry per line', area, 'Paths, quoted instructions, or commands beginning with !.'),
    );
  });
  const saved = h('span', { class: 'field-hint saved', 'aria-live': 'polite' });
  const save = h('button', { class: 'btn primary', type: 'button', disabled: manual }, 'Save DNA');
  save.addEventListener('click', async () => {
    save.disabled = true;
    save.replaceChildren(h('span', { class: 'spin' }), 'Saving…');
    const edits = Object.fromEntries([...areas].map(([name, area]) => [name, area.value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean)]));
    const ok = await e.save({ dna: edits });
    save.replaceChildren('Save DNA');
    save.disabled = manual;
    if (ok) { saved.textContent = 'Saved'; setTimeout(() => { saved.textContent = ''; }, 1600); }
  });
  return h('div', { class: 'stack' },
    h('p', { class: 'note' }, manual ? 'This silicon has a hand-written file. Edit that file directly to change its DNA.' : 'These instructions are added to each mind when Beetle writes the silicon file. Beetle keeps its own interface prompt and selected genes in place.'),
    ...cards,
    h('div', { class: 'row' }, save, saved));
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
      st.streamUrl ? [h('dt', {}, 'Live work'), h('dd', {}, h('a', { href: st.streamUrl, target: '_blank', rel: 'noopener' }, 'Watch on Silicon Stream'))] : null)),
    h('div', {}, h('div', { class: 'section-label' }, 'Files'), files));
}

// ---------- logs ----------
// The Logs page is logs.js (logsPanel).
