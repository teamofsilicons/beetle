// What an organization's owners and admins see of how Beetle is used in it, and its log of what was changed. When and how much,
// never the words (docs/organizations.md, "Activity").
//
//   data/org-activity/<org_id>/<day>.jsonl   one line for each person, kind of device, silicon and day (UTC):
//     { who, uuid, device, app, silicon, sent, got, calls, seconds, first, last }      `silicon` null: Beetle was open. 90 days
//   data/org-log/<org_id>/<month>.jsonl      { id, at, by: { uuid, id, name }, what, about, text }, newest last. 12 months. Who `text`
//     names besides `by` is in `about`: `person` (a uuid), `guest` or `who` (an id), and `name`, as it was then
//
// Only what somebody does in Beetle in their work account is in either. What they do in their individual account isn't, whatever
// device it is on, and neither is what a guest does in their own.
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import * as orgs from './orgs.js';
import { id, now, readJsonl } from './util.js';

const DAY = 86400000;
export const KEEP_DAYS = 90;
export const KEEP_MONTHS = 12;
const activityDir = (org) => path.join(config.dataDir, 'org-activity', org);
const logDir = (org) => path.join(config.dataDir, 'org-log', org);
const dayOf = (at = Date.now()) => new Date(at).toISOString().slice(0, 10);

// ---------- how much ----------

