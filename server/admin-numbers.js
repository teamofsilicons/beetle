// The admin panel's numbers, asked of PostHog, which is the source of truth for them. What they mean, and every query, is
// docs/analytics.md: the queries below are that file's, word for word and under the same names, and no number is made up
// here. A new or changed one is written there first.
//
// Beetle's server asks, with a personal key that may only read (admin-settings.js). The key never leaves this file, and
// neither do PostHog's own words when something is wrong. PostHog takes three questions at once: two are asked, an answer
// is kept 15 minutes and asked for again only when somebody looks. While PostHog doesn't answer, the last answer is shown
// with its time.
//
// PostHog knows an account by its uuid only. The name is put to it here (admin-whose.js, named), and one nobody has a name
// for any more is not shown.
import { posthog } from './admin-settings.js';
import * as watch from './admin-watch.js';
import * as whose from './admin-whose.js';
import { Said, line, notFound } from './admin-safe.js';

export const QUERIES = {
  regulars_now: `
SELECT
  countIf(n >= 3) AS regulars,
  countIf(n >= 1) AS active,
  count() AS started,
  round(100 * countIf(n >= 3) / count()) AS percent
FROM (
  SELECT
    arrayCount(d -> d > today_number - 7, days) AS n,
    arrayMin(days) AS first_day,
    today_number
  FROM (
    SELECT
      distinct_id,
      groupUniqArray(toInt(properties.on_day)) AS days,
      dateDiff('day', toDate('1970-01-01'), today()) AS today_number
    FROM events
    WHERE event = 'silicon_talked' AND properties.who = 'person' AND timestamp >= now() - INTERVAL 365 DAY
    GROUP BY distinct_id
  )
)
WHERE first_day <= today_number - 7
`,
  regulars_weeks: `
-- The last 12 whole weeks. A week only counts accounts that had started before it began.
SELECT
  addDays(toDate('1970-01-01'), monday) AS week,
  countIf(n >= 3) AS regulars,
  countIf(n >= 1) AS active,
  count() AS started,
  round(100 * countIf(n >= 3) / count()) AS percent
FROM (
  SELECT monday, arrayMin(days) AS first_day, arrayCount(d -> d >= monday AND d < monday + 7, days) AS n
  FROM (
    SELECT
      distinct_id,
      days,
      arrayJoin(arrayMap(i -> dateDiff('day', toDate('1970-01-01'), toMonday(today())) - 7 * i, range(1, 13))) AS monday
    FROM (
      SELECT distinct_id, groupUniqArray(toInt(properties.on_day)) AS days
      FROM events
      WHERE event = 'silicon_talked' AND properties.who = 'person' AND timestamp >= now() - INTERVAL 365 DAY
      GROUP BY distinct_id
    )
  )
)
WHERE first_day < monday
GROUP BY monday
ORDER BY monday
`,
  stayed: `
-- Of the accounts whose nth week after their first answer is over: how many talked in it. Week 0 is always everyone.
SELECT
  week_after,
  countIf(arrayExists(d -> d >= first_day + 7 * week_after AND d < first_day + 7 * week_after + 7, days)) AS talked,
  count() AS could
FROM (
  SELECT days, arrayMin(days) AS first_day, arrayJoin(range(0, 13)) AS week_after
  FROM (
    SELECT distinct_id, groupUniqArray(toInt(properties.on_day)) AS days
    FROM events
    WHERE event = 'silicon_talked' AND properties.who = 'person' AND timestamp >= now() - INTERVAL 365 DAY
    GROUP BY distinct_id
  )
)
WHERE first_day + 7 * week_after + 7 <= dateDiff('day', toDate('1970-01-01'), today())
GROUP BY week_after
ORDER BY week_after
`,
  way_in: `
-- New accounts by the week they first signed in. \`too_early\`: their first seven days are not over.
SELECT
  toMonday(came) AS week,
  kind,
  count() AS signed_in,
  countIf(connected > 0) AS connected,
  countIf(running > 0) AS made,
  countIf(length(days) > 0) AS first_answer,
  countIf(arrayCount(d -> d < came_day + 7, days) >= 2) AS activated,
  countIf(came > now() - INTERVAL 7 DAY) AS too_early,
  medianIf(dateDiff('minute', came, answered_at), length(days) > 0) AS minutes_to_first_answer
FROM (
  SELECT
    distinct_id,
    argMin(properties.account, timestamp) AS kind,
    minIf(timestamp, event = 'signed_in' AND properties.visit = 'first') AS came,
    minIf(toInt(properties.on_day), event = 'signed_in' AND properties.visit = 'first') AS came_day,
    countIf(event = 'ai_account_tried' AND properties.outcome = 'connected') AS connected,
    countIf(event = 'silicon_started' AND properties.outcome = 'running') AS running,
    minIf(timestamp, event = 'silicon_talked') AS answered_at,
    groupUniqArrayIf(toInt(properties.on_day), event = 'silicon_talked') AS days
  FROM events
  WHERE event IN ('signed_in', 'ai_account_tried', 'silicon_started', 'silicon_talked')
    AND properties.who = 'person' AND timestamp >= now() - INTERVAL 90 DAY
  GROUP BY distinct_id
  HAVING countIf(event = 'signed_in' AND properties.visit = 'first') > 0
)
GROUP BY week, kind
ORDER BY week, kind
`,
  last_step: `
-- The last step that was seen by new accounts that have no answer yet.
SELECT last_step, kind, count() AS accounts
FROM (
  SELECT
    distinct_id,
    argMin(properties.account, timestamp) AS kind,
    if(countIf(event = 'setup_step_seen') = 0, 'none', argMaxIf(properties.step, timestamp, event = 'setup_step_seen')) AS last_step
  FROM events
  WHERE event IN ('signed_in', 'setup_step_seen', 'silicon_talked')
    AND properties.who = 'person' AND timestamp >= now() - INTERVAL 90 DAY
  GROUP BY distinct_id
  HAVING countIf(event = 'signed_in' AND properties.visit = 'first') > 0 AND countIf(event = 'silicon_talked') = 0
)
GROUP BY last_step, kind
ORDER BY accounts DESC
`,
  connecting: `
SELECT
  properties.provider AS provider,
  uniqExact(distinct_id) AS tried,
  uniqExactIf(distinct_id, properties.outcome = 'connected') AS connected,
  countIf(properties.outcome = 'failed') AS failures,
  countIf(properties.outcome = 'left') AS left_halfway
FROM events
WHERE event = 'ai_account_tried' AND properties.who = 'person' AND timestamp >= now() - INTERVAL 30 DAY
GROUP BY provider
ORDER BY tried DESC
`,
  sign_in_steps: `
SELECT
  toMonday(timestamp) AS week,
  properties.door AS door,
  sumIf(toInt(properties.times), properties.step = 'started') AS started,
  sumIf(toInt(properties.times), properties.step = 'finished') AS finished,
  sumIf(toInt(properties.times), properties.step IN ('refused', 'expired', 'failed')) AS not_finished
FROM events
WHERE event = 'sign_in_steps' AND timestamp >= now() - INTERVAL 90 DAY
GROUP BY week, door
ORDER BY week, started DESC
`,
  invites: `
SELECT
  toMonday(timestamp) AS week,
  properties.what AS what,
  uniqExactIf(distinct_id, event = 'invite_made') AS accounts_that_invited,
  uniqExactIf(distinct_id, event = 'invite_accepted') AS accounts_that_came
FROM events
WHERE event IN ('invite_made', 'invite_accepted') AND properties.who = 'person' AND timestamp >= now() - INTERVAL 90 DAY
GROUP BY week, what
ORDER BY week, what
`,
  accounts: `
-- One row for each account: the admin panel's list, and the count of each state.
SELECT
  distinct_id AS account,
  kind,
  multiIf(
    length(days) = 0 AND came_day > 0 AND came_day < today_number - 3, 'stuck',
    length(days) = 0 AND came_day > 0, 'new',
    length(days) = 0, 'opens_only',
    last_day > today_number - 7 AND arrayMin(days) <= today_number - 35
      AND arrayCount(d -> d > today_number - 35 AND d <= today_number - 7, days) = 0, 'back',
    arrayCount(d -> d > today_number - 7, days) >= 3, 'regular',
    last_day > today_number - 7, 'active',
    last_day > today_number - 28, 'quiet',
    'gone') AS state,
  arrayCount(d -> d > today_number - 7, days) AS days_of_7,
  arrayCount(d -> d > today_number - 28, days) AS days_of_28,
  if(length(days) = 0, NULL, addDays(toDate('1970-01-01'), last_day)) AS last_talked,
  last_opened,
  last_platform,
  last_version
FROM (
  SELECT
    distinct_id,
    dateDiff('day', toDate('1970-01-01'), today()) AS today_number,
    argMax(properties.account, timestamp) AS kind,
    groupUniqArrayIf(toInt(properties.on_day), event = 'silicon_talked') AS days,
    ifNull(maxIf(toInt(properties.on_day), event = 'silicon_talked'), 0) AS last_day,
    ifNull(minIf(toInt(properties.on_day), event = 'signed_in' AND properties.visit = 'first'), 0) AS came_day,
    maxIf(toDate(timestamp), event = 'beetle_opened') AS last_opened,
    argMaxIf(properties.platform, timestamp, event = 'beetle_opened') AS last_platform,
    argMaxIf(properties.version, timestamp, event = 'beetle_opened') AS last_version
  FROM events
  WHERE event IN ('signed_in', 'silicon_talked', 'beetle_opened')
    AND properties.who = 'person' AND timestamp >= now() - INTERVAL 365 DAY
  GROUP BY distinct_id
)
ORDER BY state, last_talked DESC
LIMIT 5000
`,
  organizations: `
-- \`made_on\` and \`activated\` are empty for organizations that were there before counting began.
SELECT
  org,
  if(made_day = 0, NULL, addDays(toDate('1970-01-01'), made_day)) AS made_on,
  length(accounts) AS accounts_ever,
  arrayCount(days -> arrayExists(d -> d > today_number - 7, days), accounts) AS active,
  arrayCount(days -> arrayCount(d -> d > today_number - 7, days) >= 3, accounts) AS regulars,
  if(made_day = 0, NULL, arrayCount(days -> arrayExists(d -> d < made_day + 28, days), accounts) >= 2) AS activated,
  if(last_day = 0, NULL, addDays(toDate('1970-01-01'), last_day)) AS last_talked
FROM (
  SELECT
    org,
    dateDiff('day', toDate('1970-01-01'), today()) AS today_number,
    groupArray(talked_days) AS accounts,
    max(made) AS made_day,
    max(last_talked_day) AS last_day
  FROM (
    SELECT
      properties.org AS org,
      distinct_id,
      groupUniqArrayIf(toInt(properties.on_day), event = 'silicon_talked') AS talked_days,
      ifNull(maxIf(toInt(properties.on_day), event = 'silicon_talked'), 0) AS last_talked_day,
      ifNull(maxIf(toInt(properties.on_day), event = 'organization_made'), 0) AS made
    FROM events
    WHERE event IN ('organization_made', 'silicon_talked', 'beetle_opened') AND notEmpty(properties.org)
      AND properties.who = 'person' AND timestamp >= now() - INTERVAL 365 DAY
    GROUP BY org, distinct_id
  )
  GROUP BY org
)
ORDER BY active DESC
LIMIT 1000
`,
  answers_days: `
SELECT
  toDate(timestamp) AS date,
  sum(toInt(properties.times)) AS asked,
  sumIf(toInt(properties.times), properties.outcome = 'answered') AS answered,
  sumIf(toInt(properties.times), properties.outcome IN ('failed', 'silent')) AS failed,
  sumIf(toInt(properties.times), properties.outcome = 'answered' AND properties.took IN ('under_5s', 'under_15s', 'under_60s')) AS within_a_minute
FROM events
WHERE event = 'answers' AND timestamp >= now() - INTERVAL 30 DAY
GROUP BY date
ORDER BY date
`,
  failed_reasons: `
SELECT
  properties.reason AS reason,
  properties.provider AS provider,
  sum(toInt(properties.times)) AS times
FROM events
WHERE event = 'answers' AND properties.outcome IN ('failed', 'silent') AND timestamp >= now() - INTERVAL 7 DAY
GROUP BY reason, provider
ORDER BY times DESC
`,
  blocked_today: `
-- Accounts whose AI account was signed out or used up in the last day. Whether it works again is known to Beetle's server.
SELECT
  distinct_id AS account,
  argMax(properties.reason, timestamp) AS last_reason,
  argMax(properties.provider, timestamp) AS last_provider,
  max(timestamp) AS failed_at
FROM events
WHERE event = 'answer_failed' AND properties.reason IN ('signed_out', 'limit')
  AND properties.who = 'person' AND timestamp >= now() - INTERVAL 1 DAY
GROUP BY distinct_id
ORDER BY failed_at DESC
`,
  versions: `
-- The newest version each account opened in the last week, on each platform.
SELECT platform, version, count() AS accounts
FROM (
  SELECT
    distinct_id,
    properties.platform AS platform,
    argMax(properties.version, timestamp) AS version
  FROM events
  WHERE event = 'beetle_opened' AND properties.who = 'person' AND properties.platform != 'web' AND timestamp >= now() - INTERVAL 7 DAY
  GROUP BY distinct_id, platform
)
GROUP BY platform, version
ORDER BY platform, accounts DESC
`,
  requests_bad: `
SELECT
  properties.route AS route,
  properties.build AS build,
  sumIf(toInt(properties.times), properties.result = 'broken') AS broken,
  sumIf(toInt(properties.times), properties.result != 'broken') AS slow
FROM events
WHERE event = 'requests' AND properties.route != 'all' AND timestamp >= now() - INTERVAL 7 DAY
GROUP BY route, build
ORDER BY broken DESC, slow DESC
LIMIT 50
`,
  broke: `
SELECT
  properties.platform AS platform,
  if(empty(ifNull(properties.version, '')), properties.build, properties.version) AS version,
  properties.kind AS kind,
  properties.place AS place,
  uniqExact(distinct_id) AS accounts
FROM events
WHERE event = 'app_broke' AND timestamp >= now() - INTERVAL 14 DAY
GROUP BY platform, version, kind, place
ORDER BY accounts DESC
LIMIT 50
`,
  calls: `
SELECT
  properties.platform AS platform,
  properties.whom AS whom,
  countIf(properties.how = 'answered') AS answered,
  countIf(properties.how IN ('missed', 'unanswered')) AS not_reached,
  countIf(properties.how = 'declined') AS declined,
  countIf(properties.how = 'failed') AS failed
FROM events
WHERE event = 'call_ended' AND properties.who = 'person' AND timestamp >= now() - INTERVAL 30 DAY
GROUP BY platform, whom
ORDER BY platform, whom
`,
  site_pages: `
SELECT
  properties.page AS page,
  sum(toInt(properties.times)) AS seen,
  sumIf(toInt(properties.times), properties.source = 'search') AS from_search,
  sumIf(toInt(properties.times), properties.source = 'ai') AS from_ai,
  sumIf(toInt(properties.times), properties.source = 'social') AS from_social,
  sumIf(toInt(properties.times), properties.source = 'beetle') AS from_beetle
FROM events
WHERE event = 'site_pages' AND timestamp >= now() - INTERVAL 30 DAY
GROUP BY page
ORDER BY seen DESC
LIMIT 100
`,
  features: `
-- Who uses what, among regulars and among everyone else. It shows what goes together, not what causes what.
SELECT
  feature,
  countIf(n >= 3) AS regulars,
  countIf(n < 3) AS others
FROM (
  SELECT
    n,
    replaceAll(arrayJoin(JSONExtractArrayRaw(assumeNotNull(last_list))), '"', '') AS feature
  FROM (
    SELECT
      distinct_id,
      argMaxIf(properties.features, timestamp, event = 'features_used') AS last_list,
      uniqExactIf(toInt(properties.on_day), event = 'silicon_talked'
        AND toInt(properties.on_day) > dateDiff('day', toDate('1970-01-01'), today()) - 7) AS n
    FROM events
    WHERE event IN ('features_used', 'silicon_talked') AND properties.who = 'person' AND timestamp >= now() - INTERVAL 14 DAY
    GROUP BY distinct_id
    HAVING countIf(event = 'features_used') > 0
  )
)
GROUP BY feature
ORDER BY regulars DESC, others DESC
`,
  volume: `
-- What we use of the plan this month.
SELECT event, count() AS events
FROM events
WHERE timestamp >= toStartOfMonth(now())
GROUP BY event
ORDER BY events DESC
`,
};

