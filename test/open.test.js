// Opening things inside Beetle, on the server: a link's card, a file's bytes, Briefcase (browse,
// share, "anyone with the link"), Write, Calc and Present (read, edit, share), and the one-use link
// a phone app's web view signs in with. Against stand-ins for the four services
// (test/standins/services.js), as the dev carbon with a token for each.
//   node --test test/open.test.js
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { start, TOKENS, png } from './standins/services.js';
import { toMarkdown } from '../web/open/write-md.js';
import { zip } from './standins/zip.js';

const ME = { sid: 'dev', mode: 'dev', account: { id: 'c:dev' } };
const B = 'https://briefcase.teamofsilicons.com/c:dev';
const DOC = 'https://write.teamofsilicons.com/d/d_plan2026';
const SHEET = 'https://calc.teamofsilicons.com/s/k3j9xq2mpa7d';
const DECK = 'https://present.teamofsilicons.com/decks/dk7Hq2mP9xRt';
const LIVE = 'https://present.teamofsilicons.com/p/pr8Kq2mP9xRt';

// A photograph as a camera writes it: over 3 MB, with a small picture of itself inside (Exif).
const SMALL = Buffer.concat([Buffer.from([0xff, 0xd8]), Buffer.alloc(200, 7), Buffer.from([0xff, 0xd9])]);
function photograph() {
  const tiff = Buffer.alloc(44);
  tiff.write('MM', 0, 'latin1'); tiff.writeUInt16BE(42, 2); tiff.writeUInt32BE(8, 4);
  tiff.writeUInt16BE(0, 8); tiff.writeUInt32BE(14, 10);                // the first directory: empty, the next is at 14
  tiff.writeUInt16BE(2, 14);                                           // the second: where the small picture is, and how long
  tiff.writeUInt16BE(0x0201, 16); tiff.writeUInt16BE(4, 18); tiff.writeUInt32BE(1, 20); tiff.writeUInt32BE(44, 24);
  tiff.writeUInt16BE(0x0202, 28); tiff.writeUInt16BE(4, 30); tiff.writeUInt32BE(1, 32); tiff.writeUInt32BE(SMALL.length, 36);
  const exif = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiff, SMALL]);
  const len = Buffer.alloc(2); len.writeUInt16BE(exif.length + 2);
  return Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe1]), len, exif, Buffer.from([0xff, 0xda, 0, 2]), Buffer.alloc(3.2e6)]);
}

let standins;
let config;
let open;
let briefcase;
let suite;
let beetle;
let base = '';
let dir = '';
let data = '';

