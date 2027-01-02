// The card for counting in the app, what a window tells once somebody said yes, and Settings → Privacy, in a real window (left
// out where there is no browser). Beetle's answers about counting are the real ones, for somebody made up (standins/measure.js).
//   node --test test/measure-app-web.test.js
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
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

const press = (win, what, sel = 'button') => win.until((s, t) => { const b = [...document.querySelectorAll(s)].find((n) => n.getClientRects().length && (n.dataset.key === t || n.textContent.trim() === t)); b?.click(); return !!b; }, sel, what);
const shows = (win, sel, text) => win.until((s, t) => [...document.querySelectorAll(s)].some((n) => n.innerText.replace(/\s+/g, ' ').includes(t)), sel, text);
const asked = async () => JSON.stringify(await (await fetch(`${url}/standin`)).json());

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
