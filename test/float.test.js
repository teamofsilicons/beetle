// Nothing that floats is ever cut off (web/tab/float.js): the sum of where a thing goes, for every size
// and place, and then each menu, submenu, picker, tip, card, note and dialog of Beetle opened in a real
// window, a very small one too, from each of its corners (left out where there is no browser).
//   node --test test/float.test.js
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import '../web/tab/float.js';
import { createHost } from './standins/host.js';
import { start as startServices, TOKENS, png } from './standins/services.js';
import { hasBrowser, openWindow } from './standins/window.js';

const { spot } = globalThis.beetleFloat;
const web = new URL('../web/', import.meta.url);

// ---------- the sum ----------

const inside = (r, room) => r.left >= room.left && r.top >= room.top && r.left + r.w <= room.right && r.top + r.h <= room.bottom;
const box = (left, top, w = 0, h = 0) => ({ left, top, right: left + w, bottom: top + h });

test('wherever it belongs and whatever its size, all of it is in the room', () => {
  const rooms = [box(8, 8, 1084, 744), box(8, 8, 304, 184), box(200, 60, 400, 120), box(8, 8, 90, 60)];
  const sizes = [[200, 120], [352, 420], [40, 30], [2000, 2000], [300, 100], [1200, 40]];
  let n = 0;
  for (const room of rooms) for (const [w, h] of sizes) for (const side of ['below', 'above', 'right', 'left', 'on']) for (const align of ['start', 'center', 'end']) for (const clear of [false, true]) {
    for (const x of [-50, room.left, (room.left + room.right) / 2, room.right - 10, room.right + 90]) for (const y of [-50, room.top, (room.top + room.bottom) / 2, room.bottom - 10, room.bottom + 90]) {
      const at = box(x, y, 36, 20);
      const r = spot({ w, h }, at, room, { side, align, clear, beyond: box(x - 90, y - 60, 180, 200) });
      if (!(inside(r, room) && r.w <= w && r.h <= h && r.h > 0)) assert.fail(JSON.stringify({ room, w, h, side, align, clear, at, r }));
      n += 1;
    }
  }
  for (const room of rooms) for (const [w, h] of sizes) for (const side of ['center', 'top', 'bottom']) for (const align of ['center', 'end']) { assert.ok(inside(spot({ w, h }, null, room, { side, align }), room)); n += 1; }
  assert.ok(n > 10000);
});

test('it goes where it was asked to while there is room, and else to the other side', () => {
  const room = box(8, 8, 984, 684);
  const at = box(400, 300, 40, 30);
  const go = (size, a, how) => { const r = spot(size, a, room, how); return [r.side, r.left, r.top]; };
  assert.deepEqual(go({ w: 200, h: 100 }, at, {}), ['below', 400, 336]);
  assert.deepEqual(go({ w: 200, h: 100 }, at, { side: 'above', align: 'end' }), ['above', 240, 194]);
  assert.deepEqual(go({ w: 200, h: 100 }, at, { side: 'above', align: 'center', gap: 8 }), ['above', 320, 192]);
  assert.deepEqual(go({ w: 200, h: 400 }, at, {}), ['below', 400, 292], 'room on neither side: over what it belongs to, all of it shown');
  assert.deepEqual(go({ w: 200, h: 100 }, box(400, 640, 40, 30), {}), ['above', 400, 534]);
  assert.deepEqual(go({ w: 200, h: 100 }, box(900, 640, 90, 40), { side: 'right', gap: 4 }), ['left', 696, 592]);
  // A submenu with room on neither side goes under the whole menu, or over it.
  assert.deepEqual(spot({ w: 200, h: 90 }, box(20, 60, 220, 30), box(8, 8, 304, 484), { side: 'right', gap: 4, beyond: box(20, 40, 220, 200) }).side, 'below');
  assert.deepEqual(spot({ w: 200, h: 90 }, box(20, 360, 220, 30), box(8, 8, 304, 484), { side: 'right', gap: 4, beyond: box(20, 240, 220, 200) }).side, 'above');
});

