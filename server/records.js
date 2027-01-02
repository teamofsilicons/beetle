// What Beetle keeps about each Home and each silicon, in its own data, where no Home can reach it.
//
//   data/records/homes/<home>.json      a Home: its carbon, its Linux user (bh-…), the names the carbon
//                                       gave its accounts, sign-ins started and not finished
//   data/records/silicons/<handle>/
//     spec.json                         its settings; spec.dir is where its folder is, under data/
//     credentials.json                  its Silicon Accounts key (STK). Never sent to the browser.
//     interface.json                    the beetle-interface app's login: Beetle's copy, which it checks
//     base.silicon                      the base's own .silicon file, which its file is made from
//
// A silicon's own folder (spec.dir) belongs to its Home: the silicon and its models can change
// anything there. So nothing Beetle relies on is kept there, or read back from there.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import { now, readJson, readText, writeJson, writeText } from './util.js';

// A carbon as a file name: its Home's folder and record, its chat files. c:<handle> is c_<handle>, as
// it always was. Any other id gets a name no c:<handle> can have (x_ and a hash of it), so no two
// carbons ever share a name: anyone may sign in, and their ids are not Beetle's to choose. An organization's Home
// (org:acme) is o_acme, and a room of it (org:acme/<room>) o_acme.<room>: an organization's id holds no dot.
export const safe = (carbon) => {
  const s = String(carbon);
  const org = /^org:([a-z0-9_-]{3,30})(?:\/([a-z0-9]{1,16}))?$/.exec(s);
  if (org) return `o_${org[1]}${org[2] ? `.${org[2]}` : ''}`;
  if (/^c:[\w.-]{1,78}$/.test(s)) return `c_${s.slice(2)}`;
  return `x_${crypto.createHash('sha256').update(s).digest('hex').slice(0, 40)}`;
};
const dir = path.join(config.dataDir, 'records');
const homesDir = path.join(dir, 'homes');
const siliconsDir = path.join(dir, 'silicons');
for (const d of [dir, homesDir, siliconsDir]) fs.mkdirSync(d, { recursive: true, mode: 0o700 });

// A silicon's own handle, and the one Beetle knows it by everywhere: an organization's has the organization after a dot
// (pebble.acme), so two of them may both have a pebble, and so may an individual.
export const HANDLE = /^[a-z0-9][a-z0-9_-]{1,28}[a-z0-9]$/;
export const FULL_HANDLE = /^[a-z0-9][a-z0-9_-]{1,28}[a-z0-9](\.[a-z0-9_-]{3,30})?$/;
const HOME = /^[\w][\w.-]{0,79}$/;

// ---------- Homes ----------

const homeFile = (name) => path.join(homesDir, `${name}.json`);
// A Home by its folder's name (data/homes/<name>), which is its carbon made safe for a file name.
export const homeNamed = (name) => (HOME.test(String(name)) ? readJson(homeFile(name), null) : null);
export const home = (carbon) => homeNamed(safe(carbon));
// The Home an omni folder (data/homes/<name>/.omni) belongs to.
export const homeNameOf = (omniHome) => path.basename(path.dirname(String(omniHome || '')));
export const homeAt = (omniHome) => homeNamed(homeNameOf(omniHome));

// Changes a Home's record in one go: `change` is merged in, or is a function of the record.
export function changeHomeNamed(name, change, carbon) {
  if (!HOME.test(String(name))) throw new Error('That is not a Home.');
  const cur = homeNamed(name) || { labels: {}, created_at: now() };
  if (carbon && cur.carbon && cur.carbon !== carbon) throw new Error(`That Home is ${cur.carbon}'s.`);
  const next = typeof change === 'function' ? change(cur) : { ...cur, ...change };
  if (carbon) next.carbon = carbon;
  writeJson(homeFile(name), next);
  return next;
}
export const changeHome = (carbon, change) => changeHomeNamed(safe(carbon), change, carbon);

export function homes() {
  let names = [];
  try { names = fs.readdirSync(homesDir).filter((f) => f.endsWith('.json')); } catch { /* none yet */ }
  return names.map((f) => ({ name: f.slice(0, -5), ...readJson(path.join(homesDir, f), {}) })).filter((h) => HOME.test(h.name));
}

// The key of the Home a silicon runs in: its carbon's id, org:<id> for an organization's, and org:<id>/<room> for one kept
// apart from the organization's other silicons. Everything that needs its Home asks here, never `owner`.
export const homeKey = (spec) => (spec.room && String(spec.owner).startsWith('org:') ? `${spec.owner}/${spec.room}` : spec.owner);

// ---------- silicons ----------

const recordOf = (handle) => path.join(siliconsDir, handle);
const fileIn = (handle, name) => path.join(recordOf(handle), name);
export const has = (handle) => FULL_HANDLE.test(handle) && fs.existsSync(fileIn(handle, 'spec.json'));
export const spec = (handle) => (FULL_HANDLE.test(handle) ? readJson(fileIn(handle, 'spec.json'), null) : null);
export const handles = () => {
  try { return fs.readdirSync(siliconsDir).filter(has); } catch { return []; }
};

