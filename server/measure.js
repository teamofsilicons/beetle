// What Beetle counts: docs/analytics.md. One line where the server knows that something happened:
//
//   measure.say(session, 'invite_made', { what: 'group' }, req);       about an account
//   measure.add('sign_in_steps', { step: 'started', door, platform });  only added up, about nobody
//
// Neither is waited for, answers anything or can fail what it stands beside. What they are handed is held against the
// list (measure-list.js): an event, a property or a value that is not on it is refused whole. That is an error in tests
// and in dev mode, and one line in the log on a live server, which names the event and the property and never the value.
//
// Nothing is sent
//   - without BEETLE_POSTHOG_TOKEN, and in dev mode (but to a stand-in on this machine),
//   - from before BEETLE_POSTHOG_FROM,
//   - about anybody who did not pass the age step, said no, or was not asked or told as they have to be
//     (measure-asking.js), or whose organization turned it off.
//
// Further down: helpers that remember what a hook can't (who waits for an answer, which AI account is being signed in),
// so that a hook stays one line. What pages and apps tell, and the addresses for it, are in measure-window.js.
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { kindOf } from './attention.js';
import { config } from './config.js';
import * as features from './features.js';
import * as asking from './measure-asking.js';
import { ALWAYS, EVENTS, LIST, TURN, isDay } from './measure-list.js';
import * as people from './measure-people.js';
import { zoneOf } from './measure-zones.js';
import { connect } from './posthog.js';
import * as versions from './versions.js';

// ---------- how this host is set up ----------

const DAY = 24 * 3600e3;
const onThisMachine = (url) => { try { return ['127.0.0.1', 'localhost', '[::1]'].includes(new URL(url).hostname); } catch { return false; } };
// Milliseconds; 0 when there is no such day, and never for one that can't be read.
export function fromOf(text) {
  if (!text) return 0;
  const at = /^\d{4}-\d\d-\d\d(T\d\d:\d\d(:\d\d)?(Z|[+-]\d\d:\d\d))?$/.test(text) ? Date.parse(text) : NaN;
  return Number.isNaN(at) ? Infinity : at;
}

let host;                                  // { on, show, dev, strict, from }
let posthog;
// Once, below, from the environment. Tests do it again with other settings.
export function setup({ dev = config.dev, strict = config.dev || !!process.env.NODE_TEST_CONTEXT, ...over } = {}) {
  const s = { ...config.posthog, ...over };
  const on = !!s.token && (!dev || onThisMachine(s.sendUrl));
  host = { on, show: s.show, strict, place: s.place, from: fromOf(s.from) };
  if (on && host.from === Infinity) console.error('[beetle] BEETLE_POSTHOG_FROM can’t be read: a day such as 2027-02-01 is meant. Nothing is counted.');
  posthog = connect({ dir: path.join(config.dataDir, 'measure'), ...s });
  asking.setAskFirst(s.askFirst);
  sums.clear();
  waits.clear();
  lately.clear();
  turns.clear();
  for (const t of tries.values()) clearTimeout(t.timer);
  tries.clear();
  for (const t of [hourTimer, waitTimer]) clearTimeout(t);
  hourTimer = waitTimer = null;
}
export const counting = (at = Date.now()) => (host.on || host.show) && at >= host.from;

// ---------- against the list ----------

export class Refused extends Error {}
export const NAMES = JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'measure-names.json'), 'utf8'));
const known = { routes: new Set(), pages: new Set(), features: null };
// What the list may not know by itself: our routes as written in the code, the pages of the site, and how to ask which
// features an account uses (a function of a session that answers their ids).
export function know({ routes = [], pages = [], features: ask } = {}) {
  for (const r of routes) known.routes.add(r);
  for (const p of pages) known.pages.add(p);
  if (ask) known.features = ask;
}

const here = path.dirname(fileURLToPath(import.meta.url));
// Every word our own server code has in quotes: an error's code is one of them, or it isn't ours.
let words = null;
const codes = () => (words ||= new Set(fs.readdirSync(here).filter((f) => f.endsWith('.js')).flatMap((f) => [...fs.readFileSync(path.join(here, f), 'utf8').matchAll(/'([a-z][a-z0-9_]{1,40})'/g)].map((m) => m[1]))));
// The files of the page: where an error in it can be.
let files = null;
function webFiles() {
  if (files) return files;
  files = new Set();
  const look = (dir, under) => { for (const d of fs.readdirSync(dir, { withFileTypes: true })) if (d.isDirectory()) look(path.join(dir, d.name), `${under}${d.name}/`); else if (d.name.endsWith('.js')) files.add(`${under}${d.name}`); };
  try { look(config.webDir, ''); } catch { /* none */ }
  return files;
}
const PRIVATE = new Set(['health', 'where']);              // that someone shares these says something about them
const usable = () => new Set(features.ids().filter((id) => !PRIVATE.has(id)));

