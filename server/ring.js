// Calls go through Silicon Ring. Beetle keeps no call of its own: in Interface mode Silicon
// Accounts issues the carbon an access token for the `ring` app, and Ring's API takes it as it
// is. Ring rings the silicon, records and transcribes the call, and carries the audio.

import crypto from 'node:crypto';
import { config } from './config.js';
import * as auth from './auth.js';
import { HttpError, api } from './util.js';

const NO_RING = () => new HttpError(409, 'ring_unavailable',
  'Calls need Beetle to be signed in to Silicon Ring for you.',
  config.interfaceId
    ? 'Sign in again and allow Silicon Ring when Silicon Accounts asks.'
    : 'This host signs people in without a registered Silicon Interface, so it has no access to Ring. Its owner registers Beetle as an Interface with the app ID ring.');

// What Ring says beyond its message, for the page to tell cases apart by: the state an invitation
// is in, when it no longer rings. Ring sends {} when it has nothing to add.
const detailsOf = (error) => {
  const d = error?.details;
  return d && typeof d === 'object' && !Array.isArray(d) && Object.keys(d).length ? d : undefined;
};

// Ring works in devices, and a call is on one of them. Each Beetle, an app on a phone or a computer or a
// browser, is a device of its own there, by the key in X-Ring-Device: a random one kept with its sign-in
// (auth.ringDevice), which each of them has one of. So it lasts while that install stays signed in, also as
// the app starts again, a page loads again or the carbon signs in once more, and an app sends nothing for it.
// Only Ring is ever told it: no page, app, log or error.
// `fresh: false` never asks Accounts for a new token when Ring turns this one away: what follows
// calls on its own (ringing.js) must not undo a sign-out from Ring.
const { tokenFor } = auth;
// `sees`: silicons on the call may see this person's camera. Ring sends it to OpenAI, which runs a silicon's voice,
// only for an app that says so, and it may say so only for a person who agreed to today's call notice in it and
// is shown whether they are seen (Ring's guide, "Let silicons see video"). So it is each request's own word, from
// the app that asks: an older Beetle, and a person who agreed to the older notice, never say it.
// `opus`: the app plays Opus in MP4, as Ring keeps a recording; for one that can't, Ring makes a WAV of it.
async function ring(session, method, path, { json, key, fresh = true, sees = false, opus = false, token: inHand = null } = {}) {
  let token = inHand || await tokenFor(session, 'ring');
  if (!token) throw NO_RING();
  const supports = [sees === true && 'silicon_video', opus === true && 'opus_audio'].filter(Boolean).join(', ');
  const ask = () => api(`${config.ringApiUrl}${path}`, {
    method, json,
    headers: { Authorization: `Bearer ${token}`, 'X-Ring-Device': auth.ringDevice(session), ...(key ? { 'Idempotency-Key': key } : {}), ...(supports ? { 'X-Ring-Supports': supports } : {}) },
  });
  let r = await ask();
  if (fresh && !inHand && r.status === 401 && r.error?.code === 'session_expired') {   // the token ran out between refreshes
    token = await tokenFor(session, 'ring', { fresh: true });
    if (!token) throw NO_RING();
    r = await ask();
  }
  // Ring turning the sign-in away is not Beetle's sign-in ending: a 401 here would sign the page out.
  if (!r.ok) throw new HttpError(r.status === 401 ? 409 : r.status || 503, r.error.code || 'ring_error', r.error.message || 'Silicon Ring did not answer.', r.error.hint || undefined, detailsOf(r.error));
  return r.data;
}

const at = (ringid) => `/v1/calls/${encodeURIComponent(String(ringid))}`;

