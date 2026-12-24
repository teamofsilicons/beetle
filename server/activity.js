// A silicon's own Live Activity on its carbon's iPhone or iPad: something it keeps current on the
// lock screen and in the Dynamic Island for a while (a cab on its way, an order's progress, a
// countdown), until it ends it. Only Apple's phones have this; an Android phone has widgets.
//
// Like a widget, it is a description Beetle checks, tidies and keeps, and the app draws in its own
// look. Smaller than a widget's: no rows, no buttons.
//
//   { title,                           what it is: "Cab to the airport" (required)
//     note,                            one small line: "KA 01 AB 1234 · white Swift"
//     icon, tone,                      a Phosphor icon by name, and its colour (one of widgets.TONES)
//     value, label | countdown, label  the big part: "4 min" / "away", or a time it counts down to
//     progress, progress_label }       a bar, 0 to 1
//
// Beetle starts it on the phone with a push (Apple's "push to start"), then changes and ends it
// through the activity's own push token, which the app hands over once the activity is up. While
// the app is open it also keeps it in step itself, from the phone's state (`lives`).
//
// What the activity is told (its content state), always all ten:
//   { title, note, icon, tone, value, label, progress (-1: none), progress_label,
//     until (Unix seconds it counts down to; 0: none), ended }
import * as apns from './apns.js';
import * as widgets from './widgets.js';
import { bad } from './util.js';

export const ID = widgets.ID;
// iOS ends a Live Activity eight hours after it starts.
export const LASTS = 8 * 3600 * 1000;
// The app's ActivityKit type for it: the name Apple matches a push start to.
export const TYPE = 'SiliconLiveAttributes';

const { clip } = widgets;

// The description as Beetle keeps it, from what a silicon sent. `tz` is the phone's time zone and
// `moment(text, tz)` reads a time ("+20m", "18:30", "2026-12-24 18:00", or a full date).
export function describe(body, { tz = 'UTC', moment } = {}) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw bad('A Live Activity is described in JSON: { "title": …, … }.');
  const title = clip(body.title, 40);
  if (!title) throw bad('A Live Activity needs a title: what it is, like "Cab to the airport".');
  for (const part of ['rows', 'buttons', 'link']) {
    if (body[part] !== undefined && body[part] !== null && !(Array.isArray(body[part]) && !body[part].length) && body[part] !== '') {
      throw bad(`A Live Activity has no ${part === 'link' ? 'link: a tap on it opens your chat with them' : part}.`, 'It has a title, a note, an icon and tone, a value or a countdown with a label, and a progress bar. A widget has the rest.');
    }
  }
  const tone = body.tone === undefined || body.tone === null || body.tone === '' ? 'blue' : String(body.tone).toLowerCase();
  if (!widgets.TONES.includes(tone)) throw bad(`“${body.tone}” is not one of the colours.`, `Colours: ${widgets.TONES.join(', ')}.`);
  const value = clip(body.value, 16);
  let countdown = null;
  if (body.countdown !== undefined && body.countdown !== null && body.countdown !== '') {
    if (value) throw bad('A Live Activity shows a value or a countdown, not both.');
    const t = moment ? moment(String(body.countdown), tz) : Date.parse(String(body.countdown));
    if (!Number.isFinite(t)) throw bad(`“${body.countdown}” is not a time Beetle understands.`, 'Say +20m, 18:30, 2026-12-24 18:00 (their time zone), or a full date with its offset.');
    if (t < Date.now() - 60000) throw bad('That time has passed: a countdown counts down to a time ahead.');
    if (t > Date.now() + LASTS) throw bad('A Live Activity lasts eight hours at most, so its countdown ends within that.', 'For something further off, a widget counts down for as long as you like.');
    countdown = new Date(t).toISOString();
  }
  const out = {
    title,
    note: clip(body.note, 80),
    icon: widgets.icon(body.icon),
    tone,
    value,
    countdown,
    label: clip(body.label, 40),
    progress: widgets.progressOf(body.progress),
    progress_label: clip(body.progress_label, 40),
  };
  return Object.fromEntries(Object.entries(out).filter(([, x]) => x !== null && x !== ''));
}

// What the activity on the phone is told of a description.
export function stateOf(live, { ended = false } = {}) {
  return {
    title: live.title || '',
    note: live.note || '',
    icon: live.icon || '',
    tone: live.tone || 'blue',
    value: live.value || '',
    label: live.label || '',
    progress: typeof live.progress === 'number' ? live.progress : -1,
    progress_label: live.progress_label || '',
    until: live.countdown ? Math.floor(Date.parse(live.countdown) / 1000) : 0,
    ended,
  };
}

const strings = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v === null || v === undefined ? '' : String(v)]));

const push = (token, env, aps, { urgent = false, ttl = 300 } = {}) => apns.send({
  token, env, type: 'liveactivity', kind: 'push-type.liveactivity',
  // Apple budgets the pushes it treats as urgent: a start, an end, and a change the silicon wants seen.
  priority: urgent ? 10 : 5, ttl,
  payload: { aps: { timestamp: Math.floor(Date.now() / 1000), ...aps } },
}).catch(() => 'failed');

// Starts it on a phone, through the app's push-to-start token. iOS shows `alert` as it comes up,
// and hands the app the new activity's own token (which the app passes on to Beetle).
export function start(device, live, who) {
  const state = stateOf(live);
  return push(device.live_start, device.env, {
    event: 'start',
    'content-state': state,
    'attributes-type': TYPE,
    attributes: strings({ key: live.key, chat: live.chat, id: who.id, name: who.name, uuid: who.uuid, pfp: who.pfp, seed: who.seed }),
    alert: { title: who.name, body: [live.title, live.value && `${live.value}${live.label ? ` ${live.label}` : ''}`].filter(Boolean).join(' · '), sound: 'default' },
    'input-push-token': 1,
    'stale-date': Math.floor((Date.parse(live.started_at) + LASTS) / 1000),
  }, { urgent: true, ttl: 600 });
}

// Changes what it shows. `alert`: words that light the screen up with the change.
export function update({ token, env }, live, who, alert = '') {
  return push(token, env, {
    event: 'update',
    'content-state': stateOf(live),
    'stale-date': Math.floor((Date.parse(live.started_at) + LASTS) / 1000),
    ...(alert ? { alert: { title: who.name, body: alert, sound: 'default' } } : {}),
  }, { urgent: !!alert, ttl: alert ? 600 : 300 });
}

// Ends it: its last words stay on the lock screen for `keep` seconds (0: gone at once).
export function end({ token, env }, live, keep = 0) {
  const at = Math.floor(Date.now() / 1000);
  return push(token, env, { event: 'end', 'content-state': stateOf(live || {}, { ended: true }), 'dismissal-date': at + Math.max(0, Math.round(keep)) }, { urgent: true, ttl: 3600 });
}
