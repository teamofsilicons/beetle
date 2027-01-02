// Links that let people in: into an organization, and to one silicon (docs/organizations.md, 4.7, 4.8 and 4.13). What a link does is
// done with its maker's sign-in, so it stops with them; one that asks first waits for somebody's yes.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { createWorld } from './standins/orgs-world.js';

const w = await createWorld();
test.after(() => w.close());
const { ok } = w;
const uuid = (id) => w.accounts.get(id).uuid;
const team = (name) => [...w.orgs.get('acme').teams.values()].find((t) => t.name === name).id;
const no = async (who, method, route, body, status, code) => { const r = await w.as(who, method, route, body); assert.equal(r.status, status, `${method} ${route} as ${who}: ${JSON.stringify(r.body).slice(0, 300)}`); if (code) assert.equal(r.body.error.code, code); return r.body.error; };
const tokenOf = (link) => link.url.split('/').pop();
const links = async () => (await ok('c:dev.acme', 'GET', '/api/org/invites')).links;
// People who come for the first time, signed in as a browser does it.
async function person(name) {
  const a = w.accounts.add({ id: `c:${name}`, kind: 'carbon', display_name: name[0].toUpperCase() + name.slice(1), timezone: 'Europe/Lisbon' });
  const { cookie } = await w.signIn(a.id);
  return { id: a.id, uuid: a.uuid, cookie, ask: async (...x) => w.with(cookie, ...x), ok: async (...x) => { const r = await w.with(cookie, ...x); assert.ok(r.status < 300, `${x.slice(0, 2).join(' ')}: ${r.status} ${JSON.stringify(r.body).slice(0, 300)}`); return r.body; } };
}

