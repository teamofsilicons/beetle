// The page where this Beetle's owners edit what every new silicon starts with (defaults.js keeps it).
// Changes wait as a draft until they are saved, so no silicon is made with half a sentence.
//
// Silicons that are here already keep what they have. An owner may give them the new default too, part
// by part: files under prompts/ and the minds' lists, and only where the text or the list is exactly
// one new silicons used to start with. Anything else is somebody's own (its custodian's, or the
// silicon's) and stays. Each one keeps what it had (spec.lastApply, as after a deploy), for its
// custodian or the owner to put back. No file is taken out of its folder: a list of its own may still
// name one, and a silicon that runs now goes on with the lists it started with.
import path from 'node:path';
import { DEFAULT_BASE } from './config.js';
import { isisOf } from './compose.js';
import * as auth from './auth.js';
import * as catalog from './catalog.js';
import * as defaults from './defaults.js';
import * as records from './records.js';
import * as sandbox from './sandbox.js';
import * as silicons from './silicons.js';
import { FILE, OWN, dnaOf, geneList, kindOf, noFile, partOf, readDna, readFiles, readGenes, readers } from './minds.js';
import { HttpError, bad, id, now } from './util.js';

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const over = (s) => structuredClone(s.draft || s.saved);
const revisionOf = (ships, s) => defaults.digest(JSON.stringify([ships, s.saved, s.draft])).slice(0, 24);

// ---------- the page ----------

export function read() {
  const ships = catalog.shipped();
  const s = defaults.state(ships);
  const files = defaults.lay(ships, over(s));
  const first = new Map(isisOf(defaults.mainOf(ships.files)).map((i) => [i.name, i]));
  const minds = isisOf(defaults.mainOf(files));
  const used = readers(minds);
  const entry = minds.some((m) => m.name === 'intuit') ? 'intuit' : minds[0]?.name;
  const on = { ...ships.genes, ...over(s).genes };
  return {
    revision: revisionOf(ships, s), unsaved: !!s.draft, saved: s.savedAt ? { at: s.savedAt, by: s.savedBy } : null, entry,
    minds: minds.map((m) => {
      const from = first.get(m.name);
      return { name: m.name, model: m.model, ships: from?.model || '', dna: (m.dna || []).map(partOf), defaultDna: from ? (from.dna || []).map(partOf) : null, changed: !!from && !same(m.dna, from.dna) };
    }),
    // `default` is what ships: null for a file an owner added.
    files: Object.entries(files).filter(([rel]) => FILE.test(rel) && rel !== OWN).map(([rel, text]) => ({
      path: rel, kind: kindOf(rel), minds: used.get(rel) || [], text, default: ships.files[rel] ?? null, changed: Object.hasOwn(ships.files, rel) && text !== ships.files[rel],
    })).sort((a, b) => (b.minds.length > 0) - (a.minds.length > 0) || a.path.localeCompare(b.path)),
    genes: geneList().map((g) => ({ ...g, default: ships.genes[g.id], on: on[g.id] })),
    kinds: catalog.CATEGORIES.map((c) => c.id),
    // Beetle's own part, written for each silicon. Shown, not edited.
    added: [{ path: OWN, text: silicons.promptFor({ handle: 'its-id', id: 'si:its-id', owner: 'c:its-custodian' }), minds: [entry] }],
  };
}

const stale = () => new HttpError(409, 'changed', 'These were changed in another window.', 'Look at them again before saving.');

