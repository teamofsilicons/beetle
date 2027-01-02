// The one chart of the panel: two kinds of a day's messages on top of each other, as columns. Beside it there is always
// the same as a table, for whoever can't read a picture, and each day says its numbers under the pointer and the keyboard.
import { count, dayOf, el, percent, svg } from './ui.js';

const H = 168;
const PAD = { top: 10, right: 4, bottom: 24, left: 34 };
// A round number at or above `n`, and the steps up to it.
function scale(n) {
  const raw = Math.max(4, n) / 4;
  const p = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((x) => x * p).find((x) => x >= raw && Number.isInteger(x)) || Math.ceil(raw);
  const top = Math.ceil(n / step) * step || step;
  return { top, ticks: Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step) };
}
// A column with its upper corners rounded, standing on a flat foot.
const column = (x, y, w, h, r) => { const c = Math.min(r, h, w / 2); return `M${x} ${y + h}V${y + c}Q${x} ${y} ${x + c} ${y}H${x + w - c}Q${x + w} ${y} ${x + w} ${y + c}V${y + h}Z`; };

// days: [{ day, asked, answered, failed, quick }]. What a person stopped themselves is neither answered nor failed: it is
// in the table and not in the picture. Draws itself again when its place gets another width.
export function messages(days) {
  const top = scale(Math.max(...days.map((d) => d.answered + d.failed), 1));
  const tip = el('div', { class: 'reads', hidden: true });
  const plot = el('div', { class: 'plot' });
  const box = el('div', { class: 'chart' }, plot, tip);
  const words = (d) => `${dayOf(d.day)}: ${count(d.answered)} answered, ${count(d.failed)} not answered${d.asked >= 20 ? `, ${percent(d.failed / d.asked)}` : ''}`;
  let at = -1;

  function draw(width) {
    const W = Math.max(260, Math.round(width));
    const slot = (W - PAD.left - PAD.right) / days.length;
    const w = Math.min(24, Math.max(3, slot - 2));
    const y = (n) => PAD.top + (H - PAD.top - PAD.bottom) * (1 - n / top.top);
    const marks = days.map((d, i) => {
      const x = PAD.left + slot * i + (slot - w) / 2;
      const good = d.answered;
      const gap = d.failed && good ? 2 : 0;
      return svg('g', { class: 'bar', 'data-i': i },
        good > 0 && svg('path', { class: 'answered', d: d.failed ? `M${x} ${y(0)}V${y(good)}H${x + w}V${y(0)}Z` : column(x, y(good), w, y(0) - y(good), 4) }),
        d.failed > 0 && svg('path', { class: 'failed', d: column(x, y(good + d.failed) - gap, w, Math.max(2, y(good) - y(good + d.failed)), 4) }),
        svg('rect', { class: 'hit', x: PAD.left + slot * i, y: 0, width: slot, height: H - PAD.bottom }));
    });
    // As many days named under it as there is room for, the last one always.
    const every = Math.ceil(days.length / Math.max(2, Math.floor((W - PAD.left) / 72)));
    const named = days.map((d, i) => ((days.length - 1 - i) % every === 0 ? svg('text', { x: Math.min(W - 18, Math.max(PAD.left + 12, PAD.left + slot * (i + 0.5))), y: H - 6, 'text-anchor': 'middle' }, dayOf(d.day)) : null));
    const picture = svg('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: 'img', tabindex: 0, 'aria-label': `Messages each day for ${days.length} days. Left and right read each day.` },
      top.ticks.map((n) => svg('g', { class: 'grid' }, svg('line', { x1: PAD.left, x2: W - PAD.right, y1: y(n), y2: y(n) }), svg('text', { x: PAD.left - 8, y: y(n) + 4, 'text-anchor': 'end' }, count(n)))), marks, named);
    const show = (i) => {
      at = i;
      for (const m of marks) m.classList.toggle('dim', i >= 0 && Number(m.dataset.i) !== i);
      tip.hidden = i < 0;
      if (i < 0) return;
      const d = days[i];
      tip.replaceChildren(el('b', {}, dayOf(d.day)), el('span', {}, el('i', { class: 'key answered' }), `${count(d.answered)} answered`), el('span', {}, el('i', { class: 'key failed' }), `${count(d.failed)} not answered`), el('span', { class: 'dim' }, `${count(d.quick)} within a minute`));
      // Beside the day it speaks of, never over it.
      const x = PAD.left + slot * i;
      tip.style.left = `${i < days.length / 2 ? x + slot + 6 : x - tip.offsetWidth - 6}px`;
      picture.setAttribute('aria-label', words(d));
    };
    picture.addEventListener('pointermove', (e) => {
      const r = picture.getBoundingClientRect();
      const i = Math.floor(((e.clientX - r.left) * (W / r.width) - PAD.left) / slot);
      show(i < 0 || i >= days.length ? -1 : i);
    });
    picture.addEventListener('pointerleave', () => show(-1));
    picture.addEventListener('blur', () => show(-1));
    picture.addEventListener('focus', () => { if (picture.matches(':focus-visible')) show(days.length - 1); });
    picture.addEventListener('keydown', (e) => {
      const to = { ArrowLeft: at - 1, ArrowRight: at + 1, Home: 0, End: days.length - 1 }[e.key];
      if (to == null) return;
      e.preventDefault();
      show(Math.min(days.length - 1, Math.max(0, to)));
    });
    plot.replaceChildren(picture);
  }
  let had = 0;
  new ResizeObserver(([e]) => { const w = Math.round(e.contentRect.width); if (w && w !== had) { had = w; draw(w); } }).observe(box);

  const table = el('details', { class: 'as-table' }, el('summary', {}, 'As a table'), el('div', { class: 'scroll', tabindex: 0, role: 'group', 'aria-label': 'Messages each day' }, el('table', { class: 'table' },
    el('thead', {}, el('tr', {}, ['Day', 'Messages', 'Answered', 'Not answered', 'Within a minute'].map((t, i) => el('th', { class: i ? 'n' : '' }, t)))),
    el('tbody', {}, [...days].reverse().map((d) => el('tr', {}, el('td', {}, dayOf(d.day)), [d.asked, d.answered, d.failed, d.quick].map((n) => el('td', { class: 'n' }, count(n)))))))));
  return [el('div', { class: 'legend' }, el('span', {}, el('i', { class: 'key answered' }), 'Answered'), el('span', {}, el('i', { class: 'key failed' }), 'Not answered')), box, table];
}