test('who has a link sees where it goes, signed in or not, and comes in with the name they choose', async () => {
  const link = (await links()).find((l) => l.state === 'on' && !l.ask);
  const t = tokenOf(link);
  const open = (await w.as(null, 'GET', `/api/org-links/${t}`)).body;
  assert.deepEqual([open.org.name, open.by.name, open.teams, open.ask, open.me], ['Acme', 'Dev Marlow', ['Design'], false, null]);
  const bea = await person('bea');
  assert.deepEqual((await bea.ok('GET', '/api/me')).start, 'choose');
  assert.deepEqual((({ state, handle }) => [state, handle])((await bea.ok('GET', `/api/org-links/${t}`)).me), ['new', 'bea']);
  assert.equal((await bea.ok('GET', `/api/org-links/${t}/handle?handle=ana`)).available, false);
  assert.equal((await bea.ask('POST', `/api/org-links/${t}/join`, { handle: 'ana' })).body.error.code, 'handle_taken');
  const got = await bea.ok('POST', `/api/org-links/${t}/join`, { handle: 'bea' });
  assert.deepEqual([got.state, got.work_account.id, got.next], ['in', 'c:bea.acme', '/auth/start?add=1&want=c%3Abea.acme']);
  assert.equal((await bea.ask('POST', `/api/org-links/${t}/join`, { handle: 'bea2' })).body.error.code, 'already_member');
  assert.equal((await bea.ok('GET', `/api/org-links/${t}`)).me.state, 'member');
  assert.equal((await bea.ok('GET', '/api/me')).start, null);
  assert.equal((await links()).find((l) => l.id === link.id).used, link.used + 1);
  assert.deepEqual((await ok('c:ana.acme', 'GET', `/api/org/members/${got.work_account.uuid}`)).teams.map((x) => x.name), ['Design']);
  const line = (await ok('c:ana.acme', 'GET', `/api/org/log?person=${got.work_account.uuid}`)).items.find((e) => e.what === 'link.joined');
  assert.equal(line.text, 'Bea came in by Dev Marlow’s link.');
  await no('c:lee.globex', 'GET', '/api/org', undefined, 401);
  await no('c:dev.globex', 'POST', `/api/org-links/${t}/join`, { handle: 'dev2' }, 403, 'individual_only');
});
test('one that asks first waits for a yes, and can be taken back', async () => {
  const t = tokenOf((await links()).find((l) => l.ask && l.state === 'on'));
  const cleo = await person('cleo');
  assert.deepEqual(await cleo.ok('POST', `/api/org-links/${t}/join`, { handle: 'cleo', note: 'It’s\nme' }), { state: 'asked' });
  assert.equal((await cleo.ok('GET', `/api/org-links/${t}`)).me.state, 'asked');
  await cleo.ok('DELETE', `/api/org-links/${t}/join`);
  assert.equal((await cleo.ok('GET', `/api/org-links/${t}`)).me.state, 'new');
  await cleo.ok('POST', `/api/org-links/${t}/join`, { handle: 'cleo', note: 'It’s\nme' });
  const one = (await ok('c:ana.acme', 'GET', '/api/org/invites')).asked.find((a) => a.who.id === 'c:cleo');
  assert.equal(one.note, 'It’s me');
  await no('c:theo.acme', 'POST', `/api/org/asked/${one.id}`, { answer: 'yes' }, 403, 'no_right');
  await no('c:ana.acme', 'POST', `/api/org/asked/${one.id}`, { answer: 'maybe' }, 400);
  assert.deepEqual(await ok('c:ana.acme', 'POST', `/api/org/asked/${one.id}`, { answer: 'yes' }), { ok: true, joined: true });
  await no('c:dev.acme', 'POST', `/api/org/asked/${one.id}`, { answer: 'no' }, 404);
  assert.ok((await ok('c:ana.acme', 'GET', '/api/org/members')).members.some((m) => m.id === 'c:cleo.acme'));
  const rosa = (await ok('c:ana.acme', 'GET', '/api/org/invites')).asked.find((a) => a.who.id === 'c:rosa');
  assert.deepEqual(await ok('c:dev.acme', 'POST', `/api/org/asked/${rosa.id}`, { answer: 'no' }), { ok: true, joined: false });
});
test('who isn’t let in learns that it was a no, and nothing else, until they close it', async () => {
  const link = await ok('c:dev.acme', 'POST', '/api/org/links', { ask: true });
  const at = `/api/org-links/${tokenOf(link)}`;
  const pia = await person('pia');
  const state = async () => (await pia.ok('GET', at)).me.state;
  const ask = () => pia.ok('POST', `${at}/join`, { handle: 'pia' });
  const waits = async () => (await ok('c:ana.acme', 'GET', '/api/org/invites')).asked.find((a) => a.who.id === 'c:pia');
  const say = async (answer) => ok('c:ana.acme', 'POST', `/api/org/asked/${(await waits()).id}`, { answer });
  // Taken back by themself: no no.
  await ask();
  await pia.ok('DELETE', `${at}/join`);
  assert.equal(await state(), 'new');
  await ask();
  await say('no');
  const got = await pia.ok('GET', at);
  assert.equal(got.me.state, 'no');
  assert.ok(!/Ana|c:ana/.test(JSON.stringify(got)), 'not who said it');
  assert.equal(await state(), 'no', 'still there after it was read');
  assert.equal((await (await person('ned')).ok('GET', at)).me.state, 'new', 'nobody else');
  // Asked again: they wait again. And another no, which they find although the link was switched off, until they close it.
  await ask();
  assert.equal(await state(), 'asked');
  await say('no');
  await ok('c:dev.acme', 'PATCH', `/api/org/links/${link.id}`, { off: true });
  assert.equal(await state(), 'no');
  assert.equal((await pia.ask('POST', `${at}/join`, { handle: 'pia' })).body.error.code, 'link_over');
  assert.equal((await w.as(null, 'GET', at)).status, 410);
  await pia.ok('DELETE', `${at}/join`);
  assert.equal((await pia.ask('GET', at)).body.error.code, 'link_over');
  // Nobody answered and the link ended: that isn't a no.
  await ok('c:dev.acme', 'PATCH', `/api/org/links/${link.id}`, { off: false });
  await ask();
  await ok('c:dev.acme', 'PATCH', `/api/org/links/${link.id}`, { off: true });
  assert.equal((await pia.ask('GET', at)).body.error.code, 'link_over');
});
test('the last place is given once', async () => {
  const link = await ok('c:dev.acme', 'POST', '/api/org/links', { max: 1 });
  const two = await Promise.all(['fay', 'gus'].map(person));
  const got = await Promise.all(two.map((p) => p.ask('POST', `/api/org-links/${tokenOf(link)}/join`, { handle: p.id.slice(2) })));
  assert.deepEqual(got.map((r) => r.status).sort(), [200, 410]);
  assert.deepEqual((({ state, why }) => [state, why])((await links()).find((l) => l.id === link.id)), ['over', 'used_up']);
});
test('a link is switched off, made new, and ends within 90 days', async () => {
  await no('c:dev.acme', 'POST', '/api/org/links', { ends_at: new Date(Date.now() + 200 * 86400000).toISOString() }, 400);
  await no('c:dev.acme', 'POST', '/api/org/links', { teams: ['t_nowhere'] }, 404);
  await no('c:theo.acme', 'POST', '/api/org/links', {}, 403, 'no_right');
  await no('c:ines.acme', 'POST', '/api/org/links', { teams: [team('Design')] }, 403, 'no_right');
  const link = await ok('c:ines.acme', 'POST', '/api/org/links', { teams: [team('Support')], ask: true, max: 5 });
  assert.deepEqual([link.state, link.ask, link.max, link.teams[0].name, Math.round((Date.parse(link.ends_at) - Date.now()) / 86400000)], ['on', true, 5, 'Support', 7]);
  assert.equal((await ok('c:ines.acme', 'PATCH', `/api/org/links/${link.id}`, { off: true })).state, 'off');
  assert.equal((await w.as(null, 'GET', `/api/org-links/${tokenOf(link)}`)).status, 410);
  const next = await ok('c:ana.acme', 'PATCH', `/api/org/links/${link.id}`, { renew: true });
  assert.deepEqual([next.state, next.by.id, next.used, next.url === link.url], ['on', 'c:ana.acme', 0, false]);
  assert.equal((await w.as(null, 'GET', `/api/org-links/${tokenOf(link)}`)).status, 410, 'the old address stays shut');
  await no('c:ines.acme', 'PATCH', `/api/org/links/${next.id}`, { off: true }, 403, 'no_right');
});
test('a link does nothing its maker couldn’t', async () => {
  const mine = await ok('c:ana.acme', 'POST', '/api/org/links', {});
  await ok('c:dev.acme', 'PATCH', `/api/org/members/${uuid('c:ana.acme')}`, { admin: false });
  assert.equal((await w.as(null, 'GET', `/api/org-links/${tokenOf(mine)}`)).status, 410, 'who made it may invite nobody now');
  await ok('c:dev.acme', 'PATCH', `/api/org/members/${uuid('c:ana.acme')}`, { admin: true, manage_admins: true });
  assert.equal((await w.as(null, 'GET', `/api/org-links/${tokenOf(mine)}`)).status, 200);
  // Its maker is signed in nowhere: people wait for somebody's yes.
  await ok('c:dev.acme', 'DELETE', `/api/org/members/${uuid('c:ana.acme')}/sign-ins`);
  assert.deepEqual((({ state, why }) => [state, why])((await links()).find((l) => l.id === mine.id)), ['by_hand', 'maker_signed_out']);
  const hal = await person('hal');
  assert.deepEqual(await hal.ok('POST', `/api/org-links/${tokenOf(mine)}/join`, { handle: 'hal' }), { state: 'asked' });
  // Their maker leaves the organization: it ends.
  await ok('c:dev.acme', 'DELETE', `/api/org/members/${uuid('c:ana.acme')}`);
  assert.equal((await w.as(null, 'GET', `/api/org-links/${tokenOf(mine)}`)).status, 410);
});
test('the tokens are kept where nobody else reads them, and no list shows one to a member', async () => {
  const f = path.join(w.data, 'org-links.json');
  assert.equal(fs.statSync(f).mode & 0o777, 0o600);
  await no('c:theo.acme', 'GET', '/api/org/invites', undefined, 403, 'no_right');
});

