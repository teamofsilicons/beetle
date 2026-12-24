// Reactions to messages: any emoji, several a person, as Silicon DM has them.
//
// Over Silicon DM they are DM's own (chats.js, react): everyone in the chat sees them, in DM's app
// too, and a silicon reads them with its dm tool. What is kept here is only for a silicon's chat on
// Beetle's own channel (no DM: dev mode), so the same pages and apps work there.
//
// Kept a chat at a time (data/reactions/<hash>.json): { "<entry id>": { "<account id>": [{ emoji, name, at }] } }.
// `place` names the chat: "local:<handle>|<carbon>". An entry is named by its id in the chat.
import crypto from 'node:crypto';
import path from 'node:path';
import { config } from './config.js';
import { HttpError, bad, now, readJson, writeJson } from './util.js';

const dir = path.join(config.dataDir, 'reactions');
const fileOf = (place) => path.join(dir, `${crypto.createHash('sha256').update(String(place)).digest('hex').slice(0, 40)}.json`);
const KEPT = 3000;                        // messages of one chat with reactions, newest kept
// One emoji: a picture, a flag or a keycap, with whatever joins and tones it.
const EMOJI = /^(?:\p{Extended_Pictographic}|\p{Regional_Indicator}{2}|[#*0-9]️?⃣)(?:️|‍|\p{Emoji_Modifier}|\p{Extended_Pictographic}|[\u{E0020}-\u{E007F}])*$/u;
const ENTRY = /^[\w.:-]{1,120}$/;

const cache = new Map();                  // place -> what its file holds
function read(place) {
  if (!cache.has(place)) {
    cache.set(place, readJson(fileOf(place), {}) || {});
    if (cache.size > 400) cache.delete(cache.keys().next().value);
  }
  return cache.get(place);
}

// A custom emoji of Silicon DM's, by its name between colons.
export const CUSTOM = /^:[a-z0-9_]{2,32}:$/;
export function emojiOf(v, { custom = false } = {}) {
  if (v == null || v === '' || v === false) return '';
  const e = String(v).trim();
  if (custom && CUSTOM.test(e.toLowerCase())) return e.toLowerCase();
  if (e.length > 28 || !EMOJI.test(e)) throw bad('A reaction is one emoji.', 'For example { "emoji": "👍" }; none takes yours away.');
  return e;
}

// The reactions to one message as `account` sees them: [{ emoji, count, mine, names, who }], the one
// given first comes first. Empty when it has none. A person may give a message several.
const listOf = (v) => (Array.isArray(v) ? v : v?.emoji ? [v] : []);        // one a person, as it was first kept
export function shown(account, place, entry) {
  const by = read(place)[entry];
  if (!by) return [];
  const all = Object.entries(by).flatMap(([who, v]) => listOf(v).map((r) => ({ who, ...r }))).sort((a, b) => String(a.at).localeCompare(String(b.at)));
  const groups = new Map();
  for (const r of all) {
    const g = groups.get(r.emoji) || { emoji: r.emoji, count: 0, mine: false, names: [], who: [] };
    g.count += 1;
    if (r.who === account.id) g.mine = true;
    g.names.push(r.who === account.id ? 'You' : r.name || r.who);
    g.who.push({ id: r.who, name: r.name || r.who, kind: 'carbon', uuid: r.uuid || null, pfp: null, ...(r.who === account.id ? { me: true } : {}) });
    groups.set(r.emoji, g);
  }
  return [...groups.values()];
}

// A chat's entries, each with its reactions when it has any.
export function dress(account, place, entries) {
  const all = read(place);
  if (!Object.keys(all).length) return entries;
  return entries.map((e) => (e?.id && all[e.id] ? { ...e, reactions: shown(account, place, e.id) } : e));
}
export const dressOne = (account, place, entry) => (entry ? dress(account, place, [entry])[0] : entry);

// `account` gives a message `emoji`, beside any they gave it before (`remove`: takes that one
// back); no emoji takes all of theirs away. The caller has made sure the message is one of this
// chat's that they can read.
export const MOST = 20;                   // different reactions one message takes, as on Silicon DM
export function set(account, place, entry, emoji, { remove = false } = {}) {
  entry = String(entry || '');
  if (!ENTRY.test(entry)) throw new HttpError(404, 'not_found', 'That message can’t be found here.');
  emoji = emojiOf(emoji);
  const all = read(place);
  const by = Object.fromEntries(Object.entries(all[entry] || {}).map(([who, v]) => [who, listOf(v)]));
  let mine = by[account.id] || [];
  if (!emoji) mine = [];
  else if (remove) mine = mine.filter((r) => r.emoji !== emoji);
  else if (!mine.some((r) => r.emoji === emoji)) {
    const kinds = new Set(Object.values(by).flat().map((r) => r.emoji));
    if (!kinds.has(emoji) && kinds.size >= MOST) throw new HttpError(409, 'reaction_limit', 'That message has all the different reactions it can take. Join one it has.');
    mine = [...mine, { emoji, name: account.display_name || account.id, uuid: account.uuid || null, at: now() }];
  }
  delete by[account.id];
  if (mine.length) by[account.id] = mine;
  delete all[entry];                                // the newest reacted-to goes last
  if (Object.keys(by).length) all[entry] = by;
  const keys = Object.keys(all);
  for (const old of keys.slice(0, Math.max(0, keys.length - KEPT))) delete all[old];
  writeJson(fileOf(place), all);
  for (const fn of watchers.get(place) || []) { try { fn(entry); } catch { /* a page that went away */ } }
  return { ok: true, id: entry, reactions: shown(account, place, entry) };
}

// Hears of each message of a chat whose reactions changed: fn(entry id). Returns the function that stops it.
const watchers = new Map();               // place -> the functions listening
export function watch(place, fn) {
  if (!watchers.has(place)) watchers.set(place, new Set());
  watchers.get(place).add(fn);
  return () => {
    const set = watchers.get(place);
    set?.delete(fn);
    if (set && !set.size) watchers.delete(place);
  };
}

export const localPlace = (handle, carbon) => `local:${handle}|${carbon}`;
