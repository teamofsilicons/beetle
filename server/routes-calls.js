// The calls in a chat (calllog.js), and one of them opened: who was on it, its recording, what was said, a voicemail.
//
//   GET  /api/silicons/:h/calls, /api/chats/:cid/calls   ?since=<time>&until=<time> -> { calls }, oldest first
//        The ones placed from `since` up to `until`, both optional. An app asks once it shows a page of messages: since
//        the oldest of them (without it where the chat begins there), until the oldest it had before. A Ring that is
//        slow or away holds up no messages.
//   GET  /api/calls/:ringid/past?opus=1      { call, people, recording, voicemail, lines } (calllog.js, `past`)
//   GET  /api/calls/:ringid/recording?opus=1  { recording }: how it is now, while it is being made or comes from the archive
//   POST /api/calls/:ringid/recording/restore?opus=1  asks for it back from Ring's archive -> { recording }
//   GET  /api/calls/:ringid/audio?opus=1      the recording itself, with Range; `download=1`: as a file
//   GET  /api/calls/:ringid/voicemail?opus=1  the voicemail, the same way. Played, it is heard.
// `opus=1`: the app plays Opus in MP4. For one that doesn't, Ring makes a WAV, which takes a moment the first time.
import { Readable } from 'node:stream';
import * as calllog from './calllog.js';
import * as rail from './rail.js';
import * as ring from './ring.js';
import * as ringing from './ringing.js';
import * as silicons from './silicons.js';
import * as social from './social.js';
import { safeHeaders } from './media.js';
import { HttpError, bad } from './util.js';

const RINGID = /^[\w-]{1,128}$/;
const ringidOf = (params) => { if (!RINGID.test(params.ringid)) throw bad('That is not a call.'); return params.ringid; };
function timeOf(text, none) {
  if (text === undefined || text === '') return none;
  const t = Date.parse(text);
  if (!Number.isFinite(t)) throw bad('That is not a time.');
  return t;
}
const stretch = (query) => ({ since: timeOf(query.since, 0), until: timeOf(query.until, Infinity) });
const gone = () => new HttpError(404, 'not_found', 'There is nothing to play.');

// Ring's file, passed on with the part that was asked for.
async function play(session, what, { params, query, req, res }) {
  const link = await calllog.audio(session, ringidOf(params), what, query.opus === '1');
  if (!link) throw gone();
  const range = /^bytes=\d*-\d*$/.test(req.headers.range || '') ? { Range: req.headers.range } : {};
  const from = await fetch(link.url, { headers: range }).catch(() => null);
  if (!from || (!from.ok && from.status !== 416)) throw new HttpError(502, 'ring_error', 'Silicon Ring did not send it.', 'Try again in a while.');
  const mime = link.mime || from.headers.get('content-type') || 'audio/mp4';
  const name = `${String(query.name || (what === 'voicemail' ? 'Voicemail' : 'Call')).replace(/[\u0000-\u001f/\\]/g, ' ').slice(0, 120)}.${/wav/.test(mime) ? 'wav' : 'm4a'}`;
  const headers = safeHeaders({ m: mime, n: name }, query.download === '1');
  headers['Accept-Ranges'] = 'bytes';
  for (const h of ['content-length', 'content-range', 'etag']) if (from.headers.get(h)) headers[h] = from.headers.get(h);
  res.writeHead(from.status, headers);
  if (!from.body) return res.end();
  const body = Readable.fromWeb(from.body);
  res.on('close', () => body.destroy());
  return body.on('error', () => res.destroy()).pipe(res);
}

// The carbon reads the chat `key`: its missed calls are no news any more.
export function read(session, key) { if (calllog.saw(session.account.id, key)) rail.changed(session.account.id); }

// `thread(session, params)`: the conversation a route names, once the carbon is known to have Silicon DM.
export function routes(on, thread) {
  const some = async (session, query) => ({ ...stretch(query), groupOf: rail.groupOfThese(session), current: ringing.hears(session.account.id), there: await ring.available(session) });
  on('GET', '/api/silicons/:h/calls', async ({ params, session, query }) => {
    const spec = silicons.reachable(session, params.h);
    const how = await some(session, query);
    return { calls: how.there ? await calllog.of(session, { other: { id: spec.id, uuid: spec.uuid || null } }, how) : [] };
  });
  on('GET', '/api/chats/:cid/calls', async ({ params, session, query }) => {
    const cid = await thread(session, params);
    const how = await some(session, query);
    if (!how.there) return { calls: [] };
    const other = rail.directOther(session, cid);
    if (other) return { calls: await calllog.of(session, { other }, how) };
    const others = async () => (await social.chatInfo(session, cid)).members.filter((m) => !m.me && !m.deleted && !m.pending);
    return { calls: await calllog.of(session, { cid }, { ...how, others }) };
  });
  on('GET', '/api/calls/:ringid/past', ({ params, session, query }) => calllog.past(session, ringidOf(params), { opus: query.opus === '1', groupOf: rail.groupOfThese(session) }));
  on('GET', '/api/calls/:ringid/recording', async ({ params, session, query }) => ({ recording: calllog.recordingOf(await ring.recording(session, ringidOf(params), query.opus === '1')) }));
  on('POST', '/api/calls/:ringid/recording/restore', async ({ params, session, query }) => ({ recording: calllog.recordingOf(await ring.restore(session, ringidOf(params), query.opus === '1')) }));
  on('GET', '/api/calls/:ringid/audio', (ctx) => play(ctx.session, 'recording', ctx), { raw: true });
  on('GET', '/api/calls/:ringid/voicemail', (ctx) => play(ctx.session, 'voicemail', ctx), { raw: true });
}
