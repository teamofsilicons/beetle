// One message: passed on to another chat, its words changed, deleted, and what Beetle shows of it.
// Run from the project folder: node --test test/
//
// Silicon DM is a small stand-in here (`fetch` is replaced): no network, nothing written to data/.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const DM_API = 'https://backend.dm.test/api/v1';
const FILE = 'https://backend.briefcase.teamofsilicons.com/api/v1/public/6c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f/apps/dm/20261017-101500-k3x9q2-plan.pdf?view=inline';
const ME = { id: 'c:dev', uuid: '00000000-0000-4000-8000-000000000000', type: 'carbon', display_name: 'Dev' };
const BO = { id: 'c:bo', uuid: '22222222-0000-4000-8000-000000000000', type: 'carbon', display_name: 'Bo' };
const SOL = { id: 'si:sol', uuid: '11111111-0000-4000-8000-000000000000', type: 'silicon', display_name: 'Sol' };
const SESSION = { sid: 'dev', mode: 'dev', account: { id: ME.id, uuid: ME.uuid }, tokens: {} };

// The stand-in: conversations of messages, and every call made to it.
const store = new Map();                  // conversation -> [message]
const calls = [];
const keys = new Map();                   // Idempotency-Key -> the answer given
const codeAt = (n) => n.toString(36).padStart(3, '0');
const put = (cid, m) => {
  const list = store.get(cid) || [];
  store.set(cid, list);
  const full = { 'message-id': codeAt(list.length), conversation_id: cid, created_at: new Date(Date.UTC(2026, 11, 8, 10, 0, list.length)).toISOString(), message: '', attachments: [], attachment_details: [], metadata: {}, history: [], ...m };
  list.push(full);
  return full;
};
const answer = (status, data) => new Response(JSON.stringify(status < 400 ? { type: 'message', data } : { data: { error: data } }), { status, headers: { 'Content-Type': 'application/json' } });

let chats;
let data = '';
let realFetch;
before(async () => {
  data = fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-messages-test-'));
  Object.assign(process.env, { BEETLE_DATA: data, SILICON_DM_BACKEND_URL: new URL(DM_API).origin, BEETLE_DEV: '1', BEETLE_DEV_APP_TOKENS: JSON.stringify({ dm: 'dev.dm.token' }) });
  realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(url);
    const hit = /^\/api\/v1\/conversations\/([^/]+)\/messages(?:\/([^/]+))?(\/reactions)?$/.exec(u.pathname);
    assert.ok(hit, `not a call this stand-in knows: ${init.method} ${u.pathname}`);
    const cid = decodeURIComponent(hit[1]);
    const body = init.body ? JSON.parse(init.body) : null;
    const key = init.headers?.['Idempotency-Key'] || '';
    calls.push({ method: init.method, cid, code: hit[2] || '', body, key, path: u.pathname + u.search });
    const list = store.get(cid) || [];
    const m = hit[2] ? list.find((x) => x['message-id'] === hit[2]) : null;
    if (hit[2] && !m) return answer(404, { code: 'not_found', message: 'No such message.' });
    if (hit[3]) {                           // reactions, as DM 0.18 keeps them: who is asking is in the token
      const who = /bo/.test(init.headers?.Authorization || '') ? BO : ME;
      if (m.deleted_at) return answer(409, { code: 'conflict', message: 'A deleted message takes no reactions.' });
      const all = m.reactions || [];
      const off = (emoji) => { for (const r of all) if (!emoji || r.emoji === emoji) r.accounts = r.accounts.filter((a) => a.id !== who.id); };
      if (init.method === 'PUT') {
        const d = body.data;
        assert.equal(body.type, 'reaction.add');
        if (d.replace) off();
        let r = all.find((x) => x.emoji === d.emoji);
        if (!r) { r = { emoji: d.emoji, accounts: [], ...(d.image_url ? { image_url: d.image_url } : {}) }; all.push(r); }
        if (!r.accounts.some((a) => a.id === who.id)) r.accounts.push(who);
      } else off(u.searchParams.get('emoji'));
      m.reactions = all.filter((r) => r.accounts.length).map((r) => ({ ...r, count: r.accounts.length }));
      if (!m.reactions.length) delete m.reactions;
      return answer(200, m);
    }
    if (init.method === 'GET') return answer(200, m);
    if (key && keys.has(key)) return answer(200, keys.get(key));
    let out;
    if (init.method === 'POST') {
      const d = body.data;
      out = put(cid, { sender: ME, message: d.message || '', metadata: d.metadata || {}, gif: d.gif || null, voice: d.voice ? { ...d.voice, url: d.voice.permanent_url } : null, voice_transcript: d.voice_transcript || null,
        attachment_details: [...(d.attachments || []).map((a) => (typeof a === 'string' ? { kind: 'attachment', url: a } : { kind: 'attachment', url: a.permanent_url, name: a.name, content_type: a.content_type, size: a.size })), ...(d.gif ? [{ kind: 'gif', url: d.gif.url }] : [])] });
    } else if (init.method === 'PATCH') {
      if (m.sender.id !== ME.id) return answer(403, { code: 'not_message_sender', message: 'Only its sender can edit it.' });
      m.history.push({ message: m.message });
      Object.assign(m, { message: body.data.message, metadata: body.data.metadata || {}, updated_at: '2026-12-08T11:00:00.000Z' });
      out = m;
    } else if (init.method === 'DELETE') {
      if (m.deleted_at) return answer(409, { code: 'message_deleted', message: 'Already deleted.' });
      if (m.sender.id !== ME.id && m.sender.id !== SOL.id) return answer(403, { code: 'not_message_sender', message: `Only ${m.sender.id}, who sent this message, can delete it.` });
      Object.assign(m, { deleted_at: '2026-12-08T11:30:00.000Z', message: null, attachments: [], attachment_details: [], gif: null });
      out = m;
    }
    if (key) keys.set(key, out);
    return answer(200, out);
  };
  chats = await import('../server/chats.js');
});
after(() => { globalThis.fetch = realFetch; fs.rmSync(data, { recursive: true, force: true }); });

