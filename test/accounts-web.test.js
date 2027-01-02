// Several accounts in one browser, in a real window (left out where there is no browser): switching, what belongs to
// which, two of them in two tabs, signing out of one, and that somebody with one account sees what they saw before.
//   node --test test/accounts-web.test.js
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
const ready = (win, title) => win.until((t) => document.querySelector('.foot-me') && document.querySelector('.brand')?.textContent === t, title);
const both = (win, who) => win.until((id) => location.pathname === `/@${id}/`, who);          // it is known that there are several
const menu = async (win) => { await win.run(() => document.querySelector('.foot-me').click()); return win.run(() => [...document.querySelectorAll('.menu [role^="menuitem"]')].map((n) => n.querySelector('span:not(.avatar, .acct-face, .menu-end, .menu-count)').firstChild.textContent)); };
const pick = (win, what) => win.run((t) => { [...document.querySelectorAll('.menu [role^="menuitem"]')].find((n) => (/^c:/.test(t) ? n.dataset.key === t : n.textContent.includes(t))).click(); }, what);
const rows = (win) => win.run(() => [...document.querySelectorAll('.chat-row .chat-name')].map((n) => n.textContent));

test('one account alone: the address stays as it was, and nothing says which account it is', T, async () => {
  const win = await open('c:ana');
  try {
    await ready(win, 'Beetle');
    assert.equal(await win.run(() => location.pathname), '/');
    assert.equal(await win.run(() => document.querySelector('.foot-me').textContent.includes('Individual')), false);
    assert.equal(await win.run(() => !!document.querySelector('.foot-dot')), false);
    const all = await menu(win);
    assert.deepEqual(all.filter((x) => !/invited you|invitations/.test(x)).slice(1), ['Add an account…', 'Settings', 'Sign out']);
    assert.deepEqual(win.said, []);
  } finally { await win.close(); }
});

test('switching shows the other account at once, with nothing of the one before, and Back returns', T, async () => {
  const win = await open('c:dev.acme,c:dev,c:dev.globex');
  try {
    await ready(win, 'Acme');
    await win.until(() => location.pathname === '/@dev.acme/');
    await win.until(() => document.querySelector('.chat-name')?.textContent === '2 requests');
    const acme = await rows(win);
    assert.ok(acme.includes('Pebble'));
    const all = await menu(win);
    assert.deepEqual(all.slice(0, 3), ['Dev Marlow', 'Individual', 'Globex'], 'the one in use first, the others by where they are');
    assert.ok(all.includes('Acme settings') && all.includes('Sign out of this account') && all.includes('Sign out of all'));
    await pick(win, 'c:dev');
    await win.until(() => location.pathname === '/@dev/');
    await ready(win, 'Beetle');
    await win.until(() => [...document.querySelectorAll('.chat-name')].some((n) => n.textContent === 'Scout'));
    const own = await rows(win);
    assert.ok(!own.includes('Pebble') && !own.includes('Ana Ruiz'), 'nothing of Acme');
    assert.equal(await win.run(() => !!document.querySelector('.main[data-showing="tabs"]')), false, 'its list, and no chat');
    await win.run(() => { document.querySelector('.chat-row[data-key="s:scout"]').click(); });
    assert.ok(await win.inFrame('#app', () => new Promise((ok) => { const at = setInterval(() => { if (/balcony/.test(document.body.innerText)) { clearInterval(at); ok(true); } }, 40); })));
    // The second time it is there in the same moment, from what the browser remembers.
    await menu(win);
    const seen = await win.run(() => { [...document.querySelectorAll('.menu button')].find((n) => n.dataset.key === 'c:dev.acme').click(); return [document.querySelector('.brand').textContent, [...document.querySelectorAll('.chat-name')].map((n) => n.textContent)]; });
    assert.equal(seen[0], 'Acme');
    assert.deepEqual(seen[1], acme);
    await win.run(() => history.back());
    await ready(win, 'Beetle');
    assert.equal(await win.run(() => location.pathname), '/@dev/');
    assert.deepEqual(win.said, []);
  } finally { await win.close(); }
});

test('two accounts in two tabs: each keeps its own, whichever was used last', T, async () => {
  const win = await open('c:dev.acme,c:dev');
  try {
    await ready(win, 'Acme');
    await win.run(() => { window.other = window.open('/@dev/', '_blank', 'width=900,height=700'); });
    const inOther = (fn) => win.until(new Function(`const document = window.other.document; const location = window.other.location; return (${fn})()`));
    await inOther(() => document.querySelector('.brand')?.textContent === 'Beetle' && [...document.querySelectorAll('.chat-name')].some((n) => n.textContent === 'Scout'));
    // The other tab was opened last; this one still asks for its own.
    const mine = await win.run(async () => (await (await fetch('/api/silicons')).json()).items.map((s) => s.id));
    assert.ok(mine.length && mine.every((id) => id.endsWith('.acme')), mine.join(' '));
    const theirs = await win.run(async () => (await (await window.other.fetch('/api/silicons')).json()).items.map((s) => s.id));
    assert.ok(theirs.length && theirs.every((id) => !id.includes('.')), theirs.join(' '));
    // What one is signed out of, the other still has.
    await win.run(() => window.other.fetch('/api/auth/logout', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }));
    await inOther(() => document.querySelector('.brand')?.textContent === 'Acme');
    assert.equal(await win.run(async () => (await (await fetch('/api/me')).json()).account.id), 'c:dev.acme');
  } finally { await win.close(); }
});

