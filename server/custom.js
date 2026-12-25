// What silicons have made of a chat: what is live in it now, and what it keeps (its storage). The
// silicon writes it through the beetle-interface app; the people in the chat read it, and their
// Beetle draws the chat from it.
//
// A place is one of two:
//   { handle, carbon }   what this carbon sees in their chat with this silicon, and nobody else
//   { group }            one for everyone in a group, changed by any silicon in it
// Who may touch which is interface-whose.js; drafts and versions are interface-history.js. The
// functions below also take (handle, carbon, …), as they always did.
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import * as history from './interface-history.js';
import * as standard from './interface-standard.js';
import { safe } from './records.js';
import { HttpError, bad, readJson, writeJson } from './util.js';

const dir = path.join(config.dataDir, 'custom');
const groups = path.join(config.dataDir, 'custom-groups');
export const fileOf = (at) => (at.group ? path.join(groups, `${safe(at.group)}.json`) : path.join(dir, at.handle, `${safe(at.carbon)}.json`));
// Its versions and drafts, beside it.
export const historyOf = (at) => (at.group ? path.join(groups, '.versions', safe(at.group)) : path.join(dir, at.handle, '.versions', safe(at.carbon)));
export const has = (at) => fs.existsSync(fileOf(at));
export const sameAs = (at) => (at.group ? `group|${at.group}` : `${at.handle}|${at.carbon}`);
const PARTS = ['css', 'js', 'head', 'page'];
const LIMIT = 600000;
export const SLOTS = ['header-left', 'header-right', 'banner', 'sidebar', 'above-messages', 'below-messages', 'above-composer', 'composer-actions', 'footer', 'overlay'];
export const HIDEABLE = ['header', 'avatar', 'status', 'model', 'call', 'settings', 'fresh', 'share', 'activity', 'composer', 'attach', 'emoji', 'gif', 'voice', 'attachments', 'messages', 'nudge'];
// What a silicon is told it can hide: "fresh" (the New session button) is gone, but still taken, so
// tabs that hid it keep working.
export const SHOWN_HIDEABLE = HIDEABLE.filter((p) => p !== 'fresh');

// What is versioned, and what is not: the storage goes on through every version.
export const blank = () => ({ css: '', js: '', head: '', page: null, blocks: [], hidden: [], theme: {}, title: null, standard: standard.empty(), authors: {} });
const empty = () => ({ version: 0, updatedAt: null, ...blank(), storage: {} });
export function contentOf(c) {
  const b = blank();
  return Object.fromEntries(Object.keys(b).map((k) => [k, c?.[k] === undefined ? b[k] : c[k]]));
}

const at = (place, carbon) => (typeof place === 'string' ? { handle: place, carbon } : place);
export function read(place, carbon) {
  const where = at(place, carbon);
  const c = { ...empty(), ...readJson(fileOf(where), {}) };
  // A group made again with an id an older one had starts with nothing of the older one's.
  return where.group && where.born && c.born && c.born !== where.born ? empty() : c;
}
export function write(where, c) {
  writeJson(fileOf(where), where.group ? { ...c, group: where.group, born: where.born || c.born } : c);
  return c;
}

// What a browser, an app or the silicon reads of a chat: all of it but its storage's marks (see
// setStorage), with `readAt`, the count of its storage's writes it was read at. `on` leaves out what
// is only for the other kind of app.
export const outward = ({ seq, marks, born, group, authors, ...c }, on) => ({ ...c, standard: standard.shownOn(c.standard, on), readAt: Number(seq) || 0 });
export function shown(place, carbon, on) {
  const where = at(place, carbon);
  const c = read(where);
  if (!where.group) return { ...outward(c, on), scope: 'carbon' };
  const { content, without } = heldBy(c, where.members || []);
  return { ...outward(content, on), scope: 'group', ...(without.length ? { without } : {}) };
}
// In a group, code runs only while every silicon that wrote it is still a member: what someone who left
// made would go on reading what is said there. The standard part is no code, so that stays.
function heldBy(c, members) {
  const here = (id) => members.some((m) => m.id === id);
  const gone = new Set();
  const next = { ...c, blocks: c.blocks.filter((b) => !b.by || here(b.by) || !gone.add(b.by)) };
  for (const part of PARTS) {
    const out = (c.authors?.[part] || []).filter((id) => !here(id));
    if (!out.length || !c[part]) continue;
    next[part] = part === 'page' ? null : '';
    for (const id of out) gone.add(id);
  }
  return { content: next, without: [...gone].sort() };
}

