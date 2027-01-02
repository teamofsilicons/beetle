// Pushes to iPhones, through Apple's push service (HTTP/2, signed with a token). Turned on by
// BEETLE_APNS_KEY_FILE (an APNs auth key, AuthKey_<key id>.p8, root-only like /etc/beetle.env) and
// BEETLE_APNS_TEAM_ID; BEETLE_APNS_KEY_ID when the file's name does not carry it. Without them, or
// while Apple refuses the key, nothing is pushed: the app looks when it is opened, and when iOS
// lets it look in the background.
//
// What an iPhone is sent differs from Android's data messages, because iOS shows a push itself
// unless told otherwise:
//   message      an alert its notification extension rewrites with the words, read from Beetle
//   phone        the same when there is something to show the carbon; else a quiet wake
//   read, call.gone, account.gone   a quiet wake
//   org          an alert whose words the app opens (phone.js, tellOf)
//   call         a VoIP push (the system's own incoming-call screen), to the phone's VoIP token;
//                none to a phone without one (calls ringing is off there)
//   live         a Live Activity's next state, to that activity's own token
//   widgets      "your content changed", to the widget extension's token
// No push carries a message's words: only which chat, as with Android.
//
// send(message) answers 'sent', 'gone' (the token is no longer the app's: forget it), 'failed'
// (try another time) or 'off'.
import crypto from 'node:crypto';
import fs from 'node:fs';
import http2 from 'node:http2';
import path from 'node:path';
import { config } from './config.js';

// Apple's addresses; tests point both at a stand-in with BEETLE_APNS_TEST_URL.
const TEST_URL = (process.env.BEETLE_APNS_TEST_URL || '').replace(/\/$/, '');
const HOSTS = { production: TEST_URL || 'https://api.push.apple.com', development: TEST_URL || 'https://api.sandbox.push.apple.com' };
const TOKEN = /^[0-9a-f]{64,400}$/i;

let key = null;                            // { id, team, pem: KeyObject }
let warned = false;
let jwt = null;                            // { token, at }
let standIn = null;                        // tests: what Apple would have been sent
const sessions = new Map();                // host -> ClientHttp2Session

// Whether Apple takes the key: null until it has said. While it refuses it, phones are told there
// is no push; it is tried again at most every ten minutes.
let taken = null;
let refusedAt = 0;
const ASK_EVERY = 10 * 60 * 1000;

function loadKey() {
  if (key || !config.apnsKeyFile) return key;
  const say = (why) => { if (!warned) { warned = true; console.error(`[beetle] ${why}: nothing is pushed to iPhones.`); } return null; };
  let pem;
  try { pem = crypto.createPrivateKey(fs.readFileSync(config.apnsKeyFile, 'utf8')); } catch { return say('BEETLE_APNS_KEY_FILE is not an APNs auth key'); }
  if (pem.asymmetricKeyType !== 'ec') return say('BEETLE_APNS_KEY_FILE is not an APNs auth key');
  const id = config.apnsKeyId || /AuthKey_([A-Z0-9]{10})\.p8$/.exec(path.basename(config.apnsKeyFile))?.[1];
  if (!id) return say('BEETLE_APNS_KEY_ID is not set, and the key file is not named AuthKey_<key id>.p8');
  if (!config.apnsTeamId) return say('BEETLE_APNS_TEAM_ID is not set');
  key = { id, team: config.apnsTeamId, pem };
  return key;
}

const refused = () => taken === false && Date.now() - refusedAt < ASK_EVERY;

// A key is set (pushes are kept ready for, even while Apple refuses it).
export const configured = () => !!standIn || !!loadKey();

// Pushes reach iPhones: a key, and Apple not refusing it.
export const enabled = () => !!standIn || (!!loadKey() && !refused());

// The app's bundle id: the topic of its pushes (".voip" and the like are added to it).
export const topic = () => config.apnsTopic;

