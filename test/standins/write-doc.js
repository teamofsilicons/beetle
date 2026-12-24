// The stand-in Write's reading of Markdown: Markdown in, the editor's document (ProseMirror JSON,
// the names Silicon Write stores) out. The real service does this in Rust with comrak
// (silicon-write crates/write-doc/src/markdown.rs `from_markdown`, prosemirror.rs `to_json`); here
// it is marked, the reader Beetle already carries, taught Write's extras: [^notes], $maths$,
// [[links to docs]], [[_TOC_]], the few tags (<u>, <mark>, <span style="color">, <sub>, <sup>,
// <br>, <a>) and HTML tables with Markdown in their cells. With web/open/write-md.js (the way
// back) it lets the stand-in keep a document the way Write does: PUT Markdown, GET either shape.
import fs from 'node:fs';

const marked = (() => {
  const src = fs.readFileSync(new URL('../../web/vendor/marked/marked.umd.js', import.meta.url), 'utf8');
  const mod = { exports: {} };
  new Function('module', 'exports', src)(mod, mod.exports);      // the vendored file is a plain script, not a module
  return mod.exports;
})();

// Where a line that starts with `sign` begins, for marked to stop a paragraph there.
const lineStart = (src, sign) => { const at = src.startsWith(sign) ? 0 : src.indexOf(`\n${sign}`); return at <= 0 ? at : at + 1; };
const reader = new marked.Marked({
  gfm: true,
  extensions: [
    { name: 'blockMath', level: 'block', start: (src) => lineStart(src, '$$\n'), tokenizer(src) { const m = /^\$\$\n([\s\S]*?)\n\$\$(?:\n|$)/.exec(src); return m ? { type: 'blockMath', raw: m[0], latex: m[1] } : undefined; } },
    { name: 'noteDef', level: 'block', start: (src) => { const m = /(?:^|\n)\[\^[^\]\s]+\]:/.exec(src); return m ? m.index + (m[0][0] === '\n' ? 1 : 0) : -1; }, tokenizer(src) { const m = /^\[\^([^\]\s]+)\]:[ \t]*([^\n]*)(?:\n|$)/.exec(src); return m ? { type: 'noteDef', raw: m[0], name: m[1], text: m[2] } : undefined; } },
    { name: 'noteRef', level: 'inline', start: (src) => src.indexOf('[^'), tokenizer(src) { const m = /^\[\^([^\]\s]+)\]/.exec(src); return m ? { type: 'noteRef', raw: m[0], name: m[1] } : undefined; } },
    { name: 'wiki', level: 'inline', start: (src) => src.indexOf('[['), tokenizer(src) { const m = /^\[\[([^\][|]{1,200})(?:\|([^\][]{1,200}))?\]\]/.exec(src); return m ? { type: 'wiki', raw: m[0], title: m[1], alias: m[2] || null } : undefined; } },
    { name: 'inlineMath', level: 'inline', start: (src) => src.indexOf('$'), tokenizer(src) { const m = /^\$([^\s$](?:[^$\n]*[^\s$])?)\$(?![0-9])/.exec(src); return m ? { type: 'inlineMath', raw: m[0], latex: m[1] } : undefined; } },
  ],
});

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', copy: '©', hellip: '…', mdash: '—', ndash: '–' };
const unescape = (s) => String(s).replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (whole, name) => {
  if (name[0] === '#') { const n = name[1].toLowerCase() === 'x' ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10); return Number.isFinite(n) ? String.fromCodePoint(n) : whole; }
  return NAMED[name.toLowerCase()] ?? whole;
});
const tagOf = (raw) => {
  const m = /^<(\/)?([a-zA-Z][a-zA-Z0-9]*)((?:\s+[^>]*)?)\s*\/?>$/.exec(String(raw).trim());
  if (!m) return null;
  const attrs = {};
  for (const a of m[3].matchAll(/([a-zA-Z-]+)\s*=\s*"([^"]*)"/g)) attrs[a[1].toLowerCase()] = unescape(a[2]);
  return { close: !!m[1], name: m[2].toLowerCase(), attrs };
};
const styleValue = (style, property) => { const m = new RegExp(`(?:^|;)\\s*${property}\\s*:\\s*([^;]+)`, 'i').exec(style || ''); return m ? m[1].trim() : null; };
const text = (t, marks) => (t ? [{ type: 'text', text: t, ...(marks.length ? { marks } : {}) }] : []);
const MARK_ORDER = ['link', 'bold', 'italic', 'underline', 'strike', 'subscript', 'superscript', 'code', 'textStyle', 'highlight'];
const sorted = (marks) => [...marks].sort((a, b) => MARK_ORDER.indexOf(a.type) - MARK_ORDER.indexOf(b.type));

