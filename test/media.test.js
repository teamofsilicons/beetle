// Pictures a silicon sends as links to Briefcase's website, and how /api/media serves them.
// Run from the project folder: node --test test/
//
// No network: Briefcase's public files come from a stand-in on this machine.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const BRIEFCASE_API = 'https://backend.briefcase.teamofsilicons.com';
const SITE = 'https://briefcase.teamofsilicons.com';
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const SESSION = { sid: 'dev', mode: 'dev', account: { id: 'c:dev', uuid: '00000000-0000-4000-8000-000000000000' }, tokens: {} };

// ---------- Briefcase's public files, as Briefcase documents them ----------
const asked = [];                          // what Briefcase was asked for, newest last
const strayed = [];                        // what was asked of anybody else
const MOVED = { 'hop.png': '/api/v1/public/si:renamed/hop.png?view=inline', 'away.png': 'https://evil.example/a.png', 'inside.png': '/api/v1/entries?limit=100', 'climb.png': '/api/v1/public/../entries', 'loop.png': '/api/v1/public/si:scout/loop.png?view=inline', 'login.png': `https://user:pw@${new URL(BRIEFCASE_API).host}/api/v1/public/si:scout/a.png` };
const files = http.createServer((req, res) => {
  const f = new URL(req.url, BRIEFCASE_API);
  asked.push({ link: f.href, auth: req.headers.authorization || '', cookie: req.headers.cookie || '', range: req.headers.range || '' });
  const refuse = (status, code) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: { code, message: code } })); };
  const names = f.pathname.split('/').slice(4);
  if (!f.pathname.startsWith('/api/v1/public/') || names.length < 2) return refuse(404, 'not_found');
  if (names.includes('private')) return refuse(404, 'not_found');
  if (names.includes('locked')) return refuse(401, 'unauthorized');
  if (names.includes('broken')) return refuse(500, 'internal');
  const to = names[0] === 'si:scout' && MOVED[names.at(-1)];
  if (to) { res.writeHead(308, { Location: to }); return res.end(); }
  // What a careless file service might add: none of it may reach the browser.
  const noise = { 'Set-Cookie': 'briefcase=1', 'Access-Control-Allow-Origin': '*', 'Content-Disposition': 'inline; filename="page.html"', ETag: '"v1"', 'Accept-Ranges': 'bytes' };
  if (f.pathname.endsWith('.svg')) {
    res.writeHead(200, { ...noise, 'Content-Type': 'image/svg+xml' });
    return res.end('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>');
  }
  const type = f.pathname.endsWith('.m4a') ? 'audio/mp4' : 'image/png';
  const part = /^bytes=(\d+)-(\d+)$/.exec(req.headers.range || '');
  if (part) {
    const bytes = PNG.subarray(Number(part[1]), Number(part[2]) + 1);
    res.writeHead(206, { ...noise, 'Content-Type': type, 'Content-Range': `bytes ${part[1]}-${part[2]}/${PNG.length}`, 'Content-Length': String(bytes.length) });
    return res.end(bytes);
  }
  res.writeHead(200, { ...noise, 'Content-Type': type, 'Content-Length': String(PNG.length) });
  return res.end(PNG);
});
// Briefcase's own address leads to the stand-in, Beetle's to the test's. Nothing else answers, DM's website included.
const realFetch = globalThis.fetch;
globalThis.fetch = (url, init) => {
  const u = new URL(url);
  if (u.origin === base) return realFetch(url, init);
  if (u.origin === BRIEFCASE_API) return realFetch(`http://127.0.0.1:${files.address().port}${u.pathname}${u.search}`, init);
  strayed.push(u.href);
  return Promise.reject(new TypeError('fetch failed'));
};

