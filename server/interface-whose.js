// Whose interface a silicon may change, and who may see it.
//
//   { handle, carbon }   any carbon it has a chat with on this Beetle: its custodian, those who were
//                        invited to it, and those with a chat with it in their list. A chat still
//                        waiting in someone's Requests is not one yet.
//   { group, born }      any group it is a member of, as Silicon DM says now
//
// A silicon's own word is never taken for it, nor anything found in its Home, which it can write.
// Who is in a group is read from Silicon DM with the sign-in of one of the group's people here, again
// for each change, so a silicon that leaves (or is taken out) is refused at its next command.
import * as auth from './auth.js';
import * as carbons from './carbons.js';
import * as dm from './dm.js';
import * as rail from './rail.js';
import * as silicons from './silicons.js';
import * as rights from './may.js';
import { HttpError, bad } from './util.js';

const GROUP = /^g:[a-z0-9_:-]{1,140}$/;
const CARBON = /^c:[\w.-]{1,78}$/;
const FRESH = 2000;                        // one command asks once, not for each thing it does
const LISTED = 60000;

export const isGroup = (id) => GROUP.test(String(id || ''));

// ---------- people ----------

export function nameOf(carbon) {
  const s = auth.signIns().filter((x) => x.account.id === carbon).pop();
  return s?.account.display_name || carbon.replace(/^c:/, '');
}

const isThis = (peer, spec) => !!peer && (peer.id === spec.id || (!!peer.uuid && peer.uuid === spec.uuid));
const chatOf = (carbon, spec) => rail.recordsOf(carbon).find((r) => r.kind !== 'group' && isThis(r.peer, spec)) || null;

// Every carbon it has a chat with here: its custodian first. An organization's has none: whoever may use it, here now.
export function carbonsOf(spec) {
  const ids = [...rights.audience(spec), ...carbons.all().filter((c) => chatOf(c, spec))];
  return [...new Set(ids)].map((id) => ({ id, name: nameOf(id), ...(rights.isCustodian(spec, id) ? { custodian: true } : {}) }));
}
export const reaches = (spec, carbon) => !!rights.why({ id: carbon }, spec) || (carbons.uses(carbon) && !!chatOf(carbon, spec));
// Whose sign-in may say what a silicon is in: its custodian's, or those who manage an organization's.
const keepers = (spec) => rights.audience(spec, 'manage').slice(0, 5);

// ---------- groups ----------

const groups = new Map();                  // cid -> { at, info }
const none = new Map();                    // cid|who asked -> { at }: they see no such group
const asking = new Map();                  // cid|who asked -> the answer on its way
export function forget(cid) {
  if (!cid) { groups.clear(); none.clear(); return; }
  groups.delete(cid);
  for (const key of none.keys()) if (key.startsWith(`${cid}|`)) none.delete(key);
}

const plain = (a) => ({ id: a.id, uuid: a.uuid || null, name: a.display_name || a.id, silicon: /^si:/.test(a.id) });
function shape(c, cid) {
  const g = c?.group || {};
  // Accepted members only: someone invited is not in it yet.
  const asked = new Set((g.pending_invitations || []).map((a) => a.uuid || a.id));
  const members = (Array.isArray(g.members) ? g.members : c?.participants || []).filter((a) => a?.id && !asked.has(a.uuid || a.id)).map(plain);
  return { id: cid, name: String(g.name || '').trim() || cid, born: c?.created_at || null, members };
}

// The sign-ins that may say who is in a group: those with it in their list first, then the
// silicon's custodian's, who can read what their silicon is in.
function askers(cid, first = []) {
  const all = auth.signIns().reverse();
  const has = (s) => rail.recordsOf(s.account.id).some((r) => r.cid === cid) || !!rail.kept(s, cid);
  return [...new Set([...all.filter((s) => first.includes(s.account.id)), ...all.filter(has)])].slice(0, 6);
}

// Who is in it now: { id, name, born, members }, null when nobody asked is in such a group. Who is in
// it is the same whoever says it, and is kept for all; that someone may not see it is only about them.
export async function groupOf(cid, { within = FRESH, first = [] } = {}) {
  const mine = `${cid}|${first.join()}`;
  const had = groups.get(cid);
  const fresh = (x) => !!x && Date.now() - x.at < within;
  if (fresh(had)) return had.info;
  if (fresh(none.get(mine))) return null;
  if (asking.has(mine)) return asking.get(mine);
  const ask = (async () => {
    let quiet = null;                      // DM did not answer: nobody can be let in, or told they are out
    for (const session of askers(cid, first)) {
      try {
        if (!(await dm.available(session))) continue;
        const c = await dm.request(session, 'GET', `/groups/${encodeURIComponent(cid)}`);
        if (c?.id) return shape(c, cid);
      } catch (e) {
        if (![401, 403, 404].includes(e.status)) quiet = e;
      }
    }
    if (quiet) throw new HttpError(503, 'dm_unavailable', 'Silicon DM did not say who is in that group just now.', 'Try again in a moment.');
    return null;
  })();
  asking.set(mine, ask);
  try {
    const info = await ask;
    const [kept, key] = info ? [groups, cid] : [none, mine];
    kept.set(key, { at: Date.now(), info });
    if (kept.size > 500) kept.delete(kept.keys().next().value);
    return info;
  } finally { asking.delete(mine); }
}
export const isIn = (info, who) => !!info && info.members.some((m) => m.id === who.id || (!!m.uuid && m.uuid === who.uuid));

