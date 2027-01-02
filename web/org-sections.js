// The sections of Settings that are an organization's, by what somebody may do in it (`can` of /api/me). They have addresses of
// their own, #/org/<section>, and stand in one group that has the organization's name (hub.js, hub-sections.js).
import { overviewPage, rightsPage, siliconsPage } from './org-pages.js';
import { guestsPage, invitesPage, leavePage, ownersPage, profilePage, securityPage } from './org-admin.js';
import { activityPage } from './org-activity.js';
import { membersPage } from './org-people.js';
import { teamsPage } from './org-teams.js';
import { known } from './org-data.js';

const SECTION = (id, label, icon, words, more) => ({ id: id ? `org-${id}` : 'org', go: id ? `#/org/${id}` : '#/org', group: 'org', label, icon, words, ...more });
const inOrg = (ctx) => !!ctx.me.org;
const when = (right, ok = (v) => !!v) => (ctx) => inOrg(ctx) && ok(ctx.me.can[right]);
export const ORG_SECTIONS = [
  SECTION('', 'Overview', 'buildings', 'organization dashboard', { has: inOrg, page: overviewPage }),
  SECTION('profile', 'Profile', 'identification-card', 'name photo picture logo id', { has: inOrg, page: profilePage }),
  SECTION('members', 'Members', 'users', 'people person role admin owner handle remove', { has: inOrg, page: membersPage }),
  SECTION('teams', 'Teams', 'users-three', 'group groups department', { has: inOrg, page: teamsPage }),
  SECTION('invites', 'Invitations and links', 'envelope-simple', 'invite add people join link qr code email', { has: when('invite'), page: invitesPage }),
  SECTION('silicons', 'Silicons', 'sparkle', 'agents ais who can use make ask bring', { has: inOrg, page: siliconsPage }),
  SECTION('home', 'Home and usage', 'house-simple', 'rights who can see limits model accounts make silicons', { has: when('settings'), page: rightsPage }),
  SECTION('guests', 'Guests', 'user-plus', 'outside visitor outsiders', { has: when('settings'), page: guestsPage }),
  SECTION('activity', 'Activity', 'chart-bar', 'usage log history who when messages calls download csv', { has: when('activity', (v) => v === 'all' || v === 'teams'), page: activityPage }),
  SECTION('security', 'Security', 'shield-check', 'sign out signed in devices sessions', { has: when('security'), page: securityPage }),
  SECTION('owners', 'Ownership', 'crown-simple', 'owner vote step down hand over', { has: (ctx) => inOrg(ctx) && (ctx.me.can.owners || !!known('/api/org/owners')?.offers?.some((o) => o.mine)), page: ownersPage }),
  SECTION('leave', 'Leave', 'sign-out', 'quit go exit', { has: inOrg, page: leavePage }),
];
export const sectionAt = (part) => { const id = part ? `org-${part}` : 'org'; return ORG_SECTIONS.some((s) => s.id === id) ? id : 'org'; };