// ---------- asking ----------

const KEEP = 15 * 60e3;
const AT_ONCE = 2;
const WHY = {
  refused: 'PostHog refuses Beetle’s key. It may have been taken back, or may not read this project.',
  too_often: 'PostHog was asked too often. It answers again in a few minutes.',
  away: 'PostHog doesn’t answer right now.',
  not_understood: 'PostHog did not understand this question.',
};
export const connected = () => !!(posthog.key && posthog.project);

let asking = 0;
const waiting = [];
const next = () => { while (asking < AT_ONCE && waiting.length) { asking += 1; waiting.shift()(); } };
const turn = () => new Promise((go) => { waiting.push(go); next(); });
const done = () => { asking -= 1; next(); };

let quietUntil = 0;                        // PostHog said to wait until then
async function query(name) {
  await turn();
  try {
    if (Date.now() < quietUntil) throw new Said(502, 'too_often', WHY.too_often);
    let status = 0;
    try {
      const r = await fetch(`${posthog.url}/api/projects/${posthog.project}/query/`, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(20000),
        headers: { Authorization: `Bearer ${posthog.key}`, 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ query: { kind: 'HogQLQuery', query: QUERIES[name] }, name }) });
      status = r.status;
      if (status === 429) quietUntil = Date.now() + Math.min(3600, Math.max(30, Number(r.headers.get('retry-after')) || 60)) * 1000;
      const d = await r.json();
      if (r.ok && Array.isArray(d?.results) && Array.isArray(d.columns)) return d.results.map((row) => Object.fromEntries(d.columns.map((c, i) => [c, row[i]])));
    } catch { if (status === 200) status = 502; }
    const why = [401, 403].includes(status) ? 'refused' : status === 429 ? 'too_often' : status >= 400 && status < 500 ? 'not_understood' : 'away';
    console.error(`[beetle] PostHog gave no numbers for ${name} (${status || 'no answer'}, ${why}).`);
    throw new Said(502, why, WHY[why]);
  } finally { done(); }
}
const answers = new Map();                 // name -> { at, rows, asking }
async function asked(name) {
  const e = answers.get(name) || {};
  answers.set(name, e);
  if (e.rows && Date.now() - e.at < KEEP) return { rows: e.rows, at: e.at };
  e.asking ||= query(name).then((rows) => { e.rows = rows; e.at = Date.now(); }).finally(() => { e.asking = null; });
  try { await e.asking; } catch (why) {
    if (e.rows) return { rows: e.rows, at: e.at, old: why.message };
    throw why;
  }
  return { rows: e.rows, at: e.at };
}

