// What people reported, the most urgent first; what was decided, and who doesn't agree; and who leaves Beetle. What each
// report says is on a page of its own (report.js). Who may not read them (docs/admin.md) finds how many wait, and since when.
import { ask as decide, changes, mayChange } from './change.js';
import { ask, badge, button, chips, dateOf, el, empty, face, facts, ic, live, many, swap, until, walk, when } from './ui.js';
import { linkTo } from './rows.js';
import { decision, reportRow } from './trust.js';

const TABS = { '': 'Waiting', done: 'Settled', decisions: 'Decisions', leaving: 'Leaving' };
const STEP = 50;

export function open(root, { at, me }) {
  if (!me.reads) return numbers(root);
  const tab = Object.hasOwn(TABS, at.rest) ? at.rest : '';
  const want = { limit: STEP };
  const filters = el('div', {});
  const body = el('div', {});
  root.append(el('h1', {}, 'Reports'), filters, body);
  const tabs = (c) => swap(filters, chips('Show', Object.entries(TABS).map(([k, text]) => [k, text, { '': c && c.open + (c.safety.late === undefined ? 0 : c.safety.open), decisions: c?.objections || null, leaving: c?.stuck || null }[k]]), tab, (k) => { location.hash = `#/reports${k ? `/${k}` : ''}`; }));
  tabs(null);
  const draw = { '': waiting, done: waiting, decisions, leaving }[tab];
  const [name, query] = { '': ['reports', {}], done: ['reports', { state: 'done' }], decisions: ['decisions', {}], leaving: ['leaving', {}] }[tab];
  const list = live(body, { every: 30, rows: 5, get: ({ quiet, signal }) => ask(name, { ...query, limit: want.limit }, { quiet, signal }), draw: (a) => { tabs(a.counts); return [draw(a, () => list.again(), tab), a.more && want.limit < 200 && button('Show more', { kind: 'sm wide', key: 'more', on: { click: () => { want.limit = 200; list.again(); } } })]; } });
  return list;
}

// For who may not read them. The server sends this page nothing else either.
function numbers(root) {
  const body = el('div', {});
  root.append(el('h1', {}, 'Reports'), body);
  const line = (n, icon, text, more) => n > 0 && el('li', { class: 'thing' }, el('span', { class: 'thing-icon' }, ic(icon)), el('div', { class: 'thing-words' }, el('b', {}, text), facts(...more)));
  return live(body, { every: 30, rows: 3, get: ({ quiet, signal }) => ask('reports', {}, { quiet, signal }), draw: ({ counts: c, told: list }) => {
    const lines = [
      line(c.safety.open, 'shield-warning', `${many(c.safety.open, 'report')} about a child’s safety`, ['For those with the right for it']),
      line(c.open, 'flag', `${many(c.open, 'report waits', 'reports wait')}`, [c.oldest && ['The oldest came ', when(c.oldest)], c.late > 0 && el('strong', {}, `${c.late} late`)]),
      line(c.objections, 'chat-circle-text', many(c.objections, 'person doesn’t agree with a decision', 'people don’t agree with a decision'), [c.objected && ['The first wrote ', when(c.objected)]]),
      line(c.stuck, 'trash', many(c.stuck, 'account could not be deleted', 'accounts could not be deleted'), ['Beetle tries again each hour']),
    ].filter(Boolean);
    return [lines.length ? el('section', { class: 'panel' }, el('ul', { class: 'things first' }, lines)) : empty('check-circle', 'Nothing waits'),
      el('p', { class: 'kept-back wide' }, ic('lock-simple'), 'Owners and admins read what is in them, and decide.'), told(list)];
  } });
}

// Who hears of a new one, at any time of day.
function told(list) {
  const names = list.filter((t) => t.devices).map((t) => t.name);
  const not = list.filter((t) => !t.devices).map((t) => `${t.name || 'Somebody who is named for it'} has to sign in to Beetle on a phone first.`);
  return el('p', { class: `told ${names.length ? '' : 'warn'}` }, ic(names.length ? 'bell-ringing' : 'bell-slash'), el('span', {}, [
    names.length ? `${names.join(', ')} ${names.length === 1 ? 'gets' : 'get'} a notice when a report comes in, at any time of day.` : 'Nobody gets a notice when a report comes in.',
    !list.length && 'Who should is set on the server: BEETLE_ADMIN_NOTICES.', ...new Set(not)].filter(Boolean).join(' ')));
}

function waiting(a, again, tab) {
  const hidden = a.counts.safety.late === undefined ? a.counts.safety.open : 0;
  return [
    a.items.length ? el('ul', { class: 'rows reports', on: { keydown: walk } }, a.items.map((r) => reportRow(r)))
      : tab === 'done' ? empty('flag', 'Nothing was settled yet') : empty('check-circle', hidden ? 'Nothing else waits' : 'Nothing waits', 'A new report shows up here, the most urgent first.'),
    tab !== 'done' && hidden > 0 && el('p', { class: 'kept-back wide' }, ic('lock-simple'), `${many(hidden, 'report')} about a child’s safety ${hidden === 1 ? 'waits' : 'wait'}, for those with the right for it.`),
    tab !== 'done' && told(a.told),
  ];
}

