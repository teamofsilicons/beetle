// How often somebody may do what can be turned against others: invitations, links, calls, reports, tries at the age step.
// Plenty for anybody who uses Beetle, and too little to bother people in bulk. Kept in memory: a restart begins anew.
//
// BEETLE_LIMITS changes them: "invites=100/day, calls=200/hour". Off in dev mode, unless that is set.
import { config } from './config.js';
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
const WHAT = {
  invites: 'You invited a lot of people today.', links: 'You made a lot of links today.', added: 'You asked a lot of people into groups today.', chats: 'You began a lot of chats today.',
  calls: 'You called a lot in the last hour.', rung: 'You called a lot of people today.', reports: 'You sent a lot of reports today.', reports_open: 'A lot of reports came from here.', looks_open: 'That was asked a lot from here.',
  age: 'That was tried too often.', age_from: 'That was tried too often from here.', copies: 'You asked for your data a few times today.', objections: 'You wrote to us a few times today.',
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
const limitOf = (what) => { set ||= { ...USUAL, ...parse(config.limits ?? process.env.BEETLE_LIMITS) }; const [n, span] = set[what].split('/'); return { most: Number(n), ms: SPAN[span] }; };
const off = () => config.dev && !(config.limits ?? process.env.BEETLE_LIMITS);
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
// Counts it, or refuses it with when it can be tried again.
export function take(what, who, n = 1, { at = Date.now(), force = false } = {}) {
  if (off() && !force) return;
  const until = wait(what, who, n, at);
  if (until) throw new HttpError(429, 'too_many', WHAT[what], 'Try again later.', { again_at: new Date(until).toISOString() });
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
