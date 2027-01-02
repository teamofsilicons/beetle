// What Silicon Accounts tells Beetle by itself: an account is gone, or its date of birth was given or corrected. Its webhook, signed with
// the secret it gave when the address was set (BEETLE_ACCOUNTS_HOOK_SECRET, `whsec_…`). Without the secret nothing is taken.
//
//   PUT /v1/apps/<app>/webhook  ->  POST <Beetle>/api/hooks/accounts      once, by hand: docs/trust.md, "For the release"
import crypto from 'node:crypto';
import path from 'node:path';
import * as auth from './auth.js';
import { config } from './config.js';
import * as leave from './trust-leave.js';
import * as trust from './trust.js';
import { HttpError, now, readJson, readRaw, safeEqual, tryJson, writeJson } from './util.js';

const FIVE = 300;                          // seconds the signature's time may be off
const file = path.join(config.dataDir, 'trust', 'hook.json');       // { done: [event ids, the newest last] }
const secret = () => config.accountsHookSecret;

export function check(headers, raw, at = Date.now()) {
  const time = String(headers['x-accounts-timestamp'] || '');
  const key = secret();
  if (!key) throw new HttpError(503, 'not_set_up', 'This Beetle takes no news from Silicon Accounts yet.');
  if (!/^\d{9,12}$/.test(time) || Math.abs(at / 1000 - Number(time)) > FIVE) throw new HttpError(401, 'bad_signature', 'That is too old, or from the future.');
  const want = `v1=${crypto.createHmac('sha256', key).update(`${time}.`).update(raw).digest('hex')}`;
  if (!String(headers['x-accounts-signature'] || '').split(/[\s,]+/).some((s) => safeEqual(s, want))) throw new HttpError(401, 'bad_signature', 'That isn’t from Silicon Accounts.');
}
export async function take({ req }) {
  const raw = await readRaw(req, 1e6);
  check(req.headers, raw);
  const e = tryJson(raw.toString('utf8'), null);
  if (!e?.event_id || !e.type) throw new HttpError(400, 'invalid_input', 'That is no event.');
  const done = readJson(file, { done: [] }).done || [];
  if (done.includes(e.event_id)) return { ok: true, again: true };          // the same one comes until it was taken
  if (e.type === 'account.deleted') await leave.accountGone(e.data?.uuid);
  // They gave their date of birth, or it was corrected. Where the event may not say it, the next token does.
  if (e.type === 'account.updated' && e.data?.changed?.includes('dob')) { const a = e.data.account; if (a?.dob_given) await trust.told({ uuid: e.data.uuid, id: a.id || trust.idOf(e.data.uuid), timezone: a.timezone }, a); else auth.askSoon(e.data.uuid); }
  writeJson(file, { at: now(), done: [...done, e.event_id].slice(-500) });
  return { ok: true };
}
