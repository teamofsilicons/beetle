// The carbon's devices: Beetle's app on their Android phone, iPhone, iPad, Mac or PC, and what their silicons may do there.
// A device is a phone here until its platform is macos or windows. What silicons then do on a computer (terminals,
// commands, files, the screen) is computer.js; what they read and change on a phone (calendar, contacts…) is actions.js.
//
// (Newer than what follows: a device also tells `signals` (battery, network, motion…: what its system gives an app
// without asking; SIGNAL_CAP says which of them a silicon needs a part for), the `conditions` its app can watch for, and
// `apps_known`. A computer's own parts (terminal, files, screen, control, clipboard, automation) can be allowed on that computer
// alone (`here_only`), some with a level: ask, folders or always. A rule's `when` may be composed with all, any and
// not, conditions.js; a device that can't tell one of them is refused the rule when it is set.)
//
//   data/records/phones/<carbon>.json   (<carbon> as records.safe makes it; 0600)
//     { carbon,
//       devices: { <id>: { name, platform, os, app, tz, can: { notify, location, exact_alarms, places, bluetooth },
//                          bluetooth: [ paired devices' names ], battery, charging, inside, location, push, sid,
//                          spots: [ { id, size, pin, slot } ], shows: { <spot>: <handle>/<id> }, placed,
//                          machine: which machine it is on, as its app says it (64 hex digits; nobody is ever told it),
//                          gone_at: when Google or Apple said that the app is no longer on it,
//                          seen_at, added_at, access: { <handle>: { <part>: yes | no | ask } } } },
//       contacts: { <handle>: { uuid, owner } }   other silicons using or asking about their devices
//       access:  { modes: { <what>: all | list | off }, silicons: { <handle>: { <what>: yes | no } } },
//       requests: [ { id, handle, silicon, caps, why, at, state: waiting | allowed | later | blocked,
//                     answered_at, by: phone | web, pending_phone } ],
//       places:  { <name>: { name, lat, lng, radius, set_by, at } },
//       rules:   [ { id, silicon, handle, label, when, notify, ting, once, paused, created_at, fired_at } ],
//       inbox:   [ { seq, id, kind: notify | locate | ask | photo | alarm | widget | access | setup, silicon, handle,
//                    title, text, link, chat, options, alarm, widget, caps, device, answered, at } ],
//       widgets: { <handle>/<id>: { key, id, handle, silicon, chat, ...what widgets.js describes, created_at,
//                                   updated_at, placed_at } },
//       lives:   { <handle>/<id>: { key, id, handle, silicon, chat, ...what activity.js describes, started_at,
//                                   updated_at, tokens: { <device>: { token, env } }, started: { <device>: when } } },
//       seq, presence, events: [ the last ones the phone sent ], heard: [ their ids ] }
//
// A rule's `when` is { kind: 'place', place, event: enter | exit }, { kind: 'time', at } (once, at
// that moment), { kind: 'time', time: 'HH:MM', days: [mon…sun], tz } (again and again) or
// { kind: 'bluetooth', device, event: connect | disconnect } (a paired device, by its name: the car,
// headphones), { kind: 'wifi', network, event: connect | disconnect } (a Wi-Fi network, by its
// name) or { kind: 'near', what, within, tags, again } (within walking distance of any place of a
// kind, "flower shop": the phone finds them on a map as it moves, nearby.js). The phone keeps the rules itself: a rule fires there even offline, shows its
// notification at once, and Beetle hears of it (and tells the silicon) when the phone is back online.
//
// A silicon can also put something on the phone for the carbon to answer: a question with up to
// three answers as buttons (`ask`), a request for a photo (`photo`; the carbon takes it and it comes
// into their chat as theirs), or an alarm or timer for the phone's own clock (`alarm`), set with a
// tap. The silicon hears the answer, or that they swiped it away, as a [Beetle phone] message.
//
// And a widget for the carbon's home screen (`widgets`): a description (widgets.js) the app draws,
// changed whenever the silicon likes. The carbon adds it with a tap (Android asks them first);
// taps on its buttons, and its tick boxes, reach the silicon as [Beetle phone] messages.
//
// Each Beetle widget on a home screen is a spot (a device's `spots`: its id there, its size, and
// the widget the carbon picked for it themself, `pin`, if they did; on an iPhone or iPad, `slot` too:
// which of Silicon Widget #1, #2 and #3 it is, since iOS tells two widgets of one kind and size
// apart by nothing, so each number is a widget of its own). What a spot shows (`shows`) is
// Beetle's to fill and the silicons' to change: an empty spot takes the oldest widget that shows
// nowhere on that phone, and keeps it; a silicon can put one of its own in a spot instead.
//
// And, on an iPhone or iPad only, a Live Activity of its own (`lives`; activity.js): something it
// keeps current on the lock screen and in the Dynamic Island for up to eight hours.
//
// Who may use what (`access`). What a silicon can do with the phone comes in six parts (CAPS):
// notifications, location, Bluetooth, Wi-Fi, triggers (rules) and widgets. Each part is the carbon's
// to give, silicon by silicon. What a phone gives any app without asking its owner (Wi-Fi, Bluetooth,
// triggers, widgets: OPEN) is open to all their silicons unless they say otherwise. What the phone
// itself asks them for (notifications, location) a silicon asks for too: only the silicons on its
// allow list (marked yes) may use it, and any other asks first (`beetle-interface phone request …`).
// The request shows on their phone and in Beetle on the web; allowing it puts the silicon on the list,
// "don't ask again" blocks it (marked no). The carbon can set any part to the allow list only (mode
// list), open to any silicon except blocked ones (mode all), or off for everyone (mode off). Some parts also need a setting of the phone's own (Android's location
// permission, say): the app turns those on as the carbon allows a request there, and a request
// allowed on the web leaves the phone a `setup` notice to do the same.
//
// How far a yes goes is the person's choice too, one for each silicon, part and device (choiceOf): `always`,
// `ask` (a yes with the level `ask`), `deny` (marked no), on a computer `folders`, or null while they have not
// chosen. A device whose app knows this says `can.choices: true`; without it everything is as it was before.
//   PUT  /api/phone/access/silicons/:h { from, target, choices: { <part>: always | ask | deny | null } }
//   POST /api/phone/requests/:id       { answer: always | each | deny | later, from }   (allow and never too)
//   POST /api/phone/permits/:id        { answer: always | each | once | deny | no, from }
// Before a silicon does something with a part that is `ask` or null on such a phone, the phone is asked: an item
// { kind: 'permit', id, part, choice, silicon, handle, title, text } in its inbox (through, below). `permits` keeps
// those: [ { id, handle, uuid, target, part, key, what, state: waiting | yes, at, answered_at, turn } ]. A yes is
// for that very thing, once, within ten minutes. `turns` of a device counts how often a yes was taken back
// there, so that what one yes let begin (a rule, a widget, a command) ends with it.
//
// A device's `push` is its FCM token and `sid` the sign-in it registered with: neither is ever sent
// anywhere but FCM. With them Beetle pushes what comes for the carbon while no page of theirs is
// open (new messages, calls ringing), with that sign-in, until it ends.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import * as activity from './activity.js';
import * as auth from './auth.js';
import * as chats from './chats.js';
import * as dmchat from './dmchat.js';
import * as feed from './feed.js';
import * as attention from './attention.js';
import * as working from './live.js';
import * as mutes from './mutes.js';
import * as loudness from './notify.js';
import * as push from './push.js';
import * as sealed from './sealed.js';
import * as ringing from './ringing.js';
import * as records from './records.js';
import * as silicons from './silicons.js';
import * as rights from './may.js';
import * as sup from './supervisor.js';
import * as widgets from './widgets.js';
import * as nearby from './nearby.js';
import { keyFor, worded } from './news.js';
import * as conditions from './conditions.js';
import { fits, newer } from './newer.js';
import * as guard from './trust-guard.js';
import { HttpError, bad, decoded, id, notFound, now, readJson, webLink, writeJson } from './util.js';

const dir = path.join(config.dataDir, 'records', 'phones');
fs.mkdirSync(dir, { recursive: true, mode: 0o700 });

