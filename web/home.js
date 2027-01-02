// Your Home: the AI accounts your silicons think with.
// A board. Each column is a provider (Claude, ChatGPT, Antigravity, ...), and each card in it is
// one account of that provider, with how much of its plan is left and when that resets.
// The shell calls homePage(ctx, main) with ctx = { me, silicons, go(hash), onLeave(fn), homeChanged(view) }.
import { api, h, icon, modal, toast, oops, spinner, field, confirmBox, menu } from './ui.js';
import * as measure from './measure.js';
import { testChat } from './home-chat.js';

const enc = encodeURIComponent;
const saying = (e) => (e.hint ? `${e.message} ${e.hint}` : e.message || String(e));

// A provider's mark is its company's own logo (web/logos, from Simple Icons; Antigravity's arch is
// from its own site, in its blue), so people find the account they pay for at a glance.
// The logo carries .ic too, so it is sized like any icon wherever it sits; where it stands alone
// (a renamed account, the sidebar) its alt text still says whose it is.
const MARKS = { claude: ['claude', 'Claude'], codex: ['openai', 'ChatGPT'], agy: ['antigravity', 'Antigravity'], opencode: ['opencode', 'OpenCode'], pi: ['pi', 'Pi'] };
export const providerIcon = (id) => (MARKS[id]
  ? h('img', { class: 'ic plogo', src: `/logos/${MARKS[id][0]}.svg`, alt: MARKS[id][1], decoding: 'async', draggable: 'false' })
  : icon('plugs'));

// ---------- how much is left ----------

// "2 h 14 min", "3 days", "40 min": how long until a limit starts over.
export function until(iso) {
  const s = (Date.parse(iso) - Date.now()) / 1000;
  if (!Number.isFinite(s)) return '';
  if (s <= 60) return 'under a minute';
  if (s < 3600) return `${Math.round(s / 60)} min`;
  if (s < 86400) { const hrs = Math.floor(s / 3600); const min = Math.round((s % 3600) / 60); return min ? `${hrs} h ${min} min` : `${hrs} h`; }
  const days = Math.round(s / 86400);
  return `${days} day${days === 1 ? '' : 's'}`;
}

const leftPct = (m) => (typeof m.used === 'number' ? Math.round((1 - m.used) * 100) : null);
// Fine, running low, nearly out: the colour a meter and its badge take.
const levelOf = (pct) => (pct == null ? '' : pct <= 10 ? 'bad' : pct <= 30 ? 'warn' : 'good');

// The limit that will run out first: what the small badge on a card, and in the sidebar, shows.
export function tightest(account) {
  const withPct = (account.meters || []).map((m) => ({ ...m, left: leftPct(m) })).filter((m) => m.left != null);
  if (!withPct.length) return null;
  return withPct.reduce((a, b) => (b.left < a.left ? b : a));
}

export function usageBadge(account) {
  if (!account.connected) return h('span', { class: 'badge warn' }, 'Signed out');
  const m = tightest(account);
  if (!m) return h('span', { class: 'badge good' }, icon('check'), 'Connected');
  return h('span', { class: `badge ${levelOf(m.left)}`, title: `${m.label}${m.resetAt ? ` · resets in ${until(m.resetAt)}` : ''}` }, `${m.left}% left`);
}

// ---------- limits as rings ----------

// The limits a ring glyph shows, at most two: the one with the shortest window inside, the longest
// outside, so going out is a longer stretch of time. Of several limits over the same window (a
// weekly one for all models and one for a single model), the one nearest its end is shown.
export function ringsOf(account) {
  const byWindow = new Map();
  for (const m of account.meters || []) {
    const left = leftPct(m);
    if (left == null) continue;
    const span = m.windowSecs || Infinity;
    const had = byWindow.get(span);
    if (!had || left < had.left) byWindow.set(span, { ...m, left });
  }
  const sorted = [...byWindow.entries()].sort((a, b) => a[0] - b[0]).map(([, m]) => m);
  return sorted.length > 2 ? [sorted[0], sorted[sorted.length - 1]] : sorted;
}

