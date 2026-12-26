// Incoming messages, DM requests and per-account ordering, with a local DM stand-in.
// Run from the project folder: node --test test/
//
// Silicon DM is a small stand-in here (`fetch` is replaced): no network, nothing written to data/.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const DM_API = 'https://backend.dm.test/api/v1';
const acct = (id, n, type = 'carbon') => ({ id, uuid: `${String(n).repeat(8)}-0000-4000-8000-000000000000`, type, display_name: id.replace(/^\w+:/, '').replace(/^./, (c) => c.toUpperCase()) });
const ME = { id: 'c:dev', uuid: '00000000-0000-4000-8000-000000000000', type: 'carbon', display_name: 'Dev' };
const BO = acct('c:bo', 1);               // uses this Beetle: has a Home here
const DI = acct('c:di', 2);               // uses this Beetle: her phone has the app
const EV = acct('c:ev', 3);               // uses this Beetle
const CY = acct('c:cy', 4);               // does not
const FAY = acct('c:fay', 5);             // uses this Beetle; writes later
const SOL = acct('si:sol', 6, 'silicon'); // someone else's silicon
const SESSION = { sid: 'dev', mode: 'dev', account: { id: ME.id, uuid: ME.uuid }, tokens: {} };
const direct = (a) => [a.id, ME.id].sort().join('::');

// The stand-in: conversations, their messages, and a feed of events that waits like DM's long-poll.
const convs = new Map();                  // cid -> conversation
const messages = new Map();               // cid -> [message]
const reads = [];                         // every conversation read one at a time
const events = [];
let waiting = null;                       // the long-poll in the air
let over = false;
let n = 0;
function say(cid, sender, text, { unread = sender.id === ME.id ? 0 : 1 } = {}) {
  const list = messages.get(cid) || [];
  messages.set(cid, list);
  n += 1;
  const m = { 'message-id': list.length.toString(36).padStart(3, '0'), conversation_id: cid, sender, message: text, created_at: new Date(Date.UTC(2026, 11, 10, 10, 0, n)).toISOString(), attachments: [], attachment_details: [], metadata: {}, history: [] };
  list.push(m);
  const c = convs.get(cid);
  Object.assign(c, { last_message: m, unread_count: (c.unread_count || 0) + unread, updated_at: m.created_at });
  return m;
}
function chat(cid, participants, extra = {}) {
  convs.set(cid, { id: cid, participants: [...participants, ME], unread_count: 0, created_at: '2026-12-01T00:00:00.000Z', ...extra });
  return cid;
}
// A message arrives while Beetle follows DM: the long-poll answers with it.
function arrive(cid, sender, text) {
  const m = say(cid, sender, text);
  events.push({ event_id: `e${n}`, type: 'message', conversation_id: cid, message_id: m['message-id'] });
  waiting?.();
  return m;
}
const answer = (status, data) => new Response(JSON.stringify(status < 400 ? { type: 'ok', data } : { data: { error: data } }), { status, headers: { 'Content-Type': 'application/json' } });
let pending = [];
let answered;
let groupRequest;
let draft;
let draftReads = 0;
let pages;
async function dmStandIn(url, opts) {
  const u = new URL(url);
  const p = u.pathname.replace(/^\/api\/v1/, '');
  if (p === '/groups' && opts.method === 'POST') {
    groupRequest = JSON.parse(opts.body);
    return answer(200, { id: 'g:design', group: { name: groupRequest.data.name }, participants: [ME, BO, SOL] });
  }
  if (p === '/chat-requests') return answer(200, { items: pending });
  if (p.startsWith('/chat-requests/')) {
    answered = { method: opts.method, path: p, ...JSON.parse(opts.body) };
    return answer(200, { status: answered.data.accept ? 'accepted' : 'declined', conversation_id: direct(EV) });
  }
  if (p === '/conversations' && pages) {
    const cursor = Number(u.searchParams.get('cursor'));
    pages.push(cursor);
    const peer = acct(`c:page${cursor}`, 9);
    return answer(200, { items: [{ id: direct(peer), participants: [peer, ME] }], next_cursor: String(Math.min(cursor + 1, 6)) });
  }
  if (p === '/conversations') return answer(200, { items: [...convs.values()].sort((a, b) => String(b.updated_at || '').localeCompare(String(a.updated_at || ''))), next_cursor: null });
  if (p === '/invitations' || p === '/chat-invitations') return answer(200, { items: [] });
  if (p === '/conversations/g%3Aclub/draft') {
    draftReads++;
    return draft ? answer(200, draft) : answer(404, { code: 'no_draft' });
  }
  if (p === '/sync') {
    if (over) return answer(401, { code: 'unauthenticated', message: 'Signed out.' });
    if (!u.searchParams.get('cursor')) return answer(200, { cursor: 'c0', events: [] });
    if (!events.length) await new Promise((done) => { waiting = done; });
    waiting = null;
    if (over) return answer(401, { code: 'unauthenticated', message: 'Signed out.' });
    return answer(200, { cursor: `c${n}`, events: events.splice(0) });
  }
  const one = /^\/conversations\/([^/]+)(?:\/messages\/([^/]+))?$/.exec(p);
  if (one) {
    const cid = decodeURIComponent(one[1]);
    if (!convs.has(cid)) return answer(404, { code: 'not_found', message: 'No such conversation.' });
    if (!one[2]) { reads.push(cid); return answer(200, convs.get(cid)); }
    const m = (messages.get(cid) || []).find((x) => x['message-id'] === one[2]);
    return m ? answer(200, m) : answer(404, { code: 'not_found', message: 'No such message.' });
  }
  return answer(404, { code: 'not_found', message: `The stand-in has no ${p}.` });
}

