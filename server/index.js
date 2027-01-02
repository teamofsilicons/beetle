// Beetle: a Silicon Interface for making, deploying and talking to silicons on this host.
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { config, CORE_APPS, TRANSFER_TIMEOUT, linkInterfaceApp } from './config.js';
import * as auth from './auth.js';
import * as accounts from './accounts.js';
import * as catalog from './catalog.js';
import * as silicons from './silicons.js';
import * as making from './making.js';
import * as sup from './supervisor.js';
import * as interfaces from './interface-routes.js';
import * as siliconRequests from './silicon-requests.js';
import * as whose from './interface-whose.js';
import * as omni from './omni.js';
import * as home from './home.js';
import * as homeChat from './home-chat.js';
import * as homeRouting from './home-routing.js';
import * as minds from './minds.js';
import * as may from './may.js';
import * as orgs from './orgs.js';
import * as people from './people.js';
import * as deviceAccounts from './device-accounts.js';
import registerOrgs from './routes-orgs.js';
import * as activity from './org-activity.js';
import './org-news.js';                     // what open pages hear of an organization
import './org-pushes.js';                   // and what the phones of its people are told
import * as taken from './org-taken.js';     // what ends when a silicon isn't for somebody any more
import './door.js';                         // whom an organization's silicon listens to outside Beetle
import './renames.js';                      // and what follows when somebody is given another handle
import './org-listen.js';                   // what changes at Silicon Organizations, while somebody has Beetle open
import { mindOptions } from './model-options.js';
import * as blocked from './blocked.js';
import registerChat from './routes-chat.js';
import registerSocial from './routes-social.js';
import registerGroups from './routes-groups.js';
import * as groups from './groups.js';
import registerOpen from './routes-open.js';
import registerAccess from './access.js';
import registerSuite from './suite-proxy.js';
import registerDefaults from './default-dna.js';
import registerCelebrations from './celebrations.js';
import * as updates from './updates.js';
import * as rail from './rail.js';
import * as feed from './feed.js';
import * as social from './social.js';
import * as explored from './explored.js';
import * as features from './features.js';
import * as site from './site.js';
import * as phone from './phone.js';
import * as computer from './computer.js';
import * as actions from './actions.js';
import * as versions from './versions.js';
import * as creature from './creature.js';
import * as logbook from './logbook.js';
import * as admin from './admin.js';
import * as hooks from './measure-hooks.js';
import registerTrust, { start as startTrust } from './routes-trust.js';
import { signingOut } from './trust-leave.js';
import * as trust from './trust.js';
import { HttpError, bad, decoded, id, notFound, readRaw, realPhoto, run } from './util.js';

const routes = [];
const on = (method, pattern, handler, opts = {}) => {
  const names = [];
  // Named in the order they appear, as the parts are matched: ":h/files/:path*" is h, then path.
  const re = new RegExp(`^${pattern.replace(/:(\w+)(\*?)/g, (_, n, star) => { names.push(n); return star ? '(.+)' : '([^/]+)'; })}$`);
  routes.push({ method, re, names, handler: hooks.counted(method, pattern, handler, opts), opts });
};
const { interfaceUrl } = silicons;
if (config.isolate && !config.publicUrl) {
  console.error('[beetle] BEETLE_ISOLATE=1 needs BEETLE_PUBLIC_URL: silicons reach Beetle at its public address.');
  process.exit(1);
}
// Anyone may have a Home here only while Homes are walled off from each other.
if (config.open && !config.isolate && !config.dev && !config.standin) {
  console.error('[beetle] BEETLE_OPEN=1 is ignored: without BEETLE_ISOLATE=1 a silicon could read every other Home. Only the owners get a Home.');
  config.open = false;
}

// ---------- account ----------

on('GET', '/api/me', async ({ session: s, req }) => {
  return {
    // With the carbon's photo (and name) from Silicon DM when the sign-in did not carry them.
    account: s ? await social.withPhoto(s) : null,
    mode: s?.mode || null,
    // A member has a Home here and makes silicons; a guest talks to the ones they were invited to.
    // To an app from before organizations a work account is a guest: it has no pages for what an organization's has.
    member: s ? auth.isMember(s.account) && !(s.old && orgs.isWork(s)) : false,
    owner: s ? auth.isOwner(s.account) : false,            // runs this Beetle: also what new silicons start with (default-dna.js)
    host: {
      dev: config.dev, fakeOmni: config.fakeOmni, interface: !!config.interfaceId, owners: s ? (config.owners.length ? config.owners : auth.host().owners) : [],      // not for someone who hasn't signed in
      accountsUrl: config.accountsUrl, ringUrl: config.ringUrl, dmUrl: config.dmUrl, interpreter: !!config.interpreter,
    },
    // The app this host hands out, and whether their phone has it yet.
    download: s ? downloadApp(s.account.id) : null,
    ...trust.brief(s, req),                                            // whether a step waits for them (docs/trust.md, "The shapes")
    ...(s && !s.old ? deviceAccounts.aboutMe(s) : {}),                // where they work, and what they may do there
  };
}, { open: true });
// How somebody new uses Beetle (people.js): as an individual, or in an organization. The other can be had as well, later.
on('POST', '/api/me/start', ({ session, body }) => {
  if (!['individual', 'organization'].includes(body.as)) throw bad('Say how you use Beetle: individual or organization.');
  people.choose(session.account, body.as);
  return { account: session.account, ...deviceAccounts.aboutMe(session) };
});

// Beetle's apps (versions.js): the Android, Mac and Windows ones are files here (web/android/Beetle.apk
// and so on), the iPhone and iPad one a link (BEETLE_IOS_URL). One page, /get, gives a device its own;
// the QR code (web/get/qr.svg) is that page's address.
function downloadApp(carbon) {
  const app = versions.links();
  if (!app.android && !app.ios && !app.macos && !app.windows) return null;
  return { url: '/get', qr: app.qr, macos: app.macos, windows: app.windows, ...phone.appStatus(carbon, app.android && versions.androidRelease(), app.iosRelease, app) };
}
on('GET', '/api/get', () => versions.links(), { open: true });
on('GET', '/api/apps', ({ session }) => versions.appsFor(session.account.id));

// `back`: signing in again from somewhere in Beetle comes back there.
on('GET', '/auth/start', ({ req, res, origin, query }) => {
  res.writeHead(302, { Location: auth.interfaceStart(origin, null, query.back, { add: query.add === '1', want: String(query.want || ''), from: query.from, req }) });
  res.end();
}, { open: true, raw: true });
on('GET', '/auth/callback', async ({ req, res, query, secure }) => {
  const app = auth.appFlow(query.state);          // the Android app's sign-in goes back to the app, however it ends
  try {
    const { back } = await auth.interfaceCallback(query, res, secure, req);
    res.writeHead(302, { Location: back || '/' });
  } catch (e) {
    res.writeHead(302, { Location: app ? auth.appError(app, e) : `/?signin_error=${encodeURIComponent([e.message, e.hint].filter(Boolean).join(' '))}` });
  }
  res.end();
}, { open: true, raw: true });
// The Android app signs in in a browser tab, from here; it gets a one-time code back (auth.js).
on('GET', '/auth/app', ({ req, res, origin, query }) => {
  let to;
  try {
    to = auth.appStart(origin, query, req);
  } catch (e) {
    if (!auth.APPS.includes(String(query.app || ''))) throw e;      // not Beetle's app: answered here, not sent anywhere
    to = auth.appError(query.app, e);
  }
  res.writeHead(302, { Location: to, 'Cache-Control': 'no-store' });
  res.end();
}, { open: true, raw: true });
on('POST', '/api/auth/app/redeem', ({ body, req }) => auth.appRedeem(body, req), { open: true });
on('POST', '/api/auth/manage/start', ({ session }) => auth.manageStart(session));
on('POST', '/api/auth/manage/poll', ({ session, body }) => auth.managePoll(session, String(body.handle || '')));
on('POST', '/api/auth/logout', async ({ req, res, session, body, secure }) => {
  const ending = body.all === true ? auth.beside(req) : [session];
  await signingOut(ending);
  for (const s of ending) if (s?.sid) homeChat.closeAll(s.sid).catch(() => {});
  return auth.logout(req, res, { all: body.all === true, secure });
}, { open: true, device: true });

// ---------- the carbon's Home: where their silicons run and their model accounts live ----------

