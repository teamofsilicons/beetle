// What a rule on the carbon's phone or computer waits for: one condition, or several put together.
//
//   { all: [ … ] }   { any: [ … ] }   { not: … }      up to 3 deep and 12 conditions, over
//     place, near, time, bluetooth, wifi              as phone.js always had them
//     near with beside: { what, tags, within }        only those next to something: a flower shop by a river
//     { kind: 'between', from, to, days, tz }         a part of the day; one that ends before it begins runs past midnight
//     { kind: 'app', name, installed }                whether an app is there
//     { kind: 'battery', below | above }  { kind: 'charging', on }       the battery from 0 to 1
//     { kind: 'signal', name, is | above | below }    anything else the device tells of itself (phone.js, SIGNALS)
//   and `again` beside all, any or not: the minutes that pass before it may fire again.
//
// The device works it out for itself, offline too, and fires as it begins to hold. It says which kinds it can work out
// when it registers (`conditions`), and which apps its system lets it ask for (`apps_known`); a condition it could
// never tell is refused as the rule is set, saying which one and why.
import { bad } from './util.js';

const GROUPS = ['all', 'any', 'not'];
const DEEP = 3;
const MANY = 12;
export const NEW_KINDS = ['between', 'app', 'battery', 'charging', 'signal'];
export const KINDS = ['place', 'near', 'time', 'bluetooth', 'wifi', ...NEW_KINDS, 'beside', ...GROUPS];

export const groupOf = (w) => GROUPS.find((g) => w && typeof w === 'object' && w[g] !== undefined && w[g] !== null) || null;
const partsOf = (w, g = groupOf(w)) => (Array.isArray(w[g]) ? w[g] : [w[g]]);
export const leaves = (w) => (groupOf(w) ? partsOf(w).flatMap(leaves) : [w]);
export const nears = (w) => leaves(w).filter((x) => x?.kind === 'near');

// Reads a `when` as a silicon wrote it. `leaf` reads one condition, or throws saying what is wrong with it.
export function read(w, leaf) {
  let count = 0;
  const go = (x, deep) => {
    if (!x || typeof x !== 'object' || Array.isArray(x)) throw bad('Each condition is an object, like { "kind": "between", "from": "15:00", "to": "16:00" }.');
    const g = groupOf(x);
    if (!g) {
      count += 1;
      if (count > MANY) throw bad(`A rule has ${MANY} conditions at most.`);
      return leaf(x);
    }
    if (GROUPS.filter((k) => x[k] !== undefined && x[k] !== null).length > 1) throw bad('Say all, any or not, one at a time.', 'Put one inside the other: { "all": [ …, { "not": … } ] }.');
    if (deep >= DEEP) throw bad(`Conditions go ${DEEP} deep at most.`);
    const parts = partsOf(x, g);
    if (!parts.length) throw bad(`“${g}” needs at least one condition.`);
    if (g === 'not') {
      if (parts.length > 1) throw bad('“not” takes one condition.', 'For several: { "not": { "any": [ … ] } }.');
      return { not: go(parts[0], deep + 1) };
    }
    return { [g]: parts.map((p) => go(p, deep + 1)) };
  };
  const out = go(w, 0);
  if (!groupOf(out)) return out;
  // How long it stays quiet belongs to the whole of it. Being near something flickers, so that has a pause unless told.
  const said = w.again ?? nears(w).map((x) => x.again).find((x) => x !== undefined && x !== null);
  if (said !== undefined && said !== null && said !== '') {
    const again = Number(said);
    if (!(again >= 1 && again <= 10080)) throw bad('“again” is how many minutes pass before it may fire again: from 1 to 10080 (a week).');
    out.again = Math.round(again);
  } else if (nears(out).length) out.again = 180;
  for (const x of nears(out)) delete x.again;
  return out;
}

