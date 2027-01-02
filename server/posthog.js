// Sending to PostHog, and deleting there. It knows nothing of Beetle: what may be sent is decided in measure.js.
//
// Nobody waits for any of this. send() puts an event in a list and returns. Every ten seconds, or at a hundred events, one
// request goes out, never two at once. With nothing waiting there is no timer and no request. An answer that doesn't
// come, or says "later", is tried again more and more slowly with the same event ids, so nothing counts twice. What is
// left when Beetle stops waits in a file for its next start.
//
// Deleting is a promise made to somebody, so it is kept until PostHog said yes, over restarts too. It is asked a second
// time an hour later: PostHog deletes what it had when it was asked, and something may still have been on its way.
//
// PostHog's side of it: https://posthog.com/docs/api/capture and https://posthog.com/docs/api/persons
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import zlib from 'node:zlib';
import { readJson, readJsonl, writeJson } from './util.js';

const gzip = promisify(zlib.gzip);
const AGENT = 'beetle-server/1';
const LATER = new Set([404, 408, 429]);                    // and every 5xx
// An event as PostHog takes it. `ip`: where it looks up the country, region and city, and then lets go of the address (its
// setting "discard client IP data"). Without one nothing is looked up, or it would be this server's place.
const sent = ({ person, ip, ...e }) => ({ ...e, properties: { ...e.properties, ...(ip ? { $ip: ip } : { $geoip_disable: true }) }, options: { process_person_profile: person } });

