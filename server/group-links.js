// A group's link, and the people who ask to come in. Silicon DM knows neither: to it, somebody who comes in by the
// link was invited by the one who made it and accepted at once, each with their own sign-in. So a link lets in
// nobody its maker couldn't invite themself, and it ends by itself when they leave or may not invite any more.
// Where the link only lets people ask (`ask`), or its maker is not signed in here, they wait for someone who may invite.
//
//   data/group-links.json   { links: { "<cid>": { token, by: { id, uuid, name }, ask, at, title } },
//     asked: { "<cid>": [{ id, who: { id, uuid, name, pfp, kind }, at }] },
//     out: { "<cid>": [ "<id>" ] } }      taken out by an owner: the link alone doesn't let them back in
import path from 'node:path';
import * as auth from './auth.js';
import { config } from './config.js';
import * as dm from './dm.js';
import * as feed from './feed.js';
import * as media from './media.js';
import * as rail from './rail.js';
import * as social from './social.js';
import * as guard from './trust-guard.js';
import { HttpError, bad, id, notFound, now, readJson, writeJson } from './util.js';

const file = () => path.join(config.dataDir, 'group-links.json');
const read = () => ({ links: {}, asked: {}, out: {}, ...readJson(file(), {}) });
const write = (d) => writeJson(file(), d);
const at = (cid) => `/groups/${encodeURIComponent(String(cid))}`;
const key = (what) => `beetle-${what}-${id(10)}`;
const MOST = 200;                          // who may wait for one group
const same = (a, b) => !!a && !!b && ((!!a.uuid && a.uuid === b.uuid) || a.id === b.id);
const urlOf = (origin, token) => `${social.baseUrl(origin)}/#/join/${token}`;

export const waiting = (cid) => read().asked[cid] || [];

// Everyone in the group who may let people in hears that somebody asks, or that it was answered.
function tell(info) {
  for (const m of info.members) if (m.owner || info.permissions.invite === 'everyone') feed.sayTo(m.id, { type: 'conversation', cid: info.id, change: 'requests_changed' });
}
const mayInvite = async (session, cid) => {
  social.groupOnly(cid, 'have a link');
  const info = await social.chatInfo(session, cid);
  if (!info.may?.invite) throw new HttpError(403, 'not_group_owner', 'Only the owners of this group let people in.');
  return info;
};

// ---------- for the people of the group ----------

const stateOf = (cid, origin) => {
  const d = read();
  const l = d.links[cid];
  return { link: l ? urlOf(origin, l.token) : null, ask: l ? !!l.ask : false, by: l?.by || null, at: l?.at || null, requests: (d.asked[cid] || []).map((r) => ({ ...r, who: { ...r.who, pfp: media.picture(r.who.pfp) } })) };
};
export async function state(session, cid, origin) {
  await mayInvite(session, cid);
  return stateOf(cid, origin);
}
// { ask?, renew? }: makes its link, says whether those who open it only ask, or makes a new one (the old one ends).
export async function set(session, cid, origin, { ask, renew } = {}) {
  const info = await mayInvite(session, cid);
  const d = read();
  const had = d.links[cid];
  if (!had || renew === true) guard.take(session, 'links');
  const { id: who, uuid, display_name: name } = session.account;
  d.links[cid] = had && renew !== true ? { ...had, title: info.title } : { token: id(20), by: { id: who, uuid, name: name || who }, ask: !!had?.ask, at: now(), title: info.title };
  if (typeof ask === 'boolean') d.links[cid].ask = ask;
  write(d);
  return stateOf(cid, origin);
}
export async function drop(session, cid, origin) {
  await mayInvite(session, cid);
  const d = read();
  delete d.links[cid];
  write(d);
  return stateOf(cid, origin);
}
// The group is no more.
export function over(cid) {
  const d = read();
  for (const k of ['links', 'asked', 'out']) delete d[k][cid];
  write(d);
}
export function sentOut(cid, who) {
  const d = read();
  if (!d.links[cid] || d.out[cid]?.includes(who)) return;
  d.out[cid] = [...(d.out[cid] || []), who].slice(-1000);
  write(d);
}
// Somebody who may invite let them in by hand: what was before is over, and they no longer wait.
export function letBack(cid, ids) {
  const d = read();
  const n = JSON.stringify([d.out[cid], d.asked[cid]]);
  if (d.out[cid]) d.out[cid] = d.out[cid].filter((x) => !ids.includes(x));
  if (d.asked[cid]) d.asked[cid] = d.asked[cid].filter((r) => !ids.includes(r.who.id));
  if (JSON.stringify([d.out[cid], d.asked[cid]]) !== n) write(d);
}