// 0.2, 20 and "20%" are all a fifth.
const share = (v) => { const n = typeof v === 'string' ? Number(v.replace(/%\s*$/, '')) : Number(v); return v === '' || v === null || !Number.isFinite(n) || n < 0 || n > 100 ? null : n > 1 || /%\s*$/.test(String(v)) ? n / 100 : n; };
const clock = (v, late = false) => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(v ?? '').trim()); return m && Number(m[2]) < 60 && (Number(m[1]) < 24 || (late && Number(m[1]) === 24 && m[2] === '00')) ? `${m[1].padStart(2, '0')}:${m[2]}` : null; };
const yes = (v, fallback) => (v === undefined || v === null || v === '' ? fallback : ['true', '1', 'yes', 'on'].includes(String(v).toLowerCase()) ? true : ['false', '0', 'no', 'off'].includes(String(v).toLowerCase()) ? false : null);
const has = (v) => v !== undefined && v !== null && v !== '';

// One of the new conditions, checked. `days` reads days, `zone` is the device's, `signals` what a device may tell
// ({ name: read }), as phone.js has them.
export function readNew(w, { days, zone, signals }) {
  const kind = w.kind;
  if (kind === 'between') {
    const [from, to] = [clock(w.from), clock(w.to, true)];
    if (!from || !to || from === to) throw bad('A part of the day is from HH:MM to HH:MM.', 'Like { "kind": "between", "from": "15:00", "to": "16:00" }.');
    return { kind, from, to, days: days(w.days), tz: zone(w.tz) };
  }
  if (kind === 'app') {
    const name = typeof w.name === 'string' ? w.name.trim().slice(0, 60) : '';
    const installed = yes(w.installed, true);
    if (!name || installed === null) throw bad('Which app? Its name, and whether it is installed.', 'Like { "kind": "app", "name": "WhatsApp", "installed": false }.');
    return { kind, name, installed };
  }
  if (kind === 'charging') {
    const on = yes(w.on, true);
    if (on === null) throw bad('“on” is true while it charges, false while it does not.');
    return { kind, on };
  }
  if (kind === 'battery') {
    const [below, above] = [has(w.below) ? share(w.below) : undefined, has(w.above) ? share(w.above) : undefined];
    if ((below === undefined && above === undefined) || below === null || above === null) throw bad('The battery below or above how much?', 'Like { "kind": "battery", "below": 20 }, in percent.');
    return { kind, ...(below !== undefined ? { below } : {}), ...(above !== undefined ? { above } : {}) };
  }
  const name = String(w.name || '').trim().toLowerCase().replace(/[ -]/g, '_');
  if (!Object.hasOwn(signals, name) || name === 'apps') throw bad(name === 'apps' ? 'For an app, say { "kind": "app", "name": …, "installed": true }.' : `No device tells “${String(w.name || '').slice(0, 40)}” of itself.`, `They may tell: ${Object.keys(signals).filter((k) => k !== 'apps').join(', ')}.`);
  if (has(w.above) || has(w.below)) {
    const out = { kind: 'signal', name };
    for (const k of ['above', 'below']) {
      if (!has(w[k])) continue;
      const n = ['battery', 'volume'].includes(name) ? share(w[k]) : Number(w[k]);
      if (n === null || !Number.isFinite(n) || typeof signals[name](n) !== 'number') throw bad(`“${name}” is not ${k} “${String(w[k]).slice(0, 40)}”.`, 'above and below take a number, for something the device tells as a number. Else use is.');
      out[k] = n;
    }
    return out;
  }
  const flags = yes(w.is, null);
  const is = [flags, typeof w.is === 'string' && w.is.trim() && Number.isFinite(Number(w.is)) ? Number(w.is) : null, w.is].map((v) => (v === null || v === undefined ? null : signals[name](v))).find((v) => v !== null);
  if (is === undefined) throw bad(`What should “${name}” be? Say is, above or below.`, 'Like { "kind": "signal", "name": "motion", "is": "walking" }.');
  return { kind: 'signal', name, is };
}