// ---------- changes: each takes what is there and answers what it becomes ----------

export const edit = {
  // `by` is kept for a group's, where the code of one who leaves stops (see heldBy).
  part(c, part, content, mode = 'set', by) {
    if (!PARTS.includes(part)) throw bad(`There is no part "${part}". Parts: ${PARTS.join(', ')}.`);
    if (typeof content !== 'string') throw bad('Send the content as text.');
    const more = mode === 'append' && part !== 'page';
    const next = more ? `${c[part] || ''}${c[part] ? '\n' : ''}${content}` : content;
    if (next.length > LIMIT) throw new HttpError(413, 'too_large', `That makes the ${part} larger than ${LIMIT} characters.`);
    const { [part]: had = [], ...authors } = c.authors || {};
    if (by && next.trim()) authors[part] = [...new Set([...(more ? had : []), by])];
    return { ...c, authors, [part]: part === 'page' && !next.trim() ? null : next };
  },
  block(c, id, { slot = 'sidebar', html = '', title = '', order = 0 } = {}, by) {
    if (!/^[a-z0-9][a-z0-9_-]{0,40}$/.test(id)) throw bad('A block id uses lowercase letters, numbers, hyphens and underscores.');
    if (!SLOTS.includes(slot)) throw bad(`There is no slot "${slot}". Slots: ${SLOTS.join(', ')}.`);
    if (typeof html !== 'string' || html.length > LIMIT) throw bad('A block is HTML text.');
    const blocks = c.blocks.filter((b) => b.id !== id);
    if (blocks.length >= 100) throw new HttpError(413, 'too_many', 'A tab holds at most 100 blocks.');
    return { ...c, blocks: [...blocks, { id, slot, html, title: String(title).slice(0, 80), order: Number(order) || 0, ...(by ? { by } : {}) }] };
  },
  unblock(c, id) {
    const blocks = c.blocks.filter((b) => b.id !== id);
    if (blocks.length === c.blocks.length) throw new HttpError(404, 'not_found', `There is no block "${id}".`);
    return { ...c, blocks };
  },
  hidden(c, { add = [], remove = [], set } = {}) {
    const list = new Set(Array.isArray(set) ? set : c.hidden);
    for (const x of add) list.add(String(x));
    for (const x of remove) list.delete(String(x));
    const unknown = [...list].filter((x) => !HIDEABLE.includes(x));
    if (unknown.length) throw bad(`Can't hide "${unknown[0]}". Parts of the tab: ${SHOWN_HIDEABLE.join(', ')}.`, 'Anything else can be hidden with css.');
    return { ...c, hidden: [...list] };
  },
  theme(c, values, replace = false) {
    if (!values || typeof values !== 'object') throw bad('Send theme values as an object, e.g. {"accent": "#ff6b35"}.');
    const theme = replace ? {} : { ...c.theme };
    for (const [k, v] of Object.entries(values)) {
      if (!/^[a-z][a-z0-9-]{0,40}$/.test(k)) throw bad(`"${k}" is not a theme name. Use names like accent, bg, text, radius.`);
      if (v === null || v === '') delete theme[k];
      else theme[k] = String(v).slice(0, 200);
    }
    return { ...c, theme };
  },
  title: (c, title) => ({ ...c, title: title ? String(title).slice(0, 80) : null }),
  reset: () => blank(),
  // The standard description, whole or one thing at a time.
  standard: (c, raw, by) => ({ ...c, standard: standard.standardOf(raw, { by, was: c.standard }) }),
  standardTheme(c, values, replace = false) {
    const gone = Object.entries(values || {}).filter(([, v]) => v === null || v === '').map(([k]) => k);
    const theme = { ...(replace ? {} : c.standard.theme), ...standard.themeOf(values) };
    for (const k of gone) delete theme[k];
    return { ...c, standard: standard.check({ ...c.standard, theme }) };
  },
  standardHidden(c, { add = [], remove = [] } = {}) {
    const [on, off] = [standard.hiddenOf(add), standard.hiddenOf(remove)];
    return { ...c, standard: { ...c.standard, hidden: [...new Set([...c.standard.hidden, ...on])].filter((x) => !off.includes(x)) } };
  },
  item(c, kind, id, raw, by) {
    const list = c.standard[kind];
    const made = standard.withBy(kind === 'actions' ? standard.actionOf(raw, id) : standard.panelOf(raw, id), by, list);
    const i = list.findIndex((x) => x.id === id);
    return { ...c, standard: standard.check({ ...c.standard, [kind]: i < 0 ? [...list, made] : list.map((x, k) => (k === i ? made : x)) }) };
  },
  unitem(c, kind, id) {
    const what = kind === 'actions' ? 'action' : 'panel';
    const left = c.standard[kind].filter((x) => x.id !== id);
    if (left.length === c.standard[kind].length) throw new HttpError(404, 'not_found', `There is no ${what} "${id}".`, c.standard[kind].length ? `There is: ${c.standard[kind].map((x) => x.id).join(', ')}.` : undefined);
    if (kind === 'panels') {
      const user = c.standard.actions.find((a) => a.opens === id);
      if (user) throw bad(`The action “${user.id}” opens that panel.`, `Remove it first: beetle-interface action remove ${user.id}`);
    }
    return { ...c, standard: standard.check({ ...c.standard, [kind]: left }) };
  },
};

