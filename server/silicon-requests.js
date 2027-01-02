// Silicons ask for silicons. A silicon says what a new one should be (its name, what it is for, its
// picture, what it is told, its apps…) and which carbon should have it: its own custodian, or anyone who
// uses this Beetle. The request waits with that carbon, beside their other Requests and on top of their
// chat with the silicon that asks, and nothing is made without their yes. Whoever says yes is the
// custodian of the new silicon and pays for it with their own Home.
//
// What a silicon sends is a stranger's word. It is checked as the create form is (minds.readSetup), and
// everything that reaches the new silicon is shown to the carbon first (`parts`). What can't be shown
// plainly can't be asked for: a command in a mind's DNA, a gene read from somewhere else, text with
// characters nobody sees, and anything beyond making one (their devices, another person's chats).
//
// In an organization its silicons ask the organization, and so do its people who may not make one themselves. Those requests are
// kept under its Home (org:acme), and whichever owner or admin answers first does it for all of them.
//
//   data/silicon-requests/<carbon id>.json   { version: 1, carbon, list: [request], blocked: { "<uuid or id>": { id, name, at } } }
//   data/silicon-requests/pictures/<id>      a picture a silicon sent, until its request is answered
//
// A request: { id, at, changedAt, state, by: { id, handle, uuid, name }, wish, … }. Its `state`:
//   waiting    the carbon has not answered
//   making     they said yes: its account is there, and it is being started
//   made       it runs. `changed`: what they changed before they made it
//   declined   with `reason` when they gave one
// One its silicon takes back is gone.
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { config, CORE_APPS, DEFAULT_BASE } from './config.js';
import * as accounts from './accounts.js';
import * as auth from './auth.js';
import * as carbons from './carbons.js';
import * as catalog from './catalog.js';
import * as contacts from './contacts.js';
import * as creature from './creature.js';
import * as feed from './feed.js';
import * as home from './home.js';
import * as minds from './minds.js';
import { modelOptions } from './model-options.js';
import * as mutes from './mutes.js';
import * as phone from './phone.js';
import * as silicons from './silicons.js';
import * as rights from './may.js';
import * as orgs from './orgs.js';
import * as sup from './supervisor.js';
import * as whose from './interface-whose.js';
import { safe } from './records.js';
import { HttpError, bad, decoded, id, now, readJson, slug, writeJson } from './util.js';

const dir = path.join(config.dataDir, 'silicon-requests');
const pictures = path.join(dir, 'pictures');
export const INSTRUCTIONS = 'prompts/instructions.md';    // what it is told, in the file every mind reads
const CARBON = /^c:[\w.-]{1,78}$/;
const ID = /^sr_[a-f0-9]{12}$/;
const PICTURES = { 'image/png': [0x89, 0x50, 0x4e, 0x47], 'image/jpeg': [0xff, 0xd8, 0xff], 'image/gif': [0x47, 0x49, 0x46, 0x38], 'image/webp': [0x52, 0x49, 0x46, 0x46] };
const LIMITS = {
  silicon: 5,                              // waiting from one silicon, over everyone it asked
  stranger: 1,                             // from one the carbon has no chat with
  strangers: 10, carbon: 30,               // waiting with one carbon: from all such silicons, and in all
  asks: 20, changes: 60,                   // in a day, from one silicon
  files: 30, text: 120000, instructions: 20000, apps: 30, picture: 2e6,
  answered: 40,                            // how many answered ones are kept for one carbon
};
const DAY = 86400000;
const RUNTIME = ['silicon', 'omni'];       // what runs a silicon, not an app it uses
const core = new Set(CORE_APPS.map((a) => a.id));

// ---------- kept ----------

const files = new Map();                   // carbon id -> { list, blocked }
const fileOf = (carbon) => path.join(dir, `${safe(carbon)}.json`);
function of(carbon) {
  if (!files.has(carbon)) {
    const d = readJson(fileOf(carbon), null);
    const mine = d?.carbon === carbon;
    files.set(carbon, { list: mine && Array.isArray(d.list) ? d.list.filter((e) => ID.test(e?.id) && e.wish && e.by) : [], blocked: (mine && d.blocked) || {} });
  }
  return files.get(carbon);
}
function save(carbon) {
  const f = of(carbon);
  const answered = f.list.filter((e) => !open(e));
  for (const e of answered.slice(0, Math.max(0, answered.length - LIMITS.answered))) f.list.splice(f.list.indexOf(e), 1);
  writeJson(fileOf(carbon), { version: 1, carbon, list: f.list, blocked: f.blocked });
}
// Somebody has another id: what waits with them is theirs under it, and what they asked for says it.
export function renamed(was, id) {
  for (const who of [was, id]) files.delete(who);
  const d = readJson(fileOf(id), null);
  if (d?.carbon === was) writeJson(fileOf(id), { ...d, carbon: id });
  for (const carbon of everyone()) { const mine = of(carbon).list.filter((e) => e.by.kind === 'carbon' && e.by.id === was); for (const e of mine) e.by.id = id; if (mine.length) save(carbon); }
}
// Everyone who was ever asked.
function everyone() {
  let names = [];
  try { names = fs.readdirSync(dir).filter((f) => f.endsWith('.json')); } catch { /* nobody yet */ }
  const ids = names.map((f) => readJson(path.join(dir, f), null)?.carbon).filter((c) => typeof c === 'string');
  return [...new Set([...files.keys(), ...ids])];
}
const open = (e) => e.state === 'waiting' || e.state === 'making';
const pictureOf = (e) => path.join(pictures, e.id);

// Whether the silicon that asked is still the one with that id here; of somebody who asked for an organization, whether they are
// still in it. What is asked of an organization is kept under its Home's key, and any owner or admin answers it.
function asker(e) {
  if (e.by.kind === 'carbon') { const p = orgs.person(orgs.orgOf(e.by.id), e.by.uuid); return p ? { id: p.id, uuid: p.uuid, displayName: orgs.look(orgs.orgOf(p.id))?.people?.[p.uuid]?.name || e.by.name, person: true } : null; }
  try { const s = silicons.load(e.by.handle); return !e.by.uuid || !s.uuid || s.uuid === e.by.uuid ? s : null; } catch { return null; }
}
const isBy = (e, spec) => e.by.handle === spec.handle && (!e.by.uuid || !spec.uuid || e.by.uuid === spec.uuid);
const keyOf = (spec) => spec.uuid || spec.id;

const gone = () => new HttpError(404, 'not_found', 'That request isn’t there any more.', 'The silicon may have taken it back.');
// Everyone who sees what waits with `carbon`: themself, or who runs the organization, and the person who asked.
const readers = (carbon, e = null) => (rights.isOrg(carbon) ? [...new Set([...rights.homeAudience(carbon, 'settings'), ...(e?.by.kind === 'carbon' ? [e.by.id] : [])])] : [carbon]);
// The Home a yes of theirs makes it in.
const homeOf = (carbon) => (rights.isOrg(carbon) ? carbon : rights.keyFor(carbon));
// The list a request is on, for somebody who looks at it: their own, or the one of the organization they run. `mine`: they asked for it themself.
const whoseIs = (session, reqId) => {
  const key = rights.keyOf(session);
  if (!rights.isOrg(key)) return session.account.id;
  return of(key).list.some((x) => x.id === reqId && (rights.may(session, 'settings') || x.by.uuid === session.account.uuid)) ? key : session.account.id;
};
function find(carbon, reqId) {
  const e = of(carbon).list.find((x) => x.id === reqId);
  if (!e || (e.state === 'waiting' && !asker(e))) throw gone();
  return e;
}