// One account as its company's logo inside its rings. A ring is what is left, like a battery: full
// and green is plenty, a sliver of red is nearly out. No limits reported: the logo alone.
const RING_R = [9.4, 13.3];                // inside, outside, in a 30-unit box
const RING_W = 2.7;
export function usageRings(account) {
  const rings = ringsOf(account);
  const arcs = (rings.length === 1 ? [[rings[0], RING_R[1]]] : rings.map((m, i) => [m, RING_R[i]])).map(([m, r]) => {
    const around = 2 * Math.PI * r;
    const part = Math.max(0, Math.min(1, m.left / 100));
    return `<g class="ring ${levelOf(m.left)}"><circle class="ring-track" cx="15" cy="15" r="${r}" stroke-width="${RING_W}"/>`
      + (part > 0 ? `<circle class="ring-arc" cx="15" cy="15" r="${r}" stroke-width="${RING_W}" stroke-dasharray="${(around * part).toFixed(2)} ${around.toFixed(2)}" transform="rotate(-90 15 15)"/>` : '')
      + '</g>';
  });
  const box = h('span', { class: `ring-acct${rings.length ? (rings.length === 1 ? ' one' : '') : ' bare'}` }, providerIcon(account.provider));
  if (arcs.length) box.insertAdjacentHTML('afterbegin', `<svg viewBox="0 0 30 30" aria-hidden="true" focusable="false">${arcs.join('')}</svg>`);
  return box;
}
// What the rings say, in words: for a tooltip, and for a screen reader.
export const usageWords = (account) => [account.name, ...ringsOf(account).map((m) => `${m.label || 'Limit'} ${m.left}% left`)].join(', ');
// The account behind a ring glyph: its name and plan, then each limit shown, inside first.
export function usageTip(account) {
  const rings = ringsOf(account);
  return h('div', { class: 'acct-tip' },
    h('div', { class: 'acct-tip-head' }, providerIcon(account.provider), h('b', {}, account.name), account.named && account.plan ? h('span', {}, account.plan) : null),
    rings.length ? rings.map((m) => h('div', { class: `acct-tip-row ${levelOf(m.left)}` },
      h('i', {}), h('span', { class: 'grow' }, m.label || 'Limit'), h('b', {}, `${m.left}% left`),
      m.resetAt ? h('small', {}, `resets in ${until(m.resetAt)}`) : null))
      : h('div', { class: 'acct-tip-none' }, account.error ? 'Usage can’t be read right now' : 'No usage reported'));
}

// One limit of a plan. The bar is what is left, like a battery, so a full green bar means plenty.
function meterRow(m) {
  const left = leftPct(m);
  const words = left != null ? `${left}% left` : m.remaining != null ? `${m.remaining} ${m.unit === 'ratio' ? '' : m.unit} left`.replace(/\s+/g, ' ') : '';
  return h('div', { class: `meter ${levelOf(left)}` },
    h('div', { class: 'meter-top' }, h('span', {}, m.label || 'Limit'), h('b', {}, words)),
    left != null ? h('div', { class: 'meter-bar', role: 'img', 'aria-label': `${left}% left` }, h('i', { style: { width: `${Math.max(2, left)}%` } })) : null,
    m.resetAt ? h('div', { class: 'meter-reset' }, `Resets in ${until(m.resetAt)}`) : null);
}

// ---------- which way to connect ----------

// Omni's own names for the ways, in plain words: a key is a key, a device code is a sign-in.
const wayName = (w) => (w.method === 'local' ? 'Your own Ollama server'
  : w.method === 'api_key' ? w.name.replace(/API Key$/i, 'key')
    : w.method === 'device_code' ? 'ChatGPT subscription' : w.name.replace(/\s*\(OAuth\)$/i, ''));
// A provider that runs many others' models can be connected in several ways. One of them is chosen first; the three
// everyone knows go straight to their own sign-in. Resolves to the way, or null when it is closed.
const wayDialog = (p) => new Promise((resolve) => {
  // The same subscription by a code or by an address to paste back: the code is the easier one.
  const ways = p.ways.filter((w) => !(w.method === 'oauth' && p.ways.some((x) => x.slot === w.slot && x.method === 'device_code')));
  let picked = null;
  modal({
    title: `Connect ${p.name}`,
    body: (close) => h('div', { class: 'connect' }, h('p', { class: 'connect-ask' }, 'What do you want to use it with?'),
      h('div', { class: 'connect-ways' }, ways.map((w) => h('button', { class: 'connect-way', type: 'button', onclick: () => { picked = w; close(); } },
        icon(w.method === 'api_key' ? 'key' : w.method === 'local' ? 'desktop' : 'user-circle'), h('span', { class: 'grow' }, wayName(w)), icon('caret-right'))))),
  }).then(() => resolve(picked));
});

// ---------- signing an account in, with the steps shown first ----------