// What a page shows of a Home. Nothing is made by looking at one: where there is none yet, it is the providers one could
// connect. Limits and use only for who may see them. An app from before organizations gets what it always got.
async function homeFor(session, key, query) {
  const org = may.isOrg(key);
  if (session.old && !org) return home.snapshot(key, query);
  const made = home.exists(key);
  const v = made ? await home.snapshot(key, query) : home.unmade(key);
  const can = { usage: may.may(session, 'usage'), configure: may.may(session, 'configure') };
  return { ...(can.usage ? v : home.withoutUsage(v)), made, key_name: org ? `${may.nameOfHome(key)}’s Home` : 'Your Home', can };
}
// The Home somebody works in, when they have the right this takes (may.js). An organization's people share its Home.
const homeOf = (session, right = 'configure') => { may.need(session, right); return may.keyOf(session); };
sup.onAnswer((handle, carbon) => activity.answered(handle, carbon));
home.watch((key) => { for (const id of may.homeAudience(key)) feed.tell(id, { type: 'home' }); });
on('GET', '/api/home', ({ session, query }) => {
  const key = homeOf(session, 'home');
  if (query.refresh === '1' && home.exists(key)) catalog.clearCatalog(home.omniHome(key));
  return homeFor(session, key, query);
}, { member: true });
on('POST', '/api/home/accounts/:id/ping', ({ session, params }) => home.ping(homeOf(session), params.id), { member: true });
on('GET', '/api/home/targets', ({ session }) => homeRouting.targets(homeOf(session, 'home')), { member: true });
on('POST', '/api/home/chats', ({ session, body }) => { homeOf(session); return homeChat.start(session, body); }, { member: true });
on('POST', '/api/home/chats/:key', ({ session, params, body }) => homeChat.send(session, params.key, body), { member: true });
on('DELETE', '/api/home/chats/:key', ({ session, params }) => homeChat.close(session, params.key), { member: true });
on('GET', '/api/home/routing', ({ session }) => homeRouting.editor(homeOf(session, 'home')), { member: true });
// Back to Omni's lists, or on to its newest: what would change ({ to: 'defaults' | 'latest' }), then do it
// for the lists picked there ({ to, only: [ids], stamp }).
on('POST', '/api/home/routing/reset/preview', ({ session, body }) => homeRouting.resetPreview(homeOf(session), body), { member: true });
on('POST', '/api/home/routing/reset', ({ session, body }) => routed(session, homeRouting.reset(homeOf(session), body)), { member: true });
on('POST', '/api/home/routing/:id/preview', ({ session, params, body }) => homeRouting.preview(homeOf(session), params.id, body), { member: true });
// Every silicon that follows the Home has a changed list with its next message (beetle_runner.py, settle).
const routed = async (session, done) => {
  const saved = await done;
  sup.refreshModelOptions(may.keyOf(session));
  blocked.changed(may.keyOf(session));
  return saved;
};
on('PUT', '/api/home/routing/:id', ({ session, params, body }) => routed(session, homeRouting.save(homeOf(session), params.id, body)), { member: true });
// Several lists in one go: { lists: { id: { revision, models, options } } }.
on('PUT', '/api/home/routing', async ({ session, body }) => ({ categories: await routed(session, homeRouting.saveAll(homeOf(session), body.lists)) }), { member: true });
// Which of the carbon's silicons think with what the Home decides, and which have a choice of their own.
on('GET', '/api/home/followers', ({ session }) => ({ silicons: minds.followers(homeOf(session, 'home')) }), { member: true });
// Who makes silicons, or looks after the Home they are made in.
const toMake = (session) => { if (!may.may(session, 'configure')) may.need(session, 'make'); return may.keyOf(session); };
// What a new silicon is made of when nothing is changed: its minds, their prompts, genes and apps.
on('GET', '/api/blueprint', ({ session }) => { toMake(session); return minds.blueprint(); }, { member: true });
// Whether { advanced } would be taken by POST /api/silicons, as someone fills it in. Nothing is made.
on('POST', '/api/blueprint/check', async ({ session, body }) => { await minds.readSetup(toMake(session), body.advanced); return { ok: true }; }, { member: true });
// A new account for a provider and the first step of signing it in (a link, and a code to type
// there or to bring back). `account` continues one that was started and not finished.
on('POST', '/api/home/connect', async ({ session, body }) => {
  const key = homeOf(session);
  try { return await home.connect(key, String(body.plugin || ''), { account: body.account, method: body.method, slot: body.slot, listens: body.listens === true }); } finally { modelsChanged(key); }
}, { member: true });
on('POST', '/api/home/auth', async ({ session, body }) => {
  const key = homeOf(session);
  const step = await home.next(key, body);
  if (step.kind === 'done') modelsChanged(key);
  return step;
}, { member: true });
on('PATCH', '/api/home/accounts/:id', ({ session, params, body }) => home.rename(homeOf(session), params.id, body.name), { member: true });
on('DELETE', '/api/home/accounts/:id', async ({ session, params }) => {
  const key = homeOf(session);
  try { return await home.remove(key, params.id); } finally { modelsChanged(key); }
}, { member: true });
// What the Home can think with: every model on every connected account, and the kinds of work omni picks for,
// each with the models omni would run it on now, in order.
on('GET', '/api/home/models', ({ session }) => catalog.homeModels(home.omniHome(homeOf(session, 'home'))), { member: true });
const modelsChanged = (key) => { catalog.forgetModels(home.omniHome(key)); blocked.changed(key); sup.refreshModelOptions(key); };
// Dev only (stand-in mode): a pretend account signed out, signed in again, or at its limit for
// { limit } seconds, to see what a chat says when its silicon can't think.
if (config.fakeOmni) on('POST', '/api/dev/home/accounts/:id', ({ session, params, body }) => { const key = homeOf(session); try { return home.pretend(key, params.id, body); } finally { modelsChanged(key); } }, { member: true });
// What each of a silicon's minds runs on right now, read from its runtime's state folder and omni.
on('GET', '/api/silicons/:h/models/now', ({ params, session }) => {
  const spec = silicons.owned(session, params.h);
  const stateDir = path.join(silicons.homeOf(spec.handle), '.silicon', (silicons.anonMode() ? 'anon' : spec.id).replace(/[^\w.-]/g, '_'));
  return catalog.minds(spec, { omniHome: home.omniHome(spec.owner), stateDir, file: silicons.fileOf(spec.handle) });
});

on('GET', '/api/host', async () => {
  const [silicon, appsCli, omniVersion] = await Promise.all([run('silicon', ['--version']), run('silicon-apps', ['--version']), omni.version()]);
  return {
    silicon: silicon.ok ? silicon.stdout.split('\n')[0] : null, siliconApps: appsCli.ok ? appsCli.stdout.split('\n')[0] : null,
    omni: omniVersion, interpreter: !!config.interpreter, dev: config.dev, fakeOmni: config.fakeOmni,
  };
}, { member: true });

// ---------- apps and ids ----------

// The store's apps. A custodian can give their silicon any of them (silicons.installApps).
on('GET', '/api/catalog/apps', ({ query }) => catalog.apps(query.q));
on('GET', '/api/ids/available', ({ query, session }) => accounts.idAvailable(session, String(query.id || '')));

// ---------- silicons ----------

const withStatus = (spec, session) => silicons.view(spec, sup.status(spec.handle), session);

// The silicons a carbon made, then the ones they were invited to.
on('GET', '/api/silicons', ({ session, origin }) => {
  syncFaces(session, origin);                             // a photo changed on Silicon Accounts shows here next time
  return { items: [...silicons.mine(session), ...silicons.shared(session)].map((s) => withStatus(s, session)) };
});

// Everything a new silicon is, set up from its identity alone: the classic base, the usual genes
// and apps, and the models the carbon's Home can run. Then it is checked, ready to deploy.
async function prepare(spec, session) {
  await silicons.applyBase(spec);
  await minds.applySetup(spec);
  if (spec.modelList) {
    spec.omni.models = await silicons.defaultModels(spec.owner);
    spec.omni.default = spec.omni.models[0]?.name || '';
  }
  silicons.save(spec);
  for (const who of may.audience(spec)) rail.changed(who);                       // their open pages list it
  await silicons.materialize(spec, { serverUrl: interfaceUrl() });
  return { ...withStatus(spec, session), check: await silicons.check(spec) };
}

