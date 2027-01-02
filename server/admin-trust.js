// What the admin panel shows of reports, of what was decided about accounts, and of who leaves (docs/trust.md, "For the
// admin panel", and docs/admin.md). The records belong to reports.js and the trust-*.js files; nothing is kept here.
//
// A report holds what its reporter chose to send us, somebody's words among it: the one place in the panel where such words
// are. So each opening is a line of the log before it is shown, and no list, notice or log line has any of it.
//
// Only owners, admins and whoever has the right `safety` read any of it (admin-settings.js, `reads`). Every other member hears
// how many wait and since when, and of an account or a silicon that it is stopped: in the same words whatever the reason is.
//
// What is about a child's safety has a right of its own (admin-settings.js, `rights`). Whoever lacks it gets a number. With it,
// a list still says nothing but the number of the report and its clock. A decision that comes from one says only that there
// is one, and what stands in it is opened like the report: by who has the right, and written down first.
import * as orgs from './orgs.js';
import * as reports from './reports.js';
import * as acts from './trust-acts.js';
import * as leave from './trust-leave.js';
import * as trust from './trust.js';
import { HELP, RESULTS, RULES, kindOf } from './trust-words.js';
import * as log from './admin-log.js';
import * as notice from './admin-notice.js';
import * as whose from './admin-whose.js';
import { Said, line, notFound, saying, unkeyed } from './admin-safe.js';
import { org, reads, rights } from './admin-settings.js';

// Who asks, as reports.js wants to know it.
export const asker = (me) => ({ id: me.id, name: me.name, safety: me.rights.includes('safety') });
const sees = (me) => me.rights.includes('safety');
// Said before it is known whether there is such a one, so that nothing can be found out by asking.
function mayRead(me) { if (!reads(me)) throw new Said(403, 'readers_only', 'This isn’t open to you.', 'An owner or admin can open it.'); }

// ---------- a report, by its number ----------

const ALL = { id: '', name: '', safety: true };
export const waiting = () => reports.queue(ALL, { limit: 1e6 }).items;
// Its row, for the panel itself: what of it may go out is for `row` below.
export const reportOf = (id) => waiting().find((r) => r.id === id) || reports.queue(ALL, { state: 'done', limit: 1e6 }).items.find((r) => r.id === id) || null;

const TYPES = { message: 'A message', person: 'A person', silicon: 'A silicon', group: 'A group', invite: 'An invitation' };
const account = (ref) => (whose.ID.test(String(ref)) ? ref : null);
// What a list says of one. Of a child's safety: that there is one, and until when.
export function row(r) {
  const own = { id: r.id, no: r.no, label: r.label, top: r.top, safety: r.safety, again: r.again, state: r.state, late: r.late, at: r.at, look_by: r.look_by, settle_by: r.settle_by, taken: r.taken?.name || null, result: r.result };
  if (r.safety) return own;
  const who = r.about.by || (r.about.type === 'message' ? null : r.about);
  return { ...own, about: { type: r.about.type, what: TYPES[r.about.type] || 'Something', name: line(who?.name || who?.id || r.about.name, 120), id: account(who?.id) || (/^si:/.test(who?.id || '') ? who.id : null) } };
}

// ---------- a decision ----------

const WHAT = { warned: 'A word about the rules', account_paused: 'Account paused', account_closed: 'Account closed', silicon_paused: 'Silicon paused', silicon_closed: 'Silicon closed', link_removed: 'Link switched off' };
export const everyAct = () => acts.list({ limit: 1e6 }).items;
export const isOn = (a) => a.state === 'on' && !(a.until && Date.parse(a.until) <= Date.now());
// Whether what stands in it is only for who has the right: its rule or its report is about a child's safety.
export const closely = (a) => a.rule === 'child' || (!!a.report && reportOf(a.report)?.safety === true);
export function decision(a, me, { open = false } = {}) {
  const close = closely(a);
  const may = !close || sees(me);
  const hidden = close && !(open && may);
  const r = a.report && !hidden ? reportOf(a.report) : null;
  return {
    // Without its id for who may not read it: the log names the ones that were opened, and those are all of this kind.
    id: may ? a.id : null, at: a.at, what: a.what, label: WHAT[a.what] || a.what, whom: { id: a.whom.id, name: whose.nameOf(a.whom.id) }, about: { type: a.about.type, id: a.about.id, name: line(a.about.name || a.about.id, 120) },
    until: a.until, by: a.by && { id: a.by.id, name: a.by.name }, mine: a.by?.id === me.id, on: isOn(a), hidden, may, over: a.over && { at: a.over.at, by: a.over.by?.name || null, words: hidden ? null : unkeyed(a.over.words) },
    rule: hidden ? null : { id: a.rule, title: RULES[a.rule] || a.rule }, words: hidden ? null : unkeyed(a.words), report: r && { id: r.id, no: r.no },
    object: may && a.object ? { at: a.object.at, by: a.object.by && a.object.by.id !== a.whom.id ? a.object.by.name || a.object.by.id : null, words: hidden ? null : unkeyed(a.object.words), answer: a.object.answer && { at: a.object.answer.at, kept: a.object.answer.kept, by: a.object.answer.by?.name || null, words: hidden ? null : unkeyed(a.object.answer.words) } } : null,
  };
}
// One that isn't shown in a list, opened by who has the right.
export function opened(q, me) {
  mayRead(me);
  const a = everyAct().find((x) => x.id === String(q.id || ''));
  if (!a) throw notFound('There is no such decision.');
  if (closely(a)) {
    if (!sees(me)) throw new Said(403, 'safety_only', 'This decision isn’t open to you.', 'It is for who has the right for it.');
    written(me, `decision ${a.id}`);
  }
  return { ...decision(a, me, { open: true }), others: others(me, a) };
}
const decided = (who, me) => acts.about(who).map((a) => decision(a, me));