// A provider's sign-in happens on its own website, in the person's own browser. What they have to
// bring back differs: a code the page shows, the address the browser lands on, or nothing at all.
// So before sending them over, the dialog says what will happen there, in three steps.
// `org`: the organization's name, where the Home is one's.
async function connectDialog(p, { account, way, org = '' } = {}) {
  if (!way && !p.known && p.ways?.length > 1) {
    way = await wayDialog(p);
    if (!way) return { ok: false };
  }
  return new Promise((resolve) => {
    const box = h('div', { class: 'connect', 'aria-live': 'polite' }, spinner(`Starting ${p.name} sign-in…`));
    let step = null;
    let open = true;
    let timer;
    let result = null;
    let shut = () => {};
    const post = (action, extra = {}) => api('/api/home/auth', { method: 'POST', body: { action, account: step.account, step: step.id, ...extra } });
    // Closed only through the dialog's own close: that is what makes the page under it usable again,
    // stops listening for Escape and gives the focus back.
    const close = () => shut();
    const stop = () => { open = false; clearTimeout(timer); };
    const finish = (r) => { result = r; if (r.ok) measure.feature('connect_ai'); stop(); close(); resolve(r); };
    const failed = (err, again = true) => box.replaceChildren(
      h('div', { class: 'note bad' }, saying(err)),
      again ? h('div', {}, h('button', { class: 'btn primary', type: 'button', onclick: () => { stop(); close(); resolve(connectDialog(p, { account: step?.account || account, way, org })); } }, 'Try again')) : null);
    const took = (r) => {
      if (r.kind !== 'done') return false;
      if (r.status === 'authenticated') finish({ ok: true, account: r.account });
      else failed({ message: r.message || 'That sign-in didn’t go through. Nothing was changed.' });
      return true;
    };
    const waiting = h('div', { role: 'status' }, spinner('Waiting for approval…'));
    let misses = 0;
    const watch = () => {
      timer = setTimeout(async () => {
        if (!open || !step) return;
        try {
          const r = await post('poll');
          if (!open || took(r)) return;
          if (misses) waiting.replaceChildren(spinner('Waiting for approval…'));
          misses = 0;
        } catch (err) {
          if (!open) return;
          if (++misses >= 3 || err.status === 400) { failed(err); return; }
          waiting.replaceChildren(spinner('Connection interrupted. Retrying…'));
        }
        if (open) watch();
      }, Math.max(1500, step.every || 2000));
    };

    modal({ title: `Connect ${p.name}`, body: (c) => { shut = c; return box; } }).then(async () => {
      if (result) return;
      const was = open;
      stop();
      if (was && step) await post('cancel').catch(() => {});
      resolve({ ok: false });
    });

    // One step of the walk-through: a number, what to do, and whatever is needed to do it.
    const stepRow = (n, title, ...body) => h('li', { class: 'tut-step' }, h('span', { class: 'tut-n' }, String(n)), h('div', { class: 'tut-body' }, h('b', {}, title), ...body));
    const openLink = (label) => h('a', { class: 'btn primary', href: step.url, target: '_blank', rel: 'noopener', onclick: () => box.classList.add('went') }, label, icon('arrow-square-out'));
    const copyBtn = (text, label = 'Copy') => {
      const b = h('button', { class: 'btn sm', type: 'button' }, icon('copy'), label);
      b.addEventListener('click', async () => {
        try { await navigator.clipboard.writeText(text); b.replaceChildren(icon('check'), 'Copied'); } catch { toast('Select the code and copy it.', 'bad'); }
      });
      return b;
    };

    (async () => {
      let started;
      try { started = await api('/api/home/connect', { method: 'POST', body: { plugin: p.plugin, account, ...(way ? { method: way.method, slot: way.slot } : {}) } }); } catch (err) { return failed(err); }
      step = started.step;
      if (!open) return post('cancel').catch(() => {});
      if (took(step)) return undefined;
      const site = p.by || p.name;
      const yours = p.id === 'agy' ? 'Google account' : `${p.name} account`;
      // Whose page they are about to sign in on, with its logo, and that their password stays there.
      const safe = h('div', { class: 'connect-who' }, h('span', { class: 'logo-tile' }, providerIcon(p.id)),
        h('p', {}, `You sign in on ${site}’s own page. Beetle never sees your password. ${org ? `${org}’s` : 'Your'} silicons then think with this account, and use up its limits. You can take it out any time.`));

      if (step.kind === 'device_code') {
        box.replaceChildren(safe, h('ol', { class: 'tut' },
          stepRow(1, 'Copy this code',
            h('div', { class: 'tut-code' }, h('span', { class: 'mono' }, step.userCode || ''), copyBtn(step.userCode || ''))),
          stepRow(2, `Open ${site} and enter it`,
            h('p', {}, `Sign in with your ${yours} and approve.`),
            openLink(`Open ${site}`)),
          stepRow(3, 'Come back here', waiting)));
        watch();
        return undefined;
      }

      if (step.kind === 'oauth') {
        const code = h('input', { class: 'input mono', placeholder: step.codeOnly ? 'Paste the code' : 'Paste the address or code', spellcheck: 'false', autocomplete: 'off', 'aria-label': step.codeOnly ? 'The code' : 'The code or the address' });
        const done = h('button', { class: 'btn primary', type: 'button' }, 'Connect');
        const submit = async () => {
          if (done.disabled) return;
          if (!code.value.trim()) { code.focus(); return; }
          done.disabled = code.disabled = true;
          done.replaceChildren(h('span', { class: 'spin' }), 'Verifying…');
          try {
            const r = await post('submit', { code: code.value });
            if (!took(r)) toast(`${site} didn’t take that code. It may be cut off or too old. Please copy all of it once more.`, 'bad');
          } catch (err) {
            if (err.code === 'sign_in_over') { stop(); failed(err); } else oops(err);
          }
          done.disabled = code.disabled = false;
          done.textContent = 'Connect';
        };
        done.addEventListener('click', submit);
        code.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });
        // What the page looks like at the moment they have to copy something.
        const sample = step.codeOnly
          ? h('div', { class: 'tut-sample' }, h('small', {}, 'Looks like this'), h('div', { class: 'tut-fake' }, h('span', { class: 'mono' }, 'k3Yx9…#aB42Qz'), h('span', { class: 'tut-fake-btn' }, icon('copy'), 'Copy code')))
          : h('div', { class: 'tut-sample' }, h('small', {}, 'Looks like this'), h('div', { class: 'tut-fake bar' }, icon('globe-simple'), h('span', { class: 'mono' }, 'localhost:51121/callback?code=4/0Ab…')));
        box.replaceChildren(safe, h('ol', { class: 'tut' },
          stepRow(1, `Open ${site} and sign in`,
            h('p', {}, `Pick your ${yours} and allow access.`),
            openLink(`Open ${site}`)),
          step.codeOnly
            ? stepRow(2, 'Copy the code it shows', h('p', {}, 'Copy all of it.'), sample)
            : stepRow(2, 'Copy the address you land on',
              h('p', {}, 'The page won’t load. That’s expected. Copy the whole address from the address bar, or the code if it shows one.'), sample),
          stepRow(3, 'Paste it here', h('div', { class: 'tut-paste' }, code, done))));
        return undefined;
      }

      if (step.kind === 'form' && step.fields?.length) {
        const inputs = step.fields.map((f) => [f, h('input', { class: 'input mono', type: f.secret ? 'password' : 'text', placeholder: f.placeholder, spellcheck: 'false', autocomplete: 'off' })]);
        const save = h('button', { class: 'btn primary', type: 'button' }, 'Connect');
        save.addEventListener('click', async () => {
          if (inputs.some(([f, input]) => f.required && !input.value.trim())) { toast('Fill the field in first.', 'bad'); return; }
          save.disabled = true;
          save.replaceChildren(h('span', { class: 'spin' }), 'Connecting…');
          try {
            const r = await post('submit', { fields: Object.fromEntries(inputs.map(([f, input]) => [f.name, input.value.trim()])) });
            if (!took(r)) toast(`${site} didn’t take that. It may be cut off or too old. Please copy all of it once more.`, 'bad');
          } catch (err) { oops(err); }
          save.disabled = false;
          save.textContent = 'Connect';
        });
        box.replaceChildren(
          ...inputs.map(([f, input]) => field(way?.method === 'api_key' && inputs.length === 1 ? wayName(way) : f.label, input)),
          h('p', { class: 'field-hint' }, `Kept in ${org ? `${org}’s` : 'your'} Home, used only by ${org ? 'its' : 'your'} silicons.${way?.method === 'api_key' ? ` ${site} may bill ${org || 'you'} for what they use.` : ''}`),
          h('div', {}, save));
        return undefined;
      }

      box.replaceChildren(h('div', { class: 'note' }, `${p.name} asks for something Beetle can’t show here yet (${step.title || step.kind}).`));
      return undefined;
    })();
  });
}

