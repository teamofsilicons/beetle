// The documents somebody agrees to or is told of, with every version they ever had.
//
//   site/pages/trust/<doc>/<day>.md    one file a version, named by the day it was put up. Never changed afterwards, but for spelling:
//     title, about      the page's name and description
//     from              the day it is in force: for a change in substance at least NOTICE days after it was put up
//     kind              `substance`: people agree again. `small`: a word made clearer, nobody is asked
//     changes           what is different, short sentences with " | " between them
//
// The newest whose day has come is in force. One whose day is still to come is announced (trust.js, `coming`).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { company, field } from './trust-company.js';

const DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../site/pages/trust');
export const NOTICE = 30;
export const DOCS = { terms: 'Terms', privacy: 'Privacy', rules: 'Rules', 'child-safety': 'Child safety', 'delete-account': 'Delete your account' };
export const TOLD = ['terms', 'rules', 'privacy'];       // a change of these is announced; of the first two it is agreed to
export const AGREED = ['terms', 'rules'];
const DAY = /^\d{4}-\d{2}-\d{2}$/;
export const today = (at = Date.now()) => new Date(at).toISOString().slice(0, 10);

const read = new Map();                    // file -> { at, doc }
function one(doc, version) {
  const file = path.join(DIR, doc, `${version}.md`);
  const at = fs.statSync(file).mtimeMs;
  const had = read.get(file);
  if (had?.at === at) return had.doc;
  const [, head, text] = /^([\s\S]*?)\n---\n([\s\S]*)$/.exec(fs.readFileSync(file, 'utf8')) || [];
  if (!head) throw new Error(`site/pages/trust/${doc}/${version}.md has no head: "key: value" lines, then ---`);
  const facts = Object.fromEntries(head.trim().split('\n').map((l) => [l.slice(0, l.indexOf(':')).trim(), l.slice(l.indexOf(':') + 1).trim()]));
  const value = { doc, version, title: facts.title, about: facts.about, from: DAY.test(facts.from) ? facts.from : version, kind: facts.kind === 'small' ? 'small' : 'substance', changes: (facts.changes || '').split(' | ').map((s) => s.trim()).filter(Boolean), text: text.trim() };
  read.set(file, { at, doc: value });
  return value;
}
// Dev mode and tests: versions that aren't there, { doc, from, changes, kind? }, as if they had been put up today.
let made = [];
export function pretend(list) { made = list.map((v) => ({ version: v.from, title: DOCS[v.doc], about: '', kind: 'substance', text: 'Not written yet.', ...v })); }
// All of them, newest first.
export function versions(doc) {
  if (!Object.hasOwn(DOCS, doc)) return [];
  return [...made.filter((v) => v.doc === doc), ...written(doc)].sort((a, b) => b.version.localeCompare(a.version));
}
function written(doc) {
  return fs.readdirSync(path.join(DIR, doc)).map((f) => f.slice(0, -3)).filter((v) => DAY.test(v)).sort().reverse().map((v) => one(doc, v));
}
export const current = (doc, on = today()) => versions(doc).find((v) => v.from <= on) || versions(doc).at(-1);
export const coming = (doc, on = today()) => versions(doc).filter((v) => v.from > on).at(-1) || null;
// The last change in substance that is in force: whoever agreed to this one or a later one need not be asked.
export const binding = (doc, on = today()) => versions(doc).find((v) => v.from <= on && v.kind === 'substance') || current(doc, on);
// A version's words with the company's details in them: an older one has those of its last day.
export function words(v) {
  const list = versions(v.doc);
  const next = list[list.findIndex((x) => x.version === v.version) - 1];
  const day = next && next.from <= today() ? new Date(Date.parse(next.from) - 86400000).toISOString().slice(0, 10) : '';
  // {{?phone}}…{{/}}: only when there is one.
  return v.text.replace(/\{\{\?([\w.]+)\}\}([\s\S]*?)\{\{\/\}\}/g, (_, name, inner) => (field(name, day) ? inner : ''))
    .replace(/\{\{([\w.]+)\}\}/g, (_, name) => field(name, day) || (() => { throw new Error(`${v.doc} ${v.version} names {{${name}}}, which is empty in site/company.json`); })());
}
export const ofCompany = company;