// Its pages and apps read the list again (`silicon-requests`).
const tell = (carbon, e = null) => { for (const id of readers(carbon, e)) feed.tell(id, { type: 'silicon-requests' }); };
const takeBack = (carbon, ids) => { for (const id of readers(carbon)) phone.takeBack(id, ids); };

// ---------- what a silicon may ask for ----------

// Nobody sees these, so they are taken out of everything it sends: marks that turn text around, the
// empty ones, and the tags and variants words can be hidden in. What joins letters and emoji stays.
const UNSEEN = /[\u00ad\u061c\u115f\u1160\u180b-\u180e\u200b\u200e\u200f\u202a-\u202e\u2060-\u206f\u3164\ufe00-\ufe0d\ufeff\uffa0\ufff9-\ufffb]|[\u{e0000}-\u{e0fff}]/gu;
const seen = (v) => String(v).replace(UNSEEN, '');
function line(v, most, what) {
  const t = seen(v).replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (t.length > most) throw bad(`Keep ${what} under ${most} characters.`);
  return t;
}
function words(v, most, what) {
  const t = seen(v).replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, '').trim();
  if (t.length > most) throw bad(`Keep ${what} under ${most.toLocaleString('en')} characters.`);
  return t;
}
const given = (body, key) => body[key] !== undefined;
const list = (v, what) => {
  const all = Array.isArray(v) ? v : String(v ?? '').split(/[\s,]+/);
  if (all.length > 100) throw bad(`Give fewer ${what}.`);
  return [...new Set(all.map((x) => String(x).trim()).filter(Boolean))];
};

const usual = async () => (await minds.blueprint()).apps.default;
async function readApps(body, had) {
  if (!['apps', 'add_apps', 'without_apps'].some((k) => given(body, k))) return had;
  if (body.apps === null) return null;
  const from = given(body, 'apps') ? list(body.apps, 'apps') : had || await usual();
  const without = list(body.without_apps ?? [], 'apps');
  const all = [...new Set([...from, ...list(body.add_apps ?? [], 'apps')])].filter((a) => !without.includes(a) && !core.has(a) && !RUNTIME.includes(a));
  const wrong = all.find((a) => !/^[a-z0-9][a-z0-9_-]{1,29}$/.test(a));
  if (wrong) throw bad(`“${wrong.slice(0, 40)}” is not an app’s id.`, 'They look like write or calc.');
  if (all.length > LIMITS.apps) throw bad(`Ask for ${LIMITS.apps} apps at most.`);
  // Only what the store has, so the carbon sees apps with a name.
  const store = await catalog.apps();
  const known = new Set(store.items.map((a) => a.id));
  const missing = store.store_ok && all.find((a) => !known.has(a));
  if (missing) throw bad(`The store has no app called ${missing}.`, 'See what there is: silicon-apps search');
  return all;
}

// One part of a mind's DNA, as it may be asked for: a file, words, or what the usual one has already.
function readDna(name, parts, base) {
  if (!Array.isArray(parts)) throw bad(`Give ${name}’s DNA as a list.`);
  const has = new Set(base.dna.map((p) => p.entry));
  return parts.map((p) => {
    const entry = minds.entryOf(typeof p === 'string' ? seen(p) : p && typeof p === 'object' ? Object.fromEntries(Object.entries(p).map(([k, v]) => [k, typeof v === 'string' ? seen(v) : v])) : p);
    const kind = minds.partOf(entry).kind;
    if (!has.has(entry) && kind === 'command') throw bad('A command can’t be asked for: it would run in their Home.', 'Write what it should do in its instructions. They can add a command themselves.');
    if (!has.has(entry) && kind === 'words') return minds.entryOf({ words: minds.partOf(entry).text });       // written one way, so it isn't taken for a change later
    if (!has.has(entry) && kind === 'gene') throw bad('A gene from the registry can’t be asked for: they couldn’t read it here.', 'Put its text in the instructions or a file.');
    return entry;
  });
}

async function readMinds(raw, own) {
  if (typeof raw !== 'object' || Array.isArray(raw)) throw bad('Give the minds by name.', 'For example { "intuit": { "model": "fast" } }.');
  const bp = await minds.blueprint();
  const kinds = new Set(catalog.CATEGORIES.map((c) => c.id));
  const out = {};
  for (const [name, m] of Object.entries(raw)) {
    const base = bp.minds.find((x) => x.name === name);
    if (!base || !m || typeof m !== 'object' || Array.isArray(m)) throw bad(`A new silicon has no mind called ${String(name).slice(0, 40)}.`, `It has: ${bp.minds.map((x) => x.name).join(', ')}.`);
    const got = {};
    if (m.model) {
      got.model = String(m.model).trim();
      if (!kinds.has(got.model) && !/^[\w.-]{1,60}(\/[\w.\-:@]{1,80}){1,4}$/.test(got.model)) throw bad(`“${got.model.slice(0, 40)}” is not a model.`, `Give a kind of work (${[...kinds].join(', ')}) or a model’s address, like claude/opus.`);
      // Another person's Home is not its to look into. What theirs doesn't have falls back to the usual when it is made.
      if (own && !kinds.has(got.model) && !(await hasModel(own, got.model))) throw bad(`Your custodian’s Home has no model ${got.model}.`, `Give a kind of work instead: ${[...kinds].join(', ')}.`);
    }
    if (m.modelOptions) got.modelOptions = modelOptions(m.modelOptions);
    if (got.model === base.model && !got.modelOptions) delete got.model;                        // the usual one
    if (m.dna) got.dna = readDna(name, m.dna, base);
    if (Object.keys(got).length) out[name] = got;
  }
  return out;
}
const hasModel = async (carbon, address) => (await catalog.models(home.omniHome(carbon)).catch(() => ({ models: [] }))).models.some((m) => m.address === address);

function readPicture(v) {
  const { type, data } = v || {};
  if (!PICTURES[type] || typeof data !== 'string') throw bad('A picture is a PNG, JPEG, WebP or GIF.');
  const buf = Buffer.from(data, 'base64');
  if (buf.length > LIMITS.picture) throw bad('That picture is over 2 MB.', 'Make it smaller.');
  if (!PICTURES[type].every((b, i) => buf[i] === b) || (type === 'image/webp' && buf.toString('latin1', 8, 12) !== 'WEBP')) throw bad('That file isn’t the picture it says it is.');
  return { type, buf };
}

