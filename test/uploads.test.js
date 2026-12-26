// Real chat routes with local stand-ins for the sender's Briefcase and Silicon DM.
import { test, before, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { start, TOKENS, png } from './standins/services.js';

const data = fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-upload-'));
const dir = path.join(data, 'drive');
const me = { id: 'c:dev', uuid: '00000000-0000-4000-8000-000000000000' };
const sid = 'a'.repeat(48);
const other = 'b'.repeat(48);
const chat = '/api/silicons/scout/chat';
const group = '/api/chats/g%3Acrew/chat';
let beetle, services, media, sandbox;
const messages = [];
const calls = [];
const drafts = new Map();
const dm = http.createServer(async (req, res) => {
  req.url = req.url.replace(/^\/api\/v1(?=\/)/, '');       // DM's API is under it, on its backend
  calls.push(req.url);
  const ok = (data) => res.end(JSON.stringify({ data }));
  let raw = '';
  for await (const c of req) raw += c;
  if (req.url === '/conversations') return ok({ id: `${me.id}::${JSON.parse(raw).data.participant_ids[0]}` });
  if (req.url === '/speech/transcriptions') return ok({ transcript: raw.length > 16 << 20 ? 'word '.repeat(10000) : 'Hello!' });
  const members = [me, { id: 'si:other' }, { id: 'c:ana' }, { id: 'si:gone', deleted: true }];
  if (req.url === '/groups/g%3Acrew' || req.url === '/conversations/g%3Acrew') {
    return ok({ id: 'g:crew', participants: members, group: { members, pending_invitations: [{ id: 'c:pending' }] } });
  }
  if (req.url.endsWith('/draft')) {
    const prev = drafts.get(req.url);
    if (req.method === 'GET') {
      if (prev) return ok(prev);
      res.writeHead(404);
      return res.end();
    }
    const { type, data } = JSON.parse(raw);
    assert.equal(type, 'put_draft');
    const version = prev?.version || 0;
    if (req.headers['if-match'] !== String(version)) { res.writeHead(409); return res.end(); }
    const draft = { ...data, version: version + 1 };
    drafts.set(req.url, draft);
    return ok(draft);
  }
  const match = /^\/conversations\/([^/]+)\/messages(?:\/(\w+))?/.exec(req.url);
  if (!match) { res.writeHead(404); return res.end(); }
  const conversation_id = decodeURIComponent(match[1]);
  if (match[2]) return ok(messages.find((m) => m['message-id'] === match[2]));
  if (req.method === 'GET') return ok({ items: messages.filter((m) => m.conversation_id === conversation_id) });
  const d = JSON.parse(raw).data;
  const attachment_details = [...(d.attachments || []), ...(d.voice ? [d.voice] : [])].map((a) => ({
    ...a, kind: a === d.voice ? 'voice' : 'attachment', url: a.permanent_url,
  }));
  const m = { ...d, sender: me, conversation_id, 'message-id': String(messages.length).padStart(3, '0'), attachment_details,
    attachments: attachment_details.map((a) => a.url), voice: d.voice && { ...d.voice, url: d.voice.permanent_url } };
  messages.push(m);
  return ok(m);
});

before(async () => {
  fs.mkdirSync(dir);
  services = await start({ dir });
  dm.listen(0, '127.0.0.1');
  await once(dm, 'listening');
  const url = `http://127.0.0.1:${dm.address().port}`;
  Object.assign(process.env, {
    BEETLE_DATA: data, SILICON_HOME: data, BEETLE_DEV: '0', BEETLE_ISOLATE: '0', BEETLE_FAKE_OMNI: '1',
    BEETLE_BIND: '127.0.0.1', BEETLE_PORT: '0', BEETLE_OWNERS: 'c:owner',
    SILICON_DM_BACKEND_URL: url, SILICON_BRIEFCASE_BACKEND_URL: services.urls.briefcase,
  });
  delete process.env.SILICON_BRIEFCASE_URL;
  const session = (account, apps) => ({ mode: 'interface', account, tokens: { apps: { dm: { access_token: 'dm' }, ...apps }, refreshed_at: Date.now() } });
  fs.writeFileSync(path.join(data, 'sessions.json'), JSON.stringify({
    [sid]: session(me, { briefcase: { access_token: TOKENS.briefcase } }),
    [other]: session({ id: 'c:owner', uuid: 'owner' }, {}),
  }));
  const capture = mock.method(http, 'createServer');
  await import('../server/index.js');
  beetle = capture.mock.calls[0].result;
  capture.mock.restore();
  if (!beetle.listening) await once(beetle, 'listening');
  media = await import('../server/media.js');
  sandbox = await import('../server/sandbox.js');
  const silicons = await import('../server/silicons.js');
  for (const handle of ['scout', 'river']) {
    const spec = silicons.draft({ handle, account: { id: 'c:owner' }, silicon: { uuid: handle } });
    silicons.save({ ...spec, guests: [me.id] });
  }
});
after(async () => {
  beetle?.close();
  dm.close();
  await services?.close();
  sandbox?.stopAll();
  fs.rmSync(data, { recursive: true, force: true });
});

const get = (route, headers = {}, body) => fetch(`http://127.0.0.1:${beetle.address().port}${route}`, {
  headers: { cookie: `beetle_sid=${sid}`, ...headers }, ...(body !== undefined ? { body, method: 'POST', duplex: 'half' } : {}),
});
const upload = async (where, bytes, name, query = '', headers = {}) => (await get(`${where}/upload${query}`, { 'X-Name': encodeURIComponent(name), ...headers }, bytes)).json();
const post = async (where, body, headers) => (await get(where, { 'Content-Type': 'application/json', ...headers }, JSON.stringify(body))).json();
const shares = (p) => services.state.shares.get(p.i) || [];

test('the whole DM attachment allowance survives a send and overflow is never truncated', () => {
  const attachments = Array.from({ length: 100 }, (_, i) => ({ ref: media.seal({ k: 'local', c: me.id, n: String(i) }) }));
  assert.equal(media.accept(attachments, { account: me }, 'chat').files.at(-1).n, '99');
  assert.throws(() => media.accept([...attachments, attachments[0]], { account: me }, 'chat'), /100 files/);
});

test('Briefcase starts receiving a chunked upload before the sender finishes', async () => {
  assert.ok(beetle.requestTimeout > 300000);
  const start = services.asked.length;
  const started = () => services.asked.slice(start).some((r) => r.path === '/api/v1/uploads');
  async function* chunks() {
    yield Buffer.from('first');
    for (let i = 0; i < 200 && !started(); i++) await delay(10);
    assert.ok(started());
    yield Buffer.from('last');
  }
  const { attachment } = await upload(chat, chunks(), 'stream.txt');
  assert.equal(attachment.size, 9);
  assert.equal(await (await get(attachment.url)).text(), 'firstlast');
});

test('a guest uploads over 25 MB into their own beetle/ and grants only the silicon read access on Send', async () => {
  const size = 26 * 1024 * 1024;
  assert.ok((await (await get('/api/chat/features')).json()).maxBytes >= size);
  const file = Buffer.alloc(size, 78);
  file.write('last', size - 4);
  const { attachment: a } = await upload(chat, file, '../report.pdf');
  assert.equal(a.size, size);
  assert.equal(a.name, 'report.pdf');
  const p = media.unseal(a.ref);
  assert.match(p.u, /^https:\/\/briefcase\.teamofsilicons\.com\/c:dev\/beetle\/[^/]+-report.pdf$/);
  assert.equal(fs.statSync(path.join(dir, 'beetle', path.basename(p.u))).size, size);
  assert.equal(fs.existsSync(path.join(data, 'uploads')), false);
  assert.deepEqual(shares(p), []);
  const body = { attachments: [a], nonce: 'test-nonce-001' };
  assert.equal((await post(chat, { attachments: [{ ref: a.url.split('u=')[1] }] })).error.code, 'wrong_chat');
  assert.equal((await post('/api/silicons/river/chat', body)).error.code, 'wrong_chat');
  assert.equal((await post(chat, body, { cookie: `beetle_sid=${other}` })).error.code, 'wrong_chat');
  assert.deepEqual(shares(p), []);
  const sent = await post(chat, body);
  assert.equal(sent.attachments[0].size, size);
  assert.equal(messages.at(-1).attachment_details[0].permanent_url, p.u);
  assert.deepEqual(shares(p).map((g) => [g.principal.type, g.principal.public_id, g.access]), [['silicon', 'si:scout', ['read']]]);
  assert.equal(services.state.links.size, 0);
  assert.ok(!calls.some((p) => p.includes('/uploads')));
  const history = await (await get(chat + '?peek=1')).json();
  const url = history.entries[0].attachments[0].url;
  const download = await get(url + '&download=1', { range: 'bytes=-4' });
  assert.equal(download.status, 206);
  assert.equal(await download.text(), 'last');
  assert.match(download.headers.get('content-disposition'), /attachment.*report\.pdf/);
  assert.equal(download.headers.get('cache-control'), 'private, no-store');
  assert.equal(services.asked.at(-1).path, `/api/v1/entries/${p.i}/download`);
  assert.equal(services.asked.at(-1).auth, 'Bearer ' + TOKENS.briefcase);
  assert.equal((await get(url, { cookie: `beetle_sid=${other}` })).status, 403);
  assert.equal((await post(chat, { attachments: [{ ref: url.split('u=')[1] }] })).error.code, 'wrong_chat');
  assert.deepEqual(media.uploadsOf({ ...messages.at(-1), conversation_id: 'other' }), []);
  assert.deepEqual(media.uploadsOf({ ...messages.at(-1), sender: { id: me.id, uuid: 'another' } }), []);
  const again = await post('/api/chat/forward', { from: { handle: 'scout' }, codes: [sent.code], to: [{ handle: 'river' }] });
  assert.equal(again.sent, 1);
  assert.deepEqual(shares(p).map((g) => g.principal.public_id), ['si:scout', 'si:river']);
});

test('concurrent same-name files are independent, and only joined chat members get access', async () => {
  const [first, second] = await Promise.all([1, 2].map((w) => upload(group, png(w, 3, [1, 2, 3]), 'résumé.png')));
  const a = first.attachment;
  const p = media.unseal(a.ref);
  const q = media.unseal(second.attachment.ref);
  assert.notEqual(p.i, q.i);
  assert.deepEqual([a.width, a.height, second.attachment.width], [1, 3, 2]);
  const body = { attachments: [a], nonce: 'test-nonce-002' };
  await post(group, body);
  await post(group, body);
  assert.deepEqual(shares(p).map((g) => g.principal.public_id).sort(), ['c:ana', 'si:other']);
  assert.deepEqual(shares(q), []);
  assert.equal(messages.at(-1).attachment_details[0].name, 'résumé.png');
  assert.ok(services.asked.filter((r) => r.method === 'POST').every((r) => r.key));
});

test('an hour of AAC streams through transcription and carries the full transcript on send', async () => {
  const { attachment } = await upload(chat, Buffer.alloc(28800000), 'walk.aac', '?voice=1&duration=3600000', { 'Content-Type': 'audio/aac' });
  assert.equal(attachment.duration, 3600000);
  assert.equal(attachment.transcript.length, 50000);
  assert.ok(attachment.url.length < 2048);
  await post(chat, { attachments: [attachment] });
  assert.equal(messages.at(-1).voice?.duration_milliseconds, 3600000);
  assert.equal(messages.at(-1).voice_transcript, attachment.transcript);
});

test('voice notes keep their transcript, and a failed file grant prevents message delivery', async () => {
  const { attachment } = await upload(chat, Buffer.from('voice'), 'voice.webm', '?voice=1&duration=700', { 'Content-Type': 'audio/webm' });
  assert.equal(attachment.transcript, 'Hello!');
  const sent = await post(chat, { attachments: [attachment] });
  assert.equal(sent.attachments[0].duration, 700);
  assert.equal(await (await get(sent.attachments[0].url)).text(), 'voice');
  const { attachment: lost } = await upload(chat, 'xyz', 'lost.txt');
  fs.unlinkSync(path.join(dir, 'beetle', path.basename(media.unseal(lost.ref).u)));
  const count = messages.length;
  assert.equal((await post(chat, { attachments: [lost] })).error.code, 'not_found');
  assert.equal(messages.length, count);
});

test('a pending share blocks delivery until the silicon accepts it, then retry reuses the grant', async () => {
  const { attachment } = await upload(chat, 'draft', 'pending.txt');
  const p = media.unseal(attachment.ref);
  const body = { attachments: [attachment], nonce: 'test-nonce-003' };
  const count = messages.length;
  services.state.review = 'si:scout';
  try {
    assert.equal((await post(chat, body)).error.code, 'share_pending');
    assert.equal(messages.length, count);
    shares(p)[0].pending_review = false;
    assert.equal((await post(chat, body)).attachments[0].name, 'pending.txt');
    assert.equal(shares(p).length, 1);
  } finally { delete services.state.review; }
});

test('missing Briefcase access, empty files and a public destination never fall back to DM', async () => {
  const count = calls.length;
  assert.equal((await upload(chat, 'abc', 'file.txt', '', { cookie: `beetle_sid=${other}` })).error.code, 'briefcase_sign_in');
  assert.equal((await upload(chat, '', 'empty.txt')).error.code, 'invalid_input');
  await upload(chat, 'private', 'draft.txt');
  const folder = services.asked.findLast((r) => r.path.endsWith('/link-access')).path.split('/')[4];
  services.state.links.set(folder, true);
  try { assert.equal((await upload(chat, 'abc', 'secret.txt')).error.code, 'shared_folder'); }
  finally { services.state.links.clear(); }
  assert.equal(calls.length, count);
});

test('private DM drafts round-trip without sharing and stale saves, clears and lost replies are safe', async () => {
  const url = (base, account = me.id) => `http://127.0.0.1:${beetle.address().port}${base}/draft?account=${encodeURIComponent(account)}`;
  const save = async (base, version, change, draft, previousChange) => (await fetch(url(base), {
    method: 'PUT', headers: { cookie: `beetle_sid=${sid}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ version, change, draft, previousChange }),
  })).json();
  const read = async (base) => (await fetch(url(base), { headers: { cookie: `beetle_sid=${sid}` } })).json();
  assert.equal((await fetch(url(chat))).status, 401);
  assert.equal((await fetch(url(chat), { headers: { cookie: `beetle_sid=${other}` } })).status, 403);
  for (const base of [chat, group]) {
    assert.equal((await post(base + '?account=other', { text: 'stale tab' })).error.code, 'wrong_account');
    assert.equal((await upload(base, 'private', 'private.txt', '?account=other')).error.code, 'wrong_account');
  }
  assert.deepEqual(await read(chat), { version: '', draft: null });
  const { attachment: photo } = await upload(group, png(5, 7, [1, 2, 3]), 'family.png', '', { 'Content-Type': 'image/png' });
  const { attachment: voice } = await upload(group, 'memo', 'my.m4a', '?voice=1&duration=4000', { 'Content-Type': 'audio/mp4' });
  const gif = { provider_id: 'abc', url: 'https://media.giphy.com/abc.gif', title: 'Hi' };
  const draft = { text: '  hello 🌍\n', replyTo: 'dm-001', attachments: [{ ...photo, local: 'PRIVATE-PATH' }, voice, { gif }] };
  const [first, concurrent] = await Promise.all([save(group, '', 'version01', draft), save(group, '', 'version01', draft)]);
  assert.deepEqual(concurrent, first);
  assert.equal(drafts.get('/conversations/g%3Acrew/draft').version, 1);
  assert.equal(first.draft.text, draft.text);
  assert.equal(first.draft.replyTo, draft.replyTo);
  assert.deepEqual(first.draft.attachments, [photo, voice, { kind: 'gif', url: gif.url, name: gif.title, preview: gif.url, gif }]);
  assert.deepEqual(await read(group), first);
  assert.deepEqual(shares(media.unseal(photo.ref)), []);
  assert.ok(!JSON.stringify([...drafts.values()]).includes('PRIVATE-PATH'));
  assert.deepEqual(await save(group, '', 'version01', draft), first);
  const { attachment: second } = await upload(group, Buffer.from('saved again'), 'note.aac', '?voice=1&duration=3000');
  assert.equal(second.mime, 'audio/aac');
  const multiple = await save(group, first.version, 'anotherVoice', { attachments: [voice, second] });
  assert.deepEqual(multiple.draft.attachments, [voice, second]);
  const next = await save(group, multiple.version, 'version02', { text: 'newer' });
  for (const stale of [draft, null]) assert.deepEqual(await save(group, first.version, 'version03', stale), { ...next, conflict: true });
  assert.deepEqual(await read(group), next);
  assert.equal((await save(group, next.version, 'version04', null)).draft, null);
  assert.equal((await read(group)).draft, null);
  assert.equal((await save(chat, '', 'wrongchat', draft)).error.code, 'wrong_chat');
  assert.equal((await save(chat, '', 'missing01', { attachments: [{ local: 'not uploaded' }] })).error.code, 'invalid_input');
  const { attachment: note } = await upload(chat, 'memo', 'note.m4a', '?voice=1&duration=4000', { 'Content-Type': 'audio/mp4' });
  const saved = await save(chat, '', 'silicon01', { text: 'scout', attachments: [note] });
  assert.equal(saved.draft.text, 'scout');
  const direct = '/api/chats/c%3Adev%3A%3Asi%3Ascout/chat';
  const same = await read(direct);
  assert.equal(same.version, saved.version);
  assert.equal(same.draft.attachments[0].voice, true);
  assert.equal(media.unseal(same.draft.attachments[0].ref).k, 'dm');
  assert.equal((await save(direct, same.version, 'silicon02', { text: 'resumed' })).draft.text, 'resumed');
  assert.equal((await read(chat)).draft.text, 'resumed');
  const resumed = await save(chat, saved.version, 'silicon03', { text: 'continued' }, 'silicon02');
  assert.equal(resumed.draft.text, 'continued');
  assert.deepEqual(await save(chat, saved.version, 'stale111', null, 'silicon02'), { ...resumed, conflict: true });
  assert.equal((await save(chat, saved.version, 'silicon04', null, 'silicon03')).draft, null);
  assert.equal((await read(group)).draft, null);
});
