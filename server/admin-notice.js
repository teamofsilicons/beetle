// A notice to Beetle's own team that a report waits, on their own devices, at any time of day: some reports have to be looked
// at within two hours (docs/trust.md, "The clocks"). Who gets it is named in BEETLE_ADMIN_NOTICES, by account uuid.
//
// It says how urgent it is and until when, and nothing else: not what was reported, not its kind, not about whom, not its
// number. It comes as it arrives, once more when half of its time is gone, and for an objection to a decision of ours.
//
//   data/records/admin/notices.json   { told: { "<report or decision>": { new, look, settle } }, at }     what was sent and when
//
// Nothing is lost when Beetle stops in between: what waits is looked through every minute, and what nobody was told of yet,
// they are told of then.
import path from 'node:path';
import * as auth from './auth.js';
import { config } from './config.js';
import * as phone from './phone.js';
import * as orgs from './orgs.js';
import * as reports from './reports.js';
import * as acts from './trust-acts.js';
import * as trust from './trust.js';
import { kindOf } from './trust-words.js';
import * as door from './admin-auth.js';
import * as trusted from './admin-trust.js';
import * as whose from './admin-whose.js';
import { address, notices, org, rights } from './admin-settings.js';
import { readJson, writeJson } from './util.js';

const HOUR = 3600e3;
const EVERY = 60e3;
// Many at once are one notice. What isn't urgent waits for others this long.
const CALM = 10 * 60e3;
const file = path.join(config.dataDir, 'records', 'admin', 'notices.json');
let kept = null;
const book = () => (kept ||= { told: {}, at: 0, ...readJson(file, {}) });

// ---------- to whom ----------

const idOf = (uuid) => auth.signIns().find((s) => s.account.uuid === uuid)?.account.id || trust.idOf(uuid) || whose.named(uuid)?.id || null;
// Who is named, for the page: { name, id, devices } with the number of devices it sounds on. id null: never signed in to Beetle;
// then the name is what the
// organization says or this panel's own sign-in, or null.
export const told = () => [...notices].map((uuid) => { const id = idOf(uuid); return { id, name: (id && whose.nameOf(id)) || orgs.look(org)?.people?.[uuid]?.name || door.nameOf(uuid), devices: id ? phone.told(id) : 0, safety: rights.safety.has(uuid) }; });
// What is about a child's safety goes to those who may open it. If none of those is named, everybody hears that something waits.
const listeners = (close) => { const may = [...notices].filter((u) => rights.safety.has(u)); return close && may.length ? may : [...notices]; };

// ---------- what ----------

const urgent = (r) => r.top || (kindOf(r.kind)?.look ?? 24) <= 2;
// What somebody should hear of now: [{ key, mark: [names], urgent, close, again, due, half }].
export function due(at = Date.now(), had = book().told) {
  const out = [];
  for (const r of trusted.waiting()) {
    const k = kindOf(r.kind);
    if (!k) continue;
    const key = `${r.id}${r.again ? '+' : ''}${r.safety ? '!' : ''}`;         // asked again, or moved to those with the right: they hear of it anew
    const was = had[key] || {};
    const from = Date.parse(r.look_by) - k.look * HOUR;
    const half = (hours) => at >= from + (hours * HOUR) / 2;
    const first = r.state === 'arrived';
    const on = { key, urgent: urgent(r), close: r.safety, again: r.again, due: first ? r.look_by : r.settle_by, first };
    if (!was.new) out.push({ ...on, mark: ['new', ...(half(k.look) ? ['look'] : []), ...(half(k.settle) ? ['settle'] : [])], half: false });
    else if (first && !was.look && half(k.look)) out.push({ ...on, mark: ['look', ...(half(k.settle) ? ['settle'] : [])], half: true });
    else if (!was.settle && half(k.settle)) out.push({ ...on, mark: ['settle'], half: true });
  }
  for (const a of acts.objections()) if (!had[a.id]?.new) out.push({ key: a.id, mark: ['new'], urgent: false, close: trusted.closely(a), objection: true });
  return out;
}
// The words, for one device's clock.
export function wording(list, clock) {
  const some = list.filter((x) => !x.objection);
  const n = some.length;
  const says = list.length > n ? (list.length - n === 1 ? 'Somebody doesn’t agree with a decision of ours, and waits for an answer.' : `${list.length - n} people don’t agree with a decision of ours, and wait for an answer.`) : '';
  if (!n) return { title: 'Somebody waits for our answer', text: `${says} It’s in the admin panel.` };
  const first = [...some].sort((a, b) => a.due.localeCompare(b.due))[0];
  const hot = some.some((x) => x.urgent);
  const half = some.every((x) => x.half);
  const what = `${hot ? 'urgent ' : ''}report${n === 1 ? '' : 's'}`;
  const title = half ? `${n === 1 ? (hot ? 'An' : 'A') : n} ${what} still wait${n === 1 ? 's' : ''}` : n === 1 ? (hot ? 'An urgent report' : 'A new report') : `${n} ${hot ? 'reports, one or more urgent' : 'new reports'}`;
  const late = Date.parse(first.due) < Date.now();
  const by = late ? `Its time was up on ${clock(first.due)}.` : `Please ${first.first ? 'look at it' : 'settle it'} by ${clock(first.due)}${half ? ': half of the time is gone' : ''}.`;
  return { title, text: [n > 1 ? by.replace(/^Its time/, 'The time of the first').replace(' it by', ' the first by') : by, says, 'It’s in the admin panel.'].filter(Boolean).join(' ') };
}

// ---------- sending ----------

export function look(at = Date.now()) {
  if (!notices.size) return 0;
  const b = book();
  const list = due(at, b.told);
  let sent = 0;
  // Everybody hears of theirs in one notice. What isn't urgent comes along with it, or waits a little for others.
  if (list.length && (list.some((x) => x.urgent) || at - b.at >= CALM)) {
    const reached = new Set();
    for (const uuid of notices) {
      const mine = list.filter((x) => listeners(x.close).includes(uuid));
      const id = mine.length && idOf(uuid);
      if (!id) continue;
      try {
        phone.fromBeetle(id, { ...wording(mine, (t) => phone.clockOf(id, t)), link: address?.secure ? `${address.origin}/#/reports` : null });
        for (const x of mine) reached.add(x.key);
        sent += 1;
      } catch (e) { console.error(`[beetle] The notice of a report: ${e.code || e.message}`); }
    }
    // What nobody was told of is tried again the next time.
    for (const x of list) if (reached.has(x.key)) b.told[x.key] = { ...b.told[x.key], ...Object.fromEntries(x.mark.map((m) => [m, new Date(at).toISOString()])) };
    if (sent) b.at = at;
  }
  const waits = new Set([...trusted.waiting().map((r) => r.id), ...acts.objections().map((a) => a.id)]);
  const over = Object.keys(b.told).filter((k) => !waits.has(k.replace(/[+!]+$/, '')));
  for (const k of over) delete b.told[k];
  if (sent || over.length) writeJson(file, b);
  return sent;
}

let timer = null;
let soon = null;
const now = () => { clearTimeout(soon); soon = setTimeout(safely, 500); soon.unref(); };
function safely() { try { look(); } catch (e) { console.error(`[beetle] The notices of reports: ${e.code || e.message}`); } }
let heard = false;
export function start() {
  if (timer || !notices.size) return;
  if (!heard) { heard = true; reports.onNew(now); acts.onObjection(now); }
  timer = setInterval(safely, EVERY);
  timer.unref();
  now();
}
export function stop() { clearInterval(timer); clearTimeout(soon); timer = null; }
