// The line that says a newer app waits (web/waits.js), and what the download page says to do (web/get/get.js).
//   node --test test/app-notice.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { noticeFor } from '../web/waits.js';
import { stepsOf } from '../web/get/get.js';

const have = { installed: true, macos: { url: '/macos/Beetle.dmg' }, windows: null };
const said = (download, on, gone) => { const n = noticeFor(download, on, gone); return n && `${n.id} ${n.version || ''}`.trim(); };

test('nothing waits, nothing is said', () => {
  assert.equal(said(null, 'macos'), null);
  assert.equal(said(have, 'macos'), null);
});

test('put away is for that app and that version', () => {
  const d = { ...have, macosUpdate: '1.4.0', iosUpdate: '1.0.2' };
  assert.equal(said(d, 'macos'), 'macos 1.4.0');
  assert.equal(said(d, 'macos', { macos: '1.4.0' }), 'ios 1.0.2', 'the next thing worth a line');
  assert.equal(said(d, 'macos', { macos: '1.4.0', ios: '1.0.2' }), null);
  assert.equal(said({ ...d, macosUpdate: '1.4.1' }, 'macos', { macos: '1.4.0', ios: '1.0.2' }), 'macos 1.4.1', 'the next version shows again');
});

test('a computer’s app is only spoken of on that computer', () => {
  const d = { ...have, macosUpdate: '1.4.0', windowsUpdate: '1.3.0' };
  assert.equal(said(d, 'windows'), 'windows 1.3.0');
  assert.equal(said(d, 'android'), null);
  assert.equal(said({ ...have, androidUpdate: '1.15.0' }, 'ios'), null);
});

test('no app yet: where to get one, until it is put away', () => {
  const none = { installed: false, macos: { url: '/macos/Beetle.dmg' } };
  assert.equal(noticeFor(none, 'macos').label, 'Get Beetle for Mac');
  assert.equal(noticeFor(none, null).label, 'Get the app');
  assert.equal(said(none, 'macos', { app: 'all' }), null);
  assert.equal(said({ ...none, androidUpdate: '1.15.0' }, 'macos', { app: 'all' }), 'android 1.15.0', 'an update is another thing');
});

test('the download page names the file it started', () => {
  assert.equal(stepsOf('macos', 'Beetle.dmg')[0][0], 'Open Beetle.dmg');
  assert.equal(stepsOf('macos', 'Beetle.dmg')[1][0], 'Drag the beetle into Applications');
  assert.equal(stepsOf('windows', 'Beetle-Setup-1.2.0-x64.exe').length, 3);
});