const DEVICE = /^[\w-]{8,64}$/;
const PLACE = /^[\p{L}\p{N}][\p{L}\p{N} ._'&-]{0,39}$/u;
const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const SEEN = 60 * 86400000;              // a device not heard from in 60 days is taken to be gone, and forgotten (forgetOld)
const LIMITS = { places: 50, rules: 50, carbonRules: 200, inbox: 100, events: 50, heard: 500, notify: 20, widgets: 10, carbonWidgets: 40, widgetSets: 120, requests: 6, setups: 4, lives: 2, carbonLives: 4, liveSets: 60, permits: 3 };

// ---------- the record ----------

const fileOf = (carbon) => path.join(dir, `${records.safe(carbon)}.json`);
const blank = (carbon) => ({ carbon, devices: {}, access: { modes: {}, silicons: {} }, requests: [], places: {}, rules: [], inbox: [], seq: 0, presence: null, events: [], heard: [], widgets: {}, lives: {}, permits: [] });

export function read(carbon) {
  const r = readJson(fileOf(carbon), null);
  if (!r || typeof r !== 'object' || r.carbon !== carbon) return blank(carbon);
  const rec = { ...blank(carbon), ...r };
  if (!r.access) {
    // From before access came in parts: the silicons they have keep what they had (everything, or
    // nothing where the carbon had taken the phone from one). New silicons ask.
    for (const s of silicons.all().filter((x) => x.owner === carbon)) {
      rec.access.silicons[s.handle] = Object.fromEntries(OLD_CAPS.map((c) => [c, r.allowed?.[s.handle] === false ? 'no' : 'yes']));
    }
    delete rec.allowed;
    writeJson(fileOf(carbon), rec);
  }
  rec.access.modes ||= {};
  rec.access.silicons ||= {};
  return rec;
}

// The same record, only to look at: read again when its file changed. (A terminal's every line asks
// who may still use it.) Never changed by whoever gets it.
const peeked = new Map();                  // carbon -> { stamp, rec }
export function peek(carbon) {
  let stamp = '';
  try { const st = fs.statSync(fileOf(carbon), { bigint: true }); stamp = `${st.ino}|${st.mtimeNs}|${st.size}`; } catch { /* none yet */ }
  const was = peeked.get(carbon);
  if (was && stamp && was.stamp === stamp) return was.rec;
  const rec = read(carbon);
  peeked.set(carbon, { stamp, rec });
  return rec;
}

// Somebody has another id (people.js): their devices and what they chose for them are theirs under it. The file is the same one.
export function renamed(was, id) {
  const r = readJson(fileOf(id), null);
  if (r?.carbon === was) writeJson(fileOf(id), { ...r, carbon: id, named: r.named || was });
  for (const who of [was, id]) { peeked.delete(who); keepers.get(who)?.stop?.(); keepers.delete(who); }
}

// Read, changed and written in one go (nothing else runs in between).
function change(carbon, fn) {
  const r = read(carbon);
  const out = fn(r);
  writeJson(fileOf(carbon), r);
  return out;
}

const live = (d) => Date.now() - (Date.parse(d.seen_at) || 0) < SEEN;
// Those that are there: one whose sign-in ended, or whose app was deleted, isn't shown or asked for anything. A phone's is kept all
// the same: when it is back, what was chosen for it is there.
const devicesOf = (r) => Object.entries(r.devices).filter(([, d]) => live(d) && !d.gone_at && auth.stands(d.sid));

// Apple's phones and tablets differ from Android's in what they let an app do, and have a thing
// or two of their own: what a silicon is told says which it is talking to.
const isApple = (d) => d?.platform === 'ios';
const kindOf = (d) => {
  const name = `${d.model || ''} ${d.name || ''}`;
  if (isComputer(d)) return d.platform === 'macos' ? 'Mac' : 'Windows PC';
  if (isApple(d)) return /ipad/i.test(name) ? 'iPad' : 'iPhone';
  return /tablet|\btab\b/i.test(name) ? 'Android tablet' : 'Android phone';
};
const applesOf = (r) => devicesOf(r).filter(([, d]) => isApple(d));
// A Mac or a PC with Beetle's app: a device like the others, with parts of its own (computer.js).
export const isComputer = (d) => d?.platform === 'macos' || d?.platform === 'windows';
const allApple = (r) => { const all = devicesOf(r); return all.length > 0 && all.every(([, d]) => isApple(d)); };
// When something shows on a phone Beetle cannot wake: an Android phone looks every quarter hour, an
// iPhone when iOS lets the app (now and then), and either as soon as Beetle is opened.
const laterOn = (r) => (allApple(r) ? `when iOS next lets Beetle look on their ${appleWords(r)}, or as soon as they open Beetle` : 'when their phone next checks in (within about 15 minutes, or as soon as they open Beetle)');
// "iPhone", "iPad", "iPhone and iPad": their Apple devices, in words.
const appleWords = (r) => listed([...new Set(applesOf(r).map(([, d]) => kindOf(d)))].sort().reverse()) || 'iPhone';
const numericVersion = (v) => typeof v === 'string' && /^\d+\.\d+\.\d+$/.test(v);
const osVersion = (v) => typeof v === 'string' && /^\d+(\.\d+){0,2}$/.test(v) ? (v + '.0.0').split('.').slice(0, 3).join('.') : null;

// TestFlight builds expire. Never advertise a build under another group's invitation link.
export function availableIOS(url, release, now = Date.now()) {
  if (!url || release?.url !== url || !numericVersion(release.versionName) ||
      !Number.isSafeInteger(release.versionCode) || release.versionCode <= 0 || !osVersion(release.minOS)) return null;
  if (url.startsWith('https://testflight.apple.com/join/')) {
    if (!(Date.parse(release.expiresAt) > now)) return null;
  } else if (!url.startsWith('https://apps.apple.com/')) return null;
  return { versionName: release.versionName, versionCode: release.versionCode, minOS: release.minOS };
}

// The devices with Beetle's app, each once, the one heard from last first. Signing out and in again, or putting the
// app on anew, makes a new entry here and leaves the old one until nothing was heard of it for 60 days (SEEN): of
// those the last one counts, as it says what is on the device now.
export function appsOf(carbon) {
  const seen = new Set();
  return devicesOf(read(carbon)).reverse().map(([, d]) => ({ platform: d.platform || 'android', name: d.name, model: d.model, kind: kindOf(d), version: d.app || null, code: d.app_code || null, os: d.os || null, seen_at: d.seen_at }))
    .sort((a, b) => (b.seen_at || '').localeCompare(a.seen_at || ''))
    .filter((d) => { const one = [d.kind, d.name, d.model].join('|'); return !seen.has(one) && seen.add(one); });
}
// Whether a newer one waits for it: newer than what it has, on a system that takes it.
export const waitsFor = (d, release) => !!release && newer({ name: d.version, code: d.code }, { name: release.versionName, code: release.versionCode }) && fits(d.os, release.minOS);

// What a page on the web may say of their apps: a newer one waits. A page can't tell which of their Macs it is on, and one
// that is behind says so itself. So the page speaks only when it is sure: when all of theirs that could take the new
// one are behind. Who has which version is in Settings (versions.js, appsFor).
// `computers`: { macos, windows }, each the newest there is (versions.js).
export function appStatus(carbon, release, ios, computers = {}) {
  const all = appsOf(carbon);
  const waits = (platform, out) => {
    // An iPhone that doesn't say its system may have one TestFlight refuses: it is left out, as one that is too old.
    const theirs = out ? all.filter((d) => d.platform === platform && fits(d.os, out.minOS) && (platform !== 'ios' || osVersion(d.os))) : [];
    return theirs.length && theirs.every((d) => waitsFor(d, out)) ? out.versionName : null;
  };
  const [android, iphone, mac, windows] = [numericVersion(release?.versionName) ? waits('android', release) : null, waits('ios', ios), waits('macos', computers?.macos), waits('windows', computers?.windows)];
  return { installed: all.length > 0, ...(android ? { androidUpdate: android } : {}), ...(iphone ? { iosUpdate: iphone } : {}), ...(mac ? { macosUpdate: mac } : {}), ...(windows ? { windowsUpdate: windows } : {}) };
}
export const hasApp = (carbon) => appStatus(carbon).installed;

// The most recently seen phone's time zone: the carbon's own clock.
const zoneOf = (r) => devicesOf(r).map(([, d]) => d).sort((a, b) => (b.seen_at || '').localeCompare(a.seen_at || ''))[0]?.tz || 'UTC';

function validZone(tz) {
  try { new Intl.DateTimeFormat('en', { timeZone: tz }); return true; } catch { return false; }
}

const clip = (v, n) => (typeof v === 'string' ? v.trim().slice(0, n) : '');
const num = (v, lo, hi) => (typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi ? v : null);
const placeName = (v) => {
  const name = clip(decodedName(v), 40).toLowerCase();
  if (!PLACE.test(name)) throw bad('A place needs a short name: home, office, gym…');
  return name;
};
function decodedName(v) { try { return decodeURIComponent(String(v ?? '')); } catch { return String(v ?? ''); } }

// A stable, account-specific reference, never the app's installation id or push token. `named`: the id they had as the first of them
// was made, for somebody with another one now: what was chosen for a device goes by its reference.
const refOf = (r, id) => crypto.createHash('sha256').update(`${r.named || r.carbon}|${id}`).digest('hex').slice(0, 16);
const sourceOf = (r, id) => ({ id: refOf(r, id), name: r.devices[id].name, kind: kindOf(r.devices[id]) });
const deviceFor = (r, target) => devicesOf(r).find(([id]) => refOf(r, id) === target);
function sourceFor(r, target) {
  const found = target && deviceFor(r, target);
  return found ? sourceOf(r, found[0]) : undefined;
}
const onDevice = (item, target) => !item.target || item.target === target;
const noDevice = () => notFound('No such active device on this account. List devices with beetle-interface phone --carbon c:ID.');

// A read-only view. Writes always go through change() on the whole account.
function selected(r, target) {
  if (!target || target === r.target) return r;
  const found = deviceFor(r, target);
  if (!found) throw noDevice();
  const [id, d] = found;
  const matching = (items) => Object.fromEntries(Object.entries(items || {}).filter(([, x]) => onDevice(x, target)));
  return { ...r, target, devices: { [id]: d }, presence: d.presence || (r.presence?.device === id ? r.presence : null),
    requests: r.requests.filter((q) => onDevice(q, target)), rules: r.rules.filter((x) => onDevice(x, target)),
    events: r.events.filter((e) => e.source?.id === target), widgets: matching(r.widgets), lives: matching(r.lives) };
}

// An organization's silicon reaches the devices of people who may use it, and of nobody else.
const isFor = (spec, carbon) => !rights.isOrg(spec.owner) || !!rights.why({ id: carbon }, spec);
function eligible(r, spec) {
  if (!spec) return false;
  if (spec.owner === r.carbon) return true;
  if (!isFor(spec, r.carbon)) return false;
  const contact = r.contacts?.[spec.handle];
  return !!contact && contact.uuid === spec.uuid && contact.owner === spec.owner;
}

const denied = () => new HttpError(403, 'phone_not_allowed', 'This silicon does not have access to that phone.');

// An unscoped command must never bypass a block on one of the owner's devices. (What was allowed on a
// computer says nothing of their phones.)
const needsDevice = (r, spec) => r.carbon !== spec.owner || devicesOf(r).some(([, d]) => !isComputer(d) && (d.off || Object.keys(d.access?.[spec.handle] || {}).length));

// A command for "their phone" that names no device means their phones, not their computers, while
// they have a phone. A read-only view, like selected().
function handheld(r) {
  if (r.target) return r;
  const phones = devicesOf(r).filter(([, d]) => !isComputer(d));
  return phones.length && phones.length < devicesOf(r).length ? { ...r, devices: Object.fromEntries(phones) } : r;
}

// Only phone and computer routes accept a different account. No DM or invitation is needed.
// `computer`: one of their computers is meant, and always one in particular.
export function select(spec, carbon = spec.owner, target, listing = false, computer = false) {
  if (rights.isOrg(carbon)) throw bad(`Whose ${computer ? 'computer' : 'phone'}?`, 'Add --carbon c:ID. You belong to an organization, and every person has their own.');
  if (carbon !== spec.owner && (typeof carbon !== 'string' || !/^c:[\w.-]{1,78}$/.test(carbon))) throw bad('Use a Beetle account ID such as c:ana.');
  guard.refuseSilicon(spec, carbon);
  const r = read(carbon);
  const phones = computer ? devicesOf(r).filter(([, d]) => isComputer(d)) : devicesOf(handheld(r));
  if (target !== undefined && !deviceFor(r, target)) throw noDevice();
  if (listing && !target) return { carbon };
  if (computer) {
    if (target && !isComputer(deviceFor(r, target)[1])) throw bad('That device is not a computer.', `Their computers: beetle-interface computer --carbon ${carbon}`);
    if (!phones.length) throw new HttpError(409, 'no_computer', `${carbon} has no Mac or PC with Beetle on it.`, 'They get Beetle for their computer at /get on this Beetle, and sign in there.');
  }
  if (phones.length && (computer || needsDevice(r, spec))) {
    if (!target) {
      if (phones.length > 1) throw bad('Which device?', `Run beetle-interface ${computer ? 'computer' : 'phone'} --carbon ${carbon}, then add --device ID.`);
      target = refOf(r, phones[0][0]);
    }
    if (!eligible(r, spec)) {
      if (r.contacts?.[spec.handle] || !isFor(spec, carbon)) throw denied();
      change(carbon, (rec) => {
        rec.contacts ||= {};
        rec.contacts[spec.handle] = { uuid: spec.uuid, owner: spec.owner };
      });
    }
  }
  return { carbon, target };
}

const chatFor = (spec, r) => rights.why({ id: r.carbon }, spec)
  ? `s:${spec.handle}` : `c:${[r.carbon, spec.id].sort().join('::')}`;

// "their phone", or the computer by its name, in what a silicon is told.
const theirs = (source) => (source && ['Mac', 'Windows PC'].includes(source.kind) ? source.name : 'their phone');
const groupOf = (r) => (r.target && isComputer(Object.values(r.devices)[0]) ? 'computer' : 'phone');

// ---------- who may use what ----------

// `about`: what a silicon can do with it, as a sentence without its full stop: an app may go on after it. Only what is true
// of every device (docs/sensitive-words.md, section 5).
export const CAPS = [
  { id: 'notify', label: 'Notifications', about: 'It can notify you, ask you things, and offer alarms and timers' },
  { id: 'location', label: 'Location', about: 'It can see where you are, and the places you saved' },
  { id: 'bluetooth', label: 'Bluetooth', about: 'It can see which devices are paired with your phone' },
  { id: 'wifi', label: 'Wi-Fi', about: 'It can see which Wi-Fi your phone is on' },
  { id: 'triggers', label: 'Triggers', about: 'It can remind you, or be told, at a time, at a place or when a device connects' },
  { id: 'widgets', label: 'Widgets', about: 'It can put widgets on your home screen' },
  // Below, each is off until allowed, silicon by silicon, and only on a device whose app offers it.
  { id: 'sensors', label: 'Sensors', about: 'It can see your steps and movement, and the light, air pressure and height around you' },
  { id: 'apps', label: 'Installed apps', about: 'It can see which apps you have, not what’s in them' },
  { id: 'calendar', label: 'Calendar', about: 'It can see, add, change and delete your events' },
  { id: 'reminders', label: 'Reminders', about: 'It can see, add, change and delete your reminders' },
  { id: 'contacts', label: 'Contacts', about: 'It can see the people in your contacts' },
  { id: 'health', label: 'Health', about: 'It can see your steps, sleep, workouts and heart rate. It can’t change them' },
  { id: 'photos', label: 'Photos', about: 'It can see the photos you pick, and no others' },
  { id: 'media', label: 'Media', about: 'It can see what’s playing, play or pause it, and change the volume' },
  { id: 'device', label: 'Device settings', about: 'It can turn on the torch, and change the volume, the ringer, do not disturb and the brightness' },
  { id: 'clipboard', label: 'Clipboard', about: 'It can see what you copied last, and copy something for you' },
  { id: 'terminal', label: 'Terminal', about: 'It can run commands on this computer, as if you typed them' },
  { id: 'files', label: 'Files', about: 'It can read and change files on this computer' },
  { id: 'control', label: 'Control apps', about: 'It can see other apps and use them for you' },
  { id: 'screen', label: 'Screen', about: 'It can take a picture of everything on your screen' },
  { id: 'automation', label: 'Automation', about: 'It can run Shortcuts and scripts that reach into other apps' },
];
const CAP_IDS = CAPS.map((c) => c.id);
const BASE = ['notify', 'location', 'bluetooth', 'wifi', 'triggers', 'widgets'];   // the parts every phone has
const OLD_CAPS = BASE.filter((c) => c !== 'wifi');            // what a silicon could do before Wi-Fi
export const labelOf = (cap) => CAPS.find((c) => c.id === cap)?.label || cap;
const ALIASES = { notifications: 'notify', notification: 'notify', 'wi-fi': 'wifi', rules: 'triggers', trigger: 'triggers', widget: 'widgets', gps: 'location', places: 'location', sensor: 'sensors', app: 'apps', contact: 'contacts', photo: 'photos', terminals: 'terminal', shell: 'terminal', file: 'files', accessibility: 'control', screenshot: 'screen', shortcuts: 'automation', applescript: 'automation' };

// What a computer has and a phone has not.
const COMPUTER_ONLY = new Set(['terminal', 'files', 'control', 'screen', 'automation']);
// What can only be allowed at the computer itself: whoever gets into the carbon's Beetle on the web,
// or a page that fools them there, must not be able to open their computer to a silicon.
const ONLY_THERE = new Set([...COMPUTER_ONLY, 'clipboard']);
const onlyThere = (d, cap) => (d ? isComputer(d) && ONLY_THERE.has(cap) : COMPUTER_ONLY.has(cap));
// A Mac has no files of its own to ask for: commands reach them.
const byCommand = (r, lacks) => lacks.includes('files') && devicesOf(r).some(([, d]) => isComputer(d) && offers(d, 'terminal')) ? ' Commands reach the files there: beetle-interface computer run.' : '';
const isNew = (cap) => !BASE.includes(cap);
// Whether a device has this part at all: every phone has the first six (an iPhone lets no app see
// Bluetooth), and the rest are there when its app says so in `can`.
const offers = (d, cap) => (isNew(cap) || isComputer(d) ? Object.hasOwn(d.can || {}, cap) || (isComputer(d) && cap === 'triggers' && Object.hasOwn(d.can || {}, 'notify')) : !(cap === 'bluetooth' && isApple(d)));
// The parts worth showing: those some device in this view has.
function capsOf(r) {
  const all = devicesOf(r);
  if (!all.length) return CAPS.filter((c) => !isNew(c.id));
  const phone = all.some(([, d]) => !isComputer(d));
  return CAPS.filter((c) => (phone && !isNew(c.id)) || all.some(([, d]) => offers(d, c.id)));
}

// "Location", "Location and Triggers", "Location, Bluetooth and Triggers"
const listed = (words) => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`);
const capWords = (caps) => listed(caps.map(labelOf));

// What a phone gives any app without asking its owner: open to all of the carbon's silicons until
// they say otherwise. Notifications and location, which the phone asks them for, are asked for here too.
const OPEN = new Set(['bluetooth', 'wifi', 'triggers', 'widgets']);
// Show Home defaults as individual grants. Everyone must be an explicit choice.
const modeOf = (r, cap) => r.access.modes[cap] ?? 'list';
function markOf(r, handle, cap) {
  const global = r.access.silicons[handle]?.[cap];
  if (global === 'no') return 'no';
  const d = r.target ? Object.values(r.devices)[0] : null;
  const own = d?.access?.[handle]?.[cap];
  if (onlyThere(d, cap)) return own || 'ask';          // what was allowed anywhere else does not count
  const v = own || global;
  if (v) return v;
  return !r.access.modes[cap] && OPEN.has(cap) && specFor(r, handle)?.owner === r.carbon ? 'yes' : 'ask';
}
// Everything on a device can be turned off in one press (`off`), and on again as it was.
const isOff = (r) => { const all = devicesOf(r); return all.length > 0 && all.every(([, d]) => d.off); };
const closedTo = (r, handle, cap) => isOff(r) || modeOf(r, cap) === 'off' || markOf(r, handle, cap) === 'no';

// Reuse the same spec across capability checks within one read.
const specs = Symbol('phone specs');
function specFor(r, handle) {
  const cache = r[specs] ||= new Map();
  if (!cache.has(handle)) cache.set(handle, records.spec(handle));
  return cache.get(handle);
}

// What the carbon chose for this silicon and this part: 'always', 'ask', 'folders', 'deny', or null while they have
// not chosen. The one place that says so. (Everything off, on the device or for the part, wins over it: may.)
const deviceOf = (r) => (r.target ? Object.values(r.devices)[0] : null);
export function choiceOf(r, handle, cap) {
  const mark = markOf(r, handle, cap);
  if (mark === 'no') return 'deny';
  const d = deviceOf(r);
  // Open to every silicon: never the parts that are allowed one by one, at the computer.
  if (mark !== 'yes' && (modeOf(r, cap) !== 'all' || onlyThere(d, cap))) return null;
  if (onlyThere(d, cap)) return levelOf(d, handle, cap).level;
  const set = d?.access?.[handle]?.[cap] ? d.levels?.[handle]?.[cap] : r.access.levels?.[handle]?.[cap];
  return set?.level || 'always';
}
const choicesOf = (r, handle) => Object.fromEntries(capsOf(r).map((c) => [c.id, choiceOf(r, handle, c.id)]));
// Whether a device's app knows of choices, and whether it is a phone, which then asks before each thing.
export const knowsChoices = (d) => d?.can?.choices === true;
// A computer says so for itself (`can.permits`): it asks about the parts that phones have too. What only it may allow, it asks about with the job.
const canPermit = (d) => knowsChoices(d) && (!isComputer(d) || d.can?.permits === true);

export function may(r, handle, cap) {
  if (closedTo(r, handle, cap) || !eligible(r, specFor(r, handle))) return false;
  const choice = choiceOf(r, handle, cap);
  // To be asked each time, where nothing can ask: not allowed, rather than allowed unasked.
  if (choice === 'ask' && !onlyThere(deviceOf(r), cap)) return devicesOf(r).some(([, d]) => canPermit(d));
  return choice !== null;
}
// What it may read in passing, with nobody asked.
const free = (r, handle, cap) => may(r, handle, cap) && choiceOf(r, handle, cap) !== 'ask';

// A yes to one thing, while nothing is chosen for the part: it holds for what began with it, until the carbon
// takes the part back (`turn`: turnOf when they said yes).
export const turnOf = (d, handle, cap) => d?.turns?.[handle]?.[cap] || 0;
export function holds(r, handle, cap, turn) {
  if (may(r, handle, cap)) return true;
  const d = deviceOf(r);
  return turn !== undefined && turn !== null && firstUse(r, handle, cap) && turn === turnOf(d, handle, cap);
}
// Nothing is chosen, and the carbon's own silicon may bring the choice up by wanting something, on this device.
export function firstUse(r, handle, cap) {
  return knowsChoices(deviceOf(r)) && choiceOf(r, handle, cap) === null && !closedTo(r, handle, cap) && specFor(r, handle)?.owner === r.carbon;
}
const keepsGoing = (r, thing, cap) => holds(r, thing.handle, cap, thing.given?.[cap]);
// The parts some news tells of, each with the yes it came from (deliver's `needs`).
export const needing = (caps, given) => caps.map((c) => (given?.[c] === undefined ? c : { cap: c, turn: given[c] }));

// What a rule needs: triggers, and what it fires on.
const RULE_CAP = { place: 'location', near: 'location', bluetooth: 'bluetooth', wifi: 'wifi', app: 'apps' };
const capsOfWhen = (w) => [...new Set(conditions.leaves(w || {}).map((x) => (x.kind === 'signal' ? SIGNAL_CAP[x.name] : RULE_CAP[x.kind])).filter(Boolean))];
const ruleMay = (r, rule) => ['triggers', ...capsOfWhen(rule.when)].every((c) => keepsGoing(r, rule, c));
// A rule this device can keep: an app from before a kind of condition would only show it wrongly, or fire
// it when it should not.
const keeps = (d, rule) => !conditions.lacking(rule.when, d) && !(conditions.nears(rule.when).length && !d.spots);
// A rule as people and silicons read it: what it waits for, in words, and whose it is.
const ruleShown = (x, spec) => ({ ...x, says: conditions.says(x.when), title: x.label || x.notify?.title || x.notify?.text || conditions.says(x.when), ...(spec ? { who: whoOf(spec) } : {}) });

// The phone's own setting a part needs (what the app says it `can`), where it needs one.
const SETTING = {
  notify: (can) => can.notify === true,
  location: (can) => can.location === 'always',
  bluetooth: (can) => can.bluetooth === true,
  wifi: (can) => can.wifi === true,
};
// The rest say it themselves: `can` has true once the system lets the app, false before it asked,
// "denied" when they said no to it there.
for (const c of CAP_IDS) if (isNew(c)) SETTING[c] = (can) => can[c] === true;
// An iPhone has no setting that lets an app see Bluetooth connections: there is nothing to turn on.
const settable = (d, cap) => offers(d, cap);
// Whether any of their phones has it on (null: nothing to turn on).
function onPhone(r, cap) {
  if (!SETTING[cap]) return null;
  const all = devicesOf(r);
  if (!all.length) return false;
  const can = all.filter(([, d]) => settable(d, cap));
  return can.length ? can.some(([, d]) => SETTING[cap](d.can || {})) : null;
}
const offOnPhone = (r, caps) => caps.filter((c) => onPhone(r, c) === false);
// One device's own setting for a part: on, ask (not asked yet), denied (they said no in the system's
// settings), or null where there is nothing to turn on.
const settingOf = (d, cap) => (!SETTING[cap] ? null : SETTING[cap](d.can || {}) ? 'on' : d.can?.[cap] === 'denied' ? 'denied' : 'ask');

// What a silicon asks for, as the carbon is asked: "Pebble would like to use your calendar" and under it "On Pixel. Pebble says: “To
// plan your week.”". Its reason is in its own words, and in quotation marks: Beetle doesn't vouch for it. `says` is all of it as one
// text, for apps from before there were two.
const TO = {
  notify: 'notify you', location: 'see your location', bluetooth: 'see your Bluetooth devices', wifi: 'see your Wi-Fi network', triggers: 'set triggers', widgets: 'make widgets',
  sensors: 'read the sensors', apps: 'see which apps you have', calendar: 'use your calendar', reminders: 'use your reminders', contacts: 'see your contacts', health: 'read your health data',
  photos: 'see photos you pick', media: 'control what is playing', device: 'change device settings', clipboard: 'use the clipboard',
  terminal: 'use the terminal', files: 'read and write files', control: 'see and use your apps', screen: 'take pictures of the screen', automation: 'run automations',
};
function askedFor(r, q) {
  const spec = specFor(r, q.handle);
  // Somebody else's goes by its id, which nobody can make up.
  const known = spec && (spec.owner === r.carbon || (rights.isOrg(spec.owner) && isFor(spec, r.carbon)));
  const name = (known && q.silicon?.name) || q.silicon?.id || q.handle;
  const where = sourceFor(r, q.target)?.name || 'your phone';
  const wants = listed(q.caps.map((c) => TO[c] || labelOf(c)));
  const why = quoted(q.why);
  const rest = [why && `${name} says: ${why}`, spec && spec.owner !== r.carbon && `It belongs to ${rights.nameOfHome(spec.owner)}.`].filter(Boolean).join(' ');
  const whole = `${name} would like to ${wants} on ${where}`;
  return {
    title: q.caps.length > 1 ? `${name} would like to use a few things on ${where}` : `${name} would like to ${wants}`,
    text: [q.caps.length > 1 ? '' : `On ${where}.`, rest].filter(Boolean).join(' '), whole, says: [`${whole}.`, rest].filter(Boolean).join(' '),
  };
}
function quoted(why) {
  const text = String(why || '').trim().replace(/^[“"]+|[”"]+$/g, '').trim();
  return text && `“${text[0].toUpperCase()}${text.slice(1)}${/[.!?…]$/.test(text) ? '' : '.'}”`;
}

const WAITS = 14 * 86400000;             // a request nobody answered in two weeks is over
const waitingOf = (r) => r.requests.filter((q) => q.state === 'waiting' && Date.now() - Date.parse(q.at) < WAITS && (!q.target || deviceFor(r, q.target)));

// After the carbon changed who may use what: a request waits only for what is still open to ask.
function settle(r) {
  for (const q of waitingOf(r)) {
    const view = selected(r, q.target);
    const left = q.caps.filter((c) => !may(view, q.handle, c) && !closedTo(view, q.handle, c));
    if (left.length === q.caps.length) continue;
    if (left.length) q.caps = left;
    else Object.assign(q, { state: q.caps.some((c) => may(view, q.handle, c)) ? 'allowed' : 'blocked', answered_at: now(), by: 'settings' });
  }
}

// ---------- what the app reads ----------

const available = (r) => new Map(silicons.all().filter((s) => eligible(r, s)).map((s) => [s.handle, s]));

function siliconsOf(mine, r) {
  const caps = capsOf(r).map((c) => c.id);
  const d = r.target && Object.values(r.devices)[0];
  return [...mine.values()].map((s) => ({
    handle: s.handle, id: s.id, name: s.displayName || s.id, uuid: s.uuid || null, ...silicons.faceOf(s),
    allowed: caps.some((c) => may(r, s.handle, c)),
    access: Object.fromEntries(caps.map((c) => [c, markOf(r, s.handle, c)])),
    choices: choicesOf(r, s.handle),
    // How far each part goes on this computer (levelOf).
    ...(isComputer(d) ? { levels: levelsOf(d, s.handle) } : {}),
  }));
}

// `session`: the phone asking, so `push` says whether pushes reach a phone of its kind.
export function stateFor(carbon, session = null, deviceId = null) {
  const all = read(carbon);
  // Told by its own id. Apps that leave it out are known by their sign-in: an answer about no device in
  // particular says "ask" for what a computer was allowed, and its app would take that away again.
  const id = deviceId || (session && devicesOf(all).find(([, d]) => d.sid === session.sid)?.[0]);
  const asking = id && Object.hasOwn(all.devices, id) && all.devices[id];
  const r = asking ? selected(all, refOf(all, id)) : all;
  const mine = available(r);
  r[specs] = mine;
  return {
    devices: devicesOf(all).map(([key, d]) => {
      const view = selected(all, refOf(all, key));
      if (view !== all) view[specs] = mine;              // the same silicons: not read from disk again for each device
      return { ...sourceOf(all, key), access: d.access || {},
        // How each silicon stands with each part on this very device, all said and done.
        marks: Object.fromEntries([...mine.keys()].map((h) => [h, Object.fromEntries(capsOf(view).map((c) => [c.id, markOf(view, h, c.id)]))])),
        choices: Object.fromEntries([...mine.keys()].map((h) => [h, choicesOf(view, h)])), knows_choices: knowsChoices(d), can_ask: canPermit(d),
        platform: d.platform, computer: isComputer(d), this: key === id,
        off: d.off === true, online: onlineNow(carbon, key), seen_at: d.seen_at, battery: d.battery ?? null, charging: d.charging ?? null,
        // What this device has, and for each part whether the system lets the app: on, ask (it was
        // not asked yet), denied (they said no in the system's settings) or null (nothing to turn on).
        caps: Object.fromEntries(capsOf(view).filter((c) => offers(d, c.id)).map((c) => [c.id, settingOf(d, c.id)])),
        ...(isComputer(d) ? { levels: d.levels || {}, phone_asks: d.phone_asks === true } : {}) };
    }),
    places: Object.values(r.places),
    // Only the rules of silicons that may set them, and that this device can keep: it fires no others.
    rules: r.rules.filter((x) => (!x.target || deviceFor(all, x.target)) && ruleMay(x.target ? selected(all, x.target) : r, x) && (!asking || keeps(asking, x))).map((x) => ruleShown(x, mine.get(x.handle))),
    silicons: siliconsOf(mine, r), widgets: widgetsFor(r, mine), lives: livesFor(r, mine), push: push.enabled(asking?.platform),
    attention: { phone: r.attention === 'always' ? 'always' : 'waits' },
    installed: devicesOf(r).length > 0,
    // `here_only`: the part can only be allowed at the computer itself.
    caps: capsOf(r).map((c) => ({ ...c, mode: modeOf(r, c.id), default: 'list', on_phone: onPhone(r, c.id), ...(COMPUTER_ONLY.has(c.id) ? { here_only: true } : {}) })),
    // The parts of all their devices, this one's or not: what another device's page lists.
    all_caps: capsOf(all).map((c) => ({ ...c, mode: modeOf(all, c.id), ...(COMPUTER_ONLY.has(c.id) ? { here_only: true } : {}) })),
    // What each Beetle widget on this phone's home screen shows: { <spot>: <handle>/<id> }.
    spots: showsFor(r, id),
    // A request waits only while something it asks for is still not theirs to use.
    requests: waitingOf(r).filter((q) => mine.has(q.handle) && q.caps.some((c) => !may(selected(r, q.target), q.handle, c)))
      .map((q) => ({ q, asked: askedFor(r, q) })).map(({ q, asked }) => ({ id: q.id, handle: q.handle, source: sourceFor(r, q.target), silicon: whoOf(mine.get(q.handle)), caps: q.caps, why: q.why || '', at: q.at,
        title: asked.title, text: asked.text, says: asked.says, ...(q.levels ? { levels: q.levels } : {}),
        // Not from here: only the computer itself can allow these.
        only_there: q.caps.filter((c) => onlyThere(q.target ? deviceFor(r, q.target)?.[1] : null, c)) })),
  };
}

// The widgets the carbon's silicons made, as the app draws them: only those of silicons still theirs,
// and still allowed widgets; with each silicon's face as it is now.
function widgetsFor(r, mine = available(r)) {
  return Object.values(r.widgets || {})
    .filter((w) => mine.has(w.handle) && keepsGoing(r, w, 'widgets'))
    .sort((a, b) => (a.created_at || '').localeCompare(b.created_at || ''))
    .map(({ placed_at, created_at, given, ...w }) => ({ ...w, silicon: whoOf(mine.get(w.handle)) }));
}

// ---------- the carbon's phone, as the app registers it ----------

// What a device tells of itself without asking its owner, or with a part they allowed (`signals`).
// Each is one value; `apps` the names of the apps installed. A null or a missing one is not known.
const flag = (v) => (typeof v === 'boolean' ? v : null);
const words = (n) => (v) => clip(v, n) || null;
const between = (lo, hi) => (v) => num(v, lo, hi);
const SIGNALS = {
  tz: (v) => (typeof v === 'string' && v.length < 64 && validZone(v) ? v : null), locale: words(35), battery: between(0, 1), charging: flag, low_power: flag,
  wifi: words(60), network: words(20), os: words(20), model: words(40), dark: flag, screen_on: flag, idle_s: between(0, 1e8),
  altitude: between(-500, 20000), steps: between(0, 1e7), motion: words(20), orientation: words(20), light: between(0, 2e5), pressure: between(0, 2000),
  headphones: (v) => flag(v) ?? words(60)(v), volume: between(0, 1), dnd: flag,
  apps: (v) => (Array.isArray(v) ? [...new Set(v.map((x) => clip(typeof x === 'string' ? x : x?.name, 60)).filter(Boolean))].slice(0, 2000) : null),
};
// The part a signal needs. The rest any silicon allowed something on that device may read.
const SIGNAL_CAP = { wifi: 'wifi', altitude: 'sensors', steps: 'sensors', motion: 'sensors', orientation: 'sensors', light: 'sensors', pressure: 'sensors', apps: 'apps' };
// The conditions of a rule a device can work out for itself, and the apps its system lets it ask for (conditions.js).
const namesFrom = (v, n) => (Array.isArray(v) ? [...new Set(v.map((x) => clip(x, 60)).filter(Boolean))].slice(0, n) : null);
function knowsFrom(body) {
  const kinds = namesFrom(body.conditions, 40)?.filter((k) => conditions.KINDS.includes(k));
  const apps = namesFrom(body.apps_known, 500);
  return { conditions: kinds || null, apps_known: apps };
}
function signalsFrom(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  return Object.fromEntries(Object.entries(SIGNALS).map(([k, read]) => [k, read(v[k])]).filter(([, x]) => x !== null));
}

const PLATFORMS = ['android', 'ios', 'macos', 'windows'];

// A computer names in `can` each part it has: true once the system lets Beetle, false before it was
// asked, "denied" after they said no to it there. The parts phones got since work the same way.
const answerOf = (v) => (v === true || v === 'denied' ? v : v === false || v === 'ask' ? false : typeof v === 'string' ? true : null);
function computerOf(body, can, signals) {
  return {
    name: clip(body.name, 60) || (body.platform === 'macos' ? 'Mac' : 'PC'),
    platform: body.platform,
    os: clip(body.os, 40),
    ...(clip(body.model, 60) ? { model: clip(body.model, 60) } : {}),
    app: clip(body.app, 20),
    app_code: Number.isSafeInteger(body.app_code) && body.app_code > 0 ? body.app_code : null,
    tz: signals?.tz ?? SIGNALS.tz(body.tz),
    can: Object.fromEntries(CAP_IDS.filter((c) => Object.hasOwn(can, c)).map((c) => [c, c === 'location' ? (['off', 'foreground', 'always'].includes(can[c]) ? can[c] : 'off') : answerOf(can[c])]).filter(([, v]) => v !== null).concat(can.choices === true ? [['choices', true], ...(can.permits === true ? [['permits', true]] : [])] : []).concat(can.orgs === true ? [['orgs', true]] : [])),
    wifi: can.wifi === true ? clip(body.wifi, 60) || null : null,
    battery: num(body.battery, 0, 1) ?? signals?.battery ?? null,
    charging: flag(body.charging) ?? signals?.charging ?? null,
    push: null,
    // Their home folder (what ~ means in a folder a silicon names), and whether a silicon's command
    // that waits for a tap may be answered on their phone too.
    ...(clip(body.home, 400) ? { home: clip(body.home, 400) } : {}),
    ...(typeof body.phone_asks === 'boolean' ? { phone_asks: body.phone_asks } : {}),
    ...knowsFrom(body),
    ...(signals ? { signals } : {}),
  };
}

function device(body) {
  const can = body.can && typeof body.can === 'object' ? body.can : {};
  const signals = signalsFrom(body.signals);
  if (body.platform === 'macos' || body.platform === 'windows') return computerOf(body, can, signals);
  const inside = Array.isArray(body.inside) ? body.inside.filter((p) => typeof p === 'string').slice(0, 50) : null;
  const paired = Array.isArray(body.bluetooth) ? [...new Set(body.bluetooth.map((n) => clip(n, 60)).filter(Boolean))].slice(0, 30) : null;
  // The silicons' widgets on this phone's home screen, by key (<handle>/<id>).
  const ios = body.platform === 'ios';
  // An iPhone's tokens are Apple's: hex, one for notifications, one for calls (VoIP), one for its widgets,
  // one to start a silicon's Live Activity with.
  const apple = (t) => (ios && typeof t === 'string' && /^[0-9a-f]{64,400}$/i.test(t) ? t.toLowerCase() : null);
  const placed = Array.isArray(body.placed) ? [...new Set(body.placed.filter((k) => typeof k === 'string' && k.length <= 80 && k.includes('/')))].slice(0, 50) : null;
  const spots = spotsOf(body.spots);
  return {
    name: clip(body.name, 60) || 'Phone',
    platform: PLATFORMS.includes(body.platform) ? body.platform : 'android',
    os: clip(body.os, 20),
    ...(clip(body.model, 40) ? { model: clip(body.model, 40) } : {}),
    app: clip(body.app, 20),
    app_code: Number.isSafeInteger(body.app_code) && body.app_code > 0 ? body.app_code : null,
    tz: typeof body.tz === 'string' && body.tz.length < 64 && validZone(body.tz) ? body.tz : null,
    can: { notify: can.notify === true, location: ['off', 'foreground', 'always'].includes(can.location) ? can.location : 'off', exact_alarms: can.exact_alarms === true, places: can.places !== false, bluetooth: can.bluetooth === true, wifi: can.wifi === true, ...(ios ? { live: can.live === true } : {}),
      ...Object.fromEntries(CAP_IDS.filter((c) => isNew(c) && !COMPUTER_ONLY.has(c) && Object.hasOwn(can, c)).map((c) => [c, answerOf(can[c])]).filter(([, v]) => v !== null)), ...(can.choices === true ? { choices: true, ...(can.permits === true ? { permits: true } : {}) } : {}), ...(can.orgs === true ? { orgs: true } : {}) },
    // The Wi-Fi network it is on, only while it lets Beetle see that.
    wifi: can.wifi === true ? clip(body.wifi, 60) || null : null,
    battery: num(body.battery, 0, 1) ?? signals?.battery ?? null,
    charging: flag(body.charging) ?? signals?.charging ?? null,
    ...(signals ? { signals } : {}),
    // Its app shows a push marked `quiet` without a sound (attention.js): an older one always sounds.
    hushes: body.hushes === true,
    // What its app opens the words in a push with (sealed.js). Nothing Beetle answers ever says it.
    words_key: sealed.keyFrom(body.words_key),
    push: ios ? apple(body.push) : typeof body.push === 'string' && body.push.length > 20 && body.push.length < 4096 ? body.push : null,
    // Which of Apple's two push services its tokens are for: a build run from Xcode uses the development one.
    ...(ios ? { voip: apple(body.voip), widgets_push: apple(body.widgets_push), live_start: apple(body.live_start), env: body.env === 'development' ? 'development' : 'production' } : {}),
    ...(inside ? { inside } : {}),
    ...(paired ? { bluetooth: paired } : {}),
    ...(placed ? { placed } : {}),
    ...(spots ? { spots } : {}),
    ...knowsFrom(body),
  };
}

// ---------- the Beetle widgets on a home screen, and what each shows ----------

const SPOT = /^[a-z0-9]{1,12}$/;
const SPOT_SIZES = ['small', 'medium', 'large', 'xlarge', 'lock'];
const bySpot = (a, b) => a.id.localeCompare(b.id, 'en', { numeric: true });

// The spots a phone says it has: [{ id, size, pin }]. null when it says nothing of them (an app
// from before spots, which names only the widgets it shows: `placed`).
function spotsOf(v) {
  if (!Array.isArray(v)) return null;
  const seen = new Set();
  const out = [];
  for (const x of v.slice(0, 40)) {
    const sid = String(x?.id ?? '').toLowerCase();
    if (!SPOT.test(sid) || seen.has(sid)) continue;
    seen.add(sid);
    const pin = typeof x.pin === 'string' && x.pin.length <= 80 && x.pin.includes('/') ? x.pin : null;
    const slot = [1, 2, 3].includes(x.slot) ? x.slot : null;
    out.push({ id: sid, size: SPOT_SIZES.includes(x.size) ? x.size : 'small', ...(pin ? { pin } : {}), ...(slot ? { slot } : {}) });
  }
  return out.sort(bySpot);
}

// The widgets a phone may show, oldest first.
const shownWidgets = (r) => Object.values(r.widgets || {}).filter((w) => keepsGoing(r, w, 'widgets')).sort((a, b) => (a.created_at || '').localeCompare(b.created_at || ''));

// Fills a phone's spots: each keeps what it shows while that is still there; an empty one takes the
// oldest widget that shows nowhere on this phone. What the carbon pinned to a spot is theirs.
function fillSpots(r, deviceId) {
  const d = r.devices[deviceId];
  if (!d?.spots) return;
  const all = shownWidgets(selected(r, refOf(r, deviceId))).map((w) => w.key);
  const shows = {};
  for (const s of d.spots) {
    if (s.pin) continue;
    const k = d.shows?.[s.id];
    if (k && all.includes(k)) shows[s.id] = k;
  }
  const taken = new Set([...Object.values(shows), ...d.spots.map((s) => s.pin).filter(Boolean)]);
  const free = all.filter((k) => !taken.has(k));
  for (const s of d.spots) {
    if (s.pin || shows[s.id]) continue;
    const k = free.shift();
    if (!k) break;
    shows[s.id] = k;
  }
  d.shows = shows;
  d.placed = [...new Set([...Object.values(shows), ...d.spots.map((s) => s.pin).filter((k) => k && all.includes(k))])];
}

// The widgets on this phone's home screen for the first time, marked so: their silicons hear of it.
function firstsOn(r, deviceId) {
  const out = [];
  for (const key of r.devices[deviceId]?.placed || []) {
    const w = r.widgets?.[key];
    if (w && onDevice(w, refOf(r, deviceId)) && !w.placed_at) { w.placed_at = now(); out.push({ ...w, source: sourceOf(r, deviceId) }); }
  }
  return out;
}

// Every phone's spots filled again, after the widgets changed.
function fillAll(r) {
  const firsts = [];
  for (const [deviceId, d] of devicesOf(r)) {
    if (!d.spots) continue;
    fillSpots(r, deviceId);
    firsts.push(...firstsOn(r, deviceId));
  }
  return firsts;
}

function showsFor(r, deviceId) {
  const d = deviceId && r.devices[deviceId];
  if (!d?.spots) return {};
  return Object.fromEntries(d.spots.map((s) => [s.id, s.pin || d.shows?.[s.id] || null]).filter(([, k]) => k && r.widgets?.[k] && keepsGoing(r, r.widgets[k], 'widgets')));
}

// A phone's spots, as its widgets themselves tell them (they are drawn while the app sleeps).
export function setSpots(session, deviceId, body) {
  const carbon = session.account.id;
  const spots = spotsOf(body?.spots);
  if (!spots) throw bad('spots is a list: [{ "id": "1", "size": "small" }].');
  const firsts = change(carbon, (r) => {
    const d = r.devices[deviceId];
    if (!d) throw notFound('This phone has not signed in to Beetle yet.');
    d.spots = spots;
    fillSpots(r, deviceId);
    return firstsOn(r, deviceId);
  });
  tellPlaced(carbon, firsts);
  const r = read(carbon);
  const view = selected(r, refOf(r, deviceId));
  return { spots: showsFor(view, deviceId), widgets: widgetsFor(view) };
}

function tellPlaced(carbon, firsts) {
  for (const w of firsts) {
    if (!keepsGoing(selected(read(carbon), w.source.id), w, 'widgets')) continue;
    deliver(carbon, w.handle, `Your widget “${w.title}” is on ${carbon}’s home screen now.`, { kind: 'widget', source: w.source, widget: w.id, placed: true, at: w.placed_at });
  }
}

// ---------- one device is there once ----------
// Its id is the install's: put on anew, or signed in to anew, the same Mac has another one. `machine` says that it is the same.
const machineOf = (body) => (typeof body?.machine === 'string' && /^[0-9a-f]{64}$/i.test(body.machine) ? body.machine.toLowerCase() : null);
// Whether another copy of the app runs there now: two that are open at once stay two. By its sign-in only where that is its own.
function isConnected(carbon, deviceId, d, session) {
  if (onlineNow(carbon, deviceId)) return true;
  const its = signInOf(d);
  return !!its && auth.installOf(its) !== auth.installOf(session) && feed.isOpen(its);
}
// Takes the entries out that `deviceId` was before; `since`: when it was first here under this id. Answers { same, like }: those of the
// same machine, and computers from before apps said which machine they are on, that look just like it. The second is a guess, so
// only their entries go: another computer like it comes back by itself at its next start. Phones are too much alike for that.
function takePlace(r, deviceId, since, session) {
  const me = r.devices[deviceId];
  const out = { same: [], like: [] };
  if (!me.machine) return out;
  const alike = (d) => isComputer(me) && !d.machine && !!me.home && ['platform', 'model', 'name', 'home'].every((k) => (d[k] || '') === (me[k] || '')) && (d.seen_at || '') < since;
  for (const [key, d] of Object.entries(r.devices)) {
    if (key === deviceId || isComputer(d) !== isComputer(me)) continue;
    const kind = d.machine === me.machine ? 'same' : alike(d) ? 'like' : null;
    if (!kind || isConnected(r.carbon, key, d, session)) continue;
    out[kind].push(d);
    delete r.devices[key];
  }
  for (const d of out.same) {
    if (d.added_at && d.added_at < me.added_at) me.added_at = d.added_at;
    if (d.off) me.off = true;                  // what silicons were allowed there is not taken over: signing out promised that
  }
  return out;
}

// `beside`: every account this device is signed in with (auth.beside), where its app says so.
export function register(session, deviceId, body, beside = []) {
  if (!DEVICE.test(deviceId) || deviceId in Object.prototype) throw bad('That is not a device id.');
  const carbon = session.account.id;
  const known = read(carbon).devices[deviceId];
  const before = known && signInOf(known);
  // A device stays the kind it is: what was allowed on a phone never becomes a computer's.
  if (known && isComputer(known) !== isComputer(body)) throw bad('That device id belongs to another kind of device.', 'Make a new one.');
  const d = device(body);
  // A push token is one install's: if another carbon had it (this phone changed accounts), it is theirs no more.
  // Unless that one is signed in on it as well, side by side.
  const sids = beside.map((x) => x.sid);
  for (const t of TOKENS) if (d[t]) forgetToken(d[t], carbon, sids);
  const firsts = [];                       // widgets on a home screen for the first time: their silicons hear of it
  const turnedOn = [];                     // a setting a silicon was waiting on is on now: [handle, cap]
  let appChanged;
  const dropped = [];
  const machine = machineOf(body);
  let earlier = { same: [], like: [] };
  change(carbon, (r) => {
    const was = r.devices[deviceId] || { added_at: now() };
    appChanged = !live(was) || was.platform !== d.platform || was.app !== d.app || was.app_code !== d.app_code;
    const target = refOf(r, deviceId);
    const bluetooth = d.can.bluetooth ? d.bluetooth ?? was.bluetooth ?? [] : [];
    const since = was.added_at;
    r.devices[deviceId] = { ...was, ...d, ...(machine ? { machine } : {}), inside: d.inside ?? was.inside ?? [], bluetooth, sid: session.sid, ...(session.install ? { install: session.install } : {}), seen_at: now() };
    delete r.devices[deviceId].gone_at;
    earlier = takePlace(r, deviceId, since, session);
    for (const cap of Object.keys(SETTING)) {
      if (SETTING[cap](was.can || {}) || !SETTING[cap](d.can)) continue;
      for (const q of r.requests) {
        if (!onDevice(q, target) || !(q.pending_phone || []).includes(cap)) continue;
        q.pending_phone = q.pending_phone.filter((c) => c !== cap);
        if (may(selected(r, q.target), q.handle, cap) && !turnedOn.some(([h, c]) => h === q.handle && c === cap)) turnedOn.push([q.handle, cap]);
      }
    }
    // At most 10 phones: the one longest unheard from goes.
    const ids = Object.keys(r.devices).filter((k) => !isComputer(r.devices[k])).sort((a, b) => (r.devices[b].seen_at || '').localeCompare(r.devices[a].seen_at || ''));
    for (const gone of ids.slice(10)) { dropped.push(r.devices[gone]); delete r.devices[gone]; }
    // An app that tells its spots: what each shows is worked out here, and so is what is placed.
    if (d.spots) fillSpots(r, deviceId);
    firsts.push(...firstsOn(r, deviceId));
  });
  keepFor(carbon);
  // It signed in anew: the sign-in it had is a device of Ring's no more, so the phone is there once.
  for (const old of [before, ...[...dropped, ...earlier.like].map(signInOf)]) leftBy(carbon, old, session);
  // The app that had the other sign-in is gone from this machine, so that one ends.
  for (const old of earlier.same.map(signInOf)) if (isFree(carbon, old, session)) auth.end(old.sid).catch((e) => console.error('[beetle] the sign-in of an app that was put on anew:', e.message));
  feed.installs(carbon);
  if (earlier.same.length || earlier.like.length) accessChanged(carbon);
  if (appChanged || earlier.same.length || earlier.like.length) feed.tell(carbon, { type: 'app' });
  for (const [handle, cap] of turnedOn) {
    deliver(carbon, handle, `${carbon}’s phone has ${labelOf(cap)} on now, so you can use it.`, { kind: 'access', source: sourceOf(read(carbon), deviceId), on: cap });
  }
  tellPlaced(carbon, firsts);
  return stateFor(carbon, session, deviceId);
}

export function unregister(session, deviceId) {
  const carbon = session.account.id;
  const was = read(carbon).devices[deviceId];
  change(carbon, (r) => { delete r.devices[deviceId]; });
  keepFor(carbon);
  leftBy(carbon, was && signInOf(was), session);
  feed.installs(carbon);
  accessChanged(carbon);
  feed.tell(carbon, { type: 'app' });
  return { ok: true };
}

// The sign-in a device registered with, while it stands.
const signInOf = (d) => auth.sessionFor(d.sid, d.install);
// That sign-in is not this device's any more. Unless another device of theirs, a page open now or whoever
// asks has the same one, Ring forgets what it called it (ringing.js).
function leftBy(carbon, old, session) { if (isFree(carbon, old, session)) ringing.left(old).catch(() => {}); }
const isFree = (carbon, old, session) => !!old && auth.installOf(old) !== auth.installOf(session) && !feed.isOpen(old)
  && !devicesOf(read(carbon)).some(([, d]) => isInstall(d, auth.installOf(old)));
// The devices with Beetle's app, for Ring's list of the carbon's devices (feed.js), the last heard from last.
const RINGS = { ios: 'ios', android: 'android', macos: 'macos', windows: 'windows' };
feed.phonesAre((carbon) => devicesOf(read(carbon)).sort(([, a], [, b]) => (a.seen_at || '').localeCompare(b.seen_at || '')).flatMap(([, d]) => {
  const session = signInOf(d);
  if (!session) return [];
  const about = { name: d.name || d.model || kindOf(d), platform: kindOf(d) === 'iPad' ? 'ipados' : RINGS[d.platform] || 'android', ...(d.app ? { app_version: d.app } : {}) };
  return [{ session, about, wakes: !isComputer(d) && push.reaches(d) }];
}));
const TOKENS = ['push', 'voip', 'widgets_push', 'live_start'];

function forgetToken(token, carbon, beside) {
  let names = [];
  try { names = fs.readdirSync(dir).filter((f) => f.endsWith('.json')); } catch { return; }
  for (const f of names) {
    const r = readJson(path.join(dir, f), null);
    if (!r?.carbon || r.carbon === carbon) continue;
    const held = Object.entries(r.devices || {}).filter(([, d]) => TOKENS.some((t) => d[t] === token) && !beside.includes(d.sid));
    if (!held.length) continue;
    change(r.carbon, (x) => { for (const [k] of held) for (const t of TOKENS) if (x.devices[k]?.[t] === token) x.devices[k][t] = null; });
    keepFor(r.carbon);
  }
}

// A sign-in ended: its computers go with it, and nothing more is sent to what it was on. An app that knows several accounts is told
// first, once, so that it takes the account away, and what it showed of it.
auth.onEnd(async ({ sid, account, why }) => {
  const carbon = account?.id;
  const ends = (d) => d.sid === sid;
  const its = carbon ? Object.values(peek(carbon).devices).filter(ends) : [];
  if (!its.length) return;
  if (its.some(isComputer)) change(carbon, (r) => { dropComputers(r, ends); });
  accessChanged(carbon);
  feed.tell(carbon, { type: 'app' });
  if (!its.some((d) => TOKENS.some((t) => d[t]))) return;
  await pushAll(carbon, (d) => (d.can?.orgs ? { type: 'account.gone', why: why || 'ended' } : null), { ttl: 86400, ended: true }, ends).catch(() => {});
  change(carbon, (r) => { for (const d of Object.values(r.devices)) if (ends(d)) for (const t of TOKENS) if (d[t]) d[t] = null; });
  keepFor(carbon);
});

const dropComputers = (r, which) => { for (const [key, d] of Object.entries(r.devices)) if (isComputer(d) && which(d)) delete r.devices[key]; };
// As Beetle starts: the computers of sign-ins that ended while nobody took them along.
function dropEnded(carbon) {
  const over = (d) => !auth.stands(d.sid);
  if (Object.values(read(carbon).devices).some((d) => isComputer(d) && over(d))) change(carbon, (r) => { dropComputers(r, over); });
}

// Their organization doesn't allow an app Beetle needs: their apps hear it, and nothing else until it does (pushAll).
auth.onBlocked(({ sid, account, app }) => {
  if (app) pushAll(account.id, (d) => (d.can?.orgs ? { type: 'account.gone', why: 'blocked' } : null), { ttl: 86400 }, (d) => d.sid === sid).catch(() => {});
});

// ---------- the carbon's own changes, from the app ----------

// Everything at once, as the app's one switch per silicon did (1.2 and before).
// What follows a change of who may use what: whatever a silicon has running on a computer is looked
// at again (computer.js), so what was just taken back ends there and then.
const watchers = new Set();
export const onAccess = (fn) => { watchers.add(fn); };
function accessChanged(carbon) {
  settlePermits(carbon);
  for (const fn of watchers) { try { fn(carbon); } catch (e) { console.error('[beetle] after a change of access:', e); } }
}
// A silicon may not reach their devices any more, as it isn't for them now (org-taken.js): what it has running there ends, what it waits
// for is a no, and their phones read anew what they show. What they once allowed it holds again should they get it back.
export function lost(carbon) {
  if (!devicesOf(read(carbon)).length) return;
  accessChanged(carbon);
  settleLives(carbon);
  nudge(carbon, false);
}
// Whether a computer's app is connected now, as computer.js knows it.
let onlineNow = () => null;
export const setOnline = (fn) => { onlineNow = fn; };

// How far a part goes on a computer, silicon by silicon, as chosen there: `ask` (each command, each
// new terminal, each file waits for a tap), `folders` (free inside the folders they picked, asks
// elsewhere) or `always`.
const LEVELS = ['ask', 'folders', 'always'];
const WITH_FOLDERS = new Set(['terminal', 'files']);
const ASKS_FIRST = new Set(['terminal', 'files', 'automation']);
export function levelOf(d, handle, cap) {
  const set = d?.levels?.[handle]?.[cap];
  return set && LEVELS.includes(set.level) ? set : { level: ASKS_FIRST.has(cap) ? 'ask' : 'always', folders: [] };
}
const levelsOf = (d, handle) => Object.fromEntries([...ONLY_THERE].filter((c) => offers(d, c)).map((c) => [c, levelOf(d, handle, c)]));
function levelsFrom(v) {
  if (!v || typeof v !== 'object') return {};
  const out = {};
  for (const [cap, x] of Object.entries(v)) {
    if (!ONLY_THERE.has(cap)) throw bad(`“${clip(cap, 20)}” has no levels.`);
    const level = typeof x === 'string' ? x : x?.level;
    if (!LEVELS.includes(level) || (level === 'folders' && !WITH_FOLDERS.has(cap))) throw bad(`A level is ask${WITH_FOLDERS.has(cap) ? ', folders' : ''} or always.`);
    const folders = Array.isArray(x?.folders) ? [...new Set(x.folders.map((p) => clip(p, 1000)).filter(Boolean))] : [];
    if (level === 'folders' && !folders.length) throw bad('Choose the folders it may use.');
    if (folders.some((p) => !/^(\/|~(?=[/\\]|$)|[a-z]:[\\/]|\\\\)/i.test(p))) throw bad('Give each folder’s full path.');
    out[cap] = { level, folders: level === 'folders' ? folders : [] };
  }
  return out;
}

// The carbon's choices, as they are kept: { changes, levels }.
const CHOICES = ['always', 'ask', 'deny', null];
const levelFor = (caps, level) => Object.fromEntries(caps.map((c) => [c, { level, folders: [] }]));
function choicesFrom(v) {
  if (v === undefined || v === null) return { changes: {}, levels: {} };
  if (typeof v !== 'object' || Array.isArray(v)) throw bad('choices is { "<part>": "always" | "ask" | "deny" | null }.');
  for (const [cap, x] of Object.entries(v)) {
    if (!CAP_IDS.includes(cap)) throw bad(`There is no part “${clip(cap, 20)}”.`, `One of: ${CAP_IDS.join(', ')}.`);
    if (!CHOICES.includes(x)) throw bad('A choice is always, ask, deny or null.', x === 'folders' ? 'Folders are chosen with levels.' : undefined);
    if (cap === 'notify' && x === 'ask') throw bad('Notifications are always allowed or denied: to ask is a notification itself.');
  }
  const of = (x) => Object.keys(v).filter((c) => v[c] === x);
  return { changes: Object.fromEntries(Object.entries(v).map(([c, x]) => [c, x === 'deny' ? 'no' : x === null ? 'ask' : 'yes'])), levels: { ...levelFor(of('always'), 'always'), ...levelFor(of('ask'), 'ask') } };
}
// A device whose app can't ask before each thing would do it unasked.
function needsAsker(r, target, caps) {
  const d = target ? deviceFor(r, target)?.[1] : null;
  if (d && !canPermit(d) && caps.some((c) => !onlyThere(d, c))) throw new HttpError(409, 'old_app', `Beetle on ${d.name} can’t ask each time yet.`, 'Update the app there first.');
}

// Only a computer's own app, with the sign-in it registered with, speaks for that computer. Its id
// is known to it alone: no list Beetle sends names it.
export const isItself = (r, target, session, device) => {
  const found = target && deviceFor(r, target);
  return !!found && found[0] === device && found[1].sid === session.sid;
};
// The device that asks, by its own id: `from`. Apps from before there was one send it as `device`, which is
// also a part (the torch, the ringer, the brightness) where it says yes, no or ask. Worked out here alone, so
// what is asked for and who asks are never read from two different fields.
const SAID = ['yes', 'no', 'ask'];
function askerOf(body) {
  const ids = [body?.from, SAID.includes(body?.device) ? null : body?.device].filter((x) => x !== undefined && x !== null && x !== '');
  if (ids.some((x) => typeof x !== 'string')) throw bad('That is not a device id.');
  if (ids.length > 1 && ids[0] !== ids[1]) throw bad('from and device name two different devices.', 'Send the id of the device that asks once, as from.');
  return ids[0] || null;
}
function needsThere(r, target, session, asker, caps, levels) {
  const d = target ? deviceFor(r, target)?.[1] : null;
  const closed = caps.filter((c) => onlyThere(d, c));
  if (!closed.length && !levels) return;
  if (target && isItself(r, target, session, asker)) return;
  throw new HttpError(403, 'only_on_computer', closed.length ? `${capWords(closed)} can only be allowed on ${d?.name || 'the computer'} itself.` : 'How far a silicon may go is chosen on the computer itself.', `Open Beetle on ${d?.name || 'the computer'}, and allow it there.`);
}

// Everything on one device off, or on again as it was. A computer comes on again only from itself.
export function setDevice(session, target, body) {
  const carbon = session.account.id;
  const asker = askerOf(body);
  if (typeof body?.on !== 'boolean') throw bad('Say { "on": false } or { "on": true }.');
  change(carbon, (r) => {
    const found = deviceFor(r, target);
    if (!found) throw noDevice();
    if (body.on && isComputer(found[1]) && !isItself(r, target, session, asker)) throw new HttpError(403, 'only_on_computer', `${found[1].name} can only be turned on again on it.`, 'Open Beetle there.');
    if (body.on) delete found[1].off; else found[1].off = true;
  });
  accessChanged(carbon);
  nudge(carbon, false);
  return stateFor(carbon, session, asker);
}

export function allow(session, handle, allowed) {
  return setAccess(session, handle, { all: allowed === false ? 'no' : 'yes' });
}

// One part: only the silicons on its list (the default), all of them, or off for everyone.
export function setMode(session, cap, mode, device) {
  if (!CAP_IDS.includes(cap)) throw notFound('There is no such part of the phone.');
  if (!['list', 'all', 'off'].includes(mode)) throw bad('A part is open to the allow list ("list"), to all ("all"), or off ("off").');
  if (mode === 'all' && COMPUTER_ONLY.has(cap)) throw new HttpError(403, 'only_on_computer', `${labelOf(cap)} is allowed silicon by silicon, on the computer itself.`, 'It can’t be open to every silicon.');
  const carbon = session.account.id;
  const { off, notice } = change(carbon, (r) => {
    r.access.modes[cap] = mode;
    settle(r);
    return mode === 'all' ? setupNotice(r, [cap], null, device) : { off: [], notice: null };
  });
  accessChanged(carbon);
  settleLives(carbon);
  nudge(carbon, off.length > 0, notice);
  return { ...stateFor(carbon, session, device), changed: { on_phone: off } };
}

// The phone something was allowed on, when it is the one that must turn it on: it does so as they
// go. Allowed on a computer, or on one phone for another, that phone is told like any other.
function turnsOnItself(r, device, target) {
  const d = typeof device === 'string' && DEVICE.test(device) ? r.devices[device] : null;
  return d && !isComputer(d) && (!target || refOf(r, device) === target) ? device : null;
}

// What was just allowed but is off in the phones' own settings: a notice for the phones to turn it
// on (the phone it was allowed on, `device`, does that itself). Says which parts those are (`off`),
// and, when no phone is taking care of it, the notice's id (`notice`) for their phones to show: an
// iPhone with Beetle closed is told of nothing less.
function setupNotice(r, caps, spec, device, target) {
  const from = turnsOnItself(r, device, target);
  // A computer turns its own settings on as they are allowed there: no notice goes round.
  const off = isComputer(target && deviceFor(r, target)?.[1]) ? [] : offOnPhone(selected(r, target), caps);
  if (!off.length) return { off, notice: null };
  const made = addToInbox(r, { id: `u_${id(6)}`, kind: 'setup', target, silicon: spec ? whoOf(spec) : null, handle: spec?.handle || null, title: '', text: '', link: null, chat: spec ? chatFor(spec, r) : null, caps: off, device: from });
  return { off, notice: from ? null : made.id };
}

function setMarks(r, handle, changes, target, levels = null) {
  if (target) {
    const d = deviceFor(r, target)?.[1];
    if (!d) throw noDevice();
    d.access ||= {};
    d.access[handle] = { ...d.access[handle], ...changes };
    if (levels) { d.levels ||= {}; d.levels[handle] = { ...d.levels[handle], ...levels }; }
    takenBack(d, handle, changes);
    // Allowed anew after it was taken back: at the level it starts with, unless they chose one.
    for (const [cap, v] of Object.entries(changes)) if (v !== 'yes' && d.levels?.[handle]) delete d.levels[handle][cap];
    return;
  }
  r.access.silicons[handle] = { ...r.access.silicons[handle], ...changes };
  if (levels) { r.access.levels ||= {}; r.access.levels[handle] = { ...r.access.levels[handle], ...levels }; }
  for (const [cap, v] of Object.entries(changes)) if (v !== 'yes' && r.access.levels?.[handle]) delete r.access.levels[handle][cap];
  for (const d of Object.values(r.devices)) {
    takenBack(d, handle, changes);
    for (const cap of Object.keys(changes)) if (!(changes[cap] === 'yes' && onlyThere(d, cap))) { delete d.access?.[handle]?.[cap]; delete d.levels?.[handle]?.[cap]; }
  }
}
function takenBack(d, handle, changes) {
  for (const [cap, v] of Object.entries(changes)) if (v !== 'yes') { d.turns ||= {}; d.turns[handle] = { ...d.turns[handle], [cap]: turnOf(d, handle, cap) + 1 }; }
}

// One silicon, part by part: { location: 'yes' | 'no' | 'ask', … } or { all: … }. The silicon hears what changed.
export function setAccess(session, handle, body) {
  const spec = silicons.load(handle);
  const carbon = session.account.id;
  if (!eligible(read(carbon), spec)) throw new HttpError(403, 'phone_not_allowed', 'Only its custodian or an account it has contacted can change its access.');
  const asker = askerOf(body);
  const want = (v) => (SAID.includes(v) ? v : null);
  // "All" as yes means the six parts phones always had: the others are allowed by name, never in passing.
  const changes = Object.fromEntries(CAP_IDS.map((c) => [c, want(body?.[c]) || (body?.all === 'yes' && isNew(c) ? null : want(body?.all))]).filter(([, v]) => v));
  const levels = body?.levels ? levelsFrom(body.levels) : null;
  const chosen = choicesFrom(body?.choices);
  Object.assign(changes, chosen.changes);
  const asks = Object.keys(chosen.levels).filter((c) => chosen.levels[c].level === 'ask');
  if (!Object.keys(changes).length && !levels) throw bad(`Say what to change: a part (${CAP_IDS.join(', ')}) as yes, no or ask.`);
  const { got, lost, off, notice, source } = change(carbon, (r) => {
    const target = body.target ?? (asker ? refOf(r, asker) : undefined);
    if (target !== undefined && !deviceFor(r, target)) throw noDevice();
    needsThere(r, target, session, asker, Object.keys(changes).filter((c) => changes[c] === 'yes'), levels);
    needsAsker(r, target, asks);
    const view = selected(r, target);
    const before = Object.fromEntries(CAP_IDS.map((c) => [c, may(view, handle, c)]));
    setMarks(r, handle, changes, target, levels || body?.choices ? { ...chosen.levels, ...levels } : null);
    settle(r);
    const got = CAP_IDS.filter((c) => !before[c] && may(view, handle, c));
    return { got, lost: CAP_IDS.filter((c) => before[c] && !may(view, handle, c)), source: sourceFor(r, target), ...setupNotice(r, got, spec, asker, target) };
  });
  accessChanged(carbon);
  if (changes.notify) settleLives(carbon);
  nudge(carbon, off.length > 0, notice);
  const said = [got.length ? `allowed you ${capWords(got)}` : '', lost.length ? `turned off ${capWords(lost)} for you` : ''].filter(Boolean).join(', and ');
  if (said) deliver(carbon, spec.handle, `${carbon} ${said} on ${theirs(source)}.${eachTime(got.filter((c) => asks.includes(c)))}`, { kind: 'access', source, allowed: got, removed: lost });
  return { ...stateFor(carbon, session, asker), changed: { allowed: got, removed: lost, on_phone: off } };
}

const eachTime = (caps) => (caps.length ? ` They are asked each time you use ${capWords(caps)}.` : '');

// The carbon's answer to what a silicon asked for: allow (onto the allow list), later (not now; it
// may ask again) or never (blocked: it may not ask again). `from` is the phone it was answered on,
// which turns on its own settings as it goes; answered on the web, their phones get a notice to.
export async function answerRequest(session, reqId, body) {
  const carbon = session.account.id;
  const said = body?.answer;
  const answer = { allow: 'allow', later: 'later', never: 'never', always: 'allow', each: 'allow', deny: 'never' }[typeof said === 'string' ? said : ''];
  if (!answer) throw bad('Answer with always, each, deny or later.');
  const asker = askerOf(body);
  const from = asker && DEVICE.test(asker) ? asker : null;
  const done = change(carbon, (r) => {
    const q = waitingOf(r).find((x) => x.id === reqId);
    if (!q || !eligible(r, records.spec(q.handle))) throw notFound('That request has been answered already.');
    const answering = from || devicesOf(r).find(([, d]) => d.sid === session.sid)?.[0];
    if (q.target && answering && (refOf(r, answering) !== q.target || r.devices[answering]?.sid !== session.sid)) throw notFound('That request is for a different device.');
    const view = selected(r, q.target);
    const caps = q.caps.filter((c) => !Array.isArray(body.caps) || body.caps.includes(c));
    if (!caps.length) throw bad('Choose a requested permission.');
    const levels = answer === 'allow' && body.levels ? levelsFrom(body.levels) : null;
    if (answer === 'allow') needsThere(r, q.target, session, from, caps, levels);
    // Asked with others, notifications are allowed: to ask is a notification itself.
    const each = said === 'each' ? caps.filter((c) => c !== 'notify') : [];
    if (said === 'each') { if (!each.length) throw bad('Notifications are always allowed or denied: to ask is a notification itself.'); needsAsker(r, q.target, each); }
    const chosen = said === 'always' ? levelFor(caps, 'always') : said === 'each' ? { ...levelFor(caps, 'always'), ...levelFor(each, 'ask') } : null;
    if (answer !== 'later') setMarks(r, q.handle, Object.fromEntries(caps.map((c) => [c, answer === 'allow' ? 'yes' : 'no'])), q.target, chosen || levels ? { ...chosen, ...levels } : null);
    const off = answer === 'allow' && !isComputer(q.target && deviceFor(r, q.target)?.[1]) ? offOnPhone(view, caps) : [];
    Object.assign(q, { state: answer === 'allow' ? 'allowed' : answer === 'never' ? 'blocked' : 'later', caps, answered_at: now(), by: from ? 'phone' : 'web', pending_phone: off });
    const itself = turnsOnItself(r, from, q.target);
    const notice = off.length ? addToInbox(r, { id: `u_${id(6)}`, kind: 'setup', target: q.target, silicon: q.silicon, handle: q.handle, title: '', text: '', link: null, chat: chatFor(records.spec(q.handle), r), caps: off, device: itself }).id : null;
    // What their phone is asked to turn on, the silicons allowed it hear of once it is on.
    settle(r);
    return { handle: q.handle, source: sourceFor(r, q.target), caps, each, off, notice: itself ? null : notice };
  });
  // Allowed on the web: their phones show what to turn on (an iPhone with Beetle closed is told of nothing less).
  nudge(carbon, !!done.notice, done.notice);
  accessChanged(carbon);
  const what = capWords(done.caps);
  const there = theirs(done.source);
  const message = answer === 'allow'
    ? `${carbon} allowed you ${what} on ${there}.${eachTime(done.each)}${done.off.length ? ` ${capWords(done.off)} ${done.off.length > 1 ? 'are' : 'is'} still off in the phone’s own settings: Beetle is asking them to turn ${done.off.length > 1 ? 'them' : 'it'} on, and you hear when ${done.off.length > 1 ? 'they are' : 'it is'}.` : ''}`
    : answer === 'never' ? `${carbon} said no to ${what} on ${there}, and asked not to be asked again.`
      : `${carbon} said “not now” to ${what} on ${there}. You may ask again when it matters.`;
  deliver(carbon, done.handle, message, { kind: 'access', source: done.source, request: reqId, answer, caps: done.caps, on_phone: done.off });
  return { ...stateFor(carbon, session, from), answered: { id: reqId, answer: said, caps: done.caps, on_phone: done.off } };
}

function ruleOf(r, ruleId) {
  const rule = r.rules.find((x) => x.id === ruleId);
  if (!rule) throw notFound('No such rule.');
  return rule;
}

export function pauseRule(session, ruleId, paused) {
  change(session.account.id, (r) => { ruleOf(r, ruleId).paused = paused === true; });
  return stateFor(session.account.id, session);
}

export function removeRule(session, ruleId) {
  change(session.account.id, (r) => { ruleOf(r, ruleId); r.rules = r.rules.filter((x) => x.id !== ruleId); });
  return stateFor(session.account.id, session);
}

function placeFrom(body, name, by) {
  const lat = num(body.lat, -90, 90);
  const lng = num(body.lng, -180, 180);
  if (lat === null || lng === null) throw bad('A place needs where it is: lat and lng.');
  const radius = Math.round(num(body.radius, 100, 5000) ?? 150);
  return { name, lat, lng, radius, set_by: by, at: now() };
}

function putPlace(carbon, name, place) {
  change(carbon, (r) => {
    if (!r.places[name] && Object.keys(r.places).length >= LIMITS.places) throw bad(`A phone keeps ${LIMITS.places} places at most.`, 'Remove one first.');
    r.places[name] = place;
  });
}

export function setPlace(session, rawName, body) {
  const name = placeName(rawName);
  putPlace(session.account.id, name, placeFrom(body, name, session.account.id));
  return stateFor(session.account.id, session);
}

// A place goes with the rules on it: they could never fire again.
function dropPlace(carbon, name) {
  return change(carbon, (r) => {
    if (!r.places[name]) throw notFound(`There is no place called "${name}".`);
    delete r.places[name];
    const before = r.rules.length;
    r.rules = r.rules.filter((x) => !(x.when?.kind === 'place' && x.when.place === name));
    return before - r.rules.length;
  });
}

export function removePlace(session, rawName) {
  dropPlace(session.account.id, placeName(rawName));
  return stateFor(session.account.id, session);
}

// An app reads on from the `seq` it is given, so nothing it is not given may lie before that. One that does not
// say which `device` it is, is the one of its sign-in seen last: a phone Beetle was installed on again is a new
// device with the same sign-in. One Beetle does not know yet under this sign-in gets what comes before the first
// thing aimed at any one device, and the rest once it has said what it is.
export function inbox(session, after, deviceId) {
  const r = read(session.account.id);
  const from = Number(after) || 0;
  const ours = devicesOf(r).filter(([, d]) => d.sid === session.sid).sort(([, a], [, b]) => (b.seen_at || '').localeCompare(a.seen_at || ''));
  const id = (deviceId ? ours.find(([key]) => key === deviceId) : ours[0])?.[0];
  const target = id && refOf(r, id);
  const all = r.inbox.filter((i) => i.seq > from);
  const stop = target ? -1 : all.findIndex((i) => i.target);
  const list = stop < 0 ? all : all.slice(0, stop);
  const items = list.filter((i) => onDevice(i, target)).slice(0, 50);
  return { items, seq: items.length === 50 ? items.at(-1).seq : stop < 0 ? r.seq : list.at(-1)?.seq ?? from };
}

// ---------- what happened on the phone ----------

const waiting = new Map();                 // a "where are you?" a silicon waits on: ask id -> answer(event)

function when(at) {
  const t = Date.parse(at);
  return Number.isFinite(t) && t <= Date.now() + 60000 ? new Date(t).toISOString() : now();
}

function localTime(at, tz) {
  try {
    return new Date(at).toLocaleString('en-GB', { timeZone: tz, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  } catch { return at; }
}

// Several conditions, or one of the newer ones: the device watches them as one, and says when they begin to hold.
const whole = (rule) => !!conditions.groupOf(rule.when) || conditions.NEW_KINDS.includes(rule.when?.kind);
const ruleWords = (rule) => `your rule ${rule.id}${rule.label ? ` (“${rule.label}”)` : ''}`;

// What a silicon may put on the phone for the carbon to answer.
const OFFERS = ['ask', 'photo', 'alarm'];

// 5400 -> "1 h 30 min"
const spoken = (seconds) => [[3600, 'h'], [60, 'min'], [1, 's']]
  .reduce(([left, out], [unit, name]) => { const k = Math.floor(left / unit); return [left - k * unit, k ? [...out, `${k} ${name}`] : out]; }, [seconds, []])[1].join(' ');

function alarmWords(a, label) {
  const what = a?.timer ? `a ${spoken(a.timer)} timer` : `an alarm at ${a?.time}${a?.days?.length ? ` on ${a.days.join(', ')}` : ''}`;
  return `${what}${label ? ` (“${label}”)` : ''}`;
}

function answerWords(carbon, item, at, tz) {
  const a = item.answered;
  const time = localTime(at, tz);
  if (item.kind === 'ask') {
    return a.dismissed ? `${carbon} swiped away your question “${item.title}” on their phone without answering (${time}).`
      : `${carbon} answered your question “${item.title}” on their phone: “${a.choice}”${a.typed ? ' (they typed it)' : ''} (${time}).`;
  }
  if (item.kind === 'photo') return `${carbon} swiped away your photo request${item.title ? ` (“${item.title}”)` : ''} on their phone (${time}).`;
  const what = alarmWords(item.alarm, item.title);
  return a.dismissed ? `${carbon} swiped away ${what} without setting it (${time}).`
    : `${carbon} ${item.alarm?.timer ? 'started' : 'set'} ${what} on their phone’s clock (${time}).`;
}

export async function events(session, body) {
  const carbon = session.account.id;
  const deviceId = String(body.device || '');
  const list = Array.isArray(body.events) ? body.events.slice(0, 100) : [];
  const tell = [];                         // what silicons hear of it: [the event's key, handle, message, data, about]
  let source;
  let took = 0;
  let answered = false;
  let ticked = false;                      // a tick changed a widget: the carbon's other phones redraw it
  change(carbon, (r) => {
    const d = r.devices[deviceId];
    if (!Object.hasOwn(r.devices, deviceId) || d.sid !== session.sid) throw noDevice();
    source = sourceOf(r, deviceId);
    const view = selected(r, source.id);
    const tz = d.tz || zoneOf(view);
    const heard = new Set(r.heard);
    for (const e of list) {
      if (!e || typeof e !== 'object' || typeof e.id !== 'string' || e.id.length > 120) continue;
      const rule = e.kind === 'rule' ? r.rules.find((x) => x.id === e.rule) : null;
      if (e.kind === 'rule' && (!rule || rule.paused || !onDevice(rule, source.id) || !ruleMay(view, rule))) continue;
      const key = rule?.when.kind === 'time' && !rule.target ? e.id : `${source.id}:${e.id}`;
      if (heard.has(key) || heard.has(e.id)) continue;
      heard.add(key);
      took += 1;
      const at = when(e.at);
      const kept = { id: e.id, kind: clip(e.kind, 20), at, source };
      if (e.kind === 'place' && typeof e.place === 'string') {
        const event = e.event === 'exit' ? 'exit' : 'enter';
        Object.assign(kept, { place: clip(e.place, 40), event });
        r.presence = d.presence = { place: kept.place, event, at, device: deviceId };
        if (d) {
          const inside = new Set(d.inside || []);
          if (event === 'enter') inside.add(kept.place); else inside.delete(kept.place);
          d.inside = [...inside];
        }
      } else if (e.kind === 'rule' && typeof e.rule === 'string') {
        Object.assign(kept, {
          rule: e.rule, sensor: RULE_CAP[rule.when.kind],
          // One of several conditions, or of the newer ones: it began to hold.
          ...(whole(rule) ? { needs: capsOfWhen(rule.when), event: 'began', says: conditions.says(rule.when) } : {}),
          ...(rule.when.kind === 'place' && typeof e.place === 'string' ? { place: clip(e.place, 40), event: e.event === 'exit' ? 'exit' : 'enter' } : {}),
          ...(rule.when.kind === 'bluetooth' && typeof e.device === 'string' ? { device: clip(e.device, 60), event: e.event === 'disconnect' ? 'disconnect' : 'connect' } : {}),
          ...(rule.when.kind === 'wifi' && typeof e.network === 'string' ? { network: clip(e.network, 60), event: e.event === 'disconnect' ? 'disconnect' : 'connect' } : {}),
          ...(conditions.nears(rule.when).length && e.near && typeof e.near === 'object' && clip(e.near.name, 80) ? { near: { name: clip(e.near.name, 80), lat: num(e.near.lat, -90, 90), lng: num(e.near.lng, -180, 180), meters: num(e.near.meters, 0, 100000) === null ? null : Math.round(e.near.meters) } } : {}),
        });
        kept.handle = rule.handle;
        rule.fired_at = at;
        if (rule.once) r.rules = r.rules.filter((x) => x.id !== rule.id);
        if (kept.place && d) {
          const inside = new Set(d.inside || []);
          if (kept.event === 'enter') inside.add(kept.place); else inside.delete(kept.place);
          d.inside = [...inside];
          r.presence = d.presence = { place: kept.place, event: kept.event, at, device: deviceId };
        }
        if (kept.network && d && d.can?.wifi) d.wifi = kept.event === 'connect' ? kept.network : null;
        if (rule.ting !== false) {
          const what = whole(rule)
            ? `${carbon}’s ${theirs(source) === 'their phone' ? 'phone' : theirs(source)}: this began to hold: ${conditions.says(rule.when)}${kept.near ? ` (“${kept.near.name}”${kept.near.meters !== null ? `, about ${kept.near.meters} m away` : ''})` : ''} (${localTime(at, tz)}). That fired ${ruleWords(rule)}.`
            : rule.when?.kind === 'place'
            ? `${carbon}’s phone: they ${kept.event === 'exit' ? 'left' : 'reached'} “${kept.place || rule.when.place}” (${localTime(at, tz)}). That fired ${ruleWords(rule)}.`
            : rule.when?.kind === 'near'
              ? `${carbon}’s phone: they are ${kept.near?.meters != null ? `about ${kept.near.meters} m from` : 'near'} ${kept.near ? `“${kept.near.name}”, ` : ''}a match for “${rule.when.what}” (${localTime(at, tz)}). That fired ${ruleWords(rule)}.`
            : rule.when?.kind === 'bluetooth'
              ? `${carbon}’s phone ${kept.event === 'disconnect' ? 'disconnected from' : 'connected to'} “${kept.device || rule.when.device}” (${localTime(at, tz)}). That fired ${ruleWords(rule)}.`
            : rule.when?.kind === 'wifi'
              ? `${carbon}’s phone ${kept.event === 'disconnect' ? 'left the Wi-Fi network' : 'joined the Wi-Fi network'} “${kept.network || rule.when.network}” (${localTime(at, tz)}). That fired ${ruleWords(rule)}.`
              : `It is ${localTime(at, tz)} on ${carbon}’s phone: ${ruleWords(rule)} fired.`;
          const shown = rule.notify ? ` Their phone showed your notification “${rule.notify.title || rule.notify.text}”.` : '';
          const gone = rule.once ? ' It was a one-time rule, so it is gone now.' : '';
          tell.push([key, rule.handle, what + shown + gone, { kind: 'rule', rule: { id: rule.id, label: rule.label, when: rule.when }, place: kept.place || null, near: kept.near || null, device: kept.device || null, network: kept.network || null, event: kept.event || null, at }, { needs: needing(['triggers', ...capsOfWhen(rule.when)], rule.given), moment: true }]);
        }
      } else if (e.kind === 'wifi') {
        // The phone joined a Wi-Fi network, or left it.
        const event = e.event === 'disconnect' ? 'disconnect' : 'connect';
        Object.assign(kept, { network: clip(e.network, 60), event });
        if (d && d.can?.wifi) d.wifi = event === 'connect' ? kept.network || null : null;
      } else if (e.kind === 'location') {
        const lat = num(e.lat, -90, 90);
        const lng = num(e.lng, -180, 180);
        const inside = Array.isArray(e.inside) ? e.inside.filter((p) => typeof p === 'string').slice(0, 50) : null;
        const location = lat !== null && lng !== null ? { lat, lng, accuracy: num(e.accuracy, 0, 1e6), at } : null;
        Object.assign(kept, { answer: clip(e.answer, 40), found: !!location });
        if (d) {
          if (location) d.location = location;
          if (inside) d.inside = inside;
        }
        const asked = r.inbox.find((i) => i.id === kept.answer && i.kind === 'locate' && onDevice(i, source.id));
        if (!asked || !keepsGoing(view, asked, 'location')) continue;
        const answer = { inside: inside || d.inside || [], location, at, source };
        const waiter = waiting.get(`${carbon}|${kept.answer}`);
        if (waiter) waiter(answer);
        else {
          // Too late for the silicon that asked: it hears the answer now.
          const said = location ? `${answer.inside.length ? `at ${answer.inside.map((p) => `“${p}”`).join(', ')}` : 'at none of their places'} (${lat.toFixed(5)}, ${lng.toFixed(5)}, within ${Math.round(location.accuracy || 0)} m)` : 'it could not tell (location off, or no fix)';
          tell.push([key, asked.handle, `${carbon}’s phone answered your “where are you?”: ${said}, ${localTime(at, tz)}.`, { kind: 'location', ...answer }, { needs: needing(['location'], asked.given), moment: true }]);
        }
      } else if (e.kind === 'answer' && typeof e.answer === 'string') {
        // The carbon answered something a silicon put on their phone, or swiped it away.
        const item = r.inbox.find((i) => i.id === e.answer && onDevice(i, source.id) && OFFERS.includes(i.kind));
        const dismissed = e.dismissed === true;
        const choice = dismissed ? null : clip(e.choice, 300);
        Object.assign(kept, { answer: clip(e.answer, 40), ...(dismissed ? { dismissed } : { choice }) });
        if (!item || item.answered || (!dismissed && !choice)) continue;     // one answer each (a second phone's is too late)
        item.answered = { choice, dismissed, typed: e.typed === true, at };
        answered = true;
        kept.handle = item.handle;
        if (keepsGoing(view, item, 'notify')) tell.push([key, item.handle, answerWords(carbon, item, at, tz), { kind: 'answer', to: { id: item.id, kind: item.kind, title: item.title, options: item.options, alarm: item.alarm }, choice, typed: e.typed === true, dismissed, at }]);
      } else if (e.kind === 'widget' && typeof e.widget === 'string') {
        // A tap on a widget's button, or a tick box ticked (or not): its silicon hears of it.
        const w = r.widgets?.[e.widget];
        if (!w || !onDevice(w, source.id) || !keepsGoing(view, w, 'widgets')) continue;
        // Kept for its silicon alone, so by its own short id ("bus", not "scout/bus").
        Object.assign(kept, { handle: w.handle, widget: w.id, ...(typeof e.button === 'string' ? { button: clip(e.button, 40) } : typeof e.row === 'string' ? { row: clip(e.row, 40), checked: e.checked === true } : {}) });
        const time = localTime(at, tz);
        if (kept.button) {
          // One of its buttons, or something in its own design that is tapped.
          const b = (w.buttons || []).find((x) => x.id === kept.button);
          const label = b ? b.label : widgets.tapIn(w, kept.button);
          if (!label) continue;
          tell.push([key, w.handle, `${carbon} tapped “${label}” on your widget “${w.title}” (${time}).`, { kind: 'widget', widget: w.id, button: { id: kept.button, label }, at }]);
        } else if (kept.row) {
          const row = (w.rows || []).find((x) => x.id === kept.row);
          let text = row?.text;
          if (row) {
            if (typeof row.check !== 'boolean' || row.check === kept.checked) continue;   // as it is already (another phone said so first)
            row.check = kept.checked;
          } else {
            // A tick box of its own design.
            text = widgets.tickIn(w, kept.row, kept.checked);
            if (!text) continue;
          }
          w.updated_at = now();
          ticked = true;
          tell.push([key, w.handle, `${carbon} ${kept.checked ? 'ticked' : 'unticked'} “${text}” on your widget “${w.title}” (${time}).`, { kind: 'widget', widget: w.id, row: { id: kept.row, text, check: kept.checked }, at }]);
        } else continue;
      } else continue;
      r.events.push(kept);
    }
    r.events = r.events.slice(-LIMITS.events);
    r.heard = [...heard].slice(-LIMITS.heard);
    if (d) d.seen_at = now();
    // Kept for its silicon before the event is marked heard: were Beetle killed in between, the phone sends it
    // again, and it is known by its key.
    for (const [key, handle, message, data, about] of tell) deliver(carbon, handle, message, { ...data, source }, { ...about, key: keyFor('event', carbon, key) });
  });
  if (ticked) nudge(carbon, false);
  // Answered on one of several: the others put it away.
  else if (answered && devicesOf(read(carbon)).length > 1) nudge(carbon, false);
  return { ok: true, took };
}

// News for one of the carbon's silicons, into their chat with it. It is written down here and now, before
// anything is waited for, and told once the silicon is up (supervisor.js, phoneTing). `about`: its `key`, when it
// may come here twice; `needs`, the parts of the device it tells of; `moment`, when it is only worth something now.
function deliver(carbon, handle, message, data, about = {}) {
  const spec = records.spec(handle);
  if (!eligible(read(carbon), spec)) return;
  const chat = spec.owner === carbon ? null : knownChat(spec, carbon);
  try { sup.phoneTing(handle, carbon, message, data, { ...about, chat }); } catch (e) { console.log(`[beetle] ${spec.id} missed news from ${carbon}’s phone: ${e.message}`); }
}
const signInsOf = (carbon) => auth.signIns().filter((x) => x.account.id === carbon);
const knownChat = (spec, carbon) => signInsOf(carbon).map((x) => dmchat.known(x, spec)).find(Boolean) || null;

// The carbon's DM chat with their silicon, opened if it never was, through whichever sign-in of theirs has DM.
async function chatWith(spec, carbon) {
  let tries = 0;
  for (const session of signInsOf(carbon)) {
    if (tries === 3) break;
    if (!(await dmchat.enabled(session).catch(() => false))) continue;
    tries += 1;
    const conversation = await dmchat.conversation(session, spec).catch(() => null);
    if (conversation) return conversation;
  }
  return null;
}

// As it is told, which may be days after it was kept: what the silicon may no longer know is left out.
sup.newsWords(async (handle, ones) => {
  const out = [];
  for (const carbon of new Set(ones.map((x) => x.news.carbon))) {
    const spec = records.spec(handle);
    const r = read(carbon);
    const why = ({ news: { data, needs } }) => {
      if (!eligible(r, spec)) return `it is no longer one of ${carbon}’s silicons.`;
      try { return (needs || []).every((c) => (typeof c === 'string' ? may(selected(r, data.source?.id), handle, c) : holds(selected(r, data.source?.id), handle, c.cap, c.turn))) ? '' : 'its access was taken back.'; } catch { return `that device is no longer on ${carbon}’s account.`; }
    };
    const mine = ones.filter((x) => x.news.carbon === carbon);
    for (const x of mine) if (why(x)) out.push({ keys: [x.key], not: why(x) });
    const told = mine.filter((x) => !why(x));
    if (!told.length) continue;
    // Another person's silicon: into the session of their chat with it, without opening one.
    const external = spec.owner !== carbon;
    const conversation = external ? knownChat(spec, carbon) || told.map((x) => x.news.chat).find(Boolean) || null : await chatWith(spec, carbon);
    const how = external ? 'Use their selected device for follow-ups only when allowed. Keep their information private.'
      : conversation ? `To tell them something, DM them in this chat: dm messages send ${conversation} --text '…'. If nothing needs saying, reply "no reply needed".`
        : 'Your reply shows in their Beetle chat.';
    out.push(...worded(carbon, told, { conversation, how }));
  }
  return out;
});

// ---------- what a silicon may do with the phone (beetle-interface phone …) ----------

const baseUrl = (origin) => config.publicUrl || origin;
export const installUrl = (origin) => `${baseUrl(origin)}/android/Beetle.apk`;
// Where each kind of phone gets the app. The iPhone and iPad app has a link once it is out (BEETLE_IOS_URL).
const installOf = (origin) => ({ android: installUrl(origin), ios: config.iosUrl || null });
const installWords = (origin) => `for Android, ${installUrl(origin)}${config.iosUrl ? `; for iPhone and iPad, ${config.iosUrl}` : ''}`;

const selector = (r) => r.target ? ` --carbon ${r.carbon} --device ${r.target}` : '';

// ---------- a phone asks before each thing ----------

// Thrown where a phone must be asked first; `through` asks it, and does the thing once it said yes.
class Asks extends HttpError {
  constructor(carbon, r, cap, device, again = false) {
    super(403, 'phone_not_allowed', `${carbon} is asked before you use ${labelOf(cap)}.`);
    Object.assign(this, { view: r, cap, device, again });
  }
}
// Which of the phones in this view is asked: one that has the parts, with them on, used last.
function askerIn(r, caps) {
  const fit = (d) => caps.filter((c) => offers(d, c)).length * 10 + caps.filter((c) => settingOf(d, c) === 'on').length;
  return devicesOf(r).filter(([, d]) => canPermit(d)).sort(([, a], [, b]) => fit(b) - fit(a) || (b.seen_at || '').localeCompare(a.seen_at || ''))[0]?.[0] || null;
}

const PERMIT_WAITS = 12 * 3600000;       // a question nobody answered is over
const PERMIT_HOLDS = 10 * 60000;         // a yes nobody used
const permitWaiters = new Map();         // permit id -> those who wait for its answer
const waitsStill = (p) => p.state === 'waiting' && Date.now() - Date.parse(p.at) < PERMIT_WAITS;
function tidyPermits(r) {
  const old = r.permits.filter((p) => !(waitsStill(p) || (p.state === 'yes' && Date.now() - Date.parse(p.answered_at) < PERMIT_HOLDS)));
  if (!old.length) return;
  r.permits = r.permits.filter((p) => !old.includes(p));
  r.inbox = r.inbox.filter((i) => !old.some((p) => p.id === i.id));
}
const siliconName = (r, spec) => (spec.owner === r.carbon && spec.displayName) || spec.id;
const TEXT = 2000;
const shortened = (s) => (s.length > TEXT ? `${s.slice(0, TEXT)}\n… and ${(s.length - TEXT).toLocaleString('en')} more characters.` : s);

// Does `run` for a silicon, asking their phone first where that is what they chose, or nothing is chosen yet.
// `of`: the very thing, so a yes is for nothing else; `what`: it in words; `check`: throws, before anybody is asked, when it can't be done.
export async function through(spec, carbon, { of, what, why = '', wait, res, check }, run) {
  const seconds = Number(wait);
  const end = Date.now() + (wait === undefined || wait === null || wait === '' || !Number.isFinite(seconds) ? 25 : Math.min(240, Math.max(0, seconds))) * 1000;
  let s = { ...spec, given: {}, uses: [], until: end };
  for (;;) {
    try { return await run(s); } catch (e) {
      if (!(e instanceof Asks)) throw e;
      if (e.again) s = { ...spec, given: {}, uses: [], until: end };
      check?.(e.view);
      const r = read(carbon);
      if (!Object.hasOwn(r.devices, e.device)) throw noDevice();
      const target = refOf(r, e.device);
      const got = await permitted(s, carbon, target, e.cap, { of, what, why: clip(why, 300), end, res });
      s = { ...s, target, tapped: true, ...(got ? { given: { ...s.given, [e.cap]: got.turn }, uses: [...s.uses, got.id] } : {}) };
    }
  }
}

// A yes to this thing on that phone: one it gave already, or the one it gives now. null: they chose anew, so look again.
async function permitted(spec, carbon, target, cap, { of, what, why, end, res }) {
  const key = crypto.createHash('sha256').update(JSON.stringify([cap, of])).digest('hex');
  const { p, fresh } = change(carbon, (r) => {
    tidyPermits(r);
    const mine = r.permits.filter((x) => x.handle === spec.handle && x.uuid === spec.uuid && x.target === target);
    const turn = turnOf(deviceFor(r, target)[1], spec.handle, cap);
    const same = mine.find((x) => x.part === cap && x.key === key && (x.state === 'waiting' || x.turn === turn));
    if (same) return { p: { ...same } };
    if (mine.filter((x) => x.state === 'waiting').length >= LIMITS.permits) return {};
    const made = { id: `m_${id(6)}`, handle: spec.handle, uuid: spec.uuid, target, part: cap, key, what: clip(what, 200), state: 'waiting', at: now() };
    r.permits.push(made);
    addToInbox(r, { id: made.id, kind: 'permit', target, part: cap, choice: choiceOf(selected(r, target), spec.handle, cap), silicon: whoOf(spec), handle: spec.handle,
      title: `${siliconName(r, spec)} would like to ${TO[cap] || labelOf(cap)}`, text: [shortened(what), why ? `Why: ${why}` : ''].filter(Boolean).join('\n'), link: null, chat: chatFor(spec, r) });
    return { p: { ...made }, fresh: true };
  });
  if (!p) throw new HttpError(409, 'not_answered_yet', 'They have not answered yet.', `${LIMITS.permits} things of yours wait for their answer on that phone. Each answer comes to you as a [Beetle phone] message.`);
  if (p.state === 'yes') return p;
  if (fresh) nudge(carbon, true, p.id, target);
  const answer = await new Promise((resolve) => {
    const list = permitWaiters.get(p.id) || new Set();
    permitWaiters.set(p.id, list);
    const done = (a) => { clearTimeout(timer); list.delete(done); if (!list.size) permitWaiters.delete(p.id); res?.off?.('close', gone); resolve(a); };
    const gone = () => done(null);
    const timer = setTimeout(gone, Math.max(0, end - Date.now()));
    list.add(done);
    res?.once?.('close', gone);
  });
  if (!answer) throw new HttpError(409, 'not_answered_yet', 'They have not answered yet.', 'Their answer comes to you as a [Beetle phone] message. After a yes, do the very same again within ten minutes.');
  if (answer.state === 'no') throw new HttpError(403, 'said_no', `${carbon} said no to this.`, 'That was about this one time. Don’t try the same another way.');
  return answer.state === 'yes' ? answer : null;
}
// A yes is used once.
function useUp(carbon, spec) {
  const uses = spec.uses;
  spec.uses = [];
  return change(carbon, (r) => {
    if (!uses.every((x) => r.permits.some((p) => p.id === x && p.state === 'yes'))) return false;
    r.permits = r.permits.filter((p) => !uses.includes(p.id));
    return true;
  });
}

// Whoever waits for the answer goes on; else the silicon is told. `state`: yes, no (this one) or deny (the part).
function permitOver(carbon, p, state, always = false) {
  const waits = [...(permitWaiters.get(p.id) || [])];
  if (waits.length) { for (const done of waits) done({ ...p, state }); return; }
  const source = sourceFor(read(carbon), p.target);
  if (!source) return;
  const what = `“${p.what}” on ${theirs(source)}`;
  deliver(carbon, p.handle, state === 'yes' ? `${carbon} said yes to ${what}. ${always ? `They always allow you ${labelOf(p.part)} now, so do it again.` : 'Do the very same again within ten minutes: the yes is for that one time.'}`
    : state === 'no' ? `${carbon} said no to ${what}.` : `${carbon} said no to ${what}, and to ${labelOf(p.part)} from now on. Only they can change that.`,
  { kind: 'access', source, permit: p.id, part: p.part, answer: state }, { key: keyFor('permit', p.id) });
}
const endPermit = (r, p, state) => {
  r.inbox = r.inbox.filter((i) => i.id !== p.id);
  if (state === 'yes') Object.assign(p, { state, answered_at: now(), turn: turnOf(deviceFor(r, p.target)[1], p.handle, p.part) });
  else r.permits = r.permits.filter((x) => x !== p);
};

// The phone's answer. Only the phone that was asked gives it.
export function answerPermit(session, permitId, body) {
  const carbon = session.account.id;
  const said = body?.answer;
  if (!['always', 'each', 'once', 'deny', 'no'].includes(said)) throw bad('Answer with always, each, once, deny or no.');
  const asker = askerOf(body);
  const state = said === 'no' || said === 'deny' ? said : 'yes';
  const p = change(carbon, (r) => {
    const found = r.permits.find((x) => x.id === permitId && waitsStill(x));
    if (!found || !eligible(r, records.spec(found.handle)) || !deviceFor(r, found.target)) throw notFound('That was answered already.');
    if (!asker || !Object.hasOwn(r.devices, asker) || refOf(r, asker) !== found.target || r.devices[asker].sid !== session.sid) throw notFound('That question is for a different device.');
    if (said === 'each' && found.part === 'notify') throw bad('Notifications are always allowed or denied: to ask is a notification itself.');
    if (said === 'always' || said === 'each') setMarks(r, found.handle, { [found.part]: 'yes' }, found.target, levelFor([found.part], said === 'each' ? 'ask' : 'always'));
    if (said === 'deny') setMarks(r, found.handle, { [found.part]: 'no' }, found.target);
    endPermit(r, found, state);
    settle(r);
    return { ...found };
  });
  permitOver(carbon, p, state, said === 'always');
  if (said !== 'once' && said !== 'no') accessChanged(carbon);
  if (said === 'deny' && p.part === 'notify') settleLives(carbon);
  nudge(carbon, false);
  return { ...stateFor(carbon, session, asker), answered: { id: permitId, answer: said, part: p.part } };
}

// After the carbon changed who may use what: a question that is settled by it waits no longer.
function settlePermits(carbon) {
  if (!read(carbon).permits.some((p) => p.state === 'waiting')) return;
  const ended = change(carbon, (r) => {
    tidyPermits(r);
    const out = [];
    for (const p of r.permits.filter((x) => x.state === 'waiting')) {
      const view = deviceFor(r, p.target) && selected(r, p.target);
      const state = !view || !eligible(r, records.spec(p.handle)) || closedTo(view, p.handle, p.part) ? 'deny' : choiceOf(view, p.handle, p.part) === 'always' ? 'yes' : null;
      if (state) { endPermit(r, p, state); out.push([{ ...p }, state]); }
    }
    return out;
  });
  for (const [p, state] of ended) permitOver(carbon, p, state, true);
}

// Their phone has the app, and this silicon may use these parts of it (`caps`).
function ready(spec, carbon, origin, ...caps) {
  const r = handheld(selected(read(carbon), spec.target));
  if (devicesOf(r).length && (!eligible(r, spec) || (!spec.target && needsDevice(r, spec)))) throw denied();
  if (!devicesOf(r).length) {
    throw new HttpError(409, 'no_phone_app', `${carbon} doesn’t have Beetle on a phone yet, so you can’t reach their phone.`, `Ask them to install the Beetle app (${installWords(origin)}) and sign in. Then you can ask to notify them, know which of their places they are at, and remind them by place or time.`);
  }
  const lacks = devicesOf(r).length ? caps.filter((c) => !devicesOf(r).some(([, d]) => offers(d, c)) && !(c === 'bluetooth' && allApple(r))) : [];
  const there = theirs(sourceFor(r, r.target));
  if (lacks.length) throw new HttpError(409, 'not_on_device', `${r.target ? there[0].toUpperCase() + there.slice(1) : 'Their phone'} has no ${capWords(lacks)} for Beetle to use.`, byCommand(r, lacks).trim() || 'It may need a newer Beetle app, or its system does not let an app do that.');
  const wanted = CAP_IDS.filter((c) => caps.includes(c));
  // `first`: a computer asks about the very thing itself, so what is not chosen yet goes to it (computer.js).
  const missing = wanted.filter((c) => !holds(r, spec.handle, c, spec.given?.[c]) && !(spec.first && firstUse(r, spec.handle, c)));
  const asker = askerIn(r, wanted);
  // What the phone is asked about first: this one thing (`through`). Not what comes with the job (`first`).
  const asks = asker ? wanted.filter((c) => !(spec.first && onlyThere(deviceOf(r), c)) && spec.given?.[c] === undefined && !closedTo(r, spec.handle, c)
    && (missing.includes(c) ? choiceOf(r, spec.handle, c) === null && spec.owner === carbon : choiceOf(r, spec.handle, c) === 'ask')) : [];
  if (missing.every((c) => asks.includes(c))) {
    if (asks.length) throw new Asks(carbon, r, asks[0], asker);
    if (spec.uses?.length && !useUp(carbon, spec)) throw new Asks(carbon, r, wanted[0], asker, true);
    return r;
  }
  const closed = missing.filter((c) => closedTo(r, spec.handle, c));
  if (closed.length) {
    const all = isOff(r) || closed.every((c) => modeOf(r, c) === 'off');
    throw new HttpError(403, 'phone_not_allowed', `${carbon} turned off ${capWords(closed)} on ${there} for ${all ? 'every silicon' : spec.id}.`, 'Only they can turn it on again: in Beetle, Phone tools.');
  }
  const asked = waitingOf(r).some((q) => q.handle === spec.handle && q.target === spec.target && missing.every((c) => q.caps.includes(c)));
  throw new HttpError(403, 'phone_not_allowed', `${carbon} hasn’t allowed you ${capWords(missing)} on ${there} yet.`, asked
    ? 'You asked, and they have not answered yet. Their answer comes to you as a [Beetle phone] message.'
    : `Ask them: beetle-interface ${groupOf(r)} request ${missing.join(' ')}${selector(r)} --why "what you want it for". They answer with a tap.`);
}

// What a silicon may use, part by part: allowed, ask (it has to ask), waiting (it asked), blocked
// (they said no to it) or off (for every silicon); and whether the phone's own setting is on.
function accessFor(r, handle) {
  const waits = waitingOf(r).filter((q) => q.handle === handle && q.target === r.target);
  const all = devicesOf(r);
  const own = specFor(r, handle)?.owner === r.carbon;
  return Object.fromEntries(capsOf(r).map(({ id: c }) => [c, {
    // What they chose, where a device knows of choices; `first`: to use it is enough, and they are asked then.
    ...(all.some(([, d]) => knowsChoices(d)) ? { choice: choiceOf(r, handle, c), ...(own && choiceOf(r, handle, c) === null && all.some(([, d]) => canPermit(d) || (knowsChoices(d) && onlyThere(d, c))) ? { first: true } : {}) } : {}),
    state: isOff(r) || modeOf(r, c) === 'off' ? 'off' : markOf(r, handle, c) === 'no' ? 'blocked' : may(r, handle, c) ? 'allowed' : waits.some((q) => q.caps.includes(c)) ? 'waiting' : 'ask',
    on_phone: r.carbon === specFor(r, handle)?.owner || may(r, handle, c) ? onPhone(r, c) : null,
  }]));
}

// What a device tells of itself, as one silicon may read it: some only with the part they belong to.
function signalsOf(d, r, handle) {
  if (!d.signals) return null;
  return Object.fromEntries(Object.entries(d.signals).filter(([k]) => !SIGNAL_CAP[k] || free(r, handle, SIGNAL_CAP[k])));
}

// A phone as one silicon may see it: the paired devices and the Wi-Fi network only with those parts.
function publicDevice([deviceId, d], r, handle) {
  if (isComputer(d)) {
    return { ...sourceOf(r, deviceId), platform: d.platform, os: d.os, app: d.app, tz: d.tz, online: onlineNow(r.carbon, deviceId) === true,
      battery: d.battery, charging: d.charging, seen_at: d.seen_at, signals: signalsOf(d, r, handle),
      access: accessFor(r, handle), levels: Object.fromEntries(Object.entries(levelsOf(d, handle)).filter(([c]) => may(r, handle, c))) };
  }
  return {
    ...(d.signals ? { signals: signalsOf(d, r, handle) } : {}),
    ...sourceOf(r, deviceId), platform: d.platform, os: d.os, app: d.app, tz: d.tz,
    // Only Apple's have Live Activities; off when the carbon turned them off for Beetle in iOS's settings.
    ...(isApple(d) ? { live_activities: d.can?.live === true } : {}),
    notifications: d.can?.notify ? 'on' : 'off', location: d.can?.location || 'off', exact_alarms: !!d.can?.exact_alarms, places: d.can?.places !== false,
    bluetooth: !!d.can?.bluetooth, paired: d.can?.bluetooth && free(r, handle, 'bluetooth') ? d.bluetooth || [] : [],
    wifi: !!d.can?.wifi, network: d.can?.wifi && free(r, handle, 'wifi') ? d.wifi || null : null,
    battery: d.battery, charging: d.charging, seen_at: d.seen_at,
  };
}

function presenceOf(r) {
  const phones = devicesOf(r).map(([, d]) => d);
  const inside = [...new Set(phones.flatMap((d) => d.inside || []))].filter((p) => r.places[p]);
  const location = phones.map((d) => d.location).filter(Boolean).sort((a, b) => (b.at || '').localeCompare(a.at || ''))[0] || null;
  const last = r.presence && { ...r.presence, device: refOf(r, r.presence.device) };
  return { inside, last, location };
}

export function status(spec, carbon, origin) {
  const whole = selected(read(carbon), spec.target);
  const r = handheld(whole);
  const phones = devicesOf(r);
  // Their Macs and PCs, which beetle-interface computer reaches.
  const computers = devicesOf(whole).filter(([, d]) => isComputer(d) && !spec.target).map(([id]) => sourceOf(whole, id));
  if (!spec.target && needsDevice(r, spec)) {
    return { carbon, installed: !!phones.length, select_device: true, devices: phones.map(([id]) => sourceOf(r, id)), ...(computers.length ? { computers } : {}), install: installOf(origin) };
  }
  if (!eligible(r, spec)) throw denied();
  const allowed = CAP_IDS.some((c) => may(r, spec.handle, c));
  const located = free(r, spec.handle, 'location');
  return {
    carbon, installed: phones.length > 0, allowed, push: push.enabled(),
    access: accessFor(r, spec.handle),
    devices: phones.map(([id, d]) => {
      const view = selected(r, refOf(r, id));
      if (carbon === spec.owner) return publicDevice([id, d], view, spec.handle);
      return { ...sourceOf(r, id),
        // Someone else's device tells how it is only to a silicon they allowed something on it.
        ...(d.signals && CAP_IDS.some((c) => may(view, spec.handle, c)) ? { signals: signalsOf(d, view, spec.handle) } : {}),
        ...(free(view, spec.handle, 'wifi') ? { network: d.wifi } : {}),
        ...(free(view, spec.handle, 'bluetooth') ? { paired: d.bluetooth } : {}) };
    }),
    ...(computers.length ? { computers } : {}),
    places: located ? Object.values(r.places).map(({ name, lat, lng, radius, set_by }) => ({ name, lat, lng, radius, set_by })) : [],
    rules: r.rules.filter((x) => x.handle === spec.handle),
    widgets: Object.values(r.widgets || {}).filter((w) => w.handle === spec.handle).map((w) => ({ id: w.id, title: w.title, placed: placedOn(r, w.key) })),
    widget_spots: may(r, spec.handle, 'widgets') ? spotsFor(r, spec.handle) : [],
    lives: livesOfRec(r).filter((l) => l.handle === spec.handle).map(publicLive),
    where: phones.length > 0 && located ? presenceOf(r) : null,
    install_url: installUrl(origin), install: installOf(origin),
  };
}

// ---------- for computer.js: their Macs and PCs ----------

export const view = selected;
export const deviceAt = deviceFor;
export const sourceAt = sourceFor;
export const siliconOf = (spec) => whoOf(spec);
export const tellSilicon = deliver;
// A computer this silicon may use these parts of (throws, saying why and what to ask for, if not).
export function computerFor(spec, carbon, target, origin, ...caps) {
  const r = ready({ ...spec, target, first: true }, carbon, origin, ...caps);
  const [key, d] = devicesOf(r)[0];
  return { key, d, r, source: sourceOf(r, key) };
}
// ---------- for actions.js: what a silicon does with a phone's newer parts ----------

// The phone or tablet a silicon may use this part of: the one it named, else the one of theirs that has it on,
// used last. Throws, saying why and what to ask for, if there is none.
export function phoneFor(spec, carbon, origin, cap) {
  const all = read(carbon);
  if (spec.target && isComputer(deviceFor(all, spec.target)?.[1])) throw bad('That is a computer, not a phone.', `Use beetle-interface computer --carbon ${carbon} --device ${spec.target}.`);
  const r = ready(spec, carbon, origin, cap);
  const list = devicesOf(r).filter(([key, d]) => !isComputer(d) && offers(d, cap) && holds(selected(all, refOf(all, key)), spec.handle, cap, spec.given?.[cap]))
    .sort(([, a], [, b]) => Number(settingOf(b, cap) === 'on') - Number(settingOf(a, cap) === 'on') || (b.seen_at || '').localeCompare(a.seen_at || ''));
  if (!list.length) throw denied();
  const [key, d] = list[0];
  // Part of the device works without its system's say (the torch), so the phone itself answers for that one.
  // They were just asked there, and the phone turns its own setting on as they answer: it says how that went.
  if (cap !== 'device' && !spec.tapped && settingOf(d, cap) !== 'on' && settingOf(d, cap) !== null) {
    throw new HttpError(409, 'off_on_phone', `${labelOf(cap)} is off for Beetle in ${d.name}’s own settings.`, `Send them a prompt to turn it on: beetle-interface phone request ${cap} --carbon ${carbon} --device ${refOf(all, key)} --why "…".`);
  }
  return { key, d, source: sourceOf(all, key), apple: isApple(d) };
}
// Into the phone's inbox, and the phone woken for it. `show`: it takes the carbon, so they are told.
export function giveToPhone(carbon, spec, item, show = false) {
  const made = change(carbon, (r) => addToInbox(r, { silicon: whoOf(spec), handle: spec.handle, link: null, chat: chatFor(spec, r), ...item }));
  nudge(carbon, true, show ? made.id : null, item.target);
}
export function takeBack(carbon, ids) {
  if (!read(carbon).inbox.some((i) => ids.includes(i.id))) return;
  change(carbon, (r) => { r.inbox = r.inbox.filter((i) => !ids.includes(i.id)); });
}
// Told apart from the rest by its silicon: only that one reads it in its events.
export function noteAction(carbon, { handle, part, action, state, device }) {
  change(carbon, (r) => { r.events = [...r.events, { id: `act-${id(6)}`, kind: 'action', handle, part, action, state, at: now(), source: sourceFor(r, device) }].slice(-LIMITS.events); });
}

// The app of one of the carbon's computers itself: its own id, and the sign-in it registered with.
export function itself(session, deviceId) {
  const r = peek(session.account.id);
  const d = Object.hasOwn(r.devices, deviceId) ? r.devices[deviceId] : null;
  if (!d || d.sid !== session.sid || !isComputer(d)) throw notFound('This computer has not signed in to Beetle yet.');
  return { r, d, target: refOf(r, deviceId) };
}
// The carbon's own signed-in phone.
export function phoneItself(session, deviceId) {
  const d = typeof deviceId === 'string' && Object.hasOwn(read(session.account.id).devices, deviceId) ? read(session.account.id).devices[deviceId] : null;
  return !!d && d.sid === session.sid && !isComputer(d) && !d.off;
}
// Their computers, as one silicon may know them.
// What a silicon and its carbon do with their devices so far (explored.js).
export function usedBy(spec, carbon) {
  const r = read(carbon);
  const devices = devicesOf(r);
  const views = devices.map(([id]) => selected(r, refOf(r, id)));
  const rules = r.rules.filter((x) => x.handle === spec.handle);
  return {
    devices: devices.map(([, d]) => ({ platform: d.platform })),
    allowed: CAP_IDS.filter((c) => views.some((v) => may(v, spec.handle, c))),
    rules: { all: rules.length, near: rules.filter((x) => conditions.leaves(x.when || {}).some((w) => w.kind === 'place' || w.kind === 'near')).length },
    widgets: Object.values(r.widgets || {}).filter((w) => w.handle === spec.handle && placedOn(r, w.key)).length,
  };
}

export function computersOf(spec, carbon, target) {
  const all = read(carbon);
  const list = devicesOf(all).filter(([key, d]) => isComputer(d) && (!target || refOf(all, key) === target));
  return list.map(([key, d]) => {
    const r = selected(all, refOf(all, key));
    if (!eligible(r, spec)) return sourceOf(all, key);
    const out = publicDevice([key, d], r, spec.handle);
    const some = spec.owner === carbon || CAP_IDS.some((c) => may(r, spec.handle, c));
    return some ? out : { ...sourceOf(all, key), access: out.access };
  });
}
// Something about a computer for the carbon's phones to show: a command that waits for their tap.
export function showOnPhones(carbon, spec, item) {
  const made = change(carbon, (r) => addToInbox(r, { silicon: whoOf(spec), handle: spec.handle, link: null, chat: chatFor(spec, r), text: '', ...item }));
  nudge(carbon, true, made.id);
}

// From Beetle itself and not from a silicon: a notice on each of their devices at once, wherever they are right now. Answers
// how many could be told at once; a computer, and a phone that no push reaches, show it when they next look.
export function fromBeetle(carbon, { title, text, link = null }) {
  const made = change(carbon, (r) => addToInbox(r, { id: `n_${id(6)}`, kind: 'notify', silicon: null, handle: null, title: clip(title, 80), text: clip(text, 500), link, chat: null }));
  feed.tell(carbon, { type: 'phone' });
  sendOn(carbon, `item:${made.id}`, { type: 'phone', item: made.id }).catch((e) => console.error('[beetle] a push:', e));
  return told(carbon);
}
// On how many of their devices a notice sounds at once, and what the clock says where they are.
export const told = (carbon) => devicesOf(peek(carbon)).filter(([, d]) => push.reaches(d) && d.can?.notify !== false).length;
export const clockOf = (carbon, at) => localTime(at, zoneOf(peek(carbon)));

// Wakes the phone to read what changed: at once when it can be pushed to, else at its next look.
// `show`: what changed is something to show the carbon, the id of its inbox item (an iPhone is
// then sent a notification its app fills in with that item, since iOS may not wake the app for less).
function nudge(carbon, urgent, show = null, target = null) {
  feed.tell(carbon, { type: 'phone' });
  const item = show ? read(carbon).inbox.find((i) => i.id === show) : null;
  // A muted account shows nothing: it is in Beetle when they look.
  const loud = loudness.now(carbon);
  if (show && loud.muted) return;
  if (!target) target = item?.target;
  if (item && (target || ['notify', 'ask', 'access'].includes(item.kind))) {
    const key = `item:${show}`;
    const r = read(carbon);
    const only = target ? devicesOf(r).filter(([deviceId]) => refOf(r, deviceId) === target).map(([deviceId]) => deviceId) : null;
    if (!target && waitsHere(carbon, item)) arrived(carbon, key, { type: 'phone', item: show });
    else { sendOn(carbon, key, { type: 'phone', item: show }, { only }); attention.save(carbon); }
    return;
  }
  const data = { type: 'phone', ...(show ? { item: show } : {}) };
  pushAll(carbon, show && loud.quiet ? softly(data) : data, { urgent, show: !!show, ttl: 3600, collapse: show || 'phone' }, target).catch(() => {});
}

// In quiet hours: without a sound. An app that can't do that gets none, as of a muted chat, and finds it when it next looks.
const softly = (data) => (d) => (d.hushes ? { ...data, quiet: true } : null);

// For no device in particular, and shown where they are: their phones needn't sound as well.
function waitsHere(carbon, item) {
  const where = feed.place(carbon);
  return !!where && (attention.isHandheld(where.kind) || where.items || item.kind === 'access');
}

const sent = new Map();                    // handle -> when it last notified, for the hourly limit
function notifyAllowed(handle) {
  const hour = Date.now() - 3600000;
  const list = (sent.get(handle) || []).filter((t) => t > hour);
  if (list.length >= LIMITS.notify) return false;
  list.push(Date.now());
  sent.set(handle, list);
  return true;
}

const whoOf = (spec) => ({ id: spec.id, name: spec.displayName || spec.id, uuid: spec.uuid || null, ...silicons.faceOf(spec), kind: 'silicon' });

function addToInbox(r, item) {
  r.seq = Math.max(r.seq + 1, Date.now());        // never goes back, even if this record is lost
  const entry = { seq: r.seq, at: now(), ...item };
  r.inbox = [...r.inbox.filter((i) => Date.now() - Date.parse(i.at) < 7 * 86400000), entry].slice(-LIMITS.inbox);
  return entry;
}

const givenOf = (spec) => (Object.keys(spec.given || {}).length ? { given: spec.given } : {});

// Something for the carbon's phone to show: into its inbox, and the phone woken to read it.
function toPhone(spec, carbon, origin, item, cap = 'notify') {
  ready(spec, carbon, origin, cap);
  if (!notifyAllowed(`${carbon}|${spec.handle}`)) throw new HttpError(429, 'too_many', `You sent ${LIMITS.notify} things to their phone in the last hour.`, 'Wait a while, or say it in the chat.');
  const made = change(carbon, (r) => addToInbox(r, { target: spec.target, silicon: whoOf(spec), handle: spec.handle, text: '', link: null, chat: chatFor(spec, r), ...givenOf(spec), ...item }));
  nudge(carbon, true, made.id);
  const r = selected(read(carbon), spec.target);
  const shown = devicesOf(r).some(([, d]) => d.can?.notify);
  return {
    ok: true, id: made.id,
    delivered: devicesOf(r).some(([, d]) => push.reaches(d)) ? 'now' : laterOn(r),
    ...(shown ? {} : { warning: `${carbon} has notifications off for Beetle on their phone, so it may not show.` }),
  };
}

// A silicon asks its carbon for parts of the phone it may not use yet. The request shows on their
// phone (a notification, and a prompt in the app) and in Beetle on the web; what they answer comes
// back as a [Beetle phone] message. For a part it may use already whose phone setting is off, the
// phone is asked to turn that on.
const asks = new Map();                    // handle -> when it last asked, for the daily limits
function askAllowed(key, limit) {
  const day = Date.now() - 86400000;
  const list = (asks.get(key) || []).filter((t) => t > day);
  if (list.length >= limit) return false;
  list.push(Date.now());
  asks.set(key, list);
  return true;
}

export function request(spec, carbon, body, origin) {
  const r0 = ready(spec, carbon, origin);
  const here = theirs(sourceFor(r0, r0.target));
  const group = groupOf(r0);
  const raw = (Array.isArray(body.caps) ? body.caps : String(body.caps || '').split(/[\s,]+/)).map((x) => String(x || '').trim().toLowerCase()).filter(Boolean);
  const named = raw.map((x) => ALIASES[x] || x);
  const wrong = named.find((x) => !CAP_IDS.includes(x));
  const has = capsOf(r0).map((c) => c.id);
  if (wrong) throw bad(`“${wrong}” is not a part of ${here}.`, `Ask for any of: ${has.join(', ')}.`);
  const caps = CAP_IDS.filter((c) => named.includes(c));
  if (!caps.length) throw bad('Ask for what?', `Any of: ${has.join(', ')}. For example: beetle-interface ${group} request ${group === 'computer' ? `terminal files${selector(r0)} --why "to run your project"` : `location triggers${selector(r0)} --why "to remind you when you get home"`}`);
  const lacks = caps.filter((c) => !has.includes(c));
  if (lacks.length) throw new HttpError(409, 'not_on_device', `${here === 'their phone' ? 'Their phone' : here} has no ${capWords(lacks)} for Beetle to use.`, `It has: ${has.join(', ')}.${lacks.some((c) => COMPUTER_ONLY.has(c)) && group === 'phone' ? ' A Mac or PC has the others: beetle-interface computer request …' : byCommand(r0, lacks)}`);
  const why = clip(body.why, 200);
  const allowed = caps.filter((c) => may(r0, spec.handle, c));
  const blocked = caps.filter((c) => closedTo(r0, spec.handle, c));
  const ask = caps.filter((c) => !allowed.includes(c) && !blocked.includes(c));
  const off = group === 'computer' ? [] : offOnPhone(r0, allowed);
  const out = { ok: true, asked: [], allowed, blocked, on_phone: off };
  const refused = blocked.length ? ` They turned ${capWords(blocked)} off for you: only they can change that.` : '';

  if (!ask.length) {
    if (!off.length) return { ...out, note: `${allowed.length ? `You may use ${capWords(allowed)} already.` : ''}${refused}`.trim() };
    // Allowed already, but off in the phone's own settings: the phone asks them to turn it on.
    if (!askAllowed(`setup:${carbon}|${spec.handle}`, LIMITS.setups)) throw new HttpError(429, 'too_many', `You asked them to turn settings on ${LIMITS.setups} times today.`, 'Say it in the chat instead.');
    const setup = `u_${id(6)}`;
    change(carbon, (r) => {
      r.requests = [...r.requests, { id: `x_${id(6)}`, handle: spec.handle, target: spec.target, silicon: whoOf(spec), caps: off, why, at: now(), state: 'allowed', answered_at: now(), by: 'settings', pending_phone: off }].slice(-60);
      addToInbox(r, { id: setup, kind: 'setup', target: spec.target, silicon: whoOf(spec), handle: spec.handle, title: '', text: why, link: null, chat: chatFor(spec, r), caps: off, device: null });
    });
    nudge(carbon, true, setup);
    return { ...out, note: `You may use ${capWords(allowed)} already, but ${capWords(off)} ${off.length > 1 ? 'are' : 'is'} off in the phone’s own settings. Their phone now asks them to turn ${off.length > 1 ? 'them' : 'it'} on; you hear when ${off.length > 1 ? 'they are' : 'it is'}, as a [Beetle phone] message.${refused}` };
  }

  const waits = waitingOf(r0).find((q) => q.handle === spec.handle && q.target === spec.target);
  if (waits && ask.every((c) => waits.caps.includes(c))) {
    return { ...out, request: waits.id, asked: waits.caps, waiting: true, note: `You asked for ${capWords(waits.caps)} already, and they have not answered yet. Their answer comes to you as a [Beetle phone] message.${refused}` };
  }
  if (!askAllowed(`ask:${carbon}|${spec.handle}`, LIMITS.requests)) throw new HttpError(429, 'too_many', `You asked them for access ${LIMITS.requests} times today.`, 'Wait for their answer, or say it in the chat.');
  const made = change(carbon, (r) => {
    let q = waitingOf(r).find((x) => x.handle === spec.handle && x.target === spec.target);
    if (q) {
      // A tap on an older device notification must not grant newly added capabilities.
      if (spec.target) q.id = `x_${id(6)}`;
      Object.assign(q, { caps: CAP_IDS.filter((c) => q.caps.includes(c) || ask.includes(c)), why: why || q.why, at: now() });
    } else {
      q = { id: `x_${id(6)}`, handle: spec.handle, target: spec.target, silicon: whoOf(spec), caps: ask, why, at: now(), state: 'waiting' };
      r.requests = [...r.requests.filter((x) => Date.now() - Date.parse(x.at) < 30 * 86400000), q].slice(-60);
    }
    addToInbox(r, { id: q.id, kind: 'access', target: spec.target, silicon: whoOf(spec), handle: spec.handle, title: askedFor(r, q).whole, text: quoted(q.why), link: null, chat: chatFor(spec, r), caps: q.caps });
    return { ...q };
  });
  nudge(carbon, true, made.id);
  if (group === 'computer') {
    const only = made.caps.filter((c) => ONLY_THERE.has(c));
    return { ...out, request: made.id, asked: made.caps, delivered: onlineNow(carbon, deviceFor(r0, spec.target)[0]) ? 'now' : 'when they next open Beetle on it',
      note: `They see your request in Beetle on ${here}${only.length ? `, the only place they can allow ${capWords(only)}` : ' and on the web'}. Their answer comes to you as a [Beetle phone] message.${allowed.length ? ` You may use ${capWords(allowed)} already.` : ''}${refused}` };
  }
  const r = selected(read(carbon), spec.target);
  const reach = devicesOf(r).some(([, d]) => push.reaches(d)) ? 'now' : 'when their phone next checks in, or as soon as they open Beetle';
  return {
    ...out, request: made.id, asked: made.caps, delivered: reach,
    note: `They see your request on their phone (${reach}) and in Beetle on the web. Their answer comes to you as a [Beetle phone] message.${allowed.length ? ` You may use ${capWords(allowed)} already.` : ''}${refused}`,
  };
}

export function notify(spec, carbon, body, origin) {
  const title = clip(body.title, 80);
  const text = clip(body.text, 500);
  const link = clip(body.link, 500);
  if (!title && !text) throw bad('What should the notification say? Give a title, text, or both.');
  if (link && !webLink(link)) throw bad('A link must start with https://.');
  return toPhone(spec, carbon, origin, { id: `n_${id(6)}`, kind: 'notify', title, text, link: link || null });
}

// A question with its answers as buttons (Yes and No unless given; at most three). With two or
// fewer, the carbon can also type an answer.
export function ask(spec, carbon, body, origin) {
  const question = clip(body.question, 200);
  if (!question) throw bad('What is the question?');
  const raw = Array.isArray(body.options) ? body.options : typeof body.options === 'string' ? body.options.split(',') : [];
  const options = [...new Set(raw.map((o) => clip(String(o ?? ''), 24)).filter(Boolean))];
  if (options.length > 3) throw bad('A question has three answers at most: their phone shows them as buttons.');
  const out = toPhone(spec, carbon, origin, { id: `q_${id(6)}`, kind: 'ask', title: question, text: clip(body.text, 300), options: options.length ? options : ['Yes', 'No'] });
  return { ...out, note: 'Their answer comes to you as a [Beetle phone] message.' };
}

// A photo the carbon takes with their phone's camera when they choose to; it comes into their
// chat with the silicon as a picture from them.
export function photo(spec, carbon, body, origin) {
  const prompt = clip(body.prompt, 200);
  if (!prompt) throw bad('A photo of what? Say what you need, e.g. "the label on the router".');
  const out = toPhone(spec, carbon, origin, { id: `p_${id(6)}`, kind: 'photo', title: prompt });
  return { ...out, note: 'When they take it, it comes into your chat with them as a picture from them. If they swipe it away, you hear that as a [Beetle phone] message.' };
}

// "25m", "90s", "1h30m", or seconds.
function secondsOf(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? Math.round(v) : NaN;
  const s = String(v ?? '').trim().toLowerCase().replace(/\s+/g, '');
  if (/^\d+$/.test(s)) return Number(s);
  const m = /^(?:(\d+)h)?(?:(\d+)m(?:in)?)?(?:(\d+)s)?$/.exec(s);
  return m && s ? Number(m[1] || 0) * 3600 + Number(m[2] || 0) * 60 + Number(m[3] || 0) : NaN;
}

function daysOf(v) {
  const days = (Array.isArray(v) ? v : String(v || '').split(',')).map((x) => String(x).trim().toLowerCase().slice(0, 3)).filter(Boolean);
  const wrong = days.find((x) => !DAYS.includes(x));
  if (wrong) throw bad(`"${wrong}" is not a day.`, 'Days are mon tue wed thu fri sat sun.');
  return DAYS.filter((x) => days.includes(x));
}

// An alarm (a time of day on the phone's clock, on some days or the next one) or a timer, offered
// for the carbon to set with one tap: it goes into their phone's own clock app.
export function alarm(spec, carbon, body, origin) {
  const label = clip(body.label, 60);
  let a;
  if (body.timer !== undefined && body.timer !== null && body.timer !== '') {
    const seconds = secondsOf(body.timer);
    if (!(seconds >= 1 && seconds <= 86400)) throw bad('A timer runs from 1 second to 24 hours.', 'Say 25m, 90s or 1h30m.');
    a = { timer: seconds };
  } else {
    const m = /^(\d{1,2}):(\d{2})$/.exec(String(body.time ?? '').trim());
    if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) throw bad('An alarm is a time of day on their phone’s clock, HH:MM.', 'Or a timer: --timer 25m.');
    a = { time: `${m[1].padStart(2, '0')}:${m[2]}`, days: daysOf(body.days) };
  }
  const out = toPhone(spec, carbon, origin, { id: `a_${id(6)}`, kind: 'alarm', title: label, alarm: a });
  const phones = selected(read(carbon), spec.target);
  const apple = allApple(phones);
  return { ...out, alarm: a, note: `It shows on their ${apple ? appleWords(phones) : 'phone'} for them to set with one tap${apple ? ' (an alarm Beetle keeps with iOS: it rings like the Clock’s, through silent mode and Focus)' : ''}. You hear when they set it, or swipe it away, as a [Beetle phone] message.` };
}

export async function where(spec, carbon, { fresh = false } = {}, origin) {
  let r = ready(spec, carbon, origin, 'location');
  const now0 = presenceOf(r);
  if (!fresh) return { ...now0, fresh: false };
  if (!spec.tapped && !devicesOf(r).some(([, d]) => d.can?.location && d.can.location !== 'off')) {
    throw new HttpError(409, 'no_location', `Location is off for Beetle in ${carbon}’s phone’s own settings.`, `Send them a setup prompt with beetle-interface phone request location${selector(r)} --why "…".`);
  }
  const ask = change(carbon, (rec) => addToInbox(rec, { id: `l_${id(6)}`, kind: 'locate', target: spec.target, silicon: whoOf(spec), handle: spec.handle, title: '', text: '', link: null, chat: null, ...givenOf(spec) }));
  nudge(carbon, true, null, spec.target);
  const key = `${carbon}|${ask.id}`;
  const answer = await new Promise((resolve) => {
    // No longer than its call waits, with what the carbon took to say yes.
    const timer = setTimeout(() => { waiting.delete(key); resolve(null); }, spec.tapped ? Math.max(0, Math.min(25000, spec.until - Date.now())) : 25000);
    waiting.set(key, (a) => { clearTimeout(timer); waiting.delete(key); resolve(a); });
  });
  r = ready(spec, carbon, origin, 'location');
  if (answer) return { inside: answer.inside.filter((p) => r.places[p]), last: presenceOf(r).last, location: answer.location, source: answer.source, fresh: true };
  return { ...presenceOf(r), fresh: false, pending: true, note: 'Their phone has not answered yet. Its answer comes to you as a [Beetle phone] message when it does.' };
}

export function places(spec, carbon, origin) {
  const r = ready(spec, carbon, origin, 'location');
  return { places: Object.values(r.places) };
}

// Why none of the carbon's phones can watch places, if none can: what the silicon should ask them for.
function placesWarning(r) {
  const { carbon } = r;
  const can = devicesOf(r).map(([, d]) => d.can || {});
  if (can.some((c) => c.location === 'always' && c.places !== false)) return null;
  if (can.some((c) => c.location === 'always')) return `${carbon}’s phone can’t watch places right now: ${allApple(r) ? 'iOS is not letting Beetle watch regions on it (Location Services may be off)' : 'Android’s location service (Google Location Accuracy) is off on it'}. They can turn it on in Beetle on their phone (Phone tools, Location).`;
  const ask = `beetle-interface phone request location${selector(r)} --why "…" puts it on their phone to turn on with a tap.`;
  if (can.some((c) => c.location === 'foreground')) return `${carbon}’s phone only knows where it is while Beetle is open. Rules on places need location all the time: ${ask}`;
  return `Location is off for Beetle in ${carbon}’s phone’s own settings. Rules on places need it all the time: ${ask}`;
}

export function putPlaceAs(spec, carbon, rawName, body, origin) {
  const name = placeName(rawName);
  const r = ready(spec, carbon, origin, 'location');
  if (spec.owner !== carbon && r.places[name] && r.places[name].set_by !== spec.id) {
    throw new HttpError(403, 'not_yours', 'Choose a different name. Someone else saved that place.');
  }
  let place;
  if (body.here === true) {
    const loc = presenceOf(r).location;
    if (!loc || Date.now() - Date.parse(loc.at) > 15 * 60000) throw bad('Beetle doesn’t know where their phone is right now.', `Ask it first: beetle-interface phone where --fresh${selector(r)}. Then save the place.`);
    place = placeFrom({ ...loc, radius: body.radius }, name, spec.id);
  } else place = placeFrom(body, name, spec.id);
  putPlace(carbon, name, place);
  nudge(carbon, false);
  const warning = placesWarning(r);
  return { ok: true, place, ...(warning ? { warning } : {}) };
}

export function removePlaceAs(spec, carbon, rawName, origin) {
  const name = placeName(rawName);
  const r = ready(spec, carbon, origin, 'location');
  const p = r.places[name];
  if (!p) throw notFound(`There is no place called "${name}".`);
  if (p.set_by !== spec.id) throw new HttpError(403, 'not_yours', `${p.set_by} saved “${name}”, so only they can remove it.`);
  const rules = dropPlace(carbon, name);
  nudge(carbon, false);
  return { ok: true, removed_rules: rules };
}

// "+30m", "+2h", "+1d"; "HH:MM" (the next one); "YYYY-MM-DD HH:MM" (in the phone's time zone); or a
// full date with its offset.
export function momentOf(text, tz, from = Date.now()) {
  const s = String(text || '').trim();
  let m = /^\+(\d{1,4})\s*(m|min|h|d)$/i.exec(s);
  if (m) return from + Number(m[1]) * { m: 60000, min: 60000, h: 3600000, d: 86400000 }[m[2].toLowerCase()];
  m = /^(\d{1,2}):(\d{2})$/.exec(s);
  if (m) {
    const today = partsIn(from, tz);
    let t = zoned(today.y, today.mo, today.d, Number(m[1]), Number(m[2]), tz);
    if (t <= from) t = zoned(today.y, today.mo, today.d + 1, Number(m[1]), Number(m[2]), tz);
    return t;
  }
  m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::\d{2})?$/.exec(s);
  if (m) return zoned(Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4]), Number(m[5]), tz);
  const t = Date.parse(s);
  return Number.isFinite(t) && /(?:Z|[+-]\d{2}:?\d{2})$/i.test(s) ? t : NaN;
}

function partsIn(t, tz) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }).formatToParts(new Date(t)).map((x) => [x.type, x.value]));
  return { y: Number(p.year), mo: Number(p.month), d: Number(p.day), h: Number(p.hour) % 24, mi: Number(p.minute), s: Number(p.second) };
}

// The moment a wall clock in `tz` shows this date and time.
function zoned(y, mo, d, h, mi, tz) {
  const want = Date.UTC(y, mo - 1, d, h, mi);
  let t = want;
  for (let i = 0; i < 3; i += 1) {
    const p = partsIn(t, tz);
    const shown = Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi);
    if (shown === want) break;
    t += want - shown;
  }
  return t;
}

// One condition of a rule, checked against what their phone has.
function whenFrom(w, r) {
  const tz0 = zoneOf(r);
  let when;
  if (conditions.NEW_KINDS.includes(w.kind)) return conditions.readNew(w, { days: daysOf, zone: (tz) => (tz && validZone(tz) ? tz : tz0), signals: SIGNALS });
  if (w.kind === 'place') {
    const place = placeName(w.place);
    if (!r.places[place]) {
      const known = Object.keys(r.places);
      throw bad(`There is no place called "${place}".`, known.length ? `Their places: ${known.join(', ')}. Or save it: beetle-interface phone places set ${place}${selector(r)} --lat … --lng …` : `Save it first: beetle-interface phone places set ${place}${selector(r)} --lat … --lng … (or --here), or ask them to save it in Beetle on their phone.`);
    }
    when = { kind: 'place', place, event: w.event === 'exit' || w.event === 'leave' ? 'exit' : 'enter' };
  } else if (w.kind === 'time' && w.at) {
    const tz = w.tz && validZone(w.tz) ? w.tz : tz0;
    const t = momentOf(w.at, tz);
    if (!Number.isFinite(t)) throw bad(`"${w.at}" is not a time Beetle understands.`, 'Say +30m, +2h, 14:30, 2026-12-09 09:00, or a full date with its offset.');
    if (t < Date.now() - 60000) throw bad('That time has passed.');
    if (t > Date.now() + 366 * 86400000) throw bad('A reminder can be set up to a year ahead.');
    when = { kind: 'time', at: new Date(t).toISOString(), tz };
  } else if (w.kind === 'time' && w.time) {
    const m = /^(\d{1,2}):(\d{2})$/.exec(String(w.time));
    if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) throw bad('A time of day is HH:MM, from 00:00 to 23:59.');
    const tz = w.tz && validZone(w.tz) ? w.tz : tz0;
    when = { kind: 'time', time: `${m[1].padStart(2, '0')}:${m[2]}`, days: daysOf(w.days), tz };
  } else if (w.kind === 'bluetooth') {
    const device = clip(w.device, 60);
    const paired = pairedOf(r);
    if (!device) throw bad('Which Bluetooth device? Its name as their phone shows it: the car, their headphones…', paired.length ? `Paired with their phone: ${paired.join(', ')}.` : undefined);
    when = { kind: 'bluetooth', device, event: ['disconnect', 'disconnected', 'off', 'exit', 'leave'].includes(w.event) ? 'disconnect' : 'connect' };
  } else if (w.kind === 'wifi') {
    const network = clip(w.network, 60);
    const on = networksOf(r);
    if (!network) throw bad('Which Wi-Fi network? Its name as their phone shows it, or part of it.', on.length ? `Their phone is on “${on[0]}” now.` : undefined);
    when = { kind: 'wifi', network, event: ['disconnect', 'disconnected', 'off', 'exit', 'leave'].includes(w.event) ? 'disconnect' : 'connect' };
  } else if (w.kind === 'near') {
    const what = clip(w.what ?? w.near ?? w.query, 60);
    if (!what) throw bad('Near what? A kind of place in a few words: "flower shop", "pharmacy", "ATM", or a name ("Starbucks").');
    const within = w.within === undefined || w.within === null || w.within === '' ? 400 : num(Number(w.within), 50, 3000);
    if (within === null) throw bad('“within” is how near, in metres: from 50 to 3000 (walking distance is about 400).');
    const again = w.again === undefined || w.again === null || w.again === '' ? 180 : num(Number(w.again), 10, 10080);
    if (again === null) throw bad('“again” is how many minutes pass before it may fire again: from 10 to 10080 (a week).');
    const tags = nearby.tagsOf(w.tags);
    when = { kind: 'near', what, within: Math.round(within), again: Math.round(again), ...(tags.length ? { tags } : {}), ...(w.beside ? { beside: nearby.besideOf(w.beside) } : {}) };
  } else throw bad('When should it fire? A place (when.kind "place"), near a kind of place (when.kind "near"), a time (when.kind "time"), a part of the day (when.kind "between"), a Bluetooth device (when.kind "bluetooth"), a Wi-Fi network (when.kind "wifi"), an app (when.kind "app"), the battery (when.kind "battery"), charging (when.kind "charging") or another signal (when.kind "signal").', 'Several together: { "all": [ … ] }, { "any": [ … ] } or { "not": … }.');
  return when;
}

function ruleFrom(body, spec, r, when) {
  const n = body.notify && typeof body.notify === 'object' ? body.notify : {};
  const notify = clip(n.title, 80) || clip(n.text, 300) ? { title: clip(n.title, 80), text: clip(n.text, 300) } : null;
  const ting = body.ting !== false;
  if (!notify && !ting) throw bad('That rule would do nothing.', 'Give it a notification (title or text), or let it tell you when it fires.');
  return {
    id: `r_${id(5)}`, silicon: spec.id, handle: spec.handle, label: clip(body.label, 80), when, notify, ting,
    once: body.once === true || (when.kind === 'time' && !!when.at), paused: false, created_at: now(), fired_at: null,
  };
}

// The names of the Bluetooth devices paired with the carbon's phones (those that let Beetle see them).
const pairedOf = (r) => [...new Set(devicesOf(r).flatMap(([, d]) => (d.can?.bluetooth ? d.bluetooth || [] : [])))];

// The Wi-Fi networks the carbon's phones are on now (those that let Beetle see it).
const networksOf = (r) => [...new Set(devicesOf(r).map(([, d]) => (d.can?.wifi ? d.wifi : null)).filter(Boolean))];

// Why a rule on a Wi-Fi network may not fire.
function wifiWarning(carbon, r) {
  // iOS runs no app the moment the network changes: the app looks when it next wakes.
  if (allApple(r) && devicesOf(r).some(([, d]) => d.can?.wifi)) return `${carbon}’s phone is an ${appleWords(r)}: it looks at its Wi-Fi network only when Beetle wakes, so this rule can fire minutes late. A rule on a place fires on the spot.`;
  if (devicesOf(r).some(([, d]) => d.can?.wifi)) return null;
  return `${carbon}’s phone doesn’t let Beetle see its Wi-Fi network yet, so the rule waits. beetle-interface phone request wifi${selector(r)} --why "…" puts it on their phone to turn on with a tap.`;
}

// Why a rule on a Bluetooth device may not fire: what the silicon should know, or ask them for.
function bluetoothWarning(carbon, r, device) {
  // Nothing to ask them for: iOS shows an app only the audio device in use, and only while the app runs.
  if (allApple(r)) return `${carbon}’s phone is an ${appleWords(r)}: iOS tells Beetle only of audio devices (a car, headphones), and only while Beetle is awake, so this rule fires late (when Beetle next runs) or not at all. A rule on a place or a time is surer.`;
  if (!devicesOf(r).some(([, d]) => d.can?.bluetooth)) return `${carbon}’s phone doesn’t let Beetle see Bluetooth connections yet, so the rule waits. beetle-interface phone request bluetooth${selector(r)} --why "…" puts it on their phone to turn on with a tap.`;
  const paired = pairedOf(r);
  const want = device.toLowerCase();
  if (!paired.length) return `Their phone has no Bluetooth devices paired yet, so it fires only once one called “${device}” is.`;
  if (!paired.some((n) => n.toLowerCase().includes(want))) return `None of the devices paired with their phone is called “${device}”, so it fires only once one is. Paired: ${paired.join(', ')}.`;
  return null;
}

// Why a rule on a kind of place may not fire. An iPhone looks places up on Apple's map itself; an
// Android phone asks Beetle, which asks the map it was given (nearby.js).
function nearWarning(carbon, r) {
  if (!devicesOf(r).some(([, d]) => d.spots)) return `${carbon}’s Beetle app is from before rules on a kind of place, so the rule waits until they update it.`;
  if (nearby.enabled() || allApple(r)) return null;
  return `${carbon}’s Android phone finds places through Beetle, and this Beetle has no map to ask (BEETLE_PLACES is off), so the rule waits.`;
}

// The places near a phone that its rules on a kind of place wait for: the phone asks as it moves,
// and watches for the ones it is told. Only for rules their silicons may still keep.
export async function near(session, body) {
  const carbon = session.account.id;
  const lat = num(body?.lat, -90, 90);
  const lng = num(body?.lng, -180, 180);
  if (lat === null || lng === null) throw bad('Where? lat and lng.');
  const radius = Math.round(num(body.radius, 300, 5000) ?? 2000);
  const r = read(carbon);
  const want = Array.isArray(body.rules) ? new Set(body.rules.map(String)) : null;
  // Each kind of place a rule waits for: by the rule's id, or, inside several conditions, by the id and which
  // one of its `near` conditions it is, counted from 0 as they are written: r_12345#0.
  const rules = r.rules.filter((x) => !x.paused && (!x.target || deviceFor(r, x.target)?.[1].sid === session.sid) && ruleMay(selected(r, x.target), x))
    .flatMap((x) => (conditions.groupOf(x.when) ? conditions.nears(x.when).map((w, i) => ({ id: `${x.id}#${i}`, when: w })) : x.when?.kind === 'near' ? [x] : []))
    .filter((x) => !want || want.has(x.id) || want.has(x.id.split('#')[0]));
  const found = {};
  let ok = nearby.enabled();
  for (const rule of rules) {
    try {
      found[rule.id] = (await nearby.find(rule.when, lat, lng, Math.max(radius, rule.when.within + 200))).slice(0, 12);
    } catch (e) {
      ok = false;
      console.error(`[beetle] Places near ${carbon} could not be looked up: ${e.message}`);
    }
  }
  return { ok, area: { lat, lng, radius }, found };
}

