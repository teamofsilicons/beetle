#!/usr/bin/env node
// Makes the dashboards and the five alerts in PostHog, from docs/analytics.md: the pages are its table, the charts its
// queries. Run by hand, from a laptop, by whoever has a key that can write. It never runs on the server.
//
//   export BEETLE_POSTHOG_WRITE_KEY=…           dashboard:write, insight:write, alert:write, for this project only
//   node tools/dev/posthog-dashboards.js --project 123                          says what it would do
//   node tools/dev/posthog-dashboards.js --project 123 --limits ~/limits.json --write      does it
//   node tools/dev/posthog-dashboards.js --queries                              prints the queries that are not in the document
//
// Again is fine: what is as it should be is left alone, and a second run changes nothing. Each thing it made has a mark in
// its description, "[beetle regulars_now 1a2b3c4d]", by which it is found again, whatever it is called by then. What
// somebody made or arranged by hand is not touched. What is no longer in the document is named and left for you to delete.
//
// --limits: where the alerts go off, and who is told. It is the product manager's file and never in the repository:
//   { "answers_failed": 10, "requests_broken": 20, "signed_out": 5, "sign_ins_failed": 30, "tell": [12345] }
// Percent for the two shares, a count for the others. `tell`: PostHog's numbers of people; without it, whoever's key it is.
// An alert without a limit is not made. One that is there keeps what was set in PostHog, unless the file says otherwise.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

// ---------- what there should be ----------

// How each query is drawn: [title, kind of chart, x, the columns shown]. Without the last three it is a table.
const CHARTS = {
  regulars_now: ['Regulars, last 7 days'],
  regulars_weeks: ['Regulars by week', 'ActionsLineGraph', 'week', ['percent', 'regulars', 'started']],
  stayed: ['Who still talks, by weeks after the first answer', 'ActionsBar', 'week_after', ['talked', 'could']],
  accounts_by_state: ['Accounts by state', 'ActionsBar', 'state', ['accounts']],
  way_in: ['The way in, by the week they came'],
  last_step: ['No answer yet: the last step they saw'],
  connecting: ['Connecting an AI account, 30 days', 'ActionsBar', 'provider', ['tried', 'connected']],
  sign_in_steps: ['Signing in, by door'],
  invites: ['Invitations'],
  organizations: ['Organizations'],
  organization_steps: ['What organizations set up, 90 days'],
  answers_days: ['Answers, by day', 'ActionsLineGraph', 'date', ['answered', 'failed', 'within_a_minute']],
  failed_reasons: ['Why answers failed, 7 days'],
  requests_bad: ['Broken and slow requests, 7 days'],
  broke: ['Where apps break, 14 days'],
  versions: ['Versions in use, 7 days'],
  calls: ['Calls, 30 days'],
  volume: ['Events this month'],
  features: ['Features, among regulars and others', 'ActionsBar', 'feature', ['regulars', 'others']],
  screens: ['Screens, 30 days'],
  controls: ['Controls, 30 days'],
  uses: ['What is done with features, 30 days'],
  settings_changed: ['Settings that were changed, 90 days'],
  notices: ['Notifications, 30 days'],
  turns_models: ['Turns of silicons by model, 7 days'],
  speed: ['How long things take, 7 days'],
  call_quality: ['How calls were, 30 days'],
  sources: ['Where people came from, 90 days'],
  site_pages: ['Pages of the site, 30 days'],
  places: ['Countries, 30 days'],
  languages: ['Languages, 30 days'],
  devices: ['Devices, 30 days'],
};
// What a page shows of a query that answers more: `accounts` is a row for each account, which is the admin panel's. Here it
// is only how many are in each state.
const ON_A_PAGE = {
  accounts: ['accounts_by_state', (sql) => `SELECT state, count() AS accounts\nFROM (\n${sql.replace(/\n$/, '')}\n)\nGROUP BY state\nORDER BY accounts DESC`],
};
// The alerts: one number each, looked at once a day, or `hourly`. `at`: where it goes off, from the limits file; here only
// for the one that is no secret. A share of fewer than 20 is no share, and sets nothing off.
const ALERTS = {
  nothing_came: { name: 'Nothing came in for a day', at: { lower: 1 }, sql: 'SELECT count() AS number\nFROM events\nWHERE timestamp >= now() - INTERVAL 1 DAY' },
  answers_failed: { name: 'Answers that fail, in percent', hourly: true, sql: `SELECT if(ifNull(sum(toInt(properties.times)), 0) < 20, 0,
  round(100 * sumIf(toInt(properties.times), properties.outcome IN ('failed', 'silent')) / sum(toInt(properties.times)))) AS number
FROM events
WHERE event = 'answers' AND timestamp >= now() - INTERVAL 1 DAY` },
  requests_broken: { name: 'Requests that broke', hourly: true, sql: `SELECT ifNull(sumIf(toInt(properties.times), properties.result = 'broken'), 0) AS number
FROM events
WHERE event = 'requests' AND timestamp >= now() - INTERVAL 1 DAY` },
  signed_out: { name: 'Accounts whose AI account was signed out', sql: `SELECT uniqExactIf(distinct_id, properties.reason = 'signed_out') AS number
FROM events
WHERE event = 'answer_failed' AND properties.who = 'person' AND timestamp >= now() - INTERVAL 1 DAY` },
  sign_ins_failed: { name: 'Sign-ins that fail, in percent', hourly: true, sql: `SELECT if(ifNull(sumIf(toInt(properties.times), properties.step != 'started'), 0) < 20, 0,
  round(100 * sumIf(toInt(properties.times), properties.step IN ('refused', 'expired', 'failed')) / sumIf(toInt(properties.times), properties.step != 'started'))) AS number
FROM events
WHERE event = 'sign_in_steps' AND timestamp >= now() - INTERVAL 1 DAY` },
};
const HEALTH = 4;                          // the page the alerts' numbers stand on

