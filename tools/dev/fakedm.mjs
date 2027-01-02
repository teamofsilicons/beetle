// Silicon DM for a developer's Beetle, on 8798: the stand-in of test/standins/dm.js with a few people
// and chats in it, its files, and a Briefcase (4794) that takes uploads. How to start both: README.md here.
// FAKE_DM_PORT and FAKE_BRIEFCASE_PORT move them, for more than one at a time.
//
// Make things happen (curl, or a browser tab):
//   http://127.0.0.1:8798/dev/say?from=c:bo&text=Hello            in the chat with c:bo, or &in=g:trip
//   http://127.0.0.1:8798/dev/pin?in=g:trip&code=001&on=1         someone pins, or takes the pin off (&on=0)
//   http://127.0.0.1:8798/dev/react?in=g:trip&code=001&from=c:bo&emoji=👍
//   http://127.0.0.1:8798/dev/read?in=c:ana                       they read what you wrote
//   http://127.0.0.1:8798/dev/ask?from=c:hal                      a request Silicon DM holds back
//   http://127.0.0.1:8798/dev/fail?path=pin&status=503            calls whose path has this fail; no path: none do
//   POST http://127.0.0.1:8798/dev/past?in=c:lee                  a history: [{from, text, at}], oldest first. Nobody is told
//   http://127.0.0.1:8798/dev/slow?ms=1500                        every answer takes this long; 0: none does
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDm } from '../../test/standins/dm.js';
import { start, png } from '../../test/standins/services.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const files = path.join(here, '..', '..', '.claude', 'dev-data', 'dm-files');
const SITE = 'https://briefcase.teamofsilicons.com/c:dev';

// ---------- files ----------
function tone(seconds, hz) {
  const rate = 8000;
  const n = seconds * rate;
  const b = Buffer.alloc(44 + n);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate, 28); b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34); b.write('data', 36); b.writeUInt32LE(n, 40);
  for (let i = 0; i < n; i += 1) b[44 + i] = 128 + Math.round(40 * Math.sin((2 * Math.PI * hz * i) / rate) * Math.max(0, 1 - i / n));
  return b;
}
fs.mkdirSync(path.join(files, 'beetle'), { recursive: true });
const seed = { 'harbour.png': png(960, 640, [70, 130, 180]), 'field.png': png(720, 960, [120, 170, 90]), 'route.md': '# The route\n\nTrain at 9:10, then the ferry.\n\n- Tickets\n- Sun cream\n', 'costs.csv': 'Item,Cost\nTrain,48\nFerry,30\n', 'hello.wav': tone(6, 330), 'waves.wav': tone(9, 220), 'plan.pdf': '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj 3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 200]>>endobj\ntrailer<</Root 1 0 R>>\n' };
for (const [name, body] of Object.entries(seed)) fs.writeFileSync(path.join(files, name), body);
const file = (name, more = {}) => ({ permanent_url: `${SITE}/${name}`, name, size: fs.statSync(path.join(files, name)).size, ...more });

// ---------- people and chats ----------
const dm = createDm({ me: { id: 'c:dev', uuid: '00000000-0000-4000-8000-000000000000', display_name: 'Dev Carbon' } });
for (const [id, name] of [['c:ana', 'Ana Ruiz'], ['c:bo', 'Bo Chen'], ['c:cy', 'Cy Lindt'], ['c:zed', 'Zed Moor'], ['c:lee', 'Lee Park'], ['c:hal', 'Hal'], ['si:nova', 'Nova'], ['si:sol', 'Sol'], ['si:scout', 'Scout']]) dm.account({ id, display_name: name });
dm.contact('c:ana', 'Ana');
dm.contact('c:bo', 'Bo from work');
dm.contact('c:lee', 'Lee Park');
const ago = (minutes) => new Date(Date.now() - minutes * 60000).toISOString();

const ana = dm.direct('c:ana');
for (let i = 0; i < 260; i += 1) dm.put(ana, i % 3 ? 'c:ana' : 'c:dev', i === 4 ? 'The door code is 4417' : [`Day ${i + 1} of planning`, 'Sounds good to me', 'I will look at it tonight', 'What about the ferry?', 'Booked it'][i % 5], ago(4000 - i * 12));
dm.put(ana, 'c:ana', { message: 'Here is the harbour', attachments: [file('harbour.png', { width: 960, height: 640 })] }, ago(600));
dm.put(ana, 'c:ana', { message: '', attachments: [file('route.md'), file('costs.csv')] }, ago(580));
dm.put(ana, 'c:dev', { message: 'Timetable is on https://example.com/ferries and the map on https://example.org/map' }, ago(560));
dm.put(ana, 'c:ana', { message: '', voice: { ...file('hello.wav'), content_type: 'audio/wav', duration_milliseconds: 6000 }, voice_transcript: 'Hello, I am at the station' }, ago(540));
dm.put(ana, 'c:ana', { message: 'The sound of the sea', attachments: [file('waves.wav', { duration_milliseconds: 9000 })] }, ago(530));
dm.put(ana, 'c:dev', { message: '', attachments: [file('field.png', { width: 720, height: 960 }), file('plan.pdf')] }, ago(500));
dm.put(ana, 'c:ana', 'See you Friday at ten', ago(300));