// ---------- the board ----------

// The sidebar, phone page and Home itself can open together. The host coalesces work across
// devices. Paint a stale snapshot immediately, then join the refresh already in progress.
// Whose Home an answer is: the person's own, or their organization's.
export const homeKey = (me) => (me?.org ? `org:${me.org.org_id}` : me?.account?.id);
export async function readHome({ refresh = false, cached } = {}) {
  const board = await api(refresh ? '/api/home?refresh=1' : '/api/home');
  if (!board.refreshing) return board;
  cached?.(board);
  return api('/api/home?wait=1');
}

const number = (n) => n.toLocaleString();
function activity(view) {
  const rows = view.providers.filter((p) => p.usage && (p.accounts.length || p.usage.requests || p.usage.failed));
  if (!rows.length) return null;
  const max = Math.max(1, ...rows.flatMap((p) => p.usage.hours));
  const total = rows.reduce((sum, p) => sum + p.usage.requests, 0);
  const graph = (p) => h('div', { class: 'activity-bars', role: 'img', 'aria-label': p.name + ' hourly requests, oldest first' },
    Array.from({ length: 24 }, (_, i) => {
      const n = p.usage.hours[i] || 0;
      const from = new Date(Date.parse(view.checkedAt) - (24 - i) * 3600000);
      const hour = from.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
      return h('i', { title: hour + ' · ' + number(n) + (n === 1 ? ' request' : ' requests'), class: n ? 'used' : '', style: { height: Math.max(2, Math.round(25 * n / max)) + 'px' } });
    }));
  return h('section', { class: 'home-activity', 'aria-label': 'Provider activity' },
    h('div', { class: 'row between' }, h('h2', {}, 'Activity'), h('span', {}, 'Last 24 hours')),
    h('div', { class: 'activity-in' },
      h('div', { class: 'activity-total' }, h('b', {}, number(total)), h('span', {}, total === 1 ? 'Request handled' : 'Requests handled')),
      h('div', { class: 'activity-list' }, rows.map((p) => h('div', { class: 'activity-row' },
        h('span', { class: 'activity-provider' }, providerIcon(p.id), p.name),
        graph(p), h('b', {}, number(p.usage.requests)),
        h('span', { class: 'activity-tokens' }, number(p.usage.tokens) + ' tokens'),
        h('span', { class: p.usage.failed ? 'activity-failed' : '' }, number(p.usage.failed) + ' failed'))))));
}

