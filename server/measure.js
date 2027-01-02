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
//   - about an account that was not shown the notice yet, or turned it off, or whose organization did,
//   - of what only a window knows, for an account in Europe.
//
// Further down: helpers that remember what a hook can't (who waits for an answer, which AI account is being signed in),
// so that a hook stays one line.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { kindOf } from './attention.js';
import { config } from './config.js';
import * as features from './features.js';
import { ALWAYS, EVENTS, LIST } from './measure-list.js';
import * as people from './measure-people.js';
import { connect } from './posthog.js';
import { bad } from './util.js';
import * as versions from './versions.js';

// The notice people are shown about counting. Changed in what it says: raise it, and everyone is shown it again, and not
// counted before. An app says which one it showed.
export const NOTICE = 1;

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
  host = { on, show: s.show, strict, from: fromOf(s.from) };
  if (on && host.from === Infinity) console.error('[beetle] BEETLE_POSTHOG_FROM can’t be read: a day such as 2027-02-01 is meant. Nothing is counted.');
  posthog = connect({ dir: path.join(config.dataDir, 'measure'), ...s });
  sums.clear();
  waits.clear();
  for (const t of tries.values()) clearTimeout(t.timer);
  tries.clear();
  for (const t of [sumTimer, waitTimer]) clearTimeout(t);
  sumTimer = waitTimer = null;
}
const counting = (at = Date.now()) => (host.on || host.show) && at >= host.from;

// ---------- against the list ----------

class Refused extends Error {}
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

