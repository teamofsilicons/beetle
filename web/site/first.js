// The name someone gave their first silicon on the landing page, kept in this browser until "New silicon"
// opens (web/create.js). The same name always has the same creature.
import { isColourful } from '../avatar.js';

const KEY = 'beetle:first';
const DAY = 86400000;

export function seedOf(name) {
  for (let n = 0; ; n++) {
    let h = 2166136261 ^ n; let hex = '';
    for (let part = 0; part < 4; part++) {
      for (const c of `${name}/${part}`) h = Math.imul(h ^ c.codePointAt(0), 16777619);
      h ^= h >>> 13; h = Math.imul(h, 1540483477); h ^= h >>> 15;
      hex += (h >>> 0).toString(16).padStart(8, '0');
    }
    const seed = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-${'89ab'[parseInt(hex[16], 16) & 3]}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
    if (isColourful(seed)) return seed;
  }
}
export function keepFirst(first) {
  try { localStorage.setItem(KEY, JSON.stringify({ ...first, at: Date.now() })); } catch { /* it is typed again */ }
}
// Given once: a second silicon starts empty.
export function takeFirst() {
  try {
    const first = JSON.parse(localStorage.getItem(KEY));
    localStorage.removeItem(KEY);
    return first && typeof first.name === 'string' && /^[0-9a-f-]{36}$/.test(first.seed) && Date.now() - first.at < DAY ? { name: first.name.slice(0, 60), seed: first.seed } : null;
  } catch { return null; }
}