before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-open-drive-'));
  data = fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-open-data-'));
  fs.mkdirSync(path.join(dir, 'Plans'));
  fs.mkdirSync(path.join(dir, 'Media'));
  fs.writeFileSync(path.join(dir, 'Plans', 'notes.txt'), 'Plain notes.\nSecond line.\n');
  fs.writeFileSync(path.join(dir, 'Plans', 'page.html'), '<script>parent.postMessage("ran","*")</script><h1>Hi</h1>');
  fs.writeFileSync(path.join(dir, 'Media', 'photo.png'), png(40, 30, [10, 120, 200]));
  fs.writeFileSync(path.join(dir, 'Media', 'camera.jpg'), photograph());
  fs.writeFileSync(path.join(dir, 'Media', 'plain.jpg'), Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xda, 0, 2]), Buffer.alloc(3.2e6)]));
  fs.writeFileSync(path.join(dir, 'Media', 'clip.mp4'), Buffer.alloc(2048));
  fs.writeFileSync(path.join(dir, 'Plans', 'people.csv'), 'name,city\n"Ana, the first",Lisbon\nBo,"Oslo ""N"""\n');
  fs.writeFileSync(path.join(dir, 'Plans', 'long.md'), `# Title\n\n${'A line of the story, told plainly.\n'.repeat(400)}`);
  fs.writeFileSync(path.join(dir, 'Media', 'letter.docx'), zip({ '[Content_Types].xml': '<Types/>', 'word/media/big.bin': Buffer.alloc(300000, 3), 'word/document.xml': '<w:document><w:body><w:p><w:pPr><w:pStyle w:val="Title"/></w:pPr><w:r><w:t>Dear </w:t></w:r><w:r><w:t xml:space="preserve">Ana</w:t></w:r></w:p><w:p/><w:p><w:r><w:t>Thank you &amp; goodbye</w:t></w:r></w:p></w:body></w:document>' }));
  fs.writeFileSync(path.join(dir, 'Media', 'orders.xlsx'), zip({ 'xl/sharedStrings.xml': '<sst><si><t>Item</t></si><si><t>Price</t></si><si><r><t>Te</t></r><r><t>a</t></r></si></sst>', 'xl/worksheets/sheet1.xml': '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row><row r="2"><c r="A2" t="s"><v>2</v></c><c r="B2"><v>4.5</v></c></row></sheetData></worksheet>' }));
  fs.writeFileSync(path.join(dir, 'Media', 'broken.docx'), Buffer.alloc(5000, 65));
  standins = await start({ dir });
  Object.assign(process.env, {
    BEETLE_DATA: data,
    BEETLE_DEV_APP_TOKENS: JSON.stringify(TOKENS),
    BRIEFCASE_API_URL: standins.urls.briefcase,
    WRITE_API_URL: standins.urls.write,
    CALC_API_URL: standins.urls.calc,
    PRESENT_API_URL: standins.urls.present,
  });
  for (const k of ['BRIEFCASE_WEB_URL', 'WRITE_URL', 'CALC_URL', 'PRESENT_URL', 'BEETLE_DEV']) delete process.env[k];
  ({ config } = await import('../server/config.js'));
  open = await import('../server/open.js');
  briefcase = await import('../server/briefcase.js');
  suite = await import('../server/suite.js');
  // /api/open/file and /api/open/doc/asset as Beetle answers them, with errors as their status.
  beetle = http.createServer(async (req, res) => {
    const q = new URL(req.url, 'http://beetle.test');
    try {
      if (q.pathname === '/thumb') await open.thumb(ME, q.searchParams.get('u'), res, { version: q.searchParams.get('v') || '' });
      else if (q.pathname === '/file') await open.serve(ME, q.searchParams.get('u'), req, res, { download: q.searchParams.get('download') === '1', version: q.searchParams.get('v') || '' });
      else await suite.asset(ME, open.understand(q.searchParams.get('u'), ''), q.searchParams.get('name'), req, res);
    } catch (e) {
      if (!res.headersSent) { res.writeHead(e.status || 500, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ code: e.code, message: e.message })); } else res.destroy();
    }
  });
  await new Promise((done) => { beetle.listen(0, '127.0.0.1', done); });
  base = `http://127.0.0.1:${beetle.address().port}`;
});
after(async () => {
  await new Promise((done) => { beetle.close(done); beetle.closeAllConnections?.(); });
  await standins.close();
  fs.rmSync(dir, { recursive: true, force: true });
  fs.rmSync(data, { recursive: true, force: true });
});

// As someone whose sign-in carries no token for the services (Beetle's registration today).
async function withoutTokens(work) {
  const kept = { ...config.devAppTokens };
  for (const k of Object.keys(config.devAppTokens)) delete config.devAppTokens[k];
  open.forget(ME);
  try { return await work(); } finally { Object.assign(config.devAppTokens, kept); open.forget(ME); }
}
const target = (link) => open.understand(link, '');

// ---------- cards ----------

test('a Briefcase file’s card: its name, size, owner and where its bytes are', async () => {
  const c = await open.card(ME, `${B}/Plans/notes.txt`);
  assert.equal(c.kind, 'briefcase');
  assert.equal(c.how, 'viewer');
  assert.equal(c.title, 'notes.txt');
  assert.match(c.sub, /^TXT · \d+ B$/);
  assert.equal(c.file.name, 'notes.txt');
  assert.equal(c.file.size, fs.statSync(path.join(dir, 'Plans', 'notes.txt')).size);
  assert.match(c.file.src, /^\/api\/open\/file\?u=https%3A%2F%2Fbriefcase\./);
  assert.equal(c.site, 'Briefcase');
});

test('a folder’s card is a folder, with no bytes', async () => {
  const c = await open.card(ME, `${B}/Plans`);
  assert.equal(c.icon, 'folder');
  assert.match(c.sub, /^Folder/);
  assert.equal(c.file, undefined);
  assert.equal(c.download, undefined);
  assert.equal(c.thumb, undefined);
});

