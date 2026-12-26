// The builds of the pages and of the server, the apps there are, and what the download page gives each device.
// Run from the project folder: node --test test/
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-versions-'));
process.env.BEETLE_DATA = path.join(dir, 'data');
const { config } = await import('../server/config.js');
config.webDir = path.join(dir, 'web');
const put = (rel, text) => { const f = path.join(config.webDir, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); return f; };
put('app.js', 'one');
const versions = await import('../server/versions.js');
const { buildOf, settled } = await import('../pages/serve.js');
const { deviceOf } = await import('../web/get/get.js');
const later = (t, fn) => { const real = Date.now; let add = 0; Date.now = () => real() + add; t.after(() => { Date.now = real; }); return fn((ms) => { add += ms; }); };
after(() => fs.rmSync(dir, { recursive: true, force: true }));

test('the pages’ build changes with what they say, once it settled, and with nothing else', (t) => later(t, (pass) => {
  const build = settled(() => buildOf(config.webDir));
  const first = build();
  assert.match(first, /^[0-9a-f]{12}$/);
  pass(11000);
  const f = put('app.js', 'one');                       // the same file put there again
  fs.utimesSync(f, new Date(), new Date(Date.now() + 5000));
  put('android/Beetle.apk', 'app');
  put('android/version.json', '{"versionCode":2}');
  build(); pass(11000); build(); pass(11000);
  assert.equal(build(), first);
  put('app.js', 'two');
  pass(11000);
  assert.equal(build(), first);                         // seen once: it may be half of an upload
  put('tab/tab.js', 'more');
  pass(11000);
  assert.equal(build(), first);
  pass(11000);
  assert.notEqual(build(), first);
}));

test('an app is offered once its file is there, with its checksum', () => {
  assert.equal(versions.release('macos'), null);
  const v = { versionName: '1.0.0', versionCode: 3, url: 'Beetle.dmg', sha256: crypto.createHash('sha256').update('mac').digest('hex'), minOS: '14.0' };
  put('macos/version.json', JSON.stringify(v));
  assert.equal(versions.release('macos'), null);
  put('macos/Beetle.dmg', 'mac');
  assert.deepEqual(versions.release('macos'), { ...v, url: '/macos/Beetle.dmg' });
  for (const wrong of [{ sha256: undefined }, { url: '../data/secret.json' }, { url: '/etc/passwd' }, { url: 'http://example.com/a.dmg' }, { versionCode: '3' }, { versionName: 'new' }]) {
    put('macos/version.json', JSON.stringify({ ...v, ...wrong }));
    assert.equal(versions.release('macos'), null, JSON.stringify(wrong));
  }
  put('windows/version.json', JSON.stringify({ versionName: '1.0', versionCode: 1, url: 'https://apps.microsoft.com/detail/beetle' }));
  assert.deepEqual(versions.release('windows'), { versionName: '1.0', versionCode: 1, url: 'https://apps.microsoft.com/detail/beetle', sha256: null, minOS: null });
});

test('the server’s build is its own code’s, whatever the pages say', () => {
  const was = versions.build();
  assert.match(was, /^[0-9a-f]{12}$/);
  put('app.js', 'three');
  assert.equal(versions.build(), was);
});

test('GET /api/get names all of them, in the shape older apps read', () => {
  const got = versions.links();
  assert.deepEqual(Object.keys(got), ['android', 'ios', 'macos', 'windows', 'qr']);
  assert.equal(got.android, '/android/Beetle.apk');
});

test('the download page knows each device', () => {
  const ua = { mac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15', iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', android: 'Mozilla/5.0 (Linux; Android 16; Pixel 9) Mobile', windows: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', linux: 'Mozilla/5.0 (X11; Linux x86_64)' };
  assert.deepEqual([deviceOf(ua.mac, 0), deviceOf(ua.mac, 5), deviceOf(ua.iphone, 5), deviceOf(ua.android, 5), deviceOf(ua.windows, 10), deviceOf(ua.linux, 0)], ['macos', 'ios', 'ios', 'android', 'windows', null]);
});