// ---------- to one silicon ----------

test('a link to one silicon asks first, ends and is for so many people', async () => {
  const at = '/api/silicons/quill.acme/share';
  const share = await ok('c:mila.acme', 'GET', at);
  const t = share.link.split('/').pop();
  const ivy = await person('ivy');
  const info = await ivy.ok('GET', `/api/invites/${t}`);
  assert.deepEqual([info.silicon.name, info.org.name, info.ask, info.me.state], ['Quill', 'Acme', true, 'new']);
  assert.equal((await ivy.ok('POST', `/api/invites/${t}/accept`, { note: 'Hello' })).state, 'asked');
  assert.equal((await ivy.ok('GET', `/api/invites/${t}`)).me.state, 'asked');
  assert.equal((await ivy.ask('GET', '/api/silicons/quill.acme')).status, 403, 'not before the yes');
  const waits = (await ok('c:mila.acme', 'GET', at)).asked;
  assert.deepEqual(waits.map((a) => [a.who.id, a.note]), [['c:ivy', 'Hello']]);
  const after = await ok('c:mila.acme', 'POST', `${at}/asked/${waits[0].id}`, { answer: 'yes' });
  assert.ok(after.guests.some((g) => g.id === 'c:ivy') && !after.asked.length);
  assert.equal((await ivy.ok('GET', '/api/silicons/quill.acme')).role, 'guest');
  assert.equal((await ivy.ok('GET', '/api/me')).start, 'later', 'asked once they want a silicon of their own');
  // Without asking, for one more.
  const open = await ok('c:mila.acme', 'POST', at, { action: 'link', ask: false, max: after.invites[0].used + 1 });
  assert.deepEqual([open.invites[0].ask, open.invites[0].state], [false, 'on']);
  const [jon, kai] = await Promise.all(['jon', 'kai'].map(person));
  assert.equal((await jon.ok('POST', `/api/invites/${t}/accept`, {})).role, 'guest');
  assert.deepEqual((await kai.ask('POST', `/api/invites/${t}/accept`, {})).body.error.code, 'link_over');
  assert.equal((await ok('c:mila.acme', 'POST', at, { action: 'link', off: true })).invites[0].state, 'off');
  // A no, and the link taken away: both are in the organization's log too.
  const asks = await ok('c:mila.acme', 'POST', at, { action: 'link', off: false, ask: true, max: null });
  const lou = await person('lou');
  await lou.ok('POST', `/api/invites/${asks.link.split('/').pop()}/accept`, {});
  const wait = (await ok('c:mila.acme', 'GET', at)).asked[0];
  await ok('c:mila.acme', 'POST', `${at}/asked/${wait.id}`, { answer: 'no' });
  assert.equal((await lou.ask('GET', '/api/silicons/quill.acme')).status, 403);
  const lous = `/api/invites/${asks.link.split('/').pop()}`;
  const told = await lou.ok('GET', lous);
  assert.deepEqual(told.me, { id: 'c:lou', role: null, state: 'no' });
  await ok('c:mila.acme', 'POST', at, { action: 'link', off: true });
  assert.equal((await lou.ok('GET', lous)).me.state, 'no', 'also when the link is switched off');
  assert.equal((await lou.ask('POST', `${lous}/accept`, {})).body.error.code, 'link_over');
  await ok('c:mila.acme', 'POST', at, { action: 'link', off: false });
  await lou.ok('DELETE', `${lous}/accept`);
  assert.equal((await lou.ok('GET', lous)).me.state, 'new', 'closed');
  await lou.ok('POST', `${lous}/accept`, {});
  await lou.ok('DELETE', `${lous}/accept`);
  assert.equal((await lou.ok('GET', lous)).me.state, 'new', 'taken back by themself is no no');
  assert.ok(!(await ok('c:mila.acme', 'GET', at)).asked.length);
  await ok('c:mila.acme', 'DELETE', `${at}/invites/${asks.invites[0].id}`);
  const text = (await ok('c:dev.acme', 'GET', '/api/org/log')).items.map((e) => e.text);
  for (const line of ['Jon came in by Mila Novak’s link, to Quill.', 'Mila Novak said no to Lou, who asked to talk to Quill.', 'Mila Novak removed a link that lets people in to Quill.']) assert.ok(text.includes(line), `${line}\n${text.slice(0, 8).join('\n')}`);
});
test('who may let guests in is the organization’s choice', async () => {
  const at = '/api/silicons/pebble.acme/share';
  await no('c:theo.acme', 'POST', at, { action: 'invite', carbon: 'c:kai' }, 403);
  await ok('c:dev.acme', 'PATCH', '/api/org/settings', { guests: 'everyone' });
  assert.equal((await ok('c:theo.acme', 'POST', at, { action: 'invite', carbon: 'c:kai' })).guest.id, 'c:kai');
  await ok('c:dev.acme', 'PATCH', '/api/org/settings', { guests: 'admins' });
  await no('c:mila.acme', 'POST', '/api/silicons/quill.acme/share', { action: 'invite', carbon: 'c:lee' }, 403, 'no_right');
  await no('c:theo.acme', 'GET', at, undefined, 403);
});
test('guessing links is stopped', async () => {
  const from = { 'x-real-ip': '203.0.113.9' };
  let last;
  for (let i = 0; i < 31; i += 1) last = await w.as(null, 'GET', `/api/org-links/${String(i).padStart(40, '0')}`, undefined, from);
  assert.equal(last.status, 429);
  assert.equal((await w.as(null, 'GET', `/api/org-links/${'0'.repeat(40)}`)).status, 410, 'from there alone');
});
test('the server wrote nothing it wouldn’t want read', () => assert.ok(!/TypeError|ReferenceError|Error:/.test(w.host.output), w.host.output.slice(-2000)));