function inlines(tokens = [], notes, marks = [], open = []) {
  const out = [];
  const with_ = (mark) => sorted([...marks.filter((m) => m.type !== mark.type), mark]);
  const all = () => sorted([...marks, ...open.map((o) => o.mark).filter((m) => !marks.some((x) => x.type === m.type))]);
  for (const t of tokens) {
    if (t.type === 'text' || t.type === 'escape') out.push(...(t.tokens ? inlines(t.tokens, notes, marks, open) : text(t.type === 'escape' ? t.text : unescape(t.text), all())));
    else if (t.type === 'strong') out.push(...inlines(t.tokens, notes, with_({ type: 'bold' }), open));
    else if (t.type === 'em') out.push(...inlines(t.tokens, notes, with_({ type: 'italic' }), open));
    else if (t.type === 'del') out.push(...inlines(t.tokens, notes, with_({ type: 'strike' }), open));
    else if (t.type === 'codespan') out.push(...text(unescape(t.text), sorted([...all(), { type: 'code' }])));
    else if (t.type === 'link') out.push(...inlines(t.tokens, notes, with_({ type: 'link', attrs: { href: t.href, ...(t.title ? { title: t.title } : {}) } }), open));
    else if (t.type === 'image') out.push({ type: 'inlineImage', attrs: { src: t.href, alt: t.text || null, title: t.title || null, link: marks.find((m) => m.type === 'link')?.attrs.href ?? null, linkTitle: marks.find((m) => m.type === 'link')?.attrs.title ?? null } });
    else if (t.type === 'br') out.push({ type: 'hardBreak' });
    else if (t.type === 'inlineMath') out.push({ type: 'inlineMath', attrs: { latex: t.latex } });
    else if (t.type === 'noteRef') out.push(notes.has(t.name) ? { type: 'footnote', attrs: { content: notes.get(t.name) } } : { type: 'text', text: t.raw });
    else if (t.type === 'wiki') out.push({ type: 'docLink', attrs: { title: t.title, ...(t.alias ? { alias: t.alias } : {}) } });
    else if (t.type === 'html') {
      const tag = tagOf(t.text);
      if (tag?.name === 'br') { out.push({ type: 'hardBreak' }); continue; }
      const mark = !tag ? null
        : tag.name === 'u' || tag.name === 'ins' ? { type: 'underline' }
        : ['s', 'del', 'strike'].includes(tag.name) ? { type: 'strike' }
        : tag.name === 'strong' || tag.name === 'b' ? { type: 'bold' }
        : tag.name === 'em' || tag.name === 'i' ? { type: 'italic' }
        : tag.name === 'sub' ? { type: 'subscript' } : tag.name === 'sup' ? { type: 'superscript' }
        : tag.name === 'mark' ? { type: 'highlight', attrs: { color: styleValue(tag.attrs.style, 'background-color') } }
        : tag.name === 'span' ? { type: 'textStyle', attrs: { color: styleValue(tag.attrs.style, 'color') } }
        : tag.name === 'a' ? { type: 'link', attrs: { href: tag.attrs.href || '', ...(tag.attrs.title ? { title: tag.attrs.title } : {}) } } : null;
      if (!mark) { out.push(...text(t.text, all())); continue; }
      if (tag.close) { const at = open.map((o) => o.name).lastIndexOf(tag.name); if (at !== -1) open.splice(at, 1); } else open.push({ name: tag.name, mark });
    }
  }
  return out;
}
// Text next to text with the same marks is one piece of text.
function joined(nodes) {
  const out = [];
  for (const n of nodes) {
    const last = out[out.length - 1];
    if (n.type === 'text' && last?.type === 'text' && JSON.stringify(last.marks || []) === JSON.stringify(n.marks || [])) last.text += n.text;
    else out.push(n);
  }
  return out;
}
const line = (tokens, notes) => {
  const got = joined(inlines(tokens, notes, [], []));
  // Markdown can't keep spaces at the start or the end of a line.
  if (got[0]?.type === 'text') got[0].text = got[0].text.replace(/^\s+/, '');
  if (got[got.length - 1]?.type === 'text') got[got.length - 1].text = got[got.length - 1].text.replace(/\s+$/, '');
  return got.filter((n) => n.type !== 'text' || n.text);
};
const node = (type, attrs, content) => ({ type, ...(attrs ? { attrs } : {}), ...(content?.length ? { content } : {}) });