test('the viewer and the apps in it are the account’s they were opened from', T, async () => {
  const win = await open('c:dev,c:dev.acme');
  try {
    await ready(win, 'Beetle');
    for (const page of ['/open/?as=c%3Adev.acme#x', '/open/suite/write.html?as=c%3Adev.acme']) {
      await win.go(world.url + page);
      assert.equal(await win.until(async () => (await (await fetch('/api/me')).json()).account?.id), 'c:dev.acme', page);
    }
  } finally { await win.close(); }
});

test('a draft stays with its account', T, async () => {
  const win = await open('c:dev.acme,c:dev', '/#/s/quill.acme');
  try {
    await ready(win, 'Acme');
    await win.inFrame('#app', () => new Promise((ok) => { const at = setInterval(() => { const t = document.querySelector('textarea, [contenteditable="true"]'); if (t) { clearInterval(at); t.focus(); ok(1); } }, 40); }));
    await win.type('Only for Acme');
    await both(win, 'dev.acme');
    await menu(win);
    await pick(win, 'c:dev');
    await ready(win, 'Beetle');
    await win.until(() => [...document.querySelectorAll('.chat-name')].some((n) => n.textContent === 'Scout'));
    assert.equal(await win.run(() => document.querySelector('.side').innerText.includes('Only for Acme')), false);
    await menu(win);
    await pick(win, 'c:dev.acme');
    await ready(win, 'Acme');
    await win.until(() => document.querySelector('.side').innerText.includes('Only for Acme'));
  } finally { await win.close(); }
});

test('signing out of one opens the other, and keeps nothing of it here', T, async () => {
  const win = await open('c:mila.acme,c:dev');
  try {
    await ready(win, 'Acme');
    await both(win, 'mila.acme');
    await menu(win);
    await pick(win, 'Sign out of this account');
    await win.until(() => /Sign out of mila\.acme/.test(document.querySelector('.modal h2')?.textContent || ''));
    await win.run(() => [...document.querySelectorAll('.modal footer button')].at(-1).click());
    await ready(win, 'Beetle');
    assert.equal(await win.run(() => location.pathname), '/@dev/');
    assert.match(await win.until(() => document.querySelector('.toast')?.textContent), /signed out of mila\.acme/);
    assert.deepEqual(await win.run(() => Object.keys(localStorage).filter((k) => k.includes('mila.acme'))), []);
  } finally { await win.close(); }
});

test('an admin signs somebody out: the page says so and goes on with the other account', T, async () => {
  const win = await open('c:bochen.acme,c:dev');
  try {
    await ready(win, 'Acme');
    await win.until(() => document.querySelector('.chat-row'));
    const bo = (await world.ok('c:ana.acme', 'GET', '/api/org/members')).members.find((m) => m.id === 'c:bochen.acme').uuid;
    await world.ok('c:ana.acme', 'DELETE', `/api/org/members/${bo}/sign-ins`);
    await ready(win, 'Beetle');
    await win.until(() => /signed out of Acme/.test(document.querySelector('.modal h2')?.textContent || ''));
    await win.run(() => document.querySelector('.modal footer button').click());
    await menu(win);
    assert.match(await win.run(() => document.querySelector('.menu [data-key="c:bochen.acme"]').textContent), /Sign in again/);
  } finally { await win.close(); }
});

test('an address for an account that is not here, and one from before accounts had addresses', T, async () => {
  const win = await open('c:dev.acme,c:dev');
  try {
    await ready(win, 'Acme');
    await win.go(`${world.url}/@dev.globex/#/s/pebble.acme`);
    await ready(win, 'Acme');
    assert.match(await win.until(() => document.querySelector('.toast')?.textContent), /dev\.globex isn’t signed in here/);
    await win.go(`${world.url}/#/s/pebble.acme`);
    await ready(win, 'Acme');
    await win.until(() => location.pathname === '/@dev.acme/' && location.hash === '#/s/pebble.acme');
  } finally { await win.close(); }
});

test('adding an account says what there is to add, on any width, and Escape goes back', T, async () => {
  const win = await open('c:dev.acme,c:dev', '/#/s/pebble.acme');
  try {
    await ready(win, 'Acme');
    await menu(win);
    await pick(win, 'Add an account');
    await win.until(() => document.querySelector('.begin h1')?.textContent === 'Add an account');
    const said = await win.until(() => { const t = document.querySelector('.begin-in').innerText; return /Northwind/.test(t) && t; });
    for (const words of ['Initech invited you', 'Make a new organization', 'Join with a link', 'Another Silicon Account']) assert.ok(said.includes(words), words);
    assert.ok(!said.includes('individual account'), 'there is one here already');
    for (const width of [320, 768, 1440]) {
      await win.size(width, 700);
      assert.equal(await win.run(() => { const b = document.querySelector('.begin-body'); return b.scrollWidth - b.clientWidth; }), 0, `${width} px`);
    }
    await win.run(() => { const f = document.querySelector('.begin-paste input'); f.value = 'https://example.com/hello'; f.nextSibling.click(); });
    assert.match(await win.run(() => document.querySelector('.begin-link [role="alert"]:not([hidden])')?.textContent || ''), /isn’t an invitation/);
    await win.press('Escape');
    await win.until(() => !document.querySelector('.begin') && location.hash === '#/s/pebble.acme');
  } finally { await win.close(); }
});