test('a file’s card says what kind it is, how big, and where one request downloads it', async () => {
  const c = await open.card(ME, `${B}/Plans/notes.txt`);
  assert.equal(c.size, c.file.size);
  assert.equal(c.file.kind, 'text');
  assert.equal(c.file.word, 'Text');
  assert.equal(c.icon, 'file-txt');
  assert.equal(c.download, `${c.file.src}&download=1`);
  const got = await fetch(`${base}/file?u=${encodeURIComponent(`${B}/Plans/notes.txt`)}&download=1`);
  assert.match(got.headers.get('content-disposition'), /^attachment; filename\*=UTF-8''notes\.txt$/);
  assert.equal(await got.text(), 'Plain notes.\nSecond line.\n');
  // A film has neither a small picture nor first lines here: the page makes its own.
  const film = await open.card(ME, `${B}/Media/clip.mp4`);
  assert.equal(film.file.kind, 'video');
  assert.equal(film.sub, 'MP4 · 2 KB');
  assert.equal(film.thumb, undefined);
  assert.equal(film.peek, undefined);
  // From the address alone, the kind is still known.
  const quick = await open.card(ME, `${B}/Media/photo.png`, { quick: true });
  assert.equal(quick.file.kind, 'image');
  assert.equal(quick.thumb, undefined);
  const web = await open.card(ME, 'https://example.com/files/report.pdf');
  assert.equal(web.file.kind, 'pdf');
  assert.match(web.download, /&download=1$/);
});

test('a file’s bytes under its stamp: kept by the browser, and never two versions of it put together', async () => {
  const at = path.join(dir, 'Plans', 'turns.txt');
  fs.writeFileSync(at, 'one '.repeat(100));
  const link = `${B}/Plans/turns.txt`;
  open.forget(ME);
  const c = await open.card(ME, link);
  const mine = c.file.src.replace('/api/open', base);
  assert.match(mine, /&v=[\w-]{10}$/);
  assert.notEqual(open.stamp({ account: { id: 'c:other' } }, c.entry), open.stamp(ME, c.entry), 'someone else’s address for it is another one');
  const got = await fetch(mine);
  assert.equal(got.headers.get('cache-control'), 'private, max-age=604800, immutable');
  assert.equal(got.headers.get('vary'), 'Cookie');
  assert.equal(await got.text(), 'one '.repeat(100));
  // A mark of its own, the same for the whole and for a part: without one a browser keeps no parts.
  const tag = got.headers.get('etag');
  assert.match(tag, /^"[\w-]{10}"$/);
  const some = await fetch(mine, { headers: { Range: 'bytes=0-3' } });
  assert.deepEqual([some.status, some.headers.get('etag'), await some.text()], [206, tag, 'one ']);
  assert.equal((await fetch(mine, { headers: { 'If-None-Match': tag } })).status, 304);
  assert.equal(await (await fetch(mine, { headers: { Range: 'bytes=4-7' } })).text(), 'one ');
  // Without its stamp, nothing is kept.
  const plain = await fetch(mine.replace(/&v=.*/, ''));
  assert.equal(plain.headers.get('cache-control'), 'private, no-store');
  await plain.arrayBuffer();
  // It changes: its old address answers with what it is now, kept by nobody, and never with a part of it.
  fs.writeFileSync(at, 'two two '.repeat(100));
  fs.utimesSync(at, new Date(), new Date(Date.now() + 60000));
  open.forget(ME);
  const now = await fetch(mine);
  assert.equal(now.headers.get('cache-control'), 'private, no-store');
  assert.equal(await now.text(), 'two two '.repeat(100));
  const rest = await fetch(mine, { headers: { Range: 'bytes=200-' } });
  assert.equal(rest.status, 409);
  assert.equal((await rest.json()).code, 'changed');
  fs.rmSync(at);
  open.forget(ME);
});

test('a small picture is its own thumbnail; a photograph gives the small one inside it', async () => {
  const c = await open.card(ME, `${B}/Media/photo.png`);
  // Small already: it is its own small picture, under the one address its bytes have.
  assert.match(c.thumb, /^\/api\/open\/file\?u=https%3A%2F%2Fbriefcase\.[^&]+&v=[\w-]{10}$/);
  assert.equal(c.thumb, c.file.src);
  assert.equal(c.peek, undefined);
  const got = await fetch(`${base}/thumb?u=${encodeURIComponent(`${B}/Media/photo.png`)}`);
  assert.equal(got.status, 200);
  assert.equal(got.headers.get('content-type'), 'image/png');
  assert.equal(got.headers.get('x-content-type-options'), 'nosniff');
  assert.deepEqual(Buffer.from(await got.arrayBuffer()), fs.readFileSync(path.join(dir, 'Media', 'photo.png')));

  const photo = await open.card(ME, `${B}/Media/camera.jpg`);
  assert.ok(photo.size > 3e6 && photo.thumb);
  const before = standins.asked.length;
  const small = await fetch(`${base}/thumb?u=${encodeURIComponent(`${B}/Media/camera.jpg`)}`);
  assert.equal(small.status, 200);
  assert.equal(small.headers.get('content-type'), 'image/jpeg');
  assert.deepEqual(Buffer.from(await small.arrayBuffer()), SMALL);
  // Only the start of the photograph was asked for.
  assert.deepEqual(standins.asked.slice(before).filter((a) => /\/content$/.test(a.path)).map((a) => a.range), ['bytes=0-131071']);

  // A big picture with nothing small inside, and a file that is no picture: no thumbnail.
  assert.equal((await fetch(`${base}/thumb?u=${encodeURIComponent(`${B}/Media/plain.jpg`)}`)).status, 404);
  assert.equal((await fetch(`${base}/thumb?u=${encodeURIComponent(`${B}/Plans/page.html`)}`)).status, 404);
  assert.equal((await fetch(`${base}/thumb?u=${encodeURIComponent(`${B}/Plans`)}`)).status, 404);
  assert.equal((await fetch(`${base}/thumb?u=${encodeURIComponent('https://example.com/a.png')}`)).status, 404);
});

