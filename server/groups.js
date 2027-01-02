// A group's settings: its name, what it is about, who may do what, its people and owners, who is there now,
// leaving it and ending it. The group is Silicon DM's: each of these is asked for with the carbon's own sign-in,
// so nobody can do here what Silicon DM wouldn't let them. Who is in it and what they may do: group-people.js.
// Its link, and who asks to come in: group-links.js. Its picture's file: index.js.
import { OPEN } from './group-people.js';
import * as dm from './dm.js';
import * as feed from './feed.js';
import * as links from './group-links.js';
import * as silicons from './silicons.js';
import { may } from './may.js';
import * as social from './social.js';
import * as sup from './supervisor.js';
import * as guard from './trust-guard.js';
import { HttpError, bad, id, notFound } from './util.js';

const at = (cid) => `/groups/${encodeURIComponent(String(cid))}`;
const key = (what) => `beetle-${what}-${id(10)}`;
const MOST = 100;                          // accounts Silicon DM takes at once

// What this Silicon DM has that older ones don't (GET /contracts). One that doesn't answer is asked again soon.
let has = { last: false, presence: false, until: 0, asking: null };
export async function features(session) {
  if (Date.now() < has.until) return has;
  has.asking ||= dm.request(session, 'GET', '/contracts').then(
    (c) => ({ last: c?.features?.groups?.last_member_may_leave === true, presence: !!c?.features?.conversation_presence, until: Date.now() + 10 * 60000 }),
    () => ({ ...has, until: Date.now() + 30000 }),
  ).then((m) => (has = { ...m, asking: null }));
  return has.asking;
}
export function forgetForTests() { has = { last: false, presence: false, until: 0, asking: null }; here.clear(); }

// ---------- what the pages are told of it ----------

// Apps from before `invited` look for who was invited among the members, and leave them out of the number themselves.
const OLDER = /^Beetle(Mac|iOS|Android)\//;
// A chat as its page shows it. Of a group also: who asked to come in, and what this Silicon DM lets them do about leaving.
export async function shown(session, info, agent = '') {
  if (!info.may) return info;
  const alone = info.count.all === 1;
  const only = info.me.owner && info.members.filter((m) => m.owner).length === 1;
  const { last } = await features(session);
  const inside = info.may.leave;
  return {
    ...info,
    members: OLDER.test(agent) ? [...info.members, ...info.invited] : info.members,
    may: { ...info.may, leave: inside && (!only || !alone || last), ...(only && !alone ? { heir: true } : {}), end: inside && info.me.owner && last },
    ...(info.may.invite ? { requests: links.waiting(info.id).length } : {}),
  };
}
export const info = (session, cid) => social.chatInfo(session, cid);

// ---------- changing it ----------

// { title?, description?, permissions?: { name | description | picture | invite: 'everyone' | 'owners' } }
export async function change(session, cid, { title, description, permissions } = {}) {
  social.groupOnly(cid, 'be renamed');
  const want = {};
  if (title !== undefined) {
    want.name = String(title || '').replace(/\s+/g, ' ').trim();
    if (!want.name || want.name.length > 120) throw bad('A group’s name is 1 to 120 characters.');
  }
  if (description !== undefined) {
    want.description = String(description || '').replaceAll('\0', '').trim();
    if (want.description.length > 4000) throw bad('What a group is about is at most 4,000 characters.');
  }
  if (permissions !== undefined) {
    want.permissions = {};
    for (const [k, v] of Object.entries(permissions && typeof permissions === 'object' ? permissions : {})) {
      if (!OPEN.includes(k) || !['everyone', 'owners'].includes(v)) throw bad('Say who may: { "name" | "description" | "picture" | "invite": "everyone" | "owners" }.');
      want.permissions[k] = v;
    }
  }
  if (!Object.keys(want).length || (want.permissions && !Object.keys(want.permissions).length)) throw bad('There is nothing to change.');
  for (let again = false; ; again = true) {
    const g = (await social.ask(session, 'GET', at(cid))).group;
    if (!g) throw notFound('That group could not be read.');
    const data = { name: want.name ?? g.name, description: want.description ?? (g.description || '') };
    if (want.permissions) {
      const now = g.permissions || {};
      data.permissions = { ...Object.fromEntries(OPEN.map((k) => [k, now[k] || 'everyone'])), ...want.permissions, invite_members: (now.invite_members || []).map((a) => ({ type: a.type, id: a.id })) };
    }
    try { await social.ask(session, 'PATCH', at(cid), { type: 'update_group', data, key: key('group'), version: g.version }); break; } catch (e) {
      if (again || ![409, 412].includes(e.status)) throw e;         // somebody changed it meanwhile: once more, on top of that
    }
  }
  return info(session, cid);
}

// ---------- its people ----------