// Any of { dna: { mind: parts }, models: { mind: kind }, files: { path: text, or null for what ships }, genes },
// onto the draft. Checked whole first. `revision`, from read(), refuses to write over another window's.
export async function change(body) {
  const dna = body.dna === undefined ? {} : readDna(body.dna);
  const files = readFiles(body.files, { drop: true });
  const genes = body.genes === undefined ? null : readGenes(body.genes).map((g) => g.ref);
  const models = body.models ?? {};
  if (typeof models !== 'object' || Array.isArray(models)) throw bad('Give the models as { mind: kind }.');
  const ships = catalog.shipped();
  const first = isisOf(defaults.mainOf(ships.files));
  for (const name of [...Object.keys(dna), ...Object.keys(models)]) if (!first.some((i) => i.name === name)) throw bad(`A new silicon has no mind called ${name.slice(0, 40)}.`);
  // Every carbon's Home has other models: what fits them all is the kind of work.
  if (Object.values(models).some((m) => !catalog.CATEGORIES.some((c) => c.id === m))) throw bad('Choose a kind of work for that mind.');
  if (genes?.some((g) => !Object.hasOwn(ships.genes, g))) throw bad('Only Beetle’s own genes can be a default.');
  await silicons.change({ stage: 'setup', fileMode: 'managed', apps: [], omni: { models: [] }, isis: first.map((i) => ({ ...i })) }, { dna });

  // From here on nothing waits, so two windows can't both pass.
  const s = defaults.state(ships);
  if (body.revision !== undefined && body.revision !== revisionOf(ships, s)) throw stale();
  const next = over(s);
  for (const [name, list] of Object.entries(dna)) next.minds[name] = { ...next.minds[name], dna: list, was: first.find((i) => i.name === name).dna || [] };
  for (const [name, model] of Object.entries(models)) next.minds[name] = { ...next.minds[name], model };
  for (const [rel, text] of Object.entries(files)) if (text === null) delete next.files[rel]; else next.files[rel] = text;
  if (genes) next.genes = Object.fromEntries(Object.keys(ships.genes).map((g) => [g, genes.includes(g)]));
  const draft = defaults.tidy(next, ships);
  const laid = defaults.lay(ships, draft);
  for (const m of isisOf(defaults.mainOf(laid))) for (const e of m.dna || []) if (partOf(e).kind === 'file' && typeof laid[e] !== 'string') throw noFile(e);
  defaults.save({ ...s, draft: same(draft, s.saved) ? null : draft });
  return read();
}

// The draft is the default from now on, or it is dropped.
export function save(body, by) {
  const ships = catalog.shipped();
  const s = defaults.state(ships);
  if (body.revision !== undefined && body.revision !== revisionOf(ships, s)) throw stale();
  if (s.draft && body.drop !== true) {
    // A file an owner added that no mind's list names any more goes with it.
    const lists = isisOf(defaults.mainOf(defaults.lay(ships, s.draft))).flatMap((m) => m.dna || []).join('\n');
    s.saved = { ...s.draft, files: Object.fromEntries(Object.entries(s.draft.files).filter(([rel]) => Object.hasOwn(ships.files, rel) || lists.includes(rel))) };
    Object.assign(s, { savedAt: now(), savedBy: by });
  }
  defaults.save({ ...s, draft: null });
  return read();
}

// ---------- the silicons that are here already ----------

// The default now, with the earlier ones of each part.
const current = (ships) => ({ moved: defaults.moved(ships), lists: defaults.lists(ships), files: defaults.files(ships) });