// Live at once, as a version of its own (what the app's plain commands do).
const now = (handle, carbon, fn) => outward(history.change({ handle, carbon }, { by: `si:${handle}` }, fn).live);
export const setPart = (handle, carbon, part, content, mode) => now(handle, carbon, (c) => edit.part(c, part, content, mode));
export const putBlock = (handle, carbon, id, block) => now(handle, carbon, (c) => edit.block(c, id, block));
export const removeBlock = (handle, carbon, id) => now(handle, carbon, (c) => edit.unblock(c, id));
export const setHidden = (handle, carbon, how) => now(handle, carbon, (c) => edit.hidden(c, how));
export const setTheme = (handle, carbon, values, replace) => now(handle, carbon, (c) => edit.theme(c, values, replace));
export const setTitle = (handle, carbon, title) => now(handle, carbon, (c) => edit.title(c, title));
// `by`: the carbon, when they cleared it themselves.
export const reset = (handle, carbon, by = `si:${handle}`) => outward(history.change({ handle, carbon }, { by, message: 'Cleared' }, edit.reset).live);

// A small shared store: scripts in the tab and the silicon both read and write it, so a form the
// silicon adds can hand what the carbon typed back to the silicon.
//
// Each write of a tab's storage is counted (`seq`), and each key keeps the count of its last write
// (`marks`), saved with the tab so they last across restarts. A read hands out the count (`readAt`);
// what a chat wrote while it was being drawn is written from that read (`since`), so it is not made
// over a later write of the same key: the answer says `kept: false`, with the value Beetle keeps.
// Every value handed on carries the mark of the write that made it (`mark`), so a browser can tell
// an older one from a newer one. The marks of the newest SPARE keys no longer kept stay, so a write
// from before a key was removed does not bring it back.
const SPARE = 500;
export function setStorage(place, carbon, key, value, since = null) {
  const where = at(place, carbon);
  if (!/^[\w.:-]{1,80}$/.test(key) || key === '__proto__') throw bad('A storage key is up to 80 letters, numbers, dots, colons, hyphens or underscores.');
  const c = read(where);
  const marks = c.marks && typeof c.marks === 'object' ? { ...c.marks } : {};
  if (since != null && (marks[key] ?? -1) > since) return { storage: c.storage, kept: false, mark: marks[key] };
  const storage = { ...c.storage };
  if (value === null || value === undefined) delete storage[key];
  else storage[key] = value;
  if (JSON.stringify(storage).length > LIMIT) throw new HttpError(413, 'too_large', 'The tab’s storage is full.');
  const mark = (Number(c.seq) || 0) + 1;
  marks[key] = mark;
  const gone = Object.keys(marks).filter((k) => !Object.hasOwn(storage, k));
  if (gone.length > SPARE) for (const k of gone.sort((a, b) => marks[a] - marks[b]).slice(0, gone.length - SPARE)) delete marks[k];
  write(where, { ...c, storage, seq: mark, marks });           // storage changes never reload the tab
  return { storage, kept: true, mark };
}

export function forget(handle) {
  fs.rmSync(path.join(dir, handle), { recursive: true, force: true });
}
