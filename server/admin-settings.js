// How this host's admin panel is set up (docs/admin.md). Everything comes from the environment; without
// BEETLE_ADMIN_URL there is no panel, on any address.
import { config } from './config.js';

const env = process.env;
const LOCAL = /^(127\.0\.0\.1|localhost|[a-z0-9-]+\.localhost)$/;
const loopback = ['127.0.0.1', '::1', 'localhost'].includes(config.bind);

// The panel's own address, or null. Plain http only for a name that can't be anything but this machine, while Beetle
// listens on this machine alone: for trying the panel where it is made.
export function addressFrom(given, { publicUrl = config.publicUrl, local = loopback } = {}) {
  if (!given) return null;
  let url;
  try { url = new URL(given); } catch { return null; }
  if (url.pathname !== '/' || url.search || url.hash || url.username || url.password) return null;
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local && LOCAL.test(url.hostname))) return null;
  // A hostname of its own, never Beetle's: what Beetle's pages may do must say nothing about this one.
  if (publicUrl) { try { if (new URL(publicUrl).hostname === url.hostname) return null; } catch { /* not an address */ } }
  return { origin: url.origin, host: url.host, secure: url.protocol === 'https:' };
}

export const address = addressFrom(env.BEETLE_ADMIN_URL);
if (env.BEETLE_ADMIN_URL && !address) console.error('[beetle] BEETLE_ADMIN_URL is ignored: it has to be an https address of its own hostname, without a path. There is no admin panel.');

// Whether a request came to the panel's hostname. The name has to be exactly it; nothing else is read for it
// (X-Forwarded-Host says whatever the asker likes).
export const isHost = (host) => !!address && typeof host === 'string' && host.toLowerCase().replace(/\.(?=:|$)/, '') === address.host;

// The organization whose members look after people here.
const ORG = /^[a-z0-9_-]{3,30}$/;
export const org = ORG.test(env.BEETLE_ADMIN_ORG || '') ? env.BEETLE_ADMIN_ORG : 'tos';
// A right of its own, besides getting in and besides changing something: what is about children's safety. Whoever has it is
// named here by the uuid of their account, which nobody can take over; being an owner doesn't give it.
const accounts = (list) => new Set((list || '').toLowerCase().split(/[\s,]+/).filter((x) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(x)));
export const rights = { safety: accounts(env.BEETLE_ADMIN_SAFETY) };
// Who reads what people reported and what was decided about an account: owners, admins, and whoever has the right `safety`.
// Every other member hears how many wait, and of an account or a silicon only that it is stopped.
export const reads = (me) => me.role !== 'member' || me.rights.includes('safety');
// Who hears of a new report on their own devices, at any time of day (admin-notice.js): accounts by uuid too.
export const notices = accounts(env.BEETLE_ADMIN_NOTICES);
export const organizationsApi = (env.ORGANIZATIONS_API_URL || 'https://backend.organizations.teamofsilicons.com').replace(/\/$/, '');

// PostHog, asked by the server only. The key is a personal one that may read queries; it goes nowhere else.
export const posthog = {
  url: (env.BEETLE_POSTHOG_URL || 'https://us.posthog.com').replace(/\/$/, ''),
  project: /^\d{1,12}$/.test(env.BEETLE_POSTHOG_PROJECT || '') ? env.BEETLE_POSTHOG_PROJECT : '',
  key: env.BEETLE_POSTHOG_READ_KEY || '',
};

// Milliseconds. `look`, `change`: how old the organization's word may be for looking and for changing something (never: it is
// asked right then).
export const LIFE = { most: 8 * 3600e3, idle: 3600e3, look: 60e3, change: 0, refused: 10 * 60e3 };
