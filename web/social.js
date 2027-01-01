// People, groups and sharing: the dialogs and the invite page. Chats with people and groups are
// Silicon DM's; sharing a silicon is Beetle's own (who may talk to it from their Beetle).
// The shell calls these with ctx = { me, go(hash), refresh(), onLeave(fn) }. What each dialog
// resolves with is written above it.
import { api, askApproval, h, icon, avatar, groupAvatar, modal, toast, oops, spinner, debounce, confirmBox, ago, when, menu } from './ui.js';
import { contactLine, everyone, peopleChanged } from './people.js';

const enc = encodeURIComponent;
const face = (p, size = '') => avatar({ id: p.id, uuid: p.uuid, handle: p.handle || undefined, displayName: p.name || p.title || p.id, pfp: p.pfp, seed: p.seed }, size);
const saying = (e) => (e.hint ? `${e.message} ${e.hint}` : e.message || String(e));
const put = (node, ...kids) => node.replaceChildren(...kids.flat(Infinity).filter((k) => k != null && k !== false));
const listOf = (r) => (Array.isArray(r) ? r : r?.items || []);
const ID_TIP = 'Everyone on Silicon has an id: c:name for a person, si:name for a silicon.';
const WHOLE_ID = /^(c|si):[a-z0-9][a-z0-9_.-]{0,62}$/;    // what the host takes as an id
const BARE_ID = /^[a-z0-9][a-z0-9_.-]{1,62}$/;            // 'ana' may be someone's c:ana
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

// A dialog's body is done with once the dialog is closed or closing: nothing more is drawn into it,
// and nothing closes it a second time.
const gone = (node) => !node.isConnected || !!node.closest('.modal-back.closing');

// A button whose request is on its way shows a spinner in place of its label, at the same width
// and under the same name for screen readers, and pressing it again does nothing (callers check
// isBusy). It stays focusable, so the keyboard keeps its place. Answers what `work` answers.
const isBusy = (btn) => btn.getAttribute('aria-busy') === 'true';
async function busy(btn, work) {
  const kids = [...btn.childNodes];
  const named = btn.hasAttribute('aria-label');
  if (!named) btn.setAttribute('aria-label', btn.textContent.trim());
  btn.style.minWidth = `${btn.offsetWidth}px`;
  btn.setAttribute('aria-busy', 'true');
  btn.setAttribute('aria-disabled', 'true');
  btn.replaceChildren(h('span', { class: 'spin', 'aria-hidden': 'true' }));
  try { return await work(); } finally {
    btn.replaceChildren(...kids);
    btn.style.minWidth = '';
    btn.removeAttribute('aria-busy');
    btn.removeAttribute('aria-disabled');
    if (!named) btn.removeAttribute('aria-label');
  }
}

async function copy(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* older browsers, or no permission */ }
  const t = h('textarea', { style: { position: 'fixed', opacity: '0' } });
  t.value = text;
  document.body.append(t);
  t.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { ok = false; }
  t.remove();
  return ok;
}

export const inviteInfo = (token) => api(`/api/invites/${enc(token)}`);

// The DM chats not in Beetle yet, newest first, as New chat suggests them. Kept for half a minute,
// so the dialog opens with them every time; adding a chat to Beetle, or taking one off, forgets
// them. The shell may call warmRecent() early, and forgetRecent() when it adds a chat itself.
let recent = null;
let recentAt = 0;
export function warmRecent() {
  if (!recent || Date.now() - recentAt > 30000) {
    recentAt = Date.now();
    const asking = api('/api/rail/more').then((r) => {
      if ((r?.stale || r?.partial) && recent === asking) recent = null;   // DM didn't answer, or not all of it yet: ask again next time
      return listOf(r).slice(0, 8);
    }).catch(() => { if (recent === asking) recent = null; return []; });
    recent = asking;
  }
  return recent;
}
export const forgetRecent = () => { recent = null; ofKind.clear(); };

// For the + beside Silicons, Carbons and Groups: every DM chat of that kind not in Beetle yet, and
// the silicons the carbon looks after on Silicon Accounts. Kept a little while, like the above. Each
// answers rather than fails, and once it has, what it answered can be read at once (`known`), so a
// picker that opens after it draws it straight away instead of a moment later.
const known = new WeakMap();                       // one of the promises below -> what it answered
const keep = (p) => { p.then((v) => known.set(p, v)); return p; };
const ofKind = new Map();                          // kind -> { at, asking }
// Answers { items, stale, partial, error }. `stale`: Silicon DM did not answer, so `items` may be old
// or missing; `partial`: more of it is still on its way to Beetle (asked again in a moment); `error`:
// Beetle itself did not (what to say about it). None of these is kept: the next picker asks again.
export function warmKind(kind) {
  const hit = ofKind.get(kind);
  if (hit && Date.now() - hit.at < 30000) return hit.asking;
  const asking = keep(api(`/api/rail/more?kind=${enc(kind)}`)
    .then((r) => ({ items: listOf(r), stale: !!r?.stale || r?.dm === false, partial: !!r?.partial, error: '' }), (e) => ({ items: [], stale: true, partial: false, error: saying(e) }))
    .then((got) => { if ((got.stale || got.partial) && ofKind.get(kind)?.asking === asking) ofKind.delete(kind); return got; }));
  ofKind.set(kind, { at: Date.now(), asking });
  return asking;
}
// Only a member of this host may read them. They are read quietly: a sign-in that isn't allowed to
// manage silicons (the carbon would have to approve that first) has none here, and is never asked
// to approve anything for a list. The empty list it gets then carries that approval as `approve`,
// for the picker to offer as a row the carbon may press. Whatever came back, a failure too, is kept
// a minute from when it came, so a picker never asks again for every letter typed, or waits on it again.
let theirs = null;
let theirsAt = 0;
export function warmTheirs() {
  if (theirs && Date.now() - theirsAt < 60000) return theirs;
  theirsAt = Date.now();
  const asking = keep(api('/api/accounts/silicons', { again: true }).then((r) => listOf(r).map((x) => ({
    id: x.id, uuid: x.uuid || null, name: x.display_name || x.id, pfp: x.pfp_url || null, kind: 'silicon', here: !!x.here,
  })), (e) => (e?.code === 'needs_account_approval' ? Object.assign([], { approve: e }) : []))
    .finally(() => { if (theirs === asking) theirsAt = Date.now(); }));
  theirs = asking;
  return asking;
}
// The carbon just approved managing their silicons: the list is read again, now it can be.
export const forgetTheirs = () => { theirs = null; };

// Adding a chat to Beetle: the list shows it from now on, with its messages. Answers its item.
const addToBeetle = (cid) => api('/api/rail', { method: 'POST', body: { cid } }).finally(forgetRecent);