export const available = async (session) => !!(await tokenFor(session, 'ring').catch(() => null));
// What this Ring has (its /v1/meta): video, and silicons that can see it. Kept a while; Ring not answering is asked
// again soon, and is a no until it has said so once.
const NONE = { video: false, siliconVideo: false, remove: false, join: false, screen: false };
let meta = { ...NONE, until: 0, asking: null };
async function features(session) {
  if (Date.now() < meta.until) return meta;
  meta.asking ||= ring(session, 'GET', '/v1/meta').then((m) => {
    const has = (name) => !!m?.features?.includes?.(name);
    return { video: has('video'), siliconVideo: has('video') && has('silicon_video'), remove: has('remove'), join: has('join'), screen: has('video') && has('screen_share'), until: Date.now() + 10 * 60000 };
  }, () => ({ ...meta, until: Date.now() + 20000 })).then((m) => { meta = { ...m, asking: null }; return meta; });
  return meta.asking;
}
export const hasVideo = async (session) => (await features(session)).video;
export const siliconsSee = async (session) => (await features(session)).siliconVideo;
export const canJoin = async (session) => (await features(session)).join;
// What an app may offer on a call, beside calling (GET /api/chat/features). A slow Ring is not waited for long: an app
// asks again as it opens.
export async function ways(session) {
  const has = await Promise.race([features(session), new Promise((r) => { setTimeout(r, 2000, meta).unref(); })]);
  return { addToCall: true, callLog: true, ...(has.remove ? { removeFromCall: true } : {}), ...(has.join ? { joinCall: true } : {}), ...(has.screen ? { shareScreen: true } : {}) };
}
// `video`: it rings as a video call. The caller's own camera is turned on in the room, by whoever placed it.
// Not said to a Ring that has none.
export const place = async (session, to, key, { video = false, sees = false } = {}) => ring(session, 'POST', '/v1/calls', { json: { to, ...(video && await hasVideo(session) ? { video: true } : {}) }, key, sees });
// The carbon's own devices in Ring: each Beetle of theirs, their Ring apps, Ring on the web. `current` is this one.
export const devices = (session) => ring(session, 'GET', '/v1/devices');
// What this install is, in the carbon's list of devices: { name, platform, app_version }, each where it is known.
export const describe = (session, about) => ring(session, 'PUT', '/v1/devices/current', { json: { app: 'Beetle', ...about }, fresh: false });
// Asks another of their devices to take the call: it moves only once that one does (`media`). And takes that
// back, or, from the device asked, turns it down.
export const offer = (session, ringid, device) => ring(session, 'POST', `${at(ringid)}/handoff`, { json: { device_id: device } });
export const withdraw = (session, ringid) => ring(session, 'DELETE', `${at(ringid)}/handoff`);
// This sign-in ended (signed out, or its phone has another one now): its install is a device of theirs no
// more, and only that one. With the token in hand, never a new one: a token that ran out took the device off
// the list by itself. Should the sign-in be used again, it is a new device.
export async function goodbye(session, token) {
  const device = auth.dropRingDevice(session);
  if (device && token) await api(`${config.ringApiUrl}/v1/session`, { method: 'DELETE', headers: { Authorization: `Bearer ${token}`, 'X-Ring-Device': device }, timeout: 5000 });
}
export const read = (session, ringid) => ring(session, 'GET', at(ringid));
// `token`: the one in hand, for a sign-in that is ending: there is no other for it then.
export const leave = (session, ringid, token) => ring(session, 'POST', `${at(ringid)}/leave`, { token });
export const media = (session, ringid, sees = false) => ring(session, 'POST', `${at(ringid)}/media`, { sees });
// Anyone on a call may ask Ring to ring one more account into it.
export const invite = (session, ringid, to, key) => ring(session, 'POST', `${at(ringid)}/invite`, { json: { to }, key });
// Takes somebody off it, or stops ringing them: whoever placed the call may, and who invited them.
export const remove = (session, ringid, to) => ring(session, 'POST', `${at(ringid)}/remove`, { json: { to } });
// Onto a call whose ring has stopped, or that they left. Answers as accepting does.
export const join = (session, ringid, sees = false) => ring(session, 'POST', `${at(ringid)}/join`, { sees });

// ---------- a call of several ----------
// Ring calls one account at a time: a call of several rings the first and invites the others into
// the same call. A call with more than one invitation is never sent to voicemail: it rings until
// every invitation has stopped, and goes on while two are on it. Ring counts calls placed (30 a
// minute) but not invitations.

