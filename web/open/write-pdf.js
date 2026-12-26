// "Beautiful PDF…" for a Write document, as Write's own Download menu offers it: the document set
// in a reading column with a serif title and generous spacing, in light or dark.
//
// Write makes its own with a headless browser inside its web site (silicon-write
// web/app/api/v1/docs/[id]/beautiful-pdf, web/lib/server/pdf/render.ts): it takes the service's
// self-contained web page export, strips it of everything but its content, wraps it in
// <h1 class="write-title"> and <article class="prose">, lays Write's print styles over it and
// prints that to a PDF. That route answers only Write's own signed-in pages, not the API Beetle
// may use, so Beetle does the same steps with the browser it is already in: the same export, the
// same wrapping, print styles after Write's (print.css, editor.module.css), and this browser's own
// "Save as PDF". The export is someone else's HTML: it is shown in a frame that runs no script.
// (Beetle's server has no browser to print with; should Write's API ever offer the route, this
// becomes one more name in server/suite.js EXPORTS.)
import { askServer } from '../backend.js';

const STYLES = `
@font-face { font-family: "Allo"; font-style: normal; font-weight: 100 900; src: url("/fonts/allo/AlloVariable.woff2") format("woff2"); }
@page { size: A4; margin: 20mm 18mm 22mm; background: var(--background); @bottom-right { content: counter(page); font: 400 9pt "Allo", sans-serif; color: var(--text-muted); } }
:root { --background: #fff; --foreground: #1b1b1b; --text-muted: #6f6f6f; --border: #e2e2e2; --surface-muted: #f4f4f4; --accent: #3460f0;
  --font-body: "Allo", ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif; --font-serif: "Hedvig Letters Serif", "Iowan Old Style", "Palatino Linotype", Palatino, Georgia, serif; --font-mono: "JetBrains Mono", ui-monospace, "SF Mono", Menlo, Consolas, monospace; }
:root[data-theme="dark"] { --background: #1c1c1c; --foreground: #f2f2f2; --text-muted: #a8a8a8; --border: #3a3a3a; --surface-muted: #282828; --accent: #7d9bff; }
* { box-sizing: border-box; }
html { font-size: 16px; background: var(--background); color: var(--foreground); print-color-adjust: exact; -webkit-print-color-adjust: exact; }
body { margin: 0; padding: 0; max-width: none; background: transparent; font-family: var(--font-body); }
.write-title { margin: 0 0 48px; font: 400 56px/1.12 var(--font-serif); letter-spacing: -.025em; text-wrap: balance; overflow-wrap: anywhere; break-after: avoid; }
.prose { font-size: 1.1875rem; line-height: 1.7; overflow-wrap: anywhere; }
.prose > * + * { margin-top: .75em; }
.prose > :first-child { margin-top: 0; }
.prose p { margin: 0; }
.prose p + p { margin-top: 1em; }
.prose h1, .prose h2, .prose h3, .prose h4, .prose h5, .prose h6 { font-weight: 500; letter-spacing: -.015em; line-height: 1.2; margin: 1.6em 0 .5em; text-wrap: balance; break-after: avoid; }
.prose h1 { font-size: 2.1rem; } .prose h2 { font-size: 1.75rem; } .prose h3 { font-size: 1.3rem; } .prose h4, .prose h5, .prose h6 { font-size: 1.1rem; }
.prose a { color: var(--accent); text-decoration: underline; text-underline-offset: .18em; text-decoration-thickness: 1px; overflow-wrap: anywhere; }
.prose strong { font-weight: 600; }
.prose code { font-family: var(--font-mono); font-size: .86em; padding: .1em .32em; border-radius: 5px; background: var(--surface-muted); border: 1px solid var(--border); }
.prose pre { font-family: var(--font-mono); font-size: .88rem; line-height: 1.65; background: var(--surface-muted); border: 1px solid var(--border); border-radius: 6px; padding: 16px 20px; white-space: pre-wrap; overflow-wrap: anywhere; overflow: visible; break-inside: avoid; }
.prose pre code { background: none; border: 0; padding: 0; font-size: inherit; }
.prose blockquote { margin: 1em 0; padding-left: 1.1em; border-left: 2px solid var(--foreground); font-family: var(--font-serif); font-style: italic; break-inside: avoid; }
.prose ul, .prose ol { padding-left: 1.5em; margin: .6em 0; }
.prose li { margin: .2em 0; }
.prose li > p { margin: 0; }
.prose p, .prose li { orphans: 3; widows: 3; }
.prose ul.task-list, .prose ul.contains-task-list, .prose ul:has(> li > input[type="checkbox"]) { list-style: none; padding-left: .2em; }
.prose input[type="checkbox"] { width: 1rem; height: 1rem; margin: 0 .55em 0 0; accent-color: var(--accent); vertical-align: middle; }
.prose hr { border: 0; border-top: 1px solid var(--border); margin: 2em 0; }
.prose figure { margin: 1em 0; break-inside: avoid; }
.prose figcaption { color: var(--text-muted); font-size: .85em; text-align: center; }
.prose img { max-width: 100%; height: auto; max-height: 235mm; object-fit: contain; border-radius: 12px; display: block; margin: 1em auto; break-inside: avoid; }
.prose table { border-collapse: collapse; width: 100%; margin: 1em 0; font-size: 1rem; table-layout: fixed; }
.prose thead { display: table-header-group; }
.prose tr { break-inside: avoid; }
.prose th, .prose td { border: 1px solid var(--border); padding: .45em .65em; vertical-align: top; }
.prose th { background: var(--surface-muted); font-weight: 600; text-align: left; font-size: .92rem; }
.prose mark { background: #FFF1A8; color: #242424; border-radius: 3px; padding: 0 .08em; }
.prose math[display="block"] { margin: 1em 0; }
.prose .footnotes { margin-top: 2.5em; font-size: .85em; }
.prose .footnote-ref { font-size: .75em; line-height: 0; }
.prose #TOC { border-left: 2px solid var(--accent); padding: 16px 20px; margin: 0 0 32px; }
.prose #TOC ul { list-style: none; }
.prose #TOC > ul { padding: 0; }
.prose #TOC a { color: var(--foreground); text-decoration: none; }
`;