// Before a silicon is made with an id: what an earlier one with that id left behind (from before
// removals took it all, or written after one) goes, so the new one starts clean.
function startClean(handle) {
  if (silicons.exists(handle)) return;
  silicons.vacate(handle);
  social.forget(handle);
  updates.forget(handle);
}

const deploying = new Set();
const removing = new Set();
// Accounts can list a new silicon before its creation request has returned the first STK.
async function withDeployment(handle, run) {
  if (removing.has(handle)) throw new HttpError(409, 'busy', 'It is being removed.');
  if (deploying.has(handle)) throw new HttpError(409, 'busy', 'It is already being deployed.');
  deploying.add(handle);
  try { return await run(); } finally { deploying.delete(handle); }
}

// A line in the log of the organization somebody works in (org-activity.js). Nothing for an individual.
function orgLog(session, what, did, about) {
  const org = orgs.orgOf(session.account.id);
  if (org) activity.log(org, session.account, what, `${session.account.display_name || session.account.id} ${did}`, about);
}

async function requireHome(session) {
  const key = may.keyOf(session);
  if (may.isOrg(key)) {
    if (!home.made(key) || !(await home.ready(key))) throw new HttpError(409, 'home_not_ready', `${may.nameOfHome(key)}’s Home isn’t ready.`, may.may(session, 'configure') ? 'Connect a model account to it first.' : 'Ask an owner or admin to connect a model account.');
  } else if (!(await home.ready(key))) throw new HttpError(409, 'home_not_ready', 'Connect an account to your Home first.', 'A silicon thinks with the accounts in your Home.');
}

// The id a silicon goes by here, from the one that was typed: in an organization it has the organization after a dot, which
// is put there if it is missing. Another organization's is nobody's to make or bring here.
function handleFor(session, typed) {
  const org = orgs.orgOf(session.account.id);
  const given = String(typed || '').trim().toLowerCase().replace(/^si:/, '');
  const own = org && given.endsWith(`.${org}`) ? given.slice(0, -org.length - 1) : given;
  return silicons.HANDLE.test(own) ? (org ? `${own}.${org}` : own) : null;
}
// Who a new silicon of an organization is for, as it was chosen while making it.
function useGiven(use) {
  if (use === undefined || use === null) return { who: null, teams: [], people: [] };
  const list = (v) => (Array.isArray(v) ? [...new Set(v.filter((x) => typeof x === 'string' && x && x.length <= 80))].slice(0, 2000) : []);
  if (typeof use !== 'object' || ![null, undefined, 'everyone', 'chosen'].includes(use.who)) throw bad('Say who can use it: everyone, or the teams and people you choose.');
  return { who: use.who ?? null, teams: list(use.teams), people: list(use.people) };
}

// Making a silicon: its account is created with the carbon as custodian and its key is stored in
// Beetle's private records. A Home needs one connected account first.
// Who made an organization's silicon, by what never changes; `as`: the admin it was made in the name of, when they may not make one there themself.
const makerOf = (session, as = null) => ({ uuid: session.account.uuid, id: session.account.id, name: session.account.display_name || session.account.id, ...(as ? { as } : {}) });

// 202 when it became a question to the owners and admins: { request: { id, state } }.
const orAsked = (fn) => async (ctx) => { const out = await fn(ctx); if (out?.request) ctx.res.statusCode = 202; return out; };
on('POST', '/api/silicons', orAsked(siliconRequests.making(async ({ body, session, origin }) => {
  const key = toMake(session);
  const handle = handleFor(session, body.handle);
  if (!handle) throw bad('An id is 3 to 30 lowercase letters, numbers, hyphens or underscores.');
  const use = may.isOrg(key) ? useGiven(body.use) : null;
  // Its creature: the one the carbon was shown while making it (their page picked the seed), else one
  // picked here. Always in colour. It is painted into a photo of Beetle's and its account is given
  // that picture, so the one on the Review step is the one every app shows.
  const given = body.pfpSeed ? String(body.pfpSeed) : null;
  if (given && !creature.SEED.test(given)) throw bad('A picture’s seed is a lowercase uuid, like crypto.randomUUID() makes.');
  const pfpSeed = given && creature.isColourful(given) ? given : creature.pickSeed();
  // Asked again while it is being made, or after: their app never heard back. It is the same silicon, as it is typed now.
  const on = making.joined('make', handle, key, session.account.id);
  if (on) return on;
  if (silicons.exists(handle)) {
    const there = silicons.load(handle);
    if (!making.sameOne(there, key, given)) throw new HttpError(409, 'exists', `si:${handle} already exists here.`);
    const setup = await minds.readSetup(key, body.advanced);
    if (use) there.use = use;
    if (setup) there.setup = setup;                       // its next deploy writes it
    const nameBefore = there.displayName;
    await silicons.update(there, { displayName: body.displayName, description: body.description });
    if (there.displayName !== nameBefore && there.uuid) accounts.updateSilicon(session, there, { display_name: there.displayName }).catch(() => {});
    return withStatus(there, session);
  }
  return making.make(handle, key, () => withDeployment(handle, async () => {
    await may.fresh(session);
    toMake(session);
    await requireHome(session);
    // What the advanced form changed is checked first: a mistake there leaves no account behind.
    const setup = await minds.readSetup(key, body.advanced);
    startClean(handle);
    const displayName = String(body.displayName || handle).trim().slice(0, 60);
    const photo = paint(handle, pfpSeed, origin);
    let made;
    try {
      made = await accounts.createSilicon(session, { sid: `si:${handle}`, displayName, timezone: body.timezone, teams: use?.teams, pfpUrl: /^https:/.test(photo.pfp) ? photo.pfp : null });
    } catch (e) {
      fs.rmSync(path.join(photoDir, photo.pfpFile), { force: true });
      // The admin in whose name they may make silicons is signed in nowhere: owners and admins are asked instead.
      if (e.code === 'maker_away') return { request: await siliconRequests.askAsPerson(session, { ...body, handle, displayName, pfpSeed }) };
      throw e;
    }
    const { silicon, stk, as } = made;
    // Should Accounts not have taken the picture, it is given it again when its custodian next opens it (syncPhoto).
    const pfpSynced = !/^https:/.test(photo.pfp) || silicon.pfp_url === photo.pfp;
    const spec = silicons.draft({ handle, account: session.account, org: may.isOrg(key) ? { owner: key, maker: makerOf(session, as), use } : null, silicon, description: String(body.description || '').slice(0, 400), displayName, pfpSeed, photo: { ...photo, pfpSynced }, setup });
    silicons.storeKey(handle, stk);
    setFace(handle);
    people.choose(session.account, 'individual');         // who makes one of their own uses Beetle as an individual
    orgLog(session, 'silicon.made', `made ${displayName}${as ? ` in ${as.name}’s name` : ''}.`, { silicon: handle, uuid: silicon.uuid || null, ...(as ? { person: as.uuid, name: as.name } : {}) });
    // It exists from here on. Should writing its files fail, its next deploy writes them.
    try { return await prepare(spec, session); } catch (e) {
      console.error(`si:${handle}: its files were not written yet (${e.message}).`);
      return withStatus(silicons.load(handle), session);
    }
  }), session.account.id);
})), { member: true });

