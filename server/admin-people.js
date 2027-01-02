// How somebody is who uses Beetle, for the people who look after them (docs/admin.md): when they were last here, on what,
// their Home, their AI accounts, their silicons, and what is wrong in plain words with what to do about it.
//
// Everything is put together field by field from what may be shown. There is no chat, no draft, no DNA, no log line, no
// error's words, no device's name, no token here, and an id nobody may have goes out as a reference (admin-safe.js).
import fs from 'node:fs';
import path from 'node:path';
import * as auth from './auth.js';
import { config } from './config.js';
import { RELEASE } from './features.js';
import * as feed from './feed.js';
import * as logbook from './logbook.js';
import * as phone from './phone.js';
import * as records from './records.js';
import * as ringing from './ringing.js';
import * as sandbox from './sandbox.js';
import * as sup from './supervisor.js';
import * as versions from './versions.js';
import * as machine from './admin-machine.js';
import * as numbers from './admin-numbers.js';
import * as trusted from './admin-trust.js';
import * as watch from './admin-watch.js';
import * as whose from './admin-whose.js';
import { KINDS, iso, line, notFound, refOf } from './admin-safe.js';
import { reads } from './admin-settings.js';
import { readJson } from './util.js';

const MIN = 60e3;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const age = (at) => (at ? Date.now() - Date.parse(at) : Infinity);
const SYSTEMS = { macos: 'Mac', windows: 'Windows', ios: 'iPhone or iPad', android: 'Android' };

// ---------- devices and sign-ins ----------

const kindOfDevice = (d) => {
  if (phone.isComputer(d)) return d.platform === 'macos' ? 'Mac' : 'Windows PC';
  const name = `${d.model || ''} ${d.name || ''}`;
  if (d.platform === 'ios') return /ipad/i.test(name) ? 'iPad' : 'iPhone';
  return /tablet|\btab\b/i.test(name) ? 'Android tablet' : 'Android phone';
};
const newest = () => {
  const l = versions.links();
  return { macos: l.macos, windows: l.windows, ios: l.iosRelease || null, android: l.android ? versions.androidRelease() : null };
};
// Its make ("Pixel 8"), unless that is only the name somebody gave it.
const makeOf = (d) => (d.model && d.model !== d.name ? line(d.model, 40) : '');

// Every sign-in, with the device whose app it is, and the apps that are on a device no longer signed in.
function devices(p, out = newest()) {
  const list = Object.entries(phone.peek(p.id).devices || {}).filter(([, d]) => age(d.seen_at) < 60 * DAY);
  const shown = ([, d]) => ({ kind: kindOfDevice(d), make: makeOf(d), system: SYSTEMS[d.platform || 'android'] || '', os: line(d.os, 20), version: line(d.app, 20) || null, behind: phone.waitsFor({ version: d.app, code: d.app_code, os: d.os }, out[d.platform || 'android']) ? out[d.platform || 'android'].versionName : null, heard: iso(d.seen_at) });
  const used = new Set();
  const rows = p.signIns.map((s) => {
    const on = list.filter(([, d]) => d.sid === s.sid).sort(([, a], [, b]) => (b.seen_at || '').localeCompare(a.seen_at || ''));
    for (const [id] of on) used.add(id);
    const asked = s.tokens?.asked || [];
    return {
      ref: refOf('sign-in', s.sid), since: iso(s.created_at), open: feed.isOpen(s), ...(on[0] ? shown(on[0]) : { kind: s.client === 'android' ? 'An app' : 'A browser', make: '', system: '', os: '', version: null, behind: null, heard: null }),
      // What they left out when they signed in: what Beetle can't do for them there.
      without: ['dm', 'ring'].filter((app) => asked.includes(app) && !auth.hasApp(s, app)),
    };
  });
  const gone = list.filter(([id]) => !used.has(id)).map((e) => ({ ref: null, since: null, open: false, out: true, without: [], ...shown(e) }));
  return [...rows.sort((a, b) => (b.open - a.open) || (b.heard || b.since || '').localeCompare(a.heard || a.since || '')), ...gone];
}

