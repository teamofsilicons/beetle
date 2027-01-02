// Where a provider sends the browser when a sign-in is over, for an app that can listen there itself while it lasts
// (the Mac's and Windows'; a page or a phone can't). Most send it to http://localhost on the computer the browser is on,
// where nothing of a Home on a server answers: without an app that listens, the address is copied from a page that
// doesn't load and pasted into Beetle.
//
// { address, state }: the address to answer on, and the `state` that what arrives there has to carry. Null when this
// sign-in ends any other way, or when there is nothing to check what arrives against.
const HERE = new Set(['localhost', '127.0.0.1', '[::1]']);
export function listenFor(step) {
  if (step?.kind !== 'oauth' || step.callback?.mode !== 'local_redirect') return null;
  try {
    const at = new URL(step.callback.redirect_uri);
    const state = new URL(step.authorize_url).searchParams.get('state');
    if (at.protocol !== 'http:' || !HERE.has(at.hostname) || Number(at.port) < 1024 || at.search || at.hash || at.username || at.password) return null;
    return state && state.length <= 1000 ? { address: at.href, state } : null;
  } catch { return null; }
}