// A model by its public name, whatever address it is asked for by: an account's own name stands in front of it, and somebody's
// own model can be called anything. One with a word we don't know is its family, or `other`.
const FAMILY = /^(claude|gpt|codex|gemini|kimi|deepseek|qwen|llama|grok|mistral|glm|minimax)$/;
const MODEL = /^(\d{1,2}(\.\d{1,2}){0,2}|[vkrom]\d{1,2}(\.\d)?|\d{1,2}[bko]|20\d{6}|claude|gpt|codex|gemini|kimi|deepseek|qwen|llama|grok|mistral|glm|minimax|fable|opus|sonnet|haiku|pro|flash|lite|ultra|max|mini|nano|turbo|preview|thinking|fast|code|coder|build|chat|reasoner|large|medium|small|latest)$/;
function modelOf(text) {
  let family = null;
  for (const part of String(text).toLowerCase().slice(0, 200).split('/')) {
    const words = part.split('-');
    if (!FAMILY.test(words[0].replace(/\d.*$/, ''))) continue;
    if (words.length > 1 && words.length < 8 && words.every((w, i) => MODEL.test(w) || (!i && MODEL.test(w.replace(/^[a-z]+/, ''))))) return part;
    family ||= words[0].replace(/\d.*$/, '');
  }
  return family || 'other';
}
// A site by its name alone, and of that what it is registered as: no page, and nobody's own corner of a big site.
function siteOf(text) {
  const all = String(text).toLowerCase().replace(/\.$/, '').split('.');
  if (all.length < 2 || !all.every((w) => /^[a-z0-9-]{1,40}$/.test(w)) || /^\d+$/.test(all.at(-1))) return undefined;
  return all.slice(all.at(-2).length <= 3 && all.length > 2 ? -3 : -2).join('.');
}
// Two digits are enough to compare, and say less: 12345 is 12000.
export const rounded = (n) => { if (n < 100) return Math.round(n); const ten = 10 ** (Math.floor(Math.log10(n)) - 1); return Math.round(n / ten) * ten; };

const KIND = {
  word: (v, { words: list, also = {} }) => { const w = typeof v === 'string' && Object.hasOwn(also, v) ? also[v] : v; return list.includes(w) ? w : typeof w === 'string' && list.includes('other') ? 'other' : undefined; },
  number: (v) => (Number.isInteger(v) && v >= 0 && v < 1e9 ? v : undefined),
  amount: (v) => (Number.isFinite(v) && v >= 0 && v < 1e13 ? rounded(v) : undefined),
  uuid: (v) => (people.isUuid(v) ? v : undefined),
  version: (v) => (/^\d{1,4}(\.\d{1,5}){0,3}$/.test(v) ? String(v) : undefined),
  build: (v) => (/^[0-9a-f]{12}$/.test(v) ? v : undefined),
  page: (v) => (known.pages.has(v) && !isDay(v) ? v : 'other'),
  route: (v) => (v === 'all' || known.routes.has(v) ? v : undefined),
  code: (v) => (codes().has(v) && !isDay(v) ? v : 'other'),
  place: (v) => { const m = /^([\w./-]{1,60}\.js):\d{1,6}$/.exec(v); return v === 'start' || v === 'running' || (m && webFiles().has(m[1])) ? v : undefined; },
  features: (v) => { if (!Array.isArray(v)) return undefined; const all = usable(); return v.every((id) => all.has(id)) ? [...new Set(v)].sort() : undefined; },
  name: (v, { of }) => (typeof v === 'string' && Object.hasOwn(NAMES[of], v) ? v : undefined),
  // What a setting was set to: one of its choices, where it is one of ours.
  value: (v, { of, by }, all) => { const choices = Object.hasOwn(NAMES[of], all[by]) && NAMES[of][all[by]]; return choices === 'model' ? modelOf(v) : Array.isArray(choices) && choices.includes(v) ? v : undefined; },
  names: (v, { of, most }) => (Array.isArray(v) && v.length <= most && v.every((x) => KIND.name(x, { of })) ? v : undefined),
  pages: (v, { most }) => (Array.isArray(v) && v.length <= most ? v.map(KIND.page) : undefined),
  tally: (v, { of }) => (v && typeof v === 'object' && !Array.isArray(v) && Object.entries(v).every(([k, n]) => KIND.name(k, { of }) && Number.isInteger(n) && n > 0 && n < 1e6) ? v : undefined),
  records: (v, { of, most }) => (Array.isArray(v) && v.length <= most ? v.map((x) => check('a record', x, of)) : undefined),
  model: (v) => (typeof v === 'string' ? modelOf(v) : undefined),
  language: (v) => (/^[a-z]{2,3}(-[A-Z][a-z]{3})?(-([A-Z]{2}|\d{3}))?$/.test(v) ? v : undefined),
  zone: (v) => zoneOf(v) || undefined,
  site: (v) => siteOf(v),
  // Marks are ours to choose. One that looks like somebody, or like a code for somebody, is not taken.
  mark: (v) => { const m = String(v).toLowerCase().trim().replace(/[\s+]+/g, '_'); return /^[a-z0-9][a-z0-9_.-]{0,39}$/.test(m) && !/\d{6}|[0-9a-f]{16}/.test(m) ? m : undefined; },
};
// The kinds that are made of names, where a festival or a birthday could stand.
const NAMED = new Set(['word', 'route', 'place', 'features', 'name', 'value', 'names', 'tally', 'site', 'mark']);
const festive = (v) => (v && typeof v === 'object' ? (Array.isArray(v) ? v : Object.keys(v)).some(isDay) : isDay(v));
const no = (name, prop, why) => { throw new Refused(`${name}${prop ? `, ${prop}` : ''}: ${why}`); };
// The properties as they may be sent. Never says a value: it may be the very thing that should not be here.
export function check(name, props, list, when = {}) {
  if (!props || typeof props !== 'object') no(name, null, 'nothing in it');
  const out = {};
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null) continue;
    if (!Object.hasOwn(list, key)) no(name, /^\w{1,30}$/.test(key) ? key : null, 'not on the list');
    const good = KIND[list[key].kind](value, list[key], props);
    if (good === undefined) no(name, key, 'not a value on the list');
    if (NAMED.has(list[key].kind) && festive(good)) no(name, key, 'festivals and birthdays are not counted');
    out[key] = good;
  }
  for (const [key, spec] of Object.entries(list)) {
    const meant = !when[key] || Object.entries(when[key]).every(([other, values]) => values.includes(out[other]));
    if (!meant && key in out) no(name, key, 'does not belong to the other values');
    if (meant && !spec.may && !(key in out)) no(name, key, 'missing');
  }
  return out;
}
const listed = (name, sum) => (Object.hasOwn(EVENTS, name) && !!EVENTS[name].sum === sum ? EVENTS[name] : no(/^\w{1,40}$/.test(name) ? name : 'an event', null, 'not on the list'));