test('a message is passed on with all it carries, marked as forwarded, and once however often it is tried', async () => {
  put('d:a', { sender: SOL, message: '8) the **eighth** point', attachment_details: [{ kind: 'attachment', url: FILE, name: 'plan.pdf', content_type: 'application/pdf', size: 2048 }] });
  put('d:a', { sender: ME, message: '', gif: { provider_id: 'g1', url: 'https://media.giphy.com/x.gif', title: 'Wave' }, attachment_details: [{ kind: 'gif', url: 'https://media.giphy.com/x.gif' }] });
  const sent = await chats.passOn(SESSION, 'd:a', ['dm-001', '000'], 'g:team', 'stamp-0001');
  assert.equal(sent.length, 2);
  const [first, second] = store.get('g:team');
  // Oldest first, whatever order they were picked in; the words are not touched.
  assert.equal(first.message, '8) the **eighth** point');
  assert.deepEqual(first.attachment_details, [{ kind: 'attachment', url: FILE, name: 'plan.pdf', content_type: 'application/pdf', size: 2048 }]);
  assert.deepEqual(first.metadata, { beetle: { forwarded: { silicon: true } } });
  assert.equal(second.gif.provider_id, 'g1');
  assert.deepEqual(second.metadata, { beetle: { forwarded: { silicon: false } } });
  // As the chat shows them: the carbon's own, forwarded, and a silicon's words still read as Markdown.
  assert.deepEqual(sent.map((e) => [e.role, e.forwarded]), [['user', { silicon: true }], ['user', { silicon: false }]]);
  // The same forward again (a second press, a retry) sends nothing new.
  await chats.passOn(SESSION, 'd:a', ['000', '001'], 'g:team', 'stamp-0001');
  assert.equal(store.get('g:team').length, 2);
  // A forward of a forward keeps saying a silicon wrote it.
  await chats.passOn(SESSION, 'g:team', ['000'], 'd:b', 'stamp-0002');
  assert.deepEqual(store.get('d:b')[0].metadata, { beetle: { forwarded: { silicon: true } } });
});