// ---------- what a device can tell ----------

// What no app on these is told, or the device has not got.
const DESK = ['altitude', 'steps', 'motion', 'orientation', 'pressure', 'light'];
const NEVER = { ios: ['light', 'screen_on', 'idle_s', 'dark'], macos: DESK, windows: DESK, android: ['idle_s', 'altitude'] };
// The kinds a device can work out. An app from before this says none, and keeps the rules it always kept.
export function kindsOf(d) {
  if (d.conditions) return new Set(d.conditions);
  if (d.apps_known) return new Set(KINDS);
  return new Set(['macos', 'windows'].includes(d.platform) ? [] : ['place', 'time', 'bluetooth', 'wifi', 'near']);
}

// The first condition this device could never tell, and why: { when, why, hint, old }, or null.
export function lacking(when, d) {
  const kinds = kindsOf(d);
  const inGroup = !!groupOf(when);
  const update = { old: true, why: 'its Beetle app is from before such conditions', hint: 'They update Beetle there, then it works.' };
  const groups = (w) => { const g = groupOf(w); return g ? [g, ...partsOf(w).flatMap(groups)] : []; };
  const group = groups(when).find((g) => !kinds.has(g));
  for (const w of leaves(when)) {
    const no = (more) => ({ when: w, ...more });
    if (!kinds.has(w.kind)) return no(d.conditions && !NEW_KINDS.includes(w.kind) ? { why: 'it can’t tell that' } : update);
    if (w.beside && !kinds.has('beside')) return no(update);
    if (w.kind === 'app' && d.apps_known && !d.apps_known.some((n) => n.toLowerCase() === w.name.toLowerCase())) {
      return no({ why: 'its system lets Beetle ask only about some apps, and that is not one of them', hint: `It can tell of: ${d.apps_known.join(', ')}.` });
    }
    if (w.kind === 'signal' && NEVER[d.platform]?.includes(w.name)) return no({ why: 'its system tells no app that' });
  }
  return inGroup && group ? { when, ...update } : null;
}

// ---------- in words ----------

