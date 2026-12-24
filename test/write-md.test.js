// A Write document as Markdown, the way Write itself writes it (web/open/write-md.js): Beetle's
// editor saves through Write's Markdown route, so what it sends must read back in Write as the
// same document, and a part nobody touched must be written exactly as Write had it.
// test/standins/write-doc.js is the way in (Markdown to the editor's document).
//   node --test test/write-md.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { toMarkdown, escapeText } from '../web/open/write-md.js';
import { fromMarkdown, pageOf } from './standins/write-doc.js';

// Everything Write's Markdown can say, written the way Write writes it.
const RICH = `# Field notes

Opening with **bold**, *italic*, ***both***, ~~struck~~, \`code\`, <u>underline</u>, <mark>highlight</mark>, <mark style="background-color: #FFF1A8">yellow</mark>, <span style="color: #B42318">red</span> and a [link](https://example.com/a?b=1).\\
After a hard break, <u>**bold underline**</u> and [<u>an underlined link</u>](https://example.com/u "With a title").

## A heading with<br>a break

- One
- Two
  - Two, deeper
    1. Numbered inside
    2. Again
- Three

3. Third
4. Fourth
   - a bullet under it

- [ ] To do
- [x] Done
  - [ ] Under it

> Quoted, with **bold**.
>
> A second paragraph.
>
> > Quoted again.

\`\`\`js
const ready = true;
\`\`\`

\`\`\`\`markdown
\`\`\`js
let fenced = true;
\`\`\`
\`\`\`\`

\`\`\`
plain
\`\`\`

| Name | Value |
| :--- | ---: |
| a \\| b | 1 |
| c | **2**<br>two |

<table>
<tr>
<th colspan="2">

Across both

</th>
</tr>
<tr>
<td rowspan="2">

North

</td>
<td>

- a list in a cell
- its second line

</td>
</tr>
<tr>
<td>
</td>
</tr>
</table>

![A picture](https://write.teamofsilicons.com/assets/a_0123456789abcdef "Its title")

Maths in a line, $E = mc^2$, and on its own:

$$
\\int_0^1 x^2 \\, dx
$$

See [[Another doc]] and [[Another doc|by another name]].

[[_TOC_]]

\\# Not a heading, 5 \\* 3, a_b, \\_lead, \\[x\\], \\<tag>, \\\`tick\\\` and \\&amp; stays; costs $5, not \\$x.

A note[^1] and one more[^2].

---

The end.

[^1]: The first note.
[^2]: The second, with *emphasis*.
`;

test('everything Write’s Markdown can say comes back exactly as Write writes it', () => {
  const doc = fromMarkdown(RICH);
  assert.equal(toMarkdown(doc), RICH);
  // …and it was read as what it is, not as text that happens to print the same.
  const kinds = doc.content.map((n) => n.type);
  for (const kind of ['heading', 'paragraph', 'bulletList', 'orderedList', 'taskList', 'blockquote', 'codeBlock', 'table', 'image', 'blockMath', 'tableOfContents', 'horizontalRule']) assert.ok(kinds.includes(kind), kind);
  const inline = JSON.stringify(doc);
  for (const name of ['"bold"', '"italic"', '"strike"', '"code"', '"underline"', '"highlight"', '"textStyle"', '"link"', '"hardBreak"', '"inlineMath"', '"footnote"', '"docLink"']) assert.ok(inline.includes(name), name);
  assert.equal(doc.content.filter((n) => n.type === 'orderedList')[0].attrs.start, 3);
});

const p = (...content) => ({ type: 'paragraph', content });
const t = (text, ...marks) => ({ type: 'text', text, ...(marks.length ? { marks: marks.map((m) => (typeof m === 'string' ? { type: m } : m)) } : {}) });
const md = (...blocks) => toMarkdown({ type: 'doc', content: blocks });

test('text that Markdown would read as something else is escaped, and nothing more', () => {
  assert.equal(escapeText('1. not a list', true, false), '1\\. not a list');
  assert.equal(escapeText('in 2026. Then', false, false), 'in 2026. Then');
  assert.equal(escapeText('- dash, + plus, > more', true, false), '\\- dash, + plus, > more');
  assert.equal(escapeText('snake_case and _lead_', false, false), 'snake_case and \\_lead\\_');
  assert.equal(escapeText('a | b', false, true), 'a \\| b');
  assert.equal(escapeText('a | b', false, false), 'a | b');
  assert.equal(escapeText('&amp; & co, $5 and $x', false, false), '\\&amp; & co, $5 and \\$x');
  assert.equal(md(p(t('[[_TOC_]]'))), '\\[\\[\\_TOC\\_\\]\\]\n');
  assert.equal(md({ type: 'heading', attrs: { level: 2 }, content: [t('C#')] }), '## C\\#\n');
  assert.equal(md({ type: 'heading', attrs: { level: 3 } }), '###\n');
});

