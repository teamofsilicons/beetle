// OpenDocument text (LibreOffice's .odt; over JSZip, MIT) and rich text (.rtf), read here. Nothing of
// the file's becomes HTML on its own: every element is made one by one, from the parts known below.
(() => {
  const S = window.Stage;
  const { el, note } = S;
  const kids = (n) => [...(n?.childNodes || [])];
  const safeHref = (h) => (/^(https?:|mailto:|#)/i.test(h || '') ? h : null);

  // ---------- .odt ----------
  const PICS = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp', svg: 'image/svg+xml' };
  const xml = (text) => new DOMParser().parseFromString(text, 'application/xml');
  // What a style asks for, as CSS: only what a reader sees.
  function css(node, parents) {
    const out = { ...(parents[node.getAttribute('style:parent-style-name')] || {}) };
    for (const p of kids(node)) {
      if (!p.getAttribute) continue;
      const a = (k) => p.getAttribute(k);
      if (p.nodeName === 'style:text-properties') {
        if (a('fo:font-weight')) out['font-weight'] = a('fo:font-weight') === 'bold' ? '650' : /^\d{3}$/.test(a('fo:font-weight')) ? a('fo:font-weight') : 'normal';
        if (a('fo:font-style')) out['font-style'] = a('fo:font-style') === 'italic' ? 'italic' : 'normal';
        const lines = [a('style:text-underline-style') && a('style:text-underline-style') !== 'none' ? 'underline' : '', a('style:text-line-through-style') && a('style:text-line-through-style') !== 'none' ? 'line-through' : ''].filter(Boolean);
        if (lines.length) out['text-decoration'] = lines.join(' ');
        if (/^#[0-9a-f]{6}$/i.test(a('fo:color') || '') && !/^#000000$/.test(a('fo:color'))) out.color = a('fo:color');
        if (/^#[0-9a-f]{6}$/i.test(a('fo:background-color') || '')) out['background-color'] = a('fo:background-color');
        const pt = /^([\d.]+)pt$/.exec(a('fo:font-size') || '');
        if (pt) out['font-size'] = `${Math.max(0.7, Math.min(3, Number(pt[1]) / 12)).toFixed(2)}em`;
        const up = /^(super|sub)/.exec(a('style:text-position') || '');
        if (up) { out['vertical-align'] = up[1]; out['font-size'] = '.75em'; }
      }
      if (p.nodeName === 'style:paragraph-properties' && /^(center|end|right|justify)$/.test(a('fo:text-align') || '')) out['text-align'] = a('fo:text-align') === 'end' ? 'right' : a('fo:text-align');
    }
    return out;
  }
  const styleOf = (rules) => (rules && Object.keys(rules).length ? Object.entries(rules).map(([k, v]) => `${k}: ${v}`).join('; ') : null);
  S.renderers.odt = async (ctx) => {
    await S.script('/vendor/jszip/jszip.min.js');
    let zip;
    try { zip = await window.JSZip.loadAsync(ctx.buffer); } catch { throw new Error('This document could not be read. It may be locked with a password.'); }
    const read = async (name) => { const f = zip.file(name); return f ? xml(await f.async('string')) : null; };
    const doc = await read('content.xml');
    const body = doc?.getElementsByTagName('office:text')[0];
    if (!body) throw new Error('This document could not be read.');
    const styles = {};
    const lists = {};
    for (const d of [await read('styles.xml'), doc]) {
      for (const s of d ? d.getElementsByTagName('style:style') : []) styles[s.getAttribute('style:name')] = css(s, styles);
      for (const l of d ? d.getElementsByTagName('text:list-style') : []) lists[l.getAttribute('style:name')] = l.firstElementChild?.nodeName === 'text:list-level-style-number';
    }
    const urls = new Map();
    async function picture(href) {
      const f = zip.file(String(href || '').replace(/^\.\//, ''));
      const type = PICS[(/\.([a-z0-9]+)$/i.exec(href || '') || [, ''])[1].toLowerCase()];
      if (!f || !type) return null;
      if (!urls.has(href)) urls.set(href, URL.createObjectURL(new Blob([await f.async('arraybuffer')], { type })));
      return urls.get(href);
    }
    let made = 0;
    async function fill(into, from, numbered = false) {
      for (const n of kids(from)) {
        if ((made += 1) > 60000) return into;
        if (n.nodeType === 3) { into.append(n.nodeValue); continue; }
        if (n.nodeType !== 1) continue;
        const a = (k) => n.getAttribute(k);
        const style = styleOf(styles[a('text:style-name') || a('table:style-name')]);
        switch (n.nodeName) {
          case 'text:h': into.append(await fill(el(`h${Math.min(6, Math.max(1, Number(a('text:outline-level')) || 1))}`), n)); break;
          case 'text:p': { const p = await fill(el('p', { style }), n); if (!p.childNodes.length) p.append(el('br')); into.append(p); break; }
          case 'text:span': into.append(await fill(el('span', { style }), n)); break;
          case 'text:a': into.append(await fill(el('a', { href: safeHref(a('xlink:href')) }), n)); break;
          case 'text:s': into.append('\u00a0'.repeat(Math.min(200, Number(a('text:c')) || 1))); break;
          case 'text:tab': into.append('\u2003'); break;
          case 'text:line-break': into.append(el('br')); break;
          case 'text:list': { const nr = a('text:style-name') ? !!lists[a('text:style-name')] : numbered; into.append(await fill(el(nr ? 'ol' : 'ul'), n, nr)); break; }
          case 'text:list-item': case 'text:list-header': into.append(await fill(el('li'), n, numbered)); break;
          case 'table:table': { const t = await fill(el('table'), n); into.append(el('div', { class: 'st-table-wrap' }, t)); break; }
          case 'table:table-header-rows': case 'table:table-rows': await fill(into, n); break;
          case 'table:table-row': into.append(await fill(el('tr'), n)); break;
          case 'table:table-cell': into.append(await fill(el('td', { colspan: Number(a('table:number-columns-spanned')) > 1 ? a('table:number-columns-spanned') : null, rowspan: Number(a('table:number-rows-spanned')) > 1 ? a('table:number-rows-spanned') : null }), n)); break;
          case 'draw:frame': {
            const img = [...n.getElementsByTagName('draw:image')][0];
            const src = img ? await picture(img.getAttribute('xlink:href')) : null;
            if (src) into.append(el('img', { src, alt: n.getElementsByTagName('svg:title')[0]?.textContent || '', style: /^[\d.]+(cm|in|mm|pt)$/.test(a('svg:width') || '') ? `width: ${a('svg:width')}` : null }));
            else { const box = n.getElementsByTagName('draw:text-box')[0]; if (box) await fill(into, box); }
            break;
          }
          case 'text:note': into.append(el('sup', { title: n.getElementsByTagName('text:note-body')[0]?.textContent || '' }, n.getElementsByTagName('text:note-citation')[0]?.textContent || '*')); break;
          case 'text:bookmark': case 'text:bookmark-start': into.append(el('span', { id: a('text:name') })); break;
          case 'text:sequence-decls': case 'office:forms': case 'text:tracked-changes': case 'office:annotation': case 'table:table-column': case 'table:covered-table-cell': break;
          default: await fill(into, n, numbered);
        }
      }
      return into;
    }
    const page = await fill(el('article', { class: 'st-prose st-odt' }), body);
    if (!page.textContent.trim() && !page.querySelector('img')) { ctx.view.append(note('This document is empty.')); return; }
    ctx.view.append(page);
  };

  // ---------- .rtf ----------
  const SKIP = new Set(['fonttbl', 'colortbl', 'stylesheet', 'info', 'pict', 'object', 'header', 'headerl', 'headerr', 'headerf', 'footer', 'footerl', 'footerr', 'footerf', 'themedata', 'colorschememapping', 'latentstyles', 'datastore', 'xmlnstbl', 'listtable', 'listoverridetable', 'rsidtbl', 'generator', 'fldinst', 'expandedcolortbl']);
  const WORDS = { par: '\n', line: '\v', tab: '\u2003', emdash: '—', endash: '–', bullet: '•', lquote: '‘', rquote: '’', ldblquote: '“', rdblquote: '”', cell: '\t', row: '\n', '~': '\u00a0' };
  S.renderers.rtf = async (ctx) => {
    let raw = '';
    for (let i = 0; i < ctx.bytes.length; i += 32768) raw += String.fromCharCode(...ctx.bytes.subarray(i, i + 32768));
    if (!/^\s*\{\\rtf/.test(raw)) throw new Error('This isn’t a rich text file.');
    const page = el('article', { class: 'st-prose st-rtf' });
    const dec = new TextDecoder(/\\ansicpg(125\d|874|932|936|949|950)/.test(raw) ? { 932: 'shift_jis', 936: 'gbk', 949: 'euc-kr', 950: 'big5' }[RegExp.$1] || `windows-${RegExp.$1}` : 'windows-1252');
    let now = { b: false, i: false, ul: false, strike: false, fs: 24, skip: false, uc: 1, align: '' };
    const stack = [];
    let p = el('p');
    let text = '';
    let hex = [];
    let passOver = 0;
    const flush = () => {
      if (hex.length) { text += dec.decode(new Uint8Array(hex)); hex = []; }
      if (!text) return;
      const style = [now.b ? 'font-weight: 650' : '', now.i ? 'font-style: italic' : '', now.ul || now.strike ? `text-decoration: ${[now.ul ? 'underline' : '', now.strike ? 'line-through' : ''].filter(Boolean).join(' ')}` : '', now.fs !== 24 ? `font-size: ${Math.max(0.7, Math.min(3, now.fs / 24)).toFixed(2)}em` : ''].filter(Boolean).join('; ');
      const bits = text.split('\v').flatMap((t, i) => (i ? [el('br'), t] : [t]));
      p.append(style ? el('span', { style }, bits) : el('span', {}, bits));
      text = '';
    };
    const say = (t) => { if (now.skip) return; if (hex.length) { text += dec.decode(new Uint8Array(hex)); hex = []; } text += t; };
    const end = () => { flush(); if (now.align) p.style.textAlign = now.align; if (!p.childNodes.length) p.append(el('br')); page.append(p); p = el('p'); };
    const re = /\\([a-z]+)(-?\d+)? ?|\\'([0-9a-f]{2})|\\([^a-z])|([{}])|([^\\{}\r\n]+)|[\r\n]+/gi;
    let first = false;                       // right after a `{`: a word here may name something to skip
    for (let m = re.exec(raw); m; m = re.exec(raw)) {
      const [, word, num, byte, sign, brace] = m;
      const was = first;
      first = false;
      if (brace === '{') { flush(); stack.push({ ...now }); first = true; } else if (brace === '}') { flush(); now = stack.pop() || now; } else if (byte) { if (passOver) passOver -= 1; else if (!now.skip) hex.push(parseInt(byte, 16)); } else if (sign) { if (sign === '*') now.skip = true; else if (sign === '~') say('\u00a0'); else if (/[\\{}]/.test(sign)) say(sign); else if (sign === '\n' || sign === '\r') end(); } else if (m[6] !== undefined) { const t = passOver ? m[6].slice(passOver) : m[6]; passOver = Math.max(0, passOver - m[6].length); say(t); } else if (word) {
        const w = word.toLowerCase();
        const on = num !== '0';
        if (was && SKIP.has(w)) now.skip = true;
        else if (now.skip) continue;
        else if (w === 'par' || w === 'row') end();
        else if (w === 'u') { const n = Number(num); say(String.fromCharCode(n < 0 ? n + 65536 : n)); passOver = now.uc; } else if (w === 'uc') now.uc = Number(num) || 0;
        else if (Object.hasOwn(WORDS, w)) say(WORDS[w]);
        else if (['b', 'i', 'ul', 'strike', 'plain', 'fs', 'ulnone'].includes(w)) { flush(); if (w === 'plain') Object.assign(now, { b: false, i: false, ul: false, strike: false, fs: 24 }); else if (w === 'fs') now.fs = Number(num) || 24; else if (w === 'ulnone') now.ul = false; else now[w] = on; } else if (w === 'pard') now.align = ''; else if (w === 'qc') now.align = 'center'; else if (w === 'qr') now.align = 'right'; else if (w === 'qj') now.align = 'justify';
      }
    }
    flush();
    if (p.childNodes.length) page.append(p);
    if (!page.textContent.trim()) { ctx.view.append(note('This document is empty.')); return; }
    ctx.view.append(page);
  };
})();
