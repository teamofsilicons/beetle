// Running an organization, in a real window (left out where there is no browser): its members and teams, invitations and links,
// guests, where people are signed in, its owners, what its people did, and leaving it.
//   node --test test/org-run-web.test.js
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
const press = (win, what) => win.until((t) => { const b = [...document.querySelectorAll('button, a')].filter((n) => n.getClientRects().length && !n.closest('[inert]') && !n.disabled).find((n) => n.dataset.key === t || n.getAttribute('aria-label') === t || n.textContent.trim() === t); b?.focus(); b?.click(); return !!b; }, what);
const sure = (win, what) => win.until((t) => { const b = [...document.querySelectorAll('.modal footer button')].find((n) => !n.closest('[inert]') && !n.disabled && n.textContent.trim() === t); b?.click(); return !!b; }, what);
const pick = (win, name) => win.until((t) => { const b = [...document.querySelectorAll('.modal .pick-row:not(:disabled)')].find((n) => !n.closest('[inert]') && n.textContent.includes(t)); b?.click(); return !!b; }, name);
const set = (win, sel, value, event = 'change') => win.until((s, v, e) => { const n = document.querySelector(s); if (!n) return false; n.focus(); n.value = v; n.dispatchEvent(new Event(e, { bubbles: true })); return true; }, sel, value, event);
const shows = (win, sel, text) => win.until((s, t) => [...document.querySelectorAll(s)].some((n) => n.innerText.replace(/\s+/g, ' ').includes(t)), sel, text);
const not = (win, sel, text) => win.until((s, t) => ![...document.querySelectorAll(s)].some((n) => n.innerText.replace(/\s+/g, ' ').includes(t)), sel, text);
const go = (win, hash) => win.run((to) => { location.hash = to; }, hash);
const shut = (win) => win.until(() => !document.querySelector('.modal'));
const wide = (win) => win.run(() => [...document.querySelectorAll('.org-page *')].filter((n) => n.getClientRects().length && n.getBoundingClientRect().right > innerWidth + 1).map((n) => n.className || n.tagName));
const ask = (who, path) => world.ok(who, 'GET', path);
const person = async (handle) => (await ask('c:dev.acme', '/api/org/members')).members.find((m) => m.id === `c:${handle}.acme`);

test('somebody is given a team, a silicon and a role, and each of it is there for them', T, async () => {
  const theo = await person('theo');
  const win = await open('c:dev.acme', `/#/org/members/${theo.uuid}`);
  const now = () => ask('c:dev.acme', `/api/org/members/${theo.uuid}`);
  try {
    await shows(win, '.org-top', 'Theo Park');
    await press(win, 'let-use');
    await pick(win, 'Atlas');
    await sure(win, 'Done');
    await shows(win, '.hub-row', 'Atlas let in');
    assert.ok((await now()).silicons.some((s) => s.handle === 'atlas.acme' && s.why === 'person'));
    await press(win, 'Take Atlas back from Theo Park');
    await not(win, '.hub-row', 'Atlas let in');
    await press(win, 'teams');
    await pick(win, 'Design');
    await sure(win, 'Done');
    await shows(win, '.hub-row', 'Design, Support');
    await shows(win, '.hub-row', 'Atlas by the team Design');
    await set(win, '[data-key="role"]', 'admin');
    await shows(win, '.modal', 'Make Theo Park an admin?');
    await press(win, 'Cancel');
    await shut(win);
    assert.equal(await win.run(() => document.querySelector('[data-key="role"]').value), 'member', 'nothing changed, and it says so');
    await set(win, '[data-key="role"]', 'admin');
    await sure(win, 'Make admin');
    await shows(win, '.hub-row', 'Manages admins');
    assert.equal((await now()).role, 'admin');
    await shut(win);
    await set(win, '[data-key="role"]', 'member');
    await sure(win, 'Make member');
    await not(win, '.hub-row', 'Manages admins');
    assert.deepEqual(win.said, []);
  } finally { await win.close(); }
});