// Reuse the account the custodian reviewed. A silicon already here keeps its whole record and Home.
on('POST', '/api/silicons/adopt', (ctx) => adopt(ctx), { member: true });
async function adopt({ body, session }) {
  const handle = handleFor(session, body.handle);
  if (!handle) throw bad('Which silicon? Give its id, like si:scout.');
  if (may.isOrg(may.keyOf(session))) { await may.fresh(session); may.need(session, 'bring'); }
  const sid = `si:${handle}`;
  if (body.confirm !== sid || !body.uuid) throw bad(`Confirm that you want to reuse ${sid}.`);
  const local = body.here === true ? silicons.owned(session, handle) : null;
  if (!local && silicons.exists(handle)) throw new HttpError(409, 'exists', `${sid} is already here. Select it again to redeploy it.`);
  if (local && local.uuid !== body.uuid) throw bad('This id belongs to a different silicon here.');
  const saved = body.saved === true;
  if ((saved && !local) || [saved, body.rotate === true, body.stk !== undefined].filter(Boolean).length !== 1) throw bad('Choose one way to provide the STK.');
  return withDeployment(handle, async () => {
    await requireHome(session);
    const silicon = (await accounts.listSilicons(session)).find((x) => x.id === sid);
    if (!silicon) throw new HttpError(404, 'not_custodian', `You are not the custodian of ${sid}.`);
    if (silicon.uuid !== body.uuid) throw new HttpError(409, 'changed', `${sid} has changed. Select it again.`);
    let stk;
    if (body.rotate === true) stk = (await accounts.rotateStk(session, silicon)).stk;
    else {
      stk = saved ? silicons.keyOf(handle) : typeof body.stk === 'string' && body.stk.trim();
      await accounts.verifyStk(silicon, stk);
    }
    if (!local) startClean(handle);
    const spec = local ? readAgain(session, local) : silicons.draft({ handle, account: session.account, org: may.isOrg(may.keyOf(session)) ? { owner: may.keyOf(session), maker: makerOf(session) } : null, silicon });
    if (!saved) silicons.storeKey(handle, stk);
    if (!local) orgLog(session, 'silicon.brought', `brought ${spec.displayName || sid} to Beetle.`, { silicon: handle });
    return local ? withStatus(spec, session) : prepare(spec, session);
  });
}
on('GET', '/api/accounts/silicons', async ({ session }) => {
  if (may.isOrg(may.keyOf(session))) may.need(session, 'bring');
  const list = await accounts.listSilicons(session);
  return { items: list.map((s) => ({ id: s.id, uuid: s.uuid, display_name: s.display_name, pfp_url: realPhoto(s.pfp_url), here: silicons.exists(String(s.id).replace(/^si:/, '')) })) };
}, { member: true });

on('GET', '/api/silicons/:h', ({ params, session }) => {
  const spec = silicons.reachable(session, params.h);
  syncPhoto(session, spec);                               // a photo Accounts didn't take yet is given to it again
  return withStatus(spec, session);
});

// Settings: name, about, apps, DNA and the model each isi thinks with.
on('PATCH', '/api/silicons/:h', async ({ params, session, body }) => {
  const spec = silicons.owned(session, params.h);
  const nameBefore = spec.displayName;
  await silicons.update(spec, { displayName: body.displayName, description: body.description, apps: body.apps, dna: body.dna, models: body.models, modelOptions: body.modelOptions, stream: body.stream });
  if (spec.displayName !== nameBefore && spec.uuid) accounts.updateSilicon(session, spec, { display_name: spec.displayName }).catch(() => {});
  return withStatus(spec, session);
});

// What its minds are made of: every prompt, part and gene, now and as it began (minds.js).
on('GET', '/api/silicons/:h/minds', ({ params, session }) => minds.read(silicons.owned(session, params.h)));
on('PATCH', '/api/silicons/:h/minds', async ({ params, session, body }) => minds.read(await minds.change(silicons.owned(session, params.h), body)));
on('POST', '/api/silicons/:h/minds/undo', async ({ params, session }) => minds.read(await minds.undo(silicons.owned(session, params.h))));

// Its photo. The picture is kept here and Silicon Accounts is given its address, so every app shows it.
const PHOTO = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' };
const photoDir = path.join(config.dataDir, 'pfp');
// A silicon's photo changes one at a time, in the order they were asked for: Accounts hears them in
// that order, and no file is removed while a change that came before still waits on Accounts.
const photoTurns = new Map();
function inTurn(handle, fn) {
  const turn = (photoTurns.get(handle) || Promise.resolve()).then(fn);
  const after = turn.catch(() => {});
  photoTurns.set(handle, after);
  after.then(() => { if (photoTurns.get(handle) === after) photoTurns.delete(handle); });
  return turn;
}
// After waiting for Accounts or an upload, don't overwrite newer changes or a replacement with the same id.
function readAgain(session, spec) {
  const cur = silicons.owned(session, spec.handle);
  if (cur.uuid !== spec.uuid || cur.createdAt !== spec.createdAt) throw notFound(`si:${spec.handle} is no longer here.`);
  return cur;
}
// Only a file this silicon uploaded is ever removed, by the name it was written with. Its photo can be
// an address from Accounts too (one brought here keeps its own), and that may name any file here.
const ownName = (spec, name) => new RegExp(`^${spec.handle.replace('.', '\\.')}-[0-9a-f]{10}\\.(png|jpg|webp|gif)$`).test(String(name || ''));
function ownFile(spec, origin) {
  if (spec.pfpFile) return ownName(spec, spec.pfpFile) ? spec.pfpFile : null;
  // Uploaded before Beetle kept the name: only at this Beetle's own address.
  const here = `${config.publicUrl || (config.dev ? '' : origin)}/pfp/`;
  const name = String(spec.pfp || '').startsWith(here) ? spec.pfp.slice(here.length) : '';
  return spec.pfpOwn === true && ownName(spec, name) ? name : null;
}
const unlink = (spec, ...names) => { for (const n of names) if (ownName(spec, n)) fs.rmSync(path.join(photoDir, n), { force: true }); };
const addressOf = (name, origin) => `${config.publicUrl || (config.dev ? '' : origin)}/pfp/${name}`;
// A silicon's creature, painted into a photo of its own: { pfp, pfpFile }.
function paint(handle, seed, origin) {
  fs.mkdirSync(photoDir, { recursive: true });
  const pfpFile = `${handle}-${id(5)}.png`;
  fs.writeFileSync(path.join(photoDir, pfpFile), creature.creaturePng(seed), { mode: 0o644 });
  return { pfp: addressOf(pfpFile, origin), pfpFile };
}

