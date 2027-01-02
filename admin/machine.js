// The machine Beetle runs on, on one page: who and what is on it, how full it is, what failed, and whether what Beetle
// leans on answers.
import { ask, badge, card, count, el, empty, facts, levelIcon, live, many, meter, pairs, size, span, when } from './ui.js';
import { linkTo } from './rows.js';

const tile = (n, label, more, to) => el(to ? 'a' : 'div', { class: 'tile', href: to }, el('span', { class: 'tile-label' }, label), el('b', {}, n), el('span', { class: 'dim' }, more || ''));

export function open(root) {
  root.append(el('h1', {}, 'Machine'));
  const body = el('div', {});
  root.append(body);
  return live(body, { every: 20, rows: 8, get: ({ quiet, signal }) => ask('machine', {}, { quiet, signal }), draw });
}

function draw(a) {
  const c = a.counts;
  const load = a.load.five / a.load.cores;
  const up = a.services.filter((s) => s.ok).length;
  return [
    el('div', { class: 'tiles' },
      tile(count(c.people), 'People', c.organizations ? `and ${many(c.organizations, 'organization')}` : `${many(c.signIns, 'sign-in')}`, '#/people'),
      tile(count(c.here), 'Here now', 'with Beetle open', '#/people?show=here'),
      tile(`${count(c.homesRunning)} of ${count(c.homes)}`, 'Homes running', c.homesPaused ? `${c.homesPaused} paused by us` : 'none paused', c.homesPaused ? '#/people?show=paused' : null),
      tile(`${count(c.running)} of ${count(c.silicons)}`, 'Silicons running', c.crashed ? `${c.crashed} crashed` : 'none crashed', c.crashed ? '#/people?show=need' : null),
      tile(count(c.busy), 'At work now', c.busy === 1 ? 'silicon' : 'silicons')),
    el('div', { class: 'two even' },
      el('div', { class: 'col' },
        card('How full it is', { key: 'full', side: el('span', { class: 'dim' }, 'Up for ', span(a.up.machine * 1000)) }, el('div', { class: 'pad meters' },
          meter('Memory', a.memory.used / a.memory.total, `${size(a.memory.used)} of ${size(a.memory.total)}`, { warn: 0.85 }),
          a.homes && a.homes.max && meter('Homes, together', a.homes.used / a.homes.max, `${size(a.homes.used)} of ${size(a.homes.max)}`, { foot: a.homes.kills > 0 && `A Home ran out ${many(a.homes.kills, 'time')}` }),
          a.disk && meter('Disk', a.disk.used / a.disk.total, `${size(a.disk.used)} of ${size(a.disk.total)}`, { warn: 0.85, foot: `${size(a.disk.free)} free` }),
          meter('Load', load, `${a.load.five.toFixed(1)} on ${many(a.load.cores, 'core')}`, { warn: 1, bad: 2, foot: `${a.load.now.toFixed(1)} now, ${a.load.fifteen.toFixed(1)} over a quarter of an hour` }))),
        card('What failed in the last day', { key: 'errors' }, a.errors.length ? el('table', { class: 'table' }, el('thead', {}, el('tr', {}, el('th', {}, 'What'), el('th', { class: 'n' }, 'Times'), el('th', { class: 'n' }, 'Silicons'))),
          el('tbody', {}, a.errors.map((e) => el('tr', {}, el('td', {}, e.words[0].toUpperCase() + e.words.slice(1)), el('td', { class: 'n' }, count(e.times)), el('td', { class: 'n' }, count(e.silicons))))))
          : empty('check-circle', 'Nothing failed')),
        card('Failed units', { key: 'units' }, a.units === null ? el('p', { class: 'dim pad' }, 'This machine has no systemd to ask.') : a.units.length ? el('ul', { class: 'things' }, a.units.map((u) => el('li', { class: 'thing' }, levelIcon('bad'), el('div', { class: 'thing-words' }, el('span', { class: 'mono' }, u.unit), u.home && el('a', { href: linkTo(u.home) }, u.home)))))
          : empty('check-circle', 'No unit failed')),
        a.largest.length > 0 && card('The largest Homes', { key: 'largest' }, el('table', { class: 'table' }, el('thead', {}, el('tr', {}, el('th', {}, 'Whose'), el('th', { class: 'n' }, 'Disk'), el('th', { class: 'n' }, 'Memory'))),
          el('tbody', {}, a.largest.map((h) => el('tr', {}, el('td', {}, el('a', { href: linkTo(h.id) }, h.name || h.id)), el('td', { class: 'n' }, size(h.disk) || '–'), el('td', { class: 'n' }, size(h.memory) || '–'))))))),
      el('div', { class: 'col' },
        card('What Beetle needs', { key: 'services', side: el('span', { class: 'dim' }, up === a.services.length ? 'All of it answers' : `${a.services.length - up} of ${a.services.length} don’t answer`) }, el('ul', { class: 'things' }, a.services.map((s) => el('li', { class: 'thing' }, levelIcon(s.ok ? 'well' : 'bad'),
          el('div', { class: 'thing-words' }, el('b', {}, s.name), facts(s.why)), el('span', { class: 'dim' }, s.push ? (s.ok ? 'Takes Beetle’s key' : 'Refuses Beetle’s key') : s.ok ? `${count(s.ms)} ms` : s.status ? `Error ${s.status}` : 'No answer'))))),
        card('Beetle on people’s devices', { key: 'apps' }, a.apps.length ? el('table', { class: 'table' }, el('thead', {}, el('tr', {}, el('th', {}, 'App'), el('th', {}, 'Version'), el('th', { class: 'n' }, 'Devices'))),
          el('tbody', {}, a.apps.map((d, i) => el('tr', {}, el('td', {}, a.apps[i - 1]?.system === d.system ? el('span', { class: 'unseen' }, d.system) : d.system), el('td', {}, d.version || 'Not said', ' ', d.behind && badge(`${a.newest.find((n) => n.system === d.system)?.version || 'A newer one'} is out`, 'warn')), el('td', { class: 'n' }, count(d.devices))))))
          : empty('devices', 'No app has been heard of', 'People use Beetle in a browser only, or no app has come by yet.')),
        card('The last pushes', { key: 'pushes', side: el('span', { class: 'dim' }, 'Started ', span(a.up.beetle * 1000), ' ago') }, a.pushes.length ? el('ul', { class: 'things' }, a.pushes.map((p, i) => el('li', { class: 'thing' }, el('div', { class: 'thing-words' }, el('div', { class: 'thing-name' }, el('b', { class: 'mono' }, p.commit || p.build), i === 0 && badge('Runs now', 'good')), facts(when(p.at), p.commit && `build ${p.build}`)))))
          : empty('rocket-launch', 'None noted yet')),
        pairs([['Homes are kept apart', a.walls ? 'Yes, each has its own user and limits' : 'No, this machine has no walls for them']]))),
  ];
}
