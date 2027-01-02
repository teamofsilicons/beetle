// What the moving parts of the site share.
import { siliconLook } from '/avatar.js';
import { calm } from './calm.js';
import { seedOf } from './first.js';
import { PERSONS } from './people.js';

export const $ = (id) => document.getElementById(id);
export const el = (tag, className, ...kids) => { const n = document.createElement(tag); if (className) n.className = className; n.append(...kids.filter((k) => k != null)); return n; };
export const wait = (ms) => new Promise((done) => setTimeout(done, ms));
export const lookOf = (name) => siliconLook(seedOf(name));
export const isSilicon = (who) => !PERSONS.includes(who);
export const nameOf = (who) => who[0].toUpperCase() + who.slice(1);
export function face(who, size) {
  const img = el('img', isSilicon(who) ? 'face si' : 'face');
  img.alt = ''; img.src = isSilicon(who) ? lookOf(who).src : `/site/people/${who}.webp`;
  if (size) img.style.setProperty('--s', `${size}px`);
  return img;
}

// Once it is on the screen, and again and again while it is (off: when it leaves).
export function once(node, run, margin = '0px 0px -22% 0px') {
  const eye = new IntersectionObserver((seen) => { if (seen.some((x) => x.isIntersecting)) { eye.disconnect(); run(); } }, { rootMargin: margin });
  eye.observe(node);
}
export function during(node, on, off = () => {}) {
  new IntersectionObserver((seen) => { (seen.at(-1).isIntersecting ? on : off)(); }, { rootMargin: '-12% 0px' }).observe(node);
}

// Pieces on a table: picked up, moved and put down. Only with a mouse or a pen: a finger there scrolls the page.
export function loose(table, pieces) {
  if (!matchMedia('(pointer: fine)').matches) return;
  let high = 10;
  for (const piece of pieces) {
    let x = 0; let y = 0; let from = null;
    piece.addEventListener('pointerdown', (e) => {
      if (e.button || e.target.closest('button, a, input, [data-own]')) return;
      const a = table.getBoundingClientRect(); const b = piece.getBoundingClientRect();
      from = { px: e.clientX - x, py: e.clientY - y, left: a.left - b.left + x - 60, right: a.right - b.right + x + 60, top: a.top - b.top + y - 30, bottom: a.bottom - b.bottom + y + 50 };
      piece.setPointerCapture(e.pointerId);
      piece.style.zIndex = ++high;
      piece.classList.add('held');
      e.preventDefault();
    });
    piece.addEventListener('pointermove', (e) => {
      if (!from) return;
      x = Math.max(from.left, Math.min(from.right, e.clientX - from.px));
      y = Math.max(from.top, Math.min(from.bottom, e.clientY - from.py));
      piece.style.translate = `${x}px ${y}px`;
      table.classList.add('touched');
    });
    const drop = () => { from = null; piece.classList.remove('held'); };
    piece.addEventListener('pointerup', drop);
    piece.addEventListener('pointercancel', drop);
  }
}
export { calm };
