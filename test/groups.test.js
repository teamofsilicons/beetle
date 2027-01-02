// Groups, through Beetle's own routes, with stand-ins of Silicon DM and Briefcase: how many people are in one,
// what each of them may do, its link and who asks to come in, and files sent before somebody joined.
import { test, before, after, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createDm } from './standins/dm.js';
import { start, TOKENS, png } from './standins/services.js';

const data = fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-groups-'));
const drive = path.join(data, 'drive');
const G = 'g:crew';
const HERE = `/api/chats/${encodeURIComponent(G)}`;
const DEV = { id: 'c:dev', uuid: '00000000-0000-4000-8000-000000000000', display_name: 'Dev' };
const dm = createDm({ me: DEV });
const sids = {};
let beetle, services, media, late, groups, auth;

const dmServer = http.createServer(async (req, res) => {
  let raw = '';
  for await (const c of req) raw += c;
  const u = new URL(req.url, 'http://x');
  const got = await dm.answer(req.method, u.pathname, u.searchParams, raw ? JSON.parse(raw) : null, req.headers);
  res.writeHead(got.status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(got.body));
});

before(async () => {
  fs.mkdirSync(drive);
  services = await start({ dir: drive });
  dmServer.listen(0, '127.0.0.1');
  await once(dmServer, 'listening');
  const url = `http://127.0.0.1:${dmServer.address().port}`;
  Object.assign(process.env, {
    BEETLE_DATA: data, SILICON_HOME: data, BEETLE_DEV: '0', BEETLE_ISOLATE: '0', BEETLE_FAKE_OMNI: '1', BEETLE_PUBLIC_URL: 'https://beetle.test',
    BEETLE_BIND: '127.0.0.1', BEETLE_PORT: '0', BEETLE_OWNERS: 'c:owner', DM_API_URL: url, DM_URL: url, BRIEFCASE_API_URL: services.urls.briefcase,
  });
  delete process.env.BRIEFCASE_WEB_URL;
  const sessions = {};
  const names = { dev: 'Dev', ana: 'Ana Ruiz', bo: 'Bo Chen', cy: 'Cy Lindt', zed: 'Zed Moor', hal: 'Hal' };
  for (const [i, who] of Object.keys(names).entries()) {
    const account = who === 'dev' ? DEV : dm.account({ id: `c:${who}`, display_name: names[who] });
    dm.tokens.set(who, account.id);
    if (who !== 'dev') services.state.people.set(`briefcase-${who}`, account.id);
    sids[who] = String(i).repeat(48);
    if (who === 'hal') continue;                       // Hal has never been here
    sessions[sids[who]] = { mode: 'interface', account: { id: account.id, uuid: account.uuid, display_name: names[who], kind: 'carbon' },
      tokens: { apps: { dm: { access_token: who }, briefcase: { access_token: who === 'dev' ? TOKENS.briefcase : `briefcase-${who}` } }, refreshed_at: Date.now() } };
  }
  dm.account({ id: 'si:nova', display_name: 'Nova' });
  fs.writeFileSync(path.join(data, 'sessions.json'), JSON.stringify(sessions));
  const capture = mock.method(http, 'createServer');
  await import('../server/index.js');
  beetle = capture.mock.calls[0].result;
  capture.mock.restore();
  if (!beetle.listening) await once(beetle, 'listening');
  media = await import('../server/media.js');
  late = await import('../server/latecomers.js');
  groups = await import('../server/groups.js');
  auth = await import('../server/auth.js');
});
after(async () => {
  dm.stop();
  beetle?.closeAllConnections?.();
  beetle?.close();
  dmServer.closeAllConnections();
  dmServer.close();
  await services?.close();
  (await import('../server/sandbox.js')).stopAll();
  fs.rmSync(data, { recursive: true, force: true });
});
beforeEach(() => {
  dm.convs.delete(G);
  dm.can = {};
  dm.fail = null;
  dm.group(G, 'Crew', ['c:ana', 'si:nova'], ['c:dev']);
  fs.rmSync(path.join(data, 'group-links.json'), { force: true });
  late?.forgetForTests();
  groups?.forgetForTests();
});

