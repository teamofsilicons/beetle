// An older browser, played by a new one: for checking that the viewer (web/open/) still draws on a
// browser a few years old after a library is updated. See "Older browsers" in docs/open-natively.md.
//
//   node test/standins/old-browser.js [port, 4811] [the port of the developer's Beetle's pages, 4748]
//
// It passes everything to those pages, but puts code that removes newer built-ins at
// the top of /open/old.js, which the stage runs before anything else and which goes at the top of
// the PDF worker. Open http://localhost:<port>/open/#… in a current Chrome, with the
// developer's Beetle started for pages there (--beetle-url http://localhost:<port>). The stage and the worker each
// say what was removed, and what is there again four seconds later, in the lines this prints.
// It cannot play an older browser's syntax, CSS, canvas or WebAssembly: only missing built-ins.
import http from 'node:http';

const PORT = Number(process.argv[2]) || 4811;
const UP = { host: '127.0.0.1', port: Number(process.argv[3]) || 4748 };
const strip = (origin) => `(() => {
  const gone = [];
  const del = (o, k) => { try { if (o && k in o && delete o[k]) gone.push(String(k)); } catch {} };
  const G = globalThis;
  for (const k of ['toHex', 'toBase64', 'setFromBase64', 'setFromHex']) del(Uint8Array.prototype, k);
  for (const k of ['fromBase64', 'fromHex']) del(Uint8Array, k);
  for (const k of ['withResolvers', 'try']) del(Promise, k);
  for (const k of ['sumPrecise', 'f16round']) del(Math, k);
  for (const k of ['getOrInsert', 'getOrInsertComputed']) { del(Map.prototype, k); del(WeakMap.prototype, k); }
  del(URL, 'parse');
  for (const k of ['union', 'intersection', 'difference', 'symmetricDifference', 'isSubsetOf', 'isSupersetOf', 'isDisjointFrom']) del(Set.prototype, k);
  del(Array, 'fromAsync'); del(Object, 'groupBy'); del(Map, 'groupBy'); del(Error, 'isError'); del(RegExp, 'escape');
  del(G, 'Float16Array'); del(DataView.prototype, 'getFloat16'); del(DataView.prototype, 'setFloat16');
  if (G.Iterator) { for (const k of ['map', 'filter', 'take', 'drop', 'flatMap', 'reduce', 'toArray', 'forEach', 'some', 'every', 'find']) del(G.Iterator.prototype, k); del(G.Iterator, 'from'); del(G.Iterator, 'concat'); del(G, 'Iterator'); }
  for (const C of [G.Response, G.Blob, G.Request]) if (C) del(C.prototype, 'bytes');
  del(G.AbortSignal, 'any');
  if (G.ReadableStream) { del(ReadableStream.prototype, Symbol.asyncIterator); del(ReadableStream.prototype, 'values'); del(ReadableStream, 'from'); }
  for (const k of ['ImageDecoder', 'DisposableStack', 'AsyncDisposableStack', 'requestIdleCallback', 'scheduler', 'SuppressedError']) del(G, k);
  for (const N of [G.Navigator, G.WorkerNavigator]) if (N) { del(N.prototype, 'gpu'); del(N.prototype, 'userAgentData'); }
  if (G.Document) del(Document, 'parseHTMLUnsafe');
  if (G.Element) del(Element.prototype, 'setHTMLUnsafe');
  if (G.Intl) del(Intl, 'DurationFormat');
  del(JSON, 'rawJSON'); del(JSON, 'isRawJSON'); del(Atomics, 'pause');
  const where = typeof document === 'undefined' ? 'worker' : 'stage';
  const say = (when) => { const native = (f) => (typeof f !== 'function' ? 'missing' : /\\[native code\\]/.test(Function.prototype.toString.call(f)) ? 'NATIVE' : 'filled');
    const now = { toHex: native(Uint8Array.prototype.toHex), fromBase64: native(Uint8Array.fromBase64), withResolvers: native(Promise.withResolvers), promiseTry: native(Promise.try), sumPrecise: native(Math.sumPrecise), getOrInsert: native(Map.prototype.getOrInsert), urlParse: native(URL.parse), bytes: native(Response.prototype.bytes), any: native(AbortSignal.any), groupBy: native(Object.groupBy), Iterator: native(G.Iterator), setUnion: native(Set.prototype.union) };
    fetch(${JSON.stringify(origin)} + '/__seen', { method: 'POST', body: JSON.stringify({ where, when, removed: gone.length, now }) }).catch(() => {}); };
  say('at start'); setTimeout(() => say('after 4 s'), 4000);
})();
`;

http.createServer((req, res) => {
  const origin = `http://localhost:${PORT}`;
  const path = req.url.split('?')[0];
  const cors = { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' };
  if (path === '/__seen') {
    if (req.method === 'OPTIONS') { res.writeHead(204, { ...cors, 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': '*' }); res.end(); return; }
    let body = '';
    req.on('data', (c) => { if (body.length < 4000) body += c; });
    req.on('end', () => { console.log(body); res.writeHead(204, cors); res.end(); });
    return;
  }
  const up = http.request({ ...UP, method: req.method, path: req.url, headers: { ...req.headers, host: `localhost:${UP.port}`, 'accept-encoding': 'identity' } }, (r) => {
    if (path === '/open/old.js' && r.statusCode === 200) {
      let text = '';
      r.setEncoding('utf8');
      r.on('data', (c) => { text += c; });
      r.on('end', () => { res.writeHead(200, { ...cors, 'Content-Type': 'text/javascript; charset=utf-8' }); res.end(strip(origin) + text); });
      return;
    }
    const headers = { ...r.headers, 'cache-control': 'no-store' };
    delete headers.etag;
    delete headers['last-modified'];
    res.writeHead(r.statusCode, headers);
    r.pipe(res);
  });
  up.on('error', () => { res.writeHead(502); res.end(); });
  req.pipe(up);
}).listen(PORT, '127.0.0.1', () => console.log(`An older browser's Beetle: http://localhost:${PORT}/open/  (process ${process.pid})`));
