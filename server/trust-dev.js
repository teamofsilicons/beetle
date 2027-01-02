// Only in dev mode and beside the stand-ins (npm run dev, dev:orgs): puts an account where an app has something to show. POST
// /api/dev/trust { to }, and GET /api/trust then answers as it would for somebody like that.
import * as may from './may.js';
import * as myData from './my-data.js';
import * as reports from './reports.js';
import * as silicons from './silicons.js';
import * as acts from './trust-acts.js';
import * as docs from './trust-docs.js';
import * as leave from './trust-leave.js';
import * as trust from './trust.js';
import { AI } from './trust-words.js';
import { bad } from './util.js';

const TEAM = { id: 'c:team', name: 'Somebody of the team', safety: true };
const ON = { platform: 'web' };
const yes = (terms, at = new Date().toISOString()) => [...docs.AGREED.map((what) => ({ what, version: terms || docs.current(what).version, at, on: ON })), { what: 'ai', version: String(AI), at, on: ON }];
const DAY = 86400e3;

export const TO = {
  new: 'nobody has asked them anything yet: first the age, then the terms',
  terms: 'their age is known, the terms are not agreed to',
  before: 'the same, and they were here before there were terms',
  again: 'they agreed to older terms, which have changed since',
  ok: 'nothing to ask',
  coming: 'the terms change in a month',
  remind: 'it is three months since they last read of the rules',
  birthday: 'nothing to ask, and it is their birthday today (day: another one, like 03-04)',
  away: 'turned away at the age step',
  'away-with-things': 'turned away, with things here that go in two weeks',
  paused: 'our team paused the account',
  closed: 'our team closed it',
  leaving: 'they asked to delete it',
  settled: 'a report of theirs was settled, and they got a word about the rules: two things to look at',
  'org-silicon': 'our team paused a silicon of their organization: its owners and admins read it (silicon: its id, else the first)',
  'org-paused': 'our team stopped all silicons of their organization',
  answered: 'our team answered what they objected to: kept: true, or we were wrong',
};
export async function put({ session, req, res, body }) {
  const { to } = body;
  if (!Object.hasOwn(TO, to)) throw bad(`Where to? ${Object.entries(TO).map(([k, v]) => `${k} (${v})`).join('; ')}.`);
  const { account } = session;
  if (to === 'answered') {
    const a = acts.objections().find((x) => x.object.by?.id === account.id);
    if (!a) throw bad('They objected to nothing. First one of paused, closed, org-silicon or org-paused, then POST /api/trust/acts/<id>/object.');
    await acts.answer(a.id, { kept: body.kept === true, words: body.kept === true ? 'We read it all again, and it is as we said.' : 'You are right: they had asked for it.', by: { id: 'c:other', name: 'Somebody else of the team' } });
    return trust.state(session, req);
  }
  if (to.startsWith('org-')) {
    const key = may.keyOf(session);
    if (!may.isOrg(key)) throw bad('That is for a work account, like c:dev.acme.');
    acts.forgetForTests({ id: key });
    const one = body.silicon || silicons.all().find((s) => may.isIn(s, key))?.id;
    if (to === 'org-silicon') await acts.act('silicon_paused', { silicon: one, rule: 'scam', words: 'On 2 January it wrote the same message to 400 people. Our rule is “No scams, no spam”. That’s why we paused it.', by: TEAM });
    else await acts.act('account_paused', { whom: { id: key, name: may.nameOfHome(key) }, rule: 'scam', words: 'Several of its silicons wrote the same message to many people.', by: TEAM });
    return trust.state(session, req);
  }
  await clear(session);
  res.setHeader('Set-Cookie', 'beetle_age=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0');
  delete req.headers.cookie;
  const put_ = (x, here) => trust.pretend(account, { age: { ok: true, at: new Date().toISOString(), by: 'date' }, agreed: [], seen: {}, ...x }, here);
  if (to === 'new') trust.pretend(account, null);
  else if (to === 'terms') put_({});
  else if (to === 'before') put_({ age: null }, true);
  else if (to === 'again') { docs.pretend([{ doc: 'terms', from: docs.today(), changes: ['You can pay for more room.', 'Organizations have an agreement of their own.'] }]); put_({ agreed: yes('2026-01-01') }); } else put_({ agreed: yes() });
  if (to === 'coming') docs.pretend([{ doc: 'terms', from: docs.today(Date.now() + 31 * DAY), changes: ['You can pay for more room.', 'Organizations have an agreement of their own.'] }]);
  if (to === 'remind') put_({ agreed: yes(null, new Date(Date.now() - 100 * DAY).toISOString()) });
  if (to === 'birthday') put_({ agreed: yes(), birthday: /^\d\d-\d\d$/.test(body.day) ? body.day : new Date().toLocaleDateString('en-CA', { timeZone: account.timezone || 'UTC' }).slice(5) });
  if (to.startsWith('away')) trust.pretend(account, null, false, true);
  if (to === 'away-with-things') await leave.begin(account, 'age', Date.now() + leave.DAYS * DAY);
  if (to === 'paused') await acts.act('account_paused', { whom: account, rule: 'scam', words: 'The same message went to many people who didn’t know you.', until: new Date(Date.now() + 7 * DAY).toISOString(), by: TEAM });
  if (to === 'closed') await acts.act('account_closed', { whom: account, rule: 'hate', words: 'You went on writing to somebody who had asked you to stop, after we had spoken to you.', by: TEAM });
  if (to === 'leaving') await leave.leave(session, { confirm: account.id, silicons: 'keep' });
  if (to === 'settled') {
    const { look } = await reports.look(session, { about: { type: 'person', id: 'c:somebody' } });
    const { report } = reports.send({ req, session, body: { look, kind: 'scam', words: 'They asked for my password.' } });
    reports.take(TEAM, report.id);
    reports.settle(TEAM, report.id, { result: 'paused', words: 'Thank you. Two others told us as well.' });
    await acts.act('warned', { whom: account, rule: 'scam', words: 'A link of yours was posted in many places at once.', by: TEAM });
  }
  return trust.state(session, req);
}
async function clear(session) {
  const { account } = session;
  docs.pretend([]);
  await leave.stay(session).catch(() => leave.forgetForTests(account));
  acts.forgetForTests(account);
  myData.drop(session);
  trust.believe(account.id);
}