let rail;
let feed;
let carbons;
let records;
let data = '';
let realFetch;
const told = [];                          // what the carbon's phone stream was handed
let stopPhone = null;
const until = async (fn, what) => {
  for (let i = 0; i < 200; i += 1) { if (fn()) return; await new Promise((done) => { setTimeout(done, 10); }); }
  assert.fail(`never happened: ${what}`);
};
const item = async (cid) => (await rail.view(SESSION)).items.find((i) => i.cid === cid) || null;
const fresh = async () => { await rail.refresh(SESSION); return rail.view(SESSION, { cached: true }); };

before(async () => {
  data = fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-requests-test-'));
  Object.assign(process.env, { BEETLE_DATA: data, SILICON_DM_BACKEND_URL: new URL(DM_API).origin, BEETLE_DEV: '1', BEETLE_FAKE_OMNI: '1', BEETLE_DEV_APP_TOKENS: JSON.stringify({ dm: 'dev.dm.token' }) });
  realFetch = globalThis.fetch;
  globalThis.fetch = dmStandIn;
  records = await import('../server/records.js');
  carbons = await import('../server/carbons.js');
  rail = await import('../server/rail.js');
  feed = await import('../server/feed.js');
  // Who uses this Beetle: Bo, Ev and Fay have Homes here, Di's phone has the app. Cy has neither.
  for (const a of [BO, EV, FAY]) records.changeHome(a.id, {});
  fs.mkdirSync(path.join(data, 'records', 'phones'), { recursive: true });
  fs.writeFileSync(path.join(data, 'records', 'phones', 'c_di.json'), '{"carbon":"c:di","devices":{}}');
  carbons.refresh();

  chat(direct(BO), [BO]);
  say(direct(BO), BO, 'Hey, are you on Beetle too?');
  say(direct(BO), BO, 'Found you!');
  chat(direct(DI), [DI]);
  say(direct(DI), ME, 'Hi Di, wrote you from the DM app');          // only the carbon has written: nothing from her
  chat(direct(EV), [EV]);
  say(direct(EV), EV, 'Lunch?');
  say(direct(EV), ME, 'Yes, answered from the DM app', { unread: 0 });
  convs.get(direct(EV)).unread_count = 0;                           // read and answered elsewhere: her message is not the newest
  chat(direct(CY), [CY]);
  say(direct(CY), CY, 'Hello from someone who is not on this Beetle');
  chat(direct(SOL), [SOL]);
  say(direct(SOL), SOL, 'A silicon of someone else says hi');
  chat('g:club', [BO, EV], { group: { name: 'Club' } });
  say('g:club', BO, 'In the group');
});
after(() => {
  over = true;
  stopPhone?.();
  waiting?.();
  globalThis.fetch = realFetch;
  fs.rmSync(data, { recursive: true, force: true });
  setTimeout(() => process.exit(0), 50).unref();      // the kept feed's timers are not this test's to wait for
});