let media;
let beetle;
let base = '';
let data = '';
before(async () => {
  await new Promise((done) => { files.listen(0, '127.0.0.1', done); });
  data = fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-media-test-'));
  Object.assign(process.env, {
    BEETLE_DATA: data,                                     // the signing key is made here, not in data/
    DM_URL: 'https://dm.test',
    DM_API_URL: 'https://api.dm.test/api/v1',
    BEETLE_DEV_APP_TOKENS: JSON.stringify({ dm: 'stand-in-dm-token' }),
  });
  delete process.env.BRIEFCASE_API_URL;
  delete process.env.BRIEFCASE_WEB_URL;
  media = await import('../server/media.js');
  // /api/media as Beetle answers it (routes-chat.js), with errors as their status.
  beetle = http.createServer(async (req, res) => {
    const q = new URL(req.url, 'http://beetle.test');
    try { await media.serve(SESSION, q.searchParams.get('u'), req, res, { download: q.searchParams.get('download') === '1' }); } catch (e) {
      res.writeHead(e.status || 500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ code: e.code || 'error' }));
    }
  });
  await new Promise((done) => { beetle.listen(0, '127.0.0.1', done); });
  base = `http://127.0.0.1:${beetle.address().port}`;
});
after(() => {
  beetle?.close();
  files.close();
  globalThis.fetch = realFetch;
  fs.rmSync(data, { recursive: true, force: true });
});

const refOf = (url) => decodeURIComponent(/^\/api\/media\?u=(.+)$/.exec(url)[1]);
const get = (url, headers = {}) => fetch(`${base}${url}`, { headers });

// ---------- which links become Briefcase's public API form ----------

test('a Briefcase website link becomes its public API form', () => {
  const link = `${SITE}/si:beetlesilicon/drawesome/v11-preview/v11-sidebar-idle.png`;
  assert.deepEqual(media.briefcaseFile(link), {
    api: `${BRIEFCASE_API}/api/v1/public/si:beetlesilicon/drawesome/v11-preview/v11-sidebar-idle.png?view=inline`,
    web: link,
  });
});

test('carbon ids, uuids, encoded names, ? and # all map', () => {
  const api = (link) => media.briefcaseFile(link)?.api;
  assert.equal(api(`${SITE}/c:shubham.tos/notes/plan%20v2.png`), `${BRIEFCASE_API}/api/v1/public/c:shubham.tos/notes/plan%20v2.png?view=inline`);
  assert.equal(api(`${SITE}/6c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f/apps/dm/x.png`), `${BRIEFCASE_API}/api/v1/public/6c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f/apps/dm/x.png?view=inline`);
  assert.equal(api(`${SITE}/si%3Ascout/a.png`), `${BRIEFCASE_API}/api/v1/public/si:scout/a.png?view=inline`);
  assert.equal(api(`${SITE}/si:scout/a.png?tab=versions#top`), `${BRIEFCASE_API}/api/v1/public/si:scout/a.png?view=inline`);
  assert.equal(api(`${SITE}/si:scout/r%26d/a%3Fb%23c.png`), `${BRIEFCASE_API}/api/v1/public/si:scout/r%26d/a%3Fb%23c.png?view=inline`);
  assert.equal(api(`https://BRIEFCASE.teamofsilicons.com:443/si:scout/a.png`), `${BRIEFCASE_API}/api/v1/public/si:scout/a.png?view=inline`);
  assert.equal(media.briefcaseFile(`${SITE}/si:scout/a.png?tab=versions#top`).web, `${SITE}/si:scout/a.png?tab=versions#top`);
});

