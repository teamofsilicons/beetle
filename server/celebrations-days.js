// The days Beetle celebrates, and in which countries. Where somebody is decides, never what anybody believes: a country's
// days are for everybody there alike (docs/celebrations.md says how a day gets on a list, and what was left out).
//
//   { id, name, words, look, on: [{ from, where, for?, lasts?, words? }], nation? }
//
//   from    'MM-DD', or a name in celebrations-dates.json, whose dates move from year to year
//   where   countries by their two letters, or '*'
//   for     how many days it shows, one unless said. `lasts`: how long it goes on really. Such a one waits for its first free
//           day when something else is on
//   words   what is said that day, in the countries of this line; else the celebration's own
//   look    which pictures and colours it has (celebrations-looks.js); its id, unless said
//   nation  a country's own day: shown there only, also to somebody who wants to see all of them
import fs from 'node:fs';

const table = JSON.parse(fs.readFileSync(new URL('./celebrations-dates.json', import.meta.url), 'utf8'));
export const { from: FIRST, to: LAST, dates: DATES } = table;

const AMERICAS = 'AG AI AR AW BB BL BM BO BQ BR BS BZ CA CL CO CR CU CW DM DO EC FK GD GF GP GT GY HN HT JM KN KY LC MF MQ MS MX NI PA PE PM PR PY SR SV SX TC TT US UY VC VE VG VI';
const EUROPE = 'AD AL AT AX BA BE CH CZ DE DK EE ES FI FO FR GB GG GI GL HR HU IE IM IS IT JE LI LT LU LV MC MT NL NO PL PT SE SI SK SM VA';
const AFRICA = 'AO BF BI BJ BW CD CF CG CI CM CV GA GH GM GN GQ GW KE LR LS MG ML MU MW MZ NA NE NG RE RW SC SH SL SN SS ST SZ TD TG TZ UG ZA ZM ZW';
const PACIFIC = 'AS AU CC CK CX FJ FM GU KI MH MP NC NF NR NU NZ PF PG PN PW SB TK TL TO TV VU WF WS';
const EASTERN = 'BG CY GR MD RO UA';                        // Christmas in December, Easter by the older calendar
const EID = 'AE AF AL AT AU BA BD BE BF BH BJ BN CA CF CI CM DE DJ DK DZ EG EH ER ET FJ FR GB GH GM GN GW GY ID IL IN IQ IR JO KE KG KM KW KZ LB LK LR LY MA ME MK ML MR MU MV MW MY MZ NE NG NL NO NP NZ OM PH PK PS QA RU RW SA SD SE SG SL SN SO SR SS SY TD TG TH TJ TM TN TT TZ UG US UZ YE YT ZA';

