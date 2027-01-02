// What the phones of an organization's people are told, each on the account it is for: somebody asks to come in, a silicon is asked
// for, ownership is offered; and, for who asked, that they were let in or got an answer. Only apps that know of it hear it
// (phone.js, tellOf).
//
//   asked             somebody asks to come in by a link: to the organization, or to one silicon
//   let_in            they were
//   silicon_asked     a person asks the organization for a silicon
//   silicon_answered  they got one, or a no
//   owner_offer       one of its owners offers them ownership
import * as may from './may.js';
import * as links from './org-links.js';
import * as orgs from './orgs.js';
import * as phone from './phone.js';
import * as requests from './silicon-requests.js';
import * as social from './social.js';
import { onOffered } from './routes-orgs.js';
import * as auth from './auth.js';

const tell = (carbon, about) => { try { phone.tellOf(carbon, about); } catch (e) { console.error('[beetle] a push about an organization:', e); } };
const nameOf = (spec) => spec.displayName || spec.id;
const isIn = (org) => auth.carbonsSignedIn().filter((id) => orgs.orgOf(id) === org);

links.onAsked((org, asked) => {
  for (const id of isIn(org).filter((x) => links.mayAnswer(x, asked))) tell(id, { what: 'asked', title: `${asked.who.name} wants to join ${orgs.nameOf(org)}`, text: asked.note, open: '/#/org/invites' });
});
links.onAnswered((org, asked, yes, work) => {
  if (yes) tell(asked.who.id, { what: 'let_in', title: `You’re in ${orgs.nameOf(org)}`, text: work ? `Open it with ${work.id}.` : 'Accept the invitation to open it.', open: '/#/accounts/add' });
});
social.onAsked((spec, asked) => {
  for (const id of may.audience(spec, 'guests')) tell(id, { what: 'asked', title: `${asked.who.name} wants to talk to ${nameOf(spec)}`, text: asked.note, open: `/#/s/${spec.handle}/settings/who` });
});
social.onLetIn((spec, who) => tell(who.id, { what: 'let_in', title: `You can talk to ${nameOf(spec)} now`, open: `/#/s/${spec.handle}` }));
requests.onPersonAsks((org, e) => {
  for (const id of may.homeAudience(`org:${org}`, 'settings')) tell(id, { what: 'silicon_asked', title: `${e.by.name} asks for a silicon`, text: [e.wish.name, e.wish.about].filter(Boolean).join(': '), open: '/#/org/silicons' });
});
requests.onAnswered((e) => {
  const made = e.made?.handle;
  tell(e.by.id, { what: 'silicon_answered', title: made ? `${e.wish.name} is ready` : `You didn’t get ${e.wish.name}`, text: made ? '' : e.reason || '', open: made ? `/#/s/${made}` : '/#/' });
});
onOffered((org, uuid, by) => {
  const p = orgs.person(org, uuid);
  if (p) tell(p.id, { what: 'owner_offer', title: `${by.display_name || by.id} offers you ownership of ${orgs.nameOf(org)}`, text: 'You can accept or decline.', open: '/#/org/owners' });
});
