// What the phones of an organization's people are told (server/org-pushes.js): who hears of a request, an answer and an offer, and
// that nobody else does. Beetle runs beside its stand-ins, and one for Google takes the pushes.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createWorld } from './standins/orgs-world.js';

const sent = [];
const google = http.createServer(async (req, res) => {
  let text = '';
  for await (const part of req) text += part;
  res.setHeader('Content-Type', 'application/json');
  if (req.url === '/token') { res.end(JSON.stringify({ access_token: 'yes', expires_in: 3600 })); return; }
  sent.push(JSON.parse(text).message);
  res.end('{}');
});
await new Promise((r) => { google.listen(0, '127.0.0.1', r); });
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-org-pushes-'));
const key = path.join(dir, 'key.json');
fs.writeFileSync(key, JSON.stringify({ type: 'service_account', project_id: 'test', client_email: 'push@test.example', private_key: crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'pem' }) }));
const w = await createWorld({ env: { BEETLE_FCM_KEY_FILE: key, BEETLE_FCM_TEST_URL: `http://127.0.0.1:${google.address().port}` } });
test.after(async () => { await w.close(); google.close(); fs.rmSync(dir, { recursive: true, force: true }); });
const { ok } = w;
const uuid = (id) => w.accounts.get(id).uuid;
const name = (id) => w.accounts.get(id).display_name;

const SECRET = Buffer.alloc(32, 9);
const people = ['c:dev', 'c:dev.acme', 'c:ana.acme', 'c:ines.acme', 'c:mila.acme', 'c:theo.acme', 'c:rosa', 'c:sam', 'c:lee'];
for (const id of people) await ok(id, 'PUT', `/api/phone/devices/phone-${id.replace(/\W/g, '-')}`, { name: 'Pixel', platform: 'android', push: `token-of-${id}-aaaaaaaaaaaaaaaaaaaaaaaa`, hushes: true, words_key: SECRET.toString('base64url'), can: { notify: true, orgs: id !== 'c:mila.acme' } });
function open(d) {
  const all = Buffer.from(d.words, 'base64');
  const c = crypto.createDecipheriv('aes-256-gcm', SECRET, all.subarray(0, 12));
  c.setAAD(Buffer.from(`${d.for}\norg:${d.what}\n${d.at}`));
  c.setAuthTag(all.subarray(-16));
  return JSON.parse(Buffer.concat([c.update(all.subarray(12, -16)), c.final()]).toString());
}
// The pushes of a kind that came by what `fn` does: who got each, and its words.
async function told(what, fn) {
  sent.length = 0;
  const out = await fn();
  const mine = () => sent.filter((m) => m.data.type === 'org' && m.data.what === what);
  for (let i = 0, had = -1; i < 40 && (had !== mine().length || !had); i += 1) { had = mine().length; await new Promise((r) => { setTimeout(r, 120); }); }
  const got = mine().map((m) => ({ for: m.data.for, open: m.data.open, ...open(m.data) })).sort((a, b) => a.for.localeCompare(b.for));
  for (const m of mine()) assert.equal(m.token, `token-of-${m.data.for}-aaaaaaaaaaaaaaaaaaaaaaaa`);
  return { got, out };
}
const invites = () => ok('c:ana.acme', 'GET', '/api/org/invites');

