// Beetle's pages: the site for whoever is not signed in (site.js), the app, the viewer, and the files they are made
// of (web/). They are a site of their own, on another address than Beetle's server, and nothing here asks that server
// for anything: the browser does (web/backend.js). So this runs anywhere: on Vercel (build.mjs, vercel.js), or on a
// machine of one's own (index.js).
//
// A page is sent with the addresses it needs, read here when it is asked for. Nothing about them is built in.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as features from '../server/features.js';
import { accountsPage } from '../server/endpoints.js';
import { filesIn, idOf, isFile, sendFile, sendText, TYPES, typeOf } from '../server/files.js';
import { COMPANY, DEFAULTS, settingOf } from '../web/endpoints.js';
import * as site from './site.js';

export const WEB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../web');
// The apps people download, and which there are, are the server's to give.
export const DOWNLOADS = new Set(['android', 'ios', 'macos', 'windows']);
export const buildOf = (web = WEB) => idOf(web, filesIn(web, DOWNLOADS));
// Files being put in place one after the other are not a build: a new one counts once two looks, ten
// seconds apart, saw the same.
export function settled(look) {
  let now = look();
  let next = now;
  let looked = Date.now();
  return () => {
    if (Date.now() - looked > 10000) {
      looked = Date.now();
      const seen = look();
      if (seen === next) now = seen;
      next = seen;
    }
    return now;
  };
}

// Whether someone is signed in is known only to the server, whose cookie never comes here. The app leaves this one,
// which says that and nothing else (web/backend.js): it only picks what "/" is.
const SIGNED_IN = /(?:^|;\s*)beetle_in=1(?:;|$)/;

const BASE = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin' };
const FRAMED = "frame-ancestors 'self'";                // the shell may only be framed by itself; silicon tabs are sandboxed frames inside it
// The viewer's stage draws files from strangers: it is sandboxed here too, whatever frames it
// (a developer's Beetle leaves this to the frame's own sandbox attribute). So is the empty page a
// sheet's JavaScript runs in (web/open/sandbox, Calc's own).
const alone = (rel) => rel === '/open/stage.html' || rel.startsWith('/open/sandbox/');

// What a file of web/ is sent with. build.mjs gives Vercel the same.
export const LASTING = { 'Cache-Control': 'public, max-age=604800' };      // fonts, icons and the emoji search engine rarely change
export const CHECKED = { 'Cache-Control': 'no-cache' };
// A silicon's tab is a sandboxed frame with no origin of its own, and fonts are only lent across origins when allowed.
// The viewer's stage (web/open/stage.html) is one too, and loads its libraries from /vendor and /open.
export const LENT = { 'Access-Control-Allow-Origin': '*' };
export const headersOf = (rel) => {
  const lasting = rel.endsWith('.woff2') || rel.startsWith('/vendor/');
  return { ...BASE, 'Content-Security-Policy': FRAMED, ...(lasting ? LASTING : CHECKED), ...(lasting || rel.startsWith('/open/') ? LENT : {}) };
};

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// The addresses that are not the usual ones, by the setting's name: what a page is told (web/backend.js).
const changed = (addresses) => Object.fromEntries(Object.entries(addresses).flatMap(([app, parts]) => Object.entries(parts)
  .filter(([part, value]) => value !== DEFAULTS[app][part]).map(([part, value]) => [settingOf(app, part), value])));

