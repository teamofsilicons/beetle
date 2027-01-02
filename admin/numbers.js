// Analytics, as the team reads them: how many people use Beetle regularly, whether silicons answer, whom to call. All of
// it comes from PostHog, asked by Beetle's server, which puts the names to it. What a word means here is written down in
// docs/analytics.md, and this page has no number of its own. Everything it doesn't show is a link away in PostHog.
import { messages } from './draw.js';
import { ask, badge, button, card, chips, count, daysAgo, el, empty, face, ic, levelIcon, live, many, percent, search, swap, walk, when } from './ui.js';
import { linkTo, names } from './rows.js';

// In the order of who needs a call. [name, tone, what it means]
export const STATE = {
  stuck: ['Stuck', 'bad', 'Signed in more than 3 days ago and has had no answer yet.'],
  quiet: ['Quiet', 'warn', 'Started, and last talked 7 to 27 days ago.'],
  back: ['Back', 'info', 'Was gone for four weeks, and talked in the last 7 days.'],
  new: ['New', 'info', 'Signed in within the last 3 days, and has had no answer yet.'],
  opens_only: ['Only opens it', '', 'Opens Beetle and has talked with no silicon since counting began.'],
  active: ['Active', 'good', 'Talked in the last 7 days.'],
  regular: ['Regular', 'good', 'Talked on three or more of the last 7 days.'],
  gone: ['Gone', '', 'Has not talked for four weeks.'],
};
const WHERE = { macos: 'Mac', windows: 'Windows', ios: 'iPhone or iPad', android: 'Android', web: 'Browser', other: 'Other' };
const AI = { claude: 'Their Claude account', chatgpt: 'Their ChatGPT account', antigravity: 'Their Antigravity account' };
const FEW = 20;                            // under this many people no share is shown, only how many (docs/analytics.md)

// Whether silicons answer, of the last two days: fine under one message in twenty, and no word with too few.
const FINE = 0.05;
export function light(days) {
  const last = days.slice(-2);
  const asked = last.reduce((n, d) => n + d.asked, 0);
  const not = last.reduce((n, d) => n + d.failed, 0);
  if (asked < FEW) return { level: 'note', title: 'Too few messages to say', words: `${many(asked, 'message')} in the last two days, ${not} not answered.` };
  const fine = not / asked < FINE;
  return { level: fine ? 'well' : not / asked < FINE * 2 ? 'warn' : 'bad', title: fine ? 'Silicons answer' : 'Too many messages get no answer', words: `${count(not)} of ${count(asked)} messages in the last two days were not answered, ${percent(not / asked)}.` };
}

const PARTS = ['regulars_now', 'answers_days', 'blocked_today', 'accounts', 'organizations', 'versions'];