test('who uses this Beetle: a Home here, a phone with the app, or a sign-in now; nobody else, and never a silicon', () => {
  assert.equal(carbons.uses(BO.id), true);
  assert.equal(carbons.uses(DI.id), true);
  assert.equal(carbons.uses(ME.id), true, 'signed in now');
  assert.equal(carbons.uses(CY.id), false);
  assert.equal(carbons.uses(SOL.id), false);
  assert.equal(carbons.uses(''), false);
});

test('incoming messages are ordinary chats, newest first across all kinds', async () => {
  const v = await rail.view(SESSION);
  assert.deepEqual(v.items.map((i) => i.cid), ['g:club', direct(SOL), direct(CY), direct(BO)]);
  assert.ok(v.items.every((i) => !('request' in i)));
  assert.equal(v.unread, 5);
  assert.equal(v.elsewhere, 0);
  const bo = v.items.at(-1);
  assert.equal(bo.title, 'Bo');
  assert.equal(bo.unread, 2);
  assert.equal(bo.last.text, 'Found you!');
  assert.equal(rail.keyOf(SESSION, direct(CY)), `c:${direct(CY)}`);
  assert.deepEqual(v.invitations, []);
});

test('only DM pending requests are offered, with the DM accept and decline actions', async () => {
  const social = await import('../server/social.js');
  pending = [{ id: EV.uuid, sender: EV, created_at: '2026-12-01T00:00:00Z' }];
  const v = await fresh();
  assert.deepEqual(v.invitations.map((i) => [i.kind, i.id, i.title, i.with.id]), [['request', EV.uuid, 'Ev', EV.id]]);
  for (const accept of [true, false]) {
    const r = await social.answerInvitation(SESSION, 'request', EV.uuid, accept);
    assert.deepEqual(answered, { method: 'PUT', path: `/chat-requests/${EV.uuid}`, type: 'chat_request.answer', data: { accept } });
    assert.equal(r.chat?.id, accept ? direct(EV) : undefined);
  }
  await assert.rejects(social.answerInvitation(SESSION, 'request', '../foo', true), { status: 400 });
  pending = [];
  assert.deepEqual((await fresh()).invitations, []);
});

test('New group sends the name and distinct invited accounts to DM', async () => {
  const social = await import('../server/social.js');
  const chat = await social.startChat(SESSION, { members: [BO.id, ME.id, BO.id, SOL.id], title: ' Design ' });
  assert.equal(chat.id, 'g:design');
  assert.deepEqual(groupRequest, { type: 'create_group', data: { name: 'Design', member_ids: [BO.id, SOL.id] } });
});