// What it asks for, over what it had asked for (`had`) when it changes one. Checked whole. `own`: the carbon
// asked is its custodian, whose Home it knows.
async function read(body, had, own) {
  if (body.base != null && !['classic', DEFAULT_BASE].includes(String(body.base))) throw bad('A silicon made in Beetle starts from Classic.', 'Leave the base out. Its instructions, prompts and apps are yours to choose.');
  const w = structuredClone(had || { name: '', handle: '', about: '', why: '', instructions: '', files: {}, genes: null, apps: null, minds: {}, seed: null, picture: null });
  if (given(body, 'name')) w.name = line(body.name ?? '', 60, 'its name');
  if (!w.name) throw bad('What is it called? Give --name.');
  if (given(body, 'id')) w.handle = String(body.id || '').trim().toLowerCase().replace(/^si:/, '');
  if (!w.handle) w.handle = slug(w.name, 30);
  if (!silicons.HANDLE.test(w.handle)) throw bad(`“${w.handle.slice(0, 40)}” can’t be an id.`, 'Give --id with 3 to 30 lowercase letters, numbers, hyphens or underscores.');
  if (given(body, 'about')) w.about = line(body.about ?? '', 400, 'what it is for');
  if (!w.about) throw bad('What is it for? Give --about in a sentence or two.', 'They read it before they decide.');
  if (given(body, 'why')) w.why = line(body.why ?? '', 300, 'why');
  if (given(body, 'instructions')) w.instructions = words(body.instructions ?? '', LIMITS.instructions, 'its instructions');
  if (given(body, 'files')) {
    // Onto those it gave before: null takes one away, and no files at all takes away every one.
    const raw = body.files ?? {};
    if (typeof raw !== 'object' || Array.isArray(raw)) throw bad('Give the files as { path: text }.');
    const all = body.files === null ? {} : { ...w.files, ...raw };
    w.files = minds.readFiles(Object.fromEntries(Object.entries(all).filter(([, t]) => t !== null).map(([k, t]) => [k, typeof t === 'string' ? seen(t) : t])));
  }
  if (Object.hasOwn(w.files, INSTRUCTIONS) && w.instructions) throw bad(`${INSTRUCTIONS} is where its instructions go.`, 'Name that file something else.');
  if (Object.keys(w.files).length > LIMITS.files) throw bad(`Give ${LIMITS.files} files at most.`);
  if ([w.instructions, ...Object.values(w.files)].reduce((n, t) => n + t.length, 0) > LIMITS.text) throw bad(`That is a lot to read before saying yes. Keep its text under ${LIMITS.text / 1000},000 characters in all.`);
  if (given(body, 'genes')) w.genes = body.genes === null ? null : minds.readGenes(list(body.genes, 'genes').map((g) => (g.includes(':') ? g : `beetle:${g}`))).map((g) => g.ref);
  if (w.genes?.some((g) => !g.startsWith('beetle:'))) throw bad('A gene from the registry can’t be asked for: they couldn’t read it here.', 'Put its text in the instructions or a file.');
  w.apps = await readApps(body, w.apps);
  if (given(body, 'minds')) w.minds = body.minds === null ? {} : { ...w.minds, ...(await readMinds(body.minds, own)) };
  let picture = null;
  if (body.picture) { picture = readPicture(body.picture); w.picture = { type: picture.type }; } else if (body.picture === null) w.picture = null;
  for (const [key, all] of [['colours', creature.COLOURS], ['shape', creature.SHAPES]]) if (body[key] && !all.includes(String(body[key]))) throw bad(`There is no ${key === 'shape' ? 'shape' : 'colour'} ${String(body[key]).slice(0, 30)}.`, `Choose one of: ${all.join(', ')}.`);
  if (body.seed) {
    if (!creature.SEED.test(String(body.seed)) || !creature.isColourful(String(body.seed))) throw bad('That is not a picture’s seed.', 'Give --colours and --shape, or --picture with a file.');
    w.seed = String(body.seed);
  } else if (body.colours || body.shape || !w.seed) {
    const was = w.seed ? creature.coloursOf(w.seed) : {};
    w.seed = creature.seedLike({ colours: body.colours || was.colours, shape: body.shape || was.shape });
  }
  // As the create form checks it, with the models left out: whose Home has which is not said here.
  const { advanced } = await setupOf(w);
  for (const m of Object.values(advanced?.minds || {})) { delete m.model; delete m.modelOptions; }
  await minds.readSetup(null, advanced);
  return { wish: w, picture };
}