async function as(who, method, route, body, headers = {}) {
  const raw = body instanceof Buffer;
  const r = await fetch(`http://127.0.0.1:${beetle.address().port}${route}`, {
    method, headers: { ...(who ? { cookie: `beetle_sid=${sids[who]}` } : {}), ...(body === undefined || raw ? {} : { 'Content-Type': 'application/json' }), ...headers },
    ...(body === undefined ? {} : { body: raw ? body : JSON.stringify(body) }),
  });
  const text = await r.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* a file */ }
  return { status: r.status, ...(json && typeof json === 'object' ? json : { text }), code: json?.error?.code ?? json?.code };
}
const ids = (list) => list.map((m) => m.id).sort();

// ---------- the number ----------

test('people who were invited, or whose account is gone, are not counted, and silicons are counted apart', async () => {
  dm.account({ id: 'c:old', display_name: 'Old' });
  dm.join(G, 'c:old');
  await as('dev', 'POST', `${HERE}/members`, { members: ['c:bo', 'c:cy'] });
  for (const who of ['dev', 'ana']) {
    const info = await as(who, 'GET', HERE);
    assert.deepEqual(info.count, { all: 4, people: 3, silicons: 1 }, who);
    assert.deepEqual(ids(info.members), ['c:ana', 'c:dev', 'c:old', 'si:nova']);
  }
  assert.deepEqual(ids((await as('dev', 'GET', HERE)).invited), ['c:bo', 'c:cy']);
  assert.deepEqual((await as('ana', 'GET', HERE)).invited, [], 'only an owner sees who is invited');
  dm.gone('c:old');
  assert.equal((await as('ana', 'GET', HERE)).count.all, 3);
  await as('bo', 'POST', `/api/chat-invitations/group/${encodeURIComponent(G)}/accept`, {});
  assert.deepEqual((await as('bo', 'GET', HERE)).count, { all: 4, people: 3, silicons: 1 });
});

test('a deleted account in a plain chat of several, and one from before Silicon Accounts, are not counted', async () => {
  const { countOf } = await import('../server/group-people.js');
  const members = [{ id: 'c:a', uuid: '1' }, { id: 'c:a', uuid: '1' }, { id: 'c:b', deleted: true }, { id: 'c:c', legacy: true }, { id: 'c:d', pending: true }, { id: 'si:n', kind: 'silicon' }];
  assert.deepEqual(countOf(members), { all: 2, people: 1, silicons: 1 });
});

test('an app from before finds who was invited where it looks for them, and Windows, which counted them, does not', async () => {
  await as('dev', 'POST', `${HERE}/members`, { id: 'c:bo' });
  const of = async (agent) => (await as('dev', 'GET', HERE, undefined, { 'user-agent': agent })).members;
  assert.deepEqual((await of('BeetleMac/1.3.0')).filter((m) => m.pending).map((m) => m.id), ['c:bo']);
  for (const agent of ['BeetleWindows/1.3.0', 'Mozilla/5.0']) assert.equal((await of(agent)).some((m) => m.pending), false, agent);
});

// ---------- its settings ----------

test('a name, a description and who may do what are changed one at a time, and nothing else moves', async () => {
  let g = await as('dev', 'PATCH', HERE, { description: '  Ship it.  ' });
  assert.equal(g.description, 'Ship it.');
  g = await as('dev', 'PATCH', HERE, { title: 'Crew\n two' });
  assert.deepEqual([g.title, g.description], ['Crew two', 'Ship it.']);
  g = await as('dev', 'PATCH', HERE, { permissions: { invite: 'owners' } });
  assert.deepEqual(g.permissions, { name: 'everyone', description: 'everyone', picture: 'everyone', invite: 'owners' });
  assert.deepEqual([g.title, g.description], ['Crew two', 'Ship it.']);
  for (const body of [{}, { title: ' ' }, { description: 'x'.repeat(4001) }, { permissions: { leave: 'everyone' } }, { permissions: {} }]) assert.equal((await as('dev', 'PATCH', HERE, body)).status, 400);
});

test('somebody changing the group at the same moment loses nothing', async () => {
  const answer = dm.answer;
  let once1 = true;
  dm.answer = async (method, p, q, body, headers) => {
    if (method === 'PATCH' && once1) { once1 = false; const g = dm.convs.get(G).group; g.description = 'Written meanwhile'; g.version += 1; }
    return answer(method, p, q, body, headers);
  };
  try {
    const g = await as('dev', 'PATCH', HERE, { title: 'Crew three' });
    assert.deepEqual([g.title, g.description], ['Crew three', 'Written meanwhile']);
  } finally { dm.answer = answer; }
});

