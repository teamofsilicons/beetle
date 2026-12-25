// Beetle's site, for whoever is not signed in: the landing page at "/", the power users' page, the guides
// (/guides) and the field notes (/blog), and what search engines and other agents read (sitemap.xml,
// robots.txt, llms.txt). Every guide and note is also plain Markdown at its address + ".md".
//
//   site/pages/*.html        the two designed pages
//   site/words/guides/*.md   one file per guide: its name is its address. A few "key: value" lines, "---", the words
//   site/words/blog/*.md     the same, with a `date`; newest first. Its picture is web/site/plates/NAME.jpg
//   web/site/                styles, scripts and pictures
//
// Someone signed in gets the app at "/", and this page at /about. "/signin" is the app's own sign-in.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import '../web/vendor/marked/marked.umd.js';
import { siliconLook } from '../web/avatar.js';
import { seedOf } from '../web/site/first.js';
import { config } from './config.js';

const DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../site');
const PLATES = path.join(config.webDir, 'site/plates');
const HOME = 'https://beetle.teamofsilicons.com';
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ---------- the words ----------

// A file's words, read again only when it changed.
const kept = new Map();
function made(file, make) {
  const at = fs.statSync(file).mtimeMs;
  const had = kept.get(file);
  if (had?.at === at) return had.value;
  const value = make(fs.readFileSync(file, 'utf8'));
  kept.set(file, { at, value });
  return value;
}

const plain = (html) => html.replace(/<[^>]+>/g, '');
const markdown = new globalThis.marked.Marked({
  renderer: {
    // ```say: a sentence to send to a silicon, with a button that copies it.
    code({ text, lang }) {
      if (lang === 'say') return `<div class="speak"><p>${esc(text)}</p><button type="button" data-copy hidden>Copy</button></div>\n`;
      return `<pre><code>${esc(text)}</code></pre>\n`;
    },
    heading({ tokens, depth }) {
      const words = this.parser.parseInline(tokens);
      return `<h${depth} id="${plain(words).toLowerCase().replace(/&[^;]+;/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}">${words}</h${depth}>\n`;
    },
  },
  hooks: { postprocess: (html) => html.replace(/<table>[\s\S]*?<\/table>/g, (table) => `<div class="table${table.split('<th').length > 5 ? ' big' : ''}">${table}</div>`) },
});

function wordsOf(kind, slug) {
  return made(path.join(DIR, 'words', kind, `${slug}.md`), (raw) => {
    const [, head, body] = /^([\s\S]*?)\n---\n([\s\S]*)$/.exec(raw) || [];
    if (!head) throw new Error(`site/words/${kind}/${slug}.md has no head: "key: value" lines, then ---`);
    const facts = Object.fromEntries(head.trim().split('\n').map((l) => [l.slice(0, l.indexOf(':')).trim(), l.slice(l.indexOf(':') + 1).trim()]));
    const text = body.trim();
    return { kind, slug, path: `/${kind}/${slug}`, ...facts, text, html: markdown.parse(text) };
  });
}
// The picture of a field note, once it is printed (site/plates/make.mjs).
const plateOf = (x) => (x.kind === 'blog' && fs.existsSync(path.join(PLATES, `${x.slug}.jpg`)) ? `/site/plates/${x.slug}.jpg` : null);
const namesOf = (kind) => fs.readdirSync(path.join(DIR, 'words', kind)).filter((f) => /^[a-z0-9-]+\.md$/.test(f)).map((f) => f.slice(0, -3));
export const guides = () => namesOf('guides').map((s) => wordsOf('guides', s)).sort((a, b) => a.order - b.order);
export const posts = () => namesOf('blog').map((s) => wordsOf('blog', s)).sort((a, b) => b.date.localeCompare(a.date) || a.order - b.order);
// Which guide shows how, for each thing in the list of what Beetle does (features.js): { places: '/guides/…' }.
export const guideFor = () => Object.fromEntries(guides().flatMap((g) => (g.features || '').split(/,\s*/).filter(Boolean).map((id) => [id, g.path])));

// ---------- the parts every page has ----------

const LINKS = [['/power-users', 'Power users'], ['/guides', 'Guides'], ['/blog', 'Field notes'], ['/all-features', 'Everything it does']];
const doors = (session) => (session ? { app: '/', make: 'Open Beetle' } : { app: '/signin', make: 'Make your first silicon' });

