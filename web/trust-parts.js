// Small things the pages about terms, reports, blocking and one's data share.
import { h } from './ui.js';

// "[terms]" in a text from the server is a link of `links`. An address for emails is shown as such, so it can be written down.
export function linked(text, links = {}) {
  return String(text || '').split(/(\[\w+\])/).map((part) => {
    const key = /^\[(\w+)\]$/.exec(part)?.[1];
    const to = key && links?.[key];
    if (!to) return key || part;
    return /^mailto:/.test(to) ? h('a', { href: to }, to.slice(7).split('?')[0]) : h('a', { href: to, target: '_blank', rel: 'noopener' }, key);
  }).filter((x) => x !== '');
}
// A day as their own language writes it, with the month as a word. '1990-03-04', or '03-04' without a year.
export function longDay(at) {
  const short = /^\d\d-\d\d$/.test(at);
  const day = /^\d{4}-\d\d-\d\d$/.test(at);
  return new Date(short ? `2000-${at}T00:00:00Z` : day ? `${at}T00:00:00Z` : at).toLocaleDateString(undefined, { day: 'numeric', month: 'long', ...(short ? {} : { year: 'numeric' }), ...(short || day ? { timeZone: 'UTC' } : {}) });
}
export const filled = (text, values) => String(text || '').replace(/\{(\w+)\}/g, (all, key) => values[key] ?? all);
// What stands before the first colon is bold.
export const boldStart = (text) => { const at = text.indexOf(':'); return at < 0 ? [text] : [h('b', {}, text.slice(0, at + 1)), text.slice(at + 1)]; };

// ---------- the mark "AI" ----------
// It stands beside the name of a silicon that somebody else made, where one may not know yet what it is (docs/trust.md, "The
// mark AI"): in an organization also on a colleague's. app.js says which are one's own, and which of them one made.
let own = () => false;
let made = () => false;
export const ownIs = (fn, madeIt) => { own = fn; made = madeIt; };
// `of`: for another account of this browser than the page's own.
export const isOwn = (id, of = '') => own(String(id || ''), of);
export const needsMark = (id, of = '') => /^si:/.test(String(id || '')) && !made(String(id || ''), of);
export const aiMark = (id, of = '') => (needsMark(id, of) ? [' ', h('span', { class: 'ai-mark' }, 'AI')] : null);
