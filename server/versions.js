// Which Beetle this is: the build of the web and of this server, which every API answer names
// (`x-beetle-build`), and the newest of Beetle's apps for each kind of device (GET /api/get). A page or an
// app that learns it is behind offers its one step to the new one.
//
// The build is made of what the files say, not of when they were written, so putting the same Beetle on the
// server again, or starting it again, asks nobody to refresh.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from './config.js';
import * as phone from './phone.js';
import { readJson } from './util.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const CODE = /\.(js|mjs|css|html|json)$/;
// The apps' own files are not part of the web: a new one is told of by its version.json, and what is new in it by news/.
const APPS = new Set(['android', 'ios', 'macos', 'windows', 'news']);

function filesIn(dir, skip = new Set(), out = []) {
  let list = [];
  try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const d of list.sort((a, b) => (a.name < b.name ? -1 : 1))) {
    if (skip.has(d.name) || d.name.startsWith('.')) continue;
    const file = path.join(dir, d.name);
    if (d.isDirectory()) filesIn(file, new Set(), out); else if (CODE.test(d.name)) out.push(file);
  }
  return out;
}
const sums = new Map();                    // file -> { stamp, sum }: read again only when it changed
function sumOf(file) {
  let st;
  try { st = fs.statSync(file); } catch { return ''; }
  const stamp = `${st.size}-${st.mtimeMs}`;
  let s = sums.get(file);
  if (s?.stamp !== stamp) sums.set(file, s = { stamp, sum: crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex') });
  return s.sum;
}
const idOf = (root, files, seed = '') => {
  const h = crypto.createHash('sha256').update(seed);
  for (const f of files) h.update(`${path.relative(root, f)}\0${sumOf(f)}\n`);
  return h.digest('hex').slice(0, 12);
};

const server = idOf(here, filesIn(here));   // the code that runs, as it was when it started
const web = () => idOf(config.webDir, filesIn(config.webDir, APPS), server);
let now = web();
let next = now;
let looked = Date.now();
// Files being put in place one after the other are not a build: a new one counts once two looks, ten
// seconds apart, saw the same.
export function build() {
  if (Date.now() - looked > 10000) {
    looked = Date.now();
    const seen = web();
    if (seen === next) now = seen;
    next = seen;
  }
  return now;
}

// ---------- the apps ----------

const webFile = (rel) => (fs.existsSync(path.join(config.webDir, rel)) ? `/${rel}` : null);
const NUMBERS = /^\d+(\.\d+){1,3}$/;
// web/<platform>/version.json, once what it names is really there: a file here ("Beetle.dmg", or
// "/macos/Beetle.dmg") with its checksum, or an https address (the Microsoft Store).
export function release(platform) {
  const v = readJson(path.join(config.webDir, platform, 'version.json'), null);
  if (!v || !NUMBERS.test(v.versionName || '') || !Number.isSafeInteger(v.versionCode) || v.versionCode <= 0 || typeof v.url !== 'string') return null;
  const sha256 = /^[0-9a-f]{64}$/i.test(v.sha256 || '') ? v.sha256.toLowerCase() : null;
  let url = null;
  if (/^https:\/\//.test(v.url)) url = v.url;
  else {
    const rel = path.posix.normalize(v.url.startsWith('/') ? v.url.slice(1) : `${platform}/${v.url}`);
    // An app that updates itself checks what it got: one without a checksum is not offered.
    if (rel.startsWith(`${platform}/`) && sha256) url = webFile(rel);
  }
  if (!url) return null;
  return { versionName: v.versionName, versionCode: v.versionCode, url, sha256, minOS: typeof v.minOS === 'string' && NUMBERS.test(`${v.minOS}.0`) ? v.minOS : null };
}
export const androidRelease = () => readJson(path.join(config.webDir, 'android/version.json'), null);

// What is new in a version, a few plain lines: web/news/apps.json, { macos: { "1.3.0": ["…"] }, … }. Whoever
// releases an app writes them there.
export function newsOf(platform, version) {
  const lines = readJson(path.join(config.webDir, 'news/apps.json'), null)?.[platform]?.[version];
  return Array.isArray(lines) ? lines.filter((l) => typeof l === 'string' && l.trim()).slice(0, 8) : [];
}
const withNews = (platform, r) => {
  const news = r ? newsOf(platform, r.versionName) : [];
  return news.length ? { ...r, news } : r;
};

// Where each app is to be had. `android` and `ios` are addresses, as apps from before the others read them.
export function links() {
  const ios = config.iosUrl || null;
  const iosRelease = ios && phone.availableIOS(ios, readJson(path.join(config.webDir, 'ios/version.json'), null));
  return { web: { build: build() }, android: webFile('android/Beetle.apk'), ios, macos: withNews('macos', release('macos')), windows: withNews('windows', release('windows')), qr: webFile('get/qr.svg'), ...(iosRelease ? { iosRelease: withNews('ios', iosRelease) } : {}) };
}

// Settings, "Updates and apps" (GET /api/apps): every app there is, its newest version, what is new in it, and the
// carbon's own devices that have it, each with its version and whether a newer one waits for it.
const NAMES = { macos: 'Mac', windows: 'Windows', ios: 'iPhone and iPad', android: 'Android' };
export function appsFor(carbon) {
  const all = links();
  const droid = all.android ? androidRelease() : null;
  const out = { macos: all.macos, windows: all.windows, ios: all.ios && { url: all.ios, ...all.iosRelease }, android: all.android && { url: all.android, versionName: droid?.versionName, versionCode: droid?.versionCode, news: newsOf('android', droid?.versionName) } };
  const devices = phone.appsOf(carbon);
  return {
    page: '/get', qr: all.qr,
    apps: Object.entries(NAMES).map(([id, name]) => {
      const r = out[id] || null;
      const theirs = devices.filter((d) => d.platform === id).map((d) => ({ name: d.name || d.model || d.kind, kind: d.kind, version: d.version, build: d.code, seen_at: d.seen_at, waits: phone.waitsFor(d, r) }));
      return { id, name, url: r?.url || null, version: r?.versionName || null, build: r?.versionCode || null, min_os: r?.minOS || null, news: r?.news || [], devices: theirs };
    }).filter((a) => a.url || a.devices.length),
  };
}