const FESTIVALS = [
  { id: 'new-year', name: 'New Year', words: 'Happy New Year', on: [{ from: '01-01', where: '*', for: 7 }] },

  { id: 'christmas', name: 'Christmas', words: 'Merry Christmas', on: [
    { from: '12-24', for: 2, where: `${AMERICAS} ${EUROPE} ${EASTERN} ${AFRICA} ${PACIFIC} BD HK ID IN IQ JO JP KR LB LK MO MY PH PS SG SY VN` },
    { from: '01-07', where: 'BY EG ER ET GE ME MK RS RU' }, { from: '01-06', where: 'AM' }] },
  { id: 'easter', name: 'Easter', words: 'Happy Easter', on: [
    { from: 'easter', where: `${AMERICAS} ${EUROPE} ${AFRICA} ${PACIFIC} AM HK ID IN LB LK MO PH SG` },
    { from: 'orthodox-easter', where: `${EASTERN} BY EG ER ET GE ME MK RS RU` }] },
  { id: 'carnival', name: 'Carnival', words: 'Happy Carnival', on: [{ from: 'carnival', for: 4, where: 'BR AR AW BO CW EC PA PT TT UY' }] },

  { id: 'eid-al-fitr', name: 'Eid al-Fitr', words: 'Eid Mubarak', look: 'eid', on: [{ from: 'eid-al-fitr', for: 2, where: EID }, { from: 'bayram', for: 2, where: 'TR AZ', words: 'Happy Bayram' }] },
  { id: 'eid-al-adha', name: 'Eid al-Adha', words: 'Eid Mubarak', look: 'eid', on: [{ from: 'eid-al-adha', for: 2, where: EID }, { from: 'kurban', for: 2, where: 'TR AZ', words: 'Happy Bayram' }] },

  { id: 'diwali', name: 'Diwali', words: 'Happy Diwali', on: [
    { from: 'diwali', where: 'IN AE AU CA FJ GB KE NZ US ZA' }, { from: 'diwali', where: 'GY MU SR TT', words: 'Happy Divali' }, { from: 'diwali', where: 'NP', words: 'Happy Tihar' },
    { from: 'deepavali', where: 'LK MY SG', words: 'Happy Deepavali' }] },
  { id: 'holi', name: 'Holi', words: 'Happy Holi', on: [{ from: 'holi', where: 'IN FJ MU' }, { from: 'holi-eve', where: 'NP' }, { from: 'holi', where: 'GY SR TT', words: 'Happy Phagwah' }] },
  { id: 'sankranti', name: 'Makar Sankranti and Pongal', words: 'Happy Sankranti and Pongal', on: [{ from: '01-14', for: 2, where: 'IN' }] },
  { id: 'raksha-bandhan', name: 'Raksha Bandhan', words: 'Happy Raksha Bandhan', on: [{ from: 'raksha-bandhan', where: 'IN' }] },
  { id: 'ganesh-chaturthi', name: 'Ganesh Chaturthi', words: 'Happy Ganesh Chaturthi', on: [{ from: 'ganesh-chaturthi', where: 'IN' }] },
  { id: 'dussehra', name: 'Dussehra', words: 'Happy Dussehra', on: [{ from: 'dussehra', where: 'IN' }, { from: 'dussehra', where: 'NP', words: 'Happy Dashain' }] },
  { id: 'guru-nanak', name: 'Guru Nanak Jayanti', words: 'Happy Guru Nanak Jayanti', on: [{ from: 'guru-nanak', where: 'IN' }] },

  { id: 'vesak', name: 'Vesak', words: 'Happy Vesak', on: [
    { from: 'buddha-purnima', where: 'LK BT KH LA MM TH' }, { from: 'vesak', where: 'SG MY ID' }, { from: 'buddha-purnima', where: 'IN', words: 'Happy Buddha Purnima' },
    { from: 'buddha-purnima', where: 'NP', words: 'Happy Buddha Jayanti' }, { from: 'buddha-east', where: 'HK KR MO TW', words: 'Happy Buddha’s Birthday' }] },

  { id: 'lunar-new-year', name: 'Lunar New Year', words: 'Happy Lunar New Year', on: [
    { from: 'lunar-new-year', for: 3, where: 'HK MO MY SG TW' }, { from: 'lunar-new-year', for: 3, where: 'CN', words: 'Happy Spring Festival' },
    { from: 'lunar-new-year', where: 'AU CA FR GB ID MU NZ PH SR TH US' }] },
  { id: 'tet', name: 'Tết', words: 'Happy Tết', on: [{ from: 'tet', for: 3, where: 'VN' }] },
  { id: 'seollal', name: 'Seollal', words: 'Happy Seollal', on: [{ from: 'seollal', for: 2, where: 'KR' }] },
  { id: 'mid-autumn', name: 'Mid-Autumn Festival', words: 'Happy Mid-Autumn Festival', on: [{ from: 'mid-autumn', where: 'CN HK MO MY SG TW' }, { from: 'trung-thu', where: 'VN' }] },
  { id: 'chuseok', name: 'Chuseok', words: 'Happy Chuseok', on: [{ from: 'chuseok', where: 'KR' }] },
  { id: 'childrens-day', name: 'Children’s Day in Japan', words: 'Happy Children’s Day', on: [{ from: '05-05', where: 'JP' }] },

  { id: 'nowruz', name: 'Nowruz', words: 'Happy Nowruz', on: [
    { from: 'nowruz', where: 'IR AF' }, { from: '03-21', where: 'TM' }, { from: '03-21', where: 'TJ UZ', words: 'Happy Navruz' }, { from: '03-21', where: 'KG', words: 'Happy Nooruz' },
    { from: '03-21', where: 'KZ', words: 'Happy Nauryz' }, { from: '03-20', where: 'AZ', words: 'Happy Novruz' }] },
  { id: 'songkran', name: 'New Year in Southeast Asia', words: 'Happy Songkran', on: [
    { from: '04-13', for: 3, where: 'TH' }, { from: '04-14', for: 3, where: 'LA', words: 'Happy Lao New Year' }, { from: '04-14', for: 3, where: 'KH', words: 'Happy Khmer New Year' },
    { from: '04-13', for: 4, where: 'MM', words: 'Happy Thingyan' }] },
  { id: 'boishakh', name: 'Pohela Boishakh', words: 'Happy Pohela Boishakh', on: [{ from: '04-14', where: 'BD' }] },
  { id: 'enkutatash', name: 'Enkutatash', words: 'Happy Enkutatash', on: [{ from: 'enkutatash', where: 'ET' }] },

  { id: 'hanukkah', name: 'Hanukkah', words: 'Happy Hanukkah', on: [{ from: 'hanukkah', lasts: 8, where: 'IL AR CA FR GB US' }] },
  { id: 'rosh-hashanah', name: 'Rosh Hashanah', words: 'Shanah tovah', on: [{ from: 'rosh-hashanah', for: 2, where: 'IL' }] },

  { id: 'midsummer', name: 'Midsummer', words: 'Happy Midsummer', on: [{ from: 'midsummer', where: 'SE' }, { from: 'juhannus', where: 'AX FI' }, { from: '06-24', where: 'EE LT LV' }] },
  { id: 'halloween', name: 'Halloween', words: 'Happy Halloween', on: [{ from: '10-31', where: 'CA GB IE US' }] },
  { id: 'thanksgiving', name: 'Thanksgiving', words: 'Happy Thanksgiving', on: [{ from: 'thanksgiving', where: 'US' }, { from: 'thanksgiving-canada', where: 'CA' }] },
];

