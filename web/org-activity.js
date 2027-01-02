// When an organization's people were in Beetle and how much (#/org/activity), one of them (#/org/activity/<uuid>), and the same
// page with only oneself on it (Settings → Privacy). Never what was said. Below it, for who runs it, what changed and who did it.
import { api, h, icon, oops, when } from './ui.js';
import { livePage } from './org-data.js';
import { bare, faceOf, plural } from './org-parts.js';
import { seg } from './hub-parts.js';
import { head, more, note, number } from './org-pages.js';
import { kindName, lastHere } from './org-people.js';
import { as, onSwitch } from './whose.js';

const DAY = 86400000;
const START = { days: 30, team: '' };
let look = { ...START };
const older = new Map();                                    // address of the first page of a log -> { items, before }: what "Show more" brought
onSwitch(() => { look = { ...START }; older.clear(); });
const FOOT = 'This shows when and how much, not what was said. What people did in other apps isn’t here.';
const minutes = (seconds) => (seconds < 60 ? 'under a minute' : seconds < 5400 ? `${Math.round(seconds / 60)} min` : `${(seconds / 3600).toFixed(1).replace(/\.0$/, '')} h`);
const calls = (p) => (p.calls ? `${plural(p.calls, 'call')}, ${minutes(p.seconds)}` : '');
// Who has left has no name here any more, only their id.
const called = (p) => (!p.name || p.name === p.id ? bare(p.id) : p.name);
const LEFT = (org) => `Not in ${org.name} any more`;
const since = (days) => new Date(Date.now() - (days - 1) * DAY).toISOString().slice(0, 10);
const at = (iso, how) => new Date(`${iso}T12:00:00`).toLocaleDateString([], how);

// ---------- messages by day ----------