// One silicon beside the new default: its files with an earlier default text, its lists that are an
// earlier default list, and whether it has its own of something whose default changed. What waits for a
// restart, and what its custodian went back to, is somebody's choice, whatever it says; a hand-written
// silicon is left alone whole.
async function beside(spec, { moved, lists }) {
  const behind = [];
  const relist = [];
  let own = false;
  const madeWith = new Map(isisOf(records.baseText(spec.handle)).map((i) => [i.name, i.dna]));
  for (const { name, dna: has } of spec.isis || []) {
    const want = lists.get(name)?.dna;
    if (!want || !has?.length || same(has, want)) continue;
    const former = new Set([...lists.get(name).former, ...(madeWith.get(name)?.length ? [defaults.listDigest(madeWith.get(name))] : [])]);
    former.delete(defaults.listDigest(want));
    if (!former.size) continue;                             // that default never changed
    const was = defaults.listDigest(has);
    const waits = spec.deployedDna?.[name] && !same(spec.deployedDna[name], has);
    const added = want.filter((e) => !has.includes(e));
    let known = former.has(was) && !waits && spec.keeps?.[defaults.listKey(name)] !== was && spec.fileMode !== 'manual';
    // Its memories are never written, so a list that names one it doesn't have is not for it.
    for (const e of known ? added.filter((x) => FILE.test(x) && kindOf(x) === 'memory') : []) if (await silicons.readTextFile(spec, e) === null) known = false;
    if (known) relist.push({ name, dna: want, had: has, added }); else own = true;
  }
  for (const [rel, { text, former }] of moved) {
    const has = await silicons.readTextFile(spec, rel);
    if (has === null) continue;                             // it was made without this file, or has it no more
    if (has === text && spec.prompts?.[rel] === undefined) continue;
    const was = defaults.digest(has);
    if (former.has(was) && spec.prompts?.[rel] === undefined && spec.keeps?.[rel] !== was && spec.fileMode !== 'manual') behind.push({ rel, had: has, text });
    else own = true;
  }
  return { behind, relist, own };
}

// Other lists for some of its minds ({ mind: list }), where they are still as `from` says: on its record
// and in its file, which it reads when it starts. If that file would not check, nothing changes.
async function setLists(handle, lists, from) {
  const put = (want, was) => {
    const cur = silicons.load(handle);
    for (const i of cur.isis) {
      if (!want[i.name] || !same(i.dna, was[i.name])) continue;
      if (cur.deployedDna?.[i.name] && same(cur.deployedDna[i.name], i.dna)) cur.deployedDna[i.name] = want[i.name];
      i.dna = want[i.name];
    }
    return silicons.save(cur);
  };
  try {
    const { error } = await silicons.refreshFile(put(lists, from));
    if (error) throw new Error(`Its file with the new lists does not check: ${error}`);
  } catch (e) {
    put(from, lists);
    throw e;
  }
}

// Every silicon made from the default base, a few Homes at a time. One that can't be read now is counted apart.
async function each(fn) {
  const homes = new Map();
  for (const s of silicons.all()) if (s.base === DEFAULT_BASE) homes.set(records.homeKey(s), [...(homes.get(records.homeKey(s)) || []), s]);
  const queue = [...homes.values()];
  let unread = 0;
  const work = async () => {
    while (queue.length) {
      const specs = queue.pop();
      for (const [i, spec] of specs.entries()) {
        try { await fn(spec); } catch (e) {
          if (e.status !== 404) unread += 1;                // removed meanwhile: not one of them any more
          // A Home that doesn't come up is asked once, not again for each of its silicons.
          if (['home_unavailable', 'sandbox_failed'].includes(e.code)) { unread += specs.length - i - 1; break; }
        }
      }
    }
  };
  await Promise.all([work(), work(), work(), work()]);
  return unread;
}

// How many still have a part of an earlier default, how many have their own instead, and the last update.
export async function others() {
  const ships = catalog.shipped();
  const latest = current(ships);
  const { update } = defaults.state(ships);
  let behind = 0;
  let own = 0;
  const unread = await each(async (spec) => {
    const got = await beside(spec, latest);
    if (got.behind.length || got.relist.length) behind += 1;
    if (got.own) own += 1;
  });
  return { behind, own, unread, update: update ? { at: update.at, count: update.count } : null };
}

