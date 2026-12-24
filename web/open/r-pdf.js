// PDF, drawn by pdf.js (Apache-2.0; its "legacy" build, for browsers a few years old). Pages are
// parsed in pdf.js's own worker and drawn as they come near the view; text can be selected.
// Nothing in a PDF is run: no scripting, no forms.
(() => {
  const S = window.Stage;
  const { el, button, chip } = S;
  const V = `${S.origin}/vendor/pdfjs/`;
  let lib = null;

  async function load() {
    if (lib) return lib;
    lib = await S.module('/vendor/pdfjs/pdf.legacy.min.js');
    // A frame with no origin can't start a worker from Beetle's address, nor (in Chrome) a module
    // worker from a blob, nor import a module inside a plain one. So: pdf.js's worker as a plain
    // script, from a blob. If that does not start either, pdf.js parses on this thread.
    const started = await new Promise((done) => {
      let w = null;
      const no = (why = '') => { S.post?.('note', { message: `pdf worker: ${why}` }); try { w?.terminate(); } catch { /* never started */ } done(null); };
      const wait = setTimeout(() => no('slow'), 4000);
      // The worker starts from a blob and can load nothing else, so what an older browser lacks
      // (old.js) goes in at the top of it.
      const text = (url) => fetch(url).then((r) => (r.ok ? r.text() : Promise.reject(new Error(`${r.status}`))));
      Promise.all([text(`${V}pdf.worker.legacy.min.js`), text(`${S.origin}/open/old.js`).catch(() => '')]).then(([code, old]) => {
        // pdf.js ships its worker as a module. As a plain script it needs its one export gone and
        // its own address spelled out; if the file ever stops having that shape, no worker.
        const tail = 'export{WorkerMessageHandler};';
        if (!code.trimEnd().endsWith(tail)) { clearTimeout(wait); no('shape'); return; }
        const plain = `${old}\n${code.trimEnd().slice(0, -tail.length).replaceAll('import.meta.url', JSON.stringify(`${V}pdf.worker.legacy.min.js`))}\npostMessage({ stageUp: 1 });`;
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
    if (started) lib.GlobalWorkerOptions.workerPort = started;
    else {
      lib.GlobalWorkerOptions.workerSrc = `${V}pdf.worker.legacy.min.js`;
      try { globalThis.pdfjsWorker = await S.module('/vendor/pdfjs/pdf.worker.legacy.min.js'); } catch { /* pdf.js tries by itself */ }
      S.post?.('note', { message: 'pdf on the main thread' });
    }
    return lib;
  }

  const reading = (data) => ({
    data, cMapUrl: `${V}cmaps/`, cMapPacked: true, standardFontDataUrl: `${V}standard_fonts/`, wasmUrl: `${V}wasm/`, iccUrl: `${V}iccs/`,
    isEvalSupported: false, enableXfa: false, enableScripting: false, stopAtErrors: false,
  });

  // The top of the first page as a small picture `width` wide, for a card: a JPEG.
  S.smalls.pdf = async (bytes, width) => {
    const pdfjs = await load();
    const task = pdfjs.getDocument(reading(bytes));
    try {
      const page = await (await task.promise).getPage(1);
      const vp = page.getViewport({ scale: width / page.getViewport({ scale: 1 }).width });
      const canvas = el('canvas', { width: Math.ceil(vp.width), height: Math.ceil(Math.min(vp.height, vp.width * 1.42)) });
      const g = canvas.getContext('2d');
      g.fillStyle = '#fff';
      g.fillRect(0, 0, canvas.width, canvas.height);
      // Drawn as for printing: pdf.js then waits for no animation frame, which a frame that is
      // out of sight (the one a card's picture is made in) may never be given.
      await page.render({ canvasContext: g, viewport: vp, intent: 'print' }).promise;
      return await new Promise((ok, no) => { canvas.toBlob((b) => (b ? ok(b) : no(new Error('no picture'))), 'image/jpeg', 0.85); });
    } finally { Promise.resolve(task.destroy()).catch(() => {}); }
  };

  S.renderers.pdf = async (ctx) => {
    const pdfjs = await load();
    const doc = await pdfjs.getDocument(reading(ctx.bytes)).promise;
    if (!ctx.still()) return;
    const pages = el('div', { class: 'st-pdf-pages' });
    ctx.view.append(pages);
    const first = await doc.getPage(1);
    const base = first.getViewport({ scale: 1 });
    const room = () => Math.max(200, ctx.view.clientWidth - 32);
    let fit = Math.min(1.6, room() / base.width);
    let zoom = 1;                                          // times the width that fits
    const boxes = [];
    const drawn = new Map();                               // page number -> the scale it was drawn at
    const where = chip('1 / ' + doc.numPages, { class: 'st-chip st-pdf-where' });

    async function draw(n) {
      const box = boxes[n - 1];
      const scale = fit * zoom;
      if (!box || drawn.get(n) === scale) return;
      drawn.set(n, scale);
      const page = n === 1 ? first : await doc.getPage(n);
      const vp = page.getViewport({ scale });
      const ratio = Math.min(3, window.devicePixelRatio || 1);
      // A page far bigger than a screen is drawn smaller rather than not at all.
      const shrink = Math.min(1, Math.sqrt(16e6 / (vp.width * vp.height * ratio * ratio)));
      const canvas = el('canvas', { width: Math.floor(vp.width * ratio * shrink), height: Math.floor(vp.height * ratio * shrink) });
      canvas.style.width = `${Math.floor(vp.width)}px`;
      canvas.style.height = `${Math.floor(vp.height)}px`;
      await page.render({ canvasContext: canvas.getContext('2d'), viewport: vp, transform: ratio * shrink !== 1 ? [ratio * shrink, 0, 0, ratio * shrink, 0, 0] : null }).promise;
      if (drawn.get(n) !== scale) return;                  // zoomed again meanwhile
      const text = el('div', { class: 'st-pdf-text textLayer' });
      text.style.setProperty('--scale-factor', String(scale));
      box.replaceChildren(canvas, text);
      try {
        const layer = new pdfjs.TextLayer({ textContentSource: page.streamTextContent(), container: text, viewport: vp });
        await layer.render();
      } catch { /* a page without its text is still a page */ }
    }
    function size() {
      const scale = fit * zoom;
      boxes.forEach((b) => { b.style.width = `${Math.floor(b.pageW * scale)}px`; b.style.height = `${Math.floor(b.pageH * scale)}px`; });
    }
    const near = new IntersectionObserver((list) => {
      for (const it of list) if (it.isIntersecting) draw(Number(it.target.dataset.page)).catch(() => {});
    }, { root: null, rootMargin: '800px 0px' });
    const seen = new IntersectionObserver((list) => {
      for (const it of list) if (it.isIntersecting) where.textContent = `${it.target.dataset.page} / ${doc.numPages}`;
    }, { root: null, rootMargin: '-45% 0px -45% 0px' });

    for (let n = 1; n <= doc.numPages; n += 1) {
      const box = el('div', { class: 'st-pdf-page', 'data-page': n, 'aria-label': `Page ${n}` });
      box.pageW = base.width;
      box.pageH = base.height;
      boxes.push(box);
      pages.append(box);
    }
    size();
    boxes.forEach((b) => { near.observe(b); seen.observe(b); });
    // Pages of other sizes take their own once known, a few at a time so a long file stays quick.
    (async () => {
      for (let n = 2; n <= Math.min(doc.numPages, 400); n += 1) {
        if (!ctx.still()) return;
        try {
          const vp = (await doc.getPage(n)).getViewport({ scale: 1 });
          const b = boxes[n - 1];
          if (Math.abs(vp.width - b.pageW) > 1 || Math.abs(vp.height - b.pageH) > 1) { b.pageW = vp.width; b.pageH = vp.height; b.style.width = `${Math.floor(vp.width * fit * zoom)}px`; b.style.height = `${Math.floor(vp.height * fit * zoom)}px`; }
        } catch { return; }
      }
    })();

    const again = () => { size(); drawn.clear(); boxes.forEach((b) => { near.unobserve(b); near.observe(b); }); };
    const setZoom = (z) => { zoom = Math.max(0.4, Math.min(4, z)); pct.textContent = `${Math.round(fit * zoom * 100)}%`; again(); };
    const pct = chip(`${Math.round(fit * 100)}%`, { class: 'st-chip st-pdf-pct', title: 'Fit the width', role: 'button', tabindex: '0', onclick: () => setZoom(1) });
    S.bar(where, button('minus', 'Smaller', () => setZoom(zoom / 1.2)), pct, button('plus', 'Bigger', () => setZoom(zoom * 1.2)));
    let wide = ctx.view.clientWidth;
    new ResizeObserver(() => {
      if (Math.abs(ctx.view.clientWidth - wide) < 8) return;
      wide = ctx.view.clientWidth;
      fit = Math.min(1.6, room() / base.width);
      pct.textContent = `${Math.round(fit * zoom * 100)}%`;
      again();
    }).observe(ctx.view);
    window.addEventListener('keydown', (e) => {
      if ((e.metaKey || e.ctrlKey) && (e.key === '=' || e.key === '+')) { e.preventDefault(); setZoom(zoom * 1.2); }
      if ((e.metaKey || e.ctrlKey) && e.key === '-') { e.preventDefault(); setZoom(zoom / 1.2); }
      if ((e.metaKey || e.ctrlKey) && e.key === '0') { e.preventDefault(); setZoom(1); }
    });
    await draw(1);
  };
})();
