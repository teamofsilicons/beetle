// The list: everything Beetle may count (docs/analytics.md, "The events"). What is not on it is refused, whole, by
// measure.js. Nothing else is in this file.
//
// Each event says when it happens exactly and which question it answers; one that answers none is not counted.
//   props     its properties: each with a kind of value, below. `may`: it can be left out.
//   when      { property: [values] }: the property belongs to these values of another one, and to no other
//   once      said once in a `day`, `week` or `hour` of the account's, or once for `ever`, for each `by`
//   window    it may come from a page or an app (POST /api/measure, measure-window.js), not only from the server
//   place     PostHog looks up the country for it, and lets go of the address
//   visitor   about somebody on our site who is not signed in
//   sum       about nobody: added up, and sent as a sum with `times`
//
// A kind of value is one of a few words, a whole number, or something that stands in our own code and is looked up there
// (measure.js, KIND; measure-names.json for what pages and apps are made of). There is no kind for free text, and none may be
// added: test/measure.test.js sees to it. Two come from outside and are cut to what they may be: the site somebody came from
// (`site`, its name alone) and the marks on a link of ours (`mark`).
//
// Things that happen often are not an event each: they are packed into one for the session, as a list of small records.
//
// What an event means never changes under its name: give it a new name, or raise LIST.
export const LIST = 2;

const one = (...words) => ({ kind: 'word', words });
const name = (of) => ({ kind: 'name', of });
const may = (spec) => ({ ...spec, may: true });
const AMOUNT = { kind: 'amount' };         // a whole number, of which two digits are kept: 12345 is 12000
export const KINDS = ['word', 'number', 'amount', 'uuid', 'version', 'build', 'page', 'route', 'code', 'place', 'features', 'name', 'value', 'names', 'pages', 'tally', 'records', 'model', 'language', 'zone', 'site', 'mark'];

const DOOR = one('home', 'power_users', 'guides', 'blog', 'about', 'all_features', 'get', 'invite', 'app', 'other');
const PLATFORM = one('web', 'ios', 'android', 'macos', 'windows', 'other');
const PROVIDER = { ...one('claude', 'chatgpt', 'antigravity', 'other'), also: { codex: 'chatgpt', agy: 'antigravity' } };     // `also`: what they are called in our code
const REASON = one('signed_out', 'limit', 'error', 'silent');
const TOOK = one('under_5s', 'under_15s', 'under_60s', 'under_5m', 'longer');
const WHAT = one('silicon', 'group', 'organization');
const SOURCE = one('search', 'social', 'ai', 'other_site', 'beetle', 'direct');
const WHY = one('no_microphone', 'no_connection', 'other');

// A festival's name and anybody's birthday are never counted, wherever a value could hold one: which festival somebody sees says
// something of their faith and of where they are from. Whoever gives Beetle a new one to celebrate adds its name. A space
// here is also a line, a dot or nothing in between. `SHORT` are whole words: "pride", and not "prided".
const LONG = ['birthda', 'birth date', 'birth month', 'festiv', 'new year', 'diwali', 'deepavali', 'navratri', 'navaratri', 'dussehra', 'dasara', 'durga', 'ganesh', 'janmashtami', 'raksha', 'pongal', 'sankranti', 'baisakhi', 'vaisakhi', 'chhath',
  'gurpurab', 'guru nanak', 'ramadan', 'ramzan', 'muharram', 'ashura', 'mawlid', 'vesak', 'songkran', 'mid autumn', 'dragon boat', 'nowruz', 'christmas', 'good friday', 'epiphany', 'pentecost', 'hanukkah', 'chanukah', 'passover', 'sukkot', 'rosh hashan',
  'yom kippur', 'thanksgiving', 'halloween', 'valentine', 'carnival', 'mardi gras', 'midsummer', 'patricks day', 'kwanzaa', 'juneteenth', 'bastille', 'mothers day', 'fathers day', 'womens day', 'independence', 'republic day', 'national day', 'unity day', 'constitution day',
  'seollal', 'chuseok', 'childrens day', 'boishakh', 'enkutatash', 'naadam', 'olavs', 'merdeka', 'jamhuri', 'german unity', 'statehood', 'liberation day', 'separation day', 'freedom day', 'kings day', 'fourth of july', 'stephens day', 'canada day', 'portugal day', 'botswana day', 'fiji day'];
