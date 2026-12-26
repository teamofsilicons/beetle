// What a link is, and what a click on it does (web/open/links.js, shared by the server and the
// pages), what the viewer makes of a file's name (web/open/kinds.js), and the guard on fetching a
// file from the web for a carbon (server/fetchweb.js).
//   node --test test/open-links.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { classify, linkNow, opensAs, sitesFrom, extOf, VIEWABLE } from '../web/open/links.js';
import { kindOf } from '../web/open/kinds.js';
import { allowed, publicAddress } from '../server/fetchweb.js';

const sites = sitesFrom({ beetle: 'https://beetle.example' });
const of = (link) => classify(link, sites);

test('a Briefcase address is a file or a folder of a drive', () => {
  const file = of('https://briefcase.teamofsilicons.com/c:ana/Plans/report.pdf');
  assert.equal(file.kind, 'briefcase');
  assert.equal(file.owner, 'c:ana');
  assert.deepEqual(file.path, ['Plans', 'report.pdf']);
  assert.equal(file.name, 'report.pdf');
  assert.equal(file.top, false);
  assert.equal(opensAs(file), 'viewer');

  const top = of('https://briefcase.teamofsilicons.com/c:ana');
  assert.equal(top.top, true);
  assert.deepEqual(top.path, []);

  const folder = of('https://briefcase.teamofsilicons.com/c:ana/Plans/');
  assert.deepEqual(folder.path, ['Plans']);
  assert.equal(folder.web, 'https://briefcase.teamofsilicons.com/c:ana/Plans');

  // Briefcase's own pages are pages.
  assert.equal(of('https://briefcase.teamofsilicons.com/settings').kind, 'page');
});

test('Write and Calc documents open beside the chat', () => {
  const doc = of('https://write.teamofsilicons.com/d/d_plan2026');
  assert.deepEqual([doc.kind, doc.what, doc.id, opensAs(doc)], ['write', 'doc', 'd_plan2026', 'viewer']);
  const sheet = of('https://calc.teamofsilicons.com/s/k3j9xq2mpa7d');
  assert.deepEqual([sheet.kind, sheet.what, sheet.id, opensAs(sheet)], ['calc', 'doc', 'k3j9xq2mpa7d', 'viewer']);
  // The services' front pages open where they live.
  for (const home of ['https://write.teamofsilicons.com/', 'https://ring.teamofsilicons.com/', 'https://dm.teamofsilicons.com/']) assert.equal(opensAs(of(home)), 'web');
});

test('a Present link is a page on the web, whatever it points at', () => {
  for (const link of ['https://present.teamofsilicons.com/', 'https://present.teamofsilicons.com/decks/dk7Hq2mP9xRt', 'https://present.teamofsilicons.com/decks/dk7Hq2mP9xRt/present', 'https://present.teamofsilicons.com/p/pr8Kq2mP9xRt']) {
    const c = of(link);
    assert.deepEqual([c.kind, c.web, opensAs(c)], ['page', link, 'web']);
  }
  // A PowerPoint file is a file like any other: that has nothing to do with Present.
  assert.equal(opensAs(of('https://example.com/a/deck.pptx')), 'viewer');
});

test('a link to this Beetle is a chat, opened here', () => {
  const chat = of('https://beetle.example/#/c/abc');
  assert.deepEqual([chat.kind, chat.what, chat.hash, opensAs(chat)], ['beetle', 'chat', '#/c/abc', 'chat']);
  // Another site's address with the same shape is only a page.
  assert.equal(of('https://other.example/#/c/abc').kind, 'page');
});

test('a file on the web is told by its ending; pages stay pages', () => {
  const file = of('https://example.com/a/b/report.pdf?x=1');
  assert.deepEqual([file.kind, file.name, file.ext, opensAs(file)], ['file', 'report.pdf', 'pdf', 'viewer']);
  for (const page of ['https://example.com/page.html', 'https://example.com/index.php', 'https://example.com/about', 'https://example.com/a.unknownkind']) {
    assert.equal(of(page).kind, 'page', page);
    assert.equal(opensAs(of(page)), 'web');
  }
});

