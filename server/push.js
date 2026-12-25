// Pushes to the carbon's phones. To Android through Firebase Cloud Messaging (HTTP v1), here; to
// iPhones through Apple's push service (apns.js). deliver(device, data) sends one of Beetle's pushes
// to a phone its own way. To Android Beetle sends data messages only, and the app decides what shows. Turned on by BEETLE_FCM_KEY_FILE: the path of a
// Firebase service account key for the app's Firebase project (root-only, like /etc/beetle.env).
// Without it, or while Google refuses the key, nothing is pushed: the app looks every quarter
// hour, and whenever it is opened.
//
// send(token, data) answers 'sent', 'gone' (the token is no longer the app's: forget it),
// 'failed' (try another time) or 'off'.
import crypto from 'node:crypto';
import { config } from './config.js';
import { api, readJson } from './util.js';
import * as apns from './apns.js';

const SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';
// Google's addresses; tests point both at a stand-in with BEETLE_FCM_TEST_URL.
const TEST_URL = (process.env.BEETLE_FCM_TEST_URL || '').replace(/\/$/, '');
const TOKEN_URL = TEST_URL ? `${TEST_URL}/token` : 'https://oauth2.googleapis.com/token';
const SEND_URL = (project) => `${TEST_URL || 'https://fcm.googleapis.com'}/v1/projects/${encodeURIComponent(project)}/messages:send`;
let key = null;                           // { client_email, private_key, project_id }
let warned = false;
let access = null;                        // { token, expires }
let standIn = null;                       // tests: what FCM would have been sent

function loadKey() {
  if (key || !config.fcmKeyFile) return key;
  const k = readJson(config.fcmKeyFile, null);
  if (k?.client_email && k?.private_key && k?.project_id) key = k;
  else if (!warned) { warned = true; console.error('[beetle] BEETLE_FCM_KEY_FILE is not a Firebase service account key: nothing is pushed.'); }
  return key;
}

// Whether Google takes the key: null until it has said. A key it refuses (one never registered,
// or since deleted) would leave phones waiting for pushes that never come, so while it does,
// phones are told there is no push and look for themselves. It is asked again at most every ten
// minutes; a connection that fails says nothing either way.
let taken = null;
let askedAt = 0;
let asking = null;
const ASK_EVERY = 10 * 60 * 1000;

function ask() {
  if (taken === true || asking || (askedAt && Date.now() - askedAt < ASK_EVERY)) return;
  asking = token().catch(() => {}).finally(() => { asking = null; });
}

const isIos = (platform) => platform === 'ios';

// A key is set for phones of this kind (any kind, when none is named): pushes are kept ready for,
// even while Google or Apple refuses the key.
export const configured = (platform) => {
  if (isIos(platform)) return apns.configured();
  return !!standIn || !!loadKey() || (!platform && apns.configured());
};

// Pushes reach phones of this kind (any kind, when none is named): a key, and it not being refused.
export const enabled = (platform) => {
  if (isIos(platform)) return apns.enabled();
  if (standIn) return true;
  if (loadKey()) { ask(); if (taken !== false) return true; }
  return !platform && apns.enabled();
};

// Whether this phone is reached by push: it gave a token, and pushes to its kind are on.
export const reaches = (device) => !!(device?.push || (isIos(device?.platform) && device?.voip)) && enabled(device.platform || 'android');

// It gave a token, and Google or Apple refuses Beetle's key for now: what comes is kept for it.
export const waits = (device) => !!device?.push && configured(device.platform || 'android') && !enabled(device.platform || 'android');

