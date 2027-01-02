// The power users' page: a chat that rebuilds itself, three minds, a model board that runs out, habits to switch,
// a day to walk through, a panel drawn from its JSON, a terminal and the walls.
import { $, calm, during, el, once, wait } from './tools.js';
import { homes } from './homes.js';

const typing = () => el('span', 'types', el('i'), el('i'), el('i'));
const bub = (who, what) => el('p', `bub ${who} pop`, what);
const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

// ---------- the chat that rebuilds itself ----------
const DONE = { violet: 'Violet. It suits the clay.', curve: 'There. We’re four minutes ahead of your best one.', hold: 'Pick a time. I’ll call when it’s over.', big: 'Look at those speckles.', quick: 'Three buttons. The red one asks twice.' };
{
  const rig = $('rig'); const chat = $('rig-chat'); const line = $('rig-line'); const back = $('rig-back'); const asks = $('rig-asks');
  const made = []; let busy = false; let touched = false; let left = 20 * 60;
  const settle = () => {
    for (const k in DONE) rig.classList.toggle(k, made.includes(k));
    rig.classList.toggle('side', made.some((k) => ['curve', 'hold', 'quick'].includes(k)));
    back.textContent = made.length ? `Version ${made.length + 1} · Undo` : 'Version 1'; back.disabled = !made.length;
    for (const b of asks.children) b.disabled = made.includes(b.dataset.do);
    chat.scrollTo({ top: chat.scrollHeight, behavior: calm() ? 'instant' : 'smooth' });
  };
  async function ask(what) {
    if (busy || made.includes(what)) return;
    busy = true;
    const text = asks.querySelector(`[data-do="${what}"]`).textContent;
    if (!calm()) for (let i = 1; i <= text.length; i++) { line.textContent = text.slice(0, i); await wait(13); }
    await wait(180);
    line.replaceChildren(el('span', '', 'Tell it what to change'));
    const its = bub('it', typing());
    chat.append(bub('me', text), its); settle();
    await wait(calm() ? 0 : 900);
    made.push(what);
    its.replaceChildren(DONE[what]);
    settle(); setTimeout(settle, 650);
    busy = false;
  }
  asks.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { touched = true; ask(b.dataset.do); } });
  back.addEventListener('click', () => { touched = true; made.pop(); settle(); });
  const hold = rig.querySelector('.s-hold');
  hold.addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; for (const x of b.parentNode.children) x.classList.toggle('on', x === b); left = parseInt(b.textContent, 10) * 60; hold.querySelector('[data-left]').textContent = clock(left); });
  setInterval(() => { if (!made.includes('hold') || document.hidden) return; left = Math.max(0, left - 1); hold.querySelector('[data-left]').textContent = clock(left); }, 1000);
  const quick = { 'Is it even?': 'Nearly. The top shelf is 6 degrees warmer.', 'Open the vent': 'Open, two fingers wide.', 'Stop the kiln': 'Sure? The cups need 20 more minutes.' };
  rig.querySelector('.s-quick').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { chat.append(bub('me', b.textContent), bub('it', quick[b.textContent])); settle(); } });
  // Nobody has touched it yet: it shows the first two by itself.
  if (calm()) { made.push('violet', 'curve', 'hold'); settle(); }
  else once(rig, async () => { await wait(1100); for (const what of ['violet', 'curve', 'hold']) { if (touched) return; await ask(what); await wait(1500); } });
}

