// The what-you-see editor for a Write document, in the viewer page (open.js loads this when Edit
// is pressed). It is Tiptap, the editor Silicon Write itself is built on (web/vendor/tiptap), with
// the same nodes and marks under the names Write stores, so a document comes in exactly as Write
// holds it (ProseMirror JSON, from /api/open/doc?as=prosemirror). The bar has Write's own buttons
// in Write's own order (silicon-write web/components/doc/toolbar.tsx), and its shortcuts.
//
// Saving goes through Write's Markdown route, as before: write-md.js writes the document the way
// Write would, Write merges it with what others typed since, and the editor takes back whatever
// Write answers. Two things this editor leaves to Write itself: comments, and other people's
// cursors (both need Write's live connection). What someone suggested and nobody accepted yet is
// shown (green for added, red for removed) and saved untouched.
//
// This page is Beetle's own, not the stage: the document is built node by node from Write's
// schema, never from its HTML, and the page's policy lets no script in but Beetle's.
import { Editor, Extension, Node, Mark, mergeAttributes, StarterKit, TableKit, TaskList, TaskItem, Image, TextStyle, Color, Highlight, InlineMath, BlockMath, Placeholder } from '/vendor/tiptap/tiptap.min.js';
import { toMarkdown } from './write-md.js';

const enc = encodeURIComponent;
const MAC = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
const keys = (text) => (MAC ? text.replace('Mod', '⌘').replace('Alt', '⌥').replace('Shift', '⇧').replace(/\+/g, '') : text.replace('Mod', 'Ctrl'));

// Write's own palettes (toolbar.tsx).
const TEXT_COLORS = ['#1E1E1C', '#57544D', '#B42318', '#B5531C', '#8F560D', '#2B7148', '#1F5CB1', '#7A4FC4'];
const HIGHLIGHTS = ['#FFF1A8', '#FDE2C8', '#FAD4D0', '#D7F0DC', '#D4E6FB', '#E8DDF7'];
const STYLES = [
  { word: 'Text', icon: 'text-t', is: (e) => e.isActive('paragraph') && !e.isActive('blockquote'), run: (c) => c.setParagraph() },
  { word: 'Heading 1', icon: 'text-h-one', is: (e) => e.isActive('heading', { level: 1 }), run: (c) => c.setHeading({ level: 1 }) },
  { word: 'Heading 2', icon: 'text-h-two', is: (e) => e.isActive('heading', { level: 2 }), run: (c) => c.setHeading({ level: 2 }) },
  { word: 'Heading 3', icon: 'text-h-three', is: (e) => e.isActive('heading', { level: 3 }), run: (c) => c.setHeading({ level: 3 }) },
  { word: 'Quote', icon: 'quotes', is: (e) => e.isActive('blockquote'), run: (c) => c.toggleBlockquote() },
  { word: 'Code', icon: 'code-block', is: (e) => e.isActive('codeBlock'), run: (c) => c.toggleCodeBlock() },
];
const PICTURES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];

function once(tag, attrs) {
  return new Promise((ok, no) => {
    const n = Object.assign(document.createElement(tag), attrs);
    n.onload = ok;
    n.onerror = () => no(new Error('A part of the editor did not load.'));
    document.head.append(n);
  });
}
let partsReady = null;
// The editor's own sheet of styles, and KaTeX for maths (the page already allows both).
const parts = () => (partsReady ||= Promise.all([
  once('link', { rel: 'stylesheet', href: '/open/write-edit.css' }),
  once('link', { rel: 'stylesheet', href: '/vendor/katex/katex.min.css' }).catch(() => {}),
  window.katex ? null : once('script', { src: '/vendor/katex/katex.min.js' }).catch(() => {}),
]).catch((e) => { partsReady = null; throw e; }));

