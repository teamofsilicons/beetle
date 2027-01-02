// Making an organization, in three steps on one page (#/org/new): what it is called, a look at it before it is made, and
// the one tap at Silicon Accounts that opens it. Then who else is in it (#/org/welcome). It is made by the person's
// individual account, whichever account is open: nobody needs an individual Beetle for it. What was typed, and the key it is
// made with, are kept until it is open, so a page that is loaded again goes on where it was and never makes a second one.
import { api, h, icon, orgAvatar, spinner } from './ui.js';
import * as accounts from './accounts-here.js';
import { bare, failed, idField, logoPicker, saying, slug } from './org-parts.js';
import { inviteBox } from './org-invite.js';

const KEY = 'beetle:org-making';
const kept = { get() { try { return JSON.parse(sessionStorage.getItem(KEY) || 'null'); } catch { return null; } }, set(v) { try { if (v) sessionStorage.setItem(KEY, JSON.stringify(v)); else sessionStorage.removeItem(KEY); } catch { /* a private window: kept in memory alone */ } } };
const newKey = () => `org-${crypto.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`}`;
let form = null;

export function makePage(box, t) {
  const own = accounts.individual();
  if (!own) { notYet(box, t); return; }
  const as = own.account.id;
  form ||= kept.get() || { key: newKey(), name: '', org_id: '', handle: slug(bare(as)), logo_id: null, logo_url: null, state: '' };
  const save = () => kept.set(form);
  const again = { as };
  const leave = () => (t.closable ? t.close() : t.go('#/start'));
  // It was being made when the page was loaded again.
  if (form.state === 'making') make(true); else if (form.state === 'made') ready(); else details();

  function details(problem) {
    t.title('Make an organization');
    t.back(leave);
    const name = h('input', { class: 'input', value: form.name, maxlength: '100', placeholder: 'Acme', autocomplete: 'organization', id: 'org-name' });
    const logo = logoPicker({ org: { org_id: form.org_id || form.name, name: form.name, logo_url: form.logo_url }, as, used: (got) => { form.logo_id = got.logo_id; form.logo_url = got.url; save(); } });
    const next = h('button', { class: 'btn primary lg', type: 'button', disabled: true }, 'Next');
    const you = h('p', { class: 'org-you' });
    let up = false;                                          // both fields are there: one of them already says something as it is made
    const settle = () => {
      if (!up) return;
      form.org_id = id.value;
      form.handle = handle.value;
      handle.node.querySelector('.after').textContent = `.${id.value || 'acme'}`;
      you.replaceChildren(...(handle.ok && id.value ? ['You’ll be ', h('b', {}, `${handle.value}.${id.value}`), '.'] : []));
      next.disabled = !(name.value.trim() && id.ok && handle.ok);
      save();
    };
    const id = idField({ label: 'Organization id', value: form.org_id, placeholder: 'acme', hint: 'This can’t be changed later.', free: (v) => api(`/api/orgs/available?id=${encodeURIComponent(v)}`, again), onChange: () => settle() });
    const handle = idField({ label: 'Your handle', value: form.handle, after: `.${form.org_id || 'acme'}`, onChange: () => settle() });
    up = true;
    id.typed = !!form.org_id && form.org_id !== slug(form.name);
    name.addEventListener('input', () => {
      form.name = name.value;
      logo.show({ name: name.value.trim(), org_id: id.value || name.value });
      if (!id.typed) id.set(slug(name.value), { soon: 400 });
      settle();
    });
    next.addEventListener('click', () => { form.name = name.value.trim(); save(); look(); });
    box.replaceChildren(h('form', { class: 'org-form', onsubmit: (e) => { e.preventDefault(); if (!next.disabled) next.click(); } },
      h('div', { class: 'org-form-top' }, logo.node, h('div', { class: 'field grow' }, h('label', { class: 'field-label', for: 'org-name' }, 'Name'), name)),
      id.node, handle.node, you,
      accounts.here()?.account.id === as ? null : h('p', { class: 'field-hint' }, `New organizations are made from your individual account, ${bare(as)}.`),
      h('button', { type: 'submit', hidden: true })));
    settle();
    t.foot(next);
    if (problem) (problem.on === 'handle' ? handle : id).problem(problem.text); else if (matchMedia('(pointer: fine)').matches) name.focus({ preventScroll: true });
  }

  const org = () => ({ org_id: form.org_id, name: form.name, logo_url: form.logo_url });
  const shown = () => h('div', { class: 'org-look' }, orgAvatar(org(), 'xl'), h('div', {}, h('b', {}, form.name), h('span', { class: 'mono' }, form.org_id)));
  // Nothing is made before this was read: an id is for good.
  function look() {
    t.title(`Make ${form.name}?`);
    t.back(() => details());
    const go = h('button', { 'data-count': 'org.make', class: 'btn primary lg', type: 'button', onclick: () => make(false) }, `Make ${form.name}`);
    const fact = (mark, text) => h('li', {}, icon(mark), h('span', {}, text));
    box.replaceChildren(shown(), h('ul', { class: 'org-facts' },
      fact('user', ['You’ll be ', h('b', {}, `${form.handle}.${form.org_id}`), ', its owner.']),
      fact('house-simple', `It gets a Home and silicons of its own. They belong to ${form.name}, not to you.`),
      fact('chat-circle', `Chats in ${form.name} are separate from your own.`),
      fact('lock-simple', `The id ${form.org_id} can’t be changed.`)));
    t.foot(go);
    go.focus({ preventScroll: true });
  }

  // `asked`: it was asked for before the page was loaded again, so first how far it is.
  async function make(asked) {
    form.state = 'making';
    save();
    t.title(`Making ${form.name}…`);
    t.back(null);
    t.foot();
    box.replaceChildren(shown(), spinner(`Making ${form.name}…`));
    const made = (d) => { Object.assign(form, { state: 'made', org_id: d.org.org_id, name: d.org.name || form.name, logo_url: d.org.logo_url || form.logo_url, account: d.work_account?.id || `c:${form.handle}.${form.org_id}` }); save(); accounts.load().catch(() => {}); if (t.still()) ready(); };
    try {
      if (asked) {
        for (let i = 0; i < 20 && t.still(); i++) {
          const d = await api(`/api/orgs/making?key=${encodeURIComponent(form.key)}`, again);
          if (d.state === 'complete') { made(d); return; }
          if (d.state === 'none') break;
          await new Promise((ok) => { setTimeout(ok, 1500); });
        }
      }
      made(await api('/api/orgs', { method: 'POST', body: { key: form.key, org_id: form.org_id, name: form.name, handle: form.handle, ...(form.logo_id ? { logo_id: form.logo_id } : {}) }, ...again }));
    } catch (e) {
      if (!t.still()) return;
      form.state = '';
      if (e.code) form.key = newKey();                       // refused, so nothing was made: what is sent next is another one
      save();
      if (e.code === 'org_taken' || e.code === 'handle_taken') { details({ on: e.code === 'handle_taken' ? 'handle' : 'id', text: saying(e) }); return; }
      look();
      box.append(accounts.askedAgain(e, '#/org/new') || failed(e));
    }
  }

  function ready() {
    t.title(`${form.name} is ready`);
    t.back(null);
    box.replaceChildren(h('p', { class: 'lead' }, 'Choose ', h('b', {}, bare(form.account)), ' on the next page.'), shown());
    const go = h('button', { class: 'btn primary lg', type: 'button', onclick: () => { const to = accounts.signInAddress(form.account, '#/org/welcome'); go.disabled = true; kept.set(null); form = null; location.href = to; } }, 'Continue');
    t.foot(go);
    go.focus({ preventScroll: true });
  }
}
// There is no individual sign-in in this browser to make one from.
function notYet(box, t) {
  t.title('Make an organization');
  t.back(() => (t.closable ? t.close() : t.go('#/start')));
  box.replaceChildren(h('p', { class: 'lead' }, 'New organizations are made from your individual account. Choose it on the next page: it has no organization after its name.'));
  t.foot(h('button', { class: 'btn primary lg', type: 'button', onclick: (e) => { e.currentTarget.disabled = true; location.href = accounts.signInAddress('', '#/org/new'); } }, 'Continue'));
  accounts.load().then(() => { if (t.still() && accounts.individual()) makePage(box, t); }, () => {});
}

// ---------- who else is in it (#/org/welcome) ----------

export function welcomePage(box, t) {
  const { org } = t.ctx.me;
  if (!org) { t.go('#/'); return; }
  t.title(`Who else is in ${org.name}?`);
  const invite = inviteBox({ me: t.ctx.me, open: 'mail' });
  box.replaceChildren(invite.node);
  const on = () => t.go('#/');
  const draw = () => t.foot(h('button', { class: `btn lg${invite.sent ? ' primary' : ''}`, type: 'button', onclick: on }, invite.sent ? 'Done' : 'Skip for now'));
  invite.onSent = draw;
  draw();
}