test('people see only what their role lets them do, and the server holds them to it', async () => {
  const may = async (who) => (await as(who, 'GET', HERE)).may;
  assert.deepEqual(await may('dev'), { name: true, description: true, picture: true, invite: true, manage: true, leave: true, heir: true, end: false });
  assert.deepEqual(await may('ana'), { name: true, description: true, picture: true, invite: true, manage: false, leave: true, end: false });
  await as('dev', 'PATCH', HERE, { permissions: { name: 'owners', invite: 'owners' } });
  assert.deepEqual(await may('ana'), { name: false, description: true, picture: true, invite: false, manage: false, leave: true, end: false });
  for (const [method, route, body] of [['PATCH', HERE, { title: 'Mine' }], ['PATCH', HERE, { permissions: { name: 'everyone' } }], ['POST', `${HERE}/members`, { id: 'c:bo' }], ['DELETE', `${HERE}/members/si%3Anova`], ['PUT', `${HERE}/owners/c%3Aana`], ['GET', `${HERE}/link`], ['POST', `${HERE}/link`, {}]]) assert.equal((await as('ana', method, route, body)).status, 403, `${method} ${route}`);
  for (const route of [HERE, `${HERE}/here`, `${HERE}/link`]) assert.ok([403, 404].includes((await as('zed', 'GET', route)).status), route);
});

test('who looks after a silicon that owns the group manages it', async () => {
  dm.accounts.get('si:nova').custodian = 'c:ana';
  dm.convs.get(G).group.owners = ['si:nova'];
  try {
    const info = await as('ana', 'GET', HERE);
    assert.equal(info.may.manage, true);
    assert.equal(info.me.owner, false);
    assert.equal((await as('dev', 'GET', HERE)).may.manage, false);
    assert.equal((await as('ana', 'PUT', `${HERE}/owners/c%3Aana`)).me.owner, true);
  } finally { delete dm.accounts.get('si:nova').custodian; }
});

test('owners are made and unmade, and the only one hands the group on as they leave', async () => {
  let g = await as('dev', 'PUT', `${HERE}/owners/c%3Aana`);
  assert.deepEqual(ids(g.members.filter((m) => m.owner)), ['c:ana', 'c:dev']);
  assert.equal(g.may.heir, undefined, 'another one is there');
  g = await as('dev', 'DELETE', `${HERE}/owners/c%3Aana`);
  assert.deepEqual(ids(g.members.filter((m) => m.owner)), ['c:dev']);
  const no = await as('dev', 'POST', `${HERE}/leave`, {});
  assert.equal(no.code, 'last_owner');
  assert.deepEqual(await as('dev', 'POST', `${HERE}/leave`, { owner: 'c:ana' }), { status: 200, left: true, code: undefined });
  assert.equal((await as('ana', 'GET', HERE)).me.owner, true);
  assert.equal((await as('dev', 'GET', HERE)).status, 404);
});

test('a group is deleted only by an owner in it, and only where Silicon DM lets the last one leave', async () => {
  assert.equal((await as('dev', 'DELETE', HERE)).code, 'cannot_end');
  assert.equal(dm.convs.get(G).people.length, 3, 'nobody was taken out');
  dm.can = { groups: { last_member_may_leave: true } };
  groups.forgetForTests();
  await as('dev', 'POST', `${HERE}/members`, { id: 'c:bo' });
  assert.equal((await as('dev', 'GET', HERE)).may.end, true);
  assert.equal((await as('ana', 'GET', HERE)).may.end, false);
  assert.equal((await as('ana', 'DELETE', HERE)).status, 403);
  await as('dev', 'POST', `${HERE}/link`, {});
  assert.equal((await as('dev', 'DELETE', HERE)).ended, true);
  assert.deepEqual([dm.convs.get(G).people, dm.convs.get(G).group.invited], [[], []]);
  assert.equal(JSON.parse(fs.readFileSync(path.join(data, 'group-links.json'))).links[G], undefined);
});

test('a made picture is painted here, and only where the group lets them change it', async () => {
  const { pickSeed } = await import('../server/creature.js');
  const g = await as('ana', 'POST', `${HERE}/picture`, { seed: pickSeed() });
  assert.match(g.pfp, /^https:\/\/beetle\.test\/pfp\/group_\w+\.png$/);
  assert.ok(fs.existsSync(path.join(data, 'pfp', path.basename(g.pfp))));
  assert.equal((await as('ana', 'POST', `${HERE}/picture`, { seed: 'red' })).status, 400);
  await as('dev', 'PATCH', HERE, { permissions: { picture: 'owners' } });
  assert.equal((await as('ana', 'POST', `${HERE}/picture`, { seed: pickSeed() })).status, 403);
  assert.equal(fs.readdirSync(path.join(data, 'pfp')).filter((n) => n.startsWith('group_')).length, 1, 'the refused one is not kept');
});