// A wish as the create form sends it: { advanced, apps }. Its instructions are a file every mind reads.
async function setupOf(w) {
  const bp = await minds.blueprint();
  const text = { ...w.files, ...(w.instructions ? { [INSTRUCTIONS]: w.instructions } : {}) };
  const own = {};
  for (const m of bp.minds) {
    const got = structuredClone(w.minds[m.name] || {});
    if (w.instructions) {
      const dna = got.dna || m.dna.map((p) => p.entry);
      if (!dna.includes(INSTRUCTIONS)) {
        const last = dna.reduce((n, e, i) => (/^prompts\//.test(e) ? i : n), -1);
        dna.splice(last + 1, 0, INSTRUCTIONS);
      }
      got.dna = dna;
    }
    if (Object.keys(got).length) own[m.name] = got;
  }
  const advanced = { ...(Object.keys(own).length ? { minds: own } : {}), ...(Object.keys(text).length ? { files: text } : {}), ...(w.genes ? { genes: w.genes } : {}) };
  return { advanced: Object.keys(advanced).length ? advanced : null, apps: w.apps || await usual(), bp };
}
// The same for the Home it would run in: a model that isn't there is left out, and said (`without`).
async function setupFor(carbon, w) {
  const s = await setupOf(w);
  const without = [];
  for (const [name, m] of Object.entries(s.advanced?.minds || {})) {
    if (!m.model && !m.modelOptions) continue;
    const only = { ...(m.model ? { model: m.model } : {}), ...(m.modelOptions ? { modelOptions: m.modelOptions } : {}) };
    try { await minds.readSetup(carbon, { minds: { [name]: only } }); } catch {
      without.push(name);
      delete m.model;
      delete m.modelOptions;
      if (!Object.keys(m).length) delete s.advanced.minds[name];
    }
  }
  if (s.advanced?.minds && !Object.keys(s.advanced.minds).length) delete s.advanced.minds;
  return { ...s, advanced: s.advanced && Object.keys(s.advanced).length ? s.advanced : null, without };
}

// ---------- whom it may ask ----------

const nameOf = (carbon) => (rights.isOrg(carbon) ? rights.nameOfHome(carbon) : whose.nameOf(carbon));
const idOf = (carbon) => (rights.isOrg(carbon) ? 'its owners and admins' : carbon);
const signInOf = (carbon) => auth.signIns().filter((s) => s.account.id === carbon).pop();
// Told to stop, here or on Silicon DM.
const isBlocked = (spec, carbon) => {
  if (of(carbon).blocked[keyOf(spec)] || of(carbon).blocked[spec.id]) return true;
  const session = signInOf(carbon);
  return !!session && contacts.saved(session, spec)?.blocked === true;
};
function asked(spec, wanted) {
  const none = wanted === undefined || wanted === null || wanted === '';
  const who = none ? spec.owner : String(wanted).trim().toLowerCase();
  if (who === spec.owner) return who;          // its custodian, or its organization's owners and admins
  if (/^si:/.test(who)) throw bad(`${who} is a silicon. Only a carbon can say yes to a new silicon.`, 'Give a carbon’s id, like c:ana.');
  if (!CARBON.test(who)) throw bad(`“${who.slice(0, 80)}” is not a carbon’s id.`, 'It looks like c:ana.');
  if (!carbons.uses(who)) throw new HttpError(404, 'not_on_beetle', `${who} doesn’t use this Beetle, so they can’t be asked here.`, `You can tell them: sign in to Beetle${config.publicUrl ? ` at ${config.publicUrl}` : ''}, and then I can ask you for it there.`);
  if (orgs.orgOf(who) && !rights.may({ id: who }, 'make')) throw new HttpError(403, 'cannot_make', `${who} can’t make silicons in ${rights.nameOfHome(rights.keyFor(who))}, so they can’t say yes to one.`, rights.keyFor(who) === spec.owner ? 'Ask without --carbon: its owners and admins are asked.' : 'Ask somebody else.');
  if (!auth.isMember({ id: who })) throw new HttpError(403, 'cannot_make', `${who} can’t make silicons on this Beetle, so they can’t say yes to one.`, 'Ask your own custodian, who can share it with them once it is made.');
  return who;
}
const knows = (spec, carbon) => spec.person || carbon === spec.owner || whose.reaches(spec, carbon);

// How often, in the last day: kind|silicon -> when.
const times = new Map();
function often(kind, spec, most) {
  const key = `${kind}|${spec.handle}`;
  const since = (times.get(key) || []).filter((t) => t > Date.now() - DAY);
  if (since.length >= most) throw new HttpError(429, 'too_many', `You ${kind === 'ask' ? `asked for ${most} silicons` : `changed your requests ${most} times`} today.`, 'Wait until tomorrow, or talk it through in the chat.');
  since.push(Date.now());
  times.set(key, since);
}

const allFrom = (spec) => everyone().flatMap((carbon) => of(carbon).list.filter((e) => isBy(e, spec)).map((e) => ({ carbon, e })));

async function free(handle, org = null) {
  if (org) handle = `${handle}.${org}`;
  const taken = (why) => new HttpError(409, 'id_taken', why || `si:${handle} is taken.`, 'Ask with another --id.');
  if (silicons.exists(handle)) throw taken();
  if (org && Object.values(orgs.look(org)?.people || {}).some((p) => p.id === `si:${handle}` || p.id === `c:${handle}`)) throw taken();
  const r = org ? null : await accounts.idAvailable({}, `si:${handle}`).catch(() => null);
  if (r?.available === false) throw taken(r.message);
}

// Whether the carbon's devices stay still for it: from one they have no chat with, whose chat they
// muted, or whose notifications they turned off. It waits in their Requests all the same.
function isQuiet(spec, carbon) {
  if (spec.person || carbon === spec.owner && rights.isOrg(carbon)) return false;
  if (!knows(spec, carbon)) return true;
  const mine = !!rights.why({ id: carbon }, spec);
  const cid = whose.cidOf({ handle: spec.handle, carbon });
  return mutes.muted(carbon, mine ? `s:${spec.handle}` : `c:${cid}`) || phone.choiceOf(phone.read(carbon), spec.handle, 'notify') === 'deny';
}

// ---------- the silicon's commands ----------

// What the silicon reads of one it asked for.
const ownView = ({ carbon, e }) => ({
  id: e.id, carbon, name: e.wish.name, silicon: `si:${e.wish.handle}`, about: e.wish.about, state: e.state, at: e.at,
  ...(e.changedAt ? { changed_at: e.changedAt } : {}), ...(e.answeredAt ? { answered_at: e.answeredAt } : {}),
  ...(e.reason ? { reason: e.reason } : {}), ...(e.made ? { made: `si:${e.made.handle}`, changes: e.changed || [] } : {}),
});

async function ask(spec, body, wanted, origin) {
  const carbon = asked(spec, wanted);
  const who = `${nameOf(carbon)} (${idOf(carbon)})`;
  if (isBlocked(spec, carbon)) throw new HttpError(403, 'blocked', `${who} doesn’t take requests for silicons from you.`, 'Only they can change that, in Beetle.');
  const { wish, picture } = await read(body, null, carbon === spec.owner ? carbon : null);
  const mine = allFrom(spec).filter((x) => x.e.state === 'waiting');
  const same = mine.find((x) => x.carbon === carbon && x.e.wish.handle === wish.handle);
  if (same) throw new HttpError(409, 'asked', `You asked ${who} for si:${wish.handle} already, and they have not answered yet.`, `Change that request instead: beetle-interface silicon change ${same.e.id} …`);
  const known = knows(spec, carbon);
  const waits = of(carbon).list.filter((e) => e.state === 'waiting' && asker(e));
  const full = (text) => new HttpError(429, 'too_many', text, 'Take one back with beetle-interface silicon cancel ID, or wait for an answer.');
  if (mine.length >= LIMITS.silicon) throw full(`${LIMITS.silicon} of your requests wait for an answer already.`);
  if (!known && mine.some((x) => x.carbon === carbon)) throw full(`${who} has no chat with you, so only one of your requests can wait with them.`);
  if (waits.length >= LIMITS.carbon || (!known && waits.filter((e) => !knows(asker(e), carbon)).length >= LIMITS.strangers)) throw new HttpError(429, 'too_many', `Too many requests wait with ${who} already.`, 'Try again once they have looked at some.');
  await free(wish.handle, orgs.orgOf(carbon) || rights.orgIn(carbon));
  often('ask', spec, LIMITS.asks);
  const e = { id: `sr_${id(6)}`, at: now(), state: 'waiting', by: { id: spec.id, handle: spec.handle, uuid: spec.uuid || null, name: spec.displayName || spec.id }, wish };
  keepPicture(e, picture);
  of(carbon).list.push(e);
  save(carbon);
  tell(carbon);
  const quiet = isQuiet(spec, carbon);
  for (const one of quiet ? [] : readers(carbon).filter((x) => phone.hasApp(x))) {
    phone.showOnPhones(one, spec, {
      id: e.id, kind: 'notify', title: `${e.by.name} asks to make ${wish.name}`.slice(0, 80), text: wish.about, request: e.id,
      link: `${config.publicUrl || origin}/#/requests/${e.id}`,        // for an app from before this: the page has it
    });
  }
  if (rights.isOrg(carbon)) return { ok: true, request: ownView({ carbon, e }), note: `${nameOf(carbon)}’s owners and admins see it in their Requests in Beetle. Nothing is made unless one of them says yes. Their answer comes to you as a [Beetle interface] message.` };
  return { ok: true, request: ownView({ carbon, e }), note: `${who} sees it in their Requests in Beetle${known ? ' and in your chat with them' : '. You have no chat with them, so it waits there quietly until they look'}. Nothing is made unless they say yes. Their answer comes to you as a [Beetle interface] message.` };
}

function keepPicture(e, picture) {
  if (picture) {
    fs.mkdirSync(pictures, { recursive: true, mode: 0o700 });
    fs.writeFileSync(pictureOf(e), picture.buf, { mode: 0o600 });
    e.wish.picture.stamp = id(4);          // another address for another picture
  } else if (!e.wish.picture) fs.rmSync(pictureOf(e), { force: true });
}

// Somebody of an organization asks for one: { name, handle?, about }. `as`: they may make silicons, but not this moment (the admin
// whose name it is made in is away), so what they filled in becomes a request.
export async function askAsPerson(session, body) {
  const carbon = rights.keyOf(session);
  const { uuid, id: who } = session.account;
  const name = session.account.display_name || who;
  const org = orgs.orgOf(who);
  const { wish } = await read({ name: body.name ?? body.displayName, ...(body.handle ? { id: String(body.handle).replace(new RegExp(`\\.${org}$`), '') } : {}), about: body.about ?? body.description, why: body.why, ...(body.pfpSeed ? { seed: body.pfpSeed } : {}) }, null, carbon);
  const waits = of(carbon).list.filter((e) => e.state === 'waiting' && asker(e));
  const same = waits.find((e) => e.by.uuid === uuid && e.wish.handle === wish.handle);
  if (same) return { id: same.id, state: same.state };
  if (waits.filter((e) => e.by.uuid === uuid).length >= LIMITS.silicon || waits.length >= LIMITS.carbon) throw new HttpError(429, 'too_many', 'A lot of requests wait already.', 'Try again once some are answered.');
  await free(wish.handle, org);
  const e = { id: `sr_${id(6)}`, at: now(), state: 'waiting', by: { kind: 'carbon', id: who, uuid, name }, wish };
  of(carbon).list.push(e);
  save(carbon);
  tell(carbon, e);
  for (const fn of askedFor) fn(org, e);
  return { id: e.id, state: e.state };
}
const askedFor = new Set();
// fn(org, request): a person asks an organization's owners and admins for a silicon.
export const onPersonAsks = (fn) => askedFor.add(fn);

// The one of its own it means, by the request's id or the new silicon's.
function ownOne(spec, which) {
  const all = allFrom(spec);
  const text = String(which || '').trim().toLowerCase();
  const waits = (x) => x.e.state === 'waiting';
  const one = all.find((x) => x.e.id === text) || all.find((x) => waits(x) && x.e.wish.handle === text.replace(/^si:/, ''));
  if (!one) throw new HttpError(404, 'not_found', `You have no request ${text.slice(0, 60) || 'like that'}.`, 'See yours: beetle-interface silicon requests');
  if (!waits(one) || busy.has(one.e.id)) throw new HttpError(409, 'answered', `${nameOf(one.carbon)} answered that one already.`, 'See what became of it: beetle-interface silicon requests');
  return one;
}

// Which version of it this is: a yes says which one they saw.
const revOf = (e) => e.rev || 0;

async function change(spec, which, body) {
  const { carbon, e } = ownOne(spec, which);
  if (isBlocked(spec, carbon)) throw gone();
  const { wish, picture } = await read(body, e.wish, carbon === spec.owner ? carbon : null);
  if (wish.handle !== e.wish.handle) await free(wish.handle, orgs.orgOf(carbon) || rights.orgIn(carbon));
  often('change', spec, LIMITS.changes);
  ownOne(spec, e.id);                      // answered while it was checked
  e.wish = wish;
  e.changedAt = now();
  e.rev = revOf(e) + 1;
  keepPicture(e, picture);
  save(carbon);
  tell(carbon);
  return { ok: true, request: ownView({ carbon, e }), note: `${nameOf(carbon)} sees it as it is now.` };
}

function drop(carbon, e) {
  const f = of(carbon);
  f.list = f.list.filter((x) => x !== e);
  fs.rmSync(pictureOf(e), { force: true });
  takeBack(carbon, [e.id]);
  save(carbon);
  tell(carbon);
}

// What a new silicon starts with and what can be chosen, for a silicon that wants to say more than a name.
async function start() {
  const bp = await minds.blueprint();
  return {
    minds: bp.minds.map((m) => ({ name: m.name, model: m.model, dna: m.dna.map((p) => p.entry) })),
    models: catalog.CATEGORIES, files: bp.files.map(({ path: p, text, minds: by }) => ({ path: p, minds: by, text })), genes: bp.genes.map(({ text, ...g }) => g),
    apps: { always: bp.apps.core, usual: bp.apps.default }, colours: creature.COLOURS, shapes: creature.SHAPES,
  };
}

// ---------- the carbon reads them ----------

const MIND = { intuit: 'Talks with you', advisor: 'Thinks things through', worker: 'Does the work', main: 'Its one mind' };
const mindName = (name) => MIND[name] || name;
const listed = (all) => (all.length < 2 ? all.join('') : `${all.slice(0, -1).join(', ')} and ${all[all.length - 1]}`);
// The one that was made of it: not there when it was removed since, whoever has its id now.
const at = (m) => { try { const s = silicons.load(m.handle); return !m.uuid || s.uuid === m.uuid ? { handle: m.handle, id: s.id, uuid: s.uuid || null, name: s.displayName || s.id, ...silicons.faceOf(s) } : null; } catch { return null; } };

// Said yes to, and not started: it stopped on the way, or the form that made it was left.
const stopped = (e) => e.state === 'making' && !busy.has(e.id) && (!!e.problem || Date.now() - Date.parse(e.answeredAt) > 10 * 60000);

// `me`: the uuid of who reads it, in an organization. What they did and asked for themself says "you".
function seenAs(carbon, e, me = null) {
  const spec = asker(e);
  const by = e.by.kind === 'carbon' ? { id: spec?.id || e.by.id, handle: null, kind: 'carbon', uuid: e.by.uuid, name: spec?.displayName || e.by.name, pfp: orgs.look(orgs.orgOf(e.by.id))?.people?.[e.by.uuid]?.pfp || null, seed: null } : spec ? { id: spec.id, handle: spec.handle, uuid: spec.uuid || null, name: spec.displayName || spec.id, ...silicons.faceOf(spec) } : { ...e.by, pfp: null, seed: null };
  const made = e.made ? at(e.made) : null;
  const name = made?.name || e.made?.name || e.wish.name;
  const stuck = stopped(e);
  const mineToSay = !e.answeredBy || (!!me && e.answeredBy.uuid === me);
  const asked = !!me && e.by.uuid === me && !(e.answeredBy && mineToSay);
  const yes = mineToSay ? 'you' : e.answeredBy.name;
  const says = {
    waiting: asked ? [`You asked for ${e.wish.name}`, `It waits for one of ${nameOf(carbon)}’s owners and admins.`] : [`${by.name} asks to make ${e.wish.name}`, e.wish.why || e.wish.about],
    making: stuck ? [`${name} hasn’t started yet`, asked ? `${e.answeredBy?.name || 'Whoever said yes'} can finish it.` : e.problem || 'Open it to finish.'] : [`Making ${name}…`, 'Its chat opens when it is ready.'],
    made: [`${name} is ready`, `${asked ? 'You' : by.name} asked for it, and ${yes} said yes.`],
    declined: [`${mineToSay ? 'You' : e.answeredBy.name} declined ${e.wish.name}`, e.reason ? `${mineToSay ? 'You' : 'They'} told ${asked ? 'you' : by.name}: “${e.reason}”` : asked ? 'They gave no reason.' : `${by.name} was told.`],
  }[e.state];
  return {
    id: e.id, at: e.at, changedAt: e.changedAt || null, rev: revOf(e), state: e.state, stopped: stuck, title: says[0], says: says[1],
    quiet: e.state !== 'waiting' || !spec || isQuiet(spec, carbon), blocked: !!spec && !!of(carbon).blocked[keyOf(spec)],
    card: open(e) || (!e.closed && (!e.made || !!made) && Date.now() - Date.parse(e.answeredAt) < DAY),
    silicon: by, ...(rights.isOrg(carbon) ? { org: rights.orgIn(carbon), answeredBy: e.answeredBy || null } : {}), ...(e.reason ? { reason: e.reason } : {}),
    wish: { name: e.wish.name, id: `si:${e.wish.handle}${orgs.orgOf(carbon) || rights.orgIn(carbon) ? `.${orgs.orgOf(carbon) || rights.orgIn(carbon)}` : ''}`, about: e.wish.about, why: e.wish.why, seed: e.wish.seed, pfp: e.wish.picture && e.state === 'waiting' ? `/api/silicon-requests/${e.id}/picture?v=${e.wish.picture.stamp || ''}` : null },
    made,
  };
}

// Everything that waits with somebody, and what became of the rest. In an organization, with its own requests for who runs it, and
// for anybody else the ones they made themself (`mine`).
function viewFor(session) {
  const key = rights.keyOf(session);
  const own = view(session.account.id);
  if (!rights.isOrg(key)) return own;
  const runs = rights.may(session, 'settings');
  const theirs = of(key).list.filter((e) => (runs || e.by.uuid === session.account.uuid) && (e.state !== 'waiting' || asker(e)));
  return {
    items: [...own.items, ...theirs.map((e) => ({ ...seenAs(key, e, session.account.uuid), mine: e.by.uuid === session.account.uuid, may_answer: runs }))].sort((a, b) => b.at.localeCompare(a.at)),
    blocked: [...own.blocked, ...(runs ? view(key).blocked : [])],
  };
}
function view(carbon) {
  const f = of(carbon);
  return {
    items: f.list.filter((e) => e.state !== 'waiting' || asker(e)).map((e) => seenAs(carbon, e)).sort((a, b) => b.at.localeCompare(a.at)),
    blocked: Object.values(f.blocked).map(({ id: who, name }) => ({ id: who, name })),
  };
}

// Everything the new one would be, in parts to read: { id, title, note, items: [{ title, note, text }] }.
async function parts(carbon, e) {
  const w = e.wish;
  const { advanced, apps, without, bp } = await setupFor(homeOf(carbon), w);
  const store = await catalog.apps().catch(() => ({ items: [] }));
  const appName = (a) => String(store.items.find((x) => x.id === a)?.name || a).replace(/^Silicon\s+/, '');
  const names = (all) => listed(all.map(appName));
  const out = [];
  if (w.instructions) out.push({ id: 'instructions', title: 'What it is told', note: 'Every one of its minds reads this first.', items: [{ title: 'Instructions', note: '', text: w.instructions }] });
  const usualFiles = new Set(bp.files.map((f) => f.path));
  const readBy = (p) => bp.minds.filter((m) => (advanced?.minds?.[m.name]?.dna || m.dna.map((x) => x.entry)).includes(p)).map((m) => mindName(m.name).toLowerCase());
  const texts = Object.entries(w.files);
  if (texts.length) {
    out.push({ id: 'files', title: 'Its files', note: '', items: texts.map(([p, text]) => {
      const by = readBy(p);
      return { title: p, note: usualFiles.has(p) ? 'In place of the usual one' : by.length ? 'One of its minds reads it at the start' : 'In its folder, for when it needs it', text };
    }) });
  }
  const changed = bp.minds.filter((m) => w.minds[m.name]);
  if (changed.length) {
    out.push({ id: 'minds', title: 'Its minds', note: '', items: changed.map((m) => {
      const own = w.minds[m.name];
      const kind = catalog.CATEGORIES.find((c) => c.id === own.model);
      const model = own.model ? (without.includes(m.name) ? `${own.model} isn’t in your Home, so the usual model is used` : kind ? `Thinks with your Home’s models for ${kind.about[0].toLowerCase()}${kind.about.slice(1)}` : `Thinks with ${own.model}`) : '';
      const effort = own.modelOptions && !without.includes(m.name) ? [own.modelOptions.effort ? `${own.modelOptions.effort} thinking` : '', own.modelOptions.fastMode ? 'fast mode' : ''].filter(Boolean).join(', ') : '';
      return { title: mindName(m.name), note: [model, effort].filter(Boolean).join(' · '), text: own.dna ? own.dna.map((x) => { const p = minds.partOf(x); return p.kind === 'file' ? p.path : p.kind === 'words' ? `“${p.text}”` : x; }).join('\n') : '' };
    }) });
  }
  if (w.genes) out.push({ id: 'genes', title: 'Its habits', note: '', items: [{ title: w.genes.length ? listed(bp.genes.filter((g) => w.genes.includes(g.id)).map((g) => g.title)) : 'None of the usual ones', note: '', text: '' }] });
  const more = apps.filter((a) => !bp.apps.default.includes(a));
  const less = bp.apps.default.filter((a) => !apps.includes(a));
  out.push({ id: 'apps', title: 'Its apps', note: [more.length ? `Besides the usual ones: ${names(more)}.` : '', less.length ? `Without ${names(less)}.` : ''].filter(Boolean).join(' ') || 'The usual ones.', items: [{ title: names([...bp.apps.core.filter((a) => ['dm', 'ring', 'briefcase'].includes(a)), ...apps]), note: '', text: '' }] });
  // The forms know the usual parts by their entry, and any other by what it is (minds.js, entryOf).
  const wire = (m) => { const has = new Set(m.dna.map((p) => p.entry)); return (x) => { const p = minds.partOf(x); return has.has(x) ? x : p.kind === 'words' ? { words: p.text } : p.kind === 'file' ? { file: p.path } : x; }; };
  for (const m of bp.minds) { const own = advanced?.minds?.[m.name]; if (own?.dna) advanced.minds[m.name] = { ...own, dna: own.dna.map(wire(m)) }; }
  return { parts: out, form: { name: w.name, handle: w.handle, about: w.about, seed: w.seed, pfp: seenAs(carbon, e).wish.pfp, apps, advanced: more.length || less.length ? { ...advanced, apps } : advanced } };
}

async function detail(carbon, e, me) {
  const shown = seenAs(carbon, e, me);
  if (e.state !== 'waiting') return { ...shown, parts: [], form: null, note: '' };
  return { ...shown, ...(await parts(carbon, e)), note: homeOf(carbon) !== carbon || rights.isOrg(carbon) ? `It would belong to ${rights.nameOfHome(homeOf(carbon))}, run in its Home beside its other silicons, and think with its accounts.` : 'You would be its custodian. It would run in your Home, with what your Home can reach, and think with your accounts.' };
}

// ---------- the answer ----------

// Where the silicon hears it: its chat with who answered, else its custodian's.
async function answer(carbon, e, message) {
  const spec = asker(e);
  if (!spec) return;
  if (spec.person) { feed.tell(spec.id, { type: 'silicon-requests' }); for (const fn of answeredTo) fn(e, carbon); return; }
  // An organization's silicon hears it in its chat with who answered, or with who made it.
  const from = e.answeredBy?.id || (rights.isOrg(carbon) ? spec.maker?.id : carbon);
  const chat = rights.isOrg(spec.owner) || knows(spec, carbon) ? from : spec.owner;
  const cid = whose.cidOf({ handle: spec.handle, carbon: chat });
  await sup.requestTing(spec.handle, from, message, { kind: 'silicon-request', request: e.id, state: e.state, carbon, silicon: e.made ? `si:${e.made.handle}` : `si:${e.wish.handle}`, ...(e.changed?.length ? { changes: e.changed } : {}), ...(e.reason ? { reason: e.reason } : {}) }, cid || `beetle:${chat}`, `${e.id}:${e.state}`);
}
const told = (carbon, e, message) => answer(carbon, e, message).catch((err) => console.error(`[beetle] ${e.by.id} could not be told of ${e.id}:`, err.message));
const answeredTo = new Set();
// fn(request, key): a person's own request was answered.
export const onAnswered = (fn) => answeredTo.add(fn);
const whoIs = (carbon, e) => (e?.answeredBy ? `${e.answeredBy.name} (${e.answeredBy.id})` : `${nameOf(carbon)} (${carbon})`);
const by = (carbon, session) => (rights.isOrg(carbon) ? { answeredBy: { uuid: session.account.uuid, id: session.account.id, name: session.account.display_name || session.account.id } } : {});

// Answered, so what it was to be is not kept any longer.
function settle(carbon, e) {
  for (const k of ['instructions', 'files', 'minds', 'genes', 'apps']) delete e.wish[k];
  if (e.wish.picture) { e.wish.picture = null; fs.rmSync(pictureOf(e), { force: true }); }
}

function decline(carbon, e, reason, session) {
  Object.assign(e, { state: 'declined', answeredAt: now(), ...by(carbon, session), ...(reason ? { reason } : {}) });
  settle(carbon, e);
  takeBack(carbon, [e.id]);
}

const busy = new Set();                    // requests being made now
const going = new Map();                   // id -> { handle, work }: a form's yes being carried out, joined when it is sent again
// index.js's own ways to make one, give it a photo and start it: each is handed here as it is registered.
let make = null;
let photo = null;
let deploy = null;
export const photos = (fn) => { photo = fn; return fn; };

// `POST /api/silicons` from the create form, filled in with a request ("Change first"): { request: its id }. A
// form that can't show a part of it leaves that out (`advanced`), and it is as it was asked for. `picture: 'asked'`
// keeps the picture that was asked for. Either needs `rev`, the version they saw: a silicon may have changed it since.
export const making = (fn) => {
  make = fn;
  return async (ctx) => {
    const carbon = ctx.body.request ? whoseIs(ctx.session, ctx.body.request) : ctx.session.account.id;
    const e = ctx.body.request ? of(carbon).list.find((x) => x.id === ctx.body.request) : null;
    if (!e || e.state === 'declined') return fn(ctx);
    // Sent again by a form that never heard back (making.js): the same silicon, being made or made by now.
    const handle = String(ctx.body.handle || '').trim().toLowerCase().replace(/^si:/, '');
    const on = going.get(e.id);
    if (on?.handle === handle) return on.work;
    if (e.state === 'making' && e.made?.handle === handle && !busy.has(e.id)) return fn(ctx);
    const entry = { handle, work: accept(ctx, e, ctx.body) };
    going.set(e.id, entry);
    try { return await entry.work; } finally { going.delete(e.id); }
  };
};
const sorted = (v) => (Array.isArray(v) ? v.map(sorted) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])])) : v);
const same = (a, b) => JSON.stringify(sorted(a ?? null)) === JSON.stringify(sorted(b ?? null));

