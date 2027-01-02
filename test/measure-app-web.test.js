// The card for counting in the app, what a window tells once somebody said yes, and Settings → Privacy, in a real window (left
// out where there is no browser). Beetle's answers about counting are the real ones, for somebody made up (standins/measure.js).
//   node --test test/measure-app-web.test.js
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import { createWorld } from './standins/orgs-world.js';
import { hasBrowser, openWindow } from './standins/window.js';

const skip = hasBrowser() ? false : 'no browser on this machine';
const T = { skip, timeout: 60000 };
let world;
let counts;
let url;
const free = () => new Promise((ok) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); }); });
before(async () => {
  if (skip) return;
  world = await createWorld();
  const port = await free();
  url = `http://127.0.0.1:${port}`;
  counts = spawn(process.execPath, ['test/standins/measure.js', '--port', String(port), '--as', 'ask', '--beetle', world.url], { stdio: 'ignore' });
  for (const last = Date.now() + 15000; Date.now() < last && !await fetch(`${url}/standin`).then((r) => r.ok, () => false);) await new Promise((r) => { setTimeout(r, 100); });
});
after(async () => { counts?.kill(); await world?.close(); });

const press = (win, what, sel = 'button') => win.until((s, t) => { const b = [...document.querySelectorAll(s)].find((n) => n.getClientRects().length && !n.closest('[inert]') && (n.dataset.key === t || n.textContent.trim() === t)); b?.click(); return !!b; }, sel, what);
const shows = (win, sel, text) => win.until((s, t) => [...document.querySelectorAll(s)].some((n) => n.innerText.replace(/\s+/g, ' ').includes(t)), sel, text);
const asked = async () => JSON.stringify(await (await fetch(`${url}/standin`)).json());