test('an edit changes the words and keeps what was attached, the reply and the metadata', async () => {
  const m = put('d:edit', { sender: ME, message: 'frist', metadata: { beetle: { nonce: 'abcdefgh1234' } }, reply: { 'message-id': '00z', content: { message: 'hi' } }, attachment_details: [{ kind: 'attachment', url: FILE, name: 'plan.pdf', content_type: 'application/pdf', size: 2048 }] });
  const entry = await chats.edit(SESSION, 'd:edit', `dm-${m['message-id']}`, '  first  ');
  const patch = calls.findLast((c) => c.method === 'PATCH');
  assert.equal(patch.body.type, 'message.updated');
  assert.equal(patch.body.data.message, 'first');
  assert.deepEqual(patch.body.data.attachments, [{ permanent_url: FILE, name: 'plan.pdf', content_type: 'application/pdf', size: 2048 }]);
  assert.deepEqual(patch.body.data.reply, { 'message-id': '00z' });
  assert.deepEqual(patch.body.data.metadata, { beetle: { nonce: 'abcdefgh1234' } });
  assert.equal(entry.text, 'first');
  assert.equal(entry.edited, true);
  assert.equal(entry.edited_at, '2026-12-08T11:00:00.000Z');
});

test('what an edited message said before comes oldest first, with what it says now last', async () => {
  const m = put('d:edits', { sender: ME, message: 'one' });
  assert.deepEqual((await chats.edits(SESSION, 'd:edits', m['message-id'])).versions.map((v) => v.text), ['one']);
  await chats.edit(SESSION, 'd:edits', m['message-id'], 'two');
  await chats.edit(SESSION, 'd:edits', m['message-id'], 'three');
  const { versions } = await chats.edits(SESSION, 'd:edits', `dm-${m['message-id']}`);
  assert.deepEqual(versions.map((v) => v.text), ['one', 'two', 'three']);
  assert.equal(versions[0].at, m.created_at);
  assert.equal(versions[2].at, '2026-12-08T11:00:00.000Z');
});

test('only your own message can be changed, and not to nothing', async () => {
  const theirs = put('d:edit', { sender: SOL, message: 'mine' });
  await assert.rejects(chats.edit(SESSION, 'd:edit', theirs['message-id'], 'yours'), { code: 'not_yours' });
  const bare = put('d:edit', { sender: ME, message: 'only words' });
  await assert.rejects(chats.edit(SESSION, 'd:edit', bare['message-id'], '   '), { code: 'empty' });
  await assert.rejects(chats.edit(SESSION, 'd:edit', '../../me', 'x'), { status: 400 });
});

test('a delete goes to Silicon DM, which says who may; one already gone is fine', async () => {
  const m = put('d:del', { sender: ME, message: 'oops' });
  assert.deepEqual(await chats.remove(SESSION, 'd:del', `dm-${m['message-id']}`), { ok: true, id: 'dm-000' });
  assert.ok(store.get('d:del')[0].deleted_at);
  assert.equal(chats.entryOf(SESSION, store.get('d:del')[0]), null);
  keys.clear();                                             // as if asked again much later
  assert.deepEqual(await chats.remove(SESSION, 'd:del', '000'), { ok: true, id: 'dm-000' });
  const other = put('d:del', { sender: { id: 'c:bob', type: 'carbon' }, message: 'not yours' });
  await assert.rejects(chats.remove(SESSION, 'd:del', other['message-id']), { status: 403 });
});

test('what a chat is told of a message: whether it can be deleted, and that it was forwarded', () => {
  const own = chats.entryOf(SESSION, { 'message-id': '00a', sender: ME, message: 'hi', created_at: '2026-12-08T10:00:00.000Z' });
  assert.equal(own.deletable, true);
  assert.equal(own.forwarded, undefined);
  const theirs = chats.entryOf(SESSION, { 'message-id': '00b', sender: { id: 'c:bob', type: 'carbon' }, message: 'hi', created_at: '2026-12-08T10:00:00.000Z', metadata: { beetle: { forwarded: { silicon: true, more: 'ignored' } } } });
  assert.equal(theirs.deletable, undefined);
  assert.deepEqual(theirs.forwarded, { silicon: true });
  // Somebody else's silicon is not the carbon's to delete for.
  assert.equal(chats.entryOf(SESSION, { 'message-id': '00c', sender: SOL, message: 'hi', created_at: '2026-12-08T10:00:00.000Z' }).deletable, undefined);
});