test('a list for the field that is typed in gets shorter before it covers the field', () => {
  const room = box(8, 8, 304, 284);
  const field = box(20, 220, 280, 40);
  const r = spot({ w: 280, h: 400 }, field, room, { side: 'above', clear: true });
  assert.deepEqual([r.side, r.top, r.h], ['above', 8, 206]);
  assert.ok(r.top + r.h <= field.top);
  // With next to no room beside it, it is better over the field than one line tall.
  assert.equal(spot({ w: 280, h: 400 }, box(20, 60, 280, 200), room, { side: 'above', clear: true }).h, 284);
});

test('a dialog is in the middle, and a note at its edge', () => {
  const room = box(16, 16, 968, 668);
  assert.deepEqual(spot({ w: 400, h: 200 }, null, room), { left: 300, top: 250, side: 'center', w: 400, h: 200 });
  assert.deepEqual(spot({ w: 200, h: 40 }, null, room, { side: 'top' }), { left: 400, top: 16, side: 'top', w: 200, h: 40 });
  assert.deepEqual(spot({ w: 200, h: 40 }, null, room, { side: 'bottom', align: 'end' }), { left: 784, top: 644, side: 'bottom', w: 200, h: 40 });
});

// ---------- the list of them ----------

// Everything in the styles that lies over the page. What is not in one of these two lists was never
// looked at in a small window: send it through beetleFloat, open it below, and add it here.
const FLOATS = {
  page: ['.menu', '.tip', '.toast', '.app-pick', '.ringings', '.call.mini', '.modal'],
  chat: ['.bt-menu', '.bt-pop', '.bt-toast', 'sx-dialog'],
  file: ['.op-menu', '.op-sheet', '.op-toast', '.we-pop', '.st-bar', '.st-menu', '.st-pdf-findbox', '.st-map-side'],
  site: ['.count-corner'],                                                                          // opened in small windows in measure.test.js
};
const FILLS = ['.modal-back', '.hub', '.begin', '.call', '.bt-lightbox', '.op-sheet-back', '.wp-frame',     // as large as the window, whatever its size
  '.dock', 'html.narrow .dock',                                                                     // the side window: a part of the page, which keeps to it
  '.call[data-video]:not(.mini) .heard', '.mcard.ghost', 'body > .bt-msg.bt-stuck-out'];             // words in the call; what is under the pointer as it is dragged; a message on its way out
test('everything that lies over the page is known here', () => {
  const sheets = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((f) => (f.name === 'vendor' ? [] : f.isDirectory() ? sheets(new URL(`${f.name}/`, dir)) : f.name.endsWith('.css') ? [new URL(f.name, dir)] : []));
  const found = sheets(web).flatMap((file) => [...fs.readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => /position:\s*fixed/.test(m[2])).flatMap((m) => m[1].trim().split(/,\s*(?![^(]*\))/)));
  const known = new Set([...Object.values(FLOATS).flat(), ...FILLS]);
  assert.deepEqual(found.filter((s) => !known.has(s)), []);
});

// ---------- in a window ----------

const skip = hasBrowser() ? false : 'no browser on this machine';
const SIZES = [[320, 260], [760, 200], [1100, 760]];
const CORNERS = ['top left', 'top right', 'bottom left', 'bottom right'];

