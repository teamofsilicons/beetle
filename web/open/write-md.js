// A Write document, from the editor's own shape (ProseMirror JSON, the names Silicon Write stores)
// to the Markdown Write reads. Beetle's editor saves through Write's Markdown route, so this
// follows Write's own writer line for line (silicon-write crates/write-doc/src/markdown.rs): what
// Write would have written for the same document is what comes out here, and a part nobody
// touched is saved exactly as it was. Formatting Markdown has no sign for is written as the few
// tags Write reads back: <u>, <mark>, <span style="color: …">, <sub>, <sup>, <br>.
//
// Nothing here needs a page: the tests and the stand-in Write use it too.

const repeat = (s, n) => s.repeat(Math.max(0, n));
const LIST = new Set(['bulletList', 'orderedList', 'taskList']);
const pendingInsert = (n) => n?.attrs?.suggestion?.kind === 'insert';
const isEmptyParagraph = (b) => b.type === 'paragraph' && !(b.content || []).length;

// ---------- text ----------
const isAlnum = (c) => c !== undefined && /[\p{L}\p{N}]/u.test(c);
function looksLikeEntity(rest) {
  const body = /^[A-Za-z0-9#]*/.exec(rest)[0];
  return body.length > 0 && rest[body.length] === ';';
}
// Text that Markdown would read as something else gets a backslash.
export function escapeText(text, atLineStart, inTable) {
  const chars = [...text];
  let out = '';
  let start = 0;
  for (let i = 0; i < chars.length; i += 1) {
    const c = chars[i];
    const prev = i === 0 ? undefined : chars[i - 1];
    const next = chars[i + 1];
    const lineStart = (i === 0 && atLineStart) || prev === '\n';
    let esc = false;
    if ('\\`*[]~<'.includes(c)) esc = true;
    else if (c === '_') esc = !(isAlnum(prev) && isAlnum(next));
    else if (c === '|') esc = inTable;
    else if (c === '$') esc = next !== undefined && !/\s/.test(next) && !/[0-9]/.test(next);
    else if (c === '&') esc = looksLikeEntity(chars.slice(i + 1, i + 33).join(''));
    else if ('#>+=-'.includes(c)) esc = lineStart;
    else if (c === '.' || c === ')') {
      const digits = chars.slice(start, i);
      esc = (start > 0 || atLineStart) && digits.length > 0 && digits.length <= 9 && digits.every((d) => /[0-9]/.test(d));
    }
    if (esc) out += '\\';
    out += c;
    if (c === '\n') start = i + 1;
  }
  return out;
}
function longestRun(text, ch) {
  let longest = 0;
  let now = 0;
  for (const c of text) { if (c === ch) { now += 1; longest = Math.max(longest, now); } else now = 0; }
  return longest;
}
function codeSpan(text) {
  const fence = repeat('`', longestRun(text, '`') + 1);
  const pad = text.startsWith('`') || text.endsWith('`') || (text.startsWith(' ') && text.endsWith(' ') && text.trim() !== '');
  return pad ? `${fence} ${text} ${fence}` : `${fence}${text}${fence}`;
}
const attrEscape = (v) => String(v).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
function linkDestination(href) {
  const h = String(href || '');
  if (!h || /[\s()<>]/.test(h)) return `<${h.replace(/</g, '%3C').replace(/>/g, '%3E')}>`;
  return h.replace(/\\/g, '\\\\');
}
const markdownTitle = (t) => (t ? ` "${String(t).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"` : '');
function imageMarkdown(src, alt, title) {
  const a = String(alt || '').replace(/\\/g, '\\\\').replace(/\[/g, '\\[').replace(/\]/g, '\\]');
  const t = title ? ` "${String(title).replace(/"/g, '\\"')}"` : '';
  return `![${a}](${linkDestination(src)}${t})`;
}
const prefixLines = (text, prefix, blank) => text.split('\n').map((l) => (l === '' ? blank : prefix + l)).join('\n');

// ---------- a line of text and what is in it ----------
// The marks of a run of text, as keys that can be compared, in the order Write keeps them.
const ORDER = { link: 0, color: 1, highlight: 2, underline: 3, strike: 4, bold: 5, italic: 6, code: 7, subscript: 8, superscript: 8 };
function markKeys(marks = []) {
  const has = (name) => marks.find((m) => m.type === name);
  const keys = [];
  const link = has('link');
  if (link) keys.push({ k: 'link', href: String(link.attrs?.href || ''), title: link.attrs?.title || null });
  const color = has('textStyle')?.attrs?.color;
  if (color) keys.push({ k: 'color', color: String(color) });
  const hl = has('highlight');
  if (hl) keys.push({ k: 'highlight', color: hl.attrs?.color || null });
  for (const name of ['underline', 'strike', 'bold', 'italic', 'subscript', 'superscript', 'code']) if (has(name)) keys.push({ k: name });
  for (const key of keys) key.id = JSON.stringify(key);
  return keys;
}
function openMark(m, html) {
  switch (m.k) {
    case 'link': return html ? `<a href="${attrEscape(m.href)}"${m.title ? ` title="${attrEscape(m.title)}"` : ''}>` : '[';
    case 'color': return `<span style="color: ${attrEscape(m.color)}">`;
    case 'highlight': return m.color ? `<mark style="background-color: ${attrEscape(m.color)}">` : '<mark>';
    case 'subscript': return '<sub>';
    case 'superscript': return '<sup>';
    case 'underline': return '<u>';
    case 'strike': return html ? '<s>' : '~~';
    case 'bold': return html ? '<strong>' : '**';
    case 'italic': return html ? '<em>' : '*';
    default: return '';
  }
}
function closeMark(m, html) {
  switch (m.k) {
    case 'link': return html ? '</a>' : `](${linkDestination(m.href)}${markdownTitle(m.title)})`;
    case 'color': return '</span>';
    case 'highlight': return '</mark>';
    case 'subscript': return '</sub>';
    case 'superscript': return '</sup>';
    case 'underline': return '</u>';
    case 'strike': return html ? '</s>' : '~~';
    case 'bold': return html ? '</strong>' : '**';
    case 'italic': return html ? '</em>' : '*';
    default: return '';
  }
}

// What is left of a line once what is only suggested is set aside: an insertion nobody accepted
// is not there yet, and text someone suggested deleting still is.
function runsOf(content = []) {
  const runs = [];
  for (const n of content) {
    if (pendingInsert(n)) continue;
    if (n.type === 'text') {
      if ((n.marks || []).some((m) => m.type === 'suggestionInsert')) continue;
      const keys = markKeys(n.marks);
      const last = runs[runs.length - 1];
      if (!n.text) continue;
      if (last && last.type === 'text' && last.keys.map((k) => k.id).join() === keys.map((k) => k.id).join()) last.text += n.text;
      else runs.push({ type: 'text', text: n.text, keys });
    } else if (n.type === 'hardBreak') runs.push({ type: 'break', keys: [] });
    else if (n.type === 'inlineMath') runs.push({ type: 'math', latex: String(n.attrs?.latex || ''), keys: [] });
    else if (n.type === 'footnote') runs.push({ type: 'footnote', content: String(n.attrs?.content || ''), keys: [] });
    else if (n.type === 'docLink') runs.push({ type: 'docLink', title: String(n.attrs?.title || ''), alias: n.attrs?.alias || null, keys: [] });
    else if (n.type === 'inlineImage' || n.type === 'image') runs.push({ type: 'image', ...n.attrs, keys: [] });
  }
  return runs;
}

// Emphasis that Markdown would not read back as written (a mark that starts or ends on a space,
// or that touches a letter on one side and punctuation on the other): the line's formatting is
// then written as tags, which always read back. Write decides the same by reading its own
// Markdown back; this is the rule that reading follows.
const isSpace = (c) => c === undefined || /\s/.test(c);
const isPunct = (c) => c !== undefined && /[\p{P}\p{S}]/u.test(c);
function needsTags(runs) {
  const edge = (run, first) => (run.type === 'text' ? (first ? [...run.text][0] : [...run.text].pop()) : run.type === 'break' ? undefined : '.');
  for (const name of ['bold', 'italic', 'strike']) {
    let i = 0;
    while (i < runs.length) {
      if (!runs[i].keys.some((k) => k.k === name)) { i += 1; continue; }
      let j = i;
      while (j + 1 < runs.length && runs[j + 1].keys.some((k) => k.k === name)) j += 1;
      const before = i > 0 ? edge(runs[i - 1], false) : undefined;
      const after = j + 1 < runs.length ? edge(runs[j + 1], true) : undefined;
      const first = edge(runs[i], true);
      const last = edge(runs[j], false);
      if (isSpace(first) || isSpace(last)) return true;
      if (isPunct(first) && !(isSpace(before) || isPunct(before))) return true;
      if (isPunct(last) && !(isSpace(after) || isPunct(after))) return true;
      // Bold that ends where italic begins (or the other way round) would put their stars
      // side by side, and those read back as something else.
      const others = (r) => r && r.keys.some((k) => (k.k === 'bold' || k.k === 'italic') && k.k !== name);
      if (name !== 'strike' && ((i > 0 && others(runs[i - 1]) && !others(runs[i])) || (j + 1 < runs.length && others(runs[j + 1]) && !others(runs[j])))) return true;
      i = j + 1;
    }
  }
  return false;
}

class Writer {
  constructor() { this.footnotes = []; }

  inlineChecked(content, ctx = {}) {
    const runs = runsOf(content);
    return this.inline(runs, ctx, needsTags(runs));
  }

  inline(runs, ctx, html) {
    let out = '';
    const stack = [];
    runs.forEach((run, i) => {
      const wanted = run.keys;
      const has = (m) => wanted.some((w) => w.id === m.id);
      // Close what this run doesn't have (and everything opened after it).
      const pos = stack.findIndex((m) => !has(m));
      if (pos !== -1) while (stack.length > pos) out += closeMark(stack.pop(), html);
      // Open what's new: longest-lasting first, so it nests outside.
      const opening = wanted.filter((m) => m.k !== 'code' && !stack.some((s) => s.id === m.id)).map((m, at) => {
        let lasts = 0;
        for (let j = i; j < runs.length && runs[j].keys.some((k) => k.id === m.id); j += 1) lasts += 1;
        return { m, lasts, at };
      });
      opening.sort((a, b) => b.lasts - a.lasts || ORDER[a.m.k] - ORDER[b.m.k] || a.at - b.at);
      for (const { m } of opening) { out += openMark(m, html); stack.push(m); }
      if (run.type === 'text') {
        if (wanted.some((k) => k.k === 'code')) {
          const code = codeSpan(run.text);
          out += ctx.inTable ? code.replace(/\|/g, '\\|') : code;
        } else out += escapeText(run.text, out === '' || out.endsWith('\n'), !!ctx.inTable);
      } else if (run.type === 'break') out += ctx.inTable || ctx.inHeading ? '<br>' : '\\\n';
      else if (run.type === 'math') out += `$${run.latex}$`;
      else if (run.type === 'footnote') { this.footnotes.push(run.content); out += `[^${this.footnotes.length}]`; }
      else if (run.type === 'image') {
        const image = imageMarkdown(run.src, run.alt, run.title);
        out += run.link ? `[${image}](${linkDestination(run.link)}${markdownTitle(run.linkTitle)})` : image;
      } else if (run.type === 'docLink') out += `[[${run.title}${run.alias ? `|${run.alias}` : ''}]]`;
    });
    while (stack.length) out += closeMark(stack.pop(), html);
    return out;
  }

  blocks(blocks = []) {
    const parts = [];
    let previous = null;
    let listAlt = false;
    for (const block of blocks) {
      if (pendingInsert(block)) continue;
      // An empty paragraph has no Markdown form: Markdown collapses blank lines.
      if (isEmptyParagraph(block)) continue;
      // A paragraph or heading that is only suggested text isn't there yet.
      if ((block.type === 'paragraph' || block.type === 'heading') && (block.content || []).length && !runsOf(block.content).length) continue;
      // Two lists of the same kind in a row would read back as one: alternate the bullet.
      const sameKind = !!previous && LIST.has(block.type) && previous.type === block.type;
      listAlt = sameKind && !listAlt;
      const rendered = this.block(block, listAlt);
      const mixed = !!previous && ((previous.type === 'bulletList' && block.type === 'taskList') || (previous.type === 'taskList' && block.type === 'bulletList'));
      if (mixed && parts.length) parts[parts.length - 1] += `\n${rendered}`;
      else parts.push(rendered);
      previous = block;
    }
    return parts.join('\n\n');
  }

  block(block, alt) {
    const items = () => (block.content || []).filter((it) => !pendingInsert(it));
    switch (block.type) {
      case 'paragraph': {
        const text = this.inlineChecked(block.content);
        return text.trim() === '[[_TOC_]]' ? '\\[\\[\\_TOC\\_\\]\\]' : text;
      }
      case 'heading': {
        const level = Math.max(1, Math.min(6, Number(block.attrs?.level) || 1));
        let text = this.inlineChecked(block.content, { inHeading: true });
        // A closing run of # would be read as the end of the heading.
        if (text.endsWith('#')) { const kept = text.replace(/#+$/, ''); text = kept + repeat('\\#', text.length - kept.length); }
        return text === '' ? repeat('#', level) : `${repeat('#', level)} ${text}`;
      }
      case 'bulletList': return items().map((it) => this.listItem(`${alt ? '*' : '-'} `, it.content, null)).join('\n');
      case 'orderedList': {
        const start = Number.isInteger(block.attrs?.start) ? block.attrs.start : 1;
        return items().map((it, i) => this.listItem(`${start + i}${alt ? ')' : '.'} `, it.content, null)).join('\n');
      }
      case 'taskList': return items().map((it) => this.listItem(`${alt ? '*' : '-'} [${it.attrs?.checked ? 'x' : ' '}] `, it.content, '  ')).join('\n');
      case 'blockquote': return prefixLines(this.blocks(block.content), '> ', '>');
      case 'codeBlock': {
        const text = (block.content || []).map((n) => n.text || '').join('');
        const fence = repeat('`', Math.max(longestRun(text, '`') + 1, 3));
        const lang = block.attrs?.language || '';
        return text === '' ? `${fence}${lang}\n${fence}` : `${fence}${lang}\n${text}\n${fence}`;
      }
      case 'horizontalRule': return '---';
      case 'image': return imageMarkdown(block.attrs?.src, block.attrs?.alt, block.attrs?.title);
      case 'table': return this.table((block.content || []).filter((r) => !pendingInsert(r)));
      case 'blockMath': return `$$\n${String(block.attrs?.latex || '').replace(/^\n+|\n+$/g, '')}\n$$`;
      case 'tableOfContents': return '[[_TOC_]]';
      default: return block.content ? this.blocks(block.content) : '';
    }
  }

  // A list item: its marker, then its blocks, each later line set in under the first.
  listItem(marker, blocks, indent) {
    const body = this.itemBody(blocks);
    if (body === '') return marker.trimEnd();
    const pad = indent ?? repeat(' ', marker.length);
    return body.split('\n').map((line, i) => (i === 0 ? marker + line : line === '' ? '' : pad + line)).join('\n');
  }

  // A nested list follows its paragraph directly (a tight list).
  itemBody(blocks = []) {
    let out = '';
    let first = true;
    let previous = null;
    for (const block of blocks) {
      if (isEmptyParagraph(block) || pendingInsert(block)) continue;
      const rendered = this.block(block, false);
      if (!first) out += LIST.has(block.type) && previous?.type === 'paragraph' ? '\n' : '\n\n';
      out += rendered;
      first = false;
      previous = block;
    }
    return out;
  }

  table(rows) {
    if (!rows.length) return '';
    const cellsOf = (row) => row.content || [];
    const span = (cell, name) => Number(cell.attrs?.[name]) || 1;
    const align = (cell) => (['left', 'center', 'right', 'justify'].includes(cell.attrs?.textAlign) ? cell.attrs.textAlign : null);
    const columns = cellsOf(rows[0]).length;
    const simple = (cell) => span(cell, 'colspan') === 1 && span(cell, 'rowspan') === 1 && (cell.content || []).length === 1 && cell.content[0].type === 'paragraph';
    const plain = columns > 0 && rows.every((row, r) => cellsOf(row).length === columns && cellsOf(row).every((cell) => simple(cell) && (cell.type === 'tableHeader') === (r === 0)));
    if (plain) {
      const lines = [];
      rows.forEach((row, r) => {
        lines.push(`| ${cellsOf(row).map((cell) => this.inlineChecked(cell.content[0].content, { inTable: true })).join(' | ')} |`);
        if (r === 0) lines.push(`| ${cellsOf(row).map((cell) => ({ left: ':---', right: '---:', center: ':---:' })[align(cell)] || '---').join(' | ')} |`);
      });
      return lines.join('\n');
    }
    // Spanned cells, several blocks in a cell, or no header row: an HTML table with Markdown in its cells.
    let out = '<table>';
    for (const row of rows) {
      out += '\n<tr>';
      for (const cell of cellsOf(row)) {
        const tag = cell.type === 'tableHeader' ? 'th' : 'td';
        let attrs = '';
        if (span(cell, 'colspan') > 1) attrs += ` colspan="${span(cell, 'colspan')}"`;
        if (span(cell, 'rowspan') > 1) attrs += ` rowspan="${span(cell, 'rowspan')}"`;
        if (align(cell)) attrs += ` style="text-align: ${attrEscape(align(cell))}"`;
        const inner = this.blocks(cell.content);
        out += inner === '' ? `\n<${tag}${attrs}>\n</${tag}>` : `\n<${tag}${attrs}>\n\n${inner}\n\n</${tag}>`;
      }
      out += '\n</tr>';
    }
    return `${out}\n</table>`;
  }
}

// The whole document as Markdown: its blocks, then the notes its text points at.
export function toMarkdown(doc) {
  const writer = new Writer();
  let out = writer.blocks(doc?.content || []);
  if (writer.footnotes.length) out += `${out ? '\n\n' : ''}${writer.footnotes.map((text, i) => `[^${i + 1}]: ${text}`).join('\n')}`;
  return out ? `${out}\n` : '';
}
