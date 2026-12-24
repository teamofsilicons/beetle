// The sliding hover ("Fluid hover"), as Silicon Accounts' sidebar and Silicon UI's menus have it: in
// a list, the row nearest the pointer is lit, even while the pointer is in a gap, the padding or just
// past the last row, and ONE highlight glides between rows instead of each row lighting by itself. A
// click in a gap goes to the lit row, so what is lit is what a click hits. A new pointer entry fades
// the highlight in where it lands (it never slides over from the row it left). The keyboard moves it
// without travel; reduced motion keeps the fade and drops the travel; touch does nothing.
//
// Ported to plain JS from Silicon UI's lib/fluid-hover (useFluidHover, FluidHoverHighlight), its
// nav-list (the second marker, under the selected row) and its menu-highlight, which are adapted from
// Fluid Functionalism's use-fluid-hover and fluid-hover-highlight by Micka Touillaud (MIT),
// https://github.com/mickadesign/fluid-functionalism.
//
// One file, two homes: the host page imports it (web/glide.js), and Beetle puts the same text into
// the chat frame before tab.js (web/tabhost.js), which cannot import. So: no import, no export.
//
//   beetleGlide(list, { items: '.row' })            the list needs position: relative (set if it has none)
//   options:
//     items     selector of the rows (anywhere in the page: it is also asked of a click's target)
//     axis      'y' (default), 'x' or 'xy'
//     active    selector of the selected row: a second marker (.glide-active) sits under it, and glides
//               only when another row becomes the selected one, never on first paint
//     follow    selector of the row a list keeps as its own choice (aria-selected): the highlight rests
//               there while the pointer is elsewhere
//     onPick    called with the row the pointer picks (a list with `follow` makes it its choice)
//     skip      selector of things in the list over which nothing is lit (a heading, a row of controls)
//     reach     how far from a row's edge, in px along the axis, the pointer still lights it (default: any)
//     gapClick  false: a click in a gap does nothing
//   The lit row carries data-glide-lit; the list carries class "glide", and data-glide-active while the
//   second marker is under a row. The look is CSS: .glide-hl, .glide-active (web/basics.css, tab.css).
(function (g) {
  'use strict';
  if (g.beetleGlide || typeof document === 'undefined') return;

  // Controls that sit between rows keep their own clicks.
  const CONTROL = "input, textarea, select, button, a, summary, [contenteditable], [role='textbox'], [role='searchbox'], [role='button']";
  const DISABLED = ":disabled, [aria-disabled='true'], [data-disabled]";
  // Silicon UI's "fast" spring settles in about 40 ms; in CSS that is this curve over 80 ms.
  const EASE = '80ms cubic-bezier(0.22, 1, 0.36, 1)';
  const TRAVEL = `transform ${EASE}, width ${EASE}, height ${EASE}`;
  const FADE_IN = 'opacity 80ms linear';
  const FADE_OUT = 'opacity 60ms linear';
  const still = () => !!g.matchMedia && g.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const now = () => performance.now();

  let keyAt = 0;                            // when a key was last pressed, anywhere: the keyboard has the list from then
  document.addEventListener('keydown', () => { keyAt = now(); }, true);
  const lists = new WeakMap();              // list -> what beetleGlide answered for it

  // A row's box in the list's own layout space (unaffected by scrolling or transforms), summing the
  // offsets through positioned ancestors in between.
  function rectOf(item, list) {
    let top = item.offsetTop;
    let left = item.offsetLeft;
    let parent = item.offsetParent;
    while (parent && parent !== list && list.contains(parent)) {
      top += parent.offsetTop + parent.clientTop;
      left += parent.offsetLeft + parent.clientLeft;
      parent = parent.offsetParent;
    }
    return { top, left, width: item.offsetWidth, height: item.offsetHeight };
  }
  const same = (a, b) => a === b || (!!a && !!b && a.top === b.top && a.left === b.left && a.width === b.width && a.height === b.height);

  // The row the pointer is inside, or else the one whose edge is nearest along the axis. Edges, not
  // centres, so a gap beside a tall row still lights the row the pointer is closer to.
  function pickNearest(items, x, y, axis, reach) {
    let nearest = null;
    let best = Infinity;
    for (const item of items) {
      const r = item.getBoundingClientRect();
      if (!r.width && !r.height) continue;
      if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return item;
      const dx = Math.max(r.left - x, 0, x - r.right);
      const dy = Math.max(r.top - y, 0, y - r.bottom);
      const distance = axis === 'x' ? dx : axis === 'y' ? dy : Math.hypot(dx, dy);
      if (distance < best) { best = distance; nearest = item; }
    }
    return best <= reach ? nearest : null;
  }

  // Hands a gap click to the row as a real mouse click (detail, modifiers and place kept), so the
  // row reads it as a press of the pointer, not of the keyboard.
  function forwardClick(item, e) {
    const { detail, clientX, clientY, screenX, screenY, ctrlKey, shiftKey, altKey, metaKey, button, buttons } = e;
    item.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, composed: true, view: g, detail, clientX, clientY, screenX, screenY, ctrlKey, shiftKey, altKey, metaKey, button, buttons }));
  }

  const place = (el, r) => {
    el.style.width = `${r.width}px`;
    el.style.height = `${r.height}px`;
    el.style.transform = `translate(${r.left}px, ${r.top}px)`;
  };
  // The marker takes the row's corners, so it sits exactly under it.
  function shape(el, item) {
    const cs = getComputedStyle(item);
    el.style.borderRadius = cs.borderRadius;
    if (cs.cornerShape) el.style.cornerShape = cs.cornerShape;
  }
  function make(cls) {
    const el = document.createElement('span');
    el.className = cls;
    el.setAttribute('aria-hidden', 'true');
    return el;
  }
  // Moves a marker from where it was to `to`: travelling, or at once. One a redraw took out of the
  // list is put back where it was first, so it still travels from there.
  function move(el, list, from, to, travel) {
    const back = el.parentNode !== list;
    if (back) list.append(el);
    if (travel && from && !still()) {
      if (back) { el.style.transition = 'none'; place(el, from); void el.offsetWidth; }
      el.style.transition = `${TRAVEL}, ${FADE_IN}`;
    } else el.style.transition = FADE_IN;
    place(el, to);
  }

  function glide(list, options) {
    if (lists.has(list)) return lists.get(list);
    const o = { axis: 'y', active: null, follow: null, onPick: null, skip: null, reach: Infinity, gapClick: true, followFocus: true, ...options };
    const doc = list.ownerDocument;
    let hl = null;                          // the highlight, while a row is lit
    let hlRect = null;
    let lit = null;                         // the lit row
    let mode = '';                          // what lit it: 'pointer', 'focus', or 'rest' (the list's own choice)
    let act = null;                         // the marker under the selected row
    let actRect = null;
    let actKey = null;
    let entering = false;                   // the pointer came in and lit nothing yet: the next highlight fades in where it lands
    let inside = false;
    let moveAt = -1;                        // when the pointer last moved in the list
    let px = 0;
    let py = 0;
    let frame = 0;
    const byPointer = () => moveAt > keyAt;
    const rows = () => [...list.querySelectorAll(o.items)].filter((i) => !i.matches(DISABLED));
    const toneOf = (item) => (item.dataset.tone === 'danger' || item.classList.contains('danger') ? 'danger' : '');

    function dim(el) {
      if (!el) return;
      el.style.transition = FADE_OUT;
      el.style.opacity = '0';
      setTimeout(() => el.remove(), 90);
    }
    function light(item, travel, { instant = false } = {}) {
      if (!item || !item.isConnected) {
        lit?.removeAttribute('data-glide-lit');
        lit = null;
        hlRect = null;
        dim(hl);
        hl = null;
        return;
      }
      if (getComputedStyle(list).position === 'static') list.style.position = 'relative';
      const r = rectOf(item, list);
      if (lit !== item) { lit?.removeAttribute('data-glide-lit'); item.setAttribute('data-glide-lit', ''); lit = item; }
      if (entering || !hl) {
        entering = false;
        dim(hl);
        hl = make('glide-hl');
        shape(hl, item);
        place(hl, r);
        hl.style.opacity = instant ? '1' : '0';
        list.append(hl);
        if (!instant) { void hl.offsetWidth; hl.style.transition = FADE_IN; hl.style.opacity = '1'; }
      } else if (!same(r, hlRect) || hl.parentNode !== list) {
        shape(hl, item);
        move(hl, list, hlRect, r, travel);
      }
      const tone = toneOf(item);
      if (tone) hl.dataset.tone = tone; else delete hl.dataset.tone;
      hlRect = r;
    }

    // Where the highlight goes when neither the pointer nor the keyboard holds it: the list's own choice, or nowhere.
    function rest(opts) {
      const item = o.follow ? list.querySelector(o.follow) : null;
      mode = 'rest';
      light(item && !item.matches(DISABLED) ? item : null, false, opts);
    }
    function pick(travel, opts) {
      const over = doc.elementFromPoint(px, py);
      if (!over || !list.contains(over)) return;                    // something above the list has the pointer
      mode = 'pointer';
      const item = o.skip && over.closest(o.skip) ? null : pickNearest(rows(), px, py, o.axis, o.reach);
      if (!item) {                                                  // over a heading, or too far from any row
        if (o.follow) rest(); else { light(null, false); entering = true; }
        return;
      }
      if (o.onPick && item !== lit) o.onPick(item);
      light(item, travel, opts);
    }
    const focused = () => {
      const a = doc.activeElement;
      const item = a && list.contains(a) ? a.closest(o.items) : null;
      return item && list.contains(item) && !item.matches(DISABLED) ? item : null;
    };

    // The marker under the selected row. It glides only when another row becomes the selected one.
    const keyOf = (item) => item.dataset.key || item.id || item.getAttribute('href') || item.textContent || '';
    function mark() {
      if (!o.active) return;
      const item = list.querySelector(o.active);
      if (!item || !list.isConnected) {
        act?.remove();
        act = null;
        actRect = null;
        actKey = null;
        list.removeAttribute('data-glide-active');
        return;
      }
      if (getComputedStyle(list).position === 'static') list.style.position = 'relative';
      const r = rectOf(item, list);
      const key = keyOf(item);
      const changed = actKey !== null && key !== actKey;
      if (!act) { act = make('glide-active'); place(act, r); }
      if (changed || !same(r, actRect) || act.parentNode !== list) {
        shape(act, item);
        move(act, list, actRect, r, changed);
        if (!changed || still()) act.style.transition = 'none';
      }
      actRect = r;
      actKey = key;
      list.setAttribute('data-glide-active', '');
    }

    // The list was drawn again, or its rows moved under a still highlight: follow, without travel.
    function sync() {
      const chosen = o.follow ? list.querySelector(o.follow) : null;
      if (lit && !lit.isConnected) {
        lit = null;
        if (mode === 'pointer' && inside) pick(false);
        else if (mode === 'focus' && focused()) light(focused(), false);
        else rest({ instant: true });
        if (!lit) { hl?.remove(); hl = null; hlRect = null; }       // nothing to follow: gone at once, not faded over new rows
      } else if (chosen && chosen !== lit && !(mode === 'pointer' && byPointer())) rest({ instant: true });   // the keyboard chose another row
      else if (lit) light(lit, false);
      mark();
    }

    list.classList.add('glide');
    list.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') { entering = true; inside = true; } });
    list.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse') return;
      if (!inside) { inside = true; entering = true; }
      moveAt = now();
      px = e.clientX;
      py = e.clientY;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => pick(true));
    });
    list.addEventListener('pointerleave', (e) => {
      if (e.pointerType !== 'mouse') return;
      cancelAnimationFrame(frame);
      entering = false;
      inside = false;
      moveAt = -1;
      const item = o.followFocus && !o.follow ? focused() : null;
      if (item && item.matches(':focus-visible')) { mode = 'focus'; light(item, false); } else rest();
    });
    list.addEventListener('focusin', (e) => {
      if (!o.followFocus || byPointer()) return;
      const item = e.target instanceof Element ? e.target.closest(o.items) : null;
      if (item && list.contains(item) && !item.matches(DISABLED)) { mode = 'focus'; light(item, false); }
    });
    list.addEventListener('focusout', (e) => {
      if (mode !== 'focus' || list.contains(e.relatedTarget)) return;
      rest();
    });
    list.addEventListener('click', (e) => {
      if (!o.gapClick) return;
      const t = e.target;
      if (!(t instanceof Element) || !t.isConnected || t.closest(o.items) || t.closest(CONTROL) || (o.skip && t.closest(o.skip))) return;
      if (lit && lit.isConnected && mode === 'pointer' && !lit.matches(DISABLED)) forwardClick(lit, e);
    });
    // Rows scrolled under a resting pointer: the one under it now is lit.
    list.addEventListener('scroll', () => {
      if (!inside || mode !== 'pointer') return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => pick(false));
    }, { passive: true });
    if (typeof ResizeObserver !== 'undefined') new ResizeObserver(sync).observe(list);
    new MutationObserver(sync).observe(list, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-current', 'aria-selected', 'hidden', 'disabled'] });

    const api = {
      // Clears the highlight at once (a menu opening again).
      reset() { cancelAnimationFrame(frame); entering = true; hl?.remove(); hl = null; hlRect = null; lit?.removeAttribute('data-glide-lit'); lit = null; },
      refresh: sync,
      light,
      // What a list drawn in this one's place carries on from (options.from).
      state: () => ({ actRect, actKey, inside, px, py, moveAt, mode }),
    };
    lists.set(list, api);
    // Drawn in the place of a list that just went (a page that makes its list again when a row is
    // chosen): the selected row's marker glides from where it was there, and the row under a resting
    // pointer is lit at once.
    const from = o.from;
    if (from && o.active) { actRect = from.actRect; actKey = from.actKey; }
    if (from && from.inside && from.mode === 'pointer') { inside = true; px = from.px; py = from.py; moveAt = from.moveAt; mode = 'pointer'; }
    if (list.isConnected) {
      sync();
      if (inside && !lit) pick(false, { instant: true });
    }
    return api;
  }

  // Lists that come and go (menus, dialogs, a sidebar drawn again): each one that matches a rule is
  // given its glide as soon as it is in the page. rules: [{ list: selector, ...options }].
  glide.auto = function auto(rules, root = document) {
    const all = rules.map((r) => r.list).join(', ');
    const last = new Map();                 // rule -> { el, api, goneAt }: the list it was last given to
    const take = (el) => {
      if (lists.has(el)) return;
      const rule = rules.find((r) => el.matches(r.list));
      if (!rule) return;
      const was = last.get(rule);
      const from = was && was.goneAt && now() - was.goneAt < 100 ? was.api.state() : null;
      last.set(rule, { el, api: glide(el, from ? { ...rule, from } : rule), goneAt: 0 });
    };
    const scan = (node) => {
      if (!(node instanceof Element)) return;
      if (node.matches(all)) take(node);
      for (const el of node.querySelectorAll(all)) take(el);
    };
    new MutationObserver((records) => {
      for (const was of last.values()) if (!was.goneAt && !was.el.isConnected) was.goneAt = now();
      for (const rec of records) for (const node of rec.addedNodes) scan(node);
    })
      .observe(root.documentElement || root, { childList: true, subtree: true });
    scan(root.documentElement || root);
  };

  g.beetleGlide = glide;
})(globalThis);
