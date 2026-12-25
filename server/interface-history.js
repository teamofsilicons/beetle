// Drafts and versions of a chat's interface (custom.js has what is live now).
//
//   <versions>/index.json          { next, live, step, versions: [{ n, s, at, by, message, … }], moves: [{ n, s, at, by }] }
//   <versions>/v<n>.json           what version n was
//   <versions>/draft-<who>.json    { base, step, at, content }: one draft for each silicon
//
// One line of versions, no branches: each has the next number, and any of them can be live. A plain
// change (what the app's older commands do) is a version of its own, live at once. The number that is
// live is the `version` people's Beetles read, so an interface from before versions were kept goes on
// from the number it had.
//
// Several silicons may change one group's interface. Each change names the version it was made from
// (`base`); when someone else changed it since, it is refused, with what they changed. Going back to an
// older version is a change too, with no new number, so everything that happens also counts a `step`:
// what was seen is said as "<newest version>.<step>". A plain number is taken as well.
import fs from 'node:fs';
import path from 'node:path';
import * as custom from './custom.js';
import { safe } from './records.js';
import { HttpError, bad, now, readJson, writeJson } from './util.js';

const KEEP = { all: 200, plain: 60, bytes: 30e6, moves: 200 };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ---------- what differs between two of them ----------
// Everything an interface is made of, one thing at a time: a block, a colour, a panel.

const WEB = { css: 'the CSS', js: 'the script', head: 'the head', page: 'the page', title: 'the name shown' };
function units(c) {
  const out = new Map();
  for (const k of Object.keys(WEB)) if (c[k]) out.set(k, c[k]);
  for (const b of c.blocks || []) out.set(`block:${b.id}`, b);
  for (const h of c.hidden || []) out.set(`hide:${h}`, true);
  for (const [k, v] of Object.entries(c.theme || {})) out.set(`theme:${k}`, v);
  const s = c.standard || {};
  for (const [k, v] of Object.entries(s.theme || {})) out.set(`all.theme:${k}`, v);
  for (const h of s.hidden || []) out.set(`all.hide:${h}`, true);
  for (const a of s.actions || []) out.set(`action:${a.id}`, a);
  for (const p of s.panels || []) out.set(`panel:${p.id}`, p);
  return out;
}
const nameOf = (key, v) => {
  const i = key.indexOf(':');
  const [kind, id] = i < 0 ? [key, ''] : [key.slice(0, i), key.slice(i + 1)];
  if (WEB[kind]) return WEB[kind];
  return { block: `the block “${id}”`, hide: `“${id}” hidden on the web`, theme: `the web colour ${id}`, 'all.theme': `the ${id} colour`, 'all.hide': `“${id}” hidden`, action: `the action “${v?.label || id}”`, panel: `the panel “${v?.title || id}”` }[kind];
};
const orderOf = (c) => [...(c.standard?.actions || []).map((a) => `a:${a.id}`), ...(c.standard?.panels || []).map((p) => `p:${p.id}`)];

// [{ key, what, how: 'added' | 'changed' | 'removed', only? }]
export function changes(from, to) {
  const [a, b] = [units(from), units(to)];
  const out = [];
  for (const [key, v] of b) if (!same(v, a.get(key))) out.push({ key, what: nameOf(key, v), how: a.has(key) ? 'changed' : 'added', from: a.get(key), to: v });
  for (const [key, v] of a) if (!b.has(key)) out.push({ key, what: nameOf(key, v), how: 'removed', from: v });
  const [x, y] = [orderOf(from), orderOf(to)];
  if (!same(x, y) && same([...x].sort(), [...y].sort())) out.push({ key: 'order', what: 'the order of buttons and panels', how: 'changed' });
  return out;
}
const VERB = { added: 'Added', changed: 'Changed', removed: 'Removed' };
export function inWords(list) {
  if (!list.length) return 'Nothing changed';
  // “call” hidden: “Hid “call””, not “Added “call” hidden”.
  const one = (c) => (/hide:/.test(c.key) ? `${c.how === 'removed' ? 'Showed' : 'Hid'} ${c.what.replace(' hidden', '')}${c.how === 'removed' ? ' again' : ''}` : `${VERB[c.how]} ${c.what}`);
  const said = list.slice(0, 3).map((c, i) => (i ? one(c)[0].toLowerCase() + one(c).slice(1) : one(c)));
  return `${said.join(', ')}${list.length > 3 ? ` and ${list.length - 3} more` : ''}`;
}

