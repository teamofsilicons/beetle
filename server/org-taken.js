// A silicon of an organization isn't for somebody any more: an admin chose others, their role or a team changed, here or at Silicon
// Organizations, or a guest was taken out. Whatever the change, it is found here in one way: who could use what is remembered for
// everybody signed in, and looked at again after each change. For who lost a silicon, at that moment:
//
//   its chat leaves their list on every device (`rail.gone`), and what a page listens to about it closes
//   a call with it ends
//   what it does on their phone or computer stops, and what it waits for there is answered with a no (phone.js, onAccess)
//
// Who gets one sees it come into their list as quickly. So does a guest who is let in to a silicon, or taken out of it, whoever it
// belongs to.
import * as auth from './auth.js';
import * as feed from './feed.js';
import { isOrg, orgIn, why } from './may.js';
import * as orgs from './orgs.js';
import * as people from './people.js';
import * as phone from './phone.js';
import * as rail from './rail.js';
import * as ringing from './ringing.js';
import * as silicons from './silicons.js';
import * as social from './social.js';

const had = new Map();                     // carbon id -> Map(handle -> the silicon's record), as they could use them when last looked at
const SOON = 20;                           // several changes of one step are looked at together

const specsOf = (org) => silicons.all().filter((s) => orgIn(s.owner) === org);
const signedIn = (org) => auth.carbonsSignedIn().filter((id) => orgs.orgOf(id) === org);

function look(carbon, specs) {
  const now = new Map(specs.filter((s) => why({ id: carbon }, s)).map((s) => [s.handle, s]));
  const was = had.get(carbon);
  had.set(carbon, now);
  if (!was) return;
  const lost = [...was.values()].filter((s) => !now.has(s.handle));
  if (lost.length || [...now.keys()].some((h) => !was.has(h))) rail.changed(carbon);
  for (const s of lost) gone(carbon, s);
}
function gone(carbon, spec) {
  for (const o of [...open]) if (o.carbon === carbon && o.handle === spec.handle) o.res.end();
  ringing.hangUp(carbon, (call) => !call.group && call.with.id === spec.id).catch((e) => console.error('[beetle] a call with a silicon taken back went on:', e.message));
  phone.lost(carbon);
}

const due = new Map();                     // org -> the timer that looks
function soon(org) {
  if (!org || due.has(org)) return;
  due.set(org, setTimeout(() => {
    due.delete(org);
    const specs = specsOf(org);
    for (const carbon of signedIn(org)) { try { look(carbon, specs); } catch (e) { console.error('[beetle] who can use what:', e); } }
  }, SOON));
  due.get(org).unref();
}
orgs.watch(({ org, change }) => { if (['known', 'standing', 'silicons', 'settings', 'teams', 'members'].includes(change)) soon(org); });
// A page opened by somebody who wasn't looked at yet: what they have now is what they may lose.
feed.onComing((carbon) => { const org = orgs.orgOf(carbon); if (org && !had.has(carbon)) soon(org); });
social.onGuestIn((spec, carbon) => rail.changed(carbon));
social.onGuestOut((spec, carbon) => { if (why({ id: carbon }, spec)) return; rail.changed(carbon); if (isOrg(spec.owner)) gone(carbon, spec); });
people.watch(({ was, id }) => { if (had.has(was)) { had.set(id, had.get(was)); had.delete(was); } });
auth.onEnd(({ account }) => { if (account?.id && !auth.carbonsSignedIn().includes(account.id)) had.delete(account.id); });

// What a page listens to about one silicon, for as long as they may use it.
const open = new Set();                    // { carbon, handle, res }
export function during(session, spec, res) {
  if (!isOrg(spec.owner)) return;
  const o = { carbon: session.account.id, handle: spec.handle, res };
  open.add(o);
  res.on('close', () => open.delete(o));
}

// As Beetle starts: what everybody signed in can use now.
export function begin() { for (const org of new Set(auth.carbonsSignedIn().map(orgs.orgOf).filter(Boolean))) soon(org); }
