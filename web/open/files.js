// Files on their way to the screen, and the ones opened a moment ago.
//
// A file is fetched once. Whoever wants it (the viewer, a card's picture, its Download button, a
// pointer resting on its card) asks here and shares one Load: it says how much has arrived, hands
// over any part that has, fetches one part ahead of the rest when asked to, and goes on from where
// it stopped when the connection drops. The last ones stay in memory, so opening them again asks
// nobody. The viewer in the dock uses the store of the page it is in: `beetleFiles` on the window.
const MB = 1048576;
const KEEP = (navigator.deviceMemory || 8) <= 4 ? 32 * MB : 96 * MB;   // of files nobody is looking at
const TRIES = 4;
const AHEAD = 256 * 1024;                  // a part this close to what is arriving is waited for, not asked for
const sleep = (ms) => new Promise((ok) => { setTimeout(ok, ms); });

async function refused(res) {
  let data = null;
  try { data = await res.json(); } catch { /* bytes */ }
  return Object.assign(new Error(data?.error?.message || 'Beetle could not be reached.'), { status: res.status, code: data?.error?.code || '', hint: data?.error?.hint || '', details: data?.error?.details || null });
}
const tooBig = () => Object.assign(new Error('too big'), { tooBig: true });

// A browser keeps only an answer that was read to its end: the last of it is read even when it had
// come already as a part of its own, unless that is a lot.
async function runOut(reader, left) {
  try {
    if (left > MB) await reader.cancel();
    else while (!(await reader.read()).done) { /* nothing to do with it */ }
  } catch { /* it isn't kept, then */ }
}

class Load {
  constructor(src, { size = 0, most = Infinity } = {}) {
    this.src = src;
    this.total = size > 0 ? size : 0;      // 0: not known yet
    this.most = most;
    this.got = 0;                          // how much has arrived, from the start without a hole
    this.spans = [];                       // parts that came ahead of that: [from, to]
    this.done = false;
    this.at = Date.now();
    this.buf = new Uint8Array(this.total && this.total <= most ? this.total : 0);
    this.watchers = new Set();
    this.asking = new Map();               // parts on their way: `${from}-${to}` -> promise
    this.running = null;
    this.stop = null;
  }

  // Tells `fn(load)` whenever more has arrived. The answer stops that; when nobody is left, the
  // rest of a big file is not fetched (it goes on from there when somebody wants it again).
  watch(fn) {
    this.watchers.add(fn);
    return () => {
      this.watchers.delete(fn);
      setTimeout(() => { if (!this.watchers.size && !this.done && !this.warming) this.stop?.abort(); }, 800);
    };
  }
  tell() { for (const fn of [...this.watchers]) { try { fn(this); } catch { /* theirs */ } } }
  get held() { return this.got + this.spans.reduce((n, [a, b]) => n + (a >= this.got ? b - a : 0), 0); }

  room(upTo) {
    if (upTo > this.most) throw tooBig();
    if (upTo <= this.buf.length) return;
    const more = new Uint8Array(Math.max(upTo, Math.min(this.buf.length * 2 || AHEAD, this.most)));
    more.set(this.buf);
    this.buf = more;
  }
  // What came ahead joins what came in order.
  join() {
    for (let moved = true; moved;) {
      moved = false;
      for (const s of this.spans) if (s[0] <= this.got && s[1] > this.got) { this.got = s[1]; moved = true; }
    }
    this.spans = this.spans.filter((s) => s[1] > this.got);
    if (this.total && this.got >= this.total) { this.got = this.total; this.done = true; }
  }