// The times are there to be made short in tests.
export function connect({ token, sendUrl, dir, url = '', project = '', deleteKey = '', readKey = '', log = (text) => console.error(`[beetle] ${text}`),
  every = 10000, atOnce = 100, most = 5000, answerIn = 10000, again = 5000, longest = 15 * 60e3, whenFull = 3600e3, secondDelete = 3600e3 } = {}) {
  const queueFile = path.join(dir, 'queue.jsonl');
  const deletesFile = path.join(dir, 'deletes.json');
  let queue = [];
  let flight = null;                       // what is being sent, until PostHog has it: { id, tries, events }
  let asking = null;                       // the request that is out now, a promise
  let stop = null;                         // ends it
  let timer = null;
  let quietUntil = 0;
  let wait = again;
  let closed = false;
  const counts = { sent: 0, dropped: 0, lastSent: null, trouble: null };
  const trouble = (why) => { counts.trouble = { at: new Date().toISOString(), why }; };
  const said = new Set();                  // one line in the log for each kind of trouble, until it is over
  const sayOnce = (key, text) => { if (said.has(key)) return; said.add(key); log(text); };
  const over = (...keys) => { for (const k of keys.length ? keys : said) if (keys.length || !k.startsWith('delete')) said.delete(k); };

  // ---------- sending ----------

  const jitter = (ms) => Math.round(ms * (0.75 + Math.random() / 2));
  const size = () => queue.length + (flight?.events.length || 0);
  function plan() {
    if (closed || asking || !size()) return;
    clearTimeout(timer);
    const soon = flight || queue.length >= atOnce ? 0 : every;
    timer = setTimeout(go, Math.min(whenFull, Math.max(soon, quietUntil - Date.now())));     // never longer, whatever a clock did
    timer.unref?.();
  }
  function send(event) {
    if (closed) return;
    queue.push(event);
    while (size() > most) {                // the oldest go first
      if (flight?.events.length && !asking) flight.events.shift(); else queue.shift();
      counts.dropped += 1;
      sayOnce('most', `More than ${most} events wait for PostHog. The oldest are let go.`);
    }
    if (!timer || queue.length === atOnce) plan();
  }
  function go() {
    clearTimeout(timer);
    timer = null;
    if (asking) return asking;
    if (flight && !flight.events.length) flight = null;
    if (!flight) {
      if (!queue.length) return null;
      flight = { id: crypto.randomUUID(), tries: 0, events: queue.splice(0, atOnce) };
    }
    asking = post().catch((e) => { trouble('not_understood'); sayOnce('odd', `Sending to PostHog went wrong here: ${e?.name || 'error'}.`); flight = null; })
      .finally(() => { asking = null; stop = null; plan(); });
    return asking;
  }
  const later = (why, ms = null) => {
    trouble(why);
    quietUntil = Date.now() + (ms ?? jitter(wait));
    if (ms == null) wait = Math.min(longest, wait * 2);
  };
  const letGo = (why, text) => {
    trouble(why);
    counts.dropped += flight.events.length;
    flight = null;
    sayOnce(why, text);
  };
  async function post() {
    const f = flight;
    f.tries += 1;
    const body = await gzip(JSON.stringify({ created_at: new Date().toISOString(), batch: f.events.map(sent) }));
    if (flight !== f) return undefined;     // Beetle stopped meanwhile
    stop = new AbortController();
    const late = setTimeout(() => stop?.abort(), answerIn);
    let status = 0;
    let head = null;
    let answer = null;
    try {
      const r = await fetch(`${sendUrl}/i/v1/analytics/events`, {
        method: 'POST', body, signal: stop.signal, redirect: 'error',
        headers: {
          Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'Content-Encoding': 'gzip', 'User-Agent': AGENT, 'PostHog-Sdk-Info': AGENT,
          'PostHog-Request-Id': f.id, 'PostHog-Attempt': String(f.tries), 'PostHog-Request-Timestamp': new Date().toISOString(),
        },
      });
      status = r.status;
      head = r.headers;
      answer = await r.json().catch(() => null);
    } catch { /* no answer */ } finally { clearTimeout(late); }
    if (flight !== f) return undefined;
    if (status >= 200 && status < 300) {
      wait = again;
      over();
      const results = answer?.results;
      if (!results || typeof results !== 'object') return letGo('no_results', 'PostHog took events without saying what became of them. They are not sent again.');
      const left = f.events.filter((e) => results[e.uuid]?.result === 'retry');
      const lost = f.events.filter((e) => results[e.uuid]?.result === 'drop').length;
      counts.dropped += lost;
      counts.sent += f.events.length - left.length - lost;
      counts.lastSent = new Date().toISOString();
      counts.trouble = null;
      if (lost) { trouble('refused'); sayOnce('refused', `PostHog let go ${lost} of ${f.events.length} events.`); }
      if (left.length) { f.events = left; later('again'); } else flight = null;
      return undefined;
    }
    if (!status || LATER.has(status) || status >= 500) {
      const asked = Number(head?.get('retry-after'));
      return later(status ? `answer_${status}` : 'no_answer', asked > 0 ? Math.min(asked * 1000, whenFull) : null);
    }
    if (status === 402) {                  // the plan is used up
      letGo('full', 'PostHog’s plan is used up. Events are let go, and it is asked again in an hour.');
      quietUntil = Date.now() + whenFull;
      return undefined;
    }
    return letGo(`answer_${status}`, `PostHog refused events (${status}). They are let go.`);
  }

  // ---------- deleting ----------

  // id -> { left: how many more times to ask, at: when next, wait }
  const deletes = new Map(Object.entries(readJson(deletesFile, {})));
  let deleteTimer = null;
  let deleting = null;
  const saveDeletes = () => { if (deletes.size) writeJson(deletesFile, Object.fromEntries(deletes)); else fs.rmSync(deletesFile, { force: true }); };
  const canDelete = !!(deleteKey && project && url);
  function planDeletes() {
    clearTimeout(deleteTimer);
    if (closed || deleting || !deletes.size) return;
    if (!canDelete) { sayOnce('delete_key', 'Somebody’s counts are to be deleted at PostHog, and there is no key for it (BEETLE_POSTHOG_DELETE_KEY, BEETLE_POSTHOG_PROJECT). It waits.'); return; }
    deleteTimer = setTimeout(() => { deleting = askDelete().finally(() => { deleting = null; planDeletes(); }); }, Math.max(0, Math.min(3600e3, ...[...deletes.values()].map((d) => d.at - Date.now()))));
    deleteTimer.unref?.();
  }
  async function askDelete() {
    const due = [...deletes].filter(([, d]) => d.at <= Date.now()).slice(0, 1000);
    if (!due.length) return;
    let status = 0;
    let errors = [];
    try {
      const r = await fetch(`${url}/api/projects/${project}/persons/bulk_delete/`, {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(answerIn), body: JSON.stringify({ distinct_ids: due.map(([id]) => id), delete_events: true }),
        headers: { Authorization: `Bearer ${deleteKey}`, 'Content-Type': 'application/json', Accept: 'application/json', 'User-Agent': AGENT },
      });
      status = r.status;
      errors = (await r.json().catch(() => null))?.deletion_errors || [];
    } catch { /* no answer */ }
    const ok = status >= 200 && status < 300 && !errors.length;
    if (!ok) sayOnce('delete', `PostHog did not delete somebody’s counts (${status || 'no answer'}). It is asked again until it does.`);
    else over('delete');
    for (const [id, d] of due) {
      if (!ok) { d.wait = Math.min(3600e3, (d.wait || again) * 2); d.at = Date.now() + d.wait; continue; }
      d.left -= 1;
      d.at = Date.now() + secondDelete;
      delete d.wait;
      if (d.left <= 0) deletes.delete(id);
    }
    saveDeletes();
  }
  // Nothing more goes out about somebody, and what is there is deleted.
  function drop(...ids) {
    const gone = new Set(ids);
    queue = queue.filter((e) => !gone.has(e.distinct_id));
    if (flight) flight.events = flight.events.filter((e) => !gone.has(e.distinct_id));
  }
  function forget(...ids) {
    if (!ids.length) return;
    drop(...ids);
    for (const id of ids) deletes.set(id, { left: 2, at: Date.now() });
    saveDeletes();
    planDeletes();
  }

  // ---------- beginning and ending ----------

  function start() {
    const old = readJsonl(queueFile, most);
    fs.rmSync(queueFile, { force: true });
    queue = [...old.filter((e) => e?.uuid && e.distinct_id && !deletes.has(e.distinct_id)), ...queue];
    plan();
    planDeletes();
  }
  // Has `ms` to send what is left. The rest is written down.
  async function close(ms = 1000) {
    clearTimeout(timer);
    clearTimeout(deleteTimer);
    const until = Date.now() + ms;
    const left = () => new Promise((r) => { setTimeout(() => r('late'), Math.max(0, until - Date.now())); });
    while (size() && Date.now() < until && quietUntil <= Date.now()) if (await Promise.race([asking || go(), left()]) === 'late') break;
    closed = true;
    clearTimeout(timer);
    stop?.abort();
    const rest = [...(flight?.events || []), ...queue];
    flight = null;
    queue = [];
    if (!rest.length) return;
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    fs.writeFileSync(queueFile, rest.map(({ ip, ...e }) => `${JSON.stringify(e)}\n`).join(''), { mode: 0o600 });      // no address is ever written down
  }

  // ---------- a copy ----------

  // Everything PostHog has about these ids, oldest first. Throws when it can't be had.
  async function copy(ids) {
    if (!readKey || !project || !url) throw new Error('no key');
    if (!ids.length || !ids.every((id) => /^[0-9a-f-]{36}$/.test(id))) throw new Error('not ids');
    const out = [];
    const page = 10000;
    for (let from = 0; from < 20 * page; from += page) {
      const query = `SELECT toString(timestamp) AS at, event, properties FROM events WHERE distinct_id IN (${ids.map((id) => `'${id}'`).join(', ')}) ORDER BY timestamp, uuid LIMIT ${page} OFFSET ${from}`;
      const r = await fetch(`${url}/api/projects/${project}/query/`, {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(answerIn * 2), body: JSON.stringify({ query: { kind: 'HogQLQuery', query }, name: 'copy' }),
        headers: { Authorization: `Bearer ${readKey}`, 'Content-Type': 'application/json', Accept: 'application/json', 'User-Agent': AGENT },
      });
      const d = await r.json().catch(() => null);
      if (!r.ok || !Array.isArray(d?.results)) throw new Error(`answer_${r.status}`);
      for (const [at, event, properties] of d.results) { let p = properties; try { if (typeof p === 'string') p = JSON.parse(p); } catch { /* as it is */ } out.push({ at, event, properties: p }); }
      if (d.results.length < page) break;
    }
    return out;
  }

  return {
    send, drop, forget, start, close, copy,
    forgetting: (id) => deletes.has(id),
    // For the admin panel, which shows whether counting itself works.
    state: () => ({ ...counts, waiting: size(), toDelete: deletes.size, canDelete }),
    flush: () => go(),
  };
}
