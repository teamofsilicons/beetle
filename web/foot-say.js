// What the panel at the foot of the chat list says and which accounts it shows (foot.js draws it). Nothing of a
// browser is needed here (test/settings-find.test.js).

// What stands in the way of their silicons thinking, in a few words; '' when nothing does.
export function trouble({ member, home, homeFailed }) {
  if (!member) return '';
  if (homeFailed) return 'Check Home';
  if (!home || (home.ready && home.live !== false)) return '';
  if (home.live === false) return 'Home is offline';
  return home.providers?.some((p) => p.accounts?.length) ? 'Sign in to your AI account' : 'Set up your Home';
}
// Up to three: with more, the three nearest a limit, in the order they stand. `left(a)` is what is left of one.
export function nearest(accounts, left, most = 3) {
  if (accounts.length <= most) return accounts;
  const some = new Set([...accounts].sort((a, b) => left(a) - left(b)).slice(0, most));
  return accounts.filter((a) => some.has(a));
}
