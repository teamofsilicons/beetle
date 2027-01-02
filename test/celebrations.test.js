// Celebrations (docs/celebrations.md): the dates against what was published, who sees what where, one thing at a time, closing
// it, switching it off, and a birthday that nobody else hears of.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import * as days from '../server/celebrations-days.js';
import { isDay } from '../server/measure-list.js';
import { startTrust } from './standins/trust.js';

// ---------- the table ----------

test('the table of dates goes on for a year at least', () => {
  // This fails in the last year of the table, on purpose. Then: raise TO in tools/celebrations/dates.mjs, run it, look at the new
  // dates, and check the next three years against published calendars.
  assert.ok(new Date().getUTCFullYear() < days.LAST, `The dates end with ${days.LAST}: node tools/celebrations/dates.mjs`);
  for (const [name, list] of Object.entries(days.DATES)) {
    for (let y = days.FIRST; y <= days.LAST; y++) assert.ok(list.some((d) => d.startsWith(`${y}-`)), `${name} has a day in ${y}`);
    assert.deepEqual(list, [...list].sort(), name);
  }
});

// As published: Hong Kong Observatory, Singapore's Ministry of Manpower, India's Department of Personnel and Training, Turkey's
// Diyanet, Drik Panchang, timeanddate.com, Korea's public holidays. Looked up in January 2027.
const PUBLISHED = {
  easter: ['2027-03-28', '2028-04-16', '2029-04-01'], 'orthodox-easter': ['2027-05-02', '2028-04-16', '2029-04-08'],
  'lunar-new-year': ['2027-02-06', '2028-01-26', '2029-02-13'], 'mid-autumn': ['2027-09-15', '2028-10-03', '2029-09-22'],
  seollal: ['2027-02-07', '2028-01-27', '2029-02-13'], 'buddha-korea': ['2027-05-13', '2028-05-02', '2029-05-20'], vesak: ['2027-05-20', '2028-05-09', '2029-05-27'],
  diwali: ['2027-10-29', '2028-10-17', '2029-11-05'], deepavali: ['2027-10-28', '2028-10-17', '2029-11-05'],
  holi: ['2027-03-23', '2028-03-11', '2029-03-01'], dussehra: ['2027-10-09', '2028-09-27', '2029-10-16'], 'raksha-bandhan': ['2027-08-17', '2028-08-05', '2029-08-23'],
  'ganesh-chaturthi': ['2027-09-04', '2028-08-23', '2029-09-11'], 'guru-nanak': ['2027-11-14', '2028-11-02', '2029-11-21'],
  'eid-al-fitr': ['2027-03-10', '2028-02-27', '2029-02-15'], 'eid-al-adha': ['2027-05-17', '2028-05-05'],
  bayram: ['2027-03-09', '2028-02-26', '2029-02-14'], kurban: ['2027-05-16', '2028-05-05', '2029-04-24'],
  'rosh-hashanah': ['2027-10-02', '2028-09-21', '2029-09-10'], hanukkah: ['2027-12-25', '2028-12-13', '2029-12-02'],
  thanksgiving: ['2027-11-25', '2028-11-23', '2029-11-22'], 'thanksgiving-canada': ['2027-10-11', '2028-10-09', '2029-10-08'],
  midsummer: ['2027-06-25', '2028-06-23', '2029-06-22'],
};
test('the moving dates of the first three years are the published ones', () => {
  for (const [name, list] of Object.entries(PUBLISHED)) assert.deepEqual(days.DATES[name].slice(0, list.length), list, name);
});
test('every celebration has its days, its words and a name, and each country only its own national day', () => {
  for (const c of days.ALL) {
    assert.ok(c.name && /^(Happy|Merry|Eid|Shanah)/.test(c.words), c.id);
    for (const r of c.on) assert.ok(/^\d\d-\d\d$/.test(r.from) || days.DATES[r.from]?.length, `${c.id}: ${r.from} is a date`);
  }
  for (const c of days.ALL.filter((x) => x.nation)) for (const x of c.on) assert.equal(x.where.size, 1, c.id);
  for (const y of [2027, 2028, 2033]) for (const list of days.yearOf(y, 'IN', true).values()) for (const x of list) assert.ok(!x.celebration.nation || x.celebration.country === 'IN', 'somebody who sees all of them sees no other nation’s day');
});

