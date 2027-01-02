// What comes in for every account that is signed in in this browser, in a real window (left out where there is no browser):
// a message and a call each say whose they are and open in that account, and each account is as loud as it was set to.
//   node --test test/accounts-notify-web.test.js
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from './standins/orgs-world.js';
import { hasBrowser, openWindow } from './standins/window.js';

const skip = hasBrowser() ? false : 'no browser on this machine';
const T = { skip, timeout: 60000 };
let world;
before(async () => { if (!skip) world = await createWorld(); });
after(async () => { await world?.close(); });

// Each window notes what its feed says, and can be given its list of accounts only after a while (`slow`, in milliseconds).
async function open(who, to = '/', { slow = 0, ...size } = {}) {
  const win = await openWindow('about:blank', size);
  await win.say('Page.addScriptToEvaluateOnNewDocument', { source: `(() => {
    const Feed = window.EventSource;
    window.fed = [];
    window.EventSource = class extends Feed { constructor(...a) { super(...a); this.addEventListener('message', (m) => window.fed.push(JSON.parse(m.data))); } };
    const ask = window.fetch;
    window.fetch = async (...a) => { const got = await ask(...a); if (${slow} && String(a[0]?.url || a[0]).includes('/api/device/accounts')) await new Promise((r) => setTimeout(r, ${slow})); return got; };
  })()` });
  await win.go(`${world.url}/api/dev/accounts?as=${who}&to=${encodeURIComponent(to)}`);
  return win;
}
// Its feed is open for this account too. A message or a call made up before that is lost, as the host keeps nothing of it.
const listens = (win, who) => win.until((id) => window.fed.some((e) => e.type === 'calls' && e.for === id), who);
const event = (who, body) => world.ok(who, 'POST', '/api/dev/orgs/event', body);
const shows = (win, sel, text) => win.until((s, t) => [...document.querySelectorAll(s)].some((n) => n.innerText.replace(/\s+/g, ' ').includes(t)), sel, text);
// Notifications are allowed and noted instead of shown, and the person looks at another window.
async function elsewhere(win) {
  await win.until(() => document.querySelector('.foot-me'));
  await win.run(() => {
    localStorage.setItem('beetle.notify', '1');
    window.noted = [];
    window.looks = false;
    window.Notification = class { static permission = 'granted'; constructor(title, how) { Object.assign(this, { title, ...how }); window.noted.push(this); } close() { this.closed = true; } };
    Object.defineProperty(document, 'hasFocus', { value: () => window.looks });
    window.dispatchEvent(new Event('blur'));
  });
  await new Promise((r) => setTimeout(r, 500));
}
const noted = (win) => win.run(() => window.noted.map((n) => `${n.title}: ${n.body}`));
const heard = (win, what) => win.until((t) => window.noted.some((n) => `${n.title}: ${n.body}` === t), what);
const muteOf = async (who) => (await world.ok(who, 'GET', '/api/notify'));
// What the server keeps, once it does: a page shows a choice before that.
async function kept(who, fits) {
  for (const last = Date.now() + 25000; Date.now() < last; await new Promise((r) => { setTimeout(r, 50); })) { const now = await muteOf(who); if (fits(now)) return now; }
  return assert.fail(`${who}’s choice was never kept: ${JSON.stringify(await muteOf(who))}`);
}

test('a message and a call for another account say whose they are, and open there', T, async () => {
  const win = await open('c:dev.acme,c:dev');
  try {
    await elsewhere(win);
    await listens(win, 'c:dev');
    // Also the first one of a chat that wasn't in the list before.
    await event('c:dev', { type: 'message', from: 'c:ana', text: 'Climbing at six?' });
    await heard(win, 'Ana Ruiz · Individual: Climbing at six?');
    await event('c:dev', { type: 'message', from: 'c:ana', text: 'Climbing at seven?' });
    await heard(win, 'Ana Ruiz · Individual: Climbing at seven?');
    await event('c:dev.acme', { type: 'message', text: 'The press release is ready.' });
    await heard(win, 'Ana Ruiz · Acme: The press release is ready.');
    assert.equal(await win.run(() => window.noted.filter((n) => /seven/.test(n.body))[0].tag.startsWith('beetle:c:dev ')), true, 'the same in a tab of the other account, so two tabs show one');
    await event('c:dev', { type: 'ring' });
    await heard(win, 'Pebble is calling · Individual: Open Beetle to answer.');
    await shows(win, '.ringing', 'Pebble AI · Individual');
    assert.equal(await win.run(() => location.pathname), '/@dev.acme/');
    await win.run(() => { window.looks = true; window.noted.find((n) => /seven/.test(n.body)).onclick(); });
    await win.until(() => location.pathname === '/@dev/' && location.hash.startsWith('#/c/'));
    await shows(win, '.foot-me', 'Individual');
  } finally { await win.close(); }
});

