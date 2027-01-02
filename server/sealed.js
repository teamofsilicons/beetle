// What a push says of a message, sealed so that only the phone it goes to can read it.
//
// A push goes through Google, so nothing anybody said, nor who said it, is ever in one for Google to read: only
// which chat, and when. The app then asks Beetle for the words. But a phone that was asleep, or saves data or
// battery, often has no network in that moment, and showed "New message" alone. So the app makes a key, gives it
// to Beetle as it registers, and Beetle puts the words in the push locked with it (AES-256-GCM): the phone
// reads them without asking anyone, and Google sees letters without a meaning.
//
// A phone that gave no key (an older app, an iPhone) gets the push as it always was. So does any phone when
// the words are not at hand here (Beetle just started): the app asks for them then.
//
// The words are kept in memory only, never on disk, and only until the chat is read.
import crypto from 'node:crypto';

const KEY = /^[A-Za-z0-9_-]{43}$/;         // 32 bytes, as base64url
export const keyFrom = (v) => (typeof v === 'string' && KEY.test(v) ? v : null);

const ROOM = 2400;                         // bytes before sealing: FCM takes 4,096 in all, and base64 makes them a third more
const MOST = 8;                            // as many lines as a phone's notification draws
const LONG = 1000;                         // characters of one message: more than a notification shows
const CHATS = 2000;                        // chats with something unread kept in all; the longest untouched goes first
const chats = new Map();                   // "<carbon> <chat's key>" -> [entry, as `brief` has it], oldest first

// Cut to `n` characters, with a sign that there is more, and never through the middle of an emoji.
const cut = (text, n) => (text.length <= n ? text : `${text.slice(0, n - 1).replace(/[\ud800-\udbff]$/, '').trimEnd()}…`);
const whoOf = (w) => (w ? { id: w.id || '', name: w.name || '', ...(w.kind ? { kind: w.kind } : {}), ...(w.uuid ? { uuid: w.uuid } : {}), ...(w.seed ? { seed: w.seed } : {}), ...(w.pfp && w.pfp.length < 400 ? { pfp: w.pfp } : {}) } : undefined);

// Of a message, what its notification needs.
const brief = (en) => ({
  id: en.id, role: en.role, text: cut(String(en.text || ''), LONG), at: en.at, from: whoOf(en.from),
  ...(en.attachments?.length ? { attachments: en.attachments.slice(0, 2).map((a) => ({ kind: a.kind, name: cut(String(a.name || ''), 60), ...(a.voice ? { voice: true } : {}), ...(a.transcript ? { transcript: cut(String(a.transcript), LONG) } : {}), ...(a.sticker ? { sticker: {} } : {}) })) } : {}),
});

const nameOf = (carbon, key) => `${carbon} ${key}`;

// A message came in a chat of the carbon's.
export function keep(carbon, key, entry) {
  const name = nameOf(carbon, key);
  const had = chats.get(name) || [];
  chats.delete(name);
  chats.set(name, [...had.filter((e) => e.id !== entry.id), brief(entry)].slice(-MOST));
  if (chats.size > CHATS) chats.delete(chats.keys().next().value);
}
// One of them was edited: what is told of from now on is how it is now.
export function edited(carbon, key, entry) {
  const list = chats.get(nameOf(carbon, key));
  const i = list ? list.findIndex((e) => e.id === entry.id) : -1;
  if (i >= 0) list[i] = brief(entry);
}
// One was taken back.
export function gone(carbon, key, id) {
  const list = chats.get(nameOf(carbon, key))?.filter((e) => e.id !== id);
  if (list) { if (list.length) chats.set(nameOf(carbon, key), list); else chats.delete(nameOf(carbon, key)); }
}
// The chat was read.
export const forget = (carbon, key) => { chats.delete(nameOf(carbon, key)); };

// What a push that tells of `key`'s chat from `at` on says, sealed for the phone with the key `secret`, or null.
// `item`: the chat as the carbon's list has it, for its name and its face.
// Inside: { chat, entries, whole }; `whole`: all that came from `at` on is there, so nothing is left to ask for.
export function seal(secret, carbon, { key, at }, item) {
  if (!keyFrom(secret)) return null;
  const all = (chats.get(nameOf(carbon, key)) || []).filter((e) => !(Date.parse(e.at) < at));
  const chat = item ? { key, kind: item.kind, title: cut(String(item.title || ''), 120), id: item.id || null, uuid: item.uuid || null, seed: item.seed || null, pfp: item.pfp && item.pfp.length < 400 ? item.pfp : null } : undefined;
  if (!all.length && !chat) return null;
  let entries = all;
  const made = () => Buffer.from(JSON.stringify({ chat, entries, whole: entries.length > 0 && Date.parse(entries[0].at) === at }));
  let plain = made();
  // Too much for one push: the older ones go first, then the end of the newest.
  while (plain.length > ROOM && entries.length > 1) { entries = entries.slice(1); plain = made(); }
  for (let n = LONG; plain.length > ROOM && n > 20; n = Math.floor(n * 0.8)) {
    entries = entries.map((e) => ({ ...e, text: cut(e.text, n), ...(e.attachments ? { attachments: e.attachments.map((a) => ({ ...a, ...(a.transcript ? { transcript: cut(a.transcript, n) } : {}) })) } : {}) }));
    plain = made();
  }
  if (plain.length > ROOM) return null;
  return locked(secret, carbon, key, at, plain);
}
// Words that aren't a message's ({ title, text }), sealed the same way: `key` names what they are of.
export function sealWords(secret, carbon, { key, at }, { title, text }) {
  if (!keyFrom(secret)) return null;
  return locked(secret, carbon, key, at, Buffer.from(JSON.stringify({ title: cut(String(title || ''), 120), text: cut(String(text || ''), 400) })));
}
function locked(secret, carbon, key, at, plain) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', Buffer.from(secret, 'base64url'), iv);
  c.setAAD(Buffer.from(aboutOf(carbon, key, at)));
  return Buffer.concat([iv, c.update(plain), c.final(), c.getAuthTag()]).toString('base64');
}
// What it is sealed to: these words open only in the push they were made for.
const aboutOf = (carbon, key, at) => `${carbon}\n${key}\n${at ?? ''}`;

// Tests: as the phone opens it.
export function open(secret, carbon, { key, at }, sealed) {
  const all = Buffer.from(sealed, 'base64');
  const d = crypto.createDecipheriv('aes-256-gcm', Buffer.from(secret, 'base64url'), all.subarray(0, 12));
  d.setAAD(Buffer.from(aboutOf(carbon, key, at)));
  d.setAuthTag(all.subarray(-16));
  return JSON.parse(Buffer.concat([d.update(all.subarray(12, -16)), d.final()]).toString());
}
export function forgetAllForTests() { chats.clear(); }
