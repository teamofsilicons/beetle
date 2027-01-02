// Pinned messages, what was shared in a chat, search in one chat and in all of them, and who can be
// mentioned: Beetle's routes over a stand-in for Silicon DM (standins/dm.js).
// Run from the project folder: node --test test/finds.test.js
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createDm } from './standins/dm.js';

const DM_API = 'https://api.dm.test/api/v1';
const ME = { id: 'c:dev', uuid: '00000000-0000-4000-8000-000000000000', display_name: 'Dev Carbon' };
const SESSION = { sid: 'dev', mode: 'dev', account: { ...ME }, tokens: {} };
const dm = createDm({ me: ME });
const routes = [];
const enc = encodeURIComponent;
let data = '';
let realFetch;
let feed;
let rail;

// What index.js does with a request, without the server around it.
async function call(method, url, body = {}) {
  const u = new URL(url, 'http://beetle');
  for (const r of routes) {
    if (r.method !== method) continue;
    const hit = new RegExp(`^${r.path.replace(/:(\w+)/g, '(?<$1>[^/]+)')}$`).exec(u.pathname);
    if (hit) return r.handler({ session: SESSION, params: hit.groups || {}, query: Object.fromEntries(u.searchParams), body });
  }
  throw new Error(`no route ${method} ${url}`);
}
const until = async (fn, what) => {
  for (let i = 0; i < 300; i += 1) { const v = await fn(); if (v) return v; await new Promise((done) => { setTimeout(done, 10); }); }
  return assert.fail(`never happened: ${what}`);
};

let bo;
const base = () => `/api/chats/${enc(bo)}/chat`;
const WEB = 'https://briefcase.teamofsilicons.com/c:bo/shared';

before(async () => {
  data = fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-finds-test-'));
  Object.assign(process.env, { BEETLE_DATA: data, DM_API_URL: DM_API, BEETLE_DEV: '1', BEETLE_FAKE_OMNI: '1', BEETLE_DEV_APP_TOKENS: JSON.stringify({ dm: 'dev.dm.token' }) });
  realFetch = globalThis.fetch;
  globalThis.fetch = dm.fetch(DM_API);
  dm.account({ id: 'c:bo', display_name: 'Bo Chen' });
  dm.account({ id: 'c:ana', display_name: 'Ana Ruiz' });
  dm.account({ id: 'c:zed', display_name: 'Zed' });
  dm.account({ id: 'si:nova', display_name: 'Nova' });
  dm.contact('c:bo', 'Bo from work');
  dm.contact('c:lee', 'Lee');
  bo = dm.direct('c:bo');
  dm.put(bo, 'c:bo', 'The key is under the mat');
  dm.put(bo, 'c:dev', 'Read https://example.com/plan first');
  dm.put(bo, 'c:bo', { message: '', attachments: [{ permanent_url: `${WEB}/plan.pdf`, name: 'plan.pdf', size: 1200 }] });
  dm.put(bo, 'c:bo', { message: '', voice: { permanent_url: `${WEB}/note.webm`, name: 'note.webm', content_type: 'audio/webm', duration_milliseconds: 4000 }, voice_transcript: 'the mat again' });
  dm.group('g:trip', 'Trip', ['c:bo', 'c:ana', 'si:nova']);
  dm.put('g:trip', 'c:ana', 'Bring a mat, @c:bo and @c:zed');
  (await import('../server/routes-chat.js')).default((method, p, handler) => routes.push({ method, path: p, handler }));
  (await import('../server/routes-social.js')).default((method, p, handler) => routes.push({ method, path: p, handler }));
  feed = await import('../server/feed.js');
  rail = await import('../server/rail.js');
  await rail.refresh(SESSION);
});
after(async () => {
  dm.stop();
  globalThis.fetch = realFetch;
  setTimeout(() => process.exit(process.exitCode || 0), 50).unref();
  fs.rmSync(data, { recursive: true, force: true });
});

