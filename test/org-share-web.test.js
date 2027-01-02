// Letting somebody in, in a real window (left out where there is no browser): first how far, then the guests of one silicon, and
// what whoever is invited sees.
//   node --test test/org-share-web.test.js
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
const press = (win, what) => win.until((t) => { const all = [...document.querySelectorAll('button, a')].filter((n) => n.getClientRects().length && !n.closest('[inert]') && !n.disabled); const b = all.findLast((n) => n.dataset.key === t || n.textContent.trim() === t || n.getAttribute('aria-label') === t); b?.click(); return !!b; }, what);
const type = (win, sel, text) => win.until((s, v) => { const n = document.querySelector(s); if (!n) return false; n.focus(); n.value = v; n.dispatchEvent(new Event('input', { bubbles: true })); return true; }, sel, text);
const shows = (win, sel, text) => win.until((s, t) => [...document.querySelectorAll(s)].some((n) => n.innerText.replace(/\s+/g, ' ').includes(t)), sel, text);
const fits = (win) => win.run(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('.modal *, .invite-card *')].filter((n) => n.getClientRects().length && !n.closest('svg, .chips')).every((n) => n.getBoundingClientRect().right <= innerWidth + 1));
const share = (handle) => world.ok('c:dev.acme', 'GET', `/api/silicons/${handle}/share`);
const linkOf = async (handle) => `/${new URL((await share(handle)).invites.find((i) => i.kind === 'link').url).hash}`;

test('sharing asks how far; a link lets a guest in to one silicon, and says what the organization sees', T, async () => {
  const win = await open('c:dev.acme', '/#/org', { width: 320, height: 700 });
  let sam;
  try {
    await press(win, 'invite');
    await shows(win, '.modal', 'Who should be let in?');
    await shows(win, '.modal', 'They see nothing else of Acme.');
    await press(win, 'one');
    await win.until(() => { const b = [...document.querySelectorAll('.modal .pick-row')].find((n) => n.textContent.includes('Atlas')); b?.click(); return !!b; });
    await press(win, 'Next');
    await shows(win, '.modal', 'Let people in to Atlas');
    await press(win, 'Make a link');
    await press(win, 'Make link');
    await shows(win, '.link-made', 'Ends in 7 days');
    assert.ok(await fits(win));
    sam = await open('c:sam', await linkOf('atlas.acme'), { width: 320, height: 700 });
    await shows(sam, '.invite-card', 'Atlas, a silicon of Acme');
    await shows(sam, '.they-see', 'Whoever looks after Atlas can open that log.');
    assert.ok(await fits(sam));
    await press(sam, 'Accept');
    await sam.until(() => location.hash === '#/s/atlas.acme');
    assert.deepEqual((await share('atlas.acme')).guests.map((g) => g.id), ['c:sam']);
    await press(win, 'Switch off');
    await shows(win, '.modal', 'The link is switched off.');
    assert.deepEqual([...win.said, ...sam.said], []);
  } finally { await Promise.all([win.close(), sam?.close()]); }
});

test('a link that asks first: who comes writes a word, whoever lets guests in says yes, and the chat is there', T, async () => {
  const noor = await open('c:noor', await linkOf('quill.acme'));
  let mila;
  try {
    await type(noor, '.invite-note textarea', 'Noor from the printer.');
    await press(noor, 'Ask to be let in');
    await shows(noor, '.invite-card', 'You asked to talk to Quill');
    mila = await open('c:mila.acme', '/#/s/quill.acme/settings/who');
    await shows(mila, '.asked', '“Noor from the printer.”');
    await press(mila, 'Let in Noor Aziz');
    await mila.until(() => !document.querySelector('.asked') && document.querySelector('.hub-body').innerText.includes('Noor Aziz'));
    await shows(noor, '.invite-card', 'You can talk to Quill');
    await noor.until(() => document.querySelector('.side [data-key="s:quill.acme"]'));
    assert.deepEqual([...noor.said, ...mila.said], []);
  } finally { await Promise.all([noor.close(), mila?.close()]); }
});

test('somebody of the organization is let in from there and never as a guest', T, async () => {
  const win = await open('c:dev.acme', '/#/s/ledger.acme');
  try {
    await win.until(() => document.querySelector('.side [data-key="s:ledger.acme"]'));
    await win.run(() => { location.hash = '#/s/ledger.acme/settings/who'; });
    await press(win, 'invite-guest');
    await shows(win, '.modal', 'Let people in to Ledger');
    await win.run(() => document.querySelector('.modal .input').focus());
    await shows(win, '.found-list', 'In Acme, and can’t use Ledger yet');
    await win.until(() => { const b = [...document.querySelectorAll('.found-list button')].find((n) => n.textContent.includes('Theo Park')); b?.click(); return !!b; });
    await shows(win, '.modal', 'so they use it from there and not as a guest');
    await press(win, 'Let them use Ledger');
    await shows(win, '.modal', 'Theo Park can use Ledger now.');
    assert.equal((await share('ledger.acme')).guests.length, 0);
    assert.ok((await world.ok('c:theo.acme', 'GET', '/api/silicons')).items.some((s) => s.handle === 'ledger.acme'));
  } finally { await win.close(); }
});

test('a dead link says so in one way, and before signing in a link says where it leads', T, async () => {
  const { links } = await world.ok('c:dev.acme', 'GET', '/api/org/invites');
  const join = links.find((l) => l.state === 'on').url.split('/').pop();
  const [gone, out, silicon] = await Promise.all([open('c:sam', `/#/invite/${'0'.repeat(40)}`), openWindow(`${world.url}/#/org/join/${join}`), openWindow(`${world.url}${await linkOf('quill.acme')}`)]);
  try {
    await shows(gone, '.invite-card', 'This link doesn’t work any more');
    await shows(out, '.invite-teaser', 'Join Acme on Beetle');
    await shows(silicon, '.invite-teaser', 'Quill is a silicon of Acme. Sign in to ask to be let in.');
  } finally { await Promise.all([gone.close(), out.close(), silicon.close()]); }
});
