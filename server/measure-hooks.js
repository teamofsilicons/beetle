// The hooks: where Beetle's server tells what it counts (docs/analytics.md, "The hooks"). All of them are in this file. The
// others only say that something happened, to whoever listens, and know nothing of counting:
//
//   index.js        each route, once it was answered (`counted`), and the start of a silicon (`starting`)
//   auth.js         how a sign-in goes (onSignIn)
//   supervisor.js   a silicon's turn: each step, and its end (onTurn)
//   feed.js         a message that came in, and a call that is over (onHeard)
//
// Nothing here is waited for, and a mistake in it reaches nobody (measure.safely). What is handed on are words of the list and
// numbers, never an object that holds more.
import { org as adminOrg } from './admin-settings.js';
import * as auth from './auth.js';
import { classify } from './blocked.js';
import * as explored from './explored.js';
import * as feed from './feed.js';
import * as people from './measure-people.js';
import * as windows from './measure-window.js';
import * as measure from './measure.js';
import * as orgs from './orgs.js';
import * as members from './people.js';
import * as rail from './rail.js';
import * as records from './records.js';
import * as silicons from './silicons.js';
import * as site from './site.js';
import * as sup from './supervisor.js';
import { HttpError, decoded } from './util.js';

// Whether this is the first time: for what can be asked or heard twice. In memory only.
const seen = new Set();
function first(...what) {
  const key = what.join('|');
  if (seen.has(key)) return false;
  if (seen.size > 20000) seen.clear();
  return !!seen.add(key);
}

// ---------- whose an account is ----------

// What an organization knows of somebody who works in it (measure-people.js, whose).
const roleIn = (p) => (p?.owner ? 'owner' : p?.admin ? 'admin' : p?.team_admin?.length ? 'team_admin' : 'member');
people.whoseIs((account) => {
  const org = orgs.orgOf(account?.id);
  return org && { account: 'work', org: people.orgUuid(org), role: roleIn(orgs.person(org, account.uuid)), ...(org === adminOrg && { who: 'team' }) };
});

// Somebody was given another handle.
members.watch(({ was, id }) => people.renamed(was, id));

// ---------- signing in ----------

// An app signs in in a browser's tab, which says what it runs on, and not which app opened it.
const appOn = (agent = '') => (/Android/.test(agent) ? 'android' : /iPhone|iPad/.test(agent) ? 'ios' : /Macintosh/.test(agent) ? 'macos' : /Windows/.test(agent) ? 'windows' : 'other');
auth.onSignIn((step, p, { account, fresh, req, res }) => measure.safely(() => {
  const door = p?.app ? 'app' : measure.door(p?.from || null);
  if (step !== 'redeemed' && req) windows.signIn(step, { door, req, platform: p?.app && appOn(req.headers['user-agent']) });
  // Who they were on our site until now: known in the browser, and for an app needed a moment later.
  const visitor = step === 'redeemed' ? p?.visitor : step === 'finished' && req && res ? windows.leaving(req, res) : null;
  if (step === 'finished' && p.app) { p.visitor = visitor; return; }
  if (step !== 'finished' && step !== 'redeemed') return;
  if (fresh) measure.arrived(account, { door, visitor, req }); else if (visitor?.id) measure.forgetVisitor(visitor.id);
}));

// ---------- writing to a silicon, and its answer ----------

// The chat of somebody with a silicon here is that silicon's and theirs; any other is a conversation of Silicon DM's. Only to
// find who waits in it.
const chatWith = (handle, carbon) => `s:${handle}|${carbon}`;
const specOf = (id) => records.spec(String(id).replace(/^si:/, ''));
// How a silicon stands to somebody. One that isn't here is shared with them.
const whoseFor = (id) => (account) => { const spec = specOf(id); return spec?.id === `si:${String(id).replace(/^si:/, '')}` ? people.siliconIs(spec, account) : 'shared'; };
// Whose model it is, by its name: as AI accounts are called in our code.
const providerOf = (model) => (/claude|fable|opus|sonnet|haiku/.test(model) ? 'claude' : /gpt|codex/.test(model) ? 'codex' : /gemini|agy/.test(model) ? 'agy' : 'other');
// What it will think with: what was picked for this message, else what it has.
function thinksWith(spec, picked) {
  const now = sup.status(spec.handle);
  const of = (name) => [].concat(now.models?.[name] || spec.omni?.models?.find((m) => m.name === name)?.address || [])[0];
  const model = String((picked ? of(picked) || picked : now.default || of(spec.omni?.default)) || '');
  return { model, provider: providerOf(model) };
}
function wrote({ session, body, req }, chat, more) {
  // Sent again by an app that never heard back: it is the message it was.
  if (!body.nonce || first('sent', chat, body.nonce)) measure.wrote(session, { chat, ...more }, req);
}
function wroteTo(ctx, handle, at) {
  const spec = records.spec(handle);
  wrote(ctx, chatWith(spec.handle, ctx.session.account.id), { whose: people.siliconIs(spec, ctx.session.account), ...thinksWith(spec, ctx.body.model), at });
}