const SHORT = ['bday', 'dob', 'holi', 'rakhi', 'onam', 'bihu', 'lohri', 'ugadi', 'eid', 'losar', 'obon', 'xmas', 'easter', 'advent', 'purim', 'pesach', 'pride', 'anzac', 'tet', 'nation'];
const DAY = new RegExp(`${LONG.join('|').replaceAll(' ', ' ?')}|\\b(?:${SHORT.join('|')})\\b`);
export const isDay = (text) => DAY.test(String(text).normalize('NFD').replace(/['’\p{M}]/gu, '').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().replace(/[^a-z]+/g, ' '));

// What a device is like, with every session: said by the page or app, and held against this.
export const DEVICE = {
  device: one('phone', 'tablet', 'computer', 'other'),
  system: one('ios', 'ipados', 'macos', 'windows', 'android', 'linux', 'chromeos', 'other'),
  system_version: may({ kind: 'version' }),
  browser: may(one('chrome', 'safari', 'firefox', 'edge', 'samsung', 'other')),      // on the web only
  language: may({ kind: 'language' }),
  zone: may({ kind: 'zone' }),
  window: may(one('compact', 'medium', 'wide')),
  connection: may(one('wifi', 'wired', 'cellular', 'slow', 'other')),
  look: may(one('light', 'dark')),
};
// Where somebody came from the first time: the site's name, and the marks on a link of ours (utm_source and the others but
// utm_term, which holds what was searched for).
export const CAME = { source: SOURCE, site: may({ kind: 'site' }), campaign_source: may({ kind: 'mark' }), campaign_medium: may({ kind: 'mark' }), campaign: may({ kind: 'mark' }), campaign_content: may({ kind: 'mark' }) };
export const MARKS = { campaign_source: 'utm_source', campaign_medium: 'utm_medium', campaign: 'utm_campaign', campaign_content: 'utm_content' };

// The records a page or an app may tell (POST /api/measure, `did`): the first property says which one it is.
export const RECORDS = {
  screen: { screen: name('screens') },
  page: { page: { kind: 'page' } },
  control: { control: name('controls') },
  feature: { feature: name('features'), result: one('done', 'cancelled', 'failed'), ms: may(AMOUNT), size: may(AMOUNT), code: may({ kind: 'code' }) },     // size in bytes, or how many
  setting: { setting: name('settings'), value: may({ kind: 'value', of: 'settings', by: 'setting' }) },
  time: { time: name('times'), ms: AMOUNT },
  notification: { notification: name('notifications'), was: one('shown', 'opened') },
  call: { call: one('audio', 'video'), ms: AMOUNT, quality: one('good', 'fair', 'poor', 'unknown'), ended: one('left', 'over', 'lost', 'failed'), people: may({ kind: 'number' }), why: may(WHY) },
  step: { step: one('welcome', 'connect', 'new_silicon', 'first_chat') },
  broke: { broke: one('error', 'crash'), place: { kind: 'place' }, build: may({ kind: 'build' }) },
};
// A silicon's turn, in numbers. `alone`: nobody had written; it began by itself.
export const TURN = {
  way: one('chat', 'group', 'call', 'alone'), whose: one('own', 'organization', 'shared'), outcome: one('answered', 'stopped', 'failed', 'silent'), reason: may(REASON),
  provider: PROVIDER, model: { kind: 'model' }, first_ms: may(AMOUNT), ms: AMOUNT, tools: { kind: 'number' },
};
const packed = (of, most) => may({ kind: 'records', of, most });

// What goes with every event about an account. measure.js fills these in; nobody hands them over.
export const ALWAYS = {
  platform: PLATFORM,
  version: { kind: 'version', may: true },                  // left out on the web
  account: one('individual', 'work', 'guest'),
  org: { kind: 'uuid', may: true },                         // for work accounts
  who: one('person', 'team'),
  on_day: { kind: 'number' },                               // days since 1 January 1970, where they are
  list: { kind: 'number' },
};

export const EVENTS = {
  signed_in: {
    about: 'A new sign-in ended well. Signing in again on the same device says nothing.',
    asks: 'Who arrives, and through which door?',
    props: { visit: one('first', 'again'), counted: one('start', 'later'), door: DOOR, ...Object.fromEntries(Object.entries(CAME).map(([k, v]) => [k, may(v)])) },
  },
  setup_step_seen: {
    about: 'A step of setting up is on screen for the first time. Never after the first answer.',
    asks: 'Where do people stop who never get an answer?',
    props: { step: one('welcome', 'connect', 'new_silicon', 'first_chat') },
    once: 'ever', by: ['step'], window: true,
  },
  ai_account_tried: {
    about: 'Signing in to an AI account ended, or nothing came for 30 minutes.',
    asks: 'Does connecting work, for each provider?',
    props: { outcome: one('connected', 'failed', 'left'), provider: PROVIDER },
  },
  silicon_started: {
    about: 'A new silicon’s first start ended. Later updates of it say nothing.',
    asks: 'Does making one work, and how long do people wait?',
    props: { outcome: one('running', 'failed'), stage: one('account', 'files', 'check', 'apps', 'start'), source: one('form', 'request', 'adopted'), took: TOOK },
    when: { stage: { outcome: ['failed'] } },
  },
  silicon_talked: {
    about: 'The first time in a day that a silicon answered them.',
    asks: 'The one number: who stays, who leaves?',
    props: { way: one('chat', 'group', 'call'), whose: one('own', 'organization', 'shared') },
    once: 'day', by: ['way'],
  },
  answer_failed: {
    about: 'They wrote and no answer came.',
    asks: 'Do people leave after this? Who needs help today?',
    props: { reason: REASON, provider: PROVIDER },
    once: 'hour', by: ['reason'],
  },
  beetle_opened: {
    about: 'The first time in a day that Beetle is in front of them.',
    asks: 'Who comes and doesn’t talk? Which versions are in use, and where?',
    props: { notices: one('on', 'off', 'unknown') },
    once: 'day', by: ['platform'], place: true,
  },
  features_used: {
    about: 'Once a week, for accounts that opened Beetle in it.',
    asks: 'What do people who stay use, and what does nobody find?',
    props: { features: { kind: 'features' } },
    once: 'week', by: [],
  },
  call_ended: {
    about: 'A call they made or were rung for is over, as Silicon Ring has it.',
    asks: 'Do calls reach people, and do they last?',
    props: {
      how: one('answered', 'missed', 'declined', 'unanswered'), whom: one('silicon', 'people', 'both'),
      minutes: one('0', '1_5', '6_20', '21_up'), seconds: may(AMOUNT), call: may(one('audio', 'video')),
    },
  },
  invite_made: {
    about: 'They shared a silicon, a group or an organization.',
    asks: 'Is it worth telling someone?',
    props: { what: WHAT },
    once: 'day', by: ['what'],
  },
  invite_accepted: {
    about: 'Someone took up such an invitation.',
    asks: 'Do invitations work?',
    props: { what: WHAT },
  },
  organization_made: {
    about: 'An organization came into being in Beetle.',
    asks: 'When did an organization’s path begin?',
    props: {},
  },
  organization_changed: {
    about: 'Something changed in an organization, by this account.',
    asks: 'Do organizations set themselves up, and who does it?',
    props: {
      what: one('member_invited', 'member_joined', 'member_left', 'member_removed', 'role_changed', 'team_made', 'team_changed', 'team_removed', 'silicon_shared', 'right_changed', 'home_connected', 'setting_changed'),
      role: may(one('owner', 'admin', 'team_admin', 'member')),
    },
  },
  app_broke: {
    about: 'An app or page hit an error nobody caught, or ended badly last time.',
    asks: 'Which release breaks, and where?',
    props: { kind: one('error', 'crash'), place: { kind: 'place' }, build: { kind: 'build', may: true } },
    once: 'day', by: ['place', 'platform'], window: true,
  },
  session_ended: {
    about: 'They used Beetle for a while, and then not for half an hour. All of it in one: which screens in which order, which controls how often, which features with what result, how fast it was.',
    asks: 'What do people use, what do they look for and not find, where do they stop, and is it fast enough?',
    props: {
      session: { kind: 'uuid' }, ...DEVICE, seconds: AMOUNT, screens: { kind: 'names', of: 'screens', most: 100, may: true }, pages: { kind: 'pages', most: 50, may: true }, controls: { kind: 'tally', of: 'controls', may: true },
      uses: packed(RECORDS.feature, 200), settings: packed(RECORDS.setting, 50), times: packed(RECORDS.time, 100), notices: packed(RECORDS.notification, 100), calls: packed(RECORDS.call, 20),
    },
    window: true, place: true,
  },
  turns_ended: {
    about: 'The turns of silicons for this account in an hour, each as numbers.',
    asks: 'How fast and how good are answers, by model and provider? What do silicons do by themselves?',
    props: { turns: { kind: 'records', of: TURN, most: 50 } },
  },
  site_visited: {
    visitor: true,
    about: 'Somebody who is not signed in was on our site. One for a visit, with the pages in their order.',
    asks: 'Where do people come from, what do they read, and which of it brings people who stay?',
    props: { session: { kind: 'uuid' }, visit: one('first', 'again'), ...DEVICE, ...CAME, seconds: AMOUNT, pages: { kind: 'pages', most: 50 }, controls: { kind: 'tally', of: 'controls', may: true } },
    window: true, place: true,
  },

  sign_in_steps: {
    sum: true,
    about: 'Sign-ins, before we know whose they are.',
    asks: 'Do people who begin also arrive?',
    props: { step: one('started', 'finished', 'refused', 'expired', 'failed'), platform: PLATFORM, door: DOOR },
  },
  answers: {
    sum: true,
    about: 'Every answer a silicon gave or failed to give.',
    asks: 'Is the heart of Beetle healthy and fast?',
    props: { outcome: one('answered', 'stopped', 'failed', 'silent'), reason: REASON, provider: PROVIDER, took: TOOK },
    when: { reason: { outcome: ['failed', 'silent'] } },
  },
  requests: {
    sum: true,
    about: 'What Beetle’s server was asked. The route and the code only for a broken or slow one.',
    asks: 'Does a release make Beetle slower or break something?',
    props: { result: one('ok', 'refused', 'broken'), route: { kind: 'route' }, code: { kind: 'code', may: true }, speed: one('quick', 'slow', 'very_slow'), build: { kind: 'build' } },
  },
};
