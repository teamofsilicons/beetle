// A PostHog on this machine, as strict as the real one where Beetle talks to it: taking events (capture v1), deleting
// persons, and making dashboards, insights and alerts. It keeps what it is sent.
//
//   const ph = await createPosthog();
//   ph.url  ph.token  ph.key  ph.project        what Beetle is given (the key may do everything here)
//   ph.events                                   every event it has, doubles dropped as PostHog drops them
//   ph.requests                                 every request that asked to take events: { at, attempt, id, events, status }
//   ph.mode = 'ok'                              or: 'slow' (answers after ph.slow ms), 'silent' (never answers), 'broken' (500),
//                                               'busy' (429 with Retry-After: ph.after seconds), 'full' (402), 'refuse' (401), 'odd' (200 and nothing in it)
//   ph.results = (event) => 'retry'             what becomes of single events: ok, warning, drop, retry
//   ph.deleting = false                         deleting fails; 'once': it is done once, and fails from then on
//   ph.rows = [[…]]                             what it answers to any query; ph.queries: what it was asked
//   ph.dashboards  ph.insights  ph.alerts       what was made, by id; ph.writes counts what changed something
//   await ph.close()
//
// And for a whole Beetle (host.js, orgs-world.js) that counts here: createHost({ env: countsTo(ph) }). It sends at once, not every
// ten seconds.
import crypto from 'node:crypto';
import http from 'node:http';
import zlib from 'node:zlib';

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const TIME = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?(Z|[+-]\d\d:\d\d)$/;
const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

const quick = `data:text/javascript,${encodeURIComponent(`import { config } from ${JSON.stringify(new URL('../../server/config.js', import.meta.url).href)}; Object.assign(config.posthog, { every: 40, again: 80, secondDelete: 100 });`)}`;
export const countsTo = (ph) => ({ BEETLE_POSTHOG_TOKEN: ph.token, BEETLE_POSTHOG_SEND_URL: ph.url, BEETLE_POSTHOG_URL: ph.url, BEETLE_POSTHOG_PROJECT: ph.project, BEETLE_POSTHOG_DELETE_KEY: ph.key, BEETLE_POSTHOG_READ_KEY: ph.key, NODE_OPTIONS: `--import=${quick}` });