test('every celebration is drawn, with all its parts', async () => {
  const { lookOf, LOOKS } = await import('../server/celebrations-looks.js');
  for (const c of days.ALL) { const l = lookOf(c.look); assert.ok(l?.garland && l.charm && l.scene && l.alt && l.opening.colours.length, `${c.id}: node tools/celebrations/draw.mjs`); }
  assert.ok(lookOf('birthday').pressed);
  const used = new Set([...days.ALL.map((c) => c.look), 'birthday']);
  assert.deepEqual(LOOKS.filter((l) => !used.has(l)), [], 'and nothing is drawn that no day has');
  const web = path.join(import.meta.dirname, '../web');
  for (const l of LOOKS) for (const part of ['garland', 'charm', 'scene']) for (const kind of ['svg', 'png']) assert.ok(fs.existsSync(path.join(web, lookOf(l)[part][kind].split('?')[0])), `${l} ${part} ${kind}`);
});

const on = (day, country, all) => days.on(day, country, all)[0]?.celebration.id || null;
test('where somebody is decides', () => {
  assert.equal(on('2027-10-29', 'IN'), 'diwali');
  assert.equal(on('2027-10-29', 'BR'), null);
  assert.equal(on('2027-10-29', 'BR', true), 'diwali');
  assert.equal(on('2027-10-28', 'SG'), 'diwali');
  assert.equal(days.on('2027-10-28', 'SG')[0].words, 'Happy Deepavali');
  assert.deepEqual(['2027-08-15', '2027-07-04', '2027-07-14'].map((d) => on(d, 'IN')), ['nation-in-2', null, null]);
  assert.deepEqual([on('2027-07-04', 'US'), on('2027-07-04', 'CA'), on('2027-07-04', 'FR')], ['nation-us', null, null]);
  for (const c of ['IN', 'BR', 'JP', 'IR', null]) assert.deepEqual([on('2028-01-01', c), on('2028-01-07', c) === 'new-year' || on('2028-01-07', c) === 'christmas', on('2028-01-09', c)], ['new-year', true, null], String(c));
});
test('a day of its own goes before what lasts for days, and two on one day take turns', () => {
  assert.equal(on('2028-01-07', 'ET'), 'christmas');                                                   // in New Year’s week
  const both = [2033].map((y) => days.on(`${y}-12-24`, 'GB').map((x) => x.celebration.id).sort());
  assert.deepEqual(both[0], ['christmas', 'eid-al-fitr']);
  for (let y = days.FIRST; y <= days.LAST; y++) for (const c of ['IN', 'US', 'MY', 'GB', 'ET']) for (const list of days.yearOf(y, c).values()) assert.ok(list.length <= 3);
});

// ---------- a Beetle ----------

let t; let c; let off; let trust;
const KOLKATA = 'Asia/Kolkata';
before(async () => {
  t = await startTrust({ people: ['ana', 'bo', 'cy'], knows: 'orgs' });
  await t.welcome('ana', 'bo', 'cy');
  [c, off, trust] = await Promise.all(['celebrations', 'celebrations-admin', 'trust'].map(t.mod));
});
after(() => { c.pretend(); return t.stop(); });
const today = async (who, zone = KOLKATA) => (await t.call(who, 'GET', `/api/today?zone=${encodeURIComponent(zone)}`)).body;
const everything = () => { const dir = path.join(t.data, 'celebrations'); return fs.existsSync(dir) ? fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => fs.readFileSync(path.join(f.parentPath, f.name), 'utf8')).join('\n') : ''; };