// Runs in the page: what is wrong with each thing that floats there now. Nothing, if all is well.
function wrong(selectors) {
  const out = [];
  let seen = 0;
  const look = (n, name) => {
    const r = n.getBoundingClientRect();
    if (!r.width || !r.height) return;
    seen += 1;
    const where = `${name} ${[r.left, r.top, r.right, r.bottom].map(Math.round)} in ${innerWidth}x${innerHeight}`;
    if (r.left < 0 || r.top < 0 || r.right > innerWidth + 0.5 || r.bottom > innerHeight + 0.5) out.push(`cut off: ${where}`);
    if (getComputedStyle(n).position !== 'fixed') out.push(`not fixed: ${where}`);
    // Nothing around it may clip it: the page's body, a shade as large as the window, or the browser's own top layer.
    if (!n.matches('dialog')) {
      for (let p = n.parentElement; p && p !== document.body; p = p.parentElement) {
        const s = getComputedStyle(p);
        const b = p.getBoundingClientRect();
        const full = b.left <= 0 && b.top <= 0 && b.right >= innerWidth && b.bottom >= innerHeight;
        if (!full && (s.transform !== 'none' || s.filter !== 'none' || /paint|strict|content/.test(s.contain))) out.push(`inside ${p.className}, which can clip it: ${where}`);
      }
    }
    // What does not fit in it can be reached: it scrolls, or a part of it does.
    const scrolls = (x) => /auto|scroll/.test(getComputedStyle(x).overflowY);
    if (n.scrollHeight > n.clientHeight + 1 && !scrolls(n)) {
      const last = [...n.children].filter((k) => k.getBoundingClientRect().height).at(-1)?.getBoundingClientRect();
      if (last && last.bottom > r.bottom + 1) out.push(`can't be scrolled (${n.scrollHeight} in ${n.clientHeight}): ${where}`);
    }
  };
  for (const s of selectors) for (const n of document.querySelectorAll(s)) look(n.localName === 'sx-dialog' ? n.shadowRoot.querySelector('dialog') : n, s);
  return { seen, out };
}
// Puts a button of the page into a corner of the window, to open something from there.
function toCorner(selector, corner) {
  const n = selector ? document.querySelector(selector) : document.querySelector('#corner') || document.body.appendChild(Object.assign(document.createElement('button'), { id: 'corner', textContent: 'x' }));
  const [y, x] = corner.split(' ');
  n.style.cssText = `position: fixed; z-index: 9; margin: 0; width: 28px; height: 28px; inset: auto; ${y}: 0; ${x}: 0;`;
  return !!n;
}
const point = ([w, h], corner) => { const [y, x] = corner.split(' '); return { x: x === 'left' ? 1 : w - 2, y: y === 'top' ? 1 : h - 2 }; };

let host;
let win;
let services;
let drive;
before(async () => {
  if (skip) return;
  drive = fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-float-drive-'));
  fs.mkdirSync(path.join(drive, 'Plans'));
  fs.writeFileSync(path.join(drive, 'Plans', 'two.pdf'), pdf(3));
  fs.writeFileSync(path.join(drive, 'Plans', 'walk.geojson'), JSON.stringify({ type: 'FeatureCollection', features: [{ type: 'Feature', properties: Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`fact ${i}`, `what is known ${i}`])), geometry: { type: 'Point', coordinates: [73.8, 15.5] } }] }));
  fs.writeFileSync(path.join(drive, 'Plans', 'photo.png'), png(40, 30, [10, 120, 200]));
  services = await startServices({ dir: drive });
  host = await createHost({ silicons: ['scout'], env: { BEETLE_DEV_APP_TOKENS: JSON.stringify(TOKENS), BRIEFCASE_API_URL: services.urls.briefcase, WRITE_API_URL: services.urls.write, CALC_API_URL: services.urls.calc } });
  win = await openWindow(`${host.url}/#/s/scout`);
  await win.until(() => !!document.querySelector('.chat-row'));
});
after(async () => { await win?.close(); await host?.close(); await services?.close?.(); if (drive) fs.rmSync(drive, { recursive: true, force: true }); });