test('nothing else maps: other hosts, schemes, credentials, ports, pages, folders, traversal', () => {
  for (const link of [
    'https://evil.example/si:scout/a.png',
    'https://briefcase.teamofsilicons.com.evil.example/si:scout/a.png',
    'https://evilbriefcase.teamofsilicons.com/si:scout/a.png',
    'https://backend.briefcase.teamofsilicons.com/si:scout/a.png',
    'https://briefcase.teamofsilicons.com./si:scout/a.png',
    'https://briefcase.teamofsilicons.com@evil.example/si:scout/a.png',
    'http://briefcase.teamofsilicons.com/si:scout/a.png',
    'ftp://briefcase.teamofsilicons.com/si:scout/a.png',
    'javascript:alert(1)//briefcase.teamofsilicons.com/si:scout/a.png',
    'data:image/png;base64,iVBORw0KGgo=',
    'file:///etc/passwd',
    'https://user:pw@briefcase.teamofsilicons.com/si:scout/a.png',
    'https://user@briefcase.teamofsilicons.com/si:scout/a.png',
    'https://briefcase.teamofsilicons.com:8443/si:scout/a.png',
    `${SITE}/auth/sign-in`,
    `${SITE}/docs/a.png`,
    `${SITE}/org/tos/public/a.png`,
    `${SITE}/si:scout`,
    `${SITE}/si:scout/`,
    `${SITE}/si:scout/folder/`,
    `${SITE}/si:scout//a.png`,
    `${SITE}/si:scout/a%2F..%2F..%2Fb.png`,
    `${SITE}/si:scout/a%2f..%2fb.png`,
    `${SITE}/si:scout/a%5C..%5Cb.png`,
    `${SITE}/si:scout/%2e%2e/%2e%2e/etc/passwd`,
    `${SITE}/si:scout/a%00.png`,
    `${SITE}/si:scout/a%0a.png`,
    `${SITE}/si:scout/%E0%A4%A.png`,
    `${SITE}/si:${'a'.repeat(100)}/a.png`,
    `${SITE}/si:a%20b/a.png`,
    `${SITE}/si:/a.png`,
    '', null, undefined, 42,
  ]) assert.equal(media.briefcaseFile(link), null, String(link));
});

// ---------- a message's attachments ----------

test('a picture sent as a Briefcase website link goes through /api/media and keeps its link', () => {
  const link = `${SITE}/si:beetlesilicon/drawesome/v11-preview/v11-sidebar-idle.png`;
  for (const m of [
    { attachment_details: [{ kind: 'attachment', url: link, name: 'v11-sidebar-idle.png', content_type: 'image/png', size: 48213 }] },
    { attachments: [link] },
  ]) {
    const [a] = media.fromDm(m);
    assert.equal(a.kind, 'image');
    assert.match(a.url, /^\/api\/media\?u=[\w.%~-]+$/);        // what the tab host fetches (tabhost.js ownMedia)
    assert.equal(a.link, link);
    assert.equal(a.name, 'v11-sidebar-idle.png');
    assert.equal(a.mime, 'image/png');
    assert.deepEqual(media.unseal(refOf(a.url)), { k: 'dm', u: `${BRIEFCASE_API}/api/v1/public/si:beetlesilicon/drawesome/v11-preview/v11-sidebar-idle.png?view=inline`, n: 'v11-sidebar-idle.png', m: 'image/png' });
  }
});

test('other https links stay as they are; DM uploads go through as before, with no link', () => {
  const [other] = media.fromDm({ attachments: ['https://example.com/cat.png'] });
  assert.deepEqual(other, { kind: 'image', url: 'https://example.com/cat.png', name: 'cat.png', mime: 'image/png', size: undefined });
  const upload = `${BRIEFCASE_API}/api/v1/public/6c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f/apps/dm/20261017-101500-k3x9q2-plan.png?view=inline`;
  const [dmFile] = media.fromDm({ attachment_details: [{ kind: 'attachment', url: upload, name: 'plan.png', content_type: 'image/png', size: 10 }] });
  assert.equal(dmFile.link, undefined);
  assert.equal(media.unseal(refOf(dmFile.url)).u, upload);
  const [gif] = media.fromDm({ attachments: ['https://media.giphy.com/x.gif'], gif: { url: 'https://media.giphy.com/x.gif', title: 'Wave' } });
  assert.deepEqual(gif, { kind: 'gif', url: 'https://media.giphy.com/x.gif', preview: 'https://media.giphy.com/x.gif', name: 'Wave' });
});

