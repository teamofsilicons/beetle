// How loud each account is, in Settings → Notifications: mute, and quiet hours. They belong to the account and hold on every
// device of it; what this browser is set to stays on top of them (docs/organizations.md, "Notifications, for each account").
// The account in use has its part on the page. The others that are signed in here are a list under it, each with the same in a
// dialog. Nobody with one account and no organization sees any of it.
import { api, h, modal, oops, toast } from './ui.js';
import * as accounts from './accounts-here.js';
import { card, row, toggle } from './hub-parts.js';

const HOUR = 3600000;
const DAYS = [[1, 'Mon'], [2, 'Tue'], [3, 'Wed'], [4, 'Thu'], [5, 'Fri'], [6, 'Sat'], [7, 'Sun']];
const LONG = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const EVERY = DAYS.map(([d]) => d);
const USUAL = { days: EVERY, from: '22:00', to: '07:00', calls: false };
const kept = new Map();                     // account -> { mute, quiet }, as Beetle last said

export const has = (ctx) => accounts.several() || !!ctx.me.org;
const mutedNow = (mute) => !!mute && (!mute.until || Date.parse(mute.until) > Date.now());
export const briefOf = ({ mute }) => { const on = mutedNow(mute); return { muted: on, muted_until: on ? mute.until || null : null, quiet_now: false }; };
const asked = new Set();                    // the page of Settings, while it is open
// Said by the live feed, for any account of this browser.
export function heard(id, { mute = null, quiet = null }) { kept.set(id, { mute, quiet }); for (const fn of asked) fn(); }
export async function read(ids, done) {
  const all = await Promise.allSettled(ids.map((id) => api('/api/notify', { as: id, device: true }).then((got) => { kept.set(id, { mute: got.mute || null, quiet: got.quiet || null }); })));
  if (all.some((r) => r.status === 'fulfilled')) done();
}
async function change(id, patch, done) {
  const was = kept.get(id) || { mute: null, quiet: null };
  kept.set(id, { ...was, ...patch });
  done();                                   // shown at once, and put back if it could not be kept
  try {
    const got = await api('/api/notify', { method: 'PUT', body: patch, as: id, device: true });
    kept.set(id, { mute: got.mute || null, quiet: got.quiet || null });
    if ('mute' in patch) accounts.heard(id, { notify: briefOf(got) });
    done();
    return true;
  } catch (e) { kept.set(id, was); done(); oops(e); return false; }
}

const time = (hhmm) => { const [a, b] = hhmm.split(':'); return new Date(2000, 0, 1, Number(a), Number(b)).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); };
const daysOf = (days) => (days.length === 7 ? 'every day' : days.join() === '1,2,3,4,5' ? 'on weekdays' : days.join() === '6,7' ? 'on weekends' : `on ${days.map((d) => DAYS[d - 1][1]).join(', ')}`);
// "Muted until tomorrow, 8:00 AM", "Quiet from 10:00 PM to 7:00 AM, every day".
function words(id) {
  const { mute, quiet } = kept.get(id) || {};
  if (mutedNow(mute)) return ['Muted', accounts.untilWords(mute.until)].filter(Boolean).join(' ');
  return quiet ? `Quiet from ${time(quiet.from)} to ${time(quiet.to)}, ${daysOf(quiet.days)}` : 'Tells you everything';
}