on('PUT', '/api/silicons/:h/photo', siliconRequests.photos(async ({ params, session, req, origin }) => {
  const first = silicons.owned(session, params.h);
  const ext = PHOTO[String(req.headers['content-type'] || '').split(';')[0].trim()];
  if (!ext) throw bad('A photo is a PNG, JPEG, WebP or GIF.');
  // Its turn is taken as it arrives, so a change asked for after it waits even while this upload is
  // still coming. One cut off, or stalled until Node's request timeout, fails, and the next goes on.
  const body = readRaw(req, 2e6);
  body.catch(() => {});                                   // a failed upload is answered in its turn
  return inTurn(params.h, async () => {
    const data = await body;
    if (!data.length) throw bad('That file is empty.');
    let spec = readAgain(session, first);
    fs.mkdirSync(photoDir, { recursive: true });
    const name = `${spec.handle}-${id(5)}.${ext}`;
    const pfp = addressOf(name, origin);
    fs.writeFileSync(path.join(photoDir, name), data, { mode: 0o644 });
    // Accounts is given its address before Beetle shows it. When Accounts can't take it now, it is kept
    // here all the same and given to Accounts later (syncPhoto). An approval Accounts needs is asked for first.
    let synced = true;
    if (spec.uuid && /^https:/.test(pfp)) {
      try { await accounts.updateSilicon(session, spec, { pfp_url: pfp }); } catch (e) {
        if (e.code === 'needs_account_approval') { unlink(spec, name); throw e; }
        synced = false;
      }
    }
    try { spec = readAgain(session, spec); } catch (e) { if (!synced) unlink(spec, name); throw e; }
    // The photo it had goes, and so does one Accounts kept while an upload waited for it. The one
    // Accounts still has stays until Accounts has this one.
    const was = ownFile(spec, origin);
    const kept = spec.pfpSynced === false ? spec.pfpOld : was;
    const pfpOld = synced ? null : kept || null;
    Object.assign(spec, { pfp, pfpOwn: true, pfpFile: name, pfpSynced: synced, pfpOld, pfpMade: false });
    setFace(spec.handle);
    silicons.save(spec);
    unlink(spec, ...[was, kept].filter((n) => n !== pfpOld));
    return withStatus(spec, session);
  });
}), { rawBody: true });
// Taking the photo away brings back the creature it was made with, painted again; one made before
// Beetle drew them, or brought here, goes back to Accounts' own default (the creature of its uuid).
// Accounts is told first and its answer is what is kept, so it never points at a file that is gone.
// A group's picture, set by one of its owners: the file is kept here, where anyone can open it
// (Silicon DM wants a public link), under a name made from the group's id. The body is the picture.
// Answers the chat as Group info shows it. DELETE takes the picture away.
const groupPhoto = (cid) => `group_${crypto.createHash('sha256').update(String(cid)).digest('hex').slice(0, 16)}_`;
const dropGroupPhoto = (cid, url, origin) => {
  const here = addressOf('', origin);
  const name = String(url || '').startsWith(here) ? url.slice(here.length) : '';
  if (/^[\w-]+\.(png|jpg|webp|gif)$/.test(name) && name.startsWith(groupPhoto(cid))) fs.rmSync(path.join(photoDir, name), { force: true });
};
on('PUT', '/api/chats/:cid/picture', async ({ params, session, req, origin }) => {
  const ext = PHOTO[String(req.headers['content-type'] || '').split(';')[0].trim()];
  if (!ext) throw bad('A picture is a PNG, JPEG, WebP or GIF.');
  const data = await readRaw(req, 2e6);
  if (!data.length) throw bad('That file is empty.');
  return keepGroupPhoto(session, decoded(params.cid), data, ext, origin, req);
}, { rawBody: true });
// { seed }: a creature, painted here.
on('POST', '/api/chats/:cid/picture', ({ params, session, body, req, origin }) => {
  if (typeof body.seed !== 'string' || !creature.SEED.test(body.seed) || !creature.isColourful(body.seed)) throw bad('Choose a colourful pixel avatar.');
  return keepGroupPhoto(session, decoded(params.cid), creature.creaturePng(body.seed), 'png', origin, req);
});
async function keepGroupPhoto(session, cid, data, ext, origin, req) {
  const name = `${groupPhoto(cid)}${id(5)}.${ext}`;
  const link = addressOf(name, origin);
  if (!/^https?:\/\//.test(link)) throw bad('Group pictures need Beetle’s public address.', 'Set BEETLE_PUBLIC_URL.');
  fs.mkdirSync(photoDir, { recursive: true });
  fs.writeFileSync(path.join(photoDir, name), data, { mode: 0o644 });
  let done;
  try { done = await social.setPicture(session, cid, link); } catch (e) { fs.rmSync(path.join(photoDir, name), { force: true }); throw e; }
  dropGroupPhoto(cid, done.before, origin);
  return groups.shown(session, done.info, req.headers['user-agent']);
}
on('DELETE', '/api/chats/:cid/picture', async ({ params, session, req, origin }) => {
  const cid = decoded(params.cid);
  const done = await social.setPicture(session, cid, '');
  dropGroupPhoto(cid, done.before, origin);
  return groups.shown(session, done.info, req.headers['user-agent']);
});

on('DELETE', '/api/silicons/:h/photo', (ctx) => pixelFace(ctx));
on('PUT', '/api/silicons/:h/avatar', (ctx) => {
  const seed = ctx.body.pfpSeed;
  if (typeof seed !== 'string' || !creature.SEED.test(seed) || !creature.isColourful(seed)) throw bad('Choose a colourful pixel avatar.');
  return pixelFace(ctx, seed);
});

const pixelFace = ({ params, session, origin }, seed) => inTurn(params.h, async () => {
  const spec = silicons.owned(session, params.h);
  if (spec.pfpMade && (!seed || seed === spec.pfpSeed)) return withStatus(spec, session);
  const chosen = seed || (spec.seedDrawn && spec.pfpSeed);
  const back = chosen ? paint(spec.handle, chosen, origin) : null;
  const toAccounts = back && /^https:/.test(back.pfp) ? back.pfp : null;
  let got = null;
  try {
    got = spec.uuid ? await accounts.updateSilicon(session, spec, { pfp_url: toAccounts }) : null;
  } catch (e) {
    if (back) fs.rmSync(path.join(photoDir, back.pfpFile), { force: true });
    throw e;
  }
  let cur;
  try { cur = readAgain(session, spec); } catch (e) { if (back) fs.rmSync(path.join(photoDir, back.pfpFile), { force: true }); throw e; }
  if (cur.pfp !== spec.pfp) {                                       // a newer photo came in meanwhile: it stays
    if (back) fs.rmSync(path.join(photoDir, back.pfpFile), { force: true });
    return withStatus(cur, session);
  }
  const gone = [ownFile(cur, origin), cur.pfpOld];
  Object.assign(cur, back
    ? { pfpSeed: chosen, seedDrawn: true, pfp: back.pfp, pfpOwn: true, pfpFile: back.pfpFile, pfpSynced: true, pfpOld: null, pfpMade: true }
    : { pfp: realPhoto(got?.pfp_url), pfpOwn: false, pfpFile: null, pfpSynced: true, pfpOld: null, pfpMade: false });
  setFace(cur.handle);
  silicons.save(cur);
  unlink(cur, ...gone);
  return withStatus(cur, session);
});
// A photo Accounts couldn't take when it was uploaded is given to it again when its custodian next
// opens the silicon, one try at a time. Once Accounts has it, the photo Accounts had before goes.
const syncing = new Set();
function syncPhoto(session, spec) {
  if (spec.pfpSynced !== false || !may.may(session, 'manage', spec) || syncing.has(spec.handle)) return;
  syncing.add(spec.handle);
  inTurn(spec.handle, async () => {
    const was = readAgain(session, spec);
    if (was.pfpSynced !== false) return;                           // an upload or a removal since has seen to it
    await accounts.updateSilicon(session, was, { pfp_url: was.pfp });
    const cur = readAgain(session, was);
    const gone = cur.pfpOld;
    Object.assign(cur, { pfpSynced: true, pfpOld: null });
    silicons.save(cur);
    unlink(cur, gone);
  }).catch(() => {}).finally(() => syncing.delete(spec.handle));
}

// A photo its custodian changed on Silicon Accounts (its avatar maker, or a picture set there) is
// taken as its photo here, so Beetle shows what Accounts shows. Asked when they load their silicons,
// every two minutes at most, in the background: the list they get next has it. One whose newer
// photo still waits to reach Accounts (syncPhoto) is left alone, and so is one whose photo Accounts
// could never have had (kept at an address that isn't https).
const faceChecks = new Map();
const faceSet = new Map();                  // handle -> when its photo was last set from here
const setFace = (handle) => faceSet.set(handle, Date.now());
function syncFaces(session, origin) {
  if (session.mode === 'dev' || !auth.isMember(session.account)) return;
  const key = may.keyOf(session);                         // an organization's are looked at by whoever sees them, once for all its people
  if (Date.now() - (faceChecks.get(key) || 0) < 120000) return;
  const asked = Date.now();
  faceChecks.set(key, asked);
  accounts.listSilicons(session).then((list) => {
    for (const acc of list) {
      const handle = String(acc?.id || '').replace(/^si:/, '');
      if (!silicons.exists(handle)) continue;
      inTurn(handle, async () => {
        const spec = silicons.load(handle);
        if (spec.owner !== key || spec.uuid !== acc.uuid || spec.pfpSynced === false) return;
        if ((faceSet.get(handle) || 0) >= asked) return;            // set here since Accounts was asked: its answer is the older one
        if (spec.pfp && !/^https:/.test(spec.pfp)) return;
        const theirs = realPhoto(acc.pfp_url);
        if (theirs === (spec.pfp || null)) return;
        const gone = [ownFile(spec, origin), spec.pfpOld];
        Object.assign(spec, { pfp: theirs, pfpOwn: false, pfpFile: null, pfpSynced: true, pfpOld: null, pfpMade: false });
        silicons.save(spec);
        unlink(spec, ...gone);
      }).catch(() => {});
    }
  }).catch(() => {});                                               // Accounts can't be asked now: next time
}

// Writes the silicon's files from its settings, checks them, installs its apps and starts it.
on('POST', '/api/silicons/:h/deploy', siliconRequests.deploying(hooks.starting(({ params, session }) => making.deploy(silicons.owned(session, params.h), async () => {
  const spec = silicons.owned(session, params.h);
  const say = (step, detail) => sup.notify(spec.handle, { type: 'deploy', step, detail });
  return withDeployment(spec.handle, async () => {
    // What its Home can run may have changed since it was made: a new account, or one removed.
    const models = spec.modelList ? await silicons.defaultModels(spec.owner).catch(() => null) : null;
    if (models?.length) { spec.omni.models = models; if (!models.some((m) => m.name === spec.omni.default)) spec.omni.default = models[0].name; }
    say('files', 'Writing its files');
    const made = await silicons.materialize(spec, { serverUrl: interfaceUrl() });
    say('check', 'Checking the silicon file');
    const checked = await silicons.check(spec);
    if (!checked.ok) return { ok: false, stage: 'check', check: checked, missingGenes: made.missingGenes, silicon: withStatus(spec, session) };
    let apps = [];
    if (config.dev || config.standin) {
      apps = [];                                    // dev mode never installs anything on your machine
    } else {
      say('apps', 'Installing its apps');
      apps = await silicons.installApps(spec, (line) => say('apps', line));
    }
    // Saved onto the spec as it is now: its custodian may have changed it while this ran (a photo, a
    // name, a pick). What was deployed is the spec as it was read; a setting changed since isn't in
    // the file, so it stays pending.
    const cur = silicons.load(spec.handle);
    cur.omni = spec.omni;
    cur.stage = 'deployed';
    cur.pending = silicons.settingsOf(cur) !== silicons.settingsOf(spec);
    cur.deployedAs = silicons.digestOf(spec);
    // What its minds run on until the next deploy, so a pick saved meanwhile is told apart from it.
    cur.deployedModels = Object.fromEntries((spec.isis || []).map((i) => [i.name, i.model || '']));
    cur.deployedOptions = mindOptions(spec);
    minds.deployed(cur, spec);
    cur.desired = 'running';
    cur.deployedAt = new Date().toISOString();
    silicons.save(cur);
    say('start', 'Starting it');
    await sup.restart(spec.handle);
    say('done', 'Running');
    return { ok: true, check: checked, apps, missingGenes: made.missingGenes, silicon: withStatus(cur, session) };
  });
}))));

on('POST', '/api/silicons/:h/action', async ({ params, session, body }) => {
  const spec = silicons.owned(session, params.h);
  if (spec.stage !== 'deployed') throw new HttpError(409, 'not_deployed', 'Finish setting it up and deploy it first.');
  if (removing.has(spec.handle)) throw new HttpError(409, 'busy', 'It is being removed.');
  const action = String(body.action || '');
  if (action === 'pause') {
    spec.desired = 'paused';
    silicons.save(spec);
    await sup.stop(spec.handle, { paused: true });
  } else if (action === 'resume' || action === 'start') {
    spec.desired = 'running';
    silicons.save(spec);
    sup.start(spec.handle);
  } else if (action === 'restart') {
    spec.desired = 'running';
    silicons.save(spec);
    await sup.restart(spec.handle);
  } else {
    throw bad('Actions are pause, resume and restart.');
  }
  return withStatus(spec, session);
});

on('DELETE', '/api/silicons/:h', async ({ params, session, body }) => {
  const spec = silicons.need(session, 'remove', params.h);
  if (body.confirm !== spec.id) throw bad(`To remove it, confirm with its id: ${spec.id}.`);
  if (removing.has(spec.handle)) throw new HttpError(409, 'busy', 'It is already being removed.');
  if (deploying.has(spec.handle)) throw new HttpError(409, 'busy', 'It is being deployed.', 'Remove it once that is done.');
  removing.add(spec.handle);
  try {
    await sup.stop(spec.handle);
    let account = 'kept';
    if (body.deleteAccount && spec.uuid) {
      await accounts.deleteSilicon(session, spec);
      account = 'deleted';
    }
    // Stopped again right before it is moved: a Restart pressed just before this starts it again as the
    // first stop ends, and anything may have while Accounts answered.
    await sup.stop(spec.handle);
    const had = may.audience(spec);
    await silicons.trash(spec);
    if (may.isOrg(spec.owner)) { orgLog(session, 'silicon.removed', `removed ${spec.displayName || spec.id}${account === 'deleted' ? ' and closed its account' : ''}.`, { silicon: spec.handle }); orgs.changed(may.orgIn(spec.owner), 'silicons', { by: session.account.uuid }); }
    for (const who of had) rail.changed(who);
    sup.forget(spec.handle);
    feed.forget(spec.handle);                             // its pages listen to one made again with its id
    // It is removed by now: invite links that can't be dropped are said in the log, as chats that can't
    // be moved are, and are dropped again before a silicon is made with its id.
    try { siliconRequests.forget(spec); } catch (e) { console.error(`si:${spec.handle}: its requests for silicons stay (${e.message}).`); }
    try { social.forget(spec.handle); } catch (e) { console.error(`si:${spec.handle}: its invite links stay where they were (${e.code || e.message}).`); }
    return { ok: true, account };
  } finally {
    removing.delete(spec.handle);
  }
});

// Its logs, all that Beetle kept, a page at a time, and as a file (logbook.js). Its custodian's only. In an organization who opens
// one is in its log: once for as long as they go on reading it.
const reading = new Map();                // "<uuid> <handle>" -> when they last read it
function opensLog(session, handle) {
  const spec = silicons.need(session, 'log', handle);
  const key = `${session.account.uuid} ${handle}`;
  if (may.isOrg(spec.owner) && Date.now() - (reading.get(key) || 0) > 30 * 60000) orgLog(session, 'silicon.log', `opened ${spec.displayName || spec.id}’s work log.`, { silicon: handle });
  if (may.isOrg(spec.owner)) { if (reading.size > 5000) reading.clear(); reading.set(key, Date.now()); }
  return spec;
}
logbook.register(on, opensLog);

// ---------- its files, to read ----------
// The custodian can see what it runs on: the .silicon file and its prompts. Nothing here is edited.

on('GET', '/api/silicons/:h/file', async ({ params, session }) => {
  const spec = silicons.owned(session, params.h);
  return { ...(await silicons.readFile(spec)), check: await silicons.check(spec).catch(() => null) };
});
on('GET', '/api/silicons/:h/files', async ({ params, session }) => ({ items: await silicons.listFiles(silicons.owned(session, params.h)) }));
on('GET', '/api/silicons/:h/files/:path*', async ({ params, session }) => {
  const text = await silicons.readTextFile(silicons.owned(session, params.h), decoded(params.path));
  if (text == null) throw notFound('No such file.');
  return { path: params.path, text };
});

// ---------- chats, calls, people and sharing: routes-chat.js and routes-social.js ----------

registerChat(on);
registerSocial(on);
registerGroups(on);
registerOpen(on);
registerAccess(on);
registerSuite(on);                // Write's and Calc's own front ends ask their APIs here
registerDefaults(on, withDeployment);      // what every new silicon starts with, for this Beetle's owners
rail.register(on);                // the carbon's list of chats
feed.register(on);                // the live feed of their pages, and typing

// ---------- the beetle-interface app (used by the silicon, with its own token) ----------

function asSilicon(req) {
  const m = /^Bearer\s+(bif_[a-f0-9]{48})$/.exec(req.headers.authorization || '');
  const spec = m && silicons.byInterfaceToken(m[1]);
  if (!spec) throw new HttpError(401, 'unauthenticated', 'This is not a silicon on this Beetle host.', 'Run beetle-interface from the silicon’s own folder.');
  return spec;
}
// Whose interface is meant (interface-whose.js): `at`, a carbon it has a chat with, or a group it is in.
const iface = (method, pattern, handler, opts = {}) => on(method, `/api/interface/v1${pattern}`, async (ctx) => {
  const spec = asSilicon(ctx.req);
  const wanted = ctx.query.carbon ?? ctx.body.carbon;
  if (pattern === '/phone' || pattern.startsWith('/phone/')) {
    const { carbon, target } = phone.select(spec, wanted, ctx.query.device ?? ctx.body.device, pattern === '/phone');
    return handler({ ...ctx, spec: { ...spec, target }, carbon });
  }
  // Their Macs and PCs: computer.js finds the one meant, and who its silicon is to them.
  if (pattern === '/computer' || pattern.startsWith('/computer/')) return handler({ ...ctx, spec, carbon: wanted, device: ctx.query.device ?? ctx.body.device });
  // New silicons it asks for: whom it may ask, a chat or not, is silicon-requests.js's to say.
  if (pattern.startsWith('/silicon-requests')) return handler({ ...ctx, spec, carbon: wanted });
  const at = await whose.target(spec, { carbon: wanted, group: ctx.query.group ?? ctx.body.group });
  return handler({ ...ctx, spec, at, carbon: at.carbon });
}, { ...opts, open: true, silicon: true });
interfaces.routes(on, iface);     // what it shows in its chats: changes, versions, taps, screenshots

// ---------- the carbon's phone: the Beetle app for Android (phone.js) ----------
// The app registers the phone and keeps what silicons set on it; a silicon reaches it with
// `beetle-interface phone …` (notifications, where they are, rules by place or time).

phone.routes(on, iface);
// Everything Beetle can do, with what its own carbon uses already (explored.js).
iface('GET', '/features', async ({ spec, origin }) => {
  const used = may.isOrg(spec.owner) ? null : await explored.of(spec, origin);      // what its people use is theirs to say
  const carbon = may.isOrg(spec.owner) ? null : spec.owner;             // an organization's has no one carbon of its own
  return { carbon, page: features.address(origin), used, text: features.markdown({ used, carbon, origin }) };
});
actions.routes(on, iface);        // and what they do with its calendar, contacts, clipboard… (actions.js)
computer.routes(on, iface);       // and their Macs and PCs (computer.js): terminals, commands, files, the screen
siliconRequests.routes(on, iface);  // new silicons it asks a carbon for, which only that carbon makes (silicon-requests.js)

deviceAccounts.routes(on);        // several accounts on one device (device-accounts.js)
if (config.standin) (await import('./dev-orgs.js')).default(on);      // trying them out beside the stand-ins
hooks.register(on);               // what Beetle counts: the card that asks, and what a window tells (docs/analytics.md)
registerTrust(on);                // age, terms, reports, blocking, one's data and leaving (docs/trust.md)
registerCelebrations(on);         // what is celebrated today, and for whom (celebrations.js)
registerOrgs(on, { bring: (session, p) => adopt({ session, body: { handle: p.id, confirm: p.id, uuid: p.uuid, rotate: true } }) });      // organizations (routes-orgs.js)

// ---------- http ----------

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.md': 'text/markdown; charset=utf-8', '.wasm': 'application/wasm', '.vec': 'application/octet-stream', '.apk': 'application/vnd.android.package-archive', '.dmg': 'application/x-apple-diskimage', '.zip': 'application/zip', '.exe': 'application/vnd.microsoft.portable-executable', '.msi': 'application/x-msi', '.msix': 'application/msix', '.msixbundle': 'application/msixbundle' };
// Beetle's apps are downloads, never pages; with their size, so what fetches them shows progress.
const APP_FILE = /^\/(android|macos|windows)\/[^/]+\.(apk|dmg|zip|exe|msi|msix|msixbundle)$/;

// A file the browser already has is not sent again: every file is answered with a weak ETag
// (its size and when it changed) and Last-Modified, and a request that names the same answers
// 304 with no body. "no-cache" files are then checked on every load and cost a few bytes.
const isFile = (file) => { try { const st = fs.statSync(file); return st.isFile() ? st : null; } catch { return null; } };
const validators = (st) => ({ ETag: `W/"${st.size.toString(16)}-${Math.floor(st.mtimeMs).toString(16)}"`, 'Last-Modified': st.mtime.toUTCString() });
function unchanged(req, st, etag) {
  const tags = req.headers['if-none-match'];
  if (tags) return tags.split(',').some((t) => { t = t.trim(); return t === '*' || t.replace(/^W\//, '') === etag.replace(/^W\//, ''); });
  const since = Date.parse(req.headers['if-modified-since'] || '');
  return !Number.isNaN(since) && Math.floor(st.mtimeMs / 1000) * 1000 <= since;
}
function sendFile(req, res, file, st, headers) {
  const v = validators(st);
  if (unchanged(req, st, v.ETag)) { res.writeHead(304, { ...headers, ...v }); return res.end(); }
  res.writeHead(200, { ...headers, ...v });
  return fs.createReadStream(file).on('error', () => res.destroy()).pipe(res);      // a file that can't be read ends this answer, not Beetle
}

const badRequest = (res) => { res.writeHead(400, { 'Content-Type': 'text/plain' }); return res.end('Bad request'); };

function serveStatic(req, res, pathname) {
  let rel;
  try { rel = decodeURIComponent(pathname); } catch { return badRequest(res); }      // a broken %-escape
  const photo = /^\/pfp\/([\w-]+(?:\.[a-z0-9_-]{3,30}-[0-9a-f]{10})?\.(png|jpg|webp|gif))$/.exec(rel);      // an organization's silicon has a dot in its handle
  if (photo) {
    const file = path.join(photoDir, photo[1]);
    const st = isFile(file);
    if (!st) { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('Not found'); }
    return sendFile(req, res, file, st, { 'Content-Type': TYPES[`.${photo[2]}`] || 'image/jpeg', 'Cache-Control': 'public, max-age=31536000, immutable', 'Access-Control-Allow-Origin': '*', 'X-Content-Type-Options': 'nosniff' });
  }
  // The download page is its own small page (web/get); every other address without a file is the app.
  if (rel === '/get' || rel === '/get/') rel = '/get/index.html';
  else if (rel === '/open' || rel === '/open/') rel = '/open/index.html';      // the viewer, a page of its own (web/open)
  // An account's own page address, /@alex.acme/: the app, which opens in that account.
  else if (rel === '/' || /^\/@[\w.-]{1,78}(\/|$)/.test(rel) || !path.extname(rel)) rel = '/index.html';
  const file = path.join(config.webDir, rel);
  const st = file.startsWith(config.webDir + path.sep) ? isFile(file) : null;
  if (!st) {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    return res.end('Not found');
  }
  const font = path.extname(file) === '.woff2';
  return sendFile(req, res, file, st, {
    'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream',
    ...(APP_FILE.test(rel) ? { 'Content-Disposition': `attachment; filename="${path.basename(file)}"`, 'Content-Length': String(st.size) } : {}),
    'Cache-Control': font || rel.startsWith('/vendor/') ? 'public, max-age=604800' : 'no-cache',      // fonts, icons and the emoji search engine rarely change
    // A silicon's tab is a sandboxed frame with no origin of its own, and fonts are only lent across origins when allowed.
    // The viewer's stage (web/open/stage.html) is one too, and loads its libraries from /vendor and /open.
    ...(font || rel.startsWith('/vendor/') || rel.startsWith('/open/') ? { 'Access-Control-Allow-Origin': '*' } : {}),
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'same-origin',
    // The shell may only be framed by itself; silicon tabs are sandboxed frames inside it.
    // The viewer's stage draws files from strangers: it is sandboxed here too, whatever frames it
    // (a developer's Beetle leaves this to the frame's own sandbox attribute). So is the empty page a
    // sheet's JavaScript runs in (web/open/sandbox, Calc's own).
    'Content-Security-Policy': (rel === '/open/stage.html' || rel.startsWith('/open/sandbox/')) && !config.dev ? "sandbox allow-scripts; frame-ancestors 'self'" : "frame-ancestors 'self'",
  });
}

function serveFeatures(req, res, pathname, origin) {
  const plain = pathname.endsWith('.md') || !/text\/html/.test(req.headers.accept || '');
  const text = plain ? features.markdown({ origin }) : features.page(fs.readFileSync(path.join(config.webDir, 'all-features', 'index.html'), 'utf8'), origin, { guides: site.guideFor(), top: site.top('/all-features', auth.sessionOf(req)), foot: site.foot(auth.sessionOf(req)) });
  res.writeHead(200, {
    'Content-Type': plain ? 'text/markdown; charset=utf-8' : TYPES['.html'], 'Content-Length': Buffer.byteLength(text), 'Cache-Control': 'no-cache', Vary: 'Accept, Cookie',
    'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'Content-Security-Policy': "frame-ancestors 'self'",
  });
  res.end(req.method === 'HEAD' ? undefined : text);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > 3e6) { reject(new HttpError(413, 'too_large', 'That request is too large.')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try {
        const v = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        resolve(v && typeof v === 'object' && !Array.isArray(v) ? v : {});
      } catch {
        reject(bad('The request body is not JSON.'));
      }
    });
    req.on('error', reject);
  });
}

// For monitors: whether Beetle runs, and whether it can work (it keeps everything in files, so where they go must take
// them). Never more than that: anybody may ask.
function serveHealth(req, res, ready) {
  let ok = true;
  if (ready) { try { fs.accessSync(config.dataDir, fs.constants.R_OK | fs.constants.W_OK); ok = !closing; } catch { ok = false; } }
  res.writeHead(ok ? 200 : 503, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(req.method === 'HEAD' ? undefined : ok ? 'ok' : 'not ready');
}

// An app from before organizations doesn't say that it knows them (docs/organizations.md, "Older apps"). An address no header
// can be given to, as a stream's, says it by naming its account.
const knowsOrgs = (req, url) => /\borgs\b/.test(String(req.headers['beetle-knows'] || '')) || url.searchParams.has('as') || url.searchParams.has('beside');
// Someone who isn't in their organization any more is signed out of it here.
orgs.watch(({ change, uuid }) => { if (change === 'gone' && uuid) for (const s of auth.signIns()) if (s.account.uuid === uuid) auth.end(s.sid, 'removed').catch(() => {}); });

const OURS = 'That didn’t work, and it’s on our side. Please try again.';
async function handle(req, res) {
  let url;
  try { url = new URL(req.url, 'http://x'); } catch { return badRequest(res); }      // Node accepts some request lines no URL can be made of ("//[")
  if (['/healthz', '/health', '/readyz'].includes(url.pathname) && ['GET', 'HEAD'].includes(req.method)) return serveHealth(req, res, url.pathname === '/readyz');
  // The admin panel has a hostname of its own, where nothing else is; anywhere else there is no panel (admin.js).
  if (admin.serve(req, res, url)) return undefined;
  const secure = req.headers['x-forwarded-proto'] === 'https';
  const origin = `${secure ? 'https' : 'http'}://${req.headers.host}`;
  const isApi = url.pathname.startsWith('/api/') || url.pathname.startsWith('/auth/');
  // Everything Beetle can do (features.js): a page for people, plain text for a silicon that asks for it.
  if (/^\/all-features(\.md|\/)?$/.test(url.pathname) && (req.method === 'GET' || req.method === 'HEAD')) return serveFeatures(req, res, url.pathname, origin);
  // Beetle's site (site.js): "/" for whoever isn't signed in, the guides, the field notes. The rest is the app.
  if (!isApi && site.serve(req, res, url, { origin, session: auth.sessionOf(req) })) return undefined;
  if (!isApi) return serveStatic(req, res, url.pathname);
  res.setHeader('x-beetle-build', versions.build());
  const route = routes.find((r) => r.method === req.method && r.re.test(url.pathname));
  try {
    if (!route) throw notFound('No such endpoint.');
    const params = {};
    route.re.exec(url.pathname).slice(1).forEach((v, i) => { params[route.names[i]] = v; });
    // A browser may only change things from Beetle's own pages: a silicon's tab runs in a sandboxed
    // frame (Origin "null") and other sites have other origins, so neither can act as the carbon.
    if (req.method !== 'GET' && !route.opts.silicon && req.headers.origin && req.headers.origin !== origin) {
      throw new HttpError(403, 'origin_not_allowed', 'That request did not come from Beetle.');
    }
    // Reads too: a page on another site, or a silicon's sandboxed tab, never gets the carbon's data.
    if (!route.opts.silicon && url.pathname.startsWith('/api/') && req.headers['sec-fetch-site'] === 'cross-site') {
      throw new HttpError(403, 'origin_not_allowed', 'That request did not come from Beetle.');
    }
    if (route.opts.silicon && req.headers.origin) throw new HttpError(403, 'origin_not_allowed', 'The interface app is not for browsers.');
    // What is about the device and not about one account (`device`) works for whoever is signed in on it.
    const session = route.opts.device ? auth.sessionOf(req) || auth.beside(req)[0] || null : route.opts.open ? auth.sessionOf(req) : auth.requireCarbon(req);
    // Named and not signed in here: said, and never answered as somebody else, or as nobody.
    if (!session && route.opts.open && !route.opts.device && !route.opts.silicon && /^\/api\/(?!auth\/)/.test(url.pathname) && auth.namesAccount(req)) throw auth.whyNone(req);
    if (session && !route.opts.silicon) {
      people.meet(session.account);
      auth.touch(session, req);
      session.old = !knowsOrgs(req, url);
      // Their organization doesn't allow an app Beetle needs: nothing of Beetle works until it does (auth.js).
      if (!route.opts.device && auth.blockedOf(session)) {
        await auth.unblock(session, url.pathname === '/api/me' ? 5000 : 30000).catch(() => {});
        if (!route.opts.open && !trust.free(url.pathname)) auth.needsApps(session);
      }
      // What they are in their organization is known before anything of it is answered (orgs.js). Signing out needs none of it.
      if (!url.pathname.startsWith('/api/auth/') && url.pathname.startsWith('/api/')) await orgs.ready(session, { now: req.method === 'GET' && /^\/api\/org(\/|$)|\/who$/.test(url.pathname) });
    }
    if (route.opts.member) auth.requireMember(session);
    // Whoever hasn't passed the age step and the terms, or whose account is paused, gets no further (trust.js).
    if (session && !route.opts.silicon && !route.opts.open && !route.opts.device) trust.pass(session, req, url.pathname);
    // A route with rawBody reads or streams the upload itself.
    const body = !route.opts.rawBody && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) ? await readBody(req) : {};
    // Somebody of an organization is here, on this kind of device. A page that is only open isn't somebody.
    if (session && !route.opts.silicon && orgs.isWork(session) && (!url.pathname.endsWith('/here') || body.here === true)) { const d = auth.deviceOf(req.headers['user-agent']); activity.count(session.account, { device: d.kind, app: d.app }); }
    const ctx = { req, res, params, query: Object.fromEntries(url.searchParams), body, session, secure, origin };
    const result = await route.handler(ctx);
    if (route.opts.raw) return undefined;
    res.writeHead(res.statusCode, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });      // 200, unless the route said otherwise
    return res.end(JSON.stringify(result ?? { ok: true }));
  } catch (e) {
    const status = e instanceof HttpError ? e.status : 500;
    if (status === 500) console.error(`[beetle] ${req.method} ${url.pathname}:`, e);
    if (res.headersSent) return res.end();
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    // `details`: what an app said beyond its message (Ring: the state a call invitation is in).
    return res.end(JSON.stringify({ error: { code: e?.code || 'internal', message: status === 500 ? OURS : e.message, hint: e?.hint, details: status === 500 ? undefined : e?.details } }));     // anything can be thrown, even null
  }
}