test('a card’s first lines: text as lines, a table as cells, and only the start is read', async () => {
  const c = await open.card(ME, `${B}/Plans/notes.txt`);
  assert.match(c.peek, /^\/api\/open\/peek\?u=.+&v=[\w-]{10}$/);
  assert.deepEqual(await open.peek(ME, `${B}/Plans/notes.txt`), { kind: 'text', lines: ['Plain notes.', 'Second line.', ''], cut: false });
  const t = await open.peek(ME, `${B}/Plans/people.csv`);
  assert.equal(t.kind, 'table');
  assert.deepEqual(t.rows, [['name', 'city'], ['Ana, the first', 'Lisbon'], ['Bo', 'Oslo "N"']]);
  const before = standins.asked.length;
  const long = await open.peek(ME, `${B}/Plans/long.md`);
  assert.equal(long.cut, true);
  assert.equal(long.lines.length, 12);
  assert.equal(long.lines[0], '# Title');
  assert.ok(long.lines.every((l) => l === '' || l === '# Title' || l === 'A line of the story, told plainly.'));
  assert.deepEqual(standins.asked.slice(before).filter((a) => /\/content$/.test(a.path)).map((a) => a.range), ['bytes=0-4095']);
  await assert.rejects(open.peek(ME, `${B}/Media/photo.png`), { status: 404 });
  await assert.rejects(open.peek(ME, `${B}/Plans`), { status: 404 });
});

test('a quick card asks no service', async () => {
  // Not counted: whether Briefcase draws a kind of file by now, asked on the side by an earlier card.
  const others = () => standins.asked.filter((r) => !/\/preview$/.test(r.path)).length;
  const before = others();
  const c = await open.card(ME, `${B}/Plans/notes.txt`, { quick: true });
  assert.equal(c.title, 'notes.txt');
  assert.equal(c.sub, 'Briefcase');
  assert.equal(c.entry, undefined);
  const d = await open.card(ME, DECK, { quick: true });
  assert.equal(d.thumb, undefined);
  assert.equal(others(), before);
});

test('without Briefcase, a file’s card still names it and is a plain link to the website', async () => {
  const { pretend } = await import('../server/access.js');
  await withoutTokens(async () => {
    const no = await open.card(ME, `${B}/Plans/notes.txt`);
    assert.deepEqual([no.title, no.how, no.access, no.needs], ['notes.txt', 'web', 'denied', undefined]);
    // Never asked: the same link, and the one thing that would fix it is known.
    pretend.briefcase = 'not_asked';
    pretend.calc = 'not_asked';
    try {
      const old = await open.card(ME, `${B}/Plans/notes.txt`);
      assert.deepEqual([old.title, old.how, old.access, old.needs], ['notes.txt', 'web', 'not_asked', 'briefcase_sign_in']);
      const sheet = await open.card(ME, SHEET, { quick: true });
      assert.deepEqual([sheet.how, sheet.access], ['web', 'not_asked']);
    } finally { delete pretend.briefcase; delete pretend.calc; }
  });
  assert.equal((await open.card(ME, `${B}/Plans/notes.txt`)).access, undefined);
});

test('a Word file’s and a workbook’s first words are read from the parts that hold them', async () => {
  const doc = await open.card(ME, `${B}/Media/letter.docx`);
  assert.match(doc.peek, /^\/api\/open\/peek\?/);
  const before = standins.asked.length;
  assert.deepEqual((await open.peek(ME, `${B}/Media/letter.docx`)).lines, ['# Dear Ana', 'Thank you & goodbye']);
  assert.ok(standins.asked.slice(before).filter((r) => /\/content$/.test(r.path)).every((r) => r.range), 'never the whole file');
  const book = await open.peek(ME, `${B}/Media/orders.xlsx`);
  assert.deepEqual([book.kind, book.rows], ['table', [['Item', 'Price'], ['Tea', '4.5']]]);
  // Not a zip after all: no preview, not an error of Beetle's own.
  await assert.rejects(open.peek(ME, `${B}/Media/broken.docx`), (e) => e.code === 'no_preview');
});