test('what a page and an app get: what Beetle wears, and one picture in the place on the first screen', async () => {
  c.pretend({ day: '2027-10-29', at: '23:30:00', zone: KOLKATA });
  const a = await today('ana');
  assert.equal(a.day, '2027-10-29');
  assert.ok(Math.abs(a.again_in - 1800) < 10, 'it is over at midnight where they are');
  assert.deepEqual(Object.keys(a.look.pictures), ['garland', 'charm']);
  assert.match(a.look.wash.light, /^#[0-9a-f]{6}$/); assert.match(a.look.wash.dark, /^#[0-9a-f]{6}$/);
  assert.equal(a.look.opening.words, 'Happy Diwali');
  assert.equal(a.place.length, 1);
  assert.deepEqual([a.place[0].kind, a.place[0].title, a.place[0].press], ['celebration', 'Happy Diwali, ana', null]);
  for (const p of [a.look.pictures.garland, a.look.pictures.charm, a.place[0].picture]) for (const at of [p.svg, p.png]) { const r = await t.call(null, 'GET', at); assert.equal(r.status, 200, at); }
  assert.ok(!/diwali/i.test(JSON.stringify(a.place[0].id)), 'nothing an app could count by has the name of a festival');
  const elsewhere = await today('ana', 'America/Sao_Paulo');
  assert.deepEqual([elsewhere.look, elsewhere.place], [null, []]);
  c.pretend({ day: '2027-10-30', zone: KOLKATA });
  assert.deepEqual((await today('ana')).place, []);
});

test('a zone nobody knows has New Year and nothing else', async () => {
  trust.celebrate({ uuid: t.uuids.ana, id: 'c:ana' }, false);
  for (const zone of ['Etc/UTC', 'Not/AZone', '../..', '']) {
    c.pretend({ day: '2028-01-01', zone: 'UTC' });
    assert.equal((await today('cy', zone)).look?.title, 'Happy New Year', zone);
  }
  c.pretend({ day: '2027-12-24', zone: 'UTC' });
  assert.equal((await today('cy', 'Etc/UTC')).look, null);
});

test('what lasts for days has its picture on the first one somebody sees, and then only the lights', async () => {
  c.pretend({ day: '2028-01-03', zone: KOLKATA });
  assert.equal((await today('bo')).place.length, 1);
  assert.equal((await today('bo')).place.length, 1, 'all of that day, on each of their devices');
  c.pretend({ day: '2028-01-04', zone: KOLKATA });
  const then = await today('bo');
  assert.deepEqual([then.look.title, then.look.opening, then.place], ['Happy New Year', null, []]);
});

test('closed is closed on all their devices until it is over, and what is next comes', async () => {
  c.pretend({ day: '2028-01-02', zone: KOLKATA });
  const a = await today('ana');
  const closed = await t.call('ana', 'POST', `/api/today/close?zone=${KOLKATA}`, { id: a.place[0].id });
  assert.deepEqual([closed.body.look, closed.body.place], [null, []]);
  c.pretend({ day: '2028-01-05', zone: KOLKATA });
  assert.equal((await today('ana')).look, null);
  assert.equal((await today('cy')).look.title, 'Happy New Year', 'for them alone');
  c.pretend({ day: '2028-01-14', zone: KOLKATA });
  assert.equal((await today('ana')).look.title, 'Happy Sankranti and Pongal');
  assert.equal((await t.call('ana', 'POST', '/api/today/close', { id: 'diwali' })).status, 400);
  assert.ok(!/new-year|diwali|sankranti|celebration"/i.test(everything()), 'kept as days, without a name');
});

test('the choice in Settings: where I am, all of them, or off', async () => {
  c.pretend({ day: '2027-10-29', zone: 'America/Sao_Paulo' });
  const s = (await t.call('bo', 'GET', '/api/celebrations')).body;
  assert.deepEqual([s.show, s.choices.map((x) => x.id)], ['here', ['here', 'all', 'off']]);
  assert.equal((await today('bo', 'America/Sao_Paulo')).look, null);
  assert.equal((await t.call('bo', 'PUT', '/api/celebrations', { show: 'all' })).body.show, 'all');
  assert.equal((await today('bo', 'America/Sao_Paulo')).look.title, 'Happy Diwali');
  await t.call('bo', 'PUT', '/api/celebrations', { show: 'off' });
  assert.equal((await today('bo', KOLKATA)).look, null);
  assert.equal((await t.call('bo', 'PUT', '/api/celebrations', { show: 'hindu' })).status, 400);
  await t.call('bo', 'PUT', '/api/celebrations', { show: 'here' });
});

test('a birthday goes before a festival, and comes once a year, also to somebody born on 29 February', async () => {
  trust.setBirthday({ uuid: t.uuids.bo, id: 'c:bo' }, '10-29');
  c.pretend({ day: '2027-10-29', zone: KOLKATA });
  const a = await today('bo');
  assert.deepEqual([a.place.map((x) => x.kind), a.place[0].title, a.place[0].press.label], [['birthday'], 'Happy birthday, Bo', 'Blow out the candles']);
  assert.equal((await today('cy')).look.title, 'Happy Diwali', 'nobody else sees whose it is');
  await t.call('bo', 'PUT', '/api/celebrations', { show: 'off' });
  assert.equal((await today('bo')).look.title, 'Happy birthday', 'it has a switch of its own');
  await t.call('bo', 'PUT', '/api/celebrations', { show: 'here' });
  assert.deepEqual([['02-29', '2027-02-28'], ['02-29', '2028-02-28'], ['02-29', '2028-02-29'], ['02-28', '2028-02-28'], [null, '2027-02-28'], ['02-29', '2100-02-28']].map(([b, d]) => c.isBirthday(b, d)), [true, false, true, true, false, true]);
});

test('turning the birthday off deletes the day; turning it on asks for it', async () => {
  const before_ = (await t.call('bo', 'GET', '/api/celebrations')).body.birthday;
  assert.deepEqual([before_.on, before_.day, before_.add], [true, '10-29', null]);
  assert.match(before_.text, /^On \{date\} Beetle looks a little festive for you, and your own silicons know/);
  const gone = (await t.call('bo', 'PUT', '/api/celebrations', { birthday: false })).body;
  assert.deepEqual([gone.birthday.on, gone.birthday.day, gone.said], [false, null, 'OK, no celebration. We’ve deleted the day.']);
  assert.equal((await today('bo')).look.title, 'Happy Diwali');
  const back = (await t.call('bo', 'PUT', '/api/celebrations', { birthday: true })).body;
  assert.deepEqual([back.birthday.on, back.birthday.day, back.birthday.add.button, back.said], [true, null, 'Add it', null]);
  assert.equal((await t.call('bo', 'PUT', '/api/celebrations', { day: '02-30' })).status, 400);
  const added = (await t.call('bo', 'PUT', '/api/celebrations', { day: '02-29' })).body;
  assert.match(added.birthday.text, /^On 29 February, and on the 28th in other years/);
  assert.equal(added.said, 'OK, we’ll celebrate on {date}.');
  assert.ok(!everything().includes('02-29'), 'the day is where trust.js keeps it, and nowhere else');
});

// ---------- off for everybody ----------

const by = { id: 'c:team', name: 'Somebody of the team' };
test('one celebration, one country, or everything is off at once, until it is over or until somebody switches it on', async () => {
  c.pretend({ day: '2027-10-29', zone: KOLKATA });
  const seen = off.overview({ days: 30 });
  const diwali = seen.now.find((x) => x.id === 'diwali');
  assert.ok(diwali.countries.some((x) => x.code === 'IN' && x.name === 'India' && x.off === null));
  assert.ok(seen.next.some((x) => x.id === 'guru-nanak' && x.first === '2027-11-14'));
  assert.ok([...seen.now, ...seen.next].every((x) => !x.picture || x.picture.svg.startsWith('/celebrate/')));

  const one = off.switchOff({ celebration: 'diwali', until: 'over', why: 'Something happened.', by });
  assert.deepEqual([one.until, one.by, one.name], ['2027-10-29', by, 'Diwali']);
  assert.equal((await today('cy')).look, null);
  assert.equal(off.overview().now.find((x) => x.id === 'diwali').off, one.id);
  off.forgetForTests();
  assert.equal(off.offNow().length, 1, 'it is still off after a restart');
  off.switchOn(one.id, { by });
  assert.equal((await today('cy')).look.title, 'Happy Diwali');

  const country = off.switchOff({ country: 'IN', until: 'on', by });
  assert.deepEqual([country.country, country.name, country.until], [{ code: 'IN', name: 'India' }, 'Celebrations in India', null]);
  assert.equal((await today('cy')).look, null);
  assert.equal((await today('cy', 'Pacific/Fiji')).look.title, 'Happy Diwali');
  c.pretend({ day: '2028-01-01', zone: KOLKATA });
  assert.equal((await today('cy')).look, null, 'until somebody switches it on again');
  off.switchOn(country.id, { by });

  const all = off.switchOff({ until: 'over', by });
  assert.equal(all.until, '2028-01-07');
  assert.equal((await today('cy', 'Europe/Berlin')).look, null);
  c.pretend({ day: '2028-01-14', zone: KOLKATA });
  assert.equal((await today('cy')).look.title, 'Happy Sankranti and Pongal', 'over, it is on again by itself');
  assert.deepEqual(off.offNow(), []);
  off.switchOn(all.id, { by });                            // (the tests below go back in time)
  c.pretend({ day: '2028-01-20', zone: KOLKATA });
  assert.throws(() => off.switchOff({ country: 'BR', until: 'over', by }), /Nothing is on there now/);
  assert.throws(() => off.switchOff({ celebration: 'nope', by }), /no such celebration/);
  assert.throws(() => off.switchOff({ celebration: 'diwali' }), /Say who/);
});

test('no name of a celebration can be counted', () => {
  for (const x of days.ALL) for (const name of [x.id, x.name, x.look]) assert.ok(isDay(name), `${name}: add it in server/measure-list.js`);
});

test('of a celebration that comes twice, the one that is meant can be switched off', async () => {
  c.pretend({ day: '2027-12-20', zone: KOLKATA });
  const lines = () => off.overview({ days: 30 }).next.filter((x) => x.id === 'christmas').map((x) => [x.first, x.off]);
  assert.deepEqual(lines(), [['2027-12-24', null], ['2028-01-06', null], ['2028-01-07', null]]);      // on the 6th in Armenia
  const late = off.switchOff({ celebration: 'christmas', first: '2028-01-07', until: 'over', by });
  assert.deepEqual([late.first, late.until], ['2028-01-07', '2028-01-07']);
  assert.deepEqual(lines(), [['2027-12-24', null], ['2028-01-06', null], ['2028-01-07', late.id]]);
  assert.equal(off.offNow()[0].id, late.id, 'it is in the list before its day comes');
  c.pretend({ day: '2027-12-25', zone: KOLKATA });
  assert.equal((await today('cy', 'Europe/Berlin')).look.title, 'Merry Christmas');
  c.pretend({ day: '2028-01-07', zone: KOLKATA });
  assert.equal((await today('cy', 'Europe/Belgrade')).look?.title, 'Happy New Year');
  off.switchOn(late.id, { by });
  assert.equal((await today('cy', 'Europe/Belgrade')).look.title, 'Merry Christmas');
  c.pretend({ day: '2027-12-20', zone: KOLKATA });
  const both = ['2027-12-24', '2028-01-07'].map((first) => off.switchOff({ celebration: 'christmas', first, by }));
  assert.deepEqual(lines().map(([, line]) => line), [both[0].id, null, both[1].id], 'one does not take the place of the other');
  const whole = off.switchOff({ celebration: 'christmas', until: 'on', by });
  assert.deepEqual(off.offNow().map((l) => l.id), [whole.id], 'the whole of it does');
  off.switchOn(whole.id, { by });
  assert.throws(() => off.switchOff({ celebration: 'christmas', first: '2027-12-26', by }), /doesn’t begin on that day/);
  assert.throws(() => off.switchOff({ first: '2027-12-24', by }), /only for a celebration/);
});

test('birthdays have a switch for everybody too, and everything off is birthdays as well', async () => {
  trust.setBirthday({ uuid: t.uuids.bo, id: 'c:bo' }, '03-04');
  c.pretend({ day: '2028-03-04', zone: KOLKATA });
  assert.equal((await today('bo')).look.title, 'Happy birthday');
  for (const which of [{ celebration: 'birthday' }, {}]) {
    const line = off.switchOff({ ...which, until: 'on', by });
    assert.equal((await today('bo')).look, null);
    assert.equal(off.overview().birthdays.off, line.id);
    off.switchOn(line.id, { by });
  }
  assert.ok(!JSON.stringify(off.overview({ days: 366 })).includes(t.uuids.bo) && !/c:bo/.test(JSON.stringify(off.overview())), 'nobody’s birthday is in it');
});

test('their open pages hear of it at once', async () => {
  const r = await fetch(`${t.base}/api/feed?tab=x`, { headers: { cookie: `beetle_sid=${t.sids.cy}`, 'Beetle-Knows': 'orgs' } });
  const reader = r.body.getReader(); let text = '';
  const heard = async (what) => { for (;;) { if (text.includes(what)) return true; const { value, done } = await reader.read(); if (done) return false; text += Buffer.from(value).toString(); } };
  assert.ok(await heard('"hello"'));
  const line = off.switchOff({ country: 'BR', until: 'on', by });
  assert.ok(await heard('{"type":"today"}'));
  off.switchOn(line.id, { by });
  await reader.cancel();
});

test('what is kept goes with its person', async () => {
  const leave = await t.mod('trust-leave');
  assert.ok(leave && fs.existsSync(path.join(t.data, 'celebrations/people', `${t.uuids.ana}.json`)));
  c.forget(t.uuids.ana);
  assert.ok(!fs.existsSync(path.join(t.data, 'celebrations/people', `${t.uuids.ana}.json`)));
});
