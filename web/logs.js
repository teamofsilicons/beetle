// Settings → Logs: everything Beetle kept of what a silicon's runner logged. The newest lines are at
// the bottom and new ones arrive there as they are logged; reading up loads the lines before, a
// page at a time; the box at the top filters all of it (on the server, so lines not loaded yet are
// found too); Download saves the whole log as a text file.
import { api, h, icon, debounce } from './ui.js';

const enc = encodeURIComponent;
const NEAR = 400;                         // this near the top, the page before is read
const MOST = 4000;                        // rows kept while following the newest; reading back keeps them all
const dayOf = (iso) => { const d = new Date(iso); return Number.isNaN(+d) ? '' : `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`; };
const dayWords = (iso) => new Date(iso).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
const timeWords = (iso) => { const d = new Date(iso); return Number.isNaN(+d) ? '' : d.toLocaleTimeString([], { hour12: false }); };

export function logsPanel({ s, ctx }) {
  const base = `/api/silicons/${enc(s.handle)}/logs`;
  const box = h('div', { class: 'logs', role: 'log', tabindex: '0', 'aria-label': 'Logs' });
  const top = h('div', { class: 'logs-top' });           // the spinner while earlier lines load, or where the log begins
  const rows = h('div', { class: 'logs-rows' });
  box.append(top, rows);
  const filter = h('input', { type: 'search', placeholder: 'Filter', 'aria-label': 'Filter the logs', autocomplete: 'off', spellcheck: 'false' });
  const download = h('a', { class: 'btn sm', href: `${base}/download`, download: `${s.handle}-logs.txt` }, icon('download-simple'), 'Download');
  let q = '';
  let older = null;                       // where the lines before those shown are; null at the log's start
  let begins = null;                      // when the very first line kept was logged
  let run = 0;                            // which read of the newest page is current (a new filter starts over)
  let busy = false;
  let ready = false;
  let holding = false;                    // catching up after a gap: live lines wait, so the order stays right
  const seen = new Set();                 // places of the lines shown, so one that came both ways shows once
  const waiting = [];                     // live lines that came while the newest page was being read
  const atBottom = () => box.scrollHeight - box.scrollTop - box.clientHeight < 60;
  const matches = (x) => { const w = q.toLowerCase(); return !w || String(x.line).toLowerCase().includes(w) || String(x.level).toLowerCase() === w; };

  const row = (x) => {
    const n = h('div', { class: `log ${/^[a-z]+$/.test(x.level || '') ? x.level : 'out'}` }, h('time', { title: new Date(x.at).toLocaleString() }, timeWords(x.at)), x.line);
    n.at = x.at;
    n.p = x.p || '';
    return n;
  };
  const dayRow = (iso) => { const n = h('div', { class: 'logs-day' }, dayWords(iso)); n.day = dayOf(iso); return n; };
  // Rows for lines in order, with the day over the first line of each day. `after` is the day of the line before them.
  function rowsFor(items, after) {
    const out = [];
    let day = after;
    for (const x of items) {
      if (x.p) { if (seen.has(x.p)) continue; seen.add(x.p); }
      const d = dayOf(x.at);
      if (d !== day) { out.push(dayRow(x.at)); day = d; }
      out.push(row(x));
    }
    return out;
  }
  // Where the logs begin, said plainly once the first line kept is on screen: "Logs begin 12 Dec, 08:27".
  function beginWords() {
    const d = new Date(begins || rows.querySelector('.log')?.at || '');
    if (Number.isNaN(+d)) return 'Start of the logs';
    const sameYear = d.getFullYear() === new Date().getFullYear();
    // Day first, whatever the browser's own order is: this one line reads the same everywhere.
    return `Logs begin ${d.getDate()} ${d.toLocaleDateString([], { month: 'short' })}${sameYear ? '' : ` ${d.getFullYear()}`}, ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })}`;
  }
  function setTop() {
    if (busy && ready) top.replaceChildren(h('span', { class: 'spin' }));
    else if (ready && !older && rows.firstElementChild && !rows.firstElementChild.note) top.replaceChildren(q ? `No earlier lines match · ${beginWords()}` : beginWords());
    else top.replaceChildren();
    top.classList.toggle('loading', busy && ready);
  }
  // A line in place of the log: nothing logged, nothing matches, or why it could not be read.
  function note(text, cls = 'out') { const n = h('div', { class: `log ${cls}` }, text); n.note = true; rows.replaceChildren(n); }
  const clearNote = () => { if (rows.firstElementChild?.note) rows.replaceChildren(); };

  // The newest page, from scratch: on opening, and whenever the filter changes.
  async function start() {
    run += 1;
    const mine = run;
    ready = false;
    busy = true;
    older = null;
    seen.clear();
    waiting.length = 0;
    try {
      const r = await api(`${base}?limit=300${q ? `&q=${enc(q)}` : ''}`);
      if (mine !== run) return;
      older = r.older || null;
      begins = r.begins || null;
      const made = rowsFor(r.items, '');
      if (made.length) rows.replaceChildren(...made);
      else if (older) rows.replaceChildren();              // nothing in the newest stretch: read on below
      else note(q ? 'No lines match.' : 'Nothing logged yet.');
      ready = true;
      busy = false;
      for (const x of waiting.splice(0)) add(x);
      setTop();
      box.scrollTop = box.scrollHeight;
      fill();
    } catch (err) {
      if (mine !== run) return;
      busy = false;
      note(err.message, 'error');
      setTop();
    }
  }
  // The page before what is shown, put above it with what is being read staying where it is.
  async function earlier() {
    if (busy || !ready || !older) return;
    const mine = run;
    busy = true;
    setTop();
    try {
      const r = await api(`${base}?limit=300&before=${enc(older)}${q ? `&q=${enc(q)}` : ''}`);
      if (mine !== run) return;
      older = r.older || null;
      begins = r.begins || begins;
      const first = rows.firstElementChild;
      const firstDay = first?.day || '';
      const made = rowsFor(r.items, '');
      // The day over what was the first line is said once: by the page that now begins that day.
      if (made.length && firstDay && dayOf(made[made.length - 1].at) === firstDay) first.remove();
      if (made.length) clearNote();
      const was = box.scrollHeight - box.scrollTop;
      busy = false;
      rows.prepend(...made);
      if (!older && !rows.childElementCount) note(q ? 'No lines match.' : 'Nothing logged yet.');
      setTop();
      box.scrollTop = box.scrollHeight - was;
    } catch {
      if (mine !== run) return;
      busy = false;
      setTop();
      setTimeout(() => { if (mine === run && box.isConnected && box.scrollTop < NEAR) earlier(); }, 4000);
      return;
    }
    fill();
  }
  // A page that did not fill the box (a filter that matches little), or left it near its top, reads on.
  function fill() {
    if (!box.isConnected || !older || busy) return;
    if (box.scrollHeight <= box.clientHeight + NEAR || box.scrollTop < NEAR) earlier();
    else if (!rows.childElementCount) earlier();
  }
  // A line as it is logged.
  function add(x) {
    if (!ready || holding) { waiting.push(x); return; }
    if (!matches(x)) return;
    const stick = atBottom();
    clearNote();
    const made = rowsFor([x], rows.lastElementChild ? dayOf(rows.lastElementChild.at) : '');
    if (!made.length) return;
    rows.append(...made);
    if (!stick) return;
    // Following the newest, the oldest rows shown go; the lines before what is left are read from its place.
    if (rows.childElementCount > MOST + 200) {
      const kids = [...rows.children];
      let i = kids.length - MOST;
      while (i < kids.length && !kids[i].p) i += 1;       // the first line left has a place to read on from
      if (i < kids.length) {
        for (const k of kids.slice(0, i)) { if (k.p) seen.delete(k.p); k.remove(); }
        older = kids[i].p;
        rows.prepend(dayRow(kids[i].at));
      }
    }
    setTop();
    box.scrollTop = box.scrollHeight;
  }

  // The live stream dropped and is back (Beetle restarted, the connection went, the laptop slept):
  // what was logged meanwhile was not sent on it. It is read from the newest line back to the last
  // line shown and put in, in order; live lines that arrive meanwhile wait their turn.
  const placeOf = (p) => { const m = /^(-?\d+):(\d+)$/.exec(String(p || '')); return m ? [Number(m[1]), Number(m[2])] : null; };
  const notAfter = (a, b) => { const x = placeOf(a); const y = placeOf(b); return !!x && !!y && (x[0] < y[0] || (x[0] === y[0] && x[1] <= y[1])); };
  async function catchUp() {
    if (!ready || holding) return;                         // the newest page is being read anyway
    const last = [...rows.children].reverse().find((n) => n.p)?.p;
    if (!last) { start(); return; }
    const mine = run;
    holding = true;
    const missed = [];
    let whole = false;
    try {
      let before = '';
      for (let n = 0; n < 12 && !whole; n += 1) {
        const r = await api(`${base}?limit=500${before ? `&before=${enc(before)}` : ''}${q ? `&q=${enc(q)}` : ''}`);
        if (mine !== run) return;
        missed.unshift(...r.items.filter((x) => x.p && !seen.has(x.p) && !notAfter(x.p, last)));
        // Back at the last line shown (or at the very start): nothing between is missing.
        whole = !r.older || notAfter(r.older, last) || r.items.some((x) => x.p && seen.has(x.p));
        before = r.older;
      }
    } catch { whole = missed.length === 0; } finally { if (mine === run) holding = false; }
    if (mine !== run) return;
    if (!whole) { start(); return; }                       // too far behind to patch: from the newest again
    for (const x of [...missed, ...waiting.splice(0)]) add(x);
  }

  box.addEventListener('scroll', () => { if (box.scrollTop < NEAR) earlier(); }, { passive: true });
  filter.addEventListener('input', debounce(() => {
    const next = filter.value.trim().slice(0, 200);
    if (next === q) return;
    q = next;
    start();
  }, 220));
  ctx.onLeave(ctx.events(s.handle, (ev) => { if (ev.type === 'log' && ev.entry) add(ev.entry); else if (ev.type === 'reconnected') catchUp(); }));
  // Back on the tab after a while away: the browser may have let the stream sleep without a word.
  const back = () => { if (!document.hidden && box.isConnected) catchUp(); };
  document.addEventListener('visibilitychange', back);
  ctx.onLeave(() => document.removeEventListener('visibilitychange', back));
  note('');
  start();
  return h('div', { class: 'logs-panel' },
    h('div', { class: 'logs-bar' }, h('label', { class: 'logs-filter' }, icon('magnifying-glass'), filter), download),
    box);
}