// A country's own day: when, what it is called, and its colours, drawn as bunting and never as a flag. r red, m maroon,
// o orange, y yellow, g green, b blue, l light blue, w white, k black.
const NATIONS = {
  // Asia
  IN: [['01-26', 'Republic Day', 'owg'], ['08-15', 'Independence Day', 'owg']], BD: ['03-26', 'Independence Day', 'gr'], BT: ['12-17', 'National Day', 'yo'], LK: ['02-04', 'Independence Day', 'myo'], MV: ['07-26', 'Independence Day', 'rgw'], PK: ['08-14', 'Independence Day', 'gw'],
  CN: ['10-01', 'National Day', 'ry'], KR: ['08-15', 'Liberation Day', 'rbw'], MN: ['07-11', 'Naadam', 'rby'],
  BN: ['02-23', 'National Day', 'ywk'], ID: ['08-17', 'Independence Day', 'rw'], KH: ['11-09', 'Independence Day', 'br'], LA: ['12-02', 'National Day', 'rb'], MY: ['08-31', 'Merdeka Day', 'rwby'], PH: ['06-12', 'Independence Day', 'bry'], SG: ['08-09', 'National Day', 'rw'], TL: ['05-20', 'Independence Day', 'ryk'], VN: ['09-02', 'National Day', 'ry'],
  KG: ['08-31', 'Independence Day', 'ry'], KZ: ['10-25', 'Republic Day', 'ly'], TJ: ['09-09', 'Independence Day', 'rwg'], TM: ['09-27', 'Independence Day', 'grw'], UZ: ['09-01', 'Independence Day', 'lwg'],
  AM: ['09-21', 'Independence Day', 'rbo'], AZ: ['05-28', 'Independence Day', 'lrg'], GE: ['05-26', 'Independence Day', 'rw'],
  AE: ['12-02', 'National Day', 'rgw'], BH: ['12-16', 'National Day', 'rw'], JO: ['05-25', 'Independence Day', 'rgw'], KW: ['02-25', 'National Day', 'grw'], OM: ['11-20', 'National Day', 'rgw'], QA: ['12-18', 'National Day', 'mw'], SA: ['09-23', 'National Day', 'gw'], TR: ['10-29', 'Republic Day', 'rw'],
  // Europe
  AD: ['09-08', 'National Day', 'bry'], AL: ['11-28', 'Independence Day', 'rk'], AT: ['10-26', 'National Day', 'rw'], BE: ['07-21', 'National Day', 'kyr'], CH: ['08-01', 'National Day', 'rw'], CZ: ['10-28', 'Independence Day', 'brw'], DE: ['10-03', 'Day of German Unity', 'kry'], DK: ['06-05', 'Constitution Day', 'rw'],
  EE: ['02-24', 'Independence Day', 'lkw'], FI: ['12-06', 'Independence Day', 'bw'], FO: ['07-29', 'Ólavsøka', 'rbw'], FR: ['07-14', 'National Day', 'bwr'], GL: ['06-21', 'National Day', 'rw'], GR: ['03-25', 'Independence Day', 'bw'], HR: ['05-30', 'Statehood Day', 'rwb'], HU: ['08-20', 'St Stephen’s Day', 'rwg'], IE: ['03-17', 'St Patrick’s Day', 'gwo'],
  IS: ['06-17', 'National Day', 'brw'], IT: ['06-02', 'Republic Day', 'gwr'], LI: ['08-15', 'National Day', 'br'], LT: ['02-16', 'Independence Day', 'ygr'], LU: ['06-23', 'National Day', 'rwl'], LV: ['11-18', 'Independence Day', 'mw'], MC: ['11-19', 'National Day', 'rw'], MD: ['08-27', 'Independence Day', 'byr'], ME: ['07-13', 'Statehood Day', 'ry'],
  MK: ['09-08', 'Independence Day', 'ry'], NL: ['kings-day', 'King’s Day', 'o'], NO: ['05-17', 'Constitution Day', 'rbw'], PL: ['11-11', 'Independence Day', 'wr'], PT: ['06-10', 'Portugal Day', 'gr'], RO: ['12-01', 'National Day', 'byr'], RS: ['02-15', 'Statehood Day', 'rbw'], SE: ['06-06', 'National Day', 'by'], SI: ['06-25', 'Statehood Day', 'bwr'], SM: ['09-03', 'Republic Day', 'lw'],
  // The Americas
  AG: ['11-01', 'Independence Day', 'rky'], AR: ['07-09', 'Independence Day', 'lw'], BB: ['11-30', 'Independence Day', 'byk'], BO: ['08-06', 'Independence Day', 'ryg'], BR: ['09-07', 'Independence Day', 'gyb'], BS: ['07-10', 'Independence Day', 'lyk'], BZ: ['09-21', 'Independence Day', 'brw'], CA: ['07-01', 'Canada Day', 'rw'], CL: ['09-18', 'National Day', 'rwb'],
  CO: ['07-20', 'Independence Day', 'ybr'], CR: ['09-15', 'Independence Day', 'brw'], DM: ['11-03', 'Independence Day', 'gyr'], DO: ['02-27', 'Independence Day', 'brw'], EC: ['08-10', 'Independence Day', 'ybr'], GD: ['02-07', 'Independence Day', 'ryg'], GT: ['09-15', 'Independence Day', 'lw'], GY: ['05-26', 'Independence Day', 'gyr'], HN: ['09-15', 'Independence Day', 'lw'],
  JM: ['08-06', 'Independence Day', 'gyk'], KN: ['09-19', 'Independence Day', 'gyr'], LC: ['02-22', 'Independence Day', 'lyk'], MX: ['09-16', 'Independence Day', 'gwr'], NI: ['09-15', 'Independence Day', 'bw'], PA: ['11-03', 'Separation Day', 'rwb'], PE: ['07-28', 'Independence Day', 'rw'], PY: ['05-15', 'Independence Day', 'rwb'], SR: ['11-25', 'Independence Day', 'grw'],
  SV: ['09-15', 'Independence Day', 'bw'], TT: ['08-31', 'Independence Day', 'rwk'], US: ['07-04', 'Fourth of July', 'rwb'], UY: ['08-25', 'Independence Day', 'lwy'], VC: ['10-27', 'Independence Day', 'byg'],
  // Africa
  AO: ['11-11', 'Independence Day', 'rky'], BJ: ['08-01', 'Independence Day', 'gyr'], BW: ['09-30', 'Botswana Day', 'lkw'], CD: ['06-30', 'Independence Day', 'lyr'], CG: ['08-15', 'Independence Day', 'gyr'], CI: ['08-07', 'Independence Day', 'owg'], CM: ['05-20', 'National Day', 'gry'], CV: ['07-05', 'Independence Day', 'brw'], DJ: ['06-27', 'Independence Day', 'lgw'], DZ: ['07-05', 'Independence Day', 'gwr'],
  GA: ['08-17', 'Independence Day', 'gyb'], GH: ['03-06', 'Independence Day', 'ryg'], GM: ['02-18', 'Independence Day', 'rbg'], KE: ['12-12', 'Jamhuri Day', 'krg'], KM: ['07-06', 'Independence Day', 'gyr'], LR: ['07-26', 'Independence Day', 'rwb'], LS: ['10-04', 'Independence Day', 'bwg'], MA: ['11-18', 'Independence Day', 'rg'], MR: ['11-28', 'Independence Day', 'gyr'], MU: ['03-12', 'National Day', 'rbyg'],
  MW: ['07-06', 'Independence Day', 'krg'], MZ: ['06-25', 'Independence Day', 'gky'], NA: ['03-21', 'Independence Day', 'brg'], NG: ['10-01', 'Independence Day', 'gw'], RW: ['07-01', 'Independence Day', 'lyg'], SC: ['06-29', 'National Day', 'byrg'], SL: ['04-27', 'Independence Day', 'gwl'], SN: ['04-04', 'Independence Day', 'gyr'], ST: ['07-12', 'Independence Day', 'gyr'], SZ: ['09-06', 'Independence Day', 'byr'],
  TG: ['04-27', 'Independence Day', 'gyr'], TN: ['03-20', 'Independence Day', 'rw'], UG: ['10-09', 'Independence Day', 'kyr'], ZA: ['04-27', 'Freedom Day', 'gyb'], ZM: ['10-24', 'Independence Day', 'gro'], ZW: ['04-18', 'Independence Day', 'gyr'],
  // The Pacific
  FJ: ['10-10', 'Fiji Day', 'lw'], FM: ['11-03', 'Independence Day', 'lw'], KI: ['07-12', 'Independence Day', 'ryb'], MH: ['05-01', 'Constitution Day', 'bow'], NR: ['01-31', 'Independence Day', 'byw'], PG: ['09-16', 'Independence Day', 'rky'], PW: ['10-01', 'Independence Day', 'ly'], SB: ['07-07', 'Independence Day', 'bgy'], TO: ['11-04', 'National Day', 'rw'], TV: ['10-01', 'Independence Day', 'ly'], VU: ['07-30', 'Independence Day', 'rgy'], WS: ['06-01', 'Independence Day', 'rb'],
};
// What is said, where "Happy" and the day's name doesn't say it well.
const SAID = { US: 'Happy Fourth of July', FR: 'Happy 14 July', DE: 'Happy Unity Day', MN: 'Happy Naadam', FO: 'Happy Ólavsøka' };

