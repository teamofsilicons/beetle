// Settings: the one place for everything that is not a chat. It lies over the whole window, sections on
// the left under a search that finds any single setting, the open one on the right; what was under it stays
// as it was. Every section has an address, #/settings/<section>, and every setting in it #/settings/<section>/<id>,
// so a button, a link or a silicon can open one. A silicon's own settings keep theirs (#/s/<handle>/settings).
// What stands in each section is hub-sections.js; the shell (app.js) opens and closes it by the address alone.
import { h, icon, avatar, topLayer } from './ui.js';
import { SECTIONS, addressOf, groupsFor, sectionsFor, siliconsAt, thingsOf } from './hub-sections.js';
import { card, label, row } from './hub-parts.js';
import { find } from './hub-find.js';
import * as prefs from './prefs.js';

const saying = (e) => (e.hint ? `${e.message} ${e.hint}` : e.message || String(e));
const typing = (n) => !!n?.matches?.('input:not([type="checkbox"]), textarea, select, [contenteditable="true"]');

export function makeHub({ root, ctx, narrow, close, replace }) {
  let node = null;
  let refs = null;
  let route = null;
  let token = 0;
  let found = [];
  let index = null;
  let at = 0;                                               // the row of what was found that Enter opens
  let last = 'general';
  let listed = null;                                        // the open section its list was last scrolled to
  const leave = [];

  const me = {
    get on() { return !!node; },
    show, shut, search, redraw: () => current?.(),
    // Where Settings opens when no section is named: the one that was open last.
    lastOne: () => { const all = sectionsFor(ctx); return all.find((s) => s.id === last) || all[0]; },
  };
  let current = null;                                       // draws the open section again

  function build() {
    const box = h('input', { type: 'search', placeholder: 'Search settings', 'aria-label': 'Search settings', spellcheck: 'false', autocomplete: 'off', enterkeyhint: 'go' });
    refs = {
      box,
      list: h('div', { class: 'hub-list', role: 'list' }),
      who: h('div', { class: 'hub-who' }),
      crumbs: h('div', { class: 'hub-crumbs' }),
      usual: h('button', { class: 'btn sm ghost', type: 'button', hidden: true }, icon('arrow-counter-clockwise'), h('span', {}, 'Restore defaults')),
      body: h('div', { class: 'hub-body', tabindex: '-1' }),
    };
    node = h('div', { class: 'hub', onpointerdown: (e) => { if (e.target === node) { e.preventDefault(); close(); } } },
      h('div', { class: 'hub-box', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Settings', tabindex: '-1' },
        h('nav', { class: 'hub-nav', 'aria-label': 'Settings' },
          h('div', { class: 'hub-nav-top' }, h('b', {}, 'Settings'), h('button', { class: 'btn icon ghost sm', type: 'button', 'aria-label': 'Close settings', onclick: close }, icon('x'))),
          h('label', { class: 'hub-search' }, icon('magnifying-glass'), box, h('kbd', { 'aria-hidden': 'true' }, '/')),
          refs.list, refs.who),
        h('section', { class: 'hub-main' },
          h('header', { class: 'hub-head' },
            h('button', { class: 'btn ghost sm hub-back', type: 'button', onclick: () => (history.state?.hub > 1 ? history.back() : replace(route?.name === 'settings' ? addressOf(siliconsAt(ctx)) : route?.up || '#/settings')) }, icon('caret-left'), 'Back'),
            refs.crumbs, refs.usual,
            h('button', { class: 'btn icon ghost sm hub-x', type: 'button', title: 'Close (Esc)', 'aria-label': 'Close settings', onclick: close }, icon('x'))),
          refs.body)));
    box.addEventListener('input', () => { at = 0; drawList(); });
    box.addEventListener('keydown', (e) => {
      if (e.isComposing) return;
      if (e.key === 'Escape' && box.value) { e.preventDefault(); e.stopPropagation(); box.value = ''; drawList(); return; }
      if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && found.length) { e.preventDefault(); at = (at + (e.key === 'ArrowDown' ? 1 : -1) + found.length) % found.length; mark(); return; }
      if (e.key === 'ArrowDown') { e.preventDefault(); refs.list.querySelector('button')?.focus(); return; }
      if (e.key === 'Enter' && found.length) { e.preventDefault(); openFound(found[at]); }
    });
    refs.list.addEventListener('keydown', arrows);
  }
  function arrows(e) {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const all = [...refs.list.querySelectorAll('button')];
    const next = all[all.indexOf(document.activeElement) + (e.key === 'ArrowDown' ? 1 : -1)];
    e.preventDefault();
    (next || refs.box).focus();
  }

  // ---------- the left: the sections, or what the search found ----------

  function things() {
    return [
      ...sectionsFor(ctx).map((s) => ({ title: s.label, words: s.words, where: '', about: s.about || '', icon: s.icon, go: addressOf(s) })),
      ...sectionsFor(ctx).flatMap((s) => thingsOf(s, ctx).map((t) => ({ ...t, where: t.where || s.label, icon: t.icon || s.icon, go: t.go || `${addressOf(s)}/${t.id}` }))),
    ];
  }
  function drawList() {
    const q = refs.box.value.trim();
    node.classList.toggle('finding', !!q);
    if (q) {
      index ||= things();                                   // made once for a search, not for each letter of it
      found = find(q, index);
      refs.list.replaceChildren(...(found.length ? found.map((t, i) => h('button', { class: 'nav-item hub-found', type: 'button', 'data-i': i, onclick: () => openFound(t) },
        t.face || icon(t.icon), h('span', {}, h('b', {}, t.title), t.where ? h('small', {}, t.where) : null))) : [h('p', { class: 'hub-none', role: 'status' }, `Nothing called “${q}”.`)]));
      mark();
      return;
    }
    found = [];
    index = null;
    const at = route?.name === 'settings' ? siliconsAt(ctx)?.id : route?.section;
    const open = sectionsFor(ctx).find((s) => s.id === at)?.under?.(ctx) || at;
    const had = refs.list.contains(document.activeElement) ? document.activeElement.dataset.key : null;
    const shown = sectionsFor(ctx).filter((s) => !s.under?.(ctx));
    refs.list.replaceChildren(...groupsFor(ctx).flatMap(([id, title]) => {
      const some = shown.filter((s) => s.group === id);
      return some.length ? [title ? h('div', { class: 'hub-group' }, title) : null, ...some.map((s) => h('button', {
        class: 'nav-item', type: 'button', 'data-key': s.id, 'aria-current': s.id === open ? 'page' : null, onclick: () => replace(addressOf(s)),
      }, icon(s.icon), h('span', { class: 'grow' }, s.label), s.count?.(ctx) ? h('span', { class: 'hub-count' }, String(s.count(ctx))) : null, narrow() ? icon('caret-right', 'tail') : null))] : [];
    }));
    if (had) refs.list.querySelector(`[data-key="${CSS.escape(had)}"]`)?.focus({ preventScroll: true });
    // A section just opened is seen whole in the list; where somebody scrolled it to since is left alone.
    if (open !== listed) { listed = open; refs.list.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' }); }
  }
  function mark() {
    refs.list.querySelectorAll('.hub-found').forEach((n, i) => { n.classList.toggle('at', i === at); if (i === at) n.scrollIntoView({ block: 'nearest' }); });
  }
  function openFound(t) {
    refs.box.value = '';
    drawList();
    if (t.run) t.run(); else replace(t.go);
  }
  function drawWho() {
    const a = ctx.me.account;
    refs.who.replaceChildren(h('button', { class: 'nav-item', type: 'button', 'aria-label': `${a.display_name || a.id}, account`, onclick: () => replace('#/settings/account') },
      avatar({ id: a.id, uuid: a.uuid, displayName: a.display_name || a.id, pfp: a.pfp_url }, 'sm'), h('span', { class: 'grow' }, a.display_name || a.id)));
  }

  // ---------- the right: one section ----------

  function crumbs(...words) {
    const all = words.filter(Boolean);
    refs.crumbs.replaceChildren(h('span', { class: 'dim' }, 'Settings'), ...all.flatMap(([text, go], i) => [icon('caret-right', 'dim'),
      go && i < all.length - 1 ? h('button', { type: 'button', onclick: () => replace(go) }, text) : h(i === all.length - 1 ? 'h1' : 'span', {}, text)]));
  }
  const quit = () => { for (const fn of leave.splice(0)) { try { fn(); } catch (e) { console.error(e); } } };

  // What the pages of a section get: the shell's own ctx, and the end of this section as their end.
  const own = Object.create(ctx, { onLeave: { value: (fn) => leave.push(fn) }, inSettings: { value: true }, close: { value: close } });

  // Opens the section a route names. Answers { box, ctx, still } for a silicon's own settings, which the shell draws here.
  function show(r) {
    const first = !node;
    if (first) { build(); if (!node.isConnected) root.append(node); }
    for (const n of root.children) if (n !== node) n.inert = true;
    quit();
    route = r;
    token += 1;
    const mine = token;
    const still = () => !!node && mine === token;
    node.dataset.pane = r.name === 'hub' && !r.section ? 'list' : 'body';
    refs.usual.hidden = true;
    drawWho();
    drawList();
    if (first) node.querySelector('.hub-box').focus({ preventScroll: true });
    current = null;
    document.title = 'Settings · Beetle';
    if (r.name === 'settings') {
      last = siliconsAt(ctx).id;
      const s = ctx.silicons.find((x) => x.handle === r.handle);
      crumbs([siliconsAt(ctx).label, addressOf(siliconsAt(ctx))], [s?.displayName || r.handle]);
      refs.body.replaceChildren();
      return { box: refs.body, ctx: own, still, sorry };
    }
    const s = sectionsFor(ctx).find((x) => x.id === r.section);
    if (!s) {
      refs.body.replaceChildren();
      // A section of their organization that isn't theirs, from a link somebody sent: it says so, with the way to what is.
      if (ctx.me.org && r.section?.startsWith('org')) { crumbs([ctx.me.org.name, '#/org']); notTheirs(); }
      return { still };
    }
    last = s.id;
    document.title = `${s.label} · Settings · Beetle`;
    draw(s, r, still);
    return { still };
  }
  function notTheirs() {
    refs.body.replaceChildren(h('div', { class: 'welcome' }, h('div', { class: 'welcome-in' }, h('h1', {}, 'Only owners and admins can see this.'),
      h('div', { class: 'row' }, h('button', { class: 'btn', type: 'button', onclick: () => replace('#/org') }, 'Back')))));
  }
  function sorry(title, text) {
    refs.body.replaceChildren(h('div', { class: 'welcome' }, h('div', { class: 'welcome-in' }, h('h1', {}, title), text ? h('p', {}, text) : null,
      h('div', { class: 'row' }, h('button', { class: 'btn', type: 'button', onclick: () => replace(addressOf(siliconsAt(ctx))) }, siliconsAt(ctx).label)))));
  }

  function draw(s, r, still) {
    crumbs([s.label]);
    const inner = h('div', { class: 'hub-in' });
    refs.body.replaceChildren(s.whole ? '' : inner);
    refs.body.scrollTop = 0;
    const tools = { at: r.at, still, go: replace, titled: (text) => crumbs([s.label, addressOf(s)], text && text !== s.label ? [text] : null), redraw: () => current?.() };
    const sub = s.pages?.[r.at];
    const page = sub?.when(ctx) ? sub.page : s.page;
    if (page) {                                             // a page of its own: Home, the devices, the default DNA
      if (sub) tools.titled(sub.label);
      const box = s.whole || sub ? refs.body : inner;
      if (sub) box.replaceChildren();
      Promise.resolve().then(() => page(Object.create(own, { at: { value: r.at } }), box, tools))
        .catch((e) => { if (still()) box.replaceChildren(h('div', { class: 'note bad' }, saying(e))); });
      return;
    }
    let flash = r.at;
    current = () => {
      if (!still()) return;
      const had = inner.contains(document.activeElement) ? document.activeElement.dataset?.key : null;
      const top = refs.body.scrollTop;
      const groups = s.groups(own, tools);
      inner.replaceChildren(...groups.flatMap(([title, items, more = {}]) => [
        title ? label(title, more.end) : null,
        more.above || null,
        items.filter(Boolean).length ? card(items.filter(Boolean).map((it) => it.node || row({ ...it, end: typeof it.end === 'function' ? it.end() : it.end }))) : more.empty || null,
        more.below || null,
      ]));
      refs.body.scrollTop = top;
      if (had) inner.querySelector(`[data-key="${CSS.escape(had)}"]`)?.focus({ preventScroll: true });
      const keys = groups.flatMap(([, items]) => items.filter(Boolean).flatMap((it) => it.prefs || []));
      refs.usual.hidden = !keys.some((k) => prefs.get(k) !== prefs.USUAL[k]);
      refs.usual.onclick = () => prefs.set(Object.fromEntries(keys.map((k) => [k, prefs.USUAL[k]])));
      if (flash) { const n = inner.querySelector(`[data-setting="${CSS.escape(flash)}"]`); if (n) { flash = null; point(n); } }
    };
    current();
    leave.push(prefs.onChange(() => current?.()));
    s.open?.(own, tools);
  }
  // The setting that was asked for: in view, lit for a moment, and the keyboard on it.
  function point(n) {
    requestAnimationFrame(() => {
      n.scrollIntoView({ block: 'center' });
      n.classList.add('asked');
      (n.matches('button, a') ? n : n.querySelector('input, button, select, a'))?.focus({ preventScroll: true });
      setTimeout(() => n.classList.remove('asked'), 1800);
    });
  }

  function shut() {
    if (!node) return;
    quit();
    token += 1;
    node.remove();
    node = refs = route = current = listed = null;
    for (const n of root.children) n.inert = false;
  }
  function search() { if (!node) return; if (narrow() && node.dataset.pane !== 'list') replace('#/settings'); refs.box.focus(); refs.box.select(); }

  document.addEventListener('keydown', (e) => {
    if (!node || e.defaultPrevented || topLayer() || document.querySelector('.menu')) return;
    const find = (e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'f';
    if (find || (e.key === '/' && !e.metaKey && !e.ctrlKey && !e.altKey && !typing(e.target))) { e.preventDefault(); search(); }
    else if (e.key === 'Escape' && !e.isComposing) { e.preventDefault(); close(); }
  });
  return me;
}
export const isSection = (id) => SECTIONS.some((s) => s.id === id);