const loud = new Map();                    // what the log was told -> when: once an hour each
function note(e) {
  const text = e instanceof Refused ? `Not counted: ${e.message}` : `Counting went wrong: ${e?.name || 'error'} at ${/(measure|posthog)[\w-]*\.js:\d+/.exec(e?.stack || '')?.[0] || 'an unknown line'}`;
  if (Date.now() - (loud.get(text) || 0) > 3600e3) { if (loud.size > 200) loud.clear(); loud.set(text, Date.now()); console.error(`[beetle] ${text}`); }
}
export function safely(fn) {
  try { return fn(); } catch (e) { if (host.strict) throw e; note(e); return 'refused'; }
}
// The same for what an app or a page sent: a mistake in it is told to the app (`refused`, in dev mode) and never an error here.
export function leniently(fn, refused = []) {
  try { return fn(); } catch (e) { if (host.strict && !(e instanceof Refused)) throw e; if (e instanceof Refused) refused.push(e.message); if (!host.strict) note(e); return undefined; }
}

// ---------- where they are ----------

const zones = new Map();                   // time zone -> its calendar, null when there is no such zone
function calendar(zone) {
  if (!zones.has(zone)) {
    let c = null;
    try { c = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }); } catch { /* no such zone */ }
    if (zones.size > 1000) zones.clear();
    zones.set(zone, c);
  }
  return zones.get(zone);
}
// The day it is where they are, as a number: days since 1 January 1970.
export function dayOf(zone, at = Date.now()) {
  const c = zone && calendar(String(zone).slice(0, 60));
  return Math.floor((c ? Date.parse(c.format(at)) : at) / DAY);
}
// What a request says of where it came from. `req`, or its User-Agent; nothing when it came by another app.
export function from(req) {
  const agent = typeof req === 'string' ? req : req?.headers?.['user-agent'];
  if (!agent) return { platform: 'other' };
  const kind = kindOf(agent);
  if (kind === 'web') return { platform: /^Mozilla\//.test(agent) ? 'web' : 'other' };
  return { platform: kind, version: /^\w+\/(\d{1,4}(?:\.\d{1,5}){1,3})(?![\w.])/.exec(agent)?.[1] };
}
// The address a request came from, for PostHog to look up the place, or null. Behind our own proxy it is the last one the
// proxy wrote down; what somebody put there themself stands before it.
const OURS = /^(::ffff:)?127\.|^::1$/;
export function ipOf(req) {
  const near = String(req?.socket?.remoteAddress || '');
  const ip = (OURS.test(near) ? String(req.headers['x-forwarded-for'] || '').split(',').at(-1).trim() : near).replace(/^::ffff:/, '');
  return net.isIP(ip) && !/^(10\.|127\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|::|f[cd]|fe[89ab])/i.test(ip) ? ip : null;
}

// ---------- about an account ----------

const hash = (text) => { const h = crypto.createHash('sha256').update(text).digest('hex'); return `${h.slice(0, 8)}-${h.slice(8, 12)}-8${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`; };
export const show = (name, props, why) => { if (host.show) console.log(`[measure] ${why ? `not sent (${why}): ` : ''}${name} ${JSON.stringify(props)}`); };

// Why nothing may be sent about them now, or null.
const silence = (account, p) => asking.silence(account, p) || (posthog.forgetting(account.uuid) ? 'being_deleted' : null);
// The mark of something said once: [what it is, which day, week or hour it stands for].
function markOf(name, event, props, day, at) {
  const period = { day: `d${day}`, week: `w${Math.floor((day + 3) / 7)}`, hour: `h${Math.floor(at / 3600e3)}`, ever: 'e' }[event.once];     // a week begins on Monday; day 0 was a Thursday
  return [[name, ...event.by.map((k) => props[k])].join('|'), period];
}
function mark(p, [key, period], day, at) {
  p.marks ||= {};
  if (Object.keys(p.marks).length > 40) {
    const live = new Set([`d${day}`, `w${Math.floor((day + 3) / 7)}`, `h${Math.floor(at / 3600e3)}`, 'e']);
    for (const [k, v] of Object.entries(p.marks)) if (!live.has(v)) delete p.marks[k];
  }
  p.marks[key] = period;
}

// Sends one event about an account, if it may. Answers why not, for tests and for the one who tries it out.
export function put(account, name, given, { at = Date.now(), platform = 'other', version, ip = null } = {}) {
  const event = listed(name, false);
  const props = check(name, given, event.props, event.when);
  if (!host.on && !host.show) return 'not_set_up';
  if (!account || !people.isUuid(account.uuid)) return 'nobody';
  sweep();
  const p = people.get(account.uuid);
  const { account: kind, org, who } = people.whose(account);
  const why = (!counting(at) && 'not_yet') || silence(account, p) || (name === 'setup_step_seen' && (!p.counted || p.answered) && 'not_new');
  // A silicon answered somebody who was not asked or told yet: nothing is said of it, but from now on they can be asked.
  if ((why === 'not_asked' || why === 'not_shown') && name === 'silicon_talked' && !p?.answered) { const mine = people.of(account); mine.answered = true; people.save(mine); }
  if (why) { show(name, props, why); return why; }
  if ((p.org || null) !== org) { if (org) p.org = org; else delete p.org; }
  const day = dayOf(account.timezone, at);
  const all = check(name, { platform, version, account: kind, org, who, on_day: day, list: LIST }, ALWAYS);
  let id = crypto.randomUUID();
  if (event.once) {
    const m = markOf(name, event, { ...all, ...props }, day, at);
    if (p.marks?.[m[0]] === m[1]) return 'said_already';
    mark(p, m, day, at);
    id = hash(['beetle', account.uuid, p.again || 0, ...m].join('|'));
  }
  if (name === 'silicon_talked') p.answered = true;
  if (name === 'signed_in' && props.visit === 'first') p.counted = true;
  p.sent = true;
  p.seen = Math.max(p.seen || 0, day);
  delete p.gone;
  people.save(p);
  out(name, { ...all, ...props }, { id, who: account.uuid, at, ip: event.place ? ip : null });
  return 'sent';
}
// The one place where something leaves.
export function out(name, props, { id = crypto.randomUUID(), who, at = Date.now(), ip = null, person = true }) {
  show(name, props);
  if (host.on) posthog.send({ event: name, uuid: id, distinct_id: who, timestamp: new Date(at).toISOString(), person, ip: host.place ? ip : null, properties: props });
}

// `who`: a sign-in, an account, or its id. `req`: the request it came with, when it came with one.
export function say(who, name, props = {}, req = null) {
  if (!host.on && !host.show && !host.strict) return;
  safely(() => { const account = people.accountOf(who) || null; put(account, name, props, hand(req)); });
}
export const hand = (req) => ({ ...from(req), ip: ipOf(req) });

// Somebody who has not been here for a year is deleted there too. Looked at once a day, when something happens anyway.
let swept = 0;
function sweep() {
  const today = Math.floor(Date.now() / DAY);
  if (swept === today) return;
  swept = today;
  const old = people.oldVisitors();
  if (old.length) forgetVisitor(...old);
  for (const p of people.all()) {
    if (p.came && Date.now() - p.came.at > DAY) { if (p.came.visitor) forgetVisitor(p.came.visitor); delete p.came; people.save(p); }
    if (!p.sent || p.gone || !(p.seen < today - 365)) continue;
    posthog.forget(p.uuid, ...(p.visitors || []));
    delete p.visitors;
    Object.assign(p, { gone: true, again: (p.again || 0) + 1, marks: {} });
    delete p.sent;
    people.save(p);
  }
}

// ---------- sums, about nobody ----------

const sums = new Map();                    // what it is -> { name, props, times, at }
let hourTimer = null;
// `who`: whose doing it was. What someone did who turned it off, or doesn't know of it yet, is not in the sums either.
export function add(name, props = {}, { who = null } = {}) {
  if (!host.on && !host.show && !host.strict) return;
  safely(() => {
    const event = listed(name, true);
    const good = check(name, props, event.props, event.when);
    if (!counting()) return;
    const account = who && people.accountOf(who);
    if (who && (!account || silence(account, people.get(account.uuid)))) return;
    const key = JSON.stringify([name, ...Object.keys(event.props).map((k) => good[k] ?? null)]);
    const sum = sums.get(key);
    if (sum) { sum.times += 1; return; }
    if (sums.size >= 1000) return;         // no more kinds of them than this in an hour
    sums.set(key, { name, props: good, times: 1, at: Date.now() });
    hourly();
  });
}
const hourly = () => { if (!hourTimer) { hourTimer = setTimeout(sendHour, 3600e3 - (Date.now() % 3600e3)); hourTimer.unref?.(); } };
// At every full hour in which there was something, and when Beetle stops. Dated by the first of each, so what belongs to an
// hour never falls into the next day.
export function sendHour() {
  clearTimeout(hourTimer);
  hourTimer = null;
  for (const { name, props, times, at } of sums.values()) out(name, { ...props, times, list: LIST }, { who: crypto.randomUUID(), at, person: false });
  sums.clear();
  for (const uuid of [...turns.keys()]) safely(() => sendTurns(uuid));
}

// ---------- the turns of silicons, in numbers ----------

const turns = new Map();                   // uuid -> { account, hand, at, list }: an hour of them is one event
// A turn of a silicon that answered somebody, or worked for them by itself (`way: 'alone'`). `ms`, `first_ms`: how long until
// it was done, and until the first word or step. `tools`: how many it used. `model`: as it was asked for; only its public name
// is kept.
export function turn(who, { way = 'alone', whose = 'own', outcome = 'answered', reason, provider = 'other', model = '', first_ms: first, ms = 0, tools = 0 }, req = null) {
  safely(() => {
    const good = check('a turn', { way, whose, outcome, reason, provider, model, first_ms: first, ms, tools }, TURN);
    const account = people.accountOf(who);
    if (!account || !counting() || silence(account, people.get(account.uuid))) return;
    if (!turns.has(account.uuid)) turns.set(account.uuid, { account, hand: req?.platform ? req : from(req), at: Date.now(), list: [] });
    const t = turns.get(account.uuid);
    t.list.push(good);
    if (t.list.length >= EVENTS.turns_ended.props.turns.most) sendTurns(account.uuid); else hourly();
  });
}
function sendTurns(uuid) {
  const t = turns.get(uuid);
  turns.delete(uuid);
  if (t) put(t.account, 'turns_ended', { turns: t.list }, { ...t.hand, at: t.at });
}

// ---------- in words of the list ----------

export const took = (ms) => (ms < 5e3 ? 'under_5s' : ms < 15e3 ? 'under_15s' : ms < 60e3 ? 'under_60s' : ms < 300e3 ? 'under_5m' : 'longer');
export const minutes = (ms) => (ms < 60e3 ? '0' : ms < 6 * 60e3 ? '1_5' : ms < 21 * 60e3 ? '6_20' : '21_up');
// The door somebody came in by: where on our site they were when they began to sign in ("/guides/…", "/#/join/…"), or the
// door's name itself, for an app.
const DOORS = { '': 'home', 'power-users': 'power_users', guides: 'guides', blog: 'blog', about: 'about', 'all-features': 'all_features', get: 'get', join: 'invite', s: 'invite' };
export function door(at) {
  if (at == null) return 'other';
  const [, first] = /^\/?#?\/?([\w-]*)/.exec(String(at || ''));
  return EVENTS.signed_in.props.door.words.includes(first) ? first : Object.hasOwn(DOORS, first) ? DOORS[first] : 'other';
}
const SEARCH = /(^|\.)(google\.[a-z.]{2,6}|bing\.com|duckduckgo\.com|search\.yahoo\.com|yahoo\.co\.jp|ecosia\.org|search\.brave\.com|qwant\.com|startpage\.com|yandex\.[a-z]{2,3}|baidu\.com|kagi\.com|naver\.com)$/;
const AI = /(^|\.)(chatgpt\.com|chat\.openai\.com|claude\.ai|perplexity\.ai|gemini\.google\.com|copilot\.microsoft\.com|grok\.com|chat\.mistral\.ai|chat\.deepseek\.com|you\.com|phind\.com|meta\.ai|poe\.com)$/;
const SOCIAL = /(^|\.)(t\.co|x\.com|twitter\.com|facebook\.com|instagram\.com|threads\.(net|com)|linkedin\.com|lnkd\.in|reddit\.com|youtube\.com|youtu\.be|tiktok\.com|bsky\.app|mastodon\.social|news\.ycombinator\.com|discord\.com|t\.me|whatsapp\.com|pinterest\.com|medium\.com|substack\.com)$/;
// Where somebody came from, as one word: of the name of a site, `here` being our own.
export function source(site, here = '') {
  const name = String(site || '').toLowerCase();
  if (!name) return 'direct';
  if (name === String(here).replace(/:\d+$/, '')) return 'beetle';
  return AI.test(name) ? 'ai' : SEARCH.test(name) ? 'search' : SOCIAL.test(name) ? 'social' : 'other_site';
}

// ---------- what the hooks call ----------

// Beetle answered a request. `route`: as it is written in the code, never the address asked for. 499 and the like are
// the asker's own; slow is one second, very slow five.
export function request(route, { status = 200, code, ms = 0, who = null } = {}) {
  if ((!counting() && !host.strict) || isDay(route)) return;
  const result = status >= 500 ? 'broken' : status >= 400 ? 'refused' : 'ok';
  const speed = ms < 1000 ? 'quick' : ms < 5000 ? 'slow' : 'very_slow';
  const worth = result === 'broken' || speed !== 'quick';
  add('requests', { result, speed, route: worth ? route : 'all', code: worth && result !== 'ok' ? code || 'internal' : undefined, build: versions.build() }, { who });
}

// A new sign-in ended well (not one more on the same device). `door`: as above. `visitor`: who they were on our site until
// now, and what they answered there (measure-window.js, leaving).
//
// Their first one is what the whole way in is counted from. When nothing may be said about them yet (they are about to pass
// the age step, or to answer), it waits in their record, for a day at the most, and is then said as of when it was.
export function arrived(account, { door: by = 'other', visitor = null, req = null } = {}) {
  safely(() => {
    if (!people.isUuid(account?.uuid)) return;
    const { p, first } = people.meet(account, by);
    if (!host.on && !host.show) return;
    // A no on our site holds here too, unless they have an answer with their account. A yes there is none here, nor is having
    // been told there: that card spoke of the site alone.
    if (visitor?.answer === 'no' && !p.answer) answer(account, 'no', { platform: 'web', asked: 'site' });
    if (p.answer?.answer === 'no') { if (visitor?.id) forgetVisitor(visitor.id); return; }
    p.came = { at: Date.now(), visit: first ? 'first' : 'again', door: by, ...from(req), ...(visitor?.came && { came: visitor.came }), ...(visitor?.id && { visitor: visitor.id }) };
    people.save(p);
    welcome(account, p);
  });
}
// Said as soon as it may be.
export function welcome(account, p = people.get(account.uuid)) {
  if (!p?.came || silence(account, p)) return;
  const { at, visit, door: by, came, visitor, ...rest } = p.came;
  delete p.came;
  people.save(p);
  if (Date.now() - at > DAY || !counting(at)) { if (visitor) forgetVisitor(visitor); return; }
  // PostHog joins what they read on our site to them. It would not join two accounts by it: that id is theirs from here on.
  if (visitor) { p.visitors = [...(p.visitors || []), visitor].slice(-20); out('$identify', { $anon_distinct_id: visitor }, { who: account.uuid, at }); }
  put(account, 'signed_in', { visit, counted: asking.firstOf(account, p) ? 'later' : 'start', door: by, ...came }, { at, ...rest });
  // Somebody is in an organization from when its account for them is first used. Whoever made it is no new member.
  const { account: kind, role } = people.whose(account);
  if (visit === 'first' && kind === 'work' && role !== 'owner') put(account, 'organization_changed', { what: 'member_joined', role }, { at, ...rest });
}

const looked = new Map();                  // uuid -> when it was last asked which features they use: once an hour while that fails
// Beetle is in front of them. Said every half minute by every page and app: only the first time in a day says something.
export function opened(who, { notices = 'unknown' } = {}, req = null) {
  safely(() => {
    const account = people.accountOf(who);
    if (!account || !counting()) return;
    put(account, 'beetle_opened', { notices }, hand(req));
    const p = people.get(account.uuid);
    if (!known.features || !p || silence(account, p)) return;
    const day = dayOf(account.timezone);
    const week = markOf('features_used', EVENTS.features_used, {}, day, Date.now());
    if (p.marks?.[week[0]] === week[1] || Date.now() - (looked.get(p.uuid) || 0) < 3600e3) return;
    if (looked.size > 5000) looked.clear();
    looked.set(p.uuid, Date.now());
    Promise.resolve().then(() => known.features(who)).then((ids) => { const all = usable(); put(account, 'features_used', { features: ids.filter((id) => all.has(id)) }, from(req)); })
      .catch((e) => { if (host.strict) console.error('[beetle] Features could not be counted:', e); });
  });
}

// Somebody begins to sign in to an AI account, and how it ended. One that doesn't end in half an hour was left.
const tries = new Map();                   // uuid|provider -> { account, provider, hand, timer }
const TRY = 30 * 60e3;
export function trying(who, provider, req = null, { within = TRY } = {}) {
  safely(() => {
    const account = people.accountOf(who);
    if (!account || !counting()) return;
    const key = `${account.uuid}|${provider}`;
    clearTimeout(tries.get(key)?.timer);
    const timer = setTimeout(() => tried(who, provider, 'left'), within);
    timer.unref?.();
    tries.set(key, { hand: from(req), timer });
  });
}
export function tried(who, provider, outcome) {
  safely(() => {
    const account = people.accountOf(who);
    const key = `${account?.uuid}|${provider}`;
    const t = tries.get(key);
    if (!t) return;                        // nobody is at it: an account that was there already
    clearTimeout(t.timer);
    tries.delete(key);
    put(account, 'ai_account_tried', { outcome, provider }, t.hand);
  });
}

// Somebody wrote to a silicon, and waits. `chat`: which chat, only to find it again; it goes nowhere. `way`: 'chat' or
// 'group'. `whose`: measure-people.js, siliconIs. `provider`, `model`: what it thinks with, where that is known. `sure`: whether
// we would hear of an answer and there has to be one; without it none is no failure, as in a group, and with a silicon on another
// Beetle. `at`: when they sent it, where that is a moment ago.
const waits = new Map();                   // chat -> uuid -> { account, way, whose, provider, model, sure, first, hand, at, last, spoke, silent }
const lately = new Map();                  // chat -> when a silicon last answered in it: it can be quicker than `wrote` is said
const SILENT = 10 * 60e3;
let waitTimer = null;
export function wrote(who, { chat, way = 'chat', whose = 'own', provider = 'other', model = '', sure = way !== 'group', at = Date.now() }, req = null) {
  safely(() => {
    const account = people.accountOf(who);
    if (!account || !counting()) return;
    const inChat = waits.get(chat) || new Map();
    const w = inChat.get(account.uuid);
    if (w?.spoke) settle(w, 'answered', undefined, { done: w.last });
    else if (w && !w.silent) { w.last = Date.now(); return; }          // they write on: it is one wait, from the first
    inChat.set(account.uuid, { account, way, whose, provider, model, sure, first: null, hand: from(req), at, last: Date.now(), spoke: 0, silent: false });
    waits.set(chat, inChat);
    if (lately.get(chat) > at) return spoke(chat);
    if (!waitTimer) lookLater();
  });
}
// The silicon shows that it is at it: a step, a word. The first one is how long they waited for anything to happen.
export function working(chat) { for (const w of waits.get(chat)?.values() || []) { w.last = Date.now(); w.first ??= w.last - w.at; } }
// A message of a silicon came into the chat: whoever waits there has an answer now. What it took is known when its turn is
// over (`answered`), or when nothing more comes of it for a minute, as where it thinks on another Beetle.
export function spoke(chat, { whose } = {}) {
  safely(() => {
    if (!counting()) return;
    if (lately.size > 2000) lately.clear();
    lately.set(chat, Date.now());
    for (const w of waits.get(chat)?.values() || []) {
      if (w.spoke) continue;
      if (whose) w.whose = typeof whose === 'function' ? whose(w.account) : whose;
      w.spoke = w.last = Date.now();
      w.first ??= w.spoke - w.at;
      put(w.account, 'silicon_talked', { way: w.way, whose: w.whose }, w.hand);
    }
    if (waits.size && !waitTimer) lookLater();
  });
}
// The turn is over, or broke. `outcome`: 'answered', 'stopped' or 'failed', then with `reason`: 'signed_out', 'limit' or
// 'error'. `model`, `tools`: as in turn(). Everyone who waits in that chat is answered. Says whether somebody did: if not, the
// silicon worked by itself, and that is said with turn().
export function answered(chat, { outcome = 'answered', reason, provider, model, tools = 0 } = {}) {
  let some = false;
  safely(() => {
    if (outcome === 'answered' && counting()) lately.set(chat, Date.now());
    const inChat = waits.get(chat);
    for (const [uuid, w] of inChat || []) {
      if (!w.sure && !w.spoke) continue;    // in a group a silicon can also read on and say nothing
      some = true;
      inChat.delete(uuid);
      settle(w, outcome, reason, { provider, model, tools });
    }
    if (inChat && !inChat.size) waits.delete(chat);
  });
  return some;
}
function settle(w, outcome, reason, { provider = w.provider, model = w.model, tools = 0, done = Date.now() } = {}) {
  if (w.spoke) outcome = 'answered';       // what broke after that is no answer that failed
  const why = outcome === 'failed' || outcome === 'silent' ? reason : undefined;
  const ms = done - w.at;
  if (!w.sure && outcome !== 'answered') return;
  if (outcome === 'answered' && !w.spoke) put(w.account, 'silicon_talked', { way: w.way, whose: w.whose }, w.hand);
  else if (why && !w.silent) put(w.account, 'answer_failed', { reason, provider }, w.hand);
  if (!w.silent) turn(w.account, { way: w.way, whose: w.whose, outcome, reason: why, provider, model, first_ms: w.first ?? (outcome === 'answered' ? ms : undefined), ms, tools }, w.hand);
  // Ours are left out: with few people here, our own trying would be most of it. One that was silent is in it already.
  if (w.silent || people.whose(w.account).who === 'team') return;
  add('answers', { outcome, reason: why, provider, took: took((w.spoke || Date.now()) - w.at) }, { who: w.account });
}
function lookLater(ms = 60e3) { waitTimer = setTimeout(() => { waitTimer = null; lookAtWaits(); }, ms); waitTimer.unref?.(); }
export function lookAtWaits(now = Date.now()) {
  safely(() => {
    for (const [chat, inChat] of waits) {
      for (const [uuid, w] of inChat) {
        if (w.spoke) { if (now - w.last >= 60e3) { inChat.delete(uuid); settle(w, 'answered', undefined, { done: w.last }); } continue; }
        if (w.silent ? now - w.at > DAY : now - w.last >= SILENT) {
          if (w.silent || !w.sure) { inChat.delete(uuid); continue; }
          settle(w, 'silent', 'silent');
          w.silent = true;                 // an answer may still come: then they talked, though late
        }
      }
      if (!inChat.size) waits.delete(chat);
    }
    if (waits.size && !waitTimer) lookLater();
  });
}

// ---------- what they answer ----------

// Nothing that waits goes out any more, and what is there is deleted. What they answered stays, and that they were here.
const lettingGo = [];
export const onLettingGo = (fn) => { lettingGo.push(fn); };      // measure-window.js: what a window told and waits there
function letGo(p) {
  for (const inChat of waits.values()) inChat.delete(p.uuid);
  turns.delete(p.uuid);
  for (const fn of lettingGo) fn(p.uuid);
  posthog.drop(p.uuid);
  if (p.sent) posthog.forget(p.uuid);      // who was never sent is not made known there by asking for it to be deleted
  forgetVisitor(...(p.visitors || []), p.came?.visitor);
  p.again = (p.again || 0) + 1;
  for (const k of ['sent', 'marks', 'came', 'counted', 'seen', 'answered', 'visitors']) delete p[k];
  people.save(p, { now: true });
}
const past = (p) => { if (p.answer) p.answers = [...(p.answers || []), p.answer].slice(-20); };
// `words`: the number of the words they had before them (measure-asking.js, WORDS). Others than today's, from a page or an app
// that is behind, are no yes and no showing. A no is always a no. `first`: whether they have to say yes first, where they are.
export function answer(account, yesOrNo, { words, platform = 'other', first, asked } = {}) {
  const p = people.of(account);
  if (first !== undefined) p.first = first;
  if (yesOrNo === 'yes' && words !== asking.WORDS) return;
  past(p);
  p.answer = { answer: yesOrNo === 'yes' ? 'yes' : 'no', words: asking.WORDS, at: new Date().toISOString(), platform, asked: asked || (p.first === false ? 'told' : 'first') };
  if (p.answer.answer === 'no') { letGo(p); return; }
  people.save(p, { now: true });
  safely(() => welcome(account, p));
}
// The card that tells them was in front of them. Where a yes has to come first, having seen it means nothing.
export function shown(account, words, { platform = 'other', first } = {}) {
  const p = people.of(account);
  if (first !== undefined) p.first = first;
  if (words === asking.WORDS && p.first === false && p.shown?.words !== words) p.shown = { words, at: new Date().toISOString(), platform };
  people.save(p, { now: true });
  safely(() => welcome(account, p));
}
// Everything so far is deleted; counting goes on, unless they say no.
export function wipe(account) { const p = people.get(account.uuid); if (p) letGo(p); }
// An organization's owner turns it off for everyone in it. What each of them chose for themself stays.
export function turnOrg(org, on) {
  if (!people.isUuid(org)) return;
  people.setOrg(org, !on);
  if (!on) for (const p of people.all()) if (p.org === org) letGo(p);
}
// An account that is removed from Beetle, or turned out to be too young: what it answered goes too, and that it was here.
export function forget(uuid, id) { const p = people.get(uuid); if (p) letGo(p); people.remove(uuid, id); }
export const forgetVisitor = (...ids) => posthog.forget(...ids.filter(people.isUuid));

// Whether something may be said about them now.
export const maySay = (account) => counting() && !silence(account, people.get(account.uuid));
// All of it, for them: what we wrote down, and what PostHog has.
const NOTE = 'What you did in the last few hours may not be in here yet.';
export async function copyFor(account, visitor = null) {
  if (visitor) return { made: new Date().toISOString(), note: NOTE, counted: await posthog.copy([visitor]) };
  const p = people.get(account.uuid);
  const mine = p?.sent ? await posthog.copy([p.uuid, ...(p.visitors || [])]) : [];
  return { account: account.uuid, made: new Date().toISOString(), note: NOTE, kept_by_beetle: p || null, counted: mine };
}

// For the admin panel: does counting itself work, and how many answered what? How many, and never who: whoever said no is
// counted nowhere else.
export const health = () => {
  const answers = { yes: 0, no: 0, shown: 0 };
  for (const p of people.all()) if (p.answer) answers[p.answer.answer] += 1; else if (p.shown) answers.shown += 1;
  return { on: host.on, from: host.from && host.from !== Infinity ? new Date(host.from).toISOString() : null, answers, ...posthog.state() };
};
export const tellsRefused = () => host.strict || host.show;
export const isSetUp = () => (host.on || host.show) && host.from !== Infinity;

// ---------- beginning and ending ----------

export function start() {
  people.seed();
  people.load().catch(() => {});
  if (host.on) { codes(); posthog.start(); }
}
// Beetle stops: a second for what is left, the rest waits in a file.
export async function close(ms = 1000) {
  sendHour();
  for (const t of [waitTimer, hourTimer, ...[...tries.values()].map((x) => x.timer)]) clearTimeout(t);
  people.flush();
  if (host.on) await posthog.close(ms);
}
// For tests: what waits goes now.
export const flush = () => posthog.flush();

setup();
