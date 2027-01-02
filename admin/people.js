// Everyone who has a Home in Beetle, or has signed in to it: find one, and see at a glance who has trouble.
import { ask, button, chips, el, empty, live, many, say, search, swap, walk } from './ui.js';
import { linkTo, row } from './rows.js';

const SHOW = { all: 'Everyone', need: 'Need help', here: 'Here now', paused: 'Paused', organizations: 'Organizations' };
const SORT = { last: 'Last here', need: 'Who needs help', name: 'Name' };
const STEP = 50;

export function open(root, { at }) {
  const has = (o, v, or) => (Object.hasOwn(o, v || '') ? v : or);
  const want = { q: at.query.get('q') || '', show: has(SHOW, at.query.get('show'), 'all'), sort: has(SORT, at.query.get('sort'), 'last'), limit: STEP };
  const filters = el('div', {});
  const body = el('div', {});
  let told = '';
  const field = search('Find a person', { value: want.q, placeholder: 'Name, id or uuid', onType: (q) => { if (q !== want.q) change({ q }); }, onEnter: (q) => { if (q !== want.q) change({ q }); const first = list.last?.items; if (q && first && (first.length === 1 || first[0]?.id === q)) location.hash = linkTo(first[0].id); } });
  field.input.dataset.finds = '';
  field.input.dataset.first = '';
  const sort = el('select', { class: 'select', 'aria-label': 'Sort by', on: { change: () => change({ sort: sort.value }) } }, Object.entries(SORT).map(([v, text]) => el('option', { value: v, ...(v === want.sort ? { selected: true } : {}) }, text)));
  function change(x) {
    Object.assign(want, { limit: STEP }, x);
    const q = new URLSearchParams(Object.entries({ q: want.q, show: want.show === 'all' ? '' : want.show, sort: want.sort === 'last' ? '' : want.sort }).filter(([, v]) => v));
    history.replaceState(null, '', `#/people${q.size ? `?${q}` : ''}`);
    list.again();
  }
  root.append(el('h1', {}, 'People'), el('div', { class: 'tools' }, field, sort), filters, body);
  const list = live(body, { every: 30, rows: 8, get: ({ quiet, signal }) => ask('people', { ...want, show: want.show === 'all' ? '' : want.show }, { quiet, signal }), draw: (a) => {
    swap(filters, chips('Show', Object.entries(SHOW).filter(([k]) => k !== 'organizations' || a.counts.organizations || want.show === k).map(([k, text]) => [k, text, a.counts[k]]), want.show, (show) => change({ show })));
    const words = a.total ? `${many(a.total, 'person', 'people')} found` : 'Nobody found';
    if (words !== told && (want.q || want.show !== 'all')) say(words);
    told = words;
    if (!a.items.length) {
      if (want.q) return empty('magnifying-glass', `Nobody found for “${want.q}”`, want.show === 'all' ? 'Look for a name, an id like c:ana, or a uuid. Only people who have signed in to Beetle are here.' : `Only “${SHOW[want.show]}” is searched.`, want.show !== 'all' && button('Search everyone', { kind: 'sm', on: { click: () => change({ show: 'all' }) } }));
      return { need: empty('check-circle', 'Nobody needs help right now'), here: empty('users', 'Nobody is here right now', 'People count as here while Beetle is open in front of them.'), paused: empty('pause', 'No Home is paused'), organizations: empty('buildings', 'No organization has a Home yet') }[want.show] || empty('users', 'Nobody has signed in yet', 'Everyone who signs in to Beetle shows up here.');
    }
    return [el('ul', { class: 'rows', on: { keydown: walk } }, a.items.map(row)), a.total > a.items.length && button(`Show more (${a.total - a.items.length} left)`, { kind: 'sm wide', key: 'more', on: { click: () => { want.limit = Math.min(200, want.limit + STEP); list.again(); } } })];
  } });
  return list;
}
