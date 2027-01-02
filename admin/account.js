// On a person's page: the reports about them, and how their account stands with us. Pausing it here is for whoever breaks the
// rules: they read why, and can answer. Their Home has a pause of its own, for trouble with the machine.
import { changes, mayChange } from './change.js';
import { badge, card, dateOf, el, ic, many, until, when } from './ui.js';
import { hold } from './reports.js';
import { decision, reportRow } from './trust.js';

export const STANDS = { paused: ['Account paused', 'bad'], closed: ['Account closed', 'bad'], leaving: ['Leaving', 'warn'] };
export const standsBadge = (state) => state && badge(...STANDS[state]);

// `t`: what the server says of it (server/admin-trust.js, `of`).
export function reportsAbout({ trust: t }) {
  if (!t.reports.length && !t.safety) return '';
  return card('Reports about them', { key: 'reports' }, t.reports.length > 0 && el('ul', { class: 'rows small in' }, t.reports.map((r) => reportRow(r, { short: true }))),
    t.safety > 0 && el('p', { class: 'kept-back pad' }, ic('lock-simple'), `${many(t.safety, 'report')} about a child’s safety. You find ${t.safety === 1 ? 'it' : 'them'} under `, el('a', { href: '#/reports' }, 'Reports'), '.'));
}

export function accountCard(a, done) {
  const { person: p, trust: t } = a;
  const org = p.kind === 'organization';
  const home = p.id;
  const says = { paused: t.until ? ['Paused until ', when(t.until, dateOf), '. Then it goes on by itself.'] : 'Paused until we have settled it with them.', closed: t.gone ? ['Closed. What they had here was deleted on ', when(t.until, dateOf), '.'] : t.waits ? 'Closed. They don’t agree, and nothing of theirs is deleted before we have answered them.' : ['Closed. What they have here is deleted on ', when(t.until, dateOf), '.'], leaving: t.state === 'leaving' && [`${t.leaving.words}. What they have here is deleted `, when(t.leaving.on, until), ', on ', dateOf(t.leaving.on), '.'] }[t.state];
  const stopped = a.silicons.filter((s) => s.state !== 'setup' && !s.ruled);
  return card(org ? 'The organization and our rules' : 'The account', { key: 'account', side: standsBadge(t.state) },
    el('p', { class: 'pad' }, says || (t.decisions.some((d) => d.on && d.what !== 'warned') ? 'It is open. Something of theirs is stopped, below.' : 'It is open, and nothing of theirs is stopped.')),
    t.leaving?.stuck && el('p', { class: 'note pad' }, `Beetle could not delete ${t.leaving.stuck}, and tries again each hour.`),
    t.hold && el('div', { class: 'pad' }, badge(t.hold.over ? 'Was kept for an authority' : 'Kept for an authority', 'warn'), hold(t.hold)),
    t.decisions.length > 0 && el('ul', { class: 'decisions in' }, t.decisions.map((d) => decision(d, { of: true, done }))),
    mayChange() && [el('p', { class: 'dim pad hint' }, 'For whoever breaks our rules. They read why, and can tell us that we are wrong.'),
      el('div', { class: 'acts pad' },
        changes('Write to them', { action: 'trust.warn', home, done }, { icon: 'chat-text' }),
        stopped.map((s) => changes(`Stop ${s.name}`, { action: 'trust.silicon', home, target: s.handle, done }, { key: `rule-${s.handle}` })),
        !['paused', 'closed'].includes(t.state) && changes('Pause', { action: 'trust.pause', home, done }, { icon: 'pause', kind: 'sm danger', 'aria-label': org ? 'Pause the organization' : 'Pause the account' }),
        !org && t.state !== 'closed' && changes('Close', { action: 'trust.close', home, done }, { icon: 'prohibit', kind: 'sm danger', 'aria-label': 'Close the account' }),
        p.uuid && (t.hold ? changes('No longer keep it', { action: 'trust.release', home, done }) : t.leaving && changes('Keep everything', { action: 'trust.hold', home, done }, { icon: 'archive' })))]);
}