// Counted in memory and written down twice a minute, each day's lines anew.
const days = new Map();                    // "<org>/<day>" -> Map("<uuid>|<device>|<silicon>" -> line)
const dirty = new Set();
let timer = null;
const fileOf = (key) => { const [org, day] = key.split('/'); return path.join(activityDir(org), `${day}.jsonl`); };
const keyOf = (l) => `${l.uuid}|${l.device}|${l.silicon || ''}`;
function linesOf(org, day) {
  const key = `${org}/${day}`;
  if (days.has(key)) return days.get(key);
  const lines = new Map(readJsonl(fileOf(key), Infinity).filter((l) => l?.uuid).map((l) => [keyOf(l), l]));
  if (day === dayOf()) { days.set(key, lines); for (const k of days.keys()) if (k.slice(-10) < dayOf(Date.now() - DAY) && !dirty.has(k)) days.delete(k); }
  return lines;
}
export function flush() {
  clearTimeout(timer);
  timer = null;
  for (const key of dirty) {
    try {
      fs.mkdirSync(path.dirname(fileOf(key)), { recursive: true, mode: 0o700 });
      const tmp = `${fileOf(key)}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, `${[...days.get(key).values()].map((l) => JSON.stringify(l)).join('\n')}\n`, { mode: 0o600 });
      fs.renameSync(tmp, fileOf(key));
      dirty.delete(key);
    } catch (e) { console.error(`[beetle] Activity was not written: ${e.message}`); }
  }
}
const lastDevice = new Map();              // uuid -> the kind of device they used last, for what comes back to them
// Counts something of a person in an organization. `add`: { sent, got, calls, seconds }. Anyone else isn't counted.
export function count(account, { device, app, silicon = null, ...add } = {}) {
  const org = orgs.orgOf(account?.id);
  if (!org || !account.uuid || !orgs.keeps(account) || (silicon && orgs.orgOf(`si:${silicon}`) !== org)) return;
  const kind = device || lastDevice.get(account.uuid) || 'web';
  if (device) lastDevice.set(account.uuid, device);
  const lines = linesOf(org, dayOf());
  const key = `${account.uuid}|${kind}|${silicon || ''}`;
  const had = lines.get(key);
  const at = now();
  const l = had || { who: account.id, uuid: account.uuid, device: kind, app: app || null, silicon, sent: 0, got: 0, calls: 0, seconds: 0, first: at, last: at };
  // Being here is written every few minutes at most; what they do, each time.
  const more = Object.entries(add).filter(([, n]) => n > 0);
  if (had && !more.length && Date.now() - Date.parse(had.last) < 5 * 60000) return;
  for (const [k, n] of more) l[k] = (l[k] || 0) + n;
  Object.assign(l, { who: account.id, last: at, ...(app ? { app } : {}) });
  lines.set(key, l);
  dirty.add(`${org}/${dayOf()}`);
  timer ||= setTimeout(flush, 30000);
  timer.unref?.();
}

// A silicon answered somebody, and a call of theirs is over (`item` as calllog.js shows it): each once.
export function answered(handle, carbon) {
  const p = orgs.orgOf(carbon) && orgs.person(orgs.orgOf(carbon), carbon);
  if (p) count({ id: carbon, uuid: p.uuid }, { silicon: handle, got: 1 });
}
const over = new Set();                    // calls counted
export function callOver(account, item, with_) {
  const key = `${account.uuid} ${item.ringid}`;
  if (!item.ended || !item.ms || Date.now() - Date.parse(item.ended) > 10 * 60000 || over.has(key)) return;
  if (over.size > 5000) over.clear();
  over.add(key);
  count(account, { silicon: /^si:/.test(String(with_)) ? with_.slice(3) : null, calls: 1, seconds: Math.round(item.ms / 1000) });
}

const daysBetween = (from, to) => { const out = []; for (let t = Date.parse(`${from}T00:00:00Z`); t <= Date.parse(`${to}T00:00:00Z`) && out.length <= KEEP_DAYS; t += DAY) out.push(dayOf(t)); return out; };
const DATE = /^\d{4}-\d{2}-\d{2}$/;
// From when to when a page asks: { from, to }, the last 30 days unless it says.
export function span({ from, to } = {}) {
  const end = DATE.test(String(to || '').slice(0, 10)) ? String(to).slice(0, 10) : dayOf();
  const begin = DATE.test(String(from || '').slice(0, 10)) ? String(from).slice(0, 10) : dayOf(Date.parse(`${end}T00:00:00Z`) - 29 * DAY);
  const oldest = dayOf(Date.now() - (KEEP_DAYS - 1) * DAY);
  return { from: begin < oldest ? oldest : begin, to: end };
}
const sums = () => ({ sent: 0, got: 0, calls: 0, seconds: 0 });
const addTo = (a, l) => { for (const k of ['sent', 'got', 'calls', 'seconds']) a[k] += l[k] || 0; };
// What happened in these days. `may(uuid)`: whose the page may show. `who(uuid, id)`: how a person is shown; `nameOf(handle)`: a silicon.
export function of(org, { from, to, may = () => true, who, nameOf }) {
  const people = new Map();
  const by_day = [];
  for (const day of daysBetween(from, to)) {
    const total = { day, sent: 0, calls: 0, seconds: 0, people: 0 };
    const on = new Set();
    for (const l of linesOf(org, day).values()) {
      if (!may(l.uuid)) continue;
      const p = people.get(l.uuid) || { uuid: l.uuid, id: l.who, last_seen: l.last, on: new Set(), ...sums(), devices: new Set(), silicons: new Map() };
      people.set(l.uuid, p);
      addTo(p, l);
      if (l.last > p.last_seen) p.last_seen = l.last;
      p.on.add(day);
      p.devices.add(l.device);
      on.add(l.uuid);
      total.sent += l.sent || 0; total.calls += l.calls || 0; total.seconds += l.seconds || 0;
      if (l.silicon) { const s = p.silicons.get(l.silicon) || { handle: l.silicon, name: nameOf(l.silicon), ...sums() }; addTo(s, l); p.silicons.set(l.silicon, s); }
    }
    total.people = on.size;
    by_day.push(total);
  }
  return {
    people: [...people.values()].map(({ on, devices, silicons, ...p }) => ({ ...p, ...who(p.uuid, p.id), days: on.size, devices: [...devices], silicons: [...silicons.values()].sort((a, b) => b.sent - a.sent) }))
      .sort((a, b) => b.last_seen.localeCompare(a.last_seen)),
    by_day,
  };
}
// When each of them was last here, from the last days' lines: Map(uuid -> ISO).
export function lastSeen(org, back = 30) {
  const out = new Map();
  for (const day of daysBetween(dayOf(Date.now() - back * DAY), dayOf())) for (const l of linesOf(org, day).values()) if (!(out.get(l.uuid) > l.last)) out.set(l.uuid, l.last);
  return out;
}

// ---------- what changed ----------

const listeners = new Set();
export const watch = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
// One line of an organization's log. `by`: an account; `about`: { person: uuid, silicon: handle, team, link… }, what it can be filtered by.
export function log(org, by, what, text, about = {}) {
  if (!orgs.ORG_ID.test(String(org))) return null;
  if (by && !orgs.keeps(by)) return null;
  let e = { id: id(8), at: now(), by: by ? { uuid: by.uuid, id: by.id, name: by.display_name || by.name || by.id } : null, what, about, text };
  for (const p of [about.guest && { id: about.guest, name: about.name }, about.who && { id: about.who, name: about.name }, ...Object.values(orgs.look(org)?.people || {})]) if (p && !orgs.keeps(p)) e = without(e, p, [p.name, p.id]);
  const file = path.join(logDir(org), `${e.at.slice(0, 7)}.jsonl`);
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    fs.appendFileSync(file, `${JSON.stringify(e)}\n`, { mode: 0o600 });
  } catch (err) { console.error(`[beetle] The log of ${org} was not written: ${err.message}`); }
  for (const fn of listeners) { try { fn(org, e); } catch { /* its own trouble */ } }
  return e;
}
// A line as if somebody had never been named in it.
const escaped = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function without(e, { uuid, id: who }, names) {
  const about = { ...e.about };
  if ((uuid && about.person === uuid) || [about.guest, about.who].includes(who)) for (const k of ['person', 'guest', 'who', 'name']) delete about[k];
  const theirs = !!uuid && e.by?.uuid === uuid;
  const all = [...new Set(names)].filter((n) => typeof n === 'string' && n.length > 1).sort((a, b) => b.length - a.length);
  // Somebody else with the same name, who did it, goes on having done it.
  const from = !theirs && e.by && all.includes(e.by.name) && e.text.startsWith(e.by.name) ? e.by.name.length : 0;
  const text = all.length ? e.text.slice(0, from) + e.text.slice(from).replace(new RegExp(`(?<![\\p{L}\\p{N}])(?:${all.map(escaped).join('|')})(?![\\p{L}\\p{N}_-]|\\.[\\p{L}\\p{N}])`, 'gu'), (_, at) => (at + from ? 'somebody' : 'Somebody')) : e.text;
  return { ...e, by: theirs ? { uuid: null, id: null, name: 'Somebody' } : e.by, about, text };
}
// A line about somebody, as they may read it themself: what they did is as it is, and what was done to them doesn't say by whom.
export function forThem(org, e, uuid) {
  if (!e.by || e.by.uuid === uuid) return e;
  return without(e, e.by, [e.by.name, e.by.id, orgs.look(org)?.people?.[e.by.uuid]?.name]);
}
// Beetle's own lines, newest first, older than the one named `before`, for which `may(line)` is true.
export function logged(org, { before, limit = 100, may = () => true }) {
  let months = [];
  try { months = fs.readdirSync(logDir(org)).filter((f) => /^\d{4}-\d{2}\.jsonl$/.test(f)).sort().reverse(); } catch { /* nothing yet */ }
  const out = [];
  let past = !before;
  for (const m of months) {
    for (const e of readJsonl(path.join(logDir(org), m), Infinity).reverse()) {
      if (!past) { past = e.id === before; continue; }
      if (may(e)) out.push(e);
      if (out.length >= limit) return out;
    }
  }
  return out;
}

// ---------- Silicon Organizations' log, in words ----------

const SAYS = {
  'org.created': (n) => `${n.by} made ${n.org}.`, 'org.updated': (n) => `${n.by} changed ${n.org}’s profile.`, 'org.publishing_policy_updated': (n) => `${n.by} changed who may publish.`,
  'team.created': (n) => `${n.by} made the team ${n.team}.`, 'team.updated': (n) => `${n.by} changed the team ${n.team}.`, 'team.deleted': (n) => `${n.by} deleted the team ${n.team}.`,
  'team.member_add': (n) => `${n.by} added ${n.who} to ${n.team}.`, 'team.member_remove': (n) => `${n.by} took ${n.who} out of ${n.team}.`,
  'team.admin_set': (n, d) => (d.admin ? `${n.by} made ${n.who} an admin of ${n.team}.` : `${n.who} is no longer an admin of ${n.team}.`),
  'admin.changed': (n, d) => (d.admin ? `${n.by} made ${n.who} an admin.` : `${n.who} is no longer an admin.`),
  'owner.offered': (n) => `${n.by} offered ${n.who} ownership.`, 'owner.added': (n) => `${n.by} is an owner now.`, 'owner.declined': (n) => `${n.by} didn’t take ownership.`, 'owner.stepped_down': (n) => `${n.by} stepped down as an owner.`, 'owner.removed': (n) => `${n.who} is no longer an owner.`,
  'member.joined': (n) => `${n.who} joined.`, 'member.left': (n) => `${n.by} left.`, 'member.removed': (n) => `${n.by} removed ${n.who}.`, 'member.renamed': (n, d) => `${n.by} changed ${n.who}’s handle to ${d.handle}.`, 'member.updated': (n) => `${n.by} changed the apps ${n.who} can use.`,
  'vote.started': (n) => `${n.by} asked to remove ${n.who} as an owner.`, 'vote.cast': (n) => `${n.by} voted on removing ${n.who}.`, 'vote.cancelled': (n) => `The vote on ${n.who} was called off.`, 'vote.passed': (n) => `The vote on ${n.who} passed.`, 'vote.failed': (n) => `The vote on ${n.who} didn’t pass.`,
  'invite.sent': (n, d) => `${n.by} invited ${d.target}.`, 'invite.resent': (n) => `${n.by} sent an invitation again.`, 'invite.cancelled': (n) => `${n.by} took back an invitation.`, 'invite.accepted': (n) => `${n.by} accepted an invitation.`, 'invite.declined': () => 'An invitation was declined.',
  'silicon.created': (n) => `${n.by} made ${n.who}.`, 'silicon.updated': (n) => `${n.by} changed ${n.who}’s profile.`, 'silicon.stk_rotated': (n) => `${n.by} gave ${n.who} a new key.`, 'silicon.linked': (n) => `${n.by} brought ${n.who} into ${n.org}.`,
  'policy.org_changed': (n) => `${n.by} changed which apps ${n.org} can use.`, 'policy.team_changed': (n) => `${n.by} changed which apps ${n.team} can use.`, 'policy.member_changed': (n) => `${n.by} changed which apps ${n.who} can use.`,
};
// A line of it as one of Beetle's. An address in an invitation is never shown.
export function fromOrganizations(org, e) {
  const look = orgs.look(org);
  const named = (uuid, nobody = 'Somebody') => look?.people?.[uuid]?.name || orgs.left(org, uuid)?.name || (uuid === 'invitation-recipient' ? 'Who was invited' : nobody);
  const d = e.data || {};
  const n = { by: named(e.actor), who: e.member ? named(e.member, /^silicon\./.test(e.kind) ? 'a silicon' : undefined) : '', team: look?.teams?.[e.team]?.name || d.name || 'a team', org: orgs.nameOf(org) };
  const say = SAYS[e.kind];
  const p = look?.people?.[e.actor] || orgs.left(org, e.actor);
  return {
    id: `o${e.id}`, at: new Date((e.occurred_at || 0) * 1000).toISOString(), by: { uuid: e.actor, id: p?.id || null, name: n.by }, what: e.kind,
    about: { ...(e.member ? { person: e.member } : {}), ...(e.team ? { team: e.team } : {}) },
    text: (say ? say(n, { ...d, target: /@/.test(String(d.target)) ? 'somebody by email' : d.target }) : `${n.by}: ${e.kind.replace(/[._]/g, ' ')}.`), from: 'organizations',
  };
}

// Some of what is done in Beetle is in Organizations' log too, as what Beetle did there for it. Beetle's line says more, so it is the one
// that is shown: `done(line)` says yes to a line of theirs that one of `ours` has already.
const SAME = {
  'org.made': (e) => e.kind === 'org.created',
  'silicon.made': (e, l) => ['silicon.created', 'member.joined'].includes(e.kind) && !!l.about.uuid && e.member === l.about.uuid,
  // By a link they are invited and accept in one step. Who joins again later joined twice.
  'link.joined': (e, l) => ['invite.accepted', 'member.joined'].includes(e.kind) && e.member === l.about.person && Math.abs(e.occurred_at * 1000 - Date.parse(l.at)) < 10 * 60000,
};
export function already(org, may) {
  const ours = logged(org, { limit: Infinity, may: (l) => !!SAME[l.what] && may(l) });
  return (e) => ours.some((l) => SAME[l.what](e, l));
}

// Somebody of whom nothing may stay (org-forget.js): how much they used Beetle goes, and the log goes on without them. `names`: what they
// are known to have been called.
export function forgetPerson(who, names = []) {
  flush();
  lastDevice.delete(who.uuid);
  const write = (file, lines) => { fs.writeFileSync(`${file}.tmp`, lines.map((l) => `${JSON.stringify(l)}\n`).join(''), { mode: 0o600 }); fs.renameSync(`${file}.tmp`, file); };
  const filesOf = (root) => { try { return fs.readdirSync(path.join(config.dataDir, root), { recursive: true }).filter((f) => f.endsWith('.jsonl')).map((f) => path.join(config.dataDir, root, f)); } catch { return []; } };
  for (const file of filesOf('org-activity')) {
    const lines = readJsonl(file, Infinity);
    const rest = lines.filter((l) => l?.uuid !== who.uuid);
    if (rest.length !== lines.length) write(file, rest);
  }
  for (const lines of days.values()) for (const [k, l] of lines) if (l.uuid === who.uuid) lines.delete(k);
  const logs = filesOf('org-log').map((file) => [file, readJsonl(file, Infinity)]);
  const called = [...names];
  for (const [, lines] of logs) for (const e of lines) {
    if (e.by?.uuid === who.uuid) called.push(e.by.name, e.by.id);
    if (e.about?.person === who.uuid || [e.about?.guest, e.about?.who].includes(who.id)) called.push(e.about.name);
  }
  for (const [file, lines] of logs) {
    const next = lines.map((e) => without(e, who, called));
    if (next.some((e, i) => JSON.stringify(e) !== JSON.stringify(lines[i]))) write(file, next);
  }
}

// ---------- kept so long ----------

export function prune(at = Date.now()) {
  orgs.pruneLeft(new Date(at - KEEP_MONTHS * 31 * DAY).toISOString());
  const oldest = dayOf(at - (KEEP_DAYS - 1) * DAY);
  const d = new Date(at);
  const month = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - KEEP_MONTHS, 1)).toISOString().slice(0, 7);
  for (const [root, old] of [['org-activity', (f) => f.slice(0, 10) < oldest], ['org-log', (f) => f.slice(0, 7) < month]]) {
    let names = [];
    try { names = fs.readdirSync(path.join(config.dataDir, root)); } catch { continue; }
    for (const org of names) for (const f of fs.readdirSync(path.join(config.dataDir, root, org))) if (/^\d{4}-\d{2}(-\d{2})?\.jsonl$/.test(f) && old(f)) fs.rmSync(path.join(config.dataDir, root, org, f), { force: true });
  }
}
export function begin() {
  prune();
  setInterval(() => { try { prune(); } catch (e) { console.error('[beetle] Old activity stayed:', e.message); } }, DAY / 2).unref();
}
export function forgetForTests() { flush(); days.clear(); lastDevice.clear(); }