test('a reaction is Silicon DM\'s: any emoji, several a person, each taken back by itself', async () => {
  const reactions = await import('../server/reactions.js');
  const m = put('d:r', { sender: SOL, message: 'Shall I book it?' });
  const id = `dm-${m['message-id']}`;
  const asBo = { sid: 'bo', mode: 'dev', account: { id: BO.id, uuid: BO.uuid, display_name: 'Bo' }, tokens: {} };
  // Bo reacted from DM's own app, twice (DM lets a person give several).
  m.reactions = [{ emoji: '👍', count: 1, accounts: [BO] }, { emoji: ':party_parrot:', image_url: 'https://dm.teamofsilicons.com/api/uploads/file?id=0192a7c4', count: 1, accounts: [BO] }];
  const bare = (list) => list.map(({ who, ...r }) => r);
  assert.deepEqual(bare(chats.entryOf(SESSION, m).reactions), [{ emoji: '👍', count: 1, mine: false, names: ['Bo'] }, { emoji: ':party_parrot:', count: 1, mine: false, names: ['Bo'], image: 'https://dm.teamofsilicons.com/api/uploads/file?id=0192a7c4' }]);
  // Who gave each, with their face, for "who reacted".
  assert.deepEqual(chats.entryOf(SESSION, m).reactions[0].who, [{ id: 'c:bo', name: 'Bo', kind: 'carbon', uuid: BO.uuid, pfp: null }]);
  assert.deepEqual(chats.reactionsOf(asBo, m)[0].who[0].me, true);
  assert.deepEqual(chats.reactionsOf(asBo, m).map((r) => [r.emoji, r.mine, r.names]), [['👍', true, ['You']], [':party_parrot:', true, ['You']]]);
  // From Beetle a reaction is added beside what they gave before: nothing is replaced.
  const first = await chats.react(SESSION, 'd:r', id, '👍');
  assert.deepEqual(calls.at(-1).body, { type: 'reaction.add', data: { emoji: '👍' } });
  assert.deepEqual({ ...first, reactions: bare(first.reactions) }, { ok: true, id, reactions: [{ emoji: '👍', count: 2, mine: true, names: ['Bo', 'You'] }, { emoji: ':party_parrot:', count: 1, mine: false, names: ['Bo'], image: 'https://dm.teamofsilicons.com/api/uploads/file?id=0192a7c4' }] });
  const second = await chats.react(SESSION, 'd:r', m['message-id'], '❤️');
  assert.deepEqual(second.reactions.map((r) => [r.emoji, r.count, r.mine]), [['👍', 2, true], [':party_parrot:', 1, false], ['❤️', 1, true]]);
  // A custom emoji the message carries is joined with its picture; one named with a picture is given as that.
  const joined = await chats.react(SESSION, 'd:r', id, ':Party_Parrot:');
  assert.deepEqual(calls.at(-1).body.data, { emoji: ':party_parrot:', image_url: 'https://dm.teamofsilicons.com/api/uploads/file?id=0192a7c4' });
  assert.deepEqual(joined.reactions.map((r) => [r.emoji, r.count, r.mine]), [['👍', 2, true], [':party_parrot:', 2, true], ['❤️', 1, true]]);
  await chats.react(SESSION, 'd:r', id, ':wave:', { image: 'https://dm.teamofsilicons.com/api/uploads/file?id=77' });
  assert.deepEqual(calls.at(-1).body.data, { emoji: ':wave:', image_url: 'https://dm.teamofsilicons.com/api/uploads/file?id=77' });
  // One is taken back by itself; the others stay.
  const less = await chats.react(SESSION, 'd:r', id, '👍', { remove: true });
  assert.match(calls.at(-1).path, /\/reactions\?emoji=%F0%9F%91%8D$/);
  assert.equal(calls.at(-1).method, 'DELETE');
  assert.deepEqual(less.reactions.map((r) => [r.emoji, r.count, r.mine]), [['👍', 1, false], [':party_parrot:', 2, true], ['❤️', 1, true], [':wave:', 1, true]]);
  // None takes all of theirs away.
  const none = await chats.react(SESSION, 'd:r', id, null);
  assert.deepEqual(none.reactions.map((r) => [r.emoji, r.count, r.mine]), [['👍', 1, false], [':party_parrot:', 1, false]]);
  assert.deepEqual((await chats.react(SESSION, 'd:r', id, '')).reactions.length, 2);          // none to take: nothing changes
  // What the sender's words name as a custom emoji comes with its picture.
  assert.deepEqual(chats.entryOf(SESSION, { 'message-id': '0zz', sender: BO, message: 'nice :party_parrot:', created_at: '2026-12-08T10:00:00.000Z', custom_emojis: [{ name: 'party_parrot', image_url: 'https://dm.teamofsilicons.com/api/uploads/file?id=0192a7c4' }, { name: 'bad', image_url: 'javascript:1' }] }).emojis, [{ name: 'party_parrot', image: 'https://dm.teamofsilicons.com/api/uploads/file?id=0192a7c4' }]);
  // Flags, keycaps, tones and joined emoji are one emoji; words and two emoji are not.
  for (const ok of ['🇮🇳', '1️⃣', '👍🏽', '👨‍👩‍👧', '🏴‍☠️']) assert.equal(reactions.emojiOf(ok), ok);
  for (const no of ['ok', '👍 ok', ':)', ':party_parrot:', 'a'.repeat(40)]) assert.throws(() => reactions.emojiOf(no), /one emoji/);
  // A message that is not there, or deleted, takes none.
  await assert.rejects(chats.react(SESSION, 'd:r', 'dm-zzz', '👍'), (e) => e.status === 404);
  const gone = put('d:r', { sender: ME, message: null, deleted_at: '2026-12-08T11:30:00.000Z' });
  await assert.rejects(chats.react(SESSION, 'd:r', gone['message-id'], '👍'), (e) => e.status === 404);
  await assert.rejects(chats.react(SESSION, 'd:r', gone['message-id'], null), (e) => e.status === 404);
});

