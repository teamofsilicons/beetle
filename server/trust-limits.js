// How often somebody may do what can be turned against others: invitations, links, calls, reports, tries at the age step.
// Plenty for anybody who uses Beetle, and too little to bother people in bulk. Kept in memory: a restart begins anew.
//
// BEETLE_LIMITS changes them: "invites=100/day, calls=200/hour". Off in dev mode, unless that is set.
import { config } from './config.js';
import { LIMITS } from './trust-words.js';
import { HttpError } from './util.js';

const SPAN = { minute: 60e3, hour: 3600e3, day: 86400e3 };
export const USUAL = {
  invites: '60/day',          // somebody let in to a silicon by id, or asked by email
  links: '30/day',            // a new link to a silicon or a group
  added: '200/day',           // people asked into groups
  chats: '60/day',            // chats begun with people they never had one with
  calls: '60/hour',           // calls placed
  rung: '300/day',            // people those calls rang
  reports: '30/day',
  reports_open: '5/hour',     // from whoever isn't signed in, by where they ask from
  looks_open: '60/hour',      // and looks at what would be sent
  age: '5/hour',              // dates that can't be one, by account
  age_from: '40/hour',        // accounts that go through the age step, by where they ask from
  copies: '3/day',            // copies of one's data
  objections: '10/day',
};
function parse(text) {
  const out = {};
  for (const part of String(text || '').split(',').map((s) => s.trim()).filter(Boolean)) {
    const [, what, n, span] = /^(\w+)=(\d+)\/(minute|hour|day)$/.exec(part) || [];
    if (what && Object.hasOwn(USUAL, what)) out[what] = `${n}/${span}`; else console.error(`[beetle] BEETLE_LIMITS: "${part}" isn’t a limit. One looks like invites=60/day.`);
  }
  return out;
}
let set = null;
const limitOf = (what) => { set ||= { ...USUAL, ...parse(config.limits) }; const [n, span] = set[what].split('/'); return { most: Number(n), ms: SPAN[span] }; };
const off = () => (config.dev || config.standin) && !config.limits;
export function setLimits(text) { set = { ...USUAL, ...parse(text) }; used.clear(); }

const used = new Map();                    // "<what>|<who>" -> [{ at, n }], oldest first
let swept = Date.now();
function recent(what, who, at) {
  const { ms } = limitOf(what);
  const list = (used.get(`${what}|${who}`) || []).filter((x) => x.at > at - ms);
  return list;
}
// When `n` more fit: 0 for now, else the time they do.
export function wait(what, who, n = 1, at = Date.now()) {
  const { most, ms } = limitOf(what);
  const list = recent(what, who, at);
  let left = list.reduce((sum, x) => sum + x.n, 0) + n - most;
  if (left <= 0) return 0;
  for (const x of list) { left -= x.n; if (left <= 0) return x.at + ms; }
  return at + ms;
}
// "in 20 minutes", "in 3 hours": no time of day, as nobody has told us for sure where they are.
export function when(ms) {
  const n = Math.max(1, Math.ceil(ms / 60e3));
  return n < 90 ? `in ${n === 1 ? 'a minute' : `${n} minutes`}` : `in ${Math.ceil(n / 60)} hours`;
}
// Counts it, or refuses it with when it can be tried again.
export function take(what, who, n = 1, { at = Date.now(), force = false } = {}) {
  if (off() && !force) return;
  const until = wait(what, who, n, at);
  if (until) throw new HttpError(429, 'too_many', LIMITS[what].replace('{when}', when(until - at)), undefined, { again_at: new Date(until).toISOString() });
  used.set(`${what}|${who}`, [...recent(what, who, at), { at, n }]);
  if (at - swept > SPAN.hour) { swept = at; for (const [k, list] of used) if (!list.some((x) => x.at > at - SPAN.day)) used.delete(k); }
}
// Where a request comes from, for what nobody is signed in for: the address Caddy saw, never written down. A whole /64 of
// IPv6 is one place.
export function from(req) {
  const near = String(req?.socket?.remoteAddress || '');
  const local = /^(::1|127\.|::ffff:127\.)/.test(near);
  const ip = (local ? String(req.headers['x-forwarded-for'] || '').split(',').at(-1).trim() : '') || near;
  return ip.includes(':') && !ip.includes('.') ? ip.split(':').slice(0, 4).join(':') : ip.replace(/^::ffff:/, '');
}