export async function homePage(ctx, main) {
  // `first`: the first step of making a silicon (app.js). It says what a Home is, and goes on once an account is connected.
  const { first: setUp = null } = ctx;
  document.title = `${setUp?.title || 'Home'} · Beetle`;
  const sheet = h('div', { class: `page-in ${setUp ? 'setup' : 'wide'} home-page` });
  main.replaceChildren(h('div', { class: 'page' }, sheet));
  let view = ctx.home?.carbon === homeKey(ctx.me) ? ctx.home : null;
  let alive = true;
  let request = 0;
  let loading = '';
  let error = '';
  let advanced = false;
  let editor;
  const checks = new Map();
  const title = h('div', { class: 'home-title' });
  const message = h('div', { class: 'home-message', role: 'status' });
  const refresh = h('button', { class: 'btn sm', type: 'button', 'data-key': 'refresh', onclick: () => load('refresh') });
  const header = h('header', { class: 'home-head' }, title, refresh);
  const shown = new Set();                       // providers added from "More providers" that have no account yet
  let fresh = null;                              // the account that was just connected, to point it out
  ctx.onLeave(() => { alive = false; clearInterval(tick); });
  // Something on the page is in use: a name being typed, a menu or a dialog. Drawing the board anew
  // now would pull it away from under the person. The provider picker is not counted: the focus
  // stays on it long after its list has closed, and draw() gives it back by its data-key.
  const busy = () => !!document.querySelector('.modal-back:not(.closing), .menu') || (sheet.contains(document.activeElement) && document.activeElement.matches('input, textarea'));
  // A name is being typed: no read of the board may take its field away, whoever started the read.
  const renaming = () => sheet.contains(document.activeElement) && document.activeElement.matches('.acct-rename');
  const check = () => { if (alive && !document.hidden && !loading) load('idle'); };
  const tick = setInterval(check, 60000);
  ctx.reloader?.(check);
  if (!ctx.bare) document.addEventListener('visibilitychange', check);
  window.addEventListener('online', check);
  ctx.onLeave(() => {
    document.removeEventListener('visibilitychange', check);
    window.removeEventListener('online', check);
  });

  function status() {
    const last = view?.checkedAt ? new Date(view.checkedAt) : null;
    const recent = last && Date.now() - last.getTime() < 100000;
    const label = error ? 'Offline' : !view ? 'Connecting' : !view.live ? 'Offline' : !recent ? 'Last known' : view.standIn ? 'Stand-in' : 'Live';
    if (setUp) {
      title.replaceChildren(h('h1', {}, setUp.title));
      refresh.hidden = !error || !!view;
      refresh.replaceChildren('Try again');
      refresh.disabled = !!loading;
      message.replaceChildren(error ? h('div', { class: 'note bad' }, error) : !view ? spinner('Looking at what there is to connect…') : view.omni ? null : h('div', { class: 'note bad' }, 'This Beetle can’t run any models yet: Omni isn’t installed on it.'));
      return;
    }
    title.replaceChildren(h('h1', {}, 'Home'),
      h('span', { class: 'home-live' + (label === 'Live' ? ' good' : label === 'Offline' ? ' bad' : '') },
        h('i', {}), label),
      last ? h('time', { datetime: view.checkedAt, title: last.toLocaleString(), 'aria-live': 'polite' }, loading || 'Checked ' + last.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' })) : null);
    refresh.disabled = !!loading;
    refresh.replaceChildren(loading ? h('span', { class: 'spin' }) : icon('arrow-clockwise'), error && !view ? 'Try again' : 'Refresh');
    message.replaceChildren(error ? h('div', { class: 'note bad' }, error, view ? ' Showing the last available data.' : '') :
      loading && !last ? spinner(loading) : view && !view.omni ? h('div', { class: 'note bad' }, 'This Beetle can’t run any models yet: Omni isn’t installed on it.') :
        view && !view.live ? h('div', { class: 'note warn' }, 'Your Home is offline. Refresh to reconnect.') :
          view?.limitsAvailable === false ? h('div', { class: 'note warn' }, 'Account limits are unavailable right now.') : null);
  }
  function progress(text) {
    loading = text;
    error = '';
    status();
  }
  async function load(reason = '') {
    const seq = ++request;
    const current = () => alive && seq === request;
    const show = (v) => {
      if (!current() || v.carbon !== homeKey(ctx.me)) return;
      view = v;
      ctx.homeChanged?.(v);
      if ((!advanced || !sheet.querySelector('.home-tabs')) && !(reason === 'idle' && busy()) && !renaming()) draw();
      status();
    };
    progress(reason === 'connected' ? 'Connected. Reading your limits…' : view ? 'Checking accounts and limits…' : 'Opening your Home…');
    try {
      const v = await readHome({ refresh: reason === 'refresh', cached: show });
      if (!current()) return;
      loading = '';
      show(v);
      if (reason === 'refresh' && advanced) editor?.refresh();
    } catch (e) {
      if (!current()) return;
      loading = '';
      error = saying(e);
      status();
    }
  }

  async function connect(p, account) {
    if (!p.ready) return toast(p.message || `${p.name} isn’t installed on this Home yet.`, 'bad');
    progress('Connecting ' + p.name + '…');
    const r = await connectDialog(p, { account, org: ctx.me.org?.name || '' });
    if (r.ok) { fresh = r.account; checks.delete(fresh); toast(`${p.name} is connected. ${ctx.me.org ? `${ctx.me.org.name}’s` : 'Your'} silicons can use it now.`); }
    if (alive) await load(r.ok ? 'connected' : '');
    return undefined;
  }

  async function rename(a, nameNode) {
    // The name its card shows: after a save that is not read back yet, newer than `a`.
    const was = nameNode.textContent;
    const input = h('input', { class: 'input acct-rename', value: was, maxlength: '40', 'aria-label': 'Account name', 'data-key': `name:${a.id}` });
    input.was = was;                                      // corrected if a save made before this one is refused
    let saved = false;
    // The field goes as soon as the name is kept or dropped: a read held back by another name being
    // typed leaves no live-looking field behind, and this field never holds back its own reload.
    const back = (text) => { if (!input.isConnected) return; nameNode.textContent = text; const had = document.activeElement === input; input.replaceWith(nameNode); if (had) nameNode.focus({ preventScroll: true }); };
    const save = async () => {
      if (saved) return;
      saved = true;
      const name = input.value.trim();
      const base = input.was;
      back(name || base);
      if (name && name !== base) {
        // Refused: the card, and a field opened from it meanwhile, start from the name the Home still has.
        try { await api(`/api/home/accounts/${enc(a.id)}`, { method: 'PATCH', body: { name } }); } catch (e) {
          oops(e);
          if (nameNode.textContent === name) nameNode.textContent = base;
          const again = [...sheet.querySelectorAll('.acct-rename')].find((n) => n.dataset.key === `name:${a.id}`);
          if (again && again.was === name) again.was = base;
        }
      }
      load();
    };
    // Leaving the field saves the name. A redraw that takes the field away blurs it too, but nobody
    // left it then: by the time it is gone, nothing half typed is saved.
    input.addEventListener('blur', () => queueMicrotask(() => { if (input.isConnected) save(); }));
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') input.blur(); if (e.key === 'Escape') { saved = true; back(input.was); load(); } });
    nameNode.replaceWith(input);
    input.focus();
    input.select();
  }

  async function remove(p, a) {
    const last = view.connected.length === 1 && a.connected;
    const text = last && ctx.silicons.some((s) => s.role !== 'guest')
      ? 'It’s the only account in your Home. Your silicons can’t think until you connect another.'
      : `Your silicons stop using it. You can connect it again any time.`;
    if (!(await confirmBox({ title: `Remove ${a.name}?`, text, action: 'Remove', danger: true }))) return;
    progress('Removing ' + a.name + '…');
    try { await api(`/api/home/accounts/${enc(a.id)}`, { method: 'DELETE' }); checks.delete(a.id); toast(`${a.name} was removed.`); } catch (e) { oops(e); }
    if (alive) load();
  }

  // Whether an account works, asked from its menu: a look at its sign-in and limits, which sends no
  // message, or a chat to try. What the look found stays on its card.
  async function talk(p, a) {
    const sent = await testChat(p, a, view.standIn);
    if (alive && sent) load();
  }
  function checkLine(a) {
    const r = checks.get(a.id);
    const line = h('div', { class: 'ping-result' + (r && !r.pending ? r.ok ? ' good' : ' bad' : ''), role: 'status', 'data-check': a.id });
    if (r) line.append(...(r.pending ? ['Checking sign-in and limits…'] : [icon(r.ok ? 'check-circle' : 'warning-circle'), r.message]));
    return line;
  }
  async function ping(a) {
    const pending = { pending: true };
    const paint = () => { const line = sheet.querySelector(`[data-check="${CSS.escape(a.id)}"]`); if (line) line.replaceWith(checkLine(a)); else if (!advanced && !busy()) draw(); };
    checks.set(a.id, pending);
    paint();
    let report;
    try { report = await api('/api/home/accounts/' + enc(a.id) + '/ping', { method: 'POST' }); }
    catch (e) { report = { ok: false, message: saying(e) }; }
    if (!alive || checks.get(a.id) !== pending) return;
    checks.set(a.id, report);
    paint();
  }

  // One account: its name (click to rename), what is left of each limit, and a menu for the rest.
  function card(p, a) {
    const name = h('button', { 'data-count': 'home.rename', class: 'acct-name', type: 'button', title: 'Rename', 'data-key': `name:${a.id}` }, a.name);
    name.addEventListener('click', () => rename(a, name));
    const more = h('button', { class: 'btn sm ghost icon acct-more', type: 'button', title: 'More', 'aria-label': `More for ${a.name}`, 'aria-haspopup': 'menu', 'data-key': `more:${a.id}` }, icon('dots-three'));
    more.addEventListener('click', () => menu(more, [
      a.connected ? { count: 'home.check', label: 'Check that it works', icon: 'pulse', run: () => ping(a) } : null,
      a.connected ? { label: 'Try it in a chat', icon: 'chats-circle', run: () => talk(p, a) } : null,
      'sep',
      a.connected ? { count: 'home.again', label: 'Sign in again', icon: 'arrow-clockwise', run: () => connect(p, a.id) } : null,
      { count: 'home.rename', label: 'Rename', icon: 'pencil-simple', run: () => rename(a, name) },
      'sep',
      { count: 'home.disconnect', label: 'Remove', icon: 'trash', danger: true, run: () => remove(p, a) },
    ]));
    // With meters on the card the badge would only repeat them, so it shows only for the other states.
    const metered = a.connected && a.meters.length > 0;
    return h('div', { class: `acct${a.connected ? '' : ' pending'}${fresh === a.id ? ' fresh' : ''}`, 'data-account': a.id },
      h('div', { class: 'acct-head' }, a.connected ? h('span', { class: 'acct-dot', title: 'Connected', 'aria-label': 'Connected' }) : null, name, a.connected ? null : usageBadge(a), more),
      a.named && a.plan ? h('small', { class: 'acct-note' }, a.plan) : null,
      metered ? h('div', { class: 'meters' }, a.meters.map(meterRow))
        : a.connected ? h('p', { class: 'acct-note' }, a.error ? 'Usage can’t be read right now' : 'No usage reported')
          : h('div', {}, h('button', { 'data-count': 'home.again', class: 'btn sm primary', type: 'button', 'data-key': `sign-in:${a.id}`, onclick: () => connect(p, a.id) }, 'Sign in')),
      a.connected ? checkLine(a) : null);
  }

  function column(p) {
    const some = p.accounts.length > 0;
    // Who makes it goes in a tooltip; only a provider most people won't know says what it is.
    return h('section', { class: 'col', 'data-provider': p.id },
      h('header', { class: 'col-head', title: p.by ? `${p.name} by ${p.by}` : p.about || null },
        h('span', { class: 'logo-tile' }, providerIcon(p.id)),
        h('div', { class: 'grow' }, h('b', {}, p.name), !p.known && p.about ? h('small', {}, p.about) : null)),
      p.accounts.map((a) => card(p, a)),
      p.ready
        ? h('button', { 'data-count': 'home.connect', class: `acct-add${some ? '' : ' lone'}`, type: 'button', 'data-key': `add:${p.id}`, onclick: () => connect(p) }, icon('plus'), some ? 'Add account' : `Connect ${p.name}`)
        : h('div', { class: 'acct-note boxed' }, icon('warning-circle'), p.message || 'Not installed yet'));
  }

  function moreMenu(rest) {
    const sel = h('select', { class: 'select more-select', 'aria-label': 'More providers', 'data-key': 'providers' },
      h('option', { value: '' }, 'More providers…'),
      rest.map((p) => h('option', { value: p.id, disabled: !p.ready }, p.ready ? p.name : `${p.name} (not installed)`)));
    sel.addEventListener('change', () => { if (sel.value) { shown.add(sel.value); draw(); } });
    return sel;
  }

  // Which model does what: the board, fetched the first time it is opened.
  async function openBoard() {
    if (view) draw();
    if (editor) { editor.refresh(); return; }
    try {
      const { homeBoard } = await import('./home-board.js');
      if (!alive) return;
      editor ||= homeBoard(providerIcon);
    } catch (e) {
      advanced = false;
      oops(e);
    }
    if (alive && view) draw();
  }

  function tabs(rest) {
    const tab = (label, active, run) => h('button', { class: 'home-tab', type: 'button', 'aria-pressed': String(active), 'data-key': label, onclick: run }, label);
    return h('div', { class: 'home-tabs' },
      ctx.bare ? h('h2', {}, 'Accounts') : [
        tab('Accounts', !advanced, () => {
          if (!advanced) return;
          advanced = false;
          draw();
        }),
        tab('Advanced', advanced, () => {
          if (advanced) return;
          advanced = true;
          openBoard();
        }),
      ],
      !advanced && rest.length ? moreMenu(rest) : null);
  }

  // The board is drawn anew each time it is read. Its controls have data-keys, so the one with the
  // focus has it again after: a keyboard keeps its place, and the focus a dialog gives back to
  // "Connect" moves on to "Add account", which takes its place. A control that is gone (Sign in,
  // once signed in; a removed account's) leaves the focus on its account, else on its column's add.
  function draw() {
    const at = sheet.contains(document.activeElement) ? document.activeElement : null;
    const acct = at?.closest('[data-account]')?.dataset.account;
    const col = at?.closest('[data-provider]')?.dataset.provider;
    // The picker goes once nothing is left in it: the focus moves on to a column it offered.
    const offered = at?.matches('.more-select') ? [...at.options].map((o) => o.value && `add:${o.value}`) : [];
    const had = [at?.dataset.key, acct && `name:${acct}`, col && `add:${col}`, ...offered].filter(Boolean);
    const cols = view.providers.filter((p) => p.known || p.accounts.length || shown.has(p.id));
    const rest = view.providers.filter((p) => !cols.includes(p));
    const first = !ctx.silicons.some((s) => s.role !== 'guest' || s.org);
    const count = view.connected.length;
    const any = cols.some((p) => p.accounts.length);
    if (setUp) {
      sheet.replaceChildren(setUp.steps, header, h('p', { class: 'home-intro' }, setUp.text), message,
        h('div', { class: 'board' }, cols.map(column)), rest.length ? moreMenu(rest) : null,
        h('div', { class: 'home-foot' }, h('div', { class: 'grow' }, count ? h('span', { class: 'home-ok' }, icon('check-circle', 'fill'), `${count} account${count === 1 ? '' : 's'} connected`) : h('span', {}, 'Connect at least one.')),
          h('button', { class: 'btn primary lg', type: 'button', 'data-key': 'go', disabled: !view.ready, onclick: setUp.done }, setUp.make)));
    } else sheet.replaceChildren(header, message,
      view.standIn ? h('p', { class: 'home-sample' }, 'Accounts, replies and activity are simulated in stand-in mode.') : null,
      any || advanced ? null : h('p', { class: 'home-intro' }, 'Connect the AI accounts you already pay for. Your silicons think with them.'),
      tabs(rest),
      advanced ? [editor?.node || spinner('Opening your Home’s lists…'), activity(view)] : [
      h('div', { class: 'board' }, cols.map(column)),
      ctx.bare || ctx.inSettings ? activity(view) : null,
      h('div', { class: 'home-foot' },
        h('div', { class: 'grow' }, count
          ? h('span', { class: 'home-ok' }, icon('check-circle', 'fill'), `${count} account${count === 1 ? '' : 's'} connected`)
          // While Home is empty the line at the top says to connect an account, so this doesn't say
          // it again: only why Continue waits.
          : h('span', {}, any ? 'Sign an account in again so your silicons can think.' : first ? 'Connect an account to continue.' : null)),
        first
          ? h('button', { class: 'btn primary lg', type: 'button', 'data-key': 'go', disabled: !view.ready, onclick: () => ctx.go('#/') }, 'Continue', icon('arrow-right'))
          : ctx.inSettings ? null : h('button', { class: 'btn', type: 'button', 'data-key': 'go', onclick: () => ctx.go('#/') }, 'Done'))]);
    had.map((k) => sheet.querySelector(`[data-key="${CSS.escape(k)}"]`)).find(Boolean)?.focus({ preventScroll: true });
    if (fresh) {
      sheet.querySelector(`[data-account="${CSS.escape(fresh)}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      setTimeout(() => { fresh = null; }, 4000);
    }
  }

  if (view) draw(); else sheet.replaceChildren(...(setUp ? [setUp.steps, header, h('p', { class: 'home-intro' }, setUp.text)] : [header]), message);
  // Settings → Home → “Which model does what” opens on that.
  if (ctx.at === 'models') { advanced = true; openBoard(); }
  load();
}
