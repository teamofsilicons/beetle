// A Write document or a Calc sheet in the viewer: the app's own front end (web/vendor/suite), in a
// frame of its own (web/open/suite/<app>.html) so its styles, address, history and keys stay its own.
// Its one bar is the bar. Until its text is on screen, the same shape is drawn here in its place.
//
// The frame -> viewer:  { beetleSuite: 1, app, type, … }
//   ready              the text is on screen      title { title }      at { path }   its address on its own site
//   link { href }      something to open          save { href }        a download, where the holder saves files
//   share, send, external                          pressed in its bar: Beetle's own sheets, its own site
//   ask { what }       'edit': they may only read it, and would like more
//   unsaved { on }     closing it now would lose what was typed
//   name { rename }    whether it can be given another name from around it       rename   asked for in its menu
//   leave { why }      out of it ('trashed': it was just thrown away)
//   failed { status, message, hint }              it can't be shown
//   used               someone is at it           escape               Escape, with nothing open to close
//   signin             the app needs its sign-in  broken { message }   it did not start
import { account } from '../whose.js';
export const APPS = {
  write: { name: 'Write', icon: 'pencil-simple-line', word: 'Document' },
  calc: { name: 'Calc', icon: 'table', word: 'Sheet' },
};
// What the front ends are built for (tools/suite/build.mjs). An older browser gets the plain views.
export const canRun = () => { try { return CSS.supports('selector(:has(a))') && CSS.supports('color', 'color-mix(in srgb, red, blue)') && !!Array.prototype.findLast; } catch { return false; } };

// The shape of what is coming, at the size it will have (tools/suite/css, bar.module.css): nothing
// moves when it arrives. Its name is there from the start when it is known.
function shape(el, kind, title, fresh) {
  const block = (w, cls = '') => el('i', { class: `op-soon-b ${cls}`.trim(), style: `width:${w}` });
  const bar = el('div', { class: 'op-soon-bar' }, ['56px', '92px', '86px', '120px'].map((w) => block(w)), el('span'), block('74px', 'end'));
  const word = el('span', { class: 'op-soon-word', role: 'status' });
  if (kind === 'calc') return el('div', { class: 'op-soon calc' }, bar, el('div', { class: 'op-soon-line' }), el('div', { class: 'op-soon-cells' }), el('div', { class: 'op-soon-tabs' }, block('24px'), block('84px')), word);
  return el('div', { class: 'op-soon' }, bar, el('div', { class: 'op-soon-page' },
    fresh ? el('h1', { class: 'op-dim' }, 'Untitled') : title ? el('h1', {}, title) : el('h1', {}, block('58%')),
    fresh ? null : ['96%', '100%', '88%', '64%', '', '98%', '92%', '40%'].map((w) => (w ? block(w) : el('br')))), word);
}

export function suiteView(kit, link, c, { title = '', fresh = false, signin, plain, failed, share, send }) {
  const { el, retitle, tell, follow, save, leave, used, external } = kit;
  const app = APPS[c.kind];
  const u = new URL(link);
  const q = new URLSearchParams({ path: u.pathname });
  u.searchParams.forEach((v, k) => q.set(k, v));
  if (account()) q.set('as', account());
  const frame = el('iframe', { class: 'op-suite-frame', title: app.word, allow: 'fullscreen; clipboard-read; clipboard-write; autoplay; microphone', src: `/open/suite/${c.kind}.html?${q}` });
  const soon = shape(el, c.kind, title, fresh);
  const node = el('div', { class: `op-suite op-suite-${c.kind}` }, frame, soon);
  const view = { title: title || (fresh ? 'Untitled' : app.word), sub: app.name, icon: app.icon, kind: c.kind, node, web: link, site: app.name, over: true, frame, fresh };
  let up = false;
  const slow = setTimeout(() => soon.querySelector('.op-soon-word').replaceChildren('Still opening…'), 10000);
  const shown = () => { clearTimeout(slow); if (up) return; up = true; frame.classList.add('on'); soon.classList.add('gone'); setTimeout(() => soon.remove(), 200); room(); };
  const more = () => { try { return frame.contentWindow.beetleSuite.more || null; } catch { return null; } };
  const hear = (e) => {
    if (e.source !== frame.contentWindow || e.origin !== location.origin || e.data?.beetleSuite !== 1) return;
    const m = e.data;
    // The window, not the frame around it: focusing the frame takes the caret out of the title or the cell it is in.
    if (m.type === 'ready') { shown(); if (fresh) frame.contentWindow.focus(); }
    else if (m.type === 'title') { const t = String(m.title || '').replace(/ [·|–-] (?:Silicon )?(?:Write|Calc)$/, '').slice(0, 200); if (t && t !== view.title) retitle(view, { title: t }); }
    else if (m.type === 'at') { const at = String(m.path || ''); if (/^\/(?!\/)/.test(at)) view.web = new URL(at, u.origin).href; }
    else if (m.type === 'name') retitle(view, { rename: m.rename ? (t) => frame.contentWindow.beetleSuite.rename?.(t) : null });
    else if (m.type === 'rename') tell('rename');
    else if (m.type === 'link') follow(String(m.href || ''));
    else if (m.type === 'save') save(String(m.href || ''), '');
    else if (m.type === 'share') share(view, more());
    else if (m.type === 'send') send(view);
    else if (m.type === 'external') external(view.web);
    else if (m.type === 'ask') tell('ask', { link: view.web, title: view.title, what: 'edit' });
    else if (m.type === 'unsaved') { view.unsaved = !!m.on; tell('unsaved', { on: view.unsaved }); }
    else if (m.type === 'leave') { if (m.why === 'trashed') tell('close', { why: 'trashed', link: view.web, title: view.title }); else leave(); }
    else if (m.type === 'failed') { view.unsaved = false; tell('unsaved', { on: false }); clearTimeout(slow); failed(view, m); }
    else if (m.type === 'used') used();
    else if (m.type === 'escape') tell('escape');
    else if (m.type === 'signin') signin(view);
    else if (m.type === 'broken') plain(view);
  };
  window.addEventListener('message', hear);
  // How much of the end of the app's bar the viewer's own buttons take: the app leaves it free (tools/suite/bar.module.css).
  function room() {
    const acts = document.querySelector('.op-head.over .op-acts');
    try { frame.contentDocument.documentElement.style.setProperty('--beetle-end', `${acts?.children.length ? Math.ceil(acts.getBoundingClientRect().width) : 0}px`); } catch { /* gone */ }
  }
  view.flush = () => { try { frame.contentWindow.beetleSuite.flush?.(); } catch { /* not up yet */ } };
  view.onShow = room;
  view.onGone = () => { clearTimeout(slow); window.removeEventListener('message', hear); };
  return view;
}