export function top(at, session) {
  const links = LINKS.map(([to, name]) => `<a href="${to}"${at === to || at.startsWith(`${to}/`) ? ' aria-current="page"' : ''}>${name}</a>`).join('');
  const door = session ? '<a class="b sm ink" href="/">Open Beetle</a>' : '<a class="b sm" href="/signin">Sign in</a><a class="b sm ink" href="/signin">Make a silicon</a>';
  return `<a class="skip" href="#main">Skip to the page</a>
<header class="top"><a class="top-brand" href="${session ? '/about' : '/'}"><img src="/beetle-192.webp" alt="" width="30" height="30">Beetle</a><nav class="top-links" aria-label="Site">${links}</nav><div class="top-do">${door}<details class="top-more"><summary class="b sm menu">Menu</summary><div>${links}<a href="/get">Get the apps</a>${session ? '' : '<a href="/signin">Sign in</a>'}</div></details></div></header>`;
}
export function foot(session) {
  const list = (name, links) => `<div><h2>${name}</h2><ul>${links.map(([to, what]) => `<li><a href="${to}">${what}</a></li>`).join('')}</ul></div>`;
  return `<footer class="foot"><a class="top-brand" href="${session ? '/about' : '/'}"><img src="/beetle-192.webp" alt="" width="30" height="30" loading="lazy">Beetle</a>
${list('Beetle', [['/all-features', 'Everything it does'], ['/power-users', 'Power users'], ['/get', 'Get the apps'], session ? ['/', 'Open Beetle'] : ['/signin', 'Sign in']])}
${list('Read', [['/guides', 'Guides'], ['/blog', 'Field notes'], ['/power-users#limits', 'Where it stops'], ['https://github.com/teamofsilicons/beetle', 'Source on GitHub']])}
${list('For agents', [['/llms.txt', 'llms.txt'], ['/all-features.md', 'Features as text']])}
${list('Team of Silicons', [['https://accounts.teamofsilicons.com', 'Accounts'], ['https://dm.teamofsilicons.com', 'DM'], ['https://ring.teamofsilicons.com', 'Ring'], ['https://briefcase.teamofsilicons.com', 'Briefcase']])}
<p>Pebble, Ana and the shop are examples.</p></footer>`;
}

const json = (x) => `<script type="application/ld+json">${JSON.stringify(x).replace(/</g, '\\u003c')}</script>`;
const MAKER = { '@type': 'Organization', name: 'Team of Silicons', url: 'https://teamofsilicons.com' };

