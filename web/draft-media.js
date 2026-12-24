// Each microphone delivery is its own commit. A crash loses at most the bytes the browser
// has not delivered or committed yet. Only the parent page has access to this database.
let opening;
function database() {
  if (!opening) opening = new Promise((resolve, reject) => {
    const req = indexedDB.open('beetle-composer', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('parts');
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      req.result.onversionchange = () => { req.result.close(); opening = null; };
      req.result.onclose = () => { opening = null; };
      resolve(req.result);
    };
  }).catch((e) => { opening = null; throw e; });
  return opening;
}

async function access(mode, operation) {
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('parts', mode, { durability: 'strict' });
    const req = operation(tx.objectStore('parts'));
    tx.oncomplete = () => resolve(req.result);
    tx.onabort = () => reject(tx.error);
  });
}

const span = (keys) => IDBKeyRange.bound(keys, [...keys, []]);
export const savePart = (account, key, ref, index, blob) =>
  access('readwrite', (store) => store.put(blob.slice(0, blob.size, blob.type), [account, key, ref, index]));

// Quota or private-mode failure: keep a complete copy for retries while the page is alive.
const held = new Map();
export function holdParts(account, key, ref, blob) {
  held.set(JSON.stringify([account, key, ref]), blob);
}

export async function readParts(account, key, ref, mime) {
  const copy = held.get(JSON.stringify([account, key, ref]));
  if (copy) return copy;
  const parts = await access('readonly', (store) => store.getAll(span([account, key, ref])));
  if (!parts.length) throw new Error('This file is unavailable on this device.');
  return new Blob(parts, { type: mime || parts[0].type });
}

export function forgetParts(...keys) {
  for (const k of held.keys()) {
    const id = JSON.parse(k);
    if (keys.every((v, i) => v === id[i])) held.delete(k);
  }
  return access('readwrite', (store) => store.delete(span(keys)));
}
