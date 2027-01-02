// The accounts signed in on this device: the list the menu at the foot of the chats shows (foot.js), and what can be done
// with one of them. Beetle's server holds the sign-ins; this keeps its last answer in the browser, so the menu and the
// other account's name are there at once, before any answer comes. Switching itself is app.js's (switchTo).
//
//   load()            asks again; took(answer) takes one that came another way
//   all()  others()   the rows, in the order they were added here (not by use: a place in a list is learned)
//   elsewhere()       how much is unread in the other accounts that aren't muted: the dot on the photo at the foot
//   onChange(fn)      the list, a number or a mute changed
//
// An account is { account: { uuid, id, display_name, pfp_url }, space: { kind, name, org_id?, logo_url? }, role, state:
// 'ok' | 'ended' | 'blocked', why?, unread: { chats, calls }, notify: { muted, muted_until, quiet_now } } (docs/organizations.md, 9).
import { api, h, icon, avatar, orgAvatar, menu, modal, toast, oops } from './ui.js';
import * as whose from './whose.js';

const KEY = 'beetle:accounts';
const NONE = { max: 10, accounts: [], orgs: [], invites: [], individual: null };
const enc = encodeURIComponent;
let now = NONE;
let order = [];                             // uuids
let does = { open: () => {}, go: () => {} };
const told = new Set();
try {
  const kept = JSON.parse(localStorage.getItem(KEY) || 'null');
  if (kept?.v === 1) { now = { ...NONE, ...kept.now }; order = kept.order || []; }
} catch { /* asked for in a moment */ }

export const onChange = (fn) => { told.add(fn); return () => told.delete(fn); };
function changed() {
  try { localStorage.setItem(KEY, JSON.stringify({ v: 1, now, order })); } catch { /* full, or a private window: it is asked for again */ }
  for (const fn of [...told]) { try { fn(); } catch (e) { console.error(e); } }
}
// `open(id, hash)` switches to one; `go(hash)` opens a page. Told by app.js.
export function start(what) { does = what; }
export const last = () => now;

// An individual sign-in of somebody who only uses an organization is no Beetle of its own: it is no row.
export const all = () => now.accounts.filter((a) => a.chosen !== false).sort((a, b) => order.indexOf(a.account.uuid) - order.indexOf(b.account.uuid));
export const here = () => now.accounts.find((a) => a.account.id === whose.account()) || null;
export const others = () => all().filter((a) => a.account.id !== whose.account());
export const ready = () => all().filter((a) => a.state === 'ok');
// More than one Beetle in this browser: what an account is called is then said where it matters.
export const several = () => all().length > 1;
export const individual = () => now.accounts.find((a) => a.space.kind === 'individual' && a.state === 'ok') || null;
// Whether there is an organization of theirs to open, to sign in to or to join.
export const hasOrgs = () => now.orgs.length + now.invites.length > 0 || all().some((a) => a.space.kind === 'organization');
export const openOne = (id, hash) => does.open(id, hash);
export const elsewhere = () => others().reduce((n, a) => n + (a.state !== 'ok' || a.notify.muted ? 0 : a.unread.chats + a.unread.calls), 0);

export function took(next) {
  now = { ...NONE, ...next };
  order = [...order.filter((u) => now.accounts.some((a) => a.account.uuid === u)), ...now.accounts.map((a) => a.account.uuid).filter((u) => !order.includes(u))];
  changed();
}
let asking = null;
export function load() {
  asking ||= api('/api/device/accounts', { device: true }).then((got) => { took(got); return now; }).finally(() => { asking = null; });
  return asking;
}
// What the live feed says of another account: its numbers, or that it was muted elsewhere.
export function heard(id, what) {
  const a = now.accounts.find((x) => x.account.id === id);
  if (!a) return;
  Object.assign(a, what);
  changed();
}
export const forget = () => { now = NONE; order = []; try { localStorage.removeItem(KEY); } catch { /* nothing kept */ } };
// Another tab of this browser asked meanwhile.
window.addEventListener('storage', (e) => {
  if (e.key !== KEY || !e.newValue) return;
  try { const kept = JSON.parse(e.newValue); if (kept?.v === 1) { now = { ...NONE, ...kept.now }; order = kept.order || []; for (const fn of [...told]) fn(); } } catch { /* not ours */ }
});

// ---------- what one is called, and looks like ----------