function decisions(a, again) {
  const rest = a.items.filter((d) => !a.objections.some((o) => o.id === d.id));
  return [
    a.objections.length > 0 && el('section', {}, el('h2', { class: 'part-title' }, 'Who doesn’t agree, and waits for an answer'), el('ul', { class: 'decisions' }, a.objections.map((d) => decision(d, { done: again })))),
    a.closely.all > 0 && el('p', { class: 'kept-back wide' }, ic('lock-simple'), `${many(a.closely.all, 'decision is', 'decisions are')} about a child’s safety, for those with the right for it.${a.closely.waiting ? ` ${many(a.closely.waiting, 'person waits', 'people wait')} for an answer.` : ''}`),
    !a.objections.length && !a.closely.waiting && el('p', { class: 'dim pad-y' }, 'Nobody waits for an answer.'),
    rest.length ? el('section', {}, el('h2', { class: 'part-title' }, a.objections.length ? 'What else was decided' : 'What was decided'), el('ul', { class: 'decisions' }, rest.map((d) => decision(d, { done: again })))) : !a.objections.length && empty('scales', 'Nothing was decided yet', 'Pausing or closing an account, and a word about the rules, show up here.'),
  ];
}

function leaving(a, again) {
  const slip = el('input', { class: 'input mono', id: 'slip', placeholder: 'c:ana', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', 'data-key': 'slip' });
  const one = (l) => el('li', { class: 'thing' }, face({ id: l.id || l.uuid, name: l.name, kind: 'person' }), el('div', { class: 'thing-words' },
    el('div', { class: 'thing-name' }, l.id ? el('a', { href: linkTo(l.id) }, l.name) : el('b', {}, l.name), l.id && el('span', { class: 'mono' }, l.id), l.stuck && badge('Stuck', 'bad'), l.held && badge('Kept for an authority', 'warn')),
    facts(l.words, l.held ? 'Nothing is deleted for now' : !l.on ? 'Nothing is deleted before we have answered them' : Date.parse(l.on) > Date.now() ? ['Goes ', when(l.on, until), ', on ', dateOf(l.on)] : ['Was to go on ', when(l.on, dateOf)]),
    l.stuck && el('p', { class: 'note' }, `Beetle could not delete ${l.stuck}, and tried ${many(l.tries, 'time')}. It tries again each hour; the server’s log says what is in the way.`), hold(l.hold)),
  el('div', { class: 'acts' }, l.held ? changes('End it', { action: 'trust.release', home: l.uuid, done: again }, { 'aria-label': `No longer keep what is ${l.name}’s` }) : changes('Keep it', { action: 'trust.hold', home: l.id, done: again }, { 'aria-label': `Keep everything of ${l.name}’s` })));
  const rest = a.holds.filter((h) => !h.leaves);
  return [
    a.items.length ? el('section', { class: 'panel leaving' }, el('ul', { class: 'things first' }, a.items.map(one))) : empty('door-open', 'Nobody is leaving', 'Whoever deletes their account shows up here until it is gone.'),
    rest.length > 0 && el('section', {}, el('h2', { class: 'part-title' }, 'Kept for an authority'), el('div', { class: 'panel' }, el('ul', { class: 'things first' }, rest.map((h) => el('li', { class: 'thing' }, el('span', { class: 'thing-icon' }, ic('archive')), el('div', { class: 'thing-words' },
      el('div', { class: 'thing-name' }, h.id ? el('a', { href: linkTo(h.id) }, h.name) : el('b', { class: 'mono' }, h.uuid), h.over && badge('Its time is up', 'warn')), hold(h)), el('div', { class: 'acts' }, changes('End it', { action: 'trust.release', home: h.uuid, done: again }, { 'aria-label': `No longer keep what is ${h.name}’s` }))))))),
    mayChange() && el('section', {}, el('h2', { class: 'part-title' }, 'A birth date that was a slip'), el('p', { class: 'dim' }, 'Somebody wrote that they typed the wrong date and were turned away. Their id is in their letter.'),
      el('div', { class: 'tools slip' }, el('label', { class: 'unseen', for: 'slip' }, 'Their id, or the uuid of their account'), slip, button('Ask them again', { key: 'slip-go', on: { click: () => { if (slip.value.trim()) decide({ action: 'trust.believe', home: slip.value.trim(), done: again }); else slip.focus(); } } }))),
  ];
}
// An authority asked us to keep what is somebody's.
export const hold = (h) => h && el('p', { class: 'note' }, `${h.by || 'Somebody'} noted it ${dateOf(h.at)}${h.until ? `, until ${dateOf(h.until)}` : ''}. `, h.words ? el('span', { translate: 'no' }, h.words) : 'Who asked for it is kept for those who need to know.');