// ---------- Write's schema: what its own editor adds to Tiptap's (schema.ts, formatting.ts, nodes.tsx) ----------
const Subscript = Mark.create({ name: 'subscript', excludes: 'superscript', parseHTML: () => [{ tag: 'sub' }], renderHTML: ({ HTMLAttributes }) => ['sub', HTMLAttributes, 0] });
const Superscript = Mark.create({ name: 'superscript', excludes: 'subscript', parseHTML: () => [{ tag: 'sup:not([data-footnote])' }], renderHTML: ({ HTMLAttributes }) => ['sup', HTMLAttributes, 0] });
const FileFormatting = Extension.create({
  name: 'fileFormatting',
  addGlobalAttributes() {
    return [
      { types: ['link'], attributes: { title: { default: null, parseHTML: (el) => el.getAttribute('title') } } },
      { types: ['tableCell', 'tableHeader'], attributes: { textAlign: { default: null, parseHTML: (el) => el.style.textAlign || el.getAttribute('align') || null, renderHTML: (a) => (['left', 'center', 'right', 'justify'].includes(a.textAlign) ? { style: `text-align: ${a.textAlign}` } : {}) } } },
    ];
  },
});
// What someone suggested and nobody decided yet: kept as it is, and shown.
const suggestionAttrs = () => ({
  id: { default: null, parseHTML: (el) => el.getAttribute('data-suggestion'), renderHTML: (a) => (a.id ? { 'data-suggestion': a.id } : {}) },
  author: { default: null, parseHTML: (el) => el.getAttribute('data-author'), renderHTML: (a) => (a.author ? { 'data-author': a.author } : {}) },
});
const SuggestionInsert = Mark.create({ name: 'suggestionInsert', inclusive: false, addAttributes: suggestionAttrs, parseHTML: () => [{ tag: 'ins[data-suggestion]' }], renderHTML: ({ HTMLAttributes }) => ['ins', mergeAttributes(HTMLAttributes, { class: 'suggest-insert' }), 0] });
const SuggestionDelete = Mark.create({ name: 'suggestionDelete', inclusive: false, addAttributes: suggestionAttrs, parseHTML: () => [{ tag: 'del[data-suggestion]' }], renderHTML: ({ HTMLAttributes }) => ['del', mergeAttributes(HTMLAttributes, { class: 'suggest-delete' }), 0] });
const SUGGESTED = ['paragraph', 'heading', 'bulletList', 'orderedList', 'listItem', 'taskList', 'taskItem', 'blockquote', 'codeBlock', 'horizontalRule', 'image', 'table', 'tableRow', 'tableHeader', 'tableCell', 'blockMath', 'tableOfContents', 'hardBreak', 'inlineMath', 'footnote', 'docLink', 'inlineImage'];
const SuggestionNodes = Extension.create({
  name: 'suggestionNodes',
  addGlobalAttributes() {
    return [{ types: SUGGESTED, attributes: { suggestion: { default: null, parseHTML: () => null, renderHTML: (a) => (a.suggestion?.kind ? { 'data-suggested': String(a.suggestion.kind) } : {}) } } }];
  },
});
const DocLink = Node.create({
  name: 'docLink', group: 'inline', inline: true, atom: true,
  addAttributes() {
    return {
      title: { default: '', parseHTML: (el) => el.getAttribute('data-title') ?? '', renderHTML: (a) => ({ 'data-title': a.title }) },
      alias: { default: null, parseHTML: (el) => el.getAttribute('data-alias'), renderHTML: (a) => (a.alias ? { 'data-alias': a.alias } : {}) },
    };
  },
  parseHTML: () => [{ tag: 'span[data-doc-link]' }],
  renderHTML: ({ node, HTMLAttributes }) => ['span', mergeAttributes(HTMLAttributes, { 'data-doc-link': '' }), String(node.attrs.alias || node.attrs.title)],
});

