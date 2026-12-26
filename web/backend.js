// Where Beetle's server is, and asking it for something. The pages are on another address than the server
// (web/endpoints.js): they are sent with the addresses this Beetle uses (pages/serve.js), and every request to the
// server goes through here. The sign-in is a cookie of the server's own address, which no script here can read.
import { endpoints } from './endpoints.js';

const told = (name) => globalThis.document?.querySelector(`meta[name="beetle-${name}"]`)?.content || '';
let given = {};
try { given = JSON.parse(told('addresses') || '{}'); } catch { /* the usual ones */ }
export const addresses = endpoints((setting) => given[setting]);
export const build = told('build');             // of this page (fresh.js)

// What the server names by a path alone: its own answers, photos and the apps to download. Any other address stays as it is.
const SERVERS = /^\/(?:api|auth|pfp|android|macos|windows)\//;
export const serverUrl = (url) => (typeof url === 'string' && SERVERS.test(url) ? addresses.beetle.backend + url : url);
export const askServer = (path, init = {}) => fetch(serverUrl(path), { credentials: 'include', ...init });
export const listenServer = (path) => new EventSource(serverUrl(path), { withCredentials: true });

// Saves a file. One of the server's says itself that it is to be saved, and is asked for in a frame nobody sees:
// a refusal then never takes the place of this page.
let aside = null;
export function saveFile(url, name = '') {
  const a = Object.assign(document.createElement('a'), { href: serverUrl(url), download: name });
  if (a.origin === addresses.beetle.backend && a.origin !== location.origin) {
    if (!aside?.isConnected) { aside = Object.assign(document.createElement('iframe'), { name: 'beetle-save', hidden: true }); document.body.append(aside); }
    a.target = 'beetle-save';
  }
  document.body.append(a);
  a.click();
  a.remove();
}

// Which of the two "/" is, the app or the front page, is decided where the server's cookie never comes. So this
// browser is left a note that someone is signed in, and it says nothing more than that.
export function noteSignedIn(yes) {
  document.cookie = `beetle_in=${yes ? 1 : ''}; Path=/; SameSite=Lax; Max-Age=${yes ? 60 * 60 * 24 * 60 : 0}${location.protocol === 'https:' ? '; Secure' : ''}`;
}