// ---------- three minds ----------
{
  const box = $('minds-play');
  const says = box.querySelector('[data-says]'); const jobs = box.querySelector('[data-jobs]');
  const talks = box.querySelector('.talks'); const thinks = box.querySelector('.thinks'); const works = box.querySelector('.works');
  let running = 0;
  const say = (text) => { const p = bub('', text); p.dataset.says = ''; box.querySelector('[data-says]').replaceWith(p); talks.classList.add('on'); clearTimeout(say.t); say.t = setTimeout(() => talks.classList.remove('on'), 1600); };
  async function job(name, button) {
    button.disabled = true; running++;
    say(running > 1 ? 'That too. It gets a session of its own.' : 'On it. Keep talking to me.');
    jobs.querySelector('.none')?.remove();
    const bar = el('i'); const note = el('small', '', 'Starting'); const li = el('li', 'pop', el('b', '', name), note, el('span', 'x-bar', bar));
    jobs.append(li); works.classList.add('on');
    const steps = name.startsWith('Fix') ? ['Reading the code', 'Found it', 'Testing'] : ['Last year’s numbers', 'Writing the plan', 'Checking dates'];
    for (let i = 1; i <= 60; i++) { await wait(calm() ? 0 : 150); bar.style.width = `${i / .6}%`; note.textContent = steps[Math.min(2, Math.floor((i - 1) / 20))]; }
    note.textContent = 'Done'; li.classList.add('done'); running--;
    if (!running) works.classList.remove('on');
    say(name.startsWith('Fix') ? 'The page is fast again: 0.9 seconds.' : 'The plan is ready. One date is yours to pick.');
    await wait(5200); li.remove(); button.disabled = false;
    if (!jobs.childElementCount) jobs.append(el('li', 'none', 'Nothing to do'));
  }
  async function think(button) {
    button.disabled = true; say('Good question. I’ll think about that properly.'); thinks.classList.add('on');
    await wait(calm() ? 0 : 3400);
    thinks.classList.remove('on'); say('The green one. You can read it from across the street.'); button.disabled = false;
  }
  box.querySelector('.asks-it').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.job) job(b.dataset.job, b); else if (b.dataset.think) think(b);
    else say(running ? `${running === 1 ? 'One job is' : 'Two jobs are'} running. Nothing needs you.` : 'Quiet. Nothing needs you.');
  });
  // Every 13 minutes, one beat. Now and then it finds something.
  const beats = box.querySelector('.beats');
  const found = { 9: 'Found a late order', 27: 'Saw rain for Saturday' };
  beats.append(...Array.from({ length: 40 }, (_, i) => el('i', found[i] ? 'hit' : '')));
  let at = 0; let turn = 0;
  const beat = () => { beats.children[at].classList.remove('now'); at = (at + 1) % 40; beats.children[at].classList.add('now'); if (found[at]) { beats.dataset.say = found[at]; } };
  beats.dataset.say = 'A heartbeat every 13 minutes';
  if (!calm()) during(beats, () => { turn = setInterval(beat, 380); }, () => clearInterval(turn));
}

