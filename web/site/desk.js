// "One Saturday": five things on a table. Each can be used the way it is used in Beetle, and with a mouse
// each can be picked up and moved. The call rings until somebody answers, and answers itself if nobody does.
import { $, calm, el, face, loose, once, wait } from './tools.js';
import { alive } from './people.js';

const typing = () => el('span', 'types', el('i'), el('i'), el('i'));
const says = (text) => { const p = el('p', 'bub it pop'); p.textContent = text; return p; };

// ---------- message it: which sign? ----------
function chat() {
  const box = document.querySelector('.p-chat .signs');
  box.addEventListener('click', async (e) => {
    const sign = e.target.closest('button');
    if (!sign || box.classList.contains('picked')) return;
    box.classList.add('picked'); sign.classList.add('yes');
    for (const b of box.children) b.disabled = true;
    const green = sign.dataset.sign === 'green';
    const mine = el('p', 'bub me pop'); mine.textContent = green ? 'The green one.' : 'The orange one.';
    const its = el('p', 'bub it pop', typing());
    box.after(mine);
    await wait(700);
    mine.after(its);
    await wait(1300);
    its.textContent = green ? 'Good. It made me want soup. Ten copies are at the printer.' : 'Good. You can read it across the square. Ten copies are at the printer.';
  });
}

// ---------- call it, or let it call you ----------
const TALK = [
  ['kiln', 'Good morning. Nine orders came in overnight, and six are for the big bowl.'],
  ['ana', 'Six! I only have four left.'],
  ['kiln', 'I know. If you throw three tonight they’re dry by Tuesday. I moved your dentist.'],
  ['ana', 'You moved my dentist.'],
  ['kiln', 'To Thursday. They were lovely about it.'],
  ['ana', 'Ha. Fine. Tonight, then.'],
];
const SHOWN = [['ana', 'Look, does this one seem right to you?'], ['kiln', 'Nearly. The rim is 3 mm thicker on that side. I marked it.'], ['ana', 'Good eye.']];
function call() {
  const box = $('call');
  const her = box.querySelector('.call-her');
  const its = box.querySelector('.call-it');
  const words = box.querySelector('.call-says');
  const clock = box.querySelector('.call-do time');
  const show = box.querySelector('[data-do="show"]');
  const ring = box.querySelector('.call-ring');
  alive(her, 'ana');
  let turn = 0; let began = 0; let tick = 0;
  const quiet = () => { her.classList.remove('talking'); its.classList.remove('talking'); words.replaceChildren(); };
  async function say(lines, again) {
    const mine = ++turn;
    for (const [who, text] of lines) {
      quiet();
      (who === 'ana' ? her : its).classList.add('talking');
      const b = el('b'); b.textContent = who === 'ana' ? 'Ana ' : 'Kiln ';
      words.append(el('span', '', b, text));
      await wait(1100 + text.length * 46);
      if (mine !== turn) return;
      her.classList.remove('talking'); its.classList.remove('talking');
      await wait(260);
      if (mine !== turn) return;
    }
    if (again) say(again);
  }
  function answer() {
    if (box.dataset.state === 'live') return;
    box.dataset.state = 'live'; ring.classList.add('gone');
    began = performance.now();
    clearInterval(tick);
    tick = setInterval(() => { const s = Math.floor((performance.now() - began) / 1000); clock.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }, 500);
    say(TALK);
  }
  function waits(title, text, yes) {
    turn++; quiet(); clearInterval(tick);
    box.classList.remove('showing'); show.setAttribute('aria-pressed', 'false');
    box.dataset.state = 'done'; ring.classList.remove('gone');
    ring.querySelector('b').textContent = title; ring.querySelector('p').textContent = text;
    ring.querySelector('[data-do="later"]').hidden = true;
    ring.querySelector('[data-do="answer"]').textContent = yes;
  }
  const did = {
    answer,
    later: () => waits('It can wait', 'Kiln sent you the nine orders as a message.', 'Call back'),
    end: () => waits(`Ended after ${clock.textContent}`, 'Kiln wrote down what you agreed.', 'Call Kiln'),
    show() {
      const on = box.classList.toggle('showing');
      show.setAttribute('aria-pressed', String(on));
      say(on ? SHOWN : TALK.slice(4));
    },
  };
  let asked = false;
  box.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { asked = true; did[b.dataset.do]?.(); } });
  once(box, () => setTimeout(() => { if (!asked) answer(); }, calm() ? 0 : 4200));
  new IntersectionObserver(([e]) => { if (!e.isIntersecting && box.dataset.state === 'live') { turn++; quiet(); } else if (e.isIntersecting && box.dataset.state === 'live' && !words.childElementCount) say(box.classList.contains('showing') ? SHOWN : TALK); }).observe(box);

  // Its picture can be put in any corner, with a finger too.
  let from = null; let x = 0; let y = 0;
  its.addEventListener('pointerdown', (e) => { const a = box.getBoundingClientRect(); const b = its.getBoundingClientRect(); from = { px: e.clientX - x, py: e.clientY - y, l: a.left - b.left + x + 10, r: a.right - b.right + x - 10, t: a.top - b.top + y + 10, b: a.bottom - b.bottom + y - 78 }; its.setPointerCapture(e.pointerId); e.stopPropagation(); e.preventDefault(); });
  its.addEventListener('pointermove', (e) => { if (!from) return; x = Math.max(from.l, Math.min(from.r, e.clientX - from.px)); y = Math.max(from.t, Math.min(from.b, e.clientY - from.py)); its.style.translate = `${x}px ${y}px`; });
  for (const name of ['pointerup', 'pointercancel']) its.addEventListener(name, () => { from = null; });
}