// ---------- one box that finds people, and chats on Silicon DM ----------
// Typing a name suggests people the carbon knows on Silicon DM, and a name that could be an id
// ('ana', '@ana') is also looked up as c:ana. A whole id is looked up; an email (when `email` is
// on) can be invited. With `chats` on, the DM chats not in Beetle yet show under it.
// onChat, onPerson and onEmail may answer a promise. Until it settles the picked row shows a
// spinner and nothing else can be picked. Then the box empties for the next one, or keeps what was
// typed when the answer is false (it didn't go; the caller says why). onBlank runs on Enter in the
// empty box.
// With `kind` ('silicon', 'carbon' or 'group') it shows only that kind, and its empty box shows all
// of it: the chats already in the list (`listed()`; picking one runs onOpen), the ones only on
// Silicon DM, then `extra()`, people with no chat yet (picking one runs onPerson). What is in the
// list shows at once; the rest joins it under those rows as it comes, with a spinner until then.
// With `few()`, everyone the carbon knows: its empty box shows the first of them, and typing finds them
// too. `unfit(a)` says why somebody can't be picked here, or '': they aren't shown.
function picker({ placeholder, chats = false, kind = null, listed = () => [], extra = null, only = null, email = false, taken = () => false, few = null, unfit = () => '', onChat, onOpen = null, onPerson, onEmail, onBlank = null }) {
  const input = h('input', { class: 'input', type: 'text', placeholder, title: ID_TIP, autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', 'aria-label': placeholder });
  const out = h('div', { class: 'found-list' });
  const wait = h('div', { class: 'found-wait', hidden: true }, h('span', { class: 'spin', 'aria-hidden': 'true' }));
  // The carbon's silicons on Silicon Accounts, when Beetle may not read them until the carbon
  // approves that: one quiet row under everything, which asks them to, only when it is pressed.
  const unlock = extra ? h('button', { class: 'found found-more', type: 'button', 'data-key': 'unlock', hidden: true },
    h('span', { class: 'avatar sm' }, icon('eye')), h('span', { class: 'grow' }, 'Show all my silicons')) : null;
  const node = h('div', { class: 'finder' }, input, out, wait, unlock);
  let turn = 0;          // the newest look; what an older one finds is dropped
  let again = null;      // draws the newest look again, with what the lists have now
  let shown = null;      // what was typed when the rows now shown were drawn
  let answered = null;   // what was typed when the rows now shown were found (their first row is final)
  let want = null;       // Enter was pressed for this before its rows came: the first is picked when they do
  let working = false;   // a pick is on its way
  let partial = false;   // more rows were still coming for what is shown (a pick stops them coming)
  let held = [];         // rows switched off for now
  let pressing = false;  // a pointer is down on the picker: nothing is drawn until it is let go
  let owed = null;       // what is drawn then
  let pressTimer = 0;

  // A picker for one kind reads what there is of it once, as it opens (or takes it from a moment
  // ago), and narrows that down as the carbon types. Whatever of it comes later joins the rows of
  // the look on screen.
  const lists = kind ? { dm: null, theirs: extra ? extra() : [] } : null;
  // Silicon DM's part is asked for again on the side: on each look while DM isn't answering, by
  // itself while the picker is open and DM's answer is still missing what it has further back (a
  // second later, then less often), and every 20 s while the picker says DM isn't answering, so DM
  // coming back shows its rows with nothing typed. Until a better answer comes, the rows stay as
  // they are, so nothing blinks while the carbon types.
  let asking = null;     // DM's part, asked for again and not in yet
  let pause = 1000;      // until it is asked again by itself
  let soonTimer = 0;
  let awayTimer = 0;
  let awayHeard = null;  // while it waits: the page's own list read finding DM answering again asks at once
  function stopAway() {
    clearTimeout(awayTimer);
    if (awayHeard) { window.removeEventListener('beetle:dm-answers', awayHeard); awayHeard = null; }
  }
  function takeDm(p) {
    lists.dm = p;
    p.then((got) => {
      if (lists.dm !== p) return;
      if (got.partial) soon(); else pause = 1000;
      if (got.stale) awayLater(); else stopAway();
      again?.();
    });
  }
  // Asked again in 20 s, or as soon as the page's own list read finds DM answering, whichever is first.
  // Either way the wait ends there, so a closed picker is let go within 20 s.
  function awayLater() {
    stopAway();
    if (gone(node)) return;
    const back = () => { stopAway(); if (!gone(node) && known.get(lists.dm)?.stale) askAgain(); };
    awayTimer = setTimeout(back, 20000);
    awayHeard = back;
    window.addEventListener('beetle:dm-answers', back);
  }
  function askAgain() {
    if (!lists || asking || gone(node)) return;
    const had = known.get(lists.dm);
    const p = warmKind(kind);
    asking = p;
    p.then((got) => {
      asking = null;
      // After a partial answer, DM not answering is news too: the picker settles and says so. Only
      // Beetle itself not answering keeps the rows it had, and asks again.
      if (!got.stale || (had?.partial && (!got.error || !had.items.length))) takeDm(p);
      else if (had?.partial) soon();
      else awayLater();                                             // still not answering: again in a while
    });
  }
  function soon() {
    clearTimeout(soonTimer);
    if (gone(node)) return;
    soonTimer = setTimeout(askAgain, pause);
    pause = Math.min(pause * 2, 8000);
  }
  if (lists) {
    takeDm(warmKind(kind));
    lists.theirs.then?.(() => again?.());
  }

  const row = (key, id, act, why, ...kids) => {
    const b = h('button', { class: 'found', type: 'button', 'data-key': key, 'data-id': id || null, disabled: !!why }, ...kids, why ? h('span', { class: 'badge' }, why) : null);
    b.addEventListener('click', () => pick(b, act));
    return b;
  };
  const chatRow = (it) => row(it.key || `c:${it.cid}`, it.id, () => (it.listed ? onOpen(it) : onChat(it)), null,
    it.kind === 'group' ? groupAvatar({ id: it.id || it.cid, title: it.title, pfp: it.pfp }, 'sm') : face({ ...it, name: it.title }, 'sm'),
    h('span', { class: 'grow' }, h('b', {}, it.title)),
    it.last?.at ? h('span', { class: 'found-time' }, when(it.last.at)) : null);
  const personRow = (a) => row(`p:${a.id}`, a.id, () => onPerson(a),
    a.me ? 'You' : taken(a) ? 'Added' : only && a.kind !== only ? (only === 'carbon' ? 'A silicon' : 'A person') : null,
    face(a, 'sm'),
    h('span', { class: 'grow' }, h('b', {}, a.name), a.name !== a.id ? h('span', { class: 'mono' }, ` ${a.id}`) : null));
  const emailRow = (to) => row(`e:${to}`, null, () => onEmail(to), null,
    h('span', { class: 'avatar sm', 'data-tone': 'blue' }, icon('envelope-simple', 'fill')),
    h('span', { class: 'grow' }, 'Invite ', h('b', {}, to)));
  const head = (text) => h('div', { class: 'found-head' }, text);
  const hint = (text, bad = false) => h('div', { class: `found-hint${bad ? ' bad' : ''}` }, text);
  // What to say when nothing was found for what was typed.
  const nobody = (name, q, bare, byId) => {
    if (email && /.@/.test(q)) return 'Keep typing their email.';
    if (!bare) return `No one you know is called “${name}”. Try their id, like c:ana.`;
    return byId?.reason === 'unknown' ? `No one you know is called “${name}”, and no one has the id c:${bare}.` : `No one you know is called “${name}”.`;
  };

  // Rows that can't be picked for now: they are for older text (Enter waits for the new ones), or
  // another row is being picked.
  function hold(except = null) {
    release();
    held = [...out.querySelectorAll('button.found:not(:disabled)')].filter((b) => b !== except);
    for (const b of held) b.disabled = true;
    node.setAttribute('aria-busy', 'true');
  }
  function release() {
    for (const b of held) b.disabled = false;
    held = [];
    node.removeAttribute('aria-busy');
  }
  const pickFirst = () => out.querySelector('button.found:not(:disabled)')?.click();

  // While a pointer is down on the picker, nothing is drawn: a row put in place of the one under it,
  // or above it, would take the click or lose it. What came meanwhile is drawn once it is let go,
  // after the click.
  function letGo() {
    if (!pressing) return;
    pressing = false;
    clearTimeout(pressTimer);
    document.removeEventListener('pointerup', letGo, true);
    document.removeEventListener('pointercancel', letGo, true);
    const run = owed;
    owed = null;
    if (run) setTimeout(run);
  }
  node.addEventListener('pointerdown', (e) => {
    if (pressing || e.target === input) return;
    pressing = true;
    document.addEventListener('pointerup', letGo, true);
    document.addEventListener('pointercancel', letGo, true);
    pressTimer = setTimeout(letGo, 5000);                         // a release this page never heard of
  });

  // Draws the rows found for `q`. More of them for what is already shown (rows that came late) go
  // under the rows shown, which stay where they are; the next look sorts them all again. The
  // keyboard stays on the same row when it is still there. Until the look is `complete`, more rows
  // are still coming: a spinner says so. The first row shown is final, so an Enter picks it; one
  // pressed before there is any waits for one, then picks it. `locked`: the unlock row may show.
  function draw(q, kids, complete = true, locked = false) {
    if (pressing) {
      const mine = turn;
      owed = () => { if (mine === turn && !working) draw(q, kids, complete, locked); };
      return;
    }
    const at = out.contains(document.activeElement) ? document.activeElement.dataset.key : null;
    release();
    const fresh = kids.flat(Infinity).filter((k) => k != null && k !== false);
    const isRow = (n) => !!n.matches?.('button.found[data-key]');
    if (kind && q === shown) {
      const kept = new Set([...out.children].filter(isRow));
      const keys = new Set([...kept].map((b) => b.dataset.key));
      const ids = new Set([...kept].map((b) => b.dataset.id).filter(Boolean));
      for (const n of [...out.childNodes]) if (!kept.has(n)) n.remove();          // only what is under the rows
      out.append(...fresh.filter((n) => !isRow(n) || !(keys.has(n.dataset.key) || ids.has(n.dataset.id))));
    } else put(out, ...fresh);
    shown = q;
    partial = !complete;
    wait.hidden = complete;
    if (complete) node.removeAttribute('aria-busy'); else node.setAttribute('aria-busy', 'true');
    if (unlock) {
      const had = document.activeElement === unlock;
      unlock.hidden = !(locked && complete);                      // once nothing more comes above it
      if (had && unlock.hidden) input.focus({ preventScroll: true });
    }
    const sure = complete || !!out.querySelector('button.found:not(:disabled)');
    if (sure) answered = q;
    if (at) (out.querySelector(`[data-key="${CSS.escape(at)}"]:not(:disabled)`) || input).focus({ preventScroll: true });
    if (want === null) return;
    if (gone(node)) { want = null; return; }                      // dismissed: nothing is picked
    if (!sure) { hold(); return; }                                // its rows can't be picked until it is
    const go = want === q;
    want = null;
    if (go) pickFirst();
  }
  const show = (q, ...kids) => draw(q, kids);

  // One look, made of parts that each answer rather than fail: `need` is asked for this look alone,
  // and nothing is drawn before it is in (the rows for the last words stay until then); the picker's
  // own lists may still be on their way, or be asked for again. What is in is drawn at once, and
  // again whenever one of them comes in, while this is still the newest look: `paint(got, complete)`.
  async function gather(mine, need, paint) {
    const got = {};
    for (const [k, v] of await Promise.all(Object.entries(need).map(async ([k, p]) => [k, await p]))) got[k] = v;
    if (mine !== turn) return;
    again = () => {
      if (mine !== turn || working) return;
      const now = { ...got };
      let complete = true;
      for (const [k, p] of Object.entries(lists)) {
        if (!p?.then) now[k] = p;
        else if (known.has(p)) now[k] = known.get(p);
        else complete = false;
      }
      paint(now, complete && !now.dm?.partial);
    };
    again();
  }

  // Everything of `kind` the carbon has, newest first: what is in the list, what is only on Silicon
  // DM (`got.dm`), then the silicons with no chat yet (`got.theirs`). The last two may not be in yet.
  // `q` narrows it to a name or id. `away` says why Silicon DM's part is missing, when it is.
  // `locked`: Silicon Accounts wants the carbon's approval before Beetle may list their silicons
  // (offered once DM answered: without it, there is no chat to start with them).
  function everything(q, got) {
    const dm = got.dm?.items || [];
    const more = got.theirs || [];
    const fits = (x) => !q || `${x.title || x.name || ''} ${x.id || ''}`.toLowerCase().includes(q);
    const mine = listed().filter((it) => it.kind === kind).map((it) => ({ ...it, listed: true }));
    const keys = new Set(mine.map((it) => it.key));
    const all = [...mine, ...dm.filter((it) => it.kind === kind && !keys.has(it.key))];
    const ids = new Set(all.map((it) => it.id));
    const stamp = (it) => Date.parse(it.at || '') || 0;
    const rows = all.filter(fits).sort((a, b) => stamp(b) - stamp(a));
    return {
      rows,
      rest: more.filter((a) => !a.here && !ids.has(a.id) && fits(a)),
      ids: new Set([...ids, ...more.map((a) => a.id)]),
      away: got.dm?.error ? hint(got.dm.error, true) : got.dm?.stale && !got.dm.partial && !dm.length ? hint(DM_AWAY) : null,
      locked: !!more.approve && !!got.dm && !got.dm.stale,
    };
  }
  const NONE = { silicon: 'No silicons yet.', carbon: 'No chats with people yet. Type a name or id to start one.', group: 'No groups yet.' };
  const DM_AWAY = 'Silicon DM isn’t answering right now.';

  async function showFew(mine) {
    wait.hidden = shown !== null;
    let list;
    try { list = (await few()).filter((a) => !unfit(a)); } catch (e) { if (mine === turn) show('', hint(saying(e), true)); return; }
    if (mine !== turn) return;
    const part = (title, of) => (of.length ? [head(title), of.slice(0, 8).map(personRow)] : null);
    show('', list.length ? [part('People', list.filter((a) => a.kind !== 'silicon')), part('Silicons', list.filter((a) => a.kind === 'silicon'))] : hint('Type a name or id.'));
  }

  async function showRecent(mine) {
    if (few) return showFew(mine);
    if (!chats) return show('');
    if (kind) {
      return gather(mine, {}, (got, complete) => {
        const { rows, rest, away, locked } = everything('', got);
        draw('', [rows.map(chatRow), rest.map(personRow), away || (complete && !rows.length && !rest.length && !locked ? hint(NONE[kind]) : null)], complete, locked);
      });
    }
    const list = await warmRecent();
    if (mine === turn) show('', list.length ? [head('On Silicon DM'), list.map(chatRow)] : null);
    return undefined;
  }

  // Typing in a box for one kind: what of it fits, then people of that kind with no chat yet
  // (by name, or anyone by their whole id). A group has no people to find. The search is asked for
  // that kind alone, so people of the other kind with the same name never crowd it out.
  async function lookKind(mine, raw, name, q, whole, bare) {
    const findPeople = async () => {
      if (kind === 'group') return { items: [] };
      if (whole) {
        const r = await api(`/api/people/lookup?id=${enc(q)}`);
        return r.found ? { items: [r.account] } : { items: [], miss: r.message || `Nobody has the id ${q}.` };
      }
      const r = await api(`/api/people/search?q=${enc(q)}&kind=${enc(kind)}`);
      return { items: r.items || [], away: !!r.stale };
    };
    const ofIt = (a) => (kind === 'silicon') === (a.kind === 'silicon' || /^si:/.test(a.id || ''));
    const need = {
      people: findPeople().catch((e) => ({ items: [], error: saying(e) })),
      byId: bare && kind === 'carbon' ? api(`/api/people/lookup?id=${enc(`c:${bare}`)}`).catch(() => null) : null,
    };
    return gather(mine, need, ({ people, byId, ...got }, complete) => {
      const have = everything(q, got);
      const folks = people.items.filter((a) => ofIt(a) && !have.ids.has(a.id)).slice(0, 8);
      if (byId?.found && byId.account && ofIt(byId.account) && !have.ids.has(byId.account.id) && !folks.some((a) => a.id === byId.account.id)) folks.push(byId.account);
      const none = !have.rows.length && !have.rest.length && !folks.length;
      const wrongKind = whole && people.items.length > 0 && !people.items.some(ofIt);
      const miss = people.miss || (wrongKind ? (kind === 'carbon' ? `${q} is a silicon.` : `${q} is a person.`)
        : kind === 'group' ? `No group is called “${name}”.`
          : kind === 'silicon' ? `No silicon you know is called “${name}”. Try its id, like si:name.`
            : nobody(name, q, bare, byId));
      // What went wrong is said even under rows: something may be missing from them.
      const note = people.error ? hint(people.error, true) : have.away || (people.away ? hint(DM_AWAY) : null);
      draw(raw, [have.rows.map(chatRow), have.rest.map(personRow), folks.map(personRow), note || (none && complete ? hint(miss) : null)], complete, have.locked);
    });
  }

  async function look() {
    if (working) return undefined;                                // looked at again once the pick is done
    turn += 1;
    const mine = turn;
    if (lists && known.get(lists.dm)?.stale) askAgain();
    const raw = input.value.trim();
    if (!raw) return showRecent(mine);
    const name = raw.replace(/^@/, '');
    const q = name.toLowerCase();
    if (!q) return show(raw);                                     // just '@' so far
    if (email && EMAIL.test(raw)) return show(raw, emailRow(raw));
    const whole = kind !== 'group' && WHOLE_ID.test(q);
    if (!whole && kind !== 'group' && /^(c|si):/.test(q)) return show(raw, hint('Keep typing their whole id.'));
    const bare = !whole && BARE_ID.test(q) ? q : null;
    if (kind) {
      try { return await lookKind(mine, raw, name, q, whole, bare); } catch (e) {
        if (mine === turn) show(raw, hint(saying(e), true));
        return undefined;
      }
    }
    try {
      const [known, found, people, byId] = await Promise.all([
        few ? few().catch(() => []) : [],
        chats ? api(`/api/rail/more?q=${enc(q)}`).then((r) => listOf(r).slice(0, 5)).catch(() => []) : [],
        whole
          ? api(`/api/people/lookup?id=${enc(q)}`).then((r) => (r.found ? [r.account] : { miss: r.message || `Nobody has the id ${q}.` }))
          : api(`/api/people/search?q=${enc(q)}`).then((r) => (r.items || []).slice(0, 6)),
        bare ? api(`/api/people/lookup?id=${enc(`c:${bare}`)}`).catch(() => null) : null,
      ]);
      if (mine !== turn) return undefined;
      const all = known.filter((a) => `${a.name} ${a.id}`.toLowerCase().includes(q)).slice(0, 8);
      for (const a of Array.isArray(people) ? people : []) if (!all.some((x) => x.id === a.id)) all.push(a);
      // Whoever has that id comes after the people the carbon knows, so Enter never prefers a stranger.
      if (byId?.found && byId.account && !all.some((a) => a.id === byId.account.id)) all.push(byId.account);
      const folks = all.filter((a) => !unfit(a));
      return show(raw,
        found.length ? [head('Chats'), found.map(chatRow)] : null,
        folks.length ? [chats && found.length ? head('People') : null, folks.map(personRow)] : null,
        !found.length && !folks.length ? hint(all.length ? unfit(all[0]) : whole ? people.miss : nobody(name, q, bare, byId)) : null);
    } catch (e) {
      if (mine === turn) show(raw, hint(saying(e), true));
    }
    return undefined;
  }
  const later = debounce(look, 200);

  // Typing makes whatever is still being looked up old. An empty box shows its suggestions at once.
  function changed() {
    turn += 1;
    if (want !== null) { want = null; release(); }
    if (input.value.trim()) later(); else look();
  }
  function clear() { input.value = ''; changed(); input.focus({ preventScroll: true }); }

  // One pick at a time: its row shows a spinner while the box and the other rows wait. A picker that
  // was dismissed picks nothing (an Enter that was waiting for its rows, say).
  async function pick(b, act) {
    if (working || gone(node)) return;
    working = true;
    want = null;
    turn += 1;                                                    // rows still being looked up are for before
    hold(b);
    wait.hidden = true;
    input.readOnly = true;
    const time = b.querySelector('.found-time');
    if (time) time.hidden = true;
    const spin = h('span', { class: 'spin', 'aria-hidden': 'true' });
    b.append(spin);
    b.setAttribute('aria-busy', 'true');
    let went = false;
    try { went = (await act()) !== false; } catch (e) { oops(e); }
    working = false;
    if (gone(node)) return;                                       // the dialog closed, or was drawn again
    spin.remove();
    if (time) time.hidden = false;
    b.removeAttribute('aria-busy');
    input.readOnly = false;
    release();
    if (went) clear();
    else if (lists || partial || input.value.trim() !== answered) look();     // the lists may have moved on meanwhile
  }

  // The box waits while something else uses what was picked (a group being made). Rows still
  // being looked up then are for before; they are looked up again after.
  function lock(on) {
    working = on;
    input.readOnly = on;
    if (on) { turn += 1; hold(); wait.hidden = true; return; }
    release();
    if (partial || input.value.trim() !== answered) look();
  }

  // The unlock row asks the carbon to approve (the same step any other request that needs it shows),
  // then reads their silicons again: they join the rows.
  unlock?.addEventListener('click', async () => {
    const asked = known.get(lists.theirs)?.approve;
    if (working || isBusy(unlock) || !asked) return;
    if (!(await busy(unlock, () => askApproval(asked))) || gone(node)) return;
    forgetTheirs();
    lists.theirs = extra();
    lists.theirs.then(() => again?.());
    look();
  });

  input.addEventListener('input', changed);
  // Enter picks the first row shown for exactly what is typed now; when there is none yet and more
  // are coming, it waits for one. An empty box picks nothing, and Enter never presses the unlock row.
  // The arrows move through the rows.
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.isComposing) {
      e.preventDefault();
      const now = input.value.trim();
      if (working) return;
      if (!now) { onBlank?.(); return; }
      if (now === answered) pickFirst();
      else { want = now; hold(); }
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      rowsNow()[0]?.focus();
    }
  });
  const rowsNow = () => [...out.querySelectorAll('button.found:not(:disabled)'), ...(unlock && !unlock.hidden ? [unlock] : [])];
  const arrows = (e) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const rows = rowsNow();
    const at = rows.indexOf(document.activeElement);
    if (e.key === 'ArrowUp' && at <= 0) { input.focus(); return; }
    rows[Math.min(rows.length - 1, at + (e.key === 'ArrowDown' ? 1 : -1))]?.focus();
  };
  out.addEventListener('keydown', arrows);
  unlock?.addEventListener('keydown', arrows);
  look();
  return { input, node, clear, lock };
}