// A PDF with words on each page, as small as one can be.
function pdf(pages) {
  const objs = [`<< /Type /Catalog /Pages 2 0 R >>`, `<< /Type /Pages /Count ${pages} /Kids [${Array.from({ length: pages }, (_, i) => `${4 + i * 2} 0 R`).join(' ')}] >>`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  for (let i = 0; i < pages; i++) {
    const words = `BT /F1 24 Tf 60 700 Td (Page ${i + 1} of the plan) Tj ET`;
    objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + i * 2} 0 R >>`, `<< /Length ${words.length} >>\nstream\n${words}\nendstream`);
  }
  let out = '%PDF-1.4\n';
  const at = objs.map((o, i) => { const where = out.length; out += `${i + 1} 0 obj\n${o}\nendobj\n`; return where; });
  const xref = out.length;
  return `${out}xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${at.map((a) => `${String(a).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
}

// Waits until none of them has moved for four frames: on a busy computer two are not enough to come to rest.
async function settled(selectors) {
  const where = () => JSON.stringify(selectors.flatMap((s) => [...document.querySelectorAll(s)]).map((n) => { const r = n.getBoundingClientRect(); return [r.left, r.top, r.width, r.height].map(Math.round); }));
  let was = where();
  for (let same = 0, i = 0; same < 4 && i < 180; i += 1) {
    await new Promise((d) => { requestAnimationFrame(d); });
    const now = where();
    same = now === was ? same + 1 : 0;
    was = now;
  }
}
// Opens something with `open`, looks at it in the window it was opened in, and again when that window has
// become another size. `frame`: the frame it is in.
async function check(what, selectors, size, { frame = null, atLeast = 1 } = {}) {
  const run = (fn, ...args) => (frame ? win.inFrame(frame, fn, ...args) : win.run(fn, ...args));
  for (const now of [size, size[0] > 400 ? [300, 560] : [820, 420], size]) {
    await win.size(...now);
    await run(settled, selectors);
    const { seen, out } = await run(wrong, selectors);
    assert.ok(seen >= atLeast, `${what}: ${seen} of ${atLeast} there, in ${now.join('x')}`);
    assert.deepEqual(out, [], `${what}, opened in ${size.join('x')}, now ${now.join('x')}`);
  }
}

test('the menus, cards, notes and dialogs of the page', { skip, timeout: 120000 }, async () => {
  for (const size of SIZES) {
    for (const corner of CORNERS) {
      await win.size(...size);
      await win.run(toCorner, null, corner);
      const from = `${corner}, ${size.join('x')}`;
      await win.run(async (at) => {
        const { menu, h } = await import('/ui.js');
        const rows = Array.from({ length: 14 }, (_, i) => ({ label: `A thing to do with rather a long name ${i}`, icon: 'gear', run() {} }));
        window.shut = menu(at || document.querySelector('#corner'), rows, { head: h('div', { class: 'menu-head' }, h('div', {}, h('b', {}, 'Somebody with a name'), h('small', {}, 'c:somebody'))), side: at ? 'below' : 'above' });
      }, corner.startsWith('top') ? point(size, corner) : null);
      await check(`a menu from the ${from}`, ['.menu'], size);
      await win.run(() => window.shut());
      // The card about a plan's limits, which was cut off at the foot of the window.
      await win.run(async () => {
        const [{ hoverTip }, { usageTip }] = await Promise.all([import('/ui.js'), import('/home.js')]);
        const soon = new Date(Date.now() + 9e6).toISOString();
        const meters = [['5 hour limit', 18000, 0.22], ['Weekly limit', 604800, 0.93]].map(([label, windowSecs, used]) => ({ label, windowSecs, used, unit: 'ratio', resetAt: soon }));
        const n = document.querySelector('#corner');
        if (!n.tip) { n.tip = true; hoverTip(n, () => { const d = document.createElement('div'); d.append(usageTip({ provider: 'claude', name: 'Claude Max #1', named: true, plan: 'Max', meters }), ...['One more line', 'and another'].map((t) => Object.assign(document.createElement('p'), { textContent: t }))); return d; }); }
        n.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse' }));
      });
      await win.until(() => !!document.querySelector('.tip'));
      await check(`the usage card from the ${from}`, ['.tip'], size);
      await win.run(async () => { (await import('/ui.js')).dropTip(); });
    }
    await win.run(() => document.querySelector('#corner')?.remove());
    for (const how of [{}, { wide: true }, { top: true }]) {
      await win.size(...size);
      await win.run(async (o) => {
        const { modal, h } = await import('/ui.js');
        modal({ title: 'A dialog with a good many things in it', body: h('div', {}, ...Array.from({ length: 30 }, (_, i) => h('p', {}, `Line ${i} of it.`))), actions: [{ label: 'Cancel' }, { label: 'Do it', kind: 'primary' }], ...o });
      }, how);
      await check(`a dialog ${JSON.stringify(how)}`, ['.modal'], size);
      await win.press('Escape');
      await win.until(() => !document.querySelector('.modal'));
    }
    await win.run(async () => { (await import('/ui.js')).toast('Something went wrong, and here is a good long sentence that says what it was and what can be done about it now.', 'bad', { action: { label: 'Try again', run() {} } }); });
    await check('a note', ['.toast'], size);
    await win.run(() => document.querySelector('.toast')?.remove());
  }
});

// What is said in the chat: a few messages of both, a long one, reactions, one that was changed, a picture.
const words = (i) => ({ id: `m${i}`, code: `a${i}b`, role: i % 2 ? 'user' : 'silicon', text: i % 7 === 3 ? 'A longer message that goes on for a while and wraps.\n'.repeat(9) : `Message ${i}`, at: new Date(Date.UTC(2027, 0, 1, 9, i)).toISOString(), edited: i === 18, edited_at: i === 18 ? new Date(Date.UTC(2027, 0, 1, 10)).toISOString() : undefined,
  reactions: i > 15 ? [{ emoji: '👍', count: 12, mine: true, names: ['You'], who: Array.from({ length: 12 }, (_, k) => ({ id: `c:p${k}`, name: `Person number ${k}`, me: !k })) }] : [] });

test('the menus, pickers, lists and notes of a chat', { skip, timeout: 120000 }, async () => {
  const CHAT = '#app';
  const chat = (fn, ...args) => win.inFrame(CHAT, fn, ...args);
  const open = async (key) => {
    // Esc for each level that is open, and no more: the next one would close the chat.
    for (let i = 0; i < 3 && await chat(() => !!document.querySelector('.bt-menu, .bt-pop')); i++) await win.press('Escape');
    await chat(() => { document.activeElement?.blur(); document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); });
    return key;
  };
  await win.size(1100, 760);
  await win.until(() => !!document.querySelector('.bt-form, form'), { frame: CHAT });
  const tell = (event) => win.run((ev) => { for (const f of document.querySelectorAll('iframe')) f.contentWindow.postMessage({ beetle: 1, event: ev }, '*'); }, event);
  // (The server says now and then that this one is stopped, which it is.)
  const running = () => tell({ type: 'status', status: { state: 'running' }, models: { names: Array.from({ length: 24 }, (_, i) => `a-model-with-a-name-${i}`), default: 'a-model-with-a-name-0' } });
  await running();
  for (let i = 0; i < 20; i++) await tell({ type: 'message', entry: words(i) });
  await win.until(() => document.querySelectorAll('.bt-msg').length >= 20, { frame: CHAT });

  for (const size of SIZES) {
    for (const corner of CORNERS) {
      const from = `${corner}, ${size.join('x')}`;
      for (const [what, button] of [['what the chat can do', '.bt-more'], ['what can be added', '.bt-tool[data-pop="add"]']]) {
        await win.size(...size);
        await chat(toCorner, button, corner);
        await running();
        await win.until((b) => !document.querySelector(b).disabled, button, { frame: CHAT });
        await chat((b) => document.querySelector(b).click(), button);
        await check(`${what}, from the ${from}`, ['.bt-menu'], size, { frame: CHAT });
        await open();
        await chat((b) => document.querySelector(b).removeAttribute('style'), button);
      }
      // A message's menu at the pointer, and every second level of it.
      for (const row of [null, '.bt-react-pick.more', 'Reactions', 'Info']) {
        await win.size(...size);
        await chat(([x, y], name) => {
          const all = document.querySelectorAll('.bt-msg[data-id="m18"] .bt-bubble, .bt-msg[data-id="m18"]');
          all[all.length - 1].dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: x, clientY: y }));
          if (name) (name[0] === '.' ? document.querySelector(`.bt-menu ${name}`) : [...document.querySelectorAll('.bt-menu > button')].find((b) => b.textContent.startsWith(name))).click();
        }, Object.values(point(size, corner)), row);
        await check(`a message's menu${row ? `, ${row},` : ''} from the ${from}`, ['.bt-menu'], size, { frame: CHAT, atLeast: row ? 2 : 1 });
        await open();
      }
    }
    // What opens over the field, wherever that is.
    for (const typed of ['/', ':smi']) {
      await win.size(...size);
      await chat((t) => { const f = document.querySelector('textarea'); f.focus(); f.value = ''; document.execCommand('insertText', false, t); }, typed);
      await win.until(() => !!document.querySelector('.bt-pop'), { frame: CHAT });
      await check(`the list for ${typed}`, ['.bt-pop'], size, { frame: CHAT });
      await chat(() => { document.querySelector('textarea').focus(); document.execCommand('selectAll'); document.execCommand('delete'); });
      await open();
    }
    await win.size(...size);
    await chat(() => { document.querySelector('.bt-tool[data-pop="pick"]').click(); });
    await win.until(() => !!document.querySelector('.bt-pop'), { frame: CHAT });
    await check('the emoji picker', ['.bt-pop'], size, { frame: CHAT });
    await open();
    // A note of its own, and the pill beside each message that can be seen, which lies in what scrolls.
    await chat(() => { document.querySelector('.bt-msg[data-id="m18"]').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 9, clientY: 9 })); [...document.querySelectorAll('.bt-menu > button')].find((b) => b.textContent.startsWith('Copy')).click(); });
    await win.until(() => !!document.querySelector('.bt-toast'), { frame: CHAT });
    await check('a note in the chat', ['.bt-toast'], size, { frame: CHAT });
    await win.size(...size);
    const cut = await chat(() => {
      const room = document.querySelector('.bt-messages').getBoundingClientRect();
      const seen = [...document.querySelectorAll('.bt-msg')].filter((n) => { const r = n.getBoundingClientRect(); return r.bottom > room.top + 20 && r.top < room.bottom - 20; });
      return seen.flatMap((n) => {
        n.querySelector('.bt-content').dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerType: 'mouse' }));
        const pill = document.querySelector('.bt-acts');
        const r = pill.getBoundingClientRect();
        return !r.width ? [`no pill at ${n.dataset.id}`] : r.left >= room.left && r.right <= room.right && r.top >= room.top && r.bottom <= room.bottom ? [] : [`${n.dataset.id}: ${[r.left, r.top, r.right, r.bottom].map(Math.round)}`];
      });
    });
    assert.deepEqual(cut, [], `the pill beside a message, in ${size.join('x')}`);
  }
});

