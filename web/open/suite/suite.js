// Starts one of the suite's own front ends in its frame: who is signed in and where the app's site is
// come from the viewer around it (open.js), or from Beetle when the page stands alone (Present's
// presenter window).
import { FILES } from '../suite-files.js';

const app = /\/(calc|write|present)\.html$/.exec(location.pathname)?.[1];
const holder = window.parent !== window ? window.parent : null;
const json = (path) => fetch(path, { credentials: 'same-origin' }).then((r) => (r.ok ? r.json() : null)).catch(() => null);

function given() {
  try { return holder?.beetleOpen?.suite?.(app) || null; } catch { return null; }      // another origin holds it: it gets nothing
}
async function setting() {
  const got = given();
  if (got) return got;
  const [me, sites] = await Promise.all([json('/api/me'), json('/api/open/sites')]);
  return { me: me?.account || null, site: sites?.sites?.[app] || `https://${app}.teamofsilicons.com`, theme: 'light', bare: false };
}

function tell(type, more = {}) {
  if (holder) { holder.postMessage({ beetleSuite: 1, app, type, ...more }, location.origin); return; }
  if (type === 'link' && /^https?:/i.test(more.href)) window.open(more.href, '_blank', 'noopener,noreferrer');
  if (type === 'leave') window.close();
  if (type === 'signin') location.assign('/auth/start?again=1');
}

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
  // Only Write has a dark side of its own. What was picked in Write's own Appearance menu stays; else it follows Beetle.
  const picked = () => { try { const t = localStorage.getItem('write.theme'); return ['light', 'dark', 'system'].includes(t) ? t : null; } catch { return null; } };
  const paint = (t) => {
    const want = app === 'write' ? picked() || (t === 'dark' || t === 'light' ? t : t === 'auto' ? 'system' : 'light') : 'light';
    page.dataset.theme = want === 'system' ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : want;
    page.dataset.themePreference = want;
    page.style.colorScheme = page.dataset.theme;
  };
  paint(s.theme);
  window.beetleSuiteTheme = paint;
  // Beetle's buttons over the end of the app's bar are drawn for what is under them.
  if (app === 'write') { const say = () => tell('theme', { theme: page.dataset.theme }); say(); new MutationObserver(say).observe(page, { attributes: true, attributeFilter: ['data-theme'] }); }
  page.classList.toggle('bare', !!s.bare);
  page.classList.toggle('framed', !!holder);
  if (s.bare) phoneDownloads();
  window.beetleSuite = {
    app, site: s.site, bare: !!s.bare, theme: page.dataset.theme, tell,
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
