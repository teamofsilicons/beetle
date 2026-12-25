// The carbon's contacts. Silicon DM keeps them (and every other DM client shows the same ones); here
// they are read now and then and kept, so that a chat, a mention and a new message can be looked up
// in them without waiting. What Beetle does with them:
//   - someone in them is called what the carbon saved them as, everywhere;
//   - someone who is not, and writes for the first time, waits in Requests (rail.js).
// Contacts that could not be read say nothing about anyone: `readable` is false until they were.
import * as dm from './dm.js';
import { HttpError, bad, id, notFound, realPhoto } from './util.js';

const TTL = 60000;
const RETRY = 30000;
const PAGE = 200;
const MOST = 5000;
const ID = /^(c|si):[a-z0-9][a-z0-9_.-]{0,62}$/;

const books = new Map();                  // carbon id -> { at, failedAt, list, byId, byUuid, reading }
const bookOf = (session) => books.get(session?.account?.id) || null;

function contactOf(c) {
  const a = c?.account || {};
  if (!a.id) return null;
  const name = String(c.name || '').trim();
  return {
    id: a.id, uuid: a.uuid || c.uuid || null, name: name || a.display_name || a.id,
    pfp: /^https?:\/\//.test(a.pfp_url || '') ? realPhoto(a.pfp_url) : null,
    kind: a.kind || (/^si:/.test(a.id) ? 'silicon' : 'carbon'), blocked: !!c.blocked,
  };
}
function keep(book, list) {
  Object.assign(book, { at: Date.now(), failedAt: 0, list, byId: new Map(list.map((c) => [c.id, c])), byUuid: new Map(list.filter((c) => c.uuid).map((c) => [c.uuid, c])) });
}

const watchers = new Set();
// fn(carbon) when their contacts are not what they were.
export function watch(fn) { watchers.add(fn); return () => watchers.delete(fn); }
const changed = (carbon) => { for (const fn of watchers) { try { fn(carbon); } catch { /* one listener's trouble */ } } };

// Reads them when the kept ones are over a minute old. Never fails: what was kept stays.
export async function read(session, { fresh = false } = {}) {
  const carbon = session.account.id;
  let book = books.get(carbon);
  if (!book) { book = { at: 0, failedAt: 0, list: [], byId: new Map(), byUuid: new Map(), reading: null }; books.set(carbon, book); }
  if (book.reading) return book.reading;
  if (!fresh && (Date.now() - book.at < TTL || Date.now() - book.failedAt < RETRY)) return book;
  book.reading = (async () => {
    try {
      const list = [];
      for (let offset = 0; offset < MOST; offset += PAGE) {
        const got = await dm.contacts(session, offset, PAGE);
        if (!Array.isArray(got?.items)) throw new Error('Silicon DM did not answer with contacts.');
        list.push(...got.items.map(contactOf).filter(Boolean));
        if (got.items.length < PAGE || list.length >= Number(got.total)) break;
      }
      const same = book.at && JSON.stringify(list) === JSON.stringify(book.list);
      keep(book, list);
      if (!same) changed(carbon);
    } catch { book.failedAt = Date.now(); } finally { book.reading = null; }
    return book;
  })();
  return book.reading;
}

// Whether they could be read at all, by this Beetle since it started.
export const readable = (session) => !!bookOf(session)?.at;
// The contact an account is saved as, or null.
export function saved(session, account) {
  const book = bookOf(session);
  if (!book || !account) return null;
  return (account.uuid && book.byUuid.get(account.uuid)) || (account.id && book.byId.get(account.id)) || null;
}
// What the carbon calls them, or '' when they are not saved.
export const nameOf = (session, account) => saved(session, account)?.name || '';
export const list = (session) => bookOf(session)?.list || [];

const needId = (v) => {
  const who = String(v || '').trim().toLowerCase();
  if (!ID.test(who)) throw bad('Who? Give their id.', 'An id looks like c:ana for a person or si:scout for a silicon.');
  return who;
};
const cleanName = (v) => String(v || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 120);

// Saves someone under a name (their own when none is given), or gives a saved one another name.
export async function save(session, { id: who, name } = {}) {
  who = needId(who);
  if (who === session.account.id) throw bad('That is you.');
  await read(session);
  const has = saved(session, { id: who });
  let called = cleanName(name);
  if (has) {
    if (!called || called === has.name) return { contact: has };
    // DM replaces a contact whole, so the rest of what it holds is sent back with the new name.
    const { note, trust, photo_id, email, phone, birthday_month, birthday_day, birthday_year } = await dm.request(session, 'GET', `/contacts/${encodeURIComponent(has.uuid || who)}`);
    await dm.request(session, 'PUT', `/contacts/${encodeURIComponent(has.uuid || who)}`, { type: 'contact.update', data: { id: who, name: called, note: note || '', ...(trust > 0 ? { trust } : {}), photo_id: photo_id || null, email: email || '', phone: phone || '', birthday_month: birthday_month ?? null, birthday_day: birthday_day ?? null, birthday_year: birthday_year ?? null } });
  } else {
    if (!called) called = cleanName((await dm.request(session, 'GET', `/people/lookup?q=${encodeURIComponent(who)}`).catch((e) => { if (e.status === 404) throw notFound(`Nobody has the id ${who}.`); throw e; }))?.display_name) || who;
    await dm.saveContact(session, { id: who, name: called, note: '', trust: 1 }, `beetle-contact-${id(10)}`);
  }
  await read(session, { fresh: true });
  const contact = saved(session, { id: who });
  if (!contact) throw new HttpError(502, 'not_saved', 'Silicon DM did not keep that contact. Try again.');
  return { contact };
}

export async function forget(session, who) {
  who = needId(who);
  await read(session);
  const has = saved(session, { id: who });
  if (!has) return { ok: true };
  try { await dm.forgetContact(session, has.uuid || who); } catch (e) { if (e.status !== 404) throw e; }
  await read(session, { fresh: true });
  return { ok: true };
}