// The key of one step of a call of several, made from the page's own: a request tried again takes
// each step with the same key, and Ring answers each as it did the first time, so nobody is rung
// twice. Ring takes 8 to 200 printable characters; this is 46.
const stepKey = (key, step) => (key ? `bt-${crypto.createHash('sha256').update(`${key}\n${step}`).digest('base64url')}` : undefined);
const notRung = (who, code, message) => ({ id: who.id, name: who.name || who.id, code, message });
const busy = (who) => notRung(who, 'busy', `${who.name || who.id} is on another call.`);
// Ring takes one invitation of a call at a time; a few are asked for at once, so the wait is short.
async function inTurns(items, size, fn) {
  const out = new Array(items.length);
  let next = 0;
  const turn = async () => { while (next < items.length) { const i = next; next += 1; out[i] = await fn(items[i]); } };
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, turn));
  return out;
}

// Invites each of them into the call: [{ who, got } or { who, e }], null for one not asked for any more.
const inviteEach = (session, ringid, people, key, signal) => inTurns(people, 4, (who) => (signal?.aborted ? null : invite(session, ringid, who.id, stepKey(key, `invite ${who.id}`))
  .then((got) => ({ who, got }), (e) => ({ who, e }))));
// Who isn't rung by that, and why; null for one who is.
const missedBy = ({ who, got, e }) => {
  if (e) return notRung(who, e.code, String(e.message || '').replace(who.id, () => who.name || who.id));
  return got?.invitation?.state === 'busy' ? busy(who) : null;
};

// `people`: [{ id, name }], in the order to ring them. Answers as placing does ({ call, invitation,
// media }), the call as it is with everyone invited, and `notRung`: who wasn't rung, and why
// ({ id, name, code, message }). Someone who can't be rung doesn't stop the call. `signal`: the caller
// hung up meanwhile. Nobody more is asked for, and the call is left at once: Ring stops ringing the
// ones already asked when whoever placed a call leaves it before anyone answered. `how`: as in `place`.
export async function callAll(session, people, key, signal, how = {}) {
  const missed = [];
  let placed = null;
  let next = 0;
  let failed = null;
  while (!placed && next < people.length && !signal?.aborted) {
    const who = people[next];
    const first = next === 0;
    next += 1;
    let got;
    try {
      got = await place(session, who.id, first ? key : stepKey(key, `call ${who.id}`), how);
    } catch (e) {
      // Only this account is the trouble (gone, or no id Ring knows): the next one is called instead.
      if (e.status !== 404 && e.status !== 400) throw e;
      missed.push(notRung(who, e.code, e.message));
      failed = e;
      continue;
    }
    // A silicon busy on another call sends the call straight to its voicemail (or ends it, with
    // voicemail off), where nobody can be invited: that call is left, and the next one is called first.
    if (got?.invitation?.state === 'busy' || got?.call?.state === 'voicemail' || got?.call?.state === 'ended') {
      if (got.call?.ringid) await leave(session, got.call.ringid).catch(() => {});
      missed.push(busy(who));
      continue;
    }
    placed = got;
  }
  if (!placed) {
    if (signal?.aborted) throw new HttpError(409, 'call_ended', 'The call was hung up.');
    if (failed) throw failed;
    throw people.length ? new HttpError(409, 'busy', 'Everyone in this chat is on another call.', 'Try again in a while.')
      : new HttpError(409, 'nobody_to_call', 'There’s nobody else in this chat to call.');
  }
  const ringid = placed.call?.ringid;
  let left = null;
  const hangUp = () => { left ||= leave(session, ringid).catch(() => {}); };
  if (signal?.aborted) hangUp(); else signal?.addEventListener('abort', hangUp, { once: true });
  const asked = await inviteEach(session, ringid, people.slice(next), key, signal);
  signal?.removeEventListener('abort', hangUp);
  await left;
  let { call } = placed;
  for (const one of asked.filter(Boolean)) {
    const no = missedBy(one);
    if (no) missed.push(no);
    // Ring answers each with the call as it is then: the one with the most invitations is the newest.
    if ((one.got?.call?.invitations?.length || 0) >= (call?.invitations?.length || 0)) call = one.got.call;
  }
  return { ...placed, call, notRung: missed };
}

