// Every Team of Silicons address that Beetle's server and its pages use. Nothing else spells one out, apart
// from docs and tests. (The phone and computer apps each have such a file of their own.)
//
//   page      <app>.teamofsilicons.com: what a person opens
//   backend   backend.<app>.teamofsilicons.com: what a program calls
//
// Each can be changed without a new build. The first of these that is set wins:
//
//   a command-line flag   --accounts-backend-url https://…     (--accounts-url for its pages)
//   the environment       SILICON_ACCOUNTS_BACKEND_URL         (SILICON_ACCOUNTS_URL)
//   a saved setting       "accounts-backend-url" in addresses.json, in Beetle's data folder
//   what is here
//
// server/endpoints.js reads those. A page is sent the ones it needs with it (pages/serve.js, web/backend.js), so
// one build of the pages works for anyone's Beetle. No imports: the server, the pages and the browser all load it.
export const DEFAULTS = {
  accounts: { page: 'https://accounts.teamofsilicons.com', backend: 'https://backend.accounts.teamofsilicons.com' },
  apps: { backend: 'https://backend.apps.teamofsilicons.com' },
  beetle: { page: 'https://beetle.teamofsilicons.com', backend: 'https://backend.beetle.teamofsilicons.com' },
  briefcase: { page: 'https://briefcase.teamofsilicons.com', backend: 'https://backend.briefcase.teamofsilicons.com' },
  calc: { page: 'https://calc.teamofsilicons.com', backend: 'https://backend.calc.teamofsilicons.com' },
  dm: { page: 'https://dm.teamofsilicons.com', backend: 'https://backend.dm.teamofsilicons.com' },
  iris: { page: 'https://iris.teamofsilicons.com' },              // draws the creature of a silicon with no photo
  omni: { backend: 'https://backend.omni.teamofsilicons.com' },
  present: { page: 'https://present.teamofsilicons.com' },
  ring: { page: 'https://ring.teamofsilicons.com', backend: 'https://backend.ring.teamofsilicons.com' },
  starter: { backend: 'https://backend.starter.teamofsilicons.com' },
  stream: { page: 'https://stream.teamofsilicons.com' },
  ting: { backend: 'https://backend.ting.teamofsilicons.com' },
  write: { page: 'https://write.teamofsilicons.com', backend: 'https://backend.write.teamofsilicons.com' },
};
export const COMPANY = 'https://teamofsilicons.com';

// Addresses that are inside what people saved before the backends had names of their own: a file's link in an old
// message, a recording, somebody's photo. They are only ever read, to find the same thing where it is now; nothing is
// sent to them.
const SAVED = [
  ['https://api.briefcase.teamofsilicons.com', '/', 'briefcase'],
  ['https://api.dm.teamofsilicons.com', '/', 'dm'],
  ['https://accounts.teamofsilicons.com', '/v1/photos/', 'accounts'],
];
export function current(link) {
  const text = String(link || '');
  for (const [was, under, app] of SAVED) if (text.startsWith(was + under)) return DEFAULTS[app].backend + text.slice(was.length);
  return text;
}

export const settingOf = (app, part) => (part === 'backend' ? `${app}-backend-url` : `${app}-url`);
export const variableOf = (app, part) => `SILICON_${settingOf(app, part).replaceAll('-', '_').toUpperCase()}`;

// https, or plain http to this computer: a sign-in goes to these, so nothing else is taken.
const HERE = /^(localhost|127(\.\d+){3}|\[::1\])$|\.localhost$/;
export function checked(value, name) {
  let u;
  try { u = new URL(String(value).trim()); } catch { u = null; }
  if (!u || !(u.protocol === 'https:' || (u.protocol === 'http:' && HERE.test(u.hostname))) || u.username || u.password || u.pathname !== '/' || u.search || u.hash) {
    throw new Error(`${name} takes an address such as https://backend.example.com, with nothing after it (http only for this computer).`);
  }
  return u.origin;
}

// Every address, with the ones that were given in place of those above. `given(setting, variable)` answers one, or nothing.
export function endpoints(given = () => '') {
  return Object.fromEntries(Object.entries(DEFAULTS).map(([app, parts]) => [app, Object.fromEntries(Object.entries(parts).map(([part, usual]) => {
    const value = given(settingOf(app, part), variableOf(app, part));
    return [part, value ? checked(value, variableOf(app, part)) : usual];
  }))]));
}