export const ROLE = { owner: 'Owner', admin: 'Admin', member: 'Member' };
export const spaceName = (space) => (space?.kind === 'organization' ? space.name : 'Individual');
export const roleLine = (a) => [spaceName(a.space), ROLE[a.role]].filter(Boolean).join(' · ');
const person = (a) => ({ id: a.account.id, uuid: a.account.uuid, displayName: a.account.display_name || a.account.id, pfp: a.account.pfp_url });
// The person's photo, and in an organization its mark on the corner: two accounts of one person look alike otherwise.
export function accountFace(a, size = '') {
  const face = avatar(person(a), size);
  if (a.space?.kind !== 'organization') return face;
  return h('span', { class: 'acct-face', 'aria-hidden': 'true' }, face, orgAvatar(a.space, 'corner'));
}
export const orgFace = (o, size = 'sm') => orgAvatar(o, size);

// ---------- signing in ----------

const bare = (id) => String(id || '').replace(/^c:/, '');
const leave = (address) => { location.href = address; return new Promise(() => {}); };      // the page goes: its button stays pressed
// Silicon Accounts asks which account, and can't be told: so Beetle says it first. `back` is where the new one opens.
export const signInAddress = (want = '', back = '#/') => `/auth/start?${new URLSearchParams({ add: '1', ...(want ? { want } : {}), back: `/${back}` })}`;
export function signInAs(want, { title = '', text = '', back = '#/', href = '' } = {}) {
  return modal({
    title: title || 'Sign in',
    body: h('p', { class: 'lead' }, text ? `${text} ` : null, 'Choose ', h('b', {}, bare(want)), ' on the next page.'),
    actions: [{ label: 'Cancel' }, { label: 'Continue', kind: 'primary', run: () => leave(href || signInAddress(want, back)) }],
  });
}
// A sign-in from before organizations: Silicon Accounts has to be asked once more, for all apps. Answers what to show, or null
// when the error is about something else.
export function askedAgain(e, back = '#/') {
  return e?.code === 'organizations_sign_in' ? askAgain(e.details?.start, back) : null;
}
export function askAgain(start = '', back = '#/') {
  const go = () => leave(`${start || '/auth/start?again=1'}&back=${enc(`${whose.pageOf(whose.account(), back)}`)}`);
  return h('div', { class: 'note org-again' }, h('p', {}, 'To show your organizations, Silicon Accounts asks once more.'), h('button', { class: 'btn primary', type: 'button', onclick: go }, 'Continue'));
}
// One this browser knows nothing of. An individual account is told from a work account by its name.
export function signInOther({ individual: own = false, back = '#/' } = {}) {
  if (!own) return leave(signInAddress('', back));
  return modal({
    title: 'Your individual account',
    body: h('p', { class: 'lead' }, 'On the next page, choose the account that is only yours. It has no organization after its name.'),
    actions: [{ label: 'Cancel' }, { label: 'Continue', kind: 'primary', run: () => leave(signInAddress('', back)) }],
  });
}
// The individual sign-in of somebody who only used an organization becomes a Beetle of its own.
export async function startIndividual(id) {
  await api('/api/me/start', { method: 'POST', body: { as: 'individual' }, as: id, device: true });
  await load().catch(() => {});
  return does.open(id);
}
// Silicon Accounts came back with another account than the one that was wanted: it is signed in and open.
export function notWanted(want) {
  if (!want || want === whose.account()) return;
  toast(`You signed in as ${bare(whose.account())}, not ${bare(want)}.`, '', { action: { label: 'Try again', run: () => signInAs(want) } });
}
// At the foot of the pages that fill the window: the others that are here, one more, or none.
export function useAnother({ signOut }) {
  return [
    ...others().filter((a) => a.state === 'ok').map((a) => ({ label: spaceName(a.space), about: a.account.id, face: accountFace(a, 'sm'), key: a.account.id, run: () => does.open(a.account.id) })),
    'sep',
    { count: 'account.add', label: 'Another Silicon Account', icon: 'user-plus', run: () => signInOther({}) },
    signOut ? { label: several() ? 'Sign out of this account' : 'Sign out', icon: 'sign-out', opens: true, run: () => signOut(false) } : null,
  ];
}

