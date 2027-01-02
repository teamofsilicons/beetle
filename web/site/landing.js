// The landing page, from the top: its first screen (together.js), one day and who gives it what, one Saturday on a
// table and the room (desk.js), the apps, the night, the first name, the plans and the switches.
import { siliconLook } from '/avatar.js';
import { seedOf, keepFirst } from './first.js';
import { together } from './together.js';
import { desk, room, trip } from './desk.js';
import { across, GREEN_SKY, night } from './scenes.js';
import { $, calm, el, face as faceOf, once } from './tools.js';

together();
day();
desk();
room();
trip();
apps();
overnight();

// One day, and a hand on the clock: what each has given it by then.
function day() {
  const box = $('day');
  const drag = box.querySelector('input');
  const words = [...box.querySelectorAll('q')].map((q) => ({ q, a: +q.style.getPropertyValue('--a'), min: +q.dataset.min }));
  const work = [...box.querySelectorAll('.lane p')].map((p) => ({ p, a: +p.style.getPropertyValue('--a'), b: +p.style.getPropertyValue('--b'), who: p.closest('.row').querySelector('[data-silicon]').dataset.silicon, what: p.textContent }));
  const now = box.querySelector('.day-now');
  let was = '';
  function at(t) {
    drag.value = t;
    box.style.setProperty('--t', (t - 8) / 12);
    const said = words.filter((w) => w.a <= t);
    for (const w of words) w.q.classList.toggle('on', w.a <= t);
    let hours = 0;
    for (const w of work) { const d = Math.max(0, Math.min(1, (t - w.a) / (w.b - w.a))); hours += d * (w.b - w.a); w.p.style.setProperty('--done', d); w.p.classList.toggle('on', d > 0); w.p.classList.toggle('now', d > 0 && d < 1); }
    const clock = `${String(Math.floor(t)).padStart(2, '0')}:${String(Math.floor((t % 1) * 60)).padStart(2, '0')}`;
    box.querySelector('[data-clock]').textContent = clock;
    box.querySelector('[data-min]').textContent = `${said.reduce((n, w) => n + w.min, 0)} min`;
    box.querySelector('[data-hours]').textContent = `${Math.round(hours)} h`;
    drag.setAttribute('aria-valuetext', `${clock}. Ana ${said.reduce((n, w) => n + w.min, 0)} minutes, silicons ${Math.round(hours)} hours`);
    // On a phone the lines have no words of their own: what is being said and done stands under them.
    const busy = work.filter((w) => w.p.classList.contains('now'));
    const key = `${said.length}|${busy.map((w) => w.what)}`;
    if (key === was) return;
    was = key;
    const bub = said.length ? el('p', 'bub me', said.at(-1).q.textContent) : null;
    now.replaceChildren(...[bub, ...busy.map((w) => el('span', '', faceOf(w.who), w.what))].filter(Boolean));
  }
  box.classList.add('live');
  if (calm()) { at(20); return; }
  at(8);
  let hand = false;
  drag.addEventListener('input', () => { hand = true; at(+drag.value); });
  drag.addEventListener('pointerdown', () => { hand = true; });
  once(box, () => {
    const from = performance.now();
    const step = (time) => { if (hand) return; const t = Math.min(1, (time - from) / 11000); at(8 + Math.max(0, t) * 12); if (t < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  }, '0px 0px -35% 0px');
}

// The apps drift past, round and round. A hand, a wheel or the arrows take over, and it waits a while.
function apps() {
  const row = $('apps-row');
  const cards = [...row.children];
  row.append(...cards.map((c) => { const n = c.cloneNode(true); n.setAttribute('aria-hidden', 'true'); return n; }));
  const lap = () => row.children[cards.length].offsetLeft - row.children[0].offsetLeft;
  row.classList.add('round');
  let x = 0; let rest = 0; let seen = false; let held = null; let last = 0; let speed = 0;
  const round = (v) => { const l = lap(); return ((v % l) + l) % l; };
  const put = (v) => { x = round(v); row.scrollLeft = x; };
  const pause = (ms = 3200) => { rest = performance.now() + ms; };
  const step = (now) => {
    if (!seen) return;
    const ms = Math.min(50, now - last); last = now;
    if (!held && Math.abs(speed) > .02) { put(x + speed * ms); speed *= .95 ** (ms / 16); pause(1400); }
    else if (!held && now > rest && !calm()) put(x + ms * .034);
    requestAnimationFrame(step);
  };
  new IntersectionObserver(([e]) => { const on = e.isIntersecting; row.classList.toggle('on', on); if (on && !seen) { seen = true; last = performance.now(); requestAnimationFrame(step); } seen = on; }).observe(row);
  row.addEventListener('scroll', () => { if (Math.abs(row.scrollLeft - x) < 2) return; x = row.scrollLeft; if (x > lap() * 1.6) put(x); pause(); }, { passive: true });
  for (const name of ['wheel', 'touchstart', 'focusin']) row.addEventListener(name, () => pause(), { passive: true });
  row.addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch' || e.button) return; held = { from: e.clientX, x, at: e.clientX, time: e.timeStamp }; speed = 0; row.setPointerCapture(e.pointerId); row.classList.add('held'); });
  row.addEventListener('pointermove', (e) => { if (!held) return; put(held.x - (e.clientX - held.from)); speed = (held.at - e.clientX) / Math.max(1, e.timeStamp - held.time); held.at = e.clientX; held.time = e.timeStamp; });
  for (const name of ['pointerup', 'pointercancel']) row.addEventListener(name, () => { held = null; row.classList.remove('held'); pause(1400); });
  row.addEventListener('dragstart', (e) => e.preventDefault());
  const go = (way) => { const one = row.children[1].offsetLeft - row.children[0].offsetLeft; if (Math.round(x / one) + way < 0) { x += lap(); row.scrollLeft = x; } pause(5000); row.scrollTo({ left: (Math.round(x / one) + way) * one, behavior: calm() ? 'instant' : 'smooth' }); };
  document.querySelector('.apps-do').addEventListener('click', (e) => { const b = e.target.closest('[data-go]'); if (b) go(+b.dataset.go); });
  row.addEventListener('keydown', (e) => { if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); go(e.key === 'ArrowRight' ? 1 : -1); } });
}