// ---------- what the page gets ----------

const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };      // a sum with nothing in it is null: 0
const day = (v) => (/^\d{4}-\d{2}-\d{2}/.exec(String(v ?? '')) || [null])[0];
const word = (v, or = null) => (/^[a-z_0-9.]{1,30}$/i.test(String(v ?? '')) ? String(v) : or);
const moment = (v) => { const t = Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(String(v)) ? v : `${String(v).replace(' ', 'T')}Z`); return Number.isFinite(t) ? new Date(t).toISOString() : null; };
const named = (uuid) => whose.named(String(uuid || ''));

// Who to talk to first (docs/analytics.md, "What the admin panel reads"): stuck, quiet, back, then the rest.
const ORDER = ['stuck', 'quiet', 'back', 'new', 'opens_only', 'active', 'regular', 'gone'];
// Whether somebody whose AI account was signed out or used up can use one by now, as their Home says; null: not known.
const works = (id) => { const a = watch.lastAccounts(id); return a && watch.mayLook(id) ? a.accounts.some((x) => x.state === 'connected') : null; };

// The six the panel reads, each as its page takes it. `empty`: PostHog has nothing for it yet.
const PARTS = {
  regulars_now: (rows) => { const r = rows[0] || {}; return { regulars: num(r.regulars), active: num(r.active), started: num(r.started), percent: r.percent == null ? null : num(r.percent), empty: !num(r.started) }; },
  answers_days: (rows) => ({ days: rows.map((r) => ({ day: day(r.date), asked: num(r.asked), answered: num(r.answered), failed: num(r.failed), quick: num(r.within_a_minute) })).filter((r) => r.day), empty: !rows.length }),
  accounts: (rows) => {
    const list = [];
    const states = Object.fromEntries(ORDER.map((s) => [s, 0]));
    for (const r of rows) {
      const state = ORDER.includes(r.state) ? r.state : null;
      if (!state) continue;
      states[state] += 1;
      const who = named(r.account);
      const opened = day(r.last_opened);                       // never: ClickHouse's own first day
      if (who) list.push({ id: who.id, name: who.name, kind: word(r.kind), state, days7: num(r.days_of_7), days28: num(r.days_of_28), talked: day(r.last_talked), opened: opened === '1970-01-01' ? null : opened, platform: word(r.last_platform), version: word(r.last_version) });
    }
    return { states, list: list.sort((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state) || (b.talked || b.opened || '').localeCompare(a.talked || a.opened || '')), nameless: rows.length - list.length, empty: !rows.length };
  },
  organizations: (rows) => {
    const list = rows.map((r) => ({ who: whose.organization(String(r.org || '')), made: day(r.made_on), ever: num(r.accounts_ever), active: num(r.active), regulars: num(r.regulars), activated: r.activated == null ? null : !!num(r.activated), talked: day(r.last_talked) }));
    return { list: list.filter((o) => o.who).map(({ who, ...o }) => ({ id: who.id, name: who.name, members: who.members ?? null, ...o })), nameless: list.filter((o) => !o.who).length, empty: !rows.length };
  },
  blocked_today: (rows) => {
    const list = rows.map((r) => ({ who: named(r.account), reason: word(r.last_reason), provider: word(r.last_provider), at: moment(r.failed_at) })).filter((r) => r.who);
    return { list: list.map(({ who, ...r }) => ({ id: who.id, name: who.name, ...r, works: works(who.id) })), nameless: rows.length - list.length, empty: !rows.length };
  },
  versions: (rows) => ({ list: rows.map((r) => ({ platform: word(r.platform, 'other'), version: word(r.version), accounts: num(r.accounts) })), empty: !rows.length }),
};
export const parts = Object.keys(PARTS);

