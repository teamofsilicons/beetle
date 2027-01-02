// Sticker packs of one's own: made from a picture, changed, taken apart, and somebody else's added or
// taken off. Beetle's routes over a stand-in for Silicon DM (standins/dm.js) and its upload service.
// Run from the project folder: node --test test/stickers.test.js
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { createDm } from './standins/dm.js';
import { png } from './standins/services.js';

const DM_API = 'https://api.dm.test/api/v1';
const DM = 'https://dm.test';
const ME = { id: 'c:dev', uuid: '00000000-0000-4000-8000-000000000000', display_name: 'Dev Carbon' };
const SESSION = { sid: 'dev', mode: 'dev', account: { ...ME }, tokens: {} };
const dm = createDm({ me: ME });
const routes = [];
const PICTURE = png(40, 40, [200, 80, 40]);
const uploads = [];
let late = 0;                                            // how many times DM says it is still putting a picture away
let data = '';
let realFetch;
let stickers;

async function call(method, url, body = {}, mime = 'image/png') {
  const u = new URL(url, 'http://beetle');
  for (const r of routes) {
    if (r.method !== method) continue;
    const hit = new RegExp(`^${r.path.replace(/:(\w+)/g, '(?<$1>[^/]+)')}$`).exec(u.pathname);
    if (!hit) continue;
    const bytes = Buffer.isBuffer(body);
    assert.equal(!!r.opts?.rawBody, bytes, `${method} ${r.path} reads ${bytes ? 'JSON' : 'a picture'}`);
    const req = Object.assign(Readable.from(bytes ? [body] : []), { headers: { 'content-type': bytes ? mime : 'application/json' } });
    return r.handler({ session: SESSION, params: hit.groups || {}, query: Object.fromEntries(u.searchParams), body: bytes ? {} : body, req });
  }
  throw new Error(`no route ${method} ${url}`);
}

before(async () => {
  data = fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-stickers-test-'));
  Object.assign(process.env, { BEETLE_DATA: data, SILICON_HOME: data, DM_API_URL: DM_API, DM_URL: DM, BEETLE_DEV: '1', BEETLE_FAKE_OMNI: '1', BEETLE_DEV_APP_TOKENS: JSON.stringify({ dm: 'dev.dm.token' }) });
  realFetch = globalThis.fetch;
  globalThis.fetch = dm.fetch(DM_API, async (url, opts) => {
    const u = new URL(url);
    assert.equal(u.origin + u.pathname.replace(/\/saving$/, ''), `${DM}/api/interface/uploads`);
    assert.equal(opts.headers.Authorization, 'Bearer dev.dm.token');
    if (!u.pathname.endsWith('/saving')) uploads.push({ name: u.searchParams.get('name'), size: u.searchParams.get('size'), sha256: u.searchParams.get('sha256'), type: opts.headers['Content-Type'], bytes: Buffer.from(opts.body) });
    const say = (status, body) => new Response(JSON.stringify({ type: 'upload', data: body }), { status, headers: { 'Content-Type': 'application/json' } });
    if (late > 0) { late -= 1; return say(202, { id: 'up-1' }); }
    return say(200, { url: `https://briefcase.teamofsilicons.com/c:dev/dm/${uploads.at(-1).name}` });
  });
  dm.account({ id: 'c:bo', display_name: 'Bo Chen' });
  dm.packs.push({ id: 'sea', name: 'Sea', stickers: [{ id: 'crab', emoji: '🦀', image_url: `${DM}/art/crab.webp` }] });
  dm.packs.push({ id: 'bos', name: 'Bo’s', owner: 'c:bo', away: true, stickers: [{ id: 'boat', emoji: '⛵', image_url: 'https://briefcase.teamofsilicons.com/c:bo/dm/boat.png' }] });
  (await import('../server/routes-chat.js')).default((method, p, handler, opts) => routes.push({ method, path: p, handler, opts }));
  stickers = await import('../server/stickers.js');
});
after(() => { globalThis.fetch = realFetch; dm.stop(); fs.rmSync(data, { recursive: true, force: true }); });