test('an entry says whether it is pinned, and pinning reaches every open page as an edit', async () => {
  const told = [];
  const stop = feed.keep(SESSION, 'page', (e) => told.push(e));
  await until(() => dm.asked.some((x) => x.startsWith('GET /sync?wait')), 'the feed follows DM');

  const before = await call('GET', `${base()}?peek=1`);
  assert.equal(before.entries[0].pinned, null);

  const { entry } = await call('PUT', `${base()}/messages/000/pin`);
  assert.equal(entry.id, 'dm-000');
  assert.equal(entry.pinned.by, null);                      // DM does not say who pinned it
  assert.ok(Date.parse(entry.pinned.at));
  const heard = await until(() => told.find((e) => e.type === 'message' && e.entry.id === 'dm-000'), 'the pages hear of the pin');
  assert.equal(heard.changed, true);
  assert.equal(heard.entry.changed, true);                  // an edit, not a new message: no phone rings for it
  assert.ok(heard.entry.pinned);

  told.length = 0;
  assert.equal((await call('DELETE', `${base()}/messages/000/pin`)).entry.pinned, null);
  const off = await until(() => told.find((e) => e.type === 'message' && e.entry.id === 'dm-000'), 'the pages hear it is off');
  assert.equal(off.entry.pinned, null);

  // Pinned again: each press is a request of its own, or DM would answer the first one's answer again.
  assert.ok((await call('PUT', `${base()}/messages/000/pin`)).entry.pinned);
  assert.ok(dm.convs.get(bo).pins.has('000'));

  // Someone else pins the chat's newest message: still nothing new.
  told.length = 0;
  dm.pin(bo, '003', true);
  assert.equal((await until(() => told.find((e) => e.type === 'message' && e.entry.id === 'dm-003'), 'their pin is heard')).changed, true);

  // Their reaction, and taking it back, come the same way.
  told.length = 0;
  dm.react(bo, '003', 'c:bo', '👍');
  const up = await until(() => told.find((e) => e.type === 'message' && e.entry.id === 'dm-003'), 'their reaction is heard');
  assert.equal(up.changed, true);
  assert.deepEqual(up.entry.reactions.map((r) => [r.emoji, r.count, r.mine]), [['👍', 1, false]]);
  told.length = 0;
  dm.react(bo, '003', 'c:bo', '👍', false);
  assert.equal((await until(() => told.find((e) => e.type === 'message' && e.entry.id === 'dm-003'), 'and that it is gone')).entry.reactions, undefined);
  stop();
});

test('the pinned list has the newest pin first, a page at a time, and a deleted message leaves it', async () => {
  const got = await call('GET', `${base()}/pins`);
  assert.deepEqual(got.items.map((e) => e.id), ['dm-003', 'dm-000']);
  assert.equal(got.older, null);
  dm.remove(bo, '003');
  assert.deepEqual((await call('GET', `${base()}/pins`)).items.map((e) => e.id), ['dm-000']);
  await assert.rejects(call('PUT', `${base()}/messages/003/pin`), (e) => e.status === 404 && /deleted/.test(e.message));
  await assert.rejects(call('PUT', `${base()}/messages/${enc('../x')}/pin`), (e) => e.status === 400);
});

test('what was shared, by kind, and the page after it', async () => {
  dm.put(bo, 'c:bo', { message: '', voice: { permanent_url: `${WEB}/two.webm`, name: 'two.webm', content_type: 'audio/webm', duration_milliseconds: 900 } });
  const ids = async (kind) => (await call('GET', `${base()}/shared?kind=${kind}`)).items.map((e) => e.id);
  assert.deepEqual(await ids('files'), ['dm-002']);
  assert.deepEqual(await ids('audio'), ['dm-004']);
  assert.deepEqual(await ids('links'), ['dm-001']);
  assert.deepEqual(await ids('all'), ['dm-004', 'dm-002', 'dm-001']);
  assert.deepEqual(await ids('nonsense'), await ids('all'));
  const [pdf] = (await call('GET', `${base()}/shared?kind=files`)).items;
  assert.equal(pdf.attachments[0].name, 'plan.pdf');
  assert.equal(pdf.attachments[0].link, `${WEB}/plan.pdf`);  // where its preview and its viewer are asked for

  const long = dm.direct('c:ana');
  for (let i = 0; i < 45; i += 1) dm.put(long, 'c:ana', `https://example.com/${i}`);
  const first = await call('GET', `/api/chats/${enc(long)}/chat/shared?kind=links`);
  assert.equal(first.items.length, 30);
  assert.ok(first.older);
  const rest = await call('GET', `/api/chats/${enc(long)}/chat/shared?kind=links&before=${enc(first.older)}`);
  assert.equal(rest.items.length, 15);
  assert.equal(rest.older, null);
  await assert.rejects(call('GET', `/api/chats/${enc(long)}/chat/shared?before=${enc('a b')}`), (e) => e.status === 400);
});