export async function createPosthog({ token = 'phc_standin', key = 'phx_standin', project = '1' } = {}) {
  const ph = {
    token, key, project, mode: 'ok', slow: 300, after: 1, results: () => 'ok', deleting: true,
    events: [], requests: [], deletes: [], calls: 0, dashboards: new Map(), insights: new Map(), alerts: new Map(), writes: 0, queries: [], rows: [],
  };
  const seen = new Set();
  const held = new Set();
  let next = 1;

  // ---------- events ----------

  function capture(req, raw) {
    const h = req.headers;
    const refuse = (status, code) => [status, { type: 'validation_error', code, detail: code }];
    if (!h.authorization) return refuse(401, 'missing_authorization');
    if (!h.authorization.startsWith('Bearer ')) return refuse(400, 'invalid_header_value');
    if (h.authorization !== `Bearer ${token}`) return refuse(401, 'invalid_api_token');
    if (h['content-type'] !== 'application/json') return refuse(415, 'unsupported_content_type');
    for (const name of ['user-agent', 'posthog-sdk-info', 'posthog-request-id', 'posthog-attempt', 'posthog-request-timestamp']) if (!h[name]) return refuse(400, 'missing_required_headers');
    if (!UUID.test(h['posthog-request-id']) || !/^[1-9]\d*$/.test(h['posthog-attempt']) || !TIME.test(h['posthog-request-timestamp']) || !/^[\w-]+\/[\w.]+$/.test(h['posthog-sdk-info'])) return refuse(400, 'invalid_header_value');
    let body;
    try {
      const packed = h['content-encoding'];
      if (packed && packed !== 'gzip') return refuse(415, 'unsupported_content_encoding');
      body = JSON.parse((packed ? zlib.gunzipSync(raw) : raw).toString('utf8'));
    } catch { return refuse(400, 'request_parsing_error'); }
    if (!isObject(body) || !TIME.test(body.created_at) || !Array.isArray(body.batch)) return refuse(400, 'request_parsing_error');
    if (!body.batch.length) return refuse(400, 'empty_batch');
    const known = new Set(['event', 'uuid', 'distinct_id', 'timestamp', 'options', 'properties', 'session_id', 'window_id']);
    for (const e of body.batch) {
      if (!isObject(e) || typeof e.event !== 'string' || !e.event || typeof e.distinct_id !== 'string' || !e.distinct_id || !TIME.test(e.timestamp) || !isObject(e.properties)
        || !isObject(e.options) || typeof e.options.process_person_profile !== 'boolean' || Object.keys(e).some((k) => !known.has(k))) return refuse(400, 'request_parsing_error');
      if (!UUID.test(e.uuid)) return refuse(400, 'invalid_event_uuid');
    }
    ph.requests.push({ at: Date.now(), attempt: Number(h['posthog-attempt']), id: h['posthog-request-id'], events: body.batch.map((e) => e.uuid), bytes: raw.length });
    if (ph.mode === 'broken') return [500, {}];
    if (ph.mode === 'busy') return [429, {}, { 'Retry-After': String(ph.after) }];
    if (ph.mode === 'full') return [402, { code: 'billing_limit_exceeded' }];
    if (ph.mode === 'refuse') return refuse(401, 'invalid_api_token');
    if (ph.mode === 'odd') return [200, {}];
    const results = {};
    for (const e of body.batch) {
      const result = ph.results(e);
      results[e.uuid] = { result };
      if (!['ok', 'warning'].includes(result)) continue;
      const same = [e.uuid, e.event, e.distinct_id, e.timestamp.slice(0, 10)].join('|');
      if (seen.has(same)) { results[e.uuid].duplicates_dropped = 1; continue; }
      seen.add(same);
      ph.events.push({ ...e, arrived: Date.now() });
    }
    return [200, { results }];
  }

  // ---------- everything that takes a personal key ----------

  const list = (map, q) => {
    const all = [...map.values()].filter((x) => !x.deleted && (!q.get('search') || x.name.toLowerCase().includes(q.get('search').toLowerCase())));
    const from = Number(q.get('offset') || 0);
    const limit = Math.min(Number(q.get('limit') || 100), 100);
    const more = new URLSearchParams(q);
    more.set('offset', String(from + limit));
    return { count: all.length, next: from + limit < all.length ? `${ph.url}${q.path}?${more}` : null, previous: null, results: all.slice(from, from + limit) };
  };
  const MADE = {
    dashboards: { map: ph.dashboards, needs: ['name'], may: ['name', 'description', 'pinned', 'tags', 'deleted'] },
    insights: { map: ph.insights, needs: ['query'], may: ['name', 'description', 'query', 'dashboards', 'saved', 'tags', 'deleted'] },
    alerts: { map: ph.alerts, needs: ['insight', 'subscribed_users', 'threshold'], may: ['name', 'insight', 'subscribed_users', 'threshold', 'condition', 'config', 'calculation_interval', 'enabled'] },
  };
  function personal(req, url, raw) {
    if (req.headers.authorization !== `Bearer ${key}`) return [401, { type: 'authentication_error' }];
    const [, at, what, id] = /^\/api\/projects\/(\w+)\/([a-z_/]+?)\/(?:([0-9a-f-]+)\/)?$/.exec(url.pathname) || [];
    if (at !== project) return [404, {}];
    let body = {};
    try { if (raw.length) body = JSON.parse(raw); } catch { return [400, { type: 'validation_error' }]; }
    if (what === 'persons/bulk_delete' && req.method === 'POST') {
      if (!Array.isArray(body.distinct_ids) || body.distinct_ids.length > 1000) return [400, {}];
      if (!ph.deleting) return [500, {}];
      if (ph.deleting === 'once') ph.deleting = false;
      ph.deletes.push({ at: Date.now(), ids: body.distinct_ids, events: body.delete_events === true });
      const gone = new Set(body.distinct_ids);
      const had = ph.events.length;
      if (body.delete_events) ph.events = ph.events.filter((e) => !gone.has(e.distinct_id));
      return [202, { persons_found: gone.size, persons_queued_for_deletion: gone.size, persons_deleted: 0, events_queued_for_deletion: had - ph.events.length, recordings_queued_for_deletion: false, deletion_errors: [] }];
    }
    if (what === 'query' && req.method === 'POST') { ph.queries.push(body); return [200, { results: ph.rows, columns: [] }]; }
    const kind = Object.hasOwn(MADE, what) && MADE[what];
    if (!kind) return [404, {}];
    if (req.method === 'GET' && !id) return [200, list(kind.map, Object.assign(url.searchParams, { path: url.pathname }))];
    const odd = Object.keys(body).filter((k) => !kind.may.includes(k));
    if (odd.length) return [400, { type: 'validation_error', detail: `not known: ${odd}` }];
    if (body.dashboards?.some((d) => !ph.dashboards.has(d)) || (body.insight && !ph.insights.has(body.insight))) return [400, { type: 'validation_error', detail: 'no such thing' }];
    if (req.method === 'POST' && !id) {
      if (kind.needs.some((k) => body[k] === undefined)) return [400, { type: 'validation_error', detail: `needs ${kind.needs}` }];
      if (what === 'alerts' && ph.alerts.size >= 5) return [402, { detail: 'five alerts at most' }];
      const made = { id: what === 'alerts' ? crypto.randomUUID() : next, name: '', description: '', ...body, created_by: { id: 7 } };
      next += 1;
      if (what === 'alerts') made.insight = ph.insights.get(body.insight);          // it answers with all of it
      kind.map.set(made.id, made);
      ph.writes += 1;
      return [201, made];
    }
    const had = kind.map.get(what === 'alerts' ? id : Number(id));
    if (!had || had.deleted) return [404, {}];
    if (req.method === 'PATCH') { Object.assign(had, body); ph.writes += 1; }
    return [200, had];
  }

  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('error', () => {});
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      ph.calls += 1;
      const url = new URL(req.url, 'http://x');
      const raw = Buffer.concat(chunks);
      const taking = req.method === 'POST' && url.pathname === '/i/v1/analytics/events';
      if (taking && ph.mode === 'silent') { held.add(res); ph.requests.push({ at: Date.now(), silent: true, events: [] }); return; }
      const [status, body, more] = taking ? capture(req, raw) : personal(req, url, raw);
      if (taking && ph.requests.length) ph.requests.at(-1).status = status;
      const answer = () => { res.writeHead(status, { 'Content-Type': 'application/json', ...more }); res.end(JSON.stringify(body)); };
      if (taking && ph.mode === 'slow') setTimeout(answer, ph.slow); else answer();
    });
  });
  await new Promise((r) => { server.listen(0, '127.0.0.1', r); });
  ph.url = `http://127.0.0.1:${server.address().port}`;
  ph.close = () => new Promise((r) => { for (const res of held) res.destroy(); server.closeAllConnections(); server.close(r); });
  // Every word it was ever sent, for looking whether something is in it that should not be.
  ph.everything = () => JSON.stringify(ph.events);
  // Until `fn` says so. Half a minute at most: a slow computer gets there too.
  ph.until = async (fn, what = 'it') => { for (const until = performance.now() + 30e3; performance.now() < until;) { if (fn()) return; await new Promise((r) => { setTimeout(r, 20); }); } throw new Error(`PostHog’s stand-in waited in vain for ${what}.`); };
  return ph;
}
