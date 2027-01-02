// What somebody of the team decides in the admin panel: each step with a report, and what is done about an account that
// breaks the rules (docs/trust.md, docs/admin.md). reports.js and the trust-*.js files do it; here is what is asked for
// first, what whom it is about will read, and the line in the log.
//
// The reason isn't written in the log as with other changes: the one a person reads is with the decision, a note is with the
// report, and not everybody on the team may read either. The log says who did which of these, when, for whom and how it ended.
import * as leave from './trust-leave.js';
import * as reports from './reports.js';
import * as acts from './trust-acts.js';
import * as trust from './trust.js';
import { ACTS, KINDS, RESULTS, RULES, STOPPED, kindOf } from './trust-words.js';
import * as people from './admin-people.js';
import * as trusted from './admin-trust.js';
import * as whose from './admin-whose.js';
import { Said, bad, line, looksLikeKey, notFound, saying } from './admin-safe.js';
import { org } from './admin-settings.js';

const DAY = 86400e3;
const dayOf = (at) => new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const many = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;
const nameOf = (s) => line(s.displayName || s.handle, 80);

// ---------- what is filled in ----------
// A field for the page to ask for: { name, kind: 'choice' | 'text' | 'long' | 'tick', label, hint, options, start, needed, optional, most },
// with `begun` (words begun by what another field says) and `when` (asked only then). admin/fields.js draws them.

const DAYS = { 1: 'For a day', 3: 'For 3 days', 7: 'For a week', 14: 'For two weeks', 30: 'For 30 days' };
const UNTIL = { name: 'days', kind: 'choice', label: 'How long', options: [['', 'Until we have settled it with them'], ...Object.entries(DAYS)], start: '' };
const untilOf = (v) => { if (!v.days) return null; if (!Object.hasOwn(DAYS, v.days)) throw bad('For how long?'); return new Date(Date.now() + v.days * DAY).toISOString(); };

const GAP = '…';
// What the person reads, begun for each rule (docs/sensitive-words.md, "The reason itself"). What happened is still missing:
// only who looked at it can say that.
const begun = (did) => Object.fromEntries(Object.entries(RULES).map(([id, title]) => [id, id === 'child' ? `We have to look into something about your account. Our rule is “${title}”. That’s why ${did}.` : `On ${GAP}, ${GAP}. Our rule is “${title}”. That’s why ${did}.`]));
const RULE = (kind) => ({ name: 'rule', kind: 'choice', label: 'Which rule', needed: true, options: [['', 'Choose one'], ...Object.entries(RULES)], start: Object.hasOwn(RULES, kind || '') ? kind : '' });
const REASON = (did, whom = 'They read') => ({ name: 'words', kind: 'long', label: `Why: ${whom.toLowerCase()} this`, begun: { by: 'rule', of: begun(did) }, most: 2000,
  hint: 'What happened, as a fact, then the rule and what we did. Not who reported it, not what we think of them, and no “repeatedly” without saying what.' });
const written = (v, name, least, what) => {
  const t = String(v[name] ?? '').trim();
  if (t.length < least) throw bad(`Say ${what}.`);
  if (t.includes(GAP)) throw bad(`There is still a gap (${GAP}) in the words. Say what happened, and when.`);
  if (looksLikeKey(t)) throw bad('That looks like a key. Leave it out.', undefined, 'reason_key');
  return t;
};
const ruleOf = (v) => { if (!Object.hasOwn(RULES, v.rule || '')) throw bad('Which rule?'); return v.rule; };
const WHY = 'why, in words they will read';

// ---------- about an account ----------

