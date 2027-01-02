// Finds an emoji by its name, its tags and what it means, on this device and within a millisecond.
// Everything it knows is in vendor/emoji/emoji.find (made by build.py there, which says how it is laid out):
// every word that leads to an emoji, and 64 numbers for what each word and each emoji means. Nothing typed
// leaves the device, and no model runs on it: a phrase means the sum of its words.
// The Mac, iPhone, Windows and Android apps have the same finder (EmojiFinder there) and read the same file:
// change all of them together. test/emoji.test.js holds the finds they all have to make.

// Letters, digits and + alone: "ship it", "Ship_it" and "shipit" are one. -1 is a name of its own.
export const keyOf = (s) => {
  const t = String(s || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  return t.trim() === '-1' ? '-1' : t.replace(/[^a-z0-9+]/g, '');
};
const wordsOf = (s) => String(s || '').split(/[\s_-]+/).map(keyOf).filter(Boolean);

export class EmojiFinder {
  constructor(buf) {
    const v = new DataView(buf);
    if (v.getUint32(0, true) !== 0x31464542) throw new Error('Not an emoji.find');
    const [D, E, V, P, T] = [v.getUint16(4, true), v.getUint16(6, true), v.getUint32(8, true), v.getUint32(12, true), v.getUint32(16, true)];
    let at = 20;
    const take = (Kind, n) => { const a = new Kind(buf, at, n); at += a.byteLength; return a; };
    Object.assign(this, { D, E, V });
    this.starts = take(Uint32Array, V + 1);
    this.posts = take(Uint32Array, V + 1);
    this.rare = take(Uint16Array, V);
    this.to = take(Uint16Array, P);
    this.strong = take(Uint8Array, P);
    this.like = take(Int8Array, E);
    this.emoji = take(Int8Array, E * D);
    this.words = take(Int8Array, V * D);
    this.text = new TextDecoder().decode(take(Uint8Array, T));
    this.long = new Float32Array(E);                       // how long each emoji's row of numbers is
    for (let i = 0; i < E; i += 1) { let n = 0; for (let k = 0; k < D; k += 1) n += this.emoji[i * D + k] ** 2; this.long[i] = Math.sqrt(n); }
  }

  word(i) { return this.text.slice(this.starts[i], this.starts[i + 1]); }
  // The words that begin with `k`: from, up to. They are sorted.
  range(k) {
    const first = (past) => {
      let [lo, hi] = [0, this.V];
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        const w = this.text.slice(this.starts[mid], Math.min(this.starts[mid + 1], this.starts[mid] + k.length));
        if (w < k || (past && w === k)) lo = mid + 1; else hi = mid;
      }
      return lo;
    };
    return [first(false), first(true)];
  }

  // Whether several words, so far, may be a name or a phrase known here: ":ship i" goes on, ":done see you" is a sentence.
  begins(q) {
    const k = keyOf(q);
    if (!k) return false;
    const [from, to] = this.range(k);
    for (let i = from; i < to; i += 1) if (this.rare[i] >= 32768) return true;
    return false;
  }

  // What the words mean, as one row of numbers; null when none is known. One still being typed counts as
  // the three most used that begin with it.
  meaning(q) {
    const sum = new Float64Array(this.D);
    let any = false;
    const put = (i, much) => {
      const at = i * this.D;
      let n = 0;
      for (let k = 0; k < this.D; k += 1) n += this.words[at + k] ** 2;
      if (!n) return;
      n = much / Math.sqrt(n);
      for (let k = 0; k < this.D; k += 1) sum[k] += this.words[at + k] * n;
      any = true;
    };
    const look = (k, open) => {
      const [from, to] = this.range(k);
      if (from === to) return;
      if (this.starts[from + 1] - this.starts[from] === k.length) { put(from, 1); return; }
      if (!open || k.length < 2) return;
      const best = [];
      for (let i = from; i < to; i += 1) {
        const r = this.rare[i] & 32767;
        let n = best.length;
        while (n > 0 && r < best[n - 1][0]) n -= 1;
        if (n < 3) { best.splice(n, 0, [r, i]); if (best.length > 3) best.pop(); }
      }
      best.forEach(([, i], n) => put(i, 1 / (n + 1)));
    };
    const whole = keyOf(q);
    const [from, to] = this.range(whole);
    const all = wordsOf(q);
    if (from < to || all.length < 2) look(whole, true);
    else all.forEach((w, n) => look(w, n === all.length - 1));
    return any ? sum : null;
  }

  // The places (in emoji.json) of those that fit, best first: its name, then its tags and what people mean
  // by the word, then what means nearly the same.
  find(q, most = 40) {
    const k = keyOf(q);
    if (!k) return [];
    const score = new Float32Array(this.E);
    const byWord = (key, much) => {
      const [from, to] = this.range(key);
      for (let i = from; i < to; i += 1) {
        const size = this.starts[i + 1] - this.starts[i];
        const whole = size === key.length;
        for (let p = this.posts[i]; p < this.posts[i + 1]; p += 1) {
          // A name, or what people mean by it, typed in full: that first, in its order. Else a begun name before a begun tag.
          const n = this.strong[p];
          const s = much * (whole ? (n === 255 ? 3 : n >= 180 ? 1 + (n - 180) / 75 : n / 255) : (0.3 + 0.35 * (key.length / size)) * (n / 255) + (n === 255 ? 0.1 : 0));
          if (s > score[this.to[p]]) score[this.to[p]] = s;
        }
      }
    };
    byWord(k, 1);
    const all = wordsOf(q);
    if (all.length > 1) for (const w of all) if (w.length > 2) byWord(w, 0.5);
    const v = this.meaning(q);
    let size = 0;
    if (v) for (const x of v) size += x * x;
    size = Math.sqrt(size);
    const found = [];
    for (let i = 0; i < this.E; i += 1) {
      let s = score[i];
      if (v && this.long[i]) {
        let dot = 0;
        for (let n = 0, at = i * this.D; n < this.D; n += 1) dot += v[n] * this.emoji[at + n];
        const near = dot / (size * this.long[i]);
        if (near > 0.4) s += (near - 0.4) * 0.9;
      }
      if (s > 0) found.push([s + this.like[i] / 1000, i]);
    }
    found.sort((a, b) => b[0] - a[0] || a[1] - b[1]);
    return found.slice(0, most).map(([, i]) => i);
  }
}

// Beside the emoji, `list` is emoji.json: { categories, items: [[emoji, about, [names], category, [tags]]] }.
// The name shown with one: the one that was typed, or begun; else its first.
export function nameFor(item, q) {
  const k = keyOf(q);
  return item[2].find((n) => keyOf(n) === k) || item[2].filter((n) => keyOf(n).startsWith(k)).sort((a, b) => a.length - b.length)[0] || item[2][0];
}