const KIND = {
  word: (v, { words: list, also = {} }) => { const w = typeof v === 'string' && Object.hasOwn(also, v) ? also[v] : v; return list.includes(w) ? w : typeof w === 'string' && list.includes('other') ? 'other' : undefined; },
  number: (v) => (Number.isInteger(v) && v >= 0 && v < 1e9 ? v : undefined),
  uuid: (v) => (people.isUuid(v) ? v : undefined),
  version: (v) => (/^\d{1,4}(\.\d{1,5}){1,3}$/.test(v) ? v : undefined),
  build: (v) => (/^[0-9a-f]{12}$/.test(v) ? v : undefined),
  page: (v) => (known.pages.has(v) ? v : 'other'),
  route: (v) => (v === 'all' || known.routes.has(v) ? v : undefined),
  code: (v) => (codes().has(v) ? v : 'other'),
  place: (v) => { const m = /^([\w./-]{1,60}\.js):\d{1,6}$/.exec(v); return v === 'start' || v === 'running' || (m && webFiles().has(m[1])) ? v : undefined; },
  features: (v) => { if (!Array.isArray(v)) return undefined; const all = usable(); return v.every((id) => all.has(id)) ? [...new Set(v)].sort() : undefined; },
};
const no = (name, prop, why) => { throw new Refused(`${name}${prop ? `, ${prop}` : ''}: ${why}`); };
// The properties as they may be sent. Never says a value: it may be the very thing that should not be here.
function check(name, props, list, when = {}) {
  const out = {};
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null) continue;
    if (!Object.hasOwn(list, key)) no(name, /^\w{1,30}$/.test(key) ? key : null, 'not on the list');
    const good = KIND[list[key].kind](value, list[key]);
    if (good === undefined) no(name, key, 'not a value on the list');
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
function safely(fn) {
  try { return fn(); } catch (e) {
    if (host.strict) throw e;
    const text = e instanceof Refused ? `Not counted: ${e.message}` : `Counting went wrong: ${e?.name || 'error'} at ${/measure[\w-]*\.js:\d+/.exec(e?.stack || '')?.[0] || 'an unknown line'}`;
    if (Date.now() - (loud.get(text) || 0) > 3600e3) { if (loud.size > 200) loud.clear(); loud.set(text, Date.now()); console.error(`[beetle] ${text}`); }
    return 'refused';
  }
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
// Whether the law of the EU, Norway, Iceland, Liechtenstein, the UK or Switzerland may be theirs. It is looked at when a
// window wants to tell something, and neither kept nor sent. All of `Europe/…` counts, and so does a zone that says
// nothing about a place, or none at all.
const ELSEWHERE = /^(Africa|America|Antarctica|Asia|Atlantic|Australia|Indian|Pacific|US|Canada|Brazil|Mexico|Chile)\//;
const ALSO = new Set(['Atlantic/Canary', 'Atlantic/Madeira', 'Atlantic/Azores', 'Atlantic/Reykjavik', 'Atlantic/Faroe', 'Atlantic/Faeroe', 'Atlantic/Jan_Mayen', 'Africa/Ceuta', 'Asia/Nicosia', 'Asia/Famagusta',
  'America/Guadeloupe', 'America/Martinique', 'America/Cayenne', 'America/Marigot', 'America/St_Barthelemy', 'America/Miquelon', 'Indian/Reunion', 'Indian/Mayotte', 'Pacific/Noumea', 'Pacific/Tahiti', 'Pacific/Marquesas', 'Pacific/Gambier', 'Pacific/Wallis']);
export const inEurope = (zone) => !ELSEWHERE.test(zone || '') || ALSO.has(zone);

// What a request says of where it came from. `req`, or its User-Agent; nothing when it came by another app.
export function from(req) {
  const agent = typeof req === 'string' ? req : req?.headers?.['user-agent'];
  if (!agent) return { platform: 'other' };
  const kind = kindOf(agent);
  if (kind === 'web') return { platform: /^Mozilla\//.test(agent) ? 'web' : 'other' };
  return { platform: kind, version: /^\w+\/(\d{1,4}(?:\.\d{1,5}){1,3})(?![\w.])/.exec(agent)?.[1] };
}

// ---------- about an account ----------

const hash = (text) => { const h = crypto.createHash('sha256').update(text).digest('hex'); return `${h.slice(0, 8)}-${h.slice(8, 12)}-8${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`; };
const show = (name, props, why) => { if (host.show) console.log(`[measure] ${why ? `not sent (${why}): ` : ''}${name} ${JSON.stringify(props)}`); };

// Why nothing may be sent about them now, or null.
function silence(account, p) {
  if (!people.isUuid(account.uuid) || /^si:/.test(account.id || '')) return 'nobody';
  if (p?.off) return 'off';
  if (people.orgIsOff(people.whose(account).org)) return 'organization_off';
  if (p?.told?.notice !== NOTICE) return 'not_told';
  if (posthog.forgetting(account.uuid)) return 'being_deleted';
  return null;
}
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
function put(account, name, given, { at = Date.now(), platform = 'other', version, window = false } = {}) {
  const event = listed(name, false);
  const props = check(name, given, event.props, event.when);
  if (!host.on && !host.show) return 'not_set_up';
  if (!account || !people.isUuid(account.uuid)) return 'nobody';
  const p = people.of(account);
  sweep();
  const { account: kind, org, who } = people.whose(account);
  if (!p.off && (p.org || null) !== org) { if (org) p.org = org; else delete p.org; people.save(p); }
  const why = (!counting(at) && 'not_yet') || silence(account, p) || (window && inEurope(account.timezone) && 'in_europe')
    || (name === 'setup_step_seen' && (!p.counted || p.answered) && 'not_new');
  if (why) { show(name, props, why); return why; }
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
  show(name, { ...all, ...props });
  if (host.on) posthog.send({ event: name, uuid: id, distinct_id: account.uuid, timestamp: new Date(at).toISOString(), person: true, properties: { ...all, ...props, $geoip_disable: true } });
  return 'sent';
}

// `who`: a sign-in, an account, or its id. `req`: the request it came with, when it came with one.
export function say(who, name, props = {}, req = null) {
  if (!host.on && !host.show && !host.strict) return;
  safely(() => { const account = people.accountOf(who); put(account, name, props, from(req)); });
}

// Somebody who has not been here for a year is deleted there too. Looked at once a day, when something happens anyway.
let swept = 0;
function sweep() {
  const today = Math.floor(Date.now() / DAY);
  if (swept === today) return;
  swept = today;
  for (const p of people.all()) {
    if (!p.sent || p.gone || !(p.seen < today - 365)) continue;
    posthog.forget(p.uuid);
    Object.assign(p, { gone: true, again: (p.again || 0) + 1, marks: {} });
    delete p.sent;
    people.save(p);
  }
}

// ---------- sums, about nobody ----------

const sums = new Map();                    // what it is -> { name, props, times, at }
let sumTimer = null;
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
    if (!sumTimer) { sumTimer = setTimeout(sendSums, 3600e3 - (Date.now() % 3600e3)); sumTimer.unref?.(); }
  });
}
// At every full hour in which there was something, and when Beetle stops. Dated by the first of each, so a sum never
// falls into the next day.
export function sendSums() {
  clearTimeout(sumTimer);
  sumTimer = null;
  for (const { name, props, times, at } of sums.values()) {
    const all = { ...props, times, list: LIST };
    show(name, all);
    if (host.on) posthog.send({ event: name, uuid: crypto.randomUUID(), distinct_id: crypto.randomUUID(), timestamp: new Date(at).toISOString(), person: false, properties: { ...all, $geoip_disable: true } });
  }
  sums.clear();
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
// Where a visitor came from, as one word. The address itself is looked at here and forgotten.
export function source(req) {
  let name;
  try { name = new URL(req.headers.referer).hostname; } catch { return 'direct'; }
  if (name === String(req.headers.host || '').replace(/:\d+$/, '')) return 'beetle';
  return AI.test(name) ? 'ai' : SEARCH.test(name) ? 'search' : SOCIAL.test(name) ? 'social' : 'other_site';
}
const ROBOT = /bot\b|bot\/|crawl|spider|slurp|scrape|fetch|preview|archiv|monitor|lighthouse|headless|facebookexternalhit|embed|validator|scan|curl|wget|python|http-?client|okhttp|axios|java\//i;
const counted = (req) => {
  const head = req.headers;
  return /^Mozilla\//.test(head['user-agent'] || '') && !ROBOT.test(head['user-agent']) && head['sec-gpc'] !== '1' && head.dnt !== '1' && !/prefetch|prerender/i.test(`${head['sec-purpose'] || ''}${head.purpose || ''}`);
};

// ---------- what the hooks call ----------

// A page of the site was served. Robots and whoever asks not to be tracked are left out.
export function page(req, at) {
  safely(() => { if (counting() && req.method === 'GET' && counted(req)) add('site_pages', { page: at, source: source(req) }); });
}

// Beetle answered a request. `route`: as it is written in the code, never the address asked for. 499 and the like are
// the asker's own; slow is one second, very slow five.
export function request(route, { status = 200, code, ms = 0, who = null } = {}) {
  if (!counting() && !host.strict) return;
  const result = status >= 500 ? 'broken' : status >= 400 ? 'refused' : 'ok';
  const speed = ms < 1000 ? 'quick' : ms < 5000 ? 'slow' : 'very_slow';
  const worth = result === 'broken' || speed !== 'quick';
  add('requests', { result, speed, route: worth ? route : 'all', code: worth && result !== 'ok' ? code || 'internal' : undefined, build: versions.build() }, { who });
}

// A new sign-in ended well (not one more on the same device). `door`: as above. `told`: the notice the page they signed in
// on showed them, when it did; the one they are shown inside does as well (told, below).
//
// Their first one is what the whole way in is counted from. When they were not told yet, it waits in their record for the
// notice, for a day at the most, and is then said as of when it was.
export function arrived(account, { door: by = 'other', told: notice = null, req = null } = {}) {
  safely(() => {
    if (!people.isUuid(account?.uuid)) return;
    const { p, first } = people.meet(account, by);
    const hand = from(req);
    if (notice === NOTICE && !p.off) tell(p);
    if (!first) { put(account, 'signed_in', { visit: 'again', door: by }, hand); return; }
    if (host.on || host.show) { p.came = { at: Date.now(), door: by, ...hand }; people.save(p); }
    welcome(account, p);
  });
}
function welcome(account, p) {
  if (!p.came || silence(account, p)) return;
  const { at, door: by, ...hand } = p.came;
  delete p.came;
  people.save(p);
  if (Date.now() - at < DAY) put(account, 'signed_in', { visit: 'first', door: by }, { at, ...hand });
}
const tell = (p) => { p.told = { notice: NOTICE, at: new Date().toISOString() }; people.save(p, { now: true }); };

const looked = new Map();                  // uuid -> when it was last asked which features they use: once an hour while that fails
// Beetle is in front of them. Said every half minute by every page and app: only the first time in a day says something.
export function opened(who, { notices = 'unknown' } = {}, req = null) {
  safely(() => {
    const account = people.accountOf(who);
    if (!account || !counting()) return;
    put(account, 'beetle_opened', { notices }, from(req));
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
// 'group'. `whose`: measure-people.js, siliconIs. `provider`: whose model it thinks with, where that is known. In a group nobody has to answer, so there it is never a failure.
const waits = new Map();                   // chat -> uuid -> { account, way, whose, hand, at, last, silent }
const SILENT = 10 * 60e3;
let waitTimer = null;
export function wrote(who, { chat, way = 'chat', whose = 'own', provider = 'other' }, req = null) {
  safely(() => {
    const account = people.accountOf(who);
    if (!account || !counting()) return;
    const inChat = waits.get(chat) || new Map();
    const w = inChat.get(account.uuid);
    if (w && !w.silent) { w.last = Date.now(); return; }          // they write on: it is one wait, from the first
    inChat.set(account.uuid, { account, way, whose, provider, hand: from(req), at: Date.now(), last: Date.now(), silent: false });
    waits.set(chat, inChat);
    if (!waitTimer) lookLater();
  });
}
// The silicon shows that it is at it: a step, a word.
export function working(chat) { for (const w of waits.get(chat)?.values() || []) w.last = Date.now(); }
// The answer came, or won't. `outcome`: 'answered', 'stopped' or 'failed', then with `reason`: 'signed_out', 'limit' or
// 'error'. Everyone who waits in that chat is answered. Nobody waits: a silicon that spoke by itself counts for nothing.
export function answered(chat, { outcome = 'answered', reason, provider } = {}) {
  safely(() => { const inChat = waits.get(chat); if (!inChat) return; waits.delete(chat); for (const w of inChat.values()) settle(w, outcome, reason, provider); });
}
function settle(w, outcome, reason, provider = w.provider) {
  if (w.way === 'group' && outcome !== 'answered') return;
  if (outcome === 'answered') put(w.account, 'silicon_talked', { way: w.way, whose: w.whose }, w.hand);
  else if (outcome !== 'stopped' && !w.silent) put(w.account, 'answer_failed', { reason, provider }, w.hand);
  // Ours are left out: with few people here, our own trying would be most of it. One that was silent is in it already.
  if (w.silent || people.whose(w.account).who === 'team') return;
  add('answers', { outcome, reason: outcome === 'failed' || outcome === 'silent' ? reason : undefined, provider, took: took(Date.now() - w.at) }, { who: w.account });
}
function lookLater(ms = 60e3) { waitTimer = setTimeout(() => { waitTimer = null; lookAtWaits(); }, ms); waitTimer.unref?.(); }
export function lookAtWaits(now = Date.now()) {
  safely(() => {
    for (const [chat, inChat] of waits) {
      for (const [uuid, w] of inChat) {
        if (w.silent ? now - w.at > DAY : now - w.last >= SILENT) {
          if (w.silent || w.way === 'group') { inChat.delete(uuid); continue; }
          settle(w, 'silent', 'silent');
          w.silent = true;                 // an answer may still come: then they talked, though late
        }
      }
      if (!inChat.size) waits.delete(chat);
    }
    if (waits.size && !waitTimer) lookLater();
  });
}

// ---------- off, on, and told ----------

function letGo(p) {
  for (const inChat of waits.values()) inChat.delete(p.uuid);
  posthog.drop(p.uuid);
  if (p.sent) posthog.forget(p.uuid);      // who was never sent is not made known there by asking for it to be deleted
  p.again = (p.again || 0) + 1;
  for (const k of ['sent', 'marks', 'came', 'counted', 'seen', 'answered']) delete p[k];
  people.save(p, { now: true });
}
export function turn(account, on) {
  const p = people.of(account);
  if (on) { delete p.off; tell(p); return; }               // who turns it on read what it is
  if (p.off) return;
  p.off = new Date().toISOString();
  delete p.told;
  letGo(p);
}
// An organization's owner turns it off for everyone in it. What each of them chose for themself stays.
export function turnOrg(org, on) {
  if (!people.isUuid(org)) return;
  people.setOrg(org, !on);
  if (!on) for (const p of people.all()) if (p.org === org) letGo(p);
}
// An account that is removed from Beetle.
export function forget(uuid) { const p = people.get(uuid); if (p) letGo(p); }

// What a page or an app needs to know: whether anything is counted here at all, whether they want it, whether they were
// shown the notice, and whether a window may tell anything (not in Europe).
export function stateOf(account) {
  const p = people.get(account.uuid) || {};
  const byOrg = people.orgIsOff(people.whose(account).org);
  const on = !p.off && !byOrg;
  const told = p.told?.notice === NOTICE;
  return {
    counts: (host.on || host.show) && host.from !== Infinity, on, by: byOrg ? 'organization' : 'you', told, notice: NOTICE,
    from: host.from > Date.now() && host.from !== Infinity ? new Date(host.from).toISOString() : null,
    window: on && told && counting() && !inEurope(account.timezone),
  };
}
// For the admin panel: does counting itself work?
export const health = () => ({ on: host.on, from: host.from && host.from !== Infinity ? new Date(host.from).toISOString() : null, ...posthog.state() });

// ---------- from a window ----------

const asked = new Map();                   // uuid -> when it last told something: twenty a minute are heard
function often(uuid) {
  const now = Date.now();
  const list = (asked.get(uuid) || []).filter((t) => now - t < 60e3);
  if (asked.size > 5000) asked.clear();
  asked.set(uuid, [...list, now].slice(-20));
  return list.length >= 20;
}
// Only what the list lets a window say. Whatever it is, the window hears that all is well: it has nothing to do about it.
export function fromWindow(account, body, req) {
  const { event: name, ...props } = body && typeof body === 'object' ? body : {};
  if (often(account.uuid)) return 'too_often';
  try {
    const may = Object.hasOwn(EVENTS, String(name)) && EVENTS[name].window;
    if (!may || (may !== true && Object.entries(may).some(([k, values]) => !values.includes(props[k])))) no('a window', null, 'not for it to say');
    return put(account, name, props, { ...from(req), window: true });
  } catch (e) {
    if (!(e instanceof Refused)) { safely(() => { throw e; }); return 'refused'; }
    show(/^\w{1,40}$/.test(name) ? name : '?', {}, e.message);
    return 'refused';
  }
}

// The addresses of it, given to index.js's list of routes.
export function register(on) {
  on('GET', '/api/measure', ({ session }) => stateOf(session.account));
  on('PUT', '/api/measure', ({ session, body }) => {
    if (typeof body?.on === 'boolean') turn(session.account, body.on);
    else if (Number.isInteger(body?.shown)) told(session.account, body.shown);
    else throw bad('Say `on`, true or false, or which notice was shown.');
    return stateOf(session.account);
  });
  on('POST', '/api/measure', ({ session, body, req }) => { fromWindow(session.account, body, req); return { ok: true }; });
}
// They were shown the notice. Another one than today's (a page or an app that is behind) is not it.
export function told(account, notice) {
  const p = people.of(account);
  if (notice !== NOTICE || p.off) return;
  if (p.told?.notice !== NOTICE) tell(p);
  safely(() => welcome(account, p));
}

// ---------- beginning and ending ----------

export function start() {
  people.seed();
  people.load().catch(() => {});
  if (host.on) { codes(); posthog.start(); }
}
// Beetle stops: a second for what is left, the rest waits in a file.
export async function close(ms = 1000) {
  sendSums();
  for (const t of [waitTimer, sumTimer, ...[...tries.values()].map((x) => x.timer)]) clearTimeout(t);
  people.flush();
  if (host.on) await posthog.close(ms);
}
// For tests: what waits goes now.
export const flush = () => posthog.flush();

setup();
