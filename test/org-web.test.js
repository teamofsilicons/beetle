// The pages inside an organization, in a real window (left out where there is no browser): its overview, its silicons, who can
// use one, who may see its Home, and asking for a silicon. Everybody sees what their rights allow, and nobody else sees any of it.
//   node --test test/org-web.test.js
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from './standins/orgs-world.js';
import { hasBrowser, openWindow } from './standins/window.js';

const skip = hasBrowser() ? false : 'no browser on this machine';
const T = { skip, timeout: 60000 };
let world;
before(async () => { if (!skip) world = await createWorld(); });
after(async () => { await world?.close(); });

const open = (who, to = '/', size) => openWindow(`${world.url}/api/dev/accounts?as=${who}&to=${encodeURIComponent(to)}`, size);
const press = (win, what) => win.until((t) => { const b = [...document.querySelectorAll('button, a, input[type="radio"]')].filter((n) => n.getClientRects().length && !n.closest('[inert]') && !n.disabled).find((n) => n.dataset.key === t || n.textContent.trim() === t || n.getAttribute('aria-label') === t); b?.click(); return !!b; }, what);
const pick = (win, name) => win.until((t) => { const b = [...document.querySelectorAll('.modal .pick-row:not(:disabled)')].find((n) => !n.closest('[inert]') && n.textContent.includes(t)); b?.click(); return !!b; }, name);
const type = (win, sel, text) => win.until((s, v) => { const n = document.querySelector(s); if (!n) return false; n.focus(); n.value = v; n.dispatchEvent(new Event('input', { bubbles: true })); return true; }, sel, text);
const shows = (win, sel, text) => win.until((s, t) => [...document.querySelectorAll(s)].some((n) => n.innerText.replace(/\s+/g, ' ').includes(t)), sel, text);
const go = (win, hash) => win.run((to) => { location.hash = to; }, hash);
const heads = (win) => win.run(() => [...document.querySelectorAll('.hub-in .hub-label > span:first-child, .hub-body .hub-label > span:first-child')].map((n) => n.textContent).filter((x, i, all) => all.indexOf(x) === i));
const fits = (win) => win.run(() => document.documentElement.scrollWidth <= innerWidth);
const use = async (handle) => (await world.ok('c:dev.acme', 'GET', `/api/silicons/${handle}/who`)).use;

test('the overview and the sections are what somebody’s rights allow, and nothing of it is there without an organization', T, async () => {
  const [owner, member, alone] = await Promise.all([open('c:dev.acme', '/#/org'), open('c:theo.acme', '/#/org', { width: 320, height: 640 }), open('c:dev', '/#/org')]);
  try {
    await shows(owner, '.org-top', 'You’re an owner, as dev.acme.');
    assert.deepEqual(await heads(owner), ['Waiting for you', 'Silicons', 'Home', 'Last 30 days', 'People']);
    await shows(owner, '.hub-row', 'Theo Park asks to make Scribe');                  // what was asked for comes on its own, a moment later
    await shows(member, '.org-top', 'You’re a member, as theo.acme.');
    assert.deepEqual(await heads(member), ['Silicons', 'People you see']);
    assert.ok(await shows(member, '.org-top-acts', 'Ask for a silicon'));
    assert.ok(await fits(member));
    await go(member, '#/org/home');
    await shows(member, '.hub-body', 'Only owners and admins can see this');
    assert.equal(await member.run(() => document.querySelectorAll('[data-setting="usage"], .who-right').length), 0, 'the rights are not theirs to see');
    await member.run(() => [...document.querySelectorAll('.hub-body .btn')].find((n) => n.textContent === 'Back').click());
    await shows(member, '.org-top', 'You’re a member');
    await alone.until(() => location.hash.startsWith('#/settings'));
    assert.equal(await alone.run(() => /Overview|Home and usage/.test(document.querySelector('.hub')?.innerText || '')), false);
    assert.deepEqual([...owner.said, ...alone.said], []);
  } finally { await Promise.all([owner.close(), member.close(), alone.close()]); }
});

test('who can use a silicon changes at once, can be undone, and who loses it is told why', T, async () => {
  const [win, theo] = await Promise.all([open('c:dev.acme', '/#/s/pebble.acme/settings/who'), open('c:theo.acme', '/#/s/pebble.acme')]);
  try {
    await theo.until(() => document.querySelector('.side [data-key="s:pebble.acme"]'));
    await shows(win, '.hub-note', 'Owners and admins can always use it.');
    const first = await use('pebble.acme');
    await press(win, 'use-chosen');
    await shows(win, '.modal', 'Owner, always');
    await pick(win, 'Design');
    await press(win, 'Done');
    await shows(win, '.who-chip', 'Design');
    await shows(theo, '.modal', 'Pebble isn’t available to you any more');
    await shows(theo, '.modal', 'Somebody at Acme changed who can use it.');
    await press(theo, 'OK');
    assert.equal(await theo.run(() => location.hash.includes('pebble')), false);
    assert.equal((await use('pebble.acme')).teams.length, 1);
    await press(win, 'Undo');
    await win.until(() => !document.querySelector('.who-chip'));
    await theo.until(() => document.querySelector('.side [data-key="s:pebble.acme"]'));
    assert.deepEqual(await use('pebble.acme'), first);
  } finally { await Promise.all([win.close(), theo.close()]); }
});