// `who`: one id, or a list of them.
export async function invite(session, cid, who) {
  social.groupOnly(cid, 'have people added');
  const ids = guard.adding(session, social.cleanIds(Array.isArray(who) ? who : [who], session), 'added');
  if (!ids.length) throw bad('You are already in this group.');
  if (ids.length > MOST) throw bad('Add up to 100 at once.');
  await social.ask(session, 'POST', `${at(cid)}/members`, { type: 'invite_group_members', data: { member_ids: ids }, key: key('invite') });
  links.letBack(cid, ids);
  return info(session, cid);
}
export async function remove(session, cid, who) {
  const done = await social.removeMember(session, cid, who);
  if (!done.left) links.sentOut(cid, String(who).trim().toLowerCase());
  return done;
}

export async function setOwner(session, cid, who, on) {
  social.groupOnly(cid, 'have owners');
  const ids = social.cleanIds([who], { account: {} });
  await social.ask(session, on ? 'POST' : 'DELETE', `${at(cid)}/owners`, { type: on ? 'add_group_owners' : 'remove_group_owners', data: { member_ids: ids }, key: key('owner') });
  return info(session, cid);
}

// `heir`: who owns it from now on, when the one who leaves is its only owner.
export async function leave(session, cid, heir) {
  social.groupOnly(cid, 'be left');
  if (heir) await setOwner(session, cid, heir, true);
  return social.removeMember(session, cid, 'me');
}

// Ends it: everyone else is taken out, what waits is withdrawn, and its owner leaves last. Nobody can read it then.
// Only with a Silicon DM that lets the last one leave.
export async function end(session, cid) {
  social.groupOnly(cid, 'be deleted');
  if (!(await features(session)).last) throw new HttpError(409, 'cannot_end', 'Silicon DM can’t delete a group yet.', 'Take the others out, and hide it from Beetle.');
  for (let round = 0; ; round += 1) {
    const now = await info(session, cid);
    if (!now.me.owner) throw new HttpError(403, 'not_group_owner', 'Only an owner of this group can delete it.');
    const others = [...now.members.filter((m) => !m.me), ...now.invited].map((m) => m.id);
    for (let i = 0; i < others.length; i += MOST) await social.ask(session, 'DELETE', `${at(cid)}/members`, { type: 'remove_group_members', data: { member_ids: others.slice(i, i + MOST) }, key: key('end') });
    try { await social.removeMember(session, cid, 'me'); break; } catch (e) { if (round >= 2 || e.code !== 'last_owner') throw e; }        // somebody came in meanwhile
  }
  links.over(cid);
  return { left: true, ended: true };
}

// ---------- who is there now ----------

const here = new Map();                    // "<cid>|<who asks>" -> { at, answer }
const FRESH = 15000;
const ASKED = 30;                          // one by one, with a Silicon DM that can't say it of a whole chat
// { items: [{ id, doing? }] }: those of the chat who are using Beetle or Silicon DM now, and the silicons that are awake.
export async function present(session, cid) {
  const name = `${cid}|${session.account.id}`;
  const had = here.get(name);
  if (had && Date.now() - had.at < FRESH) return had.answer;
  const { members } = await info(session, cid);          // refused to whoever isn't in it
  const on = new Map();
  const unsure = [];
  for (const m of members) {
    if (m.deleted || m.legacy) continue;
    const handle = m.id.replace(/^si:/, '');
    if (m.me || feed.isThere(m.id)) on.set(m.id, { id: m.id });
    else if (m.kind === 'silicon' && silicons.exists(handle)) {
      const s = sup.status(handle);
      if (s.state !== 'running') continue;
      const spec = silicons.load(handle);
      const sees = may(session, 'use', spec);
      on.set(m.id, { id: m.id, ...(sees && s.doing?.say ? { doing: s.doing.say } : {}) });
    } else unsure.push(m);
  }
  const online = (p) => p?.availability === 'online';
  if (unsure.length && (await features(session)).presence) {
    const got = await dm.request(session, 'GET', `/conversations/${encodeURIComponent(cid)}/presence`).catch(() => null);
    for (const p of got?.items || []) if (online(p) && unsure.some((m) => m.id === p.member_id || (m.uuid && m.uuid === p.member_uuid))) on.set(p.member_id, { id: p.member_id });
  } else {
    const ask = unsure.slice(0, ASKED);
    await Promise.all(Array.from({ length: 6 }, async () => {
      for (let m = ask.shift(); m; m = ask.shift()) if (online(await dm.presence(session, m.id, cid).catch(() => null))) on.set(m.id, { id: m.id });
    }));
  }
  const answer = { items: [...on.values()] };
  here.set(name, { at: Date.now(), answer });
  if (here.size > 500) here.delete(here.keys().next().value);
  return answer;
}
