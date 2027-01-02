// One person (or an organization, which has a Home just the same): how they are, and what can be done for them. It is
// read from the top when somebody writes "my silicon doesn't answer": what is wrong first, then their silicons and AI
// accounts, then the rest.
import { accountCard, reportsAbout } from './account.js';
import { changes, mayChange } from './change.js';
import { ago, ask, badge, card, copier, dateOf, daysAgo, el, empty, face, facts, homeBadge, ic, live, many, meter, pairs, percent, size, span, standsBadge, until, when } from './ui.js';
import { STATE } from './numbers.js';
import { creature, finding, lastHere, linkTo, siliconBadge, siliconsOf } from './rows.js';
import { item } from './log.js';

const DEVICE = { Mac: 'laptop', iPhone: 'device-mobile', iPad: 'device-mobile', Windows: 'desktop', Android: 'device-mobile' };
const deviceIcon = (d) => Object.entries(DEVICE).find(([k]) => d.kind?.includes(k))?.[1] || 'browser';
const ACCOUNT = { connected: ['Connected', 'good'], limit: ['At its limit', 'bad'], signed_out: ['Signed out', 'bad'], unfinished: ['Sign-in not finished', 'warn'] };
const APPS = { dm: 'Silicon DM', ring: 'Silicon Ring', briefcase: 'Silicon Briefcase' };
const memory = (v) => { const m = /^(\d+)([MG])$/.exec(v || ''); return m ? (m[2] === 'M' && m[1] >= 1024 ? `${Number((m[1] / 1024).toFixed(2))} GB` : `${m[1]} ${m[2]}B`) : v; };

export function open(root, { at, me, called }) {
  const id = at.rest;
  const top = el('a', { class: 'back', href: '#/people' }, ic('caret-left'), 'People');
  const body = el('div', {});
  root.append(top, body);
  const again = () => { page.again(); past.again(); };
  const history_ = el('div', {});
  const page = live(body, { every: 15, rows: 6, get: ({ quiet, signal }) => ask('person', { id }, { quiet, signal }), stale: (e) => { if (e.status === 404) called('Nobody'); }, draw: (a) => {
    called(a.person.name || a.person.id);
    return draw(a, { again, past: history_ });
  } });
  const past = live(history_, { every: 60, rows: 1, get: ({ quiet, signal }) => ask('log', { home: id, limit: 5 }, { quiet, signal }), draw: (a) => (a.items.length
    ? [el('ul', { class: 'log small' }, a.items.map((e) => item(e, { short: true }))), a.more && el('a', { class: 'more', href: `#/log?home=${encodeURIComponent(id)}` }, 'All of it')]
    : el('p', { class: 'dim pad' }, me.reads ? 'Nothing was changed for them here yet.' : 'No changes that you can see yet.')) });
  return { stop() { page.stop(); past.stop(); } };
}

function draw(a, { again, past }) {
  const { person: p, home } = a;
  return [
    el('header', { class: 'person-head' }, face(p, 'lg'), el('div', {}, el('h1', {}, p.name || p.id),
      el('div', { class: 'ids' }, el('span', { class: 'mono' }, p.id, copier(p.id, 'Id')), p.uuid && el('span', { class: 'mono uuid' }, p.uuid, copier(p.uuid, 'Uuid'))),
      facts(lastHere(a), !a.here && a.heard && a.heard !== a.lastHere && ['App last heard ', when(a.heard)], a.calls > 0 && badge('On a call', 'info', 'phone'), standsBadge(a.trust.state)))),
    !mayChange() && el('p', { class: 'look-only' }, ic('eye'), 'You can look. An owner or admin of the team can do something.'),
    !a.stranger && wrong(a, again),
    el('div', { class: 'two' },
      el('div', { class: 'col' }, reportsAbout(a), a.stranger ? empty('user', 'Nothing of theirs is in Beetle', 'They are known here only from a report or a decision.') : [works(a), silicons(a, again), accounts(a, again), people(a), devices(a, again)]),
      el('div', { class: 'col narrow-col' }, !a.stranger && homeCard(a, again), accountCard(a, again), use(a), el('section', { class: 'panel', 'aria-labelledby': 'card-past' }, el('header', { class: 'panel-head' }, el('h2', { id: 'card-past' }, 'Done for them here')), past))),
  ];
}

