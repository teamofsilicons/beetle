// Finding a setting by its words. A thing that can be found is { title, about, words, where, go }:
// its name, the line under it, other words people look for it by, and the section it stands in.
// Nothing is drawn here, so it is tried without a browser (test/settings-find.test.js).

const plain = (s) => String(s || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const split = (s) => plain(s).split(/[^\p{L}\p{N}]+/u).filter(Boolean);

// How well one word someone typed fits a text: its start of a word counts more than the middle of one.
function fit(q, text) {
  const words = split(text);
  if (words.includes(q)) return 3;
  if (words.some((w) => w.startsWith(q))) return 2;
  return q.length > 2 && plain(text).includes(q) ? 1 : 0;
}

// Every word has to be somewhere in it. A hit in its name comes before one in its line, its section or its other words.
export function score(query, it) {
  const qs = split(query);
  if (!qs.length) return 0;
  let sum = 0;
  for (const q of qs) {
    const best = Math.max(fit(q, it.title) * 10, fit(q, it.words) * 6, fit(q, it.where) * 3, fit(q, it.about) * 2);
    if (!best) return 0;
    sum += best;
  }
  if (plain(it.title).startsWith(plain(query).trim())) sum += 15;
  return sum;
}

export function find(query, things, most = 24) {
  return things.map((it, i) => ({ it, i, n: score(query, it) })).filter((x) => x.n > 0)
    .sort((a, b) => b.n - a.n || a.i - b.i).slice(0, most).map((x) => x.it);
}
