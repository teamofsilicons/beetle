// A silicon on this host: its settings (the spec), its folder, and the files made from them.
//
//   data/records/silicons/<handle>/        Beetle's record of it: settings, key, login, base file
//                                          (records.js). Nothing in a Home can reach it.
//   data/homes/<carbon>/silicons/<handle>/ its folder, in its carbon's Home (spec.dir; one made
//                                          before Homes stays in data/silicons/<handle>)
//     <handle>.silicon          what the interpreter runs
//     prompts/  genes/          its prompt files; genes/ holds the genes written for it
//     .registry/g/<name>.md     genes taken from the registry (the interpreter reads g:name here)
//     .beetle/interface.json    the login the beetle-interface app signs in with: the silicon's own
//     .silicon/                 the interpreter's own state: sessions, history, app sign-ins
//
// The folder is the Home's: the silicon and its models can change anything in it. Beetle reads
// and writes it only through the Home's agent (sandbox.js), as the Home, and relies on nothing
// it finds there.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { config, CORE_APPS, SUGGESTED_APPS, HOST_APPS, DEFAULT_BASE, pathEnv } from './config.js';
import { compose, composeFromBase, isisOf, beetlePrompt, fromSiliconYaml, appsLine, appsOf, oneEntry } from './compose.js';
import * as home from './home.js';
import * as catalog from './catalog.js';
import { modelOptions, nativeLevels } from './model-options.js';
import * as minds from './minds.js';
import * as records from './records.js';
import * as sandbox from './sandbox.js';
import { HttpError, bad, id, inside, notFound, now, realPhoto, rmrf, run } from './util.js';

export const siliconsDir = path.join(config.dataDir, 'silicons');
fs.mkdirSync(siliconsDir, { recursive: true, mode: 0o700 });

const HANDLE = /^[a-z0-9][a-z0-9_-]{1,28}[a-z0-9]$/;
// Its folder, where its record says: in its Home, or data/silicons/<handle> for one made before Homes.
export function homeOf(handle) {
  const dir = records.spec(handle)?.dir;
  const ok = typeof dir === 'string' && (dir === path.join('silicons', handle) || /^homes\/[\w][\w.-]{0,79}\/silicons\/[a-z0-9][a-z0-9_-]{1,28}[a-z0-9]$/.test(dir)) && path.basename(dir) === handle;
  return path.join(config.dataDir, ok ? dir : path.join('silicons', handle));
}
export const fileOf = (handle) => path.join(homeOf(handle), `${handle}.silicon`);
// Beetle's own prompt for a silicon: who it is, and how Beetle, DM, Ring and the phone reach it.
const promptOf = (handle) => path.join(homeOf(handle), 'prompts', 'beetle.md');
export const promptFor = (spec) => beetlePrompt(spec, { cli: path.join(config.binDir, 'beetle-interface'), ...(config.publicUrl ? { site: config.publicUrl } : {}) });
export const anonMode = () => config.dev;                  // dev mode has no accounts, so files say `id = anon`
const homeFor = (spec) => sandbox.agent(spec.owner);

const DEFAULT_MODELS = [
  { name: 'opus', address: 'claude/opus', provider: 'claude' },
  { name: 'sonnet', address: 'claude/sonnet', provider: 'claude' },
  { name: 'fable', address: 'claude/fable', provider: 'claude' },
  { name: 'astra', address: 'gpt/astra', provider: 'codex' },
  { name: 'neon', address: 'gemini/neon', provider: 'agy' },
];

export function exists(handle) {
  return HANDLE.test(handle) && records.has(handle);
}

export function load(handle) {
  if (!HANDLE.test(handle)) throw notFound('No such silicon.');
  const spec = records.spec(handle);
  if (!spec || typeof spec !== 'object') throw notFound(`si:${handle} is not on this host.`);
  if (spec.omni) spec.omni.mode = 'home';       // accounts live in the carbon's Home, not in the silicon
  // Older records did not keep a copy of each mind's DNA. Read it from the base once so the
  // settings page can show and edit the effective list without changing those records on read.
  if (spec.fileMode === 'managed' && spec.base && spec.isis?.length) {
    const base = isisOf(records.baseText(handle));
    const byName = new Map(base.map((i) => [i.name, i.dna]));
    // A list read past its end by an earlier Beetle holds the line after it too ("…]  talks_to = [advisor").
    const whole = (dna) => Array.isArray(dna) && !dna.some((x) => /\]\s+[a-z_]\w*\s*=\s*\[/.test(x));
    spec.isis = spec.isis.map((i) => whole(i.dna) ? i : { ...i, dna: byName.get(i.name) || [] });
  }
  spec.pfp = realPhoto(spec.pfp);               // Iris's default picture is no photo: it is drawn (faceOf)
  return spec;
}

export function save(spec) {
  spec.updatedAt = now();
  // Never written back into being: a request that waited on another service while it was removed.
  if (!records.saveSpec(spec)) throw notFound(`si:${spec.handle} is no longer here.`);
  return spec;
}