// What the page says where the only account there was has ended.
export function endedWords(a) {
  if (a?.why === 'removed') return `You’re no longer in ${spaceName(a.space)}. Its chats and silicons are closed to you now.`;
  if (a?.why === 'by_admin') return `You’ve been signed out of ${spaceName(a.space)}. One of its admins did that. You can sign in again any time.`;
  return 'You’ve been signed out. Sign in again and you’re back where you were.';
}
const APPS = { dm: 'Silicon DM', ring: 'Silicon Ring', briefcase: 'Silicon Briefcase', write: 'Silicon Write', calc: 'Silicon Calc', present: 'Silicon Present', 'silicon-organizations': 'Silicon Organizations', 'silicon-contacts': 'Silicon Contacts' };
// What its organization has to allow first: an app Beetle needs, or Beetle itself.
export function blockedWords(a) {
  const name = spaceName(a.space);
  return { title: `Beetle can’t open ${name} yet`, text: `${name} hasn’t allowed ${a.why === 'beetle' ? 'Beetle' : `${APPS[a.why] || 'an app'}, and Beetle needs it`}. An owner or admin can turn it on.` };
}
// One that ended somewhere else, or that its organization doesn't let in.
export async function opened(a) {
  const name = spaceName(a.space);
  const off = () => api('/api/auth/logout', { method: 'POST', body: {}, as: a.account.id, device: true }).then(load).catch(oops);
  const again = () => leave(signInAddress(a.account.id));
  const choose = h('p', { class: 'lead' }, 'Choose ', h('b', {}, bare(a.account.id)), ' on the next page.');
  if (a.why === 'removed') {
    await modal({ title: `You’re no longer in ${name}`, body: h('p', { class: 'lead' }, `Its chats and silicons are closed to you now. Your individual account is as it was. If you have questions, ask an owner or admin of ${name}.`), actions: [{ label: 'OK', kind: 'primary' }] });
    return off();
  }
  if (a.state === 'blocked') {
    const other = ready()[0];
    const did = await modal({
      title: blockedWords(a).title,
      body: h('p', { class: 'lead' }, blockedWords(a).text),
      actions: [other ? { label: other.account.id === whose.account() ? 'Close' : 'Use another account', value: 'other' } : null, { label: 'Try again', kind: 'primary', value: 'again' }],
    });
    if (did === 'again') { await load().catch(() => {}); const now = all().find((x) => x.account.uuid === a.account.uuid); return now?.state === 'ok' ? does.open(now.account.id) : toast(`${name} still hasn’t allowed it.`); }
    return did === 'other' && other.account.id !== whose.account() ? does.open(other.account.id) : undefined;
  }
  if (a.why === 'by_admin') {
    return modal({
      title: `You’ve been signed out of ${name}`,
      body: h('div', { class: 'stack' }, h('p', { class: 'lead' }, 'One of its admins did that. You’re still a member, and can sign in again any time.'), choose),
      actions: [{ label: 'OK' }, { label: 'Sign in', kind: 'primary', run: again }],
    });
  }
  return modal({
    title: bare(a.account.id),
    body: h('div', { class: 'stack' }, h('p', { class: 'lead' }, 'You’ve been signed out. Sign in again and you’re back where you were.'), choose),
    actions: [{ label: 'Remove from this list', run: () => off().then(() => true) }, { label: 'Sign in again', kind: 'primary', run: again }],
  });
}

// ---------- mute ----------

const HOUR = 3600000;
const clock = (d) => d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const tomorrow = () => { const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(8, 0, 0, 0); return d; };
// "until 15:40", "until tomorrow, 8:00": when a mute ends by itself.
export function untilWords(iso) {
  const d = new Date(iso || '');
  if (Number.isNaN(+d)) return '';
  if (d.toDateString() === new Date().toDateString()) return `until ${clock(d)}`;
  return d.toDateString() === tomorrow().toDateString() ? `until tomorrow, ${clock(d)}` : `until ${d.toLocaleDateString([], { weekday: 'long' })}, ${clock(d)}`;
}
export async function setMute(until, calls = true) {
  const id = whose.account();
  const was = here()?.notify;
  const on = until !== null;
  heard(id, { notify: { ...was, muted: on, muted_until: until || null } });        // shown at once, and put back if it could not be kept
  try { await api('/api/notify', { method: 'PUT', body: { mute: on ? { until: until || null, calls } : null }, device: true, as: id }); } catch (e) { heard(id, { notify: was }); oops(e); return; }
  toast(on ? `${['Muted', untilWords(until)].filter(Boolean).join(' ')}. Messages are only counted, and calls still ring.` : 'You hear from this account again.');
}
export function muteMenu(at) {
  const t = tomorrow();
  return menu(at, [
    { label: 'For 1 hour', icon: 'clock', run: () => setMute(new Date(Date.now() + HOUR).toISOString()) },
    { label: `Until tomorrow, ${clock(t)}`, icon: 'sun-horizon', run: () => setMute(t.toISOString()) },
    { label: 'Until I turn it on', icon: 'bell-slash', run: () => setMute('') },
  ], { side: 'above', label: 'Mute this account', head: h('div', { class: 'menu-head' }, h('div', {}, h('b', {}, 'Mute this account'), h('small', { class: 'plain' }, 'Messages are only counted. Calls still ring.'))) });
}