// Which apps a change can be seen in: the web's own parts are drawn on the web alone, the standard
// description everywhere, or where its `on` says.
export function reach(list) {
  const seen = { web: false, desktop: false, mobile: false };
  for (const { key, from, to } of list) {
    if (key === 'order' || key.startsWith('all.')) { seen.desktop = true; seen.mobile = true; continue; }
    if (key.startsWith('action:') || key.startsWith('panel:')) {
      for (const x of [from, to]) if (x) { if (x.on !== 'mobile') seen.desktop = true; if (x.on !== 'desktop') seen.mobile = true; }
      continue;
    }
    seen.web = true;
    seen.desktop = true;
  }
  return seen;
}

// Someone else's changes since `base` put together with `mine`. Where both changed the same thing,
// mine stays, and it is named.
export function merge(base, mine, theirs) {
  const [b, m, t] = [units(base), units(mine), units(theirs)];
  const both = [];
  const out = new Map();
  for (const key of new Set([...t.keys(), ...m.keys()])) {
    const [bv, mv, tv] = [b.get(key), m.get(key), t.get(key)];
    let v = mv;
    if (same(mv, bv)) v = tv;
    else if (!same(tv, bv) && !same(tv, mv)) both.push(nameOf(key, mv ?? tv));
    if (v !== undefined) out.set(key, v);
  }
  const of = (kind) => [...out].filter(([k]) => k.startsWith(`${kind}:`)).map(([k, v]) => [k.slice(kind.length + 1), v]);
  const c = custom.blank();
  for (const k of Object.keys(WEB)) if (out.has(k)) c[k] = out.get(k);
  c.blocks = of('block').map(([, v]) => v);
  c.hidden = of('hide').map(([k]) => k);
  c.theme = Object.fromEntries(of('theme'));
  for (const k of Object.keys(WEB)) {
    const from = [mine, theirs].find((x) => same(x[k], c[k]) && x.authors?.[k]);
    if (c[k] && from) c.authors[k] = from.authors[k];
  }
  c.standard = { theme: Object.fromEntries(of('all.theme')), hidden: of('all.hide').map(([k]) => k), actions: of('action').map(([, v]) => v), panels: of('panel').map(([, v]) => v) };
  return { content: c, both };
}

// ---------- the files ----------

const indexOf = (at) => path.join(custom.historyOf(at), 'index.json');
const versionOf = (at, n) => path.join(custom.historyOf(at), `v${n}.json`);
const draftOf = (at, who) => path.join(custom.historyOf(at), `draft-${safe(who)}.json`);

// The line of versions, and what is live. An interface with none yet, or one changed by a Beetle that
// kept none, has what is live now as its newest version.
export function open(at) {
  const c = custom.read(at);
  const live = custom.contentOf(c);
  let ix = readJson(indexOf(at), null);
  if (ix && at.group && at.born && ix.born && ix.born !== at.born) {
    fs.rmSync(custom.historyOf(at), { recursive: true, force: true });       // an older group's, with the same id
    ix = null;
  }
  ix = { next: 1, live: 0, step: 0, versions: [], moves: [], ...(ix || {}) };
  if ((Number(c.version) || 0) !== ix.live) {
    const n = Math.max(ix.next, Number(c.version) || 1);
    ix = { ...ix, next: n + 1, live: n, versions: [...ix.versions, { n, at: c.updatedAt || now(), by: at.handle ? `si:${at.handle}` : null, message: 'What was here before versions were kept', shown: true }], moves: [...ix.moves, { n, at: c.updatedAt || now(), by: at.handle ? `si:${at.handle}` : null }] };
    ix.fresh = n;
  }
  return { ix, c, live };
}
function save(at, ix) {
  const { fresh, ...kept } = ix;
  writeJson(indexOf(at), { ...kept, ...(at.group && at.born ? { born: at.born } : {}) });
}

export function content(at, n, had = open(at)) {
  if (n === had.ix.live) return had.live;
  if (n === 0) return custom.blank();
  const found = readJson(versionOf(at, n), null);
  if (!found || !had.ix.versions.some((v) => v.n === n)) throw new HttpError(404, 'not_found', `There is no version ${n}.`, had.ix.versions.length ? `See them with: beetle-interface log` : 'Nothing was made here yet.');
  return custom.contentOf(found);
}

// ---------- who changed it since ----------