// Google's token for sending, from a JWT the key signs; kept until a minute before it runs out.
async function token() {
  if (access && access.expires - Date.now() > 60000) return access.token;
  askedAt = Date.now();
  const at = Math.floor(Date.now() / 1000);
  const part = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const unsigned = `${part({ alg: 'RS256', typ: 'JWT' })}.${part({ iss: key.client_email, scope: SCOPE, aud: 'https://oauth2.googleapis.com/token', iat: at, exp: at + 3600 })}`;
  const signature = crypto.sign('RSA-SHA256', Buffer.from(unsigned), key.private_key).toString('base64url');
  const r = await api(TOKEN_URL, { method: 'POST', form: { grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${unsigned}.${signature}` }, timeout: 15000 });
  if (!r.ok || !r.data?.access_token) {
    if (r.status >= 400 && r.status < 500) {
      if (taken !== false) console.error(`[beetle] Push is off: Google refuses the key in BEETLE_FCM_KEY_FILE (${r.error?.message || r.status}). Asked again every ten minutes.`);
      taken = false;
    }
    throw new Error(`Google refused the push key: ${r.error?.message || r.status}`);
  }
  if (taken === false) console.error('[beetle] Push is on again: Google takes the key.');
  taken = true;
  access = { token: r.data.access_token, expires: Date.now() + (Number(r.data.expires_in) || 3600) * 1000 };
  return access.token;
}

// FCM carries strings only, 4 KB in all.
function strings(data) {
  const out = {};
  for (const [k, v] of Object.entries(data)) if (v !== undefined && v !== null) out[k] = typeof v === 'string' ? v : typeof v === 'object' ? JSON.stringify(v) : String(v);
  return out;
}

// `urgent` wakes the phone at once (messages, calls); `ttl` is how long FCM keeps trying, in
// seconds; `collapse` lets a newer push of the same kind replace one not yet delivered.
export async function send(to, data, { urgent = true, ttl = 86400, collapse } = {}) {
  const message = { token: to, data: strings(data), android: { priority: urgent ? 'HIGH' : 'NORMAL', ttl: `${Math.max(0, Math.round(ttl))}s`, ...(collapse ? { collapse_key: collapse } : {}) } };
  if (standIn) return standIn(message);
  if (!loadKey()) return 'off';
  if (taken === false) { ask(); return 'off'; }
  let r;
  try {
    r = await api(SEND_URL(key.project_id), { method: 'POST', headers: { Authorization: `Bearer ${await token()}` }, json: { message }, timeout: 15000 });
  } catch (e) {
    console.error(`[beetle] Push: ${e.message}`);
    return 'failed';
  }
  if (r.ok) return 'sent';
  const code = (r.error?.details || []).map((d) => d?.errorCode).find(Boolean) || r.error?.status;
  // The app was removed, or its token replaced: this phone is not reached this way again.
  if (r.status === 404 || code === 'UNREGISTERED' || (r.status === 400 && code === 'INVALID_ARGUMENT' && /token/i.test(r.error?.message || ''))) return 'gone';
  if (r.status === 401) access = null;
  console.error(`[beetle] Push refused (${r.status} ${code || ''}): ${r.error?.message || ''}`);
  return 'failed';
}

// One of Beetle's pushes to one phone, its own way. Answers which of the phone's tokens are no
// longer the app's (`gone`: 'push', 'voip', 'widgets_push'), to be forgotten, and whether what they
// should have seen was not taken (`failed`): Google or Apple did not answer.
export async function deliver(device, data, opts = {}) {
  const gone = [];
  let failed = false;                              // or refuses Beetle's key for now ('off')
  if (isIos(device.platform)) {
    // `replaces`: a later push of the same thing takes its place. Not said to Google, which keeps four such names at most.
    for (const { field, ...message } of apns.messagesFor(device, data, { ...opts, collapse: opts.collapse || opts.replaces })) {
      const got = await apns.send(message);
      if (got === 'gone') gone.push(field);
      if (['failed', 'off'].includes(got) && message.type === 'alert') failed = true;
    }
  } else if (device.push) {
    const got = await send(device.push, data, data.quiet ? { ...opts, urgent: false } : opts);
    if (got === 'gone') gone.push('push');
    failed = got === 'failed' || got === 'off';
  }
  return { gone, failed };
}

// Tests: every message goes to `fn` (which answers as send does) instead of FCM. null to stop.
export function standInFor(fn) { standIn = fn; }
