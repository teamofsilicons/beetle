// How loud an account is: mute, and quiet hours. They belong to the account and hold on every device of it. What one device is
// set to stays as it is, and the quieter of the two wins (docs/organizations.md, "Notifications, for each account").
//
//   data/notify/<person>.json   { version: 1, mute, quiet }
//
//   mute    null, or { until: ISO | null, calls }      nothing shows or sounds; messages are only counted. `calls`: calls still ring
//   quiet   null, or { days: [1..7], from: "22:00", to: "07:00", tz, calls }      messages show without a sound. 1 is Monday, and a
//           day is the one the stretch begins on, so Friday's goes on into Saturday morning
import path from 'node:path';
import { config } from './config.js';
import { safe } from './records.js';
import { bad, readJson, writeJson } from './util.js';

const fileOf = (carbon) => path.join(config.dataDir, 'notify', `${safe(carbon)}.json`);
const kept = new Map();                    // a file's path -> what is in it
const stored = (carbon) => { const f = fileOf(carbon); if (!kept.has(f)) { const d = readJson(f, null); kept.set(f, { mute: d?.mute || null, quiet: d?.quiet || null }); } return kept.get(f); };

export const forgetAccount = (carbon) => kept.delete(fileOf(carbon));     // it left Beetle

const listeners = new Set();
// fn(carbon): it is louder or quieter than before.
export const watch = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };

// ---------- the clock ----------

const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;
const DAYS = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };
const clocks = new Map();
// The day of the week and the minute of the day, where they are. Null for a time zone nobody knows.
function local(tz, at) {
  try {
    if (!clocks.has(tz)) clocks.set(tz, new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }));
    const p = Object.fromEntries(clocks.get(tz).formatToParts(at).map((x) => [x.type, x.value]));
    return { day: DAYS[p.weekday], minute: Number(p.hour) * 60 + Number(p.minute) };
  } catch { return null; }
}
const minuteOf = (clock) => Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3));
// Whether these hours hold now, and for how long still, in ms.
export function within(quiet, at = Date.now()) {
  const t = quiet && local(quiet.tz, at);
  if (!t) return 0;
  const from = minuteOf(quiet.from);
  const to = minuteOf(quiet.to);
  const on = (day) => quiet.days.includes(day);
  const before = t.day === 1 ? 7 : t.day - 1;
  let left = 0;
  if (from < to) { if (on(t.day) && t.minute >= from && t.minute < to) left = to - t.minute; } else if (on(t.day) && t.minute >= from) left = 1440 - t.minute + to; else if (on(before) && t.minute < to) left = to - t.minute;
  return left * 60000 - (left ? at % 60000 : 0);
}

// ---------- asked ----------

// What holds now: { muted, quiet, rings }. `rings`: whether a call is heard.
export function now(carbon, at = Date.now()) {
  const { mute, quiet } = stored(carbon);
  const muted = !!mute && (!mute.until || Date.parse(mute.until) > at);
  const still = within(quiet, at) > 0;
  return { muted, quiet: still, rings: (!muted || mute.calls !== false) && (!still || quiet.calls === true) };
}
// Whether anything is set at all.
export const isSet = (carbon) => { const { mute, quiet } = stored(carbon); return !!(mute || quiet); };
// When what holds now ends by itself: in how many ms, or null.
export function changes(carbon, at = Date.now()) {
  const { mute, quiet } = stored(carbon);
  const ends = [mute?.until ? Date.parse(mute.until) - at : 0, within(quiet, at)].filter((x) => x > 0);
  return ends.length ? Math.min(...ends) : null;
}
export const get = (carbon, at = Date.now()) => { const { mute, quiet } = stored(carbon); return { mute: now(carbon, at).muted ? mute : null, quiet }; };
// For a list of accounts.
export const brief = (carbon, at = Date.now()) => { const n = now(carbon, at); return { muted: n.muted, muted_until: n.muted ? stored(carbon).mute.until || null : null, quiet_now: n.quiet }; };

// ---------- changed ----------

function readMute(m, at) {
  if (m === null) return null;
  if (!m || typeof m !== 'object') throw bad('Say until when it is muted, or null to hear it again.');
  const until = m.until === null || m.until === undefined ? null : Date.parse(m.until);
  if (until !== null && !(until > at)) throw bad('Say a time that is still to come.');
  return { until: until === null ? null : new Date(until).toISOString(), calls: m.calls !== false };
}
function readQuiet(q, tz) {
  if (q === null) return null;
  const zone = String(q?.tz || tz || 'UTC');
  const days = Array.isArray(q?.days) ? [...new Set(q.days.map(Number))].filter((d) => d >= 1 && d <= 7).sort() : [1, 2, 3, 4, 5, 6, 7];
  if (!q || !CLOCK.test(q.from) || !CLOCK.test(q.to) || q.from === q.to) throw bad('Quiet hours have a beginning and an end, like 22:00 and 07:00.');
  if (!days.length) throw bad('Choose at least one day.');
  if (!local(zone, Date.now())) throw bad('That time zone isn’t known here.');
  return { days, from: q.from, to: q.to, tz: zone, calls: q.calls === true };
}
// { mute?, quiet? }: what isn't named stays. `tz`: theirs, when the hours don't say one.
export function change(carbon, patch, { tz, at = Date.now() } = {}) {
  const next = { ...stored(carbon) };
  if (patch.mute !== undefined) next.mute = readMute(patch.mute, at);
  if (patch.quiet !== undefined) next.quiet = readQuiet(patch.quiet, tz);
  writeJson(fileOf(carbon), { version: 1, ...next });
  kept.set(fileOf(carbon), next);
  for (const fn of listeners) { try { fn(carbon); } catch (e) { console.error('[beetle] notifications:', e); } }
  return get(carbon, at);
}
