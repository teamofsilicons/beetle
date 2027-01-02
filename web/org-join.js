// Coming into an organization: by a link (#/org/join/<token>) and by an invitation (#/org/invite/<id>). Both are for a
// person's individual account, whichever account is open, and both say what the organization can see before anything is
// agreed to. Joining makes a work account, and one tap at Silicon Accounts opens it.
import { api, h, icon, modal, orgAvatar, spinner, toast } from './ui.js';
import * as accounts from './accounts-here.js';
import { NOT_IN, OVER, OVER_TEXT, bare, faceOf, failed, idField, list, saying, whatTheySee } from './org-parts.js';

const enc = encodeURIComponent;
const sheet = (...kids) => h('div', { class: 'join' }, kids);
const big = (label, run, kind = 'primary') => h('button', { class: `btn lg ${kind}`.trim(), type: 'button', onclick: run }, label);
// Who it comes from, and the teams it gives.
const from = (by, teams) => [by?.name ? `${by.name} invited you` : '', teams?.length ? `${by?.name ? 'to' : 'To'} ${list(teams.map((t) => t.name || t))}` : ''].filter(Boolean).join(' ');

// The individual account of this browser, or ''. A page that opens with the link is there before the accounts are known.
const ownId = async () => { if (!accounts.individual()) await accounts.load().catch(() => {}); return accounts.individual()?.account.id || ''; };

// Waiting for a yes or a no: looked for when the live stream says that something changed, for as long as the page is there.
function waitFor(answered, still, then) {
  const stop = () => window.removeEventListener('beetle:accounts', look);
  async function look() {
    if (!still()) { stop(); return; }
    if (!await answered()) return;
    stop();
    if (still()) then();
  }
  window.addEventListener('beetle:accounts', look);
}

// An error with a page of its own, or the usual line.
function told(box, t, e, again, back) {
  if (e.code === 'link_over' || e.status === 404) { over(box, t); return; }
  if (e.code === 'other_account') { other(box, t); return; }
  box.replaceChildren(accounts.askedAgain(e, back) || failed(e, again));
  t.foot(h('button', { class: 'btn lg', type: 'button', onclick: () => t.go('#/') }, 'Not now'));
}
function over(box, t) {
  t.title(OVER);
  box.replaceChildren(h('p', { class: 'lead' }, OVER_TEXT));
  t.foot(big('OK', () => t.go('#/')));
}
function other(box, t) {
  t.title('This invitation is for another account');
  box.replaceChildren(h('p', { class: 'lead' }, 'Sign in with the account it was sent to.'));
  t.foot(big('Use another account', () => accounts.signInOther({ back: location.hash })), big('Not now', () => t.go('#/'), 'ghost'));
}
// It is for an individual account, and there is none in this browser.
function needsOwn(box, t, name) {
  t.title(`Join ${name} on Beetle`);
  box.replaceChildren(h('p', { class: 'lead' }, 'Links are for your individual account. Choose it on the next page: it has no organization after its name.'));
  t.foot(big('Continue', () => { location.href = accounts.signInAddress('', location.hash); }), big('Not now', () => t.go('#/'), 'ghost'));
}
// They are in: the last step is at Silicon Accounts.
function inNow(box, t, got) {
  t.title(`You’re in ${got.org.name}`);
  t.back(null);
  const id = got.work_account.id;
  box.replaceChildren(sheet(orgAvatar(got.org, 'xl'), h('p', { class: 'lead' }, 'Choose ', h('b', {}, bare(id)), ' on the next page to open it.')));
  t.foot(big('Continue', (e) => { e.currentTarget.disabled = true; location.href = accounts.signInAddress(id, '#/org/in'); }));
  accounts.load().catch(() => {});
}

// ---------- before signing in ----------

// One line for the sign-in screen: which organization a link leads to, and who sent it. Null when there is nothing to say.
export async function orgTeaser() {
  const [, token] = /^#\/org\/join\/([\w-]{8,80})$/.exec(location.hash) || [];
  if (!token) return null;
  const line = (face, title, text) => h('div', { class: 'invite-teaser' }, face, h('div', {}, h('b', {}, title), h('p', {}, text)));
  try {
    const { org, by, teams } = await api(`/api/org-links/${enc(token)}`);
    return line(orgAvatar(org), `Join ${org.name} on Beetle`, from(by, teams) ? `${from(by, teams)}.` : 'Sign in to join.');
  } catch (e) { return e.code === 'link_over' || e.status === 404 ? line(h('span', { class: 'avatar', 'aria-hidden': 'true' }, icon('link-break')), OVER, OVER_TEXT) : null; }
}