// Apple's sign-in for sending: a token the key signs. Apple wants the same one used for up to an
// hour, and refuses a provider that makes new ones more often than every twenty minutes.
function bearer() {
  const at = Math.floor(Date.now() / 1000);
  if (jwt && at - jwt.at < 45 * 60) return jwt.token;
  const part = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const unsigned = `${part({ alg: 'ES256', kid: key.id })}.${part({ iss: key.team, iat: at })}`;
  const signature = crypto.sign('sha256', Buffer.from(unsigned), { key: key.pem, dsaEncoding: 'ieee-p1363' }).toString('base64url');
  jwt = { token: `${unsigned}.${signature}`, at };
  return jwt.token;
}

// One connection per host, kept open as Apple asks, made again when it drops.
function sessionFor(host) {
  const had = sessions.get(host);
  if (had && !had.closed && !had.destroyed) return had;
  const s = http2.connect(host);
  const drop = () => { if (sessions.get(host) === s) sessions.delete(host); };
  s.on('error', drop);
  s.on('close', drop);
  s.on('goaway', () => { drop(); s.close(); });
  s.unref();                                // an idle connection does not keep Beetle running
  sessions.set(host, s);
  return s;
}

function post(host, pathname, headers, body) {
  return new Promise((resolve, reject) => {
    let req;
    try { req = sessionFor(host).request({ ':method': 'POST', ':path': pathname, ...headers }); } catch (e) { reject(e); return; }
    let status = 0;
    let text = '';
    req.setEncoding('utf8');
    req.setTimeout(15000, () => req.close(http2.constants.NGHTTP2_CANCEL));
    req.on('response', (h) => { status = Number(h[':status']) || 0; });
    req.on('data', (c) => { text += c; });
    req.on('end', () => {
      let data = null;
      try { data = text ? JSON.parse(text) : null; } catch { /* not JSON: only the status counts */ }
      resolve({ status, reason: data?.reason || '' });
    });
    req.on('error', reject);
    req.end(body);
  });
}

// One push. `type` is Apple's push type (alert, background, voip, liveactivity, widgets); `kind`
// is what the topic gets after the bundle id for the types that need it; `ttl` is how long Apple
// keeps trying, in seconds (0: once); `collapse` lets a newer push replace one not yet delivered.
export async function send({ token, env, type = 'alert', kind = '', priority, ttl = 86400, collapse, payload }) {
  if (!TOKEN.test(token || '')) return 'gone';
  const message = {
    token, env: env === 'development' ? 'development' : 'production', type,
    topic: `${topic()}${kind ? `.${kind}` : ''}`,
    priority: priority || (type === 'background' ? 5 : 10),
    expiration: ttl > 0 ? Math.floor(Date.now() / 1000) + Math.round(ttl) : 0,
    ...(collapse ? { collapse: String(collapse).length > 64 ? crypto.createHash('sha256').update(String(collapse)).digest('hex') : String(collapse) } : {}),
    payload,
  };
  if (standIn) return standIn(message);
  if (!loadKey() || refused()) return 'off';
  const once = () => post(HOSTS[message.env], `/3/device/${message.token}`, {
    authorization: `bearer ${bearer()}`,
    'apns-topic': message.topic, 'apns-push-type': message.type, 'apns-priority': String(message.priority),
    'apns-expiration': String(message.expiration), ...(message.collapse ? { 'apns-collapse-id': message.collapse } : {}),
    'content-type': 'application/json',
  }, JSON.stringify(message.payload));
  let r;
  try {
    r = await once();
    // The token ran out a little early by Apple's clock: a new one, once.
    if (r.status === 403 && r.reason === 'ExpiredProviderToken') { jwt = null; r = await once(); }
  } catch (e) {
    console.error(`[beetle] Push to an iPhone: ${e.message}`);
    return 'failed';
  }
  if (r.status === 200) {
    if (taken === false) console.error('[beetle] Push to iPhones is on again: Apple takes the key.');
    taken = true;
    return 'sent';
  }
  // The app was removed, or the token is another app's or the other environment's: not reached this way again.
  if (r.status === 410 || (r.status === 400 && ['BadDeviceToken', 'DeviceTokenNotForTopic'].includes(r.reason))) return 'gone';
  if (r.status === 403 && ['InvalidProviderToken', 'InvalidSigningKey', 'Forbidden'].includes(r.reason)) {
    if (taken !== false) console.error(`[beetle] Push to iPhones is off: Apple refuses the key in BEETLE_APNS_KEY_FILE (${r.reason}). Tried again every ten minutes.`);
    taken = false;
    refusedAt = Date.now();
    jwt = null;
    return 'off';
  }
  console.error(`[beetle] Push to an iPhone refused (${r.status} ${r.reason})`);
  return 'failed';
}