// ---------- the editor ----------
// `link`: the document's address. `d`: what /api/open/doc gave (title, seq, markdown, can).
// `pm`: { seq, doc } from /api/open/doc?as=prosemirror. `kit`: the page's own small tools
// (open.js). `onState()` is called when "has unsaved changes" or "is saving" flips.
// `readOnly`: the same document, drawn the same way, only to read (no bar, nothing changes).
// Answers { node, dirty(), saving(), save(), focus(), destroy() }.
export async function startEditor({ link, d, pm, kit, onState = () => {}, readOnly = false }) {
  const { el, ic, menu, sheet, toast, api, assetUrl, bare } = kit;
  await parts();

  const low = bare || (matchMedia('(pointer: coarse)').matches && innerWidth < 720);       // a phone: the bar sits over the keyboard
  const mount = el('div', { class: 'we-mount' });
  const title = el('input', { class: 'we-title', type: 'text', value: d.title === 'Untitled' ? '' : d.title, placeholder: 'Untitled', 'aria-label': 'Title', maxlength: '300', autocomplete: 'off', spellcheck: 'true' });
  const page = el('div', { class: 'we-page' }, readOnly ? null : title, mount);
  const scroller = el('div', { class: 'we-scroll' }, page);
  const bar = el('div', { class: 'we-bar', role: 'toolbar', 'aria-label': 'Formatting' });
  const node = el('div', { class: `we${low ? ' we-low' : ''}${readOnly ? ' we-read' : ''}` }, readOnly ? scroller : low ? [scroller, bar] : [bar, scroller]);
  let editor = null;
  let changes = 0;                           // counts changes, to know whether a save is still the latest
  let savedAt = 0;                           // `changes` when the document was last the same as Write's
  let saving = null;
  let ready = false;
  const draftKey = `beetle-write-draft ${link}`;
  const dirty = () => changes !== savedAt || (title.value.trim() || 'Untitled') !== (d.title || 'Untitled');
  let wasDirty = false;
  const state = () => { const now = dirty(); if (now !== wasDirty) { wasDirty = now; onState(); } };

  // ----- pictures: Write keeps them; Beetle shows them through its own route, as the carbon -----
  const shownAt = (src) => {
    const kept = /\/(?:v1\/)?assets\/(a_[A-Za-z0-9_-]{4,80})(?:[?#].*)?$/.exec(String(src || ''));
    if (kept) return assetUrl(link, `asset:${kept[1]}`);
    return /^data:image\/(png|jpeg|gif|webp);base64,/i.test(String(src || '')) ? src : '';
  };
  const pictureView = (inline) => ({ node: n }) => {
    const dom = el(inline ? 'span' : 'figure', { class: `we-pic${inline ? ' inline' : ''}` });
    const src = shownAt(n.attrs.src);
    const nothing = () => {
      let host = '';
      try { host = new URL(n.attrs.src).host; } catch { /* no address worth showing */ }
      dom.replaceChildren(el('span', { class: 'we-pic-none' }, ic('image'), n.attrs.alt || host || 'Picture'));
    };
    if (!src) nothing();
    else dom.append(el('img', { src, alt: n.attrs.alt || '', title: n.attrs.title || null, draggable: 'false', onerror: nothing }));
    return { dom };
  };
  const Picture = Image.extend({ addNodeView() { return pictureView(false); } }).configure({ inline: false, allowBase64: false });
  const InlineImage = Image.extend({
    name: 'inlineImage',
    addCommands() { return {}; },             // setImage belongs to the picture on a line of its own
    addAttributes() { return { ...this.parent?.(), link: { default: null, rendered: false }, linkTitle: { default: null, rendered: false } }; },
    parseHTML: () => [{ tag: 'img[data-inline-image][src]' }],
    renderHTML({ HTMLAttributes }) { return ['img', mergeAttributes(HTMLAttributes, { 'data-inline-image': '' })]; },
    addNodeView() { return pictureView(true); },
  }).configure({ inline: true, allowBase64: false });

  // ----- a note at the foot, and the table of contents -----
  const ask = (heading, value, { hint = '', mono = false, rows = 3 } = {}) => new Promise((done) => {
    const area = el('textarea', { class: `op-input we-ask${mono ? ' mono' : ''}`, rows: String(rows), placeholder: hint, 'aria-label': heading, spellcheck: mono ? 'false' : 'true' });
    area.value = value || '';
    let answer = null;
    const ok = () => { answer = area.value; s.shut(); };
    area.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey || !mono && !e.shiftKey)) { e.preventDefault(); ok(); } e.stopPropagation(); if (e.key === 'Escape') s.shut(); });
    const box = el('div', { class: 'we-ask-box' }, area, el('div', { class: 'we-ask-row' }, kit.textBtn('Done', ok, 'primary')));
    const s = sheet(heading, box);
    const back = document.querySelector('.op-sheet-back');
    new MutationObserver((_, o) => { if (!back.isConnected) { o.disconnect(); done(answer); } }).observe(document.body, { childList: true });
    // After the editor's own focus (it takes it back a frame after a command) has come and gone.
    area.focus();
    setTimeout(() => { if (area.isConnected) { area.focus(); area.select(); } }, 80);
  });
  const Footnote = Node.create({
    name: 'footnote', group: 'inline', inline: true, atom: true,
    addAttributes() { return { content: { default: '', parseHTML: (e) => e.getAttribute('data-content') ?? '', renderHTML: (a) => ({ 'data-content': a.content }) } }; },
    parseHTML: () => [{ tag: 'sup[data-footnote]' }],
    renderHTML: ({ HTMLAttributes }) => ['sup', mergeAttributes(HTMLAttributes, { 'data-footnote': '' })],
    addNodeView() {
      return ({ node: n, getPos }) => {
        const dom = el('sup', { class: 'we-note', 'data-footnote': '', title: n.attrs.content || 'An empty note', role: 'button', 'aria-label': `Note: ${n.attrs.content || 'empty'}` });
        dom.addEventListener('click', () => editNote(getPos()));
        return { dom };
      };
    },
  });
  async function editNote(pos) {
    const at = editor.state.doc.nodeAt(pos);
    if (at?.type.name !== 'footnote') return;
    if (!editor.isEditable) { sheet('Note', el('p', { class: 'op-pad' }, at.attrs.content || 'An empty note.')); return; }
    const text = await ask('Note', at.attrs.content, { hint: 'What the note says', rows: 3 });
    if (text === null || editor.isDestroyed) return;
    editor.chain().focus().command(({ tr }) => { tr.setNodeMarkup(pos, undefined, { ...at.attrs, content: text.trim() }); return true; }).run();
  }
  const tocs = new Set();
  const fillToc = (dom) => {
    const heads = [];
    editor?.state.doc.descendants((n, pos) => { if (n.type.name === 'heading' && n.textContent.trim()) heads.push({ n, pos }); return n.type.name !== 'heading'; });
    const goTo = (pos) => () => editor.view.nodeDOM(pos)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    dom.replaceChildren(el('strong', {}, 'Contents'), heads.length ? el('ul', {}, heads.map((h) => el('li', { class: `l${Math.min(3, h.n.attrs.level)}`, onclick: goTo(h.pos) }, h.n.textContent))) : el('span', { class: 'we-toc-none' }, readOnly ? 'No headings yet.' : 'Headings you add are listed here.'));
  };
  const TableOfContents = Node.create({
    name: 'tableOfContents', group: 'block', atom: true,
    parseHTML: () => [{ tag: 'div[data-toc]' }],
    renderHTML: ({ HTMLAttributes }) => ['div', mergeAttributes(HTMLAttributes, { 'data-toc': '' })],
    addNodeView() {
      return () => {
        const dom = el('div', { class: 'we-toc', 'data-toc': '', contenteditable: 'false' });
        tocs.add(dom);
        queueMicrotask(() => fillToc(dom));
        return { dom, destroy: () => tocs.delete(dom) };
      };
    },
  });
  async function editMath(n, pos, block) {
    if (!editor.isEditable) return;
    const latex = await ask(block ? 'Maths' : 'Maths in the line', n.attrs.latex, { hint: 'LaTeX, like E = mc^2', mono: true, rows: block ? 4 : 2 });
    if (latex === null || editor.isDestroyed) return;
    if (!latex.trim()) editor.chain().focus().command(({ tr }) => { tr.delete(pos, pos + n.nodeSize); return true; }).run();
    else if (block) editor.chain().focus().updateBlockMath({ latex: latex.trim(), pos }).run();
    else editor.chain().focus().updateInlineMath({ latex: latex.trim(), pos }).run();
  }

  // ----- things that float over the page: a small box by a button -----
  let popped = null;
  const unpop = () => { popped?.remove(); popped = null; };
  function pop(anchor, content, cls = '') {
    unpop();
    document.querySelector('.op-menu')?.remove();
    const box = el('div', { class: `we-pop ${cls}`.trim() }, content);
    box.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape') { unpop(); editor.commands.focus(); } });
    document.body.append(box);
    popped = box;
    const r = anchor.getBoundingClientRect();
    const top = low ? r.top - box.offsetHeight - 6 : r.bottom + 6;
    box.style.top = `${Math.max(8, Math.min(top, innerHeight - box.offsetHeight - 8))}px`;
    box.style.left = `${Math.max(8, Math.min(r.left, innerWidth - box.offsetWidth - 8))}px`;
    const shut = (e) => {
      if (e.type !== 'blur' && box.contains(e.target)) return;
      if (popped === box) unpop();
      document.removeEventListener('pointerdown', shut, true);
      window.removeEventListener('blur', shut);
    };
    document.addEventListener('pointerdown', shut, true);
    window.addEventListener('blur', shut);
    return box;
  }
  const chain = () => editor.chain().focus();
  // A block to add (a table, a picture, maths): inside code nothing else can stand, so it goes
  // into a new line under the code.
  const block = () => {
    const { $from } = editor.state.selection;
    if (!$from.parent.type.spec.code) return chain();
    const after = $from.after();
    return chain().insertContentAt(after, { type: 'paragraph' }).setTextSelection(after + 1);
  };

  function linkBox(anchor) {
    const had = editor.getAttributes('link').href || '';
    const input = el('input', { class: 'op-input', type: 'url', inputmode: 'url', placeholder: 'Paste or type a link', 'aria-label': 'Link', autocapitalize: 'off', spellcheck: 'false' });
    input.value = had;
    const apply = () => {
      let href = input.value.trim();
      if (!href) return remove();
      if (!/^[a-z][a-z0-9+.-]*:/i.test(href)) href = `https://${href}`;
      if (!/^(https?:|mailto:|tel:)/i.test(href)) { toast('That is not a link Write keeps.'); return undefined; }
      unpop();
      if (editor.state.selection.empty && !had) return chain().insertContent({ type: 'text', text: href, marks: [{ type: 'link', attrs: { href } }] }).run();
      return chain().extendMarkRange('link').setLink({ href }).run();
    };
    const remove = () => { unpop(); chain().extendMarkRange('link').unsetLink().run(); };
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); apply(); } });
    pop(anchor, [input, el('div', { class: 'we-pop-row' }, had ? kit.textBtn('Remove', remove) : null, kit.textBtn('Apply', apply, 'primary'))], 'we-link');
    input.focus();
    input.select();
  }
  function swatches(anchor, colors, at, set, clear, clearWord) {
    pop(anchor, [
      el('div', { class: 'we-swatches' }, colors.map((c) => el('button', { type: 'button', class: 'we-swatch', title: c, 'aria-label': c, 'aria-pressed': String(String(at || '').toLowerCase() === c.toLowerCase()), style: `background:${c}`, onclick: () => { unpop(); set(c); } }))),
      el('button', { type: 'button', class: 'op-menu-item', onclick: () => { unpop(); clear(); } }, ic('prohibit'), clearWord),
    ], 'we-colors');
  }
  async function addPictures(files) {
    for (const file of [...files].slice(0, 6)) {
      if (!PICTURES.includes(file.type)) { toast('Only PNG, JPEG, GIF and WebP pictures can be added from here.'); continue; }
      if (file.size > 10e6) { toast('That picture is too large (10 MB at most).'); continue; }
      node.classList.add('busy');
      try {
        const res = await fetch(`/api/open/doc/picture?u=${enc(link)}`, { method: 'POST', headers: { 'Content-Type': file.type }, body: file, credentials: 'same-origin' });
        const got = await res.json().catch(() => null);
        if (!res.ok || !got?.url) throw new Error(got?.error?.message || 'The picture couldn’t be added.');
        if (!editor.isDestroyed) block().setImage({ src: got.url, alt: file.name.replace(/\.[a-z0-9]+$/i, '') }).run();
      } catch (e) { toast(e.message || 'The picture couldn’t be added.'); } finally { node.classList.remove('busy'); }
    }
  }
  const chooser = el('input', { type: 'file', accept: PICTURES.join(','), hidden: true, onchange: () => { addPictures(chooser.files); chooser.value = ''; } });
  node.append(chooser);

  const INSERTS = [
    { word: 'Table', icon: 'table', keys: ['grid', 'rows'], run: () => block().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run() },
    { word: 'Image', icon: 'image', keys: ['picture', 'photo'], run: () => chooser.click() },
    { word: 'Divider', icon: 'minus', keys: ['rule', 'hr', 'line'], run: () => block().setHorizontalRule().run() },
    { word: 'Maths block', icon: 'sigma', keys: ['latex', 'equation', 'formula', 'maths'], run: () => block().insertContent({ type: 'blockMath', attrs: { latex: 'E = mc^2' } }).run() },
    { word: 'Inline maths', icon: 'function', keys: ['latex'], run: () => chain().insertContent({ type: 'inlineMath', attrs: { latex: 'x^2' } }).run() },
    { word: 'Footnote', icon: 'asterisk', keys: ['note', 'reference'], run: () => { chain().insertContent({ type: 'footnote', attrs: { content: '' } }).run(); editNote(editor.state.selection.from - 1); } },
    { word: 'Table of contents', icon: 'tree-structure', keys: ['toc', 'outline'], run: () => block().insertContent({ type: 'tableOfContents' }).run() },
  ];
  const TABLE = [
    { word: 'Add a row below', icon: 'rows', run: (c) => c.addRowAfter() },
    { word: 'Add a row above', icon: 'rows', run: (c) => c.addRowBefore() },
    { word: 'Add a column right', icon: 'columns', run: (c) => c.addColumnAfter() },
    { word: 'Add a column left', icon: 'columns', run: (c) => c.addColumnBefore() },
    { word: 'Merge or split cells', icon: 'arrows-merge', run: (c) => c.mergeOrSplit() },
    { word: 'Header row on or off', icon: 'table', run: (c) => c.toggleHeaderRow() },
    { word: 'Delete row', icon: 'trash', run: (c) => c.deleteRow() },
    { word: 'Delete column', icon: 'trash', run: (c) => c.deleteColumn() },
    { word: 'Delete table', icon: 'trash', run: (c) => c.deleteTable() },
  ];

  // ----- "/" at the start of a line: the blocks, to pick from -----
  const BLOCKS = [
    ...STYLES.slice(0, 4).map((s) => ({ word: s.word, icon: s.icon, keys: [], run: () => s.run(chain()).run() })),
    { word: 'Bulleted list', icon: 'list-bullets', keys: ['ul', 'bullets'], run: () => chain().toggleBulletList().run() },
    { word: 'Numbered list', icon: 'list-numbers', keys: ['ol', 'numbers'], run: () => chain().toggleOrderedList().run() },
    { word: 'Checklist', icon: 'list-checks', keys: ['todo', 'task'], run: () => chain().toggleTaskList().run() },
    { word: 'Quote', icon: 'quotes', keys: ['blockquote'], run: () => chain().toggleBlockquote().run() },
    { word: 'Code', icon: 'code-block', keys: ['snippet'], run: () => chain().toggleCodeBlock().run() },
    ...INSERTS.filter((i) => i.word !== 'Inline maths'),
  ];
  let slash = null;                          // { box, items, at, from }
  const unslash = () => { slash?.box.remove(); slash = null; };
  function slashNow() {
    const { selection } = editor.state;
    const $from = selection.$from;
    const before = selection.empty && $from.parent.type.name === 'paragraph' ? $from.parent.textBetween(0, $from.parentOffset, '\n', '￼') : '';
    const m = /^\/([a-z0-9 ]{0,20})$/i.exec(before);
    if (!m || !editor.isFocused) { unslash(); return; }
    const q = m[1].trim().toLowerCase();
    const items = BLOCKS.filter((b) => !q || b.word.toLowerCase().includes(q) || b.keys.some((k) => k.includes(q)));
    if (!items.length) { unslash(); return; }
    const at = Math.min(slash?.at || 0, items.length - 1);
    const pick = (b) => { const from = $from.start(); unslash(); editor.chain().focus().deleteRange({ from, to: editor.state.selection.from }).run(); b.run(); };
    const box = slash?.box || el('div', { class: 'op-menu we-slash', role: 'listbox', 'aria-label': 'Insert' });
    box.replaceChildren(...items.map((b, i) => el('button', { type: 'button', role: 'option', class: 'op-menu-item', 'aria-selected': String(i === at), onpointerdown: (e) => e.preventDefault(), onclick: () => pick(b) }, ic(b.icon), b.word)));
    if (!box.isConnected) document.body.append(box);
    const c = editor.view.coordsAtPos(selection.from);
    const top = c.bottom + 6 + box.offsetHeight > innerHeight - 8 ? c.top - box.offsetHeight - 6 : c.bottom + 6;
    box.style.top = `${Math.max(8, top)}px`;
    box.style.left = `${Math.max(8, Math.min(c.left, innerWidth - box.offsetWidth - 8))}px`;
    box.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
    slash = { box, items, at, pick };
  }
  const slashKey = (e) => {
    if (!slash) return false;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { slash.at = (slash.at + (e.key === 'ArrowDown' ? 1 : slash.items.length - 1)) % slash.items.length; slashNow(); return true; }
    if (e.key === 'Enter' || e.key === 'Tab') { slash.pick(slash.items[slash.at]); return true; }
    if (e.key === 'Escape') { unslash(); return true; }
    return false;
  };

  // ----- the editor itself -----
  const Keys = Extension.create({
    name: 'beetleKeys',
    addKeyboardShortcuts() {
      return {
        'Mod-k': () => { linkBox(tools.link); return true; },
        'Mod-s': () => { save(); return true; },
      };
    },
  });
  editor = new Editor({
    element: mount,
    extensions: [
      StarterKit.configure({ link: { openOnClick: false, autolink: true, defaultProtocol: 'https' } }),
      TableKit.configure({ table: { resizable: false } }),
      TaskList, TaskItem.configure({ nested: true }),
      Picture, InlineImage, FileFormatting, Subscript, Superscript, TextStyle, Color, Highlight.configure({ multicolor: true }),
      InlineMath.configure({ katexOptions: { throwOnError: false }, onClick: (n, pos) => editMath(n, pos, false) }),
      BlockMath.configure({ katexOptions: { throwOnError: false, displayMode: true }, onClick: (n, pos) => editMath(n, pos, true) }),
      SuggestionNodes, SuggestionInsert, SuggestionDelete, Footnote, DocLink, TableOfContents,
      Placeholder.configure({ placeholder: 'Start writing, or type / for blocks' }),
      Keys,
    ],
    content: '',
    editable: !readOnly,
    editorProps: {
      attributes: { class: 'we-prose', spellcheck: 'true', autocorrect: 'off', 'aria-label': 'The document', autocapitalize: 'sentences' },
      handleKeyDown: (_, e) => slashKey(e),
      handlePaste: (_, e) => { const files = [...(e.clipboardData?.files || [])].filter((f) => f.type.startsWith('image/')); if (!files.length) return false; addPictures(files); return true; },
      handleDrop: (_, e) => { const files = [...(e.dataTransfer?.files || [])].filter((f) => f.type.startsWith('image/')); if (!files.length) return false; e.preventDefault(); addPictures(files); return true; },
    },
    onUpdate: () => {
      if (!ready) return;
      changes += 1;
      state();
      draft();
      for (const dom of tocs) fillToc(dom);
    },
    onTransaction: () => { if (ready) { refresh(); slashNow(); } },
    onBlur: () => setTimeout(() => { if (!editor.isDestroyed && !editor.isFocused) unslash(); }, 150),
  });

  // The document as Write holds it. One the schema doesn't know is refused whole (the caller
  // falls back to editing the Markdown), never opened with a part quietly missing.
  const load = (json) => {
    const made = editor.schema.nodeFromJSON(json);
    made.check();
    editor.commands.setContent(json, { emitUpdate: false });
  };
  let fromDraft = false;
  try {
    let kept = null;
    try { kept = JSON.parse(sessionStorage.getItem(draftKey) || 'null'); } catch { /* no draft */ }
    editor.schema.nodeFromJSON(pm.doc).check();       // also when a draft is shown in its place
    if (!readOnly && kept?.seq === d.seq && kept.doc?.type === 'doc') { try { load(kept.doc); fromDraft = true; } catch { /* the draft is from another version of the editor */ } }
    if (!fromDraft) load(pm.doc);
  } catch (e) {
    editor.destroy();
    throw new Error('This document has something Beetle’s editor doesn’t know.');
  }
  // What Write gave, written back, should be Write's own Markdown. When it isn't, the document
  // has something this editor can't keep exactly: saving asks first.
  const faithful = toMarkdown(pm.doc) === d.markdown;
  let agreed = faithful;
  if (fromDraft) { changes = 1; toast('Your unsaved changes are back.'); }
  let draftTimer = 0;
  function draft() {
    clearTimeout(draftTimer);
    draftTimer = setTimeout(() => { try { sessionStorage.setItem(draftKey, JSON.stringify({ seq: d.seq, doc: editor.getJSON() })); } catch { /* too large to keep: nothing kept */ } }, 600);
  }
  const undraft = () => { clearTimeout(draftTimer); try { sessionStorage.removeItem(draftKey); } catch { /* nothing kept */ } };

  // ----- the bar: Write's buttons, in Write's order -----
  const tools = {};
  const all = [];
  const hold = (e) => e.preventDefault();    // a press on the bar must not take the caret out of the text
  function tool(name, icon, label, run, { on = null, can = null, shortcut = '' } = {}) {
    const b = el('button', { type: 'button', class: 'we-tool', title: shortcut ? `${label} (${keys(shortcut)})` : label, 'aria-label': label, onpointerdown: hold, onmousedown: hold, onclick: () => run(b) }, ic(icon));
    b.sync = () => { if (on) b.setAttribute('aria-pressed', String(!!on())); if (can) b.disabled = !can(); };
    tools[name] = b;
    all.push(b);
    return b;
  }
  const sep = () => el('span', { class: 'we-sep', 'aria-hidden': 'true' });
  const drop = (name, icon, label, open) => {
    const word = el('span', { class: 'we-drop-word' }, label);
    const b = el('button', { type: 'button', class: 'we-tool we-drop', 'aria-label': label, 'aria-haspopup': 'menu', onpointerdown: hold, onmousedown: hold, onclick: () => open(b) }, icon ? ic(icon) : null, word, ic('caret-down'));
    b.word = word;
    tools[name] = b;
    all.push(b);
    return b;
  };
  const is = (name, attrs) => () => editor.isActive(name, attrs);
  const styleDrop = drop('style', '', 'Text', (b) => menu(b, STYLES.map((s) => ({ icon: s.icon, label: s.word, run: () => s.run(chain()).run() }))));
  styleDrop.sync = () => { styleDrop.word.textContent = (STYLES.slice().reverse().find((s) => s.is(editor)) || STYLES[0]).word; };
  const tableDrop = drop('table', 'table', 'Table', (b) => menu(b, TABLE.map((t) => ({ icon: t.icon, label: t.word, run: () => t.run(chain()).run() }))));
  tableDrop.sync = () => { tableDrop.hidden = !editor.isActive('table'); tableSep.hidden = tableDrop.hidden; };
  const tableSep = sep();
  bar.append(
    tool('undo', 'arrow-u-up-left', 'Undo', () => chain().undo().run(), { can: () => editor.can().undo(), shortcut: 'Mod+Z' }),
    tool('redo', 'arrow-u-up-right', 'Redo', () => chain().redo().run(), { can: () => editor.can().redo(), shortcut: 'Mod+Shift+Z' }),
    sep(), styleDrop, sep(),
    tool('bold', 'text-b', 'Bold', () => chain().toggleBold().run(), { on: is('bold'), shortcut: 'Mod+B' }),
    tool('italic', 'text-italic', 'Italic', () => chain().toggleItalic().run(), { on: is('italic'), shortcut: 'Mod+I' }),
    tool('underline', 'text-underline', 'Underline', () => chain().toggleUnderline().run(), { on: is('underline'), shortcut: 'Mod+U' }),
    tool('strike', 'text-strikethrough', 'Strikethrough', () => chain().toggleStrike().run(), { on: is('strike') }),
    tool('code', 'code', 'Code', () => chain().toggleCode().run(), { on: is('code') }),
    tool('color', 'text-a-underline', 'Text colour', (b) => swatches(b, TEXT_COLORS, editor.getAttributes('textStyle').color, (c) => chain().setColor(c).run(), () => chain().unsetColor().run(), 'Default'), { on: () => !!editor.getAttributes('textStyle').color }),
    tool('highlight', 'highlighter', 'Highlight', (b) => swatches(b, HIGHLIGHTS, editor.getAttributes('highlight').color, (c) => chain().setHighlight({ color: c }).run(), () => chain().unsetHighlight().run(), 'None'), { on: is('highlight') }),
    tool('link', 'link', 'Link', (b) => linkBox(b), { on: is('link'), shortcut: 'Mod+K' }),
    sep(),
    tool('bullets', 'list-bullets', 'Bulleted list', () => chain().toggleBulletList().run(), { on: is('bulletList') }),
    tool('numbers', 'list-numbers', 'Numbered list', () => chain().toggleOrderedList().run(), { on: is('orderedList') }),
    tool('checks', 'list-checks', 'Checklist', () => chain().toggleTaskList().run(), { on: is('taskList') }),
    tool('quote', 'quotes', 'Quote', () => chain().toggleBlockquote().run(), { on: is('blockquote') }),
    sep(),
    drop('insert', 'plus', 'Insert', (b) => menu(b, INSERTS.map((i) => ({ icon: i.icon, label: i.word, run: i.run })))),
    tableSep, tableDrop,
  );
  let refreshing = 0;
  function refresh() {
    if (refreshing) return;
    refreshing = requestAnimationFrame(() => { refreshing = 0; if (!editor.isDestroyed) for (const b of all) b.sync?.(); });
  }

  // ----- saving -----
  const confirmUnsure = () => new Promise((done) => {
    let answer = false;
    const s = sheet('Save from Beetle?', el('div', { class: 'we-ask-box' },
      el('p', { class: 'op-dim' }, 'This document has something only Write can edit. Saving from here may change how that part reads.'),
      el('div', { class: 'we-ask-row' }, kit.textBtn('Open in Write', () => { s.shut(); kit.external(link); }, '', 'arrow-square-out'), kit.textBtn('Save anyway', () => { answer = true; s.shut(); }, 'primary'))));
    const back = document.querySelector('.op-sheet-back');
    new MutationObserver((_, o) => { if (!back.isConnected) { o.disconnect(); done(answer); } }).observe(document.body, { childList: true });
  });
  async function saveNow() {
    if (!agreed) { agreed = await confirmUnsure(); if (!agreed) return false; }
    const name = title.value.trim();
    if (name && name !== d.title) {
      const got = await api('/api/open/doc', { method: 'POST', body: { u: link, title: name } });
      d.title = got.title || name;
    }
    const at = changes;
    if (at === savedAt) return true;
    const markdown = toMarkdown(editor.getJSON());
    const got = await api('/api/open/doc', { method: 'POST', body: { u: link, markdown, seq: d.seq } });
    d.markdown = got.markdown;
    d.seq = got.seq;
    let said = got.suggested ? 'Saved as a suggestion' : got.conflicts ? 'Saved. Some changes clashed with someone else’s and were kept as suggestions.' : 'Saved';
    // Write merged it with what others typed meanwhile, or keeps a part another way: take what
    // Write now holds, unless more was typed here while it saved.
    if (got.markdown !== markdown && changes === at && !editor.isDestroyed) {
      try {
        const now = await api(`/api/open/doc?u=${enc(link)}&as=prosemirror&seq=${enc(got.seq)}`);
        if (changes === at && !editor.isDestroyed) {
          const { from } = editor.state.selection;
          ready = false;
          load(now.doc);
          editor.commands.setTextSelection(Math.min(from, editor.state.doc.content.size));
          ready = true;
          if (!got.suggested && !got.conflicts) said = 'Saved, with what others changed';
        }
      } catch { /* what is on the page is still what was typed */ }
    }
    if (changes === at) { savedAt = at; undraft(); } else draft();
    toast(said);
    return true;
  }
  function save() {
    if (saving) return saving;
    if (!dirty()) return Promise.resolve(true);
    saving = saveNow().catch((e) => { toast(e.message || 'That didn’t save.'); return false; }).finally(() => { saving = null; wasDirty = dirty(); onState(); });
    onState();
    return saving;
  }

  // ----- the page around it -----
  title.addEventListener('input', state);
  title.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === 'ArrowDown') { e.preventDefault(); editor.commands.focus('start'); } });
  // A press below the last line puts the caret at the end.
  scroller.addEventListener('pointerdown', (e) => { if (!readOnly && (e.target === scroller || e.target === page)) { e.preventDefault(); editor.commands.focus('end'); } });
  // A link in the text: followed when reading; while editing, with ⌘ or Ctrl held (a plain press puts the caret there).
  mount.addEventListener('click', (e) => {
    const a = e.target.closest?.('a[href]');
    if (!a) return;
    e.preventDefault();
    if (readOnly || e.metaKey || e.ctrlKey) kit.follow(a.getAttribute('href'));
  });
  // Keys typed here are the document's: Escape must not close the window around it.
  node.addEventListener('keydown', (e) => { if (e.key === 'Escape') e.stopPropagation(); if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') { e.preventDefault(); save(); } });
  // The keyboard of a phone covers the bottom of the page: the bar stays on top of it.
  const vv = window.visualViewport;
  const fit = () => { node.style.bottom = `${Math.max(0, Math.round(innerHeight - vv.height - vv.offsetTop))}px`; };
  if (vv) { vv.addEventListener('resize', fit); vv.addEventListener('scroll', fit); fit(); }
  const leaving = (e) => { if (dirty()) { e.preventDefault(); e.returnValue = ''; } };
  window.addEventListener('beforeunload', leaving);

  ready = true;
  refresh();
  wasDirty = dirty();
  return {
    node,
    dirty,
    saving: () => !!saving,
    save,
    focus: () => editor.commands.focus('start'),
    discard: undraft,
    destroy() {
      unpop();
      unslash();
      clearTimeout(draftTimer);
      window.removeEventListener('beforeunload', leaving);
      if (vv) { vv.removeEventListener('resize', fit); vv.removeEventListener('scroll', fit); }
      if (!editor.isDestroyed) editor.destroy();
    },
  };
}
