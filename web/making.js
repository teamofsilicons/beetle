// The two long requests that make a silicon: its account and files, then its deploy. Each can take minutes, and Beetle
// goes on with them when the line drops or a page stops waiting. So the page waits as long as they take, and when no
// answer comes it looks at what there is by then and asks again, which joins what runs (server/making.js): never one from
// the start. Apple's Making.swift, Windows' Making.cs and Android's Making.kt do the same.

// Said beside the step while Beetle can't be reached.
export const TRYING = 'No connection. Trying again…';
// Milliseconds: until it looks again, how long it goes on with no answer at all, and how long it waits altogether.
const EVERY = 2500, ALONE = 60_000, MOST = 15 * 60_000;
// What was asked for and never answered: it may be done all the same.
const left = new Set();

// The line dropped, or something between here and Beetle gave up waiting for it (its own answers have a code).
const noAnswer = (e) => !e.status || (e.status >= 502 && !e.code);
const ended = (message, hint) => Object.assign(new Error(message), { status: 0, hint, unfinished: true });

// `ask` is ui.js's api(path, { method, body }), which throws an ApiError.
export function makingWith(ask, { said = () => {}, wait = (ms) => new Promise((r) => setTimeout(r, ms)), now = () => performance.now(), open = left } = {}) {
  const at = (handle) => `/api/silicons/${encodeURIComponent(handle)}`;
  async function until(what, look, go) {
    const began = now();
    let silent = null;                                      // since when nothing answers
    for (;;) {
      try {
        if (open.has(what)) {
          const there = await look();
          silent = null;
          said('');
          if (there) { open.delete(what); return there; }
        }
        const answer = await go();
        open.delete(what);
        said('');
        return answer;
      } catch (e) {
        if (!('status' in e) || (!noAnswer(e) && e.code !== 'busy')) throw e;
        open.add(what);
        const t = now();
        if (e.code === 'busy') { silent = null; said(''); } else { silent ??= t; said(TRYING); }
        if (silent != null && t - silent >= ALONE) { said(''); throw ended('We can’t reach Beetle right now.', 'Is your internet on? Then try again: it goes on from where it stopped.'); }
        if (t - began >= MOST) throw ended('This is taking longer than usual.', 'Try again in a while. It goes on from where it stopped.');
      }
      await wait(EVERY);
    }
  }
  return {
    // The silicon, once its account is there.
    account: (handle, form) => until(`make ${handle}`, async () => {
      try { const s = await ask(at(handle)); return s.stage === 'setup' && s.role === 'custodian' ? s : null; } catch (e) { if (e.status === 404) return null; throw e; }
    }, () => ask('/api/silicons', { method: 'POST', body: form })),
    // The answer of its deploy. `was` is when it was deployed before, if it ever was.
    deploy: (handle, was) => until(`deploy ${handle}`, async () => {
      const s = await ask(at(handle));
      return s.stage === 'deployed' && s.deployedAt !== was ? { ok: true, silicon: s } : null;
    }, () => ask(`${at(handle)}/deploy`, { method: 'POST', body: {} })),
  };
}