test('a team is made with its people, gets a silicon and an admin, and its admin runs that one alone', T, async () => {
  const win = await open('c:dev.acme', '/#/org/teams', { width: 390, height: 780 });
  let bo;
  try {
    await press(win, 'new');
    await set(win, '.modal input', 'Field', 'input');
    await press(win, 'Choose people');
    await pick(win, 'Bo Chen');
    await pick(win, 'Mila Novak');
    await sure(win, 'Done');
    await sure(win, 'Make team');
    await shows(win, '.org-top', 'Field');
    await press(win, 'silicons');
    await pick(win, 'Atlas');
    await sure(win, 'Done');
    await shows(win, '.hub-row', 'Atlas');
    const who = await person('bochen');
    await set(win, `[data-key="is:${who.uuid}"]`, 'admin');
    const field = async () => (await ask('c:dev.acme', '/api/org/teams')).teams.find((t) => t.name === 'Field');
    for (const last = Date.now() + 5000; Date.now() < last && !(await field()).admins.length;) await new Promise((r) => setTimeout(r, 60));
    assert.deepEqual([(await field()).admins, (await field()).members.length, (await field()).silicons], [[who.uuid], 2, ['atlas.acme']]);
    assert.deepEqual(await wide(win), []);
    bo = await open('c:bochen.acme', `/#/org/teams/${(await field()).id}`);
    await shows(bo, '.org-top', 'Field');
    assert.equal(await bo.run(() => !!document.querySelector('[data-key="delete"], [data-key^="right:"]')), false, 'deleting it and rights to the Home are not a team admin’s');
    await go(bo, '#/org/security');
    await shows(bo, '.hub-body', 'Only owners and admins can see this');
    await go(bo, `#/org/teams/${(await field()).id}`);
    await shows(bo, '.org-top', 'Field');
    await press(win, 'delete');
    await sure(win, 'Delete team');
    await win.until(() => location.hash === '#/org/teams');
    await shows(bo, '.hub-body', 'any more');                                          // it goes from under who had it open, and says so
    assert.equal(await field(), undefined);
  } finally { await Promise.all([win.close(), bo?.close()]); }
});

test('whoever asked is let in, an invitation is taken back, and a link is changed, renewed and switched off', T, async () => {
  const win = await open('c:dev.acme', '/#/org/invites', { width: 320, height: 640 });
  const links = async () => (await ask('c:dev.acme', '/api/org/invites')).links;
  try {
    await press(win, 'Let in Rosa Lima');
    await shows(win, 'body', 'Rosa Lima is in Acme.');
    await not(win, '.hub-label', 'Waiting to be let in');
    assert.equal((await person('rosa')).role, 'member');
    assert.deepEqual(await wide(win), []);
    await press(win, 'More about the invitation for c:lee');
    await press(win, 'Take back');
    await not(win, '.hub-row', 'c:lee');
    const l = (await links()).find((x) => x.state === 'on' && x.teams.length);
    await press(win, `l:${l.id}`);
    await press(win, 'Change');
    await set(win, '.modal [aria-label="For how many people"]', '');
    await sure(win, 'Save');
    await not(win, '.hub-row', `of ${l.max}`);
    assert.equal((await links()).find((x) => x.id === l.id).max, null);
    await press(win, `l:${l.id}`);
    await press(win, 'Renew');
    await sure(win, 'Renew');
    await shows(win, '.modal', 'The link to Acme');
    await sure(win, 'Done');
    const next = (await links()).find((x) => x.state === 'on' && x.teams.length);
    assert.notEqual(next.url, l.url);
    await press(win, `l:${next.id}`);
    await press(win, 'Switch off');
    await shows(win, 'body', 'The link is off.');
    assert.equal((await links()).find((x) => x.id === next.id).state, 'off');
  } finally { await win.close(); }
});

