// Home's Advanced: which models each kind of work uses, as a board. A column is a kind of work, a card
// is a model, and the one on top is tried first. Cards are dragged within a column and between them,
// with a mouse, a finger (press and hold) or the keyboard, and each change is saved as it is made.
// One Reset, and one switch to omni's newest lists, both show now against after first.
import { api, h, icon, menu, modal, oops, spinner, toast } from './ui.js';
import { firstUp, modelControls, optionSummary } from './model-options.js';

const GLYPHS = { fast: 'lightning', code: 'code', general: 'chats-circle', design: 'paint-brush', writing: 'pen-nib', research: 'books', economy: 'coins', 'open-weight': 'cube' };
const URL = '/api/home/routing';
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const HOLD = 260;                                         // ms a finger rests on a card before it lifts
const EDGE = 56;                                          // px from an edge where the board scrolls along

// "claude/opus/latest/high" says which model by a rule, on whichever account has it.
const upper = (s) => (['gpt', 'glm'].includes(s) ? s.toUpperCase() : s.replace(/^./, (c) => c.toUpperCase()));
const MAKERS = { claude: 'claude', gpt: 'codex', gemini: 'agy' };
function ruleWords(address) {
  const m = /^(.+?)(?:\/(default|none|low|medium|high|xhigh|max))?(?:\/(fast|off))?$/.exec(address);
  const [maker, line, version, ...rest] = m[1].split('/');
  return {
    title: [maker, line, version === 'latest' ? null : version, ...rest].filter((x) => x && x !== '*').map(upper).join(' '),
    detail: [version === 'latest' ? 'Newest, on any account' : 'On any account', optionSummary({ effort: m[2] === 'default' ? null : m[2], fast: m[3] === 'fast' })].filter(Boolean).join(' · '),
  };
}