export function rules(spec, carbon, origin) {
  return { rules: ready(spec, carbon, origin).rules.filter((x) => x.handle === spec.handle).map((x) => ruleShown(x)) };
}

// A rule before their phone is asked about it: in words, and whether it can be one at all. What is wrong with it is
// said without what their phone has (its places, what is paired), which the silicon may not know yet.
function ruleWanted(body) {
  const n = body.notify && typeof body.notify === 'object' ? body.notify : {};
  const when = body.when && typeof body.when === 'object' ? body.when : {};
  let says = '';
  try { says = conditions.says(when); } catch { /* as it was written, then */ }
  return [`Set a trigger: ${says || JSON.stringify(when)}`, says ? JSON.stringify(when) : '', clip(n.title, 80), clip(n.text, 300), body.ting === false ? '' : 'It is told when that happens.'].filter(Boolean).join('\n');
}
function checkRule(spec, body, r) {
  const asked = body.when && typeof body.when === 'object' && !Array.isArray(body.when) ? body.when : {};
  let when;
  try { when = conditions.read(asked, (w) => (w.kind === 'place' ? { kind: 'place', place: placeName(w.place), event: 'enter' } : whenFrom(w, r))); } catch (e) { throw e instanceof HttpError ? new HttpError(e.status, e.code, e.message) : e; }
  ruleFrom(body, spec, r, when);
}

