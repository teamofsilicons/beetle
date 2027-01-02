// What pages and apps have to do with counting (docs/analytics.md, "What each app needs"): the card that asks, the answer to
// it, and what only a window knows, such as which screen is open. All of it under one address, /api/measure, which also
// serves whoever reads our site and is not signed in.
//
// What a window tells is kept in memory and added up, and goes out as one event when somebody was quiet for half an hour: how
// Beetle was used in that time, and not one event for each tap. Records that are not on the list are left out, one by one.
//
// Somebody on our site who is not signed in has two cookies at the most, both ours and read by nobody else:
//   beetle_count     what they answered, to which words and when: "no.1.20270102", "yes…", or "shown…". For a year.
//   beetle_visitor   a random id, and where they came from the first time. Only once they may be counted, and never where a
//                    yes has to come first and hasn't. When they sign in, what they read is joined to their account as soon
//                    as that may be counted, and the cookie goes, so two accounts on one computer are never joined.
// A browser that asks not to be tracked has said no: no card, and neither of the two is set.
import crypto from 'node:crypto';
import * as asking from './measure-asking.js';
import { ALWAYS, CAME, DEVICE, EVENTS, LIST, MARKS, RECORDS } from './measure-list.js';
import * as people from './measure-people.js';
import * as measure from './measure.js';
import * as orgs from './orgs.js';
import { HttpError, bad } from './util.js';

const QUIET = 30 * 60e3;                   // no word for this long: the session is over
const LONG = 3 * 3600e3;                   // one that goes on is sent in parts
const MOST = 200;                          // records in one request
const OFTEN = 30;                          // requests in a minute, for an account or a visitor
const OPEN = 20000;                        // sessions at a time
const NEW = 30;                            // new visitors in an hour from one address, and
const ALL_NEW = 20000;                     // from all of them together

// ---------- who is not signed in ----------

const YEAR = 365 * 24 * 3600;
const ROBOT = /bot\b|bot\/|crawl|spider|slurp|preview|headless|lighthouse|curl|wget|python|java\/|go-http|monitor|facebookexternal|^$/i;
const cookie = (req, name) => new RegExp(`(?:^|;\\s*)${name}=([\\w.-]{1,1000})`).exec(req?.headers?.cookie || '')?.[1] || '';
function setCookie(res, name, value, { secure, age = YEAR } = {}) {
  res?.appendHeader?.('Set-Cookie', `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${value ? age : 0}${secure ? '; Secure' : ''}`);
}
const isSecure = (req) => req?.headers?.['x-forwarded-proto'] === 'https';
// Ids of visitors are of a kind no account has, so nobody can name an account as what they were before.
const visitorId = () => crypto.randomUUID().replace(/^(.{14})4(.{4})./, '$18$2b');
const isVisitor = (id) => people.isUuid(id) && /^.{14}8.{4}b/.test(id) && !people.get(id);

// What this browser knows of somebody who is not signed in: { answer, words, shown, id, came }.
function visitorOf(req) {
  const [, said, words] = /^(yes|no|shown)\.(\d{1,4})\.\d{8}$/.exec(cookie(req, 'beetle_count')) || [];
  const v = { answer: said === 'shown' ? null : said || null, words: Number(words) || null, shown: said === 'shown' ? Number(words) : null, id: null, came: null };
  try {
    const kept = JSON.parse(Buffer.from(cookie(req, 'beetle_visitor'), 'base64url').toString('utf8'));
    if (isVisitor(kept.id)) { v.id = kept.id; v.came = measure.check('a visit', kept.came || {}, CAME); }
  } catch { /* none, or not as we wrote it */ }
  return v;
}
const remember = (res, req, said) => setCookie(res, 'beetle_count', `${said}.${asking.WORDS}.${new Date().toISOString().slice(0, 10).replace(/-/g, '')}`, { secure: isSecure(req) });
// Whether this browser says by itself that somebody may be counted: for what happens before there is a page to ask.
const mayByCookie = (req) => { const v = visitorOf(req); return !asking.wantsNone(req) && (v.answer === 'yes' ? v.words : v.shown) === asking.WORDS; };

