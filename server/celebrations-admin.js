// Switching celebrations off for everybody, at once and without a release: one of them, one country, or all. For the admin
// panel (admin-celebrations.js draws it). Every open page and app hears of a change right away, and it survives a restart.
//
//   overview({ days: 30 })                     what is on now and what comes: { now, next, birthdays, off }
//   switchOff({ celebration, country, first, until, why, by })
//                                              `celebration` an id or null for all, `country` two letters or null for all,
//                                              `until` 'over': until what is on, or comes next, is over by itself
//                                                      'on': until somebody switches it on again
//                                              `first` with 'over': only the days that begin then, as a line of overview() has
//                                              them (Christmas is in December and in January), or null: the next ones
//                                              answers the line that was written, as offNow() has it
//   switchOn(id, { by })                       takes that line back, and answers it
//   offNow()                                   what is off: [{ id, celebration, country, first, until, at, by, why }], with names
//
//   data/celebrations/off.json  { off: [{ id, celebration, country, first: 'YYYY-MM-DD' | null, until: the same, at, by: { id, name }, why }] }
//
// `until` is the last day it is off, by the clock of whoever looks. Nobody's birthday is here: only whether birthdays are
// celebrated at all.
import path from 'node:path';
import * as days from './celebrations-days.js';
import { lookOf } from './celebrations-looks.js';
import { config } from './config.js';
import { ZONE_OF } from './measure-zones.js';
import { bad, id, notFound, now, readJson, writeJson } from './util.js';

export const BIRTHDAY = 'birthday';
const file = path.join(config.dataDir, 'celebrations', 'off.json');
let kept = null;
const lines = () => { kept ||= (readJson(file, null)?.off || []).filter((l) => l?.id); return kept; };
const listeners = [];
export const onChange = (fn) => { listeners.push(fn); };
function keep(list) { kept = list; writeJson(file, { off: list }); for (const fn of listeners) fn(); }
export const forgetForTests = () => { kept = null; };

let clock = () => Date.now();
export const clockIs = (fn) => { clock = fn; };
const dayAt = (zone, ms) => new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(ms);
// The day it is somewhere on earth now, at the latest and at the earliest.
const LATEST = 'Etc/GMT-14'; const EARLIEST = 'Etc/GMT+12';

const holds = (l, day) => !l.until || l.until >= day;
// The line that switches a celebration off in a country on a day; `first` is the first of its days there.
const offBy = (celebration, country, day, first) => lines().find((l) => holds(l, day) && (!l.celebration || l.celebration === celebration) && (!l.country || l.country === country) && (!l.first || l.first === first));
export const isOff = (celebration, country, day, first = null) => !!offBy(celebration, country, day, first);

// ---------- what is on, and what comes ----------

const names = new Intl.DisplayNames(['en'], { type: 'region' });
const COUNTRIES = Object.keys(ZONE_OF);
const nameOf = (celebration) => (celebration === BIRTHDAY ? 'Birthdays' : celebration ? days.byId.get(celebration)?.name || celebration : 'All celebrations');
const placeOf = (country) => ({ code: country, name: names.of(country) });

// Every celebration of the next days, with where and when: what people in each country see by themselves.
function coming(count, ms) {
  const found = new Map();
  const first = dayAt(EARLIEST, ms);
  for (const country of COUNTRIES) {
    const today = dayAt(ZONE_OF[country], ms);
    for (let i = 0; i <= count + 1; i++) {
      const day = days.plus(first, i);
      if (day < today) continue;
      const x = days.on(day, country)[0];
      if (!x) continue;
      const key = `${x.celebration.id} ${x.first}`;
      if (!found.has(key)) found.set(key, { id: x.celebration.id, name: x.celebration.name, words: x.words, first: x.first, last: x.last, on: false, countries: new Set() });
      const one = found.get(key);
      one.countries.add(country);
      if (x.last > one.last) one.last = x.last;
      if (day === today) one.on = true;
    }
  }
  return [...found.values()].sort((a, b) => (a.first < b.first ? -1 : a.first > b.first ? 1 : a.name < b.name ? -1 : 1));
}
const pictureOf = (look) => lookOf(look)?.scene || null;
const shown = (l) => l && { ...l, name: l.celebration || !l.country ? nameOf(l.celebration) : `Celebrations in ${names.of(l.country)}`, country: l.country ? placeOf(l.country) : null };

