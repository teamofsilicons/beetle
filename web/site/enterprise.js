// The enterprise page: a launch where three decisions set eight jobs moving, four teams at work, and what a company
// asks for first: who may reach what, whose name is on it, and how to stop it.
import { $, calm, during, el, face, nameOf, wait } from './tools.js';
import { homes } from './homes.js';

// ---------- the launch ----------
{
  const box = $('launch');
  const say = box.querySelector('[data-say]'); const go = box.querySelector('[data-go]');
  const jobs = [...box.querySelectorAll('.do li')];
  const made = new Set(); let done = 0; let jobsOn = false;
  const SAID = {
    price: (what) => `Ana says ${what}. Tuppence is changing 14 pages.`,
    picture: () => 'Noor picked. Vermilion is cutting it into six sizes.',
    email: (what) => (what.startsWith('Warmer') ? 'Postscript made it warmer: “Spring is here. We saved you a bowl.” Jon said yes.' : 'Jon says that’s us. Postscript is translating.'),
  };
  async function work(li, ms) {
    li.classList.add('on');
    await wait(calm() ? 0 : ms);
    li.classList.replace('on', 'done'); done++;
    box.querySelector('[data-done]').textContent = `${done} of ${jobs.length}`;
    if (done === jobs.length) { go.disabled = false; say.textContent = 'Everything is ready. Launching is yours too.'; }
  }
  const begin = () => { if (jobsOn) return; jobsOn = true; jobs.filter((li) => !li.dataset.wait).forEach((li, i) => work(li, 2600 + i * 2200)); };
  if (calm()) begin(); else during(box, begin);
  box.querySelector('.decide').addEventListener('click', (e) => {
    const b = e.target.closest('button'); const q = b?.closest('[data-q]');
    if (!q || made.has(q.dataset.q)) return;
    begin(); made.add(q.dataset.q); q.classList.add('made'); b.classList.add('yes');
    for (const x of q.querySelectorAll('button')) x.disabled = true;
    const left = 3 - made.size;
    box.querySelector('[data-left]').textContent = left ? `${left} to go` : 'All made';
    say.textContent = SAID[q.dataset.q](b.textContent);
    jobs.filter((li) => li.dataset.wait === q.dataset.q).forEach((li, i) => work(li, 1900 + i * 1700));
  });
  go.addEventListener('click', () => {
    go.disabled = true; go.textContent = 'Launched'; box.classList.add('out');
    say.textContent = 'It’s out. The first order came in from Oslo.';
    if (calm()) return;
    const tints = ['#2c6a35', '#c8f2ae', '#ff7426', '#ffc72e', '#7b4fd6', '#3d8bef'];
    for (let i = 0; i < 70; i++) {                               // people throw dots, silicons throw squares
      const c = el('i', 'bit'); c.style.cssText = `left:${50 + (Math.random() - .5) * 30}%;background:${tints[i % 6]};border-radius:${i % 2 ? '50%' : 0}`;
      box.append(c);
      c.animate([{ transform: 'translate(0,0)' }, { transform: `translate(${(Math.random() - .5) * 900}px, ${-180 - Math.random() * 420}px)`, offset: .45, easing: 'ease-in' }, { transform: `translate(${(Math.random() - .5) * 1200}px, 260px)`, opacity: 0 }], { duration: 1700 + Math.random() * 1000, easing: 'cubic-bezier(.1,.7,.3,1)' }).finished.then(() => c.remove());
    }
  });
}

