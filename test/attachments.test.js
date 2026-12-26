// What a message's attachments are: a file Beetle can fetch and download, or a link to open where
// it is, and the word a quote or a chat list uses for them.
// Run from the project folder: node --test test/
//
// No network and nothing written to data/: the signing key is made in a folder of its own.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const BRIEFCASE_API = 'https://backend.briefcase.teamofsilicons.com';
const SITE = 'https://briefcase.teamofsilicons.com';
const DM_API = 'https://backend.dm.test/api/v1';
const UPLOAD = `${BRIEFCASE_API}/api/v1/public/6c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f/apps/dm/20261017-101500-k3x9q2-plan.pdf?view=inline`;
const SESSION = { sid: 'dev', mode: 'dev', account: { id: 'c:dev', uuid: '00000000-0000-4000-8000-000000000000' }, tokens: {} };

let media;
let chats;
let data = '';
before(async () => {
  data = fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-attachments-test-'));
  Object.assign(process.env, { BEETLE_DATA: data, SILICON_DM_BACKEND_URL: new URL(DM_API).origin });
  delete process.env.SILICON_BRIEFCASE_BACKEND_URL;
  delete process.env.SILICON_BRIEFCASE_URL;
  media = await import('../server/media.js');
  chats = await import('../server/chats.js');
});
after(() => { fs.rmSync(data, { recursive: true, force: true }); });

const one = (m) => media.fromDm(m)[0];
const ours = (a) => /^\/api\/media\?u=[\w.%~-]+$/.test(a.url);

// ---------- links: what Beetle can't fetch ----------

test('a page or a file on another site is a link, kept as it is: never a file to download', () => {
  const page = one({ attachments: ['https://example.com/blog/launch'] });
  assert.deepEqual(page, { kind: 'link', url: 'https://example.com/blog/launch', name: 'launch', mime: 'application/octet-stream', size: undefined });
  const pdf = one({ attachment_details: [{ kind: 'attachment', url: 'https://cdn.example/q3/x83hs.pdf', name: 'Q3 report.pdf', content_type: 'application/pdf', size: 2100000 }] });
  assert.deepEqual(pdf, { kind: 'link', url: 'https://cdn.example/q3/x83hs.pdf', name: 'Q3 report.pdf', mime: 'application/pdf', size: 2100000 });
  assert.equal(one({ attachments: ['https://example.com/'] }).kind, 'link');
  assert.equal(one({ attachments: ['https://example.com/data.zip?sig=abc'] }).kind, 'link');
  // An SVG elsewhere is never drawn (it can carry script): it is a link too.
  assert.equal(one({ attachments: ['https://example.com/logo.svg'] }).kind, 'link');
  // Briefcase's website, but not one of its files: a link.
  assert.equal(one({ attachments: [`${SITE}/docs/a.pdf`] }).kind, 'link');
  for (const a of media.fromDm({ attachments: ['https://example.com/blog/launch', 'https://cdn.example/q3/x83hs.pdf'] })) {
    assert.equal(a.ref, undefined);
    assert.equal(a.link, undefined);
    assert.ok(!ours(a));
  }
});

test('pictures, sound and video elsewhere stay what they are; plain http and other schemes are dropped', () => {
  assert.deepEqual(one({ attachments: ['https://example.com/cat.png'] }), { kind: 'image', url: 'https://example.com/cat.png', name: 'cat.png', mime: 'image/png', size: undefined });
  assert.equal(one({ attachments: ['https://example.com/clip.mp4'] }).kind, 'video');
  const song = one({ attachments: ['https://example.com/song.mp3'] });
  assert.equal(song.kind, 'audio');
  assert.equal(song.voice, undefined);
  const gif = one({ attachments: ['https://media.giphy.com/x.gif'], gif: { url: 'https://media.giphy.com/x.gif', title: 'Wave' } });
  assert.deepEqual(gif, { kind: 'gif', url: 'https://media.giphy.com/x.gif', preview: 'https://media.giphy.com/x.gif', name: 'Wave' });
  const voice = one({ voice: { url: 'https://example.com/hello.m4a', duration_milliseconds: 2000 }, attachments: ['https://example.com/hello.m4a'] });
  assert.equal(voice.kind, 'audio');
  assert.equal(voice.voice, true);
  assert.deepEqual(media.fromDm({ attachments: ['http://example.com/a.pdf', 'javascript:alert(1)', 'data:text/html,x', 'ftp://example.com/a.pdf'] }), []);
});