const hash = (v) => crypto.createHash('sha256').update(JSON.stringify(v)).digest('hex').slice(0, 8);
const MARK = /\[beetle (\w+) ([0-9a-f]{8})\]/;

// The queries of the document, by name, and its pages.
export function read(text = fs.readFileSync(path.join(root, 'docs', 'analytics.md'), 'utf8')) {
  const queries = Object.fromEntries([...text.matchAll(/```sql\n-- name: (\w+)\n([\s\S]*?)```/g)].map((m) => [m[1], m[2]]));
  const pages = [...text.matchAll(/^\| \*\*(\d)\. ([^|*]+)\*\* \| ([^|]+) \| ([^|]+) \|$/gm)].map(([, number, name, whom, shows]) => ({
    number: Number(number), name: `${number}. ${name.trim()}`, about: `For ${whom.trim()}.`, queries: [...shows.matchAll(/`(\w+)`/g)].map((m) => m[1]),
  }));
  return { queries, pages };
}
// Everything that should be there: { dashboards, charts, alerts }, each with its key and its mark.
export function plan(doc = read()) {
  const charts = [];
  for (const page of doc.pages) {
    for (const name of page.queries) {
      if (!doc.queries[name]) throw new Error(`docs/analytics.md: page ${page.number} shows ${name}, and there is no such query.`);
      const [key, change] = ON_A_PAGE[name] || [name, (sql) => sql];
      const [title, display = 'ActionsTable', x, y] = CHARTS[key] || [];
      if (!title) throw new Error(`There is a query ${name} on a page, and nothing in CHARTS says how it is drawn.`);
      const comment = /^-- (.+)\n/.exec(doc.queries[name])?.[1] || '';
      charts.push({ key, page: page.number, name: title, about: key === name ? comment : '', display, x, y, sql: change(doc.queries[name]).trim() });
    }
  }
  for (const [key, a] of Object.entries(ALERTS)) charts.push({ key: `alert_${key}`, page: HEALTH, name: a.name, about: 'An alert looks at this number.', display: 'BoldNumber', sql: a.sql });
  return {
    dashboards: doc.pages.map((p) => ({ key: `page_${p.number}`, number: p.number, name: p.name, about: p.about })),
    charts, alerts: Object.entries(ALERTS).map(([key, a]) => ({ key, chart: `alert_${key}`, ...a })),
  };
}
const queryOf = (c) => ({
  kind: 'DataVisualizationNode', source: { kind: 'HogQLQuery', query: c.sql }, display: c.display,
  ...(c.x ? { chartSettings: { xAxis: { column: c.x }, yAxis: c.y.map((column) => ({ column })), showLegend: c.y.length > 1, showAnnotations: true, annotationsScope: 'project' } } : {}),
});
const marked = (key, about, rest) => { const mark = hash([about, rest]); return { mark, description: `${about ? `${about} ` : ''}[beetle ${key} ${mark}]` }; };

// ---------- making it so ----------

