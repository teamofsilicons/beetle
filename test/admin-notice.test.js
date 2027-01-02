// The notice of a new report (server/admin-notice.js): who gets it, when, once more at half time, after a restart too, and that
// it says nothing but how urgent it is and until when. Run from the project folder: node --test test/admin-notice.test.js
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const data = fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-notice-'));
const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
for (const k of Object.keys(process.env)) if (k.startsWith('BEETLE_')) delete process.env[k];
Object.assign(process.env, { BEETLE_DATA: data, SILICON_HOME: data, BEETLE_DEV: '0', BEETLE_FAKE_OMNI: '1', BEETLE_PUBLIC_URL: 'https://beetle.test', BEETLE_ADMIN_URL: 'https://admin.beetle.test', BEETLE_ADMIN_SAFETY: uuid(1), BEETLE_ADMIN_NOTICES: `${uuid(1)}, ${uuid(2)} ${uuid(3)}` });
const put = (file, v) => { fs.mkdirSync(path.dirname(path.join(data, file)), { recursive: true }); fs.writeFileSync(path.join(data, file), JSON.stringify(v)); };
const session = (n, id, name) => ({ account: { uuid: uuid(n), id, kind: 'carbon', display_name: name }, mode: 'interface', created_at: new Date().toISOString(), tokens: { apps: {} } });
put('sessions.json', { [`${'1'.repeat(48)}`]: session(1, 'c:olu.tos', 'Olu Bello'), [`${'2'.repeat(48)}`]: session(2, 'c:ada.tos', 'Ada Novak'), [`${'4'.repeat(48)}`]: session(4, 'c:gus', 'Gus Holm') });
put('records/phones/c_olu.tos.json', { carbon: 'c:olu.tos', devices: { one: { platform: 'ios', tz: 'Asia/Kolkata', sid: '1'.repeat(48), seen_at: new Date().toISOString(), can: { notify: true } } } });
const [notice, reports, trust, acts, phone] = await Promise.all(['admin-notice', 'reports', 'trust', 'trust-acts', 'phone'].map((m) => import(`../server/${m}.js`)));
after(() => { notice.stop(); fs.rmSync(data, { recursive: true, force: true }); });

const SECRET = 'wombat-marmalade-7731';
const MIN = 60e3;
const gus = { type: 'person', id: 'c:gus', uuid: uuid(4), name: 'Gus Holm', kind: 'carbon' };
const report = (kind) => {
  const look = trust.seal('report', { at: Date.now(), by: { id: 'c:ada.tos', name: 'Ada Novak', uuid: uuid(2) }, about: gus, sent: { person: gus }, sends: [{ label: 'Who', value: SECRET, kind: 'person' }] });
  return reports.send({ req: { headers: {} }, session: { account: { id: 'c:ada.tos', uuid: uuid(2), display_name: 'Ada Novak' } }, body: { kind, look, words: SECRET } }).report;
};
const box = (id) => phone.inbox({ sid: '', account: { id } }, 0, null).items;
const who = { id: 'c:olu.tos', name: 'Olu Bello', safety: true };
const mine = (id, n) => box(id).slice(n).map((i) => `${i.title} | ${i.text}`);

test('a new report is told at once, in words that say how urgent it is and until when', () => {
  const r = report('intimate');
  assert.equal(notice.look(), 2);
  const [one] = box('c:olu.tos');
  assert.deepEqual([one.kind, one.silicon, one.handle, one.title, one.link], ['notify', null, null, 'An urgent report', 'https://admin.beetle.test/#/reports']);
  const due = phone.clockOf('c:olu.tos', new Date(Date.parse(r.at) + 120 * MIN).toISOString());
  assert.equal(one.text, `Please look at it by ${due}. It’s in the admin panel.`);
  assert.equal(box('c:ada.tos').length, 1);
  assert.equal(notice.look(), 0, 'once');
});

