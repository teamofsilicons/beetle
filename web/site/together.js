// The first screen: Ana has an idea, six silicons bring what it takes, Ana picks a title and Ivy sees
// what comes first. On a wide page it runs by the clock; on a narrow one each part starts as it is reached.
import { calm } from './calm.js';

const stage = document.getElementById('together');
const part = (name) => stage.querySelector(`[data-in="${name}"]`);
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
// Where a part stands on the page, not where it waits to come in from.
const reached = (node) => new Promise((done) => {
  const look = () => {
    let y = 0;
    for (let n = node; n; n = n.offsetParent) y += n.offsetTop;
    if (y > scrollY + innerHeight * .8) return;
    removeEventListener('scroll', look);
    done();
  };
  addEventListener('scroll', look, { passive: true });
  look();
});
const TITLE = 'Plenty of Mind';
const SVG = 'http://www.w3.org/2000/svg';

// Two of the covers are made of many small things.
function covers() {
  const put = (into, tag, at) => { const node = document.createElementNS(SVG, tag); for (const k in at) node.setAttribute(k, at[k]); into.append(node); };
  const seeds = stage.querySelector('#seeds');
  for (let r = 0; r < 9; r++) for (let c = 0; c < 7; c++) put(seeds, 'circle', { cx: 10 + c * 10 + (r % 2 ? 2.5 : -2.5), cy: 42 + r * 8, r: (1 + r * .36).toFixed(2) });
  const many = stage.querySelector('#many');
  const tints = ['#ffc72e', '#ff8fb1', '#7fe0c3', '#fff'];
  [[40, 40, 7], [26, 56, 5], [54, 56, 5], [17, 70, 3.6], [33, 70, 3.6], [47, 70, 3.6], [63, 70, 3.6], ...Array.from({ length: 8 }, (_, i) => [12 + i * 8, 82, 2.6]), ...Array.from({ length: 14 }, (_, i) => [9 + i * 4.8, 92, 1.6])].forEach(([x, y, s], i) => put(many, 'rect', { x: x - s, y: y - s, width: s * 2, height: s * 2, fill: tints[i % 4] }));
  for (const [i, art] of [...stage.querySelectorAll('.looks svg')].entries()) {
    const said = document.createElementNS(SVG, 'text');
    said.setAttribute('class', 'named-cover'); said.setAttribute('fill', i === 2 ? '#0a4234' : '#fff');
    said.innerHTML = '<tspan x="8" y="17">Plenty</tspan><tspan x="8" y="28">of Mind</tspan>';
    art.append(said);
  }
}

// A person's hand does not move in straight lines: from here to there along a bend.
const hands = {};
const spot = (to) => { const s = stage.getBoundingClientRect(); const b = to.node.getBoundingClientRect(); return [b.left - s.left + b.width * to.x, b.top - s.top + b.height * to.y]; };
const at = ([x, y]) => `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
async function move(who, to, ms, from) {
  const hand = hands[who] ||= { node: stage.querySelector(`[data-cur="${who}"]`) };
  const b = spot(to); const a = from || (hand.to ? spot(hand.to) : b);
  const bend = [(a[0] + b[0]) / 2 + (b[1] - a[1]) * .22, (a[1] + b[1]) / 2 - (b[0] - a[0]) * .22];
  const path = Array.from({ length: 17 }, (_, i) => { const t = i / 16; const u = 1 - t; return { transform: at([0, 1].map((k) => u * u * a[k] + 2 * u * t * bend[k] + t * t * b[k])) }; });
  hand.to = to; hand.node.classList.add('in'); hand.node.style.transform = at(b);
  if (ms) await hand.node.animate(path, { duration: ms, easing: 'cubic-bezier(.5, .05, .15, 1)' }).finished;
}
const says = (who, what) => { hands[who].node.querySelector('span').textContent = what; };
const press = async (who) => { const c = hands[who].node.classList; c.remove('press'); void hands[who].node.offsetWidth; c.add('press'); await wait(140); };
const bring = (name) => part(name).classList.add('in');

async function type(node, text, each) {
  for (let i = 1; i <= text.length; i++) { node.textContent = text.slice(0, i); await wait(each + Math.random() * each * .6); }
}
function title(text) {
  stage.querySelector('[data-title]').textContent = text || 'Untitled';
  const big = stage.querySelector('[data-title-big]');
  big.classList.toggle('empty', !text);
  big.firstElementChild.textContent = text || 'Untitled';
}
const pick = { node: stage.querySelector('.titles .yes'), x: .52, y: .62 };
const idea = { node: part('idea'), x: .93, y: .86 };
const view = { node: part('foresee'), x: .9, y: .84 };

async function choose() {
  await press('ana');
  stage.classList.remove('undecided');
  says('ana', 'brings the taste');
  await wait(450);
  const big = stage.querySelector('[data-title-big]');
  big.classList.remove('empty');
  await type(big.firstElementChild, TITLE, 55);
  title(TITLE);
  stage.classList.remove('untitled');
}
async function foresee() {
  bring('foresee');
  await wait(1100);
  stage.classList.remove('unforeseen');
  stage.querySelector('[data-count]').textContent = '1 of 4';
}
async function read() {
  stage.querySelector('[data-job="read"]').classList.add('done');
  stage.querySelector('[data-count]').textContent = '2 of 4';
}

async function wide() {
  const box = stage.getBoundingClientRect();
  await wait(450); bring('ask');
  await wait(650);
  await move('ana', idea, 1000, [box.width * .2, box.height + 40]);
  bring('idea');
  await wait(1100);
  for (const name of ['doc', 'looks', 'titles', 'refs', 'place', 'next']) { bring(name); await wait(260); }
  await wait(1300);
  await move('ana', pick, 1100);
  await choose();
  await wait(300);
  await move('ivy', view, 1100, [box.width * .72, box.height + 40]);
  await foresee();
  await wait(1600);
  await read();
}
async function narrow() {
  idea.x = .36; view.x = .3;
  const first = reached(part('ask')).then(async () => { bring('ask'); await wait(900); bring('idea'); await move('ana', idea, 0); });
  for (const name of ['doc', 'looks', 'titles', 'refs', 'place', 'next']) reached(stage.querySelector(`[data-in="${name}"]`)).then(async () => { await first; bring(name); });
  reached(pick.node).then(async () => { await first; await wait(1500); await move('ana', pick, 900); await choose(); });
  reached(part('foresee')).then(async () => { await first; await wait(400); await foresee(); await move('ivy', view, 0); await wait(1200); await read(); });
}

export function together() {
  covers();
  addEventListener('resize', () => { for (const who in hands) if (hands[who].to) hands[who].node.style.transform = at(spot(hands[who].to)); });
  if (calm()) {
    title(TITLE);
    read();
    document.fonts.ready.then(() => { move('ana', pick, 0, [0, 0]); says('ana', 'brings the taste'); move('ivy', view, 0, [0, 0]); });
    return;
  }
  stage.classList.add('undecided', 'untitled', 'unforeseen');
  title('');
  (innerWidth > 1140 ? wide : narrow)();
}