// Somebody is signing in from this browser: who they were on our site until now, for measure.arrived. Their id ends here.
export function leaving(req, res) {
  return measure.leniently(() => {
    const v = visitorOf(req);
    if (asking.wantsNone(req)) { letGo(v.id, req, res); v.id = v.came = null; }
    if (v.id) { for (const [key, s] of open) if (s.visitor === v.id) end(key); setCookie(res, 'beetle_visitor', '', { secure: isSecure(req) }); people.visitor(v.id, { joined: true }); }
    return v.id || v.answer ? v : null;
  }) || null;
}
// A step of signing in, before we know whose it is: only added up, and only for browsers that may be counted.
export function signIn(step, { door = 'other', platform, req } = {}) {
  if (mayByCookie(req)) measure.add('sign_in_steps', { step, door, platform: platform || measure.from(req).platform });
}

// ---------- how it stands ----------

const settledFor = (why) => (why === 'age' || why === 'organization' ? why : null);
// What a page or an app needs to know. `card`: which one to show now, or null. `counting`: whether it may tell anything.
// `on`: how the switch in Settings stands. `settled`: why there is no switch: 'not_here' (this Beetle counts nothing, or not
// yet), 'age' (the age step was not passed), 'organization' (its owner turned it off for everyone); on our site also 'browser'
// (it asks not to be tracked). `some`: something was counted before.
function answerWith(settled, card, on, counting, { where = 'card', some = false, org = null, text = {} } = {}) {
  return { card: settled ? null : card, counting: !settled && counting, on: !settled && on, settled, words: asking.WORDS, text: { card: settled || !card ? null : asking.words(where, card, some), settings: asking.settings(!settled && on, org), ...text } };
}
// The same for a visitor of our site, whose answer is in their browser. `choices`: what the foot of the page opens, whatever
// was answered: how it stands now, and the card once more.
function siteState(settled, v, first) {
  const s = { answer: v.answer, words: v.words, shown: v.shown, first };
  const [card, on, some] = [asking.cardFor(s), !asking.unsaid(s), !!v.id];
  const { title, close, ...now } = asking.TEXT.choices;
  const choices = { title, close, now: settled === 'browser' ? now.browser : on ? now.on : now.off, card: settled ? null : asking.words('site', card || (on && !first ? 'tell' : 'ask'), some) };
  return answerWith(settled, card, on, on, { where: 'site', some, text: { choices: settled === 'not_here' ? null : choices } });
}
function stateFor({ session, req, res, zone }) {
  const ready = measure.isSetUp() && measure.counting();
  if (!session) {
    const v = visitorOf(req);
    if (asking.wantsNone(req)) letGo(v.id, req, res);
    return siteState(!ready ? 'not_here' : asking.wantsNone(req) ? 'browser' : null, v, asking.askedFirst([zone], req));
  }
  const { account } = session;
  const p = people.get(account.uuid);
  const first = asking.askedFirst([zone, account.timezone], req);
  if (p && zone !== undefined && p.first !== first) { p.first = first; people.save(p); }      // they are somewhere else now
  const now = p || { first };
  const why = asking.silence(account, now);
  return answerWith(ready ? settledFor(why) || (why === 'nobody' ? 'not_here' : null) : 'not_here', asking.accountCard(account, now), !why, measure.maySay(account), { some: !!p?.sent, org: whereAtWork(account) });
}
// The name of their organization, for the words in Settings. Beetle's own team needs none: theirs does see what is counted.
function whereAtWork(account) {
  const { account: kind, who } = people.whose(account);
  return kind === 'work' && who !== 'team' ? orgs.nameOf(orgs.orgOf(account.id)) : null;
}

// ---------- sessions ----------

const open = new Map();                    // whose|session -> what was told in it
let timer = null;
const packs = { feature: 'uses', setting: 'settings', time: 'times', notification: 'notices', call: 'calls' };
const mostOf = (pack) => EVENTS.session_ended.props[pack].most;