export function addRule(spec, carbon, body, origin) {
  const asked = body.when && typeof body.when === 'object' && !Array.isArray(body.when) ? body.when : {};
  // What it may use comes first: what is wrong with a condition can say what their phone has.
  let needs = [];
  try { needs = capsOfWhen(asked); } catch { /* said below, as it is read */ }
  const view = ready(spec, carbon, origin, 'triggers', ...needs);
  const when = conditions.read(asked, (w) => whenFrom(w, view));
  // Told now if none of their devices could ever tell this, and which condition it is.
  const all = devicesOf(view);
  const cannot = all.map(([id, d]) => ({ id, d, no: conditions.lacking(when, d) }));
  if (cannot.every((x) => x.no)) {
    const { id, no } = cannot.find((x) => !x.no.old) || cannot[0];
    throw new HttpError(409, 'cannot_tell', `${sourceOf(view, id).name} can’t keep that rule. The condition “${conditions.says(no.when)}”: ${no.why}.`, no.hint);
  }
  const rule = change(carbon, (r) => {
    const made = ruleFrom(body, spec, view, when);
    if (spec.target) made.target = spec.target;
    Object.assign(made, givenOf(spec));
    if (r.rules.filter((x) => x.handle === spec.handle).length >= LIMITS.rules) throw bad(`You have ${LIMITS.rules} rules on their phone already.`, 'Remove one first: beetle-interface phone rules rm ID');
    if (r.rules.length >= LIMITS.carbonRules) throw bad('Their phone has as many rules as it keeps.', 'Remove one first.');
    r.rules.push(made);
    return made;
  });
  nudge(carbon, false);
  const can = devicesOf(view).map(([, d]) => d.can || {});
  const each = conditions.leaves(rule.when);
  const of = (kind) => each.find((w) => w.kind === kind);
  const unsaid = each.find((w) => w.kind === 'signal' && !all.some(([, d]) => d.signals?.[w.name] !== undefined));
  const warning = (of('place') && placesWarning(view))
    || (of('near') && (placesWarning(view) || nearWarning(carbon, view)))
    || (of('bluetooth') && bluetoothWarning(carbon, view, of('bluetooth').device))
    || (of('wifi') && wifiWarning(carbon, view))
    || (unsaid ? `Their ${groupOf(view)} has not told “${unsaid.name}” of itself so far, so the rule waits until it does.` : null)
    || (rule.notify && !can.some((c) => c.notify) ? `${carbon} has Beetle’s notifications off, so the notification may not show.` : null);
  return { ok: true, rule: ruleShown(rule), ...(warning ? { warning } : {}) };
}

