// What a silicon's minds are made of, to read and change: the parts each one reads (its DNA), the text
// files behind them, and genes. The same editor is in a silicon's settings, where a change is saved and
// waits for a restart, in the advanced form of a new one, where it is kept on the form, and on the page
// of what every new silicon starts with (default-dna.js).
// It works on a store: { view(), edit(patch), locked }. view() has { minds, files, genes, added, entry },
// as GET /api/silicons/:h/minds answers; edit({ dna, files, genes }) takes one change and answers when
// view() has it. `words` says "Reset" and the like another way; `role(mind)` adds a line for that mind.
import { api, h, icon, menu, modal, oops, toast, field } from './ui.js';

// What each mind of a Classic silicon does, for people who have never heard the word "isi".
export const MINDS = {
  intuit: ['Talks with you', 'Reads every message and answers. Quick by default.'],
  advisor: ['Thinks things through', 'Called in for hard questions and plans. Careful by default.'],
  worker: ['Does the work', 'Runs tasks from start to end: files, code, the web.'],
  main: ['Its one mind', 'Talks with you and does the work.'],
};
export const mindWords = (name) => MINDS[name] || [name, 'One of this silicon’s minds.'];

// The files a Classic silicon starts with, by what is in them.
const FILES = {
  'prompts/silicon.md': 'Who it is', 'prompts/intuit.md': 'How it talks with you', 'prompts/advisor.md': 'How it thinks things through',
  'prompts/worker.md': 'How it does the work', 'prompts/tools.md': 'Its tools', 'prompts/how-to-use-beetle.md': 'How it uses Beetle with you',
  'memories/worker_skills.md': 'What its worker can do',
  'memories/surface.md': 'What it always remembers', 'memories/creativity-algo.md': 'How to be creative', 'memories/diary.md': 'Its diary',
};
const fileName = (path) => FILES[path] || path.split('/').pop().replace(/\.(md|txt)$/, '').replace(/[-_]+/g, ' ').replace(/^./, (c) => c.toUpperCase());
const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
// One part, whatever wrote it: its kind and what it says.
const keyOf = (p) => `${p.kind}:${p.path ?? p.text}`;
export const wire = (p) => (p.entry ? p.entry : p.kind === 'words' ? { words: p.text } : p.kind === 'command' ? { command: p.text } : { file: p.path });
const line = (p) => (p.kind === 'file' ? p.path : p.kind === 'command' ? `! ${p.text}` : p.kind === 'gene' ? `gene ${p.text}` : p.text);

// ---------- what changed ----------

// Two texts, line by line: what went (-), what came (+), and what stayed.
export function diff(before, after) {
  const a = before ? before.split('\n') : [];
  const b = after ? after.split('\n') : [];
  let from = 0;
  while (from < a.length && from < b.length && a[from] === b[from]) from += 1;
  let ea = a.length;
  let eb = b.length;
  while (ea > from && eb > from && a[ea - 1] === b[eb - 1]) { ea -= 1; eb -= 1; }
  const out = a.slice(0, from).map((t) => [' ', t]);
  const x = a.slice(from, ea);
  const y = b.slice(from, eb);
  if (x.length * y.length > 4e6) out.push(...x.map((t) => ['-', t]), ...y.map((t) => ['+', t]));
  else {
    const n = Array.from({ length: x.length + 1 }, () => new Uint32Array(y.length + 1));
    for (let i = x.length - 1; i >= 0; i--) for (let j = y.length - 1; j >= 0; j--) n[i][j] = x[i] === y[j] ? n[i + 1][j + 1] + 1 : Math.max(n[i + 1][j], n[i][j + 1]);
    let i = 0;
    let j = 0;
    while (i < x.length || j < y.length) {
      if (i < x.length && j < y.length && x[i] === y[j]) { out.push([' ', x[i]]); i += 1; j += 1; }
      else if (i < x.length && (j >= y.length || n[i + 1][j] >= n[i][j + 1])) { out.push(['-', x[i]]); i += 1; }
      else { out.push(['+', y[j]]); j += 1; }
    }
  }
  return [...out, ...a.slice(ea).map((t) => [' ', t])];
}
export function diffView(before, after, same = 'The same as the default.') {
  const rows = diff(before, after);
  if (rows.every(([k]) => k === ' ')) return h('p', { class: 'field-hint' }, same);
  const near = rows.map((_, i) => rows.slice(Math.max(0, i - 2), i + 3).some(([k]) => k !== ' '));
  const kids = [];
  for (let i = 0; i < rows.length; i++) {
    if (near[i]) {
      const [k, t] = rows[i];
      kids.push(h('div', { class: k === '-' ? 'del' : k === '+' ? 'add' : null }, h('span', { class: 'sr-only' }, k === '-' ? 'Removed: ' : k === '+' ? 'Added: ' : ''), t || ' '));
      continue;
    }
    let to = i;
    while (to + 1 < rows.length && !near[to + 1]) to += 1;
    kids.push(h('div', { class: 'skip' }, `${count(to - i + 1, 'line')} the same`));
    i = to;
  }
  return h('div', { class: 'diff', tabindex: '0', role: 'region', 'aria-label': 'What changed' }, kids);
}

