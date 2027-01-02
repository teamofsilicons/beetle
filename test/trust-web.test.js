// The steps before Beetle opens, an account that is stopped, reporting, blocking, one's own data and what a silicon is, in a real
// window (left out where there is no browser).   node --test test/trust-web.test.js
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from './standins/orgs-world.js';
import { hasBrowser, openWindow } from './standins/window.js';

const skip = hasBrowser() ? false : 'no browser on this machine';
const T = { skip, timeout: 90000 };
let world;
before(async () => { if (!skip) world = await createWorld(); });
after(async () => { await world?.close(); });

const open = (who, to = '/', size) => openWindow(`${world.url}/api/dev/accounts?as=${who}&to=${encodeURIComponent(to)}`, size);
const put = (who, to) => world.ok(who, 'POST', '/api/dev/trust', { to });
const shows = (win, sel, text) => win.until((s, t) => [...document.querySelectorAll(s)].some((n) => n.getClientRects().length && n.innerText.replace(/\s+/g, ' ').includes(t)), sel, text);
const press = (win, what, within = 'body') => win.until((t, w) => { const b = [...document.querySelectorAll(`${w} button, ${w} a`)].find((n) => n.getClientRects().length && !n.closest('[inert]') && !n.disabled && n.textContent.trim() === t); b?.click(); return !!b; }, what, within);
const type = (win, sel, text) => win.run((s, t) => { const n = document.querySelector(s); n.value = t; n.dispatchEvent(new Event('input', { bubbles: true })); }, sel, text);
const fits = (win) => win.run(() => document.documentElement.scrollWidth <= innerWidth);

test('somebody new says when they were born, sees it again, agrees, and Beetle opens where they were going', T, async () => {
  await put('c:dev', 'new');
  const win = await open('c:dev', '/#/s/scout', { width: 320, height: 640 });
  try {
    await shows(win, '.begin h1', 'When were you born?');
    assert.deepEqual(await win.run(() => ['day', 'month', 'year'].map((k) => document.querySelector(`#birth-${k}`).value)), ['', '', '']);
    assert.deepEqual(await win.run(() => ['day', 'month', 'year'].map((k) => document.querySelector(`#birth-${k}`).getAttribute('aria-label'))), ['Day you were born', 'Month you were born', 'Year you were born']);
    assert.equal(await win.run(() => document.activeElement.tagName), 'H1');
    await press(win, 'Continue');
    await shows(win, '#birth-say', 'Please fill in');
    assert.equal(await win.run(() => document.activeElement.getAttribute('aria-invalid')), 'true');
    await type(win, '#birth-day', '31'); await type(win, '#birth-month', '2'); await type(win, '#birth-year', '1990');
    await press(win, 'Continue');
    await shows(win, '#birth-say', 'That date doesn’t fit');
    await type(win, '#birth-day', '4');
    await press(win, 'Continue');
    await shows(win, '.begin h1', '1990?');
    await press(win, 'Change it');
    assert.equal(await win.until(() => document.querySelector('#birth-year')?.value), '1990');
    await press(win, 'Continue');
    await press(win, 'Yes, that’s right');
    await shows(win, '.begin h1', 'Before you begin');
    assert.equal(await win.run(() => [...document.querySelectorAll('.tick input')].some((n) => n.checked)), false);
    assert.equal(await fits(win), true);
    await press(win, 'Continue');
    await shows(win, '.trust-say', 'Please tick');
    await win.run(() => { for (const n of document.querySelectorAll('.tick input')) n.click(); });
    await press(win, 'Continue');
    await win.until(() => !document.querySelector('.begin') && document.querySelector('.foot-me, iframe') && location.hash === '#/s/scout');
    assert.deepEqual(win.said, []);
  } finally { await put('c:dev', 'ok'); await win.close(); }
});

test('paused: why, an answer once, and Beetle opens again when our team says so', T, async () => {
  await put('c:theo.acme', 'paused');
  const win = await open('c:theo.acme');
  try {
    await shows(win, '.begin h1', 'We’ve paused your account');
    await shows(win, '.act-why', 'No scams, no spam');
    await press(win, 'I don’t agree');
    await type(win, '.act-object textarea', 'It was for my own class.');
    await press(win, 'Send');
    await shows(win, '.act-said', 'It was for my own class.');
    await put('c:theo.acme', 'answered');
    await win.run(() => document.dispatchEvent(new Event('visibilitychange')));
    await win.until(() => !document.querySelector('.begin') && document.querySelector('.foot-me'));
    assert.deepEqual(win.said, []);
  } finally { await put('c:theo.acme', 'ok'); await win.close(); }
});

test('turned away with things here: the day, a copy, and the same page on coming back', T, async () => {
  await put('c:theo.acme', 'away-with-things');
  const win = await open('c:theo.acme');
  try {
    await shows(win, '.begin h1', 'See you when you’re 18');
    await win.say('Page.reload');
    await shows(win, '.begin', 'will be deleted on');
    await press(win, 'Get a copy');
    await win.until(() => document.querySelector('.data-copy a')?.href.includes('/api/my-data/copy/file'));
    assert.deepEqual(win.said, []);
  } finally { await put('c:theo.acme', 'ok'); await win.close(); }
});