const bo = dm.direct('c:bo');
dm.put(bo, 'c:dev', 'Did you send the figures?', ago(90));
dm.put(bo, 'c:bo', 'Yes, this morning', ago(80));

dm.group('g:trip', 'Trip to the coast', ['c:ana', 'c:bo', 'c:zed', 'si:nova']);
dm.put('g:trip', 'c:ana', 'Who brings the tent?', ago(70));
dm.put('g:trip', 'c:zed', 'I can, @c:bo has the poles', ago(66));
dm.put('g:trip', 'si:nova', 'I made a **list** of what is left to pack.', ago(60));
dm.put('g:trip', 'c:dev', 'Thanks @si:nova', ago(55));
dm.put('g:trip', 'c:ana', 'See you all there, @c:dev too', ago(52));

const scout = dm.direct('si:scout');
dm.put(scout, 'c:dev', 'Hello there', ago(50));
dm.put(scout, 'si:scout', 'Hi! What do you need?', ago(49));
dm.put(scout, 'c:dev', 'Find me a ferry on Friday', ago(48));
dm.put(scout, 'si:scout', 'There are three. The **9:40** gets you there by noon.', ago(47));

dm.put(dm.direct('c:cy'), 'c:cy', 'Hi, we met on the train. I found your book!', ago(20));
dm.put(dm.direct('si:sol'), 'si:sol', 'I help with gardens. Shall I look at yours?', ago(15));
for (const code of ['004', '078']) dm.pin(ana, code, true);
dm.pin('g:trip', '000', true);
// A group of one's own, with more people than fit, some of them there now, one invited, and pictures: one of them from
// somebody whose files can't be had (they sent it before the carbon joined, and aren't signed in to Beetle).
for (const [id, name] of [['c:ivy', 'Ivy Okafor'], ['c:jon', 'Jon Bell'], ['c:kim', 'Kim Sato'], ['c:liv', 'Liv Berg'], ['c:max', 'Max Roth'], ['c:noa', 'Noa Levi'], ['c:oz', 'Oz Demir']]) dm.account({ id, display_name: name });
dm.group('g:garden', 'Community garden', ['c:ana', 'c:bo', 'c:ivy', 'c:jon', 'c:kim', 'c:liv', 'c:max', 'c:noa', 'c:oz', 'si:sol', 'si:nova'], ['c:dev', 'c:ivy']);
Object.assign(dm.convs.get('g:garden').group, { description: 'Who waters what, and when the beds are ready.', invited: ['c:cy', 'c:lee'] });
for (const id of ['c:ana', 'c:kim', 'si:sol']) dm.presence.set(id, { availability: 'online', activity: null });
dm.put('g:garden', 'c:ivy', { message: 'How it looked in spring', attachments: [{ permanent_url: 'https://briefcase.teamofsilicons.com/c:ivy/spring.jpg', name: 'spring.jpg', size: 245000, width: 1200, height: 900 }] }, ago(9000));
dm.put('g:garden', 'c:ana', { message: '', attachments: [file('field.png', { width: 720, height: 960 }), file('harbour.png', { width: 960, height: 640 })] }, ago(200));
dm.put('g:garden', 'c:bo', { message: 'The plan, and the plot map https://example.org/map', attachments: [file('plan.pdf')] }, ago(190));
dm.put('g:garden', 'si:sol', 'The tomatoes want water by **Friday**.', ago(180));
dm.pin('g:garden', '003', true);
// Silicon DM's own public art, so a sticker can be seen as it really looks.
dm.packs.push({ id: 'pack-smileys', name: 'Smileys', stickers: [['1f600', '😀'], ['1f602', '😂'], ['1f60d', '😍']].map(([id, emoji]) => ({ id, emoji, image_url: `https://dm.teamofsilicons.com/sticker-art/smileys/${id}.webp` })) });
dm.packs.push({ id: 'pack-bo', name: 'Bo’s own', owner: 'c:bo', away: true, stickers: ['harbour.png', 'field.png'].map((name, i) => ({ id: `bo-${i}`, emoji: ['⛵', '🌾'][i], image_url: `${SITE}/${name}` })) });
dm.put(bo, 'c:bo', { message: '', sticker: { id: 'bo-0' } }, ago(78));
dm.packs.push({ id: 'pack-sea', name: 'Sea', stickers: [['crab', '🦀'], ['wave', '🌊'], ['sun', '☀️']].map(([id, emoji]) => ({ id, emoji, image_url: `https://art.invalid/${id}.webp` })) });      // art that can't be had