// A paragraph, which may really be a picture, or the table of contents.
function paragraph(tokens, notes) {
  const content = line(tokens, notes);
  if (content.length === 1 && content[0].type === 'inlineImage' && !content[0].attrs.link) { const { src, alt, title } = content[0].attrs; return node('image', { src, alt, title }); }
  if (content.length === 1 && content[0].type === 'docLink' && content[0].attrs.title === '_TOC_') return node('tableOfContents');
  return node('paragraph', null, content);
}
function list(t, notes) {
  const items = t.items.map((item) => ({ task: !!item.task, checked: !!item.checked, content: blocks(item.tokens.filter((x) => x.type !== 'checkbox'), notes) }));
  // A list is a checklist when its items are tasks; a mixed one is read as its parts, in turn.
  const out = [];
  for (const item of items) {
    const kind = item.task ? 'taskList' : t.ordered ? 'orderedList' : 'bulletList';
    let last = out[out.length - 1];
    if (!last || last.type !== kind) { last = { type: kind, ...(kind === 'orderedList' ? { attrs: { start: Number(t.start) || 1 } } : {}), content: [] }; out.push(last); }
    last.content.push(item.task ? node('taskItem', { checked: item.checked }, item.content) : node('listItem', null, item.content));
  }
  return out;
}
const cell = (header, content, align, more = {}) => node(header ? 'tableHeader' : 'tableCell', { colspan: 1, rowspan: 1, ...more, ...(align ? { textAlign: align } : {}) }, content);
// <table> … </table> with Markdown between its cells' tags: the tokens from the opening tag on.
function htmlTable(tokens, from, notes) {
  const rows = [];
  let at = null;                              // the cell being filled: { header, attrs, tokens }
  let i = from;
  for (; i < tokens.length; i += 1) {
    const t = tokens[i];
    if (t.type !== 'html') { if (at) at.tokens.push(t); continue; }
    let done = false;
    for (const raw of String(t.text).match(/<[^>]+>/g) || []) {
      const tag = tagOf(raw);
      if (!tag) continue;
      if (tag.name === 'tr' && !tag.close) rows.push([]);
      else if ((tag.name === 'td' || tag.name === 'th') && !tag.close) at = { header: tag.name === 'th', attrs: tag.attrs, tokens: [] };
      else if ((tag.name === 'td' || tag.name === 'th') && tag.close && at) {
        const kids = blocks(at.tokens, notes);
        rows[rows.length - 1]?.push(cell(at.header, kids.length ? kids : [node('paragraph')], styleValue(at.attrs.style, 'text-align'), { colspan: Number(at.attrs.colspan) || 1, rowspan: Number(at.attrs.rowspan) || 1 }));
        at = null;
      } else if (tag.name === 'table' && tag.close) done = true;
    }
    if (done) break;
  }
  return { table: node('table', null, rows.map((r) => node('tableRow', null, r))), next: i + 1 };
}
function blocks(tokens = [], notes) {
  const out = [];
  for (let i = 0; i < tokens.length; i += 1) {
    const t = tokens[i];
    if (t.type === 'paragraph' || t.type === 'text') out.push(paragraph(t.tokens || [{ type: 'text', text: t.text }], notes));
    else if (t.type === 'heading') out.push(node('heading', { level: t.depth }, line(t.tokens, notes)));
    else if (t.type === 'list') out.push(...list(t, notes));
    else if (t.type === 'blockquote') out.push(node('blockquote', null, blocks(t.tokens, notes)));
    else if (t.type === 'code') out.push(node('codeBlock', { language: (t.lang || '').split(/\s+/)[0] || null }, t.text ? [{ type: 'text', text: t.text }] : []));
    else if (t.type === 'hr') out.push(node('horizontalRule'));
    else if (t.type === 'blockMath') out.push(node('blockMath', { latex: t.latex }));
    else if (t.type === 'table') {
      out.push(node('table', null, [
        node('tableRow', null, t.header.map((c) => cell(true, [node('paragraph', null, line(c.tokens, notes))], c.align))),
        ...t.rows.map((r) => node('tableRow', null, r.map((c) => cell(false, [node('paragraph', null, line(c.tokens, notes))], c.align)))),
      ]));
    } else if (t.type === 'html') {
      if (/^\s*<table/i.test(t.text)) { const got = htmlTable(tokens, i, notes); out.push(got.table); i = got.next - 1; continue; }
      const literal = String(t.text).replace(/\n+$/, '');
      if (literal.trim() === '<p></p>') out.push(node('paragraph'));
      else if (literal.trim()) out.push(node('paragraph', null, [{ type: 'text', text: literal }]));
    }
  }
  return out;
}