export function all() {
  // One whose settings can't be read is left out, not everyone's list.
  return records.handles().map((h) => { try { return load(h); } catch { return null; } }).filter(Boolean);
}

export function mine(session) {
  return all().filter((s) => s.owner === session.account.id);
}

export function owned(session, handle) {
  const spec = load(handle);
  if (spec.owner !== session.account.id) throw new HttpError(403, 'not_custodian', `You are not the custodian of ${spec.id}.`);
  return spec;
}

// A silicon someone was invited to: they may talk to it and call it, and nothing else.
// spec.guests is a list of carbon ids; routes-social.js (sharing) adds and removes them.
export const isGuest = (spec, session) => (spec.guests || []).includes(session.account.id);
export function reachable(session, handle) {
  const spec = load(handle);
  if (spec.owner !== session.account.id && !isGuest(spec, session)) throw new HttpError(403, 'not_invited', `You have not been invited to ${spec.id}.`);
  return spec;
}
export function shared(session) {
  return all().filter((s) => s.owner !== session.account.id && isGuest(s, session));
}
export const roleOf = (spec, session) => (spec.owner === session.account.id ? 'custodian' : 'guest');

// ---------- the beetle-interface app's sign-in ----------

// Found by Beetle's own copy of each login, never by what is in a silicon's folder.
let tokenIndex = null;
export function byInterfaceToken(token) {
  if (!tokenIndex) {
    tokenIndex = new Map();
    for (const handle of records.handles()) {
      const t = records.login(handle)?.token;
      if (typeof t === 'string' && t) tokenIndex.set(t, handle);
    }
  }
  const handle = tokenIndex.get(token);
  return handle && exists(handle) ? load(handle) : null;
}

// Where a silicon's beetle-interface app reaches Beetle. Inside a walled Home, 127.0.0.1 is the
// Home's own, so it goes to Beetle's public address like everyone else.
export const interfaceUrl = () => (config.isolate ? config.publicUrl : `http://127.0.0.1:${config.port}`);

// A deployed silicon's login, written again when it names another address than Beetle's now (one
// from before walls between Homes, or from before the public address changed).
export async function refreshLogin(spec) {
  if (spec.stage !== 'deployed' || records.login(spec.handle)?.url === interfaceUrl()) return false;
  await writeInterfaceLogin(spec, interfaceUrl());
  return true;
}

async function writeInterfaceLogin(spec, serverUrl) {
  const have = records.login(spec.handle);
  const login = { silicon: spec.id, handle: spec.handle, carbon: spec.owner, url: serverUrl, token: have?.token || `bif_${id(24)}` };
  // The silicon's own copies, where the app looks: its folder, and the SILICON_HOME the interpreter
  // runs its apps with. Beetle's own copy is saved after them, so a login its Home did not get is
  // written again at the next start (refreshLogin goes by Beetle's copy).
  const a = await homeFor(spec);
  const safe = (anonMode() ? 'anon' : spec.id).replace(/[^\w.-]/g, '_');
  const text = JSON.stringify(login, null, 1);
  await a.write(path.join(homeOf(spec.handle), '.beetle', 'interface.json'), text, 0o600);
  await a.write(path.join(homeOf(spec.handle), '.silicon', safe, 'home', '.beetle', 'interface.json'), text, 0o600);
  records.saveLogin(spec.handle, login);
  tokenIndex = null;
  return login;
}

// ---------- creating ----------

// The models people can switch a chat to: what the carbon's Home can run right now, under short
// names. With nothing connected yet it is the usual ones, so the file still reads well.
export async function defaultModels(owner) {
  const known = await catalog.models(owner ? home.omniHome(owner) : undefined).catch(() => null);
  if (!known?.catalog) return DEFAULT_MODELS.map((m) => ({ ...m }));
  const out = [];
  for (const m of known.models) {
    if (out.length >= 12) break;
    let name = /^[A-Za-z_]\w*(-\w+)*$/.test(m.name) ? m.name : 'model';
    for (let n = 2; out.some((x) => x.name === name) || name === 'default'; n += 1) name = `${m.name}-${n}`;
    if (!out.some((x) => x.address === m.address)) out.push({ name, address: m.address, provider: m.provider });
  }
  return out.length ? out : DEFAULT_MODELS.map((m) => ({ ...m }));
}

// How a silicon is shown: its photo, or the seed its creature is drawn from. One made here has a
// creature Beetle picked (its seed), which is also its photo on its account: every other app shows
// that picture, and Beetle's pages and app draw the same creature themselves. With neither, it is
// drawn from its uuid, as Silicon Accounts draws it.
export const faceOf = (spec) => (spec.pfpMade && spec.pfpSeed ? { pfp: null, seed: spec.pfpSeed } : { pfp: spec.pfp || null, seed: null });