test('every name the page counts by is one of ours', () => {
  const names = JSON.parse(fs.readFileSync('server/measure-names.json', 'utf8'));
  const code = [...fs.readdirSync('web').filter((f) => f.endsWith('.js')).map((f) => `web/${f}`), 'web/tab/tab.js'].map((f) => [f, fs.readFileSync(f, 'utf8')]);
  const all = (re) => code.flatMap(([f, text]) => [...text.matchAll(re)].map((m) => [f, m[1]]));
  const controls = [...all(/'data-count': '([^']+)'/g), ...all(/\bcount: '([^']+)'/g), ...all(/\bcounted\('([^']+)'/g), ...all(/\.dataset\.count = '([^']+)'/g), ...all(/'((?:composer|silicon|create|group|list|invite|home|device|org|settings)\.[a-z_]+)'/g).filter(([f]) => f === 'web/counted.js')];
  assert.ok(controls.length > 120);
  assert.deepEqual(controls.filter(([, name]) => !Object.hasOwn(names.controls, name)), []);
  assert.deepEqual(all(/(?:measure|counting)\.feature\('([^']+)'/g).filter(([, name]) => !Object.hasOwn(names.features, name)), []);
  assert.deepEqual(all(/measure\.(?:time|clock)\('([^']+)'/g).filter(([, name]) => !Object.hasOwn(names.times, name)), []);
  assert.deepEqual(all(/\['([a-z]+_[a-z_]+)', /g).filter(([f, name]) => f === 'web/counted.js' && !Object.hasOwn(names.settings, name)), []);
});

test('nothing is told before a yes; after it, the names of screens and buttons, never words', T, async () => {
  const win = await openWindow(`${url}/api/dev/accounts?as=c:dev&to=${encodeURIComponent('/')}`);
  try {
    await shows(win, '.side .count-card', 'Help us make Beetle better?');
    assert.equal(await win.run(() => !!document.querySelector('.count-place + .side-foot')), true, 'right above the foot');
    await win.run(() => window.dispatchEvent(new Event('pagehide')));
    assert.ok(!(await asked()).includes('"did"'));
    await press(win, 'Yes, that’s OK', '.count-card button');
    await shows(win, '.count-said', 'Thank you.');
    await win.run(() => document.querySelector('.chat-row[data-key="s:scout"]').click());
    await win.until(() => document.querySelector('.bt-more') && document.querySelectorAll('.bt-msg').length, { frame: '#app' });
    await win.inFrame('#app', () => document.querySelector('.bt-more').click());
    await new Promise((r) => { setTimeout(r, 300); });
    await win.run(() => window.dispatchEvent(new Event('pagehide')));
    for (const last = Date.now() + 5000; Date.now() < last && !(await asked()).includes('chat.more');) await new Promise((r) => { setTimeout(r, 100); });
    const told = (await asked()).match(/"did":\[.*?\]/g).join();
    assert.match(told, /"screen":"chat"/);
    assert.match(told, /"control":"chat\.more"/);
    assert.ok(!/Scout|flat/.test(told));
    assert.deepEqual(win.said, []);
  } finally { await win.close(); }
});

test('how long it took, what was done and which choice was made, by their names alone', T, async () => {
  await fetch(`${url}/standin/as`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"as":"yes"}' });
  const win = await openWindow(`${url}/api/dev/accounts?as=c:dev&to=${encodeURIComponent('/')}`);
  const told = async () => [...(await asked()).matchAll(/"did":(\[.*?\])/g)].flatMap((m) => JSON.parse(m[1]));
  const comes = async (fits, what) => {
    for (const last = Date.now() + 25000; Date.now() < last; await new Promise((r) => { setTimeout(r, 150); })) {
      await win.run(() => window.dispatchEvent(new Event('pagehide')));
      const it = (await told()).find(fits);
      if (it) return it;
    }
    return assert.fail(`${what} was never told: ${JSON.stringify(await told())}`);
  };
  try {
    await win.until(() => document.querySelector('.chat-row[data-key="s:scout"]'));
    await win.run(() => document.querySelector('.chat-row[data-key="s:scout"]').click());
    await win.until(() => document.querySelector('.bt-input textarea') && document.querySelectorAll('.bt-msg').length, { frame: '#app' });
    await comes((r) => r.time === 'open_chat' && Number.isInteger(r.ms), 'opening a chat');
    await win.inFrame('#app', () => { const n = document.querySelector('.bt-input textarea'); n.focus(); document.execCommand('insertText', false, 'The blue kettle'); });
    await win.until(() => { const b = document.querySelector('[data-count="composer.send"]'); if (!b || b.hidden || b.disabled) return false; b.click(); return true; }, { frame: '#app' });
    await comes((r) => r.time === 'send', 'sending');
    await comes((r) => r.feature === 'text' && r.result === 'done', 'the message');
    await comes((r) => r.control === 'composer.send', 'the button');
    await win.run(() => { location.hash = '#/settings/general'; });
    await comes((r) => r.time === 'open_settings', 'opening Settings');
    await win.until(() => { const n = document.querySelector('[data-key="enter"]'); n?.click(); return !!n; });
    await comes((r) => r.setting === 'return_sends' && r.value === 'off', 'the choice');
    assert.ok(!/kettle|Scout/.test(JSON.stringify(await told())));
    assert.deepEqual(win.said, []);
  } finally { await win.close(); }
});

test('Settings → Privacy: the switch, and deleting asks first', T, async () => {
  await fetch(`${url}/standin/as`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"as":"yes"}' });
  const win = await openWindow(`${url}/api/dev/accounts?as=c:dev&to=${encodeURIComponent('/#/settings/privacy')}`, { width: 320, height: 700 });
  try {
    await win.until(() => document.querySelector('[data-key="share-use"]')?.checked);
    assert.equal(await win.run(() => document.documentElement.scrollWidth <= innerWidth), true);
    await press(win, 'use-remove');
    await shows(win, '.modal', 'Delete what we have about how you use Beetle?');
    await press(win, 'Keep it');
    await win.until(() => !document.querySelector('.modal-back:not(.closing)'));
    await win.run(() => document.querySelector('[data-key="share-use"]').click());
    await shows(win, '.toast', 'It’s off. We’re deleting what we had.');
    await shows(win, '[data-setting="use-remove"]', 'nothing new is added');
    assert.deepEqual(win.said, []);
  } finally { await win.close(); }
});

test('signing in says which page of ours led there, by its path alone', T, async () => {
  const win = await openWindow(`${world.url}/guides/first-silicon?utm_source=x#part`);
  try {
    await win.until(() => { const a = document.querySelector('a[href="/signin"]'); a?.click(); return !!a; });
    await win.until(() => document.querySelector('.signin-continue'));
    await win.run(() => { navigation.addEventListener('navigate', (e) => { window.went = e.destination.url; e.preventDefault(); }); document.querySelector('.signin-continue').click(); });
    assert.equal(new URL(await win.until(() => window.went)).search, '?from=%2Fguides%2Ffirst-silicon');
  } finally { await win.close(); }
});
