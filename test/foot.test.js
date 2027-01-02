// The foot of the chat list and the buttons over it, in a real window (left out where there is no browser):
// who you are opens a menu, your Home opens Home, and Settings is beside the "+".
//   node --test test/foot.test.js
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHost } from './standins/host.js';
import { hasBrowser, openWindow } from './standins/window.js';

const skip = hasBrowser() ? false : 'no browser on this machine';
let host;
let win;
let data;
before(async () => {
  if (skip) return;
  // A Home with three accounts that Beetle's stand-in mode pretends are connected.
  data = fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-foot-'));
  fs.mkdirSync(path.join(data, 'records', 'homes'), { recursive: true });
  const at = new Date().toISOString();
  fs.writeFileSync(path.join(data, 'records', 'homes', 'c_dev.json'), JSON.stringify({ carbon: 'c:dev', labels: {}, created_at: at, fake: [['max-1', 'claude-code'], ['max-2', 'claude-code'], ['gpt', 'codex']].map(([id, plugin]) => ({ id, plugin, connected: true, created_at: at })) }), { mode: 0o600 });
  host = await createHost({ silicons: ['scout'], data });
  win = await openWindow(`${host.url}/#/s/scout`);
  await win.until(() => document.querySelectorAll('.foot-home .ring-acct').length === 3);
  await win.until(() => document.activeElement?.tagName === 'IFRAME');       // the chat that was opened takes the keyboard, once
});
after(async () => { await win?.close(); await host?.close(); if (data) fs.rmSync(data, { recursive: true, force: true }); });

const on = () => win.run(() => document.activeElement?.dataset.key || document.activeElement?.querySelector('span:not(.avatar)')?.textContent || null);
const rows = () => win.run(() => [...document.querySelectorAll('.menu [role^="menuitem"]')].map((n) => [n.querySelector('span:not(.avatar)').textContent, n.getAttribute('role'), n.getAttribute('aria-checked')]));
const section = () => win.until(() => document.querySelector('.hub [aria-current="page"]')?.dataset.key);
const shut = async () => { await win.run(() => document.querySelector('.hub [aria-label="Close settings"]').click()); await win.until(() => !document.querySelector('.hub')); };

test('two buttons, each named for what it does', { skip, timeout: 60000 }, async () => {
  const got = await win.run(() => [...document.querySelectorAll('.foot-two > button')].map((b) => [b.dataset.key, b.getAttribute('aria-label').split('. ').slice(0, 2).join('. '), b.getAttribute('aria-haspopup')]));
  assert.deepEqual(got.map(([key, , opens]) => [key, opens]), [['me', 'menu'], ['home', 'dialog']]);
  assert.equal(got[0][1], 'Dev Carbon. Accounts and settings');
  assert.match(got[1][1], /^Home\. Claude Max.*5 hour limit 78% left/);
  // Over the list: Settings, the plus that makes something new, and under them the search. (There is only a silicon to make here.)
  assert.deepEqual(await win.run(() => [...document.querySelectorAll('.side-top button, .side-find button')].filter((b) => b.offsetWidth).map((b) => [b.getAttribute('aria-label'), b.querySelector('.ic').className.replace(/^ic ph ph-|^.*ph-/, '')])),
    [['Settings', 'gear-six'], ['New silicon', 'plus'], ['Search chats', 'magnifying-glass']]);
});

test('who you are opens a menu upwards: your accounts, Settings; all with the keyboard', { skip, timeout: 60000 }, async () => {
  await win.run(() => document.querySelector('[data-key="me"]').focus());
  await win.press('Enter');
  assert.deepEqual(await rows(), [['Dev Carbon', 'menuitemradio', 'true'], ['Settings', 'menuitem', null]], 'nobody signs out of a developer’s Beetle');
  const where = await win.run(() => [document.querySelector('.menu').getBoundingClientRect().bottom, document.querySelector('[data-key="me"]').getBoundingClientRect().top, document.querySelector('[data-key="me"]').getAttribute('aria-expanded')]);
  assert.ok(where[0] <= where[1]);
  assert.equal(where[2], 'true');
  assert.equal(await on(), 'Dev Carbon', 'it begins at the one in use');
  await win.press('Escape');
  assert.equal(await on(), 'me');
  await win.press('Enter');
  await win.press('ArrowDown');
  assert.equal(await on(), 'Settings');
  await win.press('Enter');
  assert.equal(await section(), 'general');
  await shut();
  assert.equal(await on(), 'me', 'closed, the keyboard is where it was');
  await win.press('Tab');
  assert.equal(await on(), 'home');
});

test('the rings open Home, the gear opens Settings, and the plus opens what it did', { skip, timeout: 60000 }, async () => {
  const click = async (q) => { const r = await win.run((s) => { const b = document.querySelector(s).getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2]; }, q); await win.click(...r); };
  await click('[data-key="home"]');
  assert.equal(await section(), 'home');
  await shut();
  assert.equal(await on(), 'home');
  await click('[data-key="settings"]');
  assert.equal(await section(), 'home', 'where it was left');
  await shut();
  assert.equal(await on(), 'settings');
  await click('.side-top [aria-label="New silicon"]');
  await win.until(() => location.hash === '#/new');
});

test('a guest has no Home button, and signing out is the last in the menu', { skip, timeout: 60000 }, async () => {
  await win.run(async () => {
    const { footPanel } = await import('/foot.js');
    const me = { account: { id: 'c:ana', display_name: 'Ana' }, host: {} };
    const box = document.createElement('div');
    box.id = 'apart';
    box.append(footPanel({ me, sees: false, home: null, go() {}, signOut() {} }));
    document.body.append(box);
    box.querySelector('[data-key="me"]').click();
  });
  assert.deepEqual((await rows()).map(([name]) => name), ['Ana', 'Add an account…', 'Settings', 'Sign out']);
  await win.press('Escape');
  assert.equal(await win.run(() => document.querySelectorAll('#apart button').length), 1);
  await win.run(() => document.querySelector('#apart').remove());
});