// Answers a request handler. `build()`: which build of the pages this is; an open page asks for it now and then
// (/build.json, web/fresh.js) and offers to refresh once it is another.
export function pages({ addresses: usual, given = {}, build = settled(buildOf), dev = false }) {
  let ready = null;
  // Someone's own Silicon Accounts says where its website is, once for as long as this runs.
  const settle = async () => {
    const own = usual.accounts.backend !== DEFAULTS.accounts.backend ? await accountsPage({ addresses: usual, given }) : null;
    if (usual.accounts.backend !== DEFAULTS.accounts.backend && !own) ready = null;           // it did not answer: asked again
    const addresses = own ? { ...usual, accounts: { ...usual.accounts, page: own } } : usual;
    site.setAddresses(addresses);
    const everywhere = [...new Set([`https://*.${new URL(COMPANY).host}`, ...Object.values(changed(addresses))])];
    return {
      addresses,
      told: esc(JSON.stringify(changed(addresses))),
      // What a page's own policy has to name: {{backend}} and the rest, in web/*.html.
      fill: { backend: addresses.beetle.backend, live: addresses.write.backend.replace(/^http/, 'ws'), present: addresses.present.page, company: everywhere.join(' ') },
    };
  };
  // A page of web/, with what it is told. It is made from the file each time: a developer's change shows at once.
  const filled = (file, { told, fill }) => fs.readFileSync(file, 'utf8')
    .replace(/\{\{(backend|live|present|company)\}\}/g, (_, key) => esc(fill[key]))
    .replace('<head>', () => `<head>\n<meta name="beetle-addresses" content="${told}">\n<meta name="beetle-build" content="${build()}">`);

  return async function answer(req, res) {
    const plain = (status, text, more = {}) => { res.writeHead(status, { ...BASE, 'Content-Type': 'text/plain; charset=utf-8', ...more }); res.end(req.method === 'HEAD' ? undefined : text); };
    if (req.method !== 'GET' && req.method !== 'HEAD') return plain(405, 'These are Beetle’s pages. They only answer GET.', { Allow: 'GET, HEAD' });
    let url; let rel;
    try { url = new URL(req.url, 'http://x'); rel = decodeURIComponent(url.pathname); } catch { return plain(400, 'Bad request'); }
    const { addresses, ...rest } = await (ready ||= settle());
    if (/^\/(api|auth|pfp)(\/|$)/.test(rel)) return plain(404, `These are Beetle’s pages. Its server is at ${addresses.beetle.backend}.`);
    if (rel === '/build.json') return sendText(req, res, JSON.stringify({ build: build() }), { ...headersOf(rel), 'Content-Type': TYPES['.json'] });

    const signedIn = SIGNED_IN.test(req.headers.cookie || '');
    // Everything Beetle can do (server/features.js): a page for people, plain text for a silicon that asks for it.
    if (/^\/all-features(\/|\.md)?$/.test(rel)) {
      const text = rel.endsWith('.md') || !/text\/html/.test(req.headers.accept || '');
      const origin = addresses.beetle.page;
      const page = text ? features.markdown({ origin }) : features.page(fs.readFileSync(path.join(WEB, 'all-features/index.html'), 'utf8'), origin, { guides: site.guideFor(), top: site.top('/all-features', signedIn), foot: site.foot(signedIn) });
      return sendText(req, res, page, { ...headersOf(rel), 'Content-Type': TYPES[text ? '.md' : '.html'], Vary: 'Accept, Cookie' });
    }
    if (site.serve(req, res, url, { headers: headersOf('/'), signedIn })) return undefined;

    // The download page and the viewer are pages of their own; every other address without a file is the app.
    let name = rel;
    if (/^\/(get|open)\/?$/.test(rel)) name = `${rel.replace(/\/$/, '')}/index.html`;
    else if (!path.extname(rel)) name = '/index.html';
    const file = path.join(WEB, name);
    const st = file.startsWith(WEB + path.sep) && !DOWNLOADS.has(name.split('/')[1]) ? isFile(file) : null;
    if (!st) return plain(404, 'Not found');
    const headers = { ...headersOf(name), 'Content-Type': typeOf(file) };
    if (!name.endsWith('.html')) return sendFile(req, res, file, st, headers);
    if (alone(name) && !dev) headers['Content-Security-Policy'] = `sandbox allow-scripts; ${FRAMED}`;
    return sendText(req, res, filled(file, rest), headers);
  };
}