// Whatever one request does wrong is logged and answered: it never takes Beetle down for everyone else.
const server = http.createServer({ requestTimeout: TRANSFER_TIMEOUT }, (req, res) => {
  // Large transfers can outlast Node's five minutes. Keep that limit for an idle request body.
  if (req.headers['transfer-encoding'] || Number(req.headers['content-length']) > 0) {
    req.setTimeout(300000);
    req.once('end', () => req.setTimeout(0));
  }
  handle(req, res).catch((e) => {
    console.error(`[beetle] ${req.method} ${req.url}:`, e);
    if (res.headersSent) return res.destroy();
    res.writeHead(500, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    return res.end(JSON.stringify({ error: { code: 'internal', message: OURS } }));
  });
});

if (!config.fakeOmni) site.listsFrom(omni.latestDefaults);      // the model board on the site is omni's own
server.listen(config.port, config.bind, () => {
  console.log(`[beetle] http://${config.bind}:${config.port}  data: ${config.dataDir}${config.dev ? '  (dev mode: no sign-in, local only)' : ''}${config.fakeOmni ? '  (stand-in models)' : ''}`);
  if (!config.interpreter) console.log('[beetle] Silicon is not installed here yet: silicon-apps install silicon --yes');
  linkInterfaceApp();
  sup.boot(() => updates.beforeStart(withDeployment)).then(() => { updates.start(); return home.warm(); }).catch((e) => console.error('[beetle] Could not start the silicons or warm Homes:', e));
  people.begin();                 // everybody who is here already is written down
  hooks.start();                  // counting, where it is set up
  startTrust();                   // who was here before there were terms, and what is cleaned up each hour
  activity.begin();               // what an organization keeps, for as long as it keeps it
  taken.begin();                  // who can use which of its silicons, so losing one is noticed
  admin.start();
  phone.boot();                   // pushes to the carbons' phones, for what comes while no page is open
});

let closing = false;
for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, async () => {
    if (closing) return;
    closing = true;
    server.close();
    try { home.stopChecks(); } catch (err) { console.error('[beetle] Could not remember active Homes:', err.message); }
    admin.stop();
    activity.flush();
    orgs.flush();
    await Promise.all([homeChat.closeAll(), hooks.close()]);
    await sup.shutdown();
    process.exit(0);
  });
}