// ---------- it asks, you tap ----------
function lock() {
  const box = $('lock');
  const ping = box.querySelector('.ping');
  const live = box.querySelector('.lock-live');
  box.querySelector('.bs').addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const price = b.textContent;
    ping.querySelector('.bs').remove();
    ping.querySelector('p').textContent = `${price} it is. I’m changing the shop page and the labels.`;
    ping.classList.remove('pop'); void ping.offsetWidth; ping.classList.add('pop');
    await wait(700);
    live.hidden = false; live.classList.add('pop');
    for (let n = 1; n <= 40; n++) { await wait(110); live.style.setProperty('--n', n / 40); live.querySelector('b').textContent = n < 40 ? `${n} of 40` : 'Done'; }
    live.querySelector('span').firstChild.data = 'Labels printed';
  });
}

// ---------- it knows where you are ----------
function map() {
  const box = $('map');
  const me = box.querySelector('.me-dot');
  const shops = [...box.querySelectorAll('.shop')];
  let from = null; let moved = false;
  const put = (x, y) => {
    const b = box.getBoundingClientRect();
    x = Math.max(26, Math.min(b.width - 26, x)); y = Math.max(26, Math.min(b.height - 26, y));
    me.style.left = `${x}px`; me.style.top = `${y}px`;
    const near = Math.min(...shops.map((s) => Math.hypot(s.offsetLeft + 15 - x, s.offsetTop + 15 - y)));
    box.classList.add('moved');
    box.classList.toggle('at-shop', near < 62);
    box.querySelector('.found small').textContent = near < 24 ? 'You’re here' : `${Math.round(near * 1.6 / 10) * 10} metres away`;
  };
  me.addEventListener('pointerdown', (e) => { from = [e.clientX - me.offsetLeft - 26, e.clientY - me.offsetTop - 26]; moved = false; me.setPointerCapture(e.pointerId); e.preventDefault(); e.stopPropagation(); });
  me.addEventListener('pointermove', (e) => { if (from) { moved = true; put(e.clientX - from[0], e.clientY - from[1]); } });
  for (const name of ['pointerup', 'pointercancel']) me.addEventListener(name, () => { from = null; });
  me.addEventListener('click', () => { if (!moved) put(shops[0].offsetLeft + 46, shops[0].offsetTop + 34); });
}