// Its spec, written; never written back into being after its record was removed.
export function saveSpec(s, { create = false } = {}) {
  if (!FULL_HANDLE.test(s.handle)) throw new Error('That is not a silicon.');
  if (!create && !fs.existsSync(recordOf(s.handle))) return false;
  fs.mkdirSync(recordOf(s.handle), { recursive: true, mode: 0o700 });
  writeJson(fileIn(s.handle, 'spec.json'), s);
  return true;
}

export const key = (handle) => readJson(fileIn(handle, 'credentials.json'), null)?.stk || null;
export const saveKey = (handle, stk) => writeJson(fileIn(handle, 'credentials.json'), { stk, saved_at: now() });
export const login = (handle) => readJson(fileIn(handle, 'interface.json'), null);
export const saveLogin = (handle, l) => writeJson(fileIn(handle, 'interface.json'), l);
export const baseText = (handle) => readText(fileIn(handle, 'base.silicon'), '');
export const saveBase = (handle, text) => (text == null ? fs.rmSync(fileIn(handle, 'base.silicon'), { force: true }) : writeText(fileIn(handle, 'base.silicon'), text, 0o600));

// What people did that it has not taken yet (`waiting`, supervisor.js, give), and the keys of the last
// ones it took (`done`), so one an app sends again is heard once.
export const held = (handle) => ({ waiting: [], done: [], ...readJson(fileIn(handle, 'held.json'), {}) });
export function saveHeld(handle, h) {
  if (!fs.existsSync(recordOf(handle))) return false;      // removed meanwhile
  writeJson(fileIn(handle, 'held.json'), h);
  return true;
}

// A removed silicon's record goes beside its folder in the trash.
export function trash(handle, into) {
  if (!fs.existsSync(recordOf(handle))) return;
  fs.mkdirSync(path.dirname(into), { recursive: true, mode: 0o700 });
  fs.renameSync(recordOf(handle), `${into}-record`);
}

// ---------- moving in: records that used to be inside silicon folders ----------

// Before this, a silicon's records were in <its folder>/.beetle/, where the silicon itself could
// change them. Each one found there is moved here once, and Beetle reads only this copy from then
// on. The login the beetle-interface app reads stays in the folder: it is the silicon's own.
// Runs before any folder is handed to its Home's user, while Beetle can still read them all. A
// folder that is no longer Beetle's own is a Home's: whatever is in it is the Home's to say, and it
// is left alone. Nothing one folder holds stops the others moving in, or Beetle starting.
const MOVED = ['spec.json', 'credentials.json', 'interface.json', 'base.silicon'];
const beetles = (p) => { try { const st = fs.lstatSync(p); return st.isDirectory() && st.uid === process.getuid(); } catch { return false; } };
export function moveIn(siliconsFolder = path.join(config.dataDir, 'silicons')) {
  const moved = [];
  let names = [];
  try { names = fs.readdirSync(siliconsFolder); } catch { return moved; }
  for (const handle of names) {
    if (!HANDLE.test(handle) || has(handle)) continue;
    const beetle = path.join(siliconsFolder, handle, '.beetle');
    if (!beetles(path.join(siliconsFolder, handle)) || !beetles(beetle)) continue;
    const plain = (f) => {
      try { const st = fs.lstatSync(path.join(beetle, f)); return st.isFile() && st.size < 4e6; } catch { return false; }
    };
    try {
      if (!plain('spec.json')) continue;
      const s = readJson(path.join(beetle, 'spec.json'), null);
      if (!s || typeof s !== 'object' || s.handle !== handle) continue;
      fs.mkdirSync(recordOf(handle), { recursive: true, mode: 0o700 });
      for (const f of MOVED.slice(1)) if (plain(f)) fs.copyFileSync(path.join(beetle, f), fileIn(handle, f));
      for (const f of fs.readdirSync(recordOf(handle))) fs.chmodSync(fileIn(handle, f), 0o600);
      s.dir ||= path.join('silicons', handle);
      writeJson(fileIn(handle, 'spec.json'), s);
      for (const f of ['spec.json', 'credentials.json', 'base.silicon']) fs.rmSync(path.join(beetle, f), { force: true });
      moved.push(handle);
    } catch (e) {
      console.error(`[beetle] Could not move Beetle's records of si:${handle} out of its folder: ${e.message}`);
    }
  }
  return moved;
}

// Before this, a Home's notes (home.json) were in the Home's own folder.
export function moveHomeNotesIn(homesFolder = path.join(config.dataDir, 'homes')) {
  const moved = [];
  let names = [];
  try { names = fs.readdirSync(homesFolder); } catch { return moved; }
  for (const name of names) {
    if (!HOME.test(name) || !beetles(path.join(homesFolder, name))) continue;
    const file = path.join(homesFolder, name, 'home.json');
    let st = null;
    try { st = fs.lstatSync(file); } catch { continue; }
    if (!st.isFile() || st.size > 4e6) continue;
    try {
      const notes = readJson(file, null);
      if (notes && typeof notes === 'object') {
        changeHomeNamed(name, (cur) => ({ ...notes, ...cur, labels: { ...(notes.labels || {}), ...(cur.labels || {}) } }));
        moved.push(name);
      }
      fs.rmSync(file, { force: true });
    } catch (e) {
      console.error(`[beetle] Could not move the notes of the Home ${name} into Beetle's records: ${e.message}`);
    }
  }
  return moved;
}