const says = (v) => (v?.message ? (v.plain ? `, ${v.message[0].toLowerCase()}${v.message.slice(1)}` : ` (“${v.message}”)`) : '');
export const seen = (at, { ix } = open(at)) => `${ix.versions.at(-1)?.n ?? 0}.${ix.step}`;
// What others did after `base` (and `step`): versions they made, and what they made live.
export function since(at, base, step, me, had = open(at)) {
  const { ix } = had;
  if (step !== undefined) {
    const made = ix.versions.filter((v) => v.s > step && v.by !== me);
    const moved = ix.moves.filter((m) => m.s > step && m.by !== me && !made.some((v) => v.n === m.n));
    return [...made.map((v) => ({ ...v, did: 'made' })), ...moved.map((m) => ({ ...m, did: 'live', message: ix.versions.find((v) => v.n === m.n)?.message || '' }))].sort((a, b) => a.s - b.s);
  }
  const made = ix.versions.filter((v) => v.n > base && v.by !== me);
  const last = ix.moves.map((m) => m.n).lastIndexOf(base);
  const moved = ix.moves.slice(last + 1).filter((m) => m.by !== me && (last >= 0 || m.n > base) && !made.some((v) => v.n === m.n));
  return [...made.map((v) => ({ ...v, did: 'made' })), ...moved.map((m) => ({ ...m, did: 'live', message: ix.versions.find((v) => v.n === m.n)?.message || '' }))].sort((a, b) => (a.at < b.at ? -1 : 1));
}
function fresh(at, { base, by }, had, what = 'this') {
  const { ix } = had;
  const others = [...new Set([...ix.versions, ...ix.moves].map((v) => v.by).filter((x) => x && x !== by))];
  if (base === undefined || base === null) {
    if (!at.group || !others.length) return;
    throw new HttpError(409, 'look_first', `You haven’t looked at this group’s interface yet, and ${others.join(' and ')} made some of it.`, `Look first (beetle-interface show --group ${at.group}), then run that again.`, { version: ix.live, latest: ix.next - 1 });
  }
  const m = /^(\d{1,9})(?:\.(\d{1,9}))?$/.exec(String(base));
  if (!m) throw bad('base is the number of the version you started from.');
  const n = Number(m[1]);
  const did = since(at, n, m[2] === undefined ? undefined : Number(m[2]), by, had);
  if (!did.length) return;
  let from = null;
  try { from = content(at, n, had); } catch { /* let go long ago */ }
  const list = did.map((v) => {
    let what_changed = null;
    try { what_changed = inWords(changes(v.did === 'made' ? content(at, before(ix, v.n), had) : from || custom.blank(), content(at, v.n, had))); } catch { /* an old one, let go */ }
    return { version: v.n, by: v.by, at: v.at, message: v.message || '', did: v.did, what: what_changed };
  });
  const newest = did[did.length - 1];
  const more = did.length > 1 ? `, and ${did.length - 1} more` : '';
  const target = at.group ? ` --group ${at.group}` : '';
  throw new HttpError(409, 'stale', `${newest.by || 'Someone'} changed ${what} after you last looked: ${newest.did === 'live' ? `put version ${newest.n} live` : `version ${newest.n}${says(newest)}`}${more}. Nothing of yours was written.`,
    `See what they did: beetle-interface diff ${n} ${newest.n}${target}. Then run yours again.`, { base: n, version: ix.live, latest: ix.next - 1, seen: seen(at, had), changes: list });
}
const before = (ix, n) => ix.versions.filter((v) => v.n < n).map((v) => v.n).pop() ?? 0;

// ---------- making versions ----------

