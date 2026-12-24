// Builds Beetle's emoji list and its ternlight vectors (one per emoji, int8).
const fs = require('fs');
const { embed } = require('./tl/package/pkg-node/tern_engine.js');
const db = JSON.parse(fs.readFileSync('gemoji.json', 'utf8'));
const out = process.argv[2];
const cats = [...new Set(db.map((e) => e.category))];
const rows = [];
const vec = new Int8Array(db.length * 384);
const t0 = Date.now();
db.forEach((e, i) => {
  const words = [...new Set([...e.tags, ...e.aliases.map((a) => a.replace(/_/g, ' '))])].filter((w) => w !== e.description);
  const text = `${e.description}${words.length ? `: ${words.join(', ')}` : ''}`;
  const v = embed(text);
  for (let k = 0; k < 384; k += 1) vec[i * 384 + k] = Math.max(-127, Math.min(127, Math.round(v[k] * 127)));
  rows.push([e.emoji, e.description, e.aliases, cats.indexOf(e.category), e.tags]);
});
fs.writeFileSync(`${out}/emoji.json`, JSON.stringify({ dim: 384, categories: cats, items: rows }));
fs.writeFileSync(`${out}/emoji.vec`, Buffer.from(vec.buffer));
console.log(db.length, 'emoji', Date.now() - t0, 'ms');
// a quick look at what the search finds
const q = (s) => { const v = embed(s); const sc = rows.map((r, i) => { let d = 0; for (let k = 0; k < 384; k += 1) d += v[k] * vec[i * 384 + k]; return [d / 127, r[0], r[1]]; }).sort((a, b) => b[0] - a[0]).slice(0, 8); console.log(s, '->', sc.map((x) => `${x[1]} ${x[0].toFixed(2)}`).join('  ')); };
['happy', 'smile', 'sad', 'love', 'party', 'thinking', 'fire', 'thank you', 'angry', 'dog', 'laughing so hard', 'tired', 'ok', 'money'].forEach(q);