async function accept(ctx, e, body) {
  const carbon = whoseIs(ctx.session, e.id);
  if (rights.isOrg(carbon)) rights.need(ctx.session, 'settings');
  if (busy.has(e.id) || e.state !== 'waiting') throw new HttpError(409, 'answered', `${e.wish.name} is ${e.state === 'made' ? 'made' : 'being made'} already.`, 'Look at your silicons.');
  // What is made is what they saw: where any of it is taken as it was asked for, it is still that one.
  const whole = body.advanced === undefined;
  const asPicture = body.picture === 'asked' && !!e.wish.picture;
  if ((whole || asPicture) && body.rev !== revOf(e)) throw new HttpError(409, 'changed', `${e.by.name} changed it since you looked.`, 'Look at it again.');
  busy.add(e.id);
  try {
    const s = await setupFor(homeOf(carbon), e.wish);
    const advanced = whole ? { ...s.advanced, apps: s.apps } : body.advanced;
    let silicon = await make({ ...ctx, body: { ...body, advanced } });
    // What was asked and what it is made of, as both are kept.
    const [want, got] = whole ? [null, null] : await Promise.all([minds.readSetup(homeOf(carbon), s.advanced), minds.readSetup(homeOf(carbon), advanced)]).catch(() => [null, null]);
    const part = (k) => !same(want?.[k], got?.[k]);
    const models = (x) => Object.fromEntries(Object.entries(x?.minds || {}).map(([n, m]) => [n, [m.model, m.modelOptions]]).filter(([, m]) => m[0] || m[1]));
    const dna = (x) => Object.fromEntries(Object.entries(x?.minds || {}).filter(([, m]) => m.dna).map(([n, m]) => [n, m.dna]));
    const told1 = want?.files?.[INSTRUCTIONS] !== got?.files?.[INSTRUCTIONS];
    const rest = (x) => { const { [INSTRUCTIONS]: _, ...files2 } = x?.files || {}; return files2; };
    Object.assign(e, {
      state: 'making', answeredAt: now(), ...by(carbon, ctx.session), made: { handle: silicon.handle, uuid: silicon.uuid || null, name: silicon.displayName },
      parts: [told1 && 'its instructions', (!same(rest(want), rest(got)) || !same(dna(want), dna(got))) && 'its prompts', (!same(models(want), models(got)) || s.without.length > 0) && 'its models', part('genes') && 'its habits'].filter(Boolean),
    });
    takeBack(carbon, [e.id]);
    save(carbon);
    if (asPicture) silicon = await givePicture(ctx, e).catch(() => silicon);
    tell(carbon);
    return silicon;
  } finally { busy.delete(e.id); }
}
const givePicture = (ctx, e) => photo({ ...ctx, params: { h: e.made.handle }, req: Object.assign(Readable.from([fs.readFileSync(pictureOf(e))]), { headers: { 'content-type': e.wish.picture.type } }) });