test('an SVG sent as a Briefcase link is a file, never a picture; voice notes and videos go through too', () => {
  const [svg] = media.fromDm({ attachments: [`${SITE}/si:scout/logo.svg`] });
  assert.equal(svg.kind, 'file');
  assert.equal(svg.link, `${SITE}/si:scout/logo.svg`);
  const [voice] = media.fromDm({ voice: { url: `${SITE}/si:scout/apps/dm/hello.m4a`, duration_milliseconds: 2000 }, attachments: [`${SITE}/si:scout/apps/dm/hello.m4a`] });
  assert.equal(voice.kind, 'audio');
  assert.equal(voice.voice, true);
  assert.equal(voice.link, `${SITE}/si:scout/apps/dm/hello.m4a`);
  assert.match(voice.url, /^\/api\/media\?u=/);
  const [video] = media.fromDm({ attachments: [`${SITE}/si:scout/clip.mp4`] });
  assert.equal(video.kind, 'video');
  assert.match(video.url, /^\/api\/media\?u=/);
});

// ---------- serving one ----------

test('/api/media reads the public API form from Briefcase, as nobody, and keeps its own safe headers', async () => {
  const [a] = media.fromDm({ attachments: [`${SITE}/si:beetlesilicon/drawesome/v11-preview/v11-sidebar-idle.png`] });
  const r = await get(a.url);
  assert.equal(r.status, 200);
  assert.deepEqual(Buffer.from(await r.arrayBuffer()), PNG);
  assert.deepEqual(asked.at(-1), { link: `${BRIEFCASE_API}/api/v1/public/si:beetlesilicon/drawesome/v11-preview/v11-sidebar-idle.png?view=inline`, auth: '', cookie: '', range: '' });
  assert.equal(r.headers.get('content-length'), String(PNG.length));
  assert.equal(r.headers.get('content-type'), 'image/png');
  assert.equal(r.headers.get('content-disposition'), "inline; filename*=UTF-8''v11-sidebar-idle.png");
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(r.headers.get('content-security-policy'), "sandbox; default-src 'none'");
  assert.equal(r.headers.get('cache-control'), 'private, max-age=3600');
  assert.equal(r.headers.get('etag'), '"v1"');
  assert.equal(r.headers.get('set-cookie'), null);
  assert.equal(r.headers.get('access-control-allow-origin'), null);
});

test('a download says so, and an SVG is only ever a download', async () => {
  const [png] = media.fromDm({ attachments: [`${SITE}/si:scout/a.png`] });
  const d = await get(`${png.url}&download=1`);
  assert.equal(d.status, 200);
  assert.equal(d.headers.get('content-disposition'), "attachment; filename*=UTF-8''a.png");
  const [svg] = media.fromDm({ attachments: [`${SITE}/si:scout/logo.svg`] });
  const s = await get(svg.url);
  assert.equal(s.status, 200);
  assert.equal(s.headers.get('content-type'), 'application/octet-stream');
  assert.equal(s.headers.get('content-disposition'), "attachment; filename*=UTF-8''logo.svg");
  assert.equal(s.headers.get('content-security-policy'), "sandbox; default-src 'none'");
});

test('a file nobody turned the link on for is refused, and the attachment can still be opened by its link', async () => {
  const link = `${SITE}/si:scout/private/plan.png`;
  const [a] = media.fromDm({ attachments: [link] });
  const r = await get(a.url);
  assert.equal(r.status, 404);
  assert.equal((await r.json()).code, 'file_not_shared');
  assert.equal(a.link, link);
});

test('a ref this host did not seal is refused before anybody is asked', async () => {
  const before = asked.length;
  const [a] = media.fromDm({ attachments: [`${SITE}/si:scout/a.png`] });
  const ref = refOf(a.url);
  const forged = Buffer.from(JSON.stringify({ k: 'dm', u: 'https://evil.example/x.png', n: 'x.png', m: 'image/png' })).toString('base64url');
  for (const bad of [`${forged}.${ref.split('.')[1]}`, `${ref}x`, 'nothing', '']) {
    const r = await get(`/api/media?u=${encodeURIComponent(bad)}`);
    assert.equal(r.status, 400, bad);
  }
  assert.equal(asked.length, before);
});

