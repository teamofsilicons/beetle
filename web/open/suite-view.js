// A Write document, a Calc sheet or a Present deck in the viewer: the app's own front end
// (web/vendor/suite), in a frame of its own (web/open/suite/<app>.html) so its styles, address,
// history and keys stay its own. Its bar is the bar; Beetle's few buttons sit at the end of it.
//
// The frame -> viewer:  { beetleSuite: 1, app, type, … }
//   ready              the page is drawn          title { title }      at { path }   its address on its own site
//   link { href }      something to open          save { href }        a download, where the holder saves files
//   leave              "back to all documents"    escape               Escape, with nothing open to close
//   theme { theme }    Write turned light or dark
//   signin             the app needs its sign-in  broken { message }   it did not start
export const APPS = {
  write: { name: 'Write', icon: 'pencil-simple-line', word: 'Document' },
  calc: { name: 'Calc', icon: 'table', word: 'Sheet' },
  present: { name: 'Present', icon: 'presentation-chart', word: 'Deck' },
};
// What the front ends are built for (tools/suite/build.mjs). An older browser gets the plain views.
export const canRun = () => { try { return CSS.supports('selector(:has(a))') && CSS.supports('color', 'color-mix(in srgb, red, blue)') && !!Array.prototype.findLast; } catch { return false; } };

export function suiteView(kit, link, c, { signin, plain }) {
  const { el, waiting, retitle, tell, follow, save, leave } = kit;
  const app = APPS[c.kind];
  const u = new URL(link);
  const q = new URLSearchParams({ path: u.pathname });
  u.searchParams.forEach((v, k) => q.set(k, v));
  const frame = el('iframe', { class: 'op-suite-frame', title: app.word, allow: 'fullscreen; clipboard-read; clipboard-write; autoplay; microphone', src: `/open/suite/${c.kind}.html?${q}` });
  const wait = waiting(' ');
  const node = el('div', { class: `op-suite op-suite-${c.kind}` }, frame, wait);
  const view = { title: app.word, sub: app.name, icon: app.icon, kind: c.kind, node, web: link, site: app.name, over: true, frame };
  let up = false, dark = false;
  const slow = setTimeout(() => wait.querySelector('.op-wait-word')?.replaceChildren('Still opening…'), 10000);
  const hear = (e) => {
    if (e.source !== frame.contentWindow || e.origin !== location.origin || e.data?.beetleSuite !== 1) return;
    const m = e.data;
    if (m.type === 'ready') { clearTimeout(slow); if (!up) { up = true; wait.remove(); frame.classList.add('on'); room(); } }
    else if (m.type === 'title') { const t = String(m.title || '').replace(/ [·|–-] Silicon (Write|Calc|Present)$/, '').replace(/ · (Write|Calc|Present)$/, '').slice(0, 200); if (t && t !== view.title) retitle(view, { title: t }); }
    else if (m.type === 'at') { const at = String(m.path || ''); if (/^\/(?!\/)/.test(at)) view.web = new URL(at, u.origin).href; quiet(); }
    else if (m.type === 'link') follow(String(m.href || ''));
    else if (m.type === 'save') save(String(m.href || ''), '');
    else if (m.type === 'leave') leave();
    else if (m.type === 'theme') { dark = m.theme === 'dark'; quiet(); }
    else if (m.type === 'escape') tell('escape');
    else if (m.type === 'signin') signin(view);
    else if (m.type === 'broken') plain(view);
  };
  window.addEventListener('message', hear);
  // Presenting fills the frame with the slide and its own way out: nothing of Beetle's is over it.
  function quiet() {
    const head = document.querySelector('.op-head.over');
    head?.classList.toggle('quiet', /\/present(er)?\/?$|^\/p\//.test(new URL(view.web).pathname));
    head?.classList.toggle('dark', dark);
  }
  // How much of the end of the app's bar Beetle's buttons take: the app leaves it free (beetle.css).
  function room() {
    const acts = document.querySelector('.op-head.over .op-acts');
    try { frame.contentDocument.documentElement.style.setProperty('--beetle-end', `${acts ? Math.ceil(acts.getBoundingClientRect().width) + 6 : 0}px`); } catch { /* gone */ }
  }
  view.onShow = () => { quiet(); room(); };
  view.onGone = () => { clearTimeout(slow); window.removeEventListener('message', hear); };
  return view;
}
