// Asking somebody whether Beetle may count how they use it: the cards' words, who has to say yes first, and what their
// answer means (docs/analytics.md, "Asking"). measure.js asks `silence` before anything is said about anybody.
//
//   in the EEA, the UK, Switzerland, India, and where it is not known     nothing before a yes
//   anywhere else                                                         from when the card was shown; a no stops and deletes
//
// The list of countries is a setting (BEETLE_ASK_FIRST). A browser that asks not to be tracked (Global Privacy Control, Do
// Not Track) is asked first in Beetle, wherever it is. On our site that is a no, and there is no card (measure-window.js).
//
// Beetle and our site have words of their own: a yes to the one is none to the other. Every page and app shows these words
// and none of its own, so what somebody agreed to is known from the number alone. They come from docs/sensitive-words.md.
import { config } from './config.js';
import * as people from './measure-people.js';
import { countryOf } from './measure-zones.js';

// The words. Changed in what they promise: raise the number. Everyone is then shown the card again, and a yes to the old
// words is none to the new ones. A mere spelling mistake is no such change.
export const WORDS = 1;
const more = (text) => ({ text, link: '/privacy#counting' });
const OFF = 'It’s off. We’re deleting what we had.';
const BEETLE = 'Beetle tells us how you use it: which parts, on what device, and what breaks. Never what’s in your chats, calls or files.';
const SITE = 'we see which pages you read, how you found us and on what device. A cookie of ours remembers this browser for a year.';
// `ask`: nothing is counted before a yes. `tell`: it is counted from now on, unless they say no. Two buttons, equally strong.
// `spoken`: what a screen reader says for the buttons and the link, beginning with what is on them. `said`: the line that
// takes the card's place for a moment after an answer.
const card = (title, text, no, yes, link, what, said) => ({ title, text, yes, no, more: more(link), spoken: { yes: `${yes}, share how I use ${what}`, no: `${no}, don’t share how I use ${what}`, more: `${link}, on our privacy page` }, said });
export const TEXT = {
  card: {
    ask: card('Help us make Beetle better?', `With your OK, ${BEETLE} You can change your mind any time in Settings.`, 'No thanks', 'Yes, that’s OK', 'What we’d see', 'Beetle',
      { yes: 'Thank you. You can turn it off any time in Settings.', no: 'OK, it stays off. We won’t ask again.' }),
    tell: card('Using Beetle helps improve it', `${BEETLE} Turn it off here, or any time in Settings.`, 'Turn it off', 'Keep it on', 'What we see', 'Beetle',
      { yes: 'Thank you. You can turn it off any time in Settings.', no: OFF }),
  },
  // Our site. Its answer is kept in one browser for a year, so it doesn't say "we won't ask again".
  site: {
    ask: card('Help us make this site better?', `With your OK, ${SITE} You can change your mind at the foot of any page.`, 'No thanks', 'Yes, that’s OK', 'What we’d see', 'this site',
      { yes: 'Thank you. You can change your mind at the foot of any page.', no: 'OK, it stays off.' }),
    tell: card('Your visit helps us improve this site', `W${SITE.slice(1)} Turn it off here, or at the foot of any page.`, 'Turn it off', 'Keep it on', 'What we see', 'this site',
      { yes: 'Thank you. You can turn it off at the foot of any page.', no: OFF }),
  },
  // At the foot of every page of the site: it opens the card again, with how it stands above the buttons.
  choices: { title: 'Privacy choices', on: 'It’s on in this browser.', off: 'It’s off in this browser.', browser: 'We look at which pages people read, to improve this site. Your browser asks sites not to, so it’s off here.', close: 'Close' },
  settings: {
    title: 'Share how I use Beetle', about: 'Which parts, on what device, and what breaks, so we know what to fix. Never what’s in your chats, calls or files.', more: more('What we see'),
    organization: 'Your organization turned this off for everyone.',
    copy: { title: 'Get a copy', about: 'Everything we have about how you use Beetle, as a file.' },
    remove: { title: 'Delete what we have', about: 'It starts over after that. To stop it, turn it off above.', ask: 'Delete what we have about how you use Beetle?', yes: 'Delete it', no: 'Keep it', done: 'We’re deleting it. That can take a few days.' },
    on: 'Thank you.', off: OFF,
  },
  // For an organization's owner, among its settings: a switch for everyone in it. Off holds for all; on leaves it to each of them.
  organization: {
    title: 'Let people here share how they use Beetle', about: 'Which parts, on what device, and what breaks, so we know what to fix. Never what’s in chats, calls or files. It’s for Beetle’s team, and separate from your Activity page. Everyone can turn it off for themself.', more: more('What we see'),
    on: 'Thank you. It’s up to each person again.', off: 'It’s off for everyone here. We’re deleting what we had.',
  },
  // After `settings.about`, for a work account. Never "your organization doesn't see it": not this, but its owners and admins have
  // a page of their own that says when and on what each person uses Beetle there (org-activity.js), whatever this switch says.
  atWork: 'This is for Beetle’s team. What {organization}’s admins see is separate, and this switch doesn’t change it.',
  // Below `remove` while the switch is off. Something can still be there, when somebody came to a country that asks first.
  removeWhileOff: 'It’s off, so nothing new is added.',
  // When there is no copy: one was made within the hour, it can't be made now, or a browser we have nothing from.
  copy: { often: 'You had a copy less than an hour ago. Please try again a little later.', notNow: 'We can’t make your copy right now. Please try again later.', nothing: 'We have nothing from this browser.' },
};
// The words of one card. `some`: something was counted before, so a no does not only leave it off.
export const words = (where, which, some) => { const c = TEXT[where][which]; return some ? { ...c, said: { ...c.said, no: OFF } } : c; };
// `org`: the name of the organization, for somebody who works in one.
export const settings = (on, org = null) => ({ ...TEXT.settings, ...(org && { about: `${TEXT.settings.about} ${TEXT.atWork.replace('{organization}', () => org)}` }), ...(!on && { remove: { ...TEXT.settings.remove, about: TEXT.removeWhileOff } }) });