const by = (me) => ({ id: me.id, name: me.name });
const whomOf = (p) => ({ id: p.id, uuid: p.uuid, name: p.name });
const isOrg = (p) => p.kind === 'organization';
const running = (p) => p.silicons.filter((s) => s.stage === 'deployed' && s.desired === 'running').length;
// What they see above our words: one page, or one for each answer to a question ({ by, of }).
const reads = (what, name = '') => ({ title: ACTS[what].title.replaceAll('{name}', name), text: ACTS[what].text.replaceAll('{name}', name) });
const page = (w, text, day) => ({ title: w.title, text: text.replace('{day}', day) });
const pausedPages = () => ({ by: 'days', of: Object.fromEntries(['', ...Object.keys(DAYS)].map((d) => [d, page(STOPPED.paused, `${STOPPED.paused.text} ${d ? STOPPED.paused.until : STOPPED.paused.open}`, d && dayOf(untilOf({ days: d })))])) });
const own = (p) => (p.id.endsWith(`.${org}`) || p.id === `org:${org}` ? ['This is one of our own team.'] : []);
function actOf(p, target, me) {
  const a = trusted.everyAct().find((x) => x.id === target && x.whom.id === p.id);
  if (!a) throw notFound('There is no such decision about them.');
  if (trusted.closely(a) && !me.rights.includes('safety')) throw new Said(403, 'safety_only', 'This decision isn’t open to you.', 'It is for who has the right for it.');
  return a;
}
function siliconOf(p, target) {
  const s = p.silicons.find((x) => x.handle === target);
  if (!s) throw notFound('They have no such silicon.');
  return s;
}
const decides = (what, me, p, more) => saying(() => acts.act(what, { whom: whomOf(p), by: by(me), ...more }));
const LABEL = { paused: 'paused', closed: 'closed', leaving: 'being deleted' };

