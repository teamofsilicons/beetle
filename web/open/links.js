// What a link is, from the link alone: no request is made. One file for the server (which adds what
// only a service knows: a name, a size, who owns it) and for the page (which decides what a click
// does). It has no imports, so both can load it.
//
//   classify(link, sites) -> {
//     kind: 'briefcase' | 'write' | 'calc' | 'ring' | 'dm' | 'beetle' | 'file' | 'page',
//     web,            the address to open on the real site (always an http(s) address)
//     name,           what to call it before anything else is known
//     ...             what its kind adds (below)
//   }, or null when it is no http(s) address.
//
// `sites` is where each service lives (see `sitesFrom`); Beetle's own address is `sites.beetle`.

export const DEFAULT_SITES = {
  briefcase: 'https://briefcase.teamofsilicons.com',
  briefcaseApi: 'https://backend.briefcase.teamofsilicons.com',
  write: 'https://write.teamofsilicons.com',
  calc: 'https://calc.teamofsilicons.com',
  ring: 'https://ring.teamofsilicons.com',
  dm: 'https://dm.teamofsilicons.com',
  beetle: '',
};

// Links saved before the backends moved to backend.<app> (2026-12-26): in old messages, panels and photos. Read as
// where the same thing is now; nothing answers at the old ones.
const MOVED = [
  ['https://api.briefcase.teamofsilicons.com/', 'https://backend.briefcase.teamofsilicons.com/'],
  ['https://api.dm.teamofsilicons.com/', 'https://backend.dm.teamofsilicons.com/'],
  ['https://accounts.teamofsilicons.com/v1/photos/', 'https://backend.accounts.teamofsilicons.com/v1/photos/'],
];
export function linkNow(link) {
  const text = String(link || '');
  const moved = MOVED.find(([was]) => text.startsWith(was));
  return moved ? moved[1] + text.slice(moved[0].length) : text;
}

