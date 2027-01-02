// Opening things inside Beetle (server/open.js): a link's card, a file's bytes, Briefcase, and
// Write and Calc. `on` is index.js's route table; a handler gets
// { req, res, params, query, body, session, origin, secure }. All of it is the signed-in carbon's.
import { config } from './config.js';
import * as open from './open.js';
import * as auth from './auth.js';
import * as briefcase from './briefcase.js';
import * as suite from './suite.js';
import * as apps from './access.js';
import { HttpError, bad, readRaw } from './util.js';

const linkOf = (q) => {
  const u = String(q.u || '');
  if (!u) throw bad('Which link?');
  return u;
};

// A file's stamp (open.js stamp()), when the address carries one.
const versionOf = (q) => (/^[\w-]{10}$/.test(q.v || '') ? q.v : '');
// Entries as the page gets them: a file's address in the viewer carries its stamp (`v`).
const stamped = (session, list) => list.map((e) => (e.type === 'folder' ? e : { ...e, v: open.stamp(session, e) }));

export default function register(on) {
  // ---------- what a link is ----------
  // The card for one link: see open.js card(). `quick=1`: from the link alone, asking no service.
  on('GET', '/api/open/card', ({ session, query, origin }) => open.cardFor(session, linkOf(query), { origin, quick: query.quick === '1' }));
  // Where each service lives, and what this sign-in can open: the page tells links apart itself.
  on('GET', '/api/open/sites', async ({ session, origin }) => ({
    sites: open.sitesFor(origin),
    // What this sign-in was asked and allowed (access.js); nothing is asked of the apps here.
    access: Object.fromEntries(['briefcase', 'write', 'calc'].map((app) => [app, apps.granted(session, app)])),
    briefcase: await briefcase.available(session),
    write: await suite.available(session, 'write'), calc: await suite.available(session, 'calc'),
  }));

  // ---------- a file's bytes ----------
  // A Briefcase file or a file on the web, for the viewer. Never a page: see open.js serve().
  on('GET', '/api/open/file', ({ session, query, req, res, origin }) => open.serve(session, linkOf(query), req, res, { origin, download: query.download === '1', version: versionOf(query), local: config.dev && process.env.BEETLE_OPEN_LOCAL === '1' }), { raw: true });

  // What a Briefcase file's card shows before it is opened: a small picture, or how its text
  // begins (open.js thumb(), peek()). Asked for when the card is looked at, and kept by whoever asked.
  on('GET', '/api/open/thumb', ({ session, query, res, origin }) => open.thumb(session, linkOf(query), res, { origin, version: versionOf(query) }), { raw: true });
  on('GET', '/api/open/peek', async ({ session, query, res, origin }) => {
    const body = JSON.stringify(await open.peek(session, linkOf(query), { origin }));
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': query.v ? 'private, max-age=2592000, immutable' : 'private, max-age=86400', Vary: 'Cookie' });
    res.end(body);
  }, { raw: true });

  // ---------- Briefcase ----------
  // One entry and, for a folder, what it holds. `u` is its address; `cursor` asks for the next page.
  on('GET', '/api/open/briefcase', async ({ session, query, origin }) => {
    const c = open.understand(linkOf(query), origin);
    if (c.kind !== 'briefcase') throw bad('That is not a Briefcase address.');
    const entry = await briefcase.stat(session, c);
    if (entry.type !== 'folder') return { entry: stamped(session, [entry])[0], signedIn: await briefcase.available(session) };
    const held = await briefcase.list(session, entry, c, String(query.cursor || ''));
    return { entry, ...held, items: stamped(session, held.items), signedIn: await briefcase.available(session) };
  });
  // Where browsing starts: the carbon's drives, and what was shared with them.
  on('GET', '/api/open/briefcase/home', async ({ session }) => {
    if (!(await briefcase.available(session))) return { signedIn: false, drives: [], shared: [], site: briefcase.sites.web };
    const [drives, shared] = await Promise.all([briefcase.drives(session), briefcase.shared(session).catch(() => ({ items: [], next: null }))]);
    return { signedIn: true, drives, shared: stamped(session, shared.items), site: briefcase.sites.web };
  });
  on('GET', '/api/open/briefcase/search', async ({ session, query }) => { const got = await briefcase.search(session, query.q); return { ...got, items: stamped(session, got.items) }; });
  // Who may open something (a Briefcase entry, a document, a sheet), and its "anyone with
  // the link" setting. The same shape for all: { shares, link, levels, linkLevels, can }.
  const target = async (session, u, origin) => {
    const c = open.understand(u, origin);
    if (c.kind === 'briefcase') return { c, entry: (await briefcase.stat(session, c)).id };
    if (['write', 'calc'].includes(c.kind) && c.what === 'doc') return { c };
    throw bad('Beetle can’t share that from here.');
  };
  const BRIEFCASE_LEVELS = { levels: ['view', 'edit', 'add', 'full'], linkLevels: ['view'] };
  on('GET', '/api/open/access', async ({ session, query, origin }) => {
    const t = await target(session, linkOf(query), origin);
    if (!t.entry) return suite.access(session, t.c);
    const got = await briefcase.access(session, t.entry);
    return { ...got, link: { ...got.link, level: 'view', url: got.link.url || t.c.web }, ...BRIEFCASE_LEVELS, can: { share: true } };
  });
  // { u, to, level } shares it; with `grant` (a share's id) it changes that share's level instead.
  on('POST', '/api/open/access', async ({ session, body, origin }) => {
    const t = await target(session, linkOf(body), origin);
    open.forget(session);
    if (!t.entry) return body.grant ? suite.relevel(session, t.c, body.grant, { level: body.level }) : suite.share(session, t.c, { to: body.to, level: body.level });
    return body.grant ? briefcase.relevel(session, t.entry, String(body.grant), { to: body.to, level: body.level }) : briefcase.share(session, t.entry, { to: body.to, level: body.level });
  });
  on('DELETE', '/api/open/access', async ({ session, body, origin }) => {
    const t = await target(session, linkOf(body), origin);
    open.forget(session);
    return t.entry ? briefcase.unshare(session, t.entry, body.grant) : suite.unshare(session, t.c, body.grant);
  });
  // { u, on, level?, minutes? }: "anyone with the link".
  on('PUT', '/api/open/link', async ({ session, body, origin }) => {
    const t = await target(session, linkOf(body), origin);
    open.forget(session);
    if (!t.entry) return suite.setLink(session, t.c, { on: !!body.on, level: body.level || 'viewer' });
    const link = await briefcase.setLink(session, t.entry, { on: !!body.on, minutes: body.minutes });
    return { ...link, level: 'view', url: link.url || t.c.web };
  });

  // ---------- Write, Calc ----------
  // A document or a sheet, as the viewer draws it: see suite.js read().
  on('GET', '/api/open/doc', ({ session, query, origin }) => {
    const c = open.understand(linkOf(query), origin);
    if (!['write', 'calc'].includes(c.kind)) throw bad('That is not a document Beetle can open.');
    return suite.read(session, c, query);
  });
  // One picture or file of it, by its name: see suite.js asset().
  on('GET', '/api/open/doc/asset', ({ session, query, req, res, origin }) => {
    const c = open.understand(linkOf(query), origin);
    if (!['write', 'calc'].includes(c.kind)) throw bad('That is not a document Beetle can open.');
    return suite.asset(session, c, String(query.a || ''), req, res);
  }, { raw: true });
  // A change to it: Write { u, markdown, seq } or { u, title }, Calc { u, tab, cells, version }. See suite.js edit().
  on('POST', '/api/open/doc', ({ session, body, origin }) => {
    const c = open.understand(linkOf(body), origin);
    if (!['write', 'calc'].includes(c.kind) || c.what !== 'doc') throw bad('Beetle can’t change that from here.');
    if (typeof body.title === 'string') open.forget(session);      // its card says the old name
    return suite.edit(session, c, body);
  });
  // A picture for a Write document: the request's body is the picture itself, its type in
  // Content-Type. Answers { id, url, src }: see suite.js addPicture().
  on('POST', '/api/open/doc/picture', async ({ session, query, req, origin }) => {
    const c = open.understand(linkOf(query), origin);
    return suite.addPicture(session, c, await readRaw(req, 10e6), req.headers['content-type']);
  }, { rawBody: true });

  // ---------- the viewer in a phone app's web view ----------
  // `{ "to": "home" }`: the same ticket, leading to Beetle's Home page on its own (web/home.html) instead of the viewer.
  on('POST', '/api/open/ticket', ({ session, body }) => {
    if (body?.to !== 'home') return open.ticket(session);
    const t = open.ticket(auth.requireMember(session));
    return { ...t, path: `${t.path}&to=home`, to: 'home' };
  });
  on('GET', '/auth/open', ({ req, res, query, secure }) => {
    let sid = null;
    try { sid = open.redeem(query.t); } catch (e) { if (!(e instanceof HttpError)) throw e; }
    // A browser that is already signed in keeps its own sign-in: a link someone else made must
    // never swap the account a person is using for theirs. (A phone's web view starts signed out.)
    // An app that has several accounts opens its web view for another of them: it says so in a header, which no link can.
    const here = auth.sessionOf(req);
    const swap = /\borgs\b/.test(String(req.headers['beetle-knows'] || ''));
    if (sid && here && here.sid !== sid && !swap) sid = null;
    const page = query.to === 'home' ? '/home.html' : '/open/';      // only ever one of Beetle's own two pages
    const headers = { Location: sid ? page : `${page}#expired=1`, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' };
    // Dev mode has no sign-ins: every request is the dev carbon's.
    if (sid && !config.dev) headers['Set-Cookie'] = [`beetle_sid=${sid}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${60 * 60 * 24 * 60}${secure ? '; Secure' : ''}`, ...(swap ? [`beetle_also=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure ? '; Secure' : ''}`] : [])];
    res.writeHead(302, headers);
    res.end();
  }, { open: true, raw: true });
}