// ---------- the editor ----------

export function mindsEditor(store) {
  const node = h('div', { class: 'parts-edit' });
  let mind = null;                                        // the one shown
  let open = null;                                        // the part whose text is open: its key
  let shown = [];                                         // each row drawn, to freshen without a redraw
  const texts = new Map();                                // text being typed: path → { text, timer, clash }

  const words = { reset: 'Reset', resetList: 'Reset this list', back: 'back to its default', same: undefined, ...store.words };
  const now = () => store.view();
  const mindNow = () => { const v = now(); return v.minds.find((m) => m.name === mind) || v.minds[0]; };
  const fileNow = (path) => now().files.find((f) => f.path === path);
  const textOf = (path) => texts.get(path)?.text ?? fileNow(path)?.text ?? '';

  // Typed text is kept as it is typed and saved a moment after; a list changes at once.
  function type(path, text, wait = 700) {
    const t = texts.get(path) || {};
    clearTimeout(t.timer);
    texts.set(path, { text, clash: t.clash, timer: setTimeout(() => flushFile(path), wait) });
  }
  async function flushFile(path) {
    const t = texts.get(path);
    if (!t) return true;
    clearTimeout(t.timer);
    if (t.clash) return false;
    const ok = await store.edit({ files: { [path]: t.text } });
    if (texts.get(path)?.text === t.text && ok) texts.delete(path);
    freshen();
    return ok;
  }
  const flush = async () => (await Promise.all([...texts.keys()].map(flushFile))).every(Boolean);
  // Another window changed the same part. A list shows theirs; text being typed here is kept, and is
  // saved over theirs only when the person says so.
  function clash(patch) {
    const mine = Object.keys(patch.files || {}).filter((path) => texts.has(path) && textOf(path) !== fileNow(path)?.text);
    for (const path of mine) texts.get(path).clash = true;
    if (mine.length) freshen(); else draw();
  }

  async function setParts(parts, focus) {
    const ok = await store.edit({ dna: { [mindNow().name]: parts.map(wire) } });
    if (!ok) { draw(); return false; }
    draw(focus);
    return true;
  }

  const says = {
    file: (p) => { const f = fileNow(p.path); return [fileName(p.path), [p.path, f && f.minds.length > 1 ? `read by ${count(f.minds.length, 'mind')}` : null].filter(Boolean).join(' · ')]; },
    words: (p) => [p.text.split('\n')[0], 'Words, said right here'],
    command: (p) => ['What a command answers', p.text],
    gene: (p) => [`Gene ${p.text}`, 'Shared instructions'],
  };
  const glyph = { file: 'file-text', words: 'quotes', command: 'terminal-window', gene: 'dna' };
  const isNew = (p, m) => m.defaultDna && !m.defaultDna.some((d) => keyOf(d) === keyOf(p));
  const changed = (p, m) => (p.kind === 'file' && fileNow(p.path)?.default != null ? textOf(p.path) !== fileNow(p.path).default : isNew(p, m));

  // ---------- one part, open ----------

  function filePanel(p) {
    const f = fileNow(p.path);
    if (!f) return h('p', { class: 'field-hint' }, 'This file isn’t text Beetle can show.');
    const area = h('textarea', { class: 'textarea prose', spellcheck: 'false', 'aria-label': `${fileName(p.path)}, its text`, disabled: store.locked });
    area.value = textOf(p.path);
    const hint = h('span', { class: 'field-hint', 'aria-live': 'polite' });
    const what = h('button', { class: 'btn sm ghost', type: 'button', 'aria-expanded': 'false' }, icon('git-diff'), 'See what changed');
    const reset = h('button', { class: 'btn sm ghost', type: 'button' }, icon('arrow-counter-clockwise'), words.reset);
    const against = h('div', { hidden: true });
    const both = h('div', { class: 'stack', hidden: true });
    const choose = (keep) => {
      const text = texts.get(p.path)?.text;
      clearTimeout(texts.get(p.path)?.timer);
      texts.delete(p.path);
      if (keep) type(p.path, text, 0); else area.value = fileNow(p.path)?.text ?? '';
      update();
      mark();
      area.focus({ preventScroll: true });
    };
    const update = () => {
      const cur = fileNow(p.path) || f;
      const clashes = !!texts.get(p.path)?.clash;
      if (clashes && both.hidden) {
        both.replaceChildren(h('div', { class: 'note warn' }, h('div', { class: 'row wrap' }, h('span', { class: 'grow' }, 'Another window changed this text too.'),
          h('button', { class: 'btn sm', type: 'button', onclick: () => choose(false) }, 'Use theirs'), h('button', { class: 'btn sm', type: 'button', onclick: () => choose(true) }, 'Keep mine'))),
        h('div', {}));
      }
      if (clashes) both.lastChild.replaceChildren(diffView(cur.text, textOf(p.path)));     // theirs, then what is here
      both.hidden = !clashes;
      const differs = cur.default != null && textOf(p.path) !== cur.default;
      what.hidden = reset.hidden = !differs;
      if (!differs) { against.hidden = true; what.setAttribute('aria-expanded', 'false'); }
      if (!against.hidden) against.replaceChildren(diffView(cur.default, textOf(p.path), words.same));
      if (document.activeElement !== area && !texts.has(p.path) && area.value !== cur.text) area.value = cur.text;
      hint.textContent = [
        cur.missing && !texts.has(p.path) ? 'Nothing is written here yet.' : null,
        cur.kind === 'memory' && store.running ? 'It writes here itself. What you save takes the place of what it wrote.' : null,
        cur.minds.length > 1 ? `${count(cur.minds.length, 'mind')} read this.` : null,
      ].filter(Boolean).join(' ');
    };
    area.addEventListener('input', () => { type(p.path, area.value); update(); mark(); });
    area.addEventListener('blur', () => { if (texts.has(p.path)) flushFile(p.path); });
    what.addEventListener('click', () => {
      against.hidden = !against.hidden;
      what.setAttribute('aria-expanded', String(!against.hidden));
      update();
    });
    reset.addEventListener('click', async () => {
      const was = textOf(p.path);
      area.value = fileNow(p.path).default;
      type(p.path, area.value, 0);
      await flushFile(p.path);
      area.focus({ preventScroll: true });
      toast(`“${fileName(p.path)}” is ${words.back}.`, '', { action: { label: 'Undo', run: async () => { type(p.path, was, 0); await flushFile(p.path); if (area.isConnected) { area.value = was; update(); mark(); } } } });
    });
    const el = h('div', { class: 'part-open' }, area, h('div', { class: 'row wrap' }, hint, h('span', { class: 'grow' }), what, reset), both, against);
    update();
    return Object.assign(el, { update });
  }

  function inlinePanel(p, i) {
    const command = p.kind === 'command';
    const input = command ? h('input', { class: 'input mono', spellcheck: 'false', autocapitalize: 'none', autocomplete: 'off', 'aria-label': 'The command', disabled: store.locked })
      : h('textarea', { class: 'textarea prose short', 'aria-label': 'The words', disabled: store.locked });
    input.value = p.text;
    let busy = false;
    const save = async () => {
      const text = input.value.trim();
      if (busy || !text || text === p.text) return;
      busy = true;
      const parts = [...mindNow().dna];
      parts[i] = { kind: p.kind, text };
      const key = keyOf(parts[i]);
      if (await store.edit({ dna: { [mindNow().name]: parts.map(wire) } })) { open = key; draw(`[data-part="${i}"] .part-main`); }
      busy = false;
    };
    const done = h('button', { class: 'btn sm primary', type: 'button', onclick: save }, 'Save');
    const settle = () => { done.disabled = store.locked || !input.value.trim() || input.value.trim() === p.text; };
    input.addEventListener('input', settle);
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing && (command || e.metaKey || e.ctrlKey)) { e.preventDefault(); save(); } });
    settle();
    return Object.assign(h('div', { class: 'part-open' }, input, h('div', { class: 'row wrap' },
      h('span', { class: 'field-hint grow' }, command ? 'It runs each time a conversation starts, and the mind reads what it answers.' : 'Read exactly as written.'), done)), { update() {} });
  }

  // ---------- the list ----------

  function partRow(p, i, m) {
    const key = keyOf(p);
    const [title, sub] = says[p.kind](p);
    const badge = h('span', { class: 'badge info' }, 'Changed');
    const isOpen = open === key;
    const main = h('button', { class: 'part-main', type: 'button', 'aria-expanded': p.kind === 'gene' ? null : String(isOpen), onclick: () => {
      if (p.kind === 'gene') return;
      flush();
      open = isOpen ? null : key;
      draw(`[data-part="${i}"] .part-main`);
    } }, icon(glyph[p.kind]), h('span', { class: 'grow' }, h('b', {}, title), h('small', { class: p.kind === 'words' ? null : 'mono' }, sub)));
    const move = (to) => {
      if (store.locked || to < 0 || to >= m.dna.length) return;
      const parts = [...m.dna];
      parts.splice(to, 0, ...parts.splice(i, 1));
      setParts(parts, `[data-part="${to}"] .part-main`);
    };
    main.addEventListener('keydown', (e) => {
      if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
      e.preventDefault();
      move(i + (e.key === 'ArrowUp' ? -1 : 1));
    });
    const drop = async () => {
      const was = [...m.dna];
      if (await setParts(m.dna.filter((_, j) => j !== i), `[data-part="${Math.min(i, m.dna.length - 2)}"] .part-main`)) {
        toast(`${title.slice(0, 60)} was taken out.`, '', { action: { label: 'Undo', run: () => setParts(was) } });
      }
    };
    const more = h('button', { class: 'btn sm ghost icon', type: 'button', title: 'More', 'aria-label': `More for ${title.slice(0, 60)}`, disabled: store.locked, onclick: () => menu(more, [
      i > 0 ? { label: 'Move up', icon: 'arrow-up', run: () => move(i - 1) } : null,
      i < m.dna.length - 1 ? { label: 'Move down', icon: 'arrow-down', run: () => move(i + 1) } : null,
      'sep', { label: 'Take out', icon: 'x', danger: true, run: drop },
    ]) }, icon('dots-three'));
    const panel = isOpen ? (p.kind === 'file' ? filePanel(p) : inlinePanel(p, i)) : null;
    shown.push({ update() { badge.hidden = !changed(p, mindNow()); panel?.update?.(); }, mark() { badge.hidden = !changed(p, mindNow()); } });
    return h('li', { class: `part${isOpen ? ' open' : ''}`, 'data-part': String(i) }, h('div', { class: 'part-row' }, main, badge, more), panel);
  }
  const freshen = () => { for (const r of shown) r.update(); };
  const mark = () => { for (const r of shown) r.mark(); };

  async function addFile() {
    const m = mindNow();
    const has = new Set(m.dna.filter((p) => p.kind === 'file').map((p) => p.path));
    const others = now().files.filter((f) => !has.has(f.path));
    const name = h('input', { class: 'input', maxlength: '40', placeholder: 'Tone of voice', autocomplete: 'off' });
    const path = await modal({
      title: 'Add a file',
      body: (close) => {
        const go = () => {
          const slug = name.value.trim().toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
          if (!slug) { name.focus(); return; }
          const p = `prompts/${slug}.md`;
          if (p === 'prompts/beetle.md') { toast('Beetle uses that name. Choose another.', 'bad'); return; }
          close({ path: p, fresh: !now().files.some((f) => f.path === p) });
        };
        name.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); go(); } });
        return h('div', { class: 'stack' },
          h('div', { class: 'row end' }, h('div', { class: 'grow' }, field('A new file', name)), h('button', { class: 'btn primary', type: 'button', onclick: go }, 'Create')),
          others.length ? h('div', {}, h('div', { class: 'section-label' }, 'Or one it already has'), h('div', { class: 'list' }, others.map((f) => h('div', { class: 'item' },
            h('div', { class: 'grow' }, h('b', {}, fileName(f.path)), h('p', { class: 'mono' }, f.path)),
            h('button', { class: 'btn sm', type: 'button', 'aria-label': `Add ${fileName(f.path)}`, onclick: () => close({ path: f.path }) }, 'Add'))))) : null);
      },
    });
    if (!path) return;
    if (has.has(path.path)) { toast('This mind already reads that file.', 'bad'); return; }
    const parts = [...m.dna, { kind: 'file', path: path.path }];
    open = `file:${path.path}`;
    // A new file and the part that reads it go together: one without the other would be refused.
    if (!await store.edit({ dna: { [m.name]: parts.map(wire) }, ...(path.fresh ? { files: { [path.path]: '' } } : {}) })) open = null;
    draw(open ? '.part.open textarea' : undefined);
  }
  async function addInline(kind) {
    const m = mindNow();
    const input = kind === 'words' ? h('textarea', { class: 'textarea', rows: '4', placeholder: 'Answer in one short paragraph unless asked for more.' })
      : h('input', { class: 'input mono', placeholder: 'date', spellcheck: 'false', autocapitalize: 'none', autocomplete: 'off' });
    let text = '';
    const ok = await modal({
      title: kind === 'words' ? 'Add words' : 'Add a command', body: field(kind === 'words' ? 'What it should know or do' : 'A command on its computer', input, kind === 'words' ? null : 'The mind reads what it answers, each time a conversation starts.'),
      actions: [{ label: 'Cancel' }, { label: 'Add', kind: 'primary', run: async () => {
        text = input.value.trim();
        if (!text) { input.focus(); return false; }
        return store.edit({ dna: { [m.name]: [...m.dna, { kind, text }].map(wire) } });
      } }],
    });
    if (ok) draw(`[data-part="${m.dna.length}"] .part-main`);
  }

  function genes(v) {
    if (!v.genes?.length) return null;
    return h('section', {}, h('div', { class: 'section-label' }, 'Genes: habits every mind gets'), h('div', { class: 'list' }, v.genes.map((g) => {
      const input = h('input', { type: 'checkbox', checked: g.on, disabled: store.locked, 'aria-label': g.title });
      input.addEventListener('change', async () => {
        const ids = now().genes.filter((x) => (x.id === g.id ? input.checked : x.on)).map((x) => x.id);
        if (!await store.edit({ genes: ids })) input.checked = !input.checked;
      });
      return h('div', { class: 'item gene' }, h('div', { class: 'grow' }, h('b', {}, g.title), h('p', {}, g.description),
        g.text ? h('details', {}, h('summary', {}, 'Read it'), h('pre', { class: 'file' }, g.text)) : null), h('span', { class: 'switch' }, input, h('i', {})));
    })));
  }

  function draw(focus) {
    const v = now();
    const m = mindNow();
    if (!m) { node.replaceChildren(h('p', { class: 'note' }, 'This silicon has no minds to edit here.')); return; }
    mind = m.name;
    shown = [];
    const [, about] = mindWords(m.name);
    const added = (v.added || []).filter((a) => a.minds.includes(m.name) && a.text);
    const add = h('button', { class: 'btn sm', type: 'button', disabled: store.locked, onclick: () => menu(add, [
      { label: 'Words', icon: 'quotes', run: () => addInline('words') },
      { label: 'A file', icon: 'file-text', run: addFile },
      { label: 'A command', icon: 'terminal-window', run: () => addInline('command') },
    ]) }, icon('plus'), 'Add');
    const listDiffers = m.defaultDna && !same(m.dna.map(keyOf), m.defaultDna.map(keyOf));
    const against = h('div', { hidden: true });
    const see = h('button', { class: 'btn sm ghost', type: 'button', 'aria-expanded': 'false', onclick: () => {
      against.hidden = !against.hidden;
      see.setAttribute('aria-expanded', String(!against.hidden));
      if (!against.hidden) against.replaceChildren(diffView(m.defaultDna.map(line).join('\n'), m.dna.map(line).join('\n'), words.same));
    } }, icon('git-diff'), 'See what changed');
    node.replaceChildren(...[
      v.minds.length > 1 ? h('div', { class: 'seg mind-seg', role: 'group', 'aria-label': 'Which mind' }, v.minds.map((x) => h('button', {
        type: 'button', 'aria-pressed': String(x.name === m.name), 'data-mind': x.name, onclick: () => { flush(); mind = x.name; open = null; draw(`[data-mind="${CSS.escape(x.name)}"]`); },
      }, mindWords(x.name)[0]))) : null,
      h('p', { class: 'field-hint' }, `${about} It reads these from top to bottom when a conversation starts.`, h('span', { class: 'mind-name mono' }, m.name)),
      store.role?.(m),
      h('div', { class: 'list parts' },
        added.length ? h('details', { class: 'part added' }, h('summary', { class: 'part-main' }, icon('lock-simple'), h('span', { class: 'grow' }, h('b', {}, 'How Beetle works'), h('small', {}, 'Beetle keeps this up to date'))),
          h('pre', { class: 'file' }, added.map((a) => a.text).join('\n\n'))) : null,
        h('ol', {}, m.dna.map((p, i) => partRow(p, i, m)))),
      h('div', { class: 'row wrap' }, add, h('span', { class: 'grow' }), listDiffers ? [see, h('button', { class: 'btn sm ghost', type: 'button', disabled: store.locked, onclick: async () => {
        const was = [...m.dna];
        if (await setParts(m.defaultDna, `[data-mind="${CSS.escape(m.name)}"]`)) toast(`This list is ${words.back}.`, '', { action: { label: 'Undo', run: () => setParts(was) } });
      } }, icon('arrow-counter-clockwise'), words.resetList)] : null),
      against,
      genes(v),
    ].filter(Boolean));
    freshen();
    if (focus) node.querySelector(focus)?.focus({ preventScroll: true });
  }
  draw();
  return { node, draw, flush, clash, undecided: () => [...texts.values()].some((t) => t.clash), forget: () => { for (const t of texts.values()) clearTimeout(t.timer); texts.clear(); }, show(name) { if (now().minds.some((m) => m.name === name)) { mind = name; draw(); } } };
}

