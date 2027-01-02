// For trying organizations out beside the stand-ins (npm run dev:orgs), and nowhere else: index.js reads this file only with
// BEETLE_STANDIN=1. Who is signed in on this browser, the states a person's organization can be in, and the events of the feed.
//
//   GET  /api/dev/accounts?as=c:dev.acme,c:dev&to=/     signs this browser in with these, the first used last, and goes there
//   POST /api/dev/accounts { accounts: ['c:dev.acme'] } the same; answers { accounts: [{ id, sid }] }, which an app can keep
//   GET  /api/dev/accounts                              who there is
//   POST /api/dev/orgs { away?, blocked?, role?, removed?, sign_in?, new? }       for the account of the request
//   GET  /api/dev/leaving                               what stands in the way of closing this account (onLeaving)
//   POST /api/dev/orgs/event { type, … }                one event of the feed, a message, or a ring, also for another account
import * as auth from './auth.js';
import * as feed from './feed.js';
import * as orgs from './orgs.js';
import * as people from './people.js';
import { onLeaving } from './routes-orgs.js';
import { HttpError, api, bad, id } from './util.js';

const base = process.env.BEETLE_STANDIN_URL;
async function ask(body) {
  const r = await api(`${base}/control`, { method: 'POST', json: body });
  if (!r.ok || r.data?.error) throw new HttpError(400, 'standin', r.data?.error || r.error?.message || 'The stand-ins didn’t take that.');
  return r.data;
}
const list = (v) => (Array.isArray(v) ? v : String(v || '').split(',')).map((x) => String(x).trim().toLowerCase()).filter(Boolean).slice(0, auth.MOST);

export default function routes(on) {
  const signIn = async (req, res, wanted, secure) => {
    const got = [];
    for (const account of list(wanted)) got.push(await ask({ do: 'sign_in', account }));
    if (!got.length) throw bad('Say who: as=c:dev.acme,c:dev');
    return auth.signInHere(req, res, got, secure);
  };
  on('GET', '/api/dev/accounts', async ({ req, res, query, secure }) => {
    if (!query.as) { const body = JSON.stringify(await ask({ do: 'who' })); res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(body); return; }
    await signIn(req, res, query.as, secure);
    res.writeHead(302, { Location: /^\/(?![/\\])/.test(query.to || '') ? query.to : '/' });
    res.end();
  }, { open: true, raw: true, device: true });
  on('POST', '/api/dev/accounts', async ({ req, res, body, secure }) => ({ accounts: await signIn(req, res, body.accounts, secure) }), { open: true, device: true });

  on('POST', '/api/dev/orgs', async ({ session, body }) => {
    const { account } = session;
    const work = orgs.isWork(session);
    if (body.away !== undefined) await ask({ do: 'away', on: body.away === true });
    if (body.sign_in !== undefined) { await ask({ do: 'without', on: body.sign_in === true }); await auth.tokenFor(session, orgs.APP, { fresh: true }).catch(() => {}); }
    if (body.new !== undefined) people.startOver(account, body.new ? null : 'individual');
    if (work && body.role !== undefined) { if (!['owner', 'admin', 'member'].includes(body.role)) throw bad('role: owner, admin or member'); await ask({ do: 'role', account: account.id, role: body.role, manage_admins: body.manage_admins === true }); }
    if (work && body.blocked !== undefined) { await ask({ do: 'blocked', account: account.id, on: body.blocked }); auth.askAgain(session); await auth.tokenFor(session, orgs.APP, { fresh: true }).catch(() => {}); }
    if (work && body.removed === true) await ask({ do: 'removed', account: account.id });
    if (work) await orgs.load(session).catch((e) => e);
    return { ok: true };
  });

  on('GET', '/api/dev/leaving', async ({ session }) => ({ orgs: await onLeaving(session) }));
  on('POST', '/api/dev/orgs/event', async ({ session, body }) => {
    const me = session.account;
    const to = String(body.account || me.id).toLowerCase();                // whose event it is
    if (body.type === 'message') return ask({ do: 'say', from: body.from || (orgs.orgOf(to) ? `c:ana.${orgs.orgOf(to)}` : 'c:ana'), to, text: body.text || 'Hello from the stand-in' });
    if (body.type === 'invite') { await ask({ do: 'invite', account: to, org: body.org || 'globex' }); orgs.mineChanged(me.uuid); feed.tellAccounts(to); return { ok: true }; }
    if (body.type === 'ring') {
      const ringid = `dev-${id(4)}`;
      feed.tell(to, { type: 'call.ring', call: { ringid, invitation: `inv-${id(4)}`, expires_in_ms: 30000, from: { id: body.from || 'si:pebble.acme', uuid: '', kind: 'silicon', name: body.name || 'Pebble', pfp: null }, video: false } });
      setTimeout(() => feed.tell(to, { type: 'call.gone', ringid, reason: 'expired' }), Math.min(30000, Number(body.ms) || 30000)).unref();
      return { ok: true, ringid };
    }
    if (body.type === 'org') { orgs.changed(orgs.orgOf(to) || 'acme', String(body.change || 'profile')); return { ok: true }; }
    if (body.type === 'account.gone') { for (const s of auth.signIns()) if (s.account.id === to) await auth.end(s.sid, ['signed_out', 'by_admin', 'removed', 'blocked'].includes(body.why) ? body.why : 'by_admin'); return { ok: true }; }
    const { account, ...event } = body;
    if (!['me', 'accounts', 'notify', 'rail.unread'].includes(event.type)) throw bad('type: message, ring, invite, org, me, accounts, account.gone, notify or rail.unread');
    if (event.type === 'accounts') feed.tellAccounts(to); else feed.tell(to, event);
    return { ok: true };
  });
}
