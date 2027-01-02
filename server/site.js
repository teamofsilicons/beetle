// Beetle's site, for whoever is not signed in: the landing page at "/", the power users' and the
// enterprise page, the guides (/guides) and the field notes (/blog), and what search engines and other agents read (sitemap.xml,
// robots.txt, llms.txt). Every guide and note is also plain Markdown at its address + ".md".
//
//   site/pages/*.html        the three designed pages
//   site/words/guides/*.md   one file per guide: its name is its address. A few "key: value" lines, "---", the words.
//                            `you` and `it` say who does what, and stand at its top
//   site/words/blog/*.md     the same, with a `date`; newest first. Its picture is web/site/plates/NAME.jpg
//   site/pages/trust/DOC/DAY.md   terms, privacy, rules, child safety, deleting an account: each version by the day it was put up
//                            (trust-docs.js). /terms is the one in force, /terms/2027-01-02 a certain one
//   web/site/                styles, scripts and pictures
//   site/omni.json           omni's kinds of work and its models for each, as last copied from omni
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
import * as docs from './trust-docs.js';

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
      // "## What about calls? {#calls}": an address of its own, which stays when the words change.
      const [, words, id] = /^([\s\S]*?)(?:\s*\{#([a-z0-9-]+)\})?$/.exec(this.parser.parseInline(tokens));
      return `<h${depth} id="${id || plain(words).toLowerCase().replace(/&[^;]+;/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}">${words}</h${depth}>\n`;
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

// At the top: these three and nothing else. The rest is in the foot.
const LINKS = [['/power-users', 'Power users'], ['/enterprise', 'Enterprise'], ['/guides', 'Guides']];
// Who answers a company that writes.
const TALK = 'mailto:shubham@teamofsilicons.com?subject=Beetle%20for%20our%20team';
// A developer's Beetle has someone signed in at all times. Its site is shown as a visitor sees it.
const visitor = (session) => (config.dev ? null : session);
const doors = (session) => (visitor(session) ? { app: '/', make: 'Open Beetle' } : { app: '/signin', make: 'Make your first silicon' });

export function top(at, session) {
  session = visitor(session);
  const links = LINKS.map(([to, name]) => `<a href="${to}"${at === to || at.startsWith(`${to}/`) ? ' aria-current="page"' : ''}>${name}</a>`).join('');
  const door = session ? '<a class="b sm go" href="/">Open Beetle</a>' : '<a class="b sm" href="/signin">Sign in</a><a class="b sm go" href="/signin">Make a silicon</a>';
  return `<a class="skip" href="#main">Skip to the page</a>
<header class="top"><a class="top-brand" href="${session ? '/about' : '/'}"><img src="/beetle-192.webp" alt="" width="30" height="30">Beetle</a><nav class="top-links" aria-label="Site">${links}</nav><div class="top-do">${door}<details class="top-more"><summary class="b sm menu">Menu</summary><div>${links}${session ? '' : '<a href="/signin">Sign in</a>'}</div></details></div></header>`;
}
export function foot(session) {
  session = visitor(session);
  const list = (name, links) => `<div><h2>${name}</h2><ul>${links.map(([to, what]) => `<li><a href="${to}">${what}</a></li>`).join('')}</ul></div>`;
  return `<footer class="foot"><a class="top-brand" href="${session ? '/about' : '/'}"><img src="/beetle-192.webp" alt="" width="30" height="30" loading="lazy">Beetle</a>
${list('Beetle', [['/get', 'Get the apps'], ['/all-features', 'Everything it does'], ['/power-users', 'Power users'], ['/enterprise', 'Enterprise'], session ? ['/', 'Open Beetle'] : ['/signin', 'Sign in']])}
${list('Read', [['/guides', 'Guides'], ['/blog', 'Field notes'], ['/blog/what-is-a-silicon', 'What a silicon is'], ['/power-users#limits', 'Where it stops']])}
${list('For agents', [['/llms.txt', 'llms.txt'], ['/all-features.md', 'Features as text']])}
${list('Team of Silicons', [['https://accounts.teamofsilicons.com', 'Accounts'], ['https://dm.teamofsilicons.com', 'DM'], ['https://ring.teamofsilicons.com', 'Ring'], ['https://briefcase.teamofsilicons.com', 'Briefcase']])}
<nav class="foot-fine" aria-label="Terms and privacy">${Object.entries(docs.DOCS).map(([to, name]) => `<a href="/${to}">${name}</a>`).join('')}</nav>
<p>Made by ${esc(docs.ofCompany().legal_name)}. Ana, Ivy, their silicons and what they make are examples. The pictures are drawings of what Beetle does. Photographs from Unsplash.</p></footer>`;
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
const carry = ({ app, make }) => `<section class="carry"><h2>You have the idea. Bring it to a silicon.</h2><a class="b go" href="${app}">${make}</a></section>`;
const shell = (name, fill) => made(path.join(DIR, 'pages', `${name}.html`), (html) => html).replace(/\{\{(\w+)\}\}/g, (_, key) => fill[key] ?? '');
const day = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

function landing(ctx) {
  return page({
    ...ctx, at: '/', script: '/site/landing.js', css: '/site/landing.css',
    // Addresses inside the app (/#/invite/…, /#/c/…) are for someone who signed out, or was not in yet.
    early: '<script>if(location.hash.startsWith("#/"))location.replace("/signin"+location.hash)</script>\n',
    title: 'Beetle: agents that scale the best in you',
    about: 'You’ve been prompting until now. Experience collaboration with AI agents called silicons. Message them, call them, and share them with your friends or team. Connect your existing Claude, ChatGPT or Antigravity subscriptions.',
    data: [{ '@context': 'https://schema.org', '@type': 'SoftwareApplication', name: 'Beetle', url: `${ctx.base}/`, applicationCategory: 'ProductivityApplication', operatingSystem: 'Web, Android, iOS, macOS, Windows', description: 'AI agents with a name, a memory and an account of their own, that work with you and your friends or team: you message them, call them and share the work.', publisher: MAKER }],
    body: shell('landing', { ...doors(ctx.session), face: esc(siliconLook(seedOf('kiln')).src), apps: shell('apps', {}) }),
  });
}

// The board on the power users' page: omni's own kinds of work, each with the models it would use, best first. They are
// read from omni while Beetle runs (index.js gives the reader); until it has answered, and where it can't be asked,
// site/omni.json stands in: the same list, as omni published it.
let ask = null; let lists = null;
export const listsFrom = (read) => { ask = read; };
const PLANS = { claude: 'claude', gpt: 'openai', gemini: 'antigravity' };      // whose logo: what a family runs on in Beetle
const SPELT = { gpt: 'GPT', glm: 'GLM', deepseek: 'DeepSeek', 'k-pro': 'K Pro' };
const spelt = (w) => SPELT[w] || w.split('-').map((x) => x[0].toUpperCase() + x.slice(1)).join(' ');
const EFFORT = { low: 'Low effort', medium: 'Medium effort', high: 'High effort', xhigh: 'Extra high effort', max: 'Full effort' };
function board() {
  const ours = made(path.join(DIR, 'omni.json'), JSON.parse);
  ask?.().then((got) => { if (got?.categories) lists = { revision: got.revision, categories: Object.values(got.categories) }; }, () => {});
  const use = lists && lists.revision.localeCompare(ours.revision, 'en', { numeric: true }) > 0 ? lists : ours;
  const kinds = use.categories.map((c) => ({ name: c.label, cards: c.models.map((m) => {
    const [family, name, , effort, fast] = m.split('/');
    return { name: family === name ? spelt(family) : `${spelt(family)} ${spelt(name)}`, by: PLANS[family] || 'opencode', how: [EFFORT[effort], fast && 'fast'].filter(Boolean).join(', ') };
  }) }));
  return JSON.stringify({ of: use.revision.slice(0, 10), kinds }).replace(/</g, '\\u003c');
}
const power = (ctx) => page({
  ...ctx, at: '/power-users', script: '/site/power.js', css: '/site/power.css',
  title: 'Beetle for power users: AI agents you can take apart',
  about: 'Rebuild the chat, route work across your own models, edit every prompt, give it a terminal and write triggers by place and time. Every part of a silicon is yours to change.',
  data: [crumbs(ctx.base, ['Beetle', '/'], ['Power users', '/power-users'])],
  body: shell('power', { ...doors(ctx.session), board: board(), guides: guides().filter((g) => g.power).map(line).join('') }),
});
const enterprise = (ctx) => page({
  ...ctx, at: '/enterprise', script: '/site/enterprise.js', css: '/site/power.css',
  title: 'Beetle for enterprise: agents that scale the best in your team',
  about: 'Give your team AI agents with names, memory and accounts of their own. They work in the same chats as your people, and belong to your organization. You choose who can use each one, and what it can reach.',
  data: [crumbs(ctx.base, ['Beetle', '/'], ['Enterprise', '/enterprise'])],
  body: shell('enterprise', { ...doors(ctx.session), talk: TALK }),
});

function guideList(ctx) {
  const groups = Map.groupBy ? Map.groupBy(guides(), (g) => g.group) : guides().reduce((m, g) => m.set(g.group, [...(m.get(g.group) || []), g]), new Map());
  return page({
    ...ctx, at: '/guides', title: 'Guides: how to work with an AI agent in Beetle',
    about: 'Short guides to working with an AI agent: the words to say, what it does with them, and what stays with you. Plans, calls, reminders by place, your Mac, and more.',
    data: [crumbs(ctx.base, ['Beetle', '/'], ['Guides', '/guides'])],
    body: `<main id="main"><div class="page-top"><h1>Pick one thing to hand over</h1><p class="lede">Each guide gives you the words to say, what your silicon does with them, and the part that stays with you.</p></div><div class="groups">${[...groups].map(([name, list]) => `<section><h2>${esc(name)}</h2><div class="list">${list.map((g) => `<a href="${g.path}">${esc(g.title)}<span>${esc(g.short)}</span></a>`).join('')}</div></section>`).join('')}</div></main>`,
  });
}
const noteList = (ctx) => page({
  ...ctx, at: '/blog', title: 'Field notes: what AI agents are, and how to work with one',
  about: 'Plain answers about AI agents: why to work with one, what it costs, what it remembers, how it can be fooled, and how to hand work over for the night.',
  data: [crumbs(ctx.base, ['Beetle', '/'], ['Field notes', '/blog'])],
  body: `<main id="main"><div class="page-top"><h1>Field notes</h1><p class="lede">What we have learned about people and agents working together, including how it goes wrong.</p></div><div class="sheets">${posts().map((p, i) => `<a href="${p.path}"><img src="${plateOf(p) || '/site/og.jpg'}" alt="" width="1200" height="630"${i ? ' loading="lazy"' : ''}><div><h2>${esc(p.title)}</h2><p>${esc(p.short)}</p></div></a>`).join('')}</div></main>`,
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
    body: `<main id="main"><article class="article"><header><a class="crumb" href="${to}">← ${name}</a><h1>${esc(x.title)}</h1><p class="lede">${esc(x.description)}</p><time datetime="${when}">${x.kind === 'blog' ? '' : 'Checked '}${day(when)}</time></header>${plate ? `<figure class="cover"><img src="${plate}" alt="" width="1200" height="630"></figure>` : ''}${x.you && x.it ? `<div class="pair"><div><h2>You</h2><p>${esc(x.you)}</p></div><div><h2>Your silicon</h2><p>${esc(x.it)}</p></div></div>` : ''}<div class="words">${x.html}</div></article>${next.length ? `<section class="next wrap"><h2>Next</h2><div class="list">${next.map(line).join('')}</div></section>` : ''}${carry(doors(ctx.session))}</main>`,
  });
}

// ---------- terms, privacy, rules ----------

// On a phone each row of a table stands by itself, so every cell knows the name of its column.
const stacked = (html) => html.replace(/<table>[\s\S]*?<\/table>/g, (table) => {
  const names = [...table.matchAll(/<th[^>]*>([\s\S]*?)<\/th>/g)].map(([, name]) => plain(name));
  return table.replace(/<tr>[\s\S]*?<\/tr>/g, (row) => { let n = 0; return row.replace(/<td>/g, () => `<td data-of="${names[n++] || ''}">`); });
});
const read = new Map();                    // their words as a page, made again when they or the company's details changed
function htmlOf(text) {
  if (!read.has(text)) { if (read.size > 60) read.clear(); read.set(text, stacked(markdown.parse(text))); }
  return read.get(text);
}
const pathOf = (v, now) => `/${v.doc}${v.version === now.version ? '' : `/${v.version}`}`;
// Which version this is: in force, one that was, or one that is coming.
function standing(v, now) {
  if (v.version === now.version) return { time: `In force since ${day(v.from)}`, note: '' };
  const link = `<a href="/${v.doc}">${v.from > now.from ? 'What counts until then' : 'What counts now'}</a>`;
  return v.from > now.from ? { time: `In force from ${day(v.from)}`, note: `<p class="note">This isn’t in force yet. ${link}</p>` } : { time: `An earlier version, from ${day(v.from)}`, note: `<p class="note">This is an earlier version. ${link}</p>` };
}
function legal(ctx, v) {
  const now = docs.current(v.doc);
  const text = docs.words(v);
  const html = htmlOf(text);
  const { time, note } = standing(v, now);
  const parts = [...html.matchAll(/<h2 id="([^"]+)">([\s\S]*?)<\/h2>/g)].map(([, id, name]) => `<li><a href="#${id}">${plain(name)}</a></li>`);
  const others = docs.versions(v.doc).filter((x) => x.version !== v.version);
  const at = pathOf(v, now);
  return page({
    ...ctx, at, md: `${at}.md`, index: v.version === now.version, title: `${v.title} · Beetle`, about: v.about,
    data: [crumbs(ctx.base, ['Beetle', '/'], [v.title, at])],
    body: `<main id="main"><article class="article legal"><header><h1>${esc(v.title)}</h1><p class="lede">${esc(v.about)}</p><time datetime="${v.from}">${time}</time></header>${note}${parts.length > 3 ? `<nav class="toc" aria-label="On this page"><ul>${parts.join('')}</ul></nav>` : ''}<div class="words">${html}<section class="versions"><h2 id="versions">${others.length ? 'Other versions' : 'Versions'}</h2><ul>${[v, ...others].map((x) => `<li>${x === v ? `${day(x.version)}, the one you’re reading` : `<a href="${pathOf(x, now)}">${day(x.version)}</a>`}${x.changes.length ? `: ${esc(x.changes.join('. '))}` : ''}</li>`).join('')}</ul><p><a href="${at}.md">This page as plain text</a></p></section></div></article></main>`,
  });
}
const legalText = (v, { base }) => `# ${v.title}\n\n${v.about}\n\n${standing(v, docs.current(v.doc)).time}\n\n${docs.words(v).replace(/[ \t]*\{#[a-z0-9-]+\}/g, '').replace(/\]\(\//g, `](${base}/`).replace(/\]\(#/g, `](${base}/${v.doc}#`)}\n\n---\n${base}/${v.doc}/${v.version}\n`;

// ---------- for search engines and agents ----------

const sitemap = ({ base }) => `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${[['/'], ['/power-users'], ['/enterprise'], ['/all-features'], ['/guides'], ...guides().map((g) => [g.path, g.updated || g.date]), ['/blog'], ...posts().map((p) => [p.path, p.updated || p.date]), ...Object.keys(docs.DOCS).map((d) => [`/${d}`, docs.current(d).from])].map(([at, when]) => `<url><loc>${esc(base + at)}</loc>${when ? `<lastmod>${when}</lastmod>` : ''}</url>`).join('\n')}\n</urlset>\n`;
const robots = ({ base }) => `User-agent: *\nDisallow: /api/\nDisallow: /auth/\nDisallow: /signin\n\nSitemap: ${base}/sitemap.xml\n`;
const llms = ({ base }) => {
  const list = (xs) => xs.map((x) => `- [${x.title}](${base}${x.path}.md): ${x.short}`).join('\n');
  return `# Beetle\n\n> Beetle gives a person AI agents ("silicons") to work with: each has a name, an account and a memory of its own. They do the work and bring the decisions back. People message and call them, on the web, Android, iPhone, Mac and Windows. They think with the person's own Claude, ChatGPT or Antigravity plan, or with provider keys.\n\n- [Everything Beetle can do](${base}/all-features.md): the full list, with what to say and the command an agent runs\n- [For power users](${base}/power-users): minds, model routing, prompts, terminals, triggers, interfaces, limits\n- [For a team or a company](${base}/enterprise): organizations, teams, guests, who can use which agent, access, walls\n\n## Guides\n\n${list(guides())}\n\n## Field notes\n\n${list(posts())}\n\n## Terms and privacy\n\n${Object.keys(docs.DOCS).map((d) => docs.current(d)).map((v) => `- [${v.title}](${base}/${v.doc}.md): ${v.about}`).join('\n')}\n`;
};
const textOf = (x, { base }) => `# ${x.title}\n\n${x.description}\n\n${x.you && x.it ? `- You: ${x.you}\n- Your silicon: ${x.it}\n\n` : ''}${x.text.replace(/\]\(\//g, `](${base}/`).replace(/```say\n([\s\S]*?)\n```/g, '> $1')}\n\n---\n${base}${x.path}, ${x.updated || x.date}\n`;

// ---------- answering ----------

const HTML = 'text/html; charset=utf-8';
const PLAIN = 'text/plain; charset=utf-8';

function find(at, ctx, query) {
  if (at === '/' || at === '/about') return at === '/about' || (!ctx.session && !query.has('signin_error')) ? [HTML, landing(ctx)] : null;
  if (at === '/power-users') return [HTML, power(ctx)];
  if (at === '/enterprise') return [HTML, enterprise(ctx)];
  if (at === '/guides') return [HTML, guideList(ctx)];
  if (at === '/blog') return [HTML, noteList(ctx)];
  if (at === '/sitemap.xml') return ['application/xml; charset=utf-8', sitemap(ctx)];
  if (at === '/robots.txt') return [PLAIN, robots(ctx)];
  if (at === '/llms.txt') return [PLAIN, llms(ctx)];
  const [, doc, version, plainly] = /^\/([a-z-]+?)(?:\/(\d{4}-\d\d-\d\d))?(\.md)?$/.exec(at) || [];
  if (doc && Object.hasOwn(docs.DOCS, doc)) {
    const v = version ? docs.versions(doc).find((x) => x.version === version) : docs.current(doc);
    if (v) return plainly ? ['text/markdown; charset=utf-8', legalText(v, ctx)] : [HTML, legal(ctx, v)];
    return [HTML, page({ ...ctx, at, index: false, title: 'Not here · Beetle', about: 'There is no page at this address.', body: `<main id="main"><div class="page-top" style="padding-bottom:140px"><h1>No such version.</h1><p class="lede"><a class="link" href="/${doc}">What counts now</a>, with all versions at its end.</p></div></main>` }), 404];
  }
  const [, kind, slug, md] = /^\/(guides|blog)\/([a-z0-9-]+)(\.md)?$/.exec(at) || [];
  if (slug && namesOf(kind).includes(slug)) { const x = wordsOf(kind, slug); return md ? ['text/markdown; charset=utf-8', textOf(x, ctx)] : [HTML, article(ctx, x)]; }
  if (/^\/(guides|blog)\//.test(at)) return [HTML, page({ ...ctx, at, index: false, title: 'Not here · Beetle', about: 'There is no page at this address.', body: '<main id="main"><div class="page-top" style="padding-bottom:140px"><h1>Nothing here.</h1><p class="lede">It may have moved. <a class="link" href="/guides">Guides</a> and <a class="link" href="/blog">field notes</a> are where they were.</p></div></main>' }), 404];
  return null;
}
const MOVED = { '/power': '/power-users', '/poweruser': '/power-users', '/power-user': '/power-users', '/business': '/enterprise', '/teams': '/enterprise', '/how-to': '/guides', '/features': '/all-features', '/tos': '/terms', '/terms-of-service': '/terms', '/privacy-policy': '/privacy', '/community-guidelines': '/rules', '/account/delete': '/delete-account' };

// True when the address is the site's, and answered. `session`: who is signed in here, if anyone.
export function serve(req, res, url, { origin, session }) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return false;
  const at = url.pathname.length > 1 ? url.pathname.replace(/\/$/, '') : '/';
  // The app lives at "/": someone who is signed in already has nothing to do at /signin.
  const to = MOVED[at] || (at === '/signin' && session ? '/' : at !== url.pathname && /^\/(guides|blog|power-users|enterprise|about|terms|privacy|rules|child-safety|delete-account)/.test(at) ? at : null);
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