// ---------- who else could answer ----------
// An objection is answered by somebody else than who decided. Who that could be is known from what the team's own people see
// of their organization (orgs.js), and from who signed in here as an owner or admin lately.
export function others(me, a) {
  const look = orgs.look(org);
  const seen = new Map();
  for (const [uuid, m] of Object.entries(look?.people || {})) if ((m.owner || m.admin) && m.kind !== 'silicon') seen.set(m.id, { id: m.id, name: m.name || m.id, uuid });
  if (!look?.full_at) for (const e of log.read({ type: 'sign-ins', limit: 200 }).items) if (e.type === 'in' && ['owner', 'admin'].includes(e.by.role) && Date.now() - Date.parse(e.at) < 90 * 86400e3 && !seen.has(e.by.id)) seen.set(e.by.id, { id: e.by.id, name: e.by.name, uuid: whose.uuidOf(e.by.id) });
  const list = [...seen.values()].filter((p) => p.id !== me.id && p.id !== a.by?.id);
  return (closely(a) ? list.filter((p) => rights.safety.has(p.uuid)) : list).map(({ id, name }) => ({ id, name }));
}

// ---------- how an account stands ----------

const stop = (p) => { const s = acts.accountIs(p); return s && { state: s.state, until: s.on, ...(s.state === 'closed' ? { waits: s.waits, gone: s.gone } : {}) }; };
const leaving = (p) => { const l = leave.list().find((x) => (p.uuid && x.uuid === p.uuid) || x.id === p.id); return l ? { why: l.why, at: l.at, on: l.on, held: l.held, tries: l.tries, stuck: l.stuck } : null; };
// { state: 'paused' | 'closed' | 'leaving', until }, or null while nothing stands in its way.
export function stands(p) {
  const s = stop(p);
  if (s) return s;
  const l = leaving(p);
  return l ? { state: 'leaving', until: l.on } : null;
}
// The same for who looks.
export const standsFor = (p, me) => { const s = stands(p); return s && !reads(me) ? { state: 'stopped', until: null } : s; };
// The silicons of theirs that our team stopped: id -> 'silicon_paused' | 'silicon_closed'.
export const stopped = (p) => new Map(acts.about(p).filter((a) => a.what.startsWith('silicon_') && isOn(a)).reverse().map((a) => [a.about.id, a.what]));

const holdOf = (uuid, me) => { const h = uuid && leave.holds()[uuid]; if (!h) return null; const may = sees(me) || h.by?.id === me.id; return { at: h.at, by: h.by?.name || null, until: h.until, over: !!h.until && Date.parse(h.until) <= Date.now(), words: may ? unkeyed(h.words) : null }; };
// For a person's page. How many reports about a child's safety there are is said to nobody without the right: here it would
// say about whom.
export function of(p, me) {
  if (!reads(me)) return { ...(standsFor(p, me) || { state: null, until: null }), kept: true, leaving: null, hold: null, reports: [], decisions: [] };
  const l = leaving(p);
  return {
    ...(stands(p) || { state: null, until: null }), leaving: l && { ...l, words: WHY[l.why] || l.why, stuck: l.stuck && (STEP[l.stuck] || l.stuck) }, hold: holdOf(p.uuid, me),
    reports: reports.about(p).sort((a, b) => b.at.localeCompare(a.at)).map(row), ...(sees(me) ? { safety: reports.safetyAbout(p) } : {}), decisions: decided(p, me),
  };
}
// Whether anything is known here of somebody who has neither a Home nor a sign-in: enough to open their page.
export const heardOf = (id, me) => { const p = reads(me) ? whose.known(id) : null; return p && (reports.about(p).length || acts.about(p).length || leaving(p) || (sees(me) && reports.safetyAbout(p))) ? p : null; };

