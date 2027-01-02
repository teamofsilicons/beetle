// The first time in Beetle, in a real window (left out where there is no browser): how one uses it, the two steps to a first
// silicon, making an organization and asking others in. And web/qr.js. Coming into one is in org-join-web.test.js.
//   node --test test/first-time-web.test.js
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { qr } from '../web/qr.js';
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
const type = (win, sel, text) => win.until((s, v) => { const n = document.querySelector(s); if (!n) return false; n.focus(); n.value = v; n.dispatchEvent(new Event('input', { bubbles: true })); return true; }, sel, text);
// At the stand-in for Silicon Accounts, the page that asks which account.
const choose = (win, id) => win.until((who) => { const n = !document.querySelector('.begin') && [...document.querySelectorAll('a, button')].find((x) => x.textContent.includes(who)); if (n) n.click(); return !!n; }, id);
const words = (win, sel) => win.run((s) => document.querySelector(s)?.innerText.replace(/\s+/g, ' ').trim() || '', sel);
// Nothing may hang over the side, at any width.
const fits = (win) => win.run(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('.begin *, .main *')].filter((n) => n.getClientRects().length && !n.closest('svg, .chips, .in-faces')).every((n) => n.getBoundingClientRect().right <= innerWidth + 1));

test('somebody new says first how they use Beetle, and as an individual gets a Home and a silicon in two steps', T, async () => {
  const win = await open('c:noor', '/#/s/nobody', { width: 320, height: 640 });
  try {
    assert.equal(await page(win, 'choose'), 'How will you use Beetle?');
    assert.ok(await fits(win));
    await win.press('Escape');
    assert.equal(await win.run(() => location.hash), '#/start', 'there is nothing under it to go back to');
    await press(win, 'individual');
    await win.until(() => /Make your first silicon/.test(document.querySelector('.side')?.innerText));
    await press(win, 'first');
    await win.until(() => document.querySelector('.first-steps [aria-current="step"]')?.textContent === '1Your Home');
    assert.ok(await fits(win));
    assert.ok(await win.until(() => [...document.querySelectorAll('button')].find((n) => n.textContent === 'Make my Home')?.disabled), 'not before an account is connected');
    await press(win, 'Connect ChatGPT');
    await win.until(() => [...document.querySelectorAll('button')].some((n) => n.textContent === 'Make my Home' && !n.disabled) || (document.querySelector('.modal [data-key="done"], .modal .btn.primary')?.click(), false));
    await win.press('Escape');
    await press(win, 'Make my Home');
    await win.until(() => document.querySelector('.first-steps [aria-current="step"]')?.textContent === '2Your silicon' && document.querySelector('.main h1')?.textContent === 'New silicon');
    assert.deepEqual(win.said, []);
  } finally { await win.close(); }
});

