// The stage: draws one file, handed over by the viewer page that frames it (web/open/open.js).
// It is sandboxed and has no origin, so nothing a file does here can reach Beetle. The libraries
// that draw each kind are loaded only when a file of that kind arrives (r-*.js, /vendor/*).
//
//   viewer -> stage   { beetleStage: 1, type: 'show', file: { kind, name, ext, mime }, buffer, theme }
//                     { …, type: 'show', file, feed: { length, whole }, theme }   the bytes come as they are asked for (a PDF)
//                     { …, type: 'bytes', from, buffer }                      a part that was asked for
//                     { …, type: 'more', buffer } / { …, type: 'end' }        the next bytes in order (`whole`), and the last
//                     { …, type: 'part', ask, got }                           a library file (text; a font's bytes)
//                     { …, type: 'prepare', kind }                            a file of this kind is coming
//                     { …, type: 'act', what }                                'find'
//   stage -> viewer   { beetleStage: 1, type: 'ready' }                       loaded, waiting for a file
//                     { …, type: 'shown' }                                    the file is on screen
//                     { …, type: 'failed', message }                          it couldn't be drawn
//                     { …, type: 'link', href }                               a link in it was clicked
//                     { …, type: 'inner', name, mime, buffer }                open a file found inside it
//                     { …, type: 'want', from, to }                           these bytes of the file, please
//                     { …, type: 'part', ask, path }                          this library file, please
//
// For a card's small picture (web/preview.js) nothing is put on screen:
//   holder -> stage   { beetleStage: 1, type: 'small', ask, file: { kind }, buffer | feed, width }   (`want` and `bytes` then carry `ask`)
//   stage -> holder   { …, type: 'small', ask, buffer }   a JPEG of its first page, or { …, ask, failed: true }
(() => {
  const sealed = self.origin === 'null';
  // On a developer's own machine the frame may be looked at without its sandbox. Anywhere else an
  // unsandboxed stage draws nothing: it would be running a stranger's file as Beetle.
  const local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
  const framed = window.parent !== window;
  const root = document.getElementById('stage');
  const post = (type, more = {}, transfer = []) => { if (framed) window.parent.postMessage({ beetleStage: 1, type, ...more }, '*', transfer); };
  let usedAt = 0;
  const used = () => { if (Date.now() - usedAt >= 5000) { usedAt = Date.now(); post('used'); } };
  for (const name of ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart']) window.addEventListener(name, used, { passive: true, capture: true });

  // On a developer's machine, what goes wrong in here is told to the viewer page: this frame's own
  // console can't be read from outside it.
  if (local) {
    window.addEventListener('securitypolicyviolation', (e) => post('note', { message: `csp ${e.violatedDirective} ${e.blockedURI}` }));
    window.addEventListener('error', (e) => post('note', { message: `error ${e.message || e.target?.src || e.target?.href || ''}` }), true);
    window.addEventListener('unhandledrejection', (e) => post('note', { message: `rejection ${e.reason?.message || e.reason}` }));
  }
  // ---------- small helpers every renderer uses ----------
  function el(tag, attrs = {}, ...kids) {
    const n = document.createElement(tag);
    if (tag === 'textarea' || tag === 'input') n.setAttribute('autocorrect', 'off'); // words stay as typed
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === null || v === undefined || v === false) continue;
      if (k === 'class') n.className = v;
      else if (k.startsWith('on') && typeof v === 'function') n.addEventListener(k.slice(2), v);
      else if (k === 'text') n.textContent = v;
      else n.setAttribute(k, v === true ? '' : String(v));
    }
    for (const kid of kids.flat(Infinity)) if (kid !== null && kid !== undefined && kid !== false) n.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
    return n;
  }
  const ic = (name) => el('i', { class: `ph ph-${name}`, 'aria-hidden': 'true' });
  const origin = location.origin;                        // where Beetle's files are, even with no origin of our own
  const loaded = new Map();
  // A browser keeps nothing for a frame with no origin, so the page around it, which has one, is
  // asked for each library file. If it doesn't answer, the file is loaded from Beetle as before.
  const asks = new Map();
  let askN = 0;
  function part(path) {
    if (!framed) return Promise.resolve(null);
    return new Promise((ok) => {
      const ask = ++askN;
      const wait = setTimeout(() => { asks.delete(ask); ok(null); }, 15000);
      asks.set(ask, (got) => { clearTimeout(wait); ok(got ?? null); });
      post('part', { ask, path });
    });
  }
  const asUrl = (text, type) => URL.createObjectURL(new Blob([text], { type }));
  function script(src) {
    if (!loaded.has(src)) {
      loaded.set(src, part(src).then((text) => new Promise((ok, no) => {
        const s = el('script', { src: typeof text === 'string' ? asUrl(`${text}\n//# sourceURL=${origin}${src}`, 'text/javascript') : src });
        s.onload = () => ok();
        s.onerror = () => { loaded.delete(src); no(new Error('A part of the viewer could not be loaded.')); };
        document.head.append(s);
      })));
    }
    return loaded.get(src);
  }
  function style(href) {
    if (!loaded.has(href)) {
      loaded.set(href, new Promise((ok) => {
        const l = el('link', { rel: 'stylesheet', href });
        l.onload = () => ok();
        l.onerror = () => ok();
        document.head.append(l);
      }));
    }
    return loaded.get(href);
  }
  // `alone`: a module that imports nothing beside it.
  const module = async (src, alone = false) => {
    const text = alone ? await part(src) : null;
    return import(typeof text === 'string' ? asUrl(text, 'text/javascript') : `${origin}${src}`);
  };
  // The two fonts, the same way: the icons (their style sheet and their file) and the words.
  async function face(name, path, desc) {
    const got = await part(path);
    document.fonts.add(await new FontFace(name, got instanceof ArrayBuffer ? got : `url("${origin}${path}")`, desc).load());
  }
  const ICONS = '/vendor/phosphor/regular';
  part(`${ICONS}.css`).then((css) => {
    if (typeof css !== 'string') { document.head.prepend(el('link', { rel: 'stylesheet', href: `${ICONS}.css` })); return; }
    document.head.prepend(el('style', {}, css.replace(/@font-face\s*\{[^}]*\}/, '')));
    face('Phosphor', `${ICONS}-Phosphor.woff2`, { style: 'normal', weight: 'normal', display: 'block' }).catch(() => {});
  });
  face('Allo', '/fonts/allo/AlloVariable.woff2', { style: 'normal', weight: '100 900', display: 'swap' }).catch(() => {});
  // A file's text: UTF-8 unless it says UTF-16.
  function textOf(buffer) {
    const b = new Uint8Array(buffer);
    if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b.subarray(2));
    if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b.subarray(2));
    return new TextDecoder('utf-8').decode(b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf ? b.subarray(3) : b);
  }
  const sizeText = (n) => (!Number.isFinite(n) || n < 0 ? '' : n < 1024 ? `${n} B` : n < 1048576 ? `${Math.round(n / 1024)} KB` : n < 1073741824 ? `${(n / 1048576).toFixed(1)} MB` : `${(n / 1073741824).toFixed(1)} GB`);

  // The bar that floats over what is shown: zoom, pages, tabs. One at a time.
  let barNow = null;
  function bar(...items) {
    barNow?.remove();
    const kids = items.flat().filter(Boolean);
    if (!kids.length) { barNow = null; return null; }
    barNow = el('div', { class: 'st-bar', role: 'toolbar' }, kids);
    document.body.append(barNow);
    beetleFloat(barNow, null, { side: 'bottom', edge: 12, from: 14 });
    return barNow;
  }
  const button = (icon, label, onclick, more = {}) => el('button', { type: 'button', class: 'st-btn', title: label, 'aria-label': label, onclick, ...more }, ic(icon));
  const chip = (text, more = {}) => el('span', { class: 'st-chip', ...more }, text);
  // A choice of a few: tabs of a workbook, "Tree | Text".
  function tabs(names, onPick, at = 0) {
    const box = el('div', { class: 'st-tabs', role: 'tablist' });
    const pick = (i) => { [...box.children].forEach((b, k) => b.setAttribute('aria-selected', String(k === i))); onPick(i); };
    names.forEach((n, i) => box.append(el('button', { type: 'button', role: 'tab', class: 'st-tab', 'aria-selected': String(i === at), title: n, onclick: () => pick(i) }, n)));
    return box;
  }
  const note = (text, cls = '') => el('p', { class: `st-note ${cls}`.trim() }, text);

  // HTML from a file is cleaned before it is shown, whatever made it.
  async function clean(html, opts = {}) {
    await script('/vendor/dompurify/purify.min.js');
    if (!clean.hooked) {
      clean.hooked = true;
      // A picture that isn't inside the file itself never gets as far as asking for it: its
      // address is set aside (data-remote) for tamePictures, or for a book or a mail to fill in.
      window.DOMPurify.addHook('afterSanitizeAttributes', (node) => {
        if (node.nodeName !== 'IMG') return;
        const src = node.getAttribute('src') || '';
        node.removeAttribute('srcset');
        if (/^(data:image\/(png|jpe?g|gif|webp|avif|bmp)|blob:)/i.test(src)) return;
        node.setAttribute('data-remote', src);
        node.removeAttribute('src');
      });
    }
    return window.DOMPurify.sanitize(String(html), {
      USE_PROFILES: { html: true, svg: !!opts.svg, mathMl: false },
      FORBID_TAGS: ['style', 'form', 'textarea', 'select', 'button', 'video', 'audio', 'iframe', 'object', 'embed', 'link', 'meta', 'base', ...(opts.forbid || [])],
      FORBID_ATTR: opts.styles ? [] : ['style'],
      ADD_ATTR: opts.attrs || [],
      ALLOW_DATA_ATTR: false,
      RETURN_DOM_FRAGMENT: true,
    });
  }
  // Pictures that live on another site are never fetched: their place shows what they are instead.
  function tamePictures(scope) {
    for (const img of scope.querySelectorAll('img')) {
      const src = img.getAttribute('src') || img.getAttribute('data-remote') || '';
      if (/^(data:image\/(png|jpe?g|gif|webp|avif|bmp)|blob:)/i.test(src)) continue;
      let host = '';
      try { host = new URL(src).hostname; } catch { /* a path beside the file: not here */ }
      const href = /^https?:\/\//i.test(src) ? src : '';
      const tag = el(href ? 'a' : 'span', { class: 'st-remote', title: href || src, ...(href ? { href } : {}) }, ic('image'), img.getAttribute('alt') || host || 'Picture');
      img.replaceWith(tag);
    }
  }

  // Links: one inside the page scrolls to it; any other is the viewer's to open.
  document.addEventListener('click', (e) => {
    const a = e.target.closest?.('a[href]');
    if (!a || a.closest('.leaflet-control')) return;
    const href = a.getAttribute('href') || '';
    e.preventDefault();
    if (href.startsWith('#')) {
      const to = document.getElementById(decodeURIComponent(href.slice(1))) || document.getElementsByName(decodeURIComponent(href.slice(1)))[0];
      to?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    if (/^https?:\/\//i.test(href)) post('link', { href });
    else if (/^mailto:/i.test(href)) post('link', { href });
  }, true);

  // ---------- which file of ours draws which kind ----------
  const FILES = {
    pdf: 'r-pdf.js',
    markdown: 'r-doc.js', notebook: 'r-doc.js', text: 'r-doc.js', code: 'r-doc.js', data: 'r-doc.js', html: 'r-doc.js',
    email: 'r-doc.js', calendar: 'r-doc.js', contact: 'r-doc.js', subtitles: 'r-doc.js', document: 'r-doc.js',
    sheet: 'r-office.js', table: 'r-office.js', docx: 'r-office.js', pptx: 'r-office.js', epub: 'r-office.js',
    odt: 'r-odt.js', rtf: 'r-odt.js',
    font: 'r-more.js', archive: 'r-more.js', model: 'r-more.js', geo: 'r-more.js',
  };
  const Stage = window.Stage = {
    renderers: {}, smalls: {}, prepares: {}, acts: {}, root, el, ic, script, style, module, part, origin, textOf, sizeText, bar, button, chip, tabs, note, clean, tamePictures, post,
    inner: (name, bytes, mime = '') => { const b = bytes.buffer.byteLength === bytes.byteLength ? bytes.buffer : bytes.slice().buffer; post('inner', { name, mime, buffer: b }, [b]); },
  };

  // A file whose bytes come as they are asked for: what draws it sets `hear`, and is told what came
  // before it did.
  let feed = null;
  function feeding({ length, whole }, ask = 0) {
    const early = [];
    return { length, whole: !!whole, want: (from, to) => post('want', { from, to, ...(ask ? { ask } : {}) }), early, tell(m) { early.push(m); }, set hear(fn) { this.tell = fn; for (const m of early.splice(0)) fn(m); } };
  }
  const prepared = (kind) => (FILES[kind] ? script(`/open/${FILES[kind]}`).then(() => Stage.prepares[kind]?.()).catch(() => {}) : null);

  let showing = 0;
  async function show(msg) {
    const turn = ++showing;
    feed = msg.feed ? feeding(msg.feed) : null;
    Stage.acts = {};
    const file = msg.file || {};
    document.documentElement.dataset.theme = msg.theme === 'dark' ? 'dark' : msg.theme === 'light' ? 'light' : 'auto';
    document.documentElement.dataset.kind = file.kind || '';
    root.replaceChildren(el('div', { class: 'st-wait', role: 'status', 'aria-label': 'Opening' }, el('span', { class: 'st-spin' })));
    bar();
    try {
      const part = FILES[file.kind];
      if (!part) throw new Error('Beetle can’t preview this kind of file.');
      await script(`/open/${part}`);
      const draw = Stage.renderers[file.kind];
      if (!draw) throw new Error('Beetle can’t preview this kind of file.');
      const stageFor = el('div', { class: `st-view st-${file.kind}` });
      const ctx = {
        ...file, buffer: msg.buffer, bytes: new Uint8Array(msg.buffer || new ArrayBuffer(0)), view: stageFor, data: msg.data || null, feed,
        text: () => textOf(msg.buffer), dark: () => getComputedStyle(document.documentElement).colorScheme === 'dark' || matchMedia('(prefers-color-scheme: dark)').matches && document.documentElement.dataset.theme !== 'light',
        still: () => turn === showing,
      };
      root.replaceChildren(stageFor);
      // Some libraries measure the place they draw into: it is in the page before they start.
      await draw(ctx);
      if (turn !== showing) return;
      root.querySelector('.st-wait')?.remove();
      post('shown');
    } catch (e) {
      if (turn !== showing) return;
      console.error(e);
      root.replaceChildren();
      bar();
      post('failed', { message: String(e?.message || e || 'That file could not be shown.').slice(0, 300) });
    }
  }

  const smallFeeds = new Map();              // a small picture's own file, while it is being made
  async function small(msg) {
    try {
      const kind = String(msg.file?.kind || '');
      if (!FILES[kind]) throw new Error('no small picture for that');
      await script(`/open/${FILES[kind]}`);
      const from = msg.feed ? feeding(msg.feed, msg.ask) : null;
      if (from) smallFeeds.set(msg.ask, from);
      const blob = await Stage.smalls[kind](new Uint8Array(msg.buffer || 0), Math.max(48, Math.min(512, Number(msg.width) || 160)), { feed: from });
      const buffer = await blob.arrayBuffer();
      post('small', { ask: msg.ask, buffer }, [buffer]);
    } catch (e) { post('small', { ask: msg.ask, failed: true, message: String(e?.message || e).slice(0, 200) }); }
    smallFeeds.delete(msg.ask);
  }

  if (!framed || (!sealed && !local)) {
    root.replaceChildren(note('This page only works inside Beetle.'));
    return;
  }
  window.addEventListener('message', (e) => {
    if (e.source !== window.parent || !e.data || e.data.beetleStage !== 1) return;
    if (e.data.type === 'show') show(e.data);
    if (e.data.type === 'small') small(e.data);
    if (e.data.type === 'part') { const got = asks.get(e.data.ask); asks.delete(e.data.ask); got?.(e.data.got); }
    if (e.data.type === 'prepare') prepared(String(e.data.kind || ''));
    if (e.data.type === 'bytes' || e.data.type === 'more' || e.data.type === 'end') (e.data.ask ? smallFeeds.get(e.data.ask) : feed)?.tell(e.data);
    if (e.data.type === 'act') Stage.acts[e.data.what]?.();
    if (e.data.type === 'theme') document.documentElement.dataset.theme = e.data.theme === 'dark' ? 'dark' : e.data.theme === 'light' ? 'light' : 'auto';
  });
  post('ready');
})();