// ---------- files: what Beetle fetches through DM ----------

test('DM uploads are files, fetched and downloaded through /api/media, with no link', () => {
  const up = one({ attachment_details: [{ kind: 'attachment', url: UPLOAD, name: 'plan.pdf', content_type: 'application/pdf', size: 10 }] });
  assert.equal(up.kind, 'file');
  assert.ok(ours(up));
  assert.equal(up.link, undefined);
  assert.equal(media.unseal(decodeURIComponent(up.url.slice('/api/media?u='.length))).u, UPLOAD);
  const viaApi = one({ attachments: [`${DM_API}/uploads/abc/notes.zip`] });
  assert.equal(viaApi.kind, 'file');
  assert.ok(ours(viaApi));
});

test('a file on Briefcase\'s website is a file shown through Beetle that keeps its link, to open it there', () => {
  const link = `${SITE}/si:nova/plans/launch.pdf`;
  const a = one({ attachments: [link] });
  assert.equal(a.kind, 'file');
  assert.ok(ours(a));
  assert.equal(a.link, link);
  const svg = one({ attachments: [`${SITE}/si:scout/logo.svg`] });
  assert.equal(svg.kind, 'file');
  assert.equal(svg.link, `${SITE}/si:scout/logo.svg`);
});

// ---------- from the link alone ----------

test('kindOfUrl reads a link the same way', () => {
  const cases = {
    'https://example.com/blog/launch': 'link',
    'https://cdn.example/q3/x83hs.pdf': 'link',
    'https://example.com/': 'link',
    'https://example.com/cat.png': 'image',
    'https://example.com/cat.PNG?x=1': 'image',
    'https://example.com/clip.mp4': 'video',
    'https://example.com/song.mp3': 'audio',
    'https://media.giphy.com/x.gif': 'gif',
    [UPLOAD]: 'file',
    [`${DM_API}/uploads/abc/notes.zip`]: 'file',
    [`${SITE}/si:nova/plans/launch.pdf`]: 'file',
    [`${SITE}/docs/a.pdf`]: 'link',
    'javascript:alert(1)': 'file',
    '': 'file',
  };
  for (const [url, kind] of Object.entries(cases)) assert.equal(media.kindOfUrl(url), kind, url);
  assert.equal(media.kindOfUrl(null), 'file');
  assert.equal(media.kindOfUrl(undefined), 'file');
});

// ---------- in one word ----------

test('a message without words reads as what it carries', () => {
  const cases = [
    [[{ kind: 'link' }], 'Link'],
    [[{ kind: 'audio' }], 'Audio'],
    [[{ kind: 'audio', voice: true }], 'Voice note'],
    [[{ kind: 'image' }], 'Photo'],
    [[{ kind: 'gif' }], 'GIF'],
    [[{ kind: 'video' }], 'Video'],
    [[{ kind: 'file' }], 'File'],
    [[{ kind: 'something-new' }], 'File'],
    [[{}], 'File'],
    [[], ''],
    [undefined, ''],
  ];
  for (const [list, word] of cases) assert.equal(chats.labelOf(list), word, JSON.stringify(list));
  assert.equal(chats.labelOf(media.fromDm({ attachments: ['https://example.com/blog/launch'] })), 'Link');
  assert.equal(chats.labelOf(media.fromDm({ attachments: [UPLOAD] })), 'File');
});

test('a quote of a message with only an attachment says what it was, from its link or the original', () => {
  const sender = { id: 'c:ana', display_name: 'Ana Ruiz', type: 'carbon' };
  const quoted = (attachments) => chats.entryOf(SESSION, { 'message-id': '00b', message: 'see', sender, created_at: '2026-12-07T10:00:00Z', reply: { 'message-id': '00a', sender, content: { message: '', attachments } } }).reply.text;
  assert.equal(quoted(['https://example.com/blog/launch']), 'Link');
  assert.equal(quoted(['https://cdn.example/q3/x83hs.pdf']), 'Link');
  assert.equal(quoted(['https://example.com/cat.png']), 'Photo');
  assert.equal(quoted(['https://example.com/clip.mp4']), 'Video');
  assert.equal(quoted(['https://example.com/hello.m4a']), 'Voice note');
  assert.equal(quoted([UPLOAD]), 'File');
  assert.equal(quoted([`${SITE}/si:nova/plans/launch.pdf`]), 'File');
  const original = { 'message-id': '00a', message: '', sender, attachments: ['https://example.com/blog/launch'] };
  const withPage = chats.entryOf(SESSION, { 'message-id': '00b', message: 'see', sender, reply: { 'message-id': '00a', sender, content: { message: '' } } }, { page: new Map([['00a', original]]) });
  assert.equal(withPage.reply.text, 'Link');
});