// ---------- start a chat or a group ----------

async function startWith(ids, title) {
  const chat = await api('/api/chats', { method: 'POST', body: { members: ids, title } });
  const item = await addToBeetle(chat.id).catch(() => null);
  return { id: chat.id, item };
}

// New chat, or New group. Resolves { id, item } once the chat is made and in Beetle (item is its
// place in the list, or null when that couldn't be read), or undefined when closed.
export function newChatDialog(ctx, { group = false } = {}) {
  return modal({ title: group ? 'New group' : 'New chat', top: true, body: (close) => (group ? groupBody(close) : chatBody(close)) });
}

// Picking a person starts the chat with them (or opens the one there is); picking a DM chat adds it.
function chatBody(close) {
  const problem = h('div', { class: 'note bad', hidden: true });
  const area = h('div', { class: 'stack new-chat' });
  const run = async (work) => {
    problem.hidden = true;
    try {
      const r = await work();
      if (!gone(area)) close(r);
      return true;
    } catch (e) {
      problem.textContent = saying(e);
      problem.hidden = false;
      return false;
    }
  };
  const find = picker({
    placeholder: 'Name or id',
    chats: true,
    onChat: (it) => run(async () => ({ id: it.cid, item: await addToBeetle(it.cid) })),
    onPerson: (a) => run(() => startWith([a.id], '')),
  });
  find.input.setAttribute('autofocus', '');
  area.append(find.node, problem);
  return area;
}