test('who may only ask, asks; an owner says yes, and it is there for who asked', T, async () => {
  const [theo, win] = await Promise.all([open('c:theo.acme', '/#/new', { width: 390, height: 780 }), open('c:dev.acme', '/#/org/silicons')]);
  try {
    await shows(theo, '.main', 'Ask for a silicon');
    await type(theo, '.main input.input', 'Sorter');
    await type(theo, '.main textarea', 'Sorts what comes in.');
    await press(theo, 'Ask');
    await shows(theo, '.main', 'You asked for Sorter');
    await win.until(() => { const b = [...document.querySelectorAll('.hub-row')].find((n) => n.innerText.includes('asks to make Sorter')); b?.click(); return !!b; });
    await shows(win, '.modal', 'Theo Park would like Acme to have this silicon.');
    await press(win, 'Create');
    await theo.until(() => document.querySelector('.side [data-key="s:sorter.acme"]'));
    assert.equal((await world.ok('c:theo.acme', 'GET', '/api/silicons/sorter.acme')).org.org_id, 'acme');
  } finally { await Promise.all([theo.close(), win.close()]); }
});

test('who asked reads the wait and a no as said to them, with the reason', T, async () => {
  const theo = await open('c:theo.acme', '/#/new');
  try {
    await type(theo, '.main input.input', 'Heron');
    await type(theo, '.main textarea', 'Watches the water.');
    await press(theo, 'Ask');
    await press(theo, 'See what you asked for');
    await shows(theo, '.hub-row', 'You asked for Heron It waits for one of Acme’s owners and admins.');
    const r = (await world.ok('c:dev.acme', 'GET', '/api/silicon-requests')).items.find((x) => x.wish.name === 'Heron');
    await world.ok('c:dev.acme', 'POST', `/api/silicon-requests/${r.id}/decline`, { reason: 'We have one already.' });
    await shows(theo, '.toast', 'declined Heron. They told you: “We have one already.”');
    await shows(theo, '.hub-row', 'declined Heron They told you: “We have one already.”');
  } finally { await theo.close(); }
});

test('one made for a team says so from the start, and its maker always keeps it', T, async () => {
  const win = await open('c:mila.acme', '/#/new', { width: 320, height: 640 });
  try {
    await type(win, 'input[placeholder="Pebble"]', 'Crate');
    await type(win, '.main textarea', 'Knows every box.');
    await press(win, 'use-chosen');
    await shows(win, '.modal .pick-row', 'You, always');
    await pick(win, 'Operations');
    await press(win, 'Done');
    await shows(win, '.use-field', 'You, owners and admins can always use it.');
    assert.ok(await fits(win));
    await press(win, 'Create');
    await win.until(() => location.hash === '#/s/crate.acme');
    assert.deepEqual({ who: (await use('crate.acme')).who, teams: (await use('crate.acme')).teams.length }, { who: 'chosen', teams: 1 });
    await go(win, '#/s/crate.acme/settings/who');
    await shows(win, '.who-chip', 'Operations');
    // The open section's box is on its name, also where the row of sections is scrolled.
    assert.ok(await win.run(() => { const n = document.querySelector('.settings-tabs [aria-current]'); return n.parentElement.scrollLeft > 0 && getComputedStyle(n).backgroundColor !== 'rgba(0, 0, 0, 0)' && getComputedStyle(document.querySelector('.settings-nav > .glide-active') || document.head).display === 'none'; }));
  } finally { await win.close(); }
});

test('a right to the Home is given to a team, says what it opens, and is taken back with Undo', T, async () => {
  const win = await open('c:dev.acme', '/#/org/home');
  const rights = async () => (await world.ok('c:dev.acme', 'GET', '/api/org')).settings.rights.usage.teams.length;
  try {
    await shows(win, '[data-setting="usage"]', 'Limits, and how much is used.');
    const had = await rights();
    await win.run(() => document.querySelector('[data-setting="usage"] [data-key="add-who"]').click());
    await shows(win, '.modal', 'Who can see usage?');
    await pick(win, 'Support');
    await press(win, 'Done');
    await shows(win, '[data-setting="usage"] .who-chip', 'Support');
    await shows(win, 'body', 'Saved.');
    assert.equal(await rights(), had + 1, 'it says so only once it is');
    await press(win, 'Undo');
    await win.until(() => !document.querySelector('[data-setting="usage"] .who-chip'));
    for (const last = Date.now() + 8000; await rights() !== had;) { assert.ok(Date.now() < last, 'taken back'); await new Promise((r) => { setTimeout(r, 50); }); }
    assert.deepEqual(win.said, []);
  } finally { await win.close(); }
});