// ---------- four teams ----------
{
  const LINES = [
    [['postscript', 'answered 41 questions. Two are for Rosa.'], ['rosa', 'is calling the customer with the broken lamp.'], ['bellhop', 'moved three visits because of the snow.'], ['leo', 'rewrote the answer about returns.']],
    [['tuppence', 'matched 312 invoices. Two need Bo.'], ['bo', 'is asking why rent went up.'], ['footnote', 'found the contract from 2019.'], ['maya', 'approved the March numbers.']],
    [['vermilion', 'made nine posters. Noor kept one.'], ['noor', 'changed one word, and it works.'], ['serif', 'wrote the shop page in four languages.'], ['ana', 'decided against the discount.']],
    [['errata', 'found the slow query. It ran 212 times.'], ['ivy', 'is drawing how the new search should feel.'], ['semaphore', 'fixed eleven small things since Friday.'], ['theo', 'said no to the twelfth.']],
  ];
  const box = $('teams'); const cards = [...box.children]; const at = [0, 0, 0, 0];
  const tell = (i) => {
    const [who, what] = LINES[i][at[i]++ % 4];
    const line = el('p', 'live pop', el('b', '', nameOf(who)), ` ${what}`);
    cards[i].querySelector('.live').replaceWith(line);
    for (const f of cards[i].querySelectorAll('.face')) f.classList.toggle('at', f.alt === nameOf(who));
  };
  cards.forEach((_, i) => tell(i));
  let turn = 0; let n = 0;
  if (!calm()) during(box, () => { turn = setInterval(() => tell(n++ % 4), 1500); }, () => clearInterval(turn));
}

// ---------- who can use it ----------
{
  const box = $('whose'); const line = box.querySelector('.whose-say');
  const SAYS = { all: 'Everyone in the organization can message Tuppence, and call.', finance: 'Bo and Maya, who are Finance. And Ana, because owners always can. Anyone else is politely turned away.', theo: 'A team, and one more person. Theo needed the numbers.' };
  const show = (what) => {
    for (const b of box.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.for === what));
    for (const f of box.querySelectorAll('.whose-who .face')) f.classList.toggle('shut-out', !f.dataset.in.split(' ').includes(what));
    line.textContent = SAYS[what];
  };
  box.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) show(b.dataset.for); });
}

// ---------- what each may reach ----------
{
  const SET = { Always: 'Ask', Ask: 'Never', Never: 'Always' };
  const box = $('access');
  const set = (b, what) => { b.textContent = what; b.className = what.toLowerCase(); };
  for (const b of box.querySelectorAll('button')) set(b, b.textContent);
  box.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) set(b, SET[b.textContent]); });
}

// ---------- whose name is on it ----------
{
  const DID = [['tuppence', 'opened invoice 2041'], ['bellhop', 'called the florist'], ['postscript', 'wrote to A. Lund'], ['errata', 'changed cart.js'], ['ana', 'approved the price'], ['footnote', 'read 31 pages'], ['vermilion', 'saved poster, v4']];
  const log = document.querySelector('#signed .log');
  let n = 0;
  const add = () => { const [who, what] = DID[n % DID.length]; const m = 552 + n++ * 3; log.prepend(el('li', 'pop', face(who, 28), el('span', '', el('b', '', nameOf(who)), ` ${what}`), el('time', '', `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`))); while (log.childElementCount > 5) log.lastElementChild.remove(); };
  for (let i = 0; i < 5; i++) add();
  let turn = 0;
  if (!calm()) during(log, () => { turn = setInterval(add, 2100); }, () => clearInterval(turn));
}

// ---------- the button ----------
{
  const box = $('halt'); const button = box.querySelector('button'); const screens = [...box.querySelectorAll('pre')];
  const WORDS = ['npm test', '12 passed', 'reading…', 'git diff', 'saving', 'page 14', 'sort', 'ok', 'retry 1', 'copying', '48 passed', 'build'];
  let stopped = false; let turn = 0; let n = 0;
  const type = () => { const s = screens[n++ % 3]; s.textContent = `${s.textContent}\n${WORDS[(n * 7) % WORDS.length]}`.split('\n').slice(-6).join('\n'); };
  for (let i = 0; i < 18; i++) type();
  button.addEventListener('click', () => { stopped = !stopped; box.classList.toggle('stopped', stopped); button.textContent = stopped ? 'Start again' : 'Stop everything'; });
  if (!calm()) during(box, () => { turn = setInterval(() => { if (!stopped) type(); }, 260); }, () => clearInterval(turn));
}

homes($('homes'));
