// The yes to today's call notice, and the word Beetle says to Ring because of it (web/call-notice.js): silicons may
// see a person's camera only once that very person agreed to it in this browser, and never otherwise.
// Run from the project folder: node --test test/
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { callNotice, TEXT, CHANGED } from '../web/call-notice.js';

const WORD = { silicon_video: true };
// A browser's storage, which its pages share. `full`: nothing more goes in. `off`: it can't even be looked at.
function browser(kept = {}) {
  const b = { kept: new Map(Object.entries(kept)), full: false, off: false };
  const storage = { getItem: (k) => b.kept.get(k) ?? null, setItem(k, v) { if (b.full) throw new Error('QuotaExceededError'); b.kept.set(k, String(v)); } };
  b.page = (account) => { const n = callNotice(() => { if (b.off) throw new Error('SecurityError'); return storage; }); if (account !== undefined) n.of(account); return n; };
  return b;
}

test('no yes, no word; with it, every time, on every page of theirs', () => {
  const b = browser();
  const n = b.page('c:ana');
  assert.deepEqual([n.agreed(), n.before(), n.word()], [false, false, {}]);
  n.agree();
  assert.deepEqual([n.agreed(), n.word(), n.word()], [true, WORD, WORD]);
  assert.deepEqual(b.page('c:ana').word(), WORD);
});

test('a yes to the older notice is none: they are asked again and told what changed, and it stays kept', () => {
  const b = browser({ 'beetle:ring-notice': '1' });
  const n = b.page('c:ana');
  assert.deepEqual([n.agreed(), n.before(), n.word()], [false, true, {}]);
  n.agree();
  assert.deepEqual([n.agreed(), n.word()], [true, WORD]);
  assert.equal(b.kept.get('beetle:ring-notice'), '1');
});

test('so is a yes to the notice that said nothing of a shared screen', () => {
  const b = browser({ 'beetle:call-notice:c:ana': '2' });
  const n = b.page('c:ana');
  assert.deepEqual([n.agreed(), n.before(), n.word(), b.page('c:bo').before()], [false, true, {}, false]);
});

test('another account is asked itself, and a page left open from the one before says nothing more', () => {
  const b = browser();
  const ana = b.page('c:ana');
  ana.agree();
  const bo = b.page('c:bo');                       // signed in in the same browser: every page asks as Bo now
  assert.deepEqual([bo.agreed(), bo.word(), ana.agreed(), ana.word()], [false, {}, false, {}]);
  ana.agree();
  assert.deepEqual([bo.word(), ana.word()], [{}, {}]);
  bo.agree();
  assert.deepEqual(bo.word(), WORD);
  assert.deepEqual(b.page('c:ana').word(), WORD, 'Ana again: her yes is still hers');
  assert.deepEqual(bo.word(), {});
});

test('a page that doesn’t know whose it is, and one that can keep nothing, never say it', () => {
  const b = browser();
  for (const account of [undefined, null, '']) {
    const n = b.page(account);
    n.agree();
    assert.deepEqual([n.agreed(), n.word()], [false, {}]);
  }
  assert.equal(b.kept.size, 0);
  b.full = true;
  const full = b.page('c:ana');
  full.agree();
  assert.deepEqual([full.agreed(), full.word()], [false, {}]);
  b.full = false;
  const n = b.page('c:ana');
  n.agree();
  b.off = true;
  assert.deepEqual([n.agreed(), n.before(), n.word()], [false, false, {}]);
  assert.doesNotThrow(() => { n.agree(); b.page('c:ana'); });
});

test('a yes to another notice than today’s, older or newer, is not one to this', () => {
  for (const kept of ['1', '2', '4', 'true', '']) assert.deepEqual(browser({ 'beetle:call-notice:c:ana': kept }).page('c:ana').word(), {});
});

test('it says what happens to the sound and the video, and every request that brings a grant goes by it', () => {
  assert.deepEqual([...TEXT, CHANGED], [
    'Every call is recorded and written down, so you can look up later what was said. Everyone who was on it can do that too. Video isn’t recorded.',
    'Silicon Ring keeps the recording, and Deepgram writes down what’s said. When a silicon is on the call, OpenAI hears it, and sees your camera or your screen while you share them.',
    'New since you agreed: silicons can now see your camera and your screen while you share them.',
  ]);
  // The page's own code: the word comes from the kept yes alone, with each of the requests a grant comes back from.
  const page = fs.readFileSync(new URL('../web/tabhost.js', import.meta.url), 'utf8');
  const asks = page.split('\n').filter((l) => /method: 'POST', body: oncall\.mine\(/.test(l));
  assert.equal(asks.length, 5, 'joined again, moved here, answered, a group’s call joined, placed');
  for (const l of asks) assert.match(l, /notice\.word\(\)/);
  assert.doesNotMatch(page, /silicon_video\s*:/, 'and is written nowhere else');
});
