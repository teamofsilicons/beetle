// What the team decides in the admin panel (server/admin-decide.js) fits what the person reads (server/trust-words.js), and a
// closed account whose person doesn't agree waits. Run from the project folder: node --test test/admin-decide.test.js
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const data = fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-decide-'));
const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
for (const k of Object.keys(process.env)) if (k.startsWith('BEETLE_')) delete process.env[k];
Object.assign(process.env, { BEETLE_DATA: data, SILICON_HOME: data, BEETLE_DEV: '0', BEETLE_FAKE_OMNI: '1', BEETLE_PUBLIC_URL: 'https://beetle.test', BEETLE_ADMIN_URL: 'https://admin.beetle.test' });
const put = (file, v) => { fs.mkdirSync(path.dirname(path.join(data, file)), { recursive: true }); fs.writeFileSync(path.join(data, file), JSON.stringify(v)); };
const session = (n, id, name) => ({ account: { uuid: uuid(n), id, kind: 'carbon', display_name: name }, mode: 'interface', created_at: new Date().toISOString(), tokens: { apps: {} } });
put('sessions.json', { ['4'.repeat(48)]: session(4, 'c:gus', 'Gus Holm') });
put('records/silicons/flint/spec.json', { version: 1, handle: 'flint', id: 'si:flint', dir: 'homes/c_gus/silicons/flint', uuid: uuid(9), displayName: 'Flint', owner: 'c:gus', ownerUuid: uuid(4), createdAt: new Date().toISOString(), stage: 'setup', desired: 'paused', guests: [], genes: [], isis: [], apps: [] });
const [decide, trusted, acts, trust, reports] = await Promise.all(['admin-decide', 'admin-trust', 'trust-acts', 'trust', 'reports'].map((m) => import(`../server/${m}.js`)));
after(() => fs.rmSync(data, { recursive: true, force: true }));

const me = { uuid: uuid(1), id: 'c:olu.tos', name: 'Olu Bello', role: 'owner', rights: ['safety'] };
const DAY = 86400e3;
const about = (action, more = {}) => decide.shown(decide.prepared(me, { action, home: 'c:gus', ...more }));
const whole = (s, what) => assert.ok(typeof s === 'string' && s.length > 3 && !/[{}]|undefined|null|\[object/.test(s), `${what}: ${s}`);

test('what they see above our words is whole, for every answer that changes it', () => {
  for (const [action, more] of [['trust.warn'], ['trust.pause'], ['trust.close'], ['trust.silicon', { target: 'flint' }], ['trust.link', { target: 'silicon:flint' }]]) {
    const { reads, fields, title, says } = about(action, more);
    for (const s of [title, says]) whole(s, action);
    const pages = reads.of ? Object.values(reads.of) : [reads];
    for (const p of pages) { whole(p.title, action); whole(p.text, action); }
    // A page for each answer there is.
    if (reads.of) assert.deepEqual(Object.keys(reads.of).sort(), fields.find((f) => f.name === reads.by).options.map(([v]) => v).sort(), action);
  }
  assert.match(about('trust.pause').reads.of['7'].text, new RegExp(String(new Date(Date.now() + 7 * DAY).getUTCFullYear())));
});

test('the lines a reporter can read are whole, and those of a group are only for a group', () => {
  const seen = trust.seal('report', { at: Date.now(), by: { id: 'c:gus', name: 'Gus Holm', uuid: uuid(4) }, about: { type: 'person', id: 'c:kit', uuid: uuid(7), name: 'Kit Moore', kind: 'carbon' }, sent: {}, sends: [{ label: 'Who', value: 'Kit Moore', kind: 'person' }] });
  const { report } = reports.send({ req: { headers: {} }, session: session(4, 'c:gus', 'Gus Holm'), body: { kind: 'scam', look: seen, words: 'They write to everybody.' } });
  const { fields } = decide.shown(decide.prepared(me, { action: 'report.settle', report: report.id }));
  const lines = fields[0].options.slice(1);
  for (const [id, text] of lines) whole(text, id);
  assert.ok(!lines.some(([id]) => id.includes('group')));
  assert.match(lines.find(([id]) => id === 'nothing')[1], /Kit Moore|them/);
});

test('a closed account whose person doesn’t agree: nothing goes until we answered, and the lists say so', async () => {
  const run = async (action, value, more = {}) => decide.run(me, decide.prepared(me, { action, home: 'c:gus', value, ...more }));
  assert.match(await run('trust.close', { rule: 'scam', words: 'On 1 January you wrote the same to 400 people.' }), /^Closed\./);
  const gus = { id: 'c:gus', uuid: uuid(4) };
  const day = trusted.stands(gus).until;
  assert.ok(Date.parse(day) > Date.now() + 29 * DAY);
  const [a] = acts.about(gus);
  acts.object({ account: { ...gus, display_name: 'Gus Holm' } }, a.id, { words: 'They had all asked for it.' });
  const now = trusted.stands(gus);
  assert.deepEqual([now.state, now.until, now.waits, now.gone], ['closed', null, true, false]);
  assert.equal(trusted.decision(trusted.everyAct()[0], me).object.by, null, 'it is their own');
  const other = { uuid: uuid(8), id: 'c:hana', why: 'asked', at: new Date().toISOString(), on: new Date(Date.now() + 9 * DAY).toISOString(), silicons: 'keep', tries: 0 };
  put(`trust/leaving/${other.uuid}.json`, other);
  const gone = trusted.leavings({}, me).items.map((l) => [l.id, l.on && Date.parse(l.on) > Date.now()]);
  assert.deepEqual(gone.find(([id]) => id === 'c:gus'), ['c:gus', null], JSON.stringify(gone));
  assert.throws(() => decide.prepared(me, { action: 'trust.lift', home: 'c:gus', target: a.id }), { code: 'objected' });
  await run('trust.answer', { kept: 'yes', words: 'We looked again, and it stays: nobody had asked for it.' }, { target: a.id });
  assert.ok(Date.parse(trusted.stands(gus).until) >= Date.parse(day), 'never sooner than before');
  assert.match(decide.prepared(me, { action: 'trust.lift', home: 'c:gus', target: a.id }).says, /nothing of theirs is deleted/);
});