// ---------- the board ----------
// Omni's kinds of work and the models it would use for each, best first (server/site.js, board).
{
  const OMNI = JSON.parse($('omni').textContent);
  const PLAN = { openai: 'ChatGPT', claude: 'Claude', antigravity: 'Antigravity' };
  const spent = new Set();
  const row = $('lanes'); const go = $('spend'); const line = $('lanes-say');
  const day = new Date(`${OMNI.of}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' });
  const now = (kind) => kind.cards.find((c) => !spent.has(c.by)) || kind.cards[0];
  const first = OMNI.kinds[0];
  const steps = [
    { do: 'Use up ChatGPT', then: () => spent.add('openai'), say: () => `ChatGPT is out. ${first.name} goes to ${now(first).name}.` },
    { do: 'Use up Claude', then: () => spent.add('claude'), say: () => `Claude too. ${now(first).name} takes ${first.name.toLowerCase()}, on ${PLAN[now(first).by] || 'your own key'}.` },
    { do: 'Three hours later', then: () => spent.clear(), say: () => 'Limits start over, and the first choice is first again.' },
  ];
  const cards = [];
  row.append(...OMNI.kinds.map((kind) => el('div', 'lane', el('h3', '', kind.name), el('ol', '', ...kind.cards.map((c) => {
    const img = el('img'); img.src = `/logos/${c.by}.svg`; img.alt = PLAN[c.by] || '';
    const how = el('small'); const li = el('li', 'card', img, el('b', '', c.name), how);
    cards.push(() => { const at = now(kind) === c; const out = spent.has(c.by); li.classList.toggle('at', at); li.classList.toggle('out', out); how.textContent = at ? 'Working now' : out ? 'Out for now' : c.how; });
    return li;
  })))));
  const show = () => cards.forEach((f) => f());
  let step = 0;
  go.addEventListener('click', () => {
    steps[step].then(); show();
    line.textContent = steps[step].say();
    step = (step + 1) % steps.length;
    go.textContent = steps[step].do;
  });
  const arrows = [...document.querySelectorAll('.lanes-go button')];
  const ends = () => { arrows[0].disabled = row.scrollLeft < 4; arrows[1].disabled = row.scrollLeft > row.scrollWidth - row.clientWidth - 4; };
  for (const b of arrows) b.addEventListener('click', () => row.scrollBy({ left: b.dataset.go * row.clientWidth * .8, behavior: calm() ? 'auto' : 'smooth' }));
  row.addEventListener('scroll', ends, { passive: true });
  line.textContent = `Omni’s own order, from ${day}. In your Home, you drag it into yours.`;
  show(); ends();
}

// ---------- habits ----------
{
  const box = $('habits');
  const LINES = { careful: 'Check it twice before you say it is right.', plain: 'Use the words your person uses.', memory: 'Look up what you agreed before.', guide: 'Offer to show how it is done.' };
  const show = () => {
    const on = new Set([...box.querySelectorAll('input:checked')].map((i) => i.value));
    box.querySelector('.leaf').replaceChildren(el('i', '', 'prompts/intuit.md\n\n'), 'You talk with Ana.\nAnswer first, then explain.\n', ...Object.keys(LINES).filter((k) => on.has(k)).map((k) => el('ins', '', `${LINES[k]}\n`)));
    const text = [on.has('plain') ? 'Yes, the prices are right.' : 'The price list has been validated.', on.has('careful') && 'I compared all 31 with last month’s, twice.', on.has('memory') && 'The big bowl is 42, as you said on Saturday.', on.has('guide') && 'Want to see how I check it?'].filter(Boolean).join(' ');
    const p = el('p', 'bub it pop', text); p.dataset.heard = ''; box.querySelector('.heard .it').replaceWith(p);
  };
  box.addEventListener('change', show); show();
}

// ---------- a day to walk through ----------
{
  const box = $('walk'); const time = box.querySelector('[type="range"]'); const street = box.querySelector('.street');
  const gone = new Set();
  const on = (k) => box.querySelector(`[data-k="${k}"]`).checked;
  let place = 'home';
  const RULES = { river: (t) => place === 'river' && t >= 15 && t < 16, car: (t) => on('car') && t >= 18 && t < 23, office: () => place === 'office', low: () => on('low') };
  const SKY = [[5, '#143326', '#0b251a', '#ffc72e'], [8, '#ffe3b0', '#c9dfa8', '#9fb3d1'], [17, '#d3ecfb', '#bfe3a4', '#9fb3d1'], [20, '#ffc79b', '#a9c98a', '#ffe08a'], [24, '#143326', '#0b251a', '#ffc72e']];
  function look() {
    const t = +time.value;
    const [, sky, hill, lit] = SKY.find(([to]) => t < to);
    street.style.setProperty('--sky', sky); street.style.setProperty('--hill', hill); street.style.setProperty('--lit', lit);
    street.classList.toggle('dark-out', t < 5 || t >= 20);
    street.querySelector('time').textContent = `${String(Math.floor(t)).padStart(2, '0')}:${String((t % 1) * 60).padStart(2, '0')}`;
    street.dataset.at = place; street.classList.toggle('drives', on('car'));
    for (const li of box.querySelectorAll('[data-rule]')) {
      const k = li.dataset.rule; const now = RULES[k](t) && !gone.has(k);
      if (li.classList.contains('on') && !now && k === 'office') { gone.add(k); li.classList.add('gone'); }
      li.classList.toggle('on', now);
    }
  }
  box.addEventListener('input', look);
  box.addEventListener('change', look);
  box.addEventListener('click', (e) => { const b = e.target.closest('[data-at]:is(button)'); if (!b) return; place = b.dataset.at; for (const x of b.parentNode.children) x.setAttribute('aria-pressed', String(x === b)); look(); });
  look();
}

// ---------- the terminal ----------
{
  const box = $('term'); const out = box.querySelector('pre'); const stop = $('term-stop');
  const PLAY = [['$', 'npm run dev'], ['', 'starting…'], ['ok', 'ready on http://localhost:3000'], ['$', 'npm test'], ['', 'cart       12 passed'], ['', 'prices     17 passed'], ['bad', 'labels     1 failed: “Glaze” is too long for the label'], ['#', 'I’ll shorten it, and keep the full word on the page.'], ['$', 'edit labels.js --line 41'], ['$', 'npm test'], ['ok', '48 passed'], ['$', './release.sh --tell'], ['#', 'This one is yours. I’ll wait for your yes.']];
  let turn = 0; let seen = false; let stopped = false; let at = 0;
  const line = (kind) => { const n = el('span', `l ${kind === '$' ? 'cmd' : kind === '#' ? 'note' : kind || 'dim'}`); out.append(n); while (out.childElementCount > 11) out.firstElementChild.remove(); return n; };
  async function run() {
    const mine = ++turn;
    while (seen && !stopped && mine === turn) {
      if (at === PLAY.length) { await wait(4200); if (mine !== turn) return; out.replaceChildren(); at = 0; }
      const [kind, text] = PLAY[at++]; const n = line(kind);
      if (kind === '$') for (let i = 1; i <= text.length; i++) { n.textContent = text.slice(0, i); await wait(38); if (mine !== turn) return; }
      else n.textContent = text;
      await wait(kind === '$' ? 620 : kind === '#' ? 1700 : 480);
    }
  }
  stop.addEventListener('click', () => {
    stopped = !stopped; stop.textContent = stopped ? 'Let it go on' : 'Stop'; box.classList.toggle('stopped', stopped);
    if (stopped) { turn++; line('bad').textContent = '^C  Stopped by you. Errata has been told.'; } else run();
  });
  if (calm()) for (const [kind, text] of PLAY.slice(0, 11)) line(kind).textContent = text;
  else during(box, () => { seen = true; if (!stopped) run(); }, () => { seen = false; turn++; });
}

homes($('homes'), document.querySelector('.homes-say'));

// ---------- the panel ----------
// A few of the parts of docs/standard-interface.md, drawn as the site draws things.
const INKS = { blue: '#0562ef', violet: '#7747ff', green: '#0db879', amber: '#f3ad20', orange: '#f48120', coral: '#f15f55', rose: '#ed4e9d', gray: '#737373', ink: '#1b1b1b', muted: '#555', faint: '#8a8a8a', white: '#fff', black: '#000' };
const inkOf = (c, or) => INKS[c] || (/^#[0-9a-f]{6}$/i.test(c || '') ? c : or);
const num = (v, or, lo, hi) => (Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : or);
const PARTS = {
  col: (x) => box('x-col', x), row: (x) => box('x-row', x),
  text(x) { const n = el('p', '', String(x.text ?? '')); n.style.cssText = `font-size:${num(x.size, 16, 8, 72)}px;line-height:1.15;letter-spacing:-.03em;font-weight:${{ bold: 600, medium: 500 }[x.weight] || 400};color:${inkOf(x.color, 'inherit')}`; return n; },
  chart(x) { const v = (Array.isArray(x.values) ? x.values : []).slice(0, 31).map((n) => num(+n, 0, 0, 1e9)); const top = Math.max(...v, 1); return el('div', 'x-bars', ...v.map((n, i) => { const bar = el('i'); bar.style.cssText = `height:${4 + (n / top) * 76}px;background:${inkOf(x.color, INKS.blue)}`; return el('span', '', bar, String(x.labels?.[i] ?? '')); })); },
  progress(x) { const i = el('i'); i.style.cssText = `width:${num(x.value, 0, 0, 1) * 100}%;background:${inkOf(x.color, INKS.blue)}`; return el('div', '', el('div', 'x-bar', i), x.label ? el('p', 'x-note', `${Math.round(num(x.value, 0, 0, 1) * 100)}% ${x.label}`) : null); },
  toggle(x) { const i = el('input'); i.type = 'checkbox'; i.checked = !!x.checked; return el('div', 'switches', el('label', '', String(x.text ?? ''), i)); },
  button(x) { const b = el('button', 'b go', String(x.label ?? 'Button')); b.type = 'button'; if (inkOf(x.color)) b.style.background = inkOf(x.color); return b; },
  divider: () => { const n = el('div'); n.style.cssText = 'height:1px;background:#e4e4e2'; return n; },
};
PARTS.check = PARTS.toggle;
const box = (name, x) => { const n = el('div', name, ...(Array.isArray(x.children) ? x.children : []).map(part)); n.style.gap = `${num(x.gap, 10, 0, 40)}px`; return n; };
const part = (x) => (PARTS[x?.type] ? PARTS[x.type](x) : Array.isArray(x?.children) ? box('x-col', x) : null);
const json = $('json');
const say = $('panel-say');
function draw() {
  try {
    const p = JSON.parse(json.value);
    $('panel').replaceChildren(el('h3', '', String(p.title ?? '')), part(p.layout) || '');
    say.className = ''; say.textContent = 'Drawn as you type.';
  } catch (e) { say.className = 'bad'; say.textContent = `Not JSON yet: ${e.message}`; }
}
json.addEventListener('input', draw);
draw();