  // Fetches what is not here yet, from the start on. Resolves once the whole file is here.
  start() {
    if (this.done) return Promise.resolve();
    this.running ||= this.run().finally(() => { this.running = null; });
    return this.running;
  }
  async run() {
    for (let tries = 0; !this.done; ) {
      const before = this.got;                                              // where it is asked to go on from
      const stop = this.stop = new AbortController();
      try {
        const res = await fetch(this.src, { credentials: 'same-origin', signal: stop.signal, ...(before ? { headers: { Range: `bytes=${before}-` } } : {}) });
        if (!res.ok) throw await refused(res);
        if (res.status !== 206 && !res.headers.get('content-encoding')) this.total = Number(res.headers.get('content-length')) || this.total;
        if (this.total > this.most) throw tooBig();
        if (this.total) this.room(this.total);
        const reader = res.body.getReader();
        if (before && res.status !== 206) { this.got = 0; this.spans = []; }   // it is only had from the start
        let at = res.status === 206 ? before : 0;                           // where this answer has come to
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          // At its own place: `got` may be past it, where a part had come ahead.
          this.room(at + value.length);
          this.buf.set(value, at);
          at += value.length;
          this.got = Math.max(this.got, at);
          this.join();
          this.tell();
          if (this.done) { runOut(reader, this.total - at); break; }
        }
        if (this.done) break;
        if (!this.total || this.got > this.total) this.total = this.got;    // the size is what came
        if (this.got < this.total) throw new Error('cut short');
        this.done = true;
      } catch (e) {
        if (stop.signal.aborted) return;                                    // nobody wants it now
        if (e.tooBig || (e.status && e.status < 500 && e.status !== 429)) throw e;
        tries = this.got > before ? 1 : tries + 1;
        if (tries > TRIES) throw e.status ? e : Object.assign(new Error('Beetle could not be reached.'), { status: 0 });
        await sleep(300 * 2 ** (tries - 1));
      }
    }
    if (this.buf.length > this.got) this.buf = this.buf.slice(0, this.got);
    this.tell();
  }
  // The whole file: a view of what is kept, not a copy. `signal`: whoever asked may leave before it
  // is here; then it is not fetched for them (it rejects with `gone`), unless others still want it.
  async all(signal = null) {
    const stay = signal ? null : this.watch(() => {});
    try {
      while (!this.done) {
        if (signal?.aborted) throw Object.assign(new Error('gone'), { gone: true });
        await this.start();
      }
      return this.buf;
    } finally { stay?.(); }
  }

  has(from, to) { return to <= this.got || this.spans.some(([a, b]) => a <= from && to <= b); }
  // One part of it: what is here, what is about to be, or fetched by itself.
  async range(from, to) {
    const end = this.total ? Math.min(to, this.total) : to;
    if (this.running && from <= this.got + AHEAD && !this.has(from, end)) {
      await new Promise((ok) => {
        const go = () => { if (this.has(from, end) || this.done || !this.running) { stop(); ok(); } };
        const stop = this.watch(go);
        this.running.then(go, go);
      });
    }
    if (!this.has(from, end)) {
      const key = `${from}-${end}`;
      if (!this.asking.has(key)) this.asking.set(key, this.part(from, end).finally(() => this.asking.delete(key)));
      await this.asking.get(key);
    }
    return this.buf.subarray(from, Math.min(end, this.buf.length));
  }
  async part(from, to) {
    for (let tries = 1; ; tries += 1) {
      try {
        // An address of its own: a browser lets one request at a time use what it keeps for an
        // address, so a part of a file that is still arriving would wait for all of it.
        const res = await fetch(`${this.src}${this.src.includes('?') ? '&' : '?'}part=${from}`, { credentials: 'same-origin', headers: { Range: `bytes=${from}-${to - 1}` } });
        if (!res.ok) throw await refused(res);
        if (res.status !== 206) { res.body?.cancel().catch(() => {}); await this.all(); return; }   // it is only had whole
        const got = new Uint8Array(await res.arrayBuffer());
        if (got.length < to - from && (!this.total || from + got.length < this.total)) throw new Error('cut short');
        this.room(from + got.length);
        this.buf.set(got, from);
        this.spans.push([from, from + got.length]);
        this.join();
        this.tell();
        return;
      } catch (e) {
        if (e.tooBig || (e.status && e.status < 500 && e.status !== 429) || tries > TRIES) throw e;
        await sleep(300 * 2 ** (tries - 1));
      }
    }
  }
}

