// What an account of an organization shows when something is in the way, in a real window (left out where there is no browser).
//   node --test test/org-states-web.test.js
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
const put = (who, body) => world.ok(who, 'POST', '/api/dev/orgs', body);
const shows = (win, sel, text) => win.until((s, t) => [...document.querySelectorAll(s)].some((n) => n.innerText.replace(/\s+/g, ' ').includes(t)), sel, text);
const press = (win, what) => win.until((t) => { const b = [...document.querySelectorAll('button')].find((n) => n.getClientRects().length && !n.closest('[inert]') && !n.disabled && n.textContent.trim() === t); b?.click(); return !!b; }, what);

test('an organization that doesn’t allow an app Beetle needs: the account waits, and opens once it is allowed', T, async () => {
  const win = await open('c:theo.acme', '/', { width: 320, height: 700 });
  try {
    await win.until(() => document.querySelector('.foot-me'));
    await put('c:theo.acme', { blocked: 'dm' });
    await shows(win, '.signin-card', 'Beetle can’t open Acme yet');
    await win.say('Page.reload');
    await shows(win, '.signin-card', 'Acme hasn’t allowed Silicon DM, and Beetle needs it. An owner or admin can turn it on.');
    assert.equal(await win.run(() => document.documentElement.scrollWidth <= innerWidth), true);
    await press(win, 'Try again');
    await shows(win, '.toast', 'Acme still hasn’t allowed it.');
    await put('c:theo.acme', { blocked: false });
    await press(win, 'Try again');
    await win.until(() => document.querySelector('.foot-me'));
    assert.deepEqual(win.said, []);
  } finally { await put('c:theo.acme', { blocked: false }).catch(() => {}); await win.close(); }
});

test('Organizations away, or a sign-in it doesn’t know yet: the page says so, and nothing can be changed', T, async () => {
  const who = 'c:dev.acme';
  const win = await open(who, '/#/org/profile');
  const off = () => win.until(() => { const all = [...document.querySelectorAll('.hub [data-changes]')]; return all.length > 0 && all.every((n) => n.disabled); });
  try {
    await win.until(() => document.querySelector('.hub [data-changes]'));
    await put(who, { away: true });
    await win.say('Page.reload');
    await shows(win, '.hub .note', 'You can chat as always. Changes to Acme have to wait');
    await off();
    await put(who, { away: false, sign_in: true });
    await win.say('Page.reload');
    await shows(win, '.hub .org-again', 'Silicon Accounts asks once more.');
    await off();
  } finally { await put(who, { away: false, sign_in: false }).catch(() => {}); await win.close(); }
});

test('an answer that failed can be asked again, while it is the newest', T, async () => {
  const win = await open('c:dev', '/#/s/scout');
  try {
    await win.until(() => document.querySelectorAll('.bt-msg').length > 1, { frame: '#app' });
    const fail = (id, more) => win.run((e) => { for (const f of document.querySelectorAll('iframe')) f.contentWindow.postMessage({ beetle: 1, event: { type: 'message', entry: e } }, '*'); }, { id, role: 'silicon', text: '', steps: [], at: new Date().toISOString(), ...more });
    await fail('f1', { error: 'Scout stopped before it was done.', cause: 'stopped' });
    await fail('f2', { error: 'Scout couldn’t start on this.', cause: 'start', detail: 'The provider answered 529.' });
    const buttons = () => [...document.querySelectorAll('.bt-error-again')].map((b) => b.getClientRects().length > 0);
    await win.until(() => document.querySelectorAll('.bt-error-again').length === 2, { frame: '#app' });
    assert.deepEqual(await win.inFrame('#app', buttons), [false, true]);
    assert.match(await win.inFrame('#app', () => document.querySelector('.bt-error-more').textContent), /What happened.*529/);
    await win.inFrame('#app', () => [...document.querySelectorAll('.bt-error-again')].at(-1).click());
    await win.until(() => [...document.querySelectorAll('.bt-msg')].filter((n) => n.textContent.includes('Any news on the flat?')).length === 2, { frame: '#app' });
    assert.deepEqual(await win.inFrame('#app', buttons), [false, false]);
  } finally { await win.close(); }
});

test('a request refused because of a blocked app makes the page look at its account again, without the stream', T, async () => {
  const win = await open('c:theo.acme');
  try {
    await win.until(() => document.querySelector('.foot-me'));
    const heard = await win.run(async () => {
      let n = 0;
      window.addEventListener('beetle:signed-out', (e) => { n += 1; e.stopImmediatePropagation(); }, true);
      const real = window.fetch;
      const refused = () => Promise.resolve(new Response(JSON.stringify({ error: { code: 'organization_blocks_app', message: 'Not allowed.' } }), { status: 403 }));
      const { api } = await import('/ui.js');
      const out = [];
      for (const [path, how] of [['/api/silicons', {}], ['/api/me', {}], ['/api/silicons', { as: 'c:dev' }]]) {
        n = 0;
        window.fetch = refused;
        const asked = api(path, how);                        // it has called fetch by now: what the page asks by itself goes to Beetle
        window.fetch = real;
        await asked.catch(() => {});
        out.push(n);
      }
      return out;
    });
    assert.deepEqual(heard, [1, 0, 0], 'not for /api/me, which says it itself, nor for another account');
  } finally { await win.close(); }
});
