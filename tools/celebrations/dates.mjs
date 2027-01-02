// Works out every date that moves, for the years of the table, and writes server/celebrations-dates.json. By hand, when the
// table has to go on for more years: node tools/celebrations/dates.mjs. What it is checked against: test/celebrations.test.js.
import fs from 'node:fs';
import { DAY, light, newMoon, next, moon, sun, sunAt, tithi, turn } from './sky.mjs';

const [FROM, TO] = [2027, 2037];
const years = Array.from({ length: TO - FROM + 1 }, (_, i) => FROM + i);
const at = (day) => Date.parse(`${day}T00:00:00Z`);
const plus = (day, n) => new Date(at(day) + n * DAY).toISOString().slice(0, 10);
// The day somewhere, `hours` ahead of UTC.
const dayAt = (ms, hours) => new Date(ms + hours * 3600e3).toISOString().slice(0, 10);

// ---------- Easter, and what hangs on it ----------

function easter(y) {
  const a = y % 19; const b = Math.floor(y / 100); const c = y % 100;
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const n = h + l - 7 * m + 114;
  return `${y}-${String(Math.floor(n / 31)).padStart(2, '0')}-${String((n % 31) + 1).padStart(2, '0')}`;
}
// By the Julian calendar, which is thirteen days behind until 2099.
function orthodoxEaster(y) {
  const d = (19 * (y % 19) + 15) % 30;
  const e = (2 * (y % 4) + 4 * (y % 7) - d + 34) % 7;
  const n = d + e + 114;
  return plus(`${y}-${String(Math.floor(n / 31)).padStart(2, '0')}-${String((n % 31) + 1).padStart(2, '0')}`, 13);
}

// ---------- the calendars of East Asia ----------

// The first day of a lunar month in a year, as it is counted `hours` ahead of UTC: China 8, Vietnam 7, Korea 9. The month with
// the winter solstice in it is the eleventh; in a year of thirteen the first without one of the sun's twelve points is counted twice.
function lunar(y, month, hours) {
  const solstice = (x) => dayAt(sunAt(270, Date.parse(`${x}-12-01`)), hours);
  const starts = [];
  for (let t = newMoon(Date.parse(`${y - 1}-11-01`)); starts.length < 17; t = newMoon(t + 20 * DAY)) starts.push(dayAt(t, hours));
  const eleventh = (x) => starts.findLastIndex((s) => s <= solstice(x));
  const [a, b] = [eleventh(y - 1), eleventh(y)];
  const point = (day) => Math.floor(sun(at(day) - hours * 3600e3) / 30);
  let leap = -1;
  if (b - a === 13) for (let i = a + 1; i < b && leap < 0; i++) if (point(starts[i]) === point(starts[i + 1])) leap = i;
  let m = 11;
  for (let i = a; i <= b; i++) {
    if (i > a && i !== leap) m = (m % 12) + 1;
    if (m === month && i !== leap && i > a) return starts[i];
  }
  throw new Error(`no month ${month} in ${y}`);
}

// ---------- the calendar of India ----------

const DELHI = { lat: 28.61, lon: 77.21, hours: 5.5 };
// How far the stars have moved on from the equinox (Lahiri, as India's own calendar has it).
const ayanamsa = (ms) => 23.853 + 50.29 / 3600 * ((ms - Date.parse('2000-01-01')) / (365.25 * DAY));
const sign = (ms) => Math.floor(turn(sun(ms) - ayanamsa(ms)) / 30);
// A month goes from new moon to new moon and has the name of the sign the sun enters in it: Chaitra is 0. One in which it
// enters none is counted twice, and nothing is celebrated in the first.
function month(y, name) {
  for (let t = newMoon(Date.parse(`${y - 1}-12-15`)); ; t = newMoon(t + 20 * DAY)) {
    const end = newMoon(t + 20 * DAY);
    if (sign(t) !== sign(end) && sign(end) === name) return { start: t, end };
    if (t > Date.parse(`${y + 1}-03-01`)) throw new Error(`no month ${name} in ${y}`);
  }
}
// The day in a month on which a tithi holds at a part of the day. `when(l)`: that moment or two, from that day's light.
function hindu(y, name, wanted, when, { place = DELHI, last = false } = {}) {
  const { start, end } = month(y, name);
  const days = [];
  for (let d = dayAt(start, place.hours); at(d) <= end + DAY; d = plus(d, 1)) days.push(d);
  const on = (d) => { const l = light(d, place); const [a, b = a] = [].concat(when(l)); return tithi(a) === wanted || tithi(b) === wanted || tithi((a + b) / 2) === wanted; };
  const good = days.filter((d) => on(d) && at(d) - DAY < end);
  if (good.length) return last ? good.at(-1) : good[0];
  return days.findLast((d) => tithi(light(d, place).rise) === wanted) || days.find((d) => { const l = light(d, place); return tithi(l.rise) < wanted && tithi(l.rise + DAY) > wanted; });
}
const part = (l, from, to = from) => [l.rise + (l.set - l.rise) * from, l.rise + (l.set - l.rise) * to];
const sunrise = (l) => l.rise;
const dusk = (l) => [l.set + 60e3, l.set + 2.4 * 3600e3];
const before = (l) => l.rise - 96 * 60e3;                 // the last part of the night