// ---------- who has to say yes first ----------

// The EU, Iceland, Liechtenstein and Norway, with the parts of France and Finland that have letters of their own.
const EEA = 'AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE IS LI NO GP MQ GF RE YT MF AX'.split(' ');
// A list that can't be read means everybody.
export function countriesOf(text) {
  const out = new Set();
  for (const word of String(text).toUpperCase().split(/[\s,]+/).filter(Boolean)) {
    if (word === 'EEA') for (const c of EEA) out.add(c); else if (/^[A-Z]{2}$/.test(word)) out.add(word); else { out.all = true; if (word !== 'ALL') console.error('[beetle] BEETLE_ASK_FIRST can’t be read: two letters for each country, EEA or ALL. Everybody is asked first.'); }
  }
  return out;
}
let first = countriesOf(config.posthog.askFirst);
export function setAskFirst(text) { first = countriesOf(text); }
// Their browser asks every site not to track them.
export const wantsNone = (req) => req?.headers?.['sec-gpc'] === '1' || req?.headers?.dnt === '1';
// From the time zones at hand: the device's own and the one set at Silicon Accounts. One that has to be asked is enough.
export function askedFirst(zones, req = null) {
  if (wantsNone(req)) return true;
  const countries = zones.map(countryOf).filter(Boolean);
  return first.all || !countries.length || countries.some((c) => first.has(c));
}

// ---------- what an answer means ----------

// Why nothing may be said about somebody, or null. `s` is what is known of their answer: { answer, words, shown, first }.
export function unsaid(s) {
  if (s.answer === 'no') return 'no';
  if (s.answer === 'yes' && s.words === WORDS) return null;
  if (s.first !== false) return 'not_asked';
  return s.shown === WORDS ? null : 'not_shown';
}
// Which card to show them: 'ask', 'tell', or none. Who said no to older words is not asked again.
export const cardFor = (s) => (s.answer === 'no' || (s.answer === 'yes' && s.words === WORDS) ? null : s.first !== false ? 'ask' : 'tell');

// The same for an account. What their last page or app said about where they are holds (people: `first`), else the zone
// they set at Silicon Accounts.
export const firstOf = (account, p) => p?.first ?? askedFirst([account.timezone]);
const answerOf = (account, p) => ({ answer: p?.answer?.answer, words: p?.answer?.words, shown: p?.shown?.words, first: firstOf(account, p) });
export function silence(account, p) {
  if (!people.isUuid(account?.uuid) || /^si:/.test(account.id || '')) return 'nobody';
  if (!people.ofAge(account)) return 'age';
  if (people.orgIsOff(people.whose(account).org)) return 'organization';
  return unsaid(answerOf(account, p));
}
// The card that asks waits until a silicon has answered them once (people: `answered`): not one more question before they
// know what Beetle is. The one that tells is there from the start.
export function accountCard(account, p) {
  const which = cardFor(answerOf(account, p));
  return which === 'ask' && !p?.answered ? null : which;
}