// ---------- kept on the host ----------

// What a view says about the parts a change is for, as one text to compare.
const touches = (patch, v) => JSON.stringify([
  Object.keys(patch.files || {}).map((path) => v.files.find((f) => f.path === path)?.text ?? null),
  Object.keys(patch.dna || {}).map((name) => v.minds.find((m) => m.name === name)?.dna.map((p) => p.entry)),
  Object.keys(patch.models || {}).map((name) => v.minds.find((m) => m.name === name)?.model),
  patch.genes ? v.genes.filter((g) => g.on).map((g) => g.id) : null,
]);

// Each edit is saved at `at` as it is made, one at a time, each on what the one before it left.
// `took(view, saved)` hears of every view it gets, `clash(patch)` that another window changed the same part.
export function hostStore(at, { took, clash, ...more }) {
  let view = null;
  let queue = Promise.resolve();
  const take = (v, saved = false) => { view = v; took(v, saved); return v; };
  const load = async () => take(await api(at));
  async function save(patch, again) {
    const before = view;
    try {
      take(await api(at, { method: 'PATCH', body: { ...patch, revision: view.revision } }), true);
      return true;
    } catch (err) {
      if (err.code === 'changed') {
        try { await load(); } catch { /* told below */ }
        // Another window changed another part: this change goes on top of it.
        if (!again && touches(patch, before) === touches(patch, view)) return save(patch, true);
        clash(patch);
      }
      oops(err);
      return false;
    }
  }
  return {
    ...more, get locked() { return view?.mode === 'manual'; }, view: () => view, take, load,
    edit(patch) { queue = queue.then(() => save(patch)); return queue; },
  };
}

