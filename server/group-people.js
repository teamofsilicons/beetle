// Who is in a chat, and what each of them may do in a group. Every number of people a Beetle app shows is
// `countOf`, so it is the same everywhere.

const keyOf = (a) => a?.uuid || a?.id;

// In it now: not somebody invited who hasn't answered, an account that was deleted, or one from before
// Silicon Accounts that nobody can sign in to.
export const isIn = (m) => !!m && !m.pending && !m.deleted && !m.legacy;

// { all, people, silicons }
export function countOf(members) {
  const seen = new Map((members || []).filter(isIn).map((m) => [keyOf(m), m]));
  const silicons = [...seen.values()].filter((m) => m.kind === 'silicon').length;
  return { all: seen.size, people: seen.size - silicons, silicons };
}

// What the one who asks may do in this group, as Silicon DM lets them: owners (and the custodian of a silicon
// that owns it) everything; members what its owners left open to everyone. Silicon DM has the last word.
export const OPEN = ['name', 'description', 'picture', 'invite'];
export function mayOf(group, me) {
  const is = (a) => !!a && ((!!a.uuid && a.uuid === me.uuid) || a.id === me.id);
  const manage = (group.owners || []).some((o) => is(o) || (o.custodian && is(o.custodian)));
  const inside = (group.members || []).some(is);
  const p = group.permissions || {};
  const open = (what) => manage || (inside && p[what] !== 'owners');
  return {
    name: open('name'), description: open('description'), picture: open('picture'),
    invite: open('invite') || (inside && (p.invite_members || []).some(is)),
    manage,                                // take people out, make and unmake owners, say who may do what
    leave: inside,
  };
}
export const permissionsOf = (group) => Object.fromEntries(OPEN.map((k) => [k, group.permissions?.[k] === 'owners' ? 'owners' : 'everyone']));