test('Briefcase’s own picture of a file is used once it is more than a placeholder', async () => {
  const previews = await import('../server/previews.js');
  const link = `${B}/Plans/notes.txt`;
  previews.learned('text', false);
  open.forget(ME);
  assert.equal((await open.card(ME, link)).thumb, undefined, 'a placeholder is no picture');
  await assert.rejects(open.thumb(ME, link, null), (e) => e.code === 'no_preview');
  // Briefcase learns to draw text files: Beetle notices by itself.
  standins.state.preview = { type: 'image/png', bytes: png(64, 36, [200, 40, 40]) };
  previews.learned('text', false);
  const entry = await briefcase.stat(ME, target(link));
  assert.ok(await previews.made(ME, entry));
  previews.learned('text', true);
  open.forget(ME);
  const c = await open.card(ME, link);
  assert.match(c.thumb, /&v=[\w-]{10}$/);
  const drawn = () => standins.asked.filter((r) => r.path.endsWith(`/${entry.id}/preview`)).length;       // of this file: others may still be asked about
  const before = drawn();
  for (let i = 0; i < 3; i += 1) {
    const res = await fetch(`${base}/thumb?u=${encodeURIComponent(link)}&v=${/v=([\w-]+)$/.exec(c.thumb)[1]}`);
    assert.equal(res.headers.get('content-type'), 'image/png');
    assert.match(res.headers.get('cache-control'), /immutable/);
    assert.ok((await res.arrayBuffer()).byteLength > 50);
  }
  assert.equal(drawn(), before + 1, 'asked of Briefcase once');
  standins.state.preview = null;
  previews.learned('text', false);
  open.forget(ME);
});

test('a file that isn’t there is a card that says so, not an error', async () => {
  const c = await open.card(ME, `${B}/Plans/gone.txt`);
  assert.equal(c.missing, true);
  assert.equal(c.download, undefined, 'there is nothing to download');
});

test('cards for a Write document, a Calc sheet and a Present deck carry their titles', async () => {
  const doc = await open.card(ME, DOC);
  assert.deepEqual([doc.kind, doc.how, doc.title], ['write', 'viewer', 'Launch plan']);
  const sheet = await open.card(ME, SHEET);
  assert.deepEqual([sheet.kind, sheet.how, sheet.title], ['calc', 'window', 'Orders']);
  const deck = await open.card(ME, DECK);
  assert.deepEqual([deck.kind, deck.how, deck.title], ['present', 'window', 'Quarterly review']);
  assert.match(deck.thumb, /^\/api\/open\/doc\/asset\?/);
});

test('cards for the web: a file by its ending, a page as a page, and nothing for what is no link', async () => {
  const file = await open.card(ME, 'https://example.com/a/report.pdf');
  assert.deepEqual([file.kind, file.how, file.title, file.sub], ['file', 'viewer', 'report.pdf', 'PDF · example.com']);
  const page = await open.card(ME, 'https://example.com/about');
  assert.deepEqual([page.kind, page.how], ['page', 'web']);
  await assert.rejects(open.card(ME, 'javascript:alert(1)'), (e) => e.status === 400);
});

// ---------- bytes ----------

test('a Briefcase file is served as a download-shaped file, never as a page', async () => {
  const res = await fetch(`${base}/file?u=${encodeURIComponent(`${B}/Plans/page.html`)}`);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'application/octet-stream');
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.match(res.headers.get('content-security-policy'), /sandbox/);
  assert.match(res.headers.get('content-disposition'), /^attachment/);
  assert.equal(res.headers.get('x-open-type'), 'text/html');
  assert.equal(decodeURIComponent(res.headers.get('x-open-name')), 'page.html');
  assert.match(await res.text(), /<h1>Hi<\/h1>/);
});

test('a picture keeps its type, and a part of a file can be asked for', async () => {
  const pic = await fetch(`${base}/file?u=${encodeURIComponent(`${B}/Media/photo.png`)}`);
  assert.equal(pic.headers.get('content-type'), 'image/png');
  await pic.arrayBuffer();
  const part = await fetch(`${base}/file?u=${encodeURIComponent(`${B}/Plans/notes.txt`)}`, { headers: { Range: 'bytes=0-4' } });
  assert.equal(part.status, 206);
  assert.equal(await part.text(), 'Plain');
});