// `photo`: the creature painted for it ({ pfp, pfpFile, pfpSynced }, index.js), from `pfpSeed`.
// `setup`: what its maker changed in the advanced form (minds.readSetup), applied once its base is written.
export function draft({ handle, account, silicon, description, displayName, models, pfpSeed, photo, setup }) {
  if (exists(handle)) throw new HttpError(409, 'exists', `si:${handle} is already on this host.`);
  const spec = {
    version: 1,
    handle,
    id: `si:${handle}`,
    // Its folder, in its carbon's Home. Made by the first file written into it.
    dir: path.join('homes', records.safe(account.id), 'silicons', handle),
    uuid: silicon.uuid,
    displayName: displayName || silicon.display_name || handle,
    description: description || '',
    // Its picture. One made here has its creature, painted into a file of Beetle's. One brought here
    // keeps Accounts' address, which is never a file of Beetle's (no pfpOwn or pfpFile): its custodian
    // can set it to any address, even another silicon's photo here.
    pfp: photo ? photo.pfp : realPhoto(silicon.pfp_url),
    ...(photo ? { pfpOwn: true, pfpFile: photo.pfpFile, pfpSynced: photo.pfpSynced !== false, pfpMade: true, seedDrawn: true } : {}),
    pfpSeed: pfpSeed || null,       // the creature it was made with, which taking a photo away brings back
    owner: account.id,
    ownerUuid: account.uuid,
    createdAt: now(),
    stage: 'setup',                 // setup -> deployed
    desired: 'paused',
    base: null,
    entry: 'main',
    isis: [],
    genes: catalog.builtinGenes().filter((g) => g.default).map((g) => ({ ref: g.id })),
    apps: [...SUGGESTED_APPS],
    omni: { mode: 'home', models: (models?.length ? models : DEFAULT_MODELS).map((m) => ({ ...m })), default: (models?.length ? models : DEFAULT_MODELS)[0].name },
    stream: true,
    fileMode: 'managed',
    ...(setup ? { setup } : {}),
  };
  spec.updatedAt = now();
  records.saveSpec(spec, { create: true });
  return spec;
}

export function storeKey(handle, stk) {
  if (stk) records.saveKey(handle, stk);
}

export function keyOf(handle) {
  return records.key(handle);
}

// ---------- settings ----------

// Everything a deploy puts into its files, as one text to compare. A running silicon keeps what it
// started with, so a change waits (`pending`) until the next deploy, or until it is changed back.
export const settingsOf = (spec) => JSON.stringify([spec.displayName, spec.description, spec.apps, spec.isis, spec.stream, spec.genes, spec.prompts || {}]);
const digest = (settings) => crypto.createHash('sha256').update(settings).digest('hex');
export const digestOf = (spec) => digest(settingsOf(spec));
export function changed(spec, before) {
  if (spec.stage !== 'deployed' || before === settingsOf(spec)) return;
  if (!spec.deployedAs && !spec.pending) spec.deployedAs = digest(before);       // deployed before Beetle kept this, and nothing waited
  spec.pending = spec.deployedAs !== digestOf(spec);
}

