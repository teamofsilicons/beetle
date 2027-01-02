// One report: what to do with it, in order; what its reporter sent; whom it is about; and what was done so far. Opening it is
// written down. One about a child's safety is opened with a press of its own, closes itself again, and can't be copied.
import { changes, mayChange } from './change.js';
import { ask, badge, button, card, dateOf, el, empty, face, facts, ic, live, many, moment, say, swap, when } from './ui.js';
import { linkTo } from './rows.js';
import { clockOf, decision, due, guard, reportRow } from './trust.js';

const OPEN = 10 * 60e3;                    // how long one about a child's safety stays open when nothing is done with it

export function open(root, { at, called }) {
  const id = at.rest;
  const body = el('div', {});
  let yes = false;                         // opened on purpose
  let timer = 0;
  root.append(el('a', { class: 'back', href: '#/reports' }, ic('caret-left'), 'Reports'), body);
  const still = () => { clearTimeout(timer); if (yes) timer = setTimeout(() => { if (document.querySelector('dialog[open]')) { still(); return; } yes = false; page.again(); say('The report is closed again.'); }, OPEN); };
  for (const what of ['pointerdown', 'keydown', 'wheel']) root.addEventListener(what, still, { passive: true });
  // Not asked for again by itself: each time is an opening.
  const page = live(body, { every: 0, rows: 6, get: ({ quiet, signal }) => ask('report', { id, ...(yes ? { open: 1 } : {}) }, { quiet, signal }), stale: () => called('Report'), draw: (a) => {
    called(a.closed ? 'Report' : a.report.no);
    if (a.closed) return door(a.report, () => { yes = true; page.again(); still(); });
    return draw(a, page.again);
  } });
  return { stop() { clearTimeout(timer); page.stop(); } };
}

function door(r, go) {
  return el('div', { class: 'nothing closed' }, ic('lock-simple'), el('b', {}, `${r.no} is about a child’s safety`), el('div', { class: 'due-line' }, due(r)),
    el('p', {}, 'Open it at once, and alone: nobody else should see your screen. That you opened it is written in the log first. Don’t send what is in it to anybody, don’t download it, and don’t take a picture of it.'),
    button('Open it', { kind: 'primary', icon: 'eye', key: 'open', on: { click: go } }));
}

function draw(a, again) {
  const { report: r } = a;
  const on = (action, label, more = {}) => changes(label, { action, report: r.id, done: again }, { kind: 'sm', ...more });
  const c = clockOf(r);
  const main = el('div', { class: 'two' },
    el('div', { class: 'col' }, todo(a, on, again), sent(a), steps(a, on)),
    el('div', { class: 'col narrow-col' }, whom(a, again), before(a, again)));
  return [
    el('header', { class: 'report-head' }, el('h1', {}, r.label), el('div', { class: 'thing-name' }, r.top && badge('Urgent', 'bad'), r.again && r.state !== 'done' && badge('Asked us to look again', 'warn'), r.sentAs && badge(`Came as “${r.sentAs}”`)),
      facts(el('span', { class: 'mono' }, r.no), ['Came ', when(r.at), ` (${moment(r.at)})`], r.state === 'done' ? `Settled: ${r.result}` : r.taken && `${r.taken} is on it`)),
    r.state !== 'done' && el('div', { class: `clocks ${c.late ? 'bad' : ''}` }, r.state === 'arrived' && clock('Look at it by', r.look_by), clock('Settle it by', r.settle_by)),
    r.again && r.state !== 'done' && a.same && el('p', { class: 'look-only' }, ic('user-switch'), 'You settled it the first time. Better somebody else looks now, if there is anybody.'),
    !mayChange() && el('p', { class: 'look-only' }, ic('eye'), 'You can look. An owner or admin of the team can do something.'),
    r.safety ? guard(main) : main,
  ];
}
function clock(label, at) {
  const left = Date.parse(at) - Date.now();
  return el('div', { class: left < 0 ? 'bad' : '' }, el('span', { class: 'dim' }, label), el('b', {}, moment(at)), due({ state: 'arrived', look_by: at, settle_by: at, at: new Date().toISOString(), top: false }).firstChild);
}

// ---------- what to do ----------

const WORDS = { 'report.take': ['Take it', 'hand'], 'report.settle': ['Settle it', 'check'], 'report.passed': ['Passed on', 'paper-plane-tilt'], 'report.hold': ['Keep it longer', 'archive'], 'trust.pause': ['Pause the account', 'pause'], 'trust.close': ['Close the account', 'prohibit'], 'trust.hold': ['Keep everything of theirs', 'archive'] };
function todo(a, on, again) {
  const { report: r, whom: w } = a;
  const about = (x) => changes(x.label, { action: x.action, home: x.home, target: x.target, report: r.id, done: again }, { kind: `sm ${x.action === 'trust.close' ? 'danger' : ''}`, key: `can-${x.action}-${x.target || ''}` });
  const first = a.todo.find((t) => t.act && !t.done);
  const does = (t) => {
    if (t.key === 'do') return a.can.length > 0 && el('div', { class: 'acts' }, a.can.map(about));
    if (!t.act || (t.done && t.act !== 'report.passed') || (r.state === 'done' && t.act !== 'report.hold')) return '';
    const [label, icon] = WORDS[t.act];
    const kind = `sm ${t === first ? 'primary' : ''}`;
    return el('div', { class: 'acts' }, t.act.startsWith('report.') ? on(t.act, label, { icon, kind }) : w && changes(label, { action: t.act, home: w.id, report: r.id, done: again }, { icon, kind }));
  };
  const has = (act) => a.todo.some((t) => t.act === act);
  return card(r.state === 'done' ? 'The steps' : 'What to do, in this order', { key: 'todo' }, el('ol', { class: 'todo' }, a.todo.map((t, i) => el('li', { class: t.done ? 'done' : '' },
    el('span', { class: 'todo-n' }, t.done ? ic('check') : String(i + 1), t.done && el('span', { class: 'unseen' }, 'Done: ')),
    el('div', { class: 'todo-words' }, el('p', {}, t.text), t.list && el('ul', {}, t.list.map((x) => el('li', {}, x))), does(t))))),
  mayChange() && el('div', { class: 'acts pad more-acts' }, !r.safety && on('report.kind', 'It is something else'), !has('report.passed') && on('report.passed', 'We told somebody outside'), !has('report.hold') && on('report.hold', 'Keep it longer')));
}