test('making an organization: a free id, nothing made before it was read, then others are asked in', T, async () => {
  const win = await open('c:ana', '/#/org/new');
  try {
    assert.equal(await page(win, 'make'), 'Make an organization');
    await type(win, '#org-name', 'Acme');
    await win.until(() => /taken/.test(document.querySelector('.id-field .field-hint').textContent));
    assert.equal(await win.run(() => document.querySelector('.begin-acts .primary').disabled), true);
    await type(win, '#org-name', 'Lumen Works');
    await win.until(() => /lumen-works is free/.test(document.querySelector('.id-field .field-hint').textContent));
    await press(win, 'Next');
    assert.match(await words(win, '.begin-in'), /You’ll be ana\.lumen-works, its owner.*belong to Lumen Works, not to you.*can’t be changed/);
    const had = () => world.orgs.get('lumen-works');
    assert.equal(!!had(), false);
    await press(win, 'Make Lumen Works');
    await win.until(() => document.querySelector('.begin h1').textContent === 'Lumen Works is ready');
    assert.ok(had());
    await press(win, 'Continue');
    await choose(win, 'c:ana.lumen-works');
    assert.equal(await page(win, 'welcome'), 'Who else is in Lumen Works?');
    assert.equal(await win.run(() => location.pathname), '/@ana.lumen-works/');
    // A list that is pasted becomes a line for each; what is wrong is said on its line, and nothing goes out before.
    await win.run(() => { const d = new DataTransfer(); d.setData('text', 'bea@example.com, bo@example.com'); document.querySelector('.invite-line .input').dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); });
    assert.match(await words(win, '.invite-line:nth-child(2)'), /3 to 30/);
    await press(win, 'Send 2 invitations');
    assert.equal(await win.run(() => [document.querySelectorAll('.invite-sent').length, document.activeElement.value].join()), '0,bo');
    await win.run(() => { const n = document.activeElement; n.value = 'bo-lin'; n.dispatchEvent(new Event('input', { bubbles: true })); });
    await press(win, 'Send 2 invitations');
    await win.until(() => document.querySelectorAll('.invite-sent').length === 2);
    assert.match(await words(win, '.invite-lines'), /bea@example\.com bea\.lumen-works.*bo-lin\.lumen-works/);
    await press(win, 'With a link');
    await press(win, 'Make link');
    await win.until(() => /#\/org\/join\/\w+$/.test(document.querySelector('.link-line .input')?.value));
    await press(win, 'QR code');
    assert.ok(await win.run(() => document.querySelector('.qr').getClientRects().length));
    await press(win, 'Done');
    await win.until(() => /Make Lumen Works’s first silicon/.test(document.querySelector('.main')?.innerText));
    await press(win, 'first');
    await win.until(() => document.querySelector('.first-steps [aria-current="step"]')?.textContent === '1Lumen Works’s Home');
    assert.match(await words(win, '.home-intro'), /share one Home and can read each other’s files/);
    assert.deepEqual(win.said, []);
  } finally { await win.close(); }
});

test('a QR code is one a camera reads', { timeout: 30000 }, async (t) => {
  // The three corners and the line between them, whatever it says.
  const corner = ['1111111', '1000001', '1011101', '1011101', '1011101', '1000001', '1111111'];
  const texts = ['https://example.com', `https://example.com/#/org/join/${'a1'.repeat(20)}`, 'x'.repeat(200)];
  for (const text of texts) {
    const m = qr(text);
    const at = (x, y) => corner.map((_, i) => m[y + i].slice(x, x + 7).map(Number).join(''));
    assert.deepEqual(at(0, 0), corner);
    assert.deepEqual(at(m.length - 7, 0), corner);
    assert.deepEqual(at(0, m.length - 7), corner);
    assert.equal(m[6].slice(8, m.length - 8).every((v, i) => Number(v) === Number(i % 2 === 0)), true);
  }
  if (skip) { t.diagnostic('read by no camera here: no browser'); return; }
  const win = await open('c:dev');
  try {
    const read = await win.run(async (all) => {
      if (!('BarcodeDetector' in window) || !(await BarcodeDetector.getSupportedFormats()).includes('qr_code')) return null;
      const { qr: make } = await import('/qr.js');
      const out = [];
      for (const text of all) {
        const m = make(text);
        const c = Object.assign(document.createElement('canvas'), { width: (m.length + 8) * 6, height: (m.length + 8) * 6 });
        const g = c.getContext('2d');
        g.fillStyle = '#fff';
        g.fillRect(0, 0, c.width, c.height);
        g.fillStyle = '#000';
        m.forEach((row, y) => row.forEach((on, x) => { if (on) g.fillRect((x + 4) * 6, (y + 4) * 6, 6, 6); }));
        out.push((await new BarcodeDetector({ formats: ['qr_code'] }).detect(c))[0]?.rawValue);
      }
      return out;
    }, texts);
    if (read) assert.deepEqual(read, texts); else t.diagnostic('this browser reads no codes');
  } finally { await win.close(); }
});
