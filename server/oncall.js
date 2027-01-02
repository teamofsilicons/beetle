// A call the carbon is on, moved from one of their devices to another, and who rings for a call coming in.
//
// Ring moves a call between its devices, and each Beetle is one (ring.js): whoever asks for the call's audio
// (POST /v1/calls/{ringid}/media) has it from then on, and the device that had it hears `call.handoff`. One device
// may still be several Beetles: two tabs of a browser. Between those Ring sees no move and says nothing, so each page
// or app says who it is (`client`), and this remembers which has the call:
//
//   POST /api/calls/:ringid/media  { client, name, take }   the audio, here. `take: true` moves the call here from
//        wherever it is; without it, a Beetle that lost the call to another is refused (409 call_moved, details.device)
//        and does not take it back by joining again after a dropped connection. Its answer has `handoff`: { from,
//        muted, camera } when the call came from another device: join as it was there, muted when `muted`, and with
//        the camera on when `camera`
//   the same two, `client` and `name`, go with placing a call and answering one. An app from before them sends none:
//        it always gets the audio, as it did
//   GET  /api/calls   -> { calls: [ … ], offers: [ … ], open: [ … ] }      the calls they are on, wherever, those sent to
//        this device, and those of a group they can join (POST /api/calls/:ringid/join; ringing.js)
//   feed: calls { ringing, on, offers, open }, call.on { on } as that changes: each { ringid, state, with, group, others, since,
//        video, device: { id, name, platform, app }, here, beetle, client }; `here`: it is on this very device (another tab,
//        or this app before it started again); `client` is the Beetle that has it, null when it is not known
//        call.moved { ringid, device, to, client }: every Beetle but `client` lets go of it, without leaving the call
//
// And the other way, a call sent to a device that didn't ask (Ring's handoff offer). Nothing moves until that one
// takes it, with the request above, within a minute:
//   GET    /api/calls/devices  -> { devices: [{ id, name, platform, app, online, reachable }] }   the carbon's other
//          devices, never this one; one that is not `reachable` is closed and can't be woken
//   POST   /api/calls/:ringid/send  { device }  -> { offer: { ringid, with, video, from, to, expires_in_ms } }
//          409 device_offline: it can't be reached; the call can be taken from there
//   DELETE /api/calls/:ringid/send   takes it back or, from the device asked, turns it down
//   feed: call.offer { offer, here }          `here`: this device is asked
//         call.offer.gone { ringid, reason, here }   reason: taken, declined, withdrawn, expired, ended, replaced
//
//   GET  /api/calls/rings?platform=ios&ring_app=true   -> { by: 'ring' | 'beetle', ring: { signed_in, devices } }
//        who should ring on a device that has Ring's app, or not: Ring's own app if it is there, signed in as them
//        and not silenced; else Beetle
import * as auth from './auth.js';
import * as ring from './ring.js';
import * as ringing from './ringing.js';
import { HttpError, bad } from './util.js';

const text = (v, n) => (typeof v === 'string' ? v.trim().slice(0, n) : '');
const holders = new Map();                 // `<carbon>|<ringid>` -> { client, name, install, at }
const keyOf = (carbon, ringid) => `${carbon}|${ringid}`;
ringing.holderIs((carbon, ringid) => holders.get(keyOf(carbon, ringid)) || null, (carbon, ringid) => { holders.delete(keyOf(carbon, ringid)); });

// This Beetle has the call: it placed it, answered it or moved it here.
// Answers what puts it back as it was.
export function has(session, ringid, body) {
  const carbon = session.account.id;
  const client = text(body?.client, 64);
  if (!ringid) return () => {};
  const was = holders.get(keyOf(carbon, ringid));
  if (client) holders.set(keyOf(carbon, ringid), { client, name: text(body.name, 60) || null, install: auth.installOf(session), at: Date.now() });
  else holders.delete(keyOf(carbon, ringid));                       // an app from before this: not known who
  for (const [k, h] of holders) if (Date.now() - h.at > 86400000) holders.delete(k);
  ringing.told(carbon);
  return () => { if (was) holders.set(keyOf(carbon, ringid), was); else holders.delete(keyOf(carbon, ringid)); };
}

