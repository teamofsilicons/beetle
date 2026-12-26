// This Beetle's addresses: web/endpoints.js has them all, and here is what this machine was told to use instead
// (a flag, the environment, addresses.json). The server reads them once, at its start; so do the pages when they
// run on a machine of their own (pages/index.js). On Vercel only the environment can say something.
import fs from 'node:fs';
import path from 'node:path';
import { DEFAULTS, checked, endpoints, settingOf, variableOf } from '../web/endpoints.js';

const SETTINGS = Object.entries(DEFAULTS).flatMap(([app, parts]) => Object.keys(parts).map((part) => settingOf(app, part)));

// `--name value` and `--name=value`, for the names above. Anything else on the command line is a mistake worth stopping for.
export function flagsIn(args) {
  const out = {};
  for (let i = 0; i < args.length; i++) {
    const [, name, joined] = /^--([a-z-]+)(?:=(.*))?$/.exec(args[i]) || [];
    if (!SETTINGS.includes(name)) throw new Error(`Beetle has no option ${args[i]}. It takes: ${SETTINGS.map((s) => `--${s}`).join(', ')}.`);
    const value = joined ?? args[i += 1];
    if (!value) throw new Error(`--${name} needs an address after it.`);
    out[name] = value;
  }
  return out;
}

export function savedIn(dir) {
  const file = path.join(dir, 'addresses.json');
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch { return {}; }
  const got = JSON.parse(text);
  const unknown = Object.keys(got).find((k) => !SETTINGS.includes(k));
  if (unknown) throw new Error(`${file}: there is no "${unknown}". It takes: ${SETTINGS.join(', ')}.`);
  return got;
}

// The names these had before. Whoever still sets one means a service of their own, and without it Beetle would use Team
// of Silicons' with their secrets: it stops, and says the name there is now.
const BEFORE = {
  BEETLE_PUBLIC_URL: 'SILICON_BEETLE_URL and SILICON_BEETLE_BACKEND_URL', ACCOUNTS_URL: 'SILICON_ACCOUNTS_BACKEND_URL', SILICON_APPS_URL: 'SILICON_APPS_BACKEND_URL',
  STARTER_API_URL: 'SILICON_STARTER_BACKEND_URL', RING_URL: 'SILICON_RING_URL', RING_API_URL: 'SILICON_RING_BACKEND_URL', DM_URL: 'SILICON_DM_URL', DM_API_URL: 'SILICON_DM_BACKEND_URL',
  BRIEFCASE_WEB_URL: 'SILICON_BRIEFCASE_URL', BRIEFCASE_API_URL: 'SILICON_BRIEFCASE_BACKEND_URL', WRITE_URL: 'SILICON_WRITE_URL', WRITE_API_URL: 'SILICON_WRITE_BACKEND_URL',
  CALC_URL: 'SILICON_CALC_URL', CALC_API_URL: 'SILICON_CALC_BACKEND_URL', TING_API_URL: 'SILICON_TING_BACKEND_URL',
};

// Answers { addresses, given }. `given` is what was set here, by the variable's name: silicons' own programs are
// told the same (sandbox.js). `usual` stands in for a default, as in dev mode.
export function read({ args = [], env = {}, saved = {}, usual = {} } = {}) {
  const flags = flagsIn(args);
  const old = Object.keys(BEFORE).find((k) => env[k]);
  if (old) throw new Error(`Beetle no longer reads ${old}. Set ${BEFORE[old]} instead.`);
  const given = {};
  const addresses = endpoints((setting, variable) => {
    const value = flags[setting] || env[variable] || saved[setting];
    if (value) given[variable] = String(value).trim().replace(/\/$/, '');
    return value || usual[setting];
  });
  return { addresses, given };
}

// Where Silicon Accounts signs people in: its website. Accounts itself says so, so whoever runs their own gives
// Beetle its backend's address and nothing more. Set here, nobody is asked. Null while Accounts doesn't answer.
export async function accountsPage({ addresses, given }) {
  if (given[variableOf('accounts', 'page')]) return addresses.accounts.page;
  try {
    const r = await fetch(`${addresses.accounts.backend}/.well-known/openid-configuration`, { signal: AbortSignal.timeout(20000), redirect: 'error' });
    return checked(new URL((await r.json()).authorization_endpoint).origin, 'authorization_endpoint');
  } catch { return null; }
}

// In dev mode both run on this computer: the server at its port, the pages at the next.
export const onThisComputer = (port, pagesPort) => ({ 'beetle-backend-url': `http://127.0.0.1:${port}`, 'beetle-url': `http://127.0.0.1:${pagesPort || port + 1}` });
