// The admin panel (docs/admin.md): who may come in, the pages and the way between them. Each page is a file of its own
// that is given a place to draw in and says how to stop. Where one is stands in the address after the #, so a page can
// be opened again, kept as a bookmark and sent to somebody on the team.
import { ask, onDoor, tell } from './ask.js';
import { mayChange } from './change.js';
import { button, clock, el, face, ic, say, when } from './ui.js';
import * as now from './now.js';
import * as people from './people.js';
import * as person from './person.js';
import * as reports from './reports.js';
import * as report from './report.js';
import * as machine from './machine.js';
import * as numbers from './numbers.js';
import * as celebrations from './celebrations.js';
import * as log from './log.js';

const PAGES = [
  ['', 'Now', 'first-aid-kit', now], ['people', 'People', 'users', people], ['reports', 'Reports', 'flag', reports], ['machine', 'Machine', 'hard-drives', machine],
  ['numbers', 'Numbers', 'chart-line-up', numbers], ['celebrations', 'Celebrations', 'confetti', celebrations], ['log', 'Log', 'notebook', log],
];
const app = document.getElementById('app');
let me = null;
let open = null;                           // { stop } of the page on screen
let main = null;

// ---------- where one is ----------

// "#/people/c:ana?x=1" → { name: 'people', rest: 'c:ana', query }
function place() {
  const [path, query = ''] = location.hash.replace(/^#\/?/, '').split('?');
  const [name, ...rest] = path.split('/');
  const part = (() => { try { return decodeURIComponent(rest.join('/')); } catch { return ''; } })();
  return { name, rest: part, query: new URLSearchParams(query) };
}
export const go = (to) => { location.hash = `#/${to}`; };

function show({ focus = true } = {}) {
  const at = place();
  const found = PAGES.find(([name]) => name === at.name) || PAGES[0];
  const [name, title] = found;
  const page = name === 'people' && at.rest ? person : name === 'reports' && at.rest.startsWith('r_') ? report : found[3];
  document.querySelector('dialog[open]')?.remove();
  open?.stop?.();
  for (const a of app.querySelectorAll('.nav a')) if (a.dataset.page === name) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  const root = el('div', { class: `sheet sheet-${name || 'now'}` });
  main.replaceChildren(root);
  main.scrollTop = 0;
  const called = (text) => { document.title = `${text} · Beetle admin`; };
  called(title);
  open = page.open(root, { at, me, called, go }) || null;
  // Somebody who can't see the page change hears it, and goes on from its top. A page that has a place to type says so.
  // (Not where a finger is the pointer: a keyboard would come up over the page.)
  const types = matchMedia('(hover: hover) and (pointer: fine)').matches;
  if (focus && !root.contains(document.activeElement)) ((types && root.querySelector('[data-first]')) || main).focus({ preventScroll: true });
}

// How many reports wait, beside their page's name. Asked quietly, so it keeps nobody signed in.
let counting = 0;
async function waits() {
  clearTimeout(counting);
  if (!me) return;
  if (!document.hidden) {
    try {
      const a = await ask('waiting', {}, { quiet: true });
      const n = a.open + a.objections + (a.safety.late === undefined ? 0 : a.safety.open);
      const late = a.late + (a.safety.late || 0);
      const at = document.querySelector('.nav a[data-page="reports"]');
      at?.querySelector('.waits')?.remove();
      if (n && at) at.append(el('span', { class: `waits ${late ? 'late' : ''}` }, String(n), el('span', { class: 'unseen' }, late ? ` waiting, ${late} late` : ' waiting')));
    } catch { /* the page itself says what is wrong */ }
  }
  counting = setTimeout(waits, 60e3);
}

// ---------- the frame ----------

const ROLE = { owner: 'Owner', admin: 'Admin', member: 'May look, not change' };
function frame() {
  const who = el('button', { type: 'button', class: 'who', 'aria-haspopup': 'true', 'aria-expanded': 'false', 'aria-label': `${me.name}, ${ROLE[me.role]}`, on: { click: () => menu(who) } },
    face(me, 'sm'), el('span', { class: 'who-words' }, el('b', {}, me.name), el('small', {}, ROLE[me.role])), ic('dots-three'));
  main = el('main', { id: 'main', tabindex: -1 });
  app.className = 'in';
  app.replaceChildren(
    el('button', { type: 'button', class: 'skip btn sm', on: { click: () => main.focus() } }, 'Go to the page'),
    el('div', { class: 'rail' },
      el('a', { class: 'brand', href: '#/' }, el('img', { src: '/beetle.svg', alt: '', width: 28, height: 28 }), el('span', {}, 'Beetle'), el('span', { class: 'brand-tag' }, 'Admin')),
      el('button', { type: 'button', class: 'find', on: { click: () => find() } }, ic('magnifying-glass'), el('span', {}, 'Find a person'), el('kbd', {}, '/')),
      el('nav', { class: 'nav', 'aria-label': 'Pages' }, PAGES.map(([name, title, icon]) => el('a', { href: `#/${name}`, 'data-page': name }, ic(icon), ic(icon, { solid: true }), el('span', {}, title)))),
      who),
    main);
}
function find() {
  const field = main?.querySelector('[data-finds]');
  if (field) { field.focus(); field.select(); } else go('people');
}
function menu(from) {
  const had = document.querySelector('.who-menu');
  if (had) { had.close(); return; }
  const close = () => { box.remove(); from.setAttribute('aria-expanded', 'false'); removeEventListener('mousedown', outside, true); removeEventListener('keydown', keys, true); };
  const outside = (e) => { if (!box.contains(e.target) && !from.contains(e.target)) close(); };
  const keys = (e) => { if (e.key === 'Escape') { close(); from.focus(); } };
  const out = button('Sign out', { icon: 'sign-out', kind: 'sm', on: { click: () => signOut() } });
  const box = el('div', { class: 'who-menu', role: 'dialog', 'aria-label': 'Your sign-in' }, el('b', {}, me.name), el('span', { class: 'mono' }, me.id),
    el('p', {}, me.may ? `As ${me.role === 'owner' ? 'an owner' : 'an admin'} of ${me.org} you can look and change.` : `As a member of ${me.org} you can look. Its owners and admins can change something.`),
    el('p', { class: 'dim' }, 'Signed in until ', when(me.until, clock), ' if you leave it alone.'), out);
  box.close = close;
  from.after(box);
  from.setAttribute('aria-expanded', 'true');
  addEventListener('mousedown', outside, true);
  addEventListener('keydown', keys, true);
  out.focus();
  // How long it lasts changes with each look, so it is asked again.
  ask('me', {}, { quiet: true }).then((x) => { me = x; }).catch(() => {});
}
async function signOut() {
  try { await tell('signout'); } catch { /* the page below says what is so */ }
  history.replaceState(null, '', '/');
  door({ code: 'out' });
}

// ---------- the door ----------

const TROUBLE = {
  too_often: 'That was tried too often. Wait a few minutes, then sign in again.',
  too_many: 'Too many people are signing in right now. Try again in a few minutes.',
  bad_state: 'That sign-in expired, or was started in another browser. Start again.',
  not_approved: 'The sign-in was not approved. Start again when you want to.',
  not_signed_in: 'Silicon Accounts did not accept the sign-in. Start again.',
  cannot_ask: 'Beetle can’t ask whether you belong to the team right now, so nobody gets in. Try again in a minute.',
  not_configured: 'Signing in is not set up on this server.',
  origin_not_allowed: 'Open the panel itself, and sign in there.',
  failed: 'The sign-in did not work. Start again.',
};
const safeLink = (url) => (/^https?:\/\//.test(url || '') ? url : null);

let waiting = 0;
function door(why) {
  clearTimeout(waiting);
  open?.stop?.();
  open = null;
  me = null;
  document.querySelector('dialog[open]')?.remove();
  document.querySelector('.toast')?.remove();
  app.className = 'out';
  const signIn = (label = 'Sign in with Silicon Accounts') => el('a', { class: 'btn primary lg', href: '/auth/start' }, label);
  const box = (...kids) => { app.replaceChildren(el('main', { class: 'door', id: 'main', tabindex: -1 }, el('img', { src: '/beetle.svg', alt: '', width: 72, height: 72 }), ...kids)); app.querySelector('main').focus(); };
  document.title = 'Beetle admin';

  if (why.code === 'not_a_member') {
    const accounts = safeLink(why.details?.accounts);
    box(el('h1', {}, 'This is for Beetle’s team'),
      el('p', {}, 'Here the people who make Beetle look after the people who use it. You are signed in as ', el('b', {}, why.account?.name || 'somebody else'), why.account?.id && [' (', el('span', { class: 'mono' }, why.account.id), ')'], ', which isn’t a work account of the team.'),
      el('ol', { class: 'steps' },
        el('li', {}, accounts ? el('a', { href: accounts, target: '_blank', rel: 'noopener noreferrer' }, 'Open Silicon Accounts', ic('arrow-square-out')) : 'Open Silicon Accounts', ' and switch to your work account there.'),
        el('li', {}, 'Come back here and sign in again.')),
      button('Sign in with another account', { kind: 'primary lg', on: { click: async () => { try { await tell('signout'); } catch { /* it ends by itself */ } location.href = '/auth/start'; } } }),
      el('p', { class: 'dim' }, 'Are you on the team, and this is your work account? Then the organization doesn’t list you any more. Ask one of its owners.'));
    return;
  }
  if (why.code === 'cannot_ask' || why.code === 'unreachable') {
    box(el('h1', {}, why.code === 'unreachable' ? 'Beetle can’t be reached' : 'Nobody gets in right now'),
      el('p', {}, why.code === 'unreachable' ? 'Your connection may be gone, or Beetle is starting again.' : 'Beetle asks Silicon Organizations whether you still belong to the team, and it gives no answer. You stay signed in.'),
      button('Try again', { icon: 'arrow-clockwise', kind: 'primary lg', on: { click: () => enter() } }), el('p', { class: 'dim' }, 'This page tries again by itself.'));
    waiting = setTimeout(() => enter(), 15000);
    return;
  }
  const words = why.trouble ? TROUBLE[why.trouble] || TROUBLE.failed : why.code === 'signed_out' && why.was ? 'Your sign-in here has ended. It lasts an hour when nothing is done, and eight hours at most.' : why.code === 'out' ? 'You are signed out.' : '';
  box(el('h1', {}, 'Beetle admin'), el('p', {}, 'Here Beetle’s own team looks after the people who use Beetle. Sign in with your work account.'),
    words && el('p', { class: `door-says ${why.trouble ? 'bad' : ''}`, role: 'alert' }, words), signIn());
}

onDoor((e) => door({ ...e, code: e.code, account: e.account, details: e.details, was: !!me }));

async function enter() {
  clearTimeout(waiting);
  const trouble = new URLSearchParams(location.search).get('trouble');
  if (trouble) history.replaceState(null, '', `/${location.hash}`);
  try { me = await ask('me', {}, { door: false }); } catch (e) {
    if (e.status === 401 && !trouble && location.hash.length > 2) try { sessionStorage.setItem('to', location.hash); } catch { /* it opens Now */ }
    door(e.status === 401 ? { code: 'signed_out', trouble } : { code: ['not_a_member', 'cannot_ask'].includes(e.code) ? e.code : 'unreachable', account: e.account, details: e.details });
    return;
  }
  mayChange(me.may);
  // Back from signing in: to the page that was asked for before.
  try { const to = sessionStorage.getItem('to'); sessionStorage.removeItem('to'); if (to && location.hash.length < 3) history.replaceState(null, '', `/${to}`); } catch { /* Now, then */ }
  frame();
  show({ focus: false });
  waits();
  say(`Signed in as ${me.name}.`);
}

addEventListener('hashchange', () => { if (me) { show(); if (location.hash.startsWith('#/reports')) waits(); } });
addEventListener('keydown', (e) => {
  if (!me || e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey || document.querySelector('dialog[open]')) return;
  if (/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName)) return;
  e.preventDefault();
  find();
});
enter();