// `POST /api/silicons/:h/deploy`. When one that was asked for runs, whoever asked hears of it.
export const deploying = (fn) => {
  deploy = fn;
  return async (ctx) => {
    const r = await fn(ctx);
    if (r.ok) { started(ctx.session.account.id, r.silicon.handle); const key = rights.keyOf(ctx.session); if (rights.isOrg(key)) started(key, r.silicon.handle); }
    return r;
  };
};
const settling = new Set();                // two who waited for one deploy hear of it once
function started(carbon, handle) {
  const e = of(carbon).list.find((x) => x.state === 'making' && x.made?.handle === handle && !settling.has(x.id));
  if (!e) return;
  settling.add(e.id);
  const spec = silicons.load(handle);
  const w = e.wish;
  const apps = (all) => [...new Set(all)].filter((a) => !core.has(a)).sort();
  const settled = (usualApps) => {
    e.changed = [
      spec.displayName !== w.name && 'its name', handle !== w.handle && 'its id', spec.description !== w.about && 'what it is for',
      (w.picture ? !!spec.pfpMade : !spec.pfpMade || spec.pfpSeed !== w.seed) && 'its picture', ...(e.parts || []),
      !same(apps(spec.apps || []), apps(w.apps || usualApps)) && 'its apps',
    ].filter(Boolean);
    e.state = 'made';
    e.made.name = spec.displayName;
    delete e.parts;
    delete e.problem;
    settle(carbon, e);
    save(carbon);
    tell(carbon);
    told(carbon, e, `${whoIs(carbon, e)} said yes to the silicon you asked for. ${spec.id} (${spec.displayName}) is made and running, and ${rights.isOrg(spec.owner) ? `belongs to ${rights.nameOfHome(spec.owner)}` : `${nameOf(carbon)} is its custodian`}.${e.changed.length ? ` They changed ${listed(e.changed)} before they made it.` : ''}${handle !== w.handle ? ` You had asked for si:${w.handle}.` : ''} You can write to it on Silicon DM at ${spec.id}. If nothing needs saying, reply "no reply needed".`);
  };
  usual().then(settled).catch((err) => console.error(`[beetle] ${e.id}:`, err)).finally(() => settling.delete(e.id));
}