test('the recipient can inspect a request without accepting it, loading drafts or marking anything read', async () => {
  const social = await import('../server/social.js');
  const previous = answered;
  const text = 'Hello!\n' + 'A long note. '.repeat(20) + '<img src="private">';
  pending = [
    { id: BO.uuid, sender: BO },
    { id: EV.uuid, sender: EV },
    { id: SOL.uuid, sender: SOL, message: { message: text, sender: SOL, created_at: '2026-12-18T10:00:00Z' } },
    { id: DI.uuid, sender: DI, message: { voice: { url: 'https://example.test/private' } } },
    { id: CY.uuid, sender: { ...CY, uuid: FAY.uuid }, message: { sender: CY, message: 'Another account' } },
  ];
  try {
    const before = convs.get(direct(BO)).unread_count;
    const requests = (await fresh()).invitations;
    assert.deepEqual((await social.inbox(SESSION)).invitations, requests);
    assert.deepEqual(requests.map((r) => r.preview), ['Found you!', undefined, text, 'Voice note', undefined]);
    assert.equal(requests[0].previewSource, 'history');
    assert.equal(requests[2].previewSource, 'request');
    assert.equal(requests[2].previewAt, pending[2].message.created_at);
    assert.ok(!JSON.stringify(requests).includes('example.test'));
    assert.equal(answered, previous);
    assert.equal(convs.get(direct(BO)).unread_count, before);
    const restricted = [{ kind: 'request', with: BO }];
    const directChat = convs.get(direct(BO));
    const deleted = { ...directChat, last_message: { ...directChat.last_message, deleted_at: '2026-12-18' } };
    assert.equal(social.requestPreviews(SESSION, restricted, [deleted, convs.get('g:club')])[0].preview, undefined);
  } finally { pending = []; await fresh(); }
});

test('a chat whose newest message is the carbon’s own lists itself only while something from them is unread', async () => {
  assert.equal(await item(direct(EV)), null, 'answered and read elsewhere: nothing from her waits');
  assert.equal(await item(direct(DI)), null, 'she never wrote');
});

test('explicitly adding a listed conversation does not duplicate it', async () => {
  const added = await rail.add(SESSION, direct(BO));
  assert.equal(added.key, `c:${direct(BO)}`);
  assert.equal('request' in added, false);
  assert.equal((await item(direct(BO))).request, undefined);
  assert.equal((await fresh()).items.find((i) => i.cid === direct(BO)).request, undefined, 'and stays one when DM is read again');
  const kept = JSON.parse(fs.readFileSync(path.join(data, 'rail', 'c_dev.json'), 'utf8'));
  assert.equal(kept.chats.length, 4);
  assert.equal('request' in kept.chats[0], false);
});

test('“Remove from Beetle” takes it off the list for good: not listed again when DM is read, nor when they write again', async () => {
  // Fay writes for the first time, while nothing follows DM: the list has her when it is next read.
  chat(direct(FAY), [FAY]);
  say(direct(FAY), FAY, 'Hi, Fay here');
  let v = await fresh();
  assert.ok(v.items.some((i) => i.cid === direct(FAY) && !i.request));
  const elsewhereBefore = v.elsewhere;
  assert.deepEqual(rail.remove(SESSION, `c:${direct(FAY)}`), { ok: true, key: `c:${direct(FAY)}` });
  v = await fresh();
  assert.equal(v.items.some((i) => i.cid === direct(FAY)), false);
  assert.equal(v.elsewhere, elsewhereBefore + 1, 'what is unread in it counts as unread on Silicon DM');
  say(direct(FAY), FAY, 'Are you there?');
  v = await fresh();
  assert.equal(v.items.some((i) => i.cid === direct(FAY)), false, 'she wrote again: still not listed');
  assert.equal(v.elsewhere, elsewhereBefore + 2);
  assert.equal(rail.keyOf(SESSION, direct(FAY)), null);
  // Nor by the feed, which does not even read the conversation for it.
  reads.length = 0;
  assert.equal(await rail.incoming(SESSION, direct(FAY), () => { throw new Error('not read'); }), null);
  // It is offered in New chat, and adding it there lists it as an ordinary chat; removed again, it stays away again.
  assert.ok((await rail.more(SESSION, 'fay')).items.some((i) => i.cid === direct(FAY)));
  const added = await rail.add(SESSION, direct(FAY));
  assert.equal(added.cid, direct(FAY));
  assert.equal('request' in added, false);
  rail.remove(SESSION, `c:${direct(FAY)}`);
  assert.equal((await fresh()).items.some((i) => i.cid === direct(FAY)), false);
  const kept = JSON.parse(fs.readFileSync(path.join(data, 'rail', 'c_dev.json'), 'utf8'));
  assert.deepEqual(kept.declined.map((x) => [x.cid, x.uuid]), [[direct(FAY), FAY.uuid]]);
});

