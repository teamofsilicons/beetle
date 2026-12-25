// The landing page: its three pictures, and the first name.
import { siliconLook } from '/avatar.js';
import { calm, carrier, dawn, holding, narrow as small, night } from './scenes.js';
import { clamp } from './print.js';
import { seedOf, keepFirst } from './first.js';

const $ = (id) => document.getElementById(id);
const drawn = (what) => what.catch((e) => console.warn('A picture could not be drawn:', e));

// 1. The sun and the beetle under it. On a wide page they run past the fold and down beside the next words.
drawn(carrier($('carrier'), holding()));

// 2. The night. With motion turned off it stays a list of five hours.
const nightly = $('night');
if (!calm()) {
  nightly.classList.add('live');
  const beats = [...nightly.querySelectorAll('.beat')];
  const steer = nightly.querySelector('.steer');
  const top = document.querySelector('.top');
  let p = 0; let e = 0; let shown = -2;
  const look = () => {
    const box = nightly.getBoundingClientRect();
    p = clamp(-box.top / (box.height - innerHeight));
    e = clamp(1 - box.top / innerHeight);
    const now = p < .1 || p > .955 ? -1 : Math.min(beats.length - 1, Math.floor((p - .1) / .165));
    if (now !== shown) { shown = now; beats.forEach((b, i) => { b.classList.toggle('on', i === now); b.inert = i !== now; }); }
    steer.classList.toggle('on', p > .3 && p < .72);
    top.classList.toggle('dark', box.top < 40 && box.bottom > 60 && p > .05 && p < .96);
  };
  addEventListener('scroll', look, { passive: true });
  addEventListener('resize', look);
  look();
  drawn(night($('sky'), { pitch: small() ? 4 : 6, progress: () => p, entered: () => e, level: () => (small() ? { from: .22, to: .82, y: .38, rise: .17 } : { from: .16, to: .86, y: .46, rise: .25 }) }));
}

// 3. The morning: its wings open as it comes up.
const last = $('dawn');
drawn(dawn(last, { ...(small() ? { pitch: 4, size: .4, wide: .58, across: .6, lift: .3, reach: .95 } : { size: .47 }), progress: () => { const box = last.getBoundingClientRect(); return clamp((innerHeight - box.top) / box.height); } }));

// The first name: the creature it would have, and the account. "New silicon" opens with both.
const name = $('first-name');
const face = $('first-face');
const plate = document.querySelector('.named');
const slug = (s) => s.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30);
function meet() {
  const who = name.value.trim() || 'Pebble';
  const seed = seedOf(who.toLowerCase());
  const look = siliconLook(seed);
  if (face.src !== look.src) { face.src = look.src; face.classList.remove('hop'); void face.offsetWidth; face.classList.add('hop'); }
  plate.style.setProperty('--wash', `color-mix(in srgb, ${look.colors[0]} 24%, white)`);
  $('first-id').textContent = `si:${slug(who) || '…'}`;
  $('first-go').textContent = `Make ${who}`;
  return { name: who, seed };
}
name.addEventListener('input', meet);
name.closest('form').addEventListener('submit', (e) => {
  e.preventDefault();
  keepFirst(meet());
  location.href = e.target.getAttribute('action');
});
meet();

// The plans use themselves up, slowly, one after the other.
const plans = [...document.querySelectorAll('#plans .meter')].map((node) => ({ node, left: parseFloat(node.querySelector('.cells').style.getPropertyValue('--left')) }));
if (!calm()) {
  let turn = 0;
  const say = (x, text) => { x.node.querySelector('small').textContent = text; x.node.querySelector('.cells').style.setProperty('--left', x.left); x.node.querySelector('.cells').style.setProperty('--tint', x.left > 25 ? '#12814a' : '#ff7426'); };
  const seen = new IntersectionObserver(([e]) => { clearInterval(turn); if (e.isIntersecting) turn = setInterval(spend, 900); });
  const spend = () => {
    const now = plans.find((x) => x.left > 0);
    if (!now) { plans.forEach((x) => { x.left = 100; say(x, '100% left'); }); return; }
    now.left = Math.max(0, now.left - 7);
    say(now, now.left ? `${now.left}% left` : 'back later');
  };
  seen.observe($('plans'));
}
