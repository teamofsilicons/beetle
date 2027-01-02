// What is celebrated today, and for whom (docs/celebrations.md): New Year, festivals, national days and birthdays. The days
// and their countries are in celebrations-days.js, the pictures and colours in celebrations-looks.js, and switching them
// off for everybody in celebrations-admin.js. The server decides and the apps draw: they know no festival, only the parts.
//
//   GET  /api/today?zone=Asia/Kolkata     what is on for this person, where this device is:
//        { day, again_in, look, place }
//          again_in  seconds until the day ends there: ask again then. And whenever the feed says { type: 'today' }
//          look      null, or what the app wears that day: { pictures: { garland, charm }, wash, opening }
//          place     a list for the first screen, empty most days: [{ kind, id, title, picture, alt, press }]. Other kinds can
//                    come later; an app shows nothing for one it doesn't know
//   POST /api/today/close { id }          away with it, on all devices of this person, until it is over
//   GET  /api/celebrations                the choice in Settings, with its words; PUT { show } | { birthday } | { day }
//
// What goes on for some days has its picture and its opening on the day somebody first sees it; after that only the lights stay.
//
//   data/celebrations/people/<uuid>.json  { show: 'all' | 'off', closed: { day, first, last }, seen: { day, first, last } }, and
//                                         no file for most people.
//
// Where somebody is comes from the device's time zone, asked each time and never kept. What anybody celebrates is not
// guessed, kept or counted: `closed` and `seen` have days only, and nothing of this goes to measure.js. Nobody else sees a birthday.
import fs from 'node:fs';
import path from 'node:path';
import * as off from './celebrations-admin.js';
import * as days from './celebrations-days.js';
import { lookOf } from './celebrations-looks.js';
import { BIRTHDAY, BIRTHDAY_AT_WORK, CHOICES, SAID, TITLE, WORDS } from './celebrations-words.js';
import { config } from './config.js';
import * as feed from './feed.js';
import * as may from './may.js';
import { countryOf } from './measure-zones.js';
import * as myData from './my-data.js';
import * as orgs from './orgs.js';
import * as silicons from './silicons.js';
import * as sup from './supervisor.js';
import * as leave from './trust-leave.js';
import * as trust from './trust.js';
import { bad, readJson, writeJson } from './util.js';

// ---------- the clock ----------

// In dev mode and beside the stand-ins another day, time and country can be pretended (GET /api/dev/today).
let pretended = { ms: 0, country: null };
const clock = () => Date.now() + pretended.ms;
const zones = new Map();
function partsIn(zone, ms) {
  if (!zones.has(zone)) zones.set(zone, new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }));
  return Object.fromEntries(zones.get(zone).formatToParts(ms).map((p) => [p.type, p.value]));
}
export const dayIn = (zone, ms = clock()) => { const p = partsIn(zone, ms); return `${p.year}-${p.month}-${p.day}`; };
const isZone = (zone) => { if (typeof zone !== 'string' || !/^[\w+/-]{1,64}$/.test(zone)) return false; try { partsIn(zone, 0); return true; } catch { return false; } };
// How long the day goes on there: to the second, also on the two days a year that are shorter or longer.
function untilMidnight(zone, ms = clock()) {
  const day = dayIn(zone, ms);
  let [a, b] = [ms, ms + 26 * 3600e3];
  while (b - a > 500) { const m = (a + b) / 2; if (dayIn(zone, m) === day) a = m; else b = m; }
  return Math.max(1, Math.ceil((b - ms) / 1000));
}

// ---------- what somebody chose ----------

const SHOW = ['here', 'all', 'off'];
const fileOf = (uuid) => path.join(config.dataDir, 'celebrations', 'people', `${uuid}.json`);
const kept = new Map();
const of = (uuid) => { if (!kept.has(uuid)) kept.set(uuid, readJson(fileOf(uuid), {}) || {}); return kept.get(uuid); };
function change(uuid, patch) {
  const next = Object.fromEntries(Object.entries({ ...of(uuid), ...patch }).filter(([, v]) => v));
  kept.set(uuid, next);
  if (Object.keys(next).length) writeJson(fileOf(uuid), next); else fs.rmSync(fileOf(uuid), { force: true });
}
const showOf = (account) => (SHOW.includes(of(account.uuid).show) ? of(account.uuid).show : 'here');
export function forget(uuid) { kept.delete(uuid); fs.rmSync(fileOf(uuid), { force: true }); }