test('once more when half of its time is gone, if nobody took it', () => {
  const at = Date.now();
  assert.equal(notice.look(at + 50 * MIN), 0);
  assert.equal(notice.look(at + 61 * MIN), 2);
  assert.match(mine('c:olu.tos', 1)[0], /^An urgent report still waits \| Please look at it by .+: half of the time is gone\./);
  assert.equal(notice.look(at + 62 * MIN), 0);
  // After a restart it is known what was told.
  const kept = JSON.parse(fs.readFileSync(path.join(data, 'records/admin/notices.json'), 'utf8'));
  assert.deepEqual(Object.values(kept.told).map((t) => Object.keys(t).sort()), [['look', 'new', 'settle']]);
});

test('what isn’t urgent waits a little for others, and many are one notice', () => {
  for (const kind of ['scam', 'hate', 'scam']) report(kind);
  const at = Date.now() + 62 * MIN;
  const n = box('c:olu.tos').length;
  assert.equal(notice.look(at), 0);
  assert.equal(notice.look(at + 10 * MIN), 2);
  const [said, more] = mine('c:olu.tos', n);
  assert.match(said, /^3 new reports \| Please look at the first by /);
  assert.equal(more, undefined);
});

test('taken, the clock for settling counts; settled, nothing is told any more', () => {
  const r = report('danger');
  const at = Date.now();
  assert.equal(notice.look(at), 2);
  reports.take(who, r.id);
  const n = box('c:olu.tos').length;
  assert.equal(notice.look(at + 70 * MIN), 0);
  for (const x of reports.queue(who, { limit: 100 }).items) if (x.id !== r.id) reports.settle(who, x.id, { result: 'nothing' });
  assert.equal(notice.look(at + 12 * 60 * MIN + MIN), 2);
  assert.match(mine('c:olu.tos', n)[0], /^An urgent report still waits \| Please settle it by /);
  reports.settle(who, r.id, { result: 'nothing' });
  assert.equal(notice.look(at + 30 * 60 * MIN), 0);
});

test('about a child’s safety: only who has the right hears of it', () => {
  const n = [box('c:olu.tos').length, box('c:ada.tos').length];
  const r = report('child');
  assert.equal(notice.look(), 1);
  assert.deepEqual([box('c:olu.tos').length - n[0], box('c:ada.tos').length - n[1]], [1, 0]);
  reports.settle(who, r.id, { result: 'nothing' });
  // One that turns out to be about that comes to them anew.
  const s = report('danger');
  notice.look();
  const m = box('c:olu.tos').length;
  reports.call(who, s.id, 'child');
  assert.equal(notice.look(), 1);
  assert.equal(box('c:olu.tos').length, m + 1);
  reports.settle(who, s.id, { result: 'nothing' });
});

test('an objection is told as well', async () => {
  const a = await acts.act('warned', { whom: { id: 'c:gus', uuid: uuid(4), name: 'Gus Holm' }, rule: 'scam', words: `A word about ${SECRET}`, by: { id: 'c:olu.tos', name: 'Olu Bello' } });
  const p = await acts.act('account_paused', { whom: { id: 'c:gus', uuid: uuid(4), name: 'Gus Holm' }, rule: 'scam', words: `Paused for ${SECRET}`, by: { id: 'c:olu.tos', name: 'Olu Bello' } });
  acts.object({ account: { id: 'c:gus', uuid: uuid(4) } }, p.id, { words: SECRET });
  const n = box('c:ada.tos').length;
  assert.equal(notice.look(Date.now() + 40 * 60 * MIN), 2);
  assert.deepEqual(mine('c:ada.tos', n), ['Somebody waits for our answer | Somebody doesn’t agree with a decision of ours, and waits for an answer. It’s in the admin panel.']);
  assert.ok(a.id);
});

test('who is named and how they can be reached is shown, and nothing of a report is in any notice', () => {
  assert.deepEqual(notice.told(), [{ id: 'c:olu.tos', name: 'Olu Bello', devices: 0, safety: true }, { id: 'c:ada.tos', name: 'Ada Novak', devices: 0, safety: false }, { id: null, name: null, devices: 0, safety: false }]);
  const all = JSON.stringify([...box('c:olu.tos'), ...box('c:ada.tos')]) + fs.readFileSync(path.join(data, 'records/admin/notices.json'), 'utf8');
  for (const s of [SECRET, 'gus', 'Gus', 'ada.tos', 'Intimate', 'intimate', 'child', 'scam', 'Scam', 'R-', 'danger']) assert.ok(!all.includes(s), s);
});