// One night. The page scrolls, a beetle carries the sun to the morning, and the work gets done on the way.
function overnight() {
  const box = $('night');
  const stage = box.querySelector('.night-stage');
  const small = () => innerWidth <= 860;
  const level = () => (small() ? { from: .2, to: .8, y: .35, rise: .15 } : { from: .13, to: .87, y: .47, rise: .27 });
  const done = [...box.querySelectorAll('.done-by li')].map((li) => ({ li, at: +li.dataset.at }));
  const marks = done.map((d) => d.at);
  if (calm()) { night($('sky'), { pitch: 5, colours: GREEN_SKY, marks, progress: () => .6, level: () => ({ from: .1, to: .9, y: .82, rise: .5 }) }); return; }
  box.classList.add('live');
  const beats = [...box.querySelectorAll('.beat')];
  const clock = box.querySelector('.night-clock');
  const bar = document.querySelector('.top');
  let p = 0; let entered = 0;
  const ease = (v) => Math.max(0, Math.min(1, v));
  const lay = () => { const { from, to, y, rise } = level(); for (const { li, at } of done) { li.style.left = `${(from + (to - from) * at) * 100}%`; li.style.top = `${(y - Math.sin(Math.PI * at) * rise) * 100}%`; } };
  function look() {
    const b = box.getBoundingClientRect();
    p = ease(-b.top / (b.height - innerHeight)); entered = ease(1 - b.top / innerHeight);
    const u = across(p);
    const at = p < .1 ? -1 : Math.min(3, Math.floor((p - .1) / .2));
    beats.forEach((n, i) => { const on = i === at; n.classList.toggle('on', on); n.inert = !on; });
    const minutes = Math.round(22 * 60 + 47 + 493 * ease((p - .1) / .74)) % 1440;
    clock.textContent = `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
    let newest = null;
    for (const d of done) { const on = u >= d.at + (small() ? 0 : .155) && p > .08;     // once the beetle has passed
      d.li.classList.toggle('on', on); if (on) newest = d; }
    for (const d of done) d.li.classList.toggle('new', d === newest);
    stage.style.setProperty('--open', 1 - ease((p - .01) / .05));
    stage.style.setProperty('--deep-in', ease((p - .07) / .05) * (1 - ease((p - .93) / .05)));
    stage.classList.toggle('morning', p > .925);
    bar.classList.toggle('dark', p > .06 && p < .95 && b.top < 20 && b.bottom > 60);
  }
  lay(); look();
  addEventListener('scroll', look, { passive: true });
  addEventListener('resize', () => { lay(); look(); });
  night($('sky'), { pitch: small() ? 4 : 6, colours: GREEN_SKY, marks, progress: () => p, entered: () => entered, level });
}

// The switches turn, one setting after the other, and the question can be answered.
const SET = [['Always allow', ''], ['Ask each time', 'ask'], ['Deny', 'no']];
for (const b of $('rules').querySelectorAll('button')) {
  let n = SET.findIndex(([what]) => what === b.textContent);
  const set = () => { [b.textContent, b.className] = SET[n]; };
  b.addEventListener('click', () => { n = (n + 1) % 3; set(); });
  set();
}
$('may').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  const no = b.textContent.startsWith('Don');
  $('may-say').textContent = no ? 'Errata won’t, and asks what you’d rather have.' : b.textContent === 'Allow' ? 'Just this once. 48 tests pass.' : 'Errata won’t ask about tests again.';
  $('may').classList.add('said');
});

// The first name: the creature it would have, and the account. "New silicon" opens with both.
const name = $('first-name');
const face = $('first-face');
const plate = document.querySelector('.named');
const slug = (s) => s.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30);
function meet() {
  const who = name.value.trim() || 'Kiln';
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
  const say = (x, text) => { x.node.querySelector('small').textContent = text; x.node.querySelector('.cells').style.setProperty('--left', x.left); x.node.querySelector('.cells').style.setProperty('--tint', x.left > 25 ? '#3c8a45' : '#ff7426'); };
  const seen = new IntersectionObserver(([e]) => { clearInterval(turn); if (e.isIntersecting) turn = setInterval(spend, 900); });
  const spend = () => {
    const now = plans.find((x) => x.left > 0);
    if (!now) { plans.forEach((x) => { x.left = 100; say(x, '100% left'); }); return; }
    now.left = Math.max(0, now.left - 7);
    say(now, now.left ? `${now.left}% left` : 'back later');
  };
  seen.observe($('plans'));
}
