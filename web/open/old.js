// For older browsers: the few things the viewer's libraries call that a browser from 2023 or 2024
// does not have (Chrome and Android's WebView before 132, Safari and iPhone web views on iOS 17).
// Each is added only where it is missing. This runs first in the stage (stage.html), and its text
// is put at the top of pdf.js's worker (r-pdf.js), which starts from a blob and so can load no
// other file. It must stay a plain script that needs nothing but itself, in a window or a worker.
//
// pdf.js is the "legacy" build, which brings its own for most of what it uses (Uint8Array hex and
// base64, Promise.try, Math.sumPrecise, Map.getOrInsert, URL.parse, iterator and Set helpers).
// What is here is what it, Mermaid or three.js call and nobody else fills in. See "Older
// browsers" in docs/open-natively.md.
(() => {
  const add = (on, name, value) => {
    if (on && typeof on[name] !== 'function') Object.defineProperty(on, name, { value, writable: true, configurable: true });
  };
  // pdf.js, everywhere (Chrome 119, Safari 17.4, Firefox 121).
  add(Promise, 'withResolvers', function withResolvers() {
    let resolve;
    let reject;
    const promise = new Promise((ok, no) => { resolve = ok; reject = no; });
    return { promise, resolve, reject };
  });
  // pdf.js, for its fonts, character maps and decoders, and for packed streams (Chrome 132,
  // Safari 18, Firefox 128).
  const bytes = async function bytes() { return new Uint8Array(await this.arrayBuffer()); };
  if (typeof Response === 'function') add(Response.prototype, 'bytes', bytes);
  if (typeof Blob === 'function') add(Blob.prototype, 'bytes', bytes);
  // pdf.js and three.js (Chrome 116, Safari 17.4, Firefox 124).
  if (typeof AbortSignal === 'function' && typeof AbortController === 'function') {
    add(AbortSignal, 'any', function any(signals) {
      const all = new AbortController();
      for (const s of signals) {
        if (s.aborted) { all.abort(s.reason); break; }
        s.addEventListener('abort', () => all.abort(s.reason), { once: true, signal: all.signal });
      }
      return all.signal;
    });
  }
  // Mermaid, for some kinds of diagram (Chrome 117, Safari 17.4, Firefox 119).
  add(Object, 'groupBy', function groupBy(items, keyOf) {
    const out = Object.create(null);
    let i = 0;
    for (const item of items) {
      const key = keyOf(item, i);
      i += 1;
      if (!(key in out)) out[key] = [];
      out[key].push(item);
    }
    return out;
  });
})();