test('who is there now comes from Silicon DM for those who are not in Beetle, in one request where it can', async () => {
  dm.presence.set('c:ana', { availability: 'online' });
  assert.deepEqual(ids((await as('dev', 'GET', `${HERE}/here`)).items), ['c:ana', 'c:dev']);
  groups.forgetForTests();
  dm.can = { conversation_presence: { path: '/x' } };
  const from = dm.asked.length;
  assert.deepEqual(ids((await as('dev', 'GET', `${HERE}/here`)).items), ['c:ana', 'c:dev']);
  assert.deepEqual(dm.asked.slice(from).filter((a) => a.includes('presence')), [`GET /conversations/${encodeURIComponent(G)}/presence`]);
  dm.presence.clear();
});

// ---------- its link ----------

const token = (link) => link.split('/join/')[1];
test('a link lets people straight in, as invited by who made it, and shows the group before they sign in', async () => {
  const made = await as('ana', 'POST', `${HERE}/link`, {});
  assert.match(made.link, /^https:\/\/beetle\.test\/#\/join\/[a-f0-9]{40}$/);
  const door = `/api/join/${token(made.link)}`;
  const seen = await as(null, 'GET', door);
  assert.deepEqual([seen.group.title, seen.group.count.all, seen.by.name, seen.ask, seen.me, seen.chat], ['Crew', 3, 'Ana Ruiz', false, null, undefined]);
  assert.equal((await as(null, 'POST', door, {})).status, 401);
  assert.equal((await as('bo', 'GET', door)).me.state, 'out');
  assert.deepEqual((await as('bo', 'POST', door, {})).chat, { id: G });
  assert.equal((await as('bo', 'GET', HERE)).count.all, 4);
  assert.deepEqual((await as('bo', 'GET', door)).chat, { id: G });
  assert.equal((await as('ana', 'POST', `${HERE}/link`, {})).link, made.link, 'the same link until a new one is made');
  const fresh = await as('ana', 'POST', `${HERE}/link`, { renew: true });
  assert.notEqual(fresh.link, made.link);
  assert.equal((await as('cy', 'POST', door, {})).code, 'invite_gone');
  await as('ana', 'DELETE', `${HERE}/link`);
  assert.equal((await as('cy', 'POST', `/api/join/${token(fresh.link)}`, {})).code, 'invite_gone');
});

test('a link ends when who made it leaves, or may not invite any more', async () => {
  const door = `/api/join/${token((await as('ana', 'POST', `${HERE}/link`, {})).link)}`;
  await as('dev', 'PATCH', HERE, { permissions: { invite: 'owners' } });
  for (const method of ['GET', 'POST']) assert.equal((await as('bo', method, door, method === 'POST' ? {} : undefined)).code, 'invite_gone');
  await as('dev', 'PATCH', HERE, { permissions: { invite: 'everyone' } });
  assert.equal((await as('bo', 'GET', door)).status, 200);
  await as('dev', 'DELETE', `${HERE}/members/c%3Aana`);
  assert.equal((await as('bo', 'POST', door, {})).code, 'invite_gone');
  assert.equal(dm.convs.get(G).people.includes('c:bo'), false);
});

test('people who ask wait for someone who may let them in, and a yes brings them in at once', async () => {
  const made = await as('dev', 'POST', `${HERE}/link`, { ask: true });
  const door = `/api/join/${token(made.link)}`;
  assert.equal((await as('bo', 'GET', door)).ask, true);
  assert.equal((await as('bo', 'POST', door, {})).asked, true);
  await as('bo', 'POST', door, {});
  await as('cy', 'POST', door, {});
  assert.equal(dm.convs.get(G).people.length, 3);
  assert.equal((await as('bo', 'GET', door)).me.state, 'asked');
  assert.equal((await as('dev', 'GET', HERE)).requests, 2);
  const { requests } = await as('dev', 'GET', `${HERE}/link`);
  assert.deepEqual(requests.map((r) => r.who.name), ['Bo Chen', 'Cy Lindt']);
  const yes = await as('dev', 'POST', `${HERE}/requests/${requests[0].id}/accept`, {});
  assert.deepEqual([yes.joined, yes.requests.length], [true, 1]);
  assert.equal((await as('bo', 'GET', HERE)).count.all, 4);
  await as('dev', 'POST', `${HERE}/requests/${requests[1].id}/decline`, {});
  assert.equal((await as('cy', 'GET', HERE)).status, 404);
  assert.equal((await as('dev', 'GET', HERE)).requests, 0);
  assert.equal((await as('dev', 'POST', `${HERE}/requests/${requests[1].id}/accept`, {})).status, 404);
});

test('somebody who was taken out does not come back by the link alone', async () => {
  const door = `/api/join/${token((await as('dev', 'POST', `${HERE}/link`, {})).link)}`;
  await as('dev', 'DELETE', `${HERE}/members/c%3Aana`);
  assert.equal((await as('ana', 'GET', door)).ask, true);
  assert.equal((await as('ana', 'POST', door, {})).asked, true);
  assert.equal(dm.convs.get(G).people.includes('c:ana'), false);
  await as('dev', 'POST', `${HERE}/members`, { id: 'c:ana' });
  assert.equal((await as('dev', 'GET', HERE)).requests, 0, 'invited by hand: they wait no longer');
  assert.deepEqual((await as('ana', 'POST', door, {})).chat, { id: G });
});

// ---------- files from before they joined ----------

const upload = async (who, name) => {
  const got = await as(who, 'POST', `${HERE}/chat/upload`, png(2, 3, [1, 2, 3]), { 'X-Name': encodeURIComponent(name), 'Content-Type': 'image/png' });
  return got.attachment;
};
const fileIn = async (who, name) => (await as(who, 'GET', `${HERE}/chat?peek=1`)).entries.flatMap((e) => e.attachments || []).find((a) => a.name === name);
const shares = (a) => services.state.shares.get(media.unseal(new URL(a.url, 'http://x').searchParams.get('u')).i) || [];
// Dev sends a picture to the group as it is now.
async function sent(name) {
  const a = await upload('dev', name);
  const m = await as('dev', 'POST', `${HERE}/chat`, { attachments: [a] });
  assert.equal(m.attachments[0].name, name);
  return { code: m.code, file: m.attachments[0] };
}

test('a newcomer opens what was sent before they came, and only that one file is opened to only them', async () => {
  const one = await sent('before.png');
  const two = await sent('other.png');
  assert.equal((await as('bo', 'GET', one.file.url)).status, 403, 'nobody outside');
  dm.join(G, 'c:bo');
  late.forgetForTests();
  const a = await fileIn('bo', 'before.png');
  const [first, again] = await Promise.all([1, 2].map(() => as('bo', 'GET', a.url)));
  assert.deepEqual([first.status, again.status], [200, 200]);
  assert.match(first.text, /PNG/);
  assert.deepEqual(shares(one.file).map((s) => [s.principal.public_id, s.access]), [['c:ana', ['read']], ['si:nova', ['read']], ['c:bo', ['read']]]);
  assert.deepEqual(shares(two.file).map((s) => s.principal.public_id), ['c:ana', 'si:nova']);
  const asked = services.asked.length;
  assert.equal((await as('bo', 'GET', a.url)).status, 200);
  assert.equal(services.asked.length, asked + 1, 'after that it is theirs to open');
  assert.equal(services.state.links.size, 0, 'never public');
});

test('nobody outside gets in: not invited people, not who was taken out, not with a link from somebody else’s chat', async () => {
  const { file } = await sent('inside.png');
  await as('dev', 'POST', `${HERE}/members`, { id: 'c:bo' });
  for (const who of ['bo', 'cy']) {
    const no = await as(who, 'GET', file.url);
    assert.deepEqual([no.status, no.code], [403, 'not_in_chat'], who);
  }
  dm.join(G, 'c:cy');
  late.forgetForTests();
  await as('dev', 'DELETE', `${HERE}/members/c%3Acy`);
  assert.equal((await as('cy', 'GET', file.url)).code, 'not_in_chat');
  // A file of another message, named with one they can read: it isn't in it.
  dm.join(G, 'c:cy');
  late.forgetForTests();
  const other = await sent('second.png');
  const p = media.unseal(new URL(file.url, 'http://x').searchParams.get('u'));
  const mixed = `/api/media?u=${encodeURIComponent(media.seal({ ...p, e: other.code }))}`;
  assert.equal((await as('cy', 'GET', mixed)).code, 'file_gone');
  assert.deepEqual(shares(file).map((s) => s.principal.public_id), ['c:ana', 'si:nova']);
});

test('who looks after a silicon in the group, and isn’t in it, gets no file', async () => {
  const { file } = await sent('silicon.png');
  dm.accounts.get('si:nova').custodian = 'c:bo';
  dm.convs.get(G).group.owners = ['c:dev', 'si:nova'];             // DM shows them the group then
  try { assert.equal((await as('bo', 'GET', file.url)).code, 'not_in_chat'); } finally { delete dm.accounts.get('si:nova').custodian; }
  assert.equal(shares(file).some((s) => s.principal.public_id === 'c:bo'), false);
});

test('a deleted message, a deleted file and one the sender took back stay closed, and say so', async () => {
  const gone = await sent('gone.png');
  const lost = await sent('lost.png');
  const back = await sent('back.png');
  const some = await sent('some.png');
  const mine = await sent('mine.png');
  dm.join(G, 'c:bo');
  const url = {};
  for (const n of ['gone', 'lost', 'back', 'some', 'mine']) url[n] = (await fileIn('bo', `${n}.png`)).url;
  dm.remove(G, gone.code);
  fs.rmSync(path.join(drive, 'beetle', fs.readdirSync(path.join(drive, 'beetle')).find((n) => n.endsWith('-lost.png'))));
  const entry = (f) => media.unseal(new URL(f.url, 'http://x').searchParams.get('u')).i;
  const take = async (f, who) => { for (const g of shares(f).filter((s) => !who || s.principal.public_id === who)) await fetch(`${services.urls.briefcase}/api/v1/entries/${entry(f)}/invitations/${g.id}`, { method: 'DELETE', headers: { Authorization: `Bearer ${TOKENS.briefcase}`, 'Idempotency-Key': g.id } }); };
  await take(back.file);
  await take(some.file, 'c:ana');
  assert.equal((await as('bo', 'GET', url.gone)).code, 'file_gone');
  assert.equal((await as('bo', 'GET', url.lost)).code, 'file_gone');
  const no = await as('bo', 'GET', url.back);
  assert.deepEqual([no.code, no.error.message], ['file_closed', 'Dev doesn’t share this file any more.']);
  assert.equal((await as('bo', 'GET', url.some)).status, 200, 'taken back from somebody else');
  assert.equal((await as('ana', 'GET', some.file.url)).code, 'file_closed', 'but it stays closed to them');
  assert.equal((await as('bo', 'GET', url.mine)).status, 200);
  await take(mine.file, 'c:bo');
  late.forgetForTests();
  assert.equal((await as('bo', 'GET', url.mine)).code, 'file_closed', 'let in late, and taken out again');
  assert.equal(shares(mine.file).some((s) => s.principal.public_id === 'c:bo'), false);
});

test('a file sent while nobody else was there opens for who joins', async () => {
  dm.convs.get(G).people = ['c:dev'];
  const { file } = await sent('alone.png');
  assert.deepEqual(shares(file), []);
  dm.join(G, 'c:bo');
  assert.equal((await as('bo', 'GET', (await fileIn('bo', 'alone.png')).url)).status, 200);
});

test('with its sender signed out it says who to wait for, and opens once they are back', async () => {
  await sent('away.png');
  dm.join(G, 'c:bo');
  const { url } = await fileIn('bo', 'away.png');
  const dev = auth.signIns().find((s) => s.account.id === 'c:dev');
  const apps = dev.tokens.apps;
  const kept = apps.briefcase;
  delete apps.briefcase;
  try {
    const no = await as('bo', 'GET', url);
    assert.deepEqual([no.status, no.code, no.error.message, no.error.hint], [403, 'sender_away', 'Dev sent this before you joined.', 'It opens once Dev is signed in to Beetle again.']);
  } finally { apps.briefcase = kept; }
  late.forgetForTests();
  assert.equal((await as('bo', 'GET', url)).status, 200);
});

test('Briefcase or Silicon DM not answering is no refusal: it can be tried again', async () => {
  await sent('busy.png');
  dm.join(G, 'c:bo');
  const { url } = await fileIn('bo', 'busy.png');
  dm.fail = (method, p) => (p.includes('/messages/') ? { status: 503, code: 'x', message: 'x' } : null);
  assert.deepEqual([(await as('bo', 'GET', url))].map((r) => [r.status, r.code]), [[503, 'file_busy']]);
  dm.fail = null;
  late.forgetForTests();
  assert.equal((await as('bo', 'GET', url)).status, 200);
});
