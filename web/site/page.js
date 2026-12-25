// What every page of the site does: copy buttons, words that ink in as they are read, and the menu.
import { calm } from './scenes.js';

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

// A manifesto is printed as it is reached: each word turns from grey to ink as it passes the middle of the screen.
const said = calm() ? null : document.querySelector('[data-ink]');
if (said) {
  for (const p of said.querySelectorAll('p')) {
    for (const node of [...p.childNodes]) {
      if (node.nodeType !== 3) { node.classList?.add('w'); continue; }
      node.replaceWith(...node.data.split(/(\s+)/).filter(Boolean).map((t) => {
        if (/^\s+$/.test(t)) return t;
        const w = document.createElement('span');
        w.className = 'w';
        w.textContent = t;
        return w;
      }));
    }
  }
  const words = [...said.querySelectorAll('.w')];
  said.classList.add('ink-in');
  const read = () => {
    const box = said.getBoundingClientRect();
    const line = innerHeight * .78;
    const far = Math.max(0, Math.min(1, (line - box.top) / (box.height * .8 + innerHeight * .2)));
    words.forEach((w, i) => w.classList.toggle('on', i < far * (words.length + 1)));
  };
  addEventListener('scroll', read, { passive: true });
  addEventListener('resize', read);
  read();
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