export function removeRuleAs(spec, carbon, ruleId, origin) {
  ready(spec, carbon, origin);
  change(carbon, (r) => {
    const rule = ruleOf(r, ruleId);
    if (spec.target && rule.target !== spec.target) throw notFound('No such rule on this device.');
    if (rule.handle !== spec.handle) throw new HttpError(403, 'not_yours', 'That rule is another silicon’s.');
    r.rules = r.rules.filter((x) => x.id !== ruleId);
  });
  nudge(carbon, false);
  return { ok: true };
}

export function eventsFor(spec, carbon, origin) {
  const r = ready(spec, carbon, origin);
  // Its own, and what the phone said of itself where this silicon may know that.
  const about = { place: 'location', location: 'location', wifi: 'wifi', widget: 'widgets', answer: 'notify' };
  const events = r.events.filter((e) => {
    if (e.handle && e.handle !== spec.handle) return false;
    if (e.kind === 'action') return may(r, spec.handle, e.part);
    if (e.kind === 'rule') {
      if (!may(r, spec.handle, 'triggers')) return false;
      if (e.needs) return e.needs.every((c) => may(r, spec.handle, c));
      const cap = e.sensor || (e.place || e.near ? 'location' : e.network ? 'wifi' : e.device ? 'bluetooth' : null);
      return !cap || free(r, spec.handle, cap);
    }
    return about[e.kind] && (e.handle ? may : free)(r, spec.handle, about[e.kind]);
  });
  return { carbon, events: events.map(({ handle, needs, ...e }) => ({ ...e, carbon })) };
}

