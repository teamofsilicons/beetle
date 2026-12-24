// Calls go through Silicon Ring. Beetle keeps no call of its own: in Interface mode Silicon
// Accounts issues the carbon an access token for the `ring` app, and Ring's API takes it as it
// is. Ring rings the silicon, records and transcribes the call, and carries the audio.

import crypto from 'node:crypto';
import { config } from './config.js';
import { tokenFor } from './auth.js';
import { HttpError, api } from './util.js';

const NO_RING = () => new HttpError(409, 'ring_unavailable',
  'Calls need Beetle to be signed in to Silicon Ring for you.',
  config.interfaceId
    ? 'Sign out and in again, and allow Silicon Ring when Silicon Accounts asks.'
    : 'This host signs people in without a registered Silicon Interface, so it has no access to Ring. Its owner registers Beetle as an Interface with the app ID ring.');

// What Ring says beyond its message, for the page to tell cases apart by: the state an invitation
// is in, when it no longer rings. Ring sends {} when it has nothing to add.
const detailsOf = (error) => {
  const d = error?.details;
  return d && typeof d === 'object' && !Array.isArray(d) && Object.keys(d).length ? d : undefined;
};

// `fresh: false` never asks Accounts for a new token when Ring turns this one away: what follows
// calls on its own (ringing.js) must not undo a sign-out from Ring.
async function ring(session, method, path, { json, key, fresh = true } = {}) {
  let token = await tokenFor(session, 'ring');
  if (!token) throw NO_RING();
  const ask = () => api(`${config.ringApiUrl}${path}`, {
    method, json,
    headers: { Authorization: `Bearer ${token}`, ...(key ? { 'Idempotency-Key': key } : {}) },
  });
  let r = await ask();
  if (fresh && r.status === 401 && r.error?.code === 'session_expired') {   // the token ran out between refreshes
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
export const place = (session, to, key) => ring(session, 'POST', '/v1/calls', { json: { to }, key });
export const read = (session, ringid) => ring(session, 'GET', at(ringid));
export const leave = (session, ringid) => ring(session, 'POST', `${at(ringid)}/leave`);
export const media = (session, ringid) => ring(session, 'POST', `${at(ringid)}/media`);
export const transcript = (session, ringid, after) => ring(session, 'GET', `${at(ringid)}/transcript?after_seq=${Number(after) || 0}&limit=200`);
// Anyone on a call may ask Ring to ring one more account into it.
export const invite = (session, ringid, to, key) => ring(session, 'POST', `${at(ringid)}/invite`, { json: { to }, key });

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
// Ring takes one invitation of a call at a time; a few are asked for at once, so the wait is short.
async function inTurns(items, size, fn) {
  const out = new Array(items.length);
  let next = 0;
  const turn = async () => { while (next < items.length) { const i = next; next += 1; out[i] = await fn(items[i]); } };
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, turn));
  return out;
}

// `people`: [{ id, name }], in the order to ring them. Answers as placing does ({ call, invitation,
// media }), the call as it is with everyone invited, and `notRung`: who wasn't rung, and why
// ({ id, name, code, message }). Someone who can't be rung doesn't stop the call. `signal`: the caller
// hung up meanwhile. Nobody more is asked for, and the call is left at once: Ring stops ringing the
// ones already asked when whoever placed a call leaves it before anyone answered.
export async function callAll(session, people, key, signal) {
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
      got = await place(session, who.id, first ? key : stepKey(key, `call ${who.id}`));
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
      missed.push(notRung(who, 'busy', `${who.name || who.id} is on another call.`));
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
  const asked = await inTurns(people.slice(next), 4, (who) => (signal?.aborted ? null : invite(session, ringid, who.id, stepKey(key, `invite ${who.id}`))
    .then((got) => ({ who, got }), (e) => ({ who, e }))));
  signal?.removeEventListener('abort', hangUp);
  await left;
  let { call } = placed;
  for (const { who, got, e } of asked.filter(Boolean)) {
    if (e) { missed.push(notRung(who, e.code, e.message)); continue; }
    if (got?.invitation?.state === 'busy') missed.push(notRung(who, 'busy', `${who.name || who.id} is on another call.`));
    // Ring answers each with the call as it is then: the one with the most invitations is the newest.
    if ((got?.call?.invitations?.length || 0) >= (call?.invitations?.length || 0)) call = got.call;
  }
  return { ...placed, call, notRung: missed };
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
export const ringing = (session) => ring(session, 'GET', '/v1/calls?state=ringing,active&direction=all&limit=50', { fresh: false });
const which = (invitation) => (invitation ? { invitation_id: String(invitation) } : {});
export const accept = (session, ringid, invitation) => ring(session, 'POST', `${at(ringid)}/accept`, { json: which(invitation) });
export const decline = (session, ringid, invitation) => ring(session, 'POST', `${at(ringid)}/decline`, { json: which(invitation) });