// ---------- a link ----------

export async function joinPage(box, t) {
  const { token } = t.r;
  t.title('Opening the link…');
  box.replaceChildren(spinner(''));
  const as = await ownId();
  if (!t.still()) return;
  let d;
  try { d = await api(`/api/org-links/${enc(token)}`, as ? { as } : {}); } catch (e) { if (t.still()) told(box, t, e, () => joinPage(box, t), `#/org/join/${token}`); return; }
  if (!t.still()) return;
  const { org } = d;
  const { me } = d;
  if (me?.state !== 'member' && (!me || !as)) { needsOwn(box, t, org.name); return; }
  if (me.state === 'member') {
    t.title(`You’re in ${org.name} already`);
    box.replaceChildren(sheet(orgAvatar(org, 'xl')));
    const row = accounts.all().find((a) => a.space.org_id === org.org_id);
    t.foot(big(`Open ${org.name}`, () => (row?.state === 'ok' ? accounts.openOne(row.account.id) : accounts.signInAs(accounts.last().orgs.find((o) => o.org_id === org.org_id)?.work_account.id || `c:${me.handle}.${org.org_id}`))));
    return;
  }
  if (me.state === 'asked') { asked(); return; }
  if (me.state === 'no') { notLetIn(); return; }
  t.title(`Join ${org.name} on Beetle`);
  const url = `/api/org-links/${enc(token)}`;
  const note = d.ask ? h('textarea', { class: 'textarea', rows: '2', maxlength: '200', placeholder: 'Who you are, or why you’d like to join' }) : null;
  const say = h('div', { 'aria-live': 'polite' });
  const go = big(d.ask ? 'Ask to join' : `Join ${org.name}`, join);
  const you = h('p', { class: 'org-you' });
  let up = false;
  const settle = () => { if (!up) return; go.disabled = !handle.ok; you.replaceChildren(...(handle.ok ? ['You’ll be ', h('b', {}, `${handle.value}.${org.org_id}`), '.'] : [])); };
  const handle = idField({ label: 'Your handle', value: me.handle, after: `.${org.org_id}`, free: (v) => api(`${url}/handle?handle=${enc(v)}`, { as }), onChange: settle });
  up = true;
  const sign = me.sign_in;                                   // this sign-in is from before organizations
  box.replaceChildren(head(org, d.by, d.teams), sign ? h('p', { class: 'lead' }, 'To show your organizations, Silicon Accounts asks once more.') : h('div', { class: 'stack' }, handle.node, you, note ? h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'A word to its admins'), note) : null), whatTheySee(org.name), say);
  t.foot(sign ? big('Continue', () => { location.href = `${sign}&back=${enc(`/${location.hash}`)}`; }) : go, big('Not now', () => t.go('#/'), 'ghost'));
  if (!sign) settle();

  async function join() {
    go.disabled = true;
    say.replaceChildren();
    try {
      const got = await api(`${url}/join`, { method: 'POST', body: { handle: handle.value, ...(note?.value.trim() ? { note: note.value.trim() } : {}) }, as });
      if (!t.still()) return;
      if (got.state === 'in') inNow(box, t, got); else asked();
    } catch (e) {
      if (!t.still()) return;
      go.disabled = false;
      if (e.code === 'handle_taken') handle.problem(saying(e));
      else if (e.code === 'link_over' || e.code === 'already_member') joinPage(box, t);
      else say.replaceChildren(accounts.askedAgain(e, location.hash) || failed(e));
    }
  }
  // Shown until they press OK: not who said no, nor why.
  function notLetIn() {
    t.title(`${org.name} didn’t let you in`);
    box.replaceChildren(sheet(orgAvatar(org, 'xl'), h('p', { class: 'lead' }, NOT_IN)));
    t.foot(big('OK', async (e) => { e.currentTarget.disabled = true; await api(`/api/org-links/${enc(token)}/join`, { method: 'DELETE', as }).catch(() => {}); if (t.still()) t.go('#/'); }));
  }
  function asked() {
    t.title('You asked to join');
    waitFor(async () => { const now = await api(`/api/org-links/${enc(token)}`, { as }).catch(() => null); return !!now && now.me?.state !== 'asked'; }, t.still, () => joinPage(box, t));
    box.replaceChildren(sheet(orgAvatar(org, 'xl'), h('p', { class: 'lead' }, `We’ve asked ${org.name}’s admins. You’ll hear here when there’s an answer.`)));
    t.foot(big('OK', () => t.go('#/')), big('Take it back', async (e) => {
      const b = e.currentTarget;
      b.disabled = true;
      try { await api(`/api/org-links/${enc(token)}/join`, { method: 'DELETE', as }); toast('Taken back.'); if (t.still()) t.go('#/'); } catch (err) { b.disabled = false; toast(saying(err), 'bad'); }
    }, 'ghost'));
  }
}
const head = (org, by, teams) => h('div', { class: 'join-head' }, orgAvatar(org, 'xl'), from(by, teams) ? h('p', {}, by?.pfp ? faceOf(by, 'xs') : null, from(by, teams)) : null);