// Rings more people into a call this person is on, ringing or answered: { call, notRung }. What Ring says of the
// call itself (it ended, they aren't on it, they have no Ring) is the answer for all of them; anything else is
// about one, and the others are rung.
const OF_THE_CALL = new Set(['call_ended', 'not_participant', 'not_found', 'forbidden', 'ring_unavailable', 'session_expired', 'unauthenticated']);
export async function addAll(session, ringid, people, key) {
  const asked = await inviteEach(session, ringid, people, key);
  const no = asked.find(({ e }) => OF_THE_CALL.has(e?.code));
  if (no) throw no.e;
  // Read anew: an invitation asked for again is answered with the call as it was the first time. And with nobody
  // to ask Ring for, this is what says whether the call is theirs.
  const call = await read(session, ringid);
  if (call.state === 'ended') throw new HttpError(409, 'call_ended', 'The call has ended.');
  const me = session.account;
  if (!(call.participants || []).some((p) => p.state === 'joined' && (p.account?.uuid === me.uuid || p.account?.id === me.id))) throw new HttpError(403, 'not_participant', 'You are not on this call.');
  return { call, notRung: asked.map(missedBy).filter(Boolean) };
}

// Calls coming in (server/ringing.js): Ring's live socket, and what to read when it (re)connects.
// The socket is opened with the token as it is, never a forced new one: a person who signed Beetle
// out of Ring stays signed out until Silicon Accounts issues the next token by itself. Null when
// this sign-in has no Ring, or has ended; Silicon Accounts not answering throws, to be tried again.
export const token = (session) => tokenFor(session, 'ring').catch((e) => {
  if (e?.status === 401) return null;
  throw e;
});
export const socketUrl = () => `${config.ringApiUrl.replace(/^http/, 'ws')}/v1/ws`;
export const me = (session) => ring(session, 'GET', '/v1/me', { fresh: false });
export const ringing = (session) => ring(session, 'GET', '/v1/calls?state=ringing,active,voicemail&direction=all&limit=50', { fresh: false });
const which = (invitation) => (invitation ? { invitation_id: String(invitation) } : {});
export const accept = (session, ringid, invitation, sees = false) => ring(session, 'POST', `${at(ringid)}/accept`, { json: which(invitation), sees });
export const decline = (session, ringid, invitation) => ring(session, 'POST', `${at(ringid)}/decline`, { json: which(invitation) });

// ---------- calls that are over (calllog.js) ----------
// Ring keeps them, and says who may have what of each: an account sees the calls it was on or was rung for.
const words = (query) => new URLSearchParams(Object.entries(query).filter(([, v]) => v));
// { items, next_cursor }, newest first. `query`: { with, since, until, limit, cursor }.
export const history = (session, query, { fresh = true } = {}) => ring(session, 'GET', `/v1/calls?${words(query)}`, { fresh });
export const transcript = (session, ringid, after = 0) => ring(session, 'GET', `${at(ringid)}/transcript?${words({ after_seq: String(after), limit: '200' })}`);
// Its `url` plays for ten minutes. A recording goes to an archive a day or two after the call; asked back
// (`restore`, which costs Ring: only when the person presses for it) it is there again within half a day.
export const recording = (session, ringid, opus) => ring(session, 'GET', `${at(ringid)}/recording`, { opus });
export const restore = (session, ringid, opus) => ring(session, 'POST', `${at(ringid)}/recording/restore`, { opus });
const voicemailAt = (id) => `/v1/voicemails/${encodeURIComponent(String(id))}`;
export const voicemail = (session, id, opus) => ring(session, 'GET', voicemailAt(id), { opus });
export const voicemailHeard = (session, id) => ring(session, 'PATCH', voicemailAt(id), { json: { read: true } });