// Each: `title`, `says` (what it does, to whom), `fields`, `reads` (what the person sees), `of` what it is
// about, `typed`: their id has to be typed, `run(p, target, { me, value, report })` does it and answers how it ended.
export const ABOUT = {
  'trust.warn': {
    title: () => 'Write to them about our rules', says: () => 'They read it the next time they open Beetle. Nothing changes in their account.',
    fields: (p, t, { kind }) => [RULE(kind), REASON('we’re writing to you')], reads: () => reads('warned'),
    async run(p, t, { me, value, report }) { await decides('warned', me, p, { rule: ruleOf(value), words: written(value, 'words', 10, WHY), report }); return 'They will read it.'; },
  },
  'trust.pause': {
    title: (p) => (isOrg(p) ? 'Pause the organization' : 'Pause the account'), typed: true, interrupts: true,
    says: (p) => (isOrg(p) ? `Its silicons stop${running(p) ? ` (${running(p)} ${running(p) === 1 ? 'runs' : 'run'} now)` : ''}, and nobody can start them until this is lifted. Its people can still sign in. Nothing is deleted. Its owners and admins read why, and can tell us that we are wrong.`
      : `They can’t use Beetle, and their silicons stop${running(p) ? `: ${running(p)} that run${running(p) === 1 ? 's' : ''} now` : ''}. Nothing is deleted. They read why, and can tell us that we are wrong.`),
    fields: (p, t, { kind }) => [RULE(kind), UNTIL, REASON(isOrg(p) ? `we paused the silicons of ${p.name}` : 'we paused your account')], reads: (p) => (isOrg(p) ? reads('home_paused', p.name) : pausedPages()),
    check: (p) => { const s = trusted.stands(p)?.state; if (s === 'paused' || s === 'closed') throw new Said(409, 'stopped', `Their account is ${LABEL[s]} already.`); },
    async run(p, t, { me, value, report }) { const until = untilOf(value); await decides('account_paused', me, p, { rule: ruleOf(value), words: written(value, 'words', 10, WHY), until, report }); return `Paused${until ? ` until ${dayOf(until)}` : ''}, and nothing of theirs runs.`; },
  },
  'trust.close': {
    title: () => 'Close the account', typed: true, interrupts: true,
    says: () => `They can’t use Beetle any more, and their silicons stop. What they have here is deleted on ${dayOf(Date.now() + 30 * DAY)}; until then they can get a copy, and you can take this back. They read why, and can tell us that we are wrong: then nothing is deleted before we have answered.`,
    fields: (p, t, { kind }) => [RULE(kind), REASON('we closed your account')], reads: () => page(STOPPED.closed, STOPPED.closed.text, dayOf(Date.now() + 30 * DAY)),
    check: (p) => {
      if (isOrg(p)) throw new Said(409, 'not_for_organizations', 'An organization can be paused here, and not closed.', 'Close the accounts of the people it is about.');
      if (trusted.stands(p)?.state === 'closed') throw new Said(409, 'stopped', 'Their account is closed already.');
    },
    async run(p, t, { me, value, report }) { await decides('account_closed', me, p, { rule: ruleOf(value), words: written(value, 'words', 10, WHY), report }); return `Closed. What they have goes on ${dayOf(Date.now() + 30 * DAY)}, unless this is taken back.`; },
  },
  'trust.silicon': {
    title: (p, s) => `Stop ${nameOf(s)}`, of: siliconOf, handles: (s) => [s.handle], interrupts: true,
    says: (p, s) => `${nameOf(s)} stops, and nobody can start it until this is lifted, its person neither. Nothing of it is deleted. They read why, and can tell us that we are wrong.`,
    fields: (p, s, { kind }) => [{ name: 'what', kind: 'choice', label: 'For now, or for good', options: [['silicon_paused', 'For now: it is paused'], ['silicon_closed', 'For good: it is closed']], start: 'silicon_paused' }, RULE(kind), REASON(`we stopped ${nameOf(s)}`)], reads: (p, s) => ({ by: 'what', of: Object.fromEntries(['silicon_paused', 'silicon_closed'].map((w) => [w, reads(w, nameOf(s))])) }),
    check: (p, s) => { if (trusted.stopped(p).has(s.id)) throw new Said(409, 'stopped', `${nameOf(s)} is stopped already.`); },
    async run(p, s, { me, value, report }) {
      if (!['silicon_paused', 'silicon_closed'].includes(value.what)) throw bad('For now, or for good?');
      await decides(value.what, me, p, { silicon: s.handle, rule: ruleOf(value), words: written(value, 'words', 10, WHY), report });
      return `It is ${value.what === 'silicon_closed' ? 'closed' : 'paused'}.`;
    },
  },
  // `target`: silicon:<handle> or group:<cid>, as the report names it.
  'trust.link': {
    title: (p, l) => (l.kind === 'group' ? 'Switch off the group’s links' : 'Switch off its links'),
    of: (p, target) => { const [, kind, ref] = /^(silicon|group):(.{1,300})$/.exec(target) || []; if (kind === 'silicon') return { kind, handle: siliconOf(p, ref).handle }; if (kind === 'group' && /^g:/.test(ref)) return { kind, cid: ref }; throw bad('Which link?'); },
    says: () => 'Nobody can come in by these links any more. Who is in already stays. They read why.',
    fields: (p, l, { kind }) => [RULE(kind), REASON('we switched off a link of yours')], reads: () => reads('link_removed'),
    async run(p, l, { me, value, report, title }) { await decides('link_removed', me, p, { link: { ...l, ...(l.kind === 'group' ? { title } : {}) }, rule: ruleOf(value), words: written(value, 'words', 10, WHY), report }); return 'They no longer work.'; },
  },
  'trust.lift': {
    title: (p, a) => ({ account_closed: 'Open the account again', account_paused: 'Lift the pause', warned: 'Take it back' }[a.what] || 'Take it back'), of: actOf,
    says: (p, a) => (a.what === 'warned' ? 'They see that we took it back.' : a.what === 'link_removed' ? 'They see that we took it back. The old links don’t come back: they make new ones.' : `It all goes on: what ran before runs again${a.what === 'account_closed' ? (trusted.stands(p)?.gone ? '. What they had here was deleted already, and doesn’t come back' : ', and nothing of theirs is deleted') : ''}. They read what you write.`),
    fields: () => [{ name: 'words', kind: 'long', label: 'What they read', hint: 'What you found, in a sentence or two.', most: 2000 }],
    check(p, a) {
      if (a.state === 'over') throw new Said(409, 'over', 'This is over already.');
      if (a.object && !a.object.answer) throw new Said(409, 'objected', 'They wrote that we are wrong, and wait for an answer.', 'Answer that: it can take this back as well.');
    },
    async run(p, a, { me, value }) { await saying(() => acts.lift(a.id, { words: written(value, 'words', 10, WHY), by: by(me) })); return 'It is taken back.'; },
  },
  'trust.answer': {
    title: () => 'Answer them', of: actOf,
    says: (p, a, me) => { const who = a.by?.id === me.id; return who ? `You decided this yourself, and somebody else should answer. ${org} has nobody else who could right now, as far as Beetle knows, so you may.` : 'You didn’t decide this, so you can look at it anew. They read your answer.'; },
    fields: () => [{ name: 'kept', kind: 'choice', label: 'What comes of it', needed: true, options: [['', 'Choose one'], ['yes', 'It stays as it is'], ['no', 'We were wrong: take it back']], start: '' }, { name: 'words', kind: 'long', label: 'Your answer: they read this', hint: 'Answer what they wrote. If we were wrong, say so, and that we’re sorry.', most: 2000 }],
    check(p, a, me) {
      if (!a.object || a.object.answer) throw new Said(409, 'nothing_to_answer', 'Nobody waits for an answer to this.');
      const more = trusted.others(me, a);
      if (a.by?.id === me.id && more.length) throw new Said(409, 'same_person', 'You decided this yourself. Somebody else has to answer.', `${more.slice(0, 3).map((x) => x.name).join(', ')}${more.length > 3 ? ' and others' : ''} can.`);
    },
    async run(p, a, { me, value }) {
      if (!['yes', 'no'].includes(value.kept)) throw bad('Does it stay, or do we take it back?');
      await saying(() => acts.answer(a.id, { kept: value.kept === 'yes', words: written(value, 'words', 10, WHY), by: by(me) }));
      return `${value.kept === 'yes' ? 'It stays as it is' : 'It is taken back'}${a.by?.id === me.id ? ', answered by who decided it: there was nobody else' : ''}.`;
    },
  },
  'trust.hold': {
    title: () => 'Keep everything of theirs', says: () => 'Nothing of theirs is deleted, also when their account goes. Only for an authority or a court that asked for it in writing. They aren’t told.',
    fields: () => [{ name: 'words', kind: 'long', label: 'Who asked for it, and the number of their letter', hint: 'Shown to who has the right for children’s safety, and to you.', most: 2000 }, { name: 'days', kind: 'choice', label: 'Until when', options: [['', 'Until they no longer need it'], ['30', 'For 30 days'], ['90', 'For 90 days'], ['180', 'For 180 days']], start: '' }],
    check: (p) => { if (!p.uuid) throw new Said(409, 'no_account', 'Beetle doesn’t know which account this is.', 'It was never signed in here, so there is nothing to keep.'); },
    async run(p, t, { me, value }) {
      if (value.days && !['30', '90', '180'].includes(value.days)) throw bad('Until when?');
      const until = value.days ? new Date(Date.now() + value.days * DAY).toISOString() : null;
      await saying(() => leave.hold(p.uuid, { on: true, words: written(value, 'words', 10, 'who asked for it, and the number of their letter'), until, by: by(me) }));
      return until ? `Kept until ${dayOf(until)}.` : 'Kept until somebody ends it here.';
    },
  },
  'trust.release': {
    title: () => 'No longer keep it', says: (p) => (trusted.of(p, { id: '', rights: [] }).leaving ? 'Their account is leaving, so what they have here is deleted when its day has come.' : 'What they have here is theirs to delete again.'),
    check: (p) => { if (!p.uuid || !leave.holds()[p.uuid]) throw new Said(409, 'not_held', 'Nobody asked us to keep it.'); },
    async run(p) { await saying(() => leave.hold(p.uuid, { on: false })); return 'It is no longer kept for an authority.'; },
  },
  'trust.believe': {
    title: () => 'Ask for their birth date again', says: () => 'They wrote that the date was wrong. Beetle forgets that they were turned away, keeps what it was going to delete because of it, and asks them again when they come back. On the device where it happened it may stay closed for a while. A wrong date in Silicon Accounts they have to correct there first.',
    async run(p) {
      if (![p.id, p.uuid].filter(Boolean).some((x) => trust.believe(x))) throw new Said(404, 'not_turned_away', 'Nobody with that id was turned away here.', 'Look at the id they wrote, without their organization’s name or with it.');
      return 'They are asked again.';
    },
  },
};

