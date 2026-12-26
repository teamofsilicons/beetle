// An app this sign-in can't use: which of the reasons it is (server/access.js), and the one thing to
// do about it. `state`: 'not_asked' (Beetle never asked, or asked before this app was one of
// its apps), 'denied' (the carbon said no) or 'unavailable' (the app or Accounts isn't answering).
import { serverUrl } from '../backend.js';

export const NAMES = { briefcase: 'Briefcase', write: 'Write', calc: 'Calc', dm: 'Silicon DM', ring: 'Ring' };

// Signing in again keeps the session, so what is typed and open stays; it comes back to this page.
export function signIn({ framed, bare, tell }, app) {
  if (bare) { tell('signin', { app }); return; }
  const top = framed ? window.parent : window;
  const { pathname, search, hash } = top.location;
  top.location.assign(serverUrl(`/auth/start?again=1&back=${encodeURIComponent(pathname + search + hash)}`));
}

export function accessCard(kit, app, state, { web = '', retry = null } = {}) {
  const { card, textBtn, external } = kit;
  const name = NAMES[app] || 'This app';
  const there = (cls = '') => (web ? textBtn(`Open in ${name}`, () => external(web), cls, 'arrow-square-out') : null);
  if (state === 'denied') return card({ icon: 'arrow-square-out', title: `This opens in ${name}`, buttons: [there('primary')] });
  if (state === 'unavailable') return card({ icon: 'cloud-slash', title: `${name} isn’t answering`, text: 'Try again in a moment.', buttons: [retry ? textBtn('Try again', retry, 'primary', 'arrow-clockwise') : null, there()] });
  return card({ icon: 'sign-in', title: `Sign in again to open ${name} here`, text: 'What you are writing stays.', buttons: [textBtn('Sign in again', () => signIn(kit, app), 'primary'), there()] });
}