// The + beside Silicons, Carbons or Groups: all of that kind the carbon has, newest first, under the
// way to make a new one (`make` names it). One already in the list opens; a chat on Silicon DM is
// added; someone found by name or id, or (with `theirs`, for a member of this host) a silicon they
// look after on Silicon Accounts with no chat yet, gets one. Everything but opening one goes through
// Silicon DM, so the shell opens this only for a carbon who has it. Resolves { open: item } for one
// in the list, { id, item } as New chat does, { make: true }, or undefined when closed.
const KIND_TITLES = { silicon: 'Silicons', carbon: 'Carbons', group: 'Groups' };
export function addDialog(ctx, kind, { listed = () => [], make = null, theirs = false } = {}) {
  return modal({ title: KIND_TITLES[kind], top: true, body: (close) => kindBody(close, { kind, listed, make, theirs }) });
}

function kindBody(close, { kind, listed, make, theirs }) {
  const problem = h('div', { class: 'note bad', hidden: true });
  const area = h('div', { class: 'stack new-chat' });
  const done = (value) => { if (!gone(area)) close(value); };
  const run = async (work) => {
    problem.hidden = true;
    try {
      done(await work());
      return true;
    } catch (e) {
      problem.textContent = saying(e);
      problem.hidden = false;
      return false;
    }
  };
  const find = picker({
    placeholder: kind === 'group' ? 'Search your groups' : 'Name or id',
    chats: true,
    kind,
    listed,
    extra: kind === 'silicon' && theirs ? warmTheirs : null,
    onOpen: (it) => { done({ open: it }); return true; },
    onChat: (it) => run(async () => ({ id: it.cid, item: await addToBeetle(it.cid) })),
    onPerson: (a) => run(() => startWith([a.id], '')),
  });
  find.input.setAttribute('autofocus', '');
  area.append(...[
    make ? h('button', { class: 'found found-make', type: 'button', 'data-key': 'make', onclick: () => done({ make: true }) },
      h('span', { class: 'avatar sm' }, icon(kind === 'silicon' ? 'plus' : 'users-three')),
      h('span', { class: 'grow' }, h('b', {}, make))) : null,
    find.node,
    problem,
  ].filter(Boolean));
  return area;
}