test('a voice note seeks: a part of it is asked for and answered as that part', async () => {
  const link = `${SITE}/si:scout/apps/dm/hello.m4a`;
  const [voice] = media.fromDm({ voice: { url: link, duration_milliseconds: 2000 }, attachments: [link] });
  const r = await get(voice.url, { Range: 'bytes=10-19' });
  assert.equal(r.status, 206);
  assert.equal(asked.at(-1).range, 'bytes=10-19');
  assert.equal(r.headers.get('content-range'), `bytes 10-19/${PNG.length}`);
  assert.equal(r.headers.get('accept-ranges'), 'bytes');
  assert.deepEqual(Buffer.from(await r.arrayBuffer()), PNG.subarray(10, 20));
});

const sealed = (u) => `/api/media?u=${encodeURIComponent(media.seal({ k: 'dm', u, n: 'a.png', m: 'image/png' }))}`;

test('a file is only read from Briefcase’s public address', async () => {
  const before = asked.length;
  const astray = strayed.length;
  for (const link of [
    'https://evil.example/api/v1/public/si:scout/a.png?view=inline',
    'https://dm.test/api/interface/uploads/file?url=x',
    `${BRIEFCASE_API}.evil.example/api/v1/public/si:scout/a.png`,
    `${BRIEFCASE_API.replace('https', 'http')}/api/v1/public/si:scout/a.png`,
    `${BRIEFCASE_API}:8443/api/v1/public/si:scout/a.png`,
    `${BRIEFCASE_API.replace('https://', 'https://user:pw@')}/api/v1/public/si:scout/a.png`,
    `${BRIEFCASE_API}/api/v1/entries/x/content`,
    `${BRIEFCASE_API}/api/v1/public/../entries`,
    `${BRIEFCASE_API}/api/v1/public/%2e%2e/entries/x`,
    `${BRIEFCASE_API}/api/v1/public/si:scout`,
    `${BRIEFCASE_API}/api/v1/public/si:scout/`,
    `${BRIEFCASE_API}/api/v1/public/si:scout/a%2f..%2fb.png`,
    `${BRIEFCASE_API}/api/v1/public/si:scout/a%5Cb.png`,
    `${BRIEFCASE_API}/api/v1/public/si:scout/a.png?view=metadata`,
    'nothing', '',
  ]) {
    const r = await get(sealed(link));
    assert.equal(r.status, 400, link);
    assert.equal((await r.json()).code, 'invalid_file_link', link);
  }
  assert.equal(asked.length, before);
  assert.equal(strayed.length, astray);
});

test('a redirect is followed to another public file of Briefcase’s, and nowhere else', async () => {
  const ok = await get(sealed(`${BRIEFCASE_API}/api/v1/public/si:scout/hop.png?view=inline`));
  assert.equal(ok.status, 200);
  assert.deepEqual(Buffer.from(await ok.arrayBuffer()), PNG);
  const astray = strayed.length;
  for (const name of ['away.png', 'inside.png', 'climb.png', 'login.png', 'loop.png']) {
    const before = asked.length;
    const r = await get(sealed(`${BRIEFCASE_API}/api/v1/public/si:scout/${name}?view=inline`));
    assert.equal(r.status, 502, name);
    assert.equal((await r.json()).code, 'file_moved', name);
    assert.equal(asked.length - before, name === 'loop.png' ? 4 : 1, name);
  }
  assert.equal(strayed.length, astray);
});

test('a file Briefcase wants a sign-in for is not shared, and never says the person is signed out', async () => {
  const locked = await get(sealed(`${BRIEFCASE_API}/api/v1/public/si:scout/locked/a.png?view=inline`));
  assert.equal(locked.status, 404);
  assert.equal((await locked.json()).code, 'file_not_shared');
  const broken = await get(sealed(`${BRIEFCASE_API}/api/v1/public/si:scout/broken/a.png?view=inline`));
  assert.equal(broken.status, 502);
});