test('what Beetle will not fetch is refused before anything is asked', async () => {
  const missing = await fetch(`${base}/file?u=${encodeURIComponent(`${B}/Plans/gone.txt`)}`);
  assert.equal(missing.status, 404);
  await missing.arrayBuffer();
  // A page is not a file; a machine on the inside is never fetched.
  for (const bad of ['https://example.com/about', 'https://127.0.0.1/a.pdf', 'http://example.com/a.pdf', 'https://example.com:8443/a.pdf']) {
    const res = await fetch(`${base}/file?u=${encodeURIComponent(bad)}`);
    assert.ok(res.status >= 400 && res.status < 500, `${bad} -> ${res.status}`);
    await res.arrayBuffer();
  }
});

// ---------- Briefcase ----------

test('browsing: a drive, a folder, what is shared, and search', async () => {
  const top = await briefcase.stat(ME, target(B));
  assert.equal(top.type, 'folder');
  const names = (await briefcase.list(ME, top, target(B))).items.map((e) => e.name);
  assert.deepEqual(names, ['Media', 'Plans']);
  const plans = await briefcase.stat(ME, target(`${B}/Plans`));
  const inside = (await briefcase.list(ME, plans, target(`${B}/Plans`))).items.map((e) => `${e.type}:${e.name}`);
  assert.deepEqual(inside, ['file:long.md', 'file:notes.txt', 'file:page.html', 'file:people.csv']);
  assert.ok((await briefcase.drives(ME)).length >= 1);
  standins.state.shared.push('Media/photo.png');
  assert.deepEqual((await briefcase.shared(ME)).items.map((e) => e.name), ['photo.png']);
  assert.deepEqual((await briefcase.search(ME, 'notes')).items.map((e) => e.name), ['notes.txt']);
});

test('sharing a file: add someone, change their level, remove them', async () => {
  const entry = await briefcase.stat(ME, target(`${B}/Plans/notes.txt`));
  assert.deepEqual((await briefcase.access(ME, entry.id)).shares, []);
  await briefcase.share(ME, entry.id, { to: 'c:ana', level: 'view' });
  let a = await briefcase.access(ME, entry.id);
  assert.equal(a.shares.length, 1);
  assert.deepEqual([a.shares[0].who.id, a.shares[0].level], ['c:ana', 'view']);
  await briefcase.relevel(ME, entry.id, a.shares[0].id, { to: 'c:ana', level: 'edit' });
  a = await briefcase.access(ME, entry.id);
  assert.deepEqual(a.shares.map((s) => `${s.who.id}:${s.level}`), ['c:ana:edit']);
  await briefcase.unshare(ME, entry.id, a.shares[0].id);
  assert.deepEqual((await briefcase.access(ME, entry.id)).shares, []);
  // Every change carried a key that makes a repeat harmless.
  const changes = standins.asked.filter((r) => r.app === 'briefcase' && r.method !== 'GET');
  assert.ok(changes.length >= 3 && changes.every((r) => r.key), 'each change has an Idempotency-Key');
});

test('“anyone with the link”: off, a private file needs the sign-in; on, anyone’s Beetle can read it', async () => {
  const link = `${B}/Plans/notes.txt`;
  const entry = await briefcase.stat(ME, target(link));
  assert.equal((await briefcase.access(ME, entry.id)).link.on, false);
  await withoutTokens(async () => {
    await assert.rejects(briefcase.stat(ME, target(link)), (e) => e.code === 'briefcase_sign_in');
  });
  await briefcase.setLink(ME, entry.id, { on: true });
  assert.equal((await briefcase.access(ME, entry.id)).link.on, true);
  await withoutTokens(async () => {
    const seen = await briefcase.stat(ME, target(link));
    assert.equal(seen.name, 'notes.txt');
    const res = await fetch(`${base}/file?u=${encodeURIComponent(link)}`);
    assert.equal(res.status, 200);
    assert.match(await res.text(), /^Plain notes\./);
  });
  await briefcase.setLink(ME, entry.id, { on: false });
  assert.equal((await briefcase.access(ME, entry.id)).link.on, false);
});

// ---------- Write, Calc, Present ----------

