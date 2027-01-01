// A stand-in Silicon Ring to try calls against by hand: devices, a call coming in, moving one and sending one.
// No sound: the audio of a call goes nowhere, so an app says it can't join it. (contract, section 17) With a LiveKit on
// this machine (`livekit-server --dev`, then LIVEKIT_URL=ws://127.0.0.1:7880 in front of this), a call has sound, video
// and shared screens, and .../test/pass?id=c:ana is a way in for somebody else on it: { url, token }.
//
//   node tools/dev/fakering.mjs [port, 4796]     prints what to start a dev Beetle with
// Each app or browser that sends a `beetle_sid` cookie of its own (48 of 0-9a-f) is a device of its own there.
// Then, from a terminal:
//   curl -XPOST 'localhost:4796/test/call?from=c:ana&video=1'    someone calls (si:scout, with sound, by itself): it rings
//   curl -XPOST 'localhost:4796/test/app?name=Pixel&platform=android&online=1'     Ring's own app on a phone
//   curl -XPOST 'localhost:4796/test/take?device=<id>'           it moves there, as if pressed on that device
//   curl -XPOST 'localhost:4796/test/send?device=<id>'           that device is asked to take it
// People added to the call that is on ("Add people"), each by id; `ringid` too where several are on:
//   curl -XPOST 'localhost:4796/test/joins?id=si:scout'          they pick up        .../test/declines?id=c:ana   they don't
//   curl -XPOST 'localhost:4796/test/misses?id=c:ana'            nobody answers (by itself after a minute)
//   curl -XPOST 'localhost:4796/test/leaves?id=si:scout'         they hang up: the others go on
//   curl -XPOST 'localhost:4796/test/removes?id=si:scout'        whoever placed it takes them off it; `id=c:dev`: you, where
//                                                                somebody else called (.../test/call?from=c:ana)
//   curl -XPOST 'localhost:4796/test/busy?id=si:juniper'         on another call from now on (`on=0`: not any more)
//   curl -XPOST 'localhost:4796/test/picksup?on=0'               who is called from Beetle only rings, until one of the above
//   curl -XPOST localhost:4796/test/end     curl localhost:4796/test/devices
import http from 'node:http';
import { createRing } from '../../test/standins/ring.js';

const port = Number(process.argv[2]) || 4796;
const ring = await createRing({ me: { id: 'c:dev', uuid: '00000000-0000-4000-8000-000000000000', display_name: 'Dev Carbon' }, livekit: process.env.LIVEKIT_URL ? { url: process.env.LIVEKIT_URL, key: 'devkey', secret: 'secret' } : null });
const token = ring.issue();
// What is done to the call placed or ringing last.
const newest = (q) => q.get('ringid') || ring.newest();
const does = (what) => (q) => { const id = newest(q); ring[what](id, q.get('id')); const c = ring.call(id); return { state: c.state, on: c.participants.filter((p) => p.state === 'joined').map((p) => p.account.id), rung: c.invitations.map((i) => `${i.to.id} ${i.state}`) }; };
const says = {
  joins: does('joins'), declines: does('declines'), misses: does('misses'), leaves: does('leaves'), removes: does('removes'),
  pass: (q) => ring.passes(newest(q), q.get('id')),
  picksup: (q) => { ring.picksUp = q.get('on') !== '0'; return { picksUp: ring.picksUp }; },
  busy: (q) => { if (q.get('on') === '0') ring.busy.delete(q.get('id')); else ring.busy.add(q.get('id')); return { busy: [...ring.busy] }; },
  call: (q) => ({ ringid: ring.calls(q.get('from') || 'si:scout', 'ringing', { video: q.get('video') === '1' }) }),
  app: (q) => ({ device: ring.app({ name: q.get('name') || 'Pixel 9', platform: q.get('platform') || 'android', online: q.get('online') !== '0' }) }),
  take: (q) => { ring.take(newest(q), q.get('device')); return { ok: true }; },
  send: (q) => fetch(`${ring.url}/v1/calls/${newest(q)}/handoff`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'X-Ring-Device': 'by-hand-0001', 'Content-Type': 'application/json' }, body: JSON.stringify({ device_id: q.get('device') }) }).then((r) => r.json()),
  end: (q) => { ring.end(newest(q)); return { ok: true }; },
  devices: () => ring.devices(),
};
// On one port: /test/… here, everything else goes on to the stand-in, its live socket too.
const at = new URL(ring.url);
const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://ring.test');
  const run = says[u.pathname.replace(/^\/test\//, '')];
  if (u.pathname.startsWith('/test/')) {
    try { res.end(`${JSON.stringify(run ? await run(u.searchParams) : { try: Object.keys(says) }, null, 1)}\n`); } catch (e) { res.statusCode = 400; res.end(`${e.message}\n`); }
    return;
  }
  req.pipe(http.request({ host: at.hostname, port: at.port, method: req.method, path: req.url, headers: req.headers }, (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res); }).on('error', () => res.destroy()));
});
server.on('upgrade', (req, socket) => {
  const up = http.request({ host: at.hostname, port: at.port, path: req.url, headers: req.headers });
  up.on('upgrade', (r, other) => {
    socket.write(`HTTP/1.1 101 Switching Protocols\r\n${Object.entries(r.headers).map(([k, v]) => `${k}: ${v}`).join('\r\n')}\r\n\r\n`);
    other.pipe(socket).pipe(other);
    for (const s of [socket, other]) s.on('error', () => { socket.destroy(); other.destroy(); });
  });
  up.on('response', (r) => socket.end(`HTTP/1.1 ${r.statusCode} No\r\n\r\n`));
  up.on('error', () => socket.destroy());
  up.end();
});
server.listen(port, '127.0.0.1', () => {
  console.log(`Ring stands in at http://127.0.0.1:${port}. Start Beetle with:\n  BEETLE_DEV=1 BEETLE_FAKE_OMNI=1 RING_API_URL=http://127.0.0.1:${port} BEETLE_DEV_APP_TOKENS='${JSON.stringify({ ring: token })}' node server/index.js`);
});