// What a sign-in is on, in words: "Mac", "iPhone", "a browser".
export function deviceOf(p, signIn) {
  const d = Object.values(phone.peek(p.id).devices || {}).filter((x) => x.sid === signIn.sid).sort((a, b) => (b.seen_at || '').localeCompare(a.seen_at || ''))[0];
  return d ? [kindOfDevice(d), makeOf(d)].filter(Boolean).join(', ') : signIn.client === 'android' ? 'an app' : 'a browser';
}

// ---------- a silicon ----------

const STUCK = 10 * MIN;
const STARTING = 3 * MIN;
const WAITS = 5 * MIN;
function silicon(s, p, rests, ours, reader) {
  const st = sup.status(s.handle);
  const seen = watch.silicon(s.handle);
  const fails = watch.within(seen.fails, DAY);
  const last = seen.fails.at(-1) || null;
  const waiting = records.held(s.handle).waiting || [];
  const oldest = waiting.map((w) => w.at).filter(Boolean).sort()[0] || null;
  const busy = st.busy.length;
  const quiet = busy && seen.last ? Math.round((Date.now() - seen.last) / 1000) : 0;
  const deployed = s.stage === 'deployed';
  const ruled = ours.get(s.id) || null;
  const wanted = deployed && s.desired === 'running' && !p.home?.held && !rests && !ruled;
  const waits = wanted && !busy && age(oldest) > WAITS && age(oldest) < Infinity;
  return {
    handle: s.handle, id: s.id, uuid: s.uuid || null, seed: s.pfpSeed || null, name: line(s.displayName || s.handle, 80),
    state: !deployed ? 'setup' : st.state, wanted, ruled: ruled ? (!reader ? 'stopped' : ruled === 'silicon_closed' ? 'closed' : 'paused') : rests ? 'rests' : null, since: iso(st.since), restarts: st.restarts, busy, quiet,
    stuck: wanted && st.state === 'running' && busy > 0 && quiet * 1000 > STUCK,
    slow: wanted && st.state === 'starting' && age(st.since) > STARTING,
    waiting: waiting.length, waitingSince: iso(oldest), waits,
    last: last ? { kind: last.kind, words: KINDS[last.kind] || KINDS.other, at: last.at, crash: !!last.crash } : null,
    failures: fails.length, crashes: watch.within(seen.crashes, DAY).length,
    deployedAt: iso(s.deployedAt), madeAt: iso(s.createdAt), pending: deployed && !!s.pending, shared: (s.guests || []).length, log: logbook.kept(s.handle).bytes || 0,
    minds: (s.isis || []).length, maker: s.maker?.id ? { id: line(s.maker.id, 80), name: line(s.maker.name || s.maker.id, 80) } : null,
  };
}

// ---------- a Home ----------

function homeOf(p) {
  const h = p.home;
  const up = !!sandbox.running(p.id);
  if (!h) return { state: 'none', disk: { bytes: null, at: null, measuring: false }, memory: null, limits: null };
  return {
    state: h.held ? 'paused' : up ? 'running' : 'stopped', since: iso(h.created_at),
    held: h.held ? { at: iso(h.held.at), by: line(h.held.by, 80), why: line(h.held.why, 300) } : null,
    disk: watch.disk(p.id), memory: machine.homeMemory(h.user), limits: { memory: h.limits?.memory || null, cpu: h.limits?.cpu || null, can: sandbox.isolated, usual: machine.usual(p.id) },
  };
}

// ---------- what is wrong, and what to do ----------
// level: bad (they can't use it), warn (soon, or sometimes), note (good to know). `tell`: what to write to them, when it is
// theirs to do. `act`: what the panel can do.

