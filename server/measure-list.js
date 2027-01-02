// The list: everything Beetle may count (docs/analytics.md, "The events"). What is not on it is refused, whole, by
// measure.js. Nothing else is in this file.
//
// Each event says when it happens exactly and which question it answers; one that answers none is not counted.
//   props     its properties: each with a kind of value, below. `may`: it can be left out.
//   when      { property: [values] }: the property belongs to these values of another one, and to no other
//   once      said once in a `day`, `week` or `hour` of the account's, or once for `ever`, for each `by`
//   window    it may come from a page or an app (POST /api/measure), not only from the server
//   sum       about nobody: added up, and sent as a sum with `times`
//
// A kind of value is one of a few words, a whole number, or something that stands in our own code and is looked up there.
// There is no kind for free text, and none may be added: test/measure.test.js sees to it.
//
// What an event means never changes under its name: give it a new name, or raise LIST.
export const LIST = 1;

const one = (...words) => ({ kind: 'word', words });
export const KINDS = ['word', 'number', 'uuid', 'version', 'build', 'page', 'route', 'code', 'place', 'features'];

const DOOR = one('home', 'power_users', 'guides', 'blog', 'about', 'all_features', 'get', 'invite', 'app', 'other');
const PLATFORM = one('web', 'ios', 'android', 'macos', 'windows', 'other');
const PROVIDER = { ...one('claude', 'chatgpt', 'antigravity', 'other'), also: { codex: 'chatgpt', agy: 'antigravity' } };     // `also`: what they are called in our code
const REASON = one('signed_out', 'limit', 'error', 'silent');
const TOOK = one('under_5s', 'under_15s', 'under_60s', 'under_5m', 'longer');
const WHAT = one('silicon', 'group', 'organization');

// What goes with every event about an account. measure.js fills these in; nobody hands them over.
export const ALWAYS = {
  platform: PLATFORM,
  version: { kind: 'version', may: true },                  // left out on the web
  account: one('individual', 'work', 'guest'),
  org: { kind: 'uuid', may: true },                         // for work accounts, and guests of an organization
  who: one('person', 'team'),
  on_day: { kind: 'number' },                               // days since 1 January 1970, where they are
  list: { kind: 'number' },
};

export const EVENTS = {
  signed_in: {
    about: 'A new sign-in ended well. Signing in again on the same device says nothing.',
    asks: 'Who arrives, and through which door?',
    props: { visit: one('first', 'again'), door: DOOR },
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
    asks: 'Who comes and doesn’t talk? Which versions are in use?',
    props: { notices: one('on', 'off', 'unknown') },
    once: 'day', by: ['platform'],
  },
  features_used: {
    about: 'Once a week, for accounts that opened Beetle in it.',
    asks: 'What do people who stay use, and what does nobody find?',
    props: { features: { kind: 'features' } },
    once: 'week', by: [],
  },
  call_ended: {
    about: 'A call they made or were rung for is over. Only that it failed may come from a window.',
    asks: 'Do calls reach people, and do they last?',
    props: {
      how: one('answered', 'missed', 'declined', 'unanswered', 'failed'), whom: one('silicon', 'people', 'both'),
      minutes: one('0', '1_5', '6_20', '21_up'), why: one('no_microphone', 'no_connection', 'other'),
    },
    when: { why: { how: ['failed'] } },
    window: { how: ['failed'] },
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
  app_broke: {
    about: 'An app or page hit an error nobody caught, or ended badly last time.',
    asks: 'Which release breaks, and where?',
    props: { kind: one('error', 'crash'), place: { kind: 'place' }, build: { kind: 'build', may: true } },
    once: 'day', by: ['place', 'platform'], window: true,
  },

  site_pages: {
    sum: true,
    about: 'Pages of the site that were served.',
    asks: 'What do people read before they sign in?',
    props: { page: { kind: 'page' }, source: one('search', 'social', 'ai', 'other_site', 'beetle', 'direct') },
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