test('a silicon that isn’t one’s own can be reported, blocked and let in again', T, async () => {
  await world.ok('c:dev', 'POST', '/api/silicons/nova/share', { action: 'invite', carbon: 'c:sam' });
  const win = await open('c:sam', '/#/s/nova');
  const inChat = { frame: '#app' };
  try {
    await win.until(() => { const b = document.querySelector('.bt-more'); b?.click(); return !!b; }, inChat);
    await win.until(() => { const b = [...document.querySelectorAll('.bt-menu button')].find((n) => n.textContent.includes('About Nova')); b?.click(); return !!b; }, inChat);
    await press(win, 'Report', '.person');
    // "Something else" has a line of its own, and is sent only with words.
    const kind = (id) => win.until((k) => { const b = document.querySelector(`[data-kind="${k}"]`); b?.click(); return !!b; }, id);
    const sends = () => win.run(() => ![...document.querySelectorAll('.report button')].find((n) => n.textContent.trim() === 'Send').disabled);
    await kind('other');
    await shows(win, '.report .field-label', 'Tell us what’s wrong.');
    assert.equal(await sends(), false);
    await type(win, '[data-ask="words"]', 'It writes in my name.');
    assert.equal(await sends(), true);
    await press(win, 'Cancel', '.report');
    await win.until(() => !document.querySelector('.report'));
    await win.inFrame('#app', () => document.querySelector('.bt-more').click());
    await win.until(() => { const b = [...document.querySelectorAll('.bt-menu button')].find((n) => n.textContent.includes('About Nova')); b?.click(); return !!b; }, inChat);
    await press(win, 'Report', '.person');
    await kind('scam');
    await shows(win, '.report-sent', 'Nova (si:nova)');
    await press(win, 'Send', '.report');
    await shows(win, '.modal', 'Thank you for telling us');
    await press(win, 'Block Nova', '.report');
    await shows(win, '.modal h2', 'Block Nova?');
    await press(win, 'Block Nova', '.modal footer');
    await win.until(() => document.querySelector('.bt-blocked .bt-blocked-bar')?.innerText.includes('Nova is blocked.'), inChat);
    await win.run(() => { location.hash = '#/settings/blocked'; });
    await press(win, 'Unblock', '.hub');
    await press(win, 'Unblock', '.modal footer');
    await shows(win, '.hub', 'You haven’t blocked anybody.');
    await win.run(() => { location.hash = '#/settings/rules'; });
    await shows(win, '[data-report]', 'Scam or spam: Nova');
    assert.deepEqual(win.said, []);
  } finally { await win.close(); }
});

test('a chat with a silicon begins with what it is, for whoever made it too, and nothing else is marked', T, async () => {
  const inChat = { frame: '#app' };
  const begins = (win, name) => win.until((n) => { const all = [...document.querySelectorAll('.bt-thread > *')]; return all[0]?.matches('.bt-empty') && all[0].innerText.includes(`${n} is a silicon: an AI`) && { alone: all[0].matches('.alone'), more: all.length > 1 }; }, name, { ...inChat });
  const wins = await Promise.all([['c:ana.acme', 's/atlas.acme'], ['c:dev.acme', 's/atlas.acme'], ['c:dev', 's/scout']].map(([who, to]) => open(who, `/#/${to}`)));
  try {
    const seen = await Promise.all([begins(wins[0], 'Atlas'), begins(wins[1], 'Atlas'), begins(wins[2], 'Scout')]);
    for (const x of seen) assert.equal(x.alone, !x.more);
    // It stays over the first message.
    await wins[1].inFrame('#app', () => { const i = document.querySelector('.bt-input textarea'); i.value = 'Hello'; i.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('.bt-send').click(); });
    await wins[1].until(() => document.querySelector('.bt-msg.user') && document.querySelector('.bt-thread > .bt-empty:first-child:not(.alone)'), inChat);
    for (const win of wins) assert.equal(await win.inFrame('#app', () => [...document.querySelectorAll('.bt-who *, .bt-from *')].some((n) => n.textContent.trim() === 'AI')), false);
  } finally { await Promise.all(wins.map((win) => win.close())); }
});

test('deleting the account takes one’s id, and can be taken back', T, async () => {
  const win = await open('c:sam', '/#/settings/your-data');
  try {
    await press(win, 'Delete my account', '.data-leave');
    await type(win, '.leave .input', 'c:sa');
    assert.equal(await win.run(() => document.querySelector('.leave .btn.danger').disabled), true);
    await type(win, '.leave .input', 'c:sam');
    await press(win, 'Delete my account', '.leave');
    await shows(win, '.begin h1', 'Your account will be deleted on');
    await press(win, 'Keep my account');
    await shows(win, '.toast', 'Good to have you back.');
    await win.until(() => document.querySelector('.foot-me'));
    assert.deepEqual(win.said, []);
  } finally { await win.close(); }
});
