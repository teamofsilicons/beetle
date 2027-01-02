// What is said at the moments that matter, in a real window (left out where there is no browser): a silicon asks for a part of
// a device, signing out, letting go of what wasn't sent, and Beetle's own question before the browser asks about notifications
// (docs/sensitive-words.md).   node --test test/words-web.test.js
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from './standins/orgs-world.js';
import { hasBrowser, openWindow } from './standins/window.js';

const skip = hasBrowser() ? false : 'no browser on this machine';
const T = { skip, timeout: 90000 };
let world;
before(async () => { if (!skip) world = await createWorld(); });
after(async () => { await world?.close(); });

const open = (to = '/', size) => openWindow(`${world.url}/api/dev/accounts?as=c:dev&to=${encodeURIComponent(to)}`, size);
const shows = (win, sel, text) => win.until((s, t) => [...document.querySelectorAll(s)].some((n) => n.getClientRects().length && n.innerText.replace(/\s+/g, ' ').includes(t)), sel, text);
const press = (win, what, within = 'body') => win.until((t, w) => { const b = [...document.querySelectorAll(`${w} button, ${w} summary`)].find((n) => n.getClientRects().length && !n.disabled && n.textContent.trim() === t); b?.click(); return !!b; }, what, within);
const gone = (win, sel) => win.until((s) => !document.querySelector(s), sel);
const picture = (win, name) => (process.env.PICTURES ? win.picture(`${process.env.PICTURES}/${name}.png`) : null);
const ask = async (handle, route, body) => { const r = await world.silicon(handle, 'POST', route, body); assert.ok(r.status < 300, JSON.stringify(r.body)); };
const answers = (win) => win.run(() => [...document.querySelectorAll('.modal footer .btn')].map((b) => ({ says: b.textContent, kind: b.className, heard: b.getAttribute('aria-label') })));

test('a silicon asks for a part of a phone: in its own words, no answer stands out, and what follows is said', T, async () => {
  await world.ok('c:dev', 'PUT', '/api/phone/devices/phone-0001-abcd', { platform: 'android', name: 'Pixel', app: '9.9.9', app_code: 999, can: { calendar: 'on', contacts: 'on', permits: true, choices: true, notify: true } });
  const win = await open('/', { width: 375, height: 700 });
  try {
    await ask('scout', '/phone/requests', { caps: ['calendar'], why: 'to plan your week' });
    await shows(win, '.modal h2', 'would like to use your calendar');
    await shows(win, '.modal', 'It can see, add, change and delete your events.');
    await shows(win, '.modal', '“To plan your week.”');
    await picture(win, 'w-ask');
    const now = await answers(win);
    assert.deepEqual(now.map((b) => b.says), ['Decide later', 'Deny', 'Ask each time', 'Always allow']);
    assert.equal(new Set(now.slice(1).map((b) => b.kind)).size, 1, 'the three look alike');
    assert.ok(now.slice(1).every((b) => b.heard.startsWith(`${b.says}: `)));
    await press(win, 'What happens with it?', '.modal');
    await shows(win, '.modal details', 'your other silicons can read those');
    await picture(win, 'w-ask-more');
    await press(win, 'Always allow', '.modal');
    await shows(win, '.toast', 'can use your calendar now.');
    await ask('scout', '/phone/requests', { caps: ['contacts'], why: 'to find people' });
    await press(win, 'Deny', '.modal');
    await shows(win, '.toast', 'You can change that in Devices.');
  } finally { await win.close(); }
});

test('for what reaches into a computer, asking each time comes first', T, async () => {
  const win = await open();
  try {
    await shows(win, '.foot-me', '');
    const order = await win.run(async () => {
      const phone = await import('/phone.js');
      const now = { devices: [{ id: 'm', can_ask: true }], silicons: [], requests: [], caps: [] };
      phone.took(now);
      const q = (caps, there = []) => phone.answers({ caps, only_there: there, silicon: { name: 'Scout' }, title: 'Scout would like to do this', source: { id: 'm', name: 'Mac' } }).map((a) => a[1]);
      return [q(['terminal']), q(['files']), q(['automation']), q(['calendar']), q(['terminal'], ['terminal'])];
    });
    assert.deepEqual(order, [...Array(3).fill(['Ask each time', 'Always allow', 'Deny']), ['Deny', 'Ask each time', 'Always allow'], ['Deny']]);
  } finally { await win.close(); }
});

test('signing out warns only of what would be lost', T, async () => {
  const win = await open();
  const out = async () => {
    await win.until(() => { const b = document.querySelector('.foot-me'); b?.click(); return !!b; });
    await press(win, 'Sign out', '.menu');
  };
  try {
    await shows(win, '.foot-me', '');
    await out();
    await shows(win, '.modal', 'Everything is there when you come back.');
    assert.equal(await win.run(() => !!document.querySelector('.modal .btn.danger')), false);
    await press(win, 'Stay', '.modal');
    await gone(win, '.modal');
    await win.run(() => { for (const n of ['aaaaaaaaaa', 'bbbbbbbbbb']) localStorage.setItem(`beetle:out:c:dev:s:scout:${n}`, JSON.stringify({ v: 1, nonce: n, text: 'Not yet', attachments: [], at: new Date().toISOString() })); });
    await out();
    await shows(win, '.modal', '2 messages haven’t gone out yet, and would be lost. Everything else is there when you come back.');
    await picture(win, 'w-out');
    await press(win, 'Stay', '.modal');
    await gone(win, '.modal');
  } finally { await win.close(); }
});

test('before the browser asks about notifications Beetle does, once, and after an answer that took a while', T, async () => {
  const win = await open();
  try {
    await shows(win, '.foot-me', '');
    await win.run(async () => {
      window.Notification = class { static permission = 'default'; static async requestPermission() { window.askedFor = true; this.permission = 'granted'; return 'granted'; } };
      window.an = await import('/ask-notify.js');
      an.works('scout', true); an.works('scout', false); an.answered('scout', 'Scout');
    });
    assert.equal(await win.run(() => an.card().hidden), true, 'a quick answer asks nothing');
    await win.run(() => { an.works('scout', true, Date.now() - 40000); an.answered('scout', 'Scout'); });
    await shows(win, '.trust-card', 'Want to know when Scout answers?');
    assert.equal(await win.run(() => !!window.askedFor), false, 'the browser hasn’t asked yet');
    await picture(win, 'w-notify');
    await press(win, 'Turn on', '.trust-card');
    await win.until(() => window.askedFor && localStorage.getItem('beetle.notify') === '1' && an.card().hidden);
    await win.run(() => { Notification.permission = 'default'; an.answered('scout', 'Scout'); });
    assert.equal(await win.run(() => an.card().hidden), true, 'and never again');
  } finally { await win.close(); }
});