// ---------- a step with a report ----------

const FITS = { warned: ['warned'], paused: ['account_paused', 'silicon_paused'], closed: ['account_closed', 'silicon_closed'], removed: ['link_removed', 'silicon_closed', 'account_closed'] };
const made = (r) => { const who = r.about.by || r.about; return trusted.madeFor(r, /^(c|org):/.test(who.id || '') ? { id: who.id, uuid: who.uuid || null } : null); };
const CAME = Object.keys(RESULTS).filter((id) => id !== 'nothing_group');
const KEPT = { days: { 365: 'One year more', 730: 'Two years more' } };
export const REPORT = {
  'report.take': { title: (r) => `Take ${r.no}`, light: true, says: () => 'The others see that you are on it, and whoever reported it that somebody is looking.', run: (r, { as }) => { if (r.state !== 'arrived') throw new Said(409, 'taken', `${r.taken?.name || 'Somebody'} took it already.`); reports.take(as, r.id); return 'It is yours.'; } },
  'report.note': { title: () => 'Write a note', light: true, says: () => 'It stays with the report, for the team. Nobody else reads it.', fields: () => [{ name: 'words', kind: 'long', label: 'Note', most: 4000 }], run: (r, { as, value }) => { reports.note(as, r.id, written(value, 'words', 1, 'something')); return 'Noted.'; } },
  'report.kind': {
    title: () => 'It is something else', says: (r) => `It came as “${kindOf(r.kind)?.label}”. Its clock follows the kind.`,
    fields: () => [{ name: 'kind', kind: 'choice', label: 'What it is', needed: true, options: [['', 'Choose one'], ...KINDS.map((k) => [k.id, k.label])], start: '' }, { name: 'sure', kind: 'tick', label: 'It moves to those with the right for children’s safety, for good. Nobody else can open it again.', when: { kind: 'child' } }],
    check: (r) => { if (r.safety) throw new Said(409, 'stays', 'A report about a child’s safety stays one.', 'Settle it as nothing if it is none.'); },
    run(r, { as, value }) {
      if (!kindOf(value.kind)) throw bad('What is it?');
      if (value.kind === r.kind) throw bad('It is that already.');
      if (kindOf(value.kind).safety && value.sure !== true) throw bad('It moves for good. Say that you are sure.');
      reports.call(as, r.id, value.kind);
      return 'It is filed anew.';
    },
  },
  'report.passed': {
    title: () => 'Write down that it was passed on', says: () => 'Nothing is sent by this. It writes down that one of us told an authority, and whom.',
    fields: () => [{ name: 'to', kind: 'text', label: 'To whom', hint: 'The office and its place, like “Special Juvenile Police Unit, Pune”.', most: 200 }, { name: 'number', kind: 'text', label: 'The number they gave', optional: true, most: 200 }],
    run: (r, { as, value }) => { const to = written(value, 'to', 3, 'to whom'); reports.passed(as, r.id, { to, number: String(value.number || '').trim() }); return 'It is written down.'; },
  },
  'report.settle': {
    title: (r) => `Settle ${r.no}`, says: (r) => (r.by ? 'Whoever reported it reads the line of what you choose, and your words below it. They can ask once that we look again.' : 'Whoever reported it has a link of their own, and reads there what you choose and your words below it.'),
    fields: (r) => [{ name: 'result', kind: 'choice', label: 'What came of it: they read this line', needed: true, options: [['', 'Choose one'], ...CAME.map((id) => [id, trusted.cameOf(id, r.about)])], start: '' }, { name: 'words', kind: 'long', label: 'Your words to them', optional: true, hint: 'Say nothing about the other one that they don’t know already.', most: 2000 }],
    check: (r) => { if (r.state === 'done') throw new Said(409, 'done', 'This one is settled.'); },
    run(r, { as, value, passed }) {
      if (!CAME.includes(value.result)) throw bad('What came of it?');
      // What they read has to be true: it was done, here, because of this report or since it came.
      const acts_ = made(r).filter((a) => FITS[value.result]?.includes(a.what));
      if (FITS[value.result] && !acts_.length) throw new Said(409, 'not_done', `“${trusted.cameOf(value.result, r.about)}” isn’t so yet.`, 'Do that first, or choose what fits.');
      if (value.result === 'passed' && !passed()) throw new Said(409, 'not_done', 'Nobody has written down yet to whom it was passed on.', 'Do that first.');
      reports.settle(as, r.id, { result: value.result, words: value.words ? written(value, 'words', 1, 'something') : '', acts: acts_.map((a) => a.id) });
      return 'It is settled, and whoever reported it can read it.';
    },
  },
  'report.hold': {
    title: () => 'Keep it longer', says: () => 'A report goes one year after it was settled. An authority or a court can ask for longer.',
    fields: () => [{ name: 'words', kind: 'long', label: 'Who asked for it, and the number of their letter', most: 2000 }, { name: 'days', kind: 'choice', label: 'Until when', options: [['', 'Until they no longer need it'], ...Object.entries(KEPT.days)], start: '' }],
    run(r, { as, value }) {
      if (value.days && !Object.hasOwn(KEPT.days, value.days)) throw bad('Until when?');
      reports.hold(as, r.id, { words: written(value, 'words', 10, 'who asked for it, and the number of their letter'), until: value.days ? new Date(Date.now() + value.days * DAY).toISOString() : null });
      return 'It is kept.';
    },
  },
};

