// What every page of the site does: its silicons' faces, copy buttons and the menu.
import { siliconLook } from '/avatar.js';
import { seedOf } from './first.js';

// <img data-silicon="kiln"> is the creature that name always has.
for (const face of document.querySelectorAll('[data-silicon]')) face.src = siliconLook(seedOf(face.dataset.silicon)).src;

for (const button of document.querySelectorAll('[data-copy]')) {
  button.hidden = false;
  button.addEventListener('click', async () => {
    const from = button.closest('.speak, .copies')?.querySelector('p, pre');
    try { await navigator.clipboard.writeText(from.textContent.trim()); } catch { return; }
    const was = button.textContent;
    button.textContent = 'Copied';
    setTimeout(() => { button.textContent = was; }, 1600);
  });
}

// The top steps aside while someone reads on, and is back as soon as they look for it.
const bar = document.querySelector('.top');
let was = scrollY;
addEventListener('scroll', () => {
  const now = scrollY;
  if (Math.abs(now - was) < 6) return;
  bar?.classList.toggle('away', now > was && now > 160 && !menu?.open);
  was = now;
}, { passive: true });

const menu = document.querySelector('.top-more');
document.addEventListener('click', (e) => { if (menu?.open && !menu.contains(e.target)) menu.open = false; });
