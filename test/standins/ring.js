// A stand-in for Silicon Ring 1.2 on this machine, for tests and for a developer's Beetle. It keeps to what
// Ring's guide for Interfaces says (https://backend.ring.teamofsilicons.com/v1/interface.md) of devices, calls,
// moving a call and sending one to another device, over HTTP and its live socket. No sound: a call's media goes
// nowhere, unless a LiveKit runs on this machine too (`livekit`, tools/dev/fakering.mjs). It also answers for Silicon Accounts where a sign-in's tokens are concerned (`accounts`).
//
//   const ring = await createRing({ me: { id: 'c:dev', uuid: '…', display_name: 'Dev' } });
//   env: RING_API_URL and ACCOUNTS_URL = ring.url, a token from ring.issue()
//   ring.signIns(['mac', 'phone'])   what a Beetle's sessions.json holds for those: { sids, sessions }
//   const id = ring.app({ name: 'Pixel 9', platform: 'android', online: true });     Ring's own app on a phone
//   ring.calls('si:scout')          a call from someone, ringing; a third argument { video: true }: a video call
//   ring.on(ringid, device, { muted, camera })   ... answered there
//   ring.joins(ringid, 'si:scout')  somebody rung picks up        ring.declines(ringid, id)     ring.misses(ringid, id)
//   ring.leaves(ringid, id)         and goes: the call goes on while two are on it, or one and somebody still rung
//   ring.busy.add('si:juniper')     a silicon on another call: an invitation rings nobody, its state is busy
//   ring.picksUp = false            who is called from Beetle only rings, until ring.joins or the like
//   ring.ringFor = 60000            how long an invitation rings, then it is missed
//   ring.removes(ringid, id, by)    takes them off it, or stops ringing them: `by` an id, or whoever placed the call
//   ring.can.delete('join')         a Ring that can't do that yet: remove, join or screen_share (Beetle asks every 10 minutes)
//   ring.take(ringid, device)       “Switch to this device”, in Ring's app        ring.end(ringid)
//   ring.remove(device)             taken off the list from another device
//   ring.past({ from: 'c:ana', to: 'c:dev', at, … })    a call that was (see there): `t.ago` minutes ago, who joined, what was said
//   ring.devices()                  what the person sees in Ring     ring.online(device)
//   ring.asked                      every request and socket: { method, path, headers, body, sees }; `sees`: it said that
//                                   the app lets silicons see video (X-Ring-Supports), and only then does the grant it
//                                   brings back say so (media.silicon_video), each grant anew
//   ring.sent                       every frame: { device, type, data }
//   ring.say(type, data)            any frame, to every socket
//   ring.offerFor = 60000           how long an offer stands         ring.old = true   a Ring from before 1.1, with no video
//   ring.ended.add('refresh-…')     Accounts ended that sign-in      await ring.close()
import crypto from 'node:crypto';
import http from 'node:http';

