// Beetle's site: who gets the front page and who the app, the guides and field notes, and what is
// made for search engines and agents.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as site from '../server/site.js';
import * as features from '../server/features.js';
import { SEED } from '../server/creature.js';
import { seedOf } from '../web/site/first.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SESSION = { account: { id: 'c:ana' } };
const LEGAL = ['/terms', '/privacy', '/rules', '/child-safety', '/delete-account'];      // more on them: trust-pages.test.js
function get(where, { session = null, method = 'GET', headers = {} } = {}) {
  const out = { status: 0, headers: {}, text: '' };
  const res = { writeHead(status, h) { out.status = status; out.headers = h; }, end(text = '') { out.text = String(text ?? ''); } };
  out.ours = site.serve({ method, headers }, res, new URL(where, 'http://x'), { origin: 'https://beetle.example', session });
  return out;
}

test('"/" is the front page for whoever is not signed in, and the app for the rest', () => {
  const out = get('/');
  assert.equal(out.status, 200);
  assert.match(out.text, /Agents that scale<br>the best in you/);
  assert.match(out.text, /href="\/signin"/);
  assert.equal(out.headers.Vary, 'Cookie');
  assert.equal(get('/', { session: SESSION }).ours, false);
  assert.equal(get('/?signin_error=no').ours, false, 'what went wrong with a sign-in is said by the app');
  const about = get('/about', { session: SESSION });
  assert.match(about.text, /Open Beetle/);
  assert.ok(!about.text.includes('href="/signin"'));
});

test('addresses inside the app still lead there from the front page', () => {
  assert.match(get('/').text, /location\.hash\.startsWith\("#\/"\)\)location\.replace\("\/signin"\+location\.hash\)/);
  assert.equal(get('/signin').ours, false);
  const in_ = get('/signin', { session: SESSION });
  assert.deepEqual([in_.status, in_.headers.Location], [302, '/']);
});

test('the app, its API and its files are left alone', () => {
  for (const at of ['/app.js', '/get', '/open', '/site/site.css', '/something', '/logos/claude.svg']) assert.equal(get(at).ours, false, at);
  assert.equal(get('/', { method: 'POST' }).ours, false);
});

test('every page is whole: nothing unfilled, one h1, a title and a description of its own', () => {
  const titles = new Set(); const abouts = new Set();
  for (const at of ['/', '/power-users', '/enterprise', '/guides', '/blog', ...site.guides().map((g) => g.path), ...site.posts().map((p) => p.path), ...LEGAL]) {
    const { status, text } = get(at);
    assert.equal(status, 200, at);
    assert.ok(!/\{\{|undefined|\[object/.test(text), at);
    assert.equal(text.match(/<h1/g).length, 1, at);
    const title = /<title>(.*?)<\/title>/.exec(text)[1]; const about = /<meta name="description" content="(.*?)">/.exec(text)[1];
    assert.ok(!titles.has(title) && !abouts.has(about), at);
    titles.add(title); abouts.add(about);
    assert.ok(text.includes(`<link rel="canonical" href="https://beetle.example${at}">`), at);
    for (const [, data] of text.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/g)) JSON.parse(data);
  }
});

test('every link and picture on the site leads somewhere', () => {
  const app = new Set(['/', '/signin', '/get', '/all-features', '/all-features.md']);
  const pages = ['/', '/about', '/power-users', '/enterprise', '/guides', '/blog', ...site.guides().map((g) => g.path), ...site.posts().map((p) => p.path), ...LEGAL];
  const ids = new Map(pages.map((at) => [at, new Set([...get(at).text.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]))]));
  for (const at of pages) {
    for (const [, to] of get(at).text.matchAll(/(?:href|src)="([/#][^"]*)"/g)) {
      const [where, hash] = to.split('#');
      const page = where || at;
      if (hash) { assert.ok(ids.get(page)?.has(hash), `${at} → ${to}`); continue; }
      const there = app.has(page) || fs.existsSync(path.join(root, 'web', page)) || get(page).status === 200;
      assert.ok(there, `${at} → ${to}`);
    }
  }
});

test('the top has three ways on, and the foot has the rest', () => {
  for (const at of ['/', '/enterprise', '/guides/one-morning-message']) {
    const { text } = get(at);
    const links = (html) => [...html.matchAll(/href="([^"]+)"/g)].map((m) => m[1]);
    assert.deepEqual(links(/<nav class="top-links"[\s\S]*?<\/nav>/.exec(text)[0]), ['/power-users', '/enterprise', '/guides'], at);
    for (const to of ['/blog', '/all-features', '/get', '/llms.txt']) assert.ok(links(/<footer[\s\S]*<\/footer>/.exec(text)[0]).includes(to), `${at}: ${to}`);
  }
  assert.match(get('/enterprise').text, /href="mailto:/);
});

test('guides and field notes say what they must, and point at things that exist', () => {
  const known = new Set([...site.guides(), ...site.posts()].map((x) => `${x.kind}/${x.slug}`));
  for (const x of [...site.guides(), ...site.posts()]) {
    for (const k of ['title', 'short', 'description', 'date', 'order', 'next']) assert.ok(x[k], `${x.path}: ${k}`);
    assert.match(x.date, /^\d{4}-\d\d-\d\d$/, x.path);
    if (x.kind === 'guides') assert.ok(x.you && x.it, `${x.path}: who does what`);
    else assert.ok(fs.existsSync(path.join(root, 'web/site/plates', `${x.slug}.jpg`)), `${x.path}: its picture`);
    for (const k of x.next.split(/,\s*/)) assert.ok(known.has(k), `${x.path} → ${k}`);
  }
  for (const id of Object.keys(site.guideFor())) assert.ok(features.ids().includes(id), id);
});

test('the same words as plain text, a sitemap, and what agents are told', () => {
  const md = get('/guides/one-morning-message.md');
  assert.match(md.headers['Content-Type'], /text\/markdown/);
  assert.match(md.text, /^# How to get one morning message/);
  assert.ok(!md.text.includes('](/'), 'links are whole addresses');
  const map = get('/sitemap.xml').text;
  for (const x of [...site.guides(), ...site.posts()]) { assert.ok(map.includes(`https://beetle.example${x.path}<`)); assert.ok(get('/llms.txt').text.includes(`${x.path}.md`)); }
  assert.ok(map.includes('https://beetle.example/enterprise<'));
  assert.match(get('/robots.txt').text, /Sitemap: https:\/\/beetle\.example\/sitemap\.xml/);
});

test('an address that is not there says so, old ones move on, and nothing is sent twice', () => {
  const gone = get('/guides/nothing-like-this');
  assert.equal(gone.status, 404);
  assert.match(gone.text, /noindex/);
  assert.equal(get('/blog/..%2f..%2fserver%2fconfig').status, 404);
  assert.deepEqual([get('/poweruser').status, get('/poweruser').headers.Location], [302, '/power-users']);
  assert.equal(get('/guides/').headers.Location, '/guides');
  const first = get('/guides');
  assert.equal(get('/guides', { headers: { 'if-none-match': `W/${first.headers.ETag}` } }).status, 304);
  assert.equal(get('/guides', { method: 'HEAD' }).text, '');
});

test('a first name always has the same creature, and it can be made', () => {
  for (const name of ['pebble', 'ana’s helper', 'möbius', '蜂', 'x']) { assert.equal(seedOf(name), seedOf(name)); assert.match(seedOf(name), SEED); }
  assert.notEqual(seedOf('fern'), seedOf('moss'));
});