// Who is picked so far, each with a way to take them out again.
const chipsOf = (picked, still, changed) => picked.map((p) => h('span', { class: 'chip' }, face(p, 'xs'), h('span', {}, p.name),
  h('button', { type: 'button', 'aria-label': `Remove ${p.name}`, disabled: still, onclick: () => { picked.splice(picked.indexOf(p), 1); changed(); } }, icon('x'))));

// People, and a name. A name makes a group people are invited to; two or more people without one
// make a plain chat of several.
function groupBody(close) {
  const picked = [];
  let creating = false;
  const name = h('input', { class: 'input', type: 'text', maxlength: '120', placeholder: 'Group name', 'aria-label': 'Group name', autofocus: true });
  const chips = h('div', { class: 'chips' });
  const hint = h('p', { class: 'field-hint', hidden: true }, 'People join when they accept.');
  const problem = h('div', { class: 'note bad', hidden: true });
  const go = h('button', { class: 'btn primary', type: 'button', disabled: true }, 'Create');
  // Enter with nothing typed in the people box makes the group. Who is picked sits above the box,
  // as on Messages' To line, so it stays put while the results under it change.
  const find = picker({ placeholder: 'Add people by name or id', taken: (a) => picked.some((p) => p.id === a.id), onPerson: (a) => { picked.push(a); draw(); }, onBlank: () => create() });
  const area = h('div', { class: 'stack new-chat' }, name, hint, chips, find.node, problem,
    h('div', { class: 'row', style: { justifyContent: 'flex-end' } }, h('button', { class: 'btn', type: 'button', onclick: () => close(undefined) }, 'Cancel'), go));
  function draw() {
    put(chips, chipsOf(picked, creating, () => { draw(); find.input.focus(); }));
    const named = !!name.value.trim();
    const ready = picked.length > 0 && (named || picked.length > 1);
    hint.hidden = !named;
    if (!creating) go.disabled = !ready;            // while it is being made, the button shows that instead
    go.title = ready ? '' : !picked.length ? 'Add people' : 'Add someone else, or name the group';
  }
  // Once it is asked for, what is picked stays put: nothing typed or removed now would be in it.
  async function create() {
    if (creating || go.disabled) return;
    creating = true;
    problem.hidden = true;
    name.readOnly = true;
    find.lock(true);
    draw();
    try {
      const r = await busy(go, () => startWith(picked.map((p) => p.id), name.value.trim()));
      if (!gone(area)) close(r);
    } catch (e) {
      problem.textContent = saying(e);
      problem.hidden = false;
    }
    creating = false;
    if (gone(area)) return;
    name.readOnly = false;
    find.lock(false);
    draw();
  }
  name.addEventListener('input', draw);
  name.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); find.input.focus(); } });
  go.addEventListener('click', create);
  draw();
  return area;
}

// ---------- more people on a call ----------

// For the call that is on (tabhost.js). `me`: this carbon's id. `on()`: the ids of who is on it or being rung, who
// aren't offered. `ring(people, key)` has them rung; pressed again after an error, it gets the same key. `gone`:
// aborted when the call is over. Resolves { people, got }, `got` being what ring() answered, or undefined.
const AT_ONCE = 20;                                // the host takes no more in one go
export function addToCallDialog({ me, on, ring, gone: over }) {
  return modal({ title: 'Add people', top: true, body: (close) => {
    over.addEventListener('abort', () => close(undefined), { once: true });
    const key = crypto.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const picked = [];
    const silicons = new Set();                    // the ones they can talk to here
    const few = async () => { const list = await everyone(me); for (const a of list) if (a.mine) silicons.add(a.id); return list; };
    const unfit = (a) => {
      if (a.me || a.id === me) return 'You are on this call.';
      if (on().includes(a.id)) return `${a.name} was added already.`;
      return /^si:/.test(a.id) && !silicons.has(a.id) ? 'You can only add silicons you can talk to here.' : '';
    };
    const chips = h('div', { class: 'chips' });
    const problem = h('div', { class: 'note bad', role: 'alert', hidden: true });
    const go = h('button', { class: 'btn primary', type: 'button', disabled: true, onclick: () => send() }, 'Add');
    const find = picker({ placeholder: 'Name or id', few, unfit, taken: (a) => picked.some((p) => p.id === a.id), onBlank: () => send(),
      onPerson: (a) => { if (picked.length >= AT_ONCE) { toast(`You can add ${AT_ONCE} at a time.`); return false; } picked.push(a); draw(); return true; } });
    find.input.setAttribute('autofocus', '');
    function draw(still = false) {
      put(chips, chipsOf(picked, still, () => { draw(); find.input.focus(); }));
      if (!still) go.disabled = !picked.length;
    }
    async function send() {
      if (!picked.length || isBusy(go)) return;
      problem.hidden = true;
      find.lock(true);
      draw(true);
      try { const got = await busy(go, () => ring(picked, key)); if (!gone(area)) close({ people: picked, got }); return; } catch (e) {
        problem.textContent = saying(e);
        problem.hidden = false;
      }
      if (gone(area)) return;
      find.lock(false);
      draw();
    }
    const area = h('div', { class: 'stack new-chat' }, chips, find.node, problem,
      h('div', { class: 'row', style: { justifyContent: 'flex-end' } }, h('button', { class: 'btn', type: 'button', onclick: () => close(undefined) }, 'Cancel'), go));
    return area;
  } });
}

// ---------- who is in a chat ----------

