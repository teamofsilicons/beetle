// Celebrations in the admin panel (docs/admin.md): what is on today and in the next 30 days, and the switches, for one of
// them, one country or all. celebrations-admin.js does it and keeps it; here is what is asked for first, and the log's line.
//
// Nothing of birthdays but whether they are celebrated at all: not whose day it is, nor how many.
import { BIRTHDAY, overview, switchOff, switchOn } from './celebrations-admin.js';
import { ZONE_OF } from './measure-zones.js';
import { Said, bad, line, notFound, saying, unkeyed } from './admin-safe.js';

const DAYS = 30;
const places = new Intl.DisplayNames(['en'], { type: 'region' });
const COUNTRIES = Object.keys(ZONE_OF).map((code) => [code, places.of(code)]).sort((a, b) => a[1].localeCompare(b[1]));
const THE = new Set('AE AX BS CC CF CK DO FK FO GB GM IM KM KY MH MP MV NL PH SB SC TC US VG VI'.split(' '));
const place = (code) => `${THE.has(code) ? 'the ' : ''}${places.of(code)}`;
const inPlace = (code) => `in ${place(code)}`;
const dayOf = (day) => new Date(`${day}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' });
// One celebration is "it"; birthdays, and all of them, are "them".
const itOf = (celebration) => (celebration && celebration !== BIRTHDAY ? 'it' : 'them');
const untilOf = (until, celebration) => (until ? `until ${dayOf(until)}` : `until somebody switches ${itOf(celebration)} on again`);

// ---------- what is there ----------

const offLine = (o) => ({ id: o.id, name: o.name, celebration: o.celebration, country: o.country, first: o.first || null, until: o.until, at: o.at, by: { id: o.by.id, name: line(o.by.name, 80) }, why: unkeyed(o.why) });
const lineOf = (x) => ({
  key: `${x.id}:${x.first}`, id: x.id, name: x.name, words: x.words, first: x.first, last: x.last, everywhere: x.everywhere, off: x.off,
  // Two hundred names say less than "Everywhere".
  countries: x.everywhere ? [] : x.countries.map((c) => c.name), offIn: x.off ? [] : x.countries.filter((c) => c.off).map((c) => c.name),
  picture: x.picture && { src: x.picture.svg, width: x.picture.width, height: x.picture.height },
});
export function look() {
  const a = overview({ days: DAYS });
  return { at: new Date().toISOString(), days: DAYS, now: a.now.map(lineOf), next: a.next.map(lineOf), birthdays: { off: a.birthdays.off, picture: a.birthdays.picture && { src: a.birthdays.picture.svg } }, off: a.off.map(offLine), all: a.off.find((o) => !o.celebration && !o.country)?.id || null };
}

// For the first page: what is on today with its switch, and that all of them are off while nobody has said until when.
const MOST = 3;
export function news() {
  const a = overview({ days: 1 });
  const all = a.off.find((o) => !o.celebration && !o.country);
  const on = a.now.filter((x) => !x.off);
  // Where it is seen now: without the countries it is off in.
  const where = (x) => {
    const [seen, not] = [x.countries.filter((c) => !c.off), x.countries.filter((c) => c.off)].map((l) => l.map((c) => place(c.code)));
    if (!x.everywhere) return seen.length <= 3 ? `In ${inList(seen)}` : `In ${seen.length} countries`;
    return not.length ? `Everywhere but in ${not.length <= 3 ? inList(not) : `${not.length} countries`}` : 'Everywhere';
  };
  const item = (x) => ({ key: `celebration-${x.id}-${x.first}`, title: `${x.name} is on today`, text: `${where(x)}${x.last > x.first ? `, until ${dayOf(x.last)}` : ''}.`, act: { action: 'celebrations.off', target: `${x.id}:${x.first}`, label: 'Switch off' } });
  const list = on.length > MOST ? [{ key: 'celebrations', n: on.length, title: `${on.length} celebrations are on today`, text: `${on.slice(0, MOST).map((x) => x.name).join(', ')} and ${on.length - MOST} more.`, act: { action: 'celebrations.off', target: '*', label: 'Switch all off' } }] : on.map(item);
  return [
    ...(all && !all.until ? [{ key: 'celebrations-off', title: 'All celebrations are switched off', text: `${line(all.by.name, 80)} did it on ${dayOf(all.at.slice(0, 10))}, until somebody switches them on again.`, act: { action: 'celebrations.on', target: all.id, label: 'Switch on' } }] : []),
    ...list,
  ].map((n) => ({ kind: 'celebration', level: 'note', to: '#/celebrations', go: 'Open Celebrations', ...n }));
}
const inList = (names) => (names.length < 2 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);

// ---------- a switch ----------
// `target`: '<celebration>:<first day>' as `key` above, 'birthday', or '*' for all. Switching on: the id of what switched it off.

const OFF = 'celebrations.off';
const ON = 'celebrations.on';
export const is = (action) => action === OFF || action === ON;
const again = (celebration) => `U${untilOf(null, celebration).slice(1)}`;
const WITHIN = 'from every open page and app, within a minute';
const choice = (name, label, options, start) => ({ name, kind: 'choice', label, options, start });

function what(target) {
  const a = overview({ days: DAYS });
  const off = (id) => { if (id) throw new Said(409, 'off', 'It is off already.'); };
  if (target === '*') {
    off(a.off.find((o) => !o.celebration && !o.country && !o.until)?.id);
    const last = a.now.map((x) => x.last).sort().at(-1);
    return {
      name: 'all celebrations', subject: { label: 'All celebrations', note: 'Today’s, and all that come', icon: 'confetti' }, celebration: null, says: `New Year, festivals, national days and birthdays: all of them go ${WITHIN}.`,
      fields: [choice('where', 'Where', [['', 'Everywhere'], ...COUNTRIES.map(([code, name]) => [code, name, 'Only in'])], ''), choice('until', 'How long', [['on', again(null)], ...(last ? [['over', `Until what is on now is over (${dayOf(last)})`]] : [])], 'on')],
    };
  }
  if (target === BIRTHDAY) {
    off(a.birthdays.off);
    return {
      name: 'birthdays', subject: { label: 'Birthdays', note: 'For everybody', icon: 'cake' }, celebration: BIRTHDAY, says: `Nobody sees a greeting on their own day any more. It goes ${WITHIN}.`,
      fields: [choice('until', 'How long', [['on', again(BIRTHDAY)], ['over', 'For today']], 'on')],
    };
  }
  const x = [...a.now, ...a.next].find((l) => `${l.id}:${l.first}` === target);
  if (!x) throw notFound('That isn’t on in the next 30 days.');
  off(x.off);
  const on = x.countries.filter((c) => !c.off);
  const one = !x.everywhere && x.countries.length === 1;
  return {
    name: x.name, subject: { label: x.name, note: one ? x.countries[0].name : x.everywhere ? 'Everywhere' : `In ${x.countries.length} countries`, icon: 'confetti' }, celebration: x.id, first: x.first, codes: new Set(on.map((c) => c.code)),
    says: a.now.includes(x) ? `The lights, the picture and “${x.words}” go ${WITHIN}.` : `Nobody will see the lights, the picture or “${x.words}” when its day comes.`,
    fields: [...(one ? [] : [choice('where', 'Where', [['', 'Everywhere it is celebrated'], ...on.map((c) => [c.code, c.name, 'Only in'])], '')]), choice('until', 'How long', [['over', x.on ? `Until it is over (${dayOf(x.last)})` : `Only this time (until ${dayOf(x.last)})`], ['on', again(x.id)]], 'over')],
  };
}

const text = (v) => String(v ?? '').slice(0, 80);
// What is about to be done, looked at afresh each time: when it is asked about, and when it is done.
export function prepared(me, body) {
  const base = { key: 'celebrations', home: null, kept: null, warnings: [], a: {} };
  const target = text(body.target);
  if (body.action === ON) {
    const o = overview({ days: 1 }).off.find((l) => l.id === target);
    if (!o) throw new Said(409, 'on', 'It is on already.');
    // What was switched off as a whole comes back as a whole: that is said before it is done.
    const wide = !o.celebration && !o.country ? 'All celebrations were switched off together, so all of them come back, in every country.' : !o.celebration ? `All celebrations ${inPlace(o.country.code)} were switched off together, so all of them come back there.` : o.celebration === BIRTHDAY ? 'Everybody is greeted on their own day again.' : o.country ? `It was switched off only ${inPlace(o.country.code)}, and comes back there.` : 'It comes back wherever it is celebrated.';
    const name = `${o.name}${o.celebration && o.country ? ` ${inPlace(o.country.code)}` : ''}`;
    const title = `Switch on ${o.celebration === BIRTHDAY || !o.celebration ? name.charAt(0).toLowerCase() + name.slice(1) : name}`;
    return { ...base, target, title, line: title, confirm: target, says: `${wide} Every open page and app shows ${itOf(o.celebration)} again within a minute.`, fields: [], subject: { label: name, note: `Off ${untilOf(o.until, o.celebration)}`, icon: 'confetti' } };
  }
  const w = what(target);
  const value = { where: text(body.value?.where), until: text(body.value?.until) };
  if (body.value && value.where && !(w.celebration === null ? Object.hasOwn(ZONE_OF, value.where) : w.codes?.has(value.where))) throw bad('It isn’t celebrated there.');
  return { ...base, ...w, target, value, title: `Switch off ${w.name}`, line: `Switch off ${w.name}${value.where ? ` ${inPlace(value.where)}` : ''}`, confirm: target };
}
export const shown = (x) => ({ title: x.title, says: x.says, fields: x.fields, reads: null, warnings: [], typed: false, light: false, confirm: x.confirm, kept: null, subject: x.subject });
export function run(me, x, { reason }) {
  const by = { id: me.id, name: me.name };
  return saying(() => {
    if (!x.value) { switchOn(x.target, { by }); return 'On again.'; }
    if (!['over', 'on'].includes(x.value.until)) throw bad('Until when?');
    // Of a celebration that is twice within weeks, like Christmas in December and in January, only the one that was meant.
    const o = switchOff({ celebration: x.celebration, country: x.value.where || null, first: x.value.until === 'over' ? x.first || null : null, until: x.value.until, why: reason, by });
    return `Off ${untilOf(o.until, o.celebration)}.`;
  });
}