const fresh = (who) => ({ ...who, id: crypto.randomUUID(), at: Date.now(), last: Date.now(), front: 0, about: {}, came: null, screens: [], pages: [], controls: {}, uses: [], settings: [], times: [], notices: [], calls: [] });
function sessionOf(key, who) {
  let s = open.get(key);
  if (s && (Date.now() - s.last >= QUIET || Date.now() - s.at >= LONG)) { const goesOn = Date.now() - s.last < QUIET; end(key); s = { ...fresh(who), ...(goesOn && { id: s.id, about: s.about, came: s.came, visit: s.visit }) }; open.set(key, s); }
  if (!s) {
    if (open.size >= OPEN) end(open.keys().next().value);
    open.set(key, (s = fresh(who)));
  }
  s.last = Date.now();
  s.hand = who.hand;
  if (!timer) later();
  return s;
}
// What was told goes out, as one event.
function end(key) {
  const s = open.get(key);
  open.delete(key);
  if (!s) return;
  const some = (list) => (list.length ? list : undefined);
  const controls = Object.keys(s.controls).length ? s.controls : undefined;
  const about = { device: 'other', system: 'other', ...s.about };
  measure.leniently(() => {
    if (s.visitor) {
      if (!s.pages.length) return;
      const props = measure.check('site_visited', { session: s.id, visit: s.visit, ...about, ...s.came, seconds: s.front, pages: s.pages, controls }, EVENTS.site_visited.props);
      if (measure.counting(s.at)) measure.out('site_visited', { ...props, platform: 'web', list: LIST }, { who: s.visitor, at: s.at, ip: s.hand.ip });
      return;
    }
    if (!s.screens.length && !s.pages.length && !controls && !packsOf(s).length) return;
    measure.put(s.account, 'session_ended', {
      session: s.id, ...about, seconds: s.front, screens: some(s.screens), pages: some(s.pages), controls,
      uses: some(s.uses), settings: some(s.settings), times: some(s.times), notices: some(s.notices), calls: some(s.calls),
    }, { ...s.hand, at: s.at });
  });
}
const packsOf = (s) => Object.values(packs).flatMap((p) => s[p]);
// One timer, for the next one that will have been quiet long enough; none while there is no session.
function later() {
  clearTimeout(timer);
  timer = null;
  if (!open.size) return;
  const next = Math.min(...[...open.values()].map((s) => s.last)) + QUIET;
  timer = setTimeout(look, Math.max(1000, next - Date.now() + 100));
  timer.unref?.();
}
export function look(now = Date.now()) {
  for (const [key, s] of [...open]) if (now - s.last >= QUIET) end(key);
  later();
}

// One record, added to the session. Throws when it isn't on the list.
function add(s, record) {
  const kind = record && typeof record === 'object' && Object.keys(RECORDS).find((k) => Object.hasOwn(record, k));
  if (!kind) throw new measure.Refused('a record: not on the list');
  if (s.visitor && kind !== 'page' && kind !== 'control') throw new measure.Refused(`${kind}: not from somebody who is not signed in`);
  const r = measure.check(kind, record, RECORDS[kind]);
  if (kind === 'step') measure.put(s.account, 'setup_step_seen', r, s.hand);
  else if (kind === 'broke') measure.put(s.account, 'app_broke', { kind: r.broke, place: r.place, build: r.build }, s.hand);
  else if (kind === 'control') s.controls[r.control] = (s.controls[r.control] || 0) + 1;
  else if (kind === 'screen') { if (s.screens.at(-1) !== r.screen && s.screens.length < EVENTS.session_ended.props.screens.most) s.screens.push(r.screen); }
  else if (kind === 'page') { if (s.pages.at(-1) !== r.page && s.pages.length < EVENTS.session_ended.props.pages.most) s.pages.push(r.page); }
  else { const pack = s[packs[kind]]; if (pack.length < mostOf(packs[kind])) pack.push(r); }
}
// What a device says of itself: each by itself, so one word we don't know takes nothing else with it.
function device(s, about, refused) {
  if (!about || typeof about !== 'object') return;
  for (const [key, value] of Object.entries(about)) {
    measure.leniently(() => { if (!Object.hasOwn(DEVICE, key)) throw new measure.Refused(`about, ${/^\w{1,30}$/.test(key) ? key : 'something'}: not on the list`); s.about[key] = measure.check('about', { [key]: value }, { [key]: DEVICE[key] })[key]; }, refused);
  }
}
// Where somebody came from: { from: the host of the page before, marks: { utm_source: … } } becomes words of the list.
function cameFrom(came, req, refused) {
  const site = typeof came?.from === 'string' ? came.from.slice(0, 200) : '';
  const out = { source: measure.source(site, req.headers.host) };
  const more = { ...(!['direct', 'beetle'].includes(out.source) && { site }), ...Object.fromEntries(Object.entries(MARKS).map(([ours, theirs]) => [ours, came?.marks?.[theirs]])) };
  for (const [key, value] of Object.entries(more)) if (value) measure.leniently(() => { out[key] = measure.check('came', { [key]: value }, { [key]: CAME[key] })[key]; }, refused);
  return out;
}