// One column for each day, or for each week when there are many. What one of them stands for is said in the line above it:
// under the pointer or a finger, and with the arrow keys. The same line says the whole when none is pointed at.
let stood = '';                                            // where the arrow keys were: a page that draws itself again goes on from there
export function dayChart(byDay) {
  const week = byDay.length > 45;
  const parts = [];
  if (week) for (let end = byDay.length; end > 0; end -= 7) parts.unshift(byDay.slice(Math.max(0, end - 7), end)); else parts.push(...byDay.map((d) => [d]));
  const sum = (some, k) => some.reduce((n, d) => n + (d[k] || 0), 0);
  const cols = parts.map((some) => ({ from: some[0].day, to: some.at(-1).day, sent: sum(some, 'sent'), calls: sum(some, 'calls'), seconds: sum(some, 'seconds') }));
  const top = Math.max(1, ...cols.map((c) => c.sent));
  const short = { day: 'numeric', month: 'short' };
  const named = (c) => (week ? `${at(c.from, short)} to ${at(c.to, short)}` : at(c.from, { weekday: 'long', day: 'numeric', month: 'long' }));
  const says = (c) => [plural(c.sent, 'message'), calls(c)].filter(Boolean).join(', ');
  const big = h('b', {});
  const about = h('span', {});
  const bars = h('div', { class: 'day-bars', role: 'slider', tabindex: '0', 'data-key': 'days', 'aria-label': week ? 'Messages by week' : 'Messages by day', 'aria-valuemin': '1', 'aria-valuemax': String(cols.length) }, cols.map((c) => h('i', {}, c.sent ? h('i', { style: `height:${Math.max(2, (c.sent / top) * 100)}%` }) : null)));
  let lit = -1;
  const light = (i) => {
    bars.children[lit]?.classList.remove('lit');
    lit = i;
    const c = cols[i];
    bars.children[i]?.classList.add('lit');
    big.textContent = (c ? c.sent : sum(cols, 'sent')).toLocaleString();
    about.textContent = c ? `${c.sent === 1 ? 'message' : 'messages'}${c.calls ? `, ${calls(c)}` : ''} · ${named(c)}` : 'messages to silicons';
    bars.setAttribute('aria-valuenow', String((c ? i : cols.length - 1) + 1));
    bars.setAttribute('aria-valuetext', `${named(c || cols.at(-1))}: ${says(c || cols.at(-1))}`);
  };
  const under = (e) => { const r = bars.getBoundingClientRect(); light(Math.max(0, Math.min(cols.length - 1, Math.floor(((e.clientX - r.left) / r.width) * cols.length)))); };
  bars.addEventListener('pointermove', under);
  bars.addEventListener('pointerdown', under);
  bars.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse' && document.activeElement !== bars) light(-1); });
  bars.addEventListener('keydown', (e) => {
    const now = lit < 0 ? cols.length - 1 : lit;
    const to = { ArrowLeft: now - 1, ArrowRight: now + 1, Home: 0, End: cols.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    light(Math.max(0, Math.min(cols.length - 1, to)));
    stood = cols[lit].from;
  });
  bars.addEventListener('focus', () => { if (lit < 0) { const i = cols.findIndex((c) => c.from === stood); light(i < 0 ? cols.length - 1 : i); } });
  bars.addEventListener('blur', () => light(-1));
  light(-1);
  const mid = cols[Math.floor((cols.length - 1) / 2)];
  return h('figure', { class: 'day-chart' }, h('figcaption', { 'aria-live': 'off' }, big, ' ', about), h('div', { class: 'day-plot' }, h('small', { 'aria-hidden': 'true' }, top.toLocaleString()), bars),
    h('div', { class: 'day-x', 'aria-hidden': 'true' }, [cols[0], ...(cols.length > 4 ? [mid] : []), cols.at(-1)].map((c) => h('small', {}, at(c.from, short)))));
}

// ---------- what changed ----------

function logPart(ctx, page, first, path) {
  const kept = older.get(path);
  const items = [...first.items, ...(kept?.items || []).filter((x) => !first.items.some((y) => y.id === x.id))];
  const before = kept ? kept.before : first.before;
  const days = [];
  for (const e of items) { const d = new Date(e.at).toDateString(); if (days.at(-1)?.d !== d) days.push({ d, at: e.at, items: [] }); days.at(-1).items.push(e); }
  const title = (iso) => { const n = Math.round((new Date(new Date().toDateString()) - new Date(new Date(iso).toDateString())) / DAY); return n === 0 ? 'Today' : n === 1 ? 'Yesterday' : new Date(iso).toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' }); };
  const show = async (e) => {
    const b = e.currentTarget;
    b.disabled = true;
    try {
      // Lines that are in two lists come once, so a page can be empty with more behind it: it goes on until there is something to show.
      let at = before;
      const more = [];
      for (let i = 0; i < 10 && at && !more.length; i += 1) { const got = await api(`${path}${path.includes('?') ? '&' : '?'}before=${encodeURIComponent(at)}`); more.push(...got.items); at = got.before; }
      older.set(path, { items: [...(kept?.items || []), ...more], before: at });
      page.show();
    } catch (err) { oops(err); b.disabled = false; }
  };
  const csv = as(path.replace('/api/org/log', '/api/org/log.csv').replace(/([?&])limit=\d+&?/, '$1').replace(/[?&]$/, ''));
  return [
    head('What changed', items.length ? h('a', { class: 'btn sm ghost', href: csv, download: '', 'data-key': 'csv' }, icon('download-simple'), 'Download') : null),
    first.missing ? h('div', { class: 'note', role: 'status' }, 'What was changed at Silicon Organizations is missing here right now: it isn’t answering.') : null,
    items.length ? h('div', { class: 'hub-card org-log' }, days.map((g) => [h('h4', {}, title(g.at)), g.items.map((e) => h('div', { class: 'org-event' }, h('span', { dir: 'auto' }, e.text), h('time', { datetime: e.at }, new Date(e.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }))))])) : before ? null : note('Nothing yet.'),
    before ? h('div', { class: 'org-after' }, h('button', { class: 'btn sm', type: 'button', 'data-key': 'older', onclick: show }, 'Show more')) : null,
  ];
}

// ---------- the page ----------

const bySilicon = (ctx, p) => (p?.silicons?.length ? [head('By silicon'), h('div', { class: 'hub-card' }, p.silicons.map((s) => h('div', { class: 'hub-row' }, ctx.faceOfSilicon(s), h('span', { class: 'hub-words' }, h('b', {}, s.name)), h('span', { class: 'hub-end' }, h('span', {}, plural(s.sent, 'message')), calls(s) ? h('small', {}, calls(s)) : null))))] : null);
const person = (ctx, d, p) => [
  h('div', { class: 'hub-card day-card' }, dayChart(d.by_day)),
  h('div', { class: 'hub-card org-numbers org-card-gap' }, number(p?.days || 0, p?.days === 1 ? 'day here' : 'days here'), number(p?.calls || 0, p?.calls === 1 ? 'call' : 'calls'), h('div', { class: 'org-number' }, h('b', { class: 'words' }, p?.devices?.length ? p.devices.map(kindName).join(', ') : '–'), h('small', {}, 'used'))),
  bySilicon(ctx, p),
];
const chooseDays = (again) => seg([[7, '7 days'], [30, '30 days'], [90, '90 days']], look.days, (v) => { look.days = v; again(); }, { label: 'How far back' });

export function activityPage(ctx, box, t) {
  const { org, can } = ctx.me;
  const who = t.at;
  const inner = h('div', { class: 'org-page' });
  const team = h('select', { class: 'select', 'aria-label': 'Team', hidden: true, onchange: () => { look.team = team.value; page.show(); page.again(); } });
  box.append(h('div', { class: 'org-tools' }, chooseDays(() => { page.show(); page.again(); }), who ? null : team), inner);
  const more_ = () => (who ? `&person=${encodeURIComponent(who)}` : look.team ? `&team=${encodeURIComponent(look.team)}` : '');
  const logAt = () => `/api/org/log?limit=30${more_()}`;
  let teamsNow = '';
  const page = livePage(ctx, inner, { still: t.still, from: () => ({ activity: `/api/org/activity?from=${since(look.days)}${more_()}`, log: logAt(), teams: '/api/org/teams', members: '/api/org/members' }), draw: (d, me) => {
    const teams = d.teams.teams;
    const sig = JSON.stringify(teams.map((x) => [x.id, x.name]));
    if (sig !== teamsNow) { teamsNow = sig; team.replaceChildren(h('option', { value: '' }, can.activity === 'all' ? 'Everybody' : 'All your teams'), ...teams.map((x) => h('option', { value: x.id, selected: x.id === look.team }, x.name))); team.hidden = !teams.length; }
    const people = [...d.activity.people].sort((a, b) => String(b.last_seen || '').localeCompare(String(a.last_seen || '')));
    if (who) {
      const still = d.members.members.find((x) => x.uuid === who);
      const m = still || people[0];
      t.titled(m ? called(m) : 'Somebody');
      return [m ? h('div', { class: 'org-person first' }, faceOf(m), h('b', {}, called(m)), h('span', { class: 'dim' }, still ? lastHere(m) : d.members.all ? LEFT(org) : ''), still ? more(ctx, 'Their page', `#/org/members/${who}`) : null) : null, person(ctx, d.activity, people.find((p) => p.uuid === who)), logPart(ctx, me, d.log, logAt()), note(FOOT)];
    }
    return [
      h('div', { class: 'hub-card day-card' }, dayChart(d.activity.by_day)),
      head(plural(people.length, 'person was here', 'people were here')),
      people.length ? h('div', { class: 'hub-card' }, people.map((p) => { const m = d.members.members.find((x) => x.uuid === p.uuid); return h('button', { class: 'hub-row', type: 'button', 'data-key': p.uuid, onclick: () => ctx.go(`#/org/activity/${p.uuid}`) }, faceOf(p, ''),
        h('span', { class: 'hub-words' }, h('b', {}, called(p)), h('small', {}, [m ? lastHere(m) : d.members.all ? LEFT(org) : p.last_seen ? `Last here ${when(p.last_seen)}` : '', plural(p.days, 'day')].filter(Boolean).join(' · '), p.devices.length ? h('span', { class: 'wide-only' }, ` · ${p.devices.map(kindName).join(', ')}`) : null)),
        h('span', { class: 'hub-end' }, h('span', {}, plural(p.sent, 'message')), calls(p) ? h('small', {}, calls(p)) : null), icon('caret-right', 'tail')); })) : note('Nobody in these days.'),
      logPart(ctx, me, d.log, logAt()),
      note(FOOT),
    ];
  } });
}

// Settings → Privacy, for somebody in an organization: what its admins see about them, all of it. Where the list of changes
// isn't given to them, the page says that the admins have one.
export function ownActivity(ctx, box, t) {
  const { org, account } = ctx.me;
  const inner = h('div', { class: 'org-page' });
  const first = h('p', { class: 'hub-note first' }, 'We keep it for 90 days.');
  const me = encodeURIComponent(account.uuid);
  const logAt = `/api/org/log?limit=30&person=${me}`;
  box.append(head(`What ${org.name}’s admins see about you`), first, h('div', { class: 'org-tools' }, chooseDays(() => { page.show(); page.again(); })), inner);
  const page = livePage(ctx, inner, { still: t.still, from: () => ({ activity: `/api/org/activity?from=${since(look.days)}&person=${me}`, log: { path: logAt, or: null } }), draw: (d, page_) => {
    first.textContent = `${d.log ? 'The same page they see, with only you on it.' : 'The same numbers they see, only yours.'} We keep it for 90 days.`;
    const mine = d.activity.people[0];
    return [mine?.last_seen ? note(`Last here ${when(mine.last_seen)}`) : null, person(ctx, d.activity, mine),
      d.log ? logPart(ctx, page_, d.log, logAt) : note(`They also have a list of what was changed in ${org.name}, by you or about you.`),
      note('They don’t see your messages. A silicon keeps a log of its work, and what you wrote to it can be in there: whoever looks after that silicon can open it, and that is noted.')];
  } });
}
