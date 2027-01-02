// A file in a group's history, for somebody who came in after it was sent.
//
// A file is the sender's, in their Briefcase, and sending it lets in those who are in the chat then. Somebody who
// joins later reads the whole history, and Briefcase would refuse them every file in it. So when one is opened and
// refused, the sender's own sign-in lets that one person in to that one file, after all of this is true now:
//
//   - Silicon DM shows them the message, with their own sign-in, and they are a member of the group: not somebody
//     invited, taken out, or only the custodian of a silicon that is in it
//   - the message is still there, and it is one Beetle sent with this file (media.js, `uploadsOf`)
//   - its sender still shares the file: they haven't deleted it, taken it back from everyone, or taken it from them
//
// The sender needn't be there: being signed in to Beetle is enough. When they aren't, the file stays closed and the
// chat says why, and it opens the next time it is asked for once they are. Files are never copied or made public.
import crypto from 'node:crypto';
import * as auth from './auth.js';
import * as briefcase from './briefcase.js';
import * as dm from './dm.js';
import { HttpError } from './util.js';

const REFUSED = [403, 404];
const same = (a, b) => !!a && !!b && ((!!a.uuid && a.uuid === b.uuid) || (!!a.id && a.id === b.id));

// What the chat shows in the file's place. `who`: the sender, as the chat names them.
const WHY = {
  file_gone: () => ['This file was deleted.'],
  file_closed: (who) => [`${who} doesn’t share this file any more.`],
  sender_away: (who) => [`${who} sent this before you joined.`, `It opens once ${who} is signed in to Beetle again.`],
  share_pending: () => ['This file waits for you in Briefcase.', 'Accept it there, then open it again.'],
  not_in_chat: () => ['You are not in this group.'],
  file_busy: () => ['This file could not be opened just now.', 'Try again in a moment.'],
};
const why = (code, who = 'The sender') => new HttpError(code === 'file_busy' ? 503 : code === 'file_gone' ? 404 : 403, code, ...WHY[code](who));

// One at a time for each file and person, a few at once for each person: a page full of old pictures asks for all of them.
const going = new Map();
const lines = new Map();                   // who asks -> { free, waiting: [] }
async function inLine(who, fn) {
  const line = lines.get(who) || { free: 4, waiting: [] };
  lines.set(who, line);
  if (line.free) line.free -= 1; else await new Promise((go) => { line.waiting.push(go); });
  try { return await fn(); } finally {
    const next = line.waiting.shift();
    if (next) next(); else { line.free += 1; if (line.free === 4) lines.delete(who); }
  }
}
const no = new Map();                      // "<file>|<who>" -> { at, e }: said again for a moment, without asking everyone again
const AGAIN = 10000;

// `p`: what the file's address carries: { i: its id in Briefcase, g: the group, e: the message }. `read` opens it
// with the one who asks, `uploads` is what Beetle sent with a message. Answers what `read` does.
export async function open(session, p, { read, uploads }) {
  try { return await read(); } catch (e) {
    if (!REFUSED.includes(e.status) || !p.g || !p.e) throw e;
  }
  const name = `${p.i}|${session.account.uuid || session.account.id}`;
  const was = no.get(name);
  if (was && Date.now() - was.at < AGAIN) throw was.e;
  if (!going.has(name)) {
    const letting = inLine(session.account.id, () => letIn(session, p, uploads)).catch((e) => {
      const said = e instanceof HttpError && WHY[e.code] ? e : why('file_busy');
      no.delete(name);
      no.set(name, { at: Date.now(), e: said });
      if (no.size > 2000) no.delete(no.keys().next().value);
      throw said;
    }).finally(() => going.delete(name));
    going.set(name, letting);
  }
  await going.get(name);
  return read();
}

const told = (e) => REFUSED.includes(e.status);
async function letIn(session, p, uploads) {
  const me = session.account;
  const chat = `/groups/${encodeURIComponent(p.g)}`;
  const out = (e) => { throw told(e) ? why('not_in_chat') : e; };
  const [m, c] = await Promise.all([dm.message(session, p.g, p.e).catch(out), dm.request(session, 'GET', chat).catch(out)]);
  if (!(c?.group?.members || []).some((a) => same(a, me) && !a.deleted)) throw why('not_in_chat');
  if (!m || m.deleted_at || !uploads(m).some((f) => f.i === p.i)) throw why('file_gone');
  const sender = m.sender || {};
  const called = sender.display_name || sender.id || 'The sender';

  for (const theirs of auth.signIns().reverse()) {
    if (!same(theirs.account, sender) || !(await briefcase.available(theirs).catch(() => false))) continue;
    let now;
    try { now = await briefcase.access(theirs, p.i); } catch (e) {
      if (e.code === briefcase.NEEDS_SIGN_IN) continue;         // this sign-in of theirs is over: another may not be
      throw told(e) ? why('file_gone') : e;
    }
    const mine = now.shares.find((g) => same(g.who, me));
    if (mine) { if (mine.pending) throw why('share_pending'); return; }
    await stillShared(theirs, p.i, me, now.shares, called);
    const made = await briefcase.share(theirs, p.i, { to: me.id, requestKey: `beetle-late-${crypto.createHash('sha256').update(`${p.i}|${me.id}`).digest('hex').slice(0, 40)}` });
    if (made.pending) throw why('share_pending');
    return;
  }
  throw why('sender_away', called);
}

// Briefcase keeps what was done with a file for a year. Taken back from this person: closed to them. Taken back
// from everyone it was shared with: closed to whoever comes later too. Never shared (they were alone in the group): open.
async function stillShared(theirs, file, me, shares, called) {
  const events = await briefcase.log(theirs, file);
  const given = new Map();
  for (const e of events) if (/^permission\.(expiring_share_)?granted\b/.test(e.action)) given.set(e.metadata?.grant_id, e.metadata?.principal);
  const back = events.filter((e) => /^permission\.(expiring_share_)?revoked\./.test(e.action)).map((e) => given.get(e.metadata?.grant_id));
  if (back.some((who) => same({ uuid: who?.id, id: who?.public_id || who?.id }, me)) || (back.length && !shares.length)) throw why('file_closed', called);
}
export function forgetForTests() { no.clear(); }