const DIWALI = (y) => hindu(y, 6, 30, dusk, { last: true });
// The night before: the south of India, Singapore, Malaysia and Sri Lanka light their lamps before that morning.
const DEEPAVALI = (y) => hindu(y, 6, 29, before, { place: { lat: 1.35, lon: 103.82, hours: 8 } });
const HOLIKA = (y) => hindu(y, 11, 15, dusk, { last: true });
const SANKRANTI = (y) => { const t = next((ms) => turn(sun(ms) - ayanamsa(ms)), 270, Date.parse(`${y}-01-05`)); const d = dayAt(t, 5.5); return t > light(d, DELHI).set ? plus(d, 1) : d; };
const RAKHI = (y) => hindu(y, 4, 15, (l) => l.rise + 2.4 * 3600e3, { last: true });

// ---------- the calendars of Islam, Israel, Iran and Ethiopia ----------

const intl = (calendar) => new Intl.DateTimeFormat('en-u-nu-latn', { calendar, timeZone: 'UTC', year: 'numeric', month: 'long', day: 'numeric' });
function find(calendar, y, monthName, day) {
  const f = intl(calendar);
  const out = [];
  for (let d = `${y}-01-01`; d < `${y + 1}-01-01`; d = plus(d, 1)) {
    const p = Object.fromEntries(f.formatToParts(new Date(at(d))).map((x) => [x.type, x.value]));
    if (Number(p.day) === day && monthName.test(p.month)) out.push(d);
  }
  return out;
}
// Mecca's calendar says the earliest day. A new moon is seen, or counted as seen, in most other places when it stands three
// degrees high at sunset and is 6.4 from the sun (the rule of Southeast Asia): often a day later. The later of the two is
// taken everywhere: each feast is three days or more, so a day late is still the feast, and a day early would be the fast.
const PLACES = { mecca: { lat: 21.42, lon: 39.83, hours: 3 }, jakarta: { lat: -6.2, lon: 106.8, hours: 7 }, delhi: DELHI };
function high(ms, { lat, lon }) {                        // how high the moon stands, near enough (its own latitude left out)
  const l = moon(ms);
  const dec = Math.asin(Math.sin(23.436 * Math.PI / 180) * Math.sin(l * Math.PI / 180));
  const ra = Math.atan2(Math.cos(23.436 * Math.PI / 180) * Math.sin(l * Math.PI / 180), Math.cos(l * Math.PI / 180)) * 180 / Math.PI;
  const jd = ms / DAY + 2440587.5;
  const hour = turn(280.46061837 + 360.98564736629 * (jd - 2451545) + lon - ra) * Math.PI / 180;
  const la = lat * Math.PI / 180;
  return Math.asin(Math.sin(la) * Math.sin(dec) + Math.cos(la) * Math.cos(dec) * Math.cos(hour)) * 180 / Math.PI;
}
function seen(first, place) {                            // the evening it is seen, the month's first day is the next
  for (let d = plus(first, -2); ; d = plus(d, 1)) {
    const t = light(d, place).set;
    const gap = turn(moon(t) - sun(t));
    if (gap > 6.4 && gap < 60 && high(t, place) >= 3) return plus(d, 1);
  }
}
function eids(y, monthName, day) {
  return find('islamic-umalqura', y, monthName, 1).concat(find('islamic-umalqura', y - 1, monthName, 1)).map((first) => {
    const all = [first, ...Object.values(PLACES).map((p) => seen(first, p))].sort();
    return { first: plus(first, day - 1), later: plus(all.at(-1), day - 1) };
  }).filter((x) => x.later.startsWith(String(y))).sort((a, b) => (a.later < b.later ? -1 : 1));
}

