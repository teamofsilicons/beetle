// Age, terms, reports, blocking, one's data and leaving: the addresses. What each answers and what the apps show for it is in
// docs/trust.md, "The shapes". `on` is index.js's route table.
import { config } from './config.js';
import * as myData from './my-data.js';
import * as reports from './reports.js';
import * as acts from './trust-acts.js';
import * as blocks from './trust-blocks.js';
import * as clean from './trust-clean.js';
import * as dev from './trust-dev.js';
import * as hook from './trust-hook.js';
import * as leave from './trust-leave.js';
import * as limits from './trust-limits.js';
import * as trust from './trust.js';
import { decoded } from './util.js';

trust.ask('news', (account, seen) => ({ reports: reports.settledSince(account, seen?.reports), acts: acts.newSince(account, seen?.acts) }));
const open = { open: true };
const keyOf = (req) => req.headers['beetle-report-key'] || '';

export default function register(on) {
  // ---------- age, terms, and how they stand ----------
  on('GET', '/api/trust', ({ session, req }) => trust.state(session, req));
  on('POST', '/api/trust/age', (ctx) => trust.age(ctx));
  on('POST', '/api/trust/agree', (ctx) => trust.agree(ctx));
  on('POST', '/api/trust/seen', (ctx) => trust.saw(ctx));
  on('GET', '/api/trust/acts', ({ session }) => ({ items: acts.mine(session.account) }));
  on('POST', '/api/trust/acts/:id/object', ({ session, params, body }) => ({ act: acts.object(session, params.id, body) }));

  // ---------- reports: an invitation can be reported by anybody who has its link ----------
  on('GET', '/api/reports/kinds', () => reports.kinds(), open);
  on('POST', '/api/reports/look', ({ session, req, body }) => { if (!session) limits.take('looks_open', limits.from(req)); return reports.look(session, body); }, open);
  on('POST', '/api/reports', (ctx) => reports.send(ctx), open);
  on('GET', '/api/reports', ({ session }) => reports.mine(session));
  on('GET', '/api/reports/:id', ({ session, params, req }) => reports.read(session, params.id, keyOf(req)), open);
  on('POST', '/api/reports/:id/again', ({ session, params, req, body }) => reports.again(session, params.id, { ...body, key: keyOf(req) }), open);

  // ---------- blocking ----------
  on('GET', '/api/blocks', ({ session }) => blocks.list(session));
  on('PUT', '/api/blocks/:id', ({ session, params }) => blocks.block(session, decoded(params.id)));
  on('DELETE', '/api/blocks/:id', ({ session, params }) => blocks.unblock(session, decoded(params.id)));

  // ---------- one's data, and leaving ----------
  on('GET', '/api/my-data', ({ session }) => myData.look(session));
  on('POST', '/api/my-data/copy', ({ session }) => ({ copy: myData.make(session) }));
  on('GET', '/api/my-data/copy/file', ({ session, res }) => myData.serve(session, res), { raw: true });
  on('DELETE', '/api/my-data/copy', ({ session }) => myData.drop(session));
  on('POST', '/api/my-data/leave', ({ session, body }) => leave.leave(session, body));
  on('DELETE', '/api/my-data/leave', ({ session }) => leave.stay(session));

  // ---------- from Silicon Accounts ----------
  on('POST', '/api/hooks/accounts', (ctx) => hook.take(ctx), { open: true, rawBody: true });

  if (config.dev) on('POST', '/api/dev/trust', (ctx) => dev.put(ctx));
}
// As Beetle starts.
export function start() { trust.begin(); clean.start(); }
