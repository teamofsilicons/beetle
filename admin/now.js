// The first page: who needs somebody right now, and a field to find whoever just wrote to us.
import { ask, count, el, empty, face, levelIcon, live, many, search, swap, walk, say } from './ui.js';
import { finding, lastHere, linkTo, names, row } from './rows.js';

// Reports have a clock, so they stand before everything else.
function reports(r) {
  const open_ = r.open + (r.safety.open || 0);
  const late = r.late + (r.safety.late || 0);
  const says = [open_ > 0 && `${many(open_, 'report waits', 'reports wait')}${late ? `, ${late} late` : ''}`, r.objections > 0 && many(r.objections, 'person doesn’t agree with a decision', 'people don’t agree with a decision'), r.stuck > 0 && many(r.stuck, 'account could not be deleted', 'accounts could not be deleted')].filter(Boolean);
  return says.length > 0 && el('ul', { class: 'host', 'aria-label': 'Reports' }, says.map((text, i) => el('li', { class: late && !i ? 'bad' : 'warn' }, levelIcon(late && !i ? 'bad' : 'warn'), el('span', {}, text))), el('li', { class: 'host-go' }, el('a', { href: '#/reports', 'data-key': 'reports' }, 'Open Reports')));
}

export function open(root) {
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
  root.append(el('h1', {}, 'Who needs help'), field, found, rest);

  const list = live(rest, { every: 20, get: ({ quiet, signal }) => ask('now', {}, { quiet, signal }), draw: (a) => {
    const c = a.counts;
    return [
      el('p', { class: 'sum' }, [[count(c.all), c.all === 1 ? 'person' : 'people', '#/people'], [count(c.here), 'here now', '#/people?show=here'], [`${count(c.running)} of ${count(c.silicons)}`, 'silicons running', '#/machine'], [count(c.busy), 'at work', '#/machine']].map(([n, words, to]) => el('a', { href: to }, el('b', {}, n), ` ${words}`))),
      a.host.length > 0 && el('ul', { class: 'host', 'aria-label': 'The machine' }, a.host.map((h) => el('li', { class: h.level }, levelIcon(h.level), el('span', {}, h.text))), el('li', { class: 'host-go' }, el('a', { href: '#/machine', 'data-key': 'machine' }, 'Look at the machine'))),
      reports(a.reports),
      a.needs.length ? el('ul', { class: 'needs' }, a.needs.map((n) => el('li', { class: `need ${n.health}` },
        el('div', { class: 'need-top' }, el('a', { href: linkTo(n.person.id), 'data-key': `need-${n.person.id}` }, face(n.person), names(n.person)), el('span', { class: 'dim' }, lastHere(n))),
        el('ul', { class: 'findings' }, n.findings.map((f) => finding(f, { home: n.person.id, done: () => list.again() }))),
        n.more > 0 && el('a', { class: 'more', href: linkTo(n.person.id) }, `${n.more} more`))))
        : empty('check-circle', 'Nobody needs help right now', 'Every silicon that should run does, and every Home has an AI account that works.'),
      a.more > 0 && el('a', { class: 'more', href: '#/people?show=need' }, `${a.more} more who need help`),
    ];
  } });
  return { stop() { finding_?.abort(); list.stop(); } };
}
