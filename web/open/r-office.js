// Office files: workbooks and CSV (SheetJS, Apache-2.0), Word documents (docx-preview,
// Apache-2.0, over JSZip, MIT), PowerPoint (drawn here, straight from the file, over JSZip), and
// EPUB books (read here from the zip: a book's own
// pages are cleaned and its styles dropped, so nothing in a book can run).
(() => {
  const S = window.Stage;
  const { el, ic, note } = S;
  const V = '/vendor';
  const tick = () => new Promise((r) => setTimeout(r, 0));

  // ---------- workbooks and tables ----------
  const ROWS = 3000;
  const COLS = 200;
  const colName = (n) => { let s = ''; for (let i = n + 1; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s; return s; };
  function grid(X, sheet) {
    const ref = sheet['!ref'];
    if (!ref) return note('This sheet is empty.');
    const range = X.utils.decode_range(ref);
    const rows = Math.min(range.e.r, range.s.r + ROWS - 1);
    const cols = Math.min(range.e.c, range.s.c + COLS - 1);
    const data = sheet['!data'] || [];
    const skip = new Set();
    const spans = new Map();
    for (const m of sheet['!merges'] || []) {
      spans.set(`${m.s.r}:${m.s.c}`, m);
      for (let r = m.s.r; r <= m.e.r; r += 1) for (let c = m.s.c; c <= m.e.c; c += 1) if (r !== m.s.r || c !== m.s.c) skip.add(`${r}:${c}`);
    }
    const table = el('table', { class: 'st-grid' });
    const head = el('tr', {}, el('th', { class: 'st-grid-corner' }));
    for (let c = range.s.c; c <= cols; c += 1) head.append(el('th', {}, colName(c)));
    // As wide as the workbook has its columns; a hidden one stays hidden.
    const widths = sheet['!cols'] || [];
    if (widths.some(Boolean)) {
      const cols1 = el('colgroup', {}, el('col'));
      for (let c = range.s.c; c <= cols; c += 1) cols1.append(el('col', { style: widths[c]?.hidden ? 'visibility: collapse' : widths[c]?.wpx ? `width: ${Math.round(Math.max(24, Math.min(600, widths[c].wpx)))}px` : null }));
      table.append(cols1);
    }
    table.append(el('thead', {}, head));
    const body = el('tbody');
    for (let r = range.s.r; r <= rows; r += 1) {
      const tr = el('tr', {}, el('th', {}, String(r + 1)));
      const line = data[r] || [];
      for (let c = range.s.c; c <= cols; c += 1) {
        if (skip.has(`${r}:${c}`)) continue;
        const cell = line[c];
        const td = el('td');
        const m = spans.get(`${r}:${c}`);
        if (m) { td.colSpan = Math.min(m.e.c, cols) - m.s.c + 1; td.rowSpan = Math.min(m.e.r, rows) - m.s.r + 1; }
        if (cell && cell.t !== 'z') {
          // A formula nobody worked out yet (a file no spreadsheet app has opened) shows as written.
          td.textContent = cell.w ?? (cell.v instanceof Date ? cell.v.toLocaleDateString() : cell.v !== undefined ? String(cell.v) : cell.f ? `=${cell.f}` : '');
          if (cell.t === 'n') td.className = 'n';
          else if (cell.t === 'b') td.className = 'b';
          else if (cell.t === 'e') td.className = 'e';
          if (cell.f) td.title = `=${cell.f}`;
        }
        const fill = cell?.s?.patternType === 'solid' ? cell.s.fgColor?.rgb : '';
        if (/^[0-9a-f]{6}$/i.test(fill || '')) {
          const [r8, g8, b8] = [0, 2, 4].map((i) => parseInt(fill.slice(i, i + 2), 16));
          td.style.cssText = `background: #${fill}; color: ${r8 * 299 + g8 * 587 + b8 * 114 > 140000 ? '#1b1b1b' : '#fff'}`;
        }
        tr.append(td);
      }
      body.append(tr);
    }
    table.append(body);
    const box = el('div', { class: 'st-grid-wrap' }, table);
    const cut = range.e.r > rows || range.e.c > cols;
    return cut ? el('div', { class: 'st-grid-all' }, box, note(`Showing the first ${rows - range.s.r + 1} rows${range.e.c > cols ? ` and ${COLS} columns` : ''} of ${range.e.r - range.s.r + 1}. Download the file to see all of it.`, 'st-foot')) : box;
  }
  async function workbook(ctx, read) {
    await S.script(`${V}/xlsx/xlsx.full.min.js`);
    const X = window.XLSX;
    const book = read(X);
    const names = book.SheetNames || [];
    if (!names.length) { ctx.view.append(note('This workbook has no sheets.')); return; }
    const made = new Map();
    const show = (i) => {
      if (!made.has(i)) made.set(i, grid(X, book.Sheets[names[i]]));
      ctx.view.replaceChildren(made.get(i));
    };
    show(0);
    if (names.length > 1) S.bar(S.tabs(names.slice(0, 60), show));
  }
  S.renderers.sheet = (ctx) => workbook(ctx, (X) => X.read(ctx.bytes, { type: 'array', dense: true, cellFormula: true, cellHTML: false, cellStyles: true, sheetRows: ROWS + 1, bookVBA: false }));
  S.renderers.table = (ctx) => workbook(ctx, (X) => X.read(ctx.text(), { type: 'string', dense: true, raw: false, sheetRows: ROWS + 1, FS: ctx.ext === 'tsv' ? '\t' : undefined }));

  // ---------- Word ----------
  const SYMBOLS = { '\uf0b7': '•', '\uf0a7': '▪', '\uf06e': '■', '\uf06f': '□', '\uf0a8': '□', '\uf071': '❑', '\uf076': '❖', '\uf0d8': '➢', '\uf0e0': '→', '\uf0fc': '✓', '\uf0fe': '☑' };
  S.renderers.docx = async (ctx) => {
    await S.script(`${V}/jszip/jszip.min.js`);
    await S.script(`${V}/docx-preview/docx-preview.min.js`);
    const page = el('div', { class: 'st-docx' });
    const styles = el('div', { hidden: true });
    ctx.view.append(styles, page);
    await window.docx.renderAsync(ctx.buffer, page, styles, {
      className: 'docx', inWrapper: true, ignoreWidth: false, ignoreHeight: true, breakPages: true, useBase64URL: true,
      renderHeaders: true, renderFooters: true, renderFootnotes: true, renderEndnotes: true, experimental: false, trimXmlDeclaration: true,
    });
    S.tamePictures(page);
    // Word's bullets are letters of its Symbol and Wingdings fonts, which few devices have.
    for (const s of styles.querySelectorAll('style')) if (/[\uf000-\uf0ff]/.test(s.textContent)) s.textContent = s.textContent.replace(/[\uf000-\uf0ff]/g, (c) => SYMBOLS[c] || '•');
    for (const s of page.querySelectorAll('span[style*="ingdings"], span[style*="ymbol"]')) if (!s.children.length && SYMBOLS[s.textContent]) s.textContent = SYMBOLS[s.textContent];
    // A page wider than the window is scaled down to fit, as a phone would want.
    const fit = () => {
      const wrap = page.querySelector('.docx-wrapper');
      const first = wrap?.querySelector('section.docx');
      if (!first) return;
      wrap.style.zoom = '';
      const need = first.offsetWidth + 24;
      if (need > ctx.view.clientWidth) wrap.style.zoom = String(Math.max(0.3, ctx.view.clientWidth / need));
    };
    fit();
    new ResizeObserver(fit).observe(ctx.view);
  };

  // ---------- PowerPoint ----------
  const xml = (text) => new DOMParser().parseFromString(text, 'application/xml');
  const join = (base, rel) => {
    const out = base.split('/').slice(0, -1);
    for (const part of rel.split('/')) { if (part === '..') out.pop(); else if (part && part !== '.') out.push(part); }
    return out.join('/');
  };
  const PICS = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp', svg: 'image/svg+xml' };
  const picType = (name) => PICS[(/\.([a-z0-9]+)$/i.exec(name) || [, ''])[1].toLowerCase()];
  async function rels(zip, path) {
    const at = path.replace(/([^/]+)$/, '_rels/$1.rels');
    const f = zip.file(at);
    const map = new Map();
    if (!f) return map;
    for (const r of xml(await f.async('string')).getElementsByTagName('Relationship')) {
      if (r.getAttribute('TargetMode') === 'External') continue;
      const target = r.getAttribute('Target') || '';
      map.set(r.getAttribute('Id'), { type: (r.getAttribute('Type') || '').split('/').pop(), path: target.startsWith('/') ? target.slice(1) : join(path, target) });
    }
    return map;
  }
  // A deck is drawn from the file itself: every slide at its own size, its text boxes, shapes and
  // pictures where the file puts them (a box that takes its place from the slide's layout or
  // master is looked up there). It is a faithful sketch, not PowerPoint: no charts, effects or
  // animations. Speaker notes sit under each slide.
  const kid = (node, name) => [...(node?.children || [])].find((c) => c.nodeName === name);
  const kids = (node, name) => [...(node?.children || [])].filter((c) => c.nodeName === name);
  const colourOf = (node) => {
    const c = kid(node, 'a:solidFill') && kid(kid(node, 'a:solidFill'), 'a:srgbClr')?.getAttribute('val');
    return c && /^[0-9a-f]{6}$/i.test(c) ? `#${c}` : '';
  };
  const boxOf = (sp) => {
    const x = kid(kid(sp, 'p:spPr') || kid(sp, 'p:grpSpPr'), 'a:xfrm');
    const off = kid(x, 'a:off');
    const ext = kid(x, 'a:ext');
    return off && ext ? { x: Number(off.getAttribute('x')), y: Number(off.getAttribute('y')), w: Number(ext.getAttribute('cx')), h: Number(ext.getAttribute('cy')) } : null;
  };
  const phOf = (sp) => { const ph = sp.getElementsByTagName('p:ph')[0]; return ph ? { type: ph.getAttribute('type') || 'body', idx: ph.getAttribute('idx') || '' } : null; };
  S.renderers.pptx = async (ctx) => {
    await S.script(`${V}/jszip/jszip.min.js`);
    const zip = await window.JSZip.loadAsync(ctx.buffer);
    const main = 'ppt/presentation.xml';
    if (!zip.file(main)) throw new Error('This doesn’t look like a PowerPoint file.');
    const read = async (path) => (zip.file(path) ? xml(await zip.file(path).async('string')) : null);
    const mainDoc = await read(main);
    const mainRels = await rels(zip, main);
    const size = mainDoc.getElementsByTagName('p:sldSz')[0];
    const W = Number(size?.getAttribute('cx')) || 12192000;
    const H = Number(size?.getAttribute('cy')) || 6858000;
    const order = [...mainDoc.getElementsByTagName('p:sldId')].map((n) => mainRels.get(n.getAttribute('r:id'))?.path).filter(Boolean);
    const box = el('div', { class: 'st-slides' });
    ctx.view.append(box);
    const parents = new Map();             // a layout's or master's path -> { doc, rels }
    const parentOf = async (path) => { if (!parents.has(path)) parents.set(path, { doc: await read(path), rels: await rels(zip, path) }); return parents.get(path); };
    const pct = (n, of) => `${(n / of) * 100}%`;
    let n = 0;
    for (const path of order.slice(0, 500)) {
      n += 1;
      const doc = await read(path);
      if (!doc) continue;
      const sr = await rels(zip, path);
      const layoutPath = [...sr.values()].find((r) => r.type === 'slideLayout')?.path;
      const layout = layoutPath ? await parentOf(layoutPath) : null;
      const masterPath = layout ? [...layout.rels.values()].find((r) => r.type === 'slideMaster')?.path : '';
      const master = masterPath ? await parentOf(masterPath) : null;
      // Where a placeholder sits when the slide doesn't say: its layout's, else its master's.
      const inherited = (ph) => {
        for (const from of [layout, master]) {
          for (const sp of from?.doc?.getElementsByTagName('p:sp') || []) {
            const p = phOf(sp);
            if (p && (p.idx && p.idx === ph.idx || p.type === ph.type || (/title/i.test(p.type) && /title/i.test(ph.type))) && boxOf(sp)) return boxOf(sp);
          }
        }
        return null;
      };
      const bg = colourOf(kid(kid(kid(doc.documentElement, 'p:cSld'), 'p:bg'), 'p:bgPr')) || colourOf(kid(kid(kid(layout?.doc?.documentElement, 'p:cSld'), 'p:bg'), 'p:bgPr')) || colourOf(kid(kid(kid(master?.doc?.documentElement, 'p:cSld'), 'p:bg'), 'p:bgPr')) || '#fff';
      const face = el('div', { class: 'st-slide-face', style: `aspect-ratio: ${W} / ${H}; background: ${bg}` });
      const place = (node, b) => { node.style.left = pct(b.x, W); node.style.top = pct(b.y, H); node.style.width = pct(b.w, W); node.style.height = pct(b.h, H); face.append(node); };
      const tree = kid(kid(doc.documentElement, 'p:cSld'), 'p:spTree');
      const draw = async (parent, depth = 0) => {
        for (const sp of parent?.children || []) {
          if (sp.nodeName === 'p:grpSp' && depth < 4) { await draw(sp, depth + 1); continue; }
          if (sp.nodeName === 'p:pic') {
            const b = boxOf(sp);
            const r = sr.get(sp.getElementsByTagName('a:blip')[0]?.getAttribute('r:embed'));
            const type = r && picType(r.path);
            if (b && type && zip.file(r.path)) place(el('img', { class: 'st-slide-pic', alt: '', src: URL.createObjectURL(new Blob([await zip.file(r.path).async('arraybuffer')], { type })) }), b);
            continue;
          }
          if (sp.nodeName === 'p:graphicFrame') {
            const x = kid(sp, 'p:xfrm');
            const off = kid(x, 'a:off');
            const ext = kid(x, 'a:ext');
            const b = off && ext ? { x: Number(off.getAttribute('x')), y: Number(off.getAttribute('y')), w: Number(ext.getAttribute('cx')), h: Number(ext.getAttribute('cy')) } : null;
            const rows = [...sp.getElementsByTagName('a:tr')];
            if (b && rows.length) place(el('div', { class: 'st-slide-box st-slide-tablebox' }, el('table', {}, rows.map((r) => el('tr', {}, [...r.getElementsByTagName('a:tc')].map((c) => el('td', {}, c.textContent.trim())))))), b);
            continue;
          }
          if (sp.nodeName !== 'p:sp') continue;
          const ph = phOf(sp);
          const b = boxOf(sp) || (ph && inherited(ph));
          if (!b) continue;
          const pr = kid(sp, 'p:spPr');
          const fill = colourOf(pr);
          const line = colourOf(kid(pr, 'a:ln'));
          const round = kid(pr, 'a:prstGeom')?.getAttribute('prst');
          const node = el('div', { class: 'st-slide-box' });
          if (fill) node.style.background = fill;
          if (line) node.style.border = `1px solid ${line}`;
          if (round === 'ellipse') node.style.borderRadius = '50%';
          else if (/round/i.test(round || '')) node.style.borderRadius = '6%';
          const body = kid(sp, 'p:txBody');
          const anchor = kid(body, 'a:bodyPr')?.getAttribute('anchor') || (ph && /title/i.test(ph.type) ? 'ctr' : fill ? 'ctr' : 't');
          node.style.justifyContent = anchor === 'ctr' ? 'center' : anchor === 'b' ? 'flex-end' : 'flex-start';
          const isTitle = !!ph && /title/i.test(ph.type);
          for (const p of kids(body, 'a:p')) {
            const pPr = kid(p, 'a:pPr');
            const line2 = el('p', {});
            const algn = pPr?.getAttribute('algn');
            if (algn) line2.style.textAlign = algn === 'ctr' ? 'center' : algn === 'r' ? 'right' : algn === 'just' ? 'justify' : 'left';
            else if (ph?.type === 'ctrTitle' || ph?.type === 'subTitle') line2.style.textAlign = 'center';
            const bullet = pPr && (kid(pPr, 'a:buChar') || kid(pPr, 'a:buAutoNum')) || (!kid(pPr, 'a:buNone') && ph && ph.type === 'body');
            const level = Number(pPr?.getAttribute('lvl')) || 0;
            if (level) line2.style.paddingLeft = `${level * 1.4}em`;
            let words = false;
            for (const r of p.children) {
              if (r.nodeName === 'a:br') { line2.append(el('br')); continue; }
              if (r.nodeName !== 'a:r' && r.nodeName !== 'a:fld') continue;
              const text = kid(r, 'a:t')?.textContent || '';
              if (!text) continue;
              words = true;
              const rPr = kid(r, 'a:rPr');
              const span = el('span', {}, text);
              const sz = Number(rPr?.getAttribute('sz')) || (isTitle ? 4000 : ph?.type === 'subTitle' ? 2400 : 1800);
              // A point is 12700 of the file's units; sizes follow the slide's width (cqw).
              span.style.fontSize = `${((sz / 100) * 12700 / W) * 100}cqw`;
              if (rPr?.getAttribute('b') === '1' || (isTitle && !rPr?.getAttribute('b'))) span.style.fontWeight = '650';
              if (rPr?.getAttribute('i') === '1') span.style.fontStyle = 'italic';
              if (rPr?.getAttribute('u') && rPr.getAttribute('u') !== 'none') span.style.textDecoration = 'underline';
              const colour = colourOf(rPr);
              if (colour) span.style.color = colour;
              line2.append(span);
            }
            if (!words) { line2.append(el('br')); line2.style.fontSize = `${(18 * 12700 / W) * 100}cqw`; } else if (bullet) line2.classList.add('bullet');
            node.append(line2);
          }
          if (node.childNodes.length || fill || line) place(node, b);
        }
      };
      await draw(tree);
      const slide = el('section', { class: 'st-slide-wrap' }, el('span', { class: 'st-slide-n' }, String(n)), face);
      const notes = [...sr.values()].find((r) => r.type === 'notesSlide');
      if (notes && zip.file(notes.path)) {
        const nd = await read(notes.path);
        const words = [...nd.getElementsByTagName('p:sp')].filter((sp) => phOf(sp)?.type === 'body').flatMap((sp) => [...sp.getElementsByTagName('a:p')].map((p) => p.textContent.trim())).filter(Boolean).join('\n');
        if (words) slide.append(el('p', { class: 'st-slide-notes' }, ic('note'), words));
      }
      box.append(slide);
      if (n % 5 === 0) { await tick(); if (!ctx.still()) return; }
    }
    if (!n) box.append(note('This deck has no slides.'));
  };

  // ---------- EPUB ----------
  S.renderers.epub = async (ctx) => {
    await S.script(`${V}/jszip/jszip.min.js`);
    const zip = await window.JSZip.loadAsync(ctx.buffer);
    const container = zip.file('META-INF/container.xml');
    if (!container) throw new Error('This doesn’t look like an EPUB book.');
    const opfPath = xml(await container.async('string')).getElementsByTagName('rootfile')[0]?.getAttribute('full-path');
    if (!opfPath || !zip.file(opfPath)) throw new Error('This book has no contents list.');
    const opf = xml(await zip.file(opfPath).async('string'));
    const tag = (n) => opf.getElementsByTagNameNS('*', n);
    const items = new Map([...tag('item')].map((i) => [i.getAttribute('id'), { path: join(opfPath, decodeURIComponent(i.getAttribute('href') || '')), type: i.getAttribute('media-type') || '' }]));
    const spine = [...tag('itemref')].map((r) => items.get(r.getAttribute('idref'))).filter((i) => i && /x?html/.test(i.type));
    const title = tag('title')[0]?.textContent.trim();
    const author = tag('creator')[0]?.textContent.trim();
    const book = el('article', { class: 'st-prose st-book' });
    if (title) book.append(el('header', { class: 'st-book-head' }, el('h1', {}, title), author ? el('p', { class: 'st-dim' }, author) : null));
    ctx.view.append(book);
    const at = new Map(spine.map((s, i) => [s.path, `st-ch-${i}`]));
    const urls = new Map();
    const picture = async (path) => {
      if (urls.has(path)) return urls.get(path);
      const type = picType(path);
      const f = zip.file(path);
      const url = type && f ? URL.createObjectURL(new Blob([await f.async('arraybuffer')], { type })) : '';
      urls.set(path, url);
      return url;
    };
    let n = 0;
    for (const item of spine.slice(0, 600)) {
      const f = zip.file(item.path);
      const id = at.get(item.path);
      n += 1;
      if (!f) continue;
      const text = await f.async('string');
      let doc = new DOMParser().parseFromString(text, 'application/xhtml+xml');
      if (doc.getElementsByTagName('parsererror').length || !doc.body) doc = new DOMParser().parseFromString(text, 'text/html');
      // An SVG cover is a picture wrapped in a drawing: show the picture.
      for (const im of [...doc.getElementsByTagName('image')]) {
        const img = doc.createElement('img');
        img.setAttribute('src', im.getAttribute('xlink:href') || im.getAttribute('href') || '');
        (im.closest('svg') || im).replaceWith(img);
      }
      const frag = await S.clean(doc.body?.innerHTML || '', { attrs: ['epub:type'] });
      const section = el('section', { class: 'st-chapter', id }, frag);
      for (const img of section.querySelectorAll('img')) {
        const src = img.getAttribute('data-remote') || '';
        let url = '';
        try { url = !src || /^[a-z][a-z0-9+.-]*:/i.test(src) ? '' : await picture(join(item.path, decodeURIComponent(src.split('#')[0]))); } catch { /* an odd name: its place says "Picture" */ }
        if (url) { img.src = url; img.removeAttribute('data-remote'); }
      }
      S.tamePictures(section);
      for (const a of section.querySelectorAll('a[href]')) {
        const href = a.getAttribute('href');
        if (/^[a-z][a-z0-9+.-]*:/i.test(href)) continue;
        const [file, frag2] = href.split('#');
        const to = file ? at.get(join(item.path, decodeURIComponent(file))) : id;
        if (to) a.setAttribute('href', `#${frag2 && section.ownerDocument.getElementById(frag2) ? frag2 : to}`); else a.removeAttribute('href');
      }
      book.append(section);
      if (n % 4 === 0) { await tick(); if (!ctx.still()) return; }
    }
    if (!spine.length) book.append(note('This book has no pages Beetle can read.'));
  };
})();
