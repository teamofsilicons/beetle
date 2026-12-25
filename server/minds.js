// What a silicon's minds are made of: the text files, words and commands in each one's DNA, and the
// genes every one of them gets. A new silicon starts from the base's (blueprint); one that exists is
// read and changed here, part by part (read, change). Nothing reaches a running silicon by itself:
// changed text waits on its record (spec.prompts) and is written into its folder by its next deploy,
// which keeps what was there (spec.lastApply) so that can be put back.
import crypto from 'node:crypto';
import path from 'node:path';
import { CORE_APPS, DEFAULT_BASE, SUGGESTED_APPS } from './config.js';
import { appsOf, isisOf } from './compose.js';
import * as catalog from './catalog.js';
import { digest, listDigest, listKey, mainOf } from './defaults.js';
import * as home from './home.js';
import * as records from './records.js';
import * as sandbox from './sandbox.js';
import * as silicons from './silicons.js';
import { modelOptions } from './model-options.js';
import { HttpError, bad } from './util.js';

// Text a person may write: a silicon's prompts and memories. prompts/beetle.md is Beetle's own.
export const FILE = /^(prompts|memories)(\/\w[\w.-]*)+\.(md|txt)$/;
export const OWN = 'prompts/beetle.md';
const GENE = /^(beetle|g):[A-Za-z0-9][\w.-]{0,63}$/;
const LONGEST = 200000;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const text = (s) => String(s).replace(/\r\n?/g, '\n');

// ---------- one entry of a mind's DNA ----------

