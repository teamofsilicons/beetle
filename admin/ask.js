// Asking Beetle's server: every look and every change of the panel goes through here. An answer that says "not you" or
// "nobody can be asked" is the door's business, whoever asked (app.js draws it).

export class Trouble extends Error {
  constructor(status, error = {}) {
    super(error.message || (status ? 'Something went wrong.' : 'Beetle can’t be reached.'));
    Object.assign(this, { status, code: error.code || (status ? 'failed' : 'unreachable'), hint: error.hint || (status ? '' : 'Look at your connection, and try again.'), details: error.details || {}, account: error.account || null });
  }
}

let atTheDoor = () => {};
export const onDoor = (fn) => { atTheDoor = fn; };
const DOOR = new Set(['signed_out', 'not_a_member', 'cannot_ask']);

async function send(path, options, { door = true } = {}) {
  let r;
  try { r = await fetch(path, { credentials: 'same-origin', cache: 'no-store', redirect: 'error', ...options }); } catch (e) {
    if (e?.name === 'AbortError') throw e;
    throw new Trouble(0);
  }
  const body = await r.json().catch(() => null);
  if (r.ok && body) return body;
  const trouble = new Trouble(r.status, body?.error);
  if (door && DOOR.has(trouble.code)) atTheDoor(trouble);
  throw trouble;
}

// `quiet`: the page looks again by itself, which keeps nobody signed in.
export function ask(name, query = {}, { quiet = false, signal, door } = {}) {
  const q = new URLSearchParams(Object.entries({ ...query, ...(quiet ? { quiet: 1 } : {}) }).filter(([, v]) => v !== '' && v != null));
  return send(`/api/admin/${name}${q.size ? `?${q}` : ''}`, { signal }, { door });
}
export const tell = (name, body = {}) => send(`/api/admin/${name}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