// What settings may change: its name, what it is for, its apps, each mind's DNA and model.
export const update = async (spec, patch) => save(await change(spec, patch));
export async function change(spec, patch) {
  const before = settingsOf(spec);
  if (typeof patch.displayName === 'string' && patch.displayName.trim()) spec.displayName = patch.displayName.trim().slice(0, 60);
  if (typeof patch.description === 'string') spec.description = patch.description.trim().slice(0, 400);
  if (typeof patch.stream === 'boolean') spec.stream = patch.stream;
  if (Array.isArray(patch.apps)) {
    spec.apps = [...new Set(patch.apps.map(String).filter((a) => /^[a-z0-9][a-z0-9_-]{1,29}$/.test(a)))]
      .filter((a) => !CORE_APPS.some((c) => c.id === a));
    spec.appsPicked = true;                 // its base, applied later, adds none of its own back
    if (spec.setup) delete spec.setup.apps; // picked again since the form it was made with
  }
  // { isi name: model }. A model is a kind of work omni picks for ("fast"), or one model on one
  // account ("claude/opus"). Empty puts the isi back on what its base gave it.
  if (patch.models && typeof patch.models === 'object') {
    for (const isi of spec.isis || []) {
      if (!Object.hasOwn(patch.models, isi.name)) continue;
      const want = String(patch.models[isi.name] || '').trim();
      if (want && !/^[A-Za-z_][\w.-]*(\/[\w.\-:@<>=*[\]]+)*$/.test(want)) throw bad('That is not a model Beetle can set.');
      const model = want || isi.baseModel || '';
      if (isi.model !== model || !want) delete isi.modelOptions;
      isi.model = model;
    }
  }
  if (patch.dna !== undefined) {
    if (!patch.dna || typeof patch.dna !== 'object' || Array.isArray(patch.dna)) throw bad('Choose a mind to edit.');
    if (spec.fileMode === 'manual') throw bad('A hand-written silicon file cannot edit DNA here.');
    // What it runs on now, which undoing an edit goes back to (minds.undo).
    if (spec.stage === 'deployed' && !spec.pending) spec.deployedDna = Object.fromEntries((spec.isis || []).map((i) => [i.name, i.dna || []]));
    for (const [name, items] of Object.entries(patch.dna)) {
      const isi = (spec.isis || []).find((i) => i.name === name);
      if (!isi) throw bad('Choose a mind to edit.');
      if (!Array.isArray(items) || items.length > 64 || items.some((item) => typeof item !== 'string')) throw bad('Give a mind up to 64 DNA entries.');
      const clean = items.map((item) => item.trim());
      if (clean.some((item) => !item || item.length > 4000 || /[\u0000-\u001f\u007f]/.test(item))) throw bad('Each part is one line, up to 4000 characters.', 'Put longer text in a file of its own.');
      const path = (item) => /^[A-Za-z_][\w.-]*(?:\/[\w.-]+)+$/.test(item) && !item.split('/').some((part) => part === '.' || part === '..');
      if (clean.some((item) => !path(item) && !/^g:[\w.-]+$/.test(item) && !/^!\s+\S/.test(item) && !/^(?:"(?:[^"\\]|\\.)*"|'[^']*')$/.test(item))) {
        throw bad('DNA entries must be file paths, quoted instructions, or commands starting with !.');
      }
      if (new Set(clean).size !== clean.length) throw bad('The same part is there twice.');
      if (clean.some((item) => !oneEntry(item))) throw bad('That command would end its line early.', 'Put commas, brackets and # inside quotes.');
      isi.dna = clean;
    }
  }
  if (patch.modelOptions !== undefined) {
    const edits = patch.modelOptions;
    if (!edits || typeof edits !== 'object' || Array.isArray(edits)
        || Object.keys(edits).some((name) => !spec.isis?.some((i) => i.name === name))) throw bad('Choose a mind to configure.');
    for (const isi of spec.isis || []) {
      if (!Object.hasOwn(edits, isi.name)) continue;
      const prefs = modelOptions(edits[isi.name]);
      if (nativeLevels.includes(prefs.effort)) {
        const address = spec.omni?.models?.length
          ? spec.omni.models.find((x) => x.name === (isi.model || spec.omni.default))?.address : isi.model;
        const catalogNow = await catalog.models(home.omniHome(spec.owner));
        if (!catalogNow.models.some((m) => m.address === address && m.efforts?.includes(prefs.effort))) {
          throw bad('Pin a model that supports this thinking level.');
        }
      }
      if (Object.keys(prefs).length) isi.modelOptions = prefs;
      else delete isi.modelOptions;
    }
  }
  changed(spec, before);
  return spec;
}

// Brings a base silicon's isis and prompt files in. Files the base doesn't have are left alone.
export async function applyBase(spec, baseId) {
  const home = homeOf(spec.handle);
  const a = await homeFor(spec);
  let files = null;
  let meta = {};
  if (baseId.startsWith('s:')) {
    files = await downloadStarter(baseId) || (await catalog.baseFiles(baseId))?.files;
    if (!files) throw new HttpError(502, 'base_unavailable', `Could not get ${baseId} from the registry.`, 'Try again, or start from a built-in base.');
    const main = Object.keys(files).find((f) => /^[^/]+\.silicon$/.test(f));
    const yaml = files['silicon.yaml'];
    if (!main && !yaml) throw bad(`${baseId} has no silicon file to start from.`);
    if (yaml) {
      const got = fromSiliconYaml(yaml);
      if (!got.isis.length) throw bad(`${baseId} describes no isis Beetle can use.`);
      meta = { isis: got.isis, apps: got.apps };
    } else {
      meta = { rawFile: files[main] };
    }
  } else {
    const got = await catalog.baseFiles(baseId);
    if (!got) throw bad(`There is no base ${baseId}.`);
    files = got.files;
    meta = got.meta;
    const main = Object.keys(files).find((f) => /^[^/]+\.silicon$/.test(f));
    if (main) meta = { ...meta, template: files[main] };
  }
  for (const [rel, content] of Object.entries(files)) {
    const target = path.join(home, rel);
    const top = rel.split('/')[0];
    if (!inside(home, target) || top.startsWith('.') || /^(silicon\.yaml|README\.md|LICENSE)$/i.test(rel) || /\.silicon$/.test(rel)) continue;
    // A Home may already have this silicon's prompts and memories, including Classic's diary.
    if (!spec.base && await a.exists(target)) continue;
    await a.write(target, content);
  }
  spec.base = baseId;
  records.saveBase(spec.handle, null);
  if (meta.template) {                                    // a base with its own file: Beetle fills it in
    records.saveBase(spec.handle, meta.template);
    spec.isis = isisOf(meta.template).map((i) => ({ name: i.name, model: i.model, baseModel: i.model, dna: i.dna || [] }));
    spec.entry = spec.isis.some((i) => i.name === 'intuit') ? 'intuit' : spec.isis[0]?.name || 'main';
    spec.oneSession = /session\s*=\s*"main"/.test(meta.template);     // it answers every DM in one session
    // Only a base with a models: block has a list of models to switch a chat between. Without one,
    // each mind names a kind of work and omni picks, so there is nothing for a chat to choose.
    spec.modelList = /^models:\s*$/m.test(meta.template);
    if (!spec.modelList) spec.omni = { ...(spec.omni || {}), mode: 'home', models: [], default: '' };
    // The apps its prompts are written around come with it, on top of the ones every silicon gets.
    // Apps its carbon already picked stay as picked: one they took off doesn't come back.
    spec.baseApps = appsOf(meta.template).filter((a) => !CORE_APPS.some((c) => c.id === a));
    if (!spec.appsPicked) spec.apps = [...new Set([...spec.baseApps, ...(spec.apps || [])])];
    spec.fileMode = 'managed';
    return spec;
  }
  if (meta.rawFile) {                                     // a base that is already a .silicon file: keep it as written
    await a.write(fileOf(spec.handle), meta.rawFile.replace(/^id\s*=.*$/m, `id = ${JSON.stringify(spec.id)}`));
    spec.fileMode = 'manual';
    spec.isis = [];
  } else {
    spec.isis = (meta.isis || [{ name: 'main', dna: [] }]).map((i) => ({ name: i.name, model: i.model || '', dna: i.dna || [], talks_to: i.talks_to || [], apps: [], heartbeat: i.heartbeat || null }));
    spec.entry = meta.entry && spec.isis.some((i) => i.name === meta.entry) ? meta.entry : spec.isis[0].name;
    spec.fileMode = 'managed';
  }
  if (meta.apps?.length && !spec.appsPicked) spec.apps = [...new Set([...(spec.apps || []), ...meta.apps])].filter((a) => !CORE_APPS.some((c) => c.id === a));
  if (meta.description && !spec.description) spec.description = meta.description;
  return spec;
}

