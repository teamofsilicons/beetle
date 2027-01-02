// Where things are and how this host is set up. Everything comes from the environment, with
// defaults that work for `node server/index.js` on a laptop.
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const env = process.env;
const home = os.homedir();

function firstExisting(...candidates) {
  return candidates.find((p) => p && fs.existsSync(p)) || '';
}

const appsBin = path.join(env.SILICON_HOME || home, '.apps', 'bin');

export const config = {
  root,
  port: Number(env.BEETLE_PORT || env.PORT || 4747),
  // Dev mode has no sign-in at all, so it only ever listens on this machine.
  dev: env.BEETLE_DEV === '1',
  // The stand-ins (npm run dev:orgs, test/standins/dev-orgs.js): real sign-ins and real calls, all of them to stand-ins on
  // this machine. Like dev mode it only listens here, installs nothing and has no walls between Homes.
  standin: env.BEETLE_STANDIN === '1',
  // No models: a stand-in answers. For trying the interface without any provider signed in.
  fakeOmni: env.BEETLE_FAKE_OMNI === '1',
  bind: env.BEETLE_DEV === '1' || env.BEETLE_STANDIN === '1' ? '127.0.0.1' : env.BEETLE_BIND || '127.0.0.1',
  publicUrl: (env.BEETLE_PUBLIC_URL || '').replace(/\/$/, ''),
  dataDir: path.resolve(env.BEETLE_DATA || path.join(root, 'data')),
  webDir: path.join(root, 'web'),
  genesDir: path.join(root, 'genes'),
  basesDir: path.join(root, 'bases'),
  binDir: path.join(root, 'bin'),
  runner: path.join(root, 'runner', 'beetle_runner.py'),
  python: env.BEETLE_PYTHON || 'python3',
  appsBin,
  interpreter: env.BEETLE_INTERPRETER
    || firstExisting(path.join(home, '.apps', 'installed', 'silicon', 'bin', 'silicon-interpreter')),

  // An app's website (<app>.teamofsilicons.com) is for a link someone opens; its backend (backend.<app>…) is what Beetle calls.
  accountsUrl: (env.ACCOUNTS_URL || 'https://accounts.teamofsilicons.com').replace(/\/$/, ''),
  accountsApiUrl: (env.ACCOUNTS_API_URL || env.ACCOUNTS_URL || 'https://backend.accounts.teamofsilicons.com').replace(/\/$/, ''),
  appsUrl: (env.SILICON_APPS_URL || 'https://backend.apps.teamofsilicons.com').replace(/\/$/, ''),
  organizationsUrl: (env.ORGANIZATIONS_URL || 'https://organizations.teamofsilicons.com').replace(/\/$/, ''),
  orgsApiUrl: (env.ORGANIZATIONS_API_URL || 'https://backend.organizations.teamofsilicons.com').replace(/\/$/, ''),
  starterUrl: (env.STARTER_API_URL || 'https://backend.starter.teamofsilicons.com').replace(/\/$/, ''),
  ringUrl: (env.RING_URL || 'https://ring.teamofsilicons.com').replace(/\/$/, ''),
  ringApiUrl: (env.RING_API_URL || 'https://backend.ring.teamofsilicons.com').replace(/\/$/, ''),
  dmUrl: (env.DM_URL || 'https://dm.teamofsilicons.com').replace(/\/$/, ''),
  dmApiUrl: (env.DM_API_URL || 'https://backend.dm.teamofsilicons.com/api/v1').replace(/\/$/, ''),
  streamWatchUrl: 'https://stream.teamofsilicons.com/streams/',

  // Signing in requires a registered Silicon Interface (developers.teamofsilicons.com/interfaces).
  interfaceId: env.BEETLE_INTERFACE_ID || '',
  interfaceSecret: env.BEETLE_INTERFACE_SECRET || '',

  // docs/trust.md. From which day (2027-03-01) an older app, which can't show the age step and the terms, stops for whoever
  // was here before them; empty: it doesn't. Other limits against abuse than trust-limits.js has ("invites=100/day,calls=90/hour").
  // And the secret Silicon Accounts signs its news with (trust-hook.js); empty: none is taken.
  termsBy: env.BEETLE_TERMS_BY || '',
  limits: env.BEETLE_LIMITS || '',
  accountsHookSecret: env.BEETLE_ACCOUNTS_HOOK_SECRET || '',

  // Push to the Beetle app on carbons' phones (server/push.js): a Firebase service account key for
  // the app's Firebase project, kept root-only like this host's other secrets. Unset: no push.
  fcmKeyFile: env.BEETLE_FCM_KEY_FILE || '',
  // Push to the Beetle app on iPhones (server/apns.js): an APNs auth key (AuthKey_<key id>.p8) of
  // the Apple developer team the app is signed by, kept root-only too. Unset: no push to iPhones.
  apnsKeyFile: env.BEETLE_APNS_KEY_FILE || '',
  apnsKeyId: env.BEETLE_APNS_KEY_ID || '',
  apnsTeamId: env.BEETLE_APNS_TEAM_ID || '',
  apnsTopic: env.BEETLE_APNS_TOPIC || 'com.teamofsilicons.beetle',
  // Where carbons get the iPhone and iPad app (TestFlight or the App Store), once it is out: silicons
  // are given it next to the Android link. Unset: only the Android link is given.
  iosUrl: /^https:\/\//.test(env.BEETLE_IOS_URL || '') ? env.BEETLE_IOS_URL : '',
  // The maps asked for places near a phone (OpenStreetMap's Overpass), the next when one does not
  // answer: BEETLE_PLACES_URL takes one or several, comma-separated; BEETLE_PLACES=off asks none.
  placesUrls: env.BEETLE_PLACES === 'off' ? [] : (() => {
    const given = String(env.BEETLE_PLACES_URL || '').split(',').map((u) => u.trim()).filter((u) => /^https?:\/\//.test(u));
    return given.length ? given : ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter'];
  })(),
  // OpenStreetMap's place search, asked when none of those maps answers. BEETLE_PLACES_SEARCH_URL
  // names another, or `off`.
  placesSearchUrl: env.BEETLE_PLACES === 'off' || env.BEETLE_PLACES_SEARCH_URL === 'off' ? '' : (/^https?:\/\//.test(env.BEETLE_PLACES_SEARCH_URL || '') ? env.BEETLE_PLACES_SEARCH_URL : (env.BEETLE_PLACES_URL ? '' : 'https://nominatim.openstreetmap.org/search')),

  // Dev mode only: app tokens to try real apps with, e.g. {"ring":"…"}.
  devAppTokens: (() => { try { return JSON.parse(env.BEETLE_DEV_APP_TOKENS || '{}') || {}; } catch { return {}; } })(),

  // Walls between Homes (Linux servers): each Home is a Linux user of its own, and everything it runs
  // is sandboxed by the root helper deploy/beetle-home (installed by deploy/setup-server.sh). Off:
  // everything runs as Beetle's own user, which is only for one person's machine.
  isolate: env.BEETLE_ISOLATE === '1',
  helper: env.BEETLE_HOME_HELPER || '/usr/local/libexec/beetle/beetle-home',
  sandboxPython: env.BEETLE_SANDBOX_PYTHON || '/usr/bin/python3',

  // What the Home of an organization may use, where Homes are walled off: a whole team works in it, so it may use more than
  // one person's. The helper holds it to the ceilings in the server's own file, HOME_MEMORY_CEILING and HOME_CPU_CEILING
  // in /etc/beetle/home.conf, which without a word of root's are what every Home gets (deploy/beetle-home).
  orgHome: { memory: env.BEETLE_ORG_HOME_MEMORY || '2G', cpu: env.BEETLE_ORG_HOME_CPU || '150%' },

  // What Beetle counts, and where it goes (docs/analytics.md). Without the token nothing is counted or sent.
  posthog: {
    token: env.BEETLE_POSTHOG_TOKEN || '',                                                        // the project's, which can only write
    sendUrl: (env.BEETLE_POSTHOG_SEND_URL || 'https://us.i.posthog.com').replace(/\/$/, ''),
    // Nothing is sent from before this day ("2027-02-01", which begins in UTC) or moment. One that can't be read: nothing at all.
    from: env.BEETLE_POSTHOG_FROM || '',
    // For deleting what was counted about somebody, a key that may change persons; for giving them a copy of it, one that may read.
    url: (env.BEETLE_POSTHOG_URL || 'https://us.posthog.com').replace(/\/$/, ''),
    project: /^\d{1,12}$/.test(env.BEETLE_POSTHOG_PROJECT || '') ? env.BEETLE_POSTHOG_PROJECT : '',
    deleteKey: env.BEETLE_POSTHOG_DELETE_KEY || '',
    readKey: env.BEETLE_POSTHOG_READ_KEY || '',
    // Where nobody is counted before they said yes: countries by their two letters, `EEA` for all of it, or `ALL`. Wherever
    // the country is not known it is so too.
    askFirst: env.BEETLE_ASK_FIRST || 'EEA,GB,CH',
    // The address somebody uses Beetle from goes along, for PostHog to look up their country and city and let go of it. Only
    // once PostHog is set up to keep nothing finer than that.
    place: env.BEETLE_MEASURE_PLACE === '1',
    show: env.BEETLE_MEASURE_SHOW === '1',                                                        // prints what goes out, or would
  },

  // Carbons allowed to use this host, e.g. "c:ana,c:bo". Empty: the first carbon to sign in
  // claims the host, and adds others from Host settings.
  // BEETLE_OPEN=1: any carbon who signs in may make a Home and silicons here, not only the owners.
  open: env.BEETLE_OPEN === '1',
  owners: (env.BEETLE_OWNERS || '').split(',').map((s) => s.trim()).filter(Boolean),
};

export const TRANSFER_TIMEOUT = 60 * 60 * 1000;

export const CORE_APPS = [
  { id: 'silicon-accounts', why: 'The silicon’s identity and sign-in for every other app.', inFile: false },
  { id: 'silicon-apps', why: 'How the silicon finds, installs and updates apps.', inFile: false },
  { id: 'dm', why: 'Direct messages. People and silicons reach it here too.', inFile: true },
  { id: 'ring', why: 'Voice calls. The Call button rings the silicon through it.', inFile: true },
  { id: 'briefcase', why: 'Opens files shared in chat.', inFile: true },
  { id: 'ting', why: 'Notifications. Calls and messages from other apps reach the silicon through it.', inFile: false },
  { id: 'silicon-stream', why: 'Live relay of what the silicon is doing.', inFile: false },
  { id: 'beetle-interface', why: 'Lets the silicon shape its own tab in this interface.', inFile: true },
];
// What a new silicon gets besides the core: writing and slides.
export const SUGGESTED_APPS = ['write', 'present'];
// Silicon's own apps, which Beetle installs on the host for everyone: what is on the host's PATH runs
// for Beetle and for every Home. Any other store app is installed inside the Home of the carbon whose
// silicon uses it (silicons.installApps), so every custodian picks their own silicon's apps.
export const HOST_APPS = [...CORE_APPS.map((a) => a.id), ...SUGGESTED_APPS];
export const DEFAULT_BASE = 'beetle:classic';

export function pathEnv() {
  return [config.binDir, appsBin, path.join(home, '.apps', 'installed', 'silicon', 'bin'), env.PATH || '']
    .filter(Boolean).join(path.delimiter);
}

fs.mkdirSync(config.dataDir, { recursive: true, mode: 0o700 });

// A silicon runs `beetle-interface` from its model's own shell, which does not get Beetle's PATH.
// So the command is linked into ~/.apps/bin, where every Silicon app lives. A copy installed from
// the app store is left alone. Dev mode puts nothing on your machine; the silicon is told the path.
export function linkInterfaceApp() {
  if (config.dev || config.standin) return null;
  const target = path.join(config.binDir, 'beetle-interface');
  const link = path.join(appsBin, 'beetle-interface');
  try {
    const st = fs.lstatSync(link, { throwIfNoEntry: false });
    if (st && !st.isSymbolicLink()) return link;                 // a real install wins
    if (st && fs.readlinkSync(link) === target) return link;
    if (st) fs.unlinkSync(link);
    fs.mkdirSync(appsBin, { recursive: true });
    fs.symlinkSync(target, link);
    return link;
  } catch {
    return null;
  }
}