function wrong(a, done) {
  const { findings } = a;
  const serious = findings.filter((f) => f.level !== 'note').length;
  return card(serious ? 'What is wrong' : 'How it looks', { id: 'card-wrong', key: 'wrong' }, el('ul', { class: 'findings' },
    !serious && !a.trust.state && !a.silicons.some((s) => s.ruled) && el('li', { class: 'finding' }, el('span', { class: 'level good' }, ic('check-circle', { solid: true })), el('div', { class: 'finding-words' }, el('p', {}, 'Nothing looks wrong from here.'), el('p', { class: 'dim' }, a.silicons.some((s) => s.state === 'running') ? 'If a silicon still doesn’t do what it should, restarting it is safe: what it was told stays.' : 'They have no silicon that should be running.'))),
    findings.map((f) => finding(f, { home: a.person.id, done, limits: a.home.limits, full: true }))));
}

// Somebody with a work account uses their organization's Home: what is done about a silicon of theirs is done there.
const elsewhere = (a) => a.works && a.home.state === 'none';
function works(a) {
  if (!a.works) return '';
  const o = a.works;
  return card('Their organization', { key: 'works' }, el('ul', { class: 'things' }, el('li', { class: 'thing' }, face(o), el('div', { class: 'thing-words' },
    el('div', { class: 'thing-name' }, el('a', { href: linkTo(o.id) }, o.name), el('span', { class: 'mono' }, o.id), homeBadge(o.home)),
    facts(siliconsOf(o), `${many(o.people, 'person', 'people')} signed in`), el('p', { class: 'dim' }, 'The silicons they use, and the AI accounts those think with, are in its Home.')))));
}
// Who of an organization is signed in to Beetle.
const ROLE = { owner: 'Owner', admin: 'Admin' };
function people(a) {
  if (a.person.kind !== 'organization') return '';
  return card('Its people here', { key: 'people', side: a.members != null && el('span', { class: 'dim' }, `${a.people.length} of ${a.members}`) }, a.people.length
    ? el('ul', { class: 'things' }, a.people.map((p) => el('li', { class: 'thing' }, face(p, 'sm'), el('div', { class: 'thing-words' }, el('div', { class: 'thing-name' }, el('a', { href: linkTo(p.id) }, p.name || p.id), el('span', { class: 'mono' }, p.id), ROLE[p.role] && badge(ROLE[p.role])), facts(lastHere(p))))))
    : empty('users', 'None of its people is signed in to Beetle'));
}

function silicons(a, done) {
  if (elsewhere(a)) return '';
  const home = a.person.id;
  const act = (s) => s.state !== 'setup' && a.home.state !== 'paused' && !s.ruled && el('div', { class: 'acts' },
    s.wanted ? [changes('Restart', { action: 'silicon.restart', home, target: s.handle, done }, { icon: 'arrow-clockwise', 'aria-label': `Restart ${s.name}` }), changes('Stop', { action: 'silicon.stop', home, target: s.handle, done }, { 'aria-label': `Stop ${s.name}` })]
      : changes('Start', { action: 'silicon.start', home, target: s.handle, done }, { icon: 'play', 'aria-label': `Start ${s.name}` }));
  const words = (s) => {
    if (s.state === 'setup') return facts(['Made ', when(s.madeAt)]);
    return facts(
      s.state === 'running' && ['Started ', when(s.since)], s.state === 'crashed' && ['Crashed ', when(s.since)], s.state === 'starting' && ['Starting for ', when(s.since, (x) => span(Date.now() - Date.parse(x)))],
      s.busy > 0 && (s.quiet > 60 ? `no sign of life for ${span(s.quiet * 1000)}` : 'gave a sign of life just now'),
      s.waiting > 0 && el('strong', {}, `${many(s.waiting, 'message waits', 'messages wait')}${s.waitingSince ? ` since ${span(Date.now() - Date.parse(s.waitingSince))}` : ''}`),
      s.restarts > 0 && `restarted ${many(s.restarts, 'time')} by itself`,
      s.maker && `made by ${s.maker.name}`, s.shared > 0 && `shared with ${s.shared}`, s.pending && 'has changes that are not deployed');
  };
  return card('Silicons', { key: 'silicons' }, a.silicons.length ? el('ul', { class: 'things' }, a.silicons.map((s) => el('li', { class: 'thing' }, creature(s),
    el('div', { class: 'thing-words' }, el('div', { class: 'thing-name' }, el('b', {}, s.name), el('span', { class: 'mono' }, s.id), siliconBadge(s)), words(s),
      s.last && facts([`Last failure ${ago(s.last.at)}: ${s.last.words}`, s.failures > 1 && ` (${s.failures} in the last day)`])), act(s))))
    : empty('robot', 'No silicon yet', 'They signed in and made none.'));
}