// ---------- the lists ----------

const WHY = { asked: 'They asked for it', closed: 'We closed it', age: 'They said they are under 18', accounts: 'Silicon Accounts deleted the account' };
const STEP = { silicons: 'their silicons', home: 'their Home', others: 'what other parts of Beetle keep', 'sign-ins': 'their sign-ins', shared: 'what was shared with them', files: 'their files', trust: 'what they agreed to' };
// What waits for somebody of the team, in numbers: for Now, the navigation, and who may not read what it is. `oldest`, `objected`:
// since when the first of them waits.
const first = (list) => list.filter(Boolean).sort()[0] || null;
export function counts(me) {
  const q = reports.queue({ safety: false }, { limit: 1e6 });
  return { open: q.counts.open, late: q.counts.late, oldest: first(q.items.map((r) => r.at)), objected: first(acts.objections().map((a) => a.object?.at)), safety: sees(me) ? q.safety : { open: q.safety.open }, objections: acts.objections().length, stuck: leave.list().filter((l) => l.stuck).length };
}
export function queue(q, me) {
  const state = q.state === 'done' ? 'done' : 'open';
  if (!reads(me)) return { state, kept: true, items: [], more: false, counts: counts(me), told: notice.told() };
  const limit = Math.min(200, Math.max(1, Number(q.limit) || 50));
  const a = reports.queue(asker(me), { state, before: String(q.before || ''), limit });
  return { state, items: a.items.map(row), more: a.more, counts: counts(me), told: notice.told() };
}
export function decisions(q, me) {
  if (!reads(me)) return { kept: true, objections: [], items: [], more: false, counts: counts(me) };
  const limit = Math.min(200, Math.max(1, Number(q.limit) || 50));
  const open = acts.objections();
  // Of those about a child's safety, who hasn't the right hears how many there are.
  const shows = (a) => sees(me) || !closely(a);
  const mine = open.filter(shows);
  const every = everyAct();
  const all = every.filter(shows);
  return {
    objections: mine.map((a) => ({ ...decision(a, me), others: others(me, a) })),
    items: all.slice(0, limit).map((a) => decision(a, me)), more: all.length > limit, closely: { all: every.length - all.length, waiting: open.length - mine.length }, counts: counts(me),
  };
}
export function leavings(q, me) {
  if (!reads(me)) return { kept: true, items: [], holds: [], counts: counts(me) };
  const named = (uuid, id) => { const k = id ? { id, name: whose.nameOf(id) } : whose.named(uuid); return { uuid, id: k?.id || trust.idOf(uuid), name: k?.name || k?.id || uuid }; };
  const list = leave.list().sort((a, b) => Number(!!b.stuck) - Number(!!a.stuck) || (a.on || '9').localeCompare(b.on || '9'));      // without a day: it waits for our answer
  return {
    items: list.map((l) => ({ ...named(l.uuid, l.id), why: l.why, words: WHY[l.why] || l.why, at: l.at, on: l.on, held: l.held, tries: l.tries, stuck: l.stuck && (STEP[l.stuck] || l.stuck), hold: holdOf(l.uuid, me) })),
    holds: Object.keys(leave.holds()).map((uuid) => ({ ...named(uuid, trust.idOf(uuid)), ...holdOf(uuid, me), leaves: list.some((l) => l.uuid === uuid) })), counts: counts(me),
  };
}

// ---------- one report ----------