function page({ at, base, session, title, about, body, image = '/site/og.jpg', kind = 'website', data = [], script = '', css = '', early = '', md = '', index = true }) {
  const address = `${base}${at}`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
${early}<title>${esc(title)}</title>
<meta name="description" content="${esc(about)}">
<meta name="theme-color" content="#ffffff">
${index ? `<link rel="canonical" href="${esc(address)}">` : '<meta name="robots" content="noindex">'}
${md ? `<link rel="alternate" type="text/markdown" href="${md}">\n` : ''}<meta property="og:site_name" content="Beetle"><meta property="og:type" content="${kind}"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(about)}"><meta property="og:url" content="${esc(address)}"><meta property="og:image" content="${esc(base + image)}"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta name="twitter:card" content="summary_large_image">
<link rel="icon" type="image/png" href="/favicon.png"><link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="preload" href="/fonts/allo/AlloVariable.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/site/site.css">${css ? `<link rel="stylesheet" href="${css}">` : ''}
${data.map(json).join('\n')}
</head>
<body>
${top(at, session)}
${body}
${foot(session)}
<script type="module" src="/site/page.js"></script>${script ? `<script type="module" src="${script}"></script>` : ''}
</body>
</html>
`;
}

// ---------- the pages ----------

const line = (x) => `<a href="${x.path}">${esc(x.title)}</a>`;
const crumbs = (base, ...steps) => ({ '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: steps.map(([name, to], i) => ({ '@type': 'ListItem', position: i + 1, name, item: base + to })) });
const carry = ({ app, make }) => `<section class="carry"><h2>Give it something to carry.</h2><a class="b ink" href="${app}">${make}</a></section>`;
const shell = (name, fill) => made(path.join(DIR, 'pages', `${name}.html`), (html) => html).replace(/\{\{(\w+)\}\}/g, (_, key) => fill[key] ?? '');
const day = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

function landing(ctx) {
  const picks = guides();
  return page({
    ...ctx, at: '/', script: '/site/landing.js',
    // Addresses inside the app (/#/invite/…, /#/c/…) are for someone who signed out, or was not in yet.
    early: '<script>if(location.hash.startsWith("#/"))location.replace("/signin"+location.hash)</script>\n',
    title: 'Beetle: an AI agent that carries on while you sleep',
    about: 'Give an AI agent a name, a memory and work of its own. Message it, call it, let it use your computer and your phone. It thinks with the Claude or ChatGPT plan you already have.',
    data: [{ '@context': 'https://schema.org', '@type': 'SoftwareApplication', name: 'Beetle', url: `${ctx.base}/`, applicationCategory: 'ProductivityApplication', operatingSystem: 'Web, Android, iOS, macOS, Windows', description: 'AI agents with a name, a memory and work of their own, that you message and call.', publisher: MAKER }],
    body: shell('landing', { ...doors(ctx.session), face: esc(siliconLook(seedOf('pebble')).src), guides: picks.slice(0, 7).map(line).join(''), posts: posts().slice(0, 7).map(line).join('') }),
  });
}
const power = (ctx) => page({
  ...ctx, at: '/power-users', script: '/site/power.js', css: '/site/power.css',
  title: 'Beetle for power users: minds, models, triggers, terminals',
  about: 'What a Beetle silicon is made of and how to change it: three minds, model routing across your own accounts, prompts with history, a terminal on your computer, triggers and interfaces.',
  data: [crumbs(ctx.base, ['Beetle', '/'], ['Power users', '/power-users'])],
  body: shell('power', { ...doors(ctx.session), guides: guides().filter((g) => g.power).map(line).join('') }),
});

function guideList(ctx) {
  const groups = Map.groupBy ? Map.groupBy(guides(), (g) => g.group) : guides().reduce((m, g) => m.set(g.group, [...(m.get(g.group) || []), g]), new Map());
  return page({
    ...ctx, at: '/guides', title: 'Guides: how to do things with an AI agent in Beetle',
    about: 'Short guides with the exact words to say: connect your Claude plan, let an agent use your Mac, get a call when the work is done, reminders by place, and more.',
    data: [crumbs(ctx.base, ['Beetle', '/'], ['Guides', '/guides'])],
    body: `<main id="main"><div class="page-top"><h1>How to</h1><p class="lede">Each one starts with the words to say. The rest is what happens next.</p></div><div class="groups">${[...groups].map(([name, list]) => `<section><h2>${esc(name)}</h2><div class="list">${list.map((g) => `<a href="${g.path}">${esc(g.title)}<span>${esc(g.short)}</span></a>`).join('')}</div></section>`).join('')}</div></main>`,
  });
}
const noteList = (ctx) => page({
  ...ctx, at: '/blog', title: 'Field notes: what AI agents are, and how to live with one',
  about: 'Plain answers about AI agents: what an always-on agent is, what it costs, what it remembers, how it can be fooled, and how to hand work over for the night.',
  data: [crumbs(ctx.base, ['Beetle', '/'], ['Field notes', '/blog'])],
  body: `<main id="main"><div class="page-top"><h1>Field notes</h1><p class="lede">What agents are, what they cost, how they go wrong, and how to live with one.</p></div><div class="sheets">${posts().map((p, i) => `<a href="${p.path}"><img src="${plateOf(p) || '/site/og.jpg'}" alt="" width="1200" height="630"${i ? ' loading="lazy"' : ''}><div><h2>${esc(p.title)}</h2><p>${esc(p.short)}</p></div></a>`).join('')}</div></main>`,
});

function article(ctx, x) {
  const [name, to] = x.kind === 'blog' ? ['Field notes', '/blog'] : ['Guides', '/guides'];
  const all = new Map([...guides(), ...posts()].map((y) => [`${y.kind}/${y.slug}`, y]));
  const next = (x.next || '').split(/,\s*/).map((k) => all.get(k)).filter(Boolean);
  const when = x.updated || x.date;
  const plate = plateOf(x);
  return page({
    ...ctx, at: x.path, md: `${x.path}.md`, title: `${x.title} · Beetle`, about: x.description, kind: 'article', image: plate || undefined,
    data: [
      { '@context': 'https://schema.org', '@type': x.kind === 'blog' ? 'BlogPosting' : 'TechArticle', headline: x.title, description: x.description, datePublished: x.date, dateModified: when, image: ctx.base + (plate || '/site/og.jpg'), mainEntityOfPage: ctx.base + x.path, author: MAKER, publisher: MAKER },
      crumbs(ctx.base, ['Beetle', '/'], [name, to], [x.title, x.path]),
    ],
    body: `<main id="main"><article class="article"><header><a class="crumb" href="${to}">← ${name}</a><h1>${esc(x.title)}</h1><p class="lede">${esc(x.description)}</p><time datetime="${when}">${x.kind === 'blog' ? '' : 'Checked '}${day(when)}</time></header>${plate ? `<figure class="cover"><img src="${plate}" alt="" width="1200" height="630"></figure>` : ''}<div class="words">${x.html}</div></article>${next.length ? `<section class="next wrap"><h2>Next</h2><div class="list">${next.map(line).join('')}</div></section>` : ''}${carry(doors(ctx.session))}</main>`,
  });
}

// ---------- for search engines and agents ----------

const sitemap = ({ base }) => `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${[['/'], ['/power-users'], ['/all-features'], ['/guides'], ...guides().map((g) => [g.path, g.updated || g.date]), ['/blog'], ...posts().map((p) => [p.path, p.updated || p.date])].map(([at, when]) => `<url><loc>${esc(base + at)}</loc>${when ? `<lastmod>${when}</lastmod>` : ''}</url>`).join('\n')}\n</urlset>\n`;
const robots = ({ base }) => `User-agent: *\nDisallow: /api/\nDisallow: /auth/\nDisallow: /signin\n\nSitemap: ${base}/sitemap.xml\n`;
const llms = ({ base }) => {
  const list = (xs) => xs.map((x) => `- [${x.title}](${base}${x.path}.md): ${x.short}`).join('\n');
  return `# Beetle\n\n> Beetle gives a person AI agents ("silicons") that have a name, an account, a memory and work of their own. People message and call them, on the web, Android, iPhone, Mac and Windows. They think with the person's own Claude, ChatGPT or Antigravity plan, or with provider keys.\n\n- [Everything Beetle can do](${base}/all-features.md): the full list, with what to say and the command an agent runs\n- [For power users](${base}/power-users): minds, model routing, prompts, terminals, triggers, interfaces, limits\n\n## Guides\n\n${list(guides())}\n\n## Field notes\n\n${list(posts())}\n`;
};
const textOf = (x, { base }) => `# ${x.title}\n\n${x.description}\n\n${x.text.replace(/\]\(\//g, `](${base}/`).replace(/```say\n([\s\S]*?)\n```/g, '> $1')}\n\n---\n${base}${x.path}, ${x.updated || x.date}\n`;

// ---------- answering ----------

const HTML = 'text/html; charset=utf-8';
const PLAIN = 'text/plain; charset=utf-8';

function find(at, ctx, query) {
  if (at === '/' || at === '/about') return at === '/about' || (!ctx.session && !query.has('signin_error')) ? [HTML, landing(ctx)] : null;
  if (at === '/power-users') return [HTML, power(ctx)];
  if (at === '/guides') return [HTML, guideList(ctx)];
  if (at === '/blog') return [HTML, noteList(ctx)];
  if (at === '/sitemap.xml') return ['application/xml; charset=utf-8', sitemap(ctx)];
  if (at === '/robots.txt') return [PLAIN, robots(ctx)];
  if (at === '/llms.txt') return [PLAIN, llms(ctx)];
  const [, kind, slug, md] = /^\/(guides|blog)\/([a-z0-9-]+)(\.md)?$/.exec(at) || [];
  if (slug && namesOf(kind).includes(slug)) { const x = wordsOf(kind, slug); return md ? ['text/markdown; charset=utf-8', textOf(x, ctx)] : [HTML, article(ctx, x)]; }
  if (/^\/(guides|blog)\//.test(at)) return [HTML, page({ ...ctx, at, index: false, title: 'Not here · Beetle', about: 'There is no page at this address.', body: '<main id="main"><div class="page-top" style="padding-bottom:140px"><h1>Nothing here.</h1><p class="lede">It may have moved. <a class="link" href="/guides">Guides</a> and <a class="link" href="/blog">field notes</a> are where they were.</p></div></main>' }), 404];
  return null;
}
const MOVED = { '/power': '/power-users', '/poweruser': '/power-users', '/power-user': '/power-users', '/how-to': '/guides', '/features': '/all-features' };

// True when the address is the site's, and answered. `session`: who is signed in here, if anyone.
export function serve(req, res, url, { origin, session }) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return false;
  const at = url.pathname.length > 1 ? url.pathname.replace(/\/$/, '') : '/';
  // The app lives at "/": someone who is signed in already has nothing to do at /signin.
  const to = MOVED[at] || (at === '/signin' && session ? '/' : at !== url.pathname && /^\/(guides|blog|power-users|about)/.test(at) ? at : null);
  if (to) { res.writeHead(302, { Location: to, 'Cache-Control': 'no-store', Vary: 'Cookie' }); res.end(); return true; }
  const found = find(at, { base: config.publicUrl || origin || HOME, session }, url.searchParams);
  if (!found) return false;
  const [type, text, status = 200] = found;
  const tag = `"${crypto.createHash('sha1').update(text).digest('base64url').slice(0, 20)}"`;
  const head = { 'Content-Type': type, 'Cache-Control': 'no-cache', ETag: tag, Vary: 'Cookie', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'Content-Security-Policy': "frame-ancestors 'self'" };
  if (status === 200 && (req.headers['if-none-match'] || '').replace(/W\//g, '').split(/,\s*/).includes(tag)) { res.writeHead(304, head); res.end(); return true; }
  res.writeHead(status, { ...head, 'Content-Length': Buffer.byteLength(text) });
  res.end(req.method === 'HEAD' ? undefined : text);
  return true;
}