function makeStore() {
  const loads = new Map();                 // address -> Load, the one used last at the end
  function trim() {
    let held = 0;
    for (const l of loads.values()) held += l.held;
    for (const [src, l] of loads) {
      if (held <= KEEP) return;
      if (l.watchers.size || l.running) continue;
      held -= l.held;
      loads.delete(src);
    }
  }
  const store = {
    // The Load for an address. `size`: what is known of it; `most`: the most it may be.
    get(src, opts = {}) {
      let l = loads.get(src);
      if (l) loads.delete(src);
      else l = new Load(src, opts);
      l.at = Date.now();
      loads.set(src, l);
      trim();
      return l;
    },
    had: (src) => (loads.get(src)?.done ? loads.get(src) : null),
    // Somebody is about to open it: fetched now, quietly.
    warm(src, opts) {
      const l = store.get(src, opts);
      l.warming = true;
      return l.start().catch(() => {}).then(() => { l.warming = false; });
    },
    forget: () => { for (const l of loads.values()) l.stop?.abort(); loads.clear(); },
  };
  return store;
}

// The one store of this page, or of the page this one is in.
export const files = (() => {
  try { if (window.parent !== window && window.parent.beetleFiles) return window.parent.beetleFiles; } catch { /* not ours to look into */ }
  return (window.beetleFiles ||= makeStore());
})();

// What draws each kind, so it is here by the time the file is: only the ones worth having early.
const V = '/vendor';
const PDF = [`${V}/pdfjs/pdf.legacy.min.js`, `${V}/pdfjs/pdf.worker.legacy.min.js`, `${V}/pdfjs/pdf_viewer.legacy.min.js`, `${V}/pdfjs/pdf_viewer.min.css`];
const NEEDS = {
  pdf: ['/open/r-pdf.js', ...PDF],
  sheet: ['/open/r-office.js', `${V}/xlsx/xlsx.full.min.js`], table: ['/open/r-office.js'],
  docx: ['/open/r-office.js', `${V}/jszip/jszip.min.js`, `${V}/docx-preview/docx-preview.min.js`], pptx: ['/open/r-office.js', `${V}/jszip/jszip.min.js`],
  markdown: ['/open/r-doc.js', `${V}/marked/marked.umd.js`, `${V}/dompurify/purify.min.js`], code: ['/open/r-doc.js', `${V}/hljs/highlight.min.js`],
  archive: ['/open/r-more.js', `${V}/fflate/fflate.umd.js`],
};
const STAGE = ['/open/stage.html', '/tab/float.js', '/open/stage.js', '/open/stage.css'];

// ---------- the stage's own parts ----------
// The stage has no origin, so a browser keeps nothing for it: each opening would download pdf.js,
// the fonts and the rest again. The page that holds it does have one: it gets them (from what the
// browser kept) and hands them over. Only ever Beetle's own library files.
const PART = /^\/(?:vendor|fonts|open)\/(?!.*\.\.)[\w./@-]+\.(js|css|woff2)$/;
const parts = new Map();                   // path -> promise of its text or bytes, while this page lives
export function part(path) {
  const m = PART.exec(path);
  if (!m) return Promise.resolve(null);
  if (!parts.has(path)) {
    const work = fetch(path, { credentials: 'same-origin' }).then((r) => (r.ok ? (m[1] === 'woff2' ? r.arrayBuffer() : r.text()) : null)).catch(() => null);
    parts.set(path, work);
    work.then((got) => { if (got === null || got.length > 4 * MB) parts.delete(path); });
  }
  return parts.get(path);
}
// Answers a stage's `part` message, for whoever holds the frame.
export function answerPart(frame, msg) {
  part(String(msg.path || '')).then((got) => frame.contentWindow?.postMessage({ beetleStage: 1, type: 'part', ask: msg.ask, got }, '*'));
}
export function warmKind(kind) { for (const p of [...STAGE, ...(NEEDS[kind] || [])]) if (PART.test(p)) part(p); else fetch(p, { credentials: 'same-origin' }).catch(() => {}); }

// Whether this browser would rather not fetch what may never be opened.
export const sparing = () => !!navigator.connection?.saveData || /(^|-)2g$/.test(navigator.connection?.effectiveType || '');
export const WARM_MOST = 8 * MB;