test('a pack is made with its first sticker, whose picture goes where DM keeps its own', async () => {
  assert.equal((await call('GET', '/api/chat/features')).stickerPacks, true);
  late = 2;
  const { pack } = await call('POST', `/api/sticker-packs?name=${encodeURIComponent('  My  cats ')}&emoji=${encodeURIComponent('😺')}&once=try-number-1`, PICTURE);
  assert.deepEqual([pack.name, pack.mine, pack.added, pack.by, pack.count, pack.stickers[0].emoji], ['My cats', true, true, 'c:dev', 1, '😺']);
  const [up] = uploads;
  assert.ok(up.bytes.equals(PICTURE) && up.type === 'image/png' && up.size === String(PICTURE.length) && /^sticker-[0-9a-f]{12}\.png$/.test(up.name));
  // DM is told the public link; the apps get one this host shows, for nobody else can show a file of Briefcase's.
  assert.match(dm.packs[0].stickers[0].image_url, /^https:\/\/briefcase\.teamofsilicons\.com\/c:dev\/dm\/sticker-/);
  assert.match(pack.stickers[0].url, /^\/api\/media\?u=/);
  // The same try again makes no second pack.
  const again = await call('POST', '/api/sticker-packs?name=My%20cats&once=try-number-1', PICTURE);
  assert.equal(again.pack.id, pack.id);
  assert.equal(dm.packs.filter((p) => p.owner === 'c:dev').length, 1);
});

test('stickers are added and taken out, the pack is renamed and deleted', async () => {
  const { id } = (await call('GET', '/api/stickers')).items.find((p) => p.mine);
  let { pack } = await call('POST', `/api/sticker-packs/${id}/stickers?emoji=${encodeURIComponent('🐈 and more')}`, PICTURE);
  assert.deepEqual(pack.stickers.map((s) => s.emoji), ['😺', '🐈'], 'one emoji, no words');
  ({ pack } = await call('PATCH', `/api/sticker-packs/${id}`, { name: 'Cats' }));
  assert.equal(pack.name, 'Cats');
  ({ pack } = await call('DELETE', `/api/sticker-packs/${id}/stickers/${pack.stickers[0].id}`));
  assert.deepEqual(pack.stickers.map((s) => s.emoji), ['🐈']);
  await assert.rejects(call('DELETE', `/api/sticker-packs/${id}/stickers/${pack.stickers[0].id}`), (e) => e.status === 409);
  assert.deepEqual(await call('DELETE', `/api/sticker-packs/${id}`), { ok: true });
  assert.equal((await call('GET', '/api/stickers')).items.some((p) => p.mine), false);
});

test('the pack of a sticker somebody sent: looked at, added, taken off, never changed', async () => {
  const bo = dm.direct('c:bo');
  const code = dm.say(bo, 'c:bo', { message: '', sticker: { id: 'boat' } });
  const [seen] = (await import('../server/media.js')).fromDm((await dm.answer('GET', `/conversations/${encodeURIComponent(bo)}/messages/${code}`)).body.data);
  assert.equal(seen.sticker.pack, 'bos');
  assert.match(seen.url, /^\/api\/media\?u=/);
  let { pack } = await call('GET', `/api/sticker-packs/${seen.sticker.pack}`);
  assert.deepEqual([pack.name, pack.by, pack.mine, pack.added], ['Bo’s', 'c:bo', false, false]);
  ({ pack } = await call('PUT', '/api/stickers/bos'));
  assert.equal(pack.added, true);
  assert.ok((await call('GET', '/api/stickers')).items.some((p) => p.id === 'bos'));
  await call('DELETE', '/api/stickers/bos');
  assert.equal((await call('GET', '/api/stickers')).items.some((p) => p.id === 'bos'), false);
  await assert.rejects(call('PATCH', '/api/sticker-packs/bos', { name: 'Mine' }), (e) => e.status === 403);
});

test('what is no sticker is refused before anything is uploaded', async () => {
  const before = uploads.length;
  const post = (query, body, mime) => call('POST', `/api/sticker-packs?${query}`, body, mime);
  await assert.rejects(post('name=', PICTURE), (e) => e.status === 400);
  await assert.rejects(post('name=A', PICTURE, 'text/html'), (e) => e.status === 415);
  await assert.rejects(post('name=A', Buffer.from('not a picture at all')), (e) => e.status === 415);
  await assert.rejects(post('name=A', Buffer.alloc(stickers.MAX_BYTES + 1)), (e) => e.status === 413);
  await assert.rejects(call('GET', '/api/sticker-packs/a.b'), (e) => e.status === 400);
  assert.equal(uploads.length, before);
  assert.deepEqual(['👨‍👩‍👧', '🇮🇳', '2️⃣', 'a', '', '<b>'].map(stickers.emojiOf), ['👨‍👩‍👧', '🇮🇳', '2️⃣', '', '', '']);
});
