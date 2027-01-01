// Who else is on a call, and who it still rings, as Ring says it. Nothing is drawn here (tabhost.js does that), so
// it is tried without a browser (test/call-people.test.js).

const keyOf = (a) => a?.uuid || a?.id || '';
const nameOf = (a) => a?.display_name || a?.id || '';
const same = (a, b) => !!a && !!b && keyOf(a) === keyOf(b);

// Everyone on it but the carbon (`self`), those who picked up first, each in the order they were rung:
// [{ key, who, on }]. `on: false` is still being rung.
export function company(call, self) {
  const out = new Map();
  for (const a of [call.created_by, ...call.invitations.map((i) => i.to)]) {
    if (!keyOf(a) || same(a, self) || out.has(keyOf(a))) continue;
    const on = (call.participants || []).some((p) => p.state === 'joined' && same(p.account, a));
    if (on || call.invitations.some((i) => i.state === 'ringing' && same(i.to, a))) out.set(keyOf(a), { key: keyOf(a), who: a, on });
  }
  return [...out.values()].sort((x, y) => y.on - x.on);
}
// Who a call is with, in its title: those on it, or while nobody is, those it rings.
export const withWhom = (all) => { const on = all.filter((x) => x.on); return on.length ? on : all; };

// Whether this carbon may take them off it, or stop ringing them: whoever placed the call may, and who invited them. Ring
// has the last word.
export const mayRemove = (call, self, who) => !!self && !same(self, who) && (same(call.created_by, self) || call.invitations.some((i) => same(i.to, who) && same(i.from, self)));
// Somebody took this carbon off it: not a hang-up of theirs.
export const wasRemoved = (call, self) => (call.participants || []).some((p) => p.removed && p.state !== 'joined' && same(p.account, self));

// Calls them what this carbon does, where that is known: `known` has { name, pfp, seed } by id.
export function renamed(call, known) {
  for (const a of [call.created_by, ...(call.participants || []).map((p) => p.account), ...(call.invitations || []).flatMap((i) => [i.to, i.from])]) {
    const k = a && known.get(a.id);
    if (k) Object.assign(a, { display_name: k.name || a.display_name, pfp_url: k.pfp || (k.seed ? null : a.pfp_url), seed: k.seed });
  }
  return call;
}

// The newest invitation of each of these people: what became of adding them is read from it.
export function ringsOf(call, ids) {
  const last = new Map();
  for (const i of call.invitations) if (ids.includes(i.to?.id)) last.set(i.to.id, i.invitation_id);
  return [...last.values()];
}
const WHY = { declined: (n) => `${n} declined.`, missed: (n) => `${n} didn’t answer.`, busy: (n) => `${n} is on another call.` };
// Those of `waiting` (invitation ids) that stopped ringing, each told once: why, for who didn't come.
export function whatBecame(call, waiting) {
  const said = [];
  for (const i of call.invitations) {
    if (i.state === 'ringing' || !waiting.delete(i.invitation_id)) continue;
    if (WHY[i.state]) said.push(WHY[i.state](nameOf(i.to)));
  }
  return said;
}
