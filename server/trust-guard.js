// What the rest of Beetle asks of trust, in one line at the place where it matters (docs/trust.md, "The hooks"). This file
// reads no other, so any file may read it: routes-trust.js says at the start who answers. Until then, and in a test that
// doesn't read those, everything is let through.
const by = {};
export const answers = (fns) => Object.assign(by, fns);

// Before a silicon starts: throws when our team stopped it, or its account. `say` hears why.
export function mayRun(spec, say = () => {}) { try { by.mayRun?.(spec); } catch (e) { say(e.message); throw e; } }
// Against doing too much of one thing (trust-limits.js): throws 429. `what`: a name of USUAL there.
export const take = (session, what, n = 1) => { if (session && n > 0) by.take?.(what, session.account.uuid || session.account.id, n); };
// Before somebody invites, writes to or comes in by somebody: throws when they were blocked by them.
export const refuse = (session, who) => by.refuse?.(session.account, who);
export const refuseChat = (session, cid) => by.refuseChat?.(session, cid);
// Before a silicon uses a phone or a computer of somebody who blocked it.
export const refuseSilicon = (spec, carbon) => by.refuseSilicon?.(spec, carbon);
// Of these ids, those that may be added, for `what`. One alone that can't be is refused; of several it is left out.
export function adding(session, ids, what, n = ids.length) {
  if (!ids.length) return ids;
  const left = by.reachable?.(session.account, ids) ?? ids;
  if (!left.length) refuse(session, ids);
  take(session, what, n);
  return left;
}
// News that is not shown or rung to them: from whom they blocked, or while their account rests.
export const quiet = (carbon, e) => by.quiet?.(carbon, e) === true;
// Whether an account rests: our team stopped it, or it is being deleted. Nothing of it runs, rings or is pushed then.
export const rests = (account) => by.rests?.(account) || null;
// Their list of chats, with the chats of blocked accounts marked and quiet.
export const dress = (session, view) => by.dress?.(session, view) ?? view;