// What to do with it, in order. Those of a child's safety are the steps of docs/trust.md, "When a child is in danger".
function todo(r, { passed, done, whom, made, held }) {
  const take = { key: 'take', text: 'Take it, so that the others know you are on it.', done: r.state !== 'arrived', act: 'report.take' };
  const settle = { key: 'settle', text: 'Settle it. Whoever reported it reads what came of it.', done, act: 'report.settle' };
  if (r.safety) {
    return [
      { ...take, text: 'You have opened it. Take it. Don’t send it to anybody, don’t download it, don’t take a picture of the screen: in many countries having such a picture is a crime, also for who wants to help.' },
      { key: 'help', text: 'Is a child in danger right now? Call the police where the child is: 112 in India and the EU, 999 in the UK, 911 in the US. In India also Childline, 1098.' },
      { key: 'stop', text: 'Stop it: pause the account, with the rule “The safety of children” and plain words that don’t say what was reported.', done: !!whom && (!!whom.state && whom.state !== 'leaving'), act: whom ? 'trust.pause' : null },
      { key: 'keep', text: 'Keep it. The report can’t be changed, and nothing of a paused account is deleted. If the account is leaving, hold it.', done: held, act: whom?.leaving && !held ? 'trust.hold' : null },
      { key: 'tell', text: 'Report it, the same day.', list: ['India: the Special Juvenile Police Unit or the nearest police station, or cybercrime.gov.in (“Women/Child Related Crime”).', 'The US, and whatever isn’t tied to one country: NCMEC’s CyberTipline, report.cybertip.org.', 'The UK, when the person or the child is there: the National Crime Agency.'], done: passed },
      { key: 'passed', text: 'Write down to whom it went, and the number they gave.', done: passed, act: 'report.passed' },
      { key: 'close', text: 'Close the account when the authority has nothing against it.', done: whom?.state === 'closed', act: whom && whom.kind !== 'organization' ? 'trust.close' : null },
      settle,
      { key: 'after', text: 'It is kept for one year after the last of these steps, longer when an authority asks. Then it goes by itself.', act: 'report.hold' },
    ];
  }
  const now = { danger: 'Is somebody in danger right now? Call for help where they are: 112 in India and the EU, 999 in the UK, 911 in the US. When somebody’s life is at stake, the police have to be told.', intimate: 'Hurry: such a picture has to be out of reach two hours after the report. Whoever sent it needn’t prove anything.', impersonation: 'Hurry: pretending to be somebody has to be stopped two hours after the report.' }[r.kind];
  return [
    take, ...(now && !done ? [{ key: 'help', text: now, done: false }] : []),
    { key: 'read', text: 'Read what was sent, and compare it with our rule. Look at whom it is about, and at what was there before.' },
    { key: 'do', text: whom ? 'If it breaks a rule, do something about it. Whom it is about reads why, in your words, and can say that we are wrong.' : 'Nobody it is about has an account here, so nothing can be stopped from here. Say so when you settle it.', done: made.length > 0 },
    ...(r.kind === 'danger' ? [{ key: 'passed', text: 'If you told the police or somebody else outside Beetle, write it down.', done: passed, act: 'report.passed' }] : []),
    settle,
  ];
}
// The line its reporter reads of what came of it, as reports.js says it to them.
export const cameOf = (result, about) => (result === 'nothing' && about.type === 'group' ? RESULTS.nothing_group : RESULTS[result] || '').replace('{name}', () => (about.type === 'invite' ? 'who sent it' : (about.by || about).name || 'them')) || null;
const STEPS = { arrived: 'It arrived', opened: 'Opened it', looking: 'Took it', note: 'Wrote a note', kind: 'Called it something else', passed: 'Told somebody outside Beetle', done: 'Settled it', again: 'Asked us to look again', hold: 'Keeps it longer', unnamed: 'Whoever reported it left Beetle, and is no longer named' };
function steps(list, about) {
  const out = [];
  for (const s of list) {
    const more = { note: [s.words], kind: [kindOf(s.kind)?.label], passed: [s.to, s.number && `Their number: ${s.number}`, s.when && { at: s.when }], done: [cameOf(s.result, about), s.words], again: [s.words], hold: [s.words || 'No longer', s.until && { at: s.until }] }[s.what] || [];
    out.push({ at: s.at, what: s.what, text: STEPS[s.what] || s.what, by: s.by?.name || null, more: more.filter(Boolean).map((m) => (typeof m === 'string' ? unkeyed(m) : m)) });
  }
  return out;
}
// What can be done about it from here: [{ action, home, target?, label }].
function can(r, about, whom, silicon) {
  const out = [];
  if (silicon) out.push({ action: 'trust.silicon', home: silicon.home, target: silicon.handle, label: `Stop ${silicon.name}` });
  if (about.type === 'invite' && silicon) out.push({ action: 'trust.link', home: silicon.home, target: `silicon:${silicon.handle}`, label: 'Switch off its links' });
  if (/^g:/.test(about.id || '') && whom) out.push({ action: 'trust.link', home: whom.id, target: `group:${about.id}`, label: 'Switch off the group’s links' });
  if (whom) out.push({ action: 'trust.warn', home: whom.id, label: 'Write to them' }, ...(whom.state ? [] : [{ action: 'trust.pause', home: whom.id, label: 'Pause the account' }]), ...(whom.state === 'closed' || whom.kind === 'organization' ? [] : [{ action: 'trust.close', home: whom.id, label: 'Close the account' }]));
  return out;
}
// What was decided because of it, or about the same account since it arrived.
export const madeFor = (r, who) => everyAct().filter((a) => a.report === r.id || (who && a.at >= r.at && (a.whom.id === who.id || (who.uuid && a.whom.uuid === who.uuid))));