// In which chat a turn is at work: with somebody it answers, or the conversation the message came from that began it.
const chats = new WeakMap();
function chatOf(handle, carbon, turn) {
  if (carbon) return chatWith(handle, carbon);
  if (!chats.has(turn)) { const id = /"conversation_id":\s*"([^"]+)"/.exec(turn.input || '')?.[1]; chats.set(turn, id ? `c:${id}` : null); }
  return chats.get(turn);
}
const NO_TOOL = new Set(['think', 'note', 'plan']);
sup.onTurn((handle, carbon, turn, over) => {
  const chat = chatOf(handle, carbon, turn);
  if (!over) { if (chat) measure.working(chat); return; }
  measure.safely(() => {
    const how = over.stopReason || 'end_turn';
    const outcome = over.error || !['end_turn', 'cancelled'].includes(how) ? 'failed' : how === 'cancelled' ? 'stopped' : 'answered';
    const reason = outcome === 'failed' ? classify(over.error) || 'error' : undefined;
    const told = { outcome, reason, tools: turn.steps.filter((x) => !NO_TOOL.has(x.kind)).length, ...(turn.model && { model: String(turn.model), provider: providerOf(String(turn.model)) }) };
    if (chat && measure.answered(chat, told)) return;
    // Nobody waits there: it is the work of whoever has it, or made it for their organization.
    const spec = records.spec(handle);
    const whose = carbon || spec?.maker?.id || spec?.owner;
    if (!spec || !whose) return;
    const begun = Date.parse(turn.startedAt);
    const step = turn.steps[0] ? Date.parse(turn.steps[0].at) - begun : undefined;
    measure.turn(whose, { ...thinksWith(spec), ...told, way: !chat ? 'alone' : /^c:g:/.test(chat) ? 'group' : 'chat', whose: people.siliconIs(spec, { id: whose }), first_ms: step, ms: Date.now() - begun });
  });
});

feed.onHeard((session, { message, key, call, other }) => measure.safely(() => {
  const { account } = session;
  if (message) {
    if (key.startsWith('s:')) { if (message.role === 'silicon') measure.spoke(`${key}|${account.id}`); } else if (message.from?.kind === 'silicon' && message.role !== 'user') measure.spoke(key, { whose: whoseFor(message.from.id) });
    return;
  }
  // A call, as the log has it: over, a moment ago, and said once.
  if (!call?.ended || Date.now() - Date.parse(call.ended) > 600e3 || !first('call', account.uuid, call.ringid)) return;
  const others = [...new Set([other?.id, call.from?.id, ...call.people.map((x) => x.id)])].filter((id) => id && id !== account.id);
  const silicon = others.find((id) => /^si:/.test(id));
  measure.say(session, 'call_ended', {
    how: call.how, whom: !silicon ? 'people' : others.every((id) => /^si:/.test(id)) ? 'silicon' : 'both', call: call.video ? 'video' : 'audio',
    minutes: measure.minutes(call.ms || 0), ...(call.ms != null && { seconds: Math.round(call.ms / 1000) }),
  });
  if (silicon && call.how === 'answered') measure.say(session, 'silicon_talked', { way: 'call', whose: whoseFor(silicon)(account) });
}));

// ---------- making a silicon ----------