// { now: [line], next: [line], birthdays: { off, picture }, off: offNow() }. A line: { id, name, words, first, last, everywhere,
// countries: [{ code, name, off }], off, picture }, where `off` is the id of what switches it off, or null. `first` and `last` are
// its days there. `picture`: { svg, png, width, height }, one for light and dark.
export function overview({ days: count = 30 } = {}) {
  const ms = clock();
  const all = coming(Math.min(Math.max(1, Number(count) || 30), 366), ms).map(({ countries, on, ...x }) => {
    const list = [...countries].map((c) => ({ ...placeOf(c), off: offBy(x.id, c, x.last, x.first)?.id || null })).sort((a, b) => a.name.localeCompare(b.name));
    return { ...x, on, everywhere: list.length === COUNTRIES.length, countries: list, off: list.every((c) => c.off) ? list[0].off : null, picture: pictureOf(days.byId.get(x.id).look) };
  });
  return { now: all.filter((x) => x.on), next: all.filter((x) => !x.on), birthdays: { off: offBy(BIRTHDAY, null, dayAt(EARLIEST, ms))?.id || null, picture: pictureOf(BIRTHDAY) }, off: offNow() };
}

export function offNow() {
  const day = dayAt(EARLIEST, clock());
  return lines().filter((l) => holds(l, day)).map(shown);
}

// ---------- off, and on again ----------

const who = (by) => { if (!by?.id) throw bad('Say who does it.'); return { id: by.id, name: by.name || by.id }; };
export function switchOff({ celebration = null, country = null, first = null, until = 'over', why = '', by }) {
  const person = who(by);
  if (celebration && celebration !== BIRTHDAY && !days.byId.has(celebration)) throw bad('There is no such celebration.');
  if (country && !ZONE_OF[country]) throw bad('There is no such country.');
  if (!['over', 'on'].includes(until)) throw bad('until: over or on.');
  if (first && (!celebration || celebration === BIRTHDAY || until !== 'over')) throw bad('first: only for a celebration, and until it is over.');
  let last = null;
  if (until === 'over') {
    if (celebration === BIRTHDAY) last = dayAt(LATEST, clock());        // birthdays are every day: off for today
    else {
      // The one named, now or the next time. Of a country, or of all: what is on there now.
      const list = coming(celebration ? 400 : 1, clock()).filter((x) => (!celebration || x.id === celebration) && (!country || x.countries.has(country)) && (celebration ? !first || x.first === first : x.on));
      if (!list.length && first) throw bad('It doesn’t begin on that day there.');
      if (!list.length) throw bad(celebration ? 'It isn’t celebrated there in the next year.' : 'Nothing is on there now.', 'Switch it off until somebody switches it on again.');
      last = first ? list[0].last : celebration ? list.filter((x) => x.first <= days.plus(list[0].last, 3)).map((x) => x.last).sort().at(-1) : list.map((x) => x.last).sort().at(-1);
    }
  }
  const line = { id: id(6), celebration, country, first, until: last, at: now(), by: person, why: String(why).trim().slice(0, 500) };
  const today = dayAt(EARLIEST, clock());
  // In the place of what was said of the same before.
  keep([...lines().filter((l) => holds(l, today) && !(l.celebration === celebration && l.country === country && (!first || l.first === first))), line]);
  return shown(line);
}
export function switchOn(which, { by }) {
  who(by);
  const line = lines().find((l) => l.id === which);
  if (!line) throw notFound('It is on already.');
  keep(lines().filter((l) => l !== line));
  return shown(line);
}
