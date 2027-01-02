// What matters now, for the top of the admin panel's first page: reports that wait, something of Beetle's that fails, a
// limit that is nearly reached, a celebration that is on today. Most urgent first, and nothing at all while everything is well.
//
// Each is { key, kind, level: 'bad' | 'warn' | 'note', n, title, text, to, go, act }: what it is, how many of them (when it is
// counted), the page where it is dealt with, and what can be done right there ({ action, target, label }). A key stays the same while the matter does, so that the page can tell
// something new from something that goes on.
import * as celebrations from './admin-celebrations.js';
import { troubles } from './admin-machine.js';
import * as notice from './admin-notice.js';
import { long, many } from './admin-people.js';
import { reads } from './admin-settings.js';
import * as trusted from './admin-trust.js';
import * as watch from './admin-watch.js';

const HOUR = 3600e3;
const since = (at) => long((Date.now() - Date.parse(at)) / 1000);
const left = (at) => long((Date.parse(at) - Date.now()) / 1000);
const first = (list, by) => [...list].sort((a, b) => a[by].localeCompare(b[by]))[0];
const names = (list) => { const n = [...new Set(list.map((r) => r.taken?.name || 'Somebody'))]; return n.length > 2 ? `${n.slice(0, 2).join(', ')} and others` : n.join(' and '); };
// Until when something has to be done with a report, or for how long it should have been. `of`: how many there are. Who may
// not open it isn't told to.
const DO = { look_by: ['Look at', 'looked at'], settle_by: ['Settle', 'settled'] };
function clock(list, by, of, me) {
  const r = first(list, by);
  if (Date.parse(r[by]) < Date.now()) return `That was due ${since(r[by])} ago.`;
  return reads(me) ? `${DO[by][0]} ${of === 1 ? 'it' : 'the first'} within ${left(r[by])}.` : `${of === 1 ? 'It' : 'The first'} has to be ${DO[by][1]} within ${left(r[by])}.`;
}

// A child's safety: the first thing of all for who has the right, and for everybody else how many there are.
function safety(all, me) {
  if (!all.length) return [];
  const one = all.length === 1;
  const own = { key: 'safety', kind: 'safety', n: all.length, title: `${one ? 'A report' : `${all.length} reports`} about a child’s safety` };
  if (!me.rights.includes('safety')) return [{ ...own, rank: 60, level: 'note', text: `${one ? 'It waits' : 'They wait'} for somebody with the right for it.` }];
  const on = { ...own, to: one ? `#/reports/${all[0].id}` : '#/reports', go: one ? 'Open it' : 'Open Reports' };
  const fresh = all.filter((r) => r.state === 'arrived');
  if (fresh.length) return [{ ...on, rank: 0, level: 'bad', text: `Nobody has looked at ${one ? 'it' : fresh.length === all.length ? 'them' : `${fresh.length} of them`} yet. ${clock(fresh, 'look_by', fresh.length, me)}` }];
  const late = all.some((r) => r.late);
  return [{ ...on, rank: late ? 1 : 30, level: late ? 'bad' : 'warn', text: `${names(all)} looked at ${one ? 'it' : 'them'}. ${clock(all, 'settle_by', all.length, me)}` }];
}
function reports(all, me) {
  const out = [];
  const to = (list) => (list.length === 1 ? { to: `#/reports/${list[0].id}`, go: 'Open it' } : { to: '#/reports', go: 'Open Reports' });
  const fresh = all.filter((r) => r.state === 'arrived');
  if (fresh.length) {
    const one = fresh.length === 1;
    const hurry = fresh.some((r) => r.late || r.top);
    out.push({ rank: hurry ? 10 : 31, key: 'reports', kind: 'reports', level: hurry ? 'bad' : 'warn', n: fresh.length, title: one ? 'A new report' : `${fresh.length} new reports`, text: `${one ? 'It' : 'The oldest'} came ${since(first(fresh, 'at').at)} ago. ${clock(fresh, 'look_by', fresh.length, me)}`, ...to(fresh) });
  }
  const late = all.filter((r) => r.state !== 'arrived' && r.late);
  if (late.length) out.push({ rank: 11, key: 'late', kind: 'late', level: 'bad', n: late.length, title: late.length === 1 ? 'A report is late' : `${late.length} reports are late`, text: `${names(late)} looked at ${late.length === 1 ? 'it. It' : 'them. The first'} had to be settled ${since(first(late, 'settle_by').settle_by)} ago.`, ...to(late) });
  const again = all.filter((r) => r.state !== 'arrived' && r.again && !r.late);
  if (again.length) out.push({ rank: 40, key: 'again', kind: 'again', level: 'warn', n: again.length, title: again.length === 1 ? 'Somebody asks us to look at a report again' : `${again.length} people ask us to look at a report again`, text: clock(again, 'settle_by', again.length, me), ...to(again) });
  return out;
}

// Silicons that crash in several Homes at once are hardly the fault of each.
const ALIKE = 3;
export function crashes(rows) {
  const at = rows.filter((e) => e.x.silicons.some((s) => watch.within(watch.silicon(s.handle).crashes, HOUR).length));
  return at.length < ALIKE ? [] : [{ rank: 20, key: 'crashes', kind: 'failing', level: 'bad', title: `Silicons crashed in ${at.length} Homes within an hour`, text: 'That looks like something of ours.', to: '#/machine', go: 'Look at the machine' }];
}

export async function news(me, rows) {
  const waits = trusted.waiting();
  const c = trusted.counts(me);
  const out = [...safety(waits.filter((r) => r.safety), me), ...reports(waits.filter((r) => !r.safety), me), ...crashes(rows)];
  for (const t of await troubles()) out.push({ rank: (t.level === 'bad' ? 20 : 41) + (t.kind === 'limit' ? 1 : 0), to: '#/machine', go: 'Look at the machine', ...t });
  const told = notice.told();
  if (!told.some((t) => t.devices)) out.push({ rank: 43, key: 'notice', kind: 'notice', level: 'warn', title: 'Nobody gets a notice when a report comes in', text: told.length ? told.map((t) => `${t.name || 'Somebody who is named for it'} has to sign in to Beetle on a phone first.`).join(' ') : 'Nobody is named for it on the server yet: BEETLE_ADMIN_NOTICES.' });
  if (c.objections) out.push({ rank: 44, key: 'objections', kind: 'objections', level: 'warn', n: c.objections, title: c.objections === 1 ? 'Somebody doesn’t agree with a decision' : `${c.objections} people don’t agree with a decision`, text: 'They wait for our answer.', to: '#/reports/decisions', go: 'Open Decisions' });
  if (c.stuck) out.push({ rank: 45, key: 'stuck', kind: 'stuck', level: 'warn', n: c.stuck, title: `${many(c.stuck, 'account')} could not be deleted`, text: 'Beetle tries again each hour.', to: '#/reports/leaving', go: 'Look at it' });
  out.push(...celebrations.news().map((n) => ({ rank: 70, ...n })));
  // Who may not read them finds how many there are on one page.
  const way = (n) => (n.to?.startsWith('#/reports') && !reads(me) ? { to: '#/reports', go: 'Open Reports' } : {});
  return out.sort((a, b) => a.rank - b.rank).map(({ rank, ...n }) => ({ ...n, ...way(n) }));
}