// Who is in a chat, and for a group its name, inviting and removing people, and leaving. Resolves
// { left: true }, { removed: true } (taken off Beetle's list; the shell says so, with Undo),
// { look: 'search' | 'pins' | 'shared' } to find something in it, { changed: true } when anything else
// changed, or undefined.
export function chatInfoDialog(ctx, chat) {
  const cid = typeof chat === 'string' ? chat : chat.id;
  const url = `/api/chats/${enc(cid)}`;
  let changed = false;
  return modal({
    title: chat?.kind === 'group' ? 'Group' : 'Chat',
    top: true,
    body: (close) => {
      const area = h('div', { class: 'stack' }, spinner());
      const done = (value) => { if (!gone(area)) close(value); };
      let running = false;
      // One change at a time. The control that asked for it shows it is working; the dialog is then
      // drawn again from the answer, with the keyboard back on the same control, or on `focus`.
      async function run(btn, work, { ok = '', focus = '' } = {}) {
        if (running) return false;
        running = true;
        changed = true;                       // even if the dialog is closed before the answer comes
        const was = document.activeElement;
        const key = area.contains(was) ? was.dataset.key : null;
        try {
          const next = await (btn ? busy(btn, work) : work());
          if (ok) toast(ok, 'good');
          if (next?.left || next?.removed) done(next.left ? { left: true } : { removed: true });
          else if (next?.id && !gone(area)) {
            draw(next);
            const to = (focus || key) && area.querySelector(`[data-key="${CSS.escape(focus || key)}"]`);
            if (to && !to.disabled) {
              to.focus({ preventScroll: true });
              if (to.tagName === 'INPUT') to.setSelectionRange(to.value.length, to.value.length);
            } else if (key) area.closest('.modal')?.focus({ preventScroll: true });
          }
          return true;
        } catch (e) { oops(e); return false; } finally { running = false; }
      }
      function draw(info) {
        const manage = info.canManage;
        const isGroup = info.kind === 'group';
        let head = null;
        if (isGroup) {
          let pic = groupAvatar({ id: cid, title: info.title, pfp: info.pfp || chat?.pfp }, 'lg');
          // An owner changes the group's picture by pressing it: a new one from this device, or none.
          if (manage) {
            const file = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/gif', hidden: true });
            const change = h('button', { class: 'info-pic', type: 'button', title: 'Change picture', 'aria-label': 'Change the group’s picture', 'data-key': 'picture' }, pic, h('span', { class: 'info-pic-edit', 'aria-hidden': 'true' }, icon('camera', 'fill')));
            const put = (f) => {
              if (!f) return;
              if (f.size > 2e6) { toast('A picture is 2 MB at most.'); return; }
              run(change, async () => {
                const res = await fetch(`${url}/picture`, { method: 'PUT', credentials: 'same-origin', body: f, headers: { 'Content-Type': f.type } });
                const data = await res.json().catch(() => null);
                if (!res.ok) throw new Error(data?.error?.message || 'That picture could not be saved.');
              }, { ok: 'Picture changed.', focus: 'picture' });
            };
            file.addEventListener('change', () => { put(file.files[0]); file.value = ''; });
            change.addEventListener('click', () => {
              if (!(info.pfp || chat?.pfp)) { file.click(); return; }
              menu(change, [
                { label: 'Choose a picture', icon: 'image', run: () => file.click() },
                { label: 'Remove picture', icon: 'trash', danger: true, run: () => run(change, () => api(`${url}/picture`, { method: 'DELETE', body: {} }), { ok: 'Picture removed.', focus: 'picture' }) },
              ]);
            });
            pic = h('span', { class: 'info-pic-wrap' }, change, file);
          }
          if (info.named && manage) {
            const title = h('input', { class: 'input', type: 'text', maxlength: '120', value: info.title, 'aria-label': 'Group name', 'data-key': 'name' });
            const save = h('button', { class: 'btn', type: 'submit', 'data-key': 'rename' }, 'Rename');
            head = h('div', { class: 'info-head' }, pic, h('form', { class: 'row grow', onsubmit: (e) => {
              e.preventDefault();
              const t = title.value.trim();
              if (t && t !== info.title) run(save, () => api(url, { method: 'PATCH', body: { title: t } }), { ok: 'Renamed.', focus: 'name' });
            } }, title, save));
          } else head = h('div', { class: 'info-head' }, pic, h('b', { class: 'grow' }, info.title));
        }
        const removeOf = (m) => {
          const label = m.pending ? `Withdraw ${m.name}’s invitation` : `Remove ${m.name}`;
          const b = h('button', { class: 'btn sm ghost icon', type: 'button', title: label, 'aria-label': label, 'data-key': `remove:${m.id}` }, icon('x'));
          b.addEventListener('click', async () => {
            if (running) return;
            const sure = await confirmBox(m.pending
              ? { title: `Withdraw ${m.name}’s invitation?`, text: '', action: 'Withdraw', danger: true }
              : { title: `Remove ${m.name}?`, text: `${m.name} will stop seeing this group.`, action: 'Remove', danger: true });
            if (sure) run(b, () => api(`${url}/members/${enc(m.id)}`, { method: 'DELETE', body: {} }));
          });
          return b;
        };
        const list = h('div', { class: 'list' }, info.members.map((m) => h('div', { class: 'item' }, face(m),
          h('div', { class: 'grow' }, h('b', {}, m.name), m.name !== m.id ? h('p', { class: 'mono' }, m.id) : null),
          h('div', { class: 'item-actions' },
            m.me ? h('span', { class: 'badge' }, 'You') : null,
            m.owner ? h('span', { class: 'badge info' }, 'Owner') : null,
            m.pending ? h('span', { class: 'badge warn', title: 'They join when they accept.' }, 'Invited') : null,
            manage && !m.me ? removeOf(m) : null))));
        const find = manage ? picker({ placeholder: 'Invite by name or id', taken: (a) => info.members.some((m) => m.id === a.id),
          onPerson: (a) => run(null, () => api(`${url}/members`, { method: 'POST', body: { id: a.id } }), { ok: `${a.name} is invited.`, focus: 'invite' }) }) : null;
        if (find) find.input.dataset.key = 'invite';
        const off = h('button', { class: 'btn ghost', type: 'button', title: 'It stays on Silicon DM.', 'data-key': 'off' }, 'Hide from Beetle');
        off.addEventListener('click', () => run(off, async () => {
          await api(`/api/rail/${enc(`c:${cid}`)}/hidden`, { method: 'PUT', body: { hidden: true } });
          forgetRecent();
          return { removed: true };
        }));
        const leave = isGroup && info.named ? h('button', { class: 'btn danger', type: 'button', 'data-key': 'leave' }, 'Leave') : null;
        leave?.addEventListener('click', async () => {
          if (running) return;
          if (await confirmBox({ title: `Leave ${info.title}?`, text: 'Someone in the group can invite you back.', action: 'Leave', danger: true })) {
            run(leave, () => api(`${url}/members/${enc(info.me.id)}`, { method: 'DELETE', body: {} }));
          }
        });
        // Mute: one press, shown at once (the list keeps it, and puts it back if Beetle could not).
        const key = `c:${cid}`;
        const muteBox = h('input', { type: 'checkbox', role: 'switch', 'aria-label': 'Mute', 'data-key': 'mute' });
        muteBox.checked = !!ctx.muted?.(key);
        muteBox.addEventListener('change', async () => { const want = muteBox.checked; if ((await ctx.mute?.(key, want)) === false && !gone(area)) muteBox.checked = !!ctx.muted?.(key); });
        const mute = ctx.mute ? h('label', { class: 'info-mute' }, icon('bell-slash'), h('span', { class: 'grow' }, 'Mute'), h('span', { class: 'switch' }, muteBox, h('i', {}))) : null;
        // What was said, pinned and shared in it.
        const look = (what, name, label) => h('button', { class: 'btn', type: 'button', 'data-key': what, onclick: () => done({ look: what, ...(changed ? { changed: true } : {}) }) }, icon(name), label);
        const other = isGroup ? null : info.members.find((m) => !m.me && m.id !== info.me?.id);
        put(area,
          head,
          h('div', { class: 'info-finds' }, look('search', 'magnifying-glass', 'Search'), look('pins', 'push-pin', 'Pinned'), look('shared', 'images', 'Shared')),
          list,
          other && !other.deleted && info.members.length === 2 ? contactLine(other, { changed: () => { changed = true; ctx.refresh?.(); } }) : null,
          find ? find.node : null,
          mute,
          isGroup && !info.named ? h('p', { class: 'field-hint' }, 'To change who’s here, start a new group.') : null,
          // On a phone the buttons take two lines; Done keeps to the right edge either way.
          h('div', { class: 'row wrap' }, off, leave,
            h('button', { class: 'btn', type: 'button', 'data-key': 'done', style: { marginLeft: 'auto' }, onclick: () => done() }, 'Done')));
      }
      api(url).then((info) => { if (!gone(area)) draw(info); }).catch((e) => {
        if (!gone(area)) put(area, h('div', { class: 'note bad' }, saying(e)), h('div', {}, h('button', { class: 'btn', type: 'button', onclick: () => done() }, 'Close')));
      });
      return area;
    },
  }).then((v) => v ?? (changed ? { changed: true } : undefined));   // closed with the x or Escape after a change
}