test('on Beetle\'s own channel reactions are kept here: several a person, heard by the chat, each taken back', async () => {
  const reactions = await import('../server/reactions.js');
  const place = reactions.localPlace('scout', ME.id);
  const heard = [];
  const off = reactions.watch(place, (x) => heard.push(x));
  assert.deepEqual(reactions.set(SESSION.account, place, 'abc123', '👍').reactions, [{ emoji: '👍', count: 1, mine: true, names: ['You'], who: [{ id: 'c:dev', name: 'c:dev', kind: 'carbon', uuid: ME.uuid, pfp: null, me: true }] }]);
  assert.deepEqual(reactions.set(SESSION.account, place, 'abc123', '❤️').reactions.map((r) => r.emoji), ['👍', '❤️']);
  assert.deepEqual(reactions.set(SESSION.account, place, 'abc123', '❤️').reactions.map((r) => [r.emoji, r.count]), [['👍', 1], ['❤️', 1]]);      // the same again changes nothing
  assert.deepEqual(reactions.set({ id: 'c:bo', display_name: 'Bo' }, place, 'abc123', '❤️').reactions.map((r) => [r.emoji, r.count, r.mine, r.names]), [['👍', 1, false, ['c:dev']], ['❤️', 2, true, ['c:dev', 'You']]]);
  assert.deepEqual(reactions.dress(SESSION.account, place, [{ id: 'abc123' }, { id: 'other' }])[0].reactions.map((r) => [r.emoji, r.mine]), [['👍', true], ['❤️', true]]);
  assert.deepEqual(reactions.set(SESSION.account, place, 'abc123', '👍', { remove: true }).reactions.map((r) => [r.emoji, r.count]), [['❤️', 2]]);
  assert.deepEqual(reactions.set(SESSION.account, place, 'abc123', null).reactions.map((r) => [r.emoji, r.count, r.mine]), [['❤️', 1, false]]);
  // Twenty different ones a message: a twenty-first is refused, joining one it has is not.
  const many = ['😀', '😁', '😂', '🤣', '😃', '😄', '😅', '😆', '😉', '😊', '😋', '😎', '😍', '😘', '🥰', '😗', '😙', '😚', '🙂', '🤗'];
  for (const e of many) reactions.set(SESSION.account, place, 'full', e);
  assert.throws(() => reactions.set(SESSION.account, place, 'full', '🤩'), (e) => e.code === 'reaction_limit');
  assert.equal(reactions.set({ id: 'c:bo' }, place, 'full', '😀').reactions[0].count, 2);
  assert.equal(heard.filter((x) => x === 'abc123').length, 6);
  off();
});
