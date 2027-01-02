// What changes at Silicon Organizations' own site, as it happens there: while somebody of an organization has Beetle open, its stream
// of changes is followed with the sign-in of one of them, an admin's where there is one, as an admin sees everybody. An event only
// says that something is different, so the organization is read again after each: then everybody's rights here are the new ones, and
// the open pages read what they show anew. Without a stream (nobody is there, or Organizations has none to spare) the copies go on
// as they are, each renewed within a minute of its person's next step (orgs.js, `ready`).
//
//   One stream for an organization, at most MOST in all. Organizations ends each after four or five minutes, to be opened again.
import * as auth from './auth.js';
import * as feed from './feed.js';
import * as orgs from './orgs.js';

export const MOST = Number(process.env.BEETLE_ORG_STREAMS) || 40;
const LINGER = Number(process.env.BEETLE_ORG_LINGER) || 30000;      // it stays this long after the last page closed
const SILENT = 35000;                      // Organizations says something every ten seconds, if only that it is there
const WAITS = [1000, 2000, 4000, 8000, 16000, 30000];
const REFUSED = 10 * 60000;                // how long a sign-in it turned away isn't tried again

const lines = new Map();                   // org -> { org, session, cut, tries, timer, going, reading, again, seen }
const refused = new Map();                 // a sign-in's id -> until when
const isAdmin = (s) => !!orgs.standing(s.account.uuid)?.admin;
const can = (s) => auth.signedIn(s) && auth.hasApp(s, orgs.APP) && !auth.blockedOf(s) && !((refused.get(s.sid) || 0) > Date.now());

// The sign-in to follow an organization with: the one in use already, unless an admin's is there now.
function pick(org, had) {
  const all = feed.sessionsOpen((id) => orgs.orgOf(id) === org).filter(can);
  const same = had && all.find((s) => s.sid === had.sid);
  return (same && isAdmin(same) && same) || all.find(isAdmin) || same || all[0] || null;
}

function stop(line) {
  clearTimeout(line.timer);
  clearTimeout(line.going);
  line.cut?.abort();
  if (lines.get(line.org) === line) lines.delete(line.org);
}
// Somebody came or went: each organization with a page open has its stream, as far as there are any.
function sync(org) {
  const had = lines.get(org);
  const session = pick(org, had?.session);
  if (!session) {
    if (had && !had.going) had.going = setTimeout(() => { had.going = null; if (pick(org)) return; stop(had); next(); }, LINGER).unref();
    return;
  }
  if (had) {
    clearTimeout(had.going);
    had.going = null;
    if (had.session.sid === session.sid) return;
    had.session = session;
    had.tries = 0;
    had.cut?.abort();
    later(had, 0);
    return;
  }
  if (lines.size >= MOST) return;
  const line = { org, session, cut: null, tries: 0, timer: null, going: null, reading: null, again: false, seen: null };
  lines.set(org, line);
  later(line, 0);
}
// One ended: another organization that waits for a stream gets its place.
function next() {
  for (const org of new Set(feed.withStreams((id) => orgs.orgOf(id)).map(orgs.orgOf))) { if (lines.size >= MOST) return; if (!lines.has(org)) sync(org); }
}
function later(line, ms) {
  clearTimeout(line.timer);
  line.timer = setTimeout(() => { line.timer = null; follow(line).catch((e) => { console.error('[beetle] organizations’ changes:', e.message); again(line); }); }, ms);
  line.timer.unref();
}
const again = (line) => { const n = line.tries++; later(line, WAITS[Math.min(n, WAITS.length - 1)] * (0.75 + Math.random() * 0.5)); };

