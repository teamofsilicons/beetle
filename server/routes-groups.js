// A group's settings (groups.js), its link and who asks to come in (group-links.js). Every answer about a group is
// the chat as GET /api/chats/:cid shows it, or { left: true }.
import * as groups from './groups.js';
import * as links from './group-links.js';
import { bad, decoded } from './util.js';

const cid = (params) => decoded(params.cid);

export default function register(on) {
  const answers = (fn) => async (ctx) => { const got = await fn(ctx, cid(ctx.params)); return groups.shown(ctx.session, got, ctx.req?.headers['user-agent']); };

  on('GET', '/api/chats/:cid', answers(({ session }, c) => groups.info(session, c)));
  // { title?, description?, permissions?: { name | description | picture | invite: 'everyone' | 'owners' } }
  on('PATCH', '/api/chats/:cid', answers(({ session, body }, c) => groups.change(session, c, body)));
  // { id } or { members: [id] }
  on('POST', '/api/chats/:cid/members', answers(({ session, body }, c) => groups.invite(session, c, body.members || body.id)));
  on('DELETE', '/api/chats/:cid/members/:id', answers(({ session, params }, c) => groups.remove(session, c, decoded(params.id))));
  on('PUT', '/api/chats/:cid/owners/:id', answers(({ session, params }, c) => groups.setOwner(session, c, decoded(params.id), true)));
  on('DELETE', '/api/chats/:cid/owners/:id', answers(({ session, params }, c) => groups.setOwner(session, c, decoded(params.id), false)));
  // { owner? }: who owns it from now on, when its only owner leaves.
  on('POST', '/api/chats/:cid/leave', ({ session, params, body }) => groups.leave(session, cid(params), body?.owner));
  on('DELETE', '/api/chats/:cid', ({ session, params }) => groups.end(session, cid(params)));
  // Who is there now: { items: [{ id, doing? }] }
  on('GET', '/api/chats/:cid/here', ({ session, params }) => groups.present(session, cid(params)));

  // { link, ask, by, at, requests: [{ id, who, at }] }, for who may let people in.
  on('GET', '/api/chats/:cid/link', ({ session, params, origin }) => links.state(session, cid(params), origin));
  on('POST', '/api/chats/:cid/link', ({ session, params, body, origin }) => links.set(session, cid(params), origin, body || {}));
  on('DELETE', '/api/chats/:cid/link', ({ session, params, origin }) => links.drop(session, cid(params), origin));
  on('POST', '/api/chats/:cid/requests/:id/:answer', ({ session, params, origin }) => {
    if (!['accept', 'decline'].includes(params.answer)) throw bad('Answer with accept or decline.');
    return links.answer(session, cid(params), params.id, params.answer === 'accept', origin);
  });

  // The link opened. Who has it may see which group it is before they sign in.
  on('GET', '/api/join/:token', ({ session, params }) => links.peek(session, params.token), { open: true });
  on('POST', '/api/join/:token', ({ session, params }) => links.join(session, params.token));
  on('DELETE', '/api/join/:token', ({ session, params }) => links.takeBack(session, params.token));
}