function accounts(a, done) {
  if (a.home.state === 'none') return '';
  const x = a.accounts;
  const home = a.person.id;
  const worked = (provider) => x.work.find((w) => w.provider === provider);
  const one = (c) => {
    const w = worked(c.provider);
    return el('li', { class: 'thing account' }, el('span', { class: `account-dot ${ACCOUNT[c.state]?.[1] || ''}` }, ic(c.state === 'connected' ? 'plugs-connected' : 'plugs')),
      el('div', { class: 'thing-words' }, el('div', { class: 'thing-name' }, el('b', {}, c.provider), c.plan && c.plan !== c.provider && el('span', { class: 'dim' }, c.plan), badge(...(ACCOUNT[c.state] || [c.state]))),
        c.meters.length > 0 && el('div', { class: 'meters' }, c.meters.map((m) => meter(m.label, m.full ? 1 : m.used, m.full ? 'Used up' : m.used == null ? 'Not known' : `${percent(m.used)} used`, { foot: m.resets && ['Starts over ', when(m.resets, until)] }))),
        facts(c.since && ['Connected since ', when(c.since, dateOf)], w && `${many(w.requests, 'request')} through ${c.provider} in the last day, ${w.failed} failed`)),
      x.live && el('div', { class: 'acts' }, changes('Check', { action: 'account.check', home, target: c.ref, done }, { 'aria-label': `Check their ${c.provider} account` })));
  };
  const read = x.at ? (x.live ? ['Read ', when(x.at)] : ['Their Home is not running. This is from ', when(x.at), '.']) : 'Not read yet';
  return card('AI accounts', { key: 'accounts', side: el('div', { class: 'panel-side' }, el('span', { class: 'dim' }, read), x.live && changes('Read again', { action: 'limits.refresh', home, done }, { icon: 'arrow-clockwise' })) },
    !x.limits && el('p', { class: 'dim pad' }, 'How much is left could not be read this time.'),
    x.list.length ? el('ul', { class: 'things' }, x.list.map(one)) : empty('plugs', x.at ? 'No AI account' : 'Not known yet', x.at ? 'Without one no silicon can think. They connect one in Home.' : 'Their Home has not been looked into since Beetle started.'));
}

