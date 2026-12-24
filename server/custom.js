// What a silicon has made of its own tab, per carbon. The silicon writes it through the
// beetle-interface app; the carbon's browser reads it and builds the tab from it.
//
// A silicon can only ever touch its own tab, and only for carbons it belongs to: the app signs
// in with a token that is that silicon's alone, and every write below is keyed by it.
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import { safe } from './records.js';
import { HttpError, bad, now, readJson, writeJson } from './util.js';

const dir = path.join(config.dataDir, 'custom');
const fileOf = (handle, carbon) => path.join(dir, handle, `${safe(carbon)}.json`);
const PARTS = ['css', 'js', 'head', 'page'];
const LIMIT = 600000;
export const SLOTS = ['header-left', 'header-right', 'banner', 'sidebar', 'above-messages', 'below-messages', 'above-composer', 'composer-actions', 'footer', 'overlay'];
export const HIDEABLE = ['header', 'avatar', 'status', 'model', 'call', 'settings', 'fresh', 'share', 'activity', 'composer', 'attach', 'emoji', 'gif', 'voice', 'attachments', 'messages', 'nudge'];
// What a silicon is told it can hide: "fresh" (the New session button) is gone, but still taken, so
// tabs that hid it keep working.
export const SHOWN_HIDEABLE = HIDEABLE.filter((p) => p !== 'fresh');

const empty = () => ({ version: 0, updatedAt: null, css: '', js: '', head: '', page: null, blocks: [], hidden: [], theme: {}, title: null, storage: {} });

export function read(handle, carbon) {
  return { ...empty(), ...readJson(fileOf(handle, carbon), {}) };
}

function write(handle, carbon, c) {
  c.version = (c.version || 0) + 1;
  c.updatedAt = now();
  writeJson(fileOf(handle, carbon), c);
  return outward(c);
}

// What a browser or the silicon reads of a tab: all of it but its storage's marks (see setStorage),
// with `readAt`, the count of its storage's writes it was read at.
const outward = ({ seq, marks, ...c }) => ({ ...c, readAt: Number(seq) || 0 });
export const shown = (handle, carbon) => outward(read(handle, carbon));

export function setPart(handle, carbon, part, content, mode = 'set') {
  if (!PARTS.includes(part)) throw bad(`There is no part "${part}". Parts: ${PARTS.join(', ')}.`);
  if (typeof content !== 'string') throw bad('Send the content as text.');
  const c = read(handle, carbon);
  const next = mode === 'append' && part !== 'page' ? `${c[part] || ''}${c[part] ? '\n' : ''}${content}` : content;
  if (next.length > LIMIT) throw new HttpError(413, 'too_large', `That makes the ${part} larger than ${LIMIT} characters.`);
  c[part] = part === 'page' && !next.trim() ? null : next;
  return write(handle, carbon, c);
}

export function putBlock(handle, carbon, id, { slot = 'sidebar', html = '', title = '', order = 0 } = {}) {
  if (!/^[a-z0-9][a-z0-9_-]{0,40}$/.test(id)) throw bad('A block id uses lowercase letters, numbers, hyphens and underscores.');
  if (!SLOTS.includes(slot)) throw bad(`There is no slot "${slot}". Slots: ${SLOTS.join(', ')}.`);
  if (typeof html !== 'string' || html.length > LIMIT) throw bad('A block is HTML text.');
  const c = read(handle, carbon);
  c.blocks = c.blocks.filter((b) => b.id !== id);
  if (c.blocks.length >= 100) throw new HttpError(413, 'too_many', 'A tab holds at most 100 blocks.');
  c.blocks.push({ id, slot, html, title: String(title).slice(0, 80), order: Number(order) || 0 });
  return write(handle, carbon, c);
}

export function removeBlock(handle, carbon, id) {
  const c = read(handle, carbon);
  const before = c.blocks.length;
  c.blocks = c.blocks.filter((b) => b.id !== id);
  if (c.blocks.length === before) throw new HttpError(404, 'not_found', `There is no block "${id}".`);
  return write(handle, carbon, c);
}

export function setHidden(handle, carbon, { add = [], remove = [], set } = {}) {
  const c = read(handle, carbon);
  const list = new Set(Array.isArray(set) ? set : c.hidden);
  for (const x of add) list.add(String(x));
  for (const x of remove) list.delete(String(x));
  const unknown = [...list].filter((x) => !HIDEABLE.includes(x));
  if (unknown.length) throw bad(`Can't hide "${unknown[0]}". Parts of the tab: ${SHOWN_HIDEABLE.join(', ')}.`, 'Anything else can be hidden with css.');
  c.hidden = [...list];
  return write(handle, carbon, c);
}

export function setTheme(handle, carbon, values, replace = false) {
  if (!values || typeof values !== 'object') throw bad('Send theme values as an object, e.g. {"accent": "#ff6b35"}.');
  const c = read(handle, carbon);
  const theme = replace ? {} : { ...c.theme };
  for (const [k, v] of Object.entries(values)) {
    if (!/^[a-z][a-z0-9-]{0,40}$/.test(k)) throw bad(`"${k}" is not a theme name. Use names like accent, bg, text, radius.`);
    if (v === null || v === '') delete theme[k];
    else theme[k] = String(v).slice(0, 200);
  }
  c.theme = theme;
  return write(handle, carbon, c);
}

export function setTitle(handle, carbon, title) {
  const c = read(handle, carbon);
  c.title = title ? String(title).slice(0, 80) : null;
  return write(handle, carbon, c);
}

export function reset(handle, carbon) {
  const c = read(handle, carbon);
  return write(handle, carbon, { ...empty(), version: c.version, storage: c.storage, seq: c.seq, marks: c.marks });
}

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
export function setStorage(handle, carbon, key, value, since = null) {
  if (!/^[\w.:-]{1,80}$/.test(key) || key === '__proto__') throw bad('A storage key is up to 80 letters, numbers, dots, colons, hyphens or underscores.');
  const c = read(handle, carbon);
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
  writeJson(fileOf(handle, carbon), { ...c, storage, seq: mark, marks });   // storage changes never reload the tab
  return { storage, kept: true, mark };
}

export function forget(handle) {
  fs.rmSync(path.join(dir, handle), { recursive: true, force: true });
}