// Yes, as it was asked for. It is made at once, so a mistake is said while they look; starting it takes a
// while and goes on here, whether or not their page stays open.
async function create(ctx, reqId) {
  const carbon = whoseIs(ctx.session, reqId);
  const e = find(carbon, reqId);
  const w = e.wish;
  const silicon = await accept(ctx, e, { handle: w.handle, displayName: w.name, description: w.about, pfpSeed: w.seed, timezone: ctx.body.timezone, rev: ctx.body.rev, picture: w.picture ? 'asked' : undefined });
  busy.add(e.id);
  (async () => {
    try {
      const r = await deploying(deploy)({ ...ctx, params: { h: silicon.handle }, body: {} });
      if (!r.ok) e.problem = 'Its files didn’t pass the check. Open it to try again.';
    } catch (err) { e.problem = `${err.message || 'It couldn’t be started.'} Open it to try again.`; } finally { busy.delete(e.id); }
    if (e.problem) { save(carbon); tell(carbon); }
  })();
  return { ok: true, request: seenAs(carbon, e, ctx.session.account.uuid), silicon };
}

async function no(session, reqId, body) {
  const carbon = whoseIs(session, reqId);
  const e = find(carbon, reqId);
  // Who asked for it takes it back; the rest is for who runs the organization.
  if (e.by.kind === 'carbon' && e.by.uuid === session.account.uuid && e.state === 'waiting' && !busy.has(e.id)) { drop(carbon, e); return { ok: true, taken_back: e.id, ...viewFor(session) }; }
  if (rights.isOrg(carbon)) rights.need(session, 'settings');
  if (busy.has(e.id) || e.state !== 'waiting') throw new HttpError(409, 'answered', e.state === 'declined' ? `${!e.answeredBy || e.answeredBy.uuid === session.account.uuid ? 'You' : e.answeredBy.name} declined that one already.` : `${e.wish.name} is being made already.`);
  const reason = words(body.reason ?? '', 500, 'the reason');
  const spec = asker(e);
  const all = body.block === true ? of(carbon).list.filter((x) => x.state === 'waiting' && isBy(x, spec) && !busy.has(x.id)) : [e];
  for (const x of all) decline(carbon, x, x === e ? reason : '', session);
  if (body.block === true) of(carbon).blocked[keyOf(spec)] = { id: spec.id, name: spec.displayName || spec.id, at: now() };
  save(carbon);
  tell(carbon);
  const others = all.filter((x) => x !== e).map((x) => `si:${x.wish.handle}`);
  told(carbon, e, `${whoIs(carbon, e)} declined the silicon you asked for, si:${e.wish.handle} (${e.wish.name}). ${reason ? `Their reason, in their own words: “${reason}”` : 'They gave no reason.'}${others.length ? ` They declined ${listed(others)} too.` : ''}${body.block === true ? ' They don’t want more requests for silicons from you, so don’t ask them again.' : ''} A no is an answer: don’t ask for the same one again unless they say so. If nothing needs saying, reply "no reply needed".`);
  return { ok: true, request: seenAs(carbon, e, session.account.uuid), ...viewFor(session) };
}

