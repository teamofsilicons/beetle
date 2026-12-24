// Things that are words: Markdown, notebooks, plain text, code, data (JSON, YAML, TOML, XML),
// HTML with scripts off, mail, calendars, contacts, subtitles. Markdown is read by marked (MIT),
// cleaned by DOMPurify, its code coloured by highlight.js (BSD-3), its math set by KaTeX (MIT)
// and its diagrams drawn by Mermaid (MIT); each is loaded only when a file needs it.
(() => {
  const S = window.Stage;
  const { el, ic, button, note } = S;
  const V = '/vendor';
  const isDark = () => document.documentElement.dataset.theme === 'dark' || (document.documentElement.dataset.theme !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // ---------- code colours ----------
  async function hljs() {
    await Promise.all([S.script(`${V}/hljs/highlight.min.js`), S.style(`${V}/hljs/${isDark() ? 'github-dark' : 'github'}.min.css`)]);
    return window.hljs;
  }
  const LANG = { js: 'javascript', mjs: 'javascript', cjs: 'javascript', jsx: 'javascript', ts: 'typescript', tsx: 'typescript', py: 'python', rb: 'ruby', rs: 'rust', kt: 'kotlin', sh: 'bash', zsh: 'bash', fish: 'bash', yml: 'yaml', htm: 'xml', html: 'xml', plist: 'xml', svg: 'xml', vue: 'xml', svelte: 'xml', h: 'c', cc: 'cpp', hpp: 'cpp', cs: 'csharp', md: 'markdown', jsonl: 'json', ndjson: 'json', json5: 'json', toml: 'ini', conf: 'ini', cfg: 'ini', env: 'bash', dockerfile: 'dockerfile', makefile: 'makefile', patch: 'diff', ps1: 'powershell', pl: 'perl', silicon: 'yaml' };
  // Colours a block of code in place. Past 400 KB it stays plain: colouring that much would stall.
  async function colour(code, lang) {
    const text = code.textContent;
    if (text.length > 400000) return;
    const h = await hljs();
    const name = LANG[lang] || lang;
    try {
      const out = name && h.getLanguage(name) ? h.highlight(text, { language: name, ignoreIllegals: true }) : text.length < 60000 ? h.highlightAuto(text) : null;
      if (out) { code.innerHTML = out.value; code.classList.add('hljs'); }
    } catch { /* plain is fine */ }
  }

  // ---------- Markdown ----------
  let markedReady = null;
  function marked() {
    markedReady ||= S.script(`${V}/marked/marked.umd.js`).then(() => {
      const m = window.marked;
      // Math: $$ … $$ on lines of its own, and $ … $ within a line. Kept as text for KaTeX to set
      // after the page is cleaned.
      m.use({ extensions: [
        { name: 'mathBlock', level: 'block', start: (src) => src.indexOf('$$'),
          tokenizer(src) { const hit = /^\$\$\s*\n?([\s\S]+?)\n?\s*\$\$(?:\n|$)/.exec(src); return hit ? { type: 'mathBlock', raw: hit[0], tex: hit[1] } : undefined; },
          renderer: (t) => `<div class="st-math" title="${esc(t.tex)}">${esc(t.tex)}</div>` },
        { name: 'mathInline', level: 'inline', start: (src) => src.indexOf('$'),
          tokenizer(src) { const hit = /^\$(?!\s)((?:\\.|[^$\\\n])+?)(?<!\s)\$(?![\d\w])/.exec(src); return hit ? { type: 'mathInline', raw: hit[0], tex: hit[1] } : undefined; },
          renderer: (t) => `<span class="st-math" title="${esc(t.tex)}">${esc(t.tex)}</span>` },
      ] });
      return m;
    });
    return markedReady;
  }
  const slug = (s) => s.toLowerCase().trim().replace(/[^\p{L}\p{N}\s-]/gu, '').replace(/\s+/g, '-').slice(0, 80);

  // Markdown as a cleaned piece of page. `opts.plain`: no diagrams (a notebook's cells).
  async function markdown(text, opts = {}) {
    const m = await marked();
    let body = String(text);
    let front = null;
    const fm = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(body);
    if (fm && /^[\w"'-]+\s*:/m.test(fm[1])) { front = fm[1]; body = body.slice(fm[0].length); }
    const html = m.parse(body, { gfm: true, breaks: false, async: false });
    const box = el('article', { class: 'st-prose' });
    if (front) box.append(el('pre', { class: 'st-front' }, front));
    box.append(await S.clean(html, { attrs: ['align', 'start', 'checked', 'disabled'] }));
    for (const input of box.querySelectorAll('input')) { if (input.type !== 'checkbox') input.remove(); else input.disabled = true; }
    S.tamePictures(box);
    const used = new Set();
    for (const h of box.querySelectorAll('h1, h2, h3, h4, h5, h6')) {
      let id = slug(h.textContent) || 'section';
      while (used.has(id)) id += '-';
      used.add(id);
      h.id = id;
    }
    for (const t of box.querySelectorAll('table')) { const wrap = el('div', { class: 'st-table-wrap' }); t.replaceWith(wrap); wrap.append(t); }
    // Code, coloured; diagrams, drawn.
    const diagrams = [];
    const work = [];
    for (const code of box.querySelectorAll('pre > code')) {
      const lang = (/language-([\w+#-]+)/.exec(code.className) || [])[1]?.toLowerCase() || '';
      if (lang === 'mermaid' && !opts.plain) diagrams.push(code);
      else work.push(colour(code, lang));
    }
    const maths = [...box.querySelectorAll('.st-math')];
    if (maths.length) {
      work.push((async () => {
        await Promise.all([S.script(`${V}/katex/katex.min.js`), S.style(`${V}/katex/katex.min.css`)]);
        for (const n of maths) {
          try { window.katex.render(n.textContent, n, { displayMode: n.tagName === 'DIV', throwOnError: false, trust: false, strict: 'ignore', maxExpand: 500, output: 'html' }); } catch { /* shown as written */ }
        }
      })());
    }
    if (diagrams.length) {
      work.push((async () => {
        await S.script(`${V}/mermaid/mermaid.min.js`);
        const dark = isDark();
        window.mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme: dark ? 'dark' : 'neutral', fontFamily: 'inherit' });
        let k = 0;
        for (const code of diagrams.slice(0, 30)) {
          k += 1;
          try {
            const { svg } = await window.mermaid.render(`st-mermaid-${Date.now()}-${k}`, code.textContent);
            const fig = el('figure', { class: 'st-diagram' });
            fig.innerHTML = svg;                           // Mermaid's own output, in strict mode
            code.parentElement.replaceWith(fig);
          } catch { document.querySelectorAll('[id^="dst-mermaid"], .mermaid-error').forEach((n) => n.remove()); }
        }
      })());
    }
    await Promise.all(work.map((p) => p.catch(() => {})));
    return box;
  }

  S.renderers.markdown = async (ctx) => { ctx.view.append(await markdown(ctx.text())); };
  // A document Beetle read from a service (Write): its title, then its Markdown.
  S.renderers.document = async (ctx) => {
    const d = ctx.data || {};
    const page = await markdown(d.markdown || '');
    ctx.view.classList.add('st-markdown');
    ctx.view.append(page);
  };

  // ---------- plain text and code ----------
  function codeView(text, { lang = '', wrap = false } = {}) {
    const lines = text.split('\n').length;
    const code = el('code', {}, text);
    const gutter = el('pre', { class: 'st-gutter', 'aria-hidden': 'true' }, lines <= 200000 ? Array.from({ length: lines }, (_, i) => i + 1).join('\n') : '');
    const pre = el('pre', { class: 'st-code-body' }, code);
    const box = el('div', { class: `st-code${wrap ? ' wrap' : ''}` }, wrap ? null : gutter, pre);
    box.done = lang === 'plain' ? Promise.resolve() : colour(code, lang).catch(() => {});
    return box;
  }
  S.renderers.code = async (ctx) => {
    const box = codeView(ctx.text(), { lang: ctx.ext });
    ctx.view.append(box);
    await box.done;
  };
  S.renderers.text = async (ctx) => {
    const text = ctx.text();
    // A log reads best unwrapped; a letter, wrapped.
    const long = text.split('\n', 400).some((l) => l.length > 240);
    ctx.view.append(codeView(text, { lang: 'plain', wrap: !long && ctx.ext !== 'log' }));
  };

  // ---------- data: a tree you can open, or the text ----------
  const kindOf = (v) => (v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v);
  function leaf(v) {
    const k = kindOf(v);
    return el('span', { class: `st-v st-v-${k}` }, k === 'string' ? JSON.stringify(v.length > 2000 ? `${v.slice(0, 2000)}…` : v) : String(v));
  }
  function peek(v) {
    if (Array.isArray(v)) return `[ ${v.length} ]`;
    const keys = Object.keys(v);
    return `{ ${keys.slice(0, 4).join(', ')}${keys.length > 4 ? ', …' : ''} }`;
  }
  // Children are made when a branch is first opened, so a very large file opens at once.
  function branch(key, v, open = false) {
    const k = kindOf(v);
    const name = key === null ? null : el('span', { class: 'st-k' }, String(key));
    if (k !== 'object' && k !== 'array') return el('div', { class: 'st-row' }, name, name ? ': ' : null, leaf(v));
    const empty = k === 'array' ? !v.length : !Object.keys(v).length;
    if (empty) return el('div', { class: 'st-row' }, name, name ? ': ' : null, el('span', { class: 'st-v st-v-null' }, k === 'array' ? '[]' : '{}'));
    const d = el('details', { class: 'st-branch' }, el('summary', {}, name, name ? ' ' : null, el('span', { class: 'st-peek' }, peek(v))));
    let filled = false;
    const fill = () => {
      if (filled) return;
      filled = true;
      const entries = k === 'array' ? v.map((x, i) => [i, x]) : Object.entries(v);
      const kids = el('div', { class: 'st-kids' });
      const add = (from) => {
        for (const [kk, vv] of entries.slice(from, from + 500)) kids.append(branch(kk, vv));
        if (entries.length > from + 500) {
          const more = el('button', { type: 'button', class: 'st-more', onclick: () => { more.remove(); add(from + 500); } }, `${entries.length - from - 500} more`);
          kids.append(more);
        }
      };
      add(0);
      d.append(kids);
    };
    d.addEventListener('toggle', () => { if (d.open) fill(); });
    if (open) { d.open = true; fill(); }
    return d;
  }
  async function parseData(ctx, text) {
    const e = ctx.ext;
    if (e === 'json' || (!e && /json/.test(ctx.mime))) return JSON.parse(text);
    if (e === 'jsonl' || e === 'ndjson') return text.split('\n').filter((l) => l.trim()).slice(0, 50000).map((l) => JSON.parse(l));
    if (e === 'yaml' || e === 'yml' || /yaml/.test(ctx.mime)) { await S.script(`${V}/js-yaml/js-yaml.umd.min.js`); return window.jsyaml.load(text, { json: true }); }
    if (e === 'toml') { const t = await S.module(`${V}/smol-toml/index.js`); return t.parse(text); }
    return undefined;
  }
  S.renderers.data = async (ctx) => {
    const text = ctx.text();
    let value;
    try { value = await parseData(ctx, text); } catch { value = undefined; }
    const pretty = value !== undefined && ctx.ext === 'json' && text.length < 2e6 && !/\n/.test(text.trim().slice(0, 2000)) ? JSON.stringify(value, null, 2) : text;
    const source = codeView(pretty, { lang: ctx.ext === 'plist' ? 'xml' : ctx.ext });
    if (value === undefined || value === null || typeof value !== 'object') { ctx.view.append(source); await source.done; return; }
    const tree = el('div', { class: 'st-tree' }, branch(null, value, true));
    const show = (i) => { tree.hidden = i !== 0; source.hidden = i !== 1; };
    ctx.view.append(tree, source);
    show(0);
    S.bar(S.tabs(['Tree', 'Text'], show));
  };

  // ---------- HTML, with scripts off ----------
  // The page is drawn in a frame of its own that may run nothing, and inherits this page's rule
  // that nothing is fetched. What it would have loaded from elsewhere is simply not there.
  function sealedFrame(html, cls = 'st-html-frame') {
    const f = el('iframe', { class: cls, sandbox: '', referrerpolicy: 'no-referrer', title: 'Preview' });
    f.srcdoc = `<!doctype html><meta charset="utf-8"><base target="_blank"><style>html{color-scheme:light;background:#fff;color:#1b1b1b;font:15px/1.5 system-ui,sans-serif}body{margin:16px;overflow-wrap:anywhere}img{max-width:100%;height:auto}</style>${html}`;
    return f;
  }
  S.renderers.html = async (ctx) => {
    const text = ctx.text();
    const page = sealedFrame(text);
    const source = codeView(text, { lang: 'xml' });
    const show = (i) => { page.hidden = i !== 0; source.hidden = i !== 1; };
    ctx.view.append(page, source);
    show(0);
    S.bar(S.tabs(['Page', 'Source'], show));
  };

  // ---------- notebooks ----------
  const joined = (v) => (Array.isArray(v) ? v.join('') : String(v ?? ''));
  const ANSI = /\u001b\[[0-9;]*[A-Za-z]/g;
  async function output(o) {
    if (o.output_type === 'stream') return el('pre', { class: `st-nb-out${o.name === 'stderr' ? ' err' : ''}` }, joined(o.text).replace(ANSI, ''));
    if (o.output_type === 'error') return el('pre', { class: 'st-nb-out err' }, (o.traceback || [`${o.ename}: ${o.evalue}`]).join('\n').replace(ANSI, ''));
    const d = o.data || {};
    for (const type of ['image/png', 'image/jpeg', 'image/gif', 'image/webp']) {
      if (d[type]) return el('img', { class: 'st-nb-img', alt: 'Output', src: `data:${type};base64,${joined(d[type]).replace(/\s+/g, '')}` });
    }
    if (d['image/svg+xml']) return el('img', { class: 'st-nb-img', alt: 'Output', src: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(joined(d['image/svg+xml']))}` });
    if (d['text/markdown']) return markdown(joined(d['text/markdown']), { plain: true });
    if (d['text/html']) {
      const box = el('div', { class: 'st-nb-html st-prose' });
      box.append(await S.clean(joined(d['text/html']), { attrs: ['align', 'colspan', 'rowspan'] }));
      S.tamePictures(box);
      for (const t of box.querySelectorAll('table')) { const wrap = el('div', { class: 'st-table-wrap' }); t.replaceWith(wrap); wrap.append(t); }
      return box;
    }
    if (d['text/latex']) return markdown(joined(d['text/latex']), { plain: true });
    if (d['application/json']) return el('pre', { class: 'st-nb-out' }, JSON.stringify(d['application/json'], null, 2).slice(0, 20000));
    if (d['text/plain']) return el('pre', { class: 'st-nb-out' }, joined(d['text/plain']));
    return null;
  }
  S.renderers.notebook = async (ctx) => {
    const nb = JSON.parse(ctx.text());
    const cells = nb.cells || (nb.worksheets || []).flatMap((w) => w.cells || []);
    const lang = nb.metadata?.kernelspec?.language || nb.metadata?.language_info?.name || 'python';
    const box = el('div', { class: 'st-nb' });
    ctx.view.append(box);
    const work = [];
    for (const c of cells.slice(0, 2000)) {
      const src = joined(c.source ?? c.input);
      if (c.cell_type === 'markdown') { box.append(await markdown(src, { plain: true })); continue; }
      if (c.cell_type === 'raw') { box.append(el('pre', { class: 'st-nb-out' }, src)); continue; }
      const code = el('code', {}, src);
      const cell = el('div', { class: 'st-nb-cell' }, el('div', { class: 'st-nb-in' }, el('span', { class: 'st-nb-n' }, c.execution_count ? `[${c.execution_count}]` : '[ ]'), el('pre', {}, code)));
      work.push(colour(code, lang).catch(() => {}));
      for (const o of (c.outputs || []).slice(0, 200)) { const n = await output(o).catch(() => null); if (n) cell.append(el('div', { class: 'st-nb-o' }, n)); }
      box.append(cell);
    }
    if (!cells.length) box.append(note('This notebook is empty.'));
    await Promise.all(work);
  };

  const dataUrl = (blob) => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = no; r.readAsDataURL(blob); });

  // ---------- mail ----------
  const people = (list) => (Array.isArray(list) ? list : list ? [list] : []).flatMap((p) => (p.group ? p.group : [p])).map((p) => (p.name ? `${p.name} <${p.address || ''}>` : p.address || '')).filter(Boolean).join(', ');
  S.renderers.email = async (ctx) => {
    const { default: PostalMime } = await S.module(`${V}/postal-mime/postal-mime.js`);
    const mail = await PostalMime.parse(ctx.buffer);
    const row = (k, v) => (v ? el('div', { class: 'st-mail-row' }, el('span', { class: 'st-mail-k' }, k), el('span', { class: 'st-mail-v' }, v)) : null);
    let when = '';
    try { when = mail.date ? new Date(mail.date).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : ''; } catch { when = mail.date || ''; }
    const head = el('header', { class: 'st-mail-head' }, el('h1', {}, mail.subject || '(no subject)'),
      row('From', people(mail.from)), row('To', people(mail.to)), row('Cc', people(mail.cc)), row('Date', when));
    const files = (mail.attachments || []).filter((a) => a.disposition !== 'inline' || !a.contentId);
    const atts = files.length ? el('div', { class: 'st-mail-files' }, files.map((a) => {
      const bytes = a.content instanceof ArrayBuffer ? new Uint8Array(a.content) : typeof a.content === 'string' ? new TextEncoder().encode(a.content) : new Uint8Array(a.content || []);
      return el('button', { type: 'button', class: 'st-file', onclick: () => S.inner(a.filename || 'attachment', bytes.slice(), a.mimeType || '') },
        ic('paperclip'), el('span', { class: 'st-file-name' }, a.filename || 'attachment'), el('span', { class: 'st-file-size' }, S.sizeText(bytes.byteLength)));
    })) : null;
    let body;
    if (mail.html) {
      // Cleaned, then drawn in a frame that runs nothing; pictures inside the mail itself are shown,
      // ones it would fetch from a sender's server are not.
      const frag = await S.clean(mail.html, { styles: true, attrs: ['align', 'bgcolor', 'width', 'height', 'cellpadding', 'cellspacing', 'border', 'valign', 'colspan', 'rowspan'] });
      const tmp = el('div', {}, frag);
      const inline = new Map((mail.attachments || []).filter((a) => a.contentId && /^image\//.test(a.mimeType || '')).map((a) => [String(a.contentId).replace(/^<|>$/g, ''), a]));
      for (const img of tmp.querySelectorAll('img')) {
        const cid = /^cid:(.+)$/i.exec(img.getAttribute('data-remote') || '');
        const a = cid && inline.get(cid[1]);
        if (a && a.content && /^image\/(png|jpeg|gif|webp)$/.test(a.mimeType)) { img.src = await dataUrl(new Blob([a.content], { type: a.mimeType })); img.removeAttribute('data-remote'); }
      }
      S.tamePictures(tmp);
      body = sealedFrame(tmp.innerHTML, 'st-html-frame st-mail-body');
    } else body = el('pre', { class: 'st-mail-text' }, mail.text || '');
    ctx.view.append(...[head, atts, body].filter(Boolean));
  };

  // ---------- calendars and contacts: lines of NAME;PARAMS:VALUE ----------
  function lines(text) {
    return text.replace(/\r\n?/g, '\n').replace(/\n[ \t]/g, '').split('\n').map((l) => {
      const hit = /^([^:;]+)((?:;[^:]*)?):([\s\S]*)$/.exec(l);
      return hit ? { name: hit[1].toUpperCase().replace(/^ITEM\d+\./, ''), params: hit[2], value: hit[3] } : null;
    }).filter(Boolean);
  }
  const unfold = (v) => String(v || '').replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1');
  function icsDate(l) {
    const hit = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/.exec(l?.value || '');
    if (!hit) return null;
    const [, y, mo, d, h, mi, s, z] = hit;
    const allDay = h === undefined;
    const date = z ? new Date(Date.UTC(+y, mo - 1, +d, +h, +mi, +(s || 0))) : new Date(+y, mo - 1, +d, +(h || 0), +(mi || 0), +(s || 0));
    return { date, allDay };
  }
  S.renderers.calendar = async (ctx) => {
    const events = [];
    let cur = null;
    for (const l of lines(ctx.text())) {
      if (l.name === 'BEGIN' && l.value.toUpperCase() === 'VEVENT') cur = {};
      else if (l.name === 'END' && l.value.toUpperCase() === 'VEVENT') { if (cur) events.push(cur); cur = null; }
      else if (cur && !cur[l.name]) cur[l.name] = l;
    }
    events.sort((a, b) => (icsDate(a.DTSTART)?.date || 0) - (icsDate(b.DTSTART)?.date || 0));
    const fmt = (x, time) => x.date.toLocaleString(undefined, time ? { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' } : { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
    const box = el('div', { class: 'st-cards' });
    for (const e of events.slice(0, 500)) {
      const from = icsDate(e.DTSTART);
      const to = icsDate(e.DTEND);
      const sameDay = from && to && from.date.toDateString() === to.date.toDateString();
      const when = !from ? '' : from.allDay ? fmt(from, false) : `${fmt(from, true)}${to ? ` – ${sameDay ? to.date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) : fmt(to, true)}` : ''}`;
      box.append(el('section', { class: 'st-card' },
        from ? el('div', { class: 'st-cal-day' }, el('span', {}, from.date.toLocaleString(undefined, { month: 'short' })), el('b', {}, String(from.date.getDate()))) : null,
        el('div', { class: 'st-card-body' },
          el('h2', {}, unfold(e.SUMMARY?.value) || 'Event'),
          when ? el('p', { class: 'st-card-line' }, ic('clock'), when) : null,
          e.LOCATION?.value ? el('p', { class: 'st-card-line' }, ic('map-pin'), unfold(e.LOCATION.value)) : null,
          e.ORGANIZER ? el('p', { class: 'st-card-line' }, ic('user'), (/CN=([^;:]+)/i.exec(e.ORGANIZER.params) || [])[1]?.replace(/"/g, '') || e.ORGANIZER.value.replace(/^mailto:/i, '')) : null,
          e.RRULE ? el('p', { class: 'st-card-line' }, ic('repeat'), 'Repeats') : null,
          e.DESCRIPTION?.value ? el('p', { class: 'st-card-text' }, unfold(e.DESCRIPTION.value)) : null)));
    }
    if (!events.length) box.append(note('No events in this file.'));
    ctx.view.append(box);
  };
  S.renderers.contact = async (ctx) => {
    const cards = [];
    let cur = null;
    for (const l of lines(ctx.text())) {
      if (l.name === 'BEGIN' && l.value.toUpperCase() === 'VCARD') cur = [];
      else if (l.name === 'END' && l.value.toUpperCase() === 'VCARD') { if (cur) cards.push(cur); cur = null; }
      else if (cur) cur.push(l);
    }
    const box = el('div', { class: 'st-cards' });
    for (const c of cards.slice(0, 1000)) {
      const one = (n) => c.find((l) => l.name === n);
      const all = (n) => c.filter((l) => l.name === n);
      const name = unfold(one('FN')?.value) || unfold(one('N')?.value || '').split(';').filter(Boolean).reverse().join(' ') || 'Contact';
      const photo = one('PHOTO');
      let pic = null;
      if (photo) {
        const data = /^data:image\//i.test(photo.value) ? photo.value : /ENCODING=B|BASE64/i.test(photo.params) ? `data:image/${(/TYPE=(\w+)/i.exec(photo.params) || [, 'jpeg'])[1].toLowerCase()};base64,${photo.value.replace(/\s+/g, '')}` : '';
        if (data) pic = el('img', { class: 'st-vc-pic', alt: '', src: data });
      }
      const kind = (l) => (/TYPE=([\w,]+)/i.exec(l.params) || [, ''])[1].split(',').filter((t) => !/^(VOICE|INTERNET|PREF)$/i.test(t)).join(' ').toLowerCase();
      box.append(el('section', { class: 'st-card' },
        pic || el('div', { class: 'st-vc-pic st-vc-none' }, [...name][0]?.toUpperCase() || '?'),
        el('div', { class: 'st-card-body' },
          el('h2', {}, name),
          one('ORG') || one('TITLE') ? el('p', { class: 'st-card-line' }, ic('buildings'), [unfold(one('TITLE')?.value), unfold(one('ORG')?.value).replace(/;/g, ', ')].filter(Boolean).join(' · ')) : null,
          all('TEL').map((l) => el('p', { class: 'st-card-line' }, ic('phone'), l.value.replace(/^tel:/i, ''), kind(l) ? el('span', { class: 'st-dim' }, kind(l)) : null)),
          all('EMAIL').map((l) => el('p', { class: 'st-card-line' }, ic('envelope-simple'), l.value, kind(l) ? el('span', { class: 'st-dim' }, kind(l)) : null)),
          all('ADR').map((l) => el('p', { class: 'st-card-line' }, ic('map-pin'), unfold(l.value).split(';').filter(Boolean).join(', '))),
          all('URL').map((l) => el('p', { class: 'st-card-line' }, ic('link'), /^https?:\/\//i.test(l.value) ? el('a', { href: l.value }, l.value) : l.value)),
          one('BDAY') ? el('p', { class: 'st-card-line' }, ic('cake'), one('BDAY').value) : null,
          one('NOTE') ? el('p', { class: 'st-card-text' }, unfold(one('NOTE').value)) : null)));
    }
    if (!cards.length) box.append(note('No contacts in this file.'));
    ctx.view.append(box);
  };

  // ---------- subtitles ----------
  S.renderers.subtitles = async (ctx) => {
    const blocks = ctx.text().replace(/\r\n?/g, '\n').split(/\n{2,}/);
    const box = el('div', { class: 'st-subs' });
    let n = 0;
    for (const b of blocks) {
      const ls = b.split('\n').filter((l) => l.trim());
      const at = ls.findIndex((l) => l.includes('-->'));
      if (at < 0) continue;
      const [from, to] = ls[at].split('-->').map((t) => t.trim().split(' ')[0].replace(',', '.').replace(/\.\d+$/, ''));
      const words = ls.slice(at + 1).join('\n').replace(/<[^>]+>/g, '');
      if (!words) continue;
      n += 1;
      if (n > 5000) break;
      box.append(el('div', { class: 'st-sub' }, el('span', { class: 'st-sub-t', title: `${from} to ${to}` }, from), el('span', { class: 'st-sub-w' }, words)));
    }
    if (!n) { ctx.view.append(codeView(ctx.text(), { lang: 'plain', wrap: true })); return; }
    ctx.view.append(box);
  };

  S.markdown = markdown;
  S.codeView = codeView;
})();