test('calls coming in, the small card of a call, and the list of apps', { skip, timeout: 120000 }, async () => {
  const who = (i) => ({ ringid: `ring-${i}`, invitation: `i${i}`, expires_in_ms: 60000, video: true, from: { id: `c:caller${i}`, kind: 'carbon', name: `Somebody with a long name ${i}` }, group: { id: 'g' }, count: 9, others: Array.from({ length: 9 }, (_, k) => ({ id: `c:o${k}`, name: `Person ${k}` })) });
  for (const size of SIZES) {
    await win.size(...size);
    await win.run(async (all) => { const t = await import('/tabhost.js'); for (const c of all) t.ringIn(c); }, [1, 2, 3, 4, 5].map(who));
    await check('five calls at once', ['.ringings'], size);
    // A note makes way for them, and is whole as well.
    await win.run(async () => { (await import('/ui.js')).toast('Something else happened meanwhile.'); });
    await check('a note under them', ['.ringings', '.toast'], size, { atLeast: 2 });
    await win.run(async () => { const t = await import('/tabhost.js'); for (let i = 1; i < 6; i++) t.ringGone(`ring-${i}`); document.querySelector('.toast')?.remove(); });
    await win.until(() => !document.querySelector('.ringing'));
  }
  // The card of a call, dragged as far as it goes into each corner. (Answered, and Ring takes its time.)
  await win.size(1100, 760);
  await win.run(async (c) => {
    const real = window.fetch;
    window.fetch = (url, how) => (/\/api\/calls\/|\/answer/.test(String(url)) ? new Promise(() => {}) : real(url, how));
    (await import('/tabhost.js')).ringIn(c);
    document.querySelector('.ringing .answer').click();
  }, { ...who(9), video: false });
  await win.until(() => { [...document.querySelectorAll('.modal .btn.primary')].at(-1)?.click(); return !!document.querySelector('.call .call-min'); });
  await win.run(() => document.querySelector('.call .call-min').click());
  await win.until(() => !!document.querySelector('.call.mini'));
  for (const size of SIZES) for (const corner of CORNERS) {
    await win.size(...size);
    const from = await win.run(() => { const r = document.querySelector('.call.mini .call-who').getBoundingClientRect(); return { x: r.left + 4, y: r.top + 4 }; });
    const to = point(size, corner);
    await win.say('Input.dispatchMouseEvent', { type: 'mousePressed', ...from, button: 'left', buttons: 1, clickCount: 1 });
    for (const k of [0.3, 1]) await win.say('Input.dispatchMouseEvent', { type: 'mouseMoved', x: from.x + (to.x - from.x) * k, y: from.y + (to.y - from.y) * k, button: 'left', buttons: 1 });
    await win.say('Input.dispatchMouseEvent', { type: 'mouseReleased', ...to, button: 'left', clickCount: 1 });
    await check(`the card of a call, dragged to the ${corner}, ${size.join('x')}`, ['.call.mini'], size);
  }
  await win.run(() => document.querySelector('.call .call-actions .btn:last-child').click());

  await win.size(1100, 760);
  await win.run(() => { location.hash = '#/new'; });
  const plus = '.chip-add';
  await win.until((q) => { if (!document.querySelector(q)) document.querySelector('.adv-btn')?.click(); return !!document.querySelector(q); }, plus);
  for (const size of SIZES) for (const corner of CORNERS) {
    await win.size(...size);
    await win.run(toCorner, plus, corner);
    await win.run((q) => document.querySelector(q).click(), plus);
    await check(`the list of apps from the ${corner}, ${size.join('x')}`, ['.app-pick'], size);
    await win.press('Escape');
    await win.until(() => !document.querySelector('.app-pick'));
  }
});