// ---------- what is on ----------

const leap = (year) => year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
// Somebody born on 29 February has their day on the 28th in the other years.
export const isBirthday = (born, day) => !!born && (day.slice(5) === born || (born === '02-29' && day.slice(5) === '02-28' && !leap(Number(day.slice(0, 4)))));

// { kind, celebration, words, first, last } or null. One at a time: a birthday before everything else.
export function whatIsOn(account, zone, ms = clock()) {
  const where = isZone(zone) ? zone : isZone(account.timezone) ? account.timezone : 'UTC';
  const day = dayIn(where, ms);
  const country = pretended.country || countryOf(where);
  const { closed } = of(account.uuid);
  const done = (x) => !!closed && (closed.day === day || (closed.first === x.first && closed.last === x.last));
  const found = [];
  if (isBirthday(trust.birthdayOf(account), day) && !off.isOff(off.BIRTHDAY, country, day)) found.push({ kind: 'birthday', celebration: { id: off.BIRTHDAY, look: 'birthday' }, words: WORDS.birthday, first: day, last: day });
  const show = showOf(account);
  if (show !== 'off') for (const x of days.on(day, country, show === 'all')) if (!off.isOff(x.celebration.id, country, day, x.first)) { found.push({ kind: 'celebration', ...x }); break; }
  return { zone: where, day, country, on: found[0] && !done(found[0]) ? found[0] : null };
}

const firstName = (account) => String(account.display_name || account.id.replace(/^c:/, '').split('.')[0]).trim().split(/\s+/)[0];
export function today(session, zone) {
  const { account } = session;
  const { zone: where, day, on } = whatIsOn(account, zone);
  const answer = { day, again_in: untilMidnight(where), look: null, place: [] };
  if (!on) return answer;
  if (on.kind === 'birthday') tellSilicons(account, Number(day.slice(0, 4)));
  const look = lookOf(on.celebration.look);
  if (!look) return answer;                                // not drawn: nothing, and no half of it
  const { garland, charm, scene, pressed, wash, alt, pressedAlt, opening } = look;
  const { seen } = of(account.uuid);
  const again = seen?.first === on.first && seen.last === on.last;
  if (on.first !== on.last && !again) change(account.uuid, { seen: { day, first: on.first, last: on.last } });
  const later = again && seen.day !== day;
  answer.look = { pictures: { garland, charm }, wash, title: on.words, opening: later ? null : { words: on.words, ...opening } };
  if (later) return answer;
  answer.place = [{
    kind: on.kind, id: `${on.kind}-${on.first}-${on.last}`, title: `${on.words}, ${firstName(account)}`, picture: scene, alt,
    press: pressed ? { picture: pressed, alt: pressedAlt, label: WORDS.press } : null,
  }];
  return answer;
}

function close(session, body, zone) {
  const m = /^(?:birthday|celebration)-(\d{4}-\d\d-\d\d)-(\d{4}-\d\d-\d\d)$/.exec(String(body.id || ''));
  if (!m) throw bad('Say which: id, as GET /api/today has it.');
  change(session.account.uuid, { closed: { day: whatIsOn(session.account, zone).day, first: m[1], last: m[2] } });
  changed(session.account.id);
  return today(session, zone);
}
// Their open pages and apps ask again.
const changed = (id) => feed.tellNew(id, { type: 'today' });
off.onChange(() => { for (const id of feed.withStreams(() => true)) changed(id); });

// ---------- their silicons ----------

// Somebody's own silicons hear it once that day, when its person is here. An organization's never do: others work with them.
// Nor one that still has a session for each chat: it would hear it where nobody talks with it.
function tellSilicons(account, year) {
  if (may.isOrg(may.keyFor(account.id))) return;
  const name = firstName(account);
  for (const spec of silicons.all()) {
    if (!may.isCustodian(spec, account.id) || !spec.oneSession || spec.stage !== 'deployed') continue;
    sup.updateTing(spec.handle, WORDS.silicon.replaceAll('{name}', name), `birthday:${year}`, WORDS.siliconLog).catch(() => {});      // a paused one isn't told
  }
}