const originOf = (u) => { try { return new URL(u).origin; } catch { return ''; } };
// The sites as origins, from whatever was configured: a missing or broken one falls back to the default.
export function sitesFrom(given = {}) {
  const out = {};
  for (const [k, v] of Object.entries(DEFAULT_SITES)) out[k] = originOf(given[k] || '') || originOf(v);
  return out;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// A drive's owner on Briefcase: a c: or si: id (a work id has dots), or the account's uuid.
const OWNER = /^(?:(?:c|si):[a-z0-9][\w.-]{0,77}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;
const ACCOUNT = /^(?:c|si):[a-z0-9][\w.-]{0,77}$/i;
const ID = /^[\w.~:-]{1,200}$/;

export const extOf = (name) => (/\.([a-z0-9]{1,8})$/i.exec(String(name || '')) || [])[1]?.toLowerCase() || '';

// What the viewer can show, by a file's ending. Anything else on the web is a page.
export const VIEWABLE = new Set(('png jpg jpeg gif webp avif bmp ico svg heic heif apng '
  + 'mp4 m4v mov webm ogv mp3 m4a wav ogg oga opus flac aac weba '
  + 'pdf md markdown mdx txt log text '
  + 'js mjs cjs jsx ts tsx py rb go rs java kt swift c h cc cpp hpp cs php sh bash zsh fish ps1 sql css scss less lua r pl dart scala vue svelte diff patch ini conf cfg env gitignore dockerfile makefile silicon '
  + 'json jsonl ndjson json5 yaml yml toml xml plist '
  + 'csv tsv xlsx xls xlsm xlsb ods numbers '
  + 'docx pptx ipynb epub '
  + 'ttf otf woff woff2 '
  + 'zip tar gz tgz '
  + 'gltf glb stl obj ply 3mf usdz '
  + 'geojson kml gpx ics vcf eml srt vtt html htm').split(' '));

function names(u) {
  try { return u.pathname.split('/').filter(Boolean).map(decodeURIComponent); } catch { return null; }
}
const safeNames = (list) => list.every((n) => n && n !== '.' && n !== '..' && !/[/\\\u0000-\u001f\u007f]/.test(n));

// A Briefcase address: the website's permanent address of a file or folder
// (/c:ada/plans/q3.md), a drive's top (/c:ada), an entry by its id (/e/<uuid>, /files?entry=<uuid>),
// or the API's public and signed-in forms (/api/v1/public/<owner>/<path>, /api/v1/paths/<owner>/<path>).
function briefcase(u, sites) {
  const parts = names(u);
  if (!parts) return null;
  const done = (more) => ({ kind: 'briefcase', web: u.href, name: '', owner: '', path: [], entry: '', top: false, ...more });
  if (u.origin === sites.briefcase) {
    if (parts[0] === 'e' && UUID.test(parts[1] || '') && parts.length === 2) return done({ entry: parts[1].toLowerCase(), name: 'Briefcase file' });
    if (parts[0] === 'files') {
      const entry = u.searchParams.get('entry') || '';
      if (UUID.test(entry)) return done({ entry: entry.toLowerCase(), name: 'Briefcase file' });
      const drive = u.searchParams.get('drive') || '';
      const path = (u.searchParams.get('path') || '').split('/').filter(Boolean);
      if (OWNER.test(drive) && safeNames(path)) return done({ owner: drive, path, top: !path.length, name: path[path.length - 1] || drive });
      return null;
    }
    const [owner, ...rest] = parts;
    if (!OWNER.test(owner || '') || !safeNames(rest)) return null;
    return done({ owner, path: rest, top: !rest.length, name: rest[rest.length - 1] || owner, web: `${sites.briefcase}/${[owner, ...rest].map(encodeURIComponent).join('/').replace(/%3A/gi, ':')}` });
  }
  if (u.origin === sites.briefcaseApi && parts[0] === 'api' && parts[1] === 'v1' && (parts[2] === 'public' || parts[2] === 'paths')) {
    const [owner, ...rest] = parts.slice(3);
    if (!OWNER.test(owner || '') || !rest.length || !safeNames(rest)) return null;
    return done({ owner, path: rest, name: rest[rest.length - 1], web: `${sites.briefcase}/${[owner, ...rest].map(encodeURIComponent).join('/').replace(/%3A/gi, ':')}` });
  }
  return null;
}

// Write and Calc name a thing by an id in the path:
//   Write  /d/<d_…>                            a document
//   Calc   /s/<id>[/c/<copy>][?tab=&version=]  a sheet, or a copy of one
// Anything else on those sites is a page of the app itself. (A Present link is a page like any
// other on the web: it opens Present's website.)
const SUITE = {
  write: { doc: 'd', word: 'Document' },
  calc: { doc: 's', word: 'Sheet' },
};
const SUITE_ID = /^[A-Za-z0-9_-]{4,80}$/;
function suite(app, u) {
  const parts = names(u);
  if (!parts) return null;
  const shape = SUITE[app];
  const [head, id] = parts;
  const base = { kind: app, web: u.href, id: '', what: 'home', name: `Silicon ${app[0].toUpperCase()}${app.slice(1)}` };
  if (!head || !id || !SUITE_ID.test(id)) return base;
  if (head === shape.doc) {
    const more = {};
    if (app === 'calc') {
      if (parts[2] === 'c' && SUITE_ID.test(parts[3] || '')) more.copy = parts[3];
      const tab = u.searchParams.get('tab') || '';
      if (/^\d{1,9}$/.test(tab)) more.tab = Number(tab);
    }
    return { ...base, id, what: 'doc', name: shape.word, ...more };
  }
  return base;
}

// A Ring call by its id (/call?id=<ringid>), or Ring itself.
function ring(u) {
  const parts = names(u) || [];
  const id = u.searchParams.get('id') || '';
  if (parts[0] === 'call' && ID.test(id)) return { kind: 'ring', web: u.href, what: 'call', id, name: 'Call' };
  return { kind: 'ring', web: u.href, what: 'home', id: '', name: 'Silicon Ring' };
}

// Silicon DM: a chat (/c/<conversation>, or /c/<c:id> for the chat with someone), an invitation to
// chat (/invite/<id>), or DM itself.
function dm(u) {
  const parts = names(u) || [];
  const base = { kind: 'dm', web: u.href, what: 'home', id: '', name: 'Silicon DM' };
  if ((parts[0] === 'c' || parts[0] === 'conversations') && parts[1] && ID.test(parts[1])) {
    return ACCOUNT.test(parts[1]) ? { ...base, what: 'person', id: parts[1], name: parts[1] } : { ...base, what: 'chat', id: parts[1], name: 'Chat' };
  }
  if (parts[0] === 'invite' && UUID.test(parts[1] || '')) return { ...base, what: 'invite', id: parts[1].toLowerCase(), name: 'Invitation to chat' };
  return base;
}

// A link to this Beetle: a chat (#/c/<id>), a silicon (#/s/<handle>), an invitation (#/invite/<token>).
function beetle(u) {
  const p = u.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  const base = { kind: 'beetle', web: u.href, hash: u.hash || '#/', what: 'home', name: 'Beetle' };
  if (p[0] === 'c' && p[1]) return { ...base, what: 'chat', name: 'Chat' };
  if (p[0] === 's' && p[1]) return { ...base, what: 'silicon', name: p[1] };
  if (p[0] === 'invite' && p[1]) return { ...base, what: 'invite', name: 'Invitation' };
  return base;
}

export function classify(link, sites = sitesFrom()) {
  let u;
  try { u = new URL(linkNow(link)); } catch { return null; }
  if (!/^https?:$/.test(u.protocol) || u.username || u.password) return null;
  if (sites.beetle && u.origin === sites.beetle && (u.pathname === '/' || u.pathname === '')) return beetle(u);
  if (u.origin === sites.briefcase || u.origin === sites.briefcaseApi) {
    return briefcase(u, sites) || { kind: 'page', web: u.href, name: 'Silicon Briefcase' };
  }
  for (const app of ['write', 'calc']) if (u.origin === sites[app]) return suite(app, u);
  if (u.origin === sites.ring) return ring(u);
  if (u.origin === sites.dm) return dm(u);
  // A file somewhere on the web, told by its ending.
  let last = '';
  try { last = decodeURIComponent(u.pathname.split('/').pop() || ''); } catch { /* an odd name is a page */ }
  const ext = extOf(last);
  if (ext && VIEWABLE.has(ext) && !/^(html?|php)$/.test(ext)) return { kind: 'file', web: u.href, name: last.replace(/[\u0000-\u001f\u007f]/g, '').slice(-160), ext };
  return { kind: 'page', web: u.href, name: u.hostname.replace(/^www\./, '') };
}

// What a click on it does in Beetle:
//   'viewer'  it opens in the viewer, beside the chat (files, Briefcase, Write, Calc)
//   'chat'    it is a chat or an invitation, opened in Beetle
//   'call'    it is a Ring call, joined in Beetle
//   'web'     it is opened where it lives, in a new tab
export function opensAs(c) {
  if (!c) return 'web';
  if (c.kind === 'briefcase' || c.kind === 'file') return 'viewer';
  if (c.kind === 'write' || c.kind === 'calc') return c.what === 'doc' ? 'viewer' : 'web';
  if (c.kind === 'dm') return c.what === 'home' ? 'web' : 'chat';
  if (c.kind === 'beetle') return 'chat';
  if (c.kind === 'ring') return c.what === 'call' ? 'call' : 'web';
  return 'web';
}

// The real site's name, for "Open in …".
export const SITE_NAMES = { briefcase: 'Briefcase', write: 'Write', calc: 'Calc', ring: 'Ring', dm: 'Silicon DM', beetle: 'Beetle' };
