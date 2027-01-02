// The page a chat is drawn as, in its sandboxed frame. tabhost.js makes one for each chat on screen;
// Beetle's server makes one for a screenshot of a chat's interface (server/interface-shot.js).
const LINE_BREAKS = new RegExp(`[${String.fromCharCode(0x2028, 0x2029)}]`, 'g');
const inScript = (code) => String(code || '').replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--');
const inStyle = (code) => String(code || '').replace(/<\/style/gi, '<\\/style');

export const EMPTY = { version: 0, title: '', theme: {}, css: '', head: '', js: '', page: null, blocks: [], hidden: [], storage: {}, standard: { theme: {}, hidden: [], actions: [], panels: [] } };

// ---------- the standard part (docs/standard-interface.md) ----------

const TONES = { blue: '#0562ef', violet: '#7747ff', green: '#0db879', amber: '#f3ad20', orange: '#f48120', coral: '#f15f55', rose: '#ed4e9d', gray: '#737373', ink: '#1b1b1b', muted: '#f3f3f3', faint: '#a4a4a4', white: '#ffffff', black: '#181818' };
const ROLES = { accent: ['accent'], bg: ['bg'], bubble: ['user-bubble'], reply: ['other-bubble', 'silicon-bubble'] };
// Its colours under the names the web's theme has.
const themeOf = (std) => Object.fromEntries(Object.entries(std?.theme || {}).flatMap(([k, v]) => (ROLES[k] || []).map((name) => [name, TONES[v] || v])));
export const hasStandard = (c) => !!(c?.standard?.actions?.length || c?.standard?.panels?.length);
// An interface as the web draws it: the standard part's colours and hidden parts, with the web's own over them.
export const drawnFrom = (custom, { chat = false } = {}) => {
  const c = { ...EMPTY, ...custom };
  const hidden = [...new Set([...(c.standard?.hidden || []), ...(c.hidden || [])])];
  return { ...c, theme: { ...themeOf(c.standard), ...(c.theme || {}) }, hidden: chat ? hidden.filter((x) => x !== 'composer') : hidden };
};
// The same without anything a silicon wrote as code or CSS: what the frame around its own is drawn from.
export const plainOf = (custom) => ({ title: custom.title, version: custom.version, hidden: custom.hidden, theme: themeOf(custom.standard), standard: custom.standard, storage: custom.storage });

// Its HTML uses Silicon UI's parts (sx.js): <sx-button>, <sx-card>…
const writesParts = (c) => /<sx-|\bsx-[a-z]|\bsx\./.test([c.head, c.page, c.js, ...(c.blocks || []).map((b) => b.html)].join('\n'));
export const needs = (c) => ({ parts: hasStandard(c) || writesParts(c), standard: hasStandard(c) });

// ---------- the page ----------

// `kit`: Beetle's own files, as text: { css, js, glide (float.js and glide.js), voice, parts: [styles.js, sx.js], standard: { js, css } }.
export const documentFor = (kit, data, custom) => {
  const need = needs(custom);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><base target="_blank">
<style>${inStyle(kit.css.replace(/@font-face\s*{[^}]*}/, ''))}${need.standard ? inStyle(kit.standard.css) : ''}</style>
${custom.head || ''}
<style data-by="silicon">${inStyle(custom.css)}</style>
</head><body>
<script>window.__BEETLE_INIT__ = ${JSON.stringify(data).replace(/</g, '\\u003c').replace(LINE_BREAKS, (c) => (c === '\u2028' ? '\\u2028' : '\\u2029'))};</script>
${need.parts ? kit.parts.map((js) => `<script>${inScript(js)}</script>`).join('\n') : ''}
${need.standard ? `<script>${inScript(kit.standard.js)}</script>` : ''}
<script>${inScript(kit.glide)}</script>
<script>${inScript(kit.voice)}
${inScript(kit.js)}</script>
${custom.page != null ? custom.page : ''}
${custom.js ? `<script data-by="silicon">${inScript(custom.js)}</script>` : ''}
</body></html>`;
};

// What of an interface is a silicon's own code or CSS, and so which frames a chat is drawn as.
//   own        its page or its message box is the silicon's: one frame, all of it theirs. Only in its
//              own chat with a carbon: in any other (a group) the message box stays Beetle's.
//   threaded   its code has the messages, in a frame of their own, inside Beetle's with the message box
export function framesOf(custom, { chat = false } = {}) {
  const scripted = !!(custom.head || custom.page != null || custom.js || custom.blocks?.length);
  const styled = !!String(custom.css || '').trim();
  const own = !chat && (custom.page != null || !!custom.hidden?.includes('composer'));
  return { scripted, styled, own, threaded: (scripted || styled) && !own };
}
// What each frame starts from: { init, custom } for the outer one, with `threadDoc` in it when there are two.
export function drawChat(kit, init, custom, { chat = false, threadInit = {} } = {}) {
  const frames = framesOf(custom, { chat });
  if (!frames.threaded) return { ...frames, custom, init: { ...init, custom } };
  const plain = plainOf(custom);
  const threadDoc = documentFor(kit, { ...init, custom, threadOnly: true, ...threadInit }, custom);
  return { ...frames, custom: { ...EMPTY, ...plain }, init: { ...init, custom: plain, threadDoc, ...(custom.page != null ? { keepHeader: true } : {}) } };
}
