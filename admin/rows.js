// How a person, and what is wrong with their things, look in a list. Now, People and a person's own page share it.
import { changes } from './change.js';
import { badge, copier, creature, el, face, homeBadge, ic, levelIcon, many, until, when, moment } from './ui.js';

export const linkTo = (id) => `#/people/${encodeURIComponent(id).replace(/%3A/g, ':')}`;
export const lastHere = (p) => (p.here ? el('span', { class: 'here' }, el('i', { class: 'dot good', 'aria-hidden': 'true' }), 'Here now') : p.lastHere ? el('span', {}, 'Last here ', when(p.lastHere)) : 'Not seen yet');
export const names = (p, as = 'b') => el('div', { class: 'names' }, el(as, {}, p.name || p.id), el('span', { class: 'mono' }, p.id));

// One finding: what is wrong, what to write to them, and what the panel can do about it.
export function finding(f, { home, done, limits, full = false }) {
  const what = f.act && { action: f.act.action, home, target: f.act.target, done, ...(f.act.action === 'home.limit' ? { limits } : {}) };
  // Limits are set where what they are now is shown.
  const can = what && (what.action !== 'home.limit' || limits?.can) && changes(f.act.label, what, { kind: 'sm', key: `find-${f.act.action}-${f.act.target || ''}` });
  return el('li', { class: 'finding', 'data-level': f.level }, levelIcon(f.level),
    el('div', { class: 'finding-words' }, el('p', {}, f.text),
      f.until && el('p', { class: 'dim' }, 'It starts over ', when(f.until, until), ` (${moment(f.until)}).`),
      f.go && el('p', {}, el('a', { href: linkTo(f.go.id) }, `Open ${f.go.name}`)),
      full && f.tell && el('p', { class: 'tell' }, el('span', { class: 'dim' }, 'Ask them: '), f.tell, copier(f.tell, 'Words'))),
    can);
}

export const siliconsOf = (p) => (!p.silicons ? (p.works ? `In ${p.works.name}’s Home` : 'No silicon') : p.running === p.silicons ? `${many(p.silicons, 'silicon')} running` : `${p.running} of ${many(p.silicons, 'silicon')} running`);
export const row = (p) => el('li', {}, el('a', { class: 'person', href: linkTo(p.id), 'data-row': '', 'data-key': `p-${p.id}` }, face(p), names(p),
  el('div', { class: 'person-why' }, p.health !== 'well' ? [levelIcon(p.health), el('span', {}, p.why)] : ''),
  el('div', { class: 'person-facts' }, el('span', {}, siliconsOf(p), p.busy ? `, ${p.busy} at work` : ''), el('span', {}, p.kind === 'organization' ? `${many(p.people, 'person', 'people')} signed in` : (p.devices || []).join(', ') || 'Signed in nowhere')),
  el('div', { class: 'person-side' }, p.stands ? badge({ paused: 'Account paused', closed: 'Account closed', leaving: 'Leaving' }[p.stands], p.stands === 'leaving' ? 'warn' : 'bad') : p.home === 'paused' || (p.silicons && p.home !== 'running') ? homeBadge(p.home) : '', el('span', { class: 'dim' }, lastHere(p))), ic('caret-right', { cls: 'go' })));

// A silicon's state, in a word and a colour.
export function siliconBadge(s) {
  if (s.state === 'setup') return badge('Not deployed');
  if (s.ruled) return badge(s.ruled === 'rests' ? 'Rests' : s.ruled === 'closed' ? 'Closed by us' : 'Stopped by us', s.ruled === 'rests' ? '' : 'bad');
  if (s.stuck) return badge('May hang', 'bad');
  if (s.waits) return badge('Doesn’t answer', 'bad');
  if (s.slow) return badge('Starts slowly', 'bad');
  if (s.state === 'crashed') return badge('Crashed', 'bad');
  if (s.state === 'starting') return badge('Starting', 'info');
  if (s.state === 'running') return s.busy ? badge('At work', 'info') : badge('Running', 'good');
  return badge(s.wanted ? 'Not running' : 'Paused', s.wanted ? 'bad' : '');
}
export { creature };