// `starter download` runs the starter's own recipe, so its files come out the way its author meant.
// A recipe is someone else's code, so with walls between Homes it is never run as Beetle: the
// registry's files are used instead (catalog.baseFiles).
async function downloadStarter(baseId) {
  if (sandbox.isolated) return null;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-starter-'));
  const dir = path.join(tmp, 'out');
  try {
    const r = await run('starter', ['download', `s.${baseId.slice(2)}`, '--dir', dir, '--defaults'], { cwd: tmp, timeout: 120000 });
    if (!r.ok || !fs.existsSync(dir)) return null;
    const out = {};
    const walk = (d, rel = '') => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        if (e.name === '.git' || e.name === '.starterbase' || e.name === 'node_modules') continue;
        const full = path.join(d, e.name);
        if (e.isDirectory()) walk(full, `${rel}${e.name}/`);
        else if (e.isFile() && fs.statSync(full).size < 400000) out[rel + e.name] = fs.readFileSync(full, 'utf8');
      }
    };
    walk(dir);
    return Object.keys(out).length ? out : null;
  } finally {
    rmrf(tmp);
  }
}

const geneFile = (handle, name) => path.join(homeOf(handle), 'genes', `${name}.md`);

// ---------- making the files ----------

// Writes everything the interpreter needs from the spec. Answers what was written and any genes
// that could not be fetched. The .silicon file itself is only rewritten while it is managed.
export async function materialize(spec, { serverUrl }) {
  const home = homeOf(spec.handle);
  const a = await homeFor(spec);
  const missing = [];
  const geneRefs = [];
  for (const g of spec.genes || []) {
    const [kind, name] = [g.ref.slice(0, g.ref.indexOf(':')), g.ref.slice(g.ref.indexOf(':') + 1)];
    if (kind === 'custom') {
      if (await a.exists(geneFile(spec.handle, name))) geneRefs.push(`genes/${name}.md`);
      else missing.push(g.ref);
    } else if (kind === 'beetle') {
      const content = await catalog.geneContent(g.ref);
      if (content == null) { missing.push(g.ref); continue; }
      await a.write(geneFile(spec.handle, name), content);
      geneRefs.push(`genes/${name}.md`);
    } else {
      const target = path.join(home, '.registry', 'g', `${name}.md`);
      const content = await catalog.geneContent(g.ref);
      if (content != null) await a.write(target, content);
      if (await a.exists(target)) geneRefs.push(`g:${name}`);
      else missing.push(g.ref);
    }
  }
  const based = !spec.isis?.length && spec.fileMode !== 'manual';
  if (based) await applyBase(spec, DEFAULT_BASE);
  if (spec.setup) { await minds.applySetup(spec); if (!based) save(spec); }
  await a.write(promptOf(spec.handle), promptFor(spec));
  // Text its custodian changed since the last deploy.
  const waiting = { ...spec.prompts };
  const was = await minds.writeWaiting(spec, { read: (rel) => a.read(path.join(home, rel)).catch(() => null), write: (rel, body) => a.write(path.join(home, rel), body) });
  for (const d of ['memories', 'workspace']) await a.mkdir(path.join(home, d));
  await writeInterfaceLogin(spec, serverUrl);
  let text = (await a.read(fileOf(spec.handle))) ?? '';
  if (spec.fileMode !== 'manual' || !text) {
    const template = records.baseText(spec.handle);
    text = template
      ? composeFromBase(template, spec, { coreApps: CORE_APPS, anon: anonMode(), geneRefs })
      : compose(spec, { coreApps: CORE_APPS, anon: anonMode(), geneRefs });
    await a.write(fileOf(spec.handle), text);
    spec.fileMode = 'managed';
  }
  // Saved onto the spec as it is now, which may have changed while the genes were fetched. Only one
  // that just took its base's isis is saved whole.
  minds.settled(spec, waiting, was);
  if (based) save(spec);
  else {
    const cur = load(spec.handle);
    if (cur.fileMode !== spec.fileMode || Object.keys(waiting).length) { cur.fileMode = spec.fileMode; minds.settled(cur, waiting, was); save(cur); }
  }
  return { text, missingGenes: missing };
}