// Yes: they are invited by who says so, and, as they asked for it themselves, are in it at once when they are
// signed in here. Otherwise the invitation waits for them. No: they are told nothing.
export async function answer(session, cid, which, yes, origin) {
  const info = await mayInvite(session, cid);
  const one = waiting(cid).find((r) => r.id === which);
  if (!one) throw notFound('That request was answered already.');
  let joined = false;
  if (yes) {
    if (!info.members.some((m) => same(m, one.who))) {
      if (!info.invited.some((m) => same(m, one.who))) await social.ask(session, 'POST', `${at(cid)}/members`, { type: 'invite_group_members', data: { member_ids: [one.who.id] }, key: key('invite') }, one.who.name);
      for (const s of auth.signIns().reverse()) if (same(s.account, one.who) && await dm.available(s).catch(() => false) && await comeIn(s, cid).catch(() => false)) { joined = true; break; }
    } else joined = true;
  }
  letBack(cid, [one.who.id]);
  tell(info);
  return { ...stateOf(cid, origin), joined };
}
async function comeIn(session, cid) {
  await social.ask(session, 'POST', `${at(cid)}/accept`, {});
  await rail.add(session, cid).catch(() => {});
  return true;
}

// ---------- for who opens the link ----------

const GONE = () => new HttpError(404, 'invite_gone', 'That link no longer works.', 'Ask whoever sent it for a new one.');
function linkFor(token) {
  if (!/^[a-f0-9]{40}$/.test(String(token || ''))) throw notFound('That link is not valid.');
  const [cid, link] = Object.entries(read().links).find(([, l]) => l.token === token) || [];
  if (!cid) throw GONE();
  return { cid, link };
}
// The group as the link's maker sees it now: { session, info }. null when they are not signed in here.
async function makerOf(cid, link) {
  for (const session of auth.signIns().reverse()) {
    if (!same(session.account, link.by) || !(await dm.available(session).catch(() => false))) continue;
    try {
      const info = await social.chatInfo(session, cid);
      if (!info.may?.invite) throw GONE();
      return { session, info };
    } catch (e) {
      if (e.status === 404 || e.status === 403) throw GONE();
      throw e;
    }
  }
  return null;
}
const isWaiting = (cid, who) => waiting(cid).some((r) => same(r.who, who));

// What anyone who has the link may know before they come in: which group, who made the link, and how many are in it.
export async function peek(session, token) {
  const { cid, link } = linkFor(token);
  const maker = await makerOf(cid, link);
  const me = session?.account;
  const inIt = !!me && !!maker?.info.members.some((m) => same(m, me));
  const invited = !!me && !!maker?.info.invited.some((m) => same(m, me));
  return {
    group: { title: maker?.info.title || link.title, pfp: maker?.info.pfp || null, description: maker?.info.description || '', count: maker?.info.count || null, seed: cid },
    by: { id: link.by.id, name: link.by.name },
    ask: !inIt && !invited && (link.ask || !maker || (!!me && !!read().out[cid]?.includes(me.id))),
    me: me ? { id: me.id, state: inIt ? 'in' : isWaiting(cid, me) ? 'asked' : invited ? 'invited' : 'out' } : null,
    ...(inIt ? { chat: { id: cid } } : {}),
  };
}
// { chat: { id } } once they are in it, or { asked: true } when they wait for someone to say yes.
export async function join(session, token) {
  const { cid, link } = linkFor(token);
  const me = session.account;
  if (me.kind && me.kind !== 'carbon') throw new HttpError(403, 'carbon_only', 'Only people can come in by a link.');
  guard.refuse(session, link.by.id);
  if (!(await dm.available(session))) throw social.plain(new HttpError(409, 'dm_unavailable', ''));
  const maker = await makerOf(cid, link);
  if (maker?.info.members.some((m) => same(m, me))) { await rail.add(session, cid).catch(() => {}); return { ok: true, chat: { id: cid } }; }
  // Invited by hand before they opened the link: that invitation is enough. Its maker may not see it, Silicon DM does.
  if (await comeIn(session, cid).catch(() => false)) { letBack(cid, [me.id]); return { ok: true, chat: { id: cid } }; }
  if (link.ask || !maker || read().out[cid]?.includes(me.id)) {
    const d = read();
    const list = d.asked[cid] || [];
    if (!list.some((r) => same(r.who, me))) {
      if (list.length >= MOST) throw new HttpError(429, 'too_many_waiting', 'A lot of people wait to come in already.', 'Try again later.');
      d.asked[cid] = [...list, { id: id(6), who: { id: me.id, uuid: me.uuid || null, name: me.display_name || me.id, pfp: me.pfp_url || null, kind: 'carbon' }, at: now() }];
      write(d);
      if (maker) tell(maker.info); else feed.sayTo(link.by.id, { type: 'conversation', cid, change: 'requests_changed' });
    }
    return { ok: true, asked: true };
  }
  await social.ask(maker.session, 'POST', `${at(cid)}/members`, { type: 'invite_group_members', data: { member_ids: [me.id] }, key: key('link') });
  await social.ask(session, 'POST', `${at(cid)}/accept`, {});
  await rail.add(session, cid).catch(() => {});
  return { ok: true, chat: { id: cid } };
}
// They changed their mind.
export function takeBack(session, token) {
  const { cid } = linkFor(token);
  const d = read();
  d.asked[cid] = (d.asked[cid] || []).filter((r) => !same(r.who, session.account));
  write(d);
  return { ok: true };
}
