// What the open pages and apps of an organization's people hear of it, as it happens: that something of it is different (they read
// that page again), and that they themselves are (their role, their rights, how loud the account is). Nothing of what changed is in
// the event, so nobody learns more by it than by asking. Apps from before organizations hear none of this.
//
//   { type: 'org', change: 'profile' | 'members' | 'teams' | 'invites' | 'silicons' | 'settings' | 'owners' }
//                                         `silicons` also when somebody asks to talk to one of theirs, or a guest comes or goes,
//                                         to whoever may let guests in: that is an individual too
//   { type: 'accounts' }                  read /api/device/accounts again: a role, an organization's name, an invitation.
//                                         Also when somebody who asked to come in wasn't let in: a page that waits looks again
//   { type: 'me' }                        read /api/me again
//   { type: 'notify', mute, quiet }       how loud it is, changed here or on another of their devices
import * as auth from './auth.js';
import * as feed from './feed.js';
import * as may from './may.js';
import * as links from './org-links.js';
import * as notify from './notify.js';
import * as orgs from './orgs.js';
import * as people from './people.js';
import * as social from './social.js';

const CHANGES = new Set(['profile', 'members', 'teams', 'invites', 'silicons', 'settings', 'owners']);
// What somebody may do comes from these, so with them /api/me can be another one.
const MINE = new Set(['profile', 'settings']);

orgs.watch(({ org, change, uuid }) => {
  if (change === 'mine') { for (const carbon of new Set(auth.signIns().filter((s) => s.account.uuid === uuid).map((s) => s.account.id))) feed.tellAccounts(carbon); return; }
  if (change === 'standing') { const p = orgs.person(org, uuid); if (p) { feed.tellNew(p.id, { type: 'me' }); feed.tellAccounts(p.id); } return; }
  if (!CHANGES.has(change)) return;
  for (const carbon of feed.openOf((id) => orgs.orgOf(id) === org)) {
    feed.tellNew(carbon, { type: 'org', change });
    if (MINE.has(change)) feed.tellNew(carbon, { type: 'me' });
  }
  // Its name and its picture are in the list of accounts, also where another one is in use.
  if (change === 'profile') for (const carbon of feed.withStreams((id) => orgs.orgOf(id) === org)) feed.tellAccounts(carbon);
});
social.onGuests((spec) => { for (const id of may.audience(spec, 'guests')) feed.tellNew(id, { type: 'org', change: 'silicons' }); });
links.onAnswered((org, asked, yes) => { if (!yes) feed.tellAccounts(asked.who.id); });
social.onNotLetIn((spec, who) => feed.tellAccounts(who.id));
people.watch(({ id }) => feed.tellNew(id, { type: 'me' }));
notify.watch((carbon) => { feed.resettle(carbon); feed.tellNew(carbon, { type: 'notify', ...notify.get(carbon) }); });
// Silicon Accounts ended a work account's sign-in: it may be that they were taken out. Whoever sees everybody looks again.
auth.onEnd(({ account, why }) => { const org = why === 'ended' && orgs.orgOf(account?.id); if (org) orgs.changed(org, 'members'); });
