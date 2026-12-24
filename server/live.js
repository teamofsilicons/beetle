// A silicon at work on what a carbon just asked, followed on their iPhone's lock screen (a Live
// Activity) after Beetle left the screen. While the app runs it keeps the activity current itself;
// it hands Beetle the activity's own push token, and from then Beetle tells the activity each step
// (not more than once in two seconds) and ends it when the answer comes. Nothing is kept on disk:
// an activity lives minutes, and one Beetle forgot (a restart) ends by itself on the phone.
//
// What the activity is told, always all five: { label, steps, done, finished, answer }.
import * as apns from './apns.js';
import * as mutes from './mutes.js';
import * as silicons from './silicons.js';
import * as sup from './supervisor.js';
import { bad } from './util.js';

const PATIENCE = 15 * 60 * 1000;           // as long as the app itself waits for an answer
const EVERY = 2000;
const follows = new Map();                 // `${carbon}\n${handle}` -> what is followed

const over = (step) => ['completed', 'done', 'failed', 'error', 'cancelled'].includes(step.status);
const words = (s, n = 140) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? `${s.slice(0, n - 1)}…` : s; };

export function stateOf(steps, { finished = false, answer = '' } = {}) {
  const now = steps.findLast((s) => !over(s)) || steps[steps.length - 1];
  return {
    label: finished ? 'Answered' : words(now?.label, 60) || 'Thinking',
    steps: steps.length,
    done: finished ? steps.length : steps.filter(over).length,
    finished,
    answer: words(answer),
  };
}

function tell(f, state, end) {
  const at = Math.floor(Date.now() / 1000);
  return apns.send({
    token: f.token, env: f.env, type: 'liveactivity', kind: 'push-type.liveactivity',
    // Apple budgets the pushes it treats as urgent: only the answer is.
    priority: end ? 10 : 5, ttl: end ? 3600 : 60,
    payload: { aps: { timestamp: at, event: end ? 'end' : 'update', 'content-state': state, ...(end ? { 'dismissal-date': at + 120 } : { 'stale-date': at + 300 }) } },
  }).catch(() => 'failed');
}

function soon(f) {
  if (f.timer || f.ended) return;
  f.timer = setTimeout(async () => {
    f.timer = null;
    f.toldAt = Date.now();
    if (await tell(f, stateOf([...f.steps.values()]), false) === 'gone') drop(f);
  }, Math.max(0, EVERY - (Date.now() - f.toldAt)));
  f.timer.unref();
}

function drop(f) {
  f.ended = true;
  clearTimeout(f.timer);
  clearTimeout(f.patience);
  f.off?.();
  if (follows.get(f.name) === f) follows.delete(f.name);
}

function end(f, answer) {
  if (f.ended) return;
  const state = stateOf([...f.steps.values()], { finished: true, answer });
  drop(f);
  tell(f, state, true);
}

// The app's Live Activity for `key`'s silicon can be pushed to at `token`.
export function follow(session, key, body) {
  const handle = /^s:(.+)$/.exec(String(key || ''))?.[1];
  if (!handle) throw bad('Only a silicon’s work is followed.');
  const token = String(body?.token || '');
  if (!/^[0-9a-f]{32,800}$/i.test(token)) throw bad('That is not a Live Activity’s push token.');
  silicons.reachable(session, handle);
  const carbon = session.account.id;
  const name = `${carbon}\n${handle}`;
  const had = follows.get(name);
  if (had) drop(had);
  // A muted chat's work is not followed on a lock screen (mutes.js): the app ends its activity.
  if (mutes.muted(carbon, `s:${handle}`)) return { ok: true, push: false, muted: true };
  const f = { name, token, env: body?.env === 'development' ? 'development' : 'production', steps: new Map(), toldAt: 0, timer: null, ended: false };
  follows.set(name, f);
  const h = sup.history(handle, carbon, 3);
  for (const s of h.live?.steps || []) if (s?.id) f.steps.set(s.id, s);
  f.off = sup.subscribe(handle, (e) => {
    if (e.carbon !== carbon) return;
    // Muted since it was followed: the activity ends at its next word, without one more step shown.
    if (mutes.muted(carbon, `s:${handle}`)) { if (String(e.type || '').startsWith('turn.')) end(f, ''); return; }
    if (e.type === 'turn.start') { f.steps.clear(); soon(f); }
    else if (e.type === 'turn.step' && e.step?.id) { f.steps.set(e.step.id, e.step); soon(f); }
    else if (e.type === 'turn.end') end(f, e.entry?.text || '');
  });
  f.patience = setTimeout(() => end(f, ''), PATIENCE);
  f.patience.unref();
  // The answer came while the app was handing the token over: the activity ends now.
  const last = h.entries[h.entries.length - 1];
  if (!h.live && last && last.role !== 'user') end(f, last.text || '');
  else if (f.steps.size) soon(f);
  return { ok: true, push: apns.enabled() };
}

export function unfollow(session, key) {
  const handle = /^s:(.+)$/.exec(String(key || ''))?.[1];
  const f = handle && follows.get(`${session.account.id}\n${handle}`);
  if (f) drop(f);
  return { ok: true };
}

export const following = (carbon, handle) => follows.has(`${carbon}\n${handle}`);