// Markdown as the document the editor shows.
export function fromMarkdown(markdown) {
  const tokens = reader.lexer(String(markdown || '').replace(/\0/g, ''));
  const notes = new Map();
  for (const t of tokens) if (t.type === 'noteDef') notes.set(t.name, t.text.trim());
  return { type: 'doc', content: blocks(tokens, notes) };
}

// The document as a web page that stands on its own, the way Write's `export?format=html` gives it.
const escapeHtml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// Write makes it with pandoc (`-t html5 --standalone --embed-resources --mathml`, `--toc` when the
// document has a table of contents; the title only as the page's <title>): so pandoc's shapes
// here too. `picture(src)` gives a picture of the document as a data: address, or nothing.
export function pageOf(title, markdown, picture = () => null) {
  const notes = [];
  const heads = [];
  let toc = false;
  const slug = (text) => text.toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').trim().replace(/\s+/g, '-') || 'section';
  const textOf = (n) => n.type === 'text' ? n.text : (n.content || []).map(textOf).join('');
  const inline = (nodes = []) => nodes.map((n) => {
    if (n.type === 'hardBreak') return '<br />\n';
    if (n.type === 'inlineMath') return `<math display="inline" xmlns="http://www.w3.org/1998/Math/MathML"><semantics><mtext>${escapeHtml(n.attrs.latex)}</mtext><annotation encoding="application/x-tex">${escapeHtml(n.attrs.latex)}</annotation></semantics></math>`;
    if (n.type === 'footnote') { notes.push(n.attrs.content || ''); const i = notes.length; return `<a href="#fn${i}" class="footnote-ref" id="fnref${i}" role="doc-noteref"><sup>${i}</sup></a>`; }
    if (n.type === 'docLink') return escapeHtml(n.attrs.alias ? `[[${n.attrs.title}|${n.attrs.alias}]]` : `[[${n.attrs.title}]]`);
    if (n.type === 'image') return img(n);
    if (n.type !== 'text') return '';
    let out = escapeHtml(n.text);
    const has = (name) => (n.marks || []).find((m) => m.type === name);
    if (has('code')) out = `<code>${out}</code>`;
    if (has('subscript')) out = `<sub>${out}</sub>`;
    if (has('superscript')) out = `<sup>${out}</sup>`;
    if (has('strike')) out = `<del>${out}</del>`;
    if (has('underline')) out = `<u>${out}</u>`;
    if (has('italic')) out = `<em>${out}</em>`;
    if (has('bold')) out = `<strong>${out}</strong>`;
    if (has('highlight')) out = has('highlight').attrs?.color ? `<mark style="background-color: ${escapeHtml(has('highlight').attrs.color)}">${out}</mark>` : `<mark>${out}</mark>`;
    if (has('textStyle')?.attrs?.color) out = `<span style="color: ${escapeHtml(has('textStyle').attrs.color)}">${out}</span>`;
    if (has('link')) out = `<a href="${escapeHtml(has('link').attrs.href)}"${has('link').attrs.title ? ` title="${escapeHtml(has('link').attrs.title)}"` : ''}>${out}</a>`;
    return out;
  }).join('');
  const img = (n) => {
    const src = picture(n.attrs.src);
    return src ? `<img src="${escapeHtml(src)}" alt="${escapeHtml(n.attrs.alt || '')}" />` : `<a href="${escapeHtml(n.attrs.src)}">${escapeHtml(n.attrs.alt || n.attrs.src)}</a>`;
  };
  const item = (li) => blocks(li.content).replace(/^<p>([\s\S]*)<\/p>\n$/, (all, one) => one.includes('</p>') ? all : one);
  const cell = (c, tag) => `<${tag}${c.attrs?.textAlign ? ` style="text-align: ${c.attrs.textAlign};"` : ''}>${item(c)}</${tag}>`;
  const blocks = (nodes = []) => nodes.map((n) => {
    switch (n.type) {
      case 'paragraph': return `<p>${inline(n.content)}</p>\n`;
      case 'heading': { const text = textOf(n); const id = slug(text); heads.push({ level: n.attrs.level, id, text }); return `<h${n.attrs.level} id="${id}">${inline(n.content)}</h${n.attrs.level}>\n`; }
      case 'bulletList': return `<ul>\n${n.content.map((li) => `<li>${item(li)}</li>\n`).join('')}</ul>\n`;
      case 'orderedList': return `<ol${n.attrs?.start > 1 ? ` start="${n.attrs.start}"` : ''} type="1">\n${n.content.map((li) => `<li>${item(li)}</li>\n`).join('')}</ol>\n`;
      case 'taskList': return `<ul class="task-list">\n${n.content.map((li) => `<li><label><input type="checkbox"${li.attrs?.checked ? ' checked=""' : ''} />${item(li)}</label></li>\n`).join('')}</ul>\n`;
      case 'blockquote': return `<blockquote>\n${blocks(n.content)}</blockquote>\n`;
      case 'codeBlock': return `<div class="sourceCode"><pre class="sourceCode${n.attrs?.language ? ` ${escapeHtml(n.attrs.language)}` : ''}"><code class="sourceCode">${escapeHtml(textOf(n))}</code></pre></div>\n`;
      case 'horizontalRule': return '<hr />\n';
      case 'image': return `<figure>\n${img(n)}\n${n.attrs.alt ? `<figcaption aria-hidden="true">${escapeHtml(n.attrs.alt)}</figcaption>\n` : ''}</figure>\n`;
      case 'blockMath': return `<p><math display="block" xmlns="http://www.w3.org/1998/Math/MathML"><semantics><mtext>${escapeHtml(n.attrs.latex)}</mtext><annotation encoding="application/x-tex">${escapeHtml(n.attrs.latex)}</annotation></semantics></math></p>\n`;
      case 'tableOfContents': toc = true; return '';
      case 'table': {
        const rows = n.content || [];
        const head = rows[0]?.content?.every((c) => c.type === 'tableHeader') ? rows[0] : null;
        const row = (r, tag) => `<tr>\n${r.content.map((c) => `${cell(c, tag)}\n`).join('')}</tr>\n`;
        return `<table>\n${head ? `<thead>\n${row(head, 'th')}</thead>\n` : ''}<tbody>\n${rows.slice(head ? 1 : 0).map((r) => row(r, 'td')).join('')}</tbody>\n</table>\n`;
      }
      default: return '';
    }
  }).join('');
  let body = blocks(fromMarkdown(markdown).content);
  if (notes.length) body += `<section id="footnotes" class="footnotes footnotes-end-of-document" role="doc-endnotes">\n<hr />\n<ol>\n${notes.map((text, i) => `<li id="fn${i + 1}"><p>${escapeHtml(text)}<a href="#fnref${i + 1}" class="footnote-back" role="doc-backlink">↩︎</a></p></li>\n`).join('')}</ol>\n</section>\n`;
  const nav = toc && heads.length ? `<nav id="TOC" role="doc-toc">\n<ul>\n${heads.map((h) => `<li><a href="#${h.id}" id="toc-${h.id}">${escapeHtml(h.text)}</a></li>\n`).join('')}</ul>\n</nav>\n` : '';
  return `<!DOCTYPE html>\n<html xmlns="http://www.w3.org/1999/xhtml" lang="" xml:lang="">\n<head>\n  <meta charset="utf-8" />\n  <meta name="generator" content="pandoc" />\n  <meta name="viewport" content="width=device-width, initial-scale=1.0, user-scalable=yes" />\n  <title>${escapeHtml(title)}</title>\n  <style>\n    html { color: #1a1a1a; background-color: #fdfdfd; }\n    body { margin: 0 auto; max-width: 36em; }\n  </style>\n</head>\n<body>\n${nav}${body}</body>\n</html>\n`;
}