function allow(session, who) {
  const key = rights.keyOf(session);
  for (const carbon of [session.account.id, ...(rights.isOrg(key) && rights.may(session, 'settings') ? [key] : [])]) {
    const f = of(carbon);
    const had = Object.entries(f.blocked).filter(([k, b]) => b.id === who || k === who);
    for (const [k] of had) delete f.blocked[k];
    if (!had.length && carbon !== session.account.id) continue;
    save(carbon);
    tell(carbon);
  }
  return viewFor(session);
}

// A silicon is removed: what it asked for goes with it, as its chats do. Where it was asked for itself, and never
// started, nobody waits for it any longer.
export function forget(spec) {
  for (const { carbon, e } of allFrom(spec)) if (e.state === 'waiting') drop(carbon, e);
  for (const carbon of everyone()) {
    for (const e of of(carbon).list.filter((x) => x.state === 'making' && x.made?.handle === spec.handle && (!x.made.uuid || x.made.uuid === spec.uuid))) {
      told(carbon, { ...e, state: 'removed' }, `${whoIs(carbon)} said yes to the silicon you asked for, and removed ${spec.id} again before it was started. Don’t ask for the same one again unless they say so. If nothing needs saying, reply "no reply needed".`);
      drop(carbon, e);
    }
  }
}

// Somebody of whom nothing may stay (org-forget.js): what they asked an organization for goes, and what they answered was answered by
// somebody. Answers the names they had.
export function forgetPerson({ uuid, id }) {
  const names = [];
  for (const carbon of everyone().filter(rights.isOrg)) {
    for (const e of of(carbon).list.filter((x) => x.by.kind === 'carbon' && x.by.uuid === uuid)) { names.push(e.by.name); drop(carbon, e); }
    const answered = of(carbon).list.filter((e) => e.answeredBy?.uuid === uuid);
    for (const e of answered) { names.push(e.answeredBy.name); e.answeredBy = { uuid: null, id: null, name: 'Somebody' }; delete e.reason; }
    const { blocked } = of(carbon);
    const out = [uuid, id].filter((k) => blocked[k]);
    for (const k of out) { names.push(blocked[k].name); delete blocked[k]; }
    if (answered.length || out.length) { save(carbon); tell(carbon); }
  }
  return names;
}

// Beetle stopped while some were being made: one that runs is made, and another says it stopped.
function resume() {
  for (const carbon of everyone()) {
    for (const e of of(carbon).list.filter((x) => x.state === 'making')) {
      const s = e.made ? at(e.made) : null;
      if (s && silicons.load(s.handle).stage === 'deployed') started(carbon, s.handle);
      else { e.problem ||= 'Beetle stopped while it was being made. Open it to finish.'; save(carbon); }
    }
  }
}

// ---------- routes ----------

export function routes(on, iface) {
  on('GET', '/api/silicon-requests', ({ session }) => viewFor(session));
  on('GET', '/api/silicon-requests/:id', ({ session, params }) => { const key = whoseIs(session, params.id); return detail(key, find(key, params.id), session.account.uuid); });
  on('GET', '/api/silicon-requests/:id/picture', ({ session, params, res }) => {
    const e = find(whoseIs(session, params.id), params.id);
    if (!e.wish.picture) throw gone();
    const data = fs.readFileSync(pictureOf(e));
    res.writeHead(200, { 'Content-Type': e.wish.picture.type, 'Content-Length': data.length, 'Cache-Control': 'private, max-age=86400', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': 'default-src \'none\'; sandbox' });
    res.end(data);
  }, { raw: true });
  on('POST', '/api/silicon-requests/:id/create', (ctx) => create(ctx, ctx.params.id), { member: true });
  on('POST', '/api/silicon-requests/:id/decline', ({ session, params, body }) => no(session, params.id, body));
  // The card about one that is answered is put away.
  on('POST', '/api/silicon-requests/:id/close', ({ session, params }) => {
    const key = whoseIs(session, params.id);
    const e = find(key, params.id);
    if (!open(e) && !e.closed) { e.closed = true; save(key); tell(key); }
    return { ok: true };
  });
  // A silicon they blocked may ask again.
  on('DELETE', '/api/silicon-requests/blocked/:silicon', ({ session, params }) => allow(session, decoded(params.silicon)));

  iface('GET', '/silicon-requests', ({ spec }) => ({ items: allFrom(spec).map(ownView).sort((a, b) => b.at.localeCompare(a.at)) }));
  iface('GET', '/silicon-requests/start', start);
  iface('POST', '/silicon-requests', ({ spec, body, carbon, origin }) => ask(spec, body, carbon, origin));
  iface('PUT', '/silicon-requests/:id', ({ spec, params, body }) => change(spec, decoded(params.id), body));
  iface('DELETE', '/silicon-requests/:id', ({ spec, params }) => {
    const { carbon, e } = ownOne(spec, decoded(params.id));
    drop(carbon, e);
    return { ok: true, taken_back: e.id, note: `${nameOf(carbon)} no longer sees it.` };
  });
  try { resume(); } catch (e) { console.error('[beetle] Requests for silicons:', e); }
}

// Tests: as if Beetle had just started.
export function forgetForTests() { files.clear(); times.clear(); busy.clear(); }
export const resumeForTests = resume;
