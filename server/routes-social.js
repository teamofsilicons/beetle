// People, groups, sharing a silicon and invites. `on` is index.js's route table; a handler gets
// { req, res, params, query, body, session, origin }. The messages of a chat (/api/chats/:cid/chat,
// /chat/upload, /events) are routes-chat.js's; a group's settings are routes-groups.js's.
import * as contacts from './contacts.js';
import * as finding from './finding.js';
import { isOrg } from './may.js';
import * as silicons from './silicons.js';
import * as social from './social.js';
import * as rail from './rail.js';
import * as dm from './dm.js';
import { bad, decoded } from './util.js';

const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

export default function register(on) {
  // ---------- chats with people ----------
  // Every DM conversation of the carbon's, as before the list of chats (rail.js) took over. Kept for older pages.
  on('GET', '/api/inbox', ({ session }) => social.inbox(session));
  // A chat made here goes straight into the carbon's list.
  on('POST', '/api/chats', async ({ session, body }) => {
    const made = await social.startChat(session, body);
    await rail.add(session, made.id, made).catch(() => {});
    return social.chatOf(made, session);
  });
  // Invitations waiting for the carbon on Silicon DM: kind is "group", "chat" or "request", answer is accept or
  // decline. A chat they accept goes into their list. A request accepted from someone who is not in
  // the carbon's contacts answers with `contact`, who may be saved now (POST /api/contacts).
  on('POST', '/api/chat-invitations/:kind/:id/:answer', async ({ session, params }) => {
    if (!['accept', 'decline'].includes(params.answer)) throw bad('Answer with accept or decline.');
    // A chat that waits in Requests is named by its conversation, one Silicon DM holds back by a uuid.
    if (params.kind === 'request' && !UUID.test(decoded(params.id))) return rail.answerRequest(session, decoded(params.id), params.answer === 'accept');
    const asked = rail.invitationOf(session, params.kind, decoded(params.id));
    const answered = await social.answerInvitation(session, params.kind, decoded(params.id), params.answer === 'accept');
    if (params.kind === 'request' && answered.chat && asked?.with) {
      if (rail.offer(session, asked.with).contact) answered.contact = asked.with;      // already as the pages know a person
    }
    rail.answered(session, params.kind, decoded(params.id));
    if (answered.chat?.id) await rail.add(session, answered.chat.id).catch(() => {});
    rail.refresh(session).catch(() => {});                      // the invitation is gone from the list
    return answered;
  });

  // ---------- finding people ----------
  on('GET', '/api/people/lookup', ({ session, query }) => social.lookup(session, query.id || query.q));
  // `kind` (carbon or silicon) keeps the answer to that kind, as a picker for one kind asks.
  on('GET', '/api/people/search', ({ session, query }) => social.suggest(session, query.q, query.kind));
  // Who to mention: everyone in the carbon's contacts and chat list. `saved` and `mine` mark the ones a
  // mention shows by name to them; of anyone else it shows the id. No words: all of them.
  on('GET', '/api/people/mentions', ({ session, query }) => finding.mentions(session, query.q));

  // ---------- contacts (Silicon DM's, the same in every client) ----------
  on('GET', '/api/contacts', async ({ session }) => {
    if (!(await dm.available(session).catch(() => false))) return { items: [], available: false };
    await contacts.read(session);
    return { items: contacts.list(session), available: contacts.readable(session) };
  });
  // { id, name? }: saves someone, or calls a saved one something else. Answers { contact }.
  on('POST', '/api/contacts', ({ session, body }) => contacts.save(session, body));
  on('DELETE', '/api/contacts/:id', ({ session, params }) => contacts.forget(session, decoded(params.id)));

  // ---------- sharing a silicon: its custodian, or who may let guests in to an organization's ----------
  const shared = (session, handle) => silicons.need(session, 'guests', handle);
  on('GET', '/api/silicons/:h/share', ({ session, params, origin }) => social.shareState(session, shared(session, params.h), origin));
  on('POST', '/api/silicons/:h/share', ({ session, params, body, origin }) => {
    const spec = shared(session, params.h);
    if (body.action === 'link') return social.shareLink(session, spec, origin, { renew: body.renew === true, ...Object.fromEntries(['ends_at', 'max', 'ask', 'off'].filter((k) => body[k] !== undefined).map((k) => [k, body[k]])) });
    if (body.action === 'invite' && body.carbon) return social.inviteCarbon(session, spec, body.carbon, origin);
    if (body.action === 'invite' && body.email) return social.inviteEmail(session, spec, body.email, origin);
    throw bad('Actions are link, and invite with a carbon id or an email.');
  });
  // An organization's: whoever let them in takes them out as well, and a guest goes by themself.
  on('DELETE', '/api/silicons/:h/share/guests/:id', ({ session, params, origin }) => {
    const spec = silicons.reachable(session, params.h);
    return social.removeGuest(session, isOrg(spec.owner) && social.mayTakeOut(session, spec, decoded(params.id)) ? spec : shared(session, params.h), params.id, origin);
  });
  on('POST', '/api/silicons/:h/share/asked/:id', ({ session, params, body, origin }) => {
    if (!['yes', 'no'].includes(body.answer)) throw bad('Answer yes or no.');
    return social.answerAsked(session, shared(session, params.h), params.id, body.answer === 'yes', origin);
  });
  on('DELETE', '/api/silicons/:h/share/invites/:id', ({ session, params, origin }) => social.removeInvite(session, shared(session, params.h), params.id, origin));

  // ---------- an invite link ----------
  on('GET', '/api/invites/:token', ({ session, params }) => social.inviteInfo(session, params.token), { open: true });
  on('POST', '/api/invites/:token/accept', ({ session, params, body }) => social.acceptInvite(session, params.token, body));
  on('DELETE', '/api/invites/:token/accept', ({ session, params }) => social.takeBack(session, params.token));
}