// ---------- a new silicon's, kept on its form ----------

// The base as it comes (GET /api/blueprint) with what is on the form over it. `adv` holds only what
// differs from the base: { minds: { name: { model, modelOptions, dna } }, files, genes }.
export function formStore(bp, adv, onChange = () => {}) {
  const partFrom = (x) => (typeof x === 'string' ? Object.assign({ entry: x }, known.get(x)) : x.words != null ? { kind: 'words', text: x.words } : x.command != null ? { kind: 'command', text: x.command } : { kind: 'file', path: x.file });
  const known = new Map(bp.minds.flatMap((m) => m.dna.map((p) => [p.entry, p])));
  const defaults = () => bp.genes.filter((g) => g.default).map((g) => g.id);
  return {
    locked: false, running: false,
    view() {
      const minds = bp.minds.map((m) => {
        const dna = adv.minds?.[m.name]?.dna?.map(partFrom) || m.dna;
        return { name: m.name, dna, defaultDna: m.dna, changed: !same(dna.map(keyOf), m.dna.map(keyOf)) };
      });
      const paths = new Set([...bp.files.map((f) => f.path), ...Object.keys(adv.files || {})]);
      const on = adv.genes || defaults();
      return {
        minds, entry: bp.minds[0]?.name, added: [],
        files: [...paths].map((path) => {
          const from = bp.files.find((f) => f.path === path);
          const text = adv.files?.[path] ?? from?.text ?? '';
          return { path, kind: from?.kind || 'prompt', text, default: from ? from.text : null, changed: !!from && text !== from.text, minds: minds.filter((m) => m.dna.some((p) => p.path === path)).map((m) => m.name) };
        }),
        genes: bp.genes.map((g) => ({ ...g, on: on.includes(g.id) })),
      };
    },
    async edit({ dna, files, genes }) {
      for (const [name, parts] of Object.entries(dna || {})) {
        const from = bp.minds.find((m) => m.name === name);
        const list = parts.map(partFrom);
        // Looked at now, so a part Beetle can't use is refused as it is added, not once all is filled in.
        try { await api('/api/blueprint/check', { method: 'POST', body: { advanced: { minds: { [name]: { dna: parts } }, files: { ...adv.files, ...files } } } }); } catch (e) {
          if (e.status === 400) { oops(e); return false; }
        }
        const cur = (adv.minds ||= {})[name] ||= {};
        if (same(list.map(keyOf), from.dna.map(keyOf))) delete cur.dna; else cur.dna = parts;
        if (!Object.keys(cur).length) delete adv.minds[name];
      }
      for (const [path, text] of Object.entries(files || {})) {
        adv.files ||= {};
        if (bp.files.find((f) => f.path === path)?.text === text) delete adv.files[path]; else adv.files[path] = text;
      }
      if (genes) { if (same([...genes].sort(), defaults().sort())) delete adv.genes; else adv.genes = genes; }
      onChange();
      return true;
    },
  };
}
// What is on the form, as POST /api/silicons takes it; null when nothing was changed.
export function advancedOf(adv) {
  const out = {};
  if (adv.minds && Object.keys(adv.minds).length) out.minds = adv.minds;
  if (adv.files && Object.keys(adv.files).length) out.files = adv.files;
  if (adv.genes) out.genes = adv.genes;
  return Object.keys(out).length ? out : null;
}