test('a removed chat stays away when the other’s id (and so the chat’s address) changes', async () => {
  const moved = { ...FAY, id: 'c:fay2' };
  records.changeHome(moved.id, {});
  carbons.refresh();
  chat(direct(moved), [moved]);
  say(direct(moved), moved, 'New id, same Fay');
  assert.equal((await fresh()).items.some((i) => i.cid === direct(moved)), false);
});

test('a new message reaches pages and phones without an extra request step', async () => {
  // The carbon's phone follows their feed, as phone.js keeps it; a page would be told the same.
  stopPhone = feed.keep(SESSION, 'phones', (e) => told.push(e));
  await new Promise((done) => { setTimeout(done, 50); });
  told.length = 0;
  reads.length = 0;
  // Ev, who uses this Beetle, writes: her chat was not listed (the carbon had answered her elsewhere).
  const m = arrive(direct(EV), EV, 'Still on for lunch?');
  await until(() => told.some((e) => e.type === 'message'), 'the message was told');
  const msg = told.find((e) => e.type === 'message');
  assert.equal(msg.cid, direct(EV));
  assert.equal(msg.key, `c:${direct(EV)}`);
  assert.equal(msg.entry.id, `dm-${m['message-id']}`);
  assert.equal(msg.entry.text, 'Still on for lunch?');
  assert.equal(msg.entry.role, 'other');
  assert.equal(msg.changed, undefined, 'a new message: it notifies');
  await until(() => told.some((e) => e.type === 'rail' && e.item?.cid === direct(EV)), 'the list was told of the new chat');
  const row = told.filter((e) => e.type === 'rail' && e.item?.cid === direct(EV)).pop().item;
  assert.equal(row.request, undefined);
  assert.equal(row.unread, 1);
  assert.equal(row.last.text, 'Still on for lunch?');

  const newcomer = acct('c:jo', 8);
  chat(direct(newcomer), [newcomer]);
  arrive(direct(newcomer), newcomer, 'Hello!');
  await until(() => told.some((e) => e.type === 'message' && e.cid === direct(newcomer)), 'first message from DM');
  assert.equal((await item(direct(newcomer))).request, undefined);
});

test('a message of the carbon’s own in an unlisted chat (sent from the DM app) lists nothing', async () => {
  told.length = 0;
  arrive(direct(DI), ME, 'Me again, from the DM app');
  arrive(direct(EV), EV, 'Marker');
  await until(() => told.some((e) => e.type === 'message' && e.entry.text === 'Marker'), 'the marker was told');
  assert.equal(told.some((e) => e.cid === direct(DI)), false);
  assert.equal(rail.keyOf(SESSION, direct(DI)), null);
  // When Di answers, it is from her: listed.
  arrive(direct(DI), DI, 'Hi! Got your messages');
  await until(() => told.some((e) => e.type === 'message' && e.cid === direct(DI)), 'Di’s message was told');
  assert.equal((await item(direct(DI))).request, undefined);
});