// ---------- it keeps count ----------
function sold() {
  const box = $('sold');
  const bars = box.querySelector('span');
  let n = 23; let seen = false;
  const more = () => {
    box.querySelector('b').textContent = ++n;
    box.classList.remove('more'); void box.offsetWidth; box.classList.add('more');
    const last = bars.lastElementChild;
    const h = parseFloat(last.style.getPropertyValue('--h')) + 9;
    if (h <= 100) last.style.setProperty('--h', h);
    else { bars.firstElementChild.remove(); const one = el('i'); one.style.setProperty('--h', 16); bars.append(one); }
  };
  box.addEventListener('click', more);
  new IntersectionObserver(([e]) => { seen = e.isIntersecting; }).observe(box);
  if (!calm()) setInterval(() => { if (seen && !document.hidden) more(); }, 5200);
}

export function desk() {
  chat(); call(); lock(); map(); sold();
  loose($('desk'), document.querySelectorAll('.piece'));
}

// ---------- everyone in one room ----------
// A small play in the group call. Someone has an idea, half the room hates it, the silicons look into it with a straight
// face, and the last seat turns out to be taken. It starts over each time the room comes back on the screen.
const HANDS = [['leo', '👍'], ['theo', '👎'], ['maya', '👍'], ['ivy', '👎'], ['bo', '👍'], ['noor', '👎'], ['rosa', '👍'], ['ana', '👎']];
const GONE = Symbol('left the screen');
export function room() {
  const box = $('room');
  const seats = new Map([...box.querySelectorAll('[data-who]')].map((s) => [s.dataset.who, s]));
  const tints = { bellhop: '#3a2f18', kiln: '#2c2440', footnote: '#3a2418', tuppence: '#16304a' };
  const last = box.querySelector('.you');                          // yours, and for a minute somebody else's
  const goat = el('canvas', 'guest'); const tag = el('b', 'guest', 'Fernando');
  last.append(goat, tag); seats.set('fernando', last);
  const canvases = new Map([...seats].map(([who, seat]) => [who, seat.querySelector('canvas')]).filter(([, c]) => c));
  for (const [who, seat] of seats) { const c = canvases.get(who); if (c) { c.mind = {}; alive(c, who); } else seat.style.setProperty('--c', tints[who]); }
  const PEOPLE = [...canvases.keys()].filter((who) => who !== 'fernando');
  const but = (...who) => PEOPLE.filter((x) => !who.includes(x));

  // What can happen in it.
  const feel = (who, mood) => [who].flat().forEach((x) => { canvases.get(x).mind.mood = mood; seats.get(x).classList.toggle('laughs', mood === 'laugh'); });
  const middle = (who) => { const r = seats.get(who).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };
  const watch = (who, them = PEOPLE) => { const [x, y] = who ? middle(who) : []; for (const one of them) { if (!who || one === who) { delete canvases.get(one).mind.look; continue; } const [a, b] = middle(one); const far = Math.hypot(x - a, y - b) || 1; canvases.get(one).mind.look = [(x - a) / far * 1.1, (y - b) / far * 1.1]; } };
  const badge = (who, what) => { const seat = seats.get(who); seat.querySelector('.hand')?.remove(); if (what) { const h = el('span', 'hand pop', what); seat.append(h); } };
  const throws = (who, what, n = 1) => [who].flat().forEach((x, i) => { for (let k = 0; k < n; k++) { const f = el('span', 'thrown', what); f.style.cssText = `--x:${Math.round(Math.random() * 24 - 12)}px;left:${k % 2 === i % 2 ? 9 : 72}%;animation-delay:${Math.round(i * 110 + k * 190 + Math.random() * 120)}ms`; f.addEventListener('animationend', () => f.remove()); seats.get(x).append(f); } });
  const says = (who, text) => { const seat = seats.get(who); const p = el('p', 'say-it pop', text); seat.append(p); seat.classList.add('talking'); return () => { p.remove(); seat.classList.remove('talking'); }; };
  const counts = (text) => { last.querySelector('.count')?.remove(); last.classList.toggle('held', !!text); if (text) last.append(el('span', 'count', ...text)); };
  const clear = () => {
    for (const n of box.querySelectorAll('.say-it, .hand, .thrown, .count')) n.remove();
    for (const seat of seats.values()) seat.classList.remove('talking', 'laughs', 'held', 'goat', 'look');
    for (const c of canvases.values()) c.mind = {};
    tag.textContent = 'Fernando';
  };
  const vote = new Map();
  const tally = () => { const n = (v) => [...vote.values()].filter((x) => x === v).length; counts([el('b', '', `👍 ${n('👍')}`), el('b', '', `👎 ${n('👎')}`)]); };
  const votes = (who, what) => { vote.set(who, what); badge(who, what); };

  async function play(pause) {
    const line = async (who, text, ms) => { const hush = says(who, text); watch(who); await pause(ms); hush(); await pause(130); };
    clear(); vote.clear();
    await pause(500);
    await line('ana', 'Okay, Porto. Anything else?', 2100);

    const hush = says('leo', 'Hear me out. We rent a goat.'); watch('leo');
    await pause(1500);
    feel(but('leo'), 'gasp');                                       // nobody says anything for a moment
    await pause(1500);
    hush();
    feel(['bo', 'maya'], 'laugh'); feel('rosa', 'glad'); feel(['theo', 'ivy'], 'cross'); feel(['noor', 'ana'], 'doubt'); feel('jon', 'glad');
    throws(['bo', 'maya'], '😂', 3); throws('rosa', '👀'); throws('ivy', '🙄');
    canvases.get('jon').mind.talks = true; badge('jon', '🔇');        // he has been talking since
    await pause(1100);
    await line('ivy', 'A goat.', 1500);
    await line('leo', 'For morale.', 1700);
    { const no = says('theo', 'No.'); await pause(420); const yes = says('maya', 'Yes!'); await pause(1500); no(); yes(); await pause(130); }
    feel(['bo', 'maya'], 'glad'); feel('noor', 'flat');
    await line('noor', 'I came for the lunch.', 2000);
    await line('footnote', 'I read the tram’s rules. Eleven pages. Not one goat.', 3500);
    await line('tuppence', 'A goat costs 40 a day. Theo costs 95.', 2900);
    feel(['leo', 'bo', 'maya', 'rosa', 'noor'], 'laugh'); throws(['leo', 'bo', 'maya', 'noor'], '😂', 2);
    await line('theo', 'I’m right here.', 1900);
    feel(['leo', 'bo', 'maya', 'rosa'], 'glad'); feel('noor', 'doubt');
    await line('bellhop', 'One is free on Saturday. His name is Fernando.', 3100);
    feel(['rosa', 'maya', 'bo'], 'gasp'); throws(['rosa', 'maya', 'bo'], '❤️', 3);
    await line('rosa', 'Oh no. He has a name.', 2100);
    feel(['rosa', 'maya', 'bo'], 'glad');
    await line('bo', 'Then we have to.', 1700);

    await line('ana', 'Fine. Hands up.', 1500);
    watch(null);
    for (const [who, what] of HANDS) { votes(who, what); tally(); await pause(230); }
    await pause(500);
    await line('tuppence', 'Four yes. Four no. Jon?', 2100);
    watch('jon'); feel(but('jon'), 'flat');                          // and he talks, and talks
    await pause(2200);
    await line('rosa', 'Jon, you’re on mute.', 2000);
    badge('jon', ''); canvases.get('jon').mind.talks = false;
    await line('jon', '…and that’s why I can’t go back to that zoo.', 3300);
    watch('jon'); feel(but('jon'), 'gasp');
    await pause(1300);
    feel(but('jon'), 'doubt');
    await line('ana', 'So, is that a yes?', 1800);
    { const sure = says('jon', 'Obviously.'); watch('jon'); votes('jon', '👍'); tally(); feel(['leo', 'bo', 'maya', 'rosa'], 'laugh'); feel(['theo', 'ivy'], 'cross'); feel(['ana', 'noor'], 'glad'); throws(['leo', 'bo', 'maya', 'rosa'], '🎉', 2); await pause(2000); sure(); }
    feel(['leo', 'bo', 'maya', 'rosa'], 'glad');
    await line('bellhop', 'Fernando would like to say hello.', 2300);

    counts(null); last.classList.add('held', 'goat');
    watch('fernando'); feel(PEOPLE, 'gasp');                         // the seat was his
    await pause(2300);
    await line('fernando', 'Meh.', 1700);
    watch('fernando'); feel(but('theo', 'ivy'), 'laugh'); feel('theo', 'flat'); throws(but('theo', 'ivy'), '😂', 2);
    await pause(1500);
    feel('theo', 'glad'); votes('theo', '👍');
    await line('theo', 'Finally. Someone honest.', 2400);
    feel(but('ivy'), 'glad');
    { const done = says('bellhop', 'Booked. Saturday at two.'); watch(null); feel(but('ivy'), 'laugh'); throws(but('ivy'), '🎉', 3); invite(); await pause(2700); done(); }
    feel(but('ivy'), 'glad');
    feel('ivy', 'cross');
    await line('ivy', 'He’s not sleeping in my room.', 2200);
    throws(['rosa', 'maya', 'noor', 'leo'], '❤️', 2); feel('ivy', 'doubt');
    await line('theo', 'He can have mine.', 2300);
    watch('fernando');
    for (let n = 7; n >= 0; n--) { tag.textContent = 'Fernando'.slice(0, n); await pause(210); if (n === 4) feel(PEOPLE, 'gasp'); }      // he eats his own name
    feel(PEOPLE, 'laugh');
    await pause(1100);
    for (const who of PEOPLE) badge(who, '');
    last.classList.remove('goat', 'held'); last.classList.add('look'); feel(PEOPLE, 'glad');
    { const end = says('kiln', 'He’s on the board. And there’s one seat left.'); watch('fernando'); await pause(4200); end(); }
    watch(null); last.classList.remove('look');
    await pause(1800);
  }

  if (calm()) {                                                     // one moment of it, standing still
    feel(['bo', 'maya', 'rosa'], 'laugh'); feel(['theo', 'ivy'], 'cross'); feel(['noor', 'ana'], 'doubt');
    for (const [who, what] of HANDS) badge(who, what);
    for (const c of canvases.values()) c.redraw();
    says('leo', 'Hear me out. We rent a goat.'); says('tuppence', 'A goat costs 40 a day. Theo costs 95.'); setTimeout(() => invite());
    return;
  }
  let turn = 0; let on = false;
  async function run() {
    const mine = ++turn;
    const pause = async (ms) => { await wait(ms); if (mine !== turn) throw GONE; };
    try { for (;;) await play(pause); } catch (e) { if (e !== GONE) throw e; }
  }
  new IntersectionObserver(([e]) => {
    if (e.intersectionRatio >= .4 && !on) { on = true; run(); }
    else if (!e.isIntersecting && on) { on = false; turn++; clear(); }
  }, { threshold: [0, .4] }).observe(box);
}