// The line in the log comes first, and when it can't be written nothing is shown. What the page asks anew after each step
// within ten minutes is not a line again; the report's own steps have every opening.
const shownAt = new Map();                 // who and which -> when it was last written down here that they opened it
const AGAIN = 10 * 60e3;
function written(me, title) {
  const key = `${me.uuid}|${title}`;
  if (Date.now() - shownAt.get(key) < AGAIN) return;
  log.opened(me, { title });
  shownAt.set(key, Date.now());
  if (shownAt.size > 1000) shownAt.delete(shownAt.keys().next().value);
}
// One report, whole.
export async function report(q, me) {
  mayRead(me);
  const r = reportOf(String(q.id || ''));
  if (!r) throw notFound('There is no such report.');
  if (r.safety && !sees(me)) throw new Said(403, 'safety_only', 'This report isn’t open to you.', 'It is for who has the right for it. Nothing about it is shown here.');
  // One about a child's safety is opened on purpose and never by a link alone.
  if (r.safety && q.open !== '1') return { closed: true, report: row(r) };
  written(me, `report ${r.no}`);
  const x = await saying(() => reports.open(asker(me), r.id));
  const { sent, sends, asks } = x.report;
  // Whom it is about. A group's first owner stands for it, and who made an invitation for that.
  const ref = x.whom.account || (r.about.type === 'group' ? { id: sent?.group?.owners?.[0]?.id, uuid: null } : null);
  const p = ref && whose.known(ref.id);
  if (p) p.uuid ||= ref.uuid || null;
  const stood = p && stands(p);
  const whom = p && { id: p.id, uuid: p.uuid, name: p.name, kind: p.kind, here: !p.stranger, silicons: p.silicons.length, state: stood?.state || null, until: stood?.until || null, leaving: !!leaving(p), held: !!holdOf(p.uuid, me) && !holdOf(p.uuid, me).over };
  const s = x.whom.silicon;
  const silicon = s && { id: s.id, handle: s.handle, name: line(s.name || s.id, 80), home: x.whom.account?.id || null, stopped: p ? stopped(p).get(s.id) || null : null };
  const made = madeFor(r, whom);
  const passed = x.steps.some((t) => t.what === 'passed');
  const before = x.steps.filter((t) => t.what === 'done').at(-1);
  const asked = (kindOf(x.report.sent_as)?.asks || []).filter((k) => asks?.[k.id]).map((k) => ({ label: k.label, value: k.tick ? 'Yes' : unkeyed(asks[k.id]) }));
  return {
    report: {
      id: r.id, no: r.no, kind: r.kind, label: r.label, sentAs: x.report.sent_as !== r.kind ? kindOf(x.report.sent_as)?.label : null, top: r.top, safety: r.safety, again: r.again, state: r.state, late: r.late, at: r.at, look_by: r.look_by, settle_by: r.settle_by, taken: r.taken?.name || null,
      result: r.result && cameOf(r.result, r.about), what: TYPES[r.about.type] || 'Something', words: unkeyed(x.report.words), asks: asked, by: x.report.by ? { id: x.report.by.id, name: line(x.report.by.name || x.report.by.id, 80) } : null, reach: x.report.reach ? unkeyed(x.report.reach) : null,
      sends: (sends || []).map((l) => ({ label: unkeyed(l.label), value: unkeyed(l.value), kind: l.kind })),
    },
    todo: todo(r, { passed, done: r.state === 'done', whom, made, held: !!whom?.held }), help: HELP[r.kind] || null, steps: steps(x.steps, r.about),
    whom, silicon, others: x.others.map(row), ...(sees(me) && whom ? { safety: reports.safetyAbout(whom) - (r.safety ? 1 : 0) } : {}), decisions: whom ? decided(whom, me) : [], can: me.role === 'member' ? [] : can(r, r.about, whom, silicon),
    // They asked us to look again, and who settled it the first time is the one who looks.
    same: r.again && r.state !== 'done' && before?.by?.id === me.id,
  };
}