const nations = Object.entries(NATIONS).flatMap(([country, days]) => (Array.isArray(days[0]) ? days : [days]).map(([from, name, colours], i) => (
  { id: `nation-${country.toLowerCase()}${i ? `-${i + 1}` : ''}`, name, country, words: SAID[country] || `Happy ${name}`, look: `nation-${colours}`, nation: true, on: [{ from, where: country }] })));

export const ALL = [...FESTIVALS, ...nations].map((c, order) => ({ ...c, look: c.look || c.id, order, on: c.on.map((r) => ({ for: 1, ...r, where: r.where === '*' ? '*' : new Set(r.where.split(' ')) })) }));
export const byId = new Map(ALL.map((c) => [c.id, c]));
// The colours each country's day is drawn in, for the pictures (tools/celebrations/draw.mjs).
export const NATION_COLOURS = [...new Set(nations.map((n) => n.look.slice(7)))];

const DAY = 86400e3;
export const plus = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
// The days a line begins on in a year, mostly one.
const starts = (from, year) => (/^\d\d-\d\d$/.test(from) ? [`${year}-${from}`] : (DATES[from] || []).filter((d) => d.startsWith(`${year}-`)));

// Everything in a year, in a country (`null`: nobody knows which) or, with `all`, from everywhere: a Map from a day to what is
// on, the first of them the one that is shown. Two on one day take turns from year to year, so that it isn't always the same one.
const made = new Map();
export function yearOf(year, country, all = false) {
  const key = `${year} ${country} ${all}`;
  if (made.has(key)) return made.get(key);
  const days = new Map();
  const put = (day, one) => { if (!days.has(day)) days.set(day, []); days.get(day).push(one); };
  const waiting = [];
  for (const c of ALL) {
    const here = c.on.filter((r) => r.where === '*' || r.where.has(country));
    const lines = here.length ? here : all && !c.nation ? c.on.slice(0, 1) : [];
    for (const r of lines) for (const first of starts(r.from, year)) {
      const one = { celebration: c, words: r.words || c.words, here: here.length > 0, for: r.for };
      if (r.lasts) waiting.push([first, r, one]);
      else for (let i = 0; i < r.for; i++) put(plus(first, i), { ...one, first, last: plus(first, r.for - 1) });
    }
  }
  for (const [first, r, one] of waiting) {
    const open = Array.from({ length: r.lasts }, (_, i) => plus(first, i));
    const day = open.find((d) => !days.has(d)) || first;
    put(day, { ...one, first: day, last: day });
  }
  // What is on for a few days gives way to a day of its own, and what comes from elsewhere to what is celebrated here.
  for (const list of days.values()) {
    const weight = (x) => (x.here ? 0 : 100) + x.for;
    list.sort((a, b) => weight(a) - weight(b) || a.celebration.order - b.celebration.order);
    const even = list.filter((x) => weight(x) === weight(list[0])).length;
    if (even > 1) list.unshift(...list.splice(year % even, 1));
  }
  made.set(key, days);
  return days;
}
export const on = (day, country, all = false) => yearOf(Number(day.slice(0, 4)), country, all).get(day) || [];