// ---------- the file itself ----------

function interpreterArgs(...args) {
  if (!config.interpreter) throw new HttpError(503, 'no_interpreter', 'Silicon is not installed on this host.', 'Install it: silicon-apps install silicon --yes');
  return [config.interpreter, ...args];
}

const BENIGN = /on ting\.beetle\.\w+: no app in apps sends that/;

// Runs `silicon check` on the saved file, or on `text` (as a file next to it, so its paths resolve).
// It reads the silicon's folder, so it runs in its Home.
export async function check(spec, text) {
  const home = homeOf(spec.handle);
  const a = await homeFor(spec);
  let file = fileOf(spec.handle);
  let temp = null;
  if (typeof text === 'string') {
    temp = path.join(home, `.check-${id(6)}.silicon`);
    await a.write(temp, text);
    file = temp;
  }
  try {
    const r = await a.run([sandbox.isolated ? config.sandboxPython : config.python, ...interpreterArgs('check', file)], { cwd: home, timeout: 20000 });
    const issues = [];
    let summary = '';
    const lines = `${r.stdout}\n${r.stderr}`.split('\n');
    for (let i = 0; i < lines.length; i += 1) {
      const m = /^(.*?):(\d+)\s+(error|warning):\s+(.*)$/.exec(lines[i]);
      if (m) {
        if (BENIGN.test(m[4])) { if (/^\s{4}\S/.test(lines[i + 1] || '')) i += 1; continue; }
        const issue = { level: m[3], line: Number(m[2]), message: m[4], file: path.basename(m[1]).replace(/^\.check-\w+\.silicon$/, `${spec.handle}.silicon`) };
        if (/^\s{4}\S/.test(lines[i + 1] || '')) { issue.source = lines[i + 1].trim(); i += 1; }
        issues.push(issue);
      } else if (/^(.*?\.silicon):(\d+)\s+(\S.*)$/.test(lines[i])) {      // a line the file could not be read past
        const p = /^(.*?\.silicon):(\d+)\s+(\S.*)$/.exec(lines[i]);
        const issue = { level: 'error', line: Number(p[2]), message: p[3], file: `${spec.handle}.silicon` };
        if (/^\s{4}\S/.test(lines[i + 1] || '')) { issue.source = lines[i + 1].trim(); i += 1; }
        issues.push(issue);
      } else if (/\d+ isis, \d+ apps/.test(lines[i])) {
        summary = lines[i].trim();
      } else if (lines[i].trim() && !summary && !r.ok && !/^\s/.test(lines[i])) {
        issues.push({ level: 'error', line: Number(/line (\d+)/.exec(lines[i])?.[1] || 0), message: lines[i].trim(), file: `${spec.handle}.silicon` });
      }
    }
    const errors = issues.filter((x) => x.level === 'error').length;
    return { ok: errors === 0, errors, issues, summary: summary.replace(/\s+—.*$/, '') };
  } finally {
    if (temp) await a.remove(temp).catch(() => {});
  }
}