const sources = new Map();                 // handle -> where it comes from, when not from the form: 'request' or 'adopted'
const from = (silicon, source) => { if (silicon?.handle) sources.set(silicon.handle, source); };
const starts = new Set();
// Around what deploys a silicon, whoever asks for it. Only its first start says something; later ones are updates.
export const starting = (fn) => async (ctx) => {
  const handle = String(ctx.params.h);
  if (starts.has(handle) || records.spec(handle)?.stage !== 'setup') return fn(ctx);
  starts.add(handle);
  const at = Date.now();
  let stage = 'files';
  const off = sup.subscribe(handle, (e) => { if (e.type === 'deploy' && ['files', 'check', 'apps', 'start'].includes(e.step)) stage = e.step; });
  const say = (ok) => {
    off();
    starts.delete(handle);
    measure.say(ctx.session, 'silicon_started', { outcome: ok ? 'running' : 'failed', ...(!ok && { stage }), source: sources.get(handle) || 'form', took: measure.took(Date.now() - at) }, ctx.req);
    if (ok) sources.delete(handle);
  };
  let got;
  try { got = await fn(ctx); } catch (e) { say(false); throw e; }
  say(got.ok === true);
  return got;
};

// ---------- AI accounts ----------

const signingIn = new Map();               // uuid|account -> its provider
const PLUGINS = { 'claude-code': 'claude', codex: 'codex', antigravity: 'agy', agy: 'agy' };
function connecting({ session, body, req }, { got, error }) {
  const provider = got?.provider || PLUGINS[body.plugin] || 'other';
  if (error && error.status < 500 && error.code !== 'not_installed') return;      // nothing was begun
  measure.trying(session, provider, req);
  if (error) { measure.tried(session, provider, 'failed'); return; }
  if (signingIn.size > 5000) signingIn.clear();
  if (got.step?.account) signingIn.set(`${session.account.uuid}|${got.step.account}`, provider);
  if (got.step?.kind === 'done') connected({ session, body: { account: got.step.account }, req }, { got: got.step });
}
function connected(ctx, { got }) {
  if (got?.kind !== 'done') return;
  const key = `${ctx.session.account.uuid}|${got.account || ctx.body.account}`;
  const provider = signingIn.get(key);
  if (!provider) return;
  signingIn.delete(key);
  const status = String(got.status || '');
  const outcome = /cancel/i.test(status) ? 'left' : /fail|error|expire|denied/i.test(status) ? 'failed' : 'connected';
  measure.tried(ctx.session, provider, outcome);
  if (outcome === 'connected' && orgs.isWork(ctx.session)) changed('home_connected')(ctx);
}

// ---------- what is said of a route ----------

const invited = (what) => ({ session, req }) => measure.say(session, 'invite_made', { what }, req);
// Taken up once, however often it is asked. Asking to be let in counts: what comes of it is somebody else's doing.
const accepted = (what) => ({ session, req, params }) => { if (first('accepted', session.account.uuid, params.token || params.id)) measure.say(session, 'invite_accepted', { what }, req); };
function changed(...what) {
  return ({ session, req }) => { const { role } = people.whose(session.account); for (const one of what) measure.say(session, 'organization_changed', { what: one, role }, req); };
}

