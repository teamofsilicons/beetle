// PDF, by pdf.js (Apache-2.0; its "legacy" build, for browsers a few years old) and its own viewer
// parts: the text layer (selecting, finding), the annotation layer (links to the web, to other
// pages, and addresses that are only written out), the outline, and drawing that stays sharp when
// zoomed in on a dense screen. Around them: pages as small pictures, finding, and a bar.
// Nothing in a PDF is run: no scripting, no forms to send.
//
// The bytes come as pdf.js asks for them (`ctx.feed`, see stage.js) or all at once (`ctx.bytes`).
(() => {
  const S = window.Stage;
  const { el, ic, button } = S;
  const PATH = '/vendor/pdfjs/';
  const V = `${S.origin}${PATH}`;
  let lib = null;
  let viewing = null;
  const textOfPart = async (path) => { const got = await S.part(path); return typeof got === 'string' ? got : fetch(`${S.origin}${path}`).then((r) => (r.ok ? r.text() : Promise.reject(new Error(`${r.status}`)))); };

  const load = () => (lib ||= start().catch((e) => { lib = null; throw e; }));
  async function start() {
    const module = S.module(`${PATH}pdf.legacy.min.js`, true);
    // A frame with no origin can't start a worker from Beetle's address, nor (in Chrome) a module
    // worker from a blob, nor import a module inside a plain one. So: pdf.js's worker as a plain
    // script, from a blob. If that does not start either, pdf.js parses on this thread.
    const started = await new Promise((done) => {
      let w = null;
      const no = (why = '') => { S.post?.('note', { message: `pdf worker: ${why}` }); try { w?.terminate(); } catch { /* never started */ } done(null); };
      let wait = 0;
      // The worker starts from a blob and can load nothing else, so what an older browser lacks
      // (old.js) goes in at the top of it.
      Promise.all([textOfPart(`${PATH}pdf.worker.legacy.min.js`), textOfPart('/open/old.js').catch(() => '')]).then(([code, old]) => {
        // pdf.js ships its worker as a module. As a plain script it needs its one export gone and
        // its own address spelled out; if the file ever stops having that shape, no worker.
        const tail = 'export{WorkerMessageHandler};';
        if (!code.trimEnd().endsWith(tail)) { no('shape'); return; }
        const plain = `${old}\n${code.trimEnd().slice(0, -tail.length).replaceAll('import.meta.url', JSON.stringify(`${V}pdf.worker.legacy.min.js`))}\npostMessage({ stageUp: 1 });`;
        wait = setTimeout(() => no('slow'), 6000);
        w = new Worker(URL.createObjectURL(new Blob([plain], { type: 'text/javascript' })));
        w.addEventListener('error', (e) => { clearTimeout(wait); no(`error ${e.message || ''}`); }, { once: true });
        const up = (e) => {
          if (e.data?.stageUp === undefined) return;       // pdf.js's own first word comes before ours
          w.removeEventListener('message', up);
          clearTimeout(wait);
          done(w);
        };
        w.addEventListener('message', up);
      }).catch((e) => { clearTimeout(wait); no(`threw ${e.message}`); });
    });
    const pdfjs = await module;
    if (started) pdfjs.GlobalWorkerOptions.workerPort = started;
    else {
      pdfjs.GlobalWorkerOptions.workerSrc = `${V}pdf.worker.legacy.min.js`;
      try { globalThis.pdfjsWorker = await S.module(`${PATH}pdf.worker.legacy.min.js`); } catch { /* pdf.js tries by itself */ }
      S.post?.('note', { message: 'pdf on the main thread' });
    }
    return pdfjs;
  }
  // pdf.js's viewer parts and their style sheet, which look for pdf.js on the page.
  const parts = () => (viewing ||= (async () => {
    const css = textOfPart(`${PATH}pdf_viewer.min.css`).then((text) => document.head.append(el('style', {}, text.replaceAll('url(images/', `url(${V}images/`))));
    const code = textOfPart(`${PATH}pdf_viewer.legacy.min.js`);
    globalThis.pdfjsLib = await load();
    const [made] = await Promise.all([code.then((text) => import(URL.createObjectURL(new Blob([text], { type: 'text/javascript' })))), css]);
    return made;
  })().catch((e) => { viewing = null; throw e; }));
  S.prepares.pdf = parts;

  const reading = (from) => ({
    ...from, cMapUrl: `${V}cmaps/`, cMapPacked: true, standardFontDataUrl: `${V}standard_fonts/`, wasmUrl: `${V}wasm/`, iccUrl: `${V}iccs/`,
    isEvalSupported: false, enableXfa: false, stopAtErrors: false,
  });
  // Where pdf.js gets its bytes from when they come as asked for.
  function source(pdfjs, ctx) {
    if (!ctx.feed) return { data: ctx.bytes };
    const { feed } = ctx;
    const range = new pdfjs.PDFDataRangeTransport(feed.length, null);
    range.requestDataRange = (from, to) => feed.want(from, to);
    feed.hear = (m) => {
      if (m.type === 'bytes') range.onDataRange(m.from, new Uint8Array(m.buffer));
      if (m.type === 'more') range.onDataProgressiveRead(new Uint8Array(m.buffer));
      if (m.type === 'end') range.onDataProgressiveDone();
    };
    // A small file is read through while the first pages are drawn; of a big one only what is looked at.
    // Small parts: pdf.js looks up the last page when it opens a file, which can touch a little of
    // every page; parts next to each other are asked for as one anyway.
    return { range, disableStream: !feed.whole, disableAutoFetch: true, rangeChunkSize: 65536 };
  }

  // The top of the first page as a small picture `width` wide, for a card: a JPEG.
  S.smalls.pdf = async (bytes, width, ctx = {}) => {
    const pdfjs = await load();
    const task = pdfjs.getDocument(reading(source(pdfjs, { bytes, feed: ctx.feed })));
    try {
      const page = await (await task.promise).getPage(1);
      const vp = page.getViewport({ scale: width / page.getViewport({ scale: 1 }).width });
      const canvas = el('canvas', { width: Math.ceil(vp.width), height: Math.ceil(Math.min(vp.height, vp.width * 1.42)) });
      const g = canvas.getContext('2d');
      g.fillStyle = '#fff';
      g.fillRect(0, 0, canvas.width, canvas.height);
      // Drawn as for printing: pdf.js then waits for no animation frame, which a frame that is
      // out of sight (the one a card's picture is made in) may never be given.
      await page.render({ canvas, canvasContext: g, viewport: vp, intent: 'print' }).promise;
      return await new Promise((ok, no) => { canvas.toBlob((b) => (b ? ok(b) : no(new Error('no picture'))), 'image/jpeg', 0.85); });
    } finally { Promise.resolve(task.destroy()).catch(() => {}); }
  };

  // A locked PDF: its password is asked for here, used here, and goes nowhere.
  function unlock(ctx, again) {
    return new Promise((ok) => {
      const input = el('input', { type: 'password', class: 'st-pdf-key', 'aria-label': 'Password', autocomplete: 'off', placeholder: 'Password' });
      // Not a form: this frame may not send one (its sandbox), so pressing its button would do nothing.
      const open = () => { if (input.value) { form.remove(); ok(input.value); } };
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); open(); } });
      const form = el('div', { class: 'st-pdf-lock', role: 'group', 'aria-label': 'Password' },
        el('span', { class: 'st-pdf-lock-icon' }, ic('lock-key')), el('strong', {}, again ? 'That wasn’t the password' : 'This PDF is locked'), input, el('button', { type: 'button', class: 'st-pdf-go', onclick: open }, 'Open'));
      ctx.view.append(form);
      S.post('shown');
      input.focus();
    });
  }

  S.renderers.pdf = async (ctx) => {
    const [pdfjs, P] = await Promise.all([load(), parts()]);
    if (!ctx.still()) return;
    const task = pdfjs.getDocument(reading(source(pdfjs, ctx)));
    task.onPassword = (use, why) => { unlock(ctx, why === pdfjs.PasswordResponses.INCORRECT_PASSWORD).then(use); };
    let doc;
    try { doc = await task.promise; } catch (e) {
      throw new Error(e?.name === 'InvalidPDFException' ? 'It isn’t a whole PDF: something is missing or damaged.' : e?.message || 'That PDF could not be read.');
    }
    if (!ctx.still()) { task.destroy(); return; }
    const small = matchMedia('(max-width: 640px)').matches;
    const touch = matchMedia('(pointer: coarse)').matches;

    // ---------- the page: small pictures at the side, the document, the bar ----------
    const pages = el('div', { class: 'pdfViewer' });
    const scroll = el('div', { class: 'st-pdf-scroll', tabindex: '0', 'aria-label': 'Pages' }, pages);
    const side = el('aside', { class: 'st-pdf-side', hidden: true });
    ctx.view.append(el('div', { class: 'st-pdf-app' }, side, el('div', { class: 'st-pdf-main' }, scroll)));

    const bus = new P.EventBus();
    const links = new P.PDFLinkService({ eventBus: bus, externalLinkTarget: P.LinkTarget.BLANK, externalLinkRel: 'noopener noreferrer' });
    const finder = new P.PDFFindController({ eventBus: bus, linkService: links });
    const viewer = new P.PDFViewer({
      container: scroll, viewer: pages, eventBus: bus, linkService: links, findController: finder,
      textLayerMode: 1, annotationMode: pdfjs.AnnotationMode.ENABLE, annotationEditorMode: pdfjs.AnnotationEditorType.DISABLE,
      imageResourcesPath: `${V}images/`, maxCanvasPixels: touch ? 2 ** 23 : 2 ** 24, capCanvasAreaFactor: -1, enableDetailCanvas: true, enableAutoLinking: true,
    });
    links.setViewer(viewer);
    const first = new Promise((ok) => {
      bus.on('pagerendered', () => ok(), { once: true });
      setTimeout(ok, 20000);
    });
    const many = doc.numPages;

    // ---------- the bar ----------
    const at = el('input', { class: 'st-pdf-at', type: 'text', inputmode: 'numeric', value: '1', 'aria-label': 'Page', size: String(String(many).length) });
    at.addEventListener('focus', () => at.select());
    at.addEventListener('change', () => { const n = Math.round(Number(at.value)); if (n >= 1 && n <= many) viewer.currentPageNumber = n; at.value = String(viewer.currentPageNumber); });
    at.addEventListener('keydown', (e) => { if (e.key === 'Enter') { at.blur(); scroll.focus({ preventScroll: true }); } });
    const fitting = small || touch ? 'page-width' : 'auto';
    const pct = el('button', { type: 'button', class: 'st-chip st-pdf-pct', title: 'Fit the width', onclick: () => { viewer.currentScaleValue = fitting; } }, '100%');
    const zoom = (steps) => viewer.updateScale({ steps, drawingDelay: 250 });
    const sideBtn = button('sidebar-simple', 'Pages', () => showSide(side.hidden), { 'aria-pressed': 'false' });
    const findBtn = button('magnifying-glass', 'Find', () => openFind());
    const moreBtn = button('dots-three', 'More', () => openMore());
    S.bar(sideBtn, el('span', { class: 'st-pdf-where' }, at, el('span', {}, `/ ${many}`)),
      el('span', { class: 'st-pdf-zoom' }, button('minus', 'Smaller', () => zoom(-1)), pct, button('plus', 'Bigger', () => zoom(1))), findBtn, moreBtn);
    bus.on('pagechanging', (e) => { at.value = String(e.pageNumber); markSide(e.pageNumber); });
    bus.on('scalechanging', (e) => { pct.textContent = `${Math.round(e.scale * 100)}%`; });
    bus.on('pagesinit', () => { viewer.currentScaleValue = fitting; });

    let menu = null;
    function openMore() {
      if (menu) { shutMore(); return; }
      const item = (icon, label, run, on = null) => el('button', { type: 'button', role: on === null ? 'menuitem' : 'menuitemcheckbox', 'aria-checked': on === null ? null : String(on), class: 'st-menu-item', onclick: () => { shutMore(); run(); } }, ic(icon), label, on ? ic('check') : null);
      const two = viewer.spreadMode === 1;
      menu = el('div', { class: 'st-menu', role: 'menu' },
        item('arrows-horizontal', 'Fit the width', () => { viewer.currentScaleValue = 'page-width'; }),
        item('frame-corners', 'Fit the page', () => { viewer.currentScaleValue = 'page-fit'; }),
        item('book-open', 'Two pages', () => { viewer.spreadMode = two ? 0 : 1; viewer.currentScaleValue = 'page-width'; }, two),
        item('arrow-clockwise', 'Turn', () => { viewer.pagesRotation = (viewer.pagesRotation + 90) % 360; for (const t of thumbs) t.drawn = false; watchThumbs(); }));
      beetleFloat(menu, moreBtn, { side: 'above', align: 'center', gap: 10 });
      setTimeout(() => document.addEventListener('pointerdown', outside, true));
    }
    const outside = (e) => { if (menu && !menu.contains(e.target) && !moreBtn.contains(e.target)) shutMore(); };
    function shutMore() { menu?.remove(); menu = null; document.removeEventListener('pointerdown', outside, true); }

    // ---------- finding ----------
    let findBox = null;
    let query = '';
    const ask = (type, back = false) => bus.dispatch('find', { source: null, type, query, caseSensitive: false, entireWord: false, highlightAll: true, findPrevious: back, matchDiacritics: false });
    function openFind() {
      if (findBox) { findBox.input.select(); findBox.input.focus(); return; }
      const count = el('span', { class: 'st-pdf-count', role: 'status' });
      const input = el('input', { type: 'text', class: 'st-pdf-find', placeholder: 'Find', 'aria-label': 'Find in this PDF', enterkeyhint: 'search', autocapitalize: 'off', spellcheck: 'false', value: query });
      let timer = 0;
      input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => { query = input.value; if (!query) count.textContent = ''; ask(''); }, 120); });
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); if (query !== input.value) { query = input.value; ask(''); } else ask('again', e.shiftKey); } if (e.key === 'Escape') { e.stopPropagation(); shutFind(); } });
      findBox = el('div', { class: 'st-pdf-findbox', role: 'search' }, input, count, button('caret-up', 'Previous', () => ask('again', true)), button('caret-down', 'Next', () => ask('again')), button('x', 'Close', shutFind));
      findBox.input = input;
      findBox.count = count;
      ctx.view.append(findBox);
      beetleFloat(findBox, null, { side: 'top', align: 'end', edge: 10 });
      input.focus();
      input.select();
      if (query) ask('');
    }
    function shutFind() { if (!findBox) return; findBox.remove(); findBox = null; bus.dispatch('findbarclose', { source: null }); scroll.focus({ preventScroll: true }); }
    const counted = ({ current = 0, total = 0 } = {}, state = null) => { if (findBox && query) findBox.count.textContent = total ? `${current} of ${total}` : state === P.FindState.NOT_FOUND ? 'Nothing' : ''; };
    bus.on('updatefindmatchescount', (e) => counted(e.matchesCount));
    bus.on('updatefindcontrolstate', (e) => { counted(e.matchesCount, e.state); findBox?.classList.toggle('none', e.state === P.FindState.NOT_FOUND && !!query); });
    S.acts.find = openFind;

    // ---------- the side: pages as small pictures, and the document's own contents ----------
    const thumbs = [];
    let sideMade = false;
    const list = el('div', { class: 'st-pdf-thumbs' });
    const tree = el('div', { class: 'st-pdf-tree', hidden: true });
    const WIDE = 120;
    let watcher = null;
    const queue = [];
    let drawing = false;
    async function drawThumbs() {
      if (drawing) return;
      drawing = true;
      try { while (queue.length) {
        const t = queue.pop();                                            // the one that came into sight last
        if (t.drawn || !t.seen || !ctx.still()) continue;
        t.drawn = true;
        try {
          const page = await doc.getPage(t.n);
          const turned = { rotation: (page.rotate + viewer.pagesRotation) % 360 };
          const one = page.getViewport({ scale: 1, ...turned });
          const ratio = Math.min(2, window.devicePixelRatio || 1);
          const vp = page.getViewport({ scale: WIDE * ratio / one.width, ...turned });
          const canvas = el('canvas', { width: Math.floor(vp.width), height: Math.floor(vp.height), 'aria-hidden': 'true' });
          await page.render({ canvas, canvasContext: canvas.getContext('2d'), viewport: vp }).promise;
          t.box.style.aspectRatio = `${vp.width} / ${vp.height}`;
          t.box.replaceChildren(canvas);
        } catch { t.drawn = false; return; }
      } } finally { drawing = false; }
    }
    function watchThumbs() {
      watcher?.disconnect();
      if (side.hidden) return;
      watcher = new IntersectionObserver((seen) => {
        for (const it of seen) { const t = thumbs[Number(it.target.dataset.page) - 1]; t.seen = it.isIntersecting; if (t.seen && !t.drawn) queue.push(t); }
        drawThumbs();
      }, { root: list, rootMargin: '300px 0px' });
      for (const t of thumbs) watcher.observe(t.node);
    }
    const goneTo = () => { if (small) showSide(false); };
    async function makeSide() {
      if (sideMade) return;
      sideMade = true;
      const { width, height } = viewer.getPageView(0)?.viewport || { width: 1, height: 1.414 };
      for (let n = 1; n <= many; n += 1) {
        const box = el('span', { class: 'st-pdf-small' });
        box.style.aspectRatio = `${width} / ${height}`;
        const node = el('button', { type: 'button', class: 'st-pdf-thumb', 'data-page': n, 'aria-label': `Page ${n}`, onclick: () => { viewer.currentPageNumber = n; goneTo(); } }, box, el('span', {}, String(n)));
        thumbs.push({ n, box, node, drawn: false, seen: false });
        list.append(node);
      }
      side.append(list, tree);
      const outline = await doc.getOutline().catch(() => null);
      if (!outline?.length) return;
      const tabs = S.tabs(['Pages', 'Contents'], (i) => { list.hidden = i !== 0; tree.hidden = i !== 1; if (i === 0) watchThumbs(); });
      side.prepend(tabs);
      tree.append(branch(outline, 0));
    }
    function branch(items, depth) {
      return el('ul', {}, items.slice(0, 2000).map((it) => {
        const kids = it.items?.length && depth < 12 ? branch(it.items, depth + 1) : null;
        const open = depth === 0 && items.length <= 30;
        if (kids) kids.hidden = !open;
        const fold = kids ? el('button', { type: 'button', class: 'st-pdf-fold', 'aria-label': 'Show what is in it', 'aria-expanded': String(open), onclick: () => { kids.hidden = !kids.hidden; fold.setAttribute('aria-expanded', String(!kids.hidden)); } }, ic('caret-right')) : null;
        const go = () => { if (it.url) S.post('link', { href: it.url }); else if (it.dest) { links.goToDestination(it.dest); goneTo(); } };
        return el('li', {}, el('div', { class: 'st-pdf-item' }, fold || el('span', { class: 'st-pdf-fold' }), el('button', { type: 'button', class: `st-pdf-to${it.bold ? ' strong' : ''}`, title: it.title, onclick: go }, it.title || 'Untitled')), kids);
      }));
    }
    function markSide(n) {
      if (!sideMade) return;
      for (const t of thumbs) if (t.node.classList.contains('on') !== (t.n === n)) { t.node.classList.toggle('on', t.n === n); if (t.n === n && !side.hidden) t.node.scrollIntoView({ block: 'nearest' }); }
    }
    function showSide(on) {
      side.hidden = !on;
      sideBtn.setAttribute('aria-pressed', String(on));
      const keep = viewer.currentScaleValue;
      if (on) makeSide().then(() => markSide(viewer.currentPageNumber));
      watchThumbs();
      // The width that fits is another one now.
      if (/^(auto|page-)/.test(keep)) requestAnimationFrame(() => { viewer.currentScaleValue = keep; });
    }

    // ---------- keys, the wheel, two fingers ----------
    window.addEventListener('keydown', (e) => {
      if (!ctx.still()) return;
      const cmd = e.metaKey || e.ctrlKey;
      const typing = /^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName || '');
      if (cmd && e.key.toLowerCase() === 'f') { e.preventDefault(); openFind(); }
      else if (cmd && e.key.toLowerCase() === 'g') { e.preventDefault(); if (query) ask('again', e.shiftKey); }
      else if (cmd && (e.key === '=' || e.key === '+')) { e.preventDefault(); zoom(1); }
      else if (cmd && e.key === '-') { e.preventDefault(); zoom(-1); }
      else if (cmd && e.key === '0') { e.preventDefault(); viewer.currentScaleValue = fitting; }
      else if (e.key === 'Escape') { if (menu) shutMore(); else if (findBox) shutFind(); }
      else if (!typing && !cmd && e.key === 'ArrowRight' && scroll.scrollWidth <= scroll.clientWidth) { e.preventDefault(); viewer.nextPage(); }
      else if (!typing && !cmd && e.key === 'ArrowLeft' && scroll.scrollWidth <= scroll.clientWidth) { e.preventDefault(); viewer.previousPage(); }
      else if (!typing && e.key === 'Home') { e.preventDefault(); viewer.currentPageNumber = 1; }
      else if (!typing && e.key === 'End') { e.preventDefault(); viewer.currentPageNumber = many; }
    });
    scroll.addEventListener('wheel', (e) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      viewer.updateScale({ scaleFactor: Math.exp(-Math.max(-60, Math.min(60, e.deltaY)) / 100), drawingDelay: 300, origin: [e.clientX, e.clientY] });
    }, { passive: false });
    if (pdfjs.TouchManager) {
      let spread = 1;                                                     // what is too small a change to show yet
      new pdfjs.TouchManager({
        container: scroll, signal: new AbortController().signal,
        onPinching: (origin, was, now) => {
          spread *= now / was;
          const factor = Math.floor(viewer.currentScale * spread * 100) / (100 * viewer.currentScale);
          if (factor === 1) return;
          spread /= factor;
          viewer.updateScale({ scaleFactor: factor, drawingDelay: 300, origin });
        },
        onPinchEnd: () => { spread = 1; },
      });
    }
    let wide = scroll.clientWidth;
    new ResizeObserver(() => {
      if (Math.abs(scroll.clientWidth - wide) < 4) return;
      wide = scroll.clientWidth;
      const keep = viewer.currentScaleValue;
      if (/^(auto|page-)/.test(keep)) viewer.currentScaleValue = keep;
      viewer.update();
    }).observe(scroll);

    // Drawn again when the screen's density changes: the window went to another display, or this
    // frame was new and heard late which one it is on.
    const density = () => matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`).addEventListener('change', () => { viewer.refresh(); density(); }, { once: true });
    density();

    viewer.setDocument(doc);
    links.setDocument(doc, null);
    finder.setDocument(doc);
    await first;
    scroll.focus({ preventScroll: true });
  };
})();