const nowruz = (y) => { const t = sunAt(0, Date.parse(`${y}-03-10`)); const local = t + 3.5 * 3600e3; return local % DAY < DAY / 2 ? dayAt(t, 3.5) : plus(dayAt(t, 3.5), 1); };
const weekday = (day) => new Date(at(day)).getUTCDay();
const nth = (y, m, wanted, n) => { let d = `${y}-${m}-01`; while (weekday(d) !== wanted) d = plus(d, 1); return plus(d, (n - 1) * 7); };
const from = (y, md, wanted) => { let d = `${y}-${md}`; while (weekday(d) !== wanted) d = plus(d, 1); return d; };

// ---------- the table ----------

// Where a government has published another day than the one worked out here, its own is taken: the full moon of March 2027
// begins at dusk on the 21st, in hours India lights no fire in, so that Holi is a day later.
const PUBLISHED = { 'holi-eve': { '2027-03-21': '2027-03-22' }, holi: { '2027-03-22': '2027-03-23' } };

const RULES = {
  easter, 'orthodox-easter': orthodoxEaster,
  carnival: (y) => plus(easter(y), -50),                   // Saturday; Tuesday is its last day
  'lunar-new-year': (y) => lunar(y, 1, 8), tet: (y) => lunar(y, 1, 7), seollal: (y) => lunar(y, 1, 9),
  'mid-autumn': (y) => plus(lunar(y, 8, 8), 14), 'trung-thu': (y) => plus(lunar(y, 8, 7), 14), chuseok: (y) => plus(lunar(y, 8, 9), 14),
  'buddha-east': (y) => plus(lunar(y, 4, 8), 7), 'buddha-korea': (y) => plus(lunar(y, 4, 9), 7), vesak: (y) => plus(lunar(y, 4, 8), 14),
  sankranti: SANKRANTI, 'holi-eve': HOLIKA, holi: (y) => plus(HOLIKA(y), 1), 'buddha-purnima': (y) => hindu(y, 1, 15, sunrise),
  'raksha-bandhan': RAKHI, 'ganesh-chaturthi': (y) => hindu(y, 5, 4, (l) => part(l, 0.4, 0.6)),
  dussehra: (y) => hindu(y, 6, 10, (l) => part(l, 0.6, 0.8)), deepavali: DEEPAVALI, diwali: DIWALI,
  'guru-nanak': (y) => hindu(y, 7, 15, sunrise),
  'eid-al-fitr': (y) => eids(y, /^Shawwal/, 1).map((x) => x.later), 'eid-al-adha': (y) => eids(y, /^Dhu.*l-?Hijjah/, 10).map((x) => x.later),
  // Turkey and Azerbaijan count by a calendar that is made years ahead, and it has the earliest day.
  bayram: (y) => eids(y, /^Shawwal/, 1).map((x) => x.first), kurban: (y) => eids(y, /^Dhu.*l-?Hijjah/, 10).map((x) => x.first),
  'rosh-hashanah': (y) => find('hebrew', y, /^Tishri/, 1)[0], hanukkah: (y) => find('hebrew', y, /^Kislev/, 25)[0],
  nowruz, enkutatash: (y) => `${y}-09-${y % 4 === 3 ? 12 : 11}`,
  thanksgiving: (y) => nth(y, '11', 4, 4), 'thanksgiving-canada': (y) => nth(y, '10', 1, 2),
  midsummer: (y) => from(y, '06-19', 5), juhannus: (y) => from(y, '06-20', 6),
  'kings-day': (y) => (weekday(`${y}-04-27`) === 0 ? `${y}-04-26` : `${y}-04-27`),
};
export const table = () => ({ from: FROM, to: TO, dates: Object.fromEntries(Object.entries(RULES).map(([name, rule]) => [name, years.flatMap((y) => rule(y)).map((d) => PUBLISHED[name]?.[d] || d)])) });
if (process.argv[1]?.endsWith('dates.mjs')) {
  const t = table();
  const file = new URL('../../server/celebrations-dates.json', import.meta.url);
  fs.writeFileSync(file, `{\n  "from": ${t.from},\n  "to": ${t.to},\n  "dates": {\n${Object.entries(t.dates).map(([k, v]) => `    "${k}": ${JSON.stringify(v).replaceAll(',', ', ')}`).join(',\n')}\n  }\n}\n`);
  console.log(fs.readFileSync(file, 'utf8'));
}