// The board under it: everybody's faces, and yours once you tap. When the room has its way, one more line.
let invite = () => {};
export function trip() {
  const box = $('trip');
  const line = box.querySelector('.board-say span');
  const count = ['none', 'one', 'two', 'three', 'four', 'five', 'six'];
  const wire = (li) => {
    const in_ = li.querySelector('em');
    in_.append(...in_.dataset.who.split(' ').map((who) => face(who)));
    const button = li.querySelector('button');
    button.addEventListener('click', () => {
      const on = button.getAttribute('aria-pressed') !== 'true';
      button.setAttribute('aria-pressed', String(on));
      button.textContent = on ? 'You’re in' : 'I’m in';
      if (on) { const you = el('i', 'pop'); you.textContent = 'You'; in_.append(you); } else in_.querySelector('i').remove();
      const n = in_.childElementCount;
      const what = li.querySelector('span').textContent.split(',')[0];
      line.textContent = on ? `“${what}” is for ${count[n]} now. I told the others.` : `No hard feelings. “${what}” is for ${count[n]}.`;
    });
  };
  box.querySelectorAll('li').forEach(wire);
  invite = () => {
    invite = () => {};
    const li = el('li', 'pop'); const img = el('img'); img.src = '/site/people/fernando.webp'; img.alt = '';
    const who = el('em'); who.dataset.who = 'leo maya jon theo';
    const button = el('button', '', 'I’m in'); button.type = 'button'; button.setAttribute('aria-pressed', 'false');
    li.append(img, el('span', '', 'A walk with Fernando'), who, button); wire(li);
    box.querySelector('ul').append(li);
    line.textContent = 'Fernando comes on Saturday at two. I’ll bring carrots.';
  };
}
