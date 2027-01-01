// The build every answer names, the apps there are, and what the download page gives each device.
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
const { newer, fits } = await import('../server/newer.js');
const phone = await import('../server/phone.js');
const ME = { sid: 'dev', mode: 'dev', account: { id: 'c:ana', uuid: '00000000-0000-4000-8000-0000000000a2', display_name: 'Ana' }, tokens: {} };
const { deviceOf } = await import('../web/get/get.js');
const later = (t, fn) => { const real = Date.now; let add = 0; Date.now = () => real() + add; t.after(() => { Date.now = real; }); return fn((ms) => { add += ms; }); };
after(() => { fs.rmSync(dir, { recursive: true, force: true }); setTimeout(() => process.exit(0), 50).unref(); });

test('the build changes with what the web says, once it settled, and with nothing else', (t) => later(t, (pass) => {
  const first = versions.build();
  assert.match(first, /^[0-9a-f]{12}$/);
  pass(11000);
  const f = put('app.js', 'one');                       // the same file put there again
  fs.utimesSync(f, new Date(), new Date(Date.now() + 5000));
  put('android/Beetle.apk', 'app');
  put('android/version.json', '{"versionCode":2}');
  versions.build(); pass(11000); versions.build(); pass(11000);
  assert.equal(versions.build(), first);
  put('app.js', 'two');
  pass(11000);
  assert.equal(versions.build(), first);                // seen once: it may be half of an upload
  put('tab/tab.js', 'more');
  pass(11000);
  assert.equal(versions.build(), first);
  pass(11000);
  assert.notEqual(versions.build(), first);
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

test('GET /api/get names all five, in the shape older apps read', () => {
  const got = versions.links();
  assert.deepEqual(Object.keys(got), ['web', 'android', 'ios', 'macos', 'windows', 'qr']);
  assert.equal(got.android, '/android/Beetle.apk');
  assert.equal(got.web.build, versions.build());
});

// The same cases as in every app's own tests (NewerTests.swift, NewerTest.kt, NewerTests.cs).
const CASES = [
  // have, offered, newer
  [['1.3.1', 9], ['1.3.0', 6], false],
  [['1.3.1', 9], ['1.3.0', 12], false],
  [['1.3.0', 6], ['1.3.1', 9], true],
  [['1.3.0', 6], ['1.3.0', 6], false],
  [['1.3.0', 6], ['1.3.0', 7], true],
  [['1.3.0', 7], ['1.3.0', 6], false],
  [['1.9.0', 20], ['1.10.0', 21], true],
  [['1.10.0', 21], ['1.9.0', 22], false],
  [['1.3', 6], ['1.3.0', 6], false],
  [['1.9.0', null], ['1.10.0', 16], true],
  [['1.10.0', null], ['1.10.0', 16], false],
  [['dev', 5], ['1.3.0', 6], true],
  [['dev', null], ['1.3.0', 6], false],
  [['1.3.0', 6], [null, null], false],
];
test('newer is newer, and not only different', () => {
  const v = ([name, code]) => ({ name, code });
  for (const [have, out, is] of CASES) assert.equal(newer(v(have), v(out)), is, `${have} → ${out}`);
  assert.equal(newer(null, v(['1.0', 1])), false);
  assert.deepEqual([fits('15.2', '14.0'), fits('13.6.1', '14.0'), fits('14', '14.0'), fits(null, '14.0'), fits('10.0.22631', '10.0.26100')], [true, false, true, true, false]);
});

test('what is new comes with the version it is in, and Settings hears which device has what', () => {
  put('news/apps.json', JSON.stringify({ macos: { '1.0.0': ['Faster.', '', 7], '2.0.0': ['Not out yet.'] }, windows: 'nothing' }));
  put('macos/version.json', JSON.stringify({ versionName: '1.0.0', versionCode: 3, url: 'Beetle.dmg', sha256: 'a'.repeat(64), minOS: '14.0' }));
  const before = versions.build();
  const got = versions.links();
  assert.deepEqual(got.macos.news, ['Faster.']);
  assert.equal(got.windows.news, undefined);
  assert.equal(versions.build(), before);               // news of the apps asks no page to refresh
  phone.register(ME, 'mac-of-mine', { platform: 'macos', name: 'MacBook', os: '15.0', app: '0.9.0', app_code: 2 });
  const { apps, page } = versions.appsFor('c:ana');
  assert.equal(page, '/get');
  const mac = apps.find((a) => a.id === 'macos');
  assert.deepEqual([mac.name, mac.version, mac.build, mac.news, mac.devices.map((d) => [d.name, d.version, d.waits])], ['Mac', '1.0.0', 3, ['Faster.'], [['MacBook', '0.9.0', true]]]);
  assert.deepEqual(apps.map((a) => a.id), ['macos', 'windows', 'android']);      // no link to an iPhone app here
  assert.deepEqual(versions.appsFor('c:nobody').apps.find((a) => a.id === 'macos').devices, []);
});

test('the download page knows each device', () => {
  const ua = { mac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15', iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', android: 'Mozilla/5.0 (Linux; Android 16; Pixel 9) Mobile', windows: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', linux: 'Mozilla/5.0 (X11; Linux x86_64)' };
  assert.deepEqual([deviceOf(ua.mac, 0), deviceOf(ua.mac, 5), deviceOf(ua.iphone, 5), deviceOf(ua.android, 5), deviceOf(ua.windows, 10), deviceOf(ua.linux, 0)], ['macos', 'ios', 'ios', 'android', 'windows', null]);
});