export function homeBoard(providerIcon) {
  const node = h('section', { class: 'models-board', 'aria-label': 'Which model does what' });
  const live = h('div', { class: 'sr-only', 'aria-live': 'assertive' });
  const body = h('div', {});
  node.append(live, body);
  let cats = [];
  let models = [];
  let newer = null;
  let orders = new Map();                                 // a list's id → where it runs right now
  let reading = 0;
  let held = null;                                        // a card picked up with the keyboard: { from, i, to, j }
  let drag = null;                                        // a card under the pointer
  let stale = false;                                      // drawn anew once the card is down
  let byMaker = false;
  const revisions = new Map();
  const edits = new Map();                                // a list's id → how often it was changed here
  let queue = Promise.resolve();
  const say = (text) => { live.textContent = text; };

  const cat = (id) => cats.find((c) => c.id === id);
  const modelOf = (address) => models.find((m) => m.address === address);
  const words = (address) => {
    const m = modelOf(address);
    return m ? { title: m.label, detail: [m.providerName, m.name].filter((x, i, all) => x && all.indexOf(x) === i).join(' · ') } : ruleWords(address);
  };
  const glyph = (address) => { const by = modelOf(address)?.provider || MAKERS[address.split('/')[0]]; return by ? providerIcon(by) : icon('arrows-split'); };

  // ---------- reading and saving ----------

  function took(view) {
    cats = view.categories;
    if (view.models) models = view.models;
    if (view.newer !== undefined) newer = view.newer;
    for (const c of cats) revisions.set(c.id, c.revision);
  }
  async function refresh() {
    const seq = ++reading;
    if (!cats.length) body.replaceChildren(spinner('Reading your Home’s lists…'));
    try {
      await queue;
      const got = await api(URL);
      if (seq !== reading) return;
      took(got);
      draw();
      readOrders();
    } catch (e) {
      if (seq !== reading) return;
      if (cats.length) { oops(e); return; }
      body.replaceChildren(h('div', { class: 'note bad' }, e.message), h('button', { class: 'btn sm', type: 'button', onclick: refresh }, 'Try again'));
    }
  }
  let later = 0;
  function readOrders() {
    clearTimeout(later);
    later = setTimeout(async () => {
      const got = await api('/api/home/models').catch(() => null);
      if (!got) return;
      // With accounts but no order for any of them, Omni didn't say in time: nothing is claimed then.
      const told = !models.length || got.categories.some((c) => c.order?.length);
      orders = new Map(told ? got.categories.map((c) => [c.id, c.order || []]) : []);
      for (const line of body.querySelectorAll('[data-now]')) fillNow(line, line.dataset.now);
    }, 150);
  }
  function fillNow(line, id) {
    const order = orders.get(id);
    if (!order) { line.textContent = ''; return; }
    const up = order.find((x) => x.healthy);
    line.textContent = up ? `Now: ${[up.label, up.accountName].filter(Boolean).join(' · ')}` : firstUp(order) ? 'All used up right now' : 'Nothing connected can run this';
  }

  // Shown at once and saved in turn, each on what the one before it left.
  function save(lists, { said, focus, undo = true, quiet = false } = {}) {
    const ids = Object.keys(lists);
    const before = Object.fromEntries(ids.map((id) => [id, { models: cat(id).models, options: cat(id).options || {} }]));
    const mine = new Map();
    for (const id of ids) {
      const c = cat(id);
      c.models = lists[id].models ?? c.models;
      c.options = lists[id].options ?? c.options ?? {};
      mine.set(id, (edits.get(id) || 0) + 1);
      edits.set(id, mine.get(id));
    }
    const sent = Object.fromEntries(ids.map((id) => [id, { models: cat(id).models, options: cat(id).options }]));
    draw(focus);
    if (said) { say(said); if (!quiet) toast(said, '', undo ? { action: { label: 'Undo', run: () => save(before, { said: 'Put back.', undo: false }) } } : {}); }
    const send = async () => {
      try {
        const { categories } = await api(URL, { method: 'PUT', body: { lists: Object.fromEntries(ids.map((id) => [id, { ...sent[id], revision: revisions.get(id), automatic: !!cat(id).family && !sent[id].models.length }])) } });
        for (const c of categories) {
          revisions.set(c.id, c.revision);
          if (edits.get(c.id) === mine.get(c.id)) cats = cats.map((x) => (x.id === c.id ? c : x));
        }
        redraw();
        readOrders();
      } catch (e) {
        oops(e);
        reading += 1;
        try { took(await api(URL)); } catch { /* what is shown stays until the next look */ }
        redraw();
      }
    };
    queue = queue.then(send, send);
    return queue;
  }
  // Drawn after an answer: never from under a card that is being moved, and the focus stays.
  function redraw() {
    if (drag || held) { stale = true; return; }
    const at = body.contains(document.activeElement) ? document.activeElement.closest('[data-key]')?.dataset.key : null;
    draw(at ? `[data-key="${CSS.escape(at)}"]` : null);
  }

  // ---------- moving a card ----------

  // `j` counts the places of the list without the card.
  function move(from, i, to, j, { copy = false } = {}) {
    const a = cat(from);
    const b = cat(to);
    const address = a.models[i];
    const { title } = words(address);
    const focus = `[data-key="${CSS.escape(`${to}:${address}`)}"]`;
    if (from === to) {
      const list = a.models.filter((_, k) => k !== i);
      list.splice(j, 0, address);
      if (same(list, a.models)) { draw(focus); say('Not moved.'); return; }
      save({ [from]: { models: list } }, { said: `${title} is number ${j + 1} for ${a.label}.`, focus, quiet: true });
      return;
    }
    if (b.models.includes(address)) { toast(`${b.label} already has ${title}.`, 'bad'); draw(); return; }
    const list = [...b.models];
    list.splice(j, 0, address);
    // A kind of work with no model at all can't be done, so its last one stays there too.
    const last = !copy && a.models.length === 1 && !a.family;
    save({ [to]: { models: list }, ...(copy || last ? {} : { [from]: { models: a.models.filter((_, k) => k !== i) } }) }, {
      focus, said: last ? `${title} is in ${b.label} too. ${a.label} needs at least one model, so it stayed there.` : copy ? `${title} is in ${b.label} too.` : `${title} moved from ${a.label} to ${b.label}.`,
    });
  }
  function remove(id, i) {
    const c = cat(id);
    if (c.models.length === 1 && !c.family) { toast(`${c.label} needs at least one model. Add another first.`, 'bad'); return; }
    const next = c.models[i + 1] || c.models[i - 1];
    save({ [id]: { models: c.models.filter((_, k) => k !== i) } }, { said: `${words(c.models[i]).title} was taken out of ${c.label}.`, focus: next ? `[data-key="${CSS.escape(`${id}:${next}`)}"]` : null });
  }

  // ---------- with a pointer ----------

  const lanes = () => [...body.querySelectorAll('[data-lane]')].filter((l) => l.offsetParent);
  // A finger that has lifted a card moves the card, not the page.
  node.addEventListener('touchmove', (e) => { if (drag) e.preventDefault(); }, { passive: false });
  node.addEventListener('contextmenu', (e) => { if (drag || arming) e.preventDefault(); });
  let arming = false;

  function arm(e, card, from, i) {
    if (e.button !== 0 || drag || held || e.target.closest('button')) return;
    const touch = e.pointerType !== 'mouse';
    const id = e.pointerId;
    const x0 = e.clientX;
    const y0 = e.clientY;
    let timer = 0;
    arming = touch;
    const lifted = (x, y) => { clearTimeout(timer); lift(card, from, i, x0, y0); follow(x, y); };
    const moved = (ev) => {
      if (ev.pointerId !== id) return;
      if (!drag) {
        const far = Math.hypot(ev.clientX - x0, ev.clientY - y0);
        if (touch ? far > 8 : far > 4) { if (touch) end(); else lifted(ev.clientX, ev.clientY); }
        return;
      }
      ev.preventDefault();
      follow(ev.clientX, ev.clientY);
    };
    const up = (ev) => { if (ev.pointerId !== id) return; const was = drag; end(); if (was) drop(was); };
    const off = (ev) => { if (ev.pointerId !== id) return; const was = drag; end(); if (was) putBack(was); };
    const key = (ev) => { if (ev.key !== 'Escape' || !drag) return; ev.preventDefault(); ev.stopPropagation(); const was = drag; end(); putBack(was); };
    function end() {
      clearTimeout(timer);
      arming = false;
      window.removeEventListener('pointermove', moved);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', off);
      document.removeEventListener('keydown', key, true);
    }
    window.addEventListener('pointermove', moved);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', off);
    document.addEventListener('keydown', key, true);
    if (touch) timer = setTimeout(() => { navigator.vibrate?.(8); lifted(x0, y0); }, HOLD);
  }
  function lift(card, from, i, x, y) {
    const r = card.getBoundingClientRect();
    const ghost = card.cloneNode(true);
    ghost.classList.add('ghost');
    ghost.removeAttribute('data-key');
    Object.assign(ghost.style, { width: `${r.width}px`, left: `${r.left}px`, top: `${r.top}px` });
    document.body.append(ghost);
    const slot = h('li', { class: 'mcard-slot', style: { height: `${r.height}px` }, 'aria-hidden': 'true' });
    card.after(slot);
    card.classList.add('lifted');
    drag = { card, ghost, slot, from, i, to: from, j: i, address: cat(from).models[i], x0: x, y0: y, x, y, frame: 0 };
    node.classList.add('dragging');
    getSelection()?.removeAllRanges();
    drag.frame = requestAnimationFrame(scrollAlong);
  }
  function follow(x, y) {
    Object.assign(drag, { x, y });
    drag.ghost.style.transform = `translate(${x - drag.x0}px, ${y - drag.y0}px)`;
    place();
  }
  // The column nearest the pointer, and the place in it. One that has this model already takes none.
  function place() {
    const { x, y } = drag;
    let best = null;
    for (const lane of lanes()) {
      const r = lane.getBoundingClientRect();
      const far = Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom));
      if (!best || far < best.far) best = { lane, far };
    }
    for (const l of body.querySelectorAll('.lane.over, .lane.no')) l.classList.remove('over', 'no');
    if (!best) return;
    const to = best.lane.dataset.lane;
    if (to !== drag.from && cat(to).models.includes(drag.address)) {
      best.lane.classList.add('no');
      drag.slot.remove();
      drag.to = null;
      return;
    }
    best.lane.classList.add('over');
    const cards = [...best.lane.querySelectorAll('.mcard:not(.lifted)')];
    let j = cards.findIndex((c) => { const r = c.getBoundingClientRect(); return y < r.top + r.height / 2; });
    if (j < 0) j = cards.length;
    if (drag.to === to && drag.j === j && drag.slot.isConnected) return;
    Object.assign(drag, { to, j });
    const list = best.lane.querySelector('.lane-list');
    if (cards[j]) cards[j].before(drag.slot); else list.append(drag.slot);
  }
  // Near an edge, the board (sideways, on a phone) and the page move along under the card.
  function scrollAlong() {
    if (!drag) return;
    const { x, y } = drag;
    const speed = (d) => Math.ceil((EDGE - d) / 5);
    let went = false;
    const by = (el, dx, dy) => { const [l, t] = [el.scrollLeft, el.scrollTop]; el.scrollLeft += dx; el.scrollTop += dy; went ||= el.scrollLeft !== l || el.scrollTop !== t; };
    for (const row of body.querySelectorAll('.lanes')) {
      const r = row.getBoundingClientRect();
      if (row.scrollWidth <= row.clientWidth || y < r.top || y > r.bottom) continue;
      if (x < r.left + EDGE) by(row, -speed(Math.max(0, x - r.left)), 0);
      else if (x > r.right - EDGE) by(row, speed(Math.max(0, r.right - x)), 0);
    }
    let page = node.parentElement;
    while (page && !(page.scrollHeight > page.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(page).overflowY))) page = page.parentElement;
    page ||= document.scrollingElement;
    const top = Math.max(0, page === document.scrollingElement ? 0 : page.getBoundingClientRect().top);
    const bottom = Math.min(innerHeight, page === document.scrollingElement ? innerHeight : page.getBoundingClientRect().bottom);
    if (y < top + EDGE) by(page, 0, -speed(Math.max(0, y - top)));
    else if (y > bottom - EDGE) by(page, 0, speed(Math.max(0, bottom - y)));
    if (went) place();
    drag.frame = requestAnimationFrame(scrollAlong);
  }
  // The card glides to where it lands; then the list is that list.
  async function settle(was, target) {
    cancelAnimationFrame(was.frame);
    if (!still() && target?.isConnected) {
      const a = was.ghost.getBoundingClientRect();
      const b = target.getBoundingClientRect();
      const now = `translate(${was.x - was.x0}px, ${was.y - was.y0}px)`;
      await was.ghost.animate([{ transform: now }, { transform: `translate(${was.x - was.x0 + b.left - a.left}px, ${was.y - was.y0 + b.top - a.top}px)` }], { duration: 150, easing: 'cubic-bezier(.22, 1, .36, 1)' }).finished.catch(() => {});
    }
    was.ghost.remove();
    was.slot.remove();
    was.card.classList.remove('lifted');
    node.classList.remove('dragging');
    for (const l of body.querySelectorAll('.lane.over, .lane.no')) l.classList.remove('over', 'no');
    drag = null;
  }
  async function drop(was) {
    if (!was.to) { toast('That list already has this model.'); await putBack(was); return; }
    await settle(was, was.slot);
    const fresh = stale;
    stale = false;
    if (was.to === was.from && was.j === was.i) { if (fresh) draw(); return; }
    move(was.from, was.i, was.to, was.j);
  }
  async function putBack(was) {
    await settle(was, null);
    if (stale) { stale = false; draw(); }
  }

  // ---------- with the keyboard ----------

  const focusCard = (id, i) => {
    const lane = body.querySelector(`[data-lane="${CSS.escape(id)}"]`);
    const cards = [...(lane?.querySelectorAll('.mcard') || [])];
    (cards[Math.min(i, cards.length - 1)] || lane?.querySelector('.lane-add'))?.focus();
  };
  function onKey(e, id, i) {
    if (e.target !== e.currentTarget || e.altKey || e.metaKey || e.ctrlKey) return;
    const ids = lanes().map((l) => l.dataset.lane);
    const side = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
    const up = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
    const press = e.key === ' ' || e.key === 'Enter';
    if (!held) {
      if (press) {
        e.preventDefault();
        held = { from: id, i, to: id, j: i, address: cat(id).models[i] };
        drawHeld(`${words(held.address).title} picked up. Number ${i + 1} of ${cat(id).models.length} for ${cat(id).label}. Arrow keys move it, Space puts it down, Escape cancels.`);
      } else if (up) { e.preventDefault(); if (i + up >= 0) focusCard(id, i + up); }
      else if (side) { e.preventDefault(); const next = ids[ids.indexOf(id) + side]; if (next) focusCard(next, i); }
      else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); remove(id, i); }
      return;
    }
    if (e.key === 'Escape' || e.key === 'Tab') {
      e.preventDefault();
      e.stopPropagation();
      const was = held;
      held = null;
      draw(`[data-key="${CSS.escape(`${was.from}:${was.address}`)}"]`);
      say('Put back where it was.');
    } else if (press) {
      e.preventDefault();
      const was = held;
      held = null;
      stale = false;
      move(was.from, was.i, was.to, was.j);
    } else if (up || side) {
      e.preventDefault();
      if (up) {
        const most = cat(held.to).models.length - (held.to === held.from ? 1 : 0);
        held.j = Math.max(0, Math.min(most, held.j + up));
      } else {
        // Past the lists that have it already.
        let at = ids.indexOf(held.to) + side;
        while (ids[at] && ids[at] !== held.from && cat(ids[at]).models.includes(held.address)) at += side;
        if (!ids[at]) { say('No other list that way.'); return; }
        held.to = ids[at];
        held.j = Math.min(held.j, cat(held.to).models.length - (held.to === held.from ? 1 : 0));
      }
      drawHeld(`${cat(held.to).label}, number ${held.j + 1}.`);
    }
  }
  function drawHeld(said) {
    draw('.mcard.held');
    body.querySelector('.mcard.held')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    say(said);
  }
  // The keyboard's card left behind by a press elsewhere goes back.
  node.addEventListener('pointerdown', () => { if (held) { held = null; draw(); } }, true);

  // ---------- one list ----------

  const others = (id) => cats.filter((c) => c.id !== id && !!c.family === !!cat(id).family);
  function cardMenu(at, id, i) {
    const c = cat(id);
    const address = c.models[i];
    const to = (copy) => menu(at, others(id).filter((x) => !x.models.includes(address)).map((x) => ({ label: x.label, icon: GLYPHS[x.id] || 'stack', run: () => move(id, i, x.id, x.models.length, { copy }) })));
    const free = others(id).some((x) => !x.models.includes(address));
    menu(at, [
      i > 0 ? { label: 'Use first', icon: 'arrow-line-up', run: () => move(id, i, id, 0) } : null,
      i > 1 ? { label: 'Move up', icon: 'arrow-up', run: () => move(id, i, id, i - 1) } : null,
      i < c.models.length - 1 ? { label: 'Move down', icon: 'arrow-down', run: () => move(id, i, id, i + 1) } : null,
      'sep',
      free ? { label: 'Move to…', icon: 'arrow-right', run: () => to(false) } : null,
      free ? { label: 'Also use for…', icon: 'copy', run: () => to(true) } : null,
      'sep',
      { label: 'Take out', icon: 'x', danger: true, run: () => remove(id, i) },
    ]);
  }

  function card(c, address, i) {
    const { title, detail } = words(address);
    const m = modelOf(address);
    const isHeld = held && held.to === c.id && held.j === i && held.address === address;
    const more = h('button', { class: 'btn sm ghost icon', type: 'button', 'data-key': `more:${c.id}:${address}`, 'aria-label': `More for ${title} in ${c.label}`, title: 'More' }, icon('dots-three'));
    more.addEventListener('click', () => cardMenu(more, c.id, i));
    const li = h('li', {
      class: `mcard${isHeld ? ' held' : ''}`, tabindex: isHeld || (!held && i === 0) ? '0' : '-1', 'data-key': `${c.id}:${address}`, title: m ? null : address,
      'aria-roledescription': 'movable model', 'aria-describedby': 'board-how', 'aria-label': `${title}, ${detail}, number ${i + 1} for ${c.label}`,
      onkeydown: (e) => onKey(e, c.id, i),
    }, glyph(address), h('div', { class: 'grow' }, h('b', {}, title), h('small', {}, detail)), more);
    li.addEventListener('pointerdown', (e) => arm(e, li, c.id, i));
    return li;
  }

  function lane(c) {
    // With a card in hand, each list shows how it would be.
    let list = c.models;
    if (held && held.from === c.id) list = list.filter((_, k) => k !== held.i);
    if (held && held.to === c.id) { list = [...list]; list.splice(held.j, 0, held.address); }
    const more = h('button', { class: 'btn sm ghost icon', type: 'button', 'data-key': `lane:${c.id}`, 'aria-label': `More for ${c.label}`, title: 'More' }, icon('dots-three'));
    more.addEventListener('click', () => menu(more, [
      { label: 'Thinking and speed', icon: 'gauge', run: () => tune(c.id) },
      c.custom && c.resettable ? { label: 'Reset this list', icon: 'arrow-counter-clockwise', run: () => resetDialog('defaults', [c.id]) } : null,
    ]));
    const tuned = optionSummary({ effort: c.options?.effort, fast: c.options?.fastMode });
    const now = h('div', { class: 'lane-now', 'data-now': c.id });
    fillNow(now, c.id);
    return h('section', { class: 'lane', 'data-lane': c.id, 'aria-label': c.label },
      h('header', { class: 'lane-head', title: c.about }, icon(GLYPHS[c.id] || 'stack'), h('b', { class: 'grow' }, c.label), c.custom ? h('span', { class: 'badge info', title: 'You changed this list' }, 'Yours') : null, more),
      tuned ? h('div', { class: 'lane-tuned' }, icon('gauge'), tuned) : null,
      h('ol', { class: 'lane-list' }, list.map((a, i) => card(c, a, i))),
      list.length ? null : h('p', { class: 'lane-empty' }, 'Picked for you, from every account.'),
      h('button', { class: 'lane-add', type: 'button', 'data-key': `add:${c.id}`, onclick: () => add(c.id) }, icon('plus'), 'Add a model'),
      now);
  }

  async function add(id) {
    const c = cat(id);
    const has = new Set(c.models);
    const rules = [...new Set(cats.flatMap((x) => x.models))].filter((a) => !modelOf(a) && !has.has(a));
    const groups = new Map();
    for (const m of models) if (!has.has(m.address)) {
      const key = m.account;
      if (!groups.has(key)) groups.set(key, [m.providerName === m.name ? m.name : `${m.providerName} · ${m.name}`, []]);
      groups.get(key)[1].push(m.address);
    }
    const input = h('input', { class: 'input', type: 'search', placeholder: 'Search models', 'aria-label': 'Search models', autocomplete: 'off' });
    const list = h('div', { class: 'add-models' });
    const picked = await modal({ title: `Add a model for ${c.label}`, body: (close) => {
      const show = () => {
        const q = input.value.trim().toLowerCase();
        const row = (a) => { const w = words(a); return h('button', { class: 'app-pick-row', type: 'button', onclick: () => close(a) }, h('span', { class: 'logo' }, glyph(a)), h('span', { class: 'grow' }, h('b', {}, w.title), h('small', {}, w.detail))); };
        const fits = (a) => !q || `${words(a).title} ${words(a).detail}`.toLowerCase().includes(q);
        const part = ([name, all]) => { const l = all.filter(fits); return l.length ? h('div', {}, h('div', { class: 'section-label' }, name), l.map(row)) : null; };
        const kids = [...[...groups.values()].map(part), part(['Whichever account has it', rules])].filter(Boolean);
        list.replaceChildren(...(kids.length ? kids : [h('p', { class: 'field-hint' }, q ? 'No model matches that.' : 'It has every model your Home knows.')]));
      };
      input.addEventListener('input', show);
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); list.querySelector('.app-pick-row')?.click(); } });
      show();
      return h('div', { class: 'stack' }, h('label', { class: 'search' }, icon('magnifying-glass'), input), list);
    } });
    if (picked) save({ [id]: { models: [...cat(id).models, picked] } }, { said: `${words(picked).title} was added to ${c.label}, tried last.`, focus: `[data-key="${CSS.escape(`${id}:${picked}`)}"]` });
  }

  async function tune(id) {
    const c = cat(id);
    let options = { ...c.options };
    const pins = c.models.map(modelOf);
    const box = h('div', {});
    const show = (focus) => {
      box.replaceChildren(modelControls({ name: c.label, options, pins, model: pins.length === 1 ? pins[0] : undefined, onChange: (next, key) => { options = next; show(key); } }));
      if (focus) box.querySelector(`[data-option="${focus}"]`)?.focus();
    };
    show();
    const ok = await modal({ title: `Thinking and speed for ${c.label}`, body: h('div', { class: 'stack' }, box, h('p', { class: 'field-hint' }, 'For every model in this list that can. Fast mode can use more of your plan.')),
      actions: [{ label: 'Cancel' }, { label: 'Save', kind: 'primary', value: true }] });
    if (ok && !same(options, c.options || {})) save({ [id]: { options } }, { said: `Saved for ${c.label}.`, focus: `[data-key="${CSS.escape(`lane:${id}`)}"]` });
  }

  // ---------- back to the defaults, or on to the latest ----------

  async function resetDialog(to, only = null) {
    let got;
    try { await queue; got = await api(`${URL}/reset/preview`, { method: 'POST', body: { to } }); } catch (e) { oops(e); return; }
    const changes = only ? got.changes.filter((c) => only.includes(c.id)) : got.changes;
    if (!changes.length) { toast(to === 'latest' ? 'You already have the latest lists.' : 'Nothing to reset. Every list is Omni’s own.', 'good'); if (to === 'latest') refresh(); return; }
    const latest = to === 'latest';
    const boxes = new Map();
    const list = (side, other, mark) => h('ol', {}, side.models.length ? side.models.map((a) => {
      const gone = !other.models.includes(a);
      const w = words(a);
      return h('li', { class: gone ? mark : null, title: w.detail }, glyph(a), h('span', { class: 'grow' }, w.title, gone ? h('span', { class: 'sr-only' }, mark === 'del' ? ', goes' : ', new') : null));
    }) : h('li', {}, 'Picked for you'));
    const tuned = (o) => optionSummary({ effort: o.effort, fast: o.fastMode });
    const side = (title, x, other, mark) => h('div', {}, h('h4', {}, title), list(x, other, mark), tuned(x.options) || tuned(other.options) ? h('small', {}, tuned(x.options) || 'Usual thinking and speed') : null);
    const rows = changes.map((c) => {
      const box = h('input', { type: 'checkbox', checked: !(latest && c.yours), 'aria-label': `Change ${c.label}` });
      boxes.set(c.id, box);
      return h('section', { class: 'reset-row' },
        h('label', { class: 'reset-name' }, changes.length > 1 ? box : null, h('b', {}, c.label), c.yours ? h('span', { class: 'badge info' }, 'Changed by you') : null, c.added ? h('span', { class: 'badge good' }, 'New') : null),
        h('div', { class: 'reset-sides' }, side('Now', c.now, c.after, 'del'), icon('arrow-right'), side('After', c.after, c.now, 'add')));
    });
    const kept = latest && changes.some((c) => c.yours);
    const ok = await modal({
      title: latest ? 'Switch to the latest lists' : only ? `Reset ${changes[0].label}` : 'Reset your lists', wide: true,
      body: h('div', { class: 'stack' }, h('p', { class: 'lead' }, latest
        ? `Omni, which picks the models, changed what it suggests.${kept ? ' Lists you changed stay as they are unless you tick them.' : ''}`
        : `This puts back what Omni suggests${got.newer ? ', in its newest version' : ''}, and the usual thinking and speed.`), rows),
      actions: [{ label: 'Cancel' }, { label: latest ? 'Switch' : 'Reset', kind: 'primary', run: async () => {
        const ids = changes.filter((c) => boxes.get(c.id).checked).map((c) => c.id);
        if (!ids.length) { toast('Tick at least one list.', 'bad'); return false; }
        try { took(await api(`${URL}/reset`, { method: 'POST', body: { to, only: ids, stamp: got.stamp } })); } catch (e) {
          if (e.code !== 'routing_changed') throw e;
          oops(e);
          refresh();
          return true;
        }
        const back = Object.fromEntries(changes.filter((c) => ids.includes(c.id) && cat(c.id) && (c.now.models.length || c.family)).map((c) => [c.id, { models: c.now.models, options: c.now.options }]));
        toast(latest ? 'You have the latest lists.' : `${ids.length === 1 ? 'The list is' : `${ids.length} lists are`} back to the default.`, 'good', Object.keys(back).length ? { action: { label: 'Undo', run: () => save(back, { said: 'Put back.', undo: false }) } } : {});
        draw();
        readOrders();
        return true;
      } }],
    });
    if (ok) body.querySelector('[data-key="reset"]')?.focus({ preventScroll: true });
  }

  // ---------- the page ----------

  function draw(focus) {
    if (drag) { stale = true; return; }
    const work = cats.filter((c) => !c.family);
    const makers = cats.filter((c) => c.family);
    const scrolled = [...body.querySelectorAll('.lanes')].map((l) => l.scrollLeft);
    const custom = cats.some((c) => c.custom);
    const maker = makers.length ? h('details', { class: 'by-maker', open: byMaker || (held && !!cat(held.to).family) }, h('summary', {}, 'By maker', h('small', {}, 'For silicons told to use one company’s models')), h('div', { class: 'lanes' }, makers.map(lane))) : null;
    maker?.addEventListener('toggle', () => { byMaker = maker.open; });
    body.replaceChildren(...[
      h('div', { class: 'board-top' }, h('p', { class: 'grow' }, `Each kind of work tries its models from the top, and moves on when one runs out. ${matchMedia('(pointer: coarse)').matches ? 'Hold a card, then drag it,' : 'Drag a card'} to change that. Your silicons follow with their next message.`),
        h('button', { class: 'btn sm', type: 'button', 'data-key': 'reset', disabled: !custom && !newer, onclick: () => resetDialog('defaults') }, icon('arrow-counter-clockwise'), 'Reset')),
      newer ? h('div', { class: 'note board-newer' }, h('span', { class: 'grow' }, `Omni, which picks the models, has newer lists: ${newer.changes === 1 ? '1 is' : `${newer.changes} are`} different.`),
        h('button', { class: 'btn sm primary', type: 'button', 'data-key': 'latest', onclick: () => resetDialog('latest') }, 'Switch to the latest')) : null,
      models.length ? null : h('p', { class: 'note warn' }, 'Connect an account to add its models here.'),
      h('p', { class: 'sr-only', id: 'board-how' }, 'Press Space to pick it up, the arrow keys to move it, Space to put it down.'),
      h('div', { class: 'lanes' }, work.map(lane)), maker,
    ].filter(Boolean));
    [...body.querySelectorAll('.lanes')].forEach((l, i) => { l.scrollLeft = scrolled[i] || 0; });
    if (focus) body.querySelector(focus)?.focus({ preventScroll: true });
  }

  refresh();
  return { node, refresh };
}