const an = (what) => {
  const s = String(what);
  if (/^(a|an|the|any|some|my|our|your|their)\s/i.test(s)) return s;
  if (/^[A-Z][a-z]/.test(s)) return s;                                          // a name of its own: Starbucks
  return `${/^[A-Z]{2,}/.test(s) ? (/^[AEFHILMNORSX]/.test(s) ? 'an' : 'a') : /^[aeiou]/i.test(s) ? 'an' : 'a'} ${s}`;
};
const DAY = { mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday', sun: 'Sunday' };
const listed = (list, word) => (list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} ${word} ${list.at(-1)}`);
const onDays = (days) => (!days?.length || days.length === 7 ? '' : days.join() === 'mon,tue,wed,thu,fri' ? ' on weekdays' : days.join() === 'sat,sun' ? ' on weekends' : ` on ${listed(days.map((d) => `${DAY[d]}s`), 'and')}`);
const percent = (v) => `${Math.round(v * 100)}%`;
const LABEL = { tz: 'the time zone', locale: 'the language', battery: 'the battery', charging: 'charging', low_power: 'low power mode', wifi: 'the Wi-Fi network', network: 'the connection', os: 'the system', model: 'the model', dark: 'dark mode', screen_on: 'the screen', idle_s: 'the time it is left alone', altitude: 'the altitude', steps: 'steps today', motion: 'moving', orientation: 'held', light: 'the light', pressure: 'the air pressure', headphones: 'headphones', volume: 'the volume', dnd: 'do not disturb' };
const UNIT = { idle_s: ' seconds', altitude: ' m', pressure: ' hPa', light: ' lux' };
const MOTION = { driving: 'driving', cycling: 'cycling', running: 'running', walking: 'walking', still: 'staying still' };

function signal(w, not) {
  const label = LABEL[w.name] || w.name;
  const amount = (v) => (['battery', 'volume'].includes(w.name) ? percent(v) : `${v.toLocaleString('en-US')}${UNIT[w.name] || ''}`);
  if (w.above !== undefined || w.below !== undefined) return `${label} ${not ? 'not ' : ''}${listed([w.above !== undefined ? `above ${amount(w.above)}` : '', w.below !== undefined ? `below ${amount(w.below)}` : ''].filter(Boolean), 'and')}`;
  if (typeof w.is === 'boolean') return w.name === 'headphones' ? `headphones ${w.is !== not ? 'in use' : 'not in use'}` : `${label} ${w.is !== not ? 'on' : 'off'}`;
  if (w.name === 'motion' && MOTION[w.is]) return `${not ? 'not ' : ''}${MOTION[w.is]}`;
  return `${label} ${not ? 'not ' : ''}“${typeof w.is === 'number' ? amount(w.is) : w.is}”`;
}
// One condition. `alone`: it is all the rule waits for, so it is what happens and not how things are.
function leafSays(w, not = false, alone = false) {
  const no = not ? 'not ' : '';
  switch (w.kind) {
    case 'place': return alone ? `${w.event === 'exit' ? 'leaving' : 'arriving at'} “${w.place}”` : `${(w.event === 'exit') !== not ? 'away from' : 'at'} “${w.place}”`;
    case 'near': return `${no}near ${an(w.what)}${w.beside ? ` that is next to ${an(w.beside.what)}` : ''}`;
    case 'bluetooth': return alone ? `${w.event === 'disconnect' ? 'disconnecting from' : 'connecting to'} “${w.device}”` : `${(w.event === 'disconnect') !== not ? 'not connected to' : 'connected to'} “${w.device}”`;
    case 'wifi': return alone ? `${w.event === 'disconnect' ? 'leaving' : 'joining'} the Wi-Fi network “${w.network}”` : `${(w.event === 'disconnect') !== not ? 'not on' : 'on'} the Wi-Fi network “${w.network}”`;
    case 'time': {
      if (w.at) { let at = w.at; try { at = new Date(w.at).toLocaleString('en-GB', { timeZone: w.tz || 'UTC', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); } catch { /* as it is */ } return `${no}on ${at}`; }
      return `${no}at ${w.time}${onDays(w.days) || (alone ? ' every day' : '')}`;
    }
    case 'between': return `${no}between ${w.from} and ${w.to}${onDays(w.days)}`;
    case 'app': return `${w.name} ${w.installed !== not ? 'installed' : 'not installed'}`;
    case 'battery': return `the battery ${no}${listed([w.above !== undefined ? `above ${percent(w.above)}` : '', w.below !== undefined ? `below ${percent(w.below)}` : ''].filter(Boolean), 'and')}`;
    case 'charging': return w.on !== not ? 'charging' : 'not charging';
    case 'signal': return signal(w, not);
    default: return String(w.kind);
  }
}
function phrase(w, not = false, inside = '') {
  const g = groupOf(w);
  if (!g) return leafSays(w, not, !inside && !not);
  if (g === 'not') return phrase(partsOf(w)[0], !not, inside || 'not');
  const parts = partsOf(w);
  if (parts.length === 1) return phrase(parts[0], not, inside);
  // Not all of them is one of them not; not any of them is each of them not.
  const kind = (g === 'all') !== not ? 'all' : 'any';
  const list = parts.map((p) => phrase(p, not, kind));
  const said = kind === 'all' ? `${list.slice(0, -1).join(', ')}, and ${list.at(-1)}` : listed(list, 'or');
  return inside && inside !== 'not' && inside !== kind ? `${kind === 'any' ? 'either ' : 'both '}${said}` : said;
}
// "Near a flower shop that is next to a river and between 15:00 and 16:00"
export function says(when) {
  const s = phrase(when);
  return /^[a-z]/.test(s) ? s[0].toUpperCase() + s.slice(1) : s;
}