const uuidOf = (text) => { const h = crypto.createHash('sha1').update(String(text)).digest('hex'); return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`; };
const PLATFORMS = ['ios', 'ipados', 'macos', 'android', 'windows', 'linux', 'web'];
class No extends Error { constructor(status, code, message) { super(message || code); Object.assign(this, { status, code }); } }
const UNKNOWN = /^(c|si):nobody/;          // no such account
const live = (c) => ['ringing', 'active', 'voicemail'].includes(c.state);

const b64 = (v) => Buffer.from(JSON.stringify(v)).toString('base64url');
// `livekit`: { url, key, secret } of a LiveKit that is running, for calls with real sound and video.
export async function createRing({ me = { id: 'c:dev', display_name: 'Dev' }, port = 0, livekit = null } = {}) {
  const ME = { kind: 'carbon', uuid: uuidOf(me.id), pfp_url: null, ...me };
  const person = (id, name) => ({ id, uuid: uuidOf(id), kind: id.startsWith('si:') ? 'silicon' : 'carbon', display_name: name || id.replace(/^\w+:/, '').replace(/^./, (c) => c.toUpperCase()), pfp_url: null });
  const devices = new Map();               // device_id -> { …, key, outAt }
  const calls = new Map();
  const offers = new Map();                // ringid -> { offer, timer }
  const sockets = new Set();
  const t = { asked: [], sent: [], ended: new Set(), offerFor: 60000, ringFor: 60000, busy: new Set(), picksUp: true, can: new Set(['remove', 'join', 'screen_share']), old: false, me: ME };
  const replies = new Map();               // path and Idempotency-Key -> { body, out }
  let n = 0;
  const at = () => new Date().toISOString();
  // A token of Accounts': readable, and good for half an hour.
  t.issue = () => `h.${Buffer.from(JSON.stringify({ sub: ME.uuid, n: n += 1, issued: Date.now() + n / 1000, exp: Math.floor(Date.now() / 1000) + 1800 })).toString('base64url')}.s`;
  const readToken = (headers) => { try { return JSON.parse(Buffer.from(/^Bearer h\.(.+)\.s$/.exec(headers.authorization || '')[1], 'base64url').toString()); } catch { throw new No(401, 'unauthenticated', 'Not a token for Ring.'); } };

  function deviceOf(headers) {
    const token = readToken(headers);
    if (token.exp * 1000 < Date.now()) throw new No(401, 'session_expired', 'The token ran out.');
    const key = t.old ? undefined : headers['x-ring-device'];
    if (key !== undefined && !/^[\w.:-]{8,128}$/.test(key)) throw new No(400, 'invalid_input', 'X-Ring-Device must be 8 to 128 letters, digits, - _ . or :.');
    const id = `dev_${crypto.createHash('sha1').update(`${ME.uuid}|${key || ''}`).digest('hex').slice(0, 20)}`;
    const d = devices.get(id);
    if (d && token.issued <= d.outAt) throw new No(401, 'session_expired', 'This device was signed out.');
    if (!d || d.gone) devices.set(id, { device_id: id, name: 'Silicon Interface', platform: null, app: null, app_version: null, ring_enabled: true, push: [], outAt: d?.outAt || 0, last_seen_at: at() });
    return devices.get(id);
  }
  const isOnline = (id) => [...sockets].some((s) => s.device === id);
  const shown = (d, current) => ({ device_id: d.device_id, name: d.name, platform: d.platform, ...(t.old ? {} : { app: d.app, app_version: d.app_version }), online: !!d.online || isOnline(d.device_id), ring_enabled: d.ring_enabled, current: d.device_id === current, push: d.push, last_seen_at: d.last_seen_at });
  const brief = (id) => { const d = devices.get(id); return { device_id: id, name: d?.name || null, platform: d?.platform || null, ...(t.old ? {} : { app: d?.app || null }) }; };
  t.devices = () => [...devices.values()].filter((d) => !d.gone).map((d) => shown(d));
  t.online = (id) => shown(devices.get(id)).online;
  t.app = ({ name, platform, online = true, push = [], ring_enabled = true }) => { const device_id = `dev_app_${n += 1}`; devices.set(device_id, { device_id, name, platform, app: 'Ring', app_version: '1.1.0', online, push, ring_enabled, outAt: 0, last_seen_at: at() }); return device_id; };

  // ---------- the live socket ----------
  function write(s, op, data) {
    const b = Buffer.from(data);
    const head = b.length < 126 ? Buffer.from([0x80 | op, b.length]) : Buffer.concat([Buffer.from([0x80 | op, 126]), Buffer.from([b.length >> 8, b.length & 255])]);
    if (!s.socket.destroyed) s.socket.write(Buffer.concat([head, b]));
  }
  const say = (s, type, data) => { t.sent.push({ device: s.device, type, data }); write(s, 1, JSON.stringify({ type, at: at(), data })); };
  const all = (type, data) => { for (const s of sockets) say(s, type, data); };
  function shut(s, code) {
    sockets.delete(s);
    write(s, 8, Buffer.from([code >> 8, code & 255]));
    s.socket.end();
  }
  t.cut = (id, code = 1012) => { for (const s of [...sockets]) if (!id || s.device === id) shut(s, code); };
  function frames(s, chunk) {
    s.buf = Buffer.concat([s.buf, chunk]);
    while (s.buf.length >= 6) {
      const op = s.buf[0] & 15;
      let len = s.buf[1] & 127;
      let from = 2;
      if (len === 126) { len = s.buf.readUInt16BE(2); from = 4; }
      if (s.buf.length < from + 4 + len) return;
      const mask = s.buf.subarray(from, from + 4);
      const data = Buffer.from(s.buf.subarray(from + 4, from + 4 + len)).map((x, i) => x ^ mask[i % 4]);
      s.buf = s.buf.subarray(from + 4 + len);
      if (op === 8) { sockets.delete(s); write(s, 8, data); s.socket.end(); return; }
      if (op === 1 && data.toString() === '{"type":"ping"}') write(s, 1, '{"type":"pong"}');
    }
  }

  // ---------- calls ----------
  const mine = (c) => c.participants.find((p) => p.account.uuid === ME.uuid);
  const need = (ringid) => { const c = calls.get(ringid); if (!c) throw new No(404, 'not_found', 'No such call.'); if (!live(c)) throw new No(409, 'call_ended', 'The call ended.'); return c; };
  const supports = (headers) => String(headers['x-ring-supports'] || '').split(',').some((x) => x.trim() === 'silicon_video');
  // A token for its room, as Ring makes one: a microphone, and a camera or a screen.
  function pass(identity, room) {
    if (!livekit) return { url: 'ws://127.0.0.1:1', token: `media-${n += 1}` };
    const said = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ iss: livekit.key, sub: identity, nbf: 0, exp: Math.floor(Date.now() / 1000) + 3600, video: { room, roomJoin: true, canSubscribe: true, canPublish: true, canPublishData: true, canPublishSources: ['microphone', 'camera', ...(t.can.has('screen_share') ? ['screen_share'] : [])] } })}`;
    return { url: livekit.url, token: `${said}.${crypto.createHmac('sha256', livekit.secret).update(said).digest('base64url')}` };
  }
  t.passes = (ringid, id) => pass(inRoom(person(id)), ringid);
  const grant = (d, sees, ringid) => ({ ...pass(`carbon:${ME.uuid}:${d}`, ringid), identity: `carbon:${ME.uuid}:${d}`, expires_at: new Date(Date.now() + 3600000).toISOString(), ...(t.old ? {} : { silicon_video: sees }) });
  function drop(ringid, by) {
    const o = offers.get(ringid);
    if (!o) return;
    clearTimeout(o.timer);
    offers.delete(ringid);
    if (by) all('call.handoff_withdrawn', { ringid, by: brief(by) });
  }
  // Who somebody else is in the call's room.
  const inRoom = (a) => (a.kind === 'silicon' ? `rep:${a.uuid}` : `carbon:${a.uuid}:dev_1`);
  function begin(from, to, state, video = false, ringid = `ring_${n += 1}`) {
    const inv = { invitation_id: `inv_${ringid}`, from, to, state: 'ringing', silenced: false, created_at: at(), expires_at: new Date(Date.now() + 45000).toISOString() };
    const c = { ringid, state, created_at: at(), answered_at: null, created_by: from, ...(t.old ? {} : { video }), participants: [{ account: from, state: 'joined', device: null, media_identity: inRoom(from) }], invitations: [inv] };
    calls.set(ringid, c);
    return c;
  }
  // One more invitation, as POST /v1/calls/{ringid}/invite makes it (Ring's calls/engine.rs, `invite`).
  function invite(c, to) {
    const busy = to.kind === 'silicon' && (t.busy.has(to.id) || [...calls.values()].some((o) => o !== c && live(o) && o.participants.some((p) => p.state === 'joined' && p.account.id === to.id)));
    const inv = { invitation_id: `inv_${n += 1}`, ringid: c.ringid, from: ME, to, state: busy ? 'busy' : 'ringing', reason: null, silenced: false, created_at: at(), expires_at: new Date(Date.now() + t.ringFor).toISOString() };
    c.invitations.push(inv);
    if (!busy) rings.add(setTimeout(() => { if (inv.state === 'ringing' && live(c)) stops(c, inv, 'missed'); }, t.ringFor));
    all('call.updated', { call: c });
    return inv;
  }
  const rings = new Set();
  const rung = (ringid, id) => { const c = calls.get(ringid); const inv = c?.invitations.find((i) => i.to.id === id && i.state === 'ringing'); if (!inv) throw new No(409, 'invitation_not_ringing', `${id} is not being rung.`); return [c, inv]; };
  // A ring that stopped, or somebody who left: whether the call goes on (`settle` and `continuation` there).
  function settle(c, reason) {
    const on = c.participants.filter((p) => p.state === 'joined').length;
    const ringing = c.invitations.some((i) => i.state === 'ringing');
    if (c.state === 'ringing' ? ringing : on > 1 || (on === 1 && ringing)) all('call.updated', { call: c });
    else t.end(c.ringid, c.state === 'ringing' ? reason : 'completed');
  }
  function stops(c, inv, state) { inv.state = state; settle(c, state); }
  function join(c, d) {
    const p = mine(c) || (c.participants.push({ account: ME }), mine(c));
    const was = p.state === 'joined' ? p.device?.device_id : null;
    delete p.removed;
    Object.assign(p, { state: 'joined', device: brief(d), media_identity: `carbon:${ME.uuid}:${d}` });
    return was && was !== d ? was : null;
  }
  // Whoever asks for a call's audio has it from then on.
  function take(c, d) {
    const { muted = false, camera = false } = mine(c) || {};
    const from = join(c, d);
    if (from) {
      drop(c.ringid);
      all('call.handoff', { ringid: c.ringid, device_id: d, device: brief(d) });
      all('call.updated', { call: c });
    }
    return from ? { from: brief(from), muted, camera } : null;
  }
  t.say = all;                             // any frame, to every socket
  t.calls = (id = 'si:scout', state = 'ringing', { video = false, ringid } = {}) => { const c = begin(person(id), ME, state, video, ringid); all('call.incoming', { call: c, invitation: c.invitations[0] }); return c.ringid; };
  t.on = (ringid, device, { muted = false, camera = false } = {}) => { const c = calls.get(ringid); c.state = 'active'; c.answered_at = at(); c.invitations[0].state = 'accepted'; join(c, device); Object.assign(mine(c), { muted, camera }); if (camera) c.video = true; all('call.updated', { call: c }); };
  t.take = (ringid, device) => take(calls.get(ringid), device);
  t.joins = (ringid, id) => {
    const [c, inv] = rung(ringid, id);
    Object.assign(inv, { state: 'accepted', answered_at: at() });
    if (c.state === 'ringing') Object.assign(c, { state: 'active', answered_at: at() });
    const was = c.participants.find((p) => p.account.id === id);
    if (was) { was.state = 'joined'; delete was.removed; } else c.participants.push({ account: inv.to, state: 'joined', device: null, media_identity: inRoom(inv.to) });
    all('call.updated', { call: c });
  };
  t.declines = (ringid, id) => stops(...rung(ringid, id), 'declined');
  t.misses = (ringid, id) => stops(...rung(ringid, id), 'missed');
  t.leaves = (ringid, id) => {
    const c = calls.get(ringid);
    const p = c.participants.find((x) => x.account.id === id && x.state === 'joined');
    if (!p) throw new No(403, 'not_participant', 'Not in it.');
    if (c.state === 'ringing' && c.created_by.id === id) { t.end(ringid, 'cancelled'); return; }
    Object.assign(p, { state: 'left', left_at: at() });
    settle(c);
  };
  // As POST /v1/calls/{ringid}/remove: whoever placed the call may remove anyone, others whom they invited.
  t.removes = (ringid, id, by = calls.get(ringid)?.created_by.id) => {
    const c = need(ringid);
    if (by === id) throw new No(400, 'invalid_input', 'Leave the call instead.');
    if (c.participants.find((p) => p.account.id === by)?.state !== 'joined') throw new No(403, 'not_participant', 'Not in it.');
    const p = c.participants.find((x) => x.account.id === id && x.state === 'joined');
    const inv = c.invitations.find((i) => i.to.id === id && i.state === 'ringing');
    if (!p && !inv) throw new No(409, 'conflict', `${id} is not on this call.`);
    if (c.created_by.id !== by && !c.invitations.some((i) => i.to.id === id && i.from.id === by)) throw new No(403, 'forbidden', 'Only whoever placed the call, or invited them, can remove them.');
    if (p) Object.assign(p, { state: 'left', left_at: at(), removed: true });
    if (inv) inv.state = 'cancelled';
    settle(c, 'cancelled');
    return c;
  };
  t.end = (ringid, reason = 'completed') => { const c = calls.get(ringid); drop(ringid); Object.assign(c, { state: 'ended', end_reason: reason, ended_at: at() }); for (const i of c.invitations) if (i.state === 'ringing') i.state = 'cancelled'; for (const p of c.participants) p.state = 'left'; all('call.ended', { call: c }); };
  t.call = (ringid) => calls.get(ringid);
  // ---------- calls that were ----------
  // { ringid?, from = me, to, at (ms or ISO), took (ms; 0: nobody took it), state: 'missed' | 'declined' | 'busy', video,
  //   with: [{ id, after, left, state }] (rung in later, `after` ms; `left`: ms into the call), said: [{ by, ms, text }],
  //   recording: 'ready' | 'processing' | 'archived' | 'restoring' | 'none', voicemail: { text, ms }, audio: Buffer }
  const isWav = (b) => b.subarray(0, 4).toString() === 'RIFF';
  const pasts = new Map();                 // ringid -> { said, recording, voicemail, audio }
  t.past = ({ ringid = `ring_past_${n += 1}`, from = ME.id, to, at: when = Date.now() - 3600000, took = 240000, state = 'missed', video = false, with: more = [], said = [], recording = took ? 'ready' : 'none', voicemail = null, audio = Buffer.alloc(4000, 7) }) => {
    const acct = (id) => (id === ME.id ? ME : person(id));
    const start = typeof when === 'string' ? Date.parse(when) : when;
    const iso = (ms) => new Date(start + ms).toISOString();
    const rungFor = 5000;
    const ends = took ? rungFor + took : 30000;
    const inv = (who, by, after, s) => ({ invitation_id: `inv_${n += 1}`, ringid, from: acct(by), to: acct(who), state: s, reason: null, silenced: false, created_at: iso(after), expires_at: iso(after + 60000), answered_at: s === 'accepted' ? iso(after + rungFor) : null });
    const on = [{ id: from, came: 0 }, ...(took ? [{ id: to, came: rungFor }] : []), ...more.filter((m) => (m.state || 'accepted') === 'accepted').map((m) => ({ id: m.id, came: (m.after || 0) + rungFor, left: m.left, removed: m.removed, by: m.by || from }))];
    const vm = voicemail ? { voicemail_id: `vm_${n += 1}`, ringid, from: acct(from), to: acct(to), reason: 'missed', decline_reason: null, created_at: iso(ends), duration_ms: voicemail.ms || 9000, audio_status: 'ready', transcript: voicemail.text || '', transcript_status: 'ready', read: false } : null;
    const c = {
      ringid, state: 'ended', created_at: iso(0), answered_at: took ? iso(rungFor) : null, ended_at: iso(ends), end_reason: took ? 'completed' : state, created_by: acct(from), video,
      participants: on.map((p) => ({ account: acct(p.id), state: 'left', joined_at: iso(p.came), left_at: iso(p.left ?? ends), invited_by: p.by ? acct(p.by) : null, device: null, media_identity: inRoom(acct(p.id)), ...(p.removed ? { removed: true } : {}) })),
      invitations: [inv(to, from, 0, took ? 'accepted' : state), ...more.map((m) => inv(m.id, m.by || from, m.after || 0, m.state || 'accepted'))],
      recording: { status: ['archived', 'restoring'].includes(recording) ? 'ready' : recording, duration_ms: took || null }, voicemail_id: vm?.voicemail_id || null,
    };
    calls.set(ringid, c);
    const entry = (kind, ms, actor, text = null, data = {}) => ({ kind, at: iso(ms), offset_ms: Math.max(0, ms - rungFor), actor: actor ? acct(actor) : null, text, data });
    const rows = [entry('call_started', 0, from), ...on.slice(1).map((p, i) => entry(i ? 'joined' : 'answered', p.came, p.id)), ...on.filter((p) => p.left !== undefined).map((p) => entry('left', p.left, p.id)), ...said.map((x) => entry('speech', rungFor + x.ms, x.by, x.text)), entry('call_ended', ends, null)];
    pasts.set(ringid, { said: rows.sort((a, b) => Date.parse(a.at) - Date.parse(b.at)).map((r, i) => ({ seq: i + 1, ...r })), recording, voicemail: vm, audio, ms: took });
    return ringid;
  };
  t.pastOf = (ringid) => pasts.get(ringid);
  const theirs = (id) => { const c = calls.get(id); if (!c) throw new No(404, 'not_found', 'No such call.'); if (!c.participants.some((p) => p.account.id === ME.id) && !c.invitations.some((i) => i.to.id === ME.id)) throw new No(403, 'not_participant', 'Not yours to see.'); return c; };
  const recordingOf = (id, headers) => {
    const c = theirs(id);
    if (!c.participants.some((p) => p.account.id === ME.id)) throw new No(403, 'not_participant', 'Only who was on the call may play it.');
    const p = pasts.get(id);
    const opus = String(headers['x-ring-supports'] || '').includes('opus_audio');
    if (!p || p.recording === 'none') return { status: 'none', duration_ms: null };
    if (p.recording === 'processing') return { status: 'processing', duration_ms: null };
    const storage = ['archived', 'restoring'].includes(p.recording) ? p.recording : 'available';
    return { status: 'ready', duration_ms: p.ms, storage, mime_type: opus && !isWav(p.audio) ? 'audio/mp4' : 'audio/wav', ...(storage === 'available' ? { url: `${t.url}/files/${id}.${opus ? 'm4a' : 'wav'}`, expires_at: at() } : {}), ...(storage === 'restoring' ? { ready_by: new Date(Date.now() + 12 * 3600000).toISOString() } : {}) };
  };
  t.newest = () => [...calls.keys()].at(-1);
  t.out = (id) => { const d = devices.get(id); d.outAt = Date.now() + 1000; d.gone = true; for (const s of [...sockets]) if (s.device === id) { say(s, 'session.revoked', {}); shut(s, 4401); } };
  t.remove = t.out;

  const lacks = (what) => { if (t.old || !t.can.has(what)) throw new No(404, 'not_found', 'No such route.'); };
  const routes = [
    ['GET', '/v1/meta', () => ({ version: t.old ? '1.0.0' : '1.2.0', features: t.old ? [] : ['video', 'silicon_video', 'handoff', 'interface_devices', 'webhook', ...t.can] })],
    ['GET', '/v1/me', (d) => ({ account: ME, device: shown(d, d.device_id) })],
    ['GET', '/v1/devices', (d) => ({ items: [...devices.values()].filter((x) => !x.gone).map((x) => shown(x, d.device_id)) })],
    ['PUT', '/v1/devices/current', (d, _, body) => {
      if (body.app !== undefined && (!body.app || body.app.length > 40 || body.app === 'Ring')) throw new No(400, 'invalid_input', 'app');
      if (body.platform !== undefined && !PLATFORMS.includes(body.platform)) throw new No(400, 'invalid_input', 'platform');
      for (const k of ['app', 'name', 'platform', 'app_version', 'ring_enabled', 'push']) if (body[k] !== undefined) d[k] = body[k];
      for (const s of sockets) say(s, 'device.updated', { device: shown(d) });
      return shown(d, d.device_id);
    }],
    ['DELETE', '/v1/session', (d) => { t.out(d.device_id); return null; }],
    ['GET', '/v1/calls', (d, _, __, q) => {
      const states = q.get('state')?.split(',');
      const time = (k, none) => (q.get(k) ? Date.parse(q.get(k)) : none);
      const who = q.get('with');
      const all = [...calls.values()].filter((c) => (!states || states.includes(c.state)) && Date.parse(c.created_at) >= time('since', 0) && Date.parse(c.created_at) < time('until', Infinity)
        && (!who || c.participants.some((p) => p.account.id === who) || c.invitations.some((i) => i.to.id === who))).sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
      const from = Number(q.get('cursor')) || 0;
      const limit = Math.min(200, Number(q.get('limit')) || 50);
      return { items: all.slice(from, from + limit), next_cursor: all.length > from + limit ? String(from + limit) : null };
    }],
    ['POST', '/v1/calls', (d, _, body, __, sees) => { const c = begin(ME, person(body.to || 'si:scout'), 'ringing', body.video === true); join(c, d.device_id); if (t.picksUp) t.joins(c.ringid, c.invitations[0].to.id); else all('call.updated', { call: c }); return { call: c, invitation: c.invitations[0], media: grant(d.device_id, sees, c.ringid) }; }],
    ['GET', '/v1/calls/:id', (d, id) => { if (!calls.has(id)) throw new No(404, 'not_found', 'No such call.'); return calls.get(id); }],
    ['GET', '/v1/calls/:id/transcript', (d, id, _, q) => { theirs(id); const after = Number(q.get('after_seq')) || 0; const items = (pasts.get(id)?.said || []).filter((r) => r.seq > after).slice(0, Number(q.get('limit')) || 200); return { items, next_after_seq: items.at(-1)?.seq ?? after }; }],
    ['GET', '/v1/calls/:id/recording', (d, id, _, __, ___, headers) => recordingOf(id, headers)],
    ['POST', '/v1/calls/:id/recording/restore', (d, id, _, __, ___, headers) => { const p = pasts.get(id); if (recordingOf(id, headers).status !== 'ready') throw new No(409, 'conflict', 'No recording.'); if (p.recording === 'archived') p.recording = 'restoring'; return recordingOf(id, headers); }],
    ['GET', '/v1/voicemails/:id', (d, id) => { const [ringid, p] = [...pasts].find(([, x]) => x.voicemail?.voicemail_id === id) || []; if (!p) throw new No(404, 'not_found', 'No such voicemail.'); return { ...p.voicemail, audio_url: `${t.url}/files/${ringid}.vm` }; }],
    ['PATCH', '/v1/voicemails/:id', (d, id, body) => { const p = [...pasts.values()].find((x) => x.voicemail?.voicemail_id === id); if (!p) throw new No(404, 'not_found', 'No such voicemail.'); p.voicemail.read = body.read === true; return p.voicemail; }],
    ['POST', '/v1/calls/:id/media', (d, id, _, __, sees) => { const c = need(id); if (!mine(c)) throw new No(403, 'not_participant', 'Not in it.'); const handoff = take(c, d.device_id); return { call: c, media: grant(d.device_id, sees, id), ...(handoff && !t.old ? { handoff } : {}) }; }],
    ['POST', '/v1/calls/:id/leave', (d, id) => { const c = need(id); t.leaves(id, ME.id); return { call: c }; }],
    ['POST', '/v1/calls/:id/invite', (d, id, body) => {
      const to = person(String(body.to || ''));
      if (!/^(c|si):./.test(to.id)) throw new No(400, 'invalid_input', 'Who?');
      if (UNKNOWN.test(to.id)) throw new No(404, 'account_not_found', `${to.id} was not found.`);
      if (to.id === ME.id) throw new No(400, 'invalid_input', 'You are already on this call.');
      const c = need(id);
      if (c.state === 'voicemail') throw new No(409, 'conflict', 'This call is in voicemail.');
      if (mine(c)?.state !== 'joined') throw new No(403, 'not_participant', 'Not in it.');
      if (c.participants.some((p) => p.state === 'joined' && p.account.id === to.id)) throw new No(409, 'conflict', `${to.id} is already on this call.`);
      if (c.invitations.some((i) => i.to.id === to.id && i.state === 'ringing')) throw new No(409, 'conflict', `${to.id} is already being rung.`);
      return { call: c, invitation: invite(c, to) };
    }],
    ['POST', '/v1/calls/:id/accept', (d, id, _, __, sees) => { const c = need(id); t.on(id, d.device_id); return { call: c, media: grant(d.device_id, sees, id) }; }],
    ['POST', '/v1/calls/:id/remove', (d, id, body) => { lacks('remove'); return { call: t.removes(id, body.to, ME.id) }; }],
    // Onto it after the ring stopped, or after leaving: not when they were taken off it or their ring was taken back,
    // until somebody rings them again (Ring's docs/interface.md, `canJoin`).
    ['POST', '/v1/calls/:id/join', (d, id, _, __, sees) => {
      lacks('join');
      const c = need(id);
      if (c.state === 'voicemail') throw new No(409, 'conflict', 'This call is in voicemail.');
      const last = c.invitations.filter((i) => i.to.id === ME.id).at(-1);
      const again = last && mine(c)?.left_at && last.created_at >= mine(c).left_at;
      if (mine(c) && !again ? mine(c).removed : last?.state === 'cancelled') throw new No(403, 'forbidden', 'You were removed from this call.');
      if (mine(c)?.state === 'joined') throw new No(409, 'conflict', 'You are already on this call.');
      for (const i of c.invitations) if (i.to.id === ME.id && i.state === 'ringing') i.state = 'accepted';
      if (c.state === 'ringing') Object.assign(c, { state: 'active', answered_at: at() });
      join(c, d.device_id);
      all('call.updated', { call: c });
      return { call: c, media: grant(d.device_id, sees, id) };
    }],
    ['POST', '/v1/calls/:id/handoff', (d, id, body) => {
      const c = need(id);
      if (mine(c)?.state !== 'joined') throw new No(403, 'not_participant', 'Not in it.');
      const to = devices.get(body.device_id);
      if (!to || to.gone) throw new No(404, 'not_found', 'No such device.');
      if (mine(c).device?.device_id === to.device_id) throw new No(409, 'conflict', 'The call is already on that device.');
      if (!shown(to).online && !to.push.some((p) => p.kind !== 'apns_voip')) throw new No(409, 'device_offline', 'That device is not connected to Ring.');
      drop(id);
      const offer = { ringid: id, from: brief(d.device_id), to: brief(to.device_id), expires_at: new Date(Date.now() + t.offerFor).toISOString() };
      offers.set(id, { offer, timer: setTimeout(() => offers.delete(id), t.offerFor) });
      all('call.handoff_offered', { call: c, offer });
      return { call: c, offer };
    }],
    ['DELETE', '/v1/calls/:id/handoff', (d, id) => { const c = need(id); drop(id, d.device_id); return { call: c }; }],
  ];

  // Silicon Accounts, for a sign-in's tokens.
  const accounts = {
    '/v1/interface-auth/token': (b) => { if (t.ended.has(b.refresh_token)) throw new No(400, 'invalid_grant', 'That sign-in ended.'); return { refresh_token: b.refresh_token, apps: { ring: { access_token: t.issue() } } }; },
    '/v1/interface-auth/revoke': () => ({}),
  };

  const server = http.createServer((req, res) => {
    const parts = [];
    req.on('data', (x) => parts.push(x));
    req.on('end', () => {
      const u = new URL(req.url, 'http://ring.test');
      let body = {};
      try { body = JSON.parse(Buffer.concat(parts).toString() || '{}'); } catch { /* none */ }
      t.asked.push({ method: req.method, path: u.pathname, headers: req.headers, body, sees: supports(req.headers) });
      const send = (status, v) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(v === null ? '' : JSON.stringify(v)); };
      try {
        const say2 = t.fail?.(req.method, u.pathname);
        if (say2) throw new No(say2.status, say2.code, say2.message);
        const file = req.method === 'GET' && /^\/files\/([\w-]+)\.(\w+)$/.exec(u.pathname);      // what a presigned link of its store gives
        if (file) {
          const b = pasts.get(file[1]).audio;
          const r = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || '');
          const part = r ? b.subarray(Number(r[1]), r[2] ? Number(r[2]) + 1 : undefined) : b;
          res.writeHead(r ? 206 : 200, { 'Content-Type': file[2] === 'wav' || isWav(b) ? 'audio/wav' : 'audio/mp4', 'Accept-Ranges': 'bytes', 'Content-Length': part.length, ...(r ? { 'Content-Range': `bytes ${r[1]}-${Number(r[1]) + part.length - 1}/${b.length}` } : {}) });
          res.end(part);
          return;
        }
        if (accounts[u.pathname]) { send(200, accounts[u.pathname](body)); return; }
        for (const [method, pattern, run] of routes) {
          const hit = method === req.method && new RegExp(`^${pattern.replace(':id', '([^/]+)')}$`).exec(u.pathname);
          if (!hit) continue;
          const d = deviceOf(req.headers);
          d.last_seen_at = at();
          // The same key again is answered as the first time; a no isn't kept.
          const key = pattern.endsWith('/invite') && req.headers['idempotency-key'] ? `${u.pathname} ${req.headers['idempotency-key']}` : null;
          const was = key && replies.get(key);
          if (was && was.body !== JSON.stringify(body)) throw new No(409, 'idempotency_conflict', 'This key was used for something else.');
          const out = was ? was.out : run(d, hit[1], body, u.searchParams, supports(req.headers), req.headers);
          if (key && !was) replies.set(key, { body: JSON.stringify(body), out: structuredClone(out) });
          send(out === null ? 204 : pattern.endsWith('/invite') ? 201 : 200, out);
          return;
        }
        throw new No(404, 'not_found', 'No such route.');
      } catch (e) { send(e.status || 500, { error: { code: e.code || 'internal', message: e.message, retryable: false, details: {} } }); }
    });
  });
  server.on('upgrade', (req, socket) => {
    socket.on('error', () => {});
    t.asked.push({ method: 'SOCKET', path: req.url, headers: req.headers, body: {}, sees: supports(req.headers) });
    let d;
    try { d = deviceOf(req.headers); } catch (e) { socket.end(`HTTP/1.1 ${e.status} No\r\nContent-Length: 0\r\n\r\n`); return; }
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${crypto.createHash('sha1').update(`${req.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64')}\r\n\r\n`);
    const s = { socket, device: d.device_id, buf: Buffer.alloc(0) };
    sockets.add(s);
    socket.on('data', (x) => frames(s, x));
    socket.on('close', () => sockets.delete(s));
    say(s, 'ready', { account: ME, device_id: d.device_id });
    for (const { offer } of offers.values()) if (offer.to.device_id === d.device_id) say(s, 'call.handoff_offered', { call: calls.get(offer.ringid), offer });
  });
  await new Promise((r) => { server.listen(port, '127.0.0.1', r); });
  t.url = `http://127.0.0.1:${server.address().port}`;
  // Sign-ins of theirs as Beetle keeps them, each its own install.
  t.signIns = (names) => {
    const sids = Object.fromEntries(names.map((k) => [k, crypto.randomBytes(24).toString('hex')]));
    return { sids, sessions: Object.fromEntries(names.map((k) => [sids[k], { mode: 'interface', account: { ...ME }, tokens: { refresh_token: `refresh-${k}`, apps: { ring: { access_token: t.issue() } }, refreshed_at: Date.now() } }])) };
  };
  t.close = async () => { for (const o of offers.values()) clearTimeout(o.timer); for (const r of rings) clearTimeout(r); for (const s of sockets) s.socket.destroy(); server.closeAllConnections(); await new Promise((r) => { server.close(r); }); };
  return t;
}