test('somebody is signed out from Security, and a guest is taken out of a silicon', T, async () => {
  const [win, mila, sam] = await Promise.all([open('c:dev.acme', '/#/org/security'), open('c:mila.acme', '/#/'), open('c:sam', '/#/s/quill.acme')]);
  try {
    await shows(win, '.hub-body', 'Mila Novak');
    await mila.until(() => document.querySelector('.side'));
    for (;;) {                                                                        // everywhere, one after the other
      const more = await win.run(() => { const b = [...document.querySelectorAll('.org-page button')].find((n) => n.getAttribute('aria-label') === 'Sign Mila Novak out there' && !n.disabled); b?.click(); return !!b; });
      if (!more) break;
      await new Promise((r) => setTimeout(r, 300));
    }
    await not(win, '.org-person', 'Mila Novak');
    await mila.until(() => /Acme signed you out|signed out|Sign in/i.test(document.body.innerText));
    assert.equal(await win.run(() => [...document.querySelectorAll('.org-page button')].some((n) => /Omar Haddad/.test(n.getAttribute('aria-label') || ''))), false, 'nobody signs an owner out');
    await go(win, '#/org/guests');
    await press(win, 'Take Sam Okoye out');
    await shows(win, '.modal', 'needs a new invitation');
    await win.until(() => { const b = [...document.querySelectorAll('.modal footer button')].at(-1); b?.click(); return !!b; });
    await shows(win, '.org-page', 'Nobody from outside Acme');
    await sam.until(() => !location.hash.includes('quill'));
    assert.equal((await ask('c:dev.acme', '/api/org/guests')).guests.length, 0);
  } finally { await Promise.all([win.close(), mila.close(), sam.close()]); }
});

test('ownership is offered and taken, and an owner is taken out only by a vote', T, async () => {
  const win = await open('c:dev.acme', '/#/org/owners');
  const ana = await open('c:ana.acme', '/#/org', { width: 390, height: 780 });
  const names = async () => (await ask('c:dev.acme', '/api/org/owners')).owners.map((o) => o.name).sort();
  try {
    await press(win, 'offer');
    await pick(win, 'Ana Ruiz');
    await sure(win, 'Offer ownership');
    await shows(win, '.hub-row', 'Nothing changes until they say yes.');
    await shows(ana, '.hub-row', 'Dev Marlow offers you ownership of Acme');
    await go(ana, '#/org/owners');
    await press(ana, 'Become an owner');
    await shows(ana, '.hub-label', '3 owners');
    assert.deepEqual(await names(), ['Ana Ruiz', 'Dev Marlow', 'Omar Haddad']);
    await shows(win, '.hub-label', '3 owners');
    await press(win, 'Ask to remove Omar Haddad');
    await shows(win, '.modal', '2 of 2 have to say yes');
    await sure(win, 'Ask them');
    await shows(win, '.note', '1 of 2 said yes');
    assert.equal((await names()).length, 3, 'nothing changes before the vote is over');
    await press(ana, 'Yes, remove');
    await shows(ana, '.hub-label', '2 owners');
    assert.deepEqual(await names(), ['Ana Ruiz', 'Dev Marlow']);
    assert.ok(['admin', 'member'].includes((await person('omar')).role), 'still in Acme: that was not ticked');
  } finally { await Promise.all([win.close(), ana.close()]); }
});