test('private previews follow DM versions, edits and clears on the live feed without changing messages', async () => {
  const cid = 'g:club';
  const before = await item(cid);
  draft = { version: 1, message_content: 'Just\n for me', metadata: { beetleDraft: { change: 'draft001' } } };
  convs.get(cid).draft_version = draft.version;
  await fresh();
  const row = await item(cid);
  assert.equal(row.draftPreview, 'Just for me');
  assert.ok(row.draftVersion);
  assert.deepEqual(row.last, before.last);
  assert.equal(row.unread, before.unread);
  await fresh();
  assert.equal(draftReads, 1);
  const second = { ...SESSION, sid: 'second' };
  const heard = (text) => told.some((e) => e.type === 'rail' && e.item?.cid === cid && e.item.draftPreview === text);
  told.length = 0;
  rail.rememberDraft(second, cid)({ version: 2, message_content: 'From phone' });
  await until(() => heard('From phone'), 'phone edit on the other device');
  assert.notEqual((await item(cid)).draftVersion, row.draftVersion);
  assert.ok(!fs.readFileSync(path.join(data, 'rail', 'c_dev.json'), 'utf8').includes('From phone'));
  convs.get(cid).draft_version = null;
  await fresh();
  await until(() => heard(null), 'cleared in DM');
  assert.equal((await item(cid)).draftVersion, '');
});

test('pins survive newer messages, reorder live, and hidden groups stay hidden until restored', async () => {
  const a = `c:${direct(BO)}`, b = 'c:g:club', c = `c:${direct(SOL)}`;
  const second = { ...SESSION, sid: 'second' };
  const order = async () => (await rail.view(second)).items.filter((i) => i.pin).map((i) => [i.key, i.pin]);
  rail.pin(SESSION, a, { pinned: true });
  rail.pin(SESSION, b, { pinned: true });
  rail.pin(SESSION, c, { pinned: true });
  rail.pin(SESSION, a, { pinned: true, target: c });
  assert.deepEqual(await order(), [[b, 1], [c, 2], [a, 3]]);
  await until(() => told.some((e) => e.type === 'rail' && e.item?.key === a && e.item.pin === 3), 'feed announces order');
  assert.throws(() => rail.pin(SESSION, 's:not-mine', { pinned: true }), { status: 404 });
  assert.throws(() => rail.pin(SESSION, a, { pinned: true, target: 'c:no' }), { status: 400 });
  assert.throws(() => rail.hide(SESSION, b, 'yes'), { status: 400 });
  rail.hide(SESSION, b, true);
  await until(() => told.some((e) => e.type === 'rail.gone' && e.key === b && e.hidden), 'group hidden');
  assert.ok(told.some((e) => e.type === 'rail.hidden' && e.items.some((i) => i.key === b)));
  const before = told.length;
  arrive('g:club', BO, 'A hidden message');
  arrive(direct(DI), DI, 'A visible message');
  await until(() => told.slice(before).some((e) => e.type === 'message' && e.cid === direct(DI)), 'visible message');
  assert.ok(!told.slice(before).some((e) => e.type === 'message' && e.key === b));
  const v = await fresh();
  assert.equal(rail.keyOf(second, 'g:club'), null);
  assert.deepEqual(v.hidden.map((i) => i.key), [b]);
  assert.equal(v.items[2].cid, direct(DI));
  assert.deepEqual(await order(), [[c, 1], [a, 2]]);
  assert.throws(() => rail.pin(SESSION, b, { pinned: true }), { status: 400 });
  const disk = JSON.parse(fs.readFileSync(path.join(data, 'rail', 'c_dev.json')));
  assert.deepEqual(disk.pins, [c, a]);
  assert.deepEqual(disk.hidden, [b]);
  rail.hide(second, b, false);
  rail.pin(second, c, { pinned: false });
  assert.deepEqual(await order(), [[a, 1]]);
  assert.equal(rail.keyOf(SESSION, 'g:club'), b);
});

test('chat search continues past four pages and stops on a repeated cursor', async () => {
  pages = [];
  try {
    await fresh();
    const found = await rail.more(SESSION, 'page6');
    assert.deepEqual(found.items.map((i) => i.cid), [direct({ id: 'c:page6' })]);
    assert.deepEqual(pages.filter(Boolean), [1, 2, 3, 4, 5, 6]);
  } finally { pages = null; }
});