// ---------- widgets on their home screen ----------

// Whether any of the carbon's phones has this widget on its home screen.
const placedOn = (r, key) => devicesOf(r).some(([, d]) => (d.placed || []).includes(key));

const widgetSets = new Map();              // handle -> when it last changed a widget, for the hourly limit
function widgetSetAllowed(handle) {
  const hour = Date.now() - 3600000;
  const list = (widgetSets.get(handle) || []).filter((t) => t > hour);
  if (list.length >= LIMITS.widgetSets) return false;
  list.push(Date.now());
  widgetSets.set(handle, list);
  return true;
}

function widgetId(raw) {
  const wid = String(raw ?? '').trim().toLowerCase();
  if (!widgets.ID.test(wid)) throw bad('A widget needs a short id: lowercase letters, digits and dashes.', 'Like bus, groceries or trip-countdown.');
  return wid;
}

// Preserve old spot names when unambiguous. A selected device uses its public reference.
const spotRef = (r, deviceId, spotId) => {
  const prefix = deviceId.slice(0, 8).toLowerCase();
  const unique = devicesOf(r).every(([id]) => id === deviceId || !id.toLowerCase().startsWith(prefix));
  return `${r.target || (unique ? prefix : refOf(r, deviceId))}-${spotId}`;
};

// Every Beetle widget on the carbon's home screens, as one silicon may see them: where, how big,
// and what it shows (its own by id; another silicon's only as that).
function spotsFor(r, handle) {
  return devicesOf(r).flatMap(([deviceId, d]) => (d.spots || []).map((s) => {
    const key = s.pin || d.shows?.[s.id] || null;
    const w = key ? r.widgets?.[key] : null;
    return {
      spot: spotRef(r, deviceId, s.id), phone: d.name, kind: kindOf(d), size: s.size, ...(s.slot ? { widget: `Silicon Widget #${s.slot}` } : {}),
      shows: !w ? null : w.handle === handle ? w.id : 'another silicon’s widget',
      ...(s.pin ? { pinned: true } : {}),
    };
  }));
}

