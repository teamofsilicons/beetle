// Who is behind Beetle, from site/company.json: one file, so that a detail that changes is changed once. The pages name
// them by their field, as in {{legal_name}} or {{privacy.email}} (trust-docs.js fills them in).
// `also` beside an email is a second address for the same thing, shown after the first.
//
//   node server/trust-company.js --check     says what is missing, and fails as long as a page needs it
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const FILE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../site/company.json');

// Without these no page may go out: the law, a store or the page itself wants them.
export const NEEDED = {
  legal_name: 'the company’s full legal name', address: 'its address, for letters', country: 'the country it is in, whose law the terms name', courts: 'the place whose courts the terms name',
  'privacy.email': 'where questions about data go', 'abuse.email': 'where reports about abuse go',
  'safety.name': 'the person who answers for the safety of children (Google Play asks for a name)', 'safety.email': 'where that person is reached',
  phone: 'a telephone number (Apple wants one in the terms of an app, and India’s rules for whoever offers a service)',
  'grievance.name': 'the grievance officer India’s rules ask for, by name', 'grievance.email': 'where the grievance officer is reached',
};
// The pages say these only when they are there. Who needs them, and when: docs/trust.md, "What only the company can do".
export const WISHED = {
  eu_representative: 'somebody in the EU who represents the company (GDPR, article 27; DSA, article 13)',
  accounts_support: 'where Silicon Accounts answers questions about a wrong date of birth; until then people write to us',
  uk_representative: 'the same in the United Kingdom (UK GDPR, article 27)', copyright_agent: 'the agent registered with the US Copyright Office',
};

const at = (c, field) => field.split('.').reduce((x, k) => x?.[k], c);
const empty = (v) => typeof v !== 'string' || !v.trim() || /\b(todo|tbd|xxx|example)\b/i.test(v);

let kept = { at: 0, all: null };
function all() {
  const when = fs.statSync(FILE).mtimeMs;
  if (kept.at !== when) kept = { at: when, all: JSON.parse(fs.readFileSync(FILE, 'utf8')) };
  return kept.all;
}
// The details in force on a day (2027-01-02), today's when none is named.
export function company(day = '') {
  const now = all();
  if (!day || day >= now.from) return now;
  return [...(now.earlier || [])].sort((a, b) => b.from.localeCompare(a.from)).find((c) => c.from <= day) || (now.earlier || []).at(-1) || now;
}
export const field = (name, day) => { const v = at(company(day), name); return empty(v) ? '' : v.trim(); };
export const missing = (names = NEEDED) => Object.keys(names).filter((f) => !field(f));
// Where the apps send somebody who wants to write to us.
export const contacts = () => ({ privacy: field('privacy.email'), abuse: field('abuse.email'), safety: field('safety.email'), grievance: field('grievance.email') });
// Who corrects a date of birth at Silicon Accounts. Empty: nobody has an address there yet, and people write to us.
export const accountsSupport = () => field('accounts_support');

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const gone = missing();
  const wished = missing(WISHED);
  for (const f of gone) console.error(`site/company.json: ${f} is empty: ${NEEDED[f]}.`);
  for (const f of wished) console.warn(`site/company.json: ${f} is empty, and the pages leave it out: ${WISHED[f]}.`);
  if (gone.length) { console.error('Beetle’s legal pages can’t go out like this.'); process.exit(1); }
  console.log('Everything the legal pages need is there.');
}
