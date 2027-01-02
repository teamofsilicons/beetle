// The yes a person gives before their first call, and what Beetle may say because of it. Nothing is drawn here
// (tabhost.js does that), so all of it is tried without a browser (test/call-notice.test.js).
//
// Silicons may see a person's camera only when the app says so, with each request that hands back a grant
// (`silicon_video: true`, server/ring.js), and it may say so only for somebody who agreed, in this browser, to
// today's notice. So that word is made in one place, from the yes as it is kept, at the moment of asking: a yes that
// was not kept (storage is off or full), an older one, or somebody else's is none.

// Which notice it is a yes to. When more is done with a call than they agreed to, it is another number, and everybody is asked
// again. Other words for the same are not.
const TODAY = '3';
const keyOf = (account) => `beetle:call-notice:${account}`;
const OLD = 'beetle:ring-notice';                  // the notice before silicons could see, whoever agreed to it here
const HERE = 'beetle:call-account';                // who is signed in in this browser, a space between them: a page left open from before is not asked for

export const TEXT = [
  'Every call is recorded and written down, so you can look up later what was said. Everyone who was on it can do that too. Video isn’t recorded.',
  'Silicon Ring keeps the recording, and Deepgram writes down what’s said. When a silicon is on the call, OpenAI hears it, and sees your camera or your screen while you share them.',
];
export const CHANGED = 'New since you agreed: silicons can now see your camera and your screen while you share them.';

export function callNotice(storage = () => globalThis.localStorage) {
  let account = '';
  const read = (key) => { try { return storage().getItem(key); } catch { return null; } };
  const keep = (key, value) => { try { storage().setItem(key, value); } catch { /* asked again next time */ } };
  const agreed = (who = account) => !!who && String(read(HERE) || '').split(' ').includes(who) && read(keyOf(who)) === TODAY;
  // `who`: the page's own account, or another one signed in here that is being called (each is asked itself).
  return {
    // Whose page this is, once that is known, and who else is signed in in this browser.
    of(id, all = []) { account = id || ''; if (account) keep(HERE, [...new Set([account, ...all])].join(' ')); },
    agreed,
    // They agreed to an older notice, so what is new is said first.
    before: (who = account) => !!read(OLD) || (!!who && Number(read(keyOf(who))) > 0 && !agreed(who)),
    agree(who = account) { if (who) keep(keyOf(who), TODAY); },
    // Asked once more before the next call (Settings → Calls). Until then no silicon may see them.
    again() { if (account) try { storage().removeItem(keyOf(account)); } catch { /* storage is off: it was never kept */ } },
    word: () => (agreed() ? { silicon_video: true } : {}),
  };
}
export const notice = callNotice();