test('a chat entry carries links and files as the chat frame draws them', () => {
  const sender = { id: 'c:ana', display_name: 'Ana Ruiz', type: 'carbon' };
  const e = chats.entryOf(SESSION, { 'message-id': '00c', message: '', sender, created_at: '2026-12-07T10:00:00Z', attachments: ['https://example.com/blog/launch', UPLOAD, `${SITE}/si:nova/plans/launch.pdf`] });
  assert.deepEqual(e.attachments.map((a) => [a.kind, ours(a), a.link || null]), [['link', false, null], ['file', true, null], ['file', true, `${SITE}/si:nova/plans/launch.pdf`]]);
});

// ---------- how big a picture or a video is ----------

// The start of a file, as each format writes its size.
const png = (w, h) => { const b = Buffer.alloc(33); b.writeUInt32BE(0x89504e47, 0); b.writeUInt32BE(0x0d0a1a0a, 4); b.writeUInt32BE(13, 8); b.write('IHDR', 12, 'latin1'); b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20); return b; };
const gifFile = (w, h) => { const b = Buffer.alloc(16); b.write('GIF89a', 0, 'latin1'); b.writeUInt16LE(w, 6); b.writeUInt16LE(h, 8); return b; };
// A JPEG: optionally an EXIF block that says how the photo is turned, then the frame's size.
function jpeg(w, h, orientation = 0) {
  const parts = [Buffer.from([0xff, 0xd8])];
  if (orientation) {
    const tiff = Buffer.alloc(26);
    tiff.write('MM', 0, 'latin1'); tiff.writeUInt16BE(42, 2); tiff.writeUInt32BE(8, 4);
    tiff.writeUInt16BE(1, 8);                                   // one entry
    tiff.writeUInt16BE(0x0112, 10); tiff.writeUInt16BE(3, 12); tiff.writeUInt32BE(1, 14); tiff.writeUInt16BE(orientation, 18);
    const head = Buffer.alloc(4); head.writeUInt16BE(0xffe1, 0); head.writeUInt16BE(2 + 6 + tiff.length, 2);
    parts.push(head, Buffer.from('Exif\0\0', 'latin1'), tiff);
  }
  const sof = Buffer.alloc(13); sof.writeUInt16BE(0xffc0, 0); sof.writeUInt16BE(11, 2); sof[4] = 8; sof.writeUInt16BE(h, 5); sof.writeUInt16BE(w, 7);
  parts.push(sof, Buffer.alloc(8));
  return Buffer.concat(parts);
}

test('a picture is measured from its first bytes, turned the way its EXIF says', () => {
  assert.deepEqual(media.pictureSize(png(1920, 1080)), { w: 1920, h: 1080 });
  assert.deepEqual(media.pictureSize(gifFile(480, 270)), { w: 480, h: 270 });
  assert.deepEqual(media.pictureSize(jpeg(4032, 3024)), { w: 4032, h: 3024 });
  assert.deepEqual(media.pictureSize(jpeg(4032, 3024, 6)), { w: 3024, h: 4032 });     // a phone held upright
  assert.deepEqual(media.pictureSize(jpeg(4032, 3024, 3)), { w: 4032, h: 3024 });     // upside down: the same room
  for (const junk of [Buffer.from('just some text, not a picture'), Buffer.alloc(4), png(0, 10), jpeg(10, 10).subarray(0, 6), null, 'png']) assert.equal(media.pictureSize(junk), null);
});