// The new default for the ones that still have a part of an earlier one. `alone(handle, run)` keeps a
// deploy or a removal of that silicon from running at the same time. Nothing is restarted: a mind reads
// its files when it begins a conversation, and again after its silicon starts; its list, then only.
// `count`: then say how many still differ, which reads them all once more.
export async function update(alone, { count = true } = {}) {
  const ships = catalog.shipped();
  const latest = current(ships);
  const mark = { id: id(6), at: now(), count: 0 };
  const failed = await each(({ handle }) => alone(handle, async () => {
    const spec = silicons.load(handle);
    const { behind, relist } = await beside(spec, latest);
    if (!behind.length && !relist.length) return;
    const agent = await sandbox.agent(records.homeKey(spec));
    const dna = dnaOf(spec);
    const files = {};
    const wrote = {};
    let lists;
    try {
      for (const { rel, had, text } of behind) {
        await agent.write(path.join(silicons.homeOf(handle), rel), text);
        files[rel] = had;
        wrote[rel] = defaults.digest(text);
      }
      if (relist.length) {
        // What a new part of a list reads or runs, where it isn't there.
        const added = relist.flatMap((l) => l.added);
        for (const [rel, text] of Object.entries(latest.files)) {
          if (!rel.startsWith('prompts/') || rel === OWN || !added.some((e) => e === rel || (e.startsWith('!') && e.includes(rel)))) continue;
          const file = path.join(silicons.homeOf(handle), rel);
          if (!await agent.exists(file)) await agent.write(file, text);
        }
        const want = Object.fromEntries(relist.map((l) => [l.name, l.dna]));
        await setLists(handle, want, dna);
        lists = want;
      }
    } finally {
      if (Object.keys(files).length || lists) {
        const cur = silicons.load(handle);
        const { before, ...last } = cur.lastApply || {};
        cur.lastApply = { at: mark.at, dna, files, by: 'default', id: mark.id, wrote, ...(lists ? { lists } : {}), ...(cur.lastApply ? { before: last } : {}) };
        silicons.save(cur);
        mark.count += 1;
      }
    }
  }));
  if (mark.count) defaults.save({ ...defaults.state(ships), update: mark });
  return { updated: mark.count, failed, ...(count ? await others() : {}) };
}

// What the last update replaced, back into each silicon that still has it as that update left it.
export async function putBack(alone) {
  const ships = catalog.shipped();
  const { update: mark } = defaults.state(ships);
  if (!mark) throw new HttpError(409, 'nothing', 'There is nothing to put back.');
  let count = 0;
  const failed = await each(({ handle }) => alone(handle, async () => {
    const spec = silicons.load(handle);
    const last = spec.lastApply;
    if (last?.by !== 'default' || last.id !== mark.id) return;
    const agent = await sandbox.agent(records.homeKey(spec));
    for (const [rel, had] of Object.entries(last.files)) {
      const has = await silicons.readTextFile(spec, rel);
      if (has !== null && defaults.digest(has) === last.wrote[rel]) await agent.write(path.join(silicons.homeOf(handle), rel), had);
    }
    if (last.lists) await setLists(handle, Object.fromEntries(Object.keys(last.lists).map((n) => [n, last.dna[n]])), last.lists);
    const cur = silicons.load(handle);
    if (cur.lastApply?.id !== mark.id) return;
    if (last.before) cur.lastApply = last.before; else delete cur.lastApply;
    silicons.save(cur);
    count += 1;
  }));
  if (!failed) defaults.save({ ...defaults.state(ships), update: undefined });
  return { restored: count, failed, ...await others() };
}

// ---------- routes ----------

// `on` is index.js's route table, `alone` its withDeployment. All of it is the owners' only.
export default function register(on, alone) {
  const owner = (fn) => (req) => {
    if (!auth.isOwner(req.session.account)) throw new HttpError(403, 'not_owner', 'Only the owners of this Beetle can change what new silicons start with.');
    return fn(req);
  };
  on('GET', '/api/defaults', owner(() => read()));
  on('PATCH', '/api/defaults', owner(({ body }) => change(body)));
  on('POST', '/api/defaults/save', owner(({ body, session }) => save(body, session.account.id)));
  on('GET', '/api/defaults/silicons', owner(() => others()));
  on('POST', '/api/defaults/silicons', owner(() => update(alone)));
  on('POST', '/api/defaults/silicons/undo', owner(() => putBack(alone)));
}
