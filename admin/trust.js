// Reports and decisions as they look in a list, shared by Reports, one report and a person's page.
import { changes, mayChange } from './change.js';
import { ago, ask, badge, button, dateOf, el, facts, ic, say, span, swap, toast, when } from './ui.js';
import { linkTo } from './rows.js';

// How long is left, to the minute while it is short: "1 h 20 min", "3 hours".
const MIN = 60e3;
export function lasts(ms) {
  const n = Math.max(1, Math.round(ms / MIN));
  return n >= 180 ? span(ms) : n < 60 ? `${n} min` : `${Math.floor(n / 60)} h${n % 60 ? ` ${n % 60} min` : ''}`;
}
// Which clock runs: until it is taken, the one for looking at it.
export const clockOf = (r) => { const first = r.state === 'arrived'; const at = first ? r.look_by : r.settle_by; const left = Date.parse(at) - Date.now(); return { at, left, words: first ? 'to look at it' : 'to settle it', late: left < 0 }; };
export function due(r) {
  if (r.state === 'done') return el('span', { class: 'due done' }, ic('check'), el('small', {}, 'Settled'));
  const c = clockOf(r);
  const half = (Date.parse(c.at) - Date.parse(r.at)) / 2;
  return el('span', { class: `due ${c.late ? 'bad' : r.top || c.left < Math.min(half, 6 * 60 * MIN) ? 'warn' : ''}` }, el('b', {}, el('time', { datetime: c.at, title: new Date(c.at).toLocaleString() }, c.late ? `${lasts(-c.left)} late` : lasts(c.left))), el('small', {}, c.words));
}
export const reportLink = (r) => `#/reports/${r.id}`;
// A report's row. Of one about a child's safety the server sends nothing but what stands here.
export const reportRow = (r, { short = false } = {}) => el('li', {}, el('a', { class: `report ${short ? 'short' : ''}`, href: reportLink(r), 'data-row': '', 'data-key': `r-${r.id}` }, due(r),
  el('div', { class: 'report-words' }, el('div', { class: 'thing-name' }, el('b', {}, r.label), r.top && r.state !== 'done' && badge('Urgent', 'bad'), r.again && r.state !== 'done' && badge('Asked again', 'warn'), r.safety && badge('Only for some', '', 'lock-simple')),
    facts(!short && r.about && `${r.about.what}${r.about.name ? `: ${r.about.name}` : ''}`, r.no, ['came ', when(r.at)])),
  el('span', { class: 'report-side' }, r.state === 'arrived' ? badge('New', 'info') : r.state === 'looking' ? `${r.taken || 'Somebody'} is on it` : ''), ic('caret-right', { cls: 'go' })));

// ---------- a decision ----------

const quoted = (label, words) => words && el('div', { class: 'quoted', translate: 'no' }, el('span', { class: 'dim' }, label), el('p', {}, words));
// What somebody of ours decided, what they read, and what came of it. `of`: on the page of whom it is about.
export function decision(d, { of = false, done } = {}) {
  const li = el('li', { class: 'decision' });
  const draw = (x) => {
    const open = x.object && !x.object.answer;
    const doing = { home: x.whom.id, target: x.id, done };
    swap(li, el('div', { class: 'thing-name' }, el('b', {}, x.label), x.about.type === 'silicon' && el('span', { class: 'mono' }, x.about.id), !of && el('a', { href: linkTo(x.whom.id) }, x.whom.name),
      x.what !== 'warned' && badge(x.over ? 'Taken back' : x.on ? 'Holds' : 'Over', x.on ? 'bad' : ''), open && badge('They don’t agree', 'warn')),
    facts(x.rule?.title, [`${x.by?.name || 'Somebody'} decided it `, Date.now() - Date.parse(x.at) > 30 * 864e5 && 'on ', when(x.at)], x.until && x.on && ['until ', when(x.until, dateOf)], x.report && el('a', { href: reportLink(x.report) }, x.report.no)),
    x.hidden ? el('p', { class: 'kept-back' }, ic('lock-simple'), x.may ? 'What stands in it is about a child’s safety.' : 'Why is kept for those who need to know.',
      x.may && button('Read it', { kind: 'sm', key: `read-${x.id}`, on: { click: async () => { try { const full = await ask('decision', { id: x.id }); li.classList.add('close-held'); guard(li); draw(full); say('Opened. It is in the log.'); } catch (e) { toast(e.message, { level: 'bad' }); } } } }))
      : [quoted('They read', x.words), quoted(x.object && `${x.object.by || 'They'} wrote ${ago(x.object.at)}`, x.object?.words), quoted(x.object?.answer && `${x.object.answer.by || 'Somebody'} answered: ${x.object.answer.kept ? 'it stays' : 'we were wrong'}`, x.object?.answer?.words), !x.object?.answer && quoted(x.over && `Taken back by ${x.over.by || 'itself, as its day had come'}`, x.over?.words)],
    open && x.mine && (x.others?.length ? el('p', { class: 'dim note' }, `You decided this, so somebody else answers: ${x.others.map((o) => o.name).join(', ')}.`) : x.others && el('p', { class: 'dim note' }, 'You decided this, and somebody else should answer. There is no other admin who could right now, so you may.')),
    mayChange() && x.may && !x.hidden && el('div', { class: 'acts' }, open ? !(x.mine && x.others?.length) && changes('Answer them', { action: 'trust.answer', ...doing }, { kind: 'sm primary' }) : x.on && changes({ account_closed: 'Open it again', warned: 'Take it back', link_removed: 'Take it back' }[x.what] || 'Lift it', { action: 'trust.lift', ...doing })));
  };
  draw(d);
  return li;
}

// ---------- what may not be copied ----------

// Nothing in here gets out by accident: not marked, not copied, not dragged, not printed (admin.css), and a browser that
// translates pages is asked to leave it alone.
export function guard(node) {
  node.setAttribute('translate', 'no');
  for (const what of ['copy', 'cut', 'dragstart', 'contextmenu', 'selectstart']) node.addEventListener(what, (e) => { if (e.target.closest?.('textarea, input')) return; e.preventDefault(); if (what === 'copy') say('This can’t be copied.'); });
  return node;
}