function add(at, had, { by, message, plain = false, content: next }) {
  const { ix } = had;
  if (ix.fresh) writeJson(versionOf(at, ix.fresh), had.live);                 // what was here before this Beetle kept any
  const n = ix.next;
  const list = changes(content(at, ix.versions.at(-1)?.n ?? 0, had), next);
  writeJson(versionOf(at, n), next);
  ix.step += 1;
  ix.versions.push({ n, s: ix.step, at: now(), by, message: String(message || '').replace(/\s+/g, ' ').trim().slice(0, 200) || inWords(plain ? changes(had.live, next) : list), ...(plain ? { plain: true } : {}) });
  ix.next = n + 1;
  return n;
}
function show(at, had, n, by, next) {
  had.ix.live = n;
  had.ix.step += 1;
  const v = had.ix.versions.find((x) => x.n === n);
  if (v) v.shown = true;
  had.ix.moves = [...had.ix.moves, { n, s: had.ix.step, at: now(), by }].slice(-KEEP.moves);
  // The storage goes on as it is, whichever version is shown.
  had.c = custom.write(at, { ...had.c, ...next, version: n, updatedAt: now() });
  had.live = next;
}
// The oldest are let go: plain ones first. What is live stays, and what a draft was made from.
function prune(at, ix) {
  let files = [];
  try { files = fs.readdirSync(custom.historyOf(at)); } catch { return; }
  const held = new Set([ix.live, ix.next - 1, ...files.filter((f) => f.startsWith('draft-')).map((f) => readJson(path.join(custom.historyOf(at), f), {}).base)]);
  const size = (n) => { try { return fs.statSync(versionOf(at, n)).size; } catch { return 0; } };
  const gone = new Set();
  const plain = ix.versions.filter((v) => v.plain && !held.has(v.n));
  for (const v of plain.slice(0, Math.max(0, plain.length - KEEP.plain))) gone.add(v.n);
  const rest = () => ix.versions.filter((v) => !gone.has(v.n));
  let bytes = rest().reduce((sum, v) => sum + size(v.n), 0);
  for (const v of rest()) {
    if (rest().length <= KEEP.all && bytes <= KEEP.bytes) break;
    if (held.has(v.n)) continue;
    gone.add(v.n);
    bytes -= size(v.n);
  }
  if (!gone.size) return;
  ix.versions = rest();
  for (const n of gone) fs.rmSync(versionOf(at, n), { force: true });
}

// A plain change: made on what is live, and live at once.
export function change(at, { by, base, message } = {}, fn) {
  const had = open(at);
  fresh(at, { base, by }, had);
  const next = custom.contentOf(fn(structuredClone(had.live)));
  const list = changes(had.live, next);
  if (!list.length) return { live: had.c, version: had.ix.live, changes: [], same: true };
  const n = add(at, had, { by, message, plain: true, content: next });
  show(at, had, n, by, next);
  prune(at, had.ix);
  save(at, had.ix);
  return { live: had.c, version: n, changes: list, reach: reach(list), draft: draft(at, by) };
}

// ---------- a draft ----------

export function draft(at, by) {
  const d = readJson(draftOf(at, by), null);
  return d && d.content ? { base: Number(d.base) || 0, step: Number(d.step) || 0, at: d.at, content: custom.contentOf(d.content) } : null;
}
const putDraft = (at, by, base, step, next) => writeJson(draftOf(at, by), { base, step, at: now(), content: next });
const newest = (had) => had.ix.versions.at(-1)?.n ?? 0;

// A change to this silicon's own draft. A new one starts from the newest version.
export function changeDraft(at, { by, base } = {}, fn) {
  const had = open(at);
  const old = draft(at, by);
  if (!old) fresh(at, { base, by }, had);
  const from = old?.base ?? newest(had);
  const next = custom.contentOf(fn(structuredClone(old?.content || content(at, from, had))));
  if (had.ix.fresh) { writeJson(versionOf(at, had.ix.fresh), had.live); save(at, had.ix); }
  putDraft(at, by, from, old?.step ?? had.ix.step, next);
  return { base: from, changes: changes(content(at, from, had), next), content: next, live: had.ix.live };
}

// Kept as the next version. Not live yet.
export function commit(at, { by, message } = {}) {
  const had = open(at);
  const d = draft(at, by);
  if (!d) throw new HttpError(409, 'no_draft', 'You have no draft here.', 'Start one by adding --draft to any change, or with: beetle-interface checkout <version>');
  if (!String(message || '').trim()) throw bad('Say in a few words what it does.', 'beetle-interface commit -m "Adds a trip panel"');
  if (since(at, d.base, d.step, by, had).length) {
    try { fresh(at, { base: `${d.base}.${d.step}`, by }, had, 'this interface'); } catch (e) { e.hint = `Take their changes into your draft: beetle-interface draft update${at.group ? ` --group ${at.group}` : ''}. Then commit again.`; throw e; }
  }
  const head = newest(had);
  // Its own plain changes since are kept: nobody has to be asked about those.
  const next = head === d.base ? d.content : merge(content(at, d.base, had), d.content, content(at, head, had)).content;
  const list = changes(content(at, head, had), next);
  if (!list.length) throw new HttpError(409, 'nothing_changed', `Your draft is the same as version ${head}.`);
  const n = add(at, had, { by, message, content: next });
  fs.rmSync(draftOf(at, by), { force: true });
  prune(at, had.ix);
  save(at, had.ix);
  return { version: n, live: had.ix.live, changes: list };
}

export function discard(at, by) {
  const had = !!draft(at, by);
  fs.rmSync(draftOf(at, by), { force: true });
  return had;
}