const ABOUT = { asked: 'Someone asks to come in', let_in: 'You’ve been let in', silicon_asked: 'Someone asks for a silicon', silicon_answered: 'Your request for a silicon was answered', owner_offer: 'You’re offered ownership' };

// What one of Beetle's pushes (`data`, as Android gets it) is for an iPhone: none, one or two
// pushes, each naming the token of the phone's it goes to (`field`: push, voip or widgets_push).
// `show`: there is something to show the carbon, so iOS must show a notification.
export function messagesFor(device, data, { show = false, ttl = 86400, collapse } = {}) {
  const env = device.env;
  // A call rings through the system's own call screen, by the VoIP token alone: a phone without one
  // has calls ringing switched off in the app (or is not ready yet), and is not told another way.
  if (data.type === 'call') {
    return device.voip ? [{ field: 'voip', token: device.voip, env, type: 'voip', kind: 'voip', ttl, payload: { aps: {}, beetle: data } }] : [];
  }
  const out = [];
  // A silicon may have changed one of its widgets: the widgets read theirs again.
  if (data.type === 'phone' && device.widgets_push) {
    out.push({ field: 'widgets_push', token: device.widgets_push, env, type: 'widgets', kind: 'push-type.widgets', ttl: 3600, payload: { aps: { 'content-changed': true } } });
  }
  if (!device.push) return out;
  const to = { field: 'push', token: device.push, env, ttl, collapse };
  const quiet = () => ({ ...to, type: 'background', payload: { aps: { 'content-available': 1 }, beetle: data } });
  // `quiet`: they are somewhere else, or heard it there: it is on the phone when they look, and nothing sounds.
  const shown = (alert, aps = {}, beetle = data) => ({ ...to, type: 'alert', payload: { aps: { alert, ...(data.quiet ? { 'interruption-level': 'passive' } : { sound: 'default' }), 'mutable-content': 1, ...aps }, beetle } });
  if (data.type === 'message') out.push(shown({ title: 'Beetle', body: 'New message' }, data.key ? { 'thread-id': String(data.key) } : {}));
  // A call they are on, sent to this phone. Not by the call screen: nothing rings until they take it here.
  else if (data.type === 'call.offer') out.push(shown({ title: 'Beetle', body: 'Take your call here?' }, data.offer?.ringid ? { 'thread-id': `call-${data.offer.ringid}` } : {}));
  // Something of an organization: the app puts the words in, as it does a message's.
  else if (data.type === 'org') out.push(shown({ title: 'Beetle', body: ABOUT[data.what] || 'Something is new in your organization' }, { 'thread-id': `org-${data.for}` }));
  else if (data.type === 'phone' && show) out.push(shown({ title: 'Beetle', body: 'A silicon has something for you' }, {}, { ...data, urgent: true }));   // `collapse` is its item's id: only a newer push of the same item replaces it
  else out.push(quiet());
  return out;
}

// Tests: every push goes to `fn` (which answers as send does) instead of Apple. null to stop.
export function standInFor(fn) { standIn = fn; }

// Tests: as if Beetle had just started.
export function forgetForTests() { key = null; warned = false; jwt = null; taken = null; refusedAt = 0; for (const s of sessions.values()) s.destroy(); sessions.clear(); }