test('emphasis Markdown would not read back is written as tags', () => {
  // A mark that ends on a space, or meets a letter on one side and punctuation on the other.
  assert.equal(md(p(t('bold ', 'bold'), t('then plain'))), '<strong>bold </strong>then plain\n');
  assert.equal(md(p(t('a'), t('(b)', 'italic'), t('c'))), 'a<em>(b)</em>c\n');
  assert.equal(md(p(t('one', 'bold'), t('two', 'italic'))), '<strong>one</strong><em>two</em>\n');
  // The usual case stays plain.
  assert.equal(md(p(t('plain '), t('bold', 'bold'), t(' and '), t('both', 'bold', 'italic'), t('.'))), 'plain **bold** and ***both***.\n');
  assert.equal(md(p(t('a link', { type: 'link', attrs: { href: 'https://example.com/a b' } }))), '[a link](<https://example.com/a b>)\n');
  assert.equal(md(p(t('`tick`', 'code'))), '`` `tick` ``\n');
});

test('lists, tables and code are laid out as Write lays them out', () => {
  const item = (...blocks) => ({ type: 'listItem', content: blocks });
  const list = (...items) => ({ type: 'bulletList', content: items });
  // Two lists of one kind in a row would read back as one: the second takes another bullet.
  assert.equal(md(list(item(p(t('a')))), list(item(p(t('b'))))), '- a\n\n* b\n');
  assert.equal(md({ type: 'orderedList', attrs: { start: 9 }, content: [item(p(t('nine'))), item(p(t('ten')), list(item(p(t('under')))))] }), '9. nine\n10. ten\n    - under\n');
  assert.equal(md({ type: 'taskList', content: [{ type: 'taskItem', attrs: { checked: true }, content: [p(t('done')), p(t('more'))] }, { type: 'taskItem', attrs: { checked: false } }] }), '- [x] done\n\n  more\n- [ ]\n');
  // An empty paragraph has no Markdown form.
  assert.equal(md(p(t('a')), { type: 'paragraph' }, p(t('b'))), 'a\n\nb\n');
  const cell = (type, text, attrs = {}) => ({ type, attrs: { colspan: 1, rowspan: 1, ...attrs }, content: [p(...(text ? [t(text)] : []))] });
  const row = (...cells) => ({ type: 'tableRow', content: cells });
  assert.equal(md({ type: 'table', content: [row(cell('tableHeader', 'A'), cell('tableHeader', 'B', { textAlign: 'center' })), row(cell('tableCell', '1'), cell('tableCell', ''))] }), '| A | B |\n| --- | :---: |\n| 1 |  |\n');
  // No header row, or a cell across two: a table in tags, Markdown inside.
  assert.match(md({ type: 'table', content: [row(cell('tableCell', 'x', { colspan: 2 }))] }), /^<table>\n<tr>\n<td colspan="2">\n\nx\n\n<\/td>\n<\/tr>\n<\/table>\n$/);
  assert.equal(md({ type: 'codeBlock', attrs: { language: null } }), '```\n```\n');
  assert.equal(md({ type: 'blockMath', attrs: { latex: 'x^2' } }, { type: 'image', attrs: { src: 'https://example.com/a.png', alt: 'a [b]', title: null } }), '$$\nx^2\n$$\n\n![a \\[b\\]](https://example.com/a.png)\n');
});

test('what is only suggested is not saved as if it were accepted', () => {
  const pending = (kind) => ({ type: kind === 'insert' ? 'suggestionInsert' : 'suggestionDelete', attrs: { id: 's1', author: 'c:ana' } });
  // An insertion nobody accepted is not there yet; text someone suggested deleting still is.
  assert.equal(md(p(t('Keep '), t('add ', pending('insert')), t('drop', pending('delete')), t('.'))), 'Keep drop.\n');
  assert.equal(md(p(t('all new', pending('insert'))), p(t('old'))), 'old\n');
  assert.equal(md({ type: 'paragraph', attrs: { suggestion: { kind: 'insert', id: 's2', author: 'c:ana' } }, content: [t('a new block')] }, p(t('old'))), 'old\n');
  assert.equal(md({ type: 'paragraph', attrs: { suggestion: { kind: 'delete', id: 's3', author: 'c:ana' } }, content: [t('still here')] }), 'still here\n');
});

test('notes are numbered in the order the text meets them', () => {
  const note = (content) => ({ type: 'footnote', attrs: { content } });
  assert.equal(md(p(t('One'), note('first'), t(' two'), note('second')), p(t('Three'), note('third'))), 'One[^1] two[^2]\n\nThree[^3]\n\n[^1]: first\n[^2]: second\n[^3]: third\n');
  assert.equal(toMarkdown({ type: 'doc' }), '');
});

// The stand-in's "web page" download (what "Beautiful PDF" is made from) holds every part too.
test('the stand-in’s web page export stands on its own, in the shapes Write’s has', () => {
  const page = pageOf('Field <notes>', RICH, (src) => (src.includes('/assets/') ? 'data:image/png;base64,AAAA' : null));
  assert.match(page, /<title>Field &lt;notes&gt;<\/title>/);
  assert.doesNotMatch(page, /<h1[^>]*>Field &lt;notes&gt;/, 'the name is the page’s title, never part of the text');
  for (const part of ['<math display="block"', '<math display="inline"', 'class="footnote-ref"', '<section id="footnotes"', '<ul class="task-list">', '<table>', '<pre class="sourceCode', '<blockquote>'])
    assert.ok(page.includes(part), `the page has ${part}`);
  assert.doesNotMatch(page, /<script/i);
});
