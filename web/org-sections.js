// The sections of Settings that are an organization's, by what somebody may do in it (`can` of /api/me). They have addresses of
// their own, #/org/<section>, and stand in one group that has the organization's name (hub.js, hub-sections.js).
import { overviewPage, rightsPage, siliconsPage } from './org-pages.js';

const SECTION = (id, label, icon, words, more) => ({ id: id ? `org-${id}` : 'org', go: id ? `#/org/${id}` : '#/org', group: 'org', label, icon, words, ...more });
const inOrg = (ctx) => !!ctx.me.org;
export const ORG_SECTIONS = [
  SECTION('', 'Overview', 'buildings', 'organization dashboard', { has: inOrg, page: overviewPage }),
  SECTION('silicons', 'Silicons', 'sparkle', 'agents ais who can use make ask bring', { has: inOrg, page: siliconsPage }),
  SECTION('home', 'Home and usage', 'house-simple', 'rights who can see limits model accounts make silicons', { has: (ctx) => inOrg(ctx) && ctx.me.can.settings, page: rightsPage }),
];
export const sectionAt = (part) => { const id = part ? `org-${part}` : 'org'; return ORG_SECTIONS.some((s) => s.id === id) ? id : 'org'; };
