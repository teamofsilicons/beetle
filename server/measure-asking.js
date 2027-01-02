// Asking somebody whether Beetle may count how they use it: the card's words, who has to say yes first, and what their
// answer means (docs/analytics.md, "Asking"). measure.js asks `silence` before anything is said about anybody.
//
//   in the EEA, the UK, Switzerland, and where the country is not known   nothing before a yes
//   anywhere else                                                         from when the card was shown; a no stops and deletes
//
// The list of countries is a setting (BEETLE_ASK_FIRST). A browser that asks not to be tracked (Global Privacy Control, Do
// Not Track) is asked first wherever it is.
//
// Every page and app shows these words and none of its own, so what somebody agreed to is known from the number alone.
import { config } from './config.js';
import * as people from './measure-people.js';
import { countryOf } from './measure-zones.js';

// The words. Changed in what they promise: raise the number. Everyone is then shown the card again, and a yes to the old
// words is none to the new ones. A mere spelling mistake is no such change.
export const WORDS = 1;
const MORE = { text: 'What is counted', link: '/privacy#counting' };
const BODY = 'It shows us what helps and what breaks. Never what you or your silicons write. No adverts, and nothing is sold.';
export const TEXT = {
  // `ask`: nothing is counted before a yes. `tell`: it is counted from now on, unless they say no. Two buttons, equally strong.
  card: {
    ask: { title: 'May Beetle count how you use it?', text: BODY, yes: 'Yes, count', no: 'No, don’t', more: MORE },
    tell: { title: 'Beetle counts how you use it', text: BODY, yes: 'That’s fine', no: 'Don’t count me', more: MORE },
  },
  settings: {
    title: 'Count how I use Beetle', about: 'Screens, features, speed and errors, so we can make it better. Never what you write, your names or your files.', more: MORE,
    organization: 'Your organization turned this off for everyone in it.',
    copy: { title: 'Get a copy', about: 'Everything that was counted about you, as a file.' },
    remove: { title: 'Delete what was counted', about: 'Counting goes on, unless you turn it off.', ask: 'Delete what was counted about you?', yes: 'Delete', done: 'It is being deleted. That can take a few days.' },
    off: 'Beetle no longer counts how you use it. What was there is being deleted.',
  },
};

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
// Their browser asks for it on every page.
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
const answerOf = (account, p) => ({ answer: p?.answer?.answer, words: p?.answer?.words, shown: p?.shown?.words, first: p?.first ?? askedFirst([account.timezone]) });
export function silence(account, p) {
  if (!people.isUuid(account?.uuid) || /^si:/.test(account.id || '')) return 'nobody';
  if (!people.ofAge(account)) return 'age';
  if (people.orgIsOff(people.whose(account).org)) return 'organization';
  return unsaid(answerOf(account, p));
}
export const accountCard = (account, p) => cardFor(answerOf(account, p));