// Each is called after its route was answered: with what it was asked, and { got, at }, where `at` is when it was asked.
const SAYS = {
  'POST /api/feed/:tab/here': ({ session, body, req }) => { if (body.here === true) measure.opened(session, { notices: ['on', 'off'].includes(body.notices) ? body.notices : 'unknown' }, req); },
  'POST /api/silicons/:h/chat': (ctx, { at }) => wroteTo(ctx, ctx.params.h, at),
  'POST /api/chats/:cid/chat': (ctx, { at }) => {
    const cid = decoded(ctx.params.cid);
    const key = rail.keyOf(ctx.session, cid) || `c:${cid}`;
    if (key.startsWith('s:')) { wroteTo(ctx, key.slice(2), at); return; }
    const other = rail.directOther(ctx.session, cid);
    // With a silicon on another Beetle we may not hear of its answer, when they are gone by then.
    if (!other) wrote(ctx, `c:${cid}`, { way: 'group', at }); else if (/^si:/.test(other.id)) wrote(ctx, `c:${cid}`, { whose: 'shared', sure: false, at });
  },

  'POST /api/home/connect': connecting,
  'POST /api/home/auth': connected,
  'POST /api/silicons': ({ body }, { got }) => { if (body.request) from(got, 'request'); },
  'POST /api/silicon-requests/:id/create': (ctx, { got }) => from(got.silicon, 'request'),
  'POST /api/silicons/adopt': (ctx, { got }) => from(got, 'adopted'),
  'POST /api/org/silicons/bring': (ctx, { got }) => from(got?.silicon || got, 'adopted'),

  'POST /api/silicons/:h/share': (ctx) => { if (ctx.body.off !== true) invited('silicon')(ctx); },
  'POST /api/invites/:token/accept': accepted('silicon'),
  'POST /api/chats': (ctx, { got }) => { if (got.kind === 'group') invited('group')(ctx); },
  'POST /api/chats/:cid/members': invited('group'),
  'POST /api/chats/:cid/link': invited('group'),
  'POST /api/join/:token': accepted('group'),
  'POST /api/chat-invitations/:kind/:id/:answer': (ctx) => { if (ctx.params.kind === 'group' && ctx.params.answer === 'accept') accepted('group')(ctx); },

  'POST /api/orgs': ({ session, req, body }) => { if (first('org', session.account.uuid, body.key)) measure.say(session, 'organization_made', {}, req); },
  'POST /api/org-invites/:id/accept': accepted('organization'),
  'POST /api/org-links/:token/join': accepted('organization'),
  'POST /api/org/invites': (ctx, { got }) => { if (got.results.some((x) => x.ok)) { invited('organization')(ctx); changed('member_invited')(ctx); } },
  'POST /api/org/links': (ctx) => { invited('organization')(ctx); changed('member_invited')(ctx); },
  'PATCH /api/org': changed('setting_changed'),
  'PATCH /api/org/settings': (ctx) => changed(...[ctx.body.rights && 'right_changed', (ctx.body.use !== undefined || ctx.body.guests !== undefined) && 'setting_changed'].filter(Boolean))(ctx),
  'PATCH /api/org/members/:uuid': (ctx) => changed(...[(ctx.body.admin !== undefined || ctx.body.manage_admins !== undefined || ctx.body.team_admin !== undefined) && 'role_changed', ctx.body.teams !== undefined && 'team_changed'].filter(Boolean))(ctx),
  'DELETE /api/org/members/:uuid': changed('member_removed'),
  'PUT /api/org/members/:uuid/silicons/:h': changed('silicon_shared'),
  'DELETE /api/org/members/:uuid/silicons/:h': changed('silicon_shared'),
  'PUT /api/silicons/:h/who': changed('silicon_shared'),
  'POST /api/org/teams': changed('team_made'),
  'PATCH /api/org/teams/:id': changed('team_changed'),
  'DELETE /api/org/teams/:id': changed('team_removed'),
  'POST /api/org/owners': (ctx) => { if (['accept', 'step_down'].includes(ctx.body.do)) changed('role_changed')(ctx); },
  'POST /api/org/leave': changed('member_left'),
};
// The same for one that failed: { error, at }. A request that was refused is somebody's own, and says nothing here.
const SAYS_FAILED = {
  'POST /api/home/connect': connecting,
  'POST /api/silicons': ({ session, body, req }, { error, at }) => { if (error.status >= 500) measure.say(session, 'silicon_started', { outcome: 'failed', stage: 'account', source: body.request ? 'request' : 'form', took: measure.took(Date.now() - at) }, req); },
};
export const spokenOf = () => [...Object.keys(SAYS), ...Object.keys(SAYS_FAILED)];      // for the test: each is a route there is

// Around each route of index.js. A stream, a file and what a silicon asks for are left as they are.
export function counted(method, pattern, handler, opts) {
  measure.know({ routes: [pattern] });
  if (opts.raw || opts.silicon) return handler;
  const name = `${method} ${pattern}`;
  return async (ctx) => {
    const at = Date.now();
    let [got, error] = [undefined, null];
    try { got = await handler(ctx); } catch (e) { error = { thrown: e, status: e instanceof HttpError ? e.status : 500, code: e?.code }; }
    measure.safely(() => {
      (error ? SAYS_FAILED : SAYS)[name]?.(ctx, { got, error, at });
      if (!opts.rawBody) measure.request(pattern, { status: error?.status, code: error?.code, ms: Date.now() - at, who: ctx.session });
    });
    if (error) throw error.thrown;
    return got;
  };
}

// ---------- beginning and ending ----------

// Which features an account uses: of the silicons they look after, or may use in their organization.
async function featuresOf(session) {
  const used = new Set();
  for (const spec of silicons.mine(session).slice(0, 10)) for (const [id, words] of Object.entries(await explored.of(spec, '', session.account.id))) if (words) used.add(id);
  return [...used];
}
export function start() {
  measure.know({ pages: ['/', '/power-users', '/about', '/all-features', '/get', '/guides', '/blog', ...[...site.guides(), ...site.posts()].map((x) => x.path)], features: featuresOf });
  measure.start();
}
export const register = (on) => windows.register(on);
export async function close() { windows.close(); await measure.close(); }