// One part. `state`: off (no key yet), on, or trouble (and why). The page says "connected, nothing yet" when all of them are
// empty. `old`: why this answer is not a newer one.
export async function part(name) {
  if (!Object.hasOwn(PARTS, name)) throw notFound('There is no such number.');
  if (!connected()) return { part: name, state: 'off' };
  const link = `${posthog.url}/project/${posthog.project}`;
  try {
    const a = await asked(name);
    return { part: name, state: 'on', link, at: new Date(a.at).toISOString(), old: a.old || null, ...PARTS[name](a.rows) };
  } catch (e) {
    if (!(e instanceof Said)) console.error('[beetle] The numbers could not be read:', e);
    return { part: name, state: 'trouble', link, why: line(e instanceof Said ? e.message : WHY.away) };
  }
}

// How often one person talks with their silicons, as PostHog last said. For their own page: it never waits for PostHog.
export function useOf(id) {
  if (!connected()) return null;
  const had = answers.get('accounts');
  if (!had?.asking && !(had?.rows && Date.now() - had.at < KEEP)) asked('accounts').catch(() => {});
  if (!had?.rows) return null;
  const r = PARTS.accounts(had.rows).list.find((x) => x.id === id);
  return r ? { state: r.state, days7: r.days7, days28: r.days28, talked: r.talked, at: new Date(had.at).toISOString() } : null;
}
