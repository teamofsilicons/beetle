// Terms, privacy, rules, child safety and deleting an account: that they are shown, with every version, and that what they
// say of Beetle is what the code does. A number that changes in the code fails here until the page says it too.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const data = fs.mkdtempSync(path.join(os.tmpdir(), 'trust-pages-'));
process.env.BEETLE_DATA = data;
after(() => fs.rmSync(data, { recursive: true, force: true }));
const site = await import('../server/site.js');
const docs = await import('../server/trust-docs.js');
const company = await import('../server/trust-company.js');
const words = await import('../server/trust-words.js');

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const code = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const DOCS = Object.keys(docs.DOCS);
function get(where, session = null) {
  const out = { status: 0, headers: {}, text: '' };
  const res = { writeHead(status, h) { out.status = status; out.headers = h; }, end(text = '') { out.text = String(text ?? ''); } };
  out.ours = site.serve({ method: 'GET', headers: {} }, res, new URL(where, 'http://x'), { origin: 'https://beetle.example', session });
  return out;
}
const textOf = (doc) => docs.words(docs.current(doc));
// A number of days, as `const NAME = 60 * DAY` has it in the code.
function days(file, name) {
  const [, n] = new RegExp(`${name}\\s*[=:]\\s*(\\d+)(?: \\* (?:DAY|86400e?\\d*|7 \\* 24 \\* 60 \\* MINUTE))?`).exec(code(file)) || [];
  assert.ok(n, `${name} in ${file}`);
  return Number(n);
}
// The row of a table that begins with these words.
function row(doc, begins) {
  const line = textOf(doc).split('\n').find((l) => l.startsWith('|') && l.slice(1).trim().replace(/^\*\*|^`/, '').startsWith(begins));
  assert.ok(line, `${doc} has no row “${begins}”`);
  return line;
}

test('each page is there for everybody, signed in or not, with its day, its versions and itself as text', () => {
  for (const doc of DOCS) {
    for (const session of [null, { account: { id: 'c:ana' } }]) {
      const { status, text, headers } = get(`/${doc}`, session);
      assert.equal(status, 200, doc);
      assert.match(headers['Content-Type'], /text\/html/);
      assert.match(text, /In force since \d+ \w+ \d{4}/, doc);
      assert.equal(text.match(/<h1/g).length, 1, doc);
      assert.ok(!/\{\{|\{#|undefined|\[object/.test(text), doc);
      assert.match(text, /id="versions"/);
    }
    const plain = get(`/${doc}.md`);
    assert.equal(plain.status, 200);
    assert.match(plain.headers['Content-Type'], /text\/markdown/);
    assert.ok(!/\{\{|\{#/.test(plain.text) && !/\]\([/#]/.test(plain.text), `${doc}.md: whole addresses, and nothing unfilled`);
    assert.ok(get('/sitemap.xml').text.includes(`/${doc}</loc>`) && get('/llms.txt').text.includes(`/${doc}.md`), doc);
    for (const at of ['/', '/guides', `/${doc}`]) assert.match(get(at).text, new RegExp(`<nav class="foot-fine"[^]*href="/${doc}"`), `${at} links to ${doc}`);
  }
  assert.deepEqual([get('/privacy-policy').status, get('/privacy-policy').headers.Location], [302, '/privacy']);
  assert.equal(get('/terms/2020-01-01').status, 404);
  assert.equal(get('/constructor').ours, false);
});

test('an older version and one that is coming can be read, say which they are, and aren’t for search engines', () => {
  const first = docs.current('terms').version;
  docs.pretend([{ doc: 'terms', from: '2027-01-01', version: '2026-12-31', changes: ['The first'], text: 'Old words.' }, { doc: 'terms', from: '2999-01-01', version: '2998-12-01', changes: ['Calls cost something'], text: 'New words.' }]);
  try {
    const old = get('/terms/2026-12-31').text; const next = get('/terms/2998-12-01').text; const now = get('/terms').text;
    assert.match(old, /This is an earlier version\./); assert.match(old, /Old words\./);
    assert.match(next, /This isn’t in force yet\./); assert.match(next, /In force from 1 January 2999/);
    for (const page of [old, next]) { assert.match(page, /noindex/); assert.match(page, /href="\/terms"/); }
    assert.ok(!/noindex/.test(now) && !/earlier version\.|in force yet/.test(now));
    for (const v of ['2026-12-31', '2998-12-01']) assert.ok(now.includes(`href="/terms/${v}"`), v);
    assert.match(now, /Calls cost something/);
    assert.equal(docs.current('terms').version, first);
  } finally { docs.pretend([]); }
});

test('every version has a whole head, and the company’s details are on the pages that need them', () => {
  for (const doc of DOCS) for (const v of docs.versions(doc)) {
    assert.ok(v.title && v.about && v.changes.length, `${doc} ${v.version}`);
    assert.ok(v.from >= v.version, `${doc} ${v.version}: in force before it was put up`);
  }
  for (const doc of DOCS) if (doc !== 'rules') assert.ok(textOf(doc).includes(company.field('legal_name')), doc);
  for (const [doc, field] of [['privacy', 'privacy.email'], ['privacy', 'grievance.name'], ['rules', 'grievance.email'], ['rules', 'abuse.email'], ['child-safety', 'safety.name'], ['child-safety', 'safety.email'], ['terms', 'address'], ['terms', 'courts'], ['delete-account', 'privacy.email']]) {
    assert.ok(textOf(doc).includes(company.field(field)), `${doc}: ${field}`);
  }
});

test('links from the apps and the emails lead to a place on the page', () => {
  const ids = (doc) => new Set([...get(`/${doc}`).text.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]));
  for (const id of [...Object.keys(words.RULES), 'report', 'object', 'complain']) assert.ok(ids('rules').has(id), `/rules#${id}`);
  for (const id of ['counting', 'cookies', 'birthday', 'calls', 'ai', 'contact']) assert.ok(ids('privacy').has(id), `/privacy#${id}`);
  const linked = fs.readdirSync(path.join(root, 'server')).filter((f) => f.endsWith('.js')).flatMap((f) => [...code(`server/${f}`).matchAll(/["'`](?:\$\{[^}]*\})?\/(terms|privacy|rules|child-safety|delete-account)#([a-z-]+)["'`]/g)].map((m) => [f, m[1], m[2]]));
  for (const [f, doc, id] of linked) assert.ok(ids(doc).has(id), `server/${f}: /${doc}#${id}`);
});

test('the privacy page says how long things are kept, as the code does', () => {
  const clean = code('server/trust-clean.js');
  const kept = (what) => Number(new RegExp(`${what}: (\\d+) \\* DAY`).exec(clean)[1]);
  assert.match(row('privacy', 'Your silicons:'), new RegExp(`trash for ${kept('trash')} days`));
  assert.match(textOf('delete-account'), new RegExp(`gone for good after ${kept('trash')} days`));
  const year = (n, where) => { assert.equal(n, 365, where); assert.match(row('privacy', where), /\| One year/); };
  year(kept('asked'), 'What silicons asked of your computer');
  year(kept('team'), 'What our team looked at');
  year(days('server/reports.js', 'KEEP'), 'Reports,');
  year(days('server/trust-acts.js', 'KEEP'), 'What we did about an account');
  year(Number(/MaxRetentionSec=(\d+)day/.exec(code('deploy/setup-server.sh'))[1]), 'Beetle’s log on our server');

  const gone = days('server/trust-leave.js', 'GONE'); const mind = days('server/trust-leave.js', 'DAYS');
  assert.match(textOf('privacy'), new RegExp(`all of it goes after ${mind} days`));
  assert.match(textOf('privacy'), new RegExp(`the day you left for ${gone} days`));
  assert.match(row('privacy', 'What you agreed to,'), new RegExp(`then ${gone} days`));
  assert.match(textOf('delete-account'), new RegExp(`\\*\\*${mind} days to change your mind`));
  assert.match(row('delete-account', 'Your id, and the day you left'), new RegExp(`${gone} days`));
  assert.match(textOf('terms'), new RegExp(`You have ${mind} days to change your mind`));

  const log = code('server/logbook.js');
  const mb = (Number(/MAX_BYTES\s*=\s*(\d+)|(\d+) MB the next one/.exec(log).slice(1).find(Boolean)));
  assert.equal(mb * Number(/newest (\d+) are kept/.exec(log)[1]), 128);
  assert.match(row('privacy', 'Their work log:'), /newest 128 MB/);
  assert.equal(days('server/phone.js', 'SEEN'), 60);
  assert.match(row('privacy', 'Where you are signed in:'), /for a phone at the latest 60 days after it was last here/);
  assert.match(code('server/phone.js'), /r\.inbox\.filter\(\(i\) => Date\.now\(\) - Date\.parse\(i\.at\) < 7 \* 86400000\)/);
  assert.match(code('server/phone.js'), /r\.requests\.filter\(\(x\) => Date\.now\(\) - Date\.parse\(x\.at\) < 30 \* 86400000\)/);
  assert.match(code('server/computer.js'), /KEPT = 7 \* 24 \* 60 \* MINUTE/);
  assert.match(row('privacy', 'What your phone and computer told'), /on a computer 7 days\. What silicons put on your phone 7 days, their questions to you 30 days/);

  const org = code('server/org-activity.js');
  assert.match(textOf('privacy'), new RegExp(`for the last ${/KEEP_DAYS = (\d+)/.exec(org)[1]} days[^]*for ${/KEEP_MONTHS = (\d+)/.exec(org)[1]} months`));
  assert.match(row('delete-account', 'What an organization has of you'), new RegExp(`${/KEEP_DAYS = (\d+)/.exec(org)[1]} days.*${/KEEP_MONTHS = (\d+)/.exec(org)[1]} months.*name and id about ${/KEEP_MONTHS = (\d+)/.exec(org)[1]} months`));
  assert.match(textOf('privacy'), new RegExp(`its log keeps your name and id for about ${/KEEP_MONTHS = (\d+)/.exec(org)[1]} months more`));
});

test('the rules and the terms promise what the code gives', () => {
  const objected = days('server/trust-acts.js', 'OBJECT_DAYS'); const closed = days('server/trust-acts.js', 'CLOSED_DAYS');
  assert.equal(objected, 183); assert.match(textOf('rules'), /what we got wrong, within six months/);
  assert.equal(days('server/reports.js', 'AGAIN'), 183); assert.match(textOf('rules'), /tell us within six months, and we look again/);
  assert.match(textOf('rules'), new RegExp(`can be copied for ${closed} days`));
  assert.match(textOf('terms'), new RegExp(`there are ${closed} days`));
  assert.match(textOf('terms'), new RegExp(`\\*\\*${docs.NOTICE} days before\\*\\*`));
  for (const doc of ['rules', 'privacy']) assert.match(textOf(doc), new RegExp(`${docs.NOTICE} days before`));
  assert.equal(Math.max(...words.KINDS.map((k) => k.settle)), 7 * 24);
  assert.ok(words.KINDS.filter((k) => k.top || k.id === 'impersonation').every((k) => k.settle <= 24), 'the urgent ones within a day');
  assert.match(textOf('rules'), /We decide on those within a day, and on everything else within 7 days at the latest/);
  assert.equal(days('server/trust.js', 'REMIND'), 90); assert.match(textOf('rules'), /Every three months we remind you/);
  assert.match(textOf('child-safety'), /\*\*A child’s safety\*\*/);
  const child = words.KINDS.find((k) => k.id === 'child');
  assert.equal(child.label, 'A child’s safety'); assert.ok(child.always && child.top, 'no limit ever stops such a report');
  assert.equal(days('server/trust.js', 'AWAY_ACCOUNT'), 365); assert.match(textOf('privacy'), /recognises their account for a year/);
  // The rules' own names, in the order the page has them.
  const names = [...textOf('rules').matchAll(/^### (.+?) \{#([a-z]+)\}$/gm)].map((m) => [m[2], m[1]]);
  for (const [id, name] of names) if (id !== 'law') assert.equal(words.RULES[id], name, id);
  assert.equal(names.length, Object.keys(words.RULES).length);
});

test('every cookie people get is on the privacy page, with how long it stays', () => {
  const set = new Set(fs.readdirSync(path.join(root, 'server')).filter((f) => f.endsWith('.js') && !f.startsWith('admin'))      // the team's own panel
    .flatMap((f) => code(`server/${f}`).split('\n').filter((l) => /[Cc]ookie/.test(l)).flatMap((l) => l.match(/beetle_(?!home\b|runner\b|opened\b)[a-z]+/g) || [])));
  assert.ok(set.size >= 5, [...set].join(' '));
  for (const name of set) row('privacy', name);
  assert.equal(textOf('privacy').match(/^\| `beetle_/gm).length, set.size, 'and none that isn’t there any more');
  assert.match(code('server/auth.js'), /value \? 60 \* 60 \* 24 \* 60 : 0/); assert.match(row('privacy', 'beetle_sid'), /60 days/);
  assert.equal(days('server/trust.js', 'AWAY_DEVICE'), 30); assert.match(row('privacy', 'beetle_age'), /30 days/);
  assert.match(code('server/measure-window.js'), /YEAR = 365 \* 24 \* 3600/); for (const c of ['beetle_count', 'beetle_visitor']) assert.match(row('privacy', c), /One year/);
});

test('the privacy page and what is counted: who is asked first, and what goes with it', () => {
  const first = /BEETLE_ASK_FIRST \|\| '([^']+)'/.exec(code('server/config.js'))[1].split(',');
  const named = { EEA: 'European Union, Iceland, Liechtenstein, Norway', GB: 'United Kingdom', CH: 'Switzerland', IN: 'India' };
  const line = textOf('privacy').split('\n').find((l) => l.includes('none of this begins before you say yes'));
  for (const c of first) { assert.ok(named[c], `${c} is asked first: the page has to name it`); assert.ok(line.includes(named[c]), named[c]); }
  assert.equal(first.length, Object.keys(named).length);
  // What docs/analytics.md has for the policy is on the page, kind by kind.
  const part = code('docs/analytics.md').split('### For the privacy policy')[1].split('\n## ')[0];
  const kinds = [...part.matchAll(/^\| \*\*(.+?)[:,]?\*\*.*\| (?:with )?`/gm)].map((m) => m[1]);
  const here = { 'That an account came and how': 'That you came, and how', 'How Beetle is used': 'How you use it', 'The device': 'Your device', 'On our site, without an account': null };
  assert.ok(kinds.length >= 11, kinds.join(' | '));
  for (const k of kinds) if (here[k] !== null) row('privacy', here[k] || k);
  assert.match(textOf('privacy'), /\*\*On our site,\*\*/);
});
