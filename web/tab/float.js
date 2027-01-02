// Where a thing that floats goes: a menu, a submenu, a picker, a tip, a card, a dialog, a note. All of
// it is in the window, whatever the window's size and wherever it was opened. It takes the side with
// room, moves until it fits with a margin, and one larger than the window is made smaller and scrolls.
// It stays right while the window, what it belongs to, or what is in it changes.
//
// Everything that floats goes through here, so nothing is ever cut off: what makes one puts no left or
// top on it itself. It is a child of the page's body (a dialog: of its shade), where nothing clips it.
//
// One file, several homes: the host page imports it (web/ui.js), Beetle puts the same text into the chat
// frame before tab.js (web/tabhost.js), and the viewer (web/open/) has it too. So: no import, no export.
//
//   const held = beetleFloat(node, at, { … })     puts node there, and keeps it there until it is gone
//     at          what it belongs to: an element, { x, y } (the pointer), a box { left, top, right, bottom },
//                 or a function that gives one of these. null: the window itself (a dialog, a note)
//     side        'below' (default), 'above', 'right', 'left': where it goes if there is room. Else the
//                 opposite side, else over what it belongs to. 'on': right at the point (a card moved there).
//                 With no `at`: 'center' (default), 'top', 'bottom'
//     align       'start' (default), 'end', 'center': which edges meet. With no `at`: 'end' for the right, else the middle
//     gap, edge   px between the two (6), and to the window's edge (8)
//     clear       never over what it belongs to (a list above the field that is typed in), unless the room
//                 beside that is next to nothing
//     beyond      for a submenu: the whole menu, which it goes under or over when neither side has room
//     inside      an element it keeps in as well (the chat below its header)
//     from        px from the edge it is at ('top', 'bottom'), for a note beside something else there; or a function
//     gone()      called once when what it belongs to has left the page
//   held.place()  now, after a change nobody else can see. held.stop(): leaves it where it is.
//   held.clear()  stops, and takes off what was put on it
//
// The node gets data-side (where it went), and data-float-tight while it is smaller than it wants to be and
// scrolls: "h", "w" or both. beetleFloat.again() looks at all of them, after a `from` changed.
// beetleFloat.spot is the sum alone (test/float.test.js).
(function (g) {
  'use strict';
  if (g.beetleFloat) return;

  const TURN = { below: 'above', above: 'below', right: 'left', left: 'right' };
  const upright = (side) => side === 'below' || side === 'above';
  const between = (v, from, to) => Math.min(Math.max(v, from), Math.max(from, to));

  // size { w, h }: as large as it wants to be. at: the box it belongs to, or null. room: the box it may
  // be in. Answers { left, top, side, w, h }: w and h as large as it may be, never more than it wants.
  function spot(size, at, room, { side = at ? 'below' : 'center', align = 'start', gap = 6, clear = false, beyond = null, least = 96 } = {}) {
    const w = Math.min(size.w, Math.max(0, room.right - room.left));
    let h = Math.min(size.h, Math.max(0, room.bottom - room.top));
    const put = (left, top, to) => ({ left: between(left, room.left, room.right - w), top: between(top, room.top, room.bottom - h), side: to, w, h });
    if (!at) return put(align === 'end' ? room.right - w : room.left + (room.right - room.left - w) / 2, side === 'top' ? room.top : side === 'bottom' ? room.bottom - h : room.top + (room.bottom - room.top - h) / 2, side);
    if (side === 'on') return put(at.left, at.top, side);
    const free = (to, a) => (to === 'below' ? room.bottom - a.bottom : to === 'above' ? a.top - room.top : to === 'right' ? room.right - a.right : a.left - room.left) - gap;
    const fits = (to, a) => free(to, a) >= (upright(to) ? h : w);
    let by = at;
    let to = [side, TURN[side]].find((s) => fits(s, at));
    if (!to && !upright(side)) { by = beyond || at; to = ['below', 'above'].find((s) => fits(s, by)); }
    if (!to) {
      by = at;
      to = free(side, at) >= free(TURN[side], at) ? side : TURN[side];
      if (clear && upright(to) && free(to, at) >= least) h = Math.min(h, free(to, at));
    }
    if (upright(to)) {
      return put(align === 'end' ? by.right - w : align === 'center' ? (by.left + by.right - w) / 2 : by.left, to === 'below' ? by.bottom + gap : by.top - gap - h, to);
    }
    return put(to === 'right' ? by.right + gap : by.left - gap - w, align === 'end' ? by.bottom - h : align === 'center' ? (by.top + by.bottom - h) / 2 : by.top, to);
  }

  // ---------- on the page ----------

  // What of the window can be seen: without the keyboard of a phone, and without a notch.
  let notch = null;
  function notches() {
    if (notch) return notch;
    const probe = document.createElement('div');
    probe.style.cssText = 'position:fixed;visibility:hidden;pointer-events:none;width:0;height:0;padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px)';
    document.documentElement.append(probe);
    const s = getComputedStyle(probe);
    notch = [s.paddingTop, s.paddingRight, s.paddingBottom, s.paddingLeft].map((v) => parseFloat(v) || 0);
    probe.remove();
    return notch;
  }
  function seen() {
    const vv = g.visualViewport;
    // Zoomed in with two fingers, the page is as large as it was: they look at a part of it.
    const box = vv && Math.abs(vv.scale - 1) < 0.01 ? { left: vv.offsetLeft, top: vv.offsetTop, w: vv.width, h: vv.height }
      : { left: 0, top: 0, w: document.documentElement.clientWidth || g.innerWidth, h: g.innerHeight };
    const [t, r, b, l] = notches();
    return { left: box.left + l, top: box.top + t, right: box.left + box.w - r, bottom: box.top + Math.min(box.h, g.innerHeight) - b };
  }
  function roomFor(f) {
    const { edge = 8, inside = null, from = 0, side } = f.how;
    const s = seen();
    // Half of the window is left to it at least, whatever it makes way for.
    const off = Math.max(edge, Math.min(typeof from === 'function' ? from() : from, (s.bottom - s.top) / 2));
    const room = { left: s.left + edge, top: s.top + (side === 'bottom' ? edge : off), right: s.right - edge, bottom: s.bottom - (side === 'bottom' ? off : edge) };
    const r = inside?.isConnected ? inside.getBoundingClientRect() : null;
    if (r && r.width && r.height) {
      const within = { left: Math.max(room.left, r.left + edge), top: Math.max(room.top, r.top + edge), right: Math.min(room.right, r.right - edge), bottom: Math.min(room.bottom, r.bottom - edge) };
      if (within.right - within.left >= 160 && within.bottom - within.top >= 96) return within;
    }
    return room;
  }
  function boxOf(f) {
    let at = typeof f.at === 'function' ? f.at() : f.at;
    if (!at) return f.at ? f.last : null;
    if (at.getBoundingClientRect) {
      if (!at.isConnected) { if (!f.lost) { f.lost = true; f.how.gone?.(); } return f.last; }
      at = at.getBoundingClientRect();
      if (!at.width && !at.height) return f.last;                       // hidden for now: it stays by where that was
    } else if ('x' in at && !('left' in at)) at = { left: at.x, top: at.y, right: at.x, bottom: at.y };
    f.last = { left: at.left, top: at.top, right: at.right ?? at.left, bottom: at.bottom ?? at.top };
    return f.last;
  }

  const PUT = ['position', 'left', 'top', 'right', 'bottom', 'margin', 'min-width', 'min-height', 'max-width', 'max-height', 'overflow'];
  const LIMITS = ['min-width', 'min-height', 'max-width', 'max-height', 'overflow'];
  function place(f) {
    const { node, how } = f;
    if (!node.isConnected) { stop(f); return; }
    const at = boxOf(f);
    if (!held.has(f)) return;                                           // gone() took it away
    const s = node.style;
    // Measured and put in place at once. With less motion asked for, every change of it has a transition, a very short
    // one: until that is over the browser says the size it had before.
    const moves = s.transition;
    s.transition = 'none';
    settle(f, at, roomFor(f), s);
    void node.offsetHeight;
    s.transition = moves;
  }
  function settle(f, at, room, s) {
    const { node, how } = f;
    s.position = 'fixed';
    s.right = s.bottom = 'auto';
    s.margin = '0';
    if (at) s.setProperty('--float-at', `${Math.round(at.right - at.left)}px`);
    // As large as it wants to be: from the left edge, where a box as wide as its words has room for them.
    for (const p of LIMITS) s.removeProperty(p);
    s.left = '0px';
    const most = Math.max(0, room.right - room.left);
    let w = node.offsetWidth;
    if (!w) return;                                                     // not shown now
    const tight = [];
    if (w > most) {
      s.minWidth = '0';
      s.maxWidth = `${Math.floor(most)}px`;
      w = node.offsetWidth;
      if (node.scrollWidth > node.clientWidth + 1) tight.push('w');      // what is in it can't be narrower: it scrolls sideways
    }
    const h = node.offsetHeight;
    // It stays on the side it is on while it fits there: a list that gets shorter as they type doesn't jump across.
    const side = f.side && upright(f.side) === upright(how.side || 'below') ? f.side : how.side;
    const to = spot({ w, h }, at, room, { ...how, side, beyond: how.beyond?.getBoundingClientRect?.() || null });
    if (at && side !== 'on') f.side = to.side;
    if (to.h < h) { s.minHeight = '0'; s.maxHeight = `${Math.floor(to.h)}px`; tight.push('h'); }
    if (tight.length) s.overflow = 'auto';
    s.left = `${Math.round(to.left)}px`;
    s.top = `${Math.round(to.top)}px`;
    if (node.dataset.side !== to.side) node.dataset.side = to.side;
    if (tight.length) node.dataset.floatTight = tight.join(' '); else delete node.dataset.floatTight;
    // Measuring it at its full size scrolled it back.
    for (const [el, was] of f.scrolled) if (el.scrollTop !== was.top || el.scrollLeft !== was.left) { el.scrollTop = was.top; el.scrollLeft = was.left; }
  }

  const held = new Set();
  const each = (fn) => { for (const f of [...held]) fn(f); };
  const again = () => { notch = null; each(place); };
  let sizes = null;
  function listen() {
    if (sizes) return;
    sizes = new ResizeObserver((all) => { for (const f of [...held]) if (all.some(({ target }) => target === f.node || target === f.watched)) place(f); });
    g.addEventListener('resize', again);
    g.visualViewport?.addEventListener('resize', again);
    g.visualViewport?.addEventListener('scroll', again);
    document.addEventListener('scroll', (e) => each((f) => {
      if (f.node.contains(e.target)) return;
      if (typeof f.at === 'function' || (f.watched && (e.target === document || e.target.contains?.(f.watched)))) place(f);
    }), true);
  }
  function stop(f) {
    if (!held.delete(f)) return;
    sizes.unobserve(f.node);
    if (f.watched && ![...held].some((x) => x.watched === f.watched)) sizes.unobserve(f.watched);
    f.node.removeEventListener('scroll', f.onScroll, true);
  }

  g.beetleFloat = function beetleFloat(node, at = null, how = {}) {
    listen();
    each((f) => { if (f.node === node || !f.node.isConnected) stop(f); });
    if (!node.isConnected) document.body.append(node);
    const f = { node, at, how, last: null, lost: false, watched: at?.nodeType ? at : null, scrolled: new Map() };
    f.onScroll = (e) => { f.scrolled.set(e.target, { top: e.target.scrollTop, left: e.target.scrollLeft }); };
    node.addEventListener('scroll', f.onScroll, true);
    held.add(f);
    place(f);
    if (held.has(f)) { sizes.observe(node); if (f.watched) sizes.observe(f.watched); }
    return {
      place: () => { if (held.has(f)) place(f); },
      stop: () => stop(f),
      clear: () => { stop(f); for (const p of PUT) node.style.removeProperty(p); node.style.removeProperty('--float-at'); node.removeAttribute('data-side'); node.removeAttribute('data-float-tight'); },
    };
  };
  g.beetleFloat.again = () => each(place);
  g.beetleFloat.spot = spot;
}(globalThis));
