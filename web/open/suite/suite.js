// Starts one of the suite's own front ends in its frame: who is signed in and where the app's site is
// come from the viewer around it (open.js), or from Beetle when the page stands alone.
import * as whose from '../../whose.js';     // first: every request from here on names the account in the address
import { FILES } from '../suite-files.js';

const app = /\/(calc|write)\.html$/.exec(location.pathname)?.[1];
const holder = window.parent !== window ? window.parent : null;
const json = (path) => fetch(path, { credentials: 'same-origin' }).then((r) => (r.ok ? r.json() : null)).catch(() => null);

function given() {
  try { return holder?.beetleOpen?.suite?.(app, window) || null; } catch { return null; }      // another origin holds it: it gets nothing
}
async function setting() {
  const got = given();
  if (got) return got;
  const [me, sites] = await Promise.all([json('/api/me'), json('/api/open/sites')]);
  return { me: me?.account || null, site: sites?.sites?.[app] || `https://${app}.teamofsilicons.com`, theme: 'light', bare: false, alone: true };
}

let lost = false;                          // something typed isn't saved yet: leaving now would lose it
function tell(type, more = {}) {
  if (type === 'unsaved') lost = !!more.on;
  if (holder) { holder.postMessage({ beetleSuite: 1, app, type, ...more }, location.origin); return; }
  if (type === 'link' && /^https?:/i.test(more.href)) window.open(more.href, '_blank', 'noopener,noreferrer');
  if (type === 'leave') window.close();
  if (type === 'signin') location.assign(whose.as('/auth/start?again=1'));
}

// A reload, a closed tab or a closed window asks first. The Mac and Windows apps ask each frame the same way.
window.addEventListener('beforeunload', (e) => { if (lost) { e.preventDefault(); e.returnValue = ''; } });

const sheet = (href) => new Promise((ok) => { const l = Object.assign(document.createElement('link'), { rel: 'stylesheet', href }); l.onload = ok; l.onerror = ok; document.head.append(l); });

// The files come while the rest is found out.
const css = sheet(FILES[app].css);
document.head.append(Object.assign(document.createElement('link'), { rel: 'modulepreload', href: FILES[app].js }));

(async () => {
  const s = await setting();
  const a = s.me;
  const page = document.documentElement;
  page.dataset.js = '';
  page.dataset.app = app;
  // It is light or dark as Beetle around it is. Only Write has a dark side of its own.
  const dark = matchMedia('(prefers-color-scheme: dark)');
  let want = 'light';
  const paint = (t) => {
    want = app === 'write' && ['dark', 'auto'].includes(t) ? t : 'light';
    page.dataset.theme = want === 'dark' || (want === 'auto' && dark.matches) ? 'dark' : 'light';
    page.dataset.themePreference = page.dataset.theme;
    page.style.colorScheme = page.dataset.theme;
  };
  paint(s.theme);
  dark.addEventListener('change', () => paint(want));
  window.beetleSuiteTheme = paint;
  page.classList.toggle('bare', !!s.bare);
  page.classList.toggle('framed', !!holder);
  if (s.bare) phoneDownloads();
  window.beetleSuite = {
    app, site: s.site, bare: !!s.bare, fresh: !!s.fresh, alone: !!s.alone, theme: page.dataset.theme, tell,
    me: a ? { uuid: a.uuid || a.id, id: a.id, kind: a.kind === 'silicon' ? 'silicon' : 'carbon', display_name: a.display_name || a.id, pfp_url: a.pfp_url || null, custodian: null } : null,
  };
  try {
    await Promise.all([css, import(FILES[app].js)]);
  } catch (e) { console.error(e); tell('broken', { message: String(e?.message || e).slice(0, 300) }); }
})();

// A phone saves files through its app, not through a link the page clicks (the apps click one that is not on the page).
function phoneDownloads() {
  const hand = (a) => { if (!a?.hasAttribute('download') || !a.href.startsWith(`${location.origin}/api/`)) return false; tell('save', { href: a.href }); return true; };
  const click = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () { if (!hand(this)) click.call(this); };
  document.addEventListener('click', (e) => { if (e.isTrusted && hand(e.target.closest?.('a'))) e.preventDefault(); }, true);
}

// What a page inside the frame does with the keys the viewer listens to.
window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !e.defaultPrevented && holder && !document.fullscreenElement && document.activeElement === document.body && !document.querySelector('[role="dialog"], [role="menu"], [role="listbox"]')) tell('escape'); });

// Someone is at it: the viewer around it hears no input in here, and passes it on (open.js, web/here.js).
if (holder) {
  let usedAt = 0;
  const used = () => { if (Date.now() - usedAt < 5000) return; usedAt = Date.now(); tell('used'); };
  for (const name of ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart']) window.addEventListener(name, used, { passive: true, capture: true });
}