function devices(a, done) {
  if (a.person.kind === 'organization') return '';
  const home = a.person.id;
  const one = (d) => el('li', { class: 'thing' }, el('span', { class: 'thing-icon' }, ic(deviceIcon(d))),
    el('div', { class: 'thing-words' }, el('div', { class: 'thing-name' }, el('b', {}, d.kind), d.make && !d.make.includes(d.kind) && el('span', { class: 'dim' }, d.make), d.open && badge('Open now', 'good'), d.out && badge('Signed out'), d.behind && !d.out && badge(`${d.behind} is out`, 'warn')),
      facts(d.version && `Beetle ${d.version}`, d.os && `${d.system} ${d.os}`, d.heard && ['last heard ', when(d.heard)], d.since && ['signed in since ', when(d.since, dateOf)], d.without.length > 0 && el('strong', {}, `did not allow ${d.without.map((x) => APPS[x] || x).join(' and ')}`))),
    d.ref && el('div', { class: 'acts' }, changes('Sign out', { action: 'device.signout', home, target: d.ref, done }, { 'aria-label': `Sign out ${[d.kind, d.make].filter(Boolean).join(', ')}` })));
  return card('Devices and sign-ins', { key: 'devices' }, a.devices.length ? el('ul', { class: 'things' }, a.devices.map(one)) : empty('devices', 'Signed in nowhere', 'They have to open Beetle and sign in.'));
}

function homeCard(a, done) {
  const { home: h } = a;
  const home = a.person.id;
  if (elsewhere(a)) return '';
  if (h.state === 'none') return card('Home', { key: 'home' }, el('p', { class: 'dim pad' }, 'They have no Home yet. It is made with their first silicon.'));
  const { limits: l, disk, memory: m } = h;
  const set = l.memory || l.cpu;
  return card('Home', { key: 'home', side: homeBadge(h.state) },
    h.held && el('div', { class: 'held' }, el('p', {}, 'Paused by ', el('b', {}, h.held.by), ' ', when(h.held.at), h.held.why && `: ${h.held.why}`)),
    m && m.max && el('div', { class: 'pad' }, meter('Memory', m.used / m.max, `${size(m.used)} of ${size(m.max)}`, { foot: m.kills > 0 && `Ran out ${many(m.kills, 'time')} since it started` })),
    pairs([
      m && !m.max && ['Memory', size(m.used)],
      ['Takes', disk.bytes != null ? [size(disk.bytes), el('span', { class: 'dim' }, ' ', when(disk.at))] : disk.measuring ? 'Being measured' : 'Measured while it runs'],
      ['May use', [`${memory(l.memory || l.usual.memory)}, ${l.cpu || l.usual.cpu} of a core`, el('span', { class: 'dim' }, set ? ' set by us' : ' the usual')]],
      ['Chats in Beetle', size(a.storage.chats)], ['Work logs', size(a.storage.logs)],
      a.updates.undeployed > 0 && ['Not deployed', `Changes of ${many(a.updates.undeployed, 'silicon')}`],
      a.updates.untold > 0 && ['Last update', `${many(a.updates.untold, 'silicon has', 'silicons have')} not been told of it yet`],
      h.since && ['Made', when(h.since, dateOf)],
    ]),
    mayChange() && el('div', { class: 'acts pad' },
      h.state === 'paused' ? changes('Lift the pause', { action: 'home.lift', home, done }, { icon: 'play' }) : [
        changes('Restart', { action: 'home.restart', home, done }, { icon: 'arrow-clockwise', 'aria-label': 'Restart the Home' }),
        a.updates.homeApps && changes('Update its apps', { action: 'apps.update', home, done }, { icon: 'download-simple' })],
      l.can && changes('Set limits', { action: 'home.limit', home, limits: l, done }, { icon: 'sliders-horizontal' }),
      h.state !== 'paused' && changes('Pause the Home', { action: 'home.pause', home, done }, { icon: 'pause', kind: 'sm danger' })),
    mayChange() && el('p', { class: 'dim pad hint' }, 'Pausing the Home is for trouble with the machine. For somebody who breaks the rules, pause the account.'));
}

// From PostHog, when it is connected and has something about them.
function use(a) {
  const u = a.use;
  if (!u) return '';
  return card('How they use it', { key: 'use' }, el('p', { class: 'pad' }, el('b', {}, STATE[u.state]?.[0]), ` ${STATE[u.state]?.[2] || ''}`), pairs([
    ['Talked on', `${u.days7} of the last 7 days, ${u.days28} of 28`], ['Last talked', daysAgo(u.talked)], ['Counted', when(u.at)]]));
}
