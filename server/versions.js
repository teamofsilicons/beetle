// Which Beetle this is: the build of this server, which every API answer names (`x-beetle-build`), and the
// newest of Beetle's apps for each kind of device (GET /api/get). An app or a page that sees the build change
// looks whether there is a new one of itself. (The pages have a build of their own: pages/serve.js.)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from './config.js';
import { filesIn, idOf } from './files.js';
import * as phone from './phone.js';
import { readJson } from './util.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const now = idOf(here, filesIn(here));      // the code that runs, as it was when it started
export const build = () => now;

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

// Where each app is to be had. `android` and `ios` are addresses, as apps from before the others read them.
export function links() {
  const ios = config.iosUrl || null;
  const iosRelease = ios && phone.availableIOS(ios, readJson(path.join(config.webDir, 'ios/version.json'), null));
  return { android: webFile('android/Beetle.apk'), ios, macos: release('macos'), windows: release('windows'), qr: webFile('get/qr.svg'), ...(iosRelease ? { iosRelease } : {}) };
}