// ---------- invitations waiting for you on Silicon DM ----------

// Resolves { id, item, contact } after joining one (the chat to open, its place in the list or null,
// and who may be saved to the contacts now),
// { changed: true } after declining, or undefined.
export function invitationsDialog(ctx, rail) {
  const items = (rail?.invitations || []).slice();
  let changed = false;
  return modal({
    title: items[0]?.kind === 'request' ? 'Message requests' : 'Invitations',
    body: (close) => {
      const area = h('div', { class: 'stack' });
      const done = (value) => { if (!gone(area)) close(value); };
      async function answer(inv, accept, btn, other, row) {
        if (isBusy(btn) || isBusy(other)) return;
        other.disabled = true;
        changed = true;                       // even if the dialog is closed before the answer comes
        let got;
        try {
          got = await busy(btn, async () => {
            const r = await api(`/api/chat-invitations/${inv.kind}/${enc(inv.id)}/${accept ? 'accept' : 'decline'}`, { method: 'POST', body: {} });
            const id = accept ? r?.chat?.id : null;
            return { id, contact: r?.contact || null, item: id ? await addToBeetle(id).catch(() => null) : null };
          });
        } catch (e) {
          other.disabled = false;
          oops(e);
          return;
        }
        items.splice(items.indexOf(inv), 1);
        if (got.id) { peopleChanged(); done({ id: got.id, item: got.item, contact: got.contact }); return; }
        if (!items.length) { done({ changed: true }); return; }
        // The next invitation takes the keyboard, on the same button.
        const had = row.contains(document.activeElement);
        const next = row.nextElementSibling || row.previousElementSibling;
        const at = [...row.querySelectorAll('button')].indexOf(btn);
        row.remove();
        if (had) next?.querySelectorAll('button')[at]?.focus({ preventScroll: true });
      }
      // The picture is of what you would join: the group, or the one you would chat with (the title
      // names them; who invited you is the line under it).
      const rowOf = (inv) => {
        const no = h('button', { class: 'btn sm ghost', type: 'button' }, 'Decline');
        const yes = h('button', { class: 'btn sm primary', type: 'button' }, inv.kind === 'request' ? 'Accept' : 'Join');
        const request = inv.kind === 'request';
        const by = request ? inv.with?.id || 'Chat request' : inv.by?.name || 'Someone';
        const row = h('div', { class: request ? 'item request' : 'item' },
          inv.kind === 'group' ? groupAvatar({ id: inv.id, title: inv.title }) : face(inv.with || { id: inv.id, name: inv.title }),
          h('div', { class: 'grow' }, h('b', { dir: 'auto' }, inv.title), h('p', {}, `${by}${inv.at ? ` · ${ago(inv.at)}` : ''}`)),
          request && inv.previewSource === 'history' && h('small', {}, 'Last message', inv.previewAt ? ` · ${ago(inv.previewAt)}` : ''),
          request && (inv.preview
            ? h('div', { class: 'request-message', dir: 'auto' }, inv.preview)
            : h('small', {}, 'No message was delivered with this request.')),
          h('div', { class: 'item-actions' }, no, yes));
        no.addEventListener('click', () => answer(inv, false, no, yes, row));
        yes.addEventListener('click', () => answer(inv, true, yes, no, row));
        return row;
      };
      put(area, items.length ? h('div', { class: 'list' }, items.map(rowOf)) : h('div', { class: 'empty' }, 'Nothing waiting.'));
      return area;
    },
  }).then((v) => v ?? (changed ? { changed: true } : undefined));   // closed with the x or Escape after a decline
}

// ---------- share a silicon ----------

// Who may talk to a silicon from their Beetle: a link anyone can use, people invited by id or by
// email, and who is in. Resolves undefined.
export function shareDialog(ctx, silicon) {
  const handle = silicon.handle || String(silicon.id || '').replace(/^si:/, '');
  const name = silicon.displayName || silicon.name || silicon.id;
  const url = `/api/silicons/${enc(handle)}/share`;
  return modal({
    title: `Share ${name}`,
    top: true,
    body: () => {
      const people = h('div', { class: 'list' }, h('div', { class: 'item' }, spinner()));
      const linkBox = h('input', { class: 'input mono', type: 'text', readonly: true, placeholder: 'Making a link…', 'aria-label': 'Invite link', onfocus: (e) => e.target.select() });
      const copyBtn = h('button', { class: 'btn primary', type: 'button', disabled: true }, icon('copy'), 'Copy');
      const said = h('div', { class: 'field-hint', hidden: true });
      let state = { link: null, guests: [], invites: [] };
      let asked = 0;      // requests made, in order
      let shown = 0;      // the newest one whose answer is on screen
      const say = (tone, ...kids) => { said.hidden = false; said.className = `field-hint ${tone}`.trim(); put(said, kids); };

      // Every answer carries the whole state. One older than what is on screen never replaces it
      // (a guest just removed would come back), except to fill in a link that isn't there yet.
      const ask = (path, opts) => {
        const n = ++asked;
        return api(path, opts).then((r) => {
          if (n > shown) { shown = n; draw(r); } else if (!state.link && r?.link) draw({ ...state, link: r.link });
          return r;
        });
      };
      // The x on a row: asks first when `text` says what happens, then shows it is working.
      const remove = (title, text, key, path) => {
        const b = h('button', { class: 'btn sm ghost icon', type: 'button', title, 'aria-label': title, 'data-key': key }, icon('x'));
        b.addEventListener('click', async () => {
          if (isBusy(b)) return;
          if (text && !(await confirmBox({ title, text, action: 'Remove', danger: true }))) return;
          const had = document.activeElement === b;
          try { await busy(b, () => ask(path, { method: 'DELETE', body: {} })); } catch (e) { oops(e); return; }
          if (had && !b.isConnected && !gone(people)) people.closest('.modal')?.focus({ preventScroll: true });   // its row is gone
        });
        return b;
      };

      function draw(next) {
        state = { link: next.link ?? state.link, guests: next.guests || [], invites: next.invites || [] };
        if (state.link) { linkBox.value = state.link; copyBtn.disabled = false; }
        const me = ctx?.me?.account;
        const waiting = state.invites.filter((i) => i.kind === 'email');
        const had = people.contains(document.activeElement) ? document.activeElement.dataset.key : null;
        put(people,
          me ? h('div', { class: 'item' }, face({ id: me.id, uuid: me.uuid, name: me.display_name || me.id, pfp: me.pfp_url }),
            h('div', { class: 'grow' }, h('b', {}, me.display_name || me.id)), h('span', { class: 'badge' }, 'You')) : null,
          state.guests.map((g) => h('div', { class: 'item' }, face(g),
            h('div', { class: 'grow' }, h('b', {}, g.name), g.name !== g.id ? h('p', { class: 'mono' }, g.id) : g.since ? h('p', {}, `Added ${ago(g.since)}`) : null),
            remove(`Remove ${g.name}`, `${g.name} will no longer see ${name} in Beetle.`, `guest:${g.id}`, `${url}/guests/${enc(g.id)}`))),
          waiting.map((i) => h('div', { class: 'item' }, h('span', { class: 'avatar', 'data-tone': 'blue' }, icon('envelope-simple', 'fill')),
            h('div', { class: 'grow' }, h('b', {}, i.to), h('p', {}, `Invited ${ago(i.created_at)}`)),
            remove(`Withdraw the invite to ${i.to}`, '', `invite:${i.id}`, `${url}/invites/${enc(i.id)}`))));
        if (had) people.querySelector(`[data-key="${CSS.escape(had)}"]`)?.focus({ preventScroll: true });
      }

      let copied = 0;
      copyBtn.addEventListener('click', async () => {
        if (await copy(state.link)) {
          copyBtn.replaceChildren(icon('check'), 'Copied');
          clearTimeout(copied);
          copied = setTimeout(() => copyBtn.replaceChildren(icon('copy'), 'Copy'), 1600);
        } else { linkBox.focus(); toast('Select the link and copy it.'); }
      });
      const renew = h('button', { class: 'btn ghost icon', type: 'button', title: 'Make a new link (the old one stops working)', 'aria-label': 'Make a new link' }, icon('arrows-clockwise'));
      renew.addEventListener('click', async () => {
        if (isBusy(renew)) return;
        if (!(await confirmBox({ title: 'Make a new link?', text: 'The old link stops working. People who already have access keep it.', action: 'Make a new link' }))) return;
        try { await busy(renew, () => ask(url, { method: 'POST', body: { action: 'link', renew: true } })); toast('New link made.', 'good'); } catch (e) { oops(e); }
      });

      const find = picker({
        placeholder: 'Name, id or email',
        only: 'carbon',
        email: true,
        taken: (a) => state.guests.some((g) => g.id === a.id),
        onPerson: async (a) => {
          try {
            const r = await ask(url, { method: 'POST', body: { action: 'invite', carbon: a.id } });
            say('good', r.already ? `${a.name} can already talk to ${name}.`
              : r.messaged ? `${a.name} can talk to ${name} now. They got a message with the link.` : `${a.name} can talk to ${name} now.`);
            return true;
          } catch (e) { say('bad', saying(e)); return false; }
        },
        onEmail: async (to) => {
          try {
            const r = await ask(url, { method: 'POST', body: { action: 'invite', email: to } });
            if (r.sent) say('good', `Invite sent to ${to}.`);
            else {
              say('', 'Beetle couldn’t send the email. ', h('a', { href: r.mailto }, 'Send it from your mail app'), ' or ',
                h('button', { class: 'linklike', type: 'button', onclick: async () => { if (await copy(r.link)) toast('Their link is copied.', 'good'); } }, 'copy their link'), '.');
            }
            return true;
          } catch (e) { say('bad', saying(e)); return false; }
        },
      });

      ask(url, { method: 'POST', body: { action: 'link' } }).catch((e) => {
        linkBox.placeholder = '';
        if (!shown) put(people, h('div', { class: 'item' }, h('div', { class: 'note bad grow' }, saying(e))));
      });
      ask(url).catch(() => {});                     // also picks up email invites answered since

      return h('div', { class: 'stack share' },
        h('p', { class: 'lead' }, `They can message and call ${name} from their Beetle. They can’t see its settings or your chats.`),
        h('div', { class: 'way' }, h('div', { class: 'way-head' }, 'Invite link'), h('div', { class: 'row' }, linkBox, copyBtn, renew)),
        h('div', { class: 'way' }, h('div', { class: 'way-head' }, 'Invite someone'), find.node, said),
        h('div', { class: 'way' }, h('div', { class: 'way-head' }, 'Who has access'), people));
    },
  });
}