export async function media(session, ringid, body = {}) {
  const carbon = session.account.id;
  const client = text(body.client, 64);
  const was = holders.get(keyOf(carbon, ringid));
  const install = auth.installOf(session);
  if (client && body.take !== true) {
    const at = ringing.whereIs(carbon, ringid);
    const here = ringing.deviceOf(carbon, install);
    const elsewhere = at?.id && here && at.id !== here;                    // on another device, Ring's own app too
    if (elsewhere || (was && was.client !== client)) {
      const device = (elsewhere ? at.name || at.app : was.name) || null;
      throw new HttpError(409, 'call_moved', `The call is on ${device || 'another device'} now.`, 'Move it here with take: true.', { device });
    }
  }
  const done = ringing.taking(carbon, ringid, { client: client || null, name: text(body.name, 60) || null, install });
  const out = await ring.media(session, ringid, body.silicon_video === true);
  has(session, ringid, body);
  if (out?.handoff || (client && body.take === true && was?.client !== client)) done();
  return out;
}

// ---------- sending a call to another device ----------

// Woken by a push that shows something, or listening now. Ring's VoIP push only rings.
const reachable = (d) => d.online === true || !!d.push?.some((p) => p.kind !== 'apns_voip');
const PLATFORMS = new Set(['ios', 'ipados', 'macos', 'android', 'windows', 'linux', 'web']);
export async function devices(session) {
  const list = (await ring.devices(session))?.items || [];
  const mine = ringing.deviceOf(session.account.id, auth.installOf(session));
  return { devices: list
    // This one is never sent a call of its own. An Interface that never said what it is can't be told from another.
    .filter((d) => !d.current && d.device_id !== mine && PLATFORMS.has(d.platform || 'web') && !(d.app === null && (!d.name || d.name === 'Silicon Interface')))
    .map((d) => ({ id: d.device_id, name: d.name || null, platform: d.platform || null, app: d.app || 'Ring', online: d.online === true, reachable: reachable(d), seen: d.last_seen_at || '' }))
    .sort((a, b) => Number(b.reachable) - Number(a.reachable) || b.seen.localeCompare(a.seen))
    .map(({ seen, ...d }) => d) };
}
export async function send(session, ringid, body) {
  const device = text(body?.device, 64);
  if (!/^[\w-]{1,64}$/.test(device)) throw bad('Which device? Give one of GET /api/calls/devices.');
  let got;
  try { got = await ring.offer(session, ringid, device); } catch (e) {
    if (e.code === 'device_offline') throw new HttpError(409, e.code, 'That device isn’t open.', 'Open it there, and take the call from it.');
    throw e;
  }
  return { offer: ringing.offerOf(session.account.id, got.call, got.offer) };
}

const PLATFORM = { ios: ['ios', 'ipados'], android: ['android'], macos: ['macos'], windows: ['windows'] };
// Ring rings an app that is closed only through a push, and an open one through its socket.
const canRing = (d) => d.ring_enabled !== false && (d.online === true || !!d.push?.length);
export async function rings(session, query) {
  const app = query.ring_app === '1' || query.ring_app === 'true';
  if (!app) return { by: 'beetle', ring: null };
  let list;
  // Ring can't be asked now: its app is there, so it is left to ring, and nobody hears two.
  try { list = (await ring.devices(session))?.items || []; } catch { return { by: 'ring', ring: null }; }
  // Ring's own app alone: Beetle on that phone is in the list too. (An older Ring says no `app`.)
  const mine = list.filter((d) => (d.app === undefined || d.app === 'Ring') && PLATFORM[query.platform]?.includes(String(d.platform || '').toLowerCase()));
  const devices = mine.map((d) => ({ name: d.name || null, rings: canRing(d), seen_at: d.last_seen_at || null }));
  return { by: devices.some((d) => d.rings) ? 'ring' : 'beetle', ring: { signed_in: devices.length > 0, devices } };
}

// The calls they are on, as one of their Beetles is told of them: whether it is the device they are on.
export function here(carbon, install, on) {
  const mine = ringing.deviceOf(carbon, install);
  return on.map((c) => ({ ...c, here: !!mine && c.device?.id === mine }));
}

export function routes(on) {
  on('GET', '/api/calls', ({ session }) => { const install = auth.installOf(session); return { calls: here(session.account.id, install, ringing.ongoing(session.account.id)), offers: ringing.offers(session.account.id, install), open: ringing.open(session.account.id) }; });
  on('GET', '/api/calls/devices', ({ session }) => devices(session));
  on('POST', '/api/calls/:ringid/send', ({ session, params, body }) => send(session, params.ringid, body));
  on('DELETE', '/api/calls/:ringid/send', ({ session, params }) => ring.withdraw(session, params.ringid).then(() => ({ ok: true })));
  on('GET', '/api/calls/rings', ({ session, query }) => rings(session, query));
}
