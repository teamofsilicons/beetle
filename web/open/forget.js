// Signing out: what the viewer and the front ends in it (Write, Calc) kept in this browser goes too:
// copies of documents, unsent edits, small pictures of files, files opened a moment ago. (Present's
// front end was here once: what it left behind still goes.)
import { files } from './files.js';

const KEYS = /^(silicon-(write|calc|present)|write\.|calc-)/;
export async function forgetOpened() {
  files.forget();
  for (const store of [() => localStorage, () => sessionStorage]) {
    try { const s = store(); for (const k of Object.keys(s)) if (KEYS.test(k)) s.removeItem(k); } catch { /* storage is off */ }
  }
  const work = [];
  try { work.push(caches.delete('beetle-preview-1')); } catch { /* none here */ }
  try {
    const all = await indexedDB.databases();
    for (const { name } of all) if (KEYS.test(name || '')) work.push(new Promise((ok) => { const r = indexedDB.deleteDatabase(name); r.onsuccess = r.onerror = r.onblocked = ok; }));
  } catch { /* a browser that can't list them */ }
  // A document still open somewhere can hold its database: leaving isn't kept waiting for it.
  await Promise.race([Promise.allSettled(work), new Promise((ok) => { setTimeout(ok, 1000); })]);
}