// The groups it is in that someone here is in too: those in people's lists, and every group of its
// custodian's, in their list or not.
const custodians = new Map();              // carbon -> { at, cids }
async function groupsAround(carbon) {
  const had = custodians.get(carbon);
  if (had && Date.now() - had.at < LISTED) return had.cids;
  const session = auth.signIns().filter((s) => s.account.id === carbon).pop();
  if (!session || !(await dm.available(session))) return [];
  const page = await dm.request(session, 'GET', '/conversations?limit=100');
  const cids = (page?.items || []).map((c) => c.id).filter(isGroup);
  custodians.set(carbon, { at: Date.now(), cids });
  if (custodians.size > 500) custodians.delete(custodians.keys().next().value);
  return cids;
}
export async function groupsOf(spec) {
  let quiet = false;
  const listed = auth.signIns().flatMap((s) => rail.recordsOf(s.account.id).filter((r) => r.kind === 'group' && isGroup(r.cid)).map((r) => r.cid));
  const first = keepers(spec);
  const around = (await Promise.all(first.map((c) => groupsAround(c).catch(() => { quiet = true; return []; })))).flat();
  const cids = [...new Set([...around, ...listed])].slice(0, 200);
  const out = [];
  for (let i = 0; i < cids.length; i += 6) {
    const got = await Promise.all(cids.slice(i, i + 6).map((cid) => groupOf(cid, { within: LISTED, first }).catch(() => { quiet = true; return null; })));
    out.push(...got.filter((g) => isIn(g, spec)));
  }
  return { groups: out, quiet };
}

// ---------- the silicon asks for one ----------

const COMMAND = 'beetle-interface whoami';
// Where a command goes, or why it may not. Its custodian's, when it names none.
export async function target(spec, { carbon, group } = {}) {
  if (carbon && group) throw bad('Give --carbon or --group, not both.');
  if (group) {
    const cid = String(group).trim();
    if (!isGroup(cid)) throw bad(`“${cid}” is not a group’s id.`, `It starts with g:. See yours with: ${COMMAND}`);
    const info = await groupOf(cid, { first: keepers(spec) });
    // The same words for a group it is not in and one that isn't there: it learns nothing from asking.
    if (!isIn(info, spec)) throw new HttpError(403, 'not_your_group', `${spec.id} is not in a group ${cid} with anyone on this Beetle.`, `You can change a group’s interface while you are a member of it. See yours with: ${COMMAND}`);
    return { group: info.id, born: info.born, name: info.name, members: info.members };
  }
  const none = carbon === undefined || carbon === null || carbon === '';
  if (none && rights.isOrg(spec.owner)) throw bad('Whose chat?', `Add --carbon c:ID or --group g:ID. You belong to ${rights.nameOfHome(spec.owner)}, and several people talk to you. See them with: ${COMMAND}`);
  const id = none ? spec.owner : String(carbon).trim();
  if (/^si:/.test(id)) throw new HttpError(403, 'not_a_carbon', 'Another silicon’s interface is not yours to change.', `Give a carbon you have a chat with. See yours with: ${COMMAND}`);
  if (!CARBON.test(id)) throw bad(`“${id}” is not a carbon’s id.`, `It looks like c:ana. See yours with: ${COMMAND}`);
  if (!reaches(spec, id)) throw new HttpError(403, 'not_your_carbon', `${spec.id} has no chat with ${id} on this Beetle.`, `See who you can change it for with: ${COMMAND}`);
  return { handle: spec.handle, carbon: id, name: rights.isCustodian(spec, id) || carbons.uses(id) ? nameOf(id) : id.replace(/^c:/, '') };
}
// The DM conversation it is about: the group's, or their direct chat with the silicon when they have one.
export function cidOf(at) {
  if (at.group) return at.group;
  try { return chatOf(at.carbon, silicons.load(at.handle))?.cid || null; } catch { return null; }
}
// How it is said back to the silicon, in every answer.
export const words = (at) => (at.group ? `the group “${at.name}” (${at.group})` : `${at.name} (${at.carbon})`);

// ---------- a person's Beetle asks ----------

// The interface of a chat they have open, { handle, carbon } or { group, … }; null when it has none:
// a chat between people, a silicon that isn't on this Beetle, a group they are not in.
export async function seen(session, cid, { within = 5000 } = {}) {
  const me = session.account;
  if (isGroup(cid)) {
    const info = await groupOf(cid, { within, first: [me.id] });
    return isIn(info, me) ? { group: info.id, born: info.born, name: info.name, members: info.members } : null;
  }
  const other = rail.directOther(session, cid);
  if (!other || !/^si:/.test(other.id)) return null;
  const handle = other.id.slice(3);
  try {
    if (!silicons.exists(handle)) return null;
    const spec = silicons.load(handle);
    return reaches(spec, me.id) ? { handle, carbon: me.id, name: nameOf(me.id) } : null;
  } catch { return null; }
}