// ---------- the menu ----------

const MAC = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent || '');
const count = (n) => h('span', { class: 'menu-count' }, n > 99 ? '99+' : String(n));
// The keys: the account with this place in the list (1 to 9), held with Command or Control and Option or Alt.
export function byKey(e) {
  if (!(MAC ? e.metaKey : e.ctrlKey) || !e.altKey || e.shiftKey) return null;
  const n = /^Digit([1-9])$/.exec(e.code || '')?.[1];
  return n ? all()[n - 1] || null : null;
}

// Its rows, for menu() of ui.js. `me` is the answer of /api/me; `signOut(all)` is missing in a developer's Beetle.
export function menuRows({ me, go, signOut }) {
  const many = several();
  const org = me.org;
  const mine = here() || { account: me.account, space: me.space || { kind: 'individual', name: 'Individual' }, role: org?.role || null, notify: { muted: false }, unread: { chats: 0, calls: 0 }, state: 'ok' };
  const said = many || !!org;                // alone and without an organization, there is nothing to tell apart
  const name = me.account.display_name || me.account.id;
  const keys = MAC ? 'Meta+Alt+' : 'Control+Alt+';
  const place = (a) => all().indexOf(a) + 1;
  const invites = now.invites || [];
  return [
    { label: name, about: said ? [me.account.id, h('br'), roleLine(mine)] : null, face: accountFace(mine, said ? 'sm' : 'xs'), on: true, run: () => go('#/settings/account') },
    many ? 'sep' : null,
    ...others().map((a) => {
      const n = a.state === 'ok' ? a.unread.chats + a.unread.calls : 0;
      const end = [a.state === 'ok' && a.notify.muted ? icon('bell-slash', 'menu-quiet') : null, n ? count(n) : null].filter(Boolean);
      return {
        label: spaceName(a.space), face: accountFace(a, 'sm'), keys: place(a) < 10 ? `${keys}${place(a)}` : null, key: a.account.id,
        about: a.state === 'ok' ? a.account.id : a.state === 'blocked' ? 'Not allowed by its organization' : a.why === 'removed' ? 'No longer a member' : 'Sign in again',
        says: [spaceName(a.space), a.account.id, n ? `${n} unread` : '', a.notify.muted ? 'Muted' : ''].filter(Boolean).join(', '),
        tail: end.length ? h('span', { class: 'menu-end' }, end) : null,
        run: () => (a.state === 'ok' ? does.open(a.account.id) : opened(a)),
      };
    }),
    signOut && invites.length ? { label: invites.length === 1 ? `${invites[0].org_name} invited you` : `${invites.length} invitations`, icon: 'envelope-simple', run: () => go(invites.length === 1 ? `#/org/invite/${enc(invites[0].id)}` : '#/accounts/add') } : null,
    signOut ? { count: 'account.add', label: 'Add an account…', icon: 'plus', run: () => go('#/accounts/add') } : null,
    'sep',
    said ? mine.notify.muted ? { label: 'Unmute this account', icon: 'bell', run: () => setMute(null) } : { label: 'Mute this account…', icon: 'bell-slash', run: () => muteMenu(document.querySelector('.foot-me')) } : null,
    { count: 'settings.open', label: 'Settings', icon: 'gear-six', run: () => go('#/settings/') },
    org ? { label: `${org.name} settings`, icon: 'buildings', run: () => go('#/org') } : null,
    signOut ? 'sep' : null,
    signOut ? { label: many ? 'Sign out of this account' : 'Sign out', icon: 'sign-out', opens: true, run: () => signOut(false) } : null,
    signOut && ready().length > 1 ? { label: 'Sign out of all', icon: 'sign-out', opens: true, run: () => signOut(true) } : null,
  ];
}