test('who asks to come in is told to those who may answer, and hears when they are in', async () => {
  const link = (await invites()).links.find((l) => l.ask && l.state === 'on');
  const t = link.url.split('/').pop();
  const { got } = await told('asked', () => ok('c:lee', 'POST', `/api/org-links/${t}/join`, { handle: 'lee', note: 'From the fair' }));
  assert.deepEqual(got.map((g) => g.for), ['c:ana.acme', 'c:dev.acme'], 'its admins');
  assert.deepEqual([got[0].title, got[0].text, got[0].open], [`${name('c:lee')} wants to join Acme`, 'From the fair', '/#/org/invites']);
  const asked = (await invites()).asked.find((a) => a.who.id === 'c:lee');
  const yes = await told('let_in', () => ok('c:ana.acme', 'POST', `/api/org/asked/${asked.id}`, { answer: 'yes' }));
  assert.deepEqual(yes.got, [{ for: 'c:lee', open: '/#/accounts/add', title: 'You’re in Acme', text: 'Open it with c:lee.acme.' }]);
});
test('who asks for a silicon is answered on their phone', async () => {
  const { got, out } = await told('silicon_asked', () => ok('c:theo.acme', 'POST', '/api/org/silicon-requests', { name: 'Fern', about: 'Waters the plants.' }));
  assert.deepEqual(got.map((g) => [g.for, g.title, g.text]), ['c:ana.acme', 'c:dev.acme'].map((x) => [x, `${name('c:theo.acme')} asks for a silicon`, 'Fern: Waters the plants.']));
  const e = (await ok('c:dev.acme', 'GET', '/api/silicon-requests')).items.find((x) => x.id === out.id);
  const no = await told('silicon_answered', () => ok('c:dev.acme', 'POST', `/api/silicon-requests/${out.id}/decline`, { rev: e.rev, reason: 'We have no plants.' }));
  assert.deepEqual(no.got.map((g) => [g.for, g.title, g.text]), [['c:theo.acme', 'You didn’t get Fern', 'We have no plants.']]);
});
test('ownership that is offered is told to who it is offered to, and to nobody else', async () => {
  const { got } = await told('owner_offer', () => ok('c:dev.acme', 'POST', '/api/org/owners', { do: 'offer', person: uuid('c:ana.acme') }));
  assert.deepEqual(got.map((g) => [g.for, g.title, g.open]), [['c:ana.acme', `${name('c:dev.acme')} offers you ownership of Acme`, '/#/org/owners']]);
});
test('a silicon’s link that asks first: who may let guests in hears of it, also for an individual', async () => {
  const share = await ok('c:dev', 'POST', '/api/silicons/scout/share', { action: 'link', ask: true });
  const { got } = await told('asked', () => ok('c:rosa', 'POST', `/api/invites/${share.link.split('/').pop()}/accept`, {}));
  assert.deepEqual(got.map((g) => [g.for, g.title, g.open]), [['c:dev', `${name('c:rosa')} wants to talk to Scout`, '/#/s/scout/settings/who']]);
  const waits = (await ok('c:dev', 'GET', '/api/silicons/scout/share')).asked;
  const yes = await told('let_in', () => ok('c:dev', 'POST', `/api/silicons/scout/share/asked/${waits[0].id}`, { answer: 'yes' }));
  assert.deepEqual(yes.got.map((g) => [g.for, g.title, g.open]), [['c:rosa', 'You can talk to Scout now', '/#/s/scout']]);
});
test('when the organization doesn’t allow an app, their phone is told once, and is sent nothing until it does', async () => {
  const gone = () => sent.filter((m) => m.data.type === 'account.gone').map((m) => [m.data.for, m.data.why]);
  const { id } = await ok('c:theo.acme', 'POST', '/api/org/silicon-requests', { name: 'Maple', about: 'Writes the minutes' });
  sent.length = 0;
  await ok('c:theo.acme', 'POST', '/api/dev/orgs', { blocked: 'ring' });
  for (let i = 0; i < 400 && !gone().length; i += 1) await new Promise((r) => { setTimeout(r, 50); });
  assert.deepEqual(gone(), [['c:theo.acme', 'blocked']]);
  const { got } = await told('silicon_answered', () => ok('c:ana.acme', 'POST', `/api/silicon-requests/${id}/decline`, { reason: 'Not now' }));
  assert.deepEqual(got, []);
  await ok('c:theo.acme', 'POST', '/api/dev/orgs', { blocked: false });
  const again = await ok('c:theo.acme', 'POST', '/api/org/silicon-requests', { name: 'Maple', about: 'Writes the minutes' });
  const yes = await told('silicon_answered', () => ok('c:ana.acme', 'POST', `/api/silicon-requests/${again.id}/decline`, { reason: 'Not now' }));
  assert.deepEqual(yes.got.map((g) => g.for), ['c:theo.acme']);
});
test('somebody signed out by an admin is told on their phone', async () => {
  sent.length = 0;
  await ok('c:dev.acme', 'DELETE', `/api/org/members/${uuid('c:theo.acme')}/sign-ins`);
  for (let i = 0; i < 300 && !sent.some((m) => m.data.type === 'account.gone'); i += 1) await new Promise((r) => { setTimeout(r, 100); });
  assert.deepEqual(sent.filter((m) => m.data.type === 'account.gone').map((m) => m.data), [{ type: 'account.gone', why: 'by_admin', for: 'c:theo.acme' }]);
});
test('the server wrote nothing it wouldn’t want read', () => assert.ok(!/TypeError|ReferenceError|Error:/.test(w.host.output), w.host.output.slice(-2000)));