export const many = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;
// Seconds in words.
export const long = (s) => (s < 10 ? 'a moment' : s < 90 ? `${Math.round(s)} seconds` : s < 5400 ? `${Math.round(s / 60)} minutes` : s < 172800 ? `${Math.round(s / 3600)} hours` : `${Math.round(s / 86400)} days`);
const gb = (b) => `${(b / 1e9).toFixed(b < 1e10 ? 1 : 0)} GB`;

const RESTS = { paused: 'We paused their account, so they can’t use Beetle and none of their silicons runs.', closed: 'We closed their account, so they can’t use Beetle and none of their silicons runs.', leaving: 'Their account is being deleted, so none of their silicons runs.' };
export function findings({ person, home, accounts, silicons, devices: on, works = null, stands = null }) {
  const out = [];
  const say = (level, text, more = {}) => out.push({ level, text, ...more });
  if (home.state === 'paused') say('bad', `Beetle’s team paused this Home ${long(age(home.held.at) / 1000)} ago, so none of its silicons can run.${home.held.why ? ` Why: ${home.held.why}` : ''}`, { act: { action: 'home.lift', label: 'Lift the pause' } });
  const ask = 'An owner or admin can tell you more.';
  if (stands?.state === 'stopped') say('note', `This account is stopped. ${ask}`);
  else if (stands) say('note', `${person.kind === 'organization' && stands.state === 'paused' ? 'We paused this organization, so none of its silicons runs.' : RESTS[stands.state]}${stands.until ? ` ${stands.state === 'paused' ? 'Until' : stands.gone ? 'What was theirs was deleted on' : 'What is theirs goes on'} ${new Date(stands.until).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' })}.` : ''}`, { tell: stands.state === 'leaving' ? undefined : 'Open Beetle: it says why, and there you can tell us that we are wrong.' });
  const should = silicons.filter((s) => s.wanted);
  const inHome = (what) => `Open Home in Beetle and ${what}.${person.kind === 'organization' ? ' An owner or admin of theirs can.' : ''}`;
  // Somebody of an organization: what is wrong for them is wrong in its Home.
  if (works && works.health !== 'well') say(works.health, `Something is wrong in ${works.name}’s Home, where their silicons are. ${works.why}`, { go: { id: works.id, name: works.name } });

  // Nothing thinks without an AI account.
  if (should.length && accounts) {
    const list = accounts.accounts;
    const connected = list.filter((a) => a.state === 'connected');
    const limit = list.filter((a) => a.state === 'limit');
    const out_ = list.filter((a) => a.state === 'signed_out');
    if (!connected.length && !limit.length) {
      if (out_.length) say('bad', `${out_.length === 1 ? `Their only AI account (${out_[0].provider}) is` : `All ${out_.length} of their AI accounts are`} signed out, so no silicon can think.`, { tell: inHome('sign the account in again'), act: { action: 'limits.refresh', label: 'Look again' } });
      else say('bad', 'No AI account is connected, so no silicon can think.', { tell: inHome('connect an AI account') });
    } else if (!connected.length) {
      const back = limit.map((a) => a.meters.filter((m) => m.full).map((m) => m.resets).filter(Boolean).sort().at(-1)).filter(Boolean).sort()[0] || null;
      say('bad', `${limit.length === 1 ? `Their AI account (${limit[0].provider}) has` : 'All of their AI accounts have'} reached the limit, so no silicon can think until it starts over.`, { until: back, tell: 'Wait until it starts over, or connect another AI account in Home.', act: { action: 'limits.refresh', label: 'Read the limits again' } });
    } else {
      if (out_.length) say('warn', `${many(out_.length, 'AI account')} signed out (${[...new Set(out_.map((a) => a.provider))].join(', ')}). The others still work.`, { tell: inHome('sign it in again') });
      for (const a of connected.filter((x) => x.trouble)) say('warn', `Their ${a.provider} account could not be read: ${KINDS[a.trouble] || KINDS.other}.`, { act: { action: 'account.check', target: a.ref, label: 'Check it' } });
      const near = connected.filter((a) => a.meters.some((m) => m.used >= 0.9));
      if (near.length && near.length === connected.length) say('warn', 'Every connected AI account is close to its limit.', { tell: 'Connect another AI account in Home to go on without a break.' });
    }
  }

  for (const s of silicons) {
    const again = { act: { action: 'silicon.restart', target: s.handle, label: `Restart ${s.name}` } };
    if (s.state === 'setup') { if (age(s.madeAt) < 7 * DAY) say('note', `${s.name} was made ${long(age(s.madeAt) / 1000)} ago and not deployed yet.`, { tell: 'Open its settings in Beetle and press Deploy.' }); continue; }
    if (s.ruled === 'stopped') { say('note', `${s.name} is stopped. ${ask}`); continue; }
    if (s.ruled && s.ruled !== 'rests') { say('note', `We ${s.ruled === 'closed' ? 'closed' : 'paused'} ${s.name}. Nobody can start it until that is lifted.`, { tell: 'Settings, Your data and rules says why, and there you can tell us that we are wrong.' }); continue; }
    if (!s.wanted) { if (home.state !== 'paused' && !stands) say('note', `${s.name} is paused. They paused it themselves, or it never ran.`, { tell: 'Press Resume in Beetle.' }); continue; }
    const why = s.last && age(s.last.at) < HOUR ? ` Last time: ${s.last.words}.` : '';
    if (s.state === 'crashed') say('bad', `${s.name} crashed ${long(age(s.since) / 1000)} ago${s.crashes > 1 ? `, ${s.crashes} times in the last day` : ''}.${why}`, again);
    else if (s.state !== 'running' && s.state !== 'starting') say('bad', `${s.name} should be running and isn’t.${why}`, { act: { action: 'silicon.start', target: s.handle, label: `Start ${s.name}` } });
    else if (s.slow) say('bad', `${s.name} has been starting for ${long(age(s.since) / 1000)}.`, again);
    else if (s.stuck) say('bad', `${s.name} has been at work without a sign of life for ${long(s.quiet)}. It may hang.`, again);
    else if (s.waits) say('bad', `${many(s.waiting, 'message has', 'messages have')} waited ${long(age(s.waitingSince) / 1000)} for ${s.name}, which is doing nothing.`, again);
    else if (s.crashes >= 3) say('warn', `${s.name} runs, and crashed ${s.crashes} times in the last day.${why}`);
    else if (s.last && age(s.last.at) < HOUR) say('warn', `${s.name} runs. Its last turn failed ${long(age(s.last.at) / 1000)} ago: ${s.last.words}.`);
    if (s.pending) say('note', `${s.name} has changes that are not deployed.`, { tell: 'Press Deploy in its settings.' });
  }

  if (home.memory) {
    const { used, max, kills } = home.memory;
    if (kills) say('warn', `This Home ran out of memory ${many(kills, 'time')} since it started; its largest process was stopped each time.`, { act: { action: 'home.limit', label: 'Set its limits' } });
    else if (max && used / max > 0.9) say('warn', `Its memory is ${Math.round((used / max) * 100)}% full.`, { act: { action: 'home.restart', label: 'Restart the Home' } });
  }
  if (home.disk?.bytes > 10e9) say('note', `This Home takes ${gb(home.disk.bytes)} of the disk.`);

  if (person.kind === 'person') {
    if (!on.some((d) => !d.out)) say(should.length || works ? 'warn' : 'note', 'They are not signed in to Beetle anywhere.', { tell: 'Open Beetle and sign in.' });
    else {
      const dm = on.filter((d) => d.without.includes('dm'));
      if (dm.length) say('warn', `${dm.length === on.filter((d) => !d.out).length ? 'They' : `On ${many(dm.length, 'device')} they`} did not allow Silicon DM when they signed in, so messages to people can’t come through there.`, { tell: 'Sign out of Beetle and in again, and leave every app ticked.' });
      const old = on.filter((d) => d.behind && !d.out);
      if (old.length) say('note', `${many(old.length, 'app')} of theirs ${old.length === 1 ? 'is' : 'are'} behind: ${old.map((d) => `${d.kind} ${d.version || 'unknown'}, newest ${d.behind}`).join('; ')}.`, { tell: 'Update Beetle there: Settings, Updates and apps.' });
    }
  }
  const rank = { bad: 0, warn: 1, note: 2 };
  return out.sort((a, b) => rank[a.level] - rank[b.level]);
}

// ---------- one of them ----------

// What they are in the middle of, for whoever is about to restart something of theirs.
export function midst(p, handles = null) {
  const at = p.silicons.filter((s) => !handles || handles.includes(s.handle)).filter((s) => sup.status(s.handle).busy.length);
  const calls = (handles ? [] : ringing.ongoing(p.id)).length;
  return { working: at.map((s) => line(s.displayName || s.handle, 80)), calls };
}

const who = (p) => ({ id: p.id, uuid: p.uuid, name: p.name, kind: p.kind });
// An organization is here when one of its people is.
const isHere = (p) => feed.isThere(p.id) || p.people.some((x) => feed.isThere(x.id));
const last = (p) => [p.here, ...p.people.map((x) => x.here)].filter(Boolean).sort().at(-1) || null;
function look(p, { accounts, out, works, me } = {}) {
  const on = devices(p, out);
  const home = homeOf(p);
  const stands = trusted.standsFor(p, me);
  const ours = trusted.stopped(p);
  const silicons = p.silicons.map((s) => silicon(s, p, !!stands, ours, reads(me))).sort((a, b) => a.name.localeCompare(b.name));
  const person = who(p);
  return { person, home, silicons, devices: on, accounts, stands, findings: findings({ person, home, accounts, silicons, devices: on, works, stands }) };
}
const heard = (p, on) => [p.here, ...on.map((d) => d.heard)].filter(Boolean).sort().at(-1) || null;

export async function person(id, me, { force = false } = {}) {
  const all = whose.everyone();
  const p = all.get(String(id)) || trusted.heardOf(String(id), me);
  if (!p) throw notFound('Nobody here has that id.');
  const accounts = p.home ? await watch.accounts(p.id, { fresh: true, force }) : null;
  const works = p.works ? rowOf(all.get(p.works), { me }).row : null;
  const x = look(p, { accounts, works, me });
  const told = readJson(path.join(config.dataDir, 'updates.json'), {})?.silicons || {};
  return {
    ...x, stranger: !!p.stranger, trust: trusted.of(p, me),
    works, members: p.members ?? null,
    people: p.people.map((m) => ({ id: m.id, uuid: m.uuid, name: m.name, kind: m.kind, role: whose.roleOf(m), here: feed.isThere(m.id), lastHere: iso(m.here) })).sort((a, b) => (b.here - a.here) || (b.lastHere || '').localeCompare(a.lastHere || '')),
    here: isHere(p), lastHere: iso(last(p)), heard: iso(heard(p, x.devices)), use: numbers.useOf(p.id), calls: ringing.ongoing(p.id).length,
    accounts: accounts ? { at: accounts.at, live: watch.mayLook(p.id), limits: accounts.limits !== false, list: accounts.accounts, work: accounts.work || [] } : { at: null, live: watch.mayLook(p.id), limits: true, list: [], work: [] },
    // What waits to be newer: their apps, what they changed and didn't deploy, and whether their silicons heard of this Beetle.
    updates: { apps: x.devices.filter((d) => d.behind && !d.out).length, undeployed: x.silicons.filter((s) => s.pending).length, untold: p.silicons.filter((s) => s.stage === 'deployed' && told[s.handle]?.told !== RELEASE.id && (s.createdAt || '') < (readJson(path.join(config.dataDir, 'updates.json'), {})?.came?.[RELEASE.id] || '')).length, homeApps: sandbox.isolated },
    storage: { home: x.home.disk, logs: x.silicons.reduce((n, s) => n + s.log, 0), chats: chatsOf(p) },
  };
}

// How much Beetle itself keeps of their chats with silicons: only the size.
function chatsOf(p) {
  let n = 0;
  for (const s of p.silicons) {
    const dir = path.join(config.dataDir, 'chats', s.handle);
    try { for (const f of fs.readdirSync(dir)) n += fs.statSync(path.join(dir, f)).size; } catch { /* none kept */ }
  }
  return n;
}

// ---------- all of them ----------

const worst = (list) => (list.some((f) => f.level === 'bad') ? 'bad' : list.some((f) => f.level === 'warn') ? 'warn' : 'well');
function rowOf(p, { me, works = null, out = newest() }) {
  const x = look(p, { accounts: watch.lastAccounts(p.id), out, me });
  return { p, x, row: {
    ...x.person, here: isHere(p), lastHere: iso(last(p)) || iso(heard(p, x.devices)), works: works && { id: works.id, name: works.name }, stands: x.stands?.state || null, people: p.people.length, home: x.home.state, silicons: x.silicons.length, running: x.silicons.filter((s) => s.state === 'running').length, busy: x.silicons.filter((s) => s.busy).length,
    devices: [...new Set(x.devices.filter((d) => !d.out).map((d) => d.kind))], health: worst(x.findings), why: x.findings.find((f) => f.level !== 'note')?.text || '',
  } };
}
// As `me` may see them. What is wrong in an organization's Home stands at the organization, not at each of its people.
export function everyone(me) {
  const out = newest();
  const all = whose.everyone();
  return [...all.values()].map((p) => rowOf(p, { me, works: all.get(p.works), out }));
}

const ORDER = { bad: 0, warn: 1, well: 2 };
const SORTS = {
  need: (a, b) => ORDER[a.health] - ORDER[b.health] || (b.lastHere || '').localeCompare(a.lastHere || ''),
  last: (a, b) => (b.here - a.here) || (b.lastHere || '').localeCompare(a.lastHere || ''),
  name: (a, b) => a.name.localeCompare(b.name),
};
const IS = { here: (r) => r.here, need: (r) => r.health !== 'well', paused: (r) => r.home === 'paused' || ['paused', 'closed', 'stopped'].includes(r.stands), organizations: (r) => r.kind === 'organization' };
const counted = (rows) => ({ all: rows.length, ...Object.fromEntries(Object.entries(IS).map(([k, fn]) => [k, rows.filter(fn).length])) });
export const counts = (all) => ({ ...counted(all.map((e) => e.row)), silicons: all.reduce((n, e) => n + e.row.silicons, 0), running: all.reduce((n, e) => n + e.row.running, 0), busy: all.reduce((n, e) => n + e.row.busy, 0) });
export function list(me, { q = '', show = '', sort = 'last', limit = 100, from = 0 } = {}) {
  const all = everyone(me).map(({ p, row }) => ({ row, hit: whose.found(p, q) })).filter((e) => e.hit);
  const rows = all.filter(({ row }) => !Object.hasOwn(IS, show) || IS[show](row)).sort((a, b) => b.hit - a.hit || (SORTS[sort] || SORTS.last)(a.row, b.row)).map((e) => e.row);
  return { items: rows.slice(from, from + limit), total: rows.length, counts: counted(all.map((e) => e.row)) };
}

// Who needs somebody now, worst first: what the first page shows.
export function needs(all) {
  return all.flatMap(({ row, x }) => {
    const found = x.findings.filter((f) => f.level !== 'note');
    return found.length ? [{ person: x.person, here: row.here, lastHere: row.lastHere, health: row.health, findings: found.slice(0, 3), more: Math.max(0, found.length - 3) }] : [];
  }).sort((a, b) => ORDER[a.health] - ORDER[b.health] || (b.here - a.here) || (b.lastHere || '').localeCompare(a.lastHere || ''));
}