test('a file Beetle takes says how big it is, to the chat that sent it', async () => {
  const pic = await media.take(SESSION, 'scout', png(800, 600), { name: 'shot.png', mime: 'image/png' });
  assert.deepEqual([pic.kind, pic.width, pic.height], ['image', 800, 600]);
  // A video is not opened here: the sender's device says, and nonsense is left out.
  const clip = await media.take(SESSION, 'scout', Buffer.from('not really a video'), { name: 'clip.mp4', mime: 'video/mp4', width: 1920, height: 1080, duration: 12500 });
  assert.deepEqual([clip.kind, clip.width, clip.height, clip.duration], ['video', 1920, 1080, 12500]);
  const odd = await media.take(SESSION, 'scout', Buffer.from('not really a video'), { name: 'clip.mp4', mime: 'video/mp4', width: -4, height: 1e9 });
  assert.equal(odd.width, undefined);
  // What the sender says is never taken for a picture, nor a size for a document.
  const doc = await media.take(SESSION, 'scout', Buffer.from('%PDF-1.7'), { name: 'a.pdf', mime: 'application/pdf', width: 10, height: 10 });
  assert.equal(doc.width, undefined);
});

test('what goes to Silicon DM, and what comes back, carries the layout', () => {
  const sent = media.forDm({ files: [{ k: 'dm', u: UPLOAD, n: 'shot.png', m: 'image/png', s: 9, w: 800, h: 600 }, { k: 'dm', u: UPLOAD, n: 'clip.mp4', m: 'video/mp4', s: 9, w: 1920, h: 1080, d: 12500 }, { k: 'dm', u: UPLOAD, n: 'a.pdf', m: 'application/pdf', s: 9 }], gif: null });
  assert.deepEqual(sent.attachments[0], { permanent_url: UPLOAD, name: 'shot.png', content_type: 'image/png', size: 9, width: 800, height: 600 });
  assert.deepEqual(sent.attachments[1], { permanent_url: UPLOAD, name: 'clip.mp4', content_type: 'video/mp4', size: 9, width: 1920, height: 1080, duration_milliseconds: 12500 });
  assert.deepEqual(sent.attachments[2], { permanent_url: UPLOAD, name: 'a.pdf', content_type: 'application/pdf', size: 9 });
  // A GIF keeps the size the search gave it: both numbers, or neither.
  const gif = { provider_id: 'g1', url: 'https://media.giphy.com/x.gif', title: 'Wave' };
  assert.deepEqual(media.accept([{ gif: { ...gif, width: 480, height: 270 } }], SESSION).gif, { ...gif, width: 480, height: 270 });
  assert.deepEqual(media.accept([{ gif: { ...gif, width: 480 } }], SESSION).gif, gif);
  // Read back as DM renders it.
  const got = media.fromDm({ gif: { ...gif, width: 480, height: 270 }, attachment_details: [
    { kind: 'attachment', url: 'https://example.com/cat.png', width: 640, height: 480 },
    { kind: 'attachment', url: 'https://example.com/clip.mp4', content_type: 'video/mp4', width: 1920, height: 1080, duration_milliseconds: 12500 },
    { kind: 'gif', url: 'https://media.giphy.com/x.gif', width: 480, height: 270 },
    { kind: 'attachment', url: 'https://cdn.example/q3/x83hs.pdf', name: 'Q3.pdf', width: 5, height: 5 },
  ] });
  assert.deepEqual(got.map((a) => [a.kind, a.width, a.height, a.duration]), [['image', 640, 480, undefined], ['video', 1920, 1080, 12500], ['gif', 480, 270, undefined], ['link', undefined, undefined, undefined]]);
});

test('an edit or a forward keeps the layout of what was attached', () => {
  const data = chats.carry({ message: 'look', gif: { provider_id: 'g1', url: 'https://media.giphy.com/x.gif', width: 480, height: 270 }, attachment_details: [
    { kind: 'attachment', url: UPLOAD, name: 'clip.mp4', content_type: 'video/mp4', size: 9, width: 1920, height: 1080, duration_milliseconds: 12500 },
    { kind: 'attachment', url: 'https://example.com/cat.png', width: 640, height: 480 },
    { kind: 'attachment', url: 'https://example.com/blog/launch' },
    { kind: 'gif', url: 'https://media.giphy.com/x.gif', width: 480, height: 270 },
  ] });
  assert.deepEqual(data.attachments, [
    { permanent_url: UPLOAD, name: 'clip.mp4', content_type: 'video/mp4', size: 9, width: 1920, height: 1080, duration_milliseconds: 12500 },
    { permanent_url: 'https://example.com/cat.png', width: 640, height: 480 },
    'https://example.com/blog/launch',
  ]);
  assert.deepEqual(data.gif, { provider_id: 'g1', url: 'https://media.giphy.com/x.gif', width: 480, height: 270 });
});