test('what people did is there for who may see it, by person and by days; everybody sees their own', T, async () => {
  const [win, theo] = await Promise.all([open('c:dev.acme', '/#/org/activity'), open('c:theo.acme', '/#/settings/privacy', { width: 320, height: 640 })]);
  try {
    await shows(win, '.org-page', 'Theo Park');
    const was = await win.run(() => document.querySelector('.day-chart, .day-plot')?.getAttribute('aria-valuetext') || document.querySelector('[role="slider"]')?.getAttribute('aria-valuetext'));
    assert.ok(was, 'the days can be read out');
    await win.run(() => document.querySelector('[role="slider"]').focus());
    await win.press('ArrowLeft');
    const day = await win.run(() => document.querySelector('[role="slider"]').getAttribute('aria-valuetext'));
    assert.notEqual(day, was);
    // Something changes in Acme and the page draws itself again: who steps through the days stays where they were.
    await win.run(() => { document.querySelector('[role="slider"]').dataset.before = '1'; });
    await world.ok('c:dev.acme', 'POST', '/api/org/teams', { name: 'Night shift' });
    await win.until(() => !document.querySelector('[role="slider"]').dataset.before);
    assert.deepEqual(await win.run(() => { const n = document.querySelector('[role="slider"]'); return [document.activeElement === n, n.getAttribute('aria-valuetext')]; }), [true, day]);
    await shows(theo, '.hub-body', 'What Acme’s admins see about you');
    await shows(theo, '.hub-body', 'By silicon');
    // The list of changes is there where the server gives it to them. Where it doesn't, the page says that there is one.
    const list = (await world.as('c:theo.acme', 'GET', `/api/org/log?limit=30&person=${(await world.ok('c:theo.acme', 'GET', '/api/me')).account.uuid}`)).status === 200;
    await shows(theo, '.hub-body', list ? 'The same page they see, with only you on it.' : 'They also have a list of what was changed in Acme, by you or about you.');
    assert.equal(await theo.run(() => [...document.querySelectorAll('.hub-body h3')].some((n) => n.innerText.startsWith('What changed'))), list);
    await go(win, '#/settings/privacy');
    await shows(win, '.hub-body', 'The same page they see, with only you on it.');
    await go(win, '#/org/activity');
    await go(theo, '#/org/activity');
    await shows(theo, '.hub-body', 'Only owners and admins can see this');
    assert.deepEqual([...win.said, ...theo.said.filter((x) => !/403/.test(x))], []);
  } finally { await Promise.all([win.close(), theo.close()]); }
});

test('a page of the log that comes back empty, with more behind it, is not its end', T, async () => {
  const win = await open('c:dev.acme', '/#/org');
  try {
    await shows(win, '.hub-body', 'Acme');
    await win.run(() => {
      const real = window.fetch;
      const line = (id, text) => ({ id, at: new Date().toISOString(), by: null, what: 'x', about: {}, text, from: 'beetle' });
      const pages = { '': { items: [], before: 'a' }, a: { items: [], before: 'b' }, b: { items: [line('1', 'The first line.')], before: 'c' }, c: { items: [], before: null } };
      window.fetch = (at, ...more) => (/^\/api\/org\/log\?/.test(at) ? Promise.resolve(new Response(JSON.stringify(pages[new URLSearchParams(at.split('?')[1]).get('before') || '']), { status: 200 })) : real(at, ...more));
    });
    await go(win, '#/org/activity');
    await shows(win, '.org-page', 'Show more');
    assert.equal(await win.run(() => document.querySelector('.org-page').innerText.includes('Nothing yet.')), false);
    await press(win, 'Show more');
    await shows(win, '.org-log', 'The first line.');
    await press(win, 'Show more');
    await win.until(() => !document.querySelector('[data-key="older"]'));
    assert.deepEqual(win.said, []);
  } finally { await win.close(); }
});

test('leaving needs the handle typed, and goes back to one’s own account', T, async () => {
  const win = await open('c:bochen.acme', '/#/org/leave', { width: 320, height: 640 });
  try {
    await shows(win, '.hub-body', 'Leave Acme?');
    assert.equal(await win.run(() => [...document.querySelectorAll('.org-page .btn')].at(-1).disabled), true);
    await set(win, '#leave-typed', 'bochen.acme', 'input');
    await press(win, 'Leave Acme');
    await shows(win, 'body', 'You’ve left Acme.');
    assert.equal(await person('bochen'), undefined);
  } finally { await win.close(); }
});
