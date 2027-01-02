// Somebody in an organization turns out to be under 18 (server/org-forget.js, docs/trust.md). Everybody else who leaves stays in the
// organization's log and activity for as long as those are kept; of them nothing stays, in no file, and the log goes on without them.
// Mila Novak made a silicon, let a guest in, has a right, asked for things and was named by others. Sam Okoye is a guest.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { createWorld } from './standins/orgs-world.js';

const w = await createWorld();
test.after(() => w.close());
const { ok, as } = w;
const MILA = 'c:mila.acme'; const SAM = 'c:sam'; const OWNER = 'c:dev.acme'; const ADMIN = 'c:ana.acme';
const uuids = Object.fromEntries([MILA, SAM, 'c:noor'].map((id) => [id, w.accounts.get(id).uuid]));          // she is taken out of the stand-in too
const uuid = (id) => uuids[id];
const files = () => fs.readdirSync(w.data, { recursive: true }).filter((f) => fs.statSync(path.join(w.data, f)).isFile());
const naming = (...words) => files().filter((f) => words.some((x) => f.includes(x) || fs.readFileSync(path.join(w.data, f), 'utf8').includes(x)));
const ours = (f) => /^(org-|orgs\/|invites|ended|silicon-requests|records\/silicons|people)/.test(f);
const log = async () => (await ok(OWNER, 'GET', '/api/org/log?limit=200')).items;

// Turned away with things here, whose day is today. Beetle looks for that as it starts again, and when the next one is turned away.
async function goes(...people) {
  for (const who of people) await ok(who, 'POST', '/api/dev/trust', { to: 'away-with-things' });
  await w.host.stop();
  for (const who of people) { const f = path.join(w.data, 'trust', 'leaving', `${uuid(who)}.json`); fs.writeFileSync(f, JSON.stringify({ ...JSON.parse(fs.readFileSync(f, 'utf8')), on: new Date(Date.now() - 1000).toISOString() })); }
  await w.host.start();
  await ok('c:noor', 'POST', '/api/dev/trust', { to: 'new' });
  await as('c:noor', 'POST', '/api/trust/age', { birth: `${new Date().getFullYear() - 16}-01-01` });
  for (const end = Date.now() + 30000; people.some((who) => fs.existsSync(path.join(w.data, 'trust', 'leaving', `${uuid(who)}.json`)));) { assert.ok(Date.now() < end, `still there\n${w.host.output.slice(-1500)}`); await new Promise((r) => { setTimeout(r, 50); }); }
}

test('before: they are in it in many places', async () => {
  await ok(MILA, 'GET', '/api/rail');
  await ok(ADMIN, 'PATCH', '/api/org/settings', { rights: { usage: { teams: [], people: [uuid(MILA)] } } });
  await ok(ADMIN, 'PUT', `/api/org/members/${uuid(MILA)}/silicons/atlas.acme`);
  await ok(MILA, 'POST', '/api/org/silicon-requests', { name: 'Heron', about: 'Reads the news.' }).catch(() => null);         // she may make them herself: refused is fine
  // Sam asked twice and wasn't let in: to the organization, and to one silicon.
  const link = await ok(OWNER, 'POST', '/api/org/links', { ask: true });
  await ok(SAM, 'POST', `/api/org-links/${link.url.split('/').pop()}/join`, { handle: 'sam' });
  await ok(OWNER, 'POST', `/api/org/asked/${(await ok(OWNER, 'GET', '/api/org/invites')).asked.find((a) => a.who.id === SAM).id}`, { answer: 'no' });
  const share = await ok(OWNER, 'POST', '/api/silicons/atlas.acme/share', { action: 'link', ask: true });
  await ok(SAM, 'POST', `/api/invites/${share.link.split('/').pop()}/accept`, {});
  await ok(OWNER, 'POST', `/api/silicons/atlas.acme/share/asked/${(await ok(OWNER, 'GET', '/api/silicons/atlas.acme/share')).asked.find((a) => a.who.id === SAM).id}`, { answer: 'no' });
  for (const f of ['org-links.json', 'invites.json']) assert.ok(JSON.parse(fs.readFileSync(path.join(w.data, f), 'utf8')).no.length, f);
  const { items } = await ok(ADMIN, 'GET', `/api/org/members/${uuid(MILA)}/sign-ins`);
  assert.ok(items.length);
  await new Promise((r) => { setTimeout(r, 600); });                          // the copies are written a moment later
  const had = naming('Mila Novak', MILA, uuid(MILA)).filter(ours);
  for (const part of [/^org-activity\//, /^org-log\//, /^org-copies/, /^orgs\//, /^invites/, /quill\.acme\/spec/, /ledger\.acme\/spec/]) assert.ok(had.some((f) => part.test(f)), `${part} in ${had.join(', ')}`);
  assert.ok((await log()).some((e) => /^Mila Novak made Quill/.test(e.text)));
  assert.ok((await log()).some((e) => /Sam Okoye/.test(e.text)));
});
test('after: nowhere, and the organization’s own things are as they were', async () => {
  const before = (await log()).filter((e) => e.from === 'beetle');
  const silicons = (await ok(OWNER, 'GET', '/api/org/silicons')).silicons.map((s) => s.handle).sort();
  await goes(MILA, SAM);
  // Silicon Organizations still has her on its list, and what it says is copied. Taken out there too, she isn't kept as somebody who left.
  await ok(OWNER, 'POST', '/api/org/teams', { name: 'Shop' });
  assert.ok((await ok(OWNER, 'GET', '/api/org/members')).members.some((m) => m.id === MILA));
  await ok(OWNER, 'DELETE', `/api/org/members/${uuid(MILA)}`);
  await ok(OWNER, 'GET', '/api/org/members');
  const after = await log();
  const own = after.filter((e) => e.from === 'beetle');
  for (const e of before) { const now = own.find((x) => x.id === e.id); assert.ok(now, e.text); if (!/Mila|Sam/.test(e.text)) assert.equal(now.text, e.text); }
  const text = (re) => own.map((e) => e.text).find((t) => re.test(t));
  assert.ok(text(/^Somebody made Quill in Dev Marlow’s name\.$/), own.map((e) => e.text).join('\n'));
  assert.ok(text(/^Somebody came in by somebody’s link, to Quill\.$/), own.map((e) => e.text).join('\n'));
  assert.ok(text(/^Ana Ruiz let somebody use Atlas\.$/));
  assert.ok(!after.some((e) => /Mila|Sam Okoye/.test(JSON.stringify(e))), 'nor in what Organizations noted');
  assert.deepEqual((await ok(OWNER, 'GET', '/api/org/silicons')).silicons.map((s) => s.handle).sort(), silicons);
  await new Promise((r) => { setTimeout(r, 600); });                          // what is written a moment later
  await w.host.stop();                                                       // and what is written as it stops
  for (const words of [['Mila Novak', MILA, uuid(MILA)], ['Sam Okoye', `${SAM}"`, uuid(SAM)]]) assert.deepEqual(naming(...words), [], words[0]);
  await w.host.start();
  assert.equal((await ok(OWNER, 'GET', '/api/silicons/quill.acme')).handle, 'quill.acme');
  assert.ok((await ok(OWNER, 'GET', '/api/org/activity')).people.length, 'the others’ activity is there');
  assert.ok(!(await ok(OWNER, 'GET', '/api/org/activity')).people.some((p) => p.uuid === uuid(MILA)));
});
test('the server wrote nothing it wouldn’t want read', () => assert.ok(!/TypeError|ReferenceError|Error:|not all gone/.test(w.host.output), w.host.output.slice(-2000)));
