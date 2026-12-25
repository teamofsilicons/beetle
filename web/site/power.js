// The power users' page: the lettered plate, a model board that runs out, and a panel drawn from its JSON.
import { plate } from './scenes.js';

const $ = (id) => document.getElementById(id);
const el = (tag, className, ...kids) => { const n = document.createElement(tag); if (className) n.className = className; n.append(...kids.filter((k) => k != null)); return n; };

// ---------- the plate ----------
// Each label points at its part of the beetle: across and along it from its middle, in lengths of the beetle.
const art = $('plate-art');
const labels = [...art.querySelectorAll('.labels li')].map((li) => ({ li, to: li.dataset.to.split(',').map(Number) }));
const small = () => innerWidth <= 860;
let over = null;
const span = (f) => Math.min(f.rows * .72, f.cols * (small() ? .74 : .4));
const at = (f) => ({ x: f.cols / 2, y: f.rows * (small() ? .5 : .54) });
plate($('plate'), {
  pitch: small() ? 4 : 5, span, at,
  lamp: (f) => over && { x: at(f).x + over.to[0] * span(f), y: at(f).y + over.to[1] * span(f), r: over.to[2] * span(f) },
}).then((press) => {
  const svg = $('leads');
  const lead = () => {
    if (small()) return;
    const box = art.getBoundingClientRect();
    const f = press.field; const c = f.cell;
    svg.replaceChildren(...labels.map((l, i) => {
      const b = l.li.firstElementChild.getBoundingClientRect();
      const left = i < 3;
      const x0 = (left ? b.right : b.left) - box.left; const y0 = b.top + b.height / 2 - box.top;
      const x1 = (at(f).x + l.to[0] * span(f)) * c; const y1 = (at(f).y + l.to[1] * span(f)) * c;
      const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      const bend = x1 + (left ? -1 : 1) * Math.min(Math.abs(y1 - y0), Math.abs(x1 - x0) * .8);
      g.innerHTML = `<path d="M${x0} ${y0}H${bend}L${x1} ${y1}"/><circle cx="${x1}" cy="${y1}" r="6"/>`;
      l.g = g;
      return g;
    }));
  };
  lead();
  new ResizeObserver(lead).observe(art);
  document.fonts?.ready.then(lead);
  for (const l of labels) {
    const on = () => { over = l; l.g?.classList.add('on'); press.redraw(); };
    const off = () => { over = null; l.g?.classList.remove('on'); press.redraw(); };
    l.li.addEventListener('pointerenter', on); l.li.addEventListener('pointerleave', off);
    l.li.addEventListener('focusin', on); l.li.addEventListener('focusout', off);
  }
}).catch((e) => console.warn('The plate could not be drawn:', e));

// ---------- the board ----------
const ACCOUNTS = {
  c1: { name: 'Claude', of: 'Claude Max #1', logo: 'claude' }, c2: { name: 'Claude', of: 'Claude Pro #2', logo: 'claude' },
  o: { name: 'ChatGPT', of: 'ChatGPT Plus', logo: 'openai' }, a: { name: 'Antigravity', of: 'Google account', logo: 'antigravity' },
};
const LANES = { Fast: ['c1', 'o', 'a'], Code: ['c1', 'c2', 'o'], Design: ['a', 'c1', 'o'] };
const spent = new Set();
const steps = [
  { do: 'Use up Claude', then: () => spent.add('c1'), say: 'Claude Max is out. Quick work goes to ChatGPT, code to your second Claude.' },
  { do: 'Use up the second one', then: () => spent.add('c2'), say: 'Both are out. ChatGPT writes the code now. Nobody had to be woken.' },
  { do: 'Three hours later', then: () => spent.clear(), say: 'Limits start over, and your first choice is first again.' },
];
let step = 0;
function lanes() {
  $('lanes').replaceChildren(...Object.entries(LANES).map(([name, list]) => {
    const now = list.find((id) => !spent.has(id));
    return el('div', 'lane', el('h3', '', name), el('ol', '', ...list.map((id) => {
      const x = ACCOUNTS[id];
      const img = el('img'); img.src = `/logos/${x.logo}.svg`; img.alt = '';
      return el('li', `card${id === now ? ' at' : ''}${spent.has(id) ? ' out' : ''}`, img, el('b', '', x.name), el('small', '', id === now ? 'Working now' : spent.has(id) ? 'Out for now' : x.of));
    })));
  }));
}
lanes();
$('spend').addEventListener('click', () => {
  steps[step].then();
  $('lanes-say').textContent = steps[step].say;
  step = (step + 1) % steps.length;
  $('spend').textContent = steps[step].do;
  lanes();
});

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
  button(x) { const b = el('button', 'b ink', String(x.label ?? 'Button')); b.type = 'button'; if (inkOf(x.color)) b.style.background = inkOf(x.color); return b; },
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