// ---------- asked, and done ----------

export const is = (action) => Object.hasOwn(ABOUT, String(action)) || Object.hasOwn(REPORT, String(action));
const values = (v) => Object.fromEntries(Object.entries(v && typeof v === 'object' && !Array.isArray(v) ? v : {}).slice(0, 10).map(([k, x]) => [k, x === true ? true : String(x ?? '').slice(0, 5000)]));

function reportFor(me, id) {
  const r = trusted.reportOf(String(id || ''));
  if (!r) throw notFound('There is no such report.');
  if (r.safety && !me.rights.includes('safety')) throw new Said(403, 'safety_only', 'This report isn’t open to you.', 'It is for who has the right for it.');
  return r;
}
// What is about to be done, looked at afresh each time: when it is asked about, and when it is done.
export function prepared(me, body) {
  const value = values(body.value);
  if (Object.hasOwn(REPORT, String(body.action))) {
    const a = REPORT[body.action];
    const r = reportFor(me, body.report || body.target);
    a.check?.(r);
    return { a, r, value, title: a.title(r), says: a.says(r), fields: a.fields?.(r) || [], warnings: [], confirm: r.no, subject: { no: r.no, label: r.label }, key: r.id, home: null, line: `${LINE[body.action]} ${r.no}`, kept: 'report' };
  }
  const a = ABOUT[body.action];
  const r = body.report ? reportFor(me, body.report) : null;
  const id = String(body.home || '');
  const p = ASKS.has(body.action) ? stranger(id) : whose.one(id) || trusted.heardOf(id, me) || (r ? whose.known(id) : null);
  if (!p) throw notFound('Nobody here has that id.');
  const target = a.of ? a.of(p, String(body.target || ''), me) : null;
  a.check?.(p, target, me);
  const mid = a.interrupts ? people.midst(p, a.handles ? a.handles(target) : null) : { working: [], calls: 0 };
  const warnings = [...(a.interrupts || body.action === 'trust.warn' ? own(p) : []), ...(mid.working.length ? [`${mid.working.join(', ')} ${mid.working.length === 1 ? 'is' : 'are'} at work right now. It is cut short.`] : []), ...(mid.calls ? ['They are on a call right now.'] : [])];
  const title = a.title(p, target);
  return { a, p, r, target, value, title, says: a.says(p, target, me), fields: a.fields?.(p, target, { kind: r?.kind }) || [], reads: a.reads?.(p, target) || null, warnings, confirm: p.id, key: p.id, home: { id: p.id, name: p.name }, line: title, kept: ASKS.has(body.action) ? null : body.action === 'trust.hold' ? 'hold' : 'decision' };
}
// These have no words of their own, so they ask why, for the log.
const ASKS = new Set(['trust.release', 'trust.believe']);
// The log says what was done with which report, and never what was written or what kind it is.
const LINE = { 'report.take': 'Take report', 'report.note': 'Write a note on report', 'report.kind': 'File anew report', 'report.passed': 'Write down whom we told of report', 'report.settle': 'Settle report', 'report.hold': 'Keep longer report' };
// Somebody who was turned away is known here by nothing but what they wrote to us: their id, or their account's uuid.
const stranger = (id) => {
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) return whose.known(id);
  const uuid = id.toLowerCase();
  const p = whose.known(whose.named(uuid)?.id || trust.idOf(uuid));
  return p ? { ...p, uuid } : { id: uuid, uuid, name: uuid, kind: 'person', silicons: [] };
};

export const shown = (x) => ({
  title: x.title, says: x.says, fields: x.fields, reads: x.reads || null, warnings: x.warnings, typed: !!x.a.typed, light: !!x.a.light, confirm: x.confirm, kept: x.kept,
  ...(x.p ? { person: { id: x.p.id, name: x.p.name, kind: x.p.kind } } : { subject: x.subject }),
});
export async function run(me, x) {
  if (x.p) return x.a.run(x.p, x.target, { me, value: x.value, report: x.r?.id || null, title: x.r && !x.r.safety ? x.r.about.name : undefined });
  const as = trusted.asker(me);
  return saying(() => x.a.run(x.r, { as, value: x.value, passed: () => reports.open(as, x.r.id).steps.some((s) => s.what === 'passed') }));
}