// ---------- the servers ----------
const port = Number(process.env.FAKE_DM_PORT) || 8798;
const briefcase = Number(process.env.FAKE_BRIEFCASE_PORT) || 4794;
const services = await start({ dir: files, ports: { briefcase } });
const open = async () => { const root = await (await fetch(`${services.urls.briefcase}/api/v1/drives`, { headers: { Authorization: 'Bearer dev-briefcase' } })).json(); const list = await (await fetch(`${services.urls.briefcase}/api/v1/entries?parent_id=${root.items[0].root_id}`, { headers: { Authorization: 'Bearer dev-briefcase' } })).json(); for (const e of list.items) if (e.name !== 'beetle') services.state.links.set(e.id, true); };
await open();
let failing = null;
let slow = 0;
dm.fail = (method, p) => (failing && p.includes(failing.path) ? { status: failing.status, code: 'standin_failed', message: 'Silicon DM is having a moment.' } : null);
const cidOf = (v) => (dm.convs.has(v) ? v : dm.direct(v));

http.createServer(async (req, res) => {
  const parts = [];
  for await (const c of req) parts.push(c);
  const u = new URL(req.url, 'http://x');
  const q = u.searchParams;
  const say = (status, body, type = 'application/json') => { res.writeHead(status, { 'Content-Type': type }); res.end(type === 'application/json' ? JSON.stringify(body) : body); };
  try {
    if (u.pathname.startsWith('/dev/')) {
      const what = u.pathname.slice(5);
      if (what === 'say') return say(200, { code: dm.say(cidOf(q.get('in') || q.get('from')), q.get('from'), q.get('text') || 'Hello') });
      if (what === 'past') { const list = JSON.parse(Buffer.concat(parts).toString('utf8')); const c = cidOf(q.get('in')); for (const m of list) dm.put(c, m.from, m.text, m.at); return say(200, { put: list.length }); }
      if (what === 'pin') return say(200, dm.pin(cidOf(q.get('in')), q.get('code'), q.get('on') !== '0'));
      if (what === 'react') return say(200, dm.react(cidOf(q.get('in')), q.get('code'), q.get('from'), q.get('emoji')));
      if (what === 'read') { dm.receive(cidOf(q.get('in'))); return say(200, { ok: true }); }
      if (what === 'ask') return say(200, { id: dm.ask(q.get('from')) });
      if (what === 'fail') { failing = q.get('path') ? { path: q.get('path'), status: Number(q.get('status')) || 503 } : null; return say(200, { failing }); }
      if (what === 'slow') { slow = Number(q.get('ms')) || 0; return say(200, { slow }); }
      if (what === 'asked') return say(200, dm.asked.slice(-60));
      return say(404, { error: 'unknown' });
    }
    // DM's own file service. A picture for a sticker comes in here, and is a public Briefcase link after.
    if (u.pathname === '/api/interface/uploads' && req.method === 'POST') {
      const name = path.basename(q.get('name') || 'picture.png');
      fs.writeFileSync(path.join(files, name), Buffer.concat(parts));
      await open();                                                     // readable by everyone, as DM's are
      return say(200, { type: 'upload', data: { url: `${SITE}/${name}`, name } });
    }
    // And a public link, handed over.
    if (u.pathname === '/api/interface/uploads/file') {
      const name = decodeURIComponent(new URL(q.get('url')).pathname.split('/public/c:dev/')[1] || decodeURIComponent(new URL(q.get('url')).pathname).split('/c:dev/')[1] || '');
      const f = path.join(files, name);
      if (!name || !f.startsWith(files) || !fs.existsSync(f)) return say(404, { error: { code: 'not_found', message: 'No such file.' } });
      const type = { png: 'image/png', wav: 'audio/wav', pdf: 'application/pdf', md: 'text/markdown', csv: 'text/csv', jpg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', webm: 'video/webm', mp4: 'video/mp4' }[name.split('.').pop()] || 'application/octet-stream';
      const body = fs.readFileSync(f);
      const r = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || '');
      if (r) { const from = Number(r[1]); const to = r[2] ? Number(r[2]) : body.length - 1; res.writeHead(206, { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Content-Range': `bytes ${from}-${to}/${body.length}`, 'Content-Length': to - from + 1 }); return res.end(body.subarray(from, to + 1)); }
      res.writeHead(200, { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Content-Length': body.length });
      return res.end(body);
    }
    if (u.pathname.endsWith('/speech/transcriptions')) return say(200, { data: { transcript: 'What was said in it', language: 'en', duration_milliseconds: 2000 } });
    const p = u.pathname.replace(/^\/api\/v1/, '');
    if (slow && p !== '/sync') await new Promise((done) => { setTimeout(done, slow); });
    const raw = Buffer.concat(parts).toString('utf8');
    const got = await dm.answer(req.method, p, q, raw ? JSON.parse(raw) : null, req.headers);
    return say(got.status, got.body);
  } catch (e) { return say(e.status || 500, { data: { error: { code: e.code || 'standin_broke', message: String(e.message || e) } } }); }
}).listen(port, '127.0.0.1', () => console.log(`fake dm on ${port}, briefcase on ${briefcase}`));