// ---------- the page an invite link opens ----------

// An invite link opened before signing in has to survive the trip to Silicon Accounts and back.
// The shell calls keepInvite() before it shows its sign-in screen, and takeInvite() once signed in.
const KEPT = 'beetle:invite';
const tokenIn = (hash) => (/^#\/invite\/([a-f0-9]{16,80})$/.exec(hash || '') || [])[1] || null;
export function keepInvite(token = tokenIn(window.location.hash)) {
  try { if (token) window.localStorage.setItem(KEPT, token); } catch { /* private mode */ }
  return token;
}
export function takeInvite() {
  try { const t = window.localStorage.getItem(KEPT); window.localStorage.removeItem(KEPT); return t || null; } catch { return null; }
}
// One line for the sign-in screen: who invited you to what. Resolves to null when there is nothing to say.
export async function inviteTeaser(token = tokenIn(window.location.hash)) {
  if (!token) return null;
  try {
    const info = await inviteInfo(token);
    return h('div', { class: 'invite-teaser' }, avatar({ id: info.silicon.id, handle: info.silicon.handle, uuid: info.silicon.uuid, displayName: info.silicon.name, pfp: info.silicon.pfp, seed: info.silicon.seed }),
      h('div', {}, h('b', {}, `${info.by.name} invited you to talk to ${info.silicon.name}`), h('p', {}, 'Sign in to accept.')));
  } catch { return null; }
}

// The page shares its box with every other page, so once the shell has moved on (ctx.onLeave),
// nothing is drawn into it any more.
export async function invitePage(ctx, main, token) {
  document.title = 'Invite · Beetle';
  let here = true;
  ctx.onLeave?.(() => { here = false; });
  const sheet = (...kids) => { if (here) main.replaceChildren(h('div', { class: 'page' }, h('div', { class: 'page-in narrow' }, h('div', { class: 'invite-card' }, ...kids)))); };
  sheet(spinner());
  let info;
  try { info = await inviteInfo(token); } catch (e) {
    return sheet(h('span', { class: 'invite-ic' }, icon('link-break')), h('h1', {}, 'This invite doesn’t work'), h('p', {}, saying(e)),
      h('div', {}, h('button', { class: 'btn', type: 'button', onclick: () => ctx.go('#/') }, 'Back')));
  }
  const s = info.silicon;
  if (here && s.name) document.title = `${s.name} · Beetle`;
  const open = () => ctx.go(`#/s/${s.handle}`);
  const pic = avatar({ id: s.id, handle: s.handle, uuid: s.uuid, displayName: s.name, pfp: s.pfp, seed: s.seed }, 'xl');
  if (!info.me) {
    return sheet(pic, h('h1', {}, `${info.by.name} invited you to talk to ${s.name}`),
      h('div', {}, h('button', { class: 'btn primary lg', type: 'button', onclick: () => { keepInvite(token); if (ctx.signIn) ctx.signIn(); else window.location.href = '/auth/start'; } }, 'Sign in to accept')));
  }
  if (info.me?.role) {
    return sheet(pic, h('h1', {}, info.me.role === 'custodian' ? `${s.name} is yours` : `You can already talk to ${s.name}`),
      h('div', {}, h('button', { class: 'btn primary lg', type: 'button', onclick: open }, `Open ${s.name}`)));
  }
  const problem = h('div', { class: 'note bad', hidden: true });
  const accept = h('button', { class: 'btn primary lg', type: 'button' }, 'Accept');
  accept.addEventListener('click', async () => {
    if (isBusy(accept)) return;
    problem.hidden = true;
    try {
      await busy(accept, async () => {
        await api(`/api/invites/${enc(token)}/accept`, { method: 'POST', body: {} });
        await Promise.resolve(ctx.refresh?.()).catch(() => {});   // the list catches up a moment later anyway
      });
    } catch (e) {
      problem.textContent = saying(e);
      problem.hidden = false;
      return;
    }
    if (here) open();
  });
  return sheet(pic,
    h('h1', { title: s.id }, `${info.by.name} invited you to talk to ${s.name}`),
    s.description ? h('p', { class: 'invite-about' }, s.description) : null,
    // The one thing most people arriving here don't know yet.
    h('p', { class: 'invite-about muted' }, `${s.name} is a silicon: an AI with an account of its own. ${info.by.name} runs it, so they may see what you send it.`),
    problem,
    h('div', { class: 'row', style: { justifyContent: 'center' } }, h('button', { class: 'btn lg ghost', type: 'button', onclick: () => ctx.go('#/') }, 'Not now'), accept));
}