test('answering a call for another account goes over to it, after the word about recording', T, async () => {
  const win = await open('c:dev.acme,c:dev', '/', { width: 390, height: 780 });
  try {
    await win.until(() => document.querySelector('.foot-me'));
    await listens(win, 'c:dev');
    await event('c:dev', { type: 'ring' });
    await win.until(() => { const b = document.querySelector('.ringing .answer'); b?.click(); return !!b; });
    await shows(win, '.modal', 'Every call is recorded and written down');
    assert.equal(await win.run(() => location.pathname), '/@dev.acme/', 'nothing changes before the yes');
    await win.until(() => { const b = [...document.querySelectorAll('.modal footer button')].find((n) => n.textContent === 'Agree and answer'); b?.click(); return !!b; });
    await win.until(() => location.pathname === '/@dev/');
    await shows(win, '.call', 'Pebble');
    assert.deepEqual(await win.run(() => [localStorage.getItem('beetle:call-notice:c:dev'), localStorage.getItem('beetle:call-notice:c:dev.acme')]), ['3', null], 'the yes is that account’s alone');
  } finally { await win.close(); }
});

test('a call for another account rings also where the list of accounts comes after it', T, async () => {
  const win = await open('c:dev.acme,c:dev', '/', { width: 390, height: 780, slow: 2500 });
  try {
    await listens(win, 'c:dev');
    await event('c:dev', { type: 'ring' });
    await win.until(() => window.fed.some((e) => e.type === 'call.ring'));
    assert.equal(await win.run(() => localStorage.getItem('beetle:accounts')), null, 'the list is still on its way');
    await shows(win, '.ringing', 'Pebble AI · Individual');
  } finally { await win.close(); }
});

test('each account has its own mute and quiet hours, and a muted one says nothing', T, async () => {
  const win = await open('c:dev.acme,c:dev', '/#/settings/notifications', { width: 320, height: 700 });
  const set = (sel, value) => win.until((s, v) => { const n = document.querySelector(s); if (!n) return false; n.value = v; n.dispatchEvent(new Event('change', { bubbles: true })); return true; }, sel, value);
  try {
    await shows(win, '.hub-label', 'Acme, on all your devices');
    await win.until(() => { const n = document.querySelector('[data-setting="quiet"] input'); n?.click(); return !!n; });
    await win.until(() => { const n = document.querySelector('.day-chips [aria-label="Sunday"]'); n?.click(); return !!n; });
    await win.until(() => document.querySelector('.day-chips [aria-label="Sunday"]')?.getAttribute('aria-pressed') === 'false');
    const hours = await kept('c:dev.acme', (n) => n.quiet?.days.length === 6);
    assert.deepEqual((({ from, to, days, calls }) => ({ from, to, days, calls }))(hours.quiet), { from: '22:00', to: '07:00', days: [1, 2, 3, 4, 5, 6], calls: false });
    await win.until(() => { const n = [...document.querySelectorAll('[data-setting^="account-"]')].find((x) => x.innerText.includes('Individual')); n?.click(); return !!n; });
    await set('.modal [data-key="mute:c:dev"]', 'on');
    await shows(win, '.modal', 'Calls still ring');
    assert.equal(await win.run(() => document.documentElement.scrollWidth <= innerWidth), true);
    await win.until(() => { const b = [...document.querySelectorAll('.modal footer button')].at(-1); b?.click(); return !!b; });
    await shows(win, '[data-setting^="account-"]', 'Muted');
    await kept('c:dev', (n) => n.mute);
    assert.deepEqual([(await muteOf('c:dev')).mute, (await muteOf('c:dev.acme')).mute], [{ until: null, calls: true }, null]);
    await elsewhere(win);
    await listens(win, 'c:dev');
    await event('c:dev', { type: 'message', from: 'c:ana', text: 'Nobody hears this.' });
    await event('c:dev', { type: 'ring' });
    await heard(win, 'Pebble is calling · Individual: Open Beetle to answer.');
    assert.equal((await noted(win)).some((t) => t.includes('Nobody hears')), false);
  } finally {
    for (const who of ['c:dev', 'c:dev.acme']) await world.ok(who, 'PUT', '/api/notify', { mute: null, quiet: null });
    await win.close();
  }
});

test('one account alone: a notification names nobody’s account, and Settings has no part about accounts', T, async () => {
  const win = await open('c:dev', '/#/settings/notifications');
  try {
    await shows(win, '.hub-label', 'In this browser');
    assert.deepEqual(await win.run(() => [/on all your devices|Your other accounts|^Mute /m.test(document.querySelector('.hub').innerText), !!document.querySelector('[data-setting="still"]')]), [false, true]);
    await elsewhere(win);
    await event('c:dev', { type: 'message', from: 'c:ana', text: 'Just you.' });
    await heard(win, 'Ana Ruiz: Just you.');
    assert.deepEqual(win.said, []);
  } finally { await win.close(); }
});