// What a silicon sees of its widget: the description as it is now (ticks as their phone has them),
// and the spots it shows in.
function publicWidget(r, w) {
  const { key, handle, silicon, chat, placed_at, given, ...rest } = w;
  const spots = spotsFor(r, handle).filter((s) => s.shows === w.id).map((s) => s.spot);
  return { ...rest, placed: placedOn(r, key), placed_at: placed_at || null, ...(spots.length ? { spots } : {}) };
}

export function widgetsOf(spec, carbon, origin) {
  const r = ready(spec, carbon, origin, 'widgets');
  const mine = Object.values(r.widgets || {}).filter((w) => w.handle === spec.handle);
  return { widgets: mine.map((w) => publicWidget(r, w)), spots: spotsFor(r, spec.handle), limit: LIMITS.widgets };
}

// Puts one of its widgets in a spot: an empty one, or one that shows a widget of its own. A spot
// the carbon chose a widget for themself, or that shows another silicon's, is not its to change.
export function placeWidget(spec, carbon, rawId, body, origin) {
  const wid = widgetId(rawId);
  ready(spec, carbon, origin, 'widgets');
  const key = `${spec.handle}/${wid}`;
  const ref = String(body?.spot ?? '').trim().toLowerCase();
  const out = change(carbon, (r) => {
    const w = r.widgets?.[key];
    if (!w || w.target !== spec.target) throw new HttpError(404, 'not_found', `You have no widget called “${rawId}”.`, `Make it first: beetle-interface phone widget set ${wid} --title …`);
    const view = selected(r, spec.target);
    const all = spotsFor(view, spec.handle);
    const hit = devicesOf(view).flatMap(([deviceId, d]) => (d.spots || []).map((s) => ({ deviceId, d, s }))).find((x) => spotRef(view, x.deviceId, x.s.id) === ref);
    if (!hit) throw new HttpError(404, 'no_such_spot', ref ? `There is no spot “${ref}” on their home screens.` : 'Which spot? --spot names it.', all.length ? `Spots: ${all.map((x) => `${x.spot} (${x.widget ? `${x.widget}, ` : ''}${x.size}, ${x.shows ? `shows ${x.shows}` : 'empty'})`).join('; ')}.` : 'They have no Beetle widget on a home screen yet. Offer yours: beetle-interface phone widget offer ' + wid);
    if (hit.s.pin) throw new HttpError(403, 'pinned', `${carbon} chose what that spot shows themself, so it stays.`, 'Use another spot, or offer your widget so they can add one.');
    const there = hit.d.shows?.[hit.s.id];
    const current = r.widgets?.[there];
    if (current && current.handle !== spec.handle && keepsGoing(selected(r, refOf(r, hit.deviceId)), current, 'widgets')) throw new HttpError(403, 'not_yours', 'That spot shows another silicon’s widget.', 'Use an empty spot or one of your own.');
    hit.d.shows = { ...(hit.d.shows || {}), [hit.s.id]: key };
    fillSpots(r, hit.deviceId);
    return { firsts: firstsOn(r, hit.deviceId), w: r.widgets[key], size: hit.s.size, phone: hit.d.name };
  });
  nudge(carbon, true);
  const r = selected(read(carbon), spec.target);
  return { ok: true, widget: publicWidget(r, out.w), spot: ref, size: out.size, note: `“${out.w.title}” shows in that ${out.size} spot on ${out.phone} ${devicesOf(r).some(([, d]) => push.reaches(d)) ? 'now' : laterOn(r)}.` };
}

export function widgetOf(spec, carbon, rawId, origin) {
  const r = ready(spec, carbon, origin, 'widgets');
  const w = r.widgets?.[`${spec.handle}/${widgetId(rawId)}`];
  if (!w) throw notFound(`You have no widget called “${rawId}”.`);
  return { widget: publicWidget(r, w) };
}

// Makes the widget, or changes it: what it shows is all of `body` (what it leaves out goes). A new
// one is offered on their phone to put on the home screen, unless `quiet`.
export function putWidget(spec, carbon, rawId, body, origin) {
  const wid = widgetId(rawId);
  const r0 = ready(spec, carbon, origin, 'widgets');
  const desc = widgets.describe(body, { tz: zoneOf(r0), moment: momentOf });
  if (!widgetSetAllowed(`${carbon}|${spec.handle}`)) throw new HttpError(429, 'too_many', `You changed your widgets ${LIMITS.widgetSets} times in the last hour.`, 'A widget is for what changes every few minutes at most. Change it less often.');
  const key = `${spec.handle}/${wid}`;
  const made = change(carbon, (r) => {
    r.widgets = r.widgets || {};
    const was = r.widgets[key];
    if (was && was.target !== spec.target) throw bad('That widget ID is in use on another device. Choose another ID.');
    if (!was) {
      if (Object.values(r.widgets).filter((w) => w.handle === spec.handle).length >= LIMITS.widgets) throw bad(`You have ${LIMITS.widgets} widgets on their phone already.`, 'Change one of them, or remove one: beetle-interface phone widget rm ID');
      if (Object.keys(r.widgets).length >= LIMITS.carbonWidgets) throw bad('Their phone keeps as many widgets as it can.', 'Change one of yours instead.');
    }
    const at = now();
    r.widgets[key] = { key, id: wid, target: spec.target, handle: spec.handle, silicon: whoOf(spec), chat: chatFor(spec, r), ...desc, created_at: was?.created_at || at, updated_at: at, placed_at: was?.placed_at || null, ...(was?.given ? { given: was.given } : {}), ...givenOf(spec) };
    // A new one goes straight into an empty Beetle widget on their home screen, where there is one.
    const firsts = was ? [] : fillAll(r);
    return { w: r.widgets[key], fresh: !was, filled: firsts.some((f) => f.key === key) };
  });
  let offered = null;
  if (made.fresh && !made.filled && body.quiet !== true) {
    try {
      offered = toPhone(spec, carbon, origin, { id: `w_${id(6)}`, kind: 'widget', title: made.w.title, widget: key }, 'widgets');
    } catch (e) {
      if (e.status !== 429) throw e;       // too many notifications this hour: made, but not offered
    }
  }
  if (!offered) nudge(carbon, made.fresh);
  const r = selected(read(carbon), spec.target);
  const placed = placedOn(r, key);
  const reach = devicesOf(r).some(([, d]) => push.reaches(d)) ? 'now' : laterOn(r);
  const note = made.filled
    ? `They had an empty Beetle widget on their home screen, so it shows there ${reach} (beetle-interface phone widget spots lists them; --spot moves it). Taps on its buttons, and ticks, come to you as [Beetle phone] messages.`
    : made.fresh
    ? `${offered ? (allApple(r) ? `Their ${appleWords(r)} tells them it is there to add ${reach}: on iOS only they can add a widget (to the home screen, or the lock screen). You hear when they do.` : `Their phone offers to put it on the home screen ${reach}. You hear when they do.`) : 'Offer it to them when the time is right: beetle-interface phone widget offer ' + wid} Taps on its buttons, and ticks, come to you as [Beetle phone] messages.`
    : placed ? `It changes on their home screen ${reach}.` : `It isn’t on their home screen yet. Offer it again: beetle-interface phone widget offer ${wid}`;
  return { ok: true, widget: publicWidget(r, made.w), new: made.fresh, offered: !!offered, delivered: reach, note, ...(offered?.warning ? { warning: offered.warning } : {}) };
}

// Offers a widget it made for their home screen again: their phone shows it with "Add to home screen".
export function offerWidget(spec, carbon, rawId, origin) {
  const wid = widgetId(rawId);
  const r = ready(spec, carbon, origin, 'widgets');
  const key = `${spec.handle}/${wid}`;
  const w = r.widgets?.[key];
  if (!w) throw new HttpError(404, 'not_found', `You have no widget called “${rawId}”.`, `Make it first: beetle-interface phone widget set ${wid} --title …`);
  if (placedOn(r, key)) return { ok: true, placed: true, note: 'It is on their home screen already.' };
  const out = toPhone(spec, carbon, origin, { id: `w_${id(6)}`, kind: 'widget', title: w.title, widget: key }, 'widgets');
  return { ...out, placed: false, note: `${allApple(r) ? `Their ${appleWords(r)} tells them how to add it (on iOS only they can add a widget)` : 'Their phone offers to put it on the home screen'}. You hear when they do, as a [Beetle phone] message.` };
}

export function removeWidget(spec, carbon, rawId, origin) {
  const wid = widgetId(rawId);
  ready(spec, carbon, origin);
  const key = `${spec.handle}/${wid}`;
  const firsts = change(carbon, (r) => {
    if (!r.widgets?.[key] || r.widgets[key].target !== spec.target) throw notFound(`You have no widget called “${rawId}”.`);
    delete r.widgets[key];
    return fillAll(r);                     // its spot takes a widget that showed nowhere, if there is one
  });
  nudge(carbon, false);
  tellPlaced(carbon, firsts);
  return { ok: true };
}

// ---------- a silicon's own Live Activity (iPhones and iPads) ----------

const liveNow = (l) => Date.now() - Date.parse(l.started_at) < activity.LASTS;
const livesOfRec = (r) => Object.values(r.lives || {}).filter(liveNow);

// The Live Activities the carbon's silicons run, as the app draws them (and keeps in step with while
// it is open): only those of silicons still theirs, and still allowed notifications.
function livesFor(r, mine) {
  return livesOfRec(r)
    .filter((l) => mine.has(l.handle) && keepsGoing(r, l, 'notify'))
    .sort((a, b) => (a.started_at || '').localeCompare(b.started_at || ''))
    .map((l) => ({ key: l.key, id: l.id, handle: l.handle, chat: l.chat, silicon: whoOf(mine.get(l.handle)), ...activity.stateOf(l), updated_at: l.updated_at }));
}

// What a silicon sees of its own: the description as it is, when iOS ends it, and on how many of
// their devices it is up.
function publicLive(l) {
  const { key, handle, silicon, chat, tokens, started, given, ...rest } = l;
  return { ...rest, ends_at: new Date(Date.parse(l.started_at) + activity.LASTS).toISOString(), showing: Object.keys(tokens || {}).length };
}

const liveSets = new Map();               // handle -> when it last changed one, for the hourly limit
function liveSetAllowed(handle) {
  const hour = Date.now() - 3600000;
  const list = (liveSets.get(handle) || []).filter((t) => t > hour);
  if (list.length >= LIMITS.liveSets) return false;
  list.push(Date.now());
  liveSets.set(handle, list);
  return true;
}

function liveId(raw) {
  const lid = String(raw ?? '').trim().toLowerCase();
  if (!activity.ID.test(lid)) throw bad('A Live Activity needs a short id: lowercase letters, digits and dashes.', 'Like cab, order or boarding.');
  return lid;
}

// Not waited on for longer than this: Apple's answer to a push must not hold a silicon's command up.
const soon = (jobs) => Promise.race([
  Promise.all(jobs).then((list) => list.filter(Boolean).length),
  new Promise((resolve) => { setTimeout(() => resolve(-1), 4000).unref(); }),
]);

// Tells their iPhones: a change, where the activity is up (Beetle has its token); a start, where
// it is not and has not been started yet. Says how many were told (-1: Apple has not answered yet).
function tellLive(carbon, live, who, alert = '') {
  if (!push.enabled('ios')) return Promise.resolve(0);
  const r = selected(read(carbon), live.target);
  return soon(applesOf(r).map(async ([deviceId, d]) => {
    if (!keepsGoing(selected(r, refOf(r, deviceId)), live, 'notify')) return false;
    const t = live.tokens?.[deviceId];
    if (t) {
      const out = await activity.update(t, live, who, alert);
      // Over on that phone (swiped away, or iOS ended it): not told again.
      if (out === 'gone') change(carbon, (x) => { if (x.lives?.[live.key]?.tokens?.[deviceId]?.token === t.token) delete x.lives[live.key].tokens[deviceId]; });
      return out === 'sent';
    }
    if (!d.live_start || live.started?.[deviceId]) return false;
    const out = await activity.start(d, live, who);
    if (out === 'gone') change(carbon, (x) => { if (x.devices[deviceId]?.live_start === d.live_start) x.devices[deviceId].live_start = null; });
    if (out === 'sent') change(carbon, (x) => { const l = x.lives?.[live.key]; if (l) l.started = { ...(l.started || {}), [deviceId]: now() }; });
    return out === 'sent';
  }));
}

const endOn = (live, keep = 0, but = null) => soon(Object.entries(live.tokens || {}).filter(([deviceId]) => deviceId !== but).map(async ([, t]) => (await activity.end(t, live, keep)) === 'sent'));

// After the carbon changed who may notify them: the Live Activities of silicons that no longer may, end.
function settleLives(carbon) {
  const gone = change(carbon, (r) => {
    const out = Object.values(r.lives || {}).filter((l) => (l.target && !deviceFor(r, l.target)) || !keepsGoing(selected(r, l.target), l, 'notify'));
    for (const l of out) delete r.lives[l.key];
    return out;
  });
  for (const l of gone) endOn(l).catch(() => {});
}

export function livesOf(spec, carbon, origin) {
  const r = ready(spec, carbon, origin);
  return { lives: livesOfRec(r).filter((l) => l.handle === spec.handle).map(publicLive), limit: LIMITS.lives, iphone: applesOf(r).length > 0 };
}

// Starts the Live Activity, or changes it: what it shows is all of `body` (what it leaves out goes).
// `alert`: words that light their screen up with a change (a start always does).
export async function putLive(spec, carbon, rawId, body, origin) {
  const lid = liveId(rawId);
  const r0 = ready(spec, carbon, origin, 'notify');
  if (!applesOf(r0).length) {
    throw new HttpError(409, 'no_iphone', `${carbon} has Beetle on an Android phone, and a Live Activity is something only an iPhone or iPad has.`, 'A widget does much the same on its home screen (beetle-interface phone widget set ID --title …), or notify them (beetle-interface phone notify …).');
  }
  const desc = activity.describe(body, { tz: zoneOf(r0), moment: momentOf });
  const alert = clip(body.alert, 120);
  if (!liveSetAllowed(`${carbon}|${spec.handle}`)) throw new HttpError(429, 'too_many', `You changed your Live Activities ${LIMITS.liveSets} times in the last hour.`, 'Change it when what it shows changes, about once a minute at most.');
  const key = `${spec.handle}/${lid}`;
  const who = whoOf(spec);
  const made = change(carbon, (r) => {
    r.lives = Object.fromEntries(Object.entries(r.lives || {}).filter(([, l]) => liveNow(l)));
    const was = r.lives[key];
    if (was && was.target !== spec.target) throw bad('That Live Activity ID is in use on another device. Choose another ID.');
    if (!was) {
      if (Object.values(r.lives).filter((l) => l.handle === spec.handle).length >= LIMITS.lives) throw bad(`You have ${LIMITS.lives} Live Activities on their lock screen already.`, 'End one first: beetle-interface phone live end ID');
      if (Object.keys(r.lives).length >= LIMITS.carbonLives) throw bad('Their lock screen has as many Live Activities as it keeps.', 'Notify them instead, or wait for one to end.');
    }
    const at = now();
    r.lives[key] = { key, id: lid, target: spec.target, handle: spec.handle, silicon: who, chat: chatFor(spec, r), ...desc, started_at: was?.started_at || at, updated_at: at, tokens: was?.tokens || {}, started: was?.started || {}, ...(was?.given ? { given: was.given } : {}), ...givenOf(spec) };
    return { l: r.lives[key], fresh: !was };
  });
  feed.tell(carbon, { type: 'phone' });
  const told = await tellLive(carbon, made.l, who, alert);
  const r = selected(read(carbon), spec.target);
  const l = r.lives?.[key] || made.l;
  const where = appleWords(r);
  // A change reaches a lock screen only through the activity's own token; a start, through the phone's.
  const delivered = told !== 0 ? 'now' : `when they next open Beetle on their ${where}`;
  const off = !applesOf(r).some(([, d]) => d.can?.live);
  return {
    ok: true, live: publicLive(l), new: made.fresh, delivered,
    note: made.fresh
      ? `It comes up on their lock screen ${delivered}, and stays until you end it (beetle-interface phone live end ${lid}) or for eight hours. The same command changes it.`
      : `It changes on their lock screen ${delivered}.`,
    ...(off ? { warning: `Live Activities are off for Beetle on ${carbon}’s ${where}, so it may not show. They turn them on in iOS’s Settings, under Beetle.` } : {}),
  };
}

// Ends it. With a description (`body`), those are its last words; they stay on the lock screen for
// `keep` (five minutes unless said; 0 takes it away at once).
export async function endLive(spec, carbon, rawId, body, origin) {
  const lid = liveId(rawId);
  const r0 = ready(spec, carbon, origin);
  const key = `${spec.handle}/${lid}`;
  const was = r0.lives?.[key];
  if (!was || was.target !== spec.target || !liveNow(was)) throw notFound(`You have no Live Activity called “${rawId}” on their lock screen.`);
  const said = ['title', 'note', 'icon', 'tone', 'value', 'label', 'progress', 'progress_label'].some((k) => body?.[k] !== undefined && body[k] !== null && body[k] !== '');
  const { keep: rawKeep, countdown, ...words } = body || {};
  const last = said ? { key, started_at: was.started_at, tokens: was.tokens, ...activity.describe({ title: was.title, icon: was.icon, tone: was.tone, ...words }, { tz: zoneOf(r0), moment: momentOf }) } : { ...was, countdown: null };
  const keep = rawKeep === undefined || rawKeep === null || rawKeep === '' ? 300 : secondsOf(rawKeep);
  if (!(keep >= 0 && keep <= 4 * 3600)) throw bad('Its last words stay from 0 seconds to 4 hours.', 'Say --keep 0, 10m or 1h.');
  change(carbon, (r) => { delete r.lives?.[key]; });
  feed.tell(carbon, { type: 'phone' });
  await endOn(last, keep);
  return { ok: true, note: keep ? `Ended. Its last words stay on their lock screen for ${spoken(keep)}.` : 'Ended, and gone from their lock screen.' };
}

// The app hands over an activity's own push token (it came up on that phone, started by a push or
// by the app): Beetle changes and ends it through that from now on.
export function liveToken(session, handle, rawId, body) {
  const carbon = session.account.id;
  const deviceId = String(body?.device || '');
  const token = String(body?.token || '').toLowerCase();
  if (!DEVICE.test(deviceId) || deviceId in Object.prototype) throw bad('That is not a device id.');
  if (!/^[0-9a-f]{32,800}$/.test(token)) throw bad('That is not a Live Activity’s push token.');
  const env = body?.env === 'development' ? 'development' : 'production';
  const key = `${handle}/${liveId(rawId)}`;
  const l = change(carbon, (r) => {
    const x = r.lives?.[key];
    if (!x || !liveNow(x) || !r.devices[deviceId] || !onDevice(x, refOf(r, deviceId)) || !keepsGoing(selected(r, refOf(r, deviceId)), x, 'notify')) return null;
    x.tokens = { ...(x.tokens || {}), [deviceId]: { token, env } };
    x.started = { ...(x.started || {}), [deviceId]: x.started?.[deviceId] || now() };
    return { ...x };
  });
  // Ended while it was coming up: it goes at once.
  if (!l) { activity.end({ token, env }, null, 0).catch(() => {}); return { ok: true, live: false }; }
  // What it shows may have changed since the push that started it.
  activity.update({ token, env }, l, l.silicon).catch(() => {});
  return { ok: true, live: true, push: push.enabled('ios') };
}

// The carbon swiped it off their lock screen: it is over everywhere, and its silicon hears.
export function liveDismissed(session, handle, rawId, body) {
  const carbon = session.account.id;
  const key = `${handle}/${liveId(rawId)}`;
  const gone = change(carbon, (r) => {
    const x = r.lives?.[key];
    if (!x || !onDevice(x, refOf(r, body?.device))) return null;
    delete r.lives[key];
    return x;
  });
  if (!gone) return { ok: true };
  feed.tell(carbon, { type: 'phone' });
  endOn(gone, 0, String(body?.device || '')).catch(() => {});
  deliver(carbon, handle, `${carbon} swiped your Live Activity “${gone.title}” off their lock screen.`, { kind: 'live', source: sourceFor(read(carbon), gone.target), live: gone.id, dismissed: true });
  return { ok: true };
}

// ---------- pushing what comes while no page is open ----------

const keepers = new Map();                 // carbon -> { sid, stop, unread }

// `target`: one device (refOf), or fn(its record) for those it goes to. `data` may be fn(its record, its id):
// what this one is sent, or null.
// Answers the ids of those it could not be sent to for now.
async function pushAll(carbon, data, { ended = false, ...opts } = {}, target) {
  const missed = [];
  const r = read(carbon);
  // Side by side: one that Google or Apple is slow for holds up none of the others.
  await Promise.all((ended ? Object.entries(r.devices).filter(([, d]) => live(d)) : devicesOf(r)).map(async ([deviceId, d]) => {
    if (typeof target === 'function' ? !target(d) : target && refOf(r, deviceId) !== target) return;
    const what = typeof data === 'function' ? data(d, deviceId) : data;
    if (!what || (what.type !== 'account.gone' && auth.blockedOf(d))) return;
    if (!push.reaches(d)) { if (push.waits(d)) missed.push(deviceId); return; }
    const { gone, failed } = await push.deliver(d, { ...what, for: carbon }, opts);
    if (failed) missed.push(deviceId);
    if (!gone.length) return;
    const left = change(carbon, (x) => {
      const its = x.devices[deviceId];
      // Its app was deleted, unless the phone was here while this was on its way.
      const hides = gone.includes('push') && !isComputer(d) && !!its && its.push === d.push && its.seen_at === d.seen_at;
      for (const t of gone) if (its?.[t] === d[t]) its[t] = null;
      if (hides) its.gone_at = now();
      return hides;
    });
    if (left) { keepFor(carbon); accessChanged(carbon); feed.tell(carbon, { type: 'app' }); }
    feed.installs(carbon);                 // not to be woken any more: Ring isn't told it is there
  }));
  return missed;
}

// The carbon's phones that can be pushed to have one stream kept open in their live feed, with the
// sign-in of one of them; when it ends, another's is used, and with none left, none is kept.
export function keepFor(carbon) {
  const had = keepers.get(carbon);
  let want = null;
  if (push.configured()) {
    for (const [, d] of devicesOf(read(carbon))) if ((d.push || d.voip) && d.sid && auth.sessionFor(d.sid)) { want = d.sid; break; }
  }
  if (had && had.sid === want) return;
  had?.stop();
  keepers.delete(carbon);
  if (!want) return;
  const k = { sid: want, stop: null };
  keepers.set(carbon, k);
  k.stop = feed.keep(auth.sessionFor(want), 'phones', (e) => onFeed(carbon, k, e), () => {
    if (keepers.get(carbon) !== k) return;
    keepers.delete(carbon);
    keepFor(carbon);
  });
  catchUpSoon(carbon);
  watchWaits(carbon);
}

// ---------- the phones wait while the carbon is somewhere else ----------
// While the carbon uses Beetle's place that speaks (attention.js: a computer, or one of their phones),
// what comes is kept for their other phones: when they leave, those hear of what is still unread.
// Aloud, unless the place that told them was used after it came, so they heard it there; and only the first of several.
// Where nobody has touched anything for two minutes, those hear of it half a minute after it came.
// Calls are never kept, nor is what a silicon sends to one device it names.
const LOOK = 5000;
const LONG = 10 * 60 * 1000;               // unread this long at the place they use: on the phone too, without a sound
const UNSURE = 30000;
const STARTING = 45000;                    // Beetle just started: the apps have yet to say where they are
let startedAt = 0;
const starting = () => Date.now() - startedAt < STARTING;
const looking = new Map();                 // carbon -> the timer that looks whether they left
const tablet = (d) => kindOf(d) === 'iPad';
feed.phoneSideIs((carbon) => {
  const r = read(carbon);
  return { hear: devicesOf(r).some(([, d]) => push.reaches(d) && d.can?.notify !== false), always: r.attention === 'always' };
});

