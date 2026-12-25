// A terminal to look at: draws what one printed, live, with its colours (term-screen.js works out what
// is on it). Nothing can be typed into it. A pressed link opens in a tab of its own.
import { h } from './ui.js';
import { PLAIN, Screen } from './term-screen.js';

const bright = (c) => { const n = Number.parseInt(c.slice(1), 16); return 0.2126 * (n >> 16) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255); };
function styleOf(a) {
  let { fg, bg } = a;
  if (a.r) [fg, bg] = [bg || '#fff', fg || '#1b1b1b'];
  else if (bg && !fg) fg = bright(bg) < 120 ? '#fff' : null;
  return [fg && `color:${fg}`, bg && `background:${bg}`, a.b && 'font-weight:600', a.d && 'opacity:.65', a.i && 'font-style:italic', (a.u || a.x) && `text-decoration:${[a.u && 'underline', a.x && 'line-through'].filter(Boolean).join(' ')}`].filter(Boolean).join(';');
}

const LINK = /https?:\/\/[^\s"'<>`\\^{}|]+[^\s"'<>`\\^{}|.,;:!?)\]]/g;
function drawLine(l, cursor) {
  const row = h('div', { class: 'term-row' });
  const text = l.map((x) => x?.c || '').join('');
  const links = [...text.matchAll(LINK)].map((m) => ({ from: m.index, to: m.index + m[0].length, url: m[0] }));
  let run = null;
  let at = 0;                              // in the text, which is where a link is known by
  const flush = () => {
    if (!run) return;
    const css = styleOf(run.a);
    row.append(run.link ? h('a', { href: run.link, target: '_blank', rel: 'noopener noreferrer', style: null }, run.text) : css ? h('span', {}, run.text) : document.createTextNode(run.text));
    if (css && row.lastChild.style) row.lastChild.style.cssText = css;
    run = null;
  };
  const end = cursor === null ? l.length : Math.max(l.length, cursor + 1);
  for (let i = 0; i < end; i++) {
    const x = l[i] || { c: ' ', a: PLAIN };
    if (x.c === '') continue;
    const link = links.find((k) => at >= k.from && at < k.to)?.url || null;
    if (i === cursor) { flush(); row.append(h('span', { class: 'term-cursor' }, x.c)); at += x.c.length; continue; }
    if (run && run.a === x.a && run.link === link) run.text += x.c; else { flush(); run = { a: x.a, text: x.c, link }; }
    at += x.c.length;
  }
  flush();
  if (!row.childNodes.length) row.append('\u200b');
  return row;
}

// The view: { node, write(text), size(cols, rows), end(), clear() }.
export function terminalView({ cols, rows, label = 'Terminal' } = {}) {
  let screen = new Screen(cols, rows);
  const list = h('div', { class: 'term-lines' });
  const node = h('div', { class: 'term', role: 'log', 'aria-label': label, 'aria-live': 'off', tabindex: '0' }, list);
  let drawn = 0;                           // the first row drawn, counted from when it was opened
  let due = 0;
  let live = true;
  let atEnd = true;
  // Its lines fit where they can: smaller letters down to a size that still reads, then it scrolls sideways.
  const fit = () => { const w = list.parentNode.clientWidth - 28; if (w > 0) node.style.fontSize = `${Math.min(12.5, Math.max(10.5, w / screen.cols / 0.605)).toFixed(2)}px`; };
  new ResizeObserver(fit).observe(node);
  node.addEventListener('scroll', () => { atEnd = node.scrollHeight - node.scrollTop - node.clientHeight < 24; }, { passive: true });
  function draw() {
    due = 0;
    const { s, dropped } = screen;
    const cursorAt = live && screen.cursor ? s.top + s.row : -1;
    const one = (i) => drawLine(s.lines[i] || [], i === cursorAt ? Math.min(s.col, screen.cols - 1) : null);
    if (screen.all) {
      list.replaceChildren(...s.lines.map((_, i) => one(i)));
      drawn = dropped;
    } else {
      while (list.childElementCount < s.lines.length) list.append(one(list.childElementCount));
      for (const n of screen.dirty) { const i = n - drawn; if (i >= 0 && i < s.lines.length) list.children[i]?.replaceWith(one(i)); }
      while (list.childElementCount > s.lines.length) list.lastChild.remove();
    }
    // The row the cursor left is drawn once more without it.
    screen.dirty = new Set(cursorAt >= 0 ? [cursorAt + dropped] : []);
    screen.all = false;
    if (atEnd) node.scrollTop = node.scrollHeight;
  }
  // A hidden page draws nothing until it is looked at again.
  const soon = () => { if (!due) due = requestAnimationFrame(draw); };
  return {
    node,
    write(text) { screen.write(text); soon(); },
    size(c, r) { if (c && r) { screen.size(c, r); fit(); soon(); } },
    end() { live = false; screen.all = true; soon(); },
    clear() { screen = new Screen(screen.cols, screen.rows); soon(); },
    text: () => screen.text(),
  };
}
