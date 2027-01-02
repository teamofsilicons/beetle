// What the admin panel may say, and what it never may (docs/admin.md). Its answers are built field by field by the
// other admin-*.js files; here is what they share: an error as its kind instead of its words, a reference that stands for
// an id nobody may have, and the last look at an answer before it goes out.
import crypto from 'node:crypto';
import { classify } from './blocked.js';
import { HttpError } from './util.js';

// ---------- an error of the panel's own ----------
// Its words were written in an admin-*.js file, so they may be shown. Any other error's words stay on the console: they
// may hold what a Home or an app said (admin.js answers those with their kind).
export class Said extends HttpError {}
export const bad = (message, hint, code = 'invalid_input') => new Said(400, code, message, hint);
// Reports and decisions (reports.js, trust-*.js) word their errors for people themselves, and never with what was reported in
// them: what they refuse is said here as they say it.
export async function saying(fn) {
  try { return await fn(); } catch (e) {
    if (e instanceof HttpError && !(e instanceof Said) && e.status < 500) throw new Said(e.status, e.code, e.message, e.hint);
    throw e;
  }
}
export const notFound = (message = 'Not found.') => new Said(404, 'not_found', message);

// ---------- an error, as its kind ----------
// The words of an error can hold a path, a name, a line of what somebody wrote, a key. So only its kind leaves here.

export const KINDS = {
  signed_out: 'an AI account is signed out',
  limit: 'an AI account reached its limit',
  overloaded: 'the AI provider was overloaded',
  out_of_memory: 'it ran out of memory',
  network: 'something it needs could not be reached',
  home: 'its Home did not start',
  file: 'its silicon file does not check',
  not_deployed: 'it has no silicon file yet',
  runtime: 'Silicon is not installed on the host',
  too_much: 'it wrote more than Beetle reads',
  model: 'the model it asked for is not there',
  paused: 'its Home is paused',
  ruled: 'we stopped it, or its account',
  stopped: 'it stopped unexpectedly',
  other: 'another error',
};
const KIND = [
  ['paused', /Beetle’s team paused this Home/],
  ['ruled', /Beetle’s team stopped (this silicon|the account)|account this silicon belongs to is being deleted/],
  ['not_deployed', /has no silicon file yet/],
  ['runtime', /Silicon is not installed/],
  ['out_of_memory', /\b(out of memory|oom|oom-kill(ed)?|ENOMEM|heap out of|cannot allocate memory|SIGKILL)\b/i],
  ['too_much', /\bit wrote (too much|a line too long)\b/],
  ['home', /\bHome (did not start|stopped|is not running|refused|did not answer)|sandbox could not\b/],
  ['overloaded', /\b(529|overloaded|at capacity|temporarily unavailable)\b/i],
  ['model', /\bmodel\b.{0,60}\b(not found|not available|unavailable|unknown|does not exist|not supported|no access)\b/i],
  ['network', /\b(ECONN\w+|ENOTFOUND|ETIMEDOUT|EAI_AGAIN|EPIPE|getaddrinfo|fetch failed|network|unreachable|timed? ?out|50[0234])\b/i],
  ['file', /\b(does not check|syntax error|unexpected token|line \d+:|invalid silicon)\b/i],
];
export function kindOf(text) {
  const t = String(text || '');
  if (!t) return null;
  return classify(t) || KIND.find(([, re]) => re.test(t))?.[0] || 'other';
}

// ---------- a reference ----------
// Stands for a sign-in, a device or an AI account in the panel. Made with a secret of this run of Beetle, so it says nothing
// about the id and is worth nothing anywhere else.
const salt = crypto.randomBytes(32);
export const refOf = (kind, ...parts) => crypto.createHmac('sha256', salt).update([kind, ...parts].join('\u0000')).digest('hex').slice(0, 20);

// ---------- the last look ----------
// Nothing in an answer may look like a key. It never should: this is for the day somebody adds a field without thinking.
const KEY = [
  /\bstk[-_][\w-]{8,}/i, /\bbif_\w{8,}/, /\bsifr_\w{8,}/, /\bph[xcar]_\w{16,}/, /\bsk-[\w-]{16,}/, /\bgh[oprsu]_\w{16,}/, /\bxox[abprs]-[\w-]{10,}/,
  /\bAKIA[0-9A-Z]{16}\b/, /\bAIza[\w-]{30,}/, /\bya29\.[\w-]{20,}/, /\beyJ[\w-]{10,}\.[\w-]{10,}\./, /-----BEGIN [A-Z ]*PRIVATE KEY/, /\bBearer\s+[\w.-]{16,}/i,
];
export const looksLikeKey = (text) => KEY.some((re) => re.test(String(text)));
// What a person reported to us may have one in it, and is to be read all the same: the key is left out, the rest stays.
const LEFT_OUT = '[something like a key, left out]';
export const unkeyed = (text) => KEY.reduce((t, re) => t.replace(new RegExp(re.source, re.flags.includes('g') ? re.flags : `${re.flags}g`), LEFT_OUT), String(text ?? ''));
export function sealed(answer) {
  const text = JSON.stringify(answer ?? { ok: true });
  if (looksLikeKey(text)) throw new Said(500, 'kept_back', 'Beetle kept this answer back: something in it looked like a key.');
  return text;
}

// Words somebody typed or chose, on one line and no longer than `n`.
export const line = (text, n = 120) => String(text ?? '').replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
export const iso = (at) => { const t = typeof at === 'number' ? at : Date.parse(at || ''); return Number.isFinite(t) && t > 0 ? new Date(t).toISOString() : null; };
