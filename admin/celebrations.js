// What people see on festivals and national days where they are, today and in the next 30 days, and the switches: for one of
// them, for one country or for all of it. They count for every open page and app within a minute.
import { ask as decide, mayChange } from './change.js';
import { ago, ask, badge, dayOf, el, facts, ic, live, many, search } from './ui.js';

const spanOf = (x) => (x.first === x.last ? dayOf(x.first) : `${dayOf(x.first)} to ${dayOf(x.last)}`);
// "in 12 days", by the day it is where the page is looked at.
const ahead = (day) => { const n = Math.round((Date.parse(`${day}T00:00:00Z`) - Date.parse(`${new Date().toLocaleDateString('en-CA')}T00:00:00Z`)) / 864e5); return n <= 0 ? '' : n === 1 ? 'tomorrow' : `in ${n} days`; };

// A switch that asks first: it moves when it was done. Who may only look sees how it stands.
function toggle(name, { on, target, id, done }) {
  const input = el('input', { type: 'checkbox', role: 'switch', checked: on, disabled: !mayChange(), 'aria-label': name, 'data-key': `switch-${target}`, on: { click: (e) => { e.preventDefault(); decide(on ? { action: 'celebrations.off', target, done } : { action: 'celebrations.on', target: id, done }); } } });
  return el('label', { class: 'switch' }, input, el('i', {}));
}
const offSays = (o) => o && el('p', { class: 'fest-off' }, `${o.by.name} switched ${o.celebration && o.celebration !== 'birthday' ? 'it' : 'them'} off ${ago(o.at)}, ${o.until ? `until ${dayOf(o.until)}` : `until somebody switches ${o.celebration && o.celebration !== 'birthday' ? 'it' : 'them'} on again`}. “${o.why}”`);

export function open(root) {
  const view = { q: '', places: new Set() };
  const body = el('div', {});
  // The browser keeps nothing of the panel, so a picture drawn anew would be fetched anew and blink: each stays the one it was.
  const pictures = new Map();
  const picture = (x) => { if (!pictures.has(x.key)) pictures.set(x.key, el('img', { class: 'fest-picture', src: x.picture.src, alt: '', width: 112, height: 63 })); return pictures.get(x.key); };
  const field = search('Find a celebration or a country', { onType: (q) => { view.q = q.toLowerCase(); if (list.last) list.draw(); } });
  root.append(el('h1', {}, 'Celebrations'), el('p', { class: 'about' }, 'What people see on festivals and national days, where they are. A switch counts for every open page and app within a minute, and is in the log.'), body);
  const list = live(body, { every: 30, rows: 6, get: ({ quiet, signal }) => ask('celebrations', {}, { quiet, signal }), draw: (a) => draw(a, () => list.again()) });

  function draw(a, done) {
    const offs = new Map(a.off.map((o) => [o.id, o]));
    const all = offs.get(a.all);
    const where = (x) => {
      if (x.everywhere) return el('p', {}, 'Everywhere');
      if (x.countries.length <= 6) return el('p', {}, x.countries.join(', '));
      return el('details', { class: 'places', open: view.places.has(x.key), on: { toggle: (e) => { view.places[e.target.open ? 'add' : 'delete'](x.key); } } }, el('summary', { 'data-key': `places-${x.key}` }, `${many(x.countries.length, 'country', 'countries')}`), el('p', {}, x.countries.join(', ')));
    };
    const one = (x, today) => {
      const o = offs.get(x.off);
      return el('li', { class: `thing fest ${o ? 'off' : ''}` }, x.picture ? picture(x) : el('span', { class: 'thing-icon' }, ic('confetti')),
        el('div', { class: 'thing-words' }, el('div', { class: 'thing-name' }, el('b', {}, x.name), today && !o && badge('On today', 'good'), o && badge('Off', 'warn'), x.offIn.length > 0 && badge(x.offIn.length > 3 ? `Off in ${x.offIn.length} countries` : `Off in ${x.offIn.join(', ')}`, 'warn')),
          facts(spanOf(x), !today && ahead(x.first), `“${x.words}”`), where(x), o && (o === all ? el('p', { class: 'fest-off' }, 'Off with all the others.') : offSays(o))),
        toggle(x.name, { on: !o, target: x.key, id: x.off, done }));
    };
    const found = (x) => !view.q || [x.name, x.words, x.everywhere ? 'everywhere' : '', ...x.countries].some((t) => t.toLowerCase().includes(view.q));
    const part = (title, lines, today, nothing) => el('section', {}, el('h2', { class: 'part-title' }, title), lines.length ? el('div', { class: 'panel' }, el('ul', { class: 'things first' }, lines.map((x) => one(x, today)))) : el('p', { class: 'part-empty' }, view.q ? `Nothing found for “${view.q}”.` : nothing));
    // What is off and has no line of its own below: a country, a part of the countries, or something further away.
    const shown = new Set([a.all, a.birthdays.off, ...a.now.map((x) => x.off), ...a.next.map((x) => x.off)]);
    const rest = a.off.filter((o) => !shown.has(o.id));
    const birthdays = offs.get(a.birthdays.off);
    return [
      el('section', { class: 'panel everything', 'aria-label': 'All of them' }, el('ul', { class: 'things first' },
        el('li', { class: `thing fest ${all ? 'off' : ''}` }, el('span', { class: 'thing-icon' }, ic('confetti')), el('div', { class: 'thing-words' }, el('div', { class: 'thing-name' }, el('b', {}, 'All celebrations'), all && badge('Off', 'warn')),
          all ? offSays(all) : el('p', { class: 'dim' }, 'For when something terrible has happened, everywhere or in one country.')), toggle('All celebrations', { on: !all, target: '*', id: a.all, done })),
        el('li', { class: `thing fest ${birthdays ? 'off' : ''}` }, el('span', { class: 'thing-icon' }, ic('cake')), el('div', { class: 'thing-words' }, el('div', { class: 'thing-name' }, el('b', {}, 'Birthdays'), birthdays && badge('Off', 'warn')),
          birthdays && birthdays !== all ? offSays(birthdays) : el('p', { class: 'dim' }, birthdays ? 'Off with all the others.' : 'Everybody sees only their own. Whose it is, and how many, isn’t shown to anybody.')), toggle('Birthdays', { on: !birthdays, target: 'birthday', id: a.birthdays.off, done })))),
      rest.length > 0 && el('section', {}, el('h2', { class: 'part-title' }, 'Switched off'), el('div', { class: 'panel' }, el('ul', { class: 'things first' }, rest.map((o) => el('li', { class: 'thing fest off' }, el('span', { class: 'thing-icon' }, ic('prohibit')),
        el('div', { class: 'thing-words' }, el('div', { class: 'thing-name' }, el('b', {}, o.celebration && o.country ? `${o.name}, only in ${o.country.name}` : o.name)), offSays(o)), toggle(o.name, { on: false, target: o.id, id: o.id, done })))))),
      (a.now.length + a.next.length > 4 || view.q) && field,
      part('On today', a.now.filter(found), true, 'Nothing is on today.'),
      part(`The next ${a.days} days`, a.next.filter(found), false, 'Nothing comes in this time.'),
    ];
  }
  return list;
}