const counts = new Map();                  // who, or which address -> how often in this minute or hour
let since = { minute: 0, hour: 0 };
function often(what, most, span) {
  const now = Math.floor(Date.now() / (span === 'hour' ? 3600e3 : 60e3));
  if (since[span] !== now) { since = { ...since, [span]: now }; for (const k of counts.keys()) if (k.startsWith(span)) counts.delete(k); }
  const key = `${span}|${what}`;
  counts.set(key, (counts.get(key) || 0) + 1);
  return counts.get(key) > most;
}

// What a window tells. Always answers, and never with an error.
function told({ session, req, res, body }) {
  const refused = [];
  const answer = (counting) => ({ ok: true, counting, ...(refused.length && measure.tellsRefused() ? { refused } : {}) });
  const zone = body?.about?.zone;
  const now = stateFor({ session, req, res, zone });
  if (!now.counting) return answer(false);
  const key = people.isUuid(body?.session) ? body.session : 'one';
  let who;
  if (session) {
    if (often(session.account.uuid, OFTEN, 'minute')) return answer(true);
    who = { account: session.account, hand: measure.hand(req) };
  } else {
    if (ROBOT.test(req.headers['user-agent'] || '')) return answer(false);
    const v = visitorOf(req);
    const hand = measure.hand(req);
    if (often(v.id || hand.ip || 'here', OFTEN, 'minute')) return answer(true);
    who = { visitor: v.id, hand, visit: 'again' };
    if (!v.id) {
      if (often(hand.ip || 'here', NEW, 'hour') || often('everyone', ALL_NEW, 'hour')) return answer(false);
      const came = cameFrom(body?.came, req, refused);
      who = { visitor: visitorId(), hand, visit: 'first', came };
      setCookie(res, 'beetle_visitor', Buffer.from(JSON.stringify({ id: who.visitor, came })).toString('base64url'), { secure: isSecure(req) });
    }
  }
  if (who.visitor) people.visitor(who.visitor);
  const s = sessionOf(`${who.visitor || who.account.uuid}|${who.hand.platform}|${key}`, who);
  if (s.visitor) s.came ||= who.came || cameFrom(body?.came, req, refused);
  device(s, body?.about, refused);
  s.front += Math.min(Math.max(Math.round(Number(body?.front) || 0), 0), 3600);
  const did = Array.isArray(body?.did) ? body.did : [];
  if (did.length > MOST) refused.push(`did: more than ${MOST}`);
  for (const record of did.slice(0, MOST)) measure.leniently(() => add(s, record), refused);
  return answer(true);
}

// ---------- their answer ----------

function put({ session, req, res, body }) {
  const zone = typeof body?.zone === 'string' ? body.zone : undefined;
  const yesOrNo = body?.answer;
  const shown = Number.isInteger(body?.shown);
  if (!shown && yesOrNo !== 'yes' && yesOrNo !== 'no') throw bad('Say `answer`, yes or no, or which words were shown.');
  const was = stateFor({ session, req, res, zone });
  if (was.settled === 'not_here' || was.settled === 'age' || was.settled === 'browser') return was;
  const first = asking.askedFirst(session ? [zone, session.account.timezone] : [zone], req);
  const today = body.words === asking.WORDS;
  if (session) {
    const { platform } = measure.from(req);
    if (yesOrNo) measure.answer(session.account, yesOrNo, { words: body.words, platform, first }); else measure.shown(session.account, body.shown, { platform, first });
    if (platform === 'web' && yesOrNo === 'no') remember(res, req, 'no');      // on our site too, once they have signed out. A yes here is none there
  } else {
    const v = visitorOf(req);
    if (yesOrNo === 'no') letGo(v.id, req, res);
    if (yesOrNo === 'no' || (yesOrNo && today)) remember(res, req, yesOrNo);
    else if (shown && body.shown === asking.WORDS && !first && !v.answer) remember(res, req, 'shown');      // where a yes comes first, having seen it is nothing to keep
    const said = yesOrNo === 'no' || (yesOrNo && today) ? { answer: yesOrNo, words: asking.WORDS, shown: null } : { ...v, shown: shown && !first ? body.shown : v.shown };
    return siteState(null, { ...said, id: yesOrNo === 'no' ? null : v.id }, first);
  }
  return stateFor({ session, req, res, zone });
}
function letGo(id, req, res) {
  if (!id) return;
  for (const [key, s] of open) if (s.visitor === id) open.delete(key);
  measure.forgetVisitor(id);
  setCookie(res, 'beetle_visitor', '', { secure: isSecure(req) });
}

// ---------- for everyone in an organization ----------