// A deployed silicon's file, written again as Beetle starts from what the silicon already has here:
// its base and its genes. So a change in how Beetle writes files (handlers for calls, say) reaches
// silicons deployed before it, with no deploy. Nothing is fetched. A file written by hand is left
// alone, and so is one whose settings wait for a deploy: that deploy applies them. The new file
// replaces the old one only when it checks, as a deploy's would. Answers { written, error }.
export async function refreshFile(spec) {
  if (spec.stage !== 'deployed' || spec.fileMode !== 'managed' || spec.pending || !spec.isis?.length) return { written: false };
  const a = await homeFor(spec);
  const file = fileOf(spec.handle);
  const before = await a.read(file);
  if (before == null) return { written: false };
  // Its genes as its last deploy wrote them, named the way materialize() names them.
  const geneRefs = [];
  for (const g of spec.genes || []) {
    const [kind, name] = [g.ref.slice(0, g.ref.indexOf(':')), g.ref.slice(g.ref.indexOf(':') + 1)];
    if (kind === 'custom' || kind === 'beetle') {
      if (await a.exists(geneFile(spec.handle, name))) geneRefs.push(`genes/${name}.md`);
    } else if (await a.exists(path.join(homeOf(spec.handle), '.registry', 'g', `${name}.md`))) {
      geneRefs.push(`g:${name}`);
    }
  }
  const template = records.baseText(spec.handle);
  const text = template
    ? composeFromBase(template, spec, { coreApps: CORE_APPS, anon: anonMode(), geneRefs })
    : compose(spec, { coreApps: CORE_APPS, anon: anonMode(), geneRefs });
  if (text === before) return { written: false };
  const checked = await check(spec, text);
  if (!checked.ok) {
    const first = checked.issues.find((x) => x.level === 'error');
    return { written: false, error: first ? `line ${first.line}: ${first.message}` : 'it does not check' };
  }
  if ((await a.read(file)) !== before) return { written: false };      // deployed meanwhile: that file stands
  await a.write(file, text);
  return { written: true };
}

// Beetle's prompt (prompts/beetle.md) for a silicon deployed by an older Beetle. Only a deploy writes
// it, so what a newer Beetle tells silicons (a new tool, say) would reach a running one only at its
// next deploy. Written as that deploy would, through its Home's agent. Left alone while settings wait
// for a deploy (its name and description take hold then), and when the file isn't there.
export async function refreshPrompt(spec) {
  if (spec.stage !== 'deployed' || spec.pending) return { written: false };
  const a = await homeFor(spec);
  const file = promptOf(spec.handle);
  const before = await a.read(file);
  const text = promptFor(spec);
  if (before == null || before === text) return { written: false };
  await a.write(file, text);
  return { written: true };
}

export async function readFile(spec) {
  const a = await homeFor(spec);
  return { text: (await a.read(fileOf(spec.handle)).catch(() => null)) ?? '', mode: spec.fileMode, name: `${spec.handle}.silicon` };
}

// Other text files of the silicon the interface may show: its prompts, genes and memories. Each
// folder is walked by its Home's agent; only real folders are gone into, and a link is listed when
// it leads to a plain file.
export async function listFiles(spec) {
  const home = homeOf(spec.handle);
  const a = await homeFor(spec);
  const out = [];
  for (const dir of ['prompts', 'genes', 'memories']) {
    const entries = await a.walk(path.join(home, dir)).catch(() => []);
    for (const e of Array.isArray(entries) ? entries : []) {
      if (!e || typeof e.path !== 'string' || e.entry === 'dir') continue;
      if (!/\.(md|txt|py|silicon|json|yaml)$/.test(e.path)) continue;
      if (e.type === 'file') out.push({ path: `${dir}/${e.path}`, size: Number(e.size) || 0 });
    }
  }
  return out;
}

