// What a sign-in may use of the carbon's other apps: Briefcase, Write, Calc, Present, DM and Ring.
// Four answers, never mixed up:
//
//   allowed      a token is held
//   not_asked    this sign-in was made before Beetle asked for the app: signing in again fixes it
//   denied       they were asked and said no: the app is not offered inside Beetle, its links open
//                its own website
//   unavailable  the app (or Silicon Accounts) does not answer now
//
// Silicon Accounts answers a sign-in with a token per app the carbon allowed and nothing about the
// rest, so auth.js writes down which ones were asked for (`tokens.asked`). Sign-ins older than that
// have no such list: whatever they lack counts as never asked, so someone who had said no is asked
// one more time and no more.
import './devservices.js';
import { config } from './config.js';
import { HttpError } from './util.js';
import * as auth from './auth.js';

export const APPS = { briefcase: 'Silicon Briefcase', write: 'Silicon Write', calc: 'Silicon Calc', present: 'Silicon Present', dm: 'Silicon DM', ring: 'Silicon Ring' };

// Apps whose things only ever open on their own website. The carbon's sign-in there plays no part
// in Beetle, so their state is always 'denied', whatever the sign-in was asked or holds: every
// version of the phone apps takes that as "its links open the website", with nothing to sign in for.
const ON_THE_WEB = new Set(['present']);

const trim = (u) => String(u).replace(/\/$/, '');
const HEALTH = {
  briefcase: () => trim(process.env.BRIEFCASE_API_URL || 'https://backend.briefcase.teamofsilicons.com'),
  write: () => trim(process.env.WRITE_API_URL || 'https://backend.write.teamofsilicons.com'),
  calc: () => trim(process.env.CALC_API_URL || 'https://backend.calc.teamofsilicons.com'),
  dm: () => trim(config.dmApiUrl),
  ring: () => trim(config.ringApiUrl),
};

// A developer's Beetle has no sign-in to go by: BEETLE_DEV_ACCESS={"calc":"not_asked"} sets one to try.
export const pretend = (() => { try { return JSON.parse(process.env.BEETLE_DEV_ACCESS || '{}') || {}; } catch { return {}; } })();

// What the sign-in itself says of one app; nothing is asked anywhere.
export function granted(session, app) {
  if (ON_THE_WEB.has(app)) return 'denied';
  if (session?.mode === 'dev') return pretend[app] || (auth.hasApp(session, app) ? 'allowed' : 'denied');
  if (auth.hasApp(session, app)) return 'allowed';
  if (!config.interfaceId) return 'denied';                          // this host has no Interface to ask with
  const now = auth.sessionFor(session?.sid);
  return now?.tokens?.asked?.includes(app) ? 'denied' : 'not_asked';
}

// ---------- who is answering ----------
// The modules that talk to an app say when it does not answer, and when it does again. Nothing is
// asked here until then; after that, /api/access tries it itself, so the page hears when it is back.
const down = new Map();                    // app -> when it last failed to answer
export function answered(app, ok) {
  if (ok) down.delete(app); else down.set(app, Date.now());
}
async function isBack(app) {
  try {
    const res = await fetch(HEALTH[app](), { method: 'GET', redirect: 'manual', headers: { 'User-Agent': 'beetle-interface/0.1' }, signal: AbortSignal.timeout(4000) });
    res.body?.cancel().catch(() => {});
    if (res.status >= 500) return false;
    down.delete(app);
    return true;
  } catch { return false; }
}

export async function stateOf(session, app) {
  const state = granted(session, app);
  if (state !== 'allowed') return state;
  return down.has(app) && !(await isBack(app)) ? 'unavailable' : 'allowed';
}

export const signinUrl = (back = '') => `/auth/start?again=1${back ? `&back=${encodeURIComponent(back)}` : ''}`;

export async function access(session) {
  // A sign-in's apps are as of its last refresh: one that is due is made first.
  let accounts = true;
  if (session.mode === 'interface') await auth.tokenFor(session, 'briefcase').catch((e) => { if (e.status === 401) throw e; accounts = false; });
  const apps = {};
  await Promise.all(Object.entries(APPS).map(async ([app, name]) => {
    const state = await stateOf(session, app);
    apps[app] = { state: state === 'allowed' && !accounts ? 'unavailable' : state, name };
  }));
  return { apps: Object.fromEntries(Object.keys(APPS).map((app) => [app, apps[app]])), signin: signinUrl() };
}

// The refusal for a thing in an app this sign-in can't use. `details.state` says which of the three it is.
export function refusal(session, app, code) {
  const name = APPS[app];
  const state = granted(session, app);
  const details = { app, state, signin: signinUrl() };
  if (state === 'denied') return new HttpError(403, code, `${name} isn’t connected to Beetle.`, `It opens on its own website. To use it here, sign in again and allow ${name}.`, details);
  return new HttpError(403, code, `Sign in again to use ${name} here.`, 'It was added after you signed in. Your drafts stay.', { ...details, state: 'not_asked' });
}

// The token for an app, or null when there is none. Accounts not answering is said, not taken for a no.
export async function tokenOf(session, app, fresh = false) {
  if (session?.mode === 'dev' && pretend[app] && pretend[app] !== 'allowed') return null;
  try {
    return await auth.tokenFor(session, app, { fresh });
  } catch (e) {
    if (e.status === 503) throw e;
    return null;
  }
}

export default function register(on) {
  on('GET', '/api/access', ({ session }) => access(session));
}
