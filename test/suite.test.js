// Write and Calc inside Beetle (docs/open-natively.md, "Round 8"): the built files, the page around a
// front end (tools/suite/shims/host.ts), and what a chat offers when a link goes to someone who can't open it.
//   node --test test/suite.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as module from 'node:module';
import { FILES } from '../web/open/suite-files.js';

const root = path.resolve(import.meta.dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const web = (address) => path.join(root, 'web', address);

test('the built files are Write’s and Calc’s, all there, and nothing else is', () => {
  assert.deepEqual(Object.keys(FILES).sort(), ['calc', 'write']);
  const dir = web('/vendor/suite');
  const named = new Set();
  for (const { js, css } of Object.values(FILES)) for (const f of [js, css]) { assert.ok(fs.existsSync(web(f)), f); named.add(path.basename(f)); }
  const left = fs.readdirSync(dir).filter((f) => !named.has(f) && !['VERSION', 'files', 'fonts', 'calc-licences.txt', 'write-licences.txt'].includes(f));
  // Parts one front end loads later carry its name, and it asks for them.
  const all = [...named].map((f) => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n');
  for (const f of left) assert.ok(/^(calc|write)-/.test(f) && all.includes(f), `${f} is not asked for`);
  for (const [, f] of all.matchAll(/["'(](?:\.\/|\/vendor\/suite\/)((?:files|fonts|brand)\/[\w./-]+)/g)) assert.ok(fs.existsSync(path.join(dir, f)), f);
  assert.deepEqual(read('web/vendor/suite/VERSION').match(/^silicon-\w+/gm), ['silicon-calc', 'silicon-write']);
});

test('every style Beetle adds to theirs is used by the build', () => {
  const build = read('tools/suite/build.mjs');
  const more = new Function(`return ${/const MORE_CSS = (\{[\s\S]*?\n\});/.exec(build)[1]}`)();
  for (const [app, files] of Object.entries(more)) assert.deepEqual(fs.readdirSync(path.join(root, 'tools/suite/css', app)).sort(), [...new Set(Object.values(files))].map((n) => `${n}.css`).sort());
});

// The page around a front end, as the browser runs it: its types taken off, with a window to stand in.
const strip = module.stripTypeScriptTypes;
const hostIn = (more = {}) => {
  const told = [];
  const listeners = {};
  const window = { location: { search: '?path=/d/d_one', href: '' }, history: { pushState() {}, replaceState() {} }, addEventListener: (name, fn) => { listeners[name] = fn; },
    beetleSuite: { app: 'write', site: 'https://write.teamofsilicons.com', tell: (type, m) => told.push([type, m]) } };
  const navigator = { onLine: true };
  const code = strip(read('tools/suite/shims/host.ts')).replace(/^export /gm, '');
  // Its waits are a moment here.
  const host = new Function('window', 'navigator', 'document', 'setTimeout', 'globalThis', `${code}; return host;`)(window, navigator, {}, (fn) => setImmediate(fn), {});
  Object.assign(window.beetleSuite, more);
  return { host, told, listeners, navigator };
};
const it = strip ? test : test.skip;

it('a change lost on the way is sent again, but only when twice is the same as once', async () => {
  const { host } = hostIn();
  const lost = Object.assign(new Error('lost'), { code: 'network_error' });
  const failing = (times, error) => { let n = 0; const send = async () => { n += 1; if (n <= times) throw error; return 'done'; }; return { send, count: () => n }; };
  const typed = failing(2, lost);
  assert.equal(await host.sent([{ type: 'set' }], typed.send), 'done');
  assert.equal(typed.count(), 3);
  // Adding a row twice adds two rows.
  const added = failing(1, lost);
  await assert.rejects(host.sent([{ type: 'set' }, { type: 'insert_rows' }], added.send), /lost/);
  assert.equal(added.count(), 1);
  // What the service refuses is not asked again.
  const refused = failing(9, Object.assign(new Error('protected'), { status: 403 }));
  await assert.rejects(host.sent([{ type: 'set' }], refused.send), /protected/);
  assert.equal(refused.count(), 1);
  // And it gives up in the end, so the bar can say so.
  const gone = failing(99, Object.assign(new Error('down'), { status: 503 }));
  await assert.rejects(host.sent([{ type: 'set' }], gone.send), /down/);
  assert.equal(gone.count(), 9);
});

it('without a connection a change waits for one', async () => {
  const { host, listeners, navigator } = hostIn();
  navigator.onLine = false;
  let sent = 0;
  const going = host.sent([{ type: 'insert_rows' }], async () => { sent += 1; });
  await new Promise(setImmediate);
  assert.equal(sent, 0);
  navigator.onLine = true;
  listeners.online();
  await going;
  assert.equal(sent, 1);
});

it('Enter goes back to where a row was begun with Tab', () => {
  const { host } = hostIn();
  const to = (row, col) => ({ row, col });
  assert.deepEqual(host.entry(to(4, 1), to(4, 2), 'right'), to(4, 2));
  assert.deepEqual(host.entry(to(4, 2), to(4, 3), 'right'), to(4, 3));
  assert.deepEqual(host.entry(to(4, 3), to(5, 3), 'down'), to(5, 1));
  // Then on down the column, and from anywhere else straight down.
  assert.deepEqual(host.entry(to(5, 1), to(6, 1), 'down'), to(6, 1));
  host.entry(to(1, 1), to(1, 2), 'right');
  assert.deepEqual(host.entry(to(8, 5), to(9, 5), 'down'), to(9, 5));
});

it('a link in a document opens beside it, and the page says things once', () => {
  const { host, told } = hostIn();
  host.go('/d/d_two');
  host.go('https://example.com/a');
  host.go('/library');
  assert.deepEqual(told.map(([t, m]) => [t, m?.href]), [['link', 'https://write.teamofsilicons.com/d/d_two'], ['link', 'https://example.com/a'], ['leave', undefined]]);
  told.length = 0;
  host.ready(); host.ready();
  host.unsaved(true); host.unsaved(true); host.unsaved(false);
  assert.deepEqual(told, [['ready', undefined], ['unsaved', { on: true }], ['unsaved', { on: false }]]);
});

test('leaving with something not saved yet asks first, in Beetle and in a window of its own', () => {
  const page = read('web/open/suite/suite.js');
  const part = /\nlet lost = [\s\S]*?(?=\nconst sheet = )/.exec(page)[0];
  for (const holder of [null, { postMessage() {} }]) {
    const window = new EventTarget();
    const tell = new Function('window', 'holder', 'app', 'location', `${part}; return tell;`)(window, holder, 'calc', { origin: 'https://beetle.example' });
    const asks = () => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; };
    assert.equal(asks(), false);
    tell('unsaved', { on: true });
    tell('used');
    assert.equal(asks(), true);
    tell('unsaved', { on: false });
    assert.equal(asks(), false);
  }
});

// web/dock.js runs in the page; these few lines of it are run here as they are.
const dock = read('web/dock.js');
const about = /\/\/ ---------- who can open what is sent ----------\n([\s\S]*?)\n\/\/ Sends a link into chats/.exec(dock)[1].replace(/^export /gm, '');
const { classify } = await import('../web/open/links.js');
const sentTo = (access) => {
  const toasts = []; const shared = [];
  const api = async (url, opts) => { if (opts?.method === 'POST') { shared.push(opts.body); return {}; } const a = access[decodeURIComponent(url.split('?u=')[1])]; if (!a) throw new Error('not found'); return a; };
  const sent = new Function('api', 'enc', 'classify', 'sites', 'toast', `${about}; return sent;`)(api, encodeURIComponent, classify, undefined, (text, kind, more) => toasts.push({ text, kind, ...more }));
  return { sent, toasts, shared };
};
const scout = { id: 'si:scout', title: 'Scout' };
const DOC = 'https://write.teamofsilicons.com/d/d_plan2026', SHEET = 'https://calc.teamofsilicons.com/s/k3j9xq2mpa7d';
const mine = (shares = [], on = false) => ({ can: { share: true }, link: { on }, owner: { id: 'c:dev' }, shares: shares.map((id) => ({ who: { id } })) });

test('a link they can’t open yet offers to let them edit, and shares only on the press', async () => {
  const { sent, toasts, shared } = sentTo({ [DOC]: mine(), [SHEET]: mine() });
  await sent(scout, `Have a look: ${DOC} and ${SHEET}`);
  assert.equal(toasts.length, 1);
  assert.match(toasts[0].text, /^Scout can’t open that yet/);
  assert.deepEqual(shared, []);
  await toasts[0].action.run();
  assert.deepEqual(shared.map((s) => [s.u, s.to, s.level]), [[DOC, 'si:scout', 'editor'], [SHEET, 'si:scout', 'editor']]);
  assert.equal(toasts[1].text, 'Scout can edit it now');
});

test('nothing is offered when they can open it, when it isn’t ours to share, or for other links', async () => {
  for (const access of [{ [DOC]: mine(['si:scout']) }, { [DOC]: mine([], true) }, { [DOC]: { ...mine(), can: { share: false } } }, {}]) {
    const { sent, toasts } = sentTo(access);
    await sent(scout, DOC);
    assert.deepEqual(toasts, []);
  }
  const { sent, toasts } = sentTo({});
  await sent(scout, 'no link here, only https://example.com and https://present.teamofsilicons.com/decks/dk7Hq2mP9xRt');
  await sent(null, DOC);
  assert.deepEqual(toasts, []);
});
