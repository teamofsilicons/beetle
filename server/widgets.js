// A silicon's widget on its carbon's home screen: a description Beetle checks, tidies and keeps, which
// the Beetle app for Android draws. The phone runs nothing a silicon sends: it lays these parts out
// in Beetle's own look, as many as fit the widget's size.
//
//   { title,                          what it is: "Bus 42" (required)
//     note,                           one small line under it: "Park Rd stop", "Updated 8:02"
//     icon, tone,                     a Phosphor icon by name, and its colour (one of TONES)
//     value, label | countdown, label the big part: "7 min" / "next bus", or a time it counts down to
//     progress, progress_label,       a bar, 0 to 1
//     rows: [ { id, text, detail, icon, check } ]   up to 8; with `check` (true or false) a row is a tick box
//     buttons: [ { id, label, icon } ]              up to 3: a tap tells the silicon
//     link,                           what a tap on the widget opens (https); its chat when not given
//     layout, layouts, background }   its own design, in place of the standard arrangement (below)
//
// A design is a tree of parts the phone draws itself (it still runs nothing a silicon sends):
//
//   col | row | stack   { children, gap, align, spread, pad, bg, radius, grow, width, height, tap, link }
//   grid                { columns, children, gap }
//   pages               { id, children (one shows at a time: a carousel), dots, every (minutes) }
//   text                { text, size, weight, color, lines, align, strike, mono }
//   countdown           { to, size, weight, color, align, done }
//   icon                { icon, size, color }
//   image               { url (https), width, height, radius, fit }
//   progress            { value, style: bar | ring, color, size, label }
//   chart               { kind: bars | line, values, color, height, labels, max }
//   check               { id, text, detail, checked }      a tick box: a tick tells the silicon
//   button              { id, label, icon, color, style: fill | soft | plain }   a tap tells the silicon
//   spacer { size }, divider
//
// `layout` is drawn at every size; `layouts: { small, medium, large }` gives a size its own.
// A colour is one of TONES, ink, muted, faint, white, black, or #rrggbb.
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import { bad, webLink } from './util.js';

export const ID = /^[a-z0-9][a-z0-9-]{0,31}$/;
export const TONES = ['blue', 'violet', 'green', 'amber', 'orange', 'coral', 'rose', 'gray'];
export const LIMIT = { rows: 8, buttons: 3, bytes: 6000, nodes: 150, depth: 8, pages: 8, values: 60, layoutBytes: 16000 };
export const SIZES = ['small', 'medium', 'large'];

export const clip = (v, n) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, n) : typeof v === 'number' && Number.isFinite(v) ? String(v).slice(0, n) : '');
const PART = /^[a-z0-9][a-z0-9_-]{0,39}$/;
const slug = (text) => String(text || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32);

// Phosphor's icon names, as Beetle's pages have them (web/vendor/phosphor/regular.css).
let icons = null;
export function iconNames() {
  if (!icons) {
    let css = '';
    try { css = fs.readFileSync(path.join(config.webDir, 'vendor', 'phosphor', 'regular.css'), 'utf8'); } catch { /* no icons, then */ }
    icons = new Set([...css.matchAll(/\.ph\.ph-([a-z0-9-]+):before/g)].map((m) => m[1]));
  }
  return icons;
}

export function icon(v, where) {
  if (v === undefined || v === null || v === '') return null;
  const name = String(v).trim().toLowerCase().replace(/^ph-/, '').replace(/[\s_]+/g, '-');
  const all = iconNames();
  if (all.has(name)) return name;
  const near = [...all].filter((n) => n.includes(name) || (name.length > 3 && name.includes(n))).slice(0, 8);
  throw bad(`There is no icon called “${v}”${where ? ` (${where})` : ''}.`, `Icons are Phosphor's, by name (phosphoricons.com)${near.length ? `: ${near.join(', ')}` : ', like bus, coffee, airplane-tilt, check-circle, calendar-blank'}.`);
}