export function open(root) {
  const open_ = { link: null };
  const head = el('div', { class: 'title-row' }, el('h1', {}, 'Numbers'), el('span', { class: 'title-side' }));
  const all = el('div', {});               // what is said of all of them at once
  const grid = el('div', { class: 'numbers' });
  root.append(head, all, grid);
  const got = new Map();
  const parts = {};
  const view = { state: '', q: '' };

  // Not connected, connected and empty, and not reached are said once and not six times.
  function overall() {
    const list = [...got.values()];
    const link = list.find((p) => p.link)?.link;
    if (link && link !== open_.link) { open_.link = link; swap(head.lastChild, el('a', { class: 'btn sm', href: link, target: '_blank', rel: 'noopener noreferrer' }, 'Open PostHog', ic('arrow-up-right'))); }
    const off = list.some((p) => p.state === 'off');
    const done = list.length === PARTS.length;
    const nothing = done && list.every((p) => p.state === 'on' && p.empty);
    const down = done && list.every((p) => p.state === 'trouble');
    grid.hidden = off || nothing || down;
    const again = button('Try again', { kind: 'sm', icon: 'arrow-clockwise', on: { click: () => Object.values(parts).forEach((p) => p.again()) } });
    swap(all, off ? empty('plugs', 'Not connected yet', 'The numbers come from PostHog. Once Beetle’s server has a key that may read them, they show up here. Everything else in this panel works without it.')
      : nothing ? empty('plugs-connected', 'Connected, and nothing has come in yet', 'PostHog answers, and has no events of Beetle so far. The numbers show up here with the first ones.')
        : down ? el('div', {}, empty('plugs', 'PostHog gives no numbers right now', list[0].why, again)) : '');
  }

  const aged = (a) => a.at && el('span', { class: 'dim aged' }, 'Asked ', when(a.at));
  function place(name, title, drawn, cls = '') {
    const side = el('span', { class: 'panel-side' });
    const body = el('div', { class: 'part-body' });
    grid.append(el('div', { class: `part ${cls}`.trim() }, card(title, { id: `part-${name}`, side, key: name }, body)));
    parts[name] = live(body, { every: 300, rows: 2, get: ({ quiet, signal }) => ask('numbers', { part: name }, { quiet, signal }), draw: (a) => {
      got.set(name, a);
      overall();
      swap(side, aged(a));
      if (a.state === 'off') return '';
      if (a.state === 'trouble') return empty('plugs', 'No numbers right now', a.why, button('Try again', { kind: 'sm', on: { click: () => parts[name].again() } }));
      return [a.old && el('p', { class: 'old' }, ic('clock-counter-clockwise'), `${a.old} These are the last ones.`), drawn(a)];
    } });
  }

  place('regulars_now', 'People who use Beetle regularly', (a) => (a.empty ? el('p', { class: 'dim pad' }, 'Nobody has talked with a silicon yet since counting began.') : [
    el('div', { class: 'hero' }, el('b', {}, count(a.regulars)), el('div', {}, el('p', {}, a.regulars === 1 ? 'person talked' : 'people talked', ' with a silicon on three or more of the last 7 days.'),
      el('p', { class: 'dim' }, `${count(a.active)} talked at all in that time. ${count(a.started)} have ever started${a.started >= FEW && a.percent != null ? `, so ${a.percent}% of them are regulars` : ''}.`)))]), 'half');

  place('answers_days', 'Whether silicons answer', (a) => {
    if (a.empty) return el('p', { class: 'dim pad' }, 'No message has been counted yet.');
    const l = light(a.days);
    return [el('div', { class: 'light' }, levelIcon(l.level), el('div', {}, el('b', {}, l.title), el('p', { class: 'dim' }, l.words))), messages(a.days)];
  }, 'half tall');

  place('blocked_today', 'Could not think in the last day', (a) => (a.list.length ? el('ul', { class: 'things' }, a.list.map((b) => el('li', { class: 'thing' }, face(b),
    el('div', { class: 'thing-words' }, el('a', { class: 'named', href: linkTo(b.id) }, names(b)), el('div', { class: 'facts' }, el('span', {}, `${AI[b.provider] || 'An AI account'} was ${b.reason === 'limit' ? 'used up' : 'signed out'}`), el('span', {}, when(b.at)))),
    b.works == null ? badge('Not known') : b.works ? badge('Works again', 'good') : badge('Still can’t', 'bad')))) : empty('check-circle', 'Nobody', 'No AI account was signed out or used up in the last day.')), 'half');

  // Who can't think today stands higher in the list below, whichever of the two came first.
  parts.blocked_today.ready.then(() => parts.accounts?.draw());

  const field = search('Find a person in the list', { placeholder: 'Name or id', key: 'numbers-search', onType: (q) => { view.q = q.toLowerCase(); parts.accounts.draw(); } });
  place('accounts', 'Whom to call', (a) => {
    if (a.empty) return el('p', { class: 'dim pad' }, 'No account has been counted yet.');
    const blocked = new Set((got.get('blocked_today')?.list || []).filter((b) => b.works === false).map((b) => b.id));
    // Stuck, then those who can't think today, then quiet and back: the order the team calls in.
    const rank = (p) => (p.state === 'stuck' ? 0 : blocked.has(p.id) ? 1 : 2);
    const list = a.list.filter((p) => (!view.state || p.state === view.state) && (!view.q || `${p.name} ${p.id}`.toLowerCase().includes(view.q))).sort((x, y) => rank(x) - rank(y));
    const present = Object.keys(STATE).filter((s) => a.states[s]);
    return [el('div', { class: 'tools pad' }, chips('Show', [['', 'Everyone', a.list.length], ...present.map((s) => [s, STATE[s][0], a.list.filter((p) => p.state === s).length])], view.state, (s) => { view.state = s; parts.accounts.draw(); }), field),
      el('p', { class: 'dim pad' }, view.state ? `${STATE[view.state][2]} ` : '', ['', 'stuck'].includes(view.state) && 'Where the law wants a yes first, people are asked only after a silicon’s first answer. Who gets stuck there before that is in no number.'),
      list.length ? el('ul', { class: 'rows dials', on: { keydown: walk } }, list.slice(0, 100).map((p) => el('li', {}, el('a', { class: 'dial', href: linkTo(p.id), 'data-row': '', 'data-key': `call-${p.id}` }, face(p), names(p),
        el('span', { class: 'dial-state', title: STATE[p.state][2] }, badge(STATE[p.state][0], STATE[p.state][1]), blocked.has(p.id) && badge('Can’t think today', 'bad')),
        el('span', { class: 'dim' }, p.talked ? `Talked ${daysAgo(p.talked)}, on ${p.days7} of 7 days and ${p.days28} of 28` : p.opened ? `Never talked, opened Beetle ${daysAgo(p.opened)}` : 'Never talked'),
        el('span', { class: 'dim dial-where' }, [WHERE[p.platform], p.version].filter(Boolean).join(' ')))))) : empty('magnifying-glass', 'Nobody found', 'Look for another name, or show everyone.'),
      list.length > 100 && el('p', { class: 'dim pad' }, `The first 100 of ${count(list.length)}.`)];
  }, 'wide');

  place('organizations', 'Organizations', (a) => (a.list.length ? el('div', { class: 'scroll', tabindex: 0, role: 'group', 'aria-label': 'Organizations' }, el('table', { class: 'table' },
    el('thead', {}, el('tr', {}, el('th', {}, 'Name'), el('th', { class: 'n' }, 'Members'), el('th', { class: 'n' }, 'Talked this week'), el('th', { class: 'n' }, 'Regulars'), el('th', {}, 'Last talked'))),
    el('tbody', {}, a.list.map((o) => el('tr', {}, el('td', {}, el('a', { href: linkTo(o.id) }, o.name || o.id)), el('td', { class: 'n' }, o.members == null ? '–' : count(o.members)), el('td', { class: 'n' }, count(o.active)), el('td', { class: 'n' }, count(o.regulars)), el('td', {}, daysAgo(o.talked)))))))
    : a.nameless ? empty('buildings', `${many(a.nameless, 'organization')}, without a name here`, 'PostHog counts them, and this server does not know them by name.') : empty('buildings', 'No organization yet')), 'half');

  place('versions', 'Apps opened in the last week', (a) => {
    if (!a.list.length) return empty('devices', 'No app was opened', 'People use Beetle in a browser only.');
    const most = Math.max(...a.list.map((v) => v.accounts));
    return el('table', { class: 'table bars' }, el('thead', { class: 'unseen' }, el('tr', {}, el('th', {}, 'App'), el('th', {}, 'Version'), el('th', {}, 'People'))), el('tbody', {}, a.list.map((v, i) => el('tr', {}, el('td', {}, a.list[i - 1]?.platform === v.platform ? el('span', { class: 'unseen' }, WHERE[v.platform] || v.platform) : WHERE[v.platform] || v.platform), el('td', {}, v.version || '–'),
      el('td', {}, el('span', { class: 'track' }, el('span', {}, el('i', { class: 'bar-h', size: { width: `${(v.accounts / most) * 100}%` } })), many(v.accounts, 'person', 'people')))))));
  }, 'half');

  return { stop: () => Object.values(parts).forEach((p) => p.stop()) };
}