test('what is not a web link is nothing', () => {
  for (const bad of ['javascript:alert(1)', 'data:text/html,<script>1</script>', 'ftp://example.com/a.pdf', 'file:///etc/passwd', 'https://user:pw@example.com/a.pdf', 'not a link', '', null]) {
    assert.equal(of(bad), null, String(bad));
    assert.equal(opensAs(of(bad)), 'web');
  }
});

test('another site cannot pass for a service by its name', () => {
  for (const fake of ['https://briefcase.teamofsilicons.com.evil.example/c:ana/a.txt', 'https://evil.example/briefcase.teamofsilicons.com/c:ana/a.txt', 'http://write.teamofsilicons.com/d/d_plan2026']) {
    const c = of(fake);
    assert.ok(!['briefcase', 'write'].includes(c.kind), fake);
  }
});

test('the viewer knows a file by its name, then its type', () => {
  assert.equal(extOf('Report.PDF'), 'pdf');
  assert.equal(extOf('noext'), '');
  assert.deepEqual([kindOf('a.pdf', '').kind, kindOf('a.pdf', '').where], ['pdf', 'stage']);
  assert.deepEqual([kindOf('a.PNG', '').kind, kindOf('a.PNG', '').where], ['image', 'native']);
  assert.equal(kindOf('noext', 'text/plain').kind, 'text');
  // A file's own word for what it is never makes a page of it: HTML and SVG are drawn caged.
  assert.equal(kindOf('a.html', 'text/html').where, 'stage');
  assert.equal(kindOf('a.svg', 'image/svg+xml').kind, 'image');
  // What it can't draw has no preview, and no size it would try.
  assert.deepEqual([kindOf('x.xyz', '').where, kindOf('x.xyz', '').max], ['none', 0]);
  // Every ending a link is called a file for is one the viewer draws (an ending is at most 8 letters).
  for (const ext of VIEWABLE) if (ext.length <= 8) assert.notEqual(kindOf(`file.${ext}`, '').where, 'none', ext);
});

test('only public addresses are fetched for a carbon', () => {
  for (const inside of ['127.0.0.1', '10.1.2.3', '172.16.0.9', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1', '::ffff:10.0.0.1']) assert.equal(publicAddress(inside), false, inside);
  for (const outside of ['8.8.8.8', '2606:4700::1111']) assert.equal(publicAddress(outside), true, outside);
});

test('only https on its usual port is fetched, and never an address written as a number', () => {
  assert.ok(allowed('https://example.com/a.pdf'));
  for (const bad of ['http://example.com/a.pdf', 'https://example.com:8443/a', 'http://localhost/a.pdf', 'https://127.0.0.1/a', 'https://[::1]/a', 'https://user:pw@example.com/a', 'file:///etc/passwd', 'ftp://example.com/a']) {
    assert.throws(() => allowed(bad), (e) => e.code === 'address_refused', bad);
  }
});

test('links saved before the backends moved are read as the ones there are now', () => {
  const now = 'https://backend.briefcase.teamofsilicons.com/api/v1/public/si:scout/a.png?view=inline';
  assert.equal(linkNow('https://api.briefcase.teamofsilicons.com/api/v1/public/si:scout/a.png?view=inline'), now);
  assert.equal(linkNow(now), now);
  assert.equal(linkNow('https://api.dm.teamofsilicons.com/api/v1/x'), 'https://backend.dm.teamofsilicons.com/api/v1/x');
  assert.equal(linkNow('https://accounts.teamofsilicons.com/v1/photos/1'), 'https://backend.accounts.teamofsilicons.com/v1/photos/1');
  for (const other of ['https://accounts.teamofsilicons.com/device', 'https://api.briefcase.teamofsilicons.com.evil.example/a', 'https://briefcase.teamofsilicons.com/si:scout/a.png']) assert.equal(linkNow(other), other);
  assert.equal(linkNow(null), '');
  assert.deepEqual(classify('https://api.briefcase.teamofsilicons.com/api/v1/public/si:scout/a.png'), classify('https://backend.briefcase.teamofsilicons.com/api/v1/public/si:scout/a.png'));
});