// ---------- what was sent ----------

// A link is shown as words and can't be pressed: it may be the very trick that was reported.
function sent(a) {
  const { report: r } = a;
  const line = (l) => el('div', { class: `sent-line ${l.kind}` }, el('dt', {}, l.label), el('dd', {}, l.kind === 'time' && Number.isFinite(Date.parse(l.value)) ? moment(l.value) : l.value));
  return card('What was sent', { key: 'sent', side: el('span', { class: 'dim' }, 'Nothing else of their chats') },
    el('dl', { class: 'sent', translate: 'no' }, r.sends.map(line), r.words && line({ label: 'In their own words', value: r.words, kind: 'words' }), r.asks.map(line),
      line({ label: 'Reported by', value: r.by ? `${r.by.name} (${r.by.id})` : `Somebody who wasn’t signed in${r.reach ? `, reached at ${r.reach}` : ''}`, kind: 'person' })),
    el('p', { class: 'dim pad' }, 'Whoever it is about isn’t told who reported it.'));
}

// ---------- whom it is about ----------

const STATE = { paused: ['Account paused', 'bad'], closed: ['Account closed', 'bad'], leaving: ['Leaving', 'warn'] };
function whom(a) {
  const { whom: w, silicon: s } = a;
  if (!w) return card('Whom it is about', { key: 'whom' }, el('p', { class: 'dim pad' }, 'Nobody with an account Beetle knows.'));
  return card('Whom it is about', { key: 'whom' }, el('ul', { class: 'things first' },
    s && el('li', { class: 'thing' }, el('span', { class: 'thing-icon' }, ic('robot')), el('div', { class: 'thing-words' }, el('div', { class: 'thing-name' }, el('b', {}, s.name), el('span', { class: 'mono' }, s.id), s.stopped && badge(s.stopped === 'silicon_closed' ? 'Closed' : 'Stopped', 'bad')), facts('A silicon here, and this is whose it is:'))),
    el('li', { class: 'thing' }, face(w), el('div', { class: 'thing-words' }, el('div', { class: 'thing-name' }, el('a', { href: linkTo(w.id) }, w.name), el('span', { class: 'mono' }, w.id), w.state && badge(...STATE[w.state])),
      facts(w.here ? many(w.silicons, 'silicon') : 'Has nothing in Beetle', w.until && w.state === 'paused' && ['until ', when(w.until, dateOf)])))));
}
function before(a, again) {
  const safety = a.safety > 0;
  return [
    card('Other reports about them', { key: 'others' }, a.others.length ? el('ul', { class: 'rows small' }, a.others.map((r) => reportRow(r, { short: true }))) : !safety && el('p', { class: 'dim pad' }, 'None.'), safety && el('p', { class: 'dim pad' }, `${many(a.safety, 'more is', 'more are')} about a child’s safety.`)),
    card('What was decided before', { key: 'decisions' }, a.decisions.length ? el('ul', { class: 'decisions in' }, a.decisions.map((d) => decision(d, { of: true, done: again }))) : el('p', { class: 'dim pad' }, 'Nothing.')),
  ];
}

// ---------- what was done ----------

function steps(a, on) {
  const list = [];
  // Who opened it, one after the other, is one line.
  for (const s of a.steps) { const l = list.at(-1); if (s.what === 'opened' && l?.what === 'opened') { if (!l.who.includes(s.by)) l.who.push(s.by); l.at = s.at; l.n += 1; } else list.push({ ...s, who: [s.by].filter(Boolean), n: 1 }); }
  const words = (m) => (typeof m === 'string' ? el('p', {}, m) : el('p', { class: 'dim' }, moment(m.at)));
  return card('What was done', { key: 'steps', side: on('report.note', 'Write a note', { icon: 'pencil-simple' }) }, el('ol', { class: 'log small' }, list.map((s) => el('li', { class: `entry ${s.more.length ? '' : 'quiet'}` },
    el('div', { class: 'entry-words', translate: 'no' }, el('p', {}, s.who.length ? [el('b', {}, s.who.join(', ')), ` ${s.text.charAt(0).toLowerCase()}${s.text.slice(1)}${s.n > 1 ? `, ${s.n} times` : ''}`] : s.text), s.more.map(words)), el('span', { class: 'entry-time dim' }, when(s.at))))));
}
