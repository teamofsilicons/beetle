// A stand-in for Silicon Ring 1.2 on this machine, for tests and for a developer's Beetle. It keeps to what
// Ring's guide for Interfaces says (https://backend.ring.teamofsilicons.com/v1/interface.md) of devices, calls,
// moving a call and sending one to another device, over HTTP and its live socket. No sound: a call's media goes
// nowhere. It also answers for Silicon Accounts where a sign-in's tokens are concerned (`accounts`).
//
//   const ring = await createRing({ me: { id: 'c:dev', uuid: '…', display_name: 'Dev' } });
//   env: SILICON_RING_BACKEND_URL and SILICON_ACCOUNTS_BACKEND_URL = ring.url, a token from ring.issue()
//   ring.signIns(['mac', 'phone'])   what a Beetle's sessions.json holds for those: { sids, sessions }
//   const id = ring.app({ name: 'Pixel 9', platform: 'android', online: true });     Ring's own app on a phone
//   ring.calls('si:scout')          a call from someone, ringing; a third argument { video: true }: a video call
//   ring.on(ringid, device, { muted, camera })   ... answered there
//   ring.take(ringid, device)       “Switch to this device”, in Ring's app        ring.end(ringid)
//   ring.remove(device)             taken off the list from another device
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
const live = (c) => ['ringing', 'active', 'voicemail'].includes(c.state);

export async function createRing({ me = { id: 'c:dev', display_name: 'Dev' }, port = 0 } = {}) {
  const ME = { kind: 'carbon', uuid: uuidOf(me.id), pfp_url: null, ...me };
  const person = (id, name) => ({ id, uuid: uuidOf(id), kind: id.startsWith('si:') ? 'silicon' : 'carbon', display_name: name || id.replace(/^\w+:/, '').replace(/^./, (c) => c.toUpperCase()), pfp_url: null });
  const devices = new Map();               // device_id -> { …, key, outAt }
  const calls = new Map();
  const offers = new Map();                // ringid -> { offer, timer }
  const sockets = new Set();
  const t = { asked: [], sent: [], ended: new Set(), offerFor: 60000, old: false, me: ME };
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
  const grant = (d, sees) => ({ url: 'ws://127.0.0.1:1', token: `media-${n += 1}`, identity: `carbon:${ME.uuid}:${d}`, expires_at: new Date(Date.now() + 3600000).toISOString(), ...(t.old ? {} : { silicon_video: sees }) });
  function drop(ringid, by) {
    const o = offers.get(ringid);
    if (!o) return;
    clearTimeout(o.timer);
    offers.delete(ringid);
    if (by) all('call.handoff_withdrawn', { ringid, by: brief(by) });
  }
  function begin(from, to, state, video = false) {
    const ringid = `ring_${n += 1}`;
    const inv = { invitation_id: `inv_${ringid}`, from, to, state: 'ringing', silenced: false, expires_at: new Date(Date.now() + 45000).toISOString() };
    const c = { ringid, state, created_at: at(), answered_at: null, created_by: from, ...(t.old ? {} : { video }), participants: [{ account: from, state: 'joined', device: null }], invitations: [inv] };
    calls.set(ringid, c);
    return c;
  }
  function join(c, d) {
    const p = mine(c) || (c.participants.push({ account: ME }), mine(c));
    const was = p.state === 'joined' ? p.device?.device_id : null;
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
  t.calls = (id = 'si:scout', state = 'ringing', { video = false } = {}) => { const c = begin(person(id), ME, state, video); all('call.incoming', { call: c, invitation: c.invitations[0] }); return c.ringid; };
  t.on = (ringid, device, { muted = false, camera = false } = {}) => { const c = calls.get(ringid); c.state = 'active'; c.answered_at = at(); c.invitations[0].state = 'accepted'; join(c, device); Object.assign(mine(c), { muted, camera }); if (camera) c.video = true; all('call.updated', { call: c }); };
  t.take = (ringid, device) => take(calls.get(ringid), device);
  t.end = (ringid) => { const c = calls.get(ringid); drop(ringid); c.state = 'ended'; for (const p of c.participants) p.state = 'left'; all('call.ended', { call: c }); };
  t.call = (ringid) => calls.get(ringid);
  t.out = (id) => { const d = devices.get(id); d.outAt = Date.now() + 1000; d.gone = true; for (const s of [...sockets]) if (s.device === id) { say(s, 'session.revoked', {}); shut(s, 4401); } };
  t.remove = t.out;

  const routes = [
    ['GET', '/v1/meta', () => ({ version: t.old ? '1.0.0' : '1.2.0', features: t.old ? [] : ['video', 'silicon_video', 'handoff', 'interface_devices', 'webhook'] })],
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
    ['GET', '/v1/calls', (d, _, __, q) => ({ items: [...calls.values()].filter((c) => (q.get('state') || '').split(',').includes(c.state)) })],
    ['POST', '/v1/calls', (d, _, body, __, sees) => { const c = begin(ME, person(body.to || 'si:scout'), 'active', body.video === true); c.invitations[0].state = 'accepted'; c.participants.push({ account: c.invitations[0].to, state: 'joined', device: null }); join(c, d.device_id); all('call.updated', { call: c }); return { call: c, invitation: c.invitations[0], media: grant(d.device_id, sees) }; }],
    ['GET', '/v1/calls/:id', (d, id) => { if (!calls.has(id)) throw new No(404, 'not_found', 'No such call.'); return calls.get(id); }],
    ['GET', '/v1/calls/:id/transcript', () => ({ items: [], next_after_seq: 0 })],
    ['POST', '/v1/calls/:id/media', (d, id, _, __, sees) => { const c = need(id); if (!mine(c)) throw new No(403, 'not_participant', 'Not in it.'); const handoff = take(c, d.device_id); return { call: c, media: grant(d.device_id, sees), ...(handoff && !t.old ? { handoff } : {}) }; }],
    ['POST', '/v1/calls/:id/leave', (d, id) => { const c = need(id); t.end(id); return { call: c }; }],
    ['POST', '/v1/calls/:id/accept', (d, id, _, __, sees) => { const c = need(id); t.on(id, d.device_id); return { call: c, media: grant(d.device_id, sees) }; }],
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
        if (accounts[u.pathname]) { send(200, accounts[u.pathname](body)); return; }
        for (const [method, pattern, run] of routes) {
          const hit = method === req.method && new RegExp(`^${pattern.replace(':id', '([^/]+)')}$`).exec(u.pathname);
          if (!hit) continue;
          const d = deviceOf(req.headers);
          d.last_seen_at = at();
          const out = run(d, hit[1], body, u.searchParams, supports(req.headers));
          send(out === null ? 204 : 200, out);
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
    return { sids, sessions: Object.fromEntries(names.map((k) => [sids[k], { accounts: t.url, mode: 'interface', account: { ...ME }, tokens: { refresh_token: `refresh-${k}`, apps: { ring: { access_token: t.issue() } }, refreshed_at: Date.now() } }])) };
  };
  t.close = async () => { for (const o of offers.values()) clearTimeout(o.timer); for (const s of sockets) s.socket.destroy(); server.closeAllConnections(); await new Promise((r) => { server.close(r); }); };
  return t;
}