test('the dialog a silicon can use on its page', { skip, timeout: 60000 }, async () => {
  await win.size(1100, 760);
  await win.run(async () => {
    for (const src of ['/vendor/silicon-ui/styles.js', '/tab/sx.js']) await new Promise((onload, onerror) => { document.head.append(Object.assign(document.createElement('script'), { src, onload, onerror })); });
    const d = document.createElement('sx-dialog');
    d.setAttribute('heading', 'A dialog of its own');
    d.append(...Array.from({ length: 40 }, (_, i) => Object.assign(document.createElement('p'), { textContent: `Line ${i}` })));
    document.body.append(d);
  });
  for (const size of SIZES) {
    await win.size(...size);
    await win.run(() => document.querySelector('sx-dialog').setAttribute('open', ''));
    await check('a dialog in a silicon’s page', ['sx-dialog'], size);
    await win.run(async () => { const d = document.querySelector('sx-dialog'); d.removeAttribute('open'); await new Promise((done) => setTimeout(done, 60)); });
  }
  await win.run(() => document.querySelector('sx-dialog').remove());
});

test('the menus, sheets, notes and bars of something opened', { skip, timeout: 120000 }, async () => {
  const STAGE = '#stage';
  const visit = async (link) => { await win.size(1100, 760); await win.go('about:blank'); await win.go(`${host.url}/open/#u=${encodeURIComponent(link)}`); };
  const press = (q) => win.run((s) => document.querySelector(s).click(), q);

  // A PDF: its bar, what is behind its dots, and the box that finds words.
  await visit('https://briefcase.teamofsilicons.com/c:dev/Plans/two.pdf');
  await win.until(() => !!document.querySelector('.st-bar [aria-label="More"]'), { frame: STAGE });
  for (const size of SIZES) {
    await win.size(...size);
    await check('the bar of a PDF', ['.st-bar'], size, { frame: STAGE });
    await win.inFrame(STAGE, () => document.querySelector('.st-bar [aria-label="More"]').click());
    await check('what is behind its dots', ['.st-menu'], size, { frame: STAGE });
    await win.inFrame(STAGE, () => document.querySelector('.st-bar [aria-label="More"]').click());
    await win.inFrame(STAGE, () => { if (!document.querySelector('.st-pdf-findbox')) document.querySelector('.st-bar [aria-label="Find"]').click(); });
    await check('the box that finds words', ['.st-pdf-findbox'], size, { frame: STAGE });
  }
  // The viewer's own: sharing it, and who can open it.
  for (const size of SIZES) {
    for (const corner of CORNERS) {
      await win.size(...size);
      await win.run(toCorner, '[aria-label="Share"]', corner);
      await press('[aria-label="Share"]');
      await check(`sharing a file, from the ${corner}, ${size.join('x')}`, ['.op-menu'], size);
      await win.run(() => document.querySelector('.op-menu').remove());
    }
    await press('[aria-label="Share"]');
    await win.run(() => [...document.querySelectorAll('.op-menu button')].find((b) => /copy/i.test(b.textContent)).click());
    await win.until(() => !!document.querySelector('.op-toast'));
    await check('a note in the viewer', ['.op-toast'], size);
    await press('[aria-label="Who can open this"]');
    await win.until(() => !!document.querySelector('.op-sheet .op-add'));
    await check('who can open a file', ['.op-sheet'], size);
    await win.run(() => document.querySelector('.op-sheet [aria-label="Close"]').click());
  }

  // A map, and what is known of a place on it.
  await visit('https://briefcase.teamofsilicons.com/c:dev/Plans/walk.geojson');
  await win.until(() => !!document.querySelector('.st-map canvas'), { frame: STAGE });
  await win.until(() => { const r = document.querySelector('.st-map').getBoundingClientRect(); const c = document.querySelector('.st-map canvas'); for (const type of ['mousemove', 'mousedown', 'mouseup', 'click']) c.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 })); return !document.querySelector('.st-map-side').hidden; }, { frame: STAGE });
  for (const size of SIZES) { await win.size(...size); await check('what is known of a place', ['.st-map-side'], size, { frame: STAGE }); }

  // A document, in Beetle's own editor (what a browser too old for Write's gets).
  const { identifier } = await win.say('Page.addScriptToEvaluateOnNewDocument', { source: 'const can = CSS.supports.bind(CSS); CSS.supports = (...a) => !/:has/.test(a[0]) && can(...a);' });
  await visit('https://write.teamofsilicons.com/d/d_plan2026');
  await win.until(() => !!document.querySelector('[aria-label="Edit"]'));
  await press('[aria-label="Edit"]');
  await win.until(() => !!document.querySelector('.we [contenteditable="true"]') && !!document.querySelector('[aria-label="Insert"], [title="Insert"]'));
  const bar = { Insert: '.op-menu', Link: '.we-pop' };
  for (const size of SIZES) {
    for (const corner of CORNERS) for (const [name, what] of Object.entries(bar)) {
      await win.size(...size);
      const q = `.we [aria-label^="${name}"], .we [title^="${name}"]`;
      await win.run(toCorner, q, corner);
      await press(q);
      await check(`${name}, from the ${corner}, ${size.join('x')}`, [what], size);
      await win.run((s) => { document.querySelector(s)?.remove(); }, what);
      await win.run((s) => document.querySelector(s).removeAttribute('style'), q);
    }
    // What "/" offers on a line of its own.
    await win.size(...size);
    await win.run(() => { document.querySelector('.we [contenteditable="true"]').focus(); getSelection().selectAllChildren([...document.querySelectorAll('.we [contenteditable="true"] > p')].at(-1)); getSelection().collapseToEnd(); });
    await win.press('Enter');
    await win.type('/');
    await win.until(() => !!document.querySelector('.we-slash'));
    await check('what "/" offers', ['.we-slash'], size);
    await win.press('Escape');
  }
  await win.say('Page.removeScriptToEvaluateOnNewDocument', { identifier });
});

test('the menu of the website', { skip, timeout: 60000 }, async () => {
  for (const size of [[320, 260], [300, 560], [760, 200]]) {
    await win.size(...size);
    await win.go(`${host.url}/about`);
    await win.run(() => { document.querySelector('.top-more').open = true; });
    const r = await win.run(() => { const n = document.querySelector('.top-more div'); const b = n.getBoundingClientRect(); return { left: b.left, top: b.top, right: b.right, bottom: b.bottom, all: n.scrollHeight <= n.clientHeight || getComputedStyle(n).overflowY === 'auto' }; });
    assert.ok(r.left >= 0 && r.top >= 0 && r.right <= size[0] && r.bottom <= size[1] && r.all, `${JSON.stringify(r)} in ${size.join('x')}`);
  }
});