// 0.6, "60%", "3/5"
export function progressOf(v) {
  if (v === undefined || v === null || v === '') return null;
  let n = NaN;
  if (typeof v === 'number') n = v > 1 && v <= 100 ? v / 100 : v;
  else {
    const s = String(v).trim();
    let m = /^(\d+(?:\.\d+)?)\s*%$/.exec(s);
    if (m) n = Number(m[1]) / 100;
    else if ((m = /^(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)$/.exec(s))) n = Number(m[2]) > 0 ? Number(m[1]) / Number(m[2]) : NaN;
    else if (/^\d+(?:\.\d+)?$/.test(s)) n = Number(s) > 1 && Number(s) <= 100 ? Number(s) / 100 : Number(s);
  }
  if (!Number.isFinite(n) || n < 0 || n > 1) throw bad(`“${v}” is not a progress Beetle understands.`, 'From 0 to 1 (0.6), a percentage ("60%"), or a fraction ("3/5").');
  return Math.round(n * 1000) / 1000;
}

// Each part keeps its id across changes (a tick, a tap name it): given, or made from its words.
function ids(list, what) {
  const seen = new Set();
  return list.map((x, i) => {
    let base = x.id !== undefined ? String(x.id).trim().toLowerCase() : slug(x.text || x.label) || `${what[0]}${i + 1}`;
    if (!PART.test(base)) throw bad(`“${x.id}” is not an id for a ${what}.`, 'Lowercase letters, digits, - and _.');
    let out = base;
    for (let k = 2; seen.has(out); k += 1) out = `${base}-${k}`;
    seen.add(out);
    return { ...x, id: out };
  });
}

function rowsOf(v) {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v)) throw bad('Rows are a list.', 'rows: [{ "text": "8:14", "detail": "then 8:29" }, { "text": "Milk", "check": false }]');
  if (v.length > LIMIT.rows) throw bad(`A widget has ${LIMIT.rows} rows at most.`);
  const rows = v.map((r, i) => {
    // "8:14 | then 8:29"
    const o = typeof r === 'string' ? (([text, ...rest]) => ({ text, detail: rest.join('|') }))(r.split('|')) : r && typeof r === 'object' ? r : null;
    if (!o) throw bad(`Row ${i + 1} is neither words nor { "text": … }.`);
    const text = clip(o.text, 60);
    if (!text) throw bad(`Row ${i + 1} has no text.`);
    if (o.check !== undefined && o.check !== null && typeof o.check !== 'boolean') throw bad(`Row ${i + 1}: check is true or false (a tick box), or left out.`);
    return { ...(o.id !== undefined ? { id: o.id } : {}), text, detail: clip(o.detail, 40), icon: icon(o.icon, `row ${i + 1}`), check: typeof o.check === 'boolean' ? o.check : null };
  });
  return ids(rows, 'row').map((r) => Object.fromEntries(Object.entries(r).filter(([, x]) => x !== null && x !== '')));
}

function buttonsOf(v) {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v)) throw bad('Buttons are a list.', 'buttons: [{ "label": "Leaving now" }]');
  if (v.length > LIMIT.buttons) throw bad(`A widget has ${LIMIT.buttons} buttons at most.`);
  const buttons = v.map((b, i) => {
    const o = typeof b === 'string' ? { label: b } : b && typeof b === 'object' ? b : null;
    const label = clip(o?.label, 20);
    if (!label) throw bad(`Button ${i + 1} has no label.`);
    return { ...(o.id !== undefined ? { id: o.id } : {}), label, icon: icon(o.icon, `button ${i + 1}`) };
  });
  const labels = buttons.map((b) => b.label.toLowerCase());
  if (new Set(labels).size !== labels.length) throw bad('Two buttons have the same label.');
  return ids(buttons, 'button').map((b) => Object.fromEntries(Object.entries(b).filter(([, x]) => x !== null)));
}

// ---------- a design of the silicon's own ----------

const INKS = ['ink', 'muted', 'faint', 'white', 'black'];
const TEXT_SIZES = { xs: 11, s: 13, m: 15, l: 20, xl: 28, xxl: 40 };
const KINDS = ['col', 'row', 'stack', 'grid', 'pages', 'text', 'countdown', 'icon', 'image', 'progress', 'chart', 'check', 'button', 'spacer', 'divider'];
const KIND_ALIASES = { column: 'col', vstack: 'col', hstack: 'row', zstack: 'stack', layer: 'stack', carousel: 'pages', pager: 'pages', label: 'text', timer: 'countdown', img: 'image', picture: 'image', bar: 'progress', ring: 'progress', gauge: 'progress', graph: 'chart', sparkline: 'chart', checkbox: 'check', tick: 'check', todo: 'check', space: 'spacer', line: 'divider', rule: 'divider' };