// ---------- an invitation ----------

export async function invitedPage(box, t) {
  const url = `/api/org-invites/${enc(t.r.id)}`;
  t.title('Opening the invitation…');
  box.replaceChildren(spinner(''));
  const as = await ownId();
  if (!t.still()) return;
  if (!as) { needsOwn(box, t, 'an organization'); return; }
  let i;
  try { i = await api(url, { as }); } catch (e) { if (t.still()) told(box, t, e, () => invitedPage(box, t), location.hash); return; }
  if (!t.still()) return;
  const org = { org_id: i.org_id, name: i.org_name, logo_url: i.logo_url };
  t.title(`Join ${org.name} on Beetle`);
  const say = h('div', { 'aria-live': 'polite' });
  const acts = [
    big(`Join ${org.name}`, async () => { await answer('accept', (got) => inNow(box, t, got)); }),
    big('Not now', () => t.go('#/'), 'ghost'),
    big('Decline', async () => {
      if (!await modal({ title: `Decline ${org.name}’s invitation?`, body: h('p', { class: 'lead' }, 'Whoever invited you sees that you said no. They can invite you again.'), actions: [{ label: 'Cancel' }, { label: 'Decline', kind: 'primary', value: true }] })) return;
      await answer('decline', () => { toast(`You declined ${org.name}’s invitation.`); accounts.load().catch(() => {}); t.go('#/'); });
    }, 'ghost'),
  ];
  async function answer(what, then) {
    for (const b of acts) b.disabled = true;
    say.replaceChildren();
    try { const got = await api(`${url}/${what}`, { method: 'POST', body: {}, as }); if (t.still()) then(got); } catch (e) {
      if (!t.still()) return;
      for (const b of acts) b.disabled = false;
      if (e.code === 'link_over') over(box, t); else say.replaceChildren(accounts.askedAgain(e, location.hash) || failed(e));
    }
  }
  box.replaceChildren(head(org, i.by, i.teams), h('p', { class: 'org-you' }, 'You’ll be ', h('b', {}, `${i.handle}.${i.org_id}`), '.'), whatTheySee(org.name), say);
  t.foot(acts);
}

// ---------- the first moment in one ----------

// "You're in Acme", once: with the silicons that are for them. While there are none the first page says so by itself.
export function inNote(me, silicons, { go }) {
  const { org } = me;
  const some = silicons.filter((s) => s.org?.org_id === org.org_id && s.stage === 'deployed').slice(0, 8);
  if (!some.length) return null;
  return modal({
    title: `You’re in ${org.name}`,
    body: (close) => h('div', { class: 'stack in-note' }, h('p', { class: 'lead' }, 'These silicons are for you.'),
      h('div', { class: 'in-faces' }, some.map((s) => h('button', { type: 'button', onclick: () => { close(true); go(`#/s/${s.handle}`); } }, faceOf({ ...s, name: s.displayName }, 'lg'), h('span', {}, s.displayName))))),
    actions: [{ label: 'OK', kind: 'primary' }],
  });
}