async function textFile(spec, rel) {
  const home = homeOf(spec.handle);
  const a = await homeFor(spec);
  const target = path.resolve(home, rel);
  // Checked where it really leads, never by how it is written: a link inside prompts/ is followed to
  // wherever it points, and only prompts, genes and memories are opened.
  const base = (await a.realpath(home).catch(() => null)) || home;
  const found = await a.realpath(target).catch(() => null);
  const where = found || path.join(base, path.relative(home, target));      // only to tell 400 from 404
  const shown = path.relative(base, where).split(path.sep).join('/');
  if (!inside(base, where) || !/^(prompts|genes|memories)\//.test(shown) || !/\.(md|txt|py|silicon|json|yaml)$/.test(shown)) throw bad('That file can’t be opened here.');
  // Anything but a plain file is answered 404, as a missing file is.
  const st = found ? await a.stat(found).catch(() => null) : null;
  return st?.type === 'file' ? { a, file: found } : null;
}
export async function readTextFile(spec, rel) {
  const got = await textFile(spec, rel);
  return got ? got.a.read(got.file).catch(() => null) : null;
}

// ---------- apps on the host ----------

async function which(cmd) {
  for (const dir of pathEnv().split(path.delimiter)) {
    if (dir && fs.existsSync(path.join(dir, cmd))) return path.join(dir, cmd);
  }
  return null;
}

// Where a store app is installed for a deploy. Silicon's own apps (HOST_APPS) are shared by every
// Home, so Beetle puts them on the host itself. Any other app goes into the Home of the carbon
// whose silicon uses it: their Home installs it, as its own user inside its sandbox (the store
// runs an app's install script as it installs), and only that Home's silicons find it on their
// PATH. So every custodian picks any app for their own silicon, and nothing one Home installs
// runs for Beetle or for another Home. Without walls between Homes (one person's machine)
// everything goes on the host.
const APP_ID = /^[a-z0-9][a-z0-9_-]{1,29}$/;
const sharedApp = (app) => !sandbox.isolated || HOST_APPS.includes(app);
const homeApp = (spec, app) => path.join(sandbox.homeDirOf(spec.owner), '.apps', 'bin', app);

// Makes sure each app the file names is there for the silicon: on this host, or in its Home.
export async function installApps(spec, log = () => {}) {
  const results = [];
  let a = null;
  for (const app of appsLine(spec, CORE_APPS)) {
    if (await which(app)) { results.push({ app, ok: true, already: true }); continue; }
    if (!APP_ID.test(app)) { results.push({ app, ok: false, error: 'That is not an app’s id.' }); continue; }
    const shared = sharedApp(app);
    const inHome = async () => !!(await a.exists(homeApp(spec, app)).catch(() => false));
    if (!shared) {
      try { a ||= await homeFor(spec); } catch (e) { results.push({ app, ok: false, error: e.message }); continue; }
      if (await inHome()) { results.push({ app, ok: true, already: true }); continue; }
    }
    log(`Installing ${app}…`);
    // In a Home no updater is left running: Beetle updates its apps when it starts, and daily (updates.js).
    const r = shared
      ? await run('silicon-apps', ['install', app, '--yes'], { timeout: 300000 })
      : await a.run(['silicon-apps', 'install', app, '--yes'], { cwd: sandbox.homeDirOf(spec.owner), env: { SILICON_APPS_NO_DAEMON: '1' }, timeout: 300000 });
    const ok = r.ok && (shared ? !!(await which(app)) : await inHome());
    results.push({ app, ok, where: shared ? 'host' : 'home', error: ok ? undefined : (r.missing ? 'Silicon Apps is not installed on this host.' : (r.stderr || r.stdout).split('\n').filter(Boolean).pop() || 'It gave no reason.') });
  }
  return results;
}

// Taken off this host into its trash: the silicon's folder, Beetle's record of it, then what Beetle
// kept about it beside it (its chats, and each carbon's look for them), so a silicon made later with
// the same id starts clean.
export async function trash(spec) {
  const name = `${spec.handle}-${Date.now()}`;
  const into = path.join(config.dataDir, 'trash', name);
  const dir = homeOf(spec.handle);
  const a = await homeFor(spec).catch(() => null);
  // Its Ting session here is ended first, inside its Home (its hooks were detached as it stopped),
  // for ten seconds at most: removing it never waits longer on Ting.
  const apps = path.join(dir, '.silicon', String(spec.id).replace(/[^\w.-]/g, '_'), 'home');
  if (a && !anonMode() && await a.exists(path.join(apps, '.ting', 'session.json')).catch(() => false)) {
    await a.run(['ting', 'logout', '--json'], { env: { SILICON_HOME: apps }, timeout: 10000 });
  }
  if (!a || await a.exists(dir).catch(() => true)) await sandbox.trash(spec.owner, dir, name);
  records.trash(spec.handle, into);
  tokenIndex = null;
  vacate(spec.handle, into);
}
// What Beetle keeps about a silicon beside its folder goes to the trash: at its removal, and again
// before one is made with its id (left by a removal from before this was done, or written after one).
export function vacate(handle, into = path.join(config.dataDir, 'trash', `${handle}-${Date.now()}`)) {
  for (const part of ['chats', 'custom']) {
    const from = path.join(config.dataDir, part, handle);
    if (!fs.existsSync(from)) continue;
    try { fs.mkdirSync(path.dirname(into), { recursive: true, mode: 0o700 }); fs.renameSync(from, `${into}-${part}`); } catch (e) {
      console.error(`si:${handle}: its ${part} stay where they were (${e.code || e.message}).`);
    }
  }
}

// What the browser may know about a silicon. Never its key.
export function view(spec, status, session) {
  // What its minds are made of has a page of its own (minds.read): whole prompts are not sent with every list.
  const { ownerUuid, guests, prompts, setup, replaced, lastApply, deployedDna, deployedAs, keeps, ...rest } = spec;
  const role = session ? roleOf(spec, session) : 'custodian';
  if (role === 'guest') {                                  // a guest sees who it is and whether it is there
    const { handle, id, uuid, displayName, description, owner, stage } = spec;
    return { handle, id, uuid, displayName, description, ...faceOf(spec), owner, stage, role, status: { state: status.state, since: status.since, doing: status.doing || null, activityUrl: status.activityUrl || '', busy: [], models: {}, usable: [] }, omni: { models: [], default: '' } };
  }
  const { dir, walled, ...shown } = rest;                  // where its folder is on this host is Beetle's business
  return { ...shown, ...faceOf(spec), guests: guests || [], role, hasKey: !!keyOf(spec.handle) || anonMode(), coreApps: CORE_APPS.map((c) => c.id), status };
}

export { HANDLE };
