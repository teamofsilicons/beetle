// The first page: what matters now, and nothing of that while all is well; then how many there are, and who needs help.
// The field to find whoever just wrote to us stays where it is above all that.
import { changes } from './change.js';
import { ask, count, el, empty, face, ic, levelIcon, live, many, search, swap, walk, say } from './ui.js';
import { finding, lastHere, linkTo, names, row } from './rows.js';

const ICON = { safety: 'shield-warning', reports: 'flag', late: 'clock-countdown', again: 'arrow-counter-clockwise', failing: 'plugs', limit: 'gauge', objections: 'chat-circle-text', stuck: 'trash', notice: 'bell-slash', celebration: 'confetti' };
// One thing that matters (server/admin-news.js). The whole of it leads to where it is dealt with; what can be done right
// here is a button of its own.
const piece = (n, isNew, done) => el('li', { class: `piece ${n.level} ${isNew ? 'came' : ''}`.trim() }, levelIcon(n.level, ICON[n.kind]), el('div', { class: 'piece-words' }, el('b', {}, n.title), n.text && el('p', {}, n.text)),
  n.act && changes(n.act.label, { ...n.act, done }, { 'aria-label': `${n.act.label}: ${n.title}` }),
  n.to && el('a', { class: 'btn sm piece-go', href: n.to, 'data-key': `piece-${n.key}`, 'aria-label': `${n.go}: ${n.title}` }, el('span', {}, n.go), ic('caret-right')));

export function open(root, { called }) {
  let finding_ = null;                     // a search on its way
  const found = el('div', { class: 'found', hidden: true });
  const rest = el('div', {});
  const field = search('Find a person', { placeholder: 'Find a person by name, id or uuid', onType: look, onEnter: async (q) => { const a = q && await get(q).catch(() => null); if (a?.items.length === 1 || (a?.items[0] && a.items[0].id === q)) location.hash = linkTo(a.items[0].id); else look(q); } });
  field.input.dataset.finds = '';
  field.input.dataset.first = '';
  const get = (q) => { finding_?.abort(); finding_ = new AbortController(); return ask('people', { q, limit: 8 }, { signal: finding_.signal }); };
  async function look(q) {
    found.hidden = !q;
    rest.hidden = !!q;
    if (!q) { finding_?.abort(); swap(found); return; }
    try {
      const a = await get(q);
      swap(found, a.items.length ? [el('ul', { class: 'rows', on: { keydown: walk } }, a.items.map(row)), a.total > a.items.length && el('a', { class: 'more', href: `#/people?q=${encodeURIComponent(q)}` }, `All ${a.total} found`)]
        : empty('magnifying-glass', `Nobody found for “${q}”`, 'Look for a name, an id like c:ana, or a uuid. Only people who have signed in to Beetle are here.'));
      say(a.total ? `${many(a.total, 'person', 'people')} found` : 'Nobody found');
    } catch (e) { if (e.name !== 'AbortError') swap(found, empty('plugs', e.message, e.hint)); }
  }

  // What came while somebody was about to press something, or further down the page, is not pushed in front of them: this
  // button says so, in a place that is kept for it, and leads there.
  const main = root.closest('main');
  const fresh = el('button', { type: 'button', class: 'btn sm fresh', hidden: true, on: { click: () => { list.draw(); tell([]); main.scrollTop = 0; rest.querySelector('.came a, .came button, .piece a')?.focus({ preventScroll: true }); } } });
  const tell = (list_) => { fresh.hidden = !list_.length; swap(fresh, ic('arrow-up'), `${list_.length} new`); called(list_.length ? `(${list_.length}) Now` : 'Now'); };
  const onTop = () => { if (main.scrollTop < 40 && !held) tell([]); };
  main.addEventListener('scroll', onTop, { passive: true });
  root.append(el('div', { class: 'title-row' }, el('h1', {}, 'Now'), fresh), field, found, rest);

  let had = null;                          // what was last on the page, by its key
  let held = false;                        // whether something newer waits to be drawn
  const newer = (news) => (had ? news.filter((n) => { const h = had.get(n.key); return !h || (n.n || 1) > (h.n || 1) || (n.level === 'bad' && h.level !== 'bad'); }) : []);
  const heard = (list_) => { if (list_.length) say(`New: ${list_.map((n) => n.title).join('. ')}`); };
  const waits = (a) => { const was = held; const list_ = newer(a.news); held = list_.length > 0; if (held) { if (!was) heard(list_); tell(list_); } else if (was) tell([]); };
  const draw = (a) => {
    const c = a.counts;
    const list_ = newer(a.news);
    const waits_ = a.news.some((n) => n.kind !== 'celebration');      // a celebration is nothing that anybody has to do
    if (list_.length) { if (!held) heard(list_); if (main.scrollTop >= 40) tell(list_); else tell([]); } else if (held) tell([]);
    held = false;
    had = new Map(a.news.map((n) => [n.key, n]));
    return [
      !waits_ && el('p', { class: 'all-well' }, ic('check-circle', { solid: true }), a.needs.length ? 'Nothing waits, and everything of Beetle’s works.' : 'Nothing waits, everything works, and nobody needs help.'),
      a.news.length > 0 && el('ul', { class: 'news', 'aria-label': 'What matters now' }, a.news.map((n) => piece(n, list_.includes(n), () => list.again()))),
      el('p', { class: 'sum' }, [[count(c.all), c.all === 1 ? 'person' : 'people', '#/people'], [count(c.here), 'here now', '#/people?show=here'], [`${count(c.running)} of ${count(c.silicons)}`, 'silicons running', '#/machine'], [count(c.busy), 'at work', '#/machine']].map(([n, words, to]) => el('a', { href: to }, el('b', {}, n), ` ${words}`))),
      (a.needs.length > 0 || waits_) && el('h2', { class: 'part-title' }, a.needs.length ? 'Who needs help' : 'Nobody needs help'),
      a.needs.length > 0 && el('ul', { class: 'needs' }, a.needs.map((n) => el('li', { class: `need ${n.health}` },
        el('div', { class: 'need-top' }, el('a', { href: linkTo(n.person.id), 'data-key': `need-${n.person.id}` }, face(n.person), names(n.person)), el('span', { class: 'dim' }, lastHere(n))),
        el('ul', { class: 'findings' }, n.findings.map((f) => finding(f, { home: n.person.id, done: () => list.again() }))),
        n.more > 0 && el('a', { class: 'more', href: linkTo(n.person.id) }, `${n.more} more`)))),
      a.needs.length === 0 && waits_ && el('p', { class: 'dim' }, 'Every silicon that should run does, and every Home has an AI account that works.'),
      a.more > 0 && el('a', { class: 'more', href: '#/people?show=need' }, `${a.more} more who need help`),
    ];
  };
  const list = live(rest, { every: 20, get: ({ quiet, signal }) => ask('now', {}, { quiet, signal }), draw, waits });
  return { stop() { finding_?.abort(); main.removeEventListener('scroll', onTop); list.stop(); } };
}