// Answers what was done, or would be: [['made' | 'changed' | 'as it is' | 'left over' | 'no limit', what]].
export async function apply({ url, project, key, limits = {}, write = false, doc = read() }) {
  const want = plan(doc);
  const ask = async (method, at, body) => {
    const r = await fetch(at.startsWith('http') ? at : `${url}/api/projects/${project}/${at}`, { method, redirect: 'error', signal: AbortSignal.timeout(20000), headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
    const answer = await r.json().catch(() => null);
    if (!r.ok) throw new Error(`PostHog said ${r.status} to ${method} ${at.replace(url, '')}${answer?.detail ? `: ${String(answer.detail).slice(0, 200)}` : ''}${[401, 403].includes(r.status) ? '. Is the key right, and may it do this?' : ''}`);
    return answer;
  };
  const all = async (what) => {
    const out = [];
    for (let at = `${what}/?limit=100`; at;) {
      const page = await ask('GET', at);
      out.push(...page.results);
      at = page.next && new URL(page.next).origin === new URL(url).origin ? page.next : null;     // the key goes nowhere else
    }
    return out;
  };
  const done = [];
  const byKey = (list) => new Map(list.flatMap((x) => { const m = MARK.exec(x.description || ''); return m ? [[m[1], { ...x, mark: m[2] }]] : []; }));
  const [dashboards, charts, alerts] = await Promise.all([all('dashboards'), all('insights'), all('alerts')]);
  const had = { dashboards: byKey(dashboards), charts: byKey(charts) };
  // Once it is there and its mark is the same, nothing is asked.
  const settle = async (kind, at, item, mark, body) => {
    const old = had[kind].get(item.key);
    if (old?.mark === mark && !(kind === 'charts' && anew.has(item.page))) { done.push(['as it is', item.name]); return old; }
    done.push([old ? 'changed' : 'made', item.name]);
    if (!write) return old || { id: null };
    return old ? ask('PATCH', `${at}/${old.id}/`, body) : ask('POST', `${at}/`, body);
  };
  const ids = new Map();
  const anew = new Set();                  // pages that were not there: a chart from a page somebody deleted goes on the new one
  let owner = null;
  for (const d of want.dashboards) {
    const { mark, description } = marked(d.key, d.about, d.name);
    const got = await settle('dashboards', 'dashboards', d, mark, { name: d.name, description });
    ids.set(d.number, got.id);
    if (!had.dashboards.has(d.key)) anew.add(d.number);
    owner ??= got.created_by?.id ?? null;
  }
  const chartIds = new Map();
  for (const c of want.charts) {
    const query = queryOf(c);
    const { mark, description } = marked(c.key, c.about, [c.name, c.page, query]);
    const got = await settle('charts', 'insights', c, mark, { name: c.name, description, query, dashboards: [ids.get(c.page)], saved: true });
    chartIds.set(c.key, got.id);
  }
  const people = Array.isArray(limits.tell) && limits.tell.every(Number.isInteger) && limits.tell.length ? limits.tell : null;
  for (const a of want.alerts) {
    const given = limits[a.key];
    if (given !== undefined && !(typeof given === 'number' && given >= 0)) throw new Error(`The limit for ${a.key} has to be a number.`);
    const bounds = a.at || (given === undefined ? null : { upper: given });
    const insight = chartIds.get(a.chart);
    const old = alerts.find((x) => insight && (x.insight?.id ?? x.insight) === insight);
    const label = `Alert: ${a.name}`;
    if (!old && !bounds) { done.push(['no limit', label]); continue; }
    const now = old?.threshold?.configuration?.bounds || {};
    const same = old && (!bounds || (now.upper ?? null) === (bounds.upper ?? null) && (now.lower ?? null) === (bounds.lower ?? null));
    if (same) { done.push(['as it is', label]); continue; }
    done.push([old ? 'changed' : 'made', label]);
    if (!write) continue;
    const threshold = { configuration: { type: 'absolute', bounds } };
    if (old) await ask('PATCH', `alerts/${old.id}/`, { threshold });
    else await ask('POST', 'alerts/', { insight, name: a.name, subscribed_users: people || [owner], threshold, condition: { type: 'absolute_value' }, config: { type: 'HogQLAlertConfig', evaluation: 'last_row', column: 'number' }, calculation_interval: a.hourly ? 'hourly' : 'daily', enabled: true });
  }
  const wanted = new Set([...want.dashboards, ...want.charts].map((x) => x.key));
  for (const list of [had.dashboards, had.charts]) for (const [k, x] of list) if (!wanted.has(k)) done.push(['left over', x.name]);
  return done;
}

// ---------- by hand ----------

async function main(args) {
  const given = (name) => { const i = args.indexOf(`--${name}`); return i < 0 ? null : args[i + 1]; };
  const want = plan();
  if (args.includes('--queries')) {
    const { queries } = read();
    for (const c of want.charts) if (!queries[c.key]) console.log(`-- name: ${c.key}\n${c.sql}\n`);
    return;
  }
  const project = given('project') || process.env.BEETLE_POSTHOG_PROJECT || '';
  const url = (given('url') || process.env.BEETLE_POSTHOG_URL || 'https://us.posthog.com').replace(/\/$/, '');
  const key = process.env.BEETLE_POSTHOG_WRITE_KEY || '';
  if (!/^\d+$/.test(project) || !key) throw new Error('Needs --project and BEETLE_POSTHOG_WRITE_KEY. The top of this file says how.');
  if (!/^https:\/\//.test(url) && !/^http:\/\/(127\.0\.0\.1|localhost)(:|$)/.test(url)) throw new Error('The key goes over https only.');
  const limits = given('limits') ? JSON.parse(fs.readFileSync(given('limits'), 'utf8')) : {};
  const write = args.includes('--write');
  for (const [what, name] of await apply({ url, project, key, limits, write })) console.log(`${what.padEnd(10)} ${name}`);
  if (!write) console.log('\nNothing was changed. With --write it is done.');
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2)).catch((e) => { console.error(e.message); process.exit(1); });