// Version n as this silicon's draft, to go on from.
export function checkout(at, { by, n, force = false }) {
  const had = open(at);
  const next = content(at, n, had);
  const old = draft(at, by);
  if (old && !force) {
    let list = [];
    try { list = changes(content(at, old.base, had), old.content); } catch { /* its base was let go */ }
    if (list.length) throw new HttpError(409, 'draft_open', `You have a draft with changes in it: ${inWords(list)}.`, 'Keep it (beetle-interface commit -m "…"), drop it (beetle-interface draft discard), or add --force.');
  }
  // Made from the newest one, so committing it puts it after the others: one line, no branches.
  const head = newest(had);
  if (had.ix.fresh) { writeJson(versionOf(at, had.ix.fresh), had.live); save(at, had.ix); }
  putDraft(at, by, head, had.ix.step, next);
  return { base: head, from: n, changes: changes(content(at, head, had), next) };
}

// Others' versions since, taken into the draft. Where both changed a thing, the draft's stays.
export function update(at, by) {
  const had = open(at);
  const d = draft(at, by);
  if (!d) throw new HttpError(409, 'no_draft', 'You have no draft here.', 'Start one by adding --draft to any change.');
  const head = newest(had);
  const theirs = head > d.base ? content(at, head, had) : had.live;
  const { content: next, both } = merge(content(at, d.base, had), d.content, theirs);
  putDraft(at, by, head, had.ix.step, next);
  return { base: head, from: d.base, both, changes: changes(content(at, head, had), next) };
}

// ---------- which one is live ----------

// `parity`: the one line that says web, macOS and Windows match, for a version never shown before
// that changes something on a desktop.
export function live(at, { by, n, base, parity }) {
  const had = open(at);
  const { ix } = had;
  const next = content(at, n, had);
  if (n === ix.live) return { version: n, was: n, changes: [], same: true };
  if (at.group) fresh(at, { base: base ?? n, by }, had);
  const v = ix.versions.find((x) => x.n === n);
  const list = changes(had.live, next);
  const seen = reach(list);
  const said = String(parity || '').replace(/\s+/g, ' ').trim().slice(0, 300);
  if (seen.desktop && !v?.shown && !v?.parity && !said) {
    throw new HttpError(409, 'parity', `Version ${n} changes what people see on a desktop: ${inWords(list)}.`,
      `Make web, macOS and Windows match, then say so in one line: beetle-interface live ${n} --parity "Same trip panel on web, macOS and Windows"`, { changes: list.map(({ what, how }) => ({ what, how })) });
  }
  const was = ix.live;
  if (said && v) Object.assign(v, { parity: said, parity_by: by });
  if (ix.fresh) writeJson(versionOf(at, ix.fresh), had.live);
  show(at, had, n, by, next);
  save(at, ix);
  return { version: n, was, changes: list, reach: seen, parity: v?.parity || null };
}

// ---------- reading them ----------

export function log(at, by) {
  const { ix } = open(at);
  const d = draft(at, by);
  return { live: ix.live, latest: ix.versions.at(-1)?.n ?? 0, versions: [...ix.versions].reverse().map(({ n, at: when, by: who, message, plain, parity, shown }) => ({ version: n, at: when, by: who, message, live: n === ix.live, ...(plain ? { plain: true } : {}), ...(parity ? { parity } : {}), ...(shown ? { shown: true } : {}) })), draft: d && { base: d.base, at: d.at } };
}

// Two of them side by side: a version's number, 'live' or 'draft'.
export function pick(at, which, by, had = open(at)) {
  if (which === 'draft') {
    const d = draft(at, by);
    if (!d) throw new HttpError(404, 'no_draft', 'You have no draft here.', 'Start one by adding --draft to any change.');
    return { content: d.content, name: 'your draft', base: d.base };
  }
  const n = which === 'live' || which === undefined || which === '' ? had.ix.live : Number(String(which).replace(/^v/i, ''));
  if (!Number.isInteger(n)) throw bad(`“${which}” is not a version.`, 'A number from beetle-interface log, live, or draft.');
  return { content: content(at, n, had), name: n ? `version ${n}` : 'nothing', n };
}
export function diff(at, from, to, by) {
  const had = open(at);
  const mine = draft(at, by);
  const b = pick(at, to ?? (mine ? 'draft' : 'live'), by, had);
  const a = pick(at, from ?? (b.base !== undefined ? b.base : before(had.ix, b.n)), by, had);
  return { from: a.name, to: b.name, live: had.ix.live, latest: newest(had), changes: changes(a.content, b.content) };
}
