// The yes a person gives before their first call, and what Beetle may say because of it. Nothing is drawn here
// (tabhost.js does that), so all of it is tried without a browser (test/call-notice.test.js).
//
// Silicons may see a person's camera only when the app says so, with each request that hands back a grant
// (`silicon_video: true`, server/ring.js), and it may say so only for somebody who agreed, in this browser, to
// today's notice. So that word is made in one place, from the yes as it is kept, at the moment of asking: a yes that
// was not kept (storage is off or full), an older one, or somebody else's is none.

// Which notice it is a yes to. Said differently, it is another number, and everybody is asked again.
const TODAY = '3';
const keyOf = (account) => `beetle:call-notice:${account}`;
const OLD = 'beetle:ring-notice';                  // the notice before silicons could see, whoever agreed to it here
const HERE = 'beetle:call-account';                // who is signed in in this browser, a space between them: a page left open from before is not asked for

export const TEXT = [
  'Silicon Ring records and transcribes every call. Everyone on it can play it back and read the transcript. Video is not recorded.',
  'Deepgram transcribes what is said. When a silicon is on the call, OpenAI hears it, and sees your video while your camera is on, or the screen you share.',
];
export const CHANGED = 'This has changed: silicons can now see video and shared screens on calls.';

export function callNotice(storage = () => globalThis.localStorage) {
  let account = '';
  const read = (key) => { try { return storage().getItem(key); } catch { return null; } };
  const keep = (key, value) => { try { storage().setItem(key, value); } catch { /* asked again next time */ } };
  const agreed = () => !!account && String(read(HERE) || '').split(' ').includes(account) && read(keyOf(account)) === TODAY;
  return {
    // Whose page this is, once that is known, and who else is signed in in this browser.
    of(id, all = []) { account = id || ''; if (account) keep(HERE, [...new Set([account, ...all])].join(' ')); },
    agreed,
    // They agreed to an older notice, so what is new is said first.
    before: () => !!read(OLD) || (!!account && Number(read(keyOf(account))) > 0 && !agreed()),
    agree() { if (account) keep(keyOf(account), TODAY); },
    // Asked once more before the next call (Settings → Calls). Until then no silicon may see them.
    again() { if (account) try { storage().removeItem(keyOf(account)); } catch { /* storage is off: it was never kept */ } },
    word: () => (agreed() ? { silicon_video: true } : {}),
  };
}
export const notice = callNotice();