// ---------- Settings ----------

export function settings(session) {
  const { account } = session;
  const work = orgs.isWork(session);
  const day = trust.birthdayOf(account);
  const words = work ? BIRTHDAY_AT_WORK : BIRTHDAY;
  return {
    title: TITLE, show: showOf(account), choices: CHOICES,
    birthday: {
      ...words, text: (day === '02-29' ? words.leap : words.text).replaceAll('{organization}', work ? may.nameOfHome(may.keyOf(session)) : ''), leap: undefined,
      on: trust.celebrates(account), day, change: day ? { ...words.change, url: config.accountsUrl } : null, add: day || !trust.celebrates(account) ? null : words.add,
    },
  };
}
function save(session, body) {
  const { account } = session;
  let said = null;
  if (body.show !== undefined) {
    if (!SHOW.includes(body.show)) throw bad('show: here, all or off.');
    change(account.uuid, { show: body.show === 'here' ? null : body.show, closed: null });      // who chooses wants to see what they chose
  }
  if (body.birthday !== undefined) {
    if (typeof body.birthday !== 'boolean') throw bad('birthday: true or false.');
    trust.celebrate(account, body.birthday);
    said = body.birthday ? (trust.birthdayOf(account) ? SAID.on : null) : SAID.off;
  }
  if (body.day !== undefined) { trust.setBirthday(account, String(body.day)); said = SAID.on; }
  changed(account.id);
  return { ...settings(session), said };
}

// ---------- routes ----------

export default function routes(on) {
  on('GET', '/api/today', ({ session, query }) => today(session, query.zone));
  on('POST', '/api/today/close', ({ session, body, query }) => close(session, body, query.zone || body.zone));
  on('GET', '/api/celebrations', ({ session }) => settings(session));
  on('PUT', '/api/celebrations', ({ session, body }) => save(session, body));
  if (!config.dev && !config.standin) return;
  // Another day, for everybody on this Beetle: ?day=2027-10-29&in=IN, with &at=23:59:30 to watch it end, and &to=/ to go on to a
  // page. Without a day it is today again.
  on('GET', '/api/dev/today', ({ res, query, session }) => {
    pretend({ day: query.day, at: query.at, country: query.in, zone: query.zone || session?.account.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone });
    const to = /^\/(?![/\\])/.test(query.to || '') ? query.to : null;
    res.writeHead(to ? 302 : 200, to ? { Location: to } : { 'Content-Type': 'application/json' });
    res.end(to ? undefined : JSON.stringify({ now: new Date(clock()).toISOString(), country: pretended.country }));
  }, { open: true, raw: true });
}
export function pretend({ day, at = '12:00:00', country, zone = 'UTC' } = {}) {
  pretended = { ms: 0, country: /^[A-Z]{2}$/.test(country || '') ? country : null };
  if (/^\d{4}-\d\d-\d\d$/.test(day || '')) {
    const wall = Date.parse(`${day}T${/^\d\d:\d\d(:\d\d)?$/.test(at) ? at : '12:00:00'}Z`);
    const shift = (ms) => { const p = partsIn(zone, ms); return Date.parse(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}Z`) - ms; };
    pretended.ms = wall - shift(wall - shift(wall)) - Date.now();
  }
  for (const id of feed.withStreams(() => true)) changed(id);
}
off.clockIs(clock);
// The same from the start, for a Beetle that is started to be looked at: BEETLE_DAY=2027-10-29, BEETLE_COUNTRY=IN.
if ((config.dev || config.standin) && (process.env.BEETLE_DAY || process.env.BEETLE_COUNTRY)) pretend({ day: process.env.BEETLE_DAY, country: process.env.BEETLE_COUNTRY });

leave.also(({ uuid }) => forget(uuid));
myData.part('celebrations.json', 'Which festivals you chose to see in Beetle: where you are, all of them, or none.', (session) => (of(session.account.uuid).show ? { show: showOf(session.account) } : null));