test('a Write document is read as Markdown, and saved back with the version it was read at', async () => {
  const d = await suite.read(ME, target(DOC));
  assert.equal(d.kind, 'write');
  assert.equal(d.title, 'Launch plan');
  assert.match(d.markdown, /^# Launch plan/);
  assert.equal(d.can.edit, true);
  const saved = await suite.edit(ME, target(DOC), { markdown: `${d.markdown}\n\nOne more line.`, seq: d.seq });
  assert.ok(saved.seq > d.seq);
  assert.match((await suite.read(ME, target(DOC))).markdown, /One more line\.\n$/);
  // Write merges a save with what others typed since: it is told which version this one began from.
  assert.equal(standins.state.docs.get('d_plan2026').lastBase, d.seq);
  await assert.rejects(suite.edit(ME, target(DOC), { markdown: 5 }), (e) => e.status === 400);
});

test('a Write document for the editor: its own shape, every format Write downloads, a picture, a new name', async () => {
  const c = target(DOC);
  const d = await suite.read(ME, c);
  // Write's own "Download as", in its order.
  assert.deepEqual(d.exports, ['docx', 'doc', 'pdf', 'md', 'odt', 'rtf', 'html', 'txt']);
  for (const format of d.exports) {
    const res = await fetch(`${base}/asset?u=${encodeURIComponent(DOC)}&name=${encodeURIComponent(`export:${format}`)}`);
    assert.equal(res.status, 200, format);
    assert.match(res.headers.get('content-disposition'), new RegExp(`\\.${format}$`));
    assert.equal(res.headers.get('content-type'), 'application/octet-stream');      // never a page of Beetle's
    await res.arrayBuffer();
  }
  assert.match(standins.asked.filter((r) => r.app === 'write').pop().path, /\/docs\/d_plan2026\/export$/);
  // The editor's shape of it: the names Write stores.
  const pm = await suite.read(ME, c, { as: 'prosemirror' });
  assert.equal(pm.seq, d.seq);
  assert.equal(pm.doc.type, 'doc');
  assert.deepEqual(pm.doc.content.map((n) => n.type).slice(0, 5), ['heading', 'paragraph', 'taskList', 'table', 'codeBlock']);
  assert.deepEqual(pm.doc.content[1].content.find((n) => n.marks?.[0]?.type === 'bold'), { type: 'text', text: 'when', marks: [{ type: 'bold' }] });
  // …and it is the same document: written back as Markdown it is what Write gave.
  assert.equal(toMarkdown(pm.doc), d.markdown);
  // A picture: kept by Write, shown from Beetle.
  const pic = await suite.addPicture(ME, c, png(8, 8, [10, 20, 30]), 'image/png');
  assert.match(pic.id, /^a_/);
  assert.match(pic.url, /\/assets\/a_/);
  assert.match(pic.src, /^\/api\/open\/doc\/asset\?u=.*&a=asset%3Aa_/);
  assert.match(standins.asked.filter((r) => r.app === 'write').pop().auth, /^Bearer /);
  const shown = await fetch(`${base}/asset?u=${encodeURIComponent(DOC)}&name=${encodeURIComponent(`asset:${pic.id}`)}`);
  assert.equal(shown.headers.get('content-type'), 'image/png');
  assert.equal((await shown.arrayBuffer()).byteLength, png(8, 8, [10, 20, 30]).length);
  await assert.rejects(suite.addPicture(ME, c, Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'), 'image/svg+xml'), (e) => e.status === 415);
  await assert.rejects(suite.addPicture(ME, c, Buffer.from('not a picture'), 'image/png'), (e) => e.status === 415);
  await assert.rejects(suite.addPicture(ME, target(SHEET), png(8, 8, [1, 2, 3]), 'image/png'), (e) => e.status === 400);
  // A new name.
  assert.deepEqual(await suite.edit(ME, c, { title: '  Launch plan, final  ' }), { title: 'Launch plan, final' });
  assert.equal((await suite.read(ME, c)).title, 'Launch plan, final');
  await assert.rejects(suite.edit(ME, c, { title: '   ' }), (e) => e.status === 400);
  await suite.edit(ME, c, { title: 'Launch plan' });
});

test('a document only shared for reading can’t be edited from Beetle', async () => {
  const d = await suite.read(ME, target('https://write.teamofsilicons.com/d/d_public01'));
  assert.equal(d.can.edit, false);
});

test('a Calc sheet is read as cells with their formulas, and a cell can be changed', async () => {
  const s = await suite.read(ME, target(SHEET));
  assert.equal(s.kind, 'calc');
  assert.deepEqual(s.tabs.map((t) => t.name), ['Orders', 'Empty']);
  const cell = (r, c) => s.tab.cells.find((x) => x.r === r && x.c === c);
  assert.equal(cell(0, 0).t, 'Item');
  assert.match(cell(1, 3).f, /^=/);
  const done = await suite.edit(ME, target(SHEET), { tab: s.tab.id, cells: [{ a: 'B2', input: '20' }], version: s.tab.version });
  assert.ok(done);
  const again = await suite.read(ME, target(SHEET));
  assert.equal(again.tab.cells.find((x) => x.r === 1 && x.c === 1).t, '20');
  assert.equal(again.tab.cells.find((x) => x.r === 1 && x.c === 3).t, '30');
});

test('a Present deck is its slides as pictures; a live one says which slide is up', async () => {
  const d = await suite.read(ME, target(DECK));
  assert.equal(d.kind, 'present');
  assert.equal(d.slides.length, 5);
  assert.match(d.slides[0].src, /^\/api\/open\/doc\/asset\?/);
  const name = new URL(d.slides[0].src, 'http://x').searchParams.get('a');
  const pic = await fetch(`${base}/asset?u=${encodeURIComponent(DECK)}&name=${encodeURIComponent(name)}`);
  assert.equal(pic.status, 200);
  assert.match(pic.headers.get('content-type'), /^image\//);
  assert.equal(pic.headers.get('x-content-type-options'), 'nosniff');
  await pic.arrayBuffer();
  standins.state.presentations.get('pr8Kq2mP9xRt').fixed = 2;          // the presenter is on the third slide
  const live = await suite.read(ME, target(LIVE), { state: '1' });
  assert.equal(live.live.slide, 's_ccc333');
  assert.equal(live.live.ended, false);
});

test('an asset’s name can’t be used to reach anything else on the service', async () => {
  for (const name of ['../../decks', 'slide:../x:640', 'slide:a/b:640', 'export:exe', 'asset:1', '']) {
    const res = await fetch(`${base}/asset?u=${encodeURIComponent(DECK)}&name=${encodeURIComponent(name)}`);
    assert.ok(res.status >= 400 && res.status < 500, `${name} -> ${res.status}`);
    await res.arrayBuffer();
  }
  // A slide is never asked for wider than a screen needs.
  const wide = await fetch(`${base}/asset?u=${encodeURIComponent(DECK)}&name=${encodeURIComponent('slide:s_aaa111:99999')}`);
  await wide.arrayBuffer();
  assert.match(standins.asked.filter((r) => r.app === 'present').pop().query, /width=1920\b/);
});

test('sharing is one shape for every service: people, levels, and the link', async () => {
  for (const link of [DOC, SHEET, DECK]) {
    const c = target(link);
    const a = await suite.access(ME, c);
    assert.ok(Array.isArray(a.shares), link);
    assert.ok(a.levels.includes('viewer'), link);
    assert.equal(typeof a.link.on, 'boolean', link);
    await suite.share(ME, c, { to: 'c:ana', level: 'viewer' });
    const after = await suite.access(ME, c);
    const ana = after.shares.find((s) => s.who.id === 'c:ana');
    assert.ok(ana, `${link}: shared with c:ana`);
    await suite.unshare(ME, c, ana.id);
    assert.equal((await suite.access(ME, c)).shares.some((s) => s.who.id === 'c:ana'), false, link);
    await suite.setLink(ME, c, { on: true, level: 'viewer' });
    assert.equal((await suite.access(ME, c)).link.on, true, link);
    await suite.setLink(ME, c, { on: false });
    assert.equal((await suite.access(ME, c)).link.on, false, link);
  }
});

test('without a token for the service, a private document asks for the sign-in', async () => {
  await withoutTokens(async () => {
    await assert.rejects(suite.read(ME, target('https://write.teamofsilicons.com/d/d_private1')), (e) => e.code === 'suite_sign_in');
    assert.equal(await suite.available(ME, 'write'), false);
  });
  assert.equal(await suite.available(ME, 'write'), true);
});

// ---------- the web view's sign-in ----------

test('a ticket signs one web view in, once, and soon', () => {
  const t = open.ticket({ sid: 'session-one' });
  assert.equal(t.expires_in, 60);
  assert.match(t.ticket, /^[\w-]{32}$/);
  assert.equal(t.path, `/auth/open?t=${t.ticket}`);
  assert.equal(open.redeem(t.ticket), 'session-one');
  assert.throws(() => open.redeem(t.ticket), (e) => e.status === 410);
  assert.throws(() => open.redeem('made-up'), (e) => e.status === 410);
  assert.throws(() => open.redeem(''), (e) => e.status === 410);
});

test('a ticket is no good after a minute', (t) => {
  t.mock.timers.enable({ apis: ['Date'] });
  const made = open.ticket({ sid: 'session-two' });
  t.mock.timers.tick(61000);
  assert.throws(() => open.redeem(made.ticket), (e) => e.status === 410);
});
