// What every new silicon starts with: what ships with Beetle (bases/classic and genes/) with this
// Beetle's owners' own changes over it. The files that ship are only ever read. The changes are kept
// apart, in data/defaults.json, part by part (a text file, a mind's list, a mind's model, a gene), so
// a new release still brings its text for every part nobody here changed.
//
//   saved    what is in force, for the next silicon that is made
//   draft    changes made on the page (default-dna.js) and not saved yet; no silicon gets them
//   given    a digest of every default text and list a silicon here can have been made with, by file or mind
//   update   the last time silicons that were here already were given the new text
//
// catalog.js lays the saved changes over what ships, so whatever makes a silicon starts from them.
import crypto from 'node:crypto';
import path from 'node:path';
import { config } from './config.js';
import { isisOf, withMinds } from './compose.js';
import { readJson, writeJson } from './util.js';

const file = path.join(config.dataDir, 'defaults.json');
const none = () => ({ files: {}, minds: {}, genes: {} });
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
export const digest = (text) => crypto.createHash('sha256').update(text).digest('hex');
// A mind's list, as `given` and a silicon's `keeps` know it.
export const listKey = (mind) => `dna:${mind}`;
export const listDigest = (dna) => digest(JSON.stringify(dna));

// The texts silicons were made with before Beetle wrote them down itself (`given`): the only version
// of each that git has (adac168), which is also what copies of Beetle from 6 December 2026 hold. A
// silicon with any other text is left alone. Nothing needs adding here: from now on each text is noted
// as it is given out.
const BEFORE = {
  'prompts/advisor.md': '73315c64208b48c3b3a317d7a01eba016f7efdfcad42c92426a8a7f61ca9c74c',
  'prompts/intuit.md': 'adfe95fa97800c7854931f34eb8c8bb0bc28c18357a886ad9373fec469c1ec94',
  'prompts/silicon.md': 'a9091855ee76e8fa93d0e699e5a41d1578ea2c4dc3fb666a921377ec57126c28',
  'prompts/tools.md': 'fcba2c1e8790be72d6beccf70854819a1905641a53049fad267e1ea2bb6a9c29',
  'prompts/worker.md': '87bdfb48db990a1cdc235bf0886bbb826cce7dd269ddc389b90b8e34590b8bd4',
};

const mainIn = (files) => Object.keys(files).find((f) => /^[^/]+\.silicon$/.test(f));
// The base's own .silicon file: its minds, with each one's list and model.
export const mainOf = (files) => files[mainIn(files)] ?? '';

// What a release changed in a list since `was`, onto the owner's version of it: what it took out goes,
// and what it added comes, after the part it follows there.
export function merged(mine, was, ships) {
  if (!was || same(was, ships)) return mine;
  const out = mine.filter((e) => ships.includes(e) || !was.includes(e));
  ships.forEach((e, i) => {
    if (was.includes(e) || out.includes(e)) return;
    const after = ships.slice(0, i).findLast((x) => out.includes(x));
    out.splice(after === undefined ? 0 : out.indexOf(after) + 1, 0, e);
  });
  return out;
}

// `ships` is catalog.shipped(): { files: { path: text }, genes: { id: on by default } }.
// Changes over it, brought up to it: a part that is the same as what ships is no change any more.
export function tidy(over, ships) {
  const first = new Map(isisOf(mainOf(ships.files)).map((i) => [i.name, i]));
  const minds = {};
  for (const [name, own] of Object.entries(over.minds)) {
    const from = first.get(name);
    if (!from) { minds[name] = own; continue; }
    const was = from.dna || [];
    const dna = own.dna && merged(own.dna, own.was, was);
    const keep = { ...(dna && !same(dna, was) ? { dna, was } : {}), ...(own.model && own.model !== from.model ? { model: own.model } : {}) };
    if (Object.keys(keep).length) minds[name] = keep;
  }
  return {
    files: Object.fromEntries(Object.entries(over.files).filter(([rel, text]) => ships.files[rel] !== text)),
    minds,
    genes: Object.fromEntries(Object.entries(over.genes).filter(([id, on]) => ships.genes[id] !== on)),
  };
}

// The files with the changes over them, as a base's files.
export function lay(ships, over) {
  const main = mainIn(ships.files);
  return { ...ships.files, ...over.files, ...(main ? { [main]: withMinds(ships.files[main], over.minds) } : {}) };
}

// An empty text or list is never one to know a silicon by.
function noted(given, files) {
  const out = { ...given };
  const note = (key, d) => { if (!out[key]?.includes(d)) out[key] = [...(out[key] || []), d]; };
  for (const [rel, text] of Object.entries(files)) if (/^prompts\/.+\.(md|txt)$/.test(rel) && text.trim()) note(rel, digest(text));
  for (const i of isisOf(mainOf(files))) if (i.dna?.length) note(listKey(i.name), listDigest(i.dna));
  return out;
}

// All of it as it stands on what ships now. The default texts in force are noted as they are read, so
// one a silicon was made with is always known again, whatever a release or an owner does to it later.
export function state(ships) {
  const s = { saved: none(), draft: null, given: {}, ...readJson(file, {}) };
  const saved = tidy(s.saved, ships);
  const draft = s.draft && tidy(s.draft, ships);
  const next = { ...s, saved, draft: draft && !same(draft, saved) ? draft : null, given: noted(s.given, lay(ships, saved)) };
  if (!same(next, s)) writeJson(file, next);
  return next;
}
export const save = (s) => writeJson(file, s);

// The files a new silicon is made from.
export const files = (ships) => lay(ships, state(ships).saved);
// Which genes the owners turned on or off for new silicons: { id: on }.
export const genes = () => readJson(file, {}).saved?.genes || {};

// Each prompt file whose default is not what it always was: its text now, and the digests of the ones before.
export function moved(ships) {
  const s = state(ships);
  const out = new Map();
  for (const [rel, text] of Object.entries(lay(ships, s.saved))) {
    if (!/^prompts\/.+\.(md|txt)$/.test(rel)) continue;
    const former = new Set([BEFORE[rel], ...(s.given[rel] || [])].filter(Boolean));
    former.delete(digest(text));
    if (former.size) out.set(rel, { text, former });
  }
  return out;
}

// Each mind's list now, and the digests of the ones before that were noted. The list a silicon was made
// with is also on its own record (records.baseText).
export function lists(ships) {
  const s = state(ships);
  return new Map(isisOf(mainOf(lay(ships, s.saved))).filter((i) => i.dna?.length).map((i) => [i.name, { dna: i.dna, former: new Set(s.given[listKey(i.name)] || []) }]));
}