const escapeHtml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// The page that is printed: Write's export with everything but its content taken out, in
// Write's wrapping, with the print styles. Text only goes in; it is shown where no script runs.
export function printPage(html, theme, fallbackTitle = 'Untitled') {
  const src = new DOMParser().parseFromString(String(html), 'text/html');
  for (const n of src.querySelectorAll('style, link, script, iframe, object, embed, base, meta[http-equiv], form, button, textarea, select, input:not([type="checkbox"])')) n.remove();
  for (const n of src.querySelectorAll('*')) for (const a of [...n.attributes]) if (/^on/i.test(a.name) || (a.name === 'style' && /url\s*\(|expression|position\s*:/i.test(a.value))) n.removeAttribute(a.name);
  for (const box of src.querySelectorAll('input[type="checkbox"]')) box.setAttribute('disabled', '');
  const title = (src.title || fallbackTitle || 'Untitled').trim() || 'Untitled';
  return {
    title,
    page: `<!doctype html><html lang="en" data-theme="${theme === 'dark' ? 'dark' : 'light'}"><head><meta charset="utf-8"><title>${escapeHtml(title)}</title><style>${STYLES}</style></head><body><h1 class="write-title">${escapeHtml(title)}</h1><article class="prose">${src.body.innerHTML}</article></body></html>`,
  };
}

// The page is laid out in a frame out of sight and handed to the browser's print window.
export async function printed(html, theme, title, ready = () => {}) {
  const made = printPage(html, theme, title);
  document.querySelector('.wp-frame')?.remove();
  // No script runs in it; it may only be printed.
  const frame = Object.assign(document.createElement('iframe'), { className: 'wp-frame', title: 'The PDF being made' });
  frame.setAttribute('sandbox', 'allow-same-origin allow-modals');
  frame.setAttribute('aria-hidden', 'true');
  frame.style.cssText = 'position:fixed;inset:0 auto auto -200vw;width:794px;height:1123px;border:0;';
  await new Promise((ok) => { frame.addEventListener('load', ok, { once: true }); frame.srcdoc = made.page; document.body.append(frame); });
  await frame.contentDocument.fonts?.ready;
  await Promise.all([...frame.contentDocument.images].map((i) => i.decode().catch(() => {})));
  ready();
  // The name the browser offers for the file is the page's title.
  const was = document.title;
  document.title = made.title;
  const done = () => { document.title = was; setTimeout(() => frame.remove(), 1000); };
  frame.contentWindow.addEventListener('afterprint', done, { once: true });
  setTimeout(done, 120000);
  frame.contentWindow.focus();
  frame.contentWindow.print();
}

// The sheet: light or dark, then the print window, where "Save as PDF" makes the file.
// `before()` may save what is being edited first (answers false to stop).
export function prettyPdf({ link, title, kit, before }) {
  const { el, ic, sheet, toast, textBtn, assetUrl } = kit;
  let theme = 'light';
  const choice = (name, word, icon) => el('button', { type: 'button', class: 'wp-choice', role: 'radio', 'aria-checked': String(theme === name), onclick: () => { theme = name; for (const b of pick.children) b.setAttribute('aria-checked', String(b === pick.children[name === 'light' ? 0 : 1])); } },
    el('span', { class: `wp-paper${name === 'dark' ? ' dark' : ''}`, 'aria-hidden': 'true' }, el('b', {}, title || 'Untitled'), el('i'), el('i'), el('i')),
    el('span', { class: 'wp-word' }, ic(icon), word));
  const pick = el('div', { class: 'wp-pick', role: 'radiogroup', 'aria-label': 'Appearance' }, choice('light', 'Light', 'sun'), choice('dark', 'Dark', 'moon'));
  const go = textBtn('Download PDF', async () => {
    go.disabled = true;
    go.lastChild.textContent = 'Creating PDF…';
    try {
      if (await before?.() === false) throw new Error('Your latest changes haven’t saved yet.');
      const res = await askServer(assetUrl(link, 'export:html'));
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error?.message || 'The PDF couldn’t be created.');
      await printed(await res.text(), theme, title, () => { s.shut(); toast('Choose “Save as PDF” in the print window'); });
    } catch (e) {
      toast(e.message || 'The PDF couldn’t be created.');
      go.disabled = false;
      go.lastChild.textContent = 'Download PDF';
    }
  }, 'primary', 'download-simple');
  const s = sheet('Beautiful PDF', el('div', { class: 'wp-box' },
    el('p', { class: 'op-dim' }, 'A serif title, generous spacing and page styling, ready to share.'),
    pick,
    el('p', { class: 'op-dim' }, 'Applies to this PDF only. Comments and pending suggestions aren’t included.'),
    el('div', { class: 'wp-row' }, textBtn('Cancel', () => s.shut()), go)));
}
