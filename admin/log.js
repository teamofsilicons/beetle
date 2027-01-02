// What was done in the panel, for whom, by whom and why, and who signed in to it. It can be read and searched, and
// nothing in it can be changed, here or through any address of the panel.
import { ask, badge, button, chips, clock, el, empty, face, facts, ic, live, search, swap, when } from './ui.js';
import { linkTo } from './rows.js';

const STATE = { done: ['Done', 'good'], failed: ['Failed', 'bad'], going: ['Going on', 'info'], cut_off: ['Cut off', 'warn'] };
const TYPE = { '': 'Everything', changes: 'Changes', opened: 'Opened', 'sign-ins': 'Sign-ins' };
const KEPT = { decision: 'Why is kept with the decision', report: 'What was written, if anything, is kept with the report', hold: 'Who asked for it is kept with it' };
const SIGN = { in: ['sign-in', 'signed in'], out: ['sign-out', 'signed out'], refused: ['prohibit', 'was turned away: not a work account of the team'] };
const STEP = 50;

// One line of it. `short`: on a person's own page, where whom it is about is clear.
export function item(e, { short = false } = {}) {
  const time = when(e.at, short ? undefined : clock);
  if (e.type === 'opened') {
    return el('li', { class: 'entry quiet' }, el('span', { class: 'entry-icon' }, ic('eye')), el('div', { class: 'entry-words' }, el('p', {}, el('b', {}, e.by.name || e.by.id), ` opened ${e.title}`, !short && e.home && [', about ', el('a', { href: linkTo(e.home.id) }, e.home.name || e.home.id)]), el('span', { class: 'mono dim' }, e.by.id)), el('span', { class: 'entry-time dim' }, time));
  }
  if (e.type !== 'change') {
    const [icon, words] = SIGN[e.type] || ['circle', e.type];
    return el('li', { class: 'entry quiet' }, el('span', { class: 'entry-icon' }, ic(icon)), el('div', { class: 'entry-words' }, el('p', {}, el('b', {}, e.by.name || e.by.id), ` ${words}`), el('span', { class: 'mono dim' }, e.by.id)), el('span', { class: 'entry-time dim' }, time));
  }
  return el('li', { class: 'entry' }, !short && face(e.by, 'sm'), el('div', { class: 'entry-words' },
    el('p', {}, el('b', {}, e.title), !short && e.home && [' for ', el('a', { href: linkTo(e.home.id) }, e.home.name || e.home.id)], ' ', badge(...(STATE[e.state] || [e.state]))),
    el('p', { class: 'why' }, e.kept ? el('span', { class: 'dim' }, KEPT[e.kept] || 'Why is kept elsewhere') : `“${e.reason}”`),
    facts(['By ', e.by.name || e.by.id], e.how, e.state === 'cut_off' && 'Beetle stopped before it was finished', e.despite && 'They were in the middle of something')),
  el('span', { class: 'entry-time dim' }, time));
}

const dayName = (at) => { const d = new Date(at); const back = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(at).setHours(0, 0, 0, 0)) / 86400e3); return back === 0 ? 'Today' : back === 1 ? 'Yesterday' : d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', ...(d.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }) }); };

export function open(root, { at, me }) {
  const want = { q: at.query.get('q') || '', type: Object.hasOwn(TYPE, at.query.get('type') || '') ? at.query.get('type') || '' : '', home: at.query.get('home') || '', limit: STEP };
  const filters = el('div', {});
  const body = el('div', {});
  const field = search('Search the log', { value: want.q, placeholder: 'Who, for whom, what or why', onType: (q) => { if (q !== want.q) change({ q }); } });
  field.input.dataset.first = '';
  function change(x) {
    Object.assign(want, { limit: STEP }, x);
    const q = new URLSearchParams(Object.entries({ home: want.home, type: want.type, q: want.q }).filter(([, v]) => v));
    history.replaceState(null, '', `#/log${q.size ? `?${q}` : ''}`);
    list.again();
  }
  root.append(el('h1', {}, 'Log'), el('p', { class: 'about' }, me.reads ? 'Everything that was changed here, who opened which report, and who signed in. Nothing in it can be changed.' : 'What was changed here, and who signed in. Nothing in it can be changed. What was done about reports and accounts is shown to owners and admins.'), el('div', { class: 'tools' }, field), filters, body);
  const list = live(body, { every: 30, rows: 6, get: ({ quiet, signal }) => ask('log', want, { quiet, signal }), draw: (a) => {
    swap(filters, el('div', { class: 'tools' }, chips('Show', Object.entries(TYPE).filter(([k]) => me.reads || k !== 'opened'), want.type, (type) => change({ type })), want.home && button(`Only ${want.home}`, { kind: 'sm', icon: 'x', key: 'home', 'aria-label': `Only about ${want.home}. Show everybody’s`, on: { click: () => change({ home: '' }) } })));
    if (!a.items.length) return empty('notebook', want.q || want.type || want.home ? 'Nothing found' : 'Nothing yet', want.q ? 'Look for a name, an id, or a word of the reason.' : 'The first change or sign-in shows up here.');
    const days = [];
    for (const e of a.items) { const d = dayName(e.at); if (days.at(-1)?.d !== d) days.push({ d, list: [] }); days.at(-1).list.push(e); }
    return [days.map(({ d, list: some }) => el('section', { class: 'day' }, el('h2', {}, d), el('ul', { class: 'log' }, some.map((e) => item(e))))),
      a.more && (want.limit < 200 ? button('Show more', { kind: 'sm wide', key: 'more', on: { click: () => { want.limit = Math.min(200, want.limit + STEP); list.again(); } } }) : el('p', { class: 'dim pad' }, 'These are the newest 200. Search for what is older.'))];
  } });
  return list;
}
