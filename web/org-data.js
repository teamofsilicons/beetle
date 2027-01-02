// What the pages about an organization are drawn from. What its addresses answered is kept while the account is open, so a
// page that was seen before is there at once; then it is read again, and again whenever the feed says that something changed
// (`org` and `me`, app.js). livePage() does all of that for a page, and what every one of them shows: grey lines while nothing
// is known, a line on top when it couldn't be read, and no buttons that change something while Organizations isn't answering.
import { api, h, icon, oops } from './ui.js';
import { onSwitch } from './whose.js';
import { failed, saying } from './org-parts.js';

const kept = new Map();
const pages = new Set();
onSwitch(() => { kept.clear(); pages.clear(); });
export const known = (path) => kept.get(path);
export const keep = (path, v) => { kept.set(path, v); return v; };
export const read = async (path) => keep(path, await api(path));
// The feed said so: `what` is "members", "teams", "silicons" … or "me", when it is about this person.
export const changed = (what) => { for (const fn of [...pages]) fn(what); };

export const lines = (n = 4) => h('div', { class: 'hub-card org-lines', role: 'status', 'aria-label': 'Loading' }, Array.from({ length: n }, () => h('div', { class: 'hub-row' }, h('i', {}), h('span', {}))));
const typing = (box) => { const a = document.activeElement; return box.contains(a) && a.matches('input:not([type="checkbox"], [type="radio"]), textarea') && a.value !== a.defaultValue; };

// Draws again without losing where they were: the scroll, and what the keyboard was on (by its data-key).
export function redrawn(box, draw) {
  const scroller = box.closest('.hub-body, .page') || box;
  const top = scroller.scrollTop;
  const key = box.contains(document.activeElement) ? document.activeElement.closest('[data-key]')?.dataset.key : null;
  draw();
  scroller.scrollTop = top;
  if (key) box.querySelector(`[data-key="${CSS.escape(key)}"]`)?.focus({ preventScroll: true });
}

// `from`: { name: address }, what the page needs; one that is false is left out. `draw(data, page)` answers the page.
// `page`: { again(): read all of it again, show(): draw it again, set(name, value): what a change answered }.
export function livePage(ctx, box, { still = () => true, from, draw }) {
  const need = Object.entries(from).filter(([, path]) => path);
  const { org } = ctx.me;
  let problem = null;
  let late = false;                                        // something came while a field was typed in
  const page = {
    set(name, value) { keep(from[name], value); page.show(); },
    show() {
      if (!still()) return;
      if (typing(box)) { late = true; return; }
      late = false;
      const there = need.every(([, path]) => kept.has(path));
      if (problem?.code === 'no_right' || problem?.code === 'organization_only') { box.replaceChildren(closed(ctx, problem)); return; }
      if (!there) { box.replaceChildren(problem ? failed(problem, page.again) : lines()); return; }
      const data = Object.fromEntries(need.map(([name, path]) => [name, kept.get(path)]));
      const away = org?.state === 'old' || data.org?.state === 'old';
      redrawn(box, () => box.replaceChildren(...[
        problem ? h('div', { class: 'note org-again', role: 'status' }, h('p', {}, `This is from before. ${saying(problem)}`), h('button', { class: 'btn sm', type: 'button', onclick: page.again }, 'Try again')) : null,
        away ? h('div', { class: 'note', role: 'status' }, `You can chat as always. Changes to ${org.name} have to wait: Silicon Organizations isn’t answering right now.`) : null,
        draw(data, page)].flat(2).filter(Boolean)));
      if (away) for (const n of box.querySelectorAll('[data-changes]')) n.disabled = true;
    },
    async again() {
      try { await Promise.all(need.map(([, path]) => read(path))); problem = null; } catch (e) { problem = e; }
      page.show();
    },
  };
  let soon = 0;
  const heard = () => { clearTimeout(soon); soon = setTimeout(page.again, 150); };       // several at once are read once
  pages.add(heard);
  box.addEventListener('focusout', () => { if (late) setTimeout(page.show); });
  ctx.onLeave(() => { pages.delete(heard); clearTimeout(soon); });
  page.show();
  page.again();
  return page;
}
const closed = (ctx, e) => h('div', { class: 'welcome' }, h('div', { class: 'welcome-in' }, h('h1', {}, e.message || 'Only owners and admins can see this.'), h('div', { class: 'row' }, h('button', { class: 'btn', type: 'button', onclick: () => ctx.go('#/org') }, 'Back'))));

// A button that changes something: it waits for its own end, and says what went wrong. Off while Organizations is away.
export function act(label, run, { kind = '', mark = null, key = null, big = false, name = null, title = null } = {}) {
  return h('button', { class: `btn ${big ? '' : 'sm '}${kind}`.trim(), type: 'button', 'data-changes': '', 'data-key': key, 'aria-label': name, title, onclick: async (e) => {
    const b = e.currentTarget;
    b.disabled = true;
    try { await run(e); } catch (err) { oops(err); } finally { b.disabled = false; }
  } }, mark ? icon(mark) : null, label);
}