test('search in one chat, and in every chat with where each was found', async () => {
  assert.deepEqual((await call('GET', `${base()}/search?q=mat`)).items.map((e) => e.id), ['dm-000']);
  assert.deepEqual((await call('GET', `${base()}/search?q=${enc('  ')}`)), { items: [], older: null });
  await rail.refresh(SESSION);
  const { items, older } = await call('GET', '/api/search?q=mat');
  assert.equal(older, null);
  assert.deepEqual(items.map((x) => [x.chat.key, x.chat.title, x.chat.kind, x.entry.id]), [
    ['c:g:trip', 'Trip', 'group', 'dm-000'], [`c:${bo}`, 'Bo from work', 'carbon', 'dm-000'],
  ]);
});

test('anyone in the contacts or the chat list can be mentioned, best match first', async () => {
  const all = (await call('GET', '/api/people/mentions?q=')).items;
  assert.deepEqual(all.map((p) => p.id).sort(), ['c:ana', 'c:bo', 'c:lee', 'si:nova']);
  const bot = all.find((p) => p.id === 'c:bo');
  assert.deepEqual([bot.name, bot.saved, bot.kind], ['Bo from work', true, 'carbon']);
  assert.equal(all.find((p) => p.id === 'c:ana').saved, undefined);
  const names = async (q) => (await call('GET', `/api/people/mentions?q=${enc(q)}`)).items.map((p) => p.id);
  assert.deepEqual(await names('b'), ['c:bo']);              // one letter is enough
  assert.deepEqual(await names('w'), ['c:bo']);              // a later word of the name
  assert.deepEqual(await names('no'), ['si:nova']);
  assert.deepEqual(await names('zed'), []);                  // mentioned to them, but in no chat of theirs
});

test('a mention is the name the reader saved, else the id', async () => {
  const last = (await rail.view(SESSION, { cached: true })).items.find((i) => i.cid === 'g:trip').last.text;
  assert.equal(last, 'Bring a mat, @Bo from work and @c:zed');
});

test('what a sign-in can do says so', async () => {
  const f = await call('GET', '/api/chat/features');
  assert.deepEqual([f.pins, f.shared, f.search], [true, true, true]);
});

test('stickers: the packs, sending one, how it is shown and passed on', async () => {
  dm.packs.push({ id: 'pack-1', name: 'Sea', stickers: [{ id: 'crab', emoji: '🦀', image_url: 'https://dm.test/art/crab.webp' }] });
  assert.equal((await call('GET', '/api/chat/features')).stickers, true);
  assert.deepEqual((await call('GET', '/api/stickers')).items, [{ id: 'pack-1', name: 'Sea', by: '', about: '', count: 1, mine: false, added: true, stickers: [{ id: 'crab', url: 'https://dm.test/art/crab.webp', emoji: '🦀' }] }]);

  const entry = await call('POST', base(), { text: '', attachments: [{ sticker: { id: 'crab' } }], nonce: 'bt-sticker-1' });
  assert.equal(entry.text, '');
  assert.deepEqual(entry.attachments, [{ kind: 'gif', url: 'https://dm.test/art/crab.webp', preview: 'https://dm.test/art/crab.webp', name: 'Sticker 🦀', sticker: { id: 'crab', pack: 'pack-1', emoji: '🦀' } }]);
  await rail.refresh(SESSION);
  assert.equal(rail.kept(SESSION, bo).last_message['message-id'], entry.code);
  assert.equal((await rail.view(SESSION)).items.find((i) => i.cid === bo).last.text, 'Sticker 🦀');

  await assert.rejects(call('POST', base(), { text: 'and words', attachments: [{ sticker: { id: 'crab' } }] }), (e) => e.status === 400 && e.code === 'sticker_alone');
  assert.deepEqual((await import('../server/chats.js')).carry({ sticker: { id: 'crab' }, attachment_details: [{ kind: 'sticker', url: 'https://dm.test/art/crab.webp' }] }), { sticker: { id: 'crab' } });
});