// The settings of one of them, as the page of Settings takes them. `again()` draws them once more.
function rows(id, name, again) {
  const { mute, quiet } = kept.get(id) || {};
  const on = mutedNow(mute);
  const set = (patch) => change(id, patch, again);
  const morning = new Date(); morning.setDate(morning.getDate() + 1); morning.setHours(8, 0, 0, 0);
  const choices = [['', 'Off'], [String(Date.now() + HOUR), 'For 1 hour'], [String(+morning), `Until tomorrow, ${time('08:00')}`], ['on', 'Until I turn it off']];
  const at = on ? (mute.until ? 'is' : 'on') : '';
  if (at === 'is') { const text = accounts.untilWords(mute.until); choices.splice(1, 0, ['is', text[0].toUpperCase() + text.slice(1)]); }
  const choose = h('select', { class: 'select hub-pick', 'aria-label': `Mute ${name}`, 'data-key': `mute:${id}`, onchange: () => {
    const v = choose.value;
    if (v !== 'is') set({ mute: v === '' ? null : { until: v === 'on' ? null : new Date(Number(v)).toISOString(), calls: mute?.calls !== false } });
  } }, choices.map(([v, text]) => h('option', { value: v, selected: v === at }, text)));
  const hours = { ...USUAL, ...quiet };
  const keep = (more) => set({ quiet: { days: hours.days, from: hours.from, to: hours.to, calls: hours.calls === true, tz: Intl.DateTimeFormat().resolvedOptions().timeZone, ...more } });           // the clock they see while they choose
  const clock = (key, label) => h('input', { class: 'input hub-time', type: 'time', value: hours[key], 'aria-label': label, 'data-key': `${key}:${id}`, onchange: (e) => {
    const other = hours[key === 'from' ? 'to' : 'from'];
    if (e.target.value && e.target.value !== other) keep({ [key]: e.target.value }); else e.target.value = hours[key];
  } });
  const day = ([d, short]) => { const in_ = hours.days.includes(d); return h('button', { class: 'chip day', type: 'button', 'aria-pressed': String(in_), 'aria-label': LONG[d - 1], title: LONG[d - 1], 'data-key': `day${d}:${id}`, onclick: () => {
    const days = in_ ? hours.days.filter((x) => x !== d) : [...hours.days, d].sort();
    if (days.length) keep({ days }); else toast('Quiet hours need at least one day. Turn them off instead.');
  } }, short); };
  return [
    { id: 'mute', below: true, title: `Mute ${name}`, about: 'Nothing shows and nothing sounds. Messages are only counted.', words: 'silence do not disturb dnd snooze off', end: () => choose },
    on ? { id: 'mute-calls', title: 'Calls still ring', about: 'While it’s muted.', words: 'ring', end: () => toggle(mute.calls !== false, (v) => set({ mute: { until: mute.until || null, calls: v } }), { label: 'Calls still ring while it’s muted', key: `mute-calls:${id}` }) } : null,
    { id: 'quiet', title: 'Quiet hours', about: 'Messages show without a sound.', words: 'night sleep schedule weekend do not disturb dnd', end: () => toggle(!!quiet, (v) => (v ? keep({}) : set({ quiet: null })), { label: 'Quiet hours', key: `quiet:${id}` }) },
    quiet ? { id: 'quiet-when', below: true, title: 'From and to', words: 'quiet hours time', end: () => h('span', { class: 'hub-times' }, clock('from', 'From'), 'to', clock('to', 'To')) } : null,
    quiet ? { id: 'quiet-days', below: true, title: 'Days', about: hours.from > hours.to ? 'A night belongs to the day it begins on.' : null, words: 'quiet hours weekend', end: () => h('span', { class: 'day-chips', role: 'group', 'aria-label': 'Days of the quiet hours' }, DAYS.map(day)) } : null,
    quiet ? { id: 'quiet-calls', title: 'Calls still ring', about: 'In quiet hours.', words: 'ring', end: () => toggle(hours.calls === true, (v) => keep({ calls: v }), { label: 'Calls still ring in quiet hours', key: `quiet-calls:${id}` }) } : null,
  ].filter(Boolean);
}

const nameOf = (a) => (a.space.kind === 'organization' ? a.space.name : 'your individual account');
// One that isn't the page's own: the same settings, in a dialog.
function dialog(a, done) {
  const id = a.account.id;
  const box = h('div', {});
  const draw = () => {
    const key = box.contains(document.activeElement) ? document.activeElement.dataset.key : '';
    box.replaceChildren(card(rows(id, nameOf(a), draw).map((r) => row({ ...r, end: r.end?.() }))));
    if (key) box.querySelector(`[data-key="${CSS.escape(key)}"]`)?.focus();
  };
  draw();
  read([id], draw);
  return modal({ title: accounts.spaceName(a.space), wide: true, body: h('div', { class: 'stack' }, h('p', { class: 'lead' }, `${id.replace(/^c:/, '')}, on every device you use it on.`), box), actions: [{ label: 'Done', kind: 'primary', value: true }] }).finally(done);
}

// The groups of Settings → Notifications that are about accounts.
export function groups(ctx, t) {
  if (!has(ctx)) return [];
  const id = ctx.me.account.id;
  const others = accounts.others().filter((a) => a.state === 'ok');
  const name = ctx.me.org ? ctx.me.org.name : 'your individual account';
  return [
    [ctx.me.org ? `${ctx.me.org.name}, on all your devices` : 'This account, on all your devices', rows(id, name, t.redraw)],
    others.length ? ['Your other accounts', others.map((a) => ({ id: `account-${a.account.uuid}`, lead: accounts.accountFace(a, 'sm'), title: accounts.spaceName(a.space), about: words(a.account.id), words: 'account mute quiet', run: () => dialog(a, t.redraw) }))] : null,
  ].filter(Boolean);
}
export function open(ctx, t) {
  if (!has(ctx)) return;
  const again = () => { if (t.still()) t.redraw(); };
  asked.add(again);
  ctx.onLeave(() => asked.delete(again));
  read([ctx.me.account.id, ...accounts.others().filter((a) => a.state === 'ok').map((a) => a.account.id)], again);
}
