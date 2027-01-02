// Six people's Homes, each with a wall. Press one, and its silicon tries to get out.
import { el, lookOf } from './tools.js';

const HOMES = [['kiln', 'serif'], ['bellhop'], ['tuppence', 'footnote'], ['detour'], ['vermilion', 'tuesday'], ['errata']];
const WENT = ['It got as far as the wall.', 'It tried the door. There is no door.', 'It asked the network for the neighbours. Nobody answered.', 'It asked for more memory. It has what it has.'];
export function homes(box, line) {
  let n = 0;
  box.append(...HOMES.map((who, i) => {
    const b = el('button', 'home', ...who.map((name) => { const img = el('img'); img.src = lookOf(name).src; img.alt = ''; return img; }));
    b.type = 'button'; b.setAttribute('aria-label', `Home ${i + 1}: let its silicon try to get out`);
    b.style.setProperty('--dx', i % 3 === 2 ? -1 : 1);
    b.addEventListener('click', () => {
      b.classList.remove('tries'); void b.offsetWidth; b.classList.add('tries');
      if (line) line.textContent = WENT[n++ % WENT.length];
    });
    return b;
  }));
}
