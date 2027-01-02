// Coming into an organization, in a real window (left out where there is no browser): by a link and by an invitation.
//   node --test test/org-join-web.test.js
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
const page = (win, name) => win.until((n) => document.querySelector('.begin')?.dataset.page === n && !document.querySelector('.begin .loading') && document.querySelector('.begin h1').textContent, name);
const press = (win, what) => win.until((t) => { const b = [...document.querySelectorAll('button, a')].filter((n) => n.getClientRects().length && !n.closest('[inert]') && !n.disabled).find((n) => n.dataset.key === t || n.textContent.trim() === t); b?.click(); return !!b; }, what);
// At the stand-in for Silicon Accounts, the page that asks which account.
const choose = (win, id) => win.until((who) => { const n = !document.querySelector('.begin') && [...document.querySelectorAll('a, button')].find((x) => x.textContent.includes(who)); if (n) n.click(); return !!n; }, id);
const words = (win, sel) => win.run((s) => document.querySelector(s)?.innerText.replace(/\s+/g, ' ').trim() || '', sel);
// Nothing may hang over the side, at any width.
const fits = (win) => win.run(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('.begin *, .main *')].filter((n) => n.getClientRects().length && !n.closest('svg, .chips, .in-faces')).every((n) => n.getBoundingClientRect().right <= innerWidth + 1));

test('coming in by a link says what the organization can see, and greets once', T, async () => {
  const { links } = await world.ok('c:dev.acme', 'GET', '/api/org/invites');
  const to = `/#/org/join/${links.find((l) => l.state === 'on' && !l.ask).url.split('/').pop()}`;
  const win = await open('c:noor', to, { width: 390, height: 780 });
  try {
    assert.equal(await page(win, 'join'), 'Join Acme on Beetle');
    assert.match(await words(win, '.they-see'), /^What Acme can see.*not what.*With one exception.*Acme sees nothing in it/);
    assert.ok(await fits(win));
    await press(win, 'Join Acme');
    await win.until(() => document.querySelector('.begin h1').textContent === 'You’re in Acme');
    await press(win, 'Continue');
    await choose(win, 'c:noor.acme');
    await win.until(() => /These silicons are for you/.test(document.querySelector('.modal')?.innerText));
    assert.equal(await win.run(() => document.querySelectorAll('.modal').length), 1);
    await press(win, 'OK');
    await win.until(() => !document.querySelector('.modal'));
    await win.run(() => { location.hash = '#/org/in'; });
    await win.until(() => location.hash !== '#/org/in');
    assert.equal(await win.run(() => new Promise((ok) => { setTimeout(() => ok(!!document.querySelector('.modal')), 300); })), false, 'only once');
  } finally { await win.close(); }
});

test('an invitation waits where accounts are added, and can be answered either way; one that is over says so', T, async () => {
  const sam = world.accounts.get('c:sam');
  assert.ok(sam);
  const { results } = await world.ok('c:dev.acme', 'POST', '/api/org/invites', { key: 'first-time-1', people: [{ to: 'c:sam', handle: 'sam' }] });
  assert.ok(results[0].ok, JSON.stringify(results));
  const win = await open('c:sam', '/#/accounts/add');
  try {
    await page(win, 'add');
    await press(win, `invite:${results[0].invite.id}`);
    assert.equal(await page(win, 'invited'), 'Join Acme on Beetle');
    assert.match(await words(win, '.begin-in'), /You’ll be sam\.acme/);
    await press(win, 'Decline');
    await win.until(() => document.querySelector('.modal'));
    await win.run(() => { [...document.querySelectorAll('.modal .btn')].find((n) => n.textContent === 'Decline').click(); });
    await win.until(() => !document.querySelector('.begin'));
    await win.run((id) => { location.hash = `#/org/invite/${id}`; }, results[0].invite.id);
    await win.until(() => document.querySelector('.begin h1')?.textContent === 'This link doesn’t work any more');
    assert.deepEqual(win.said, []);
  } finally { await win.close(); }
});

// Each page is already waiting when the answer comes. With `c:dev.acme` in front, it is for another account than the page's.
for (const who of ['c:lee', 'c:dev.acme,c:lee']) {
  test(`who asked and wasn’t let in is told so, until they press OK (${who})`, T, async () => {
    const link = await world.ok('c:dev.acme', 'POST', '/api/org/links', { ask: true });
    const token = (link.url || link.link.url).split('/').pop();
    const win = await open(who, `/#/org/join/${token}`, { width: 390, height: 780 });
    const told = 'Acme didn’t let you in';
    try {
      await press(win, 'Ask to join');
      await win.until(() => document.querySelector('.begin h1').textContent === 'You asked to join');
      const { asked } = await world.ok('c:dev.acme', 'GET', '/api/org/invites');
      await world.ok('c:dev.acme', 'POST', `/api/org/asked/${asked.find((a) => JSON.stringify(a).includes('"c:lee"')).id}`, { answer: 'no' });
      await win.until((t) => document.querySelector('.begin h1').textContent === t, told);
      assert.match(await words(win, '.begin-in'), /If you think that’s a mistake, talk to whoever sent you the link\./);
      assert.ok(await fits(win));
      if (process.env.PICTURES) await win.picture(`${process.env.PICTURES}/8-not-let-in-phone.png`);
      await win.say('Page.reload');
      await win.until((t) => document.querySelector('.begin h1')?.textContent === t, told);
      await press(win, 'OK');
      await win.until(() => !document.querySelector('.begin'));
      await win.run((t) => { location.hash = `#/org/join/${t}`; }, token);
      await win.until(() => document.querySelector('.begin h1')?.textContent === 'Join Acme on Beetle');
      assert.deepEqual(win.said, []);
    } finally { await win.close(); }
  });
}

test('the same for one silicon', T, async () => {
  const at = '/api/silicons/quill.acme/share';
  const { link } = await world.ok('c:dev.acme', 'POST', at, { action: 'link', ask: true });
  const url = typeof link === 'string' ? link : link.url;
  const token = url.split('/').pop();
  const win = await open('c:lee', `/#/invite/${token}`, { width: 390, height: 780 });
  const title = (t) => win.until((x) => document.querySelector('.invite-card h1')?.textContent.includes(x), t);
  try {
    await press(win, 'Ask to be let in');
    await title('You asked to talk to Quill');
    const { asked } = await world.ok('c:dev.acme', 'GET', at);
    await world.ok('c:dev.acme', 'POST', `${at}/asked/${asked.find((a) => JSON.stringify(a).includes('"c:lee"')).id}`, { answer: 'no' });
    await title('You can’t talk to Quill');
    assert.ok(await fits(win));
    if (process.env.PICTURES) await win.picture(`${process.env.PICTURES}/8-not-let-in-silicon-phone.png`);
    await press(win, 'OK');
    await win.until(() => !document.querySelector('.invite-card'));
    await win.run((t) => { location.hash = `#/invite/${t}`; }, token);
    await title('invited you to talk to Quill');
    await press(win, 'Ask to be let in');
    await title('You asked to talk to Quill');
    await press(win, 'Take it back');
    await win.until(() => !document.querySelector('.invite-card'));
    assert.deepEqual((await world.ok('c:dev.acme', 'GET', at)).asked, []);
    assert.deepEqual(win.said, []);
  } finally { await win.close(); }
});