// Its owner's to decide, and nobody else's to see. `on`: false is off for everyone; true leaves it to each of them.
function ownedBy(session) {
  const { org, role } = people.whose(session.account);
  if (!org || role !== 'owner') throw new HttpError(403, 'owners_only', 'Only an owner of the organization can do that.');
  return org;
}
const organization = (org) => ({ on: !people.orgIsOff(org), here: measure.isSetUp() && measure.counting(), text: asking.TEXT.organization });
function putOrganization({ session, body }) {
  const org = ownedBy(session);
  if (typeof body?.on !== 'boolean') throw bad('Say `on`, true or false.');
  if (body.on === people.orgIsOff(org)) measure.turnOrg(org, body.on);
  return organization(org);
}

// ---------- what is counted, for whoever wants to know ----------

const valuesOf = (spec) => (spec.kind === 'word' ? spec.words : spec.kind === 'records' ? Object.fromEntries(Object.entries(spec.of).map(([k, v]) => [k, valuesOf(v)])) : spec.kind === 'name' || spec.kind === 'names' || spec.kind === 'tally' ? `one of our ${spec.of}` : KIND_WORDS[spec.kind]);
const KIND_WORDS = {
  number: 'a whole number', amount: 'a number, rounded to two digits', uuid: 'a random-looking number', version: 'a version', build: 'the version of our page', page: 'a page of our site', pages: 'pages of our site',
  route: 'a part of our server', code: 'one of our error codes', place: 'a line of our code', features: 'ids of our features', value: 'one of the choices we offer', model: 'the public name of a model',
  language: 'a language, such as en-IN', zone: 'a time zone', site: 'the name of a website', mark: 'the mark on a link of ours',
};
export const list = () => ({
  list: LIST, words: asking.WORDS,
  always: Object.fromEntries(Object.entries(ALWAYS).map(([k, v]) => [k, valuesOf(v)])),
  events: Object.entries(EVENTS).map(([name, e]) => ({ name, when: e.about, why: e.asks, about: e.sum ? 'nobody' : e.visitor ? 'visitor' : 'account', place: !!e.place, what: Object.fromEntries(Object.entries(e.props).map(([k, v]) => [k, valuesOf(v)])) })),
  names: { screens: measure.NAMES.screens, controls: measure.NAMES.controls, features: measure.NAMES.features, settings: measure.NAMES.settings, times: measure.NAMES.times, notifications: measure.NAMES.notifications },
});

const copied = new Map();                  // who -> when: once an hour
async function copy({ session, req, res }) {
  const v = session ? null : visitorOf(req);
  const who = session?.account.uuid || v.id;
  if (!session && !v.id) throw new HttpError(404, 'nothing_counted', asking.TEXT.copy.nothing);
  if (Date.now() - (copied.get(who) || 0) < 3600e3) throw new HttpError(429, 'too_often', asking.TEXT.copy.often);
  if (copied.size > 5000) copied.clear();
  copied.set(who, Date.now());
  let all;
  try { all = await measure.copyFor(session?.account, v?.id); } catch { copied.delete(who); throw new HttpError(503, 'copy_unavailable', asking.TEXT.copy.notNow); }
  res.setHeader('Content-Disposition', 'attachment; filename="what-beetle-counted.json"');
  return all;
}

// ---------- the addresses ----------

export function register(on) {
  const zoneOf = (query) => (typeof query?.zone === 'string' ? query.zone : undefined);
  const opts = { open: true };              // also for our site, where nobody is signed in
  on('GET', '/api/measure', ({ session, req, res, query }) => stateFor({ session, req, res, zone: zoneOf(query) }), opts);
  on('PUT', '/api/measure', put, opts);
  on('POST', '/api/measure', told, opts);
  on('DELETE', '/api/measure', ({ session, req, res, query }) => { if (session) measure.wipe(session.account); else letGo(visitorOf(req).id, req, res); return stateFor({ session, req, res, zone: zoneOf(query) }); }, opts);
  on('GET', '/api/measure/copy', copy, opts);
  on('GET', '/api/measure/organization', ({ session }) => organization(ownedBy(session)));
  on('PUT', '/api/measure/organization', putOrganization);
  on('GET', '/api/measure/list', list, opts);
}
measure.onLettingGo((uuid) => { for (const [key, s] of open) if (s.account?.uuid === uuid) open.delete(key); });
// Beetle stops: what was told so far goes out. Before measure.close().
export function close() { for (const key of [...open.keys()]) end(key); clearTimeout(timer); timer = null; }