export function colour(v, where) {
  if (v === undefined || v === null || v === '') return null;
  const c = String(v).trim().toLowerCase();
  if (TONES.includes(c) || INKS.includes(c)) return c;
  if (/^#[0-9a-f]{6}$/.test(c)) return c;
  if (/^#[0-9a-f]{3}$/.test(c)) return `#${c[1]}${c[1]}${c[2]}${c[2]}${c[3]}${c[3]}`;
  throw bad(`“${v}” is not a colour${where ? ` (${where})` : ''}.`, `One of ${[...TONES, ...INKS].join(', ')}, or a hex colour like #1f6feb.`);
}

const within = (v, lo, hi, what, where) => {
  if (v === undefined || v === null || v === '') return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < lo || n > hi) throw bad(`${what} is a number from ${lo} to ${hi} (${where}).`);
  return Math.round(n * 10) / 10;
};
const oneOf = (v, list, what, where) => {
  if (v === undefined || v === null || v === '') return null;
  const s = String(v).trim().toLowerCase();
  if (!list.includes(s)) throw bad(`“${v}” is not a ${what} (${where}).`, `One of ${list.join(', ')}.`);
  return s;
};
const tidy = (o) => Object.fromEntries(Object.entries(o).filter(([, x]) => x !== null && x !== '' && x !== false && x !== undefined));

function textSize(v, where) {
  if (v === undefined || v === null || v === '') return null;
  if (typeof v === 'string' && TEXT_SIZES[v.trim().toLowerCase()]) return TEXT_SIZES[v.trim().toLowerCase()];
  const n = Number(v);
  if (!Number.isFinite(n) || n < 8 || n > 72) throw bad(`A text size is ${Object.keys(TEXT_SIZES).join(', ')}, or points from 8 to 72 (${where}).`);
  return Math.round(n);
}

// One part of a design and everything in it, checked and tidied. `ctx` counts the parts and keeps
// the ids of what can be tapped (a tick, a tap name them). `ctx.extra` is a chat's own parts and what
// it adds to these (interface-standard.js); a widget has none.
function nodeOf(raw, ctx, depth, where) {
  const node = partOf(raw, ctx, depth, where);
  return ctx.extra ? ctx.extra.after(node, raw, where, ctx) : node;
}
function partOf(raw, ctx, depth, where) {
  if (typeof raw === 'string' || typeof raw === 'number') raw = { type: 'text', text: String(raw) };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw bad(`A part of a design is { "type": …, … } or plain words (${where}).`);
  if (depth > LIMIT.depth) throw bad(`A design nests ${LIMIT.depth} deep at most (${where}).`);
  ctx.count += 1;
  if (ctx.count > LIMIT.nodes) throw bad(`A design has ${LIMIT.nodes} parts at most.`, 'A home screen is small: show less, or split it over pages.');
  let type = String(raw.type ?? (Array.isArray(raw.children) ? 'col' : raw.text !== undefined ? 'text' : '')).trim().toLowerCase();
  const said = type;
  type = KIND_ALIASES[type] || type;
  const more = ctx.extra?.kinds || [];
  if (!KINDS.includes(type) && !more.includes(type)) throw bad(`“${raw.type ?? ''}” is not a part of a design (${where}).`, `Parts: ${[...KINDS, ...more].join(', ')}.`);
  const at = `${where} › ${type}`;
  const kids = (min = 0, max = 60) => {
    const list = raw.children ?? raw.items ?? [];
    if (!Array.isArray(list)) throw bad(`children is a list (${at}).`);
    if (list.length < min || list.length > max) throw bad(`A ${type} holds ${min === max ? min : `${min} to ${max}`} parts (${at}).`);
    return list.map((c, i) => nodeOf(c, ctx, depth + 1, `${at} ${i + 1}`));
  };
  const named = (words, what) => {
    let base = raw.id !== undefined && raw.id !== null && raw.id !== '' ? String(raw.id).trim().toLowerCase() : slug(words) || `${what}${ctx.ids.size + 1}`;
    if (!PART.test(base)) throw bad(`“${raw.id}” is not an id (${at}).`, 'Lowercase letters, digits, - and _.');
    if (raw.id !== undefined && ctx.ids.has(base)) throw bad(`Two parts of the design have the id “${base}”.`);
    let out = base;
    for (let k = 2; ctx.ids.has(out); k += 1) out = `${base}-${k}`;
    ctx.ids.add(out);
    return out;
  };
  const link = () => {
    const l = clip(raw.link, 500);
    if (l && !webLink(l)) throw bad(`A link must start with https:// (${at}).`);
    return l || null;
  };
  const box = () => ({
    gap: within(raw.gap, 0, 32, 'gap', at), pad: within(raw.pad ?? raw.padding, 0, 32, 'pad', at), bg: colour(raw.bg ?? raw.background, at),
    radius: within(raw.radius, 0, 32, 'radius', at), grow: raw.grow === true, width: within(raw.width, 8, 400, 'width', at), height: within(raw.height, 8, 400, 'height', at),
  });
  const words = () => ({
    size: textSize(raw.size, at), weight: oneOf(raw.weight, ['regular', 'medium', 'bold'], 'weight', at), color: colour(raw.color ?? raw.colour ?? raw.tone, at),
    align: oneOf(raw.align, ['start', 'center', 'end'], 'way to align', at),
  });
  if (more.includes(type)) return ctx.extra.part(type, raw, { at, kids, named, ctx });
  switch (type) {
    case 'col': case 'row': case 'stack': {
      // A box that is tapped tells its silicon, like a button, under the id it names.
      let tap = null;
      if (raw.tap !== undefined && raw.tap !== null && raw.tap !== '' && raw.tap !== false) {
        tap = String(raw.tap === true ? raw.id ?? '' : raw.tap).trim().toLowerCase();
        if (!PART.test(tap)) throw bad(`tap names what the silicon hears when it is tapped: lowercase letters, digits, - and _ (${at}).`);
        ctx.ids.add(tap);
        ctx.taps.set(tap, clip(raw.says ?? raw.label, 40) || tap);
      }
      return tidy({ type, ...box(), align: oneOf(raw.align, ['start', 'center', 'end', 'stretch'], 'way to align', at), spread: raw.spread === true || said === 'spread', tap, says: tap ? ctx.taps.get(tap) : null, link: link(), children: kids(0, 40) });
    }
    case 'grid':
      return tidy({ type, columns: within(raw.columns ?? raw.cols, 2, 8, 'columns', at) ?? 2, gap: within(raw.gap, 0, 32, 'gap', at), children: kids(1, 64) });
    case 'pages': {
      const id = named(raw.id, 'pages');
      // `dots` is always said: a phone must not have to guess what a missing one means.
      return { ...tidy({ type, id, every: within(raw.every, 1, 1440, 'every (minutes)', at), children: kids(2, LIMIT.pages) }), dots: raw.dots !== false };
    }
    case 'text': {
      const text = typeof raw.text === 'number' ? String(raw.text) : typeof raw.text === 'string' ? raw.text.replace(/[^\S\n]+/g, ' ').trim().slice(0, 400) : '';
      if (!text) throw bad(`A text needs words (${at}).`);
      return tidy({ type, text, ...words(), lines: within(raw.lines, 1, 12, 'lines', at), strike: raw.strike === true, mono: raw.mono === true });
    }
    case 'countdown': {
      const t = ctx.moment ? ctx.moment(String(raw.to ?? raw.until ?? ''), ctx.tz) : Date.parse(String(raw.to ?? raw.until ?? ''));
      if (!Number.isFinite(t)) throw bad(`A countdown needs the time it counts down to (${at}).`, 'to: +2h, 18:30, 2026-12-24 18:00 (their time zone), or a full date with its offset.');
      if (t > Date.now() + 366 * 86400000) throw bad('A countdown can be up to a year ahead.');
      return tidy({ type, to: new Date(t).toISOString(), ...words(), done: clip(raw.done, 40) });
    }
    case 'icon':
      return tidy({ type, icon: icon(raw.icon ?? raw.name, at) || (() => { throw bad(`An icon needs its name (${at}).`); })(), size: within(raw.size, 8, 96, 'size', at), color: colour(raw.color ?? raw.colour ?? raw.tone, at) });
    case 'image': {
      const url = clip(raw.url ?? raw.src, 800);
      if (!url || !webLink(url)) throw bad(`An image needs a url that starts with https:// (${at}).`);
      return tidy({ type, url, width: within(raw.width, 8, 400, 'width', at), height: within(raw.height, 8, 400, 'height', at), radius: within(raw.radius, 0, 200, 'radius', at), fit: oneOf(raw.fit, ['cover', 'contain'], 'fit', at), grow: raw.grow === true });
    }
    case 'progress': {
      const value = progressOf(raw.value ?? raw.progress);
      if (value === null) throw bad(`A progress needs a value (${at}).`, 'From 0 to 1 (0.6), a percentage ("60%"), or a fraction ("3/5").');
      const style = said === 'ring' || said === 'gauge' ? 'ring' : oneOf(raw.style, ['bar', 'ring'], 'progress style', at) || 'bar';
      return tidy({ type, value, style, color: colour(raw.color ?? raw.colour ?? raw.tone, at), size: within(raw.size, 2, 200, 'size', at), label: clip(raw.label, 16), grow: raw.grow === true });
    }
    case 'chart': {
      const values = Array.isArray(raw.values) ? raw.values.map(Number) : [];
      if (values.length < 2 || values.length > LIMIT.values || values.some((n) => !Number.isFinite(n))) throw bad(`A chart needs 2 to ${LIMIT.values} numbers in values (${at}).`);
      const labels = Array.isArray(raw.labels) ? raw.labels.slice(0, values.length).map((l) => clip(String(l ?? ''), 8)) : null;
      const kind = said === 'sparkline' ? 'line' : oneOf(raw.kind, ['bars', 'line'], 'chart kind', at) || 'bars';
      return tidy({ type, kind, values: values.map((n) => Math.round(n * 1000) / 1000), color: colour(raw.color ?? raw.colour ?? raw.tone, at), height: within(raw.height, 12, 300, 'height', at), max: within(raw.max, -1e9, 1e9, 'max', at), ...(labels?.some(Boolean) ? { labels } : {}), grow: raw.grow === true });
    }
    case 'check': {
      const text = clip(raw.text ?? raw.label, 60);
      if (!text) throw bad(`A tick box needs its words (${at}).`);
      const checked = raw.checked ?? raw.check ?? false;
      if (typeof checked !== 'boolean') throw bad(`checked is true or false (${at}).`);
      const id = named(text, 'check');
      ctx.checks.add(id);
      return { ...tidy({ type, id, text, detail: clip(raw.detail, 40), color: colour(raw.color ?? raw.colour ?? raw.tone, at) }), checked };
    }
    case 'button': {
      const label = clip(raw.label ?? raw.text, 24);
      const ic = icon(raw.icon, at);
      if (!label && !ic) throw bad(`A button needs a label or an icon (${at}).`);
      const id = named(label || ic, 'button');
      ctx.taps.set(id, label || ic);
      return tidy({ type, id, label, icon: ic, color: colour(raw.color ?? raw.colour ?? raw.tone, at), style: oneOf(raw.style, ['fill', 'soft', 'plain'], 'button style', at), grow: raw.grow === true });
    }
    case 'spacer':
      return tidy({ type, size: within(raw.size, 0, 200, 'size', at) });
    default:
      return tidy({ type, color: colour(raw.color ?? raw.colour, at) });
  }
}

// A whole design: one tree, counted on its own (the same tick box may be in each size's).
export function layoutOf(raw, { tz = 'UTC', moment, extra = null } = {}, where = 'layout') {
  const ctx = { count: 0, ids: new Set(), checks: new Set(), taps: new Map(), tz, moment, extra };
  const tree = nodeOf(raw, ctx, 1, where);
  return { tree, checks: ctx.checks, taps: ctx.taps };
}

// Every part of a design, each once.
export function* walk(node) {
  if (!node || typeof node !== 'object') return;
  yield node;
  for (const c of node.children || []) yield* walk(c);
}

const designsOf = (w) => [w.layout, ...Object.values(w.layouts || {})].filter(Boolean);

// What a tap on `id` is called, when the design has such a button (or a box that is tapped).
export function tapIn(w, id) {
  for (const d of designsOf(w)) for (const n of walk(d)) {
    if (n.type === 'button' && n.id === id) return n.label || n.icon || id;
    if (n.tap === id) return n.says || id;
  }
  return null;
}

// Ticks a design's tick box (in each size's design). Answers its words, or null when there is none
// such, or it is that way already.
export function tickIn(w, id, checked) {
  let words = null;
  let changed = false;
  for (const d of designsOf(w)) for (const n of walk(d)) {
    if (n.type !== 'check' || n.id !== id) continue;
    words = n.text;
    if (n.checked !== checked) { n.checked = checked; changed = true; }
  }
  return changed ? words : null;
}

// The description as Beetle keeps it, from what a silicon sent. `tz` is the phone's time zone and
// `moment(text, tz)` reads a time ("+2h", "18:30", "2026-12-24 18:00", or a full date).
export function describe(body, { tz = 'UTC', moment } = {}) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw bad('A widget is described in JSON: { "title": …, … }.');
  const title = clip(body.title, 40);
  if (!title) throw bad('A widget needs a title: what it is, like "Bus 42" or "Trip to Goa".');
  const tone = body.tone === undefined || body.tone === null || body.tone === '' ? 'blue' : String(body.tone).toLowerCase();
  if (!TONES.includes(tone)) throw bad(`“${body.tone}” is not one of the widget colours.`, `Colours: ${TONES.join(', ')}.`);
  const value = clip(body.value, 16);
  let countdown = null;
  if (body.countdown !== undefined && body.countdown !== null && body.countdown !== '') {
    if (value) throw bad('A widget shows a value or a countdown, not both.');
    const t = moment ? moment(String(body.countdown), tz) : Date.parse(String(body.countdown));
    if (!Number.isFinite(t)) throw bad(`“${body.countdown}” is not a time Beetle understands.`, 'Say +2h, 18:30, 2026-12-24 18:00 (their time zone), or a full date with its offset.');
    if (t < Date.now() - 60000) throw bad('That time has passed: a countdown counts down to a time ahead.');
    if (t > Date.now() + 366 * 86400000) throw bad('A countdown can be up to a year ahead.');
    countdown = new Date(t).toISOString();
  }
  const link = clip(body.link, 500);
  if (link && !webLink(link)) throw bad('A link must start with https://.');
  const out = {
    title,
    note: clip(body.note, 80),
    icon: icon(body.icon),
    tone,
    value,
    countdown,
    label: clip(body.label, 40),
    progress: progressOf(body.progress),
    progress_label: clip(body.progress_label, 40),
    rows: rowsOf(body.rows),
    buttons: buttonsOf(body.buttons),
    link: link || null,
  };
  const kept = Object.fromEntries(Object.entries(out).filter(([k, x]) => (x !== null && x !== '') || k === 'rows' || k === 'buttons'));
  if (Buffer.byteLength(JSON.stringify(kept)) > LIMIT.bytes) throw bad('That widget says too much for a home screen.', 'Shorter rows, fewer of them.');
  // Its own design, when it has one: for every size, or size by size.
  const design = {};
  if (body.layout !== undefined && body.layout !== null) design.layout = layoutOf(body.layout, { tz, moment }).tree;
  if (body.layouts !== undefined && body.layouts !== null) {
    if (typeof body.layouts !== 'object' || Array.isArray(body.layouts)) throw bad('layouts gives a size its own design: { "small": …, "medium": …, "large": … }.');
    const wrong = Object.keys(body.layouts).find((k) => !SIZES.includes(k));
    if (wrong) throw bad(`“${wrong}” is not a widget size.`, `Sizes: ${SIZES.join(', ')}.`);
    const each = Object.fromEntries(Object.entries(body.layouts).filter(([, v]) => v !== null && v !== undefined).map(([k, v]) => [k, layoutOf(v, { tz, moment }, `layouts.${k}`).tree]));
    if (Object.keys(each).length) design.layouts = each;
  }
  const background = colour(body.background ?? body.bg, 'background');
  if (background) design.background = background;
  if (Buffer.byteLength(JSON.stringify(design)) > LIMIT.layoutBytes) throw bad('That design is too much for a home screen.', 'Fewer parts, shorter words, or less on each page.');
  return { ...kept, ...design };
}
