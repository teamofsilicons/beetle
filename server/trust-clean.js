// What is kept for a time only, and goes when that is over: looked at each hour. The privacy page says the same numbers
// (test/trust-pages.test.js compares them).
//
//   data/trust/cleaning.json   { since }   when this first ran: what lay in the trash before counts its days from then, so
//                                          that nothing disappears at once
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import * as myData from './my-data.js';
import * as phone from './phone.js';
import * as reports from './reports.js';
import * as acts from './trust-acts.js';
import * as leave from './trust-leave.js';
import * as trust from './trust.js';
import { now, readJson, writeJson } from './util.js';

const DAY = 86400e3;
export const KEPT = {
  trash: 30 * DAY,             // what was removed: a silicon with its folder, chats and log
  asked: 365 * DAY,            // what silicons asked of a computer (computer.js, log.jsonl)
  team: 365 * DAY,             // what our team looked at and did in the admin panel (admin-log.js)
};
const names = (folder) => { try { return fs.readdirSync(folder); } catch { return []; } };

const sinceFile = path.join(config.dataDir, 'trust', 'cleaning.json');
function since() {
  const had = Date.parse(readJson(sinceFile, null)?.since);
  if (had) return had;
  writeJson(sinceFile, { since: now() });
  return Date.now();
}
// By the time in its name, and by its own where it says none.
function trash(at) {
  const dir = path.join(config.dataDir, 'trash');
  const first = since();
  let n = 0;
  for (const f of names(dir)) {
    const when = Number(/-(\d{13})(?:-[a-z]+)?$/.exec(f)?.[1]) || fs.statSync(path.join(dir, f)).mtimeMs;
    if (at - Math.max(when, first) > KEPT.trash) { fs.rmSync(path.join(dir, f), { recursive: true, force: true }); n += 1; }
  }
  return n;
}
function asked(at) {
  const dir = path.join(config.dataDir, 'records', 'computers');
  const from = new Date(at - KEPT.asked).toISOString();
  for (const h of names(dir)) {
    for (const f of ['log.jsonl.1', 'log.jsonl']) {
      const file = path.join(dir, h, f);
      let text;
      try { text = fs.readFileSync(file, 'utf8'); } catch { continue; }
      const lines = text.split('\n').filter(Boolean);
      const left = lines.filter((l) => { try { return JSON.parse(l).at >= from; } catch { return false; } });
      if (left.length === lines.length) continue;
      if (left.length) fs.writeFileSync(file, `${left.join('\n')}\n`, { mode: 0o600 }); else fs.rmSync(file, { force: true });
    }
  }
}
// One file a month: it goes when its last day is that long ago.
function team(at) {
  const dir = path.join(config.dataDir, 'records', 'admin');
  for (const f of names(dir)) {
    const [, y, m] = /^log-(\d{4})-(\d{2})\.jsonl$/.exec(f) || [];
    if (y && at - Date.UTC(Number(y), Number(m), 1) > KEPT.team) fs.rmSync(path.join(dir, f), { force: true });
  }
}
export async function sweep(at = Date.now()) {
  const steps = { acts: () => acts.sweep(at), leave: () => leave.sweep(at), copies: () => myData.sweep(at), reports: () => reports.sweep(at), trash: () => trash(at), asked: () => asked(at), team: () => team(at), away: () => trust.sweep(at), devices: () => phone.forgetOld(at) };
  const out = {};
  for (const [name, step] of Object.entries(steps)) { try { out[name] = await step(); } catch (e) { console.error(`[beetle] Cleaning up (${name}) went wrong: ${e.message}`); } }
  return out;
}
let timer = null;
export function start() {
  if (timer) return;
  since();
  timer = setInterval(() => { sweep(); }, 3600e3);
  timer.unref();
  setTimeout(() => sweep(), 60e3).unref();
}