// To their phones. An iPad stays quiet beside a phone. `but`: the devices that have it already; `able`: only those
// whose app can show it without a sound, for one that goes on waiting (`wait`: it learns who `has` it).
async function sendOn(carbon, key, data, { quiet = false, but = [], only = null, able = false, wait = null, tries = 0, since = Date.now() } = {}) {
  const phone = devicesOf(read(carbon)).some(([, d]) => push.reaches(d) && !tablet(d) && d.can?.notify !== false);
  const item = data.type === 'phone';
  const kept = attention.keptFor(carbon);
  const still = loudness.now(carbon).quiet;
  if (!item) kept.told.add(key);
  // Kept (whoever calls saves) until it is known to have gone: Beetle may end meanwhile.
  const going = { data, at: Date.now(), last: Date.now() };
  if (!able) kept.sending.set(key, going);
  const missed = await pushAll(carbon, (d, deviceId) => {
    if (but.includes(deviceId) || (only && !only.includes(deviceId)) || ((able || still) && !d.hushes)) return null;
    const said = d.words_key && data.type === 'message' ? sealed.seal(d.words_key, carbon, data, feed.listOf(carbon)?.find((i) => i.key === key)) : null;
    return { ...data, ...(d.hushes && (quiet || still || (tablet(d) && phone && !only)) ? { quiet: true } : {}), ...(said ? { words: said } : {}) };
  }, item ? { urgent: true, show: true, ttl: 3600, collapse: data.item } : { replaces: `${key}|${data.at}` }).catch((e) => { console.error('[beetle] a push:', e); return []; });
  // Google or Apple did not take it: it waits for those phones, and is tried again (lookAt), for a day.
  if (kept.sending.get(key) === going) kept.sending.delete(key);
  if (wait) wait.has = devicesOf(read(carbon)).filter(([deviceId, d]) => d.hushes && !missed.includes(deviceId)).map(([deviceId]) => deviceId);
  const after = kept.waits.get(key);
  if (missed.length && after?.but) after.but = after.but.filter((deviceId) => !missed.includes(deviceId));     // the phone in their hand did not get it
  if (missed.length && after?.again) after.again = [...new Set([...after.again, ...missed])];          // nor another that one waits for already
  if (missed.length && !able && !kept.waits.has(key) && Date.now() - since < 86400000) {
    kept.waits.set(key, { data, at: since, last: Date.now(), again: missed, tries: tries + 1, ...(quiet ? { quietly: true } : {}) });
    watchWaits(carbon);
  }
  attention.save(carbon);
}
// Something came for the carbon: to the phones now, or when they leave where they are.
function arrived(carbon, key, data) {
  const kept = attention.keptFor(carbon);
  const where = feed.place(carbon);
  if (!where && !starting()) {
    const had = kept.waits.get(key);                             // one that did not get through: this one tells of both
    kept.waits.delete(key);
    sendOn(carbon, key, had ? { ...data, at: had.data.at } : data);
  } else {
    // The phone in their hand hears of it at once.
    const mine = where && attention.isHandheld(where.kind) ? devicesOf(read(carbon)).find(([, d]) => isInstall(d, where.install))?.[0] : null;
    if (mine) sendOn(carbon, key, data, { only: [mine] });
    const had = kept.waits.get(key);
    // What the others show begins at the first one they haven't heard of.
    kept.waits.set(key, { data: had ? { ...data, at: had.data.at } : data, at: had?.at || Date.now(), last: Date.now(), ...(where ? { spoke: where.install } : {}), ...(mine ? { but: [mine] } : {}) });
    watchWaits(carbon);
  }
  attention.save(carbon);
}
// A question or a request for access: they are needed, so it sounds where they are, also once they heard it before.
const waitsForThem = (carbon, w) => w.data.type === 'phone' && ['ask', 'access'].includes(read(carbon).inbox.find((i) => i.id === w.data.item)?.kind);
// Read, answered, muted or taken back meanwhile: nothing to tell any more.
function settled(carbon, key, w) {
  if (w.data.type === 'phone') {
    if (loudness.now(carbon).muted) return true;
    const r = read(carbon);
    const item = r.inbox.find((i) => i.id === w.data.item);
    return !item || !!item.answered || (item.kind === 'access' && !waitingOf(r).some((q) => q.id === item.id));
  }
  if (mutes.muted(carbon, key) || loudness.now(carbon).muted) return true;
  const item = feed.listOf(carbon)?.find((i) => i.key === key);
  if (!item?.cid || Number(item.unread) > 0) return false;
  // Nothing unread in a list that doesn't have the message yet says nothing of it. (After a minute, it was taken back.)
  return !((Date.parse(item.last?.at || '') || 0) < (attention.keptFor(carbon).last.get(key) || 0) && Date.now() - w.last < 60000);
}
function watchWaits(carbon) {
  if (looking.has(carbon) || !attention.keptFor(carbon).waits.size) return;
  const t = setInterval(() => { try { lookAt(carbon); } catch (e) { console.error(`[beetle] What waits for ${carbon}'s phones:`, e); } }, LOOK);
  t.unref?.();
  looking.set(carbon, t);
}
export function lookAt(carbon) {
  const kept = attention.keptFor(carbon);
  const stop = () => { clearInterval(looking.get(carbon)); looking.delete(carbon); };
  if (!kept.waits.size) return stop();
  if (starting()) return;
  const where = feed.place(carbon);
  let sounded = false;
  let changed = false;
  for (const [key, w] of [...kept.waits].sort(([, a], [, b]) => a.at - b.at)) {
    if (Date.now() - w.last < 2000) continue;                      // the list may not have it yet
    if (settled(carbon, key, w)) { kept.waits.delete(key); changed = true; continue; }
    if (w.again) {
      if (where?.sure && !attention.isHandheld(where.kind) && (w.data.type !== 'phone' || (where.items && !read(carbon).inbox.find((i) => i.id === w.data.item)?.target))) continue;      // it tells them; the phones when they leave
      if (Date.now() - w.last < Math.min(600000, 7500 * 2 ** w.tries)) continue;
      kept.waits.delete(key);
      changed = true;
      sendOn(carbon, key, w.data, { quiet: !!w.quietly, only: w.again, tries: w.tries, since: w.at });
      continue;
    }
    if (where && (where.sure || Date.now() - w.at < UNSURE)) {
      w.spoke ||= where.install;                                   // it came as Beetle started: the place that opened since tells of it
      if (w.quietly || Date.now() - w.at < LONG) continue;
      w.quietly = true;
      changed = true;
      sendOn(carbon, key, w.data, { quiet: true, but: w.but, able: true, wait: w });
      continue;
    }
    kept.waits.delete(key);
    changed = true;
    const heard = !!w.spoke && feed.usedAt(carbon, w.spoke) > w.last + 1000 && !waitsForThem(carbon, w);
    // Heard, and on the phone already without a sound: only one that can't be quiet has yet to hear.
    sendOn(carbon, key, w.data, { quiet: heard || sounded, but: [...(w.but || []), ...(heard && w.has ? w.has : [])] });
    if (!heard) sounded = true;
  }
  if (changed) attention.save(carbon);
  if (!kept.waits.size) stop();
}

// What came while Beetle was not listening (it was down, or DM lost the feed's place): the list knows of it.
const catching = new Map();
export function catchUpSoon(carbon, wait = 6000) {
  clearTimeout(catching.get(carbon));
  const t = setTimeout(async () => {
    let done = false;
    // Read anew first: the list at hand may be from before. While Silicon DM doesn't answer, tried again.
    try { await feed.reread(carbon); done = catchUp(carbon); } catch { /* later */ }
    if (catching.get(carbon) !== t) return;                        // asked for again meanwhile
    catching.delete(carbon);
    if (!done && keepers.has(carbon)) catchUpSoon(carbon, Math.min(300000, wait * 2));
  }, wait);
  t.unref?.();
  catching.set(carbon, t);
}
export function catchUp(carbon) {
  const list = feed.listOf(carbon);
  if (!list) return false;
  const kept = attention.keptFor(carbon);
  const first = !kept.seeded;                // nothing known yet: what is unread now is not news
  kept.seeded = true;
  for (const i of list) {
    const at = Date.parse(i.last?.at || '');
    if (!at) continue;
    const before = kept.last.get(i.key) || 0;
    if (at <= before + (i.cid ? 0 : 1000)) continue;               // without Silicon DM the two times are taken apart
    kept.last.set(i.key, at);
    if (first || i.last.mine || !(Number(i.unread) > 0) || i.request || Date.now() - at > 86400000) continue;
    if (mutes.muted(carbon, i.key) || loudness.now(carbon).muted || feed.onScreen(carbon, i.cid)) continue;
    arrived(carbon, i.key, { type: 'message', key: i.key, at });
  }
  attention.save(carbon);
  return true;
}

// Whether their phones wait while they are at a computer (as they do, unless told otherwise).
export function setAttention(session, body) {
  if (!['waits', 'always'].includes(body?.phone)) throw bad('Say phone: "waits" or "always".');
  change(session.account.id, (r) => { if (body.phone === 'always') r.attention = 'always'; else delete r.attention; });
  feed.tell(session.account.id, { type: 'phone' });
  return stateFor(session.account.id, session);
}

function wasRead(carbon, key) {
  sealed.forget(carbon, key);
  const kept = attention.keptFor(carbon);
  const waited = kept.waits.delete(key);                           // read where they are: the phone never hears of it
  const told = kept.told.delete(key);
  if (waited || told) attention.save(carbon);
  if (told) pushAll(carbon, { type: 'read', key }, { urgent: false, collapse: `read-${key}`.slice(0, 60) }).catch(() => {});
}
const signInKey = (d) => { const s = signInOf(d); return s ? auth.installOf(s) : null; };
const isInstall = (d, install) => signInKey(d) === install;
const waitFor = (ms, other) => Math.max(5, Math.ceil((Number(ms) || other) / 1000));
export function onFeed(carbon, k, e) {
  if (guard.quiet(carbon, e)) return;                                     // from somebody they blocked
  if (e.type === 'hello') { catchUpSoon(carbon); return; }
  if (e.type === 'message' && e.entry && !e.changed) {
    const en = e.entry;
    if (en.role === 'user' && !e.cid) wasRead(carbon, e.key);      // answered, where no one says what is read
    if (!['silicon', 'other'].includes(en.role) || en.error) return;
    const at = Date.parse(en.at) || undefined;                     // one that doesn't say when is not given a time it never had: the phone would look for it there
    const kept = attention.keptFor(carbon);
    kept.last.set(e.key, Math.max(at || Date.now(), kept.last.get(e.key) || 0));
    if (feed.onScreen(carbon, e.cid)) { attention.save(carbon); return; }            // they are reading it on a page now
    if (mutes.muted(carbon, e.key) || loudness.now(carbon).muted) { attention.save(carbon); return; }              // a muted chat or account is never pushed (mutes.js): the phone hears of it when it next looks
    // Only that something came, and in which chat: the words, and who sent them, reach the phone from Beetle
    // itself (the app asks for the chat), or in the push so that only the phone can read them (sealed.js).
    sealed.keep(carbon, e.key, en);
    arrived(carbon, e.key, { type: 'message', key: e.key, at });
  } else if (e.type === 'message' && e.entry && e.changed) {
    sealed.edited(carbon, e.key, e.entry);
  } else if (e.type === 'message.gone') {
    sealed.gone(carbon, e.key, e.id);
  } else if (e.type === 'rail' && e.item?.cid && (!e.stale || e.item.last)) {
    const kept = attention.keptFor(carbon);
    const at = Date.parse(e.item.last?.at || '');                   // not a number when it says no time: then it is believed
    const known = kept.last.get(e.item.key) || 0;
    if (Number(e.item.unread) > 0 && !e.item.last?.mine) {
      // News only the list knows of, as when DM would not say the message: looked at in a moment.
      if (at > known && !catching.has(carbon)) catchUpSoon(carbon);
      return;
    }
    // Read (or answered), once the list has the message the phones were told of (it is told of it a moment later).
    if (at < known) return;
    wasRead(carbon, e.item.key);
  } else if (e.type === 'rail.gone' && e.key) {
    sealed.forget(carbon, e.key);
    const kept = attention.keptFor(carbon);
    if (kept.waits.delete(e.key)) attention.save(carbon);
  } else if (e.type === 'call.ring' && e.call?.ringid) {
    // Nor in an account whose calls they don't want to hear now: it is among the missed ones.
    if (!loudness.now(carbon).rings) return;
    // Not to a phone Ring was told not to ring. `install`: the one phone this is about, else all.
    pushAll(carbon, { type: 'call', ringing: e.call, video: e.call.video }, { ttl: waitFor(e.call.expires_in_ms, 45000) }, (d) => (e.install ? isInstall(d, e.install) : ringing.ringsOn(carbon, signInKey(d)))).catch(() => {});
  } else if (e.type === 'call.gone' && e.ringid) {
    pushAll(carbon, { type: 'call.gone', ringid: e.ringid }, { ttl: 60 }, e.install ? (d) => isInstall(d, e.install) : undefined).catch(() => {});
  } else if (e.type === 'call.offer' && e.install) {
    // A call they are on is sent to this phone: it alone asks whether to take it.
    pushAll(carbon, { type: 'call.offer', offer: e.offer, video: e.offer.video }, { ttl: waitFor(e.offer.expires_in_ms, 60000) }, (d) => isInstall(d, e.install)).catch(() => {});
  } else if (e.type === 'call.offer.gone' && e.install) {
    pushAll(carbon, { type: 'call.offer.gone', ringid: e.ringid, reason: e.reason }, { ttl: 60 }, (d) => isInstall(d, e.install)).catch(() => {});
  }
}

// What happens in an organization and is for them to answer or to know (org-pushes.js), to the phones whose app knows of such a
// thing. Its words are sealed as a message's are; an app that gave no key for them says a sentence of its own for `what`.
// `open`: the address in Beetle a tap opens.
export function tellOf(carbon, { what, title, text = '', open }) {
  const loud = loudness.now(carbon);
  if (loud.muted || guard.rests({ id: carbon })) return;
  const at = Date.now();
  const where = feed.place(carbon);
  const quiet = loud.quiet || (!!where?.sure && !attention.isHandheld(where.kind));
  pushAll(carbon, (d) => {
    if (!d.can?.orgs || d.can.notify === false || (loud.quiet && !d.hushes)) return null;
    const words = d.words_key ? sealed.sealWords(d.words_key, carbon, { key: `org:${what}`, at }, { title, text }) : null;
    return { type: 'org', what, open, at, ...(quiet && d.hushes ? { quiet: true } : {}), ...(words ? { words } : {}) };
  }, { ttl: 86400 }).catch(() => {});
}

// ---------- time rules, where every phone is an iPhone ----------

// An iPhone cannot run Beetle at a set time: the app plans a rule's notification ahead with iOS,
// and tells Beetle of the firing only when it next runs. So that the silicon hears at the moment,
// Beetle hears a time rule's firing itself for a carbon whose phones are all iPhones, under the id
// the app reports it by (`ru-<rule>-<minute>`), so the app's own telling later is heard as the same one.
let ruleMinute = 0;

const DAY_OF = { Mon: 'mon', Tue: 'tue', Wed: 'wed', Thu: 'thu', Fri: 'fri', Sat: 'sat', Sun: 'sun' };
function dueIn(rule, minute) {
  const w = rule.when || {};
  if (w.kind !== 'time' || rule.paused) return false;
  if (w.at) return Math.floor(Date.parse(w.at) / 60000) === minute;
  if (!w.time) return false;
  let parts;
  try {
    parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: w.tz || 'UTC', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(new Date(minute * 60000)).map((x) => [x.type, x.value]));
  } catch { return false; }
  if (`${parts.hour}:${parts.minute}` !== w.time) return false;
  return !w.days?.length || w.days.includes(DAY_OF[parts.weekday]);
}

export async function fireTimeRules(at = Date.now()) {
  const minute = Math.floor(at / 60000);
  // Each minute once; after a pause (Beetle was stopped), no further back than five minutes.
  const from = ruleMinute ? Math.max(ruleMinute + 1, minute - 4) : minute;
  if (from > minute) return 0;
  ruleMinute = minute;
  let names = [];
  try { names = fs.readdirSync(dir).filter((f) => f.endsWith('.json')); } catch { return 0; }
  let fired = 0;
  for (const f of names) {
    const r = readJson(path.join(dir, f), null);
    if (!r?.carbon || !r.rules?.some((x) => x.when?.kind === 'time' && !x.paused)) continue;
    const phones = devicesOf(r);
    for (const [deviceId, d] of phones) {
      if (!isApple(d)) continue;
      const session = auth.sessionFor(d.sid);
      if (!session || session.account.id !== r.carbon) continue;
      const view = selected(r, refOf(r, deviceId));
      const due = [];
      for (let m = from; m <= minute; m += 1) {
        for (const rule of view.rules) {
          if (!rule.target && !allApple(r)) continue;
          if (dueIn(rule, m) && ruleMay(view, rule)) due.push({ id: `ru-${rule.id}-${m}`, kind: 'rule', at: new Date(m * 60000).toISOString(), rule: rule.id });
        }
      }
      if (!due.length) continue;
      try { fired += (await events(session, { device: deviceId, events: due })).took; } catch (e) { console.error(`[beetle] A time rule of ${r.carbon} could not fire:`, e.message); }
    }
  }
  return fired;
}

// A device that wasn't here for 60 days is forgotten, whatever it is and also where it was hidden before, with all that hangs on it
// alone: what silicons were allowed there, what waits for it or came from it, and its addresses for notifications. What was left
// by devices that were removed goes when it is that old itself. One that is connected now is here. Called each hour
// (trust-clean.js). Answers how many devices were forgotten.
export function forgetOld(at = Date.now()) {
  let names = [];
  try { names = fs.readdirSync(dir).filter((f) => f.endsWith('.json')); } catch { return 0; }
  let n = 0;
  for (const f of names) {
    const carbon = readJson(path.join(dir, f), null)?.carbon;
    if (!carbon || fileOf(carbon) !== path.join(dir, f)) continue;
    try { n += forgetOldOf(carbon, at); } catch (e) { console.error(`[beetle] The devices of ${carbon} that weren’t here for 60 days stay:`, e.message); }
  }
  return n;
}
function forgetOldOf(carbon, at) {
  const r = read(carbon);
  const before = JSON.stringify(r);
  const isOld = (t) => at - (Date.parse(t) || 0) >= SEEN;
  const gone = [];
  for (const [key, d] of Object.entries(r.devices)) {
    if (!isOld(d.seen_at)) continue;
    const its = auth.stands(d.sid) && signInOf(d);
    if (onlineNow(carbon, key)) d.seen_at = now();
    else if (!its || !feed.isOpen(its)) { gone.push(key); delete r.devices[key]; }
    // Open with this sign-in: this one, unless another device has the same.
    else if (Object.values(r.devices).filter((x) => x.sid === d.sid).length === 1) d.seen_at = now();
  }
  const refs = new Set(gone.map((key) => refOf(r, key)));
  const there = new Set(Object.keys(r.devices).map((key) => refOf(r, key)));
  const stays = (target, t) => !target || there.has(target) || (!refs.has(target) && !isOld(t));
  const timeOf = (x) => x.updated_at || x.at || x.created_at || x.started_at;
  for (const k of ['requests', 'rules', 'inbox', 'permits']) r[k] = (r[k] || []).filter((x) => stays(x.target, timeOf(x)));
  for (const k of ['widgets', 'lives']) r[k] = Object.fromEntries(Object.entries(r[k] || {}).filter(([, x]) => stays(x.target, timeOf(x))));
  r.events = r.events.filter((e) => stays(e.source?.id, timeOf(e)));
  r.heard = r.heard.filter((x) => !refs.has(String(x).split(':')[0]));
  if (gone.includes(r.presence?.device)) r.presence = null;
  for (const l of Object.values(r.lives)) for (const key of gone) { delete l.tokens?.[key]; delete l.started?.[key]; }
  if (JSON.stringify(r) === before) return 0;
  writeJson(fileOf(carbon), r);
  if (!gone.length) return 0;
  keepFor(carbon);
  accessChanged(carbon);
  feed.installs(carbon);
  feed.tell(carbon, { type: 'app' });
  return gone.length;
}

// A phone whose app was said to be deleted asks something after all: it is there again, as it was. One that says which it is, is
// that one; else it is known by its sign-in, where that is only one's (an iPhone's may outlive the app and be a new install's too).
function isBack(session, named) {
  const carbon = session?.account?.id;
  const all = carbon ? Object.entries(peek(carbon).devices) : [];
  if (!all.some(([, d]) => d.gone_at)) return;
  const its = named ? all.filter(([key]) => key === named) : all.filter(([, d]) => d.sid === session.sid);
  if (its.length !== 1 || !its[0][1].gone_at || its[0][1].sid !== session.sid) return;
  change(carbon, (r) => { const d = r.devices[its[0][0]]; delete d.gone_at; d.seen_at = now(); });
  keepFor(carbon);
  feed.installs(carbon);
  feed.tell(carbon, { type: 'app' });
}
const namedIn = ({ params, query, body }) => [params?.device && decoded(params.device), query?.device, body?.from, body?.device].find((x) => typeof x === 'string' && DEVICE.test(x));

// Once Beetle is up: every carbon with a phone it can push to.
export function boot() {
  startedAt = Date.now();
  setInterval(() => { fireTimeRules().catch(() => {}); }, 15000).unref();
  let names = [];
  try { names = fs.readdirSync(dir).filter((f) => f.endsWith('.json')); } catch { return; }
  for (const f of names) {
    const carbon = readJson(path.join(dir, f), null)?.carbon;
    if (carbon) try { dropEnded(carbon); } catch (e) { console.error(`[beetle] The computers of ${carbon} whose sign-in ended stay:`, e.message); }
    if (carbon && push.configured()) try { keepFor(carbon); } catch (e) { console.error(`[beetle] Push for ${carbon} could not start:`, e); }
  }
}

// ---------- routes ----------

export function routes(plain, iface) {
  // The app, as the carbon.
  const on = (method, route, fn, ...more) => plain(method, route, (x) => { isBack(x.session, namedIn(x)); return fn(x); }, ...more);
  on('GET', '/api/phone', ({ session, query }) => stateFor(session.account.id, session, typeof query.device === 'string' ? query.device : null));
  on('PUT', '/api/phone/attention', ({ session, body }) => setAttention(session, body));
  on('PUT', '/api/phone/devices/:device/spots', ({ session, params, body }) => setSpots(session, decoded(params.device), body));
  on('POST', '/api/phone/near', ({ session, body }) => near(session, body));
  on('PUT', '/api/phone/devices/:device', ({ session, params, body, req }) => register(session, decoded(params.device), body, auth.beside(req)));
  on('DELETE', '/api/phone/devices/:device', ({ session, params }) => unregister(session, decoded(params.device)));
  on('PUT', '/api/phone/silicons/:h', ({ session, params, body }) => allow(session, decoded(params.h), body.allowed));
  on('PUT', '/api/phone/access/caps/:cap', ({ session, params, body }) => setMode(session, decoded(params.cap), body.mode, askerOf(body)));
  on('PUT', '/api/phone/access/silicons/:h', ({ session, params, body }) => setAccess(session, decoded(params.h), body));
  on('PUT', '/api/phone/access/devices/:target', ({ session, params, body }) => setDevice(session, decoded(params.target), body));
  on('POST', '/api/phone/requests/:id', ({ session, params, body }) => answerRequest(session, decoded(params.id), body));
  on('POST', '/api/phone/permits/:id', ({ session, params, body }) => answerPermit(session, decoded(params.id), body));
  on('PATCH', '/api/phone/rules/:id', ({ session, params, body }) => pauseRule(session, decoded(params.id), body.paused));
  on('DELETE', '/api/phone/rules/:id', ({ session, params }) => removeRule(session, decoded(params.id)));
  on('PUT', '/api/phone/places/:name', ({ session, params, body }) => setPlace(session, params.name, body));
  on('DELETE', '/api/phone/places/:name', ({ session, params }) => removePlace(session, params.name));
  // An iPhone's Live Activity for a silicon at work: the token Beetle tells it each step through.
  on('PUT', '/api/phone/live/:key', ({ session, params, body }) => working.follow(session, decoded(params.key), body));
  on('DELETE', '/api/phone/live/:key', ({ session, params }) => working.unfollow(session, decoded(params.key)));
  // A silicon's own Live Activity on an iPhone: its push token, and the carbon swiping it away.
  on('PUT', '/api/phone/lives/:h/:id', ({ session, params, body }) => liveToken(session, decoded(params.h), decoded(params.id), body));
  on('DELETE', '/api/phone/lives/:h/:id', ({ session, params, body }) => liveDismissed(session, decoded(params.h), decoded(params.id), body));
  on('GET', '/api/phone/inbox', ({ session, query }) => inbox(session, query.after, query.device));
  on('POST', '/api/phone/events', ({ session, body }) => events(session, body));

  // A silicon, with its own token (beetle-interface phone …). What their phone may be asked about first is told in
  // words, as exactly as it is meant. What can't be done anyway is said before anybody is asked.
  const asking = (name, what, run, check) => (c) => {
    const { wait, why, carbon, device, ...body } = c.body || {};
    return through(c.spec, c.carbon, { of: [name, c.params?.name ?? c.params?.id ?? null, body, c.query?.fresh ?? null], what: what(c), why: why ?? c.query?.why, wait: wait ?? c.query?.wait, res: c.res, check: check && ((r) => check(c, r)) }, (spec) => run({ ...c, spec }));
  };
  const named = (words, ...rest) => [words, ...rest.map((x) => (typeof x === 'string' ? x.trim() : '')).filter(Boolean)].join('\n');
  // Everything a description says, a line for each part of it.
  const spelled = (words, b) => [words, ...Object.entries(b || {}).filter(([k, v]) => !['wait', 'why', 'carbon', 'device'].includes(k) && v !== undefined && v !== null && v !== '' && v !== false).map(([k, v]) => `${k.replace(/_/g, ' ')}: ${typeof v === 'object' ? JSON.stringify(v) : v}`)].join('\n');
  iface('GET', '/phone', ({ spec, carbon, origin }) => status(spec, carbon, origin));
  iface('POST', '/phone/requests', ({ spec, carbon, body, origin }) => request(spec, carbon, body, origin));
  iface('POST', '/phone/notify', asking('notify', ({ body }) => named('Show you this:', body.title, body.text, body.link), ({ spec, carbon, body, origin }) => notify(spec, carbon, body, origin)));
  iface('POST', '/phone/ask', asking('ask', ({ body }) => named('Ask you this:', body.question, body.text), ({ spec, carbon, body, origin }) => ask(spec, carbon, body, origin)));
  iface('POST', '/phone/photo', asking('photo', ({ body }) => named('Ask you for a photo:', body.prompt), ({ spec, carbon, body, origin }) => photo(spec, carbon, body, origin)));
  iface('POST', '/phone/alarm', asking('alarm', ({ body }) => spelled('Offer you an alarm or a timer.', body), ({ spec, carbon, body, origin }) => alarm(spec, carbon, body, origin)));
  iface('GET', '/phone/where', asking('where', ({ query }) => (['1', 'true'].includes(query.fresh) ? 'Where you are now.' : 'Where you were last.'), ({ spec, carbon, query, origin }) => where(spec, carbon, { fresh: query.fresh === '1' || query.fresh === 'true' }, origin)));
  iface('GET', '/phone/places', asking('places', () => 'The places you saved: home, office…', ({ spec, carbon, origin }) => places(spec, carbon, origin)));
  iface('PUT', '/phone/places/:name', asking('place', ({ params, body }) => (body.here === true ? `Save where you are now as “${placeName(params.name)}”.` : spelled(`Save a place called “${placeName(params.name)}”.`, body)), ({ spec, carbon, params, body, origin }) => putPlaceAs(spec, carbon, params.name, body, origin), ({ params, body }) => { if (body.here !== true) placeFrom(body, placeName(params.name), ''); }));
  iface('DELETE', '/phone/places/:name', asking('place rm', ({ params }) => `Remove the place “${placeName(params.name)}”, which it saved.`, ({ spec, carbon, params, origin }) => removePlaceAs(spec, carbon, params.name, origin)));
  iface('GET', '/phone/rules', ({ spec, carbon, origin }) => rules(spec, carbon, origin));
  iface('POST', '/phone/rules', asking('rule', ({ body }) => ruleWanted(body), ({ spec, carbon, body, origin }) => addRule(spec, carbon, body, origin), ({ spec, body }, r) => checkRule(spec, body, r)));
  iface('DELETE', '/phone/rules/:id', ({ spec, carbon, params, origin }) => removeRuleAs(spec, carbon, decoded(params.id), origin));
  iface('GET', '/phone/events', ({ spec, carbon, origin }) => eventsFor(spec, carbon, origin));
  iface('GET', '/phone/widgets', asking('widgets', () => 'Which Beetle widgets are on your home screen.', ({ spec, carbon, origin }) => widgetsOf(spec, carbon, origin)));
  iface('GET', '/phone/widgets/:id', asking('widget show', ({ params }) => `How its widget “${decoded(params.id)}” is now.`, ({ spec, carbon, params, origin }) => widgetOf(spec, carbon, decoded(params.id), origin)));
  iface('PUT', '/phone/widgets/:id', asking('widget', ({ params, body }) => spelled(`Make or change its widget “${decoded(params.id)}”.`, body), ({ spec, carbon, params, body, origin }) => putWidget(spec, carbon, decoded(params.id), body, origin), ({ params, body }, r) => { widgetId(decoded(params.id)); widgets.describe(body, { tz: zoneOf(r), moment: momentOf }); }));
  iface('PUT', '/phone/widgets/:id/spot', asking('widget place', ({ params, body }) => spelled(`Show its widget “${decoded(params.id)}” on your home screen.`, body), ({ spec, carbon, params, body, origin }) => placeWidget(spec, carbon, decoded(params.id), body, origin)));
  iface('POST', '/phone/widgets/:id/offer', asking('widget offer', ({ params }) => `Offer you its widget “${decoded(params.id)}” for your home screen.`, ({ spec, carbon, params, origin }) => offerWidget(spec, carbon, decoded(params.id), origin)));
  iface('DELETE', '/phone/widgets/:id', ({ spec, carbon, params, origin }) => removeWidget(spec, carbon, decoded(params.id), origin));
  iface('GET', '/phone/live', ({ spec, carbon, origin }) => livesOf(spec, carbon, origin));
  iface('PUT', '/phone/live/:id', asking('live', ({ params, body }) => spelled(`Show “${decoded(params.id)}” on your lock screen.`, body), ({ spec, carbon, params, body, origin }) => putLive(spec, carbon, decoded(params.id), body, origin), ({ params, body }, r) => { liveId(decoded(params.id)); activity.describe(body, { tz: zoneOf(r), moment: momentOf }); }));
  iface('DELETE', '/phone/live/:id', ({ spec, carbon, params, body, origin }) => endLive(spec, carbon, decoded(params.id), body, origin));
}