const ESCAPES = { n: '\n', t: '\t', '\\': '\\', '"': '"', "'": "'" };
// As the settings show it: a file, words said right there, a command whose output is added, or a gene.
export function partOf(entry) {
  if (/^["']/.test(entry)) return { entry, kind: 'words', text: entry.slice(1, -1).replace(/\\(.)/g, (all, c) => ESCAPES[c] ?? all) };
  if (entry.startsWith('!')) return { entry, kind: 'command', text: entry.slice(1).trim() };
  if (/^g:/.test(entry)) return { entry, kind: 'gene', text: entry.slice(2) };
  return { entry, kind: 'file', path: entry };
}
// What a page or a phone sends back: an entry as the file has it, or { words }, { command } or { file }.
export function entryOf(part) {
  if (typeof part === 'string') return part.trim();
  const { words, command, file } = part || {};
  if (typeof words === 'string') {
    if (!words.trim()) throw bad('Write something, or remove that part.');
    return `"${text(words).trim().replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n').replace(/\t/g, '\\t')}"`;
  }
  if (typeof command === 'string') return `! ${command.trim()}`;
  if (typeof file === 'string') return file.trim();
  throw bad('Each part is a file, words or a command.');
}
export const readDna = (dna) => {
  if (!dna || typeof dna !== 'object' || Array.isArray(dna)) throw bad('Choose a mind to edit.');
  return Object.fromEntries(Object.entries(dna).map(([mind, parts]) => {
    if (!Array.isArray(parts)) throw bad('Give each mind a list of parts.');
    return [mind, parts.map(entryOf)];
  }));
};

export function readFiles(files, { drop = false } = {}) {
  if (files === undefined) return {};
  if (!files || typeof files !== 'object' || Array.isArray(files) || Object.keys(files).length > 200) throw bad('Give the files as { path: text }.');
  return Object.fromEntries(Object.entries(files).map(([rel, body]) => {
    if (rel === OWN) throw bad('Beetle writes prompts/beetle.md itself.');
    if (!FILE.test(rel) || rel.split('/').some((x) => x === '..')) throw bad(`${rel} can’t be written here.`, 'Name it like prompts/tone.md.');
    if (body === null && drop) return [rel, null];
    if (typeof body !== 'string') throw bad(`${rel} needs text.`);
    if (body.length > LONGEST) throw bad(`${rel} is too long.`, `Keep it under ${LONGEST / 1000},000 characters.`);
    if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(body)) throw bad(`${rel} has characters that are not text.`);
    return [rel, text(body)];
  }));
}
export function readGenes(genes) {
  if (!Array.isArray(genes) || genes.length > 64) throw bad('Give the genes as a list.');
  const known = new Set(catalog.builtinGenes().map((g) => g.id));
  return [...new Set(genes.map(String))].map((ref) => {
    if (!GENE.test(ref) || (ref.startsWith('beetle:') && !known.has(ref))) throw bad(`There is no gene ${ref.slice(0, 80)}.`);
    return { ref };
  });
}
export const geneList = () => catalog.builtinGenes().map(({ id, title, description, default: on, content }) => ({ id, title, description, default: on, text: content }));

// Each text file a set of minds is made of, with the minds that read it.
export const readers = (minds) => {
  const out = new Map();
  for (const m of minds) for (const e of m.dna || []) if (partOf(e).kind === 'file') out.set(e, [...(out.get(e) || []), m.name]);
  return out;
};
// prompts/ is what its custodian tells it; memories/ is what it writes down for itself.
export const kindOf = (rel) => (rel.startsWith('memories/') ? 'memory' : 'prompt');

// ---------- a new silicon ----------

const base = async (bid) => {
  const got = await catalog.baseFiles(bid).catch(() => null);
  return got && { files: got.files, template: mainOf(got.files) };
};

// Everything a new silicon is unless its maker says otherwise.
export async function blueprint() {
  const { files, template } = await base(DEFAULT_BASE);
  const minds = isisOf(template).map((i) => ({ name: i.name, model: i.model, dna: i.dna || [] }));
  const used = readers(minds);
  const core = CORE_APPS.map((c) => c.id);
  return {
    base: DEFAULT_BASE,
    minds: minds.map((m) => ({ ...m, dna: m.dna.map(partOf) })),
    files: Object.entries(files).filter(([rel]) => FILE.test(rel) && used.has(rel)).map(([rel, body]) => ({ path: rel, text: body, kind: kindOf(rel), minds: used.get(rel) })),
    genes: geneList(),
    apps: { core, default: [...new Set([...appsOf(template).filter((a) => !core.includes(a)), ...SUGGESTED_APPS])] },
  };
}

// What the maker changed in the advanced form, checked whole before anything is made, so a mistake
// costs nothing: no account, no folder. Answers it as the silicon's record keeps it until its base is
// written (applySetup). `at` in an error's details says which part of the form it is about.
export async function readSetup(carbon, raw) {
  if (raw == null) return null;
  if (typeof raw !== 'object' || Array.isArray(raw)) throw bad('The advanced settings could not be read.');
  const { files: own, template } = await base(DEFAULT_BASE);
  const names = isisOf(template).map((i) => i.name);
  const about = async (at, fn) => {
    try { return await fn(); } catch (e) {
      if (e instanceof HttpError) e.details = { at };
      throw e;
    }
  };
  const out = {};
  if (raw.files !== undefined) out.files = await about('prompts', () => readFiles(raw.files));
  if (raw.genes !== undefined) out.genes = await about('genes', () => readGenes(raw.genes));
  if (raw.apps !== undefined) {
    await about('apps', () => { if (!Array.isArray(raw.apps) || raw.apps.some((a) => !/^[a-z0-9][a-z0-9_-]{1,29}$/.test(String(a)))) throw bad('One of those apps is not an app’s id.'); });
    out.apps = raw.apps.map(String);
  }
  const minds = raw.minds ?? {};
  if (typeof minds !== 'object' || Array.isArray(minds)) throw bad('Give the minds by name.');
  const probe = { owner: carbon, stage: 'setup', fileMode: 'managed', apps: [], omni: { models: [] }, isis: isisOf(template).map((i) => ({ ...i, baseModel: i.model })) };
  for (const [name, m] of Object.entries(minds)) {
    if (!names.includes(name) || !m || typeof m !== 'object') throw bad(`A new silicon has no mind called ${String(name).slice(0, 40)}.`);
    const got = (out.minds ||= {})[name] = {};
    if (m.model) got.model = await about(`${name}.model`, () => knownModel(carbon, m.model));
    if (m.modelOptions) got.modelOptions = await about(`${name}.model`, () => modelOptions(m.modelOptions));
    if (m.dna) got.dna = await about(`${name}.dna`, () => readDna({ [name]: m.dna })[name]);
    await about(got.dna ? `${name}.dna` : `${name}.model`, () => silicons.change(probe, patchOf({ [name]: got })));
    if (got.dna) await about(`${name}.dna`, () => { for (const e of got.dna) if (partOf(e).kind === 'file' && !Object.hasOwn(own, e) && typeof out.files?.[e] !== 'string') throw noFile(e); });
  }
  return Object.keys(out).length ? out : null;
}
export const noFile = (rel) => bad(`There is no file ${rel}.`, 'Write it first, or remove that part.');
const patchOf = (minds) => ({
  models: Object.fromEntries(Object.entries(minds).filter(([, m]) => m.model).map(([n, m]) => [n, m.model])),
  dna: Object.fromEntries(Object.entries(minds).filter(([, m]) => m.dna).map(([n, m]) => [n, m.dna])),
  modelOptions: Object.fromEntries(Object.entries(minds).filter(([, m]) => m.modelOptions).map(([n, m]) => [n, m.modelOptions])),
});
async function knownModel(carbon, want) {
  const model = String(want).trim();
  if (catalog.CATEGORIES.some((c) => c.id === model)) return model;
  const list = (await catalog.models(home.omniHome(carbon))).models;
  if (!list.some((m) => m.address === model)) throw bad('That model is not in your Home any more.', 'Choose another one.');
  return model;
}

// Onto a silicon whose base was just written, once. Its text is written with its other files.
export async function applySetup(spec) {
  const setup = spec.setup;
  if (!setup) return;
  if (setup.genes) spec.genes = setup.genes;
  await silicons.change(spec, { ...(setup.apps ? { apps: setup.apps } : {}), ...patchOf(setup.minds || {}) });
  if (setup.files) spec.prompts = { ...setup.files };
  delete spec.setup;
}

// ---------- one that exists ----------

export const dnaOf = (spec) => Object.fromEntries((spec.isis || []).map((i) => [i.name, i.dna || []]));
const revisionOf = (spec) => crypto.createHash('sha256').update(JSON.stringify([dnaOf(spec), spec.prompts || {}, (spec.genes || []).map((g) => g.ref)])).digest('hex').slice(0, 24);

// Its minds, part by part: what each is made of now, what it began with, and what waits for a deploy.
export async function read(spec) {
  const began = spec.base ? await base(spec.base) : null;
  // What new silicons start with now is what "changed" is measured against; for a base that isn't
  // Beetle's own, the file it was made from.
  const template = (spec.base === DEFAULT_BASE && began?.template) || records.baseText(spec.handle) || began?.template || '';
  const first = new Map(isisOf(template).map((i) => [i.name, i]));
  const minds = (spec.isis || []).map((i) => {
    const dna = i.dna || [];
    const from = first.get(i.name)?.dna || null;
    return {
      name: i.name, model: i.model || '', baseModel: i.baseModel || i.model || '', modelOptions: i.modelOptions || {},
      dna: dna.map(partOf), defaultDna: from && from.map(partOf), changed: !!from && !same(dna, from),
    };
  });
  const used = readers(spec.isis || []);
  const beginning = readers([...first.values()]);
  const here = await silicons.listFiles(spec).catch(() => []);
  const paths = new Set([...used.keys(), ...beginning.keys(), ...Object.keys(spec.prompts || {}), ...here.map((f) => f.path)]);
  const files = await Promise.all([...paths].filter((rel) => FILE.test(rel) && rel !== OWN).map(async (rel) => {
    const now = await silicons.readTextFile(spec, rel).catch(() => null);
    const from = began && Object.hasOwn(began.files, rel) ? began.files[rel] : null;
    const waits = spec.prompts?.[rel];
    const body = waits ?? now ?? '';
    return {
      path: rel, kind: kindOf(rel), minds: used.get(rel) || [], text: body, inUse: now, default: from,
      waits: waits !== undefined && waits !== now, missing: now === null && waits === undefined,
      changed: from !== null && body !== from && (used.has(rel) || now !== null || waits !== undefined),
    };
  }));
  const on = new Set((spec.genes || []).map((g) => g.ref));
  const known = geneList();
  return {
    handle: spec.handle, mode: spec.fileMode, stage: spec.stage, pending: !!spec.pending, revision: revisionOf(spec), entry: spec.entry, minds,
    files: files.sort((a, b) => (b.minds.length > 0) - (a.minds.length > 0) || a.path.localeCompare(b.path)),
    genes: [...known.map((g) => ({ ...g, on: on.has(g.id) })), ...[...on].filter((ref) => !known.some((g) => g.id === ref)).map((ref) => ({ id: ref, title: ref.slice(ref.indexOf(':') + 1), description: '', default: false, on: true }))],
    // What Beetle adds in front of every mind's, or of the one that talks to people. Shown, not edited.
    added: [{ path: OWN, text: (await silicons.readTextFile(spec, OWN).catch(() => null)) ?? '', minds: [spec.entry] }],
    canUndo: waiting(spec) ? { waiting: true } : spec.lastApply ? { at: spec.lastApply.at, by: spec.lastApply.by } : null,
  };
}

// Any of { dna: { mind: parts }, files: { path: text, or null to drop what waits }, genes }. Checked
// whole, then saved whole. `revision`, from read(), refuses to write over what another window saved.
export async function change(spec, body) {
  if (spec.fileMode === 'manual') throw bad('This silicon’s file is written by hand.', 'Change it there.');
  const dna = body.dna === undefined ? null : readDna(body.dna);
  const files = readFiles(body.files, { drop: true });
  const genes = body.genes === undefined ? null : readGenes(body.genes);
  const patch = dna ? { dna } : {};
  await silicons.change(structuredClone(spec), patch);
  if (dna) {
    const agent = await sandbox.agent(spec.owner);
    const waiting = { ...spec.prompts, ...files };
    const had = new Set(Object.values(dnaOf(spec)).flat());
    for (const e of new Set(Object.values(dna).flat())) {
      if (partOf(e).kind !== 'file' || had.has(e) || typeof waiting[e] === 'string') continue;
      if (await agent.exists(path.join(silicons.homeOf(spec.handle), e)).catch(() => false)) continue;
      // A file new silicons start with and this one was made before: it gets that text with the part.
      const text = spec.base ? (await base(spec.base))?.files[e] : undefined;
      if (typeof text !== 'string' || !FILE.test(e)) throw noFile(e);
      files[e] = text;
    }
  }
  const inUse = {};
  for (const rel of Object.keys(files)) inUse[rel] = files[rel] === null ? null : await silicons.readTextFile(spec, rel).catch(() => null);
  // Onto the record as it is now: reading its folder took a moment.
  const cur = silicons.load(spec.handle);
  if (body.revision !== undefined && body.revision !== revisionOf(cur)) throw new HttpError(409, 'changed', 'These were changed in another window.', 'Look at them again before saving.');
  const before = silicons.settingsOf(cur);
  await silicons.change(cur, patch);
  const prompts = { ...cur.prompts };
  for (const [rel, body2] of Object.entries(files)) {
    if (body2 === null || body2 === inUse[rel]) delete prompts[rel];      // the same as what it has: nothing waits
    else prompts[rel] = body2;
  }
  cur.prompts = Object.keys(prompts).length ? prompts : undefined;
  if (genes) cur.genes = genes;
  silicons.changed(cur, before);
  return silicons.save(cur);
}

// Text or DNA that no deploy has taken yet.
const waiting = (spec) => !!spec.prompts || !!(spec.pending && spec.deployedDna && !same(spec.deployedDna, dnaOf(spec)));

// Before a deploy: what waits is dropped. After one: what that deploy replaced waits again.
export async function undo(spec) {
  if (spec.fileMode === 'manual') throw bad('This silicon’s file is written by hand.');
  if (waiting(spec)) {
    const before = silicons.settingsOf(spec);
    const dna = spec.deployedDna || dnaOf(spec);
    for (const i of spec.isis) if (dna[i.name]) i.dna = dna[i.name];
    delete spec.prompts;
    silicons.changed(spec, before);
    return silicons.save(spec);
  }
  const last = spec.lastApply;
  if (!last) throw new HttpError(409, 'nothing', 'There is nothing to undo.');
  const files = Object.fromEntries(Object.entries(last.files).filter(([, body]) => typeof body === 'string'));
  if (last.before) spec.lastApply = last.before; else delete spec.lastApply;
  // Its custodian wants its text and not the new default (default-dna.js): the next one leaves it alone.
  if (last.by === 'default') {
    spec.keeps = { ...spec.keeps, ...Object.fromEntries(Object.entries(files).map(([rel, body]) => [rel, digest(body)])), ...Object.fromEntries(Object.keys(last.lists || {}).map((n) => [listKey(n), listDigest(last.dna[n])])) };
  }
  silicons.save(spec);
  return change(silicons.load(spec.handle), { dna: last.dna, files });
}

// ---------- a deploy ----------

// The text that waits, into its folder. `write` and `read` are its Home's agent's. Answers what each
// file held before, for undo; the record forgets what was written (settled).
export async function writeWaiting(spec, { read: get, write }) {
  const was = {};
  for (const [rel, body] of Object.entries(spec.prompts || {})) {
    if (!FILE.test(rel) || rel === OWN) continue;
    was[rel] = await get(rel);
    await write(rel, body);
  }
  return was;
}
export function settled(cur, written, was) {
  for (const [rel, body] of Object.entries(written)) if (cur.prompts?.[rel] === body) delete cur.prompts[rel];
  if (cur.prompts && !Object.keys(cur.prompts).length) delete cur.prompts;
  if (Object.keys(was).length) cur.replaced = { ...was, ...cur.replaced };
}
// Once it runs: what its minds were made of until now is what undo brings back. The first start has
// nothing before it.
export function deployed(cur, spec) {
  const dna = dnaOf(spec);
  const old = cur.deployedDna || dna;
  if (cur.deployedAt && (cur.replaced || !same(old, dna))) cur.lastApply = { at: new Date().toISOString(), dna: old, files: cur.replaced || {} };
  delete cur.replaced;
  cur.deployedDna = dna;
}

// ---------- who follows the Home ----------

// Each silicon of a carbon and what its minds think with: a kind of work the Home decides ("fast"), or
// a model or setting of its own. So a change in the Home can say whom it reaches before it is made.
export function followers(carbon) {
  const kinds = new Set(catalog.CATEGORIES.map((c) => c.id));
  return silicons.all().filter((s) => s.owner === carbon).map((s) => ({
    handle: s.handle, id: s.id, displayName: s.displayName, ...silicons.faceOf(s), stage: s.stage, pending: !!s.pending,
    minds: (s.isis || []).map((i) => {
      const kind = kinds.has(i.model) ? i.model : null;
      const options = i.modelOptions || {};
      return { name: i.name, kind: kind || (kinds.has(i.baseModel) ? i.baseModel : null), model: i.model || '', options, follows: !!kind && !Object.keys(options).length };
    }),
  }));
}