async function follow(line) {
  if (lines.get(line.org) !== line) return;
  const { session } = line;
  const cut = new AbortController();
  line.cut = cut;
  const mine = () => lines.get(line.org) === line && line.cut === cut;
  // Another sign-in may do where this one is turned away.
  const other = () => { refused.set(session.sid, Date.now() + REFUSED); if (refused.size > 1000) refused.delete(refused.keys().next().value); stop(line); sync(line.org); if (!lines.has(line.org)) next(); };
  if (!can(session)) { stop(line); sync(line.org); return; }
  let silent = null;
  const heard = () => { clearTimeout(silent); silent = setTimeout(() => cut.abort(), SILENT); silent.unref(); };
  heard();
  let how = 'lost';
  try {
    const r = await orgs.changesOf(session, cut.signal);
    if (!mine()) { r?.body?.cancel().catch(() => {}); return; }
    if (!r || [401, 403, 404].includes(r.status)) { r?.body?.cancel().catch(() => {}); if (r && r.status !== 401) await read(line); other(); return; }
    if (!r.ok) { r.body?.cancel().catch(() => {}); again(line); return; }
    let kept = '';
    const words = new TextDecoder();
    reading: for await (const part of r.body) {
      if (!mine()) { cut.abort(); return; }
      heard();
      kept += words.decode(part, { stream: true }).replace(/\r/g, '');
      for (let i = kept.indexOf('\n\n'); i >= 0; i = kept.indexOf('\n\n')) {
        const event = /^event: ?(\w+)/m.exec(kept.slice(0, i))?.[1];
        kept = kept.slice(i + 2);
        if (event === 'ready') line.tries = 0;
        if (event === 'ready' || event === 'refresh') read(line);
        else if (event === 'reconnect' || event === 'unavailable' || event === 'closed') { how = event; break reading; }
      }
      if (kept.length > 65536) break;
    }
  } catch { /* the connection broke, or it was cut */ } finally { clearTimeout(silent); }
  if (!mine()) return;
  cut.abort();
  if (how === 'closed') { await read(line); other(); } else if (how === 'reconnect') later(line, Math.random() * 1000); else again(line);
}

// Reads the organization again; one reading at a time, and another after it when more came meanwhile.
function read(line) {
  if (line.reading) { line.again = true; return line.reading; }
  line.reading = (async () => {
    do { line.again = false; await look(line).catch(() => { /* Organizations is away, or this person is out: who asks next learns it */ }); } while (line.again);
  })().finally(() => { line.reading = null; });
  return line.reading;
}
const inOrder = (o) => JSON.stringify(Object.keys(o || {}).sort().map((k) => (o[k].members ? { ...o[k], members: [...o[k].members].sort(), admins: [...o[k].admins].sort() } : o[k])));
async function look(line) {
  const { org, session } = line;
  const had = orgs.look(org);
  const before = had && { members: inOrder(had.people), teams: inOrder(had.teams) };
  const asked = Date.now();
  const { view, standing } = await orgs.load(session);
  const now = orgs.look(org);
  // An admin sees everybody: who has Beetle open, was in it before this was asked and isn't there is out. Anyone else sees only part,
  // so each who is here is asked about by themself.
  const people = new Map(feed.sessionsOpen((id) => orgs.orgOf(id) === org).filter((s) => s.account.uuid !== session.account.uuid && !(standing.admin && now.people[s.account.uuid])).map((s) => [s.account.uuid, s]));
  const out = (s) => standing.admin && Date.parse(s.created_at) < asked - 15000;
  const rest = [];
  for (const s of people.values()) if (out(s)) orgs.out(s); else rest.push(s);
  await Promise.all(Array.from({ length: 4 }, async () => { for (let s = rest.pop(); s; s = rest.pop()) await orgs.load(s).catch(() => {}); }));
  const is = { invites: JSON.stringify(view.invites || []), owners: JSON.stringify([view.owner_offers || [], view.votes || []]) };
  const then = line.seen;
  line.seen = is;
  const after = orgs.look(org);
  const said = new Set();
  if (before && before.members !== inOrder(after.people)) said.add('members');
  if (before && before.teams !== inOrder(after.teams)) said.add('teams');
  if (then && then.invites !== is.invites) said.add('invites');
  if (then && then.owners !== is.owners) said.add('owners');
  for (const change of said) orgs.changed(org, change, { known: true });
}

feed.onComing((carbon) => { const org = orgs.on() && orgs.orgOf(carbon); if (org) setImmediate(sync, org); });
// A role is another one: the stream may be an admin's from now on. A sign-in ended: it goes on with somebody else's.
orgs.watch(({ org, change }) => { if (change === 'standing' && lines.has(org)) setImmediate(sync, org); });
auth.onEnd(({ account }) => { const org = orgs.orgOf(account?.id); if (org && lines.has(org)) setImmediate(sync, org); });

// For tests: which organizations are followed, and with whose sign-in.
export const followed = () => [...lines.values()].map((l) => ({ org: l.org, as: l.session.account.id }));
