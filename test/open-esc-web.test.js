// How Beetle opens, and how Esc goes back out of a chat, in a real window (left out where there is no browser).
//   node --test test/open-esc-web.test.js
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from './standins/orgs-world.js';
import { hasBrowser, openWindow } from './standins/window.js';

const skip = hasBrowser() ? false : 'no browser on this machine';
const T = { skip, timeout: 60000 };
const CHAT = { frame: '#app' };
let world;
before(async () => { if (!skip) world = await createWorld(); });
after(async () => { await world?.close(); });

const nap = (ms) => new Promise((r) => { setTimeout(r, ms); });
async function open(who, hash = '', size = { width: 1280, height: 860 }) {
  const win = await openWindow('about:blank', size);
  await win.say('Emulation.setFocusEmulationEnabled', { enabled: true });
  await win.go(`${world.url}/api/dev/accounts?as=${who}&to=${encodeURIComponent(`/${hash}`)}`);
  await win.until(() => document.querySelector('.chat-row'));
  return win;
}
const unread = async (who) => (await world.ok(who, 'GET', '/api/rail')).items.filter((i) => i.unread).map((i) => i.key);
async function hit(win, sel) {
  const [x, y] = await win.until((s) => { const r = document.querySelector(s)?.getBoundingClientRect(); return r?.width && [r.left + r.width / 2, r.top + r.height / 2]; }, sel);
  await win.click(x, y);
}
const write = (win, text) => win.until((t) => { const n = document.querySelector('textarea'); if (!n) return false; n.focus(); document.execCommand('selectAll'); document.execCommand('delete'); if (t) document.execCommand('insertText', false, t); return n.value === t; }, text, CHAT);
const inChat = (win, fn, ...a) => win.until(fn, ...a, CHAT);
const closed = (win) => win.until(() => ['', '#/'].includes(location.hash) && document.querySelector('.main').dataset.showing === 'pages');
const stays = async (win, hash) => { await nap(600); assert.equal(await win.run(() => location.hash), hash, 'the chat stays'); };

test('Esc closes one thing at a time, the chat last, and keeps what was typed', T, async () => {
  const win = await open('c:dev', '#/s/scout');
  try {
    // Their own last message has to be there to be edited, and the writing line to have the keys.
    await inChat(win, () => !!document.querySelector('.bt-msg.user'));
    await write(win, '');
    await inChat(win, () => document.hasFocus() && document.activeElement?.tagName === 'TEXTAREA');
    await win.press('ArrowUp');
    await inChat(win, () => document.querySelector('.bt-replybar:not([hidden])')?.innerText.includes('Editing'));
    await win.press('Escape');
    await inChat(win, () => !document.querySelector('.bt-replybar:not([hidden])'));
    await stays(win, '#/s/scout');
    await write(win, '/');
    await inChat(win, () => document.querySelector('.bt-pop'));
    await win.press('Escape');
    await inChat(win, () => !document.querySelector('.bt-pop'));
    await stays(win, '#/s/scout');
    await write(win, 'Half a thought');
    await inChat(win, () => { document.querySelector('textarea').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true, isComposing: true })); return true; });
    await stays(win, '#/s/scout');
    await inChat(win, () => { const d = new DataTransfer(); d.items.add(new File(['words'], 'plan.txt', { type: 'text/plain' })); const i = document.querySelector('input[type=file]'); i.files = d.files; i.dispatchEvent(new Event('change', { bubbles: true })); return true; });
    await inChat(win, () => document.querySelector('.bt-tray:not([hidden])'));
    await inChat(win, () => { document.querySelector('textarea').focus(); return true; });
    await win.press('Escape');
    await inChat(win, () => !document.querySelector('.bt-tray:not([hidden])') && document.querySelector('.bt-toast button')?.textContent === 'Undo');
    await stays(win, '#/s/scout');
    await win.press('Escape');
    await closed(win);
    await win.until(() => document.activeElement?.dataset.key === 's:scout');
    await win.press('Escape');
    await stays(win, '#/');
    await win.press('Enter');
    await win.until(() => location.hash === '#/s/scout');
    await inChat(win, () => document.querySelector('textarea')?.value === 'Half a thought');
    await write(win, '');
    assert.deepEqual(win.said, []);
  } finally { await win.close(); }
});

test('Esc with a call on makes the call small and leaves the chat', T, async () => {
  const win = await open('c:dev', '#/s/scout');
  try {
    await inChat(win, () => document.querySelector('textarea'));
    await win.run(() => localStorage.setItem('beetle:call-notice:c:dev', '3'));
    const rings = setInterval(() => world.ok('c:dev', 'POST', '/api/dev/orgs/event', { type: 'ring' }).catch(() => {}), 700);      // one made up before the feed is open is lost
    try { await win.until(() => document.querySelector('.call') || (document.querySelector('.ringing .answer')?.click(), false)); } finally { clearInterval(rings); }
    await win.press('Escape');
    await win.until(() => !document.querySelector('.call:not(.mini, .leaving)'));
    await stays(win, '#/s/scout');
  } finally { await win.close(); }
});

test('Beetle opens with the list and no chat, and reads nothing by it; a reload does the same', T, async () => {
  const who = 'c:dev.acme';
  await world.ok(who, 'POST', '/api/dev/orgs/event', { type: 'message', from: 'c:ana.acme', text: 'The press release is ready.' });
  for (const last = Date.now() + 10000; !(await unread(who)).length && Date.now() < last;) await nap(100);
  const had = await unread(who);
  assert.ok(had.length);
  const win = await open(who);
  try {
    await closed(win);
    await nap(2500);
    assert.deepEqual(await unread(who), had);
    await hit(win, `.chat-row[data-key="${had[0]}"]`);
    await win.until(() => /^#\/[sc]\//.test(location.hash));
    for (const last = Date.now() + 10000; (await unread(who)).includes(had[0]) && Date.now() < last;) await nap(100);
    assert.equal((await unread(who)).includes(had[0]), false, 'a chat somebody opens is read');
    await win.say('Page.reload');
    await win.until(() => location.hash === '#/' && document.querySelector('.chat-row') && document.querySelector('.main').dataset.showing === 'pages');
  } finally { await win.close(); }
});

test('a link opens its chat, and Beetle’s own reload stays in it', T, async () => {
  const win = await open('c:dev', '#/s/nova');
  try {
    await win.until(() => location.hash === '#/s/nova' && document.querySelector('.main').dataset.showing === 'tabs');
    await win.run(() => { sessionStorage.setItem('beetle:stay', location.href); window.before = true; });
    await win.say('Page.reload');
    await win.until(() => !window.before && document.querySelector('.main')?.dataset.showing === 'tabs' && location.hash === '#/s/nova');
  } finally { await win.close(); }
});
