// Age, terms, reports, blocking, one's data and leaving: the addresses. What each answers and what the apps show for it is in
// docs/trust.md, "The shapes". `on` is index.js's route table.
import * as auth from './auth.js';
import { config } from './config.js';
import * as measure from './measure.js';
import * as counted from './measure-people.js';
import * as myData from './my-data.js';
import * as forget from './org-forget.js';
import * as orgs from './orgs.js';
import * as reports from './reports.js';
import { onLeaving } from './routes-orgs.js';
import * as acts from './trust-acts.js';
import * as blocks from './trust-blocks.js';
import * as clean from './trust-clean.js';
import * as dev from './trust-dev.js';
import * as guard from './trust-guard.js';
import * as hook from './trust-hook.js';
import * as leave from './trust-leave.js';
import * as limits from './trust-limits.js';
import { DATA } from './trust-words.js';
import * as trust from './trust.js';
import { decoded } from './util.js';

trust.ask('news', (account, seen) => ({ reports: reports.settledSince(account, seen?.reports), acts: acts.newSince(account, seen?.acts) }));
auth.onSaid((account, said) => trust.told(account, said));
// The analytics (measure.js): nothing is said about anybody before they passed the age step, and it goes with them.
counted.ageIs((account) => trust.passed(account));
trust.onAge((account, yes) => { if (yes) measure.welcome(account); else measure.forget(account.uuid, account.id); });
leave.also(({ uuid, id }) => measure.forget(uuid, id));
// What organizations keep of somebody (org-forget.js): of somebody under 18 nothing stays, nor is anything written down again.
leave.also(({ uuid, id, why }) => (why === 'age' ? forget.forgetPerson({ uuid, id }) : forget.forgetWaiting({ uuid, id })));
orgs.keepsOf((who) => !trust.isAway(who));
myData.part('how-you-use-beetle.json', 'What was counted of how you use Beetle', (session) => measure.copyFor(session.account));
// The organizations (routes-orgs.js): an only owner hands theirs on before they go.
const leavingOrgs = async (session) => (auth.hasApp(session, orgs.APP) ? onLeaving(session) : []);
leave.organizations(async (session) => (await leavingOrgs(session)).map((o) => ({ org_id: o.org_id, name: o.name, logo_url: o.logo_url || null, text: DATA.leave.orgs.replaceAll('{name}', o.name), must: o.must })));
leave.guard(async (session) => {
  const o = (await leavingOrgs(session)).find((x) => x.must);
  if (!o) return null;
  const w = o.must === 'offer_ownership' ? DATA.leave.offer : DATA.leave.sign_in;
  return { code: o.must, message: w.text.replaceAll('{name}', o.name), hint: w.hint.replaceAll('{name}', o.name), org_id: o.org_id };
});
// A work account of somebody who passed the steps on their own account, signed in on this device: they aren't asked again.
async function onePerson(session, req) {
  if (!orgs.isWork(session) || trust.passed(session.account)) return;
  for (const own of auth.beside(req).filter((s) => !orgs.isWork(s) && trust.passed(s.account) && auth.hasApp(s, orgs.APP))) {
    const theirs = (await orgs.mine(own).catch(() => null))?.orgs || [];
    if (theirs.some((o) => o.work_account?.uuid === session.account.uuid) && trust.follow(session.account, own.account)) return;
  }
}
// What the other files ask (trust-guard.js).
guard.answers({ mayRun: acts.mayRun, rests: trust.rests, take: (what, who, n) => limits.take(what, who, n), refuse: blocks.refuse, refuseChat: blocks.refuseChat, reachable: blocks.reachable, refuseSilicon: blocks.refuseSilicon, quiet: blocks.quiet, dress: blocks.dress });
const open = { open: true };
const keyOf = (req) => req.headers['beetle-report-key'] || '';

export default function register(on) {
  // ---------- age, terms, and how they stand ----------
  on('GET', '/api/trust', async (ctx) => { await onePerson(ctx.session, ctx.req); return trust.look(ctx); });
  on('POST', '/api/trust/age', (ctx) => trust.age(ctx));
  on('POST', '/api/trust/agree', (ctx) => trust.agree(ctx));
  on('POST', '/api/trust/seen', (ctx) => trust.saw(ctx));
  on('GET', '/api/trust/acts', ({ session }) => ({ items: acts.mine(session.account) }));
  on('POST', '/api/trust/acts/:id/object', ({ session, params, body }) => ({ act: acts.object(session, params.id, body) }));

  // ---------- reports: an invitation can be reported by anybody who has its link ----------
  on('GET', '/api/reports/kinds', () => reports.kinds(), open);
  on('POST', '/api/reports/look', ({ session, req, body }) => { if (!session && !reports.always(body.kind)) limits.take('looks_open', limits.from(req)); return reports.look(session, body); }, open);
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

  if (config.dev || config.standin) on('POST', '/api/dev/trust', (ctx) => dev.put(ctx));
}
// As Beetle starts.
export function start() { trust.begin(); clean.start(); }
