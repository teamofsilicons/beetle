// A chat in Beetle: with a silicon, a person, or a group, drawn the way iMessage draws one. It
// runs inside a sandboxed frame: it can do anything to its own page and nothing to the rest of
// Beetle. It reaches Beetle only through `window.beetle`, which the shell answers. A silicon's own
// css, blocks and scripts are added after this file has run.
(() => {
  const init = window.__BEETLE_INIT__;
  // How far Beetle's incoming-call banners reach into this frame: its notes make way for them.
  const setInset = (top) => document.documentElement.style.setProperty('--ringings-bottom', `${Math.max(0, Number(top) || 0)}px`);
  // Where everything that floats goes (float.js), so that nothing is ever cut off.
  const float = globalThis.beetleFloat;
  setInset(init.inset);
  // How they like their chats, from Settings: the size of the words, and whether Return sends.
  let look = {};
  const setLook = (l) => { look = l || {}; if (look.text > 0) document.documentElement.style.setProperty('--chat-text', `${look.text}px`); };
  setLook(init.look);
  const custom = init.custom || {};
  const features = init.features || {};
  const chatMode = init.mode === 'chat';                 // a person or a group, not one of the carbon's silicons
  const guest = init.role === 'guest';                   // someone the silicon was shared with
  const listeners = {};
  const pending = new Map();
  let seq = 0;

  const state = {
    silicon: init.silicon,
    carbon: init.carbon,
    // You, as this chat knows you: in a chat with people, by the id its members list you under.
    me: { id: init.carbon?.id || '', name: init.carbon?.name || '', pfp: null, ...(init.me || {}), ...(init.chat?.me ? { id: init.chat.me } : {}) },
    status: init.status || { state: 'running' },
    models: init.models || { names: [], map: {}, usable: [], default: '' },
    model: init.model || '',
    entries: (init.history?.entries || []).slice(),
    older: init.history?.older || null,                  // the cursor of the messages before these; null at the chat's start
    live: init.history?.live || null,
    shut: init.shut || null,                             // they blocked who it is with: { text, button }
    blocked: init.history?.blocked || null,              // the silicon can't think now: { reason, providers, resets?, canFix, custodian? }
    storage: { ...(custom.storage || {}) },
    problem: init.problem || '',
    nudge: !!init.nudge?.open,
    request: !!init.chat?.request,                       // a chat that listed itself: kept or removed with the bar above the composer
    muted: !!init.muted,                                 // muted in the list: a quiet bell in the header says so
    members: (init.chat?.members || []).slice(),
    title: init.chat?.title || '',
    reply: null,                                         // the message the next one answers
    typers: new Map(),                                   // who is typing now: id -> { who, timer }
  };

  function ask(method, ...args) {
    seq += 1;
    const id = seq;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      parent.postMessage({ beetle: 1, id, method, args }, '*');
    });
  }
  // Someone is at it: Beetle's page hears no input inside a frame (web/here.js).
  let usedAt = 0;
  const used = () => { if (Date.now() - usedAt < 5000) return; usedAt = Date.now(); parent.postMessage({ beetle: 1, used: true }, '*'); };
  for (const name of ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart']) window.addEventListener(name, used, { passive: true, capture: true });
  const emit = (name, data) => (listeners[name] || []).slice().forEach((fn) => { try { fn(data); } catch (e) { console.error(e); } });

  // The icons (Phosphor: <i class="ph ph-gear"></i>) and the typeface are Beetle's own files,
  // handed over by the shell. The page shows once they are in.
  const dressed = ask('files').then(({ css, fonts }) => {
    const style = document.createElement('style');
    style.dataset.by = 'beetle';
    style.textContent = css;
    document.head.prepend(style);
    return Promise.all(fonts.map(([family, bytes, about]) => { const face = new FontFace(family, bytes, about || {}); document.fonts.add(face); return face.load(); }));
  }).then(() => window.sx?.dressed()).catch(() => {});

  // ---------- small helpers ----------
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  function el(tag, attrs = {}, ...kids) {
    const n = document.createElement(tag);
    if (tag === 'textarea' || tag === 'input') n.setAttribute('autocorrect', 'off'); // words stay as typed
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === 'class') n.className = v;
      else if (k === 'html') n.innerHTML = v;
      else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
      else n.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids.flat()) if (kid != null && kid !== false) n.append(kid.nodeType ? kid : document.createTextNode(kid));
    return n;
  }
  // Icons are Phosphor's: ic('gear') is the outline, ic('play', true) the filled one.
  const ic = (name, fill = false) => el('i', { class: `${fill ? 'ph-fill' : 'ph'} ph-${name}`, 'aria-hidden': 'true' });
  const STEP_ICON = {
    bash: 'terminal-window', read: 'file-text', edit: 'pencil-simple', write: 'pencil-simple', delete: 'trash', move: 'arrow-right',
    search: 'magnifying-glass', fetch: 'globe', think: 'brain', note: 'envelope-simple', plan: 'list-checks', interface: 'paint-brush',
    apps: 'squares-four', dm: 'chat-circle', ring: 'phone', briefcase: 'briefcase', browser: 'globe', remind: 'bell', commit: 'git-commit', calc: 'calculator', present: 'presentation-chart', hook: 'plugs',
  };
  const KIND_TOOL = { execute: 'bash', app: 'app', other: 'work' };
  const toolOf = (s) => s.tool || KIND_TOOL[s.kind] || s.kind || 'work';
  // What comes after the dot. Thoughts, notes and plans are sentences, shown under the line instead.
  const WORDY = new Set(['think', 'plan', 'note']);
  const briefOf = (s) => (WORDY.has(s.kind) ? '' : s.brief != null ? s.brief : s.detail || '');
  const stepIcon = (s) => ic(STEP_ICON[toolOf(s)] || (s.kind === 'app' ? 'squares-four' : STEP_ICON[s.kind]) || 'circle-dashed');
  // The step on the go, as a few words under the dots: "Reading plan.md".
  const nowLabel = (s) => String(s.label || toolOf(s)).replace(/[\s.:…]+$/, '');

  const initials = (name) => String(name || '?').replace(/^(si|c|g):/, '').split(/[\s_-]+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('') || '?';
  const firstName = (name) => String(name || '').split(/\s+/)[0];
  // Everyone gets a colour of their own, the same one the sidebar gives them (ui.js toneOf).
  const TONES = ['blue', 'violet', 'green', 'orange', 'rose', 'amber', 'coral'];
  function toneOf(key) {
    let n = 0;
    for (const c of String(key || '')) n = (n * 31 + c.codePointAt(0)) >>> 0;
    return TONES[n % TONES.length];
  }
  const reduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  const MIN = 60e3;
  const DAY = 864e5;
  const QUIET = 30 * MIN;                                // after half an hour without messages, the time is shown again
  const RUN = 3 * MIN;                                   // one sender's messages this close together read as one run
  const STICK = 48;                                      // this near the bottom, the thread follows what arrives
  const tsOf = (iso) => { const t = Date.parse(iso); return Number.isNaN(t) ? 0 : t; };
  const clock = (t) => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const dayStart = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const daysAgo = (t) => Math.round((dayStart(new Date()) - dayStart(new Date(t))) / DAY);
  // The time over a stretch of messages: "Today 3:42 PM", "Monday 4:01 PM", "Dec 1 at 9:00 AM".
  function stampOf(t) {
    const d = new Date(t);
    const n = daysAgo(t);
    if (n === 0) return ['Today', clock(t)];
    if (n === 1) return ['Yesterday', clock(t)];
    if (n > 1 && n < 7) return [d.toLocaleDateString('en-US', { weekday: 'long' }), clock(t)];
    const year = d.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {};
    return [d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...year }), `at ${clock(t)}`];
  }
  const exact = (iso) => { const t = tsOf(iso); return t ? new Date(t).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : null; };
  const readWhen = (t) => { const n = daysAgo(t); return n === 0 ? clock(t) : n === 1 ? 'Yesterday' : new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }); };
  const mmss = (sec) => { const t = Math.max(0, Math.round(sec)); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; };
  const sizeOf = (n) => (!n ? '' : n < 1000 ? `${n} B` : n < 1e6 ? `${Math.round(n / 1000)} KB` : n < 1e9 ? `${(n / 1e6).toFixed(n < 1e7 ? 1 : 0)} MB`
    : n < 1e12 ? `${(n / 1e9).toFixed(1)} GB` : `${(n / 1e12).toFixed(1)} TB`);
  // The page's own name for one send. Beetle keeps it with the message, so the bubble shown while it
  // is on its way can be swapped for the real one, and a send tried again never arrives twice.
  function nonceOf() {
    const b = new Uint8Array(12);
    crypto.getRandomValues(b);
    return `bt-${[...b].map((x) => x.toString(16).padStart(2, '0')).join('')}`;
  }

  // ---------- links and mentions: chips that say where they go, and who ----------
  // A link always shows where it goes: its host (never hidden behind its words), then its path.
  // Only http(s) addresses are links. Nothing is fetched from the site: its icon is one of ours.
  const unesc = (s) => s.replace(/&(amp|lt|gt|quot|#39);/g, (_, n) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" }[n]));
  // Characters that would make an address read as another one, or not show at all.
  const printable = (s) => s.replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu, '');
  // A host as people write one: names of letters, digits and hyphens (an international one is in its
  // xn-- form by now), or an IP address. Not "a\"b", which the parser would let through. Never longer
  // than a real one can be (253): a message of "a.a.a.…" is words, not a host to look through.
  const HOSTNAME = /^(?:[a-z0-9_-]+\.)*[a-z0-9_-]+\.?$|^\[[0-9a-f:.]+\]$/i;
  function webUrl(raw) {
    let u;
    try { u = new URL(raw); } catch { return null; }
    if (!/^https?:$/.test(u.protocol) || u.hostname.replace(/\.$/, '').length > 253 || !HOSTNAME.test(u.hostname) || !/[a-z0-9]/i.test(u.hostname)) return null;
    u.username = '';                                     // "https://bank.com@evil.example" goes to evil.example, and says so
    u.password = '';
    return u;
  }
  // Well-known sites by their own logo, Silicon's apps by their icon, anything else as a link.
  const BRANDS = new Map(Object.entries({
    'github.com': 'github-logo', 'github.io': 'github-logo', 'gitlab.com': 'gitlab-logo', 'youtube.com': 'youtube-logo', 'youtu.be': 'youtube-logo',
    'x.com': 'x-logo', 'twitter.com': 'x-logo', 't.co': 'x-logo', 'figma.com': 'figma-logo', 'notion.so': 'notion-logo', 'notion.site': 'notion-logo', 'notion.com': 'notion-logo',
    'google.com': 'google-logo', 'drive.google.com': 'google-drive-logo', 'docs.google.com': 'google-drive-logo', 'photos.google.com': 'google-photos-logo', 'play.google.com': 'google-play-logo',
    'meet.google.com': 'video-camera', 'zoom.us': 'video-camera', 'linkedin.com': 'linkedin-logo', 'lnkd.in': 'linkedin-logo', 'slack.com': 'slack-logo', 'discord.com': 'discord-logo', 'discord.gg': 'discord-logo',
    'spotify.com': 'spotify-logo', 'spotify.link': 'spotify-logo', 'apple.com': 'apple-logo', 'apps.apple.com': 'app-store-logo', 'podcasts.apple.com': 'apple-podcasts-logo',
    'instagram.com': 'instagram-logo', 'reddit.com': 'reddit-logo', 'redd.it': 'reddit-logo', 'facebook.com': 'facebook-logo', 'fb.com': 'facebook-logo', 'medium.com': 'medium-logo',
    'stackoverflow.com': 'stack-overflow-logo', 'stackexchange.com': 'stack-overflow-logo', 'dribbble.com': 'dribbble-logo', 'behance.net': 'behance-logo', 'dropbox.com': 'dropbox-logo',
    'tiktok.com': 'tiktok-logo', 'twitch.tv': 'twitch-logo', 'pinterest.com': 'pinterest-logo', 'whatsapp.com': 'whatsapp-logo', 'wa.me': 'whatsapp-logo', 't.me': 'telegram-logo', 'telegram.org': 'telegram-logo',
    'threads.net': 'threads-logo', 'mastodon.social': 'mastodon-logo', 'codepen.io': 'codepen-logo', 'codesandbox.io': 'codesandbox-logo', 'replit.com': 'replit-logo', 'dev.to': 'dev-to-logo',
    'stripe.com': 'stripe-logo', 'paypal.com': 'paypal-logo', 'paypal.me': 'paypal-logo', 'openai.com': 'open-ai-logo', 'chatgpt.com': 'open-ai-logo', 'amazon.com': 'amazon-logo',
    'soundcloud.com': 'soundcloud-logo', 'patreon.com': 'patreon-logo', 'linktr.ee': 'linktree-logo', 'framer.com': 'framer-logo', 'coda.io': 'coda-logo', 'tumblr.com': 'tumblr-logo',
  }));
  const SILICON_APPS = new Map(Object.entries({
    briefcase: 'briefcase', dm: 'chat-circle', ring: 'phone', accounts: 'user-circle', apps: 'squares-four', write: 'pencil-simple-line', calc: 'table', present: 'presentation-chart',
    stream: 'broadcast', ting: 'bell', beetle: 'bug-beetle', beetles: 'bug-beetle', docs: 'book-open', developers: 'code', ui: 'palette',
  }));
  function linkIcon(hostname) {
    const names = hostname.toLowerCase().split('.');
    if (names.length > 2 && names.slice(-2).join('.') === 'teamofsilicons.com') {
      for (const n of names.slice(0, -2).reverse()) if (SILICON_APPS.has(n)) return SILICON_APPS.get(n);     // docs.dm.… is DM's
    }
    for (let i = Math.max(0, names.length - 3); i < names.length - 1; i += 1) { const brand = BRANDS.get(names.slice(i).join('.')); if (brand) return brand; }     // no brand has more than three names
    return 'link';
  }
  const readable = (s) => { let t = s; try { t = decodeURI(s); } catch { /* shown as it is */ } return printable(t); };
  const cut = (s, n) => { const c = [...s]; return c.length > n ? `${c.slice(0, n - 1).join('')}…` : s; };
  // A long path loses its middle, never its first folder or its end: "/you/…/tab/tab.js".
  // A name too long by itself loses its own middle: "/…/today-and…-after.md".
  const middle = (s, n) => {
    const c = [...s];
    if (c.length <= n) return s;
    const head = Math.max(2, Math.round((n - 1) * 0.45));
    return `${c.slice(0, head).join('')}…${c.slice(c.length - (n - 1 - head)).join('')}`;
  };
  function squeeze(path, room) {
    if ([...path].length <= room) return path;
    const names = path.split('/').filter(Boolean);
    const fits = (t) => [...t].length <= room;
    let best = '';
    for (let k = names.length - 1; names.length > 2 && k >= 1; k -= 1) {
      const t = `/${names[0]}/…/${names.slice(k).join('/')}`;
      if (!fits(t)) break;
      best = t;
    }
    if (best) return best;
    if (names.length < 2) return middle(path, room);
    const last = names[names.length - 1];
    return fits(`/…/${last}`) ? `/…/${last}` : `/…/${middle(last, room - 3)}`;
  }
  // An address as its chip shows it: the host without "www.", then the path without its last slash,
  // and a query or hash cut short. The site's own name ("evil.example", "bbc.co.uk", an IP address)
  // is kept whole, so it always shows: only the names before it, which can say anything, lose their
  // middle when the host is long ("accounts…a8f3k2b9.evil.example").
  function shown(u, max) {
    const names = u.hostname.replace(/^www\./, '').split('.');
    const end = names.length - (names[names.length - 1] ? 0 : 1);                         // a final dot
    const own = /^(\[.*|[\d.]+)$/.test(u.hostname) ? end : end > 2 && /^[a-z]{2}$/.test(names[end - 1]) && names[end - 2].length <= 3 ? 3 : 2;
    const site = names.slice(Math.max(0, end - own)).join('.') + (u.port ? `:${u.port}` : '');
    const sub = middle(names.slice(0, Math.max(0, end - own)).map((n) => `${n}.`).join(''), Math.max(6, max - 10 - [...site].length));
    const tail = (u.search.length > 1 ? cut(readable(u.search), 18) : '') + (u.hash.length > 1 ? cut(readable(u.hash), 14) : '');
    const path = readable(u.pathname).replace(/\/+$/, '') || (tail ? '/' : '');
    return { sub, site, path: squeeze(path, Math.max(14, max - [...sub].length - [...site].length - [...tail].length)) + tail };
  }
  // A link as a chip: its icon, then where it goes ("github.com/a/b"), or its words and then its
  // host ("the spec  docs.google.com"). The whole address is its tooltip. `big`: a tag on its own.
  function linkHtml(u, { label = '', big = false } = {}) {
    const { sub, site, path } = shown(u, big ? 60 : 44);
    const host = `<span class="bt-link-host">${sub ? `<span class="bt-link-sub">${esc(sub)}</span>` : ''}<span class="bt-link-site">${esc(site)}</span></span>`;
    const words = label ? `<span class="bt-link-label">${label}</span>${host}` : `${host}${path ? `<span class="bt-link-path">${esc(path)}</span>` : ''}`;
    return `<a class="bt-link${big ? ' big' : ''}${label ? ' named' : ''}" href="${esc(u.href)}" title="${esc(readable(u.href))}" target="_blank" rel="noopener noreferrer">`
      + `<i class="ph ph-${linkIcon(u.hostname)}" aria-hidden="true"></i><span class="bt-link-text">${words}</span></a>`;
  }
  // Whether words given to a link are only an address (its own, or another pretending to be it), read
  // as they would show: nothing invisible, wide letters as plain ones, look-alike slashes as slashes.
  // Then the chip shows the address instead of them.
  function isAddress(words, u) {
    const bare = (s) => s.toLowerCase().replace(/^[a-z][\w+.-]*:\/\//, '').replace(/^www\./, '').replace(/\/+$/, '');
    const w = printable(words).normalize('NFKC').trim();
    const host = u.hostname.replace(/^www\./, '');
    return !w || /[\/\\\u2044\u2215\u2571\u27cb\u29f8]{2}|\bwww\./i.test(w) || bare(w) === host || bare(w) === bare(host + u.pathname);
  }
  // A Markdown link's words, unless they are only an address: then '' and the chip shows the address.
  // `label` is escaped already, its code waiting in `keep`: that code counts as words too, and none
  // of it is drawn with what can't be seen.
  function labelOf(label, u, keep = []) {
    if (isAddress(unesc(label.replace(/\u0000(\d+)\u0000/g, (_, i) => (keep[i] || '').replace(/<[^>]*>/g, ''))), u)) return '';
    for (const [, i] of label.matchAll(/\u0000(\d+)\u0000/g)) keep[i] = printable(keep[i]);
    return emph(label.replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu, (c) => (c === '\u0000' ? c : '')));
  }
  // Trailing punctuation is not part of an address; a closing bracket is, when it closes one of its own.
  function trimUrl(raw) {
    const count = (c) => raw.split(c).length - 1;
    const opens = { ')': count('('), ']': count('['), '}': count('{') };
    const closes = { ')': count(')'), ']': count(']'), '}': count('}') };
    let end = raw.length;
    for (;;) {
      const c = raw[end - 1] || '';
      if (/[.,:;!?'"*_~>…。，、；：！？’”»]/.test(c)) end -= 1;
      else if (closes[c] > opens[c]) { closes[c] -= 1; end -= 1; }
      else break;
    }
    return [raw.slice(0, end), raw.slice(end)];
  }
  // A mention: "@" and what the carbon calls them (their saved name, or their own silicon's), else the
  // id, in their colour. A press says who it is, and can start a chat. Nothing invisible in a name
  // reaches the words around it, and a name too long to keep on one line of a phone's bubble wraps like words.
  function mentionHtml(id) {
    const who = memberOf(id) || folk.get(id) || [state.silicon, state.me, state.carbon].find((x) => x?.id === id) || { id };
    const own = /^si:/.test(id) ? ownColor(who) : null;
    const tint = own && /^#[0-9a-f]{3,8}$/i.test(own) ? ` style="--own:${own}"` : '';
    const name = printable(calledOf(id)) || id;
    return `<span class="bt-mention${tint ? ' own' : ''}${[...name].length > 16 ? ' long' : ''}" role="button" tabindex="0" data-who="${esc(id)}" data-tone="${toneOf(toneKey(who))}" title="${esc(id)}"${tint}>@${esc(name)}</span>`;
  }
  // Bare addresses and mentions (after a space, a bracket, a quote or Markdown's marks), in escaped
  // text, as chips kept by `put`. A ">" there is the end of a <br> that joined two lines.
  const BARE = /(^|[\s(\[>*_~]|&quot;|&#39;|&lt;)((?:https?:\/\/|www\.)[^\s<\u0000]+)/gi;
  const MENTION = /(^|[\s(\[>*_~—–]|&quot;|&#39;)@((?:c|si):[a-z0-9](?:[a-z0-9_.-]*[a-z0-9_])?)(?![\p{L}\p{N}_])/gu;
  function chips(s, put, big = false) {
    const urlOf = (address) => {
      const www = /^www\./i.test(address);
      const u = webUrl(www ? `https://${address}` : address);
      return u && (!www || /\.[a-z]{2,}$/i.test(u.hostname)) ? u : null;
    };
    return s.replace(BARE, (m, pre, found) => {
      let [address, rest] = trimUrl(unesc(found));
      let u = urlOf(address);
      // "https://github.com's docs", "https://a.com,https://b.com": the host ends where a host can't go on.
      const head = u ? '' : /^(?:https?:\/\/|www\.)[\w.-]+(?::\d+)?(?![\w.:\/?#-])/i.exec(address)?.[0];
      if (head && head.length < address.length) {
        const [short, more] = trimUrl(head);
        [address, rest] = [short, more + address.slice(head.length) + rest];
        u = urlOf(address);
      }
      return u ? `${pre}${put(linkHtml(u, { big }))}${esc(rest)}` : m;
    }).replace(MENTION, (m, pre, id) => {
      const end = pre === '_' && id.endsWith('_') ? '_' : '';      // _@c:ana_ is in italics
      return `${pre}${put(mentionHtml(end ? id.slice(0, -1) : id))}${end}`;
    });
  }

  // ---------- Markdown, small and safe: text is escaped first, then marked up ----------
  // What is drawn already (code, links, mentions) waits as \0n\0 while the rest is marked up, so
  // nothing reaches into it. Text never brings a \0 of its own.
  const clean = (s) => String(s ?? '').replace(/\u0000/g, '');
  const unkeep = (s, keep) => { for (let n = 0; n < 4 && s.includes('\u0000'); n += 1) s = s.replace(/\u0000(\d+)\u0000/g, (_, i) => keep[i] ?? ''); return s; };
  // A mark opens only right before a word and closes only right after one: "2 * 3 * 4" keeps its
  // stars, and so does "a ** b". The same four patterns are what `unmark` takes out of a preview.
  const BOLD = /\*\*(?!\s)([^*\n]+?)(?<!\s)\*\*/g;
  const STAR = /(^|[^\w*])\*(?!\s)([^*\n]+?)(?<!\s)\*(?!\w)/g;
  const UNDER = /(^|[^\w_])_(?!\s)([^_\n]+?)(?<!\s)_(?!\w)/g;
  const STRIKE = /~~(?!\s)([^~\n]+?)(?<!\s)~~/g;
  const emph = (s) => s.replace(BOLD, '<strong>$1</strong>').replace(STAR, '$1<em>$2</em>').replace(UNDER, '$1<em>$2</em>').replace(STRIKE, '<del>$1</del>');
  // A backslash before one of Markdown's own marks means "this is not a mark": the mark is shown, the
  // backslash is not. Before anything else (a path, a regex, LaTeX) a backslash is a backslash.
  const ESCAPED = /\\(&gt;|[*_`~#|\[\]])/g;
  // [words](address), with brackets of its own in the address, and a "title" after it if any; <address>.
  // Neither looks past the next bracket for its end, so a run of "[" or "<" stays quick to read.
  const MD_LINK = /\[([^\[\]\n]+)\]\((https?:\/\/(?:[^\s()<\u0000]|\([^\s()<\u0000]*\))+)(?:\s+&quot;[^\n]*?&quot;)?\)/gi;
  const AUTOLINK = /&lt;(https?:\/\/(?:(?!&lt;|&gt;)[^\s<\u0000])+)&gt;/gi;
  function inline(s, big = false) {
    const keep = [];
    const put = (html) => `\u0000${keep.push(html) - 1}\u0000`;
    s = s.replace(/`([^`\n]+)`/g, (_, c) => put(`<code>${c}</code>`))
      .replace(ESCAPED, (_, c) => put(c))
      .replace(MD_LINK, (m, label, href) => { const u = webUrl(unesc(href)); return u ? put(linkHtml(u, { label: labelOf(label, u, keep), big })) : m; })
      .replace(AUTOLINK, (m, href) => { const u = webUrl(unesc(href)); return u ? put(linkHtml(u, { big })) : m; });
    return unkeep(emph(chips(s, put, big)), keep);
  }
  const LIST_ROW = /^(\s*)([-*+]|\d{1,9}[.)])\s+(.*)$/;
  function md(src) {
    const lines = esc(clean(src || '')).replace(/\r/g, '').split('\n');
    const out = [];
    let i = 0;
    const para = [];
    const flush = () => { if (para.length) { out.push(`<p>${inline(para.join('<br>'))}</p>`); para.length = 0; } };
    while (i < lines.length) {
      const line = lines[i];
      const fence = /^\s*```([^`]*)$/.exec(line);
      if (fence) {
        flush();
        const body = [];
        i += 1;
        while (i < lines.length && !/^\s*```\s*$/.test(lines[i])) { body.push(lines[i]); i += 1; }
        i += 1;
        out.push(`<pre><code>${body.join('\n')}</code></pre>`);
        continue;
      }
      const h = /^(#{1,4})\s+(.*)$/.exec(line);
      if (h) { flush(); out.push(`<h${h[1].length}>${inline(h[2])}</h${h[1].length}>`); i += 1; continue; }
      if (/^\s*([-*_])\s*\1\s*\1[\s\-*_]*$/.test(line)) { flush(); out.push('<hr>'); i += 1; continue; }
      if (/^\s*&gt;\s?/.test(line)) {
        flush();
        const q = [];
        while (i < lines.length && /^\s*&gt;\s?/.test(lines[i])) { q.push(lines[i].replace(/^\s*&gt;\s?/, '')); i += 1; }
        out.push(`<blockquote>${inline(q.join('<br>'))}</blockquote>`);
        continue;
      }
      if (/^\s*\|.*\|\s*$/.test(line) && /^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1] || '')) {
        flush();
        const row = (l) => l.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map((c) => c.trim());
        const head = row(line);
        i += 2;
        const rows = [];
        while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) { rows.push(row(lines[i])); i += 1; }
        out.push(`<table><thead><tr>${head.map((c) => `<th>${inline(c)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`);
        continue;
      }
      // A list keeps every mark as it was written: "8)" stays "8)" even on the first row, a list that
      // starts at 3 starts at 3, and one numbered 1. 1. 1. reads 1. 1. 1. Nothing is counted again. Only
      // a bullet's mark (-, *, +) is drawn as a dot. Rows written further in are drawn further in.
      if (LIST_ROW.test(line)) {
        flush();
        const items = [];
        while (i < lines.length) {
          const m = LIST_ROW.exec(lines[i]);
          if (m) { items.push({ indent: m[1].replace(/\t/g, '    ').length, mark: /\d/.test(m[2]) ? m[2] : '•', text: m[3] }); i += 1; } else if (/^\s{2,}\S/.test(lines[i]) && items.length) { items[items.length - 1].text += `<br>${lines[i].trim()}`; i += 1; } else break;
        }
        const room = Math.max(...items.map((it) => it.mark.length));
        const open = [];                                   // how far in the rows above this one were written
        out.push(`<ul class="bt-list" style="--m:${room}">${items.map((it) => {
          while (open.length && open[open.length - 1] > it.indent) open.pop();
          if (!open.length || open[open.length - 1] < it.indent) open.push(it.indent);
          return `<li${open.length > 1 ? ` style="--d:${Math.min(open.length - 1, 6)}"` : ''}><span class="bt-li-mark">${it.mark} </span>${inline(it.text)}</li>`;
        }).join('')}</ul>`);
        continue;
      }
      if (!line.trim()) { flush(); i += 1; continue; }
      para.push(line);
      i += 1;
    }
    flush();
    return out.join('');
  }
  // A silicon's words as they read without their Markdown: what a quote and the reply bar show, and
  // what Copy copies (`copy`: a link keeps its address). The same function as server/util.js unmark,
  // which writes the line under a chat in the list: what it leaves alone, and why, is said there.
  // unmark:begin
  function unmark(text, { copy = false } = {}) {
    const keep = [];
    const put = (s) => `\u0000${keep.push(s) - 1}\u0000`;
    const ROW = /^\s*\|.*\|\s*$/;
    const cells = (l) => l.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map((c) => c.trim()).join(copy ? '\t' : ' ');
    const lines = String(text || '').replace(/\u0000/g, '').replace(/\r/g, '')
      .replace(/^[ \t]*```[^`\n]*(?:\n([\s\S]*?))?(?:\n[ \t]*```[ \t]*$|(?![\s\S]))/gm, (_, code) => put(code || ''))
      .replace(/`([^`\n]+)`/g, (_, code) => put(code))
      .replace(/\\([*_`~#|>[\]])/g, (_, mark) => put(mark))
      .replace(/\[([^[\]\n]+)\]\((https?:\/\/(?:[^\s()<]|\([^\s()<]*\))+)(?:\s+"[^"\n]*")?\)/gi, (_, words, url) => (/:\/\/|^\s*www\./i.test(words) ? put(url) : `${words}${copy ? put(` (${url})`) : ''}`))
      .replace(/<(https?:\/\/[^\s<>]+)>/gi, (_, url) => put(url))
      .replace(/(^|[\s(["'*_~>])((?:https?:\/\/|www\.)[^\s<]+)/gi, (_, pre, url) => pre + put(url))
      .split('\n');
    const out = [];
    for (let i = 0; i < lines.length; i += 1) {
      const l = lines[i];
      if (/^#{1,4}\s+/.test(l)) out.push(l.replace(/^#{1,4}\s+/, ''));
      else if (/^\s*([-*_])\s*\1\s*\1[\s\-*_]*$/.test(l)) continue;
      else if (/^\s*>\s?/.test(l)) out.push(l.replace(/^\s*>\s?/, ''));
      else if (ROW.test(l) && /^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1] || '')) {
        out.push(cells(l));
        i += 1;
        while (ROW.test(lines[i + 1] || '')) { i += 1; out.push(cells(lines[i])); }
      } else out.push(l.replace(/^(\s*)[-*+]\s+/, '$1• '));
    }
    return out.join('\n')
      .replace(/\*\*(?!\s)([^*\n]+?)(?<!\s)\*\*/g, '$1')
      .replace(/(^|[^\w*])\*(?!\s)([^*\n]+?)(?<!\s)\*(?!\w)/g, '$1$2')
      .replace(/(^|[^\w_])_(?!\s)([^_\n]+?)(?<!\s)_(?!\w)/g, '$1$2')
      .replace(/~~(?!\s)([^~\n]+?)(?<!\s)~~/g, '$1')
      .replace(/\u0000(\d+)\u0000/g, (_, i) => keep[i]);
  }
  // unmark:end
  // What a person typed: shown as it was written, with its links and mentions as chips. What they
  // put between backticks is code to them, so it stays as it is.
  function plain(text, big = false) {
    const keep = [];
    const put = (html) => `\u0000${keep.push(html) - 1}\u0000`;
    return unkeep(chips(esc(clean(text)).replace(/```[\s\S]*?```|`[^`\n]+`/g, put), put, big), keep);
  }
  // A message that is only links, one a line (a silicon's may be Markdown links), is drawn as the
  // tags themselves, bare like a few emoji. Answers their html, or null.
  const ONE_LINK = /^<a class="bt-link[^"]*"[^>]*>(?:(?!<\/a>)[\s\S])*<\/a>$/;
  function loneLinks(text, markdown) {
    const lines = clean(text).split('\n').map((l) => l.trim()).filter(Boolean);
    if (!lines.length || lines.length > 10 || !lines.every((l) => /^(?:https?:\/\/|www\.|<|\[)/i.test(l))) return null;
    const tags = lines.map((l) => (markdown ? inline(esc(l), true) : plain(l, true)));
    return tags.every((t) => ONE_LINK.test(t)) ? tags.join('') : null;
  }
  // One to three emoji and nothing else are shown large, without a bubble.
  const EMOJI_ONLY = /^(?:[\p{Extended_Pictographic}‍️\u{1F3FB}-\u{1F3FF}\u{1F1E6}-\u{1F1FF}\u{E0020}-\u{E007F}]|\s)+$/u;
  function jumbo(text) {
    const t = String(text || '').trim();
    if (!t || t.length > 40 || !EMOJI_ONLY.test(t) || !/[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}]/u.test(t)) return false;
    const parts = window.Intl?.Segmenter ? [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(t.replace(/\s+/g, ''))].length : [...t.replace(/\s+/g, '')].length / 2;
    return parts <= 3;
  }

  // ---------- the theme: Beetle's, then the silicon's own ----------
  const root = document.documentElement;
  const setVar = (k, v) => root.style.setProperty(k, v);
  // The silicon's own colours, from its avatar: its bubbles are a tint of the first.
  (state.silicon.colors || []).forEach((c, i) => setVar(`--av-${i + 1}`, c));
  const theme = custom.theme || {};
  for (const [k, v] of Object.entries(theme)) setVar(`--${k}`, v);
  // Any CSS colour as [r, g, b]: a hex as written, anything else (gold, rgb(), hsl(), a variable)
  // as the browser paints it, read back from a probe and a one-pixel canvas.
  let pen = null;
  const rgbOf = (c) => {
    const s = String(c || '').trim();
    const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(s);
    if (m) {
      const v = m[1].length === 3 ? [...m[1]].map((x) => x + x).join('') : m[1];
      return [0, 2, 4].map((i) => parseInt(v.slice(i, i + 2), 16));
    }
    if (!s || !window.CSS?.supports?.('color', s)) return null;
    const probe = el('i', { hidden: true });
    probe.style.color = s;
    root.append(probe);
    const seen = getComputedStyle(probe).color;
    probe.remove();
    pen ||= document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    if (!pen) return null;
    pen.clearRect(0, 0, 1, 1);
    pen.fillStyle = 'transparent';                       // stays so if the canvas can't read it
    pen.fillStyle = seen;
    pen.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = pen.getImageData(0, 0, 1, 1).data;
    return a ? [r, g, b] : null;
  };
  const isLight = (rgb) => (rgb[0] * 299 + rgb[1] * 587 + rgb[2] * 114) / 1000 > 150;
  // Ink or white on a colour, whichever reads.
  const inkOn = (c) => { const rgb = rgbOf(c); return rgb ? (isLight(rgb) ? '#181818' : '#ffffff') : null; };
  // An accent set on its own also colours the filled buttons, and your bubbles, with words that read on it.
  const accentInk = theme.accent ? inkOn(theme.accent) : null;
  if (theme.accent && !theme.primary) {
    setVar('--primary', theme.accent);
    if (!theme['accent-text'] && accentInk) setVar('--accent-text', accentInk);
  }
  if (accentInk && !theme['accent-foreground']) setVar('--accent-foreground', accentInk);
  // Its darker and its paler shade (hover, focus rings, quiet fills) follow it too.
  if (theme.accent && !theme['accent-strong']) setVar('--accent-strong', 'color-mix(in oklab, var(--accent) 80%, #000)');
  if (theme.accent && !theme['accent-subtle']) setVar('--accent-subtle', 'color-mix(in oklab, var(--accent) 9%, var(--bg))');
  for (const name of ['user-bubble', 'other-bubble', 'silicon-bubble']) {
    const ink = theme[name] && !theme[`${name}-text`] ? inkOn(theme[name]) : null;
    if (ink) setVar(`--${name}-text`, ink);
  }
  // Themes written before the radius and shadow roles set one of each: `radius` still shapes the
  // boxes (cards, notices, menus; the quotes, pictures and files in a message) and `shadow` the
  // small one under what floats.
  if (theme.radius) for (const role of ['container', 'overlay', 'card']) if (!theme[`radius-${role}`]) setVar(`--radius-${role}`, theme.radius);
  if (theme.shadow && !theme['shadow-raised']) setVar('--shadow-raised', theme.shadow);
  // A dark page: whatever the theme left out (the greys, the lines, the grey bubbles, the browser's
  // own controls) is drawn from its own text and background instead of Beetle's light ones.
  const DARK = {
    text: '#f2f2f2',
    panel: 'color-mix(in oklab, var(--text) 5%, var(--bg))',
    'panel-2': 'color-mix(in oklab, var(--text) 9%, var(--bg))',
    line: 'color-mix(in oklab, var(--text) 14%, var(--bg))',
    'line-strong': 'color-mix(in oklab, var(--text) 28%, var(--bg))',
    muted: 'color-mix(in oklab, var(--text) 74%, var(--bg))',
    faint: 'color-mix(in oklab, var(--text) 56%, var(--bg))',
    fainter: 'color-mix(in oklab, var(--text) 40%, var(--bg))',
    'other-bubble': 'color-mix(in oklab, var(--text) 13%, var(--bg))',
  };
  const bgRgb = rgbOf(theme.bg || theme.background);
  if (bgRgb && !isLight(bgRgb)) {
    root.style.colorScheme = 'dark';
    for (const [k, v] of Object.entries(DARK)) if (!theme[k]) setVar(`--${k}`, v);
  }

  // ---------- who and what ----------
  // Everyone the carbon may mention (their contacts and chat list), and what they call the ones they
  // know: only those are named in a mention. Beetle hands this over; never to a silicon's own code.
  const named = new Map(Object.entries(init.named || {}));
  let folk = new Map();                                  // id -> { id, name, pfp, kind, known? }
  let namesRev = 0;
  const calledOf = (id) => String((id === state.me.id || id === state.carbon?.id ? state.me.name || state.carbon?.name : !chatMode && id === state.silicon.id ? state.silicon.name : named.get(id)) || '');
  function loadFolk() {
    if (init.threadOnly || custom.page != null || !features.people) return;
    ask('everyone').then((list) => {
      folk = new Map((Array.isArray(list) ? list : []).filter((p) => p?.id).map((p) => [p.id, p]));
      const next = [...folk.values()].filter((p) => p.known).map((p) => [p.id, p.name]);
      if (JSON.stringify(next) === JSON.stringify([...named])) return;
      named.clear();
      for (const [id, name] of next) named.set(id, name);
      namesRev += 1;
      for (const e of state.entries) if (/@(c|si):/.test(`${e.text || ''} ${e.reply?.text || ''}`)) sigs.delete(e);
      renderThread();
      renderPins();
      if (pop?.kind === 'suggest' && sug?.type === 'mention') suggest();
    }).catch(() => {});
  }
  const isGroup = () => chatMode && (init.chat?.kind === 'group' || state.members.length > 2);
  const nameOf = () => custom.title || (chatMode ? state.title || state.silicon.name : state.silicon.name);
  const memberOf = (id) => (id ? state.members.find((m) => m.id === id) : null);
  // A person's colour is read from the same key the sidebar uses for them.
  const toneKey = (who) => who.uuid || memberOf(who.id)?.uuid || who.id || who.name || '';
  const isLocal = (e) => String(e?.id || '').startsWith('local-');
  const bySilicon = (e) => e.role === 'silicon' || (e.role === 'other' && (e.from?.kind === 'silicon' || /^si:/.test(e.from?.id || '')));
  // Whose words are Markdown: a silicon's, and a silicon's passed on by someone (a forwarded message).
  const marked = (e) => bySilicon(e) || !!e.forwarded?.silicon;
  // What a silicon did with nothing said: over DM its reply is a message of its own, and this
  // record of the work is drawn above that reply rather than on its own.
  const workOnly = (e) => e.role === 'silicon' && !e.text && !e.attachments?.length && !e.error && e.steps?.length > 0;
  // A message drawn as bubbles, pictures or files, that can sit in a run with its neighbours.
  const bubbly = (e) => (e.role === 'user' || e.role === 'other' || e.role === 'silicon') && !!(e.text || e.attachments?.length);
  const replyable = (e) => !!e && bubbly(e) && !isLocal(e);
  // What can be reacted to: a message Beetle holds, with one emoji a person.
  const reactable = (e) => !!e && bubbly(e) && !isLocal(e) && !e.pending && features.react !== false;
  const QUICK = ['👍', '❤️', '😂', '😮', '😢', '🙏'];
  // What Copy copies: the words as they read in the bubble, so they read the same pasted anywhere.
  const copyable = (e) => (e && bubbly(e) ? (marked(e) ? unmark(e.text, { copy: true }) : String(e.text || '')).trim() : '');
  function whoName(e) {
    if (e.role === 'user') return 'You';
    if (e.role === 'silicon') return nameOf();
    return e.from?.name || memberOf(e.from?.id)?.name || e.from?.id || 'Someone';
  }
  const KIND_WORD = { image: 'Photo', gif: 'GIF', video: 'Video', link: 'Link', file: 'File' };
  // Mentions in plain words (a quote, the reply bar): "@" and the name, as the bubble's chip says it.
  const mentionWords = (t) => String(t || '').replace(MENTION, (m, pre, id) => `${pre}@${calledOf(id) || id}`);
  // A message in a few words, as a quote shows it.
  function snippetOf(e) {
    let t = String(e.text || '');
    if (marked(e)) t = unmark(t);
    t = mentionWords(t).replace(/\s+/g, ' ').trim();
    if (t) return t.length > 160 ? `${t.slice(0, 159)}…` : t;
    const a = e.attachments?.[0];
    if (!a) return '';
    if (a.kind === 'audio') return a.voice ? 'Voice note' : a.name || 'Audio';
    return a.sticker ? a.name : KIND_WORD[a.kind] || a.name || 'File';
  }
  // The quote a message being sent carries, until Beetle's own copy of it arrives.
  function quoteOf(e) {
    const from = e.role === 'user' ? { id: state.me.id, name: state.me.name, kind: 'carbon' }
      : { id: e.from?.id || state.silicon.id, name: whoName(e), kind: bySilicon(e) ? 'silicon' : 'carbon' };
    return { id: e.id, code: e.code, from, text: snippetOf(e), gone: false };
  }

  // ---------- what scripts in the chat can use ----------
  const beetle = {
    get silicon() { return state.silicon; },
    get carbon() { return state.carbon; },
    get me() { return state.me; },
    get status() { return state.status; },
    get models() { return state.models; },
    get model() { return state.model; },
    get busy() { return !!state.live; },
    get mode() { return chatMode ? 'chat' : 'silicon'; },
    get role() { return init.role || 'custodian'; },
    get chat() { return init.chat ? { ...init.chat, title: state.title || init.chat.title, members: state.members.slice() } : null; },
    get features() { return { ...features }; },
    messages: () => state.entries.slice(),
    // send('hello'), send('look', { attachments: [await beetle.upload(file)] }), send('yes', { replyTo: id })
    send: (text, opts = {}) => deliver(String(text ?? ''), opts.attachments || [], { model: opts.model || state.model, replyTo: opts.replyTo || null }),
    // reply(message or id): the next message sent from the composer answers that one
    reply: (entryOrId) => startReply(entryOrId),
    upload: (file, opts = {}) => ask('upload', file, { name: opts.name || file?.name || '' }),
    media: (url) => mediaUrl(url),
    gifs: (query) => ask('gifs', query || ''),
    stickers: () => ask('stickers'),
    emoji: (query, count) => ask('emoji', query, count || 8),
    stop: () => ask('stop'),
    fresh: () => ask('fresh'),
    setModel(name) { state.model = name; ask('setModel', name).catch(() => {}); tellThread({ type: 'model', name }); emit('model', name); renderModel(); },
    call: (how) => ask('call', how === 'video' ? 'video' : ''),   // call('video') where there is someone to see
    share: () => ask('share'),
    openSettings: (section) => ask('settings', section || ''),
    toast: (text) => toast(text),
    on(name, fn) { (listeners[name] = listeners[name] || []).push(fn); return () => beetle.off(name, fn); },
    off(name, fn) { listeners[name] = (listeners[name] || []).filter((f) => f !== fn); },
    storage: {
      get: (key) => state.storage[key],
      all: () => ({ ...state.storage }),
      set(key, value) { if (value == null) delete state.storage[key]; else state.storage[key] = value; std?.changed(key); return ask('storage', key, value ?? null); },
    },
    markdown: (text) => md(text),
    slot: (name) => document.querySelector(`[data-slot="${name}"]`),
  };
  window.beetle = beetle;

  // The standard part of its interface (standard.js). The frame with the message box keeps its panels;
  // a conversation drawn apart asks that one for what a button does.
  const std = window.beetleStandard && custom.standard && custom.page == null ? window.beetleStandard({
    standard: custom.standard, version: custom.version || 0, group: chatMode && init.chat?.kind === 'group', me: state.me.id, el, ic, inkOn, toast: (t) => toast(t),
    get: (key) => state.storage[key],
    set(key, value) { if (value == null) delete state.storage[key]; else state.storage[key] = value; emit('storage', { key, value: value ?? null }); },
    tap: (body) => ask('tap', body),
    beside: (id, show) => besideFor(id, show),
    send: (words) => Promise.resolve(beetle.send(words)).then(() => true, (e) => { toast(e.message); return false; }),
    open: (link) => ask('open', link).then((ok) => { if (!ok) window.open(link, '_blank', 'noopener'); }, () => window.open(link, '_blank', 'noopener')),
    nameOf: (id) => (id ? memberOf(id)?.name || (id === state.silicon.id ? nameOf() : id === state.me.id ? 'You' : id.replace(/^(c|si):/, '')) : ''),
    menu(anchor, items) {
      const list = el('div', { class: 'bt-menu bt-ctx', role: 'menu' }, items.map(([icon, label, run]) => el('button', { type: 'button', role: 'menuitem', onclick: () => { closeMenu(); run(); } }, ic(icon), el('span', {}, label))));
      openMenu(list, anchor, { align: 'end' });
      list.querySelector('button')?.focus({ preventScroll: true });
    },
  }) : null;
  const stdAct = (id, message = '') => Promise.resolve(init.threadOnly ? ask('standard', id, message) : std.act(id, message)).catch((e) => toast(e.message));

  // The calls of the chat, between its messages (calls.js).
  const calls = window.beetleCalls && features.callLog ? window.beetleCalls({ el, ic, ask, changed: () => renderThread(), join: !!features.joinCall }) : null;

  // Customized conversations run in a separate sandbox. Only the outer frame owns the
  // composer, uploads and drafts. Never relay arbitrary events or requests across this boundary.
  const threadEvents = new Set(['status', 'doing', 'message', 'message.gone', 'history', 'blocked', 'reaction', 'receipt', 'typing', 'shown', 'unavailable',
    'turn.start', 'turn.step', 'turn.text', 'turn.end', 'storage', 'standard', 'delete.going', 'muted', 'layout', 'look', 'inset', 'jump', 'call.log']);
  const threadMethods = new Set(['files', 'media', 'download', 'open', 'copy', 'card', 'preview', 'warm', 'saveLink', 'gifs', 'emoji', 'emojiAll',
    'forward', 'edits', 'react', 'deleteMessages', 'deleteUnsent', 'inspect', 'back', 'find', 'call', 'mute', 'stop', 'fresh', 'settings', 'home', 'storage', 'action', 'share',
    'pins', 'pin', 'lookIn', 'who', 'report', 'side', 'calls', 'callPast']);
  let toThread = [];
  function tellThread(event) {
    if (!refs.view) return;
    if (toThread) toThread.push(event);
    else refs.view.contentWindow.postMessage({ beetle: 1, event }, '*');
  }
  async function threadRequest(method, args) {
    if (threadMethods.has(method)) return ask(method, ...args);
    const [a, b, c, d, nonce] = args;
    switch (method) {
      case 'send': {
        const entry = await ask('send', a, b, c, d, nonce, true);
        if (entry?.id) take(entry);
        return entry;
      }
      case 'outbox': return ask('outbox', a, b, true);
      case 'upload': return ask('upload', a, { name: b?.name });
      case 'older': {
        const page = await ask('older', a);
        if (a === state.older) {
          const ids = new Set(state.entries.map((x) => x.id));
          state.entries.unshift(...page.entries.filter((x) => !ids.has(x.id)));
          state.older = page.older;
          if (wantReply) startReply(wantReply, true);
        }
        return page;
      }
      case 'setModel': state.model = a; return ask('setModel', a);
      case 'reply':
      case 'startEdit': {
        const entry = entryById(a);
        if (!entry || document.activeElement !== refs.view || !navigator.userActivation?.isActive) return false;
        if (method === 'reply') return startReply(entry);
        if (entry.role === 'user') startEdit(entry);
        return true;
      }
      case 'drag': showFileDrop(); return true;
      case 'count': return ask('count', a);
      // Esc in there, with nothing of its own to close: what this frame has comes next.
      case 'escape': return ask('escape', a === true || escape());
      // A button of the standard part, in its header or a message's menu: only by a press in there.
      case 'standard': {
        if (document.activeElement !== refs.view || !navigator.userActivation?.isActive) throw Error('Press the button.');
        Promise.resolve(std?.act(String(a), String(b || ''))).catch((e) => toast(e.message));
        return true;
      }
      default: throw Error('This action is unavailable in the conversation.');
    }
  }
  window.addEventListener('message', (e) => {
    if (refs.view && e.source === refs.view.contentWindow && e.data?.beetle === 1) {
      if (e.data.used === true) { used(); return; }
      const { ready, method, id, args } = e.data;
      if (ready && toThread) {
        const pending = toThread;
        toThread = null;
        pending.forEach(tellThread);
      } else if (method && Array.isArray(args)) {
        const answer = (data) => e.source.postMessage({ beetle: 1, reply: id, ...data }, '*');
        threadRequest(method, args).then((result) => answer({ result }), (err) => answer({ error: err.message }));
      }
      return;
    }
    if (e.source !== parent || !e.data || e.data.beetle !== 1) return;
    const m = e.data;
    if (m.reply) {
      const p = pending.get(m.reply);
      pending.delete(m.reply);
      if (p) (m.error ? p.reject(Object.assign(new Error(m.error), { quiet: !!m.quiet, status: m.status || 0, code: m.code || '' })) : p.resolve(m.result));   // quiet: the carbon said no, nothing to tell them
      return;
    }
    if (m.event) {
      if (refs.view && threadEvents.has(m.event.type)) tellThread(m.event);
      onEvent(m.event);
    }
  });

  // ---------- the page ----------
  const refs = {};
  const whoIsIn = () => state.members.filter((m) => !m.pending && !m.deleted && !m.legacy).map((m) => m.name || m.id).join(', ') || null;
  const hiddenPart = (name) => (custom.hidden || []).includes(name);
  // A built-in piece the silicon hid stays hidden, however late it is drawn.
  const part = (node) => { if (hiddenPart(node.dataset.part)) node.hidden = true; return node; };
  const NUDGE_TEXT = 'hey silicon, customize this chat to a style that fits better with what we talk about here';

  // A picture of whoever the chat is with: their photo, else a silicon's pixel avatar, else their
  // initials (or, for a group, people) on their colour.
  function picture(cls, attrs = {}) {
    const who = state.silicon;
    const group = chatMode && init.chat?.kind === 'group';
    const src = who.pfp || who.avatar;
    const tone = () => toneOf(group ? init.chat?.id || who.id : toneKey(who));
    const mark = () => (group ? ic('users-three', true) : initials(nameOf()));
    const box = el('div', { class: `${cls}${who.pfp ? ' photo' : ''}`, 'data-tone': src ? null : tone(), ...attrs }, src ? null : mark());
    if (src) {
      const img = el('img', { src, alt: '', referrerpolicy: 'no-referrer' });
      img.addEventListener('error', () => {
        box.classList.remove('photo');
        if (who.avatar && img.src !== who.avatar) { img.src = who.avatar; return; }
        img.remove();
        box.dataset.tone = tone();
        box.replaceChildren(mark());
      }, { once: true });
      box.append(img);
    }
    return box;
  }
  // A silicon's own colour, when Beetle handed it over: with its place in the members list, or as
  // the one this chat is with. Without it a silicon is tinted with its tone, like a person.
  const ownColor = (who) => memberOf(who?.id)?.colors?.[0] || who?.colors?.[0] || (who?.id && who.id === state.silicon.id ? state.silicon.colors?.[0] : null) || null;
  // A sender's face beside their messages in a group: their photo, a silicon's own pixel avatar on
  // a wash of its colour, or their initials on their colour.
  function face(who) {
    const m = memberOf(who.id) || {};
    const pfp = who.pfp || m.pfp || null;
    const art = pfp ? null : who.avatar || m.avatar || null;
    const src = pfp || art;
    const name = who.name || m.name || who.id || '?';
    const tone = toneOf(toneKey({ ...m, ...who }));
    const box = el('span', { class: `bt-face${art ? ' art' : ''}`, title: name, 'data-tone': src ? null : tone }, src ? null : initials(name));
    if (art && ownColor(who)) box.style.setProperty('--face', ownColor(who));
    if (src) {
      const img = el('img', { src, alt: '', loading: 'lazy', decoding: 'async', referrerpolicy: 'no-referrer' });
      img.addEventListener('error', () => { box.classList.remove('art'); box.dataset.tone = tone; box.replaceChildren(initials(name)); }, { once: true });
      box.append(img);
    }
    return box;
  }

  // The message box takes the keyboard only while this frame has it. A sandboxed frame may not
  // take the focus by itself: Chrome refuses, and says so in the console. Beetle hands the focus
  // over with a 'focus' event when the carbon opens the chat.
  function focusInput(opts) { if (!init.threadOnly && refs.input && document.hasFocus()) refs.input.focus(opts); }
  let dragTimer;
  function showFileDrop() {
    refs.drop.hidden = false;
    clearTimeout(dragTimer);
    dragTimer = setTimeout(() => { refs.drop.hidden = true; }, 1200);
  }

  // What is pressed in a chat is told by the name it has in our code (web/measure.js, which the page around this has).
  const tally = (name) => { ask('count', name).catch(() => {}); };
  const counted = (name, run) => (...a) => { tally(name); return run(...a); };
  function mount() {
    const s = state.silicon;
    const name = nameOf();
    const tool = (partName, icon, label, run, extra = {}) => el('button', { class: 'bt-tool', type: 'button', 'data-part': partName, title: label, 'aria-label': label, onclick: run, ...extra }, ic(icon));
    const iconBtn = (partName, icon, label, tip, run, cls = '') => el('button', { class: `bt-btn icon${cls}`, type: 'button', 'data-part': partName, title: tip, 'aria-label': label, onclick: run }, ic(icon));

    // The top: who it is, and a few quiet buttons.
    const info = chatMode && features.chatInfo;
    const settings = !chatMode && !guest;
    const group = chatMode && init.chat?.kind === 'group';
    // What used to sit under the name (a description, an id) is a tooltip now.
    const tip = group ? whoIsIn()
      : [s.description, s.handle ? `@${s.handle}` : s.id].filter(Boolean).join('\n') || null;
    refs.status = chatMode ? null : el('span', { class: 'bt-status', 'data-part': 'status' }, el('span', { class: 'bt-dot' }), el('span', { class: 'bt-status-text' }));
    refs.name = el('span', { class: 'bt-name' }, name);
    refs.id = el(info || settings ? 'button' : 'div', { class: 'bt-id', title: tip, ...(info || settings ? {
      type: 'button', 'aria-label': settings ? `Settings for ${name}` : `About ${name}`,
      onclick: () => (settings ? beetle.openSettings() : ask('chatInfo')).catch((e) => toast(e.message)),
    } : {}) },
      picture('bt-avatar', { 'data-part': 'avatar', 'aria-hidden': 'true' }),
      el('span', { class: 'bt-who' }, refs.name, refs.status ? el('span', { class: 'bt-sub' }, refs.status) : null));
    // On a narrow screen the chat fills the window: a way back to the list sits before the name.
    refs.back = el('button', { class: 'bt-back', type: 'button', title: 'Chats', 'aria-label': 'Back to chats', hidden: !init.back, onclick: () => ask('back').catch(() => {}) }, ic('caret-left'));
    const header = el('header', { class: 'bt-header', 'data-part': 'header' },
      el('div', { class: 'bt-id-wrap' }, refs.back, refs.id, el('div', { 'data-slot': 'header-left' })),
      el('div', { class: 'bt-actions' },
        el('div', { 'data-slot': 'header-right' }),
        refs.mute = Object.assign(iconBtn('mute', 'bell-slash', 'Muted. Unmute', 'Muted. Press to unmute', () => setMute(false), ' bt-mute'), { hidden: !state.muted }),
        refs.video = Object.assign(iconBtn('call', 'video-camera', `Video call ${name}`, `Video call ${name}`, counted('chat.video', () => beetle.call('video').catch((e) => toast(e.message))), ' bt-call bt-video-call'), { hidden: !state.video }),
        iconBtn('call', 'phone', `Call ${name}`, `Call ${name}`, counted('chat.call', () => beetle.call().catch((e) => toast(e.message))), ' bt-call'),
        // Everything else about the chat is in here: finding things in it, its model, muting, settings.
        refs.more = el('button', { 'data-count': 'chat.more', class: 'bt-btn icon bt-more', type: 'button', 'data-part': 'menu', title: 'More', 'aria-label': 'More', 'aria-haspopup': 'menu', onclick: (e) => chatMenu(e.currentTarget) }, ic('dots-three')),
        refs.sideBtn = el('button', { 'data-count': 'chat.side', class: 'bt-btn icon bt-side-btn', type: 'button', hidden: true, onclick: () => toggleSide() }, ic('sidebar-simple'))));

    // The conversation, and what floats over it.
    refs.thread = el('div', { class: 'bt-thread', role: 'log', 'aria-label': 'Messages', 'aria-relevant': 'additions' });
    refs.actReply = el('button', { 'data-count': 'message.reply', type: 'button', class: 'bt-act', title: 'Reply', 'aria-label': 'Reply', onclick: () => { const e = actsEntry(); hideActs(); if (e) startReply(e); } }, ic('arrow-bend-up-left'));
    // Copy is in the menu ("More"); the button here is the reactions, one press away.
    refs.actReact = el('button', { 'data-count': 'message.react', type: 'button', class: 'bt-act', title: 'React', 'aria-label': 'React', 'aria-haspopup': 'menu', onclick: (ev) => {
      const row = actsRow;
      if (!row) return;
      reactMenu(row, ev.currentTarget);
    } }, ic('smiley'));
    refs.actMore = el('button', { 'data-count': 'message.more', type: 'button', class: 'bt-act', title: 'More', 'aria-label': 'More', 'aria-haspopup': 'menu', onclick: (ev) => {
      const row = actsRow;
      if (!row) return;
      messageMenu(row, ev.currentTarget);
    } }, ic('dots-three'));
    refs.acts = el('div', { class: 'bt-acts', role: 'toolbar', 'aria-label': 'Message', hidden: true }, refs.actReact, refs.actReply, refs.actMore);
    refs.messages = el('div', { class: 'bt-messages', 'data-part': 'messages' }, refs.thread, refs.acts);
    refs.newPill = el('button', { 'data-count': 'chat.latest', class: 'bt-new', type: 'button', hidden: true, onclick: () => toBottom(true) }, ic('arrow-down'), el('span', {}, 'New message'));
    refs.jump = el('button', { 'data-count': 'chat.latest', class: 'bt-jump', type: 'button', hidden: true, title: 'Latest messages', 'aria-label': 'Go to the latest messages', onclick: () => toBottom(true) }, ic('arrow-down'));
    refs.sr = el('div', { class: 'bt-sr', role: 'status' });
    refs.receipt = el('div', { class: 'bt-receipt' });

    // The composer, the way iMessage has it: a field that grows, one button with everything that can
    // be added to a message, and the microphone.
    refs.input = el('textarea', { rows: '1', placeholder: `Message ${name}`, 'aria-label': `Message ${name}`, enterkeyhint: 'send' });
    refs.attach = tool('attach', 'plus', 'Attach', (e) => (pop && pop.kind !== 'suggest' ? closePop() : addMenu(e.currentTarget)), { 'data-count': 'composer.attach', 'data-pop': 'add', 'aria-haspopup': 'menu' });
    refs.mic = el('button', { 'data-count': 'composer.voice', class: 'bt-tool bt-mic', type: 'button', 'data-part': 'voice', title: 'Voice note', 'aria-label': 'Record a voice note', onclick: () => startVoice() }, ic('microphone'));
    refs.send = el('button', { 'data-count': 'composer.send', class: 'bt-send', type: 'submit', title: 'Send', 'aria-label': 'Send' }, ic('arrow-up', true));
    refs.file = el('input', { type: 'file', multiple: true, hidden: true, tabindex: '-1', onchange: () => { addFiles(refs.file.files); refs.file.value = ''; } });
    refs.tray = el('div', { class: 'bt-tray', hidden: true });
    // Emoji, GIFs and stickers, in sight at the field's end: the picker opens where it was left.
    refs.pick = tool('emoji', 'smiley', kindsNow().length > 1 ? 'Emoji and GIFs' : 'Emoji', () => (pop && pop.kind !== 'suggest' ? closePop() : openPicker()), { 'data-count': 'composer.emoji', 'data-pop': 'pick', 'aria-haspopup': 'dialog' });
    refs.field = el('div', { class: 'bt-field' }, refs.tray,
      el('div', { class: 'bt-input' }, refs.input, el('div', { 'data-slot': 'composer-actions' }), refs.pick));
    refs.row = el('div', { class: 'bt-row' }, el('div', { class: 'bt-side' }, refs.attach), refs.field, el('div', { class: 'bt-side end' }, refs.mic, refs.send));
    refs.recTime = el('span', { class: 'bt-rec-time' }, '0:00');
    refs.recMeter = el('div', { class: 'bt-rec-meter', 'aria-hidden': 'true' });
    refs.recSend = el('button', { 'data-count': 'composer.voice_send', class: 'bt-send', type: 'button', title: 'Send voice note', 'aria-label': 'Send voice note', onclick: () => stopVoice(true) }, ic('arrow-up', true));
    refs.rec = el('div', { class: 'bt-rec', hidden: true },
      el('button', { class: 'bt-tool', type: 'button', title: 'Discard', 'data-count': 'composer.voice_discard', 'aria-label': 'Discard voice note', onclick: () => stopVoice(false) }, ic('trash')),
      el('span', { class: 'bt-rec-dot' }), refs.recTime, refs.recMeter,
      el('button', { class: 'bt-tool', type: 'button', title: 'Stop and save as draft', 'data-count': 'composer.voice_keep', 'aria-label': 'Stop and save voice note as draft', onclick: parkVoice }, ic('stop')), refs.recSend);
    refs.form = el('form', { class: 'bt-composer', 'data-part': 'composer', onsubmit: submit }, refs.rec, refs.row, refs.file);
    refs.replyWho = el('span', { class: 'bt-replybar-who' });
    refs.replyText = el('span', { class: 'bt-replybar-text' });
    refs.replybar = el('div', { class: 'bt-replybar', hidden: true },
      el('div', { class: 'bt-replybar-body' }, refs.replyWho, refs.replyText),
      el('button', { type: 'button', class: 'bt-tool', title: 'Cancel', 'aria-label': 'Cancel', onclick: () => { if (editing) endEdit(); else cancelReply(); focusInput(); } }, ic('x')));
    // Messages picked with "Select": what can be done with them all takes the composer's place.
    const selBtn = (icon, label, run, cls = '') => el('button', { type: 'button', class: `bt-btn icon${cls}`, title: label, 'aria-label': label, onclick: run }, ic(icon));
    refs.selCount = el('span', { class: 'bt-selbar-count', 'aria-live': 'polite' });
    refs.selCopy = selBtn('copy', 'Copy', () => { const text = picked().map(copyable).filter(Boolean).join('\n\n'); endSelect(); copy(text); });
    refs.selForward = selBtn('arrow-bend-up-right', 'Forward', () => forward([...picked().map((e) => e.id)]));
    refs.selDelete = selBtn('trash', 'Delete', () => removeMessages(picked().map((e) => e.id)), ' danger');
    refs.selbar = el('div', { class: 'bt-selbar', role: 'toolbar', 'aria-label': 'Selected messages', hidden: true },
      selBtn('x', 'Cancel', () => endSelect()), refs.selCount, el('span', { class: 'bt-selbar-acts' }, refs.selCopy, refs.selForward, refs.selDelete));
    refs.alternate = el('span', { class: 'bt-replybar-text' });
    refs.conflict = el('div', { class: 'bt-notice bt-draft-choice', hidden: true, role: 'group', 'aria-label': 'Choose a draft' }, refs.alternate,
      el('button', { type: 'button', onclick: () => ask('resolveDraft', false) }, 'Keep current'),
      el('button', { type: 'button', onclick: () => ask('resolveDraft', true) }, 'Use other draft'));
    refs.notice = el('div', { class: 'bt-notice', hidden: true });
    refs.draftStatus = el('div', { class: 'bt-notice', role: 'status', hidden: true }, 'Draft hasn’t synced yet. Retrying…');
    refs.nudge = el('div', { class: 'bt-nudge', 'data-part': 'nudge', hidden: true });
    refs.request = el('div', { class: 'bt-request', role: 'group', hidden: true });
    refs.pop = el('div', { class: 'bt-pop' });
    refs.drop = el('div', { class: 'bt-drop', hidden: true }, ic('paperclip'), 'Drop to attach');
    refs.pinbar = init.threadDoc || !features.pins ? null : el('div', { class: 'bt-pins', role: 'group', 'aria-label': 'Pinned messages', hidden: true });
    refs.seek = el('div', { class: 'bt-seek', role: 'status', hidden: true }, el('span', { class: 'bt-spin' }), el('span', {}, 'Finding that message…'),
      el('button', { type: 'button', class: 'bt-tool', title: 'Stop', 'aria-label': 'Stop looking', onclick: () => seek(null) }, ic('x')));

    refs.main = el('main', { class: 'bt-main' },
      refs.pinbar,
      el('div', { 'data-slot': 'above-messages' }),
      el('div', { class: 'bt-viewport' }, refs.messages, refs.newPill, refs.jump, refs.seek, refs.sr),
      el('div', { 'data-slot': 'below-messages' }),
      el('div', { class: 'bt-compose-wrap' }, el('div', { 'data-slot': 'above-composer' }), refs.nudge, refs.request, refs.notice, refs.draftStatus, refs.conflict,
        refs.dock = el('div', { class: 'bt-dock' }, refs.replybar, refs.form), refs.selbar, el('div', { 'data-slot': 'footer' })),
      refs.drop);
    refs.app = el('div', { id: 'app', class: `bt${chatMode ? ' bt-chat' : ''}${isGroup() ? ' bt-group' : ''}` },
      el('div', { 'data-slot': 'banner' }),
      header,
      refs.body = el('div', { class: 'bt-body' }, refs.main, ...sideParts()),
      el('div', { 'data-slot': 'overlay' }));
    document.body.prepend(refs.app);

    placeStandard();

    if (init.threadDoc) {
      if (!init.keepHeader) header.remove();
      refs.view = el('iframe', { class: 'bt-view', title: `${name} messages`, srcdoc: init.threadDoc,
        sandbox: 'allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox allow-modals allow-downloads', allow: 'clipboard-write' });
      refs.main.prepend(refs.view);
      refs.thread.setAttribute('aria-label', 'Pending messages');
    } else if (init.threadOnly) {
      refs.app.classList.add('bt-thread-only');
      beetle.slot('above-composer').after(beetle.slot('composer-actions'));
      refs.form.remove();
    }
    restoreOutbox();
    for (const n of Array.isArray(init.notes) ? init.notes : []) if (n?.ref) voiceNote(null, n);   // voice notes on their way when this chat was drawn again
    restoreDraft();
    refs.input.addEventListener('input', onInput);
    refs.input.addEventListener('keydown', onKey);
    refs.input.addEventListener('click', () => suggest());
    refs.input.addEventListener('blur', () => typingStop());
    refs.input.addEventListener('paste', (e) => {
      const files = [...(e.clipboardData?.files || [])];
      if (files.length) { e.preventDefault(); addFiles(files); }
    });
    // Files dragged onto the chat are attached.
    let over = 0;
    const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
    refs.main.addEventListener('dragenter', (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      if (init.threadOnly) { ask('drag').catch(() => {}); return; }
      over += 1;
      refs.drop.hidden = false;
    });
    refs.main.addEventListener('dragover', (e) => { if (hasFiles(e)) { e.preventDefault(); if (refs.view) showFileDrop(); } });
    refs.main.addEventListener('dragleave', () => { over = Math.max(0, over - 1); if (!over) refs.drop.hidden = true; });
    refs.main.addEventListener('drop', (e) => { over = 0; refs.drop.hidden = true; if (hasFiles(e)) { e.preventDefault(); if (!init.threadOnly) addFiles(e.dataTransfer.files); } });
    document.addEventListener('keydown', (e) => {
      // Cmd/Ctrl+K: find a chat, as it does anywhere else in Beetle.
      if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'k') { e.preventDefault(); ask('find').catch(() => {}); return; }
    });
    document.addEventListener('click', (e) => { const name = e.target.closest?.('[data-count]')?.dataset.count; if (name) tally(name); }, true);
    // Last of all that hears it, so that what a silicon made of the chat can keep a press for itself (preventDefault).
    window.addEventListener('keydown', (e) => {
      // An input method's Esc cancels its word, and a full-screen video's ends full screen: nothing else.
      if (e.key !== 'Escape' || e.defaultPrevented || e.repeat || composing(e) || document.fullscreenElement) return;
      if (!escape()) ask('escape', false).catch(() => {});
    });

    // Reading back, and what each message offers: a pill on hover, a menu on right-click or a long press.
    refs.messages.addEventListener('scroll', onScroll, { passive: true });
    refs.messages.addEventListener('pointermove', onHover, { passive: true });
    refs.messages.addEventListener('pointerleave', hideActs);
    refs.thread.addEventListener('contextmenu', onContext);
    refs.thread.addEventListener('pointerdown', onPress);
    refs.thread.addEventListener('pointermove', onPressMove, { passive: true });
    for (const t of ['pointerup', 'pointercancel']) refs.thread.addEventListener(t, endPress);
    refs.thread.addEventListener('click', (e) => {
      if (Date.now() - pressedAt < 700) { e.preventDefault(); e.stopPropagation(); return; }
      if (!sel.size) return;
      // While messages are being picked a press on one picks it, and opens nothing in it.
      e.preventDefault();
      e.stopPropagation();
      const entry = entryById(e.target.closest?.('.bt-msg[data-id]:not(.live):not(.typing)')?.dataset.id);
      if (selectable(entry)) togglePick(entry.id);
    }, true);
    refs.thread.addEventListener('copy', onCopy);
    // Also hold the reading position through late changes like link cards, fonts and width changes.
    if ('ResizeObserver' in window) {
      const keep = new ResizeObserver(() => { keepPosition(); pop?.held.place(); });
      keep.observe(refs.thread);
      keep.observe(refs.messages);
    }

    for (const p of custom.hidden || []) for (const n of document.querySelectorAll(`[data-part="${p}"]`)) n.hidden = true;
    refs.attach.hidden = !addItems().length;               // it also holds GIFs and emoji, each a part of its own
    renderAll();
    loadPins();
    loadFolk();
    grow();
    toBottom(false);
    focusInput({ preventScroll: true });
  }

  // The field grows with what is typed, up to eight lines. Browsers that size it from its
  // content (field-sizing) need nothing here.
  const sizesItself = !!window.CSS?.supports?.('field-sizing', 'content');
  function grow() {
    if (!refs.input || sizesItself) return;
    refs.input.style.height = 'auto';
    refs.input.style.height = `${Math.min(refs.input.scrollHeight, 176)}px`;
  }

  // Blocks the silicon added. Scripts inside them are re-made so they run.
  // Before any block in the same place. Again when only this part of the interface changed.
  function placeStandard() {
    if (!std) return;
    const put = (slot, nodes) => { const n = beetle.slot(slot); if (!n) return; for (const old of n.querySelectorAll(':scope > .bt-std, :scope > .bt-panel')) old.remove(); n.prepend(...nodes); };
    put('header-right', std.buttons('header', stdAct));
    if (init.threadOnly) return;
    put('composer-actions', std.buttons('composer', stdAct));
    put('banner', std.banners());
    put('sidebar', std.columns());
    syncSide();
  }

  // ---------- the column beside the messages ----------
  // What a silicon puts there, panels of the standard part or blocks of its own HTML, can be made wider and
  // narrower, and put away and brought back. Beetle keeps how it was left, for this chat on this device
  // (tabhost.js). A silicon can say no to either (`resize: false`, `toggle: false`): the column then stays as
  // it is when everything in it says so.
  const SIDE = { min: 220, max: 640, step: 16, messages: 360 };      // messages: the room they always keep
  const sideOf = init.threadOnly ? 'blocks' : 'panels';                // a chat drawn as two frames has a column in each
  const sideKept = { open: init.side?.[sideOf]?.open !== false, width: Number(init.side?.[sideOf]?.width) || 0 };     // 0: as wide as it is made
  const sideMay = (what) => {
    const all = [...(init.threadOnly || !std ? [] : std.sides()), ...(custom.blocks || []).filter((b) => b.slot === 'sidebar')];
    return !all.length || all.some((x) => x[what] !== false);
  };
  const sideThere = () => !!refs.side?.isConnected && getComputedStyle(refs.side).display !== 'none';     // something is in it, and there is room for it
  const sideMost = () => Math.max(SIDE.min, Math.min(SIDE.max, refs.body.clientWidth - SIDE.messages));
  const keepSide = () => ask('side', sideOf, { ...sideKept }).catch(() => {});
  function sideParts() {
    refs.side = el('aside', { class: 'bt-sidebar', 'data-slot': 'sidebar' });
    const grip = el('div', { class: 'bt-side-grip', role: 'separator', tabindex: '0', hidden: true, 'aria-label': 'Resize side panel', 'aria-orientation': 'vertical', 'aria-valuemin': SIDE.min, title: 'Drag to resize · Double-click to reset' });
    // Where the top bar is hidden, or is not in this frame, the way back is on the edge itself.
    refs.sideTab = el('button', { class: 'bt-side-tab', type: 'button', hidden: true, onclick: () => toggleSide() }, ic('caret-right'));
    refs.sideGrip = grip;
    grip.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || !e.isPrimary) return;
      e.preventDefault();
      const end = e.clientX + refs.side.offsetWidth;
      const was = sideKept.width;
      grip.setPointerCapture(e.pointerId);
      refs.body.classList.add('sizing');
      grip.onpointermove = (ev) => {
        if (ev.pointerId !== e.pointerId) return;
        const wanted = end - ev.clientX;
        sideKept.open = !(wanted < SIDE.min / 2 && sideMay('toggle'));      // dragged to the edge it is put away
        sideKept.width = sideKept.open ? Math.round(Math.max(SIDE.min, Math.min(sideMost(), wanted))) : was;      // brought back, it is as wide as before
        syncSide();
      };
    });
    grip.addEventListener('lostpointercapture', () => { grip.onpointermove = null; refs.body.classList.remove('sizing'); syncSide(); keepSide(); });
    grip.addEventListener('dblclick', () => { sideKept.width = 0; syncSide(); keepSide(); });
    grip.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && sideMay('toggle')) { e.preventDefault(); toggleSide(); return; }
      const now = refs.side.offsetWidth;
      const to = { ArrowLeft: now + SIDE.step, ArrowRight: now - SIDE.step, Home: SIDE.min, End: sideMost() }[e.key];
      if (to == null) return;
      e.preventDefault();
      sideKept.width = Math.max(SIDE.min, Math.min(sideMost(), to));
      syncSide();
      keepSide();
    });
    // A silicon's own script fills it or empties it, and the window gets wider or narrower.
    new MutationObserver(syncSide).observe(refs.side, { childList: true });
    if ('ResizeObserver' in window) requestAnimationFrame(() => new ResizeObserver(syncSide).observe(refs.body));
    return [grip, refs.sideTab, refs.side];
  }
  function syncSide() {
    const { side, sideGrip: grip, sideTab: tab, sideBtn: btn, body } = refs;
    if (!side || !body?.isConnected) return;
    const there = sideThere();
    const sizes = sideMay('resize');
    const puts = there && sideMay('toggle');
    const away = puts && !sideKept.open;
    side.style.width = sizes && sideKept.width ? `${Math.min(sideMost(), sideKept.width)}px` : '';
    side.style.marginRight = away ? `${-side.offsetWidth}px` : '';
    side.toggleAttribute('data-away', away);
    side.inert = away;
    grip.hidden = !there || !sizes || (away && !body.classList.contains('sizing'));
    if (!grip.hidden) { grip.setAttribute('aria-valuemax', sideMost()); grip.setAttribute('aria-valuenow', side.offsetWidth); }
    const words = away ? 'Show side panel' : 'Hide side panel';
    for (const b of [btn, tab]) { b.title = words; b.setAttribute('aria-label', words); b.setAttribute('aria-expanded', String(!away)); }
    btn.hidden = !puts;
    tab.hidden = !puts || btn.offsetParent !== null;
  }
  let sideMoves = 0;
  function toggleSide(open = !sideKept.open) {
    const focused = refs.sideGrip === document.activeElement || refs.side.contains(document.activeElement);
    sideKept.open = open;
    refs.side.classList.add('moving');
    clearTimeout(sideMoves);
    sideMoves = setTimeout(() => refs.side.classList.remove('moving'), 400);
    syncSide();
    keepSide();
    if (focused && !open) (refs.sideTab.hidden ? refs.sideBtn : refs.sideTab).focus({ preventScroll: true });
  }
  // A button that opens a panel of the column: it is brought into view, or the column put away when it is. Says
  // whether there is a column; without one the panel opens over the chat.
  function besideFor(id, show) {
    if (!sideThere()) return false;
    const away = refs.side.hasAttribute('data-away');
    if (away || (!show && sideMay('toggle'))) toggleSide(away);
    if (!refs.side.hasAttribute('data-away')) [...refs.side.children].find((n) => n.dataset.panel === id)?.scrollIntoView({ block: 'nearest' });
    return true;
  }

  function mountBlocks() {
    const blocks = (custom.blocks || []).slice().sort((a, b) => (a.order || 0) - (b.order || 0));
    for (const b of blocks) {
      const slot = beetle.slot(b.slot);
      if (!slot) continue;
      const box = el('section', { class: 'bt-block', 'data-block': b.id });
      try {
        box.innerHTML = b.html;
        for (const old of box.querySelectorAll('script')) {
          const s = document.createElement('script');
          for (const a of old.attributes) s.setAttribute(a.name, a.value);
          s.textContent = old.textContent;
          old.replaceWith(s);
        }
      } catch (e) { box.textContent = `This block could not be shown: ${e.message}`; }
      if (b.title) box.prepend(el('h3', { class: 'bt-block-title' }, b.title));
      slot.append(box);
    }
    syncSide();
  }

  const STATE_WORDS = { running: 'Online', starting: 'Starting', paused: 'Paused', stopped: 'Stopped', crashed: 'Stopped' };
  const canTalk = () => !state.problem && state.status.state === 'running';
  function renderStatus() {
    const st = state.status.state;
    if (refs.status) {
      // At work, whoever it is for: what it does in this chat, or the few fixed words anyone may see.
      const working = st === 'running' && !!(state.live || state.status.doing);
      refs.status.dataset.state = working ? 'working' : st;
      refs.status.querySelector('.bt-status-text').textContent = working ? (state.live ? '' : state.status.doing.say) || 'Working' : STATE_WORDS[st] || st;
      const why = st === 'crashed' ? `Stopped unexpectedly${state.status.lastError ? `: ${state.status.lastError.split('\n').pop()}` : ''}` : state.status.fake ? 'Stand-in mode: no model is connected' : '';
      if (why) refs.status.title = why; else refs.status.removeAttribute('title');
    }
    if (refs.notice) {
      const off = st !== 'running';
      refs.notice.hidden = !off && !state.problem;
      if (state.problem) {
        refs.notice.replaceChildren(el('span', {}, state.problem));
      } else if (off) {
        const who = state.silicon.name;
        refs.notice.replaceChildren(
          el('span', {}, st === 'starting' ? `${who} is starting…` : `${who} ${st === 'paused' ? 'is paused' : 'isn’t running right now'}.${guest ? '' : ' Start it, and it can answer.'}`),
          st === 'starting' || guest ? '' : el('button', { type: 'button', onclick: () => ask('action', st === 'paused' ? 'resume' : 'restart').catch((e) => toast(e.message)) }, `Start ${who}`));
      }
    }
    renderSend();
  }
  const modelNow = () => (state.model && (state.models.names || []).includes(state.model) ? state.model : state.models.default || state.models.names?.[0] || '');
  const picksModel = () => !chatMode && !hiddenPart('model') && !!state.models.names?.length;
  // The model shows in the chat's menu: one that is open is told of a change.
  function renderModel() {
    const n = menu?.dataset.kind === 'chat' ? menu.querySelector('[data-note="model"]') : null;
    if (n) n.textContent = modelNow();
  }
  // The round button at the end: send when there is something to send, stop while the silicon
  // works and there is nothing, the microphone otherwise.
  let sendMode = '';
  const setOn = (node, key, value) => { if (node && node[key] !== value) node[key] = value; };
  function renderSend() {
    if (!refs.send) return;
    const off = !canTalk();
    const has = !!refs.input.value.trim() || tray.length > 0;
    const mode = has ? 'send' : state.live && !chatMode ? 'stop' : 'mic';
    if (mode !== sendMode) {
      sendMode = mode;
      refs.form.dataset.mode = mode;
      refs.send.hidden = mode === 'mic';
      refs.mic.hidden = mode !== 'mic' || hiddenPart('voice');
      refs.send.classList.toggle('stop', mode === 'stop');
      if (mode === 'stop') refs.send.removeAttribute('data-count'); else refs.send.dataset.count = 'composer.send';
      refs.send.replaceChildren(ic(mode === 'stop' ? 'stop' : 'arrow-up', true));
      refs.send.title = mode === 'stop' ? 'Stop' : 'Send';
      refs.send.setAttribute('aria-label', refs.send.title);
    }
    setOn(refs.send, 'disabled', off);                   // files still uploading go with the message (deliverFiles)
    for (const b of [refs.attach, refs.mic]) setOn(b, 'disabled', off);
  }

  // ---------- menus: the model, and what can be done with a message ----------
  // A menu stays joined to what opened it: the button that opened it shows pressed, the message it is
  // about stays lit with its pill where it was (pinActs), and what a row of it opens (Info, Reactions,
  // every emoji) opens beside it as a second level (openSub) while the menu stays, that row chosen.
  // Escape, or a press on the menu, closes only the second level; a press anywhere else closes both.
  let menu = null;
  let menuHeld = null;                                   // what keeps it in the window (float.js)
  let sub = null;                                        // { node, from, held }: the second level, and the row it came from
  let shut = null;                                       // { from, at }: a second level just closed by a press on its own row
  let pin = null;                                        // { id, btn }: the message an open menu is about, and the pill's pressed button
  let opener = null;                                     // a button of the header that opened the menu (the model)
  let pinFresh = false;                                  // pinActs ran for the menu about to open
  function closeSub(focusBack = false) {
    if (!sub) return;
    const { node, from, held } = sub;
    sub = null;
    held.stop();
    node.remove();
    from.classList.remove('on');
    from.removeAttribute('aria-expanded');
    if (focusBack && from.isConnected) from.focus({ preventScroll: true });
  }
  function closeMenu() {
    closeSub();
    menuHeld?.stop();
    menuHeld = null;
    menu?.remove();
    menu = null;
    document.removeEventListener('pointerdown', outside, true);
    document.removeEventListener('wheel', rolled, true);
    opener?.setAttribute('aria-expanded', 'false');
    opener = null;
    unpinActs();
  }
  // What the menu is about goes away under it when the thread is scrolled: so does the menu. (Not when the thread moves
  // by itself, and not for what opened from the menu.)
  function rolled(e) { if (menu && !e.target.closest?.('.bt-menu, .bt-pop, .bt-picker')) closeMenu(); }
  function outside(e) {
    if (!menu || sub?.node.contains(e.target)) return;
    if (menu.contains(e.target)) {
      // On the menu itself: only the second level goes. The row it came from closes it, and does not open it again.
      if (sub) { const from = e.target.closest?.('button'); shut = from === sub.from ? { from, at: Date.now() } : null; closeSub(); }
      return;
    }
    // The pill's pressed button closes its menu; the press must not open it again.
    if (pin?.btn?.contains(e.target) || opener?.contains(e.target)) {
      const b = pin?.btn?.contains(e.target) ? pin.btn : opener;
      const eat = (ev) => { ev.stopImmediatePropagation(); ev.preventDefault(); };
      b.addEventListener('click', eat, { capture: true, once: true });
      setTimeout(() => b.removeEventListener('click', eat, true), 600);
    }
    closeMenu();
  }
  // The second level, beside the menu at the height of the row it came from: on the other side when
  // there is no room, and under or over the menu when there is room on neither (a narrow screen).
  function openSub(from, node) {
    if (!menu || !from) return false;
    if (shut && shut.from === from && Date.now() - shut.at < 500) { shut = null; return false; }
    closeSub();
    const beyond = menu;
    sub = { node, from, held: null };
    from.classList.add('on');
    from.setAttribute('aria-expanded', 'true');
    if (node.getAttribute('role') === 'menu') globalThis.beetleGlide?.(node, { items: '.bt-menu > button', skip: '.bt-react-row, .bt-menu-title' });
    sub.held = float(node, () => {
      if (!beyond.isConnected || !from.isConnected) return null;
      const m = beyond.getBoundingClientRect();
      const r = from.getBoundingClientRect();
      return { left: m.left, right: m.right, top: r.top - 5, bottom: r.bottom };
    }, { side: 'right', gap: 4, beyond });
    return true;
  }
  // The message a menu is about keeps its pill and a faint light for as long as the menu is open,
  // wherever the pointer goes; `btn` is the pill's button that opened it, shown pressed.
  function pinActs(row, btn = null) {
    unpinActs();
    if (!row?.dataset.id) return;
    pin = { id: row.dataset.id, btn: btn && !refs.acts.hidden && actsRow === row ? btn : null };
    pinFresh = true;
    row.classList.add('bt-menu-for');
    pin.btn?.classList.add('on');
    pin.btn?.setAttribute('aria-expanded', 'true');
    if (!pin.btn) hideActs(true);
  }
  function unpinActs() {
    if (!pin) return;
    const { btn } = pin;
    pin = null;
    for (const n of refs.thread?.querySelectorAll('.bt-menu-for') || []) n.classList.remove('bt-menu-for');
    btn?.classList.remove('on');
    btn?.setAttribute('aria-expanded', 'false');
    // The pill stays only if the pointer is still on its message.
    if (actsRow && !actsRow.matches(':hover') && !refs.acts.matches(':hover')) hideActs();
  }
  // The thread was drawn again under an open menu: its message is found again, or the menu closes with it.
  function repin() {
    if (!pin) return;
    const row = [...refs.thread.children].find((n) => n.dataset?.id === pin.id && !n.classList.contains('live'));
    if (!row) { closeMenu(); return; }
    row.classList.add('bt-menu-for');
    if (pin.btn) { actsRow = row; placeActs(row); }
  }
  // `at`: the button it was opened from, or the pointer ({ x, y }). `from`: a button that shows it is open.
  function openMenu(node, at, { side = 'below', align = 'start', from = null } = {}) {
    const keep = pinFresh ? pin : null;                    // a menu opened for a message pins it just before it opens
    pinFresh = false;
    if (keep) pin = null;
    closeMenu();                                           // the menu before this one, and what it had pinned
    pin = keep;
    opener = from;
    opener?.setAttribute('aria-expanded', 'true');
    menu = node;
    // One highlight glides between its rows (glide.js); the row of reactions keeps its own.
    if (menu.getAttribute('role') === 'menu') globalThis.beetleGlide?.(menu, { items: '.bt-menu > button', skip: '.bt-react-row, .bt-menu-title' });
    menuHeld = float(menu, at, { side, align, gap: at.nodeType ? 6 : 0 });
    // The reactions are one row, across; every line is a row of its own. It goes round at the ends, and letters go to the
    // line that begins with them, the same letter again to the next one.
    let face = 0;
    let typed = '';
    let typedAt = 0;
    menu.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowRight' && document.activeElement?.getAttribute('aria-haspopup') === 'true' && menu.contains(document.activeElement)) { e.preventDefault(); document.activeElement.click(); return; }
      if (e.key === 'Tab') { closeMenu(); return; }
      if (e.metaKey || e.ctrlKey || e.altKey || e.target.closest('input, textarea')) return;
      const faces = [...menu.querySelectorAll('.bt-react-row button')];
      const lines = [...menu.querySelectorAll('button:not([disabled])')].filter((b) => !faces.includes(b));
      const f = faces.indexOf(document.activeElement);
      const at = lines.indexOf(document.activeElement);
      if (f >= 0) face = f;
      let next = null;
      if (e.key === 'ArrowDown') next = f >= 0 ? lines[0] : lines[at + 1] || faces[face] || lines[0];
      else if (e.key === 'ArrowUp') next = f >= 0 || at < 0 ? lines.at(-1) : lines[at - 1] || faces[face] || lines.at(-1);
      else if (f >= 0 && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) next = faces[(f + (e.key === 'ArrowRight' ? 1 : -1) + faces.length) % faces.length];
      else if (e.key === 'Home') next = faces[0] || lines[0];
      else if (e.key === 'End') next = lines.at(-1) || faces.at(-1);
      else if (e.key.length === 1 && (e.key !== ' ' || (typed && e.timeStamp - typedAt < 1000))) {
        const letter = e.key.toLowerCase();
        typed = e.timeStamp - typedAt < 1000 ? typed + letter : letter;
        typedAt = e.timeStamp;
        const begins = (b) => b.textContent.trim().toLowerCase().startsWith(typed);
        if (!lines.some(begins)) typed = letter;
        const from = Math.max(0, typed.length === 1 ? at + 1 : at);
        next = [...lines.slice(from), ...lines.slice(0, from)].find(begins);
      } else return;
      if (next || e.key === ' ') e.preventDefault();
      next?.focus();
    });
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('wheel', rolled, { capture: true, passive: true });
  }
  // Rows of a menu: [icon, words, run(row), 'danger' or '', 'sub' (opens beside it) or 'stay', a note at its end].
  // What opens beside the menu ('sub'), or on Beetle's own page ('stay': a dialog), leaves the menu
  // on screen with this row chosen, so the way there stays in sight. Anything else closes it first.
  // Long words (a file's name) keep their beginning and their end.
  const short = (words, most = 38) => (words.length > most ? `${words.slice(0, Math.ceil(most / 2)).trimEnd()}…${words.slice(1 - Math.floor(most / 2)).trimStart()}` : words);
  const menuRows = (items) => items.filter((it, i, all) => it && !(it === 'sep' && (!i || i === all.length - 1 || all[i - 1] === 'sep'))).map((it) => (it === 'sep' ? el('hr', { role: 'separator' }) : el('button', { type: 'button', role: 'menuitem', class: it[3] || null, 'aria-haspopup': it[4] === 'sub' ? 'true' : null, ...(short(it[1]) === it[1] ? {} : { title: it[1], 'aria-label': it[1] }), onclick: (ev) => {
    const from = ev.currentTarget;
    if (it[4] === 'sub') { it[2](from); return; }
    if (it[4] !== 'stay') { closeMenu(); it[2](); return; }
    if (from.classList.contains('on')) return;
    closeSub();
    const mine = menu;
    from.classList.add('on');
    Promise.resolve(it[2]()).finally(() => { if (menu === mine) closeMenu(); });
  } }, ic(it[0]), el('span', {}, short(it[1])), it[5] ? el('small', { 'data-note': it[0] === 'brain' ? 'model' : null }, it[5]) : null, it[4] === 'sub' ? ic('caret-right') : null)));
  const say = (e) => toast(e.message);
  const lookIn = (what) => ask('lookIn', what).catch(say);
  // The chat's own menu: finding things in it first, then how it works, then the chat itself.
  function chatItems() {
    const mine = !chatMode && !guest;
    return [
      features.search ? ['magnifying-glass', 'Search', counted('chat.search', () => lookIn('search'))] : null,
      features.shared ? ['images', 'Shared files', counted('chat.shared', () => lookIn('shared'))] : null,
      features.pins && pins.list.length ? ['push-pin', 'Pinned messages', counted('chat.pinned', () => lookIn('pins'))] : null,
      'sep',
      picksModel() ? ['brain', 'Model', (from) => { const list = modelList(); if (openSub(from, list)) list.querySelector('[aria-checked="true"]')?.focus({ preventScroll: true }); }, '', 'sub', modelNow()] : null,
      mine && !hiddenPart('fresh') ? ['note-pencil', 'Start fresh', () => ask('fresh', true).catch(say)] : null,
      'sep',
      state.request ? null : state.muted ? ['bell', 'Unmute', () => setMute(false)] : ['bell-slash', 'Mute', () => setMute(true)],
      mine && features.share && !hiddenPart('share') ? ['users', 'Share', () => beetle.share().catch(say)] : null,
      mine && !hiddenPart('settings') ? ['gear-six', 'Settings', () => beetle.openSettings().catch(say)] : null,
      guest ? ['info', `About ${nameOf()}`, () => ask('who', state.silicon.id).catch(say)] : null,
      chatMode && features.chatInfo ? ['info', isGroup() ? 'Group info' : 'Chat info', () => ask('chatInfo').catch(say)] : null,
    ].filter(Boolean);
  }
  function chatMenu(anchor) {
    if (menu?.dataset.kind === 'chat') { closeMenu(); return; }
    const list = el('div', { class: 'bt-menu bt-ctx', role: 'menu', 'data-kind': 'chat', 'aria-label': 'This chat' }, menuRows(chatItems()));
    openMenu(list, anchor, { align: 'end', from: anchor });
    list.querySelector('button')?.focus({ preventScroll: true });
  }
  // What can be added to a message, from the one button beside the box.
  const openCamera = () => ask('camera').catch(say);
  const linked = (link) => {
    if (!link) return false;
    refs.input.value = `${refs.input.value.trimEnd()}${refs.input.value.trim() ? '\n' : ''}${link}`;
    typed();
    return true;
  };
  const pickBriefcase = () => ask('briefcasePick').then((link) => { if (linked(link)) focusInput(); }, say);
  // A new document or sheet opens beside the chat, ready to be named; its link waits in the box.
  const makeDoc = (kind) => ask('makeDoc', kind).then(linked, say);
  // [icon, name, what it does, colour, a few words about it]. The apps have the same, in the same order.
  function addItems() {
    const files = !hiddenPart('attach');
    return [
      files ? ['image', 'Photo or file', counted('composer.file', () => refs.file.click()), 'blue', 'From this device'] : null,
      files ? ['camera', 'Camera', counted('composer.camera', openCamera), 'coral', 'Take a photo or a video'] : null,
      files && !guest && features.briefcase !== false ? ['briefcase', 'Briefcase', counted('composer.briefcase', pickBriefcase), 'amber', 'A file you keep there'] : null,
      files && !guest && features.write ? ['file-text', 'New document', () => makeDoc('write'), 'violet', 'Written beside the chat'] : null,
      files && !guest && features.calc ? ['table', 'New sheet', () => makeDoc('calc'), 'green', 'Filled in beside the chat'] : null,
      hiddenPart('gif') || features.gifs === false ? null : ['gif', 'GIF', counted('composer.gif', () => gifPicker()), 'rose', 'Search for one'],
      hiddenPart('gif') || !features.stickers ? null : ['sticker', 'Sticker', counted('composer.sticker', () => stickerPicker()), 'orange', 'From your packs, or a new one'],
    ].filter(Boolean);
  }
  function addMenu(anchor) {
    if (menu?.dataset.kind === 'add') { closeMenu(); return; }
    const voice = refs.mic && canTalk() && !hiddenPart('voice') ? [['microphone', 'Voice note', () => startVoice(), 'blue', 'Say it instead']] : [];
    const list = el('div', { class: 'bt-menu bt-add', role: 'menu', 'data-kind': 'add', 'aria-label': 'Add to your message' }, [...addItems(), ...voice].map(([icon, name, run, tone, about]) => el('button', { type: 'button', role: 'menuitem', onclick: () => { closeMenu(); run(); } },
      el('span', { class: 'bt-add-icon', 'data-tone': tone }, ic(icon, true)), el('span', { class: 'bt-add-words' }, el('span', {}, name), el('small', {}, about)))));
    openMenu(list, anchor, { side: 'above', from: anchor });
    list.querySelector('button')?.focus({ preventScroll: true });
  }
  function modelMenu(anchor) {
    if (menu?.dataset.kind === 'model') return closeMenu();
    const list = modelList();
    openMenu(list, anchor, { align: anchor.getBoundingClientRect().left > innerWidth / 2 ? 'end' : 'start', from: anchor });
    list.querySelector('[aria-checked="true"]')?.focus({ preventScroll: true });
    return undefined;
  }
  function modelList() {
    const cur = modelNow();
    return el('div', { class: 'bt-menu', role: 'menu', 'data-kind': 'model' }, el('div', { class: 'bt-menu-title' }, 'Model for this chat'),
      state.models.names.map((n) => {
        const usable = !state.models.usable.length || state.models.usable.includes(n);
        return el('button', { type: 'button', role: 'menuitemradio', 'aria-checked': String(n === cur), disabled: !usable, title: usable ? null : 'It is not signed in to a provider that can run this. Sign it in under Settings, Models.', onclick: () => { beetle.setModel(n); closeMenu(); } },
          el('span', {}, n + (n === state.models.default ? ' · default' : '')), el('small', {}, usable ? (state.models.map[n] || []).join(', ') : 'not signed in'));
      }));
  }
  // What can be done with a message: the pill beside it offers the first two and "More", which
  // opens this, as do a right-click and a long press. What Silicon DM does (forward, edit, delete)
  // is only offered for a message it holds. In groups, the same in the apps (ChatActs.groups on the Mac, Acts.Groups on
  // Windows): what is done with the message; what else there is; what is known of it; and deleting, by itself.
  const held = (e) => !!e && !!e.code && !e.pending && features.dm !== false && !isLocal(e);
  const selectable = (e) => !!e && bubbly(e) && !e.pending;
  function messageItems(e, at) {
    const items = [];
    if (replyable(e)) items.push(['arrow-bend-up-left', 'Reply', counted('message.reply', () => startReply(e))]);
    if (copyable(e)) items.push(['copy', 'Copy', counted('message.copy', () => copy(copyable(e)))]);
    if (held(e) && features.forward && bubbly(e)) items.push(['arrow-bend-up-right', 'Forward', counted('message.forward', () => forward([e.id])), '', 'stay']);
    if (held(e) && e.role === 'user' && e.text && refs.replybar) items.push(['pencil-simple', 'Edit', counted('message.edit', () => startEdit(e))]);
    if (held(e) && features.pins && bubbly(e)) items.push(e.pinned ? ['push-pin-slash', 'Unpin', counted('message.pin', () => setPin(e, false))] : ['push-pin', 'Pin', counted('message.pin', () => setPin(e, true))]);
    if (e.pending === 'failed') items.push(['arrow-clockwise', 'Try again', counted('message.again', () => retry(e.id))], 'sep', ['trash', 'Delete', () => discard(e.id), 'danger']);
    items.push('sep');
    if (selectable(e)) items.push(['check-circle', 'Select', counted('message.select', () => togglePick(e.id))]);
    const file = e.pending ? null : e.attachments?.find((a) => downloads(a) && (['file', 'image', 'video'].includes(a.kind) || (a.kind === 'audio' && !a.voice)));
    if (file) items.push(['download-simple', `Save ${file.name || 'file'}`, () => save(file)]);
    if (packOf(e.attachments?.[0])) items.push(['sticker', 'Sticker pack', () => openPack(e.attachments[0])]);
    if (e.reactions?.length) items.push(['smiley', 'Reactions', (from) => reactionsCard(e, at, from), '', 'sub']);
    if (std && replyable(e) && !e.pending) items.push(...std.forMessage(e.id, stdAct));
    if (bubbly(e) && !e.pending) {
      items.push('sep', ['info', 'Info', counted('message.info', (from) => infoCard(e, at, from)), '', 'sub']);
      if (e.edited && held(e)) items.push(['clock-counter-clockwise', 'Earlier versions', (from) => editsCard(e, from, true), '', 'sub']);
      // All that is kept about it, as it is kept: for the few who want it.
      items.push(['code', 'Inspect', () => ask('inspect', e.id, e).catch(say)]);
    }
    const theirs = held(e) && e.role !== 'user' && bubbly(e);
    if (theirs) items.push('sep', ['flag', 'Report', () => ask('report', e.id).catch(say), '', 'stay']);
    if (held(e) && e.deletable) items.push(...(theirs ? [] : ['sep']), ['trash', 'Delete', counted('message.delete', () => removeMessages([e.id])), 'danger', 'stay']);
    return items;
  }
  // The quick reactions in a row. A tap gives that emoji, beside any given before; one already
  // given is taken back. "+" has all the rest.
  function reactRow(e) {
    const given = new Set((e.reactions || []).filter((r) => r.mine).map((r) => r.emoji));
    return el('div', { class: 'bt-react-row', role: 'group', 'aria-label': 'React' }, QUICK.map((emoji) => el('button', { type: 'button', role: 'menuitem', class: 'bt-react-pick', 'aria-pressed': String(given.has(emoji)), 'aria-label': given.has(emoji) ? `Take back ${emoji}` : `React with ${emoji}`,
      onclick: () => { closeMenu(); react(e.id, emoji, { remove: given.has(emoji) }); } }, emoji)),
      el('button', { type: 'button', role: 'menuitem', class: 'bt-react-pick more', title: 'More emoji', 'aria-label': 'More emoji', onclick: (ev) => { emojiPicker({ custom: true, beside: ev.currentTarget, onPick: (emoji, image) => { closeMenu(); closePop(); react(e.id, emoji, { image }); } }); } }, ic('plus')));
  }
  // The same row by itself, from the button beside a message. (On the side its message is on.)
  const edgeOf = (row, at) => ({ align: at.nodeType && row.classList.contains('user') ? 'end' : 'start' });
  function reactMenu(row, btn) {
    const e = entryById(row?.dataset.id);
    if (!e || sel.size || !reactable(e)) return;
    pinActs(row, btn);
    const list = el('div', { class: 'bt-menu bt-ctx bt-react-only', role: 'menu', 'data-kind': 'react' }, reactRow(e));
    openMenu(list, btn, edgeOf(row, btn));
    list.querySelector('button')?.focus({ preventScroll: true });
  }
  function messageMenu(row, at) {
    const e = entryById(row?.dataset.id);
    if (!e || sel.size) return false;
    const items = messageItems(e, at);
    if (!items.length && !reactable(e)) return false;
    pinActs(row, at.nodeType ? at : refs.actMore);                     // a right-click is "More" pressed, when the pill is on this message
    const list = el('div', { class: 'bt-menu bt-ctx', role: 'menu', 'data-kind': 'message' },
      reactable(e) ? reactRow(e) : null, menuRows(items));
    openMenu(list, at, edgeOf(row, at));
    list.querySelector('button')?.focus({ preventScroll: true });
    return true;
  }
  // A reaction: the carbon gives a message an emoji, beside any they gave before, or takes that one back.
  const reacting = new Map();                            // message id -> how many of the carbon's reactions are on their way
  async function react(id, emoji, { remove = false, image = '' } = {}) {
    // Shown at once, as it will stand; what Beetle answers takes its place, and a failure puts it back.
    const e = entryById(id);
    const before = e?.reactions ? e.reactions.map((r) => ({ ...r })) : null;
    if (e) {
      const mine = { id: state.me.id, name: 'You', me: true };
      const next = (e.reactions || []).map((r) => ({ ...r, names: [...(r.names || [])], who: r.who ? [...r.who] : undefined }));
      const at = next.findIndex((r) => r.emoji === emoji);
      if (remove && at >= 0 && next[at].mine) {
        const r = next[at];
        Object.assign(r, { mine: false, count: Math.max(0, (r.count || 1) - 1), names: r.names.filter((n) => n !== 'You'), ...(r.who ? { who: r.who.filter((w) => !w.me) } : {}) });
        if (!r.count) next.splice(at, 1);
      } else if (!remove && at >= 0 && !next[at].mine) {
        const r = next[at];
        Object.assign(r, { mine: true, count: (r.count || 0) + 1, names: [...r.names, 'You'], ...(r.who ? { who: [...r.who, mine] } : {}) });
      } else if (!remove && at < 0) next.push({ emoji, count: 1, mine: true, names: ['You'], who: [mine], ...(image ? { image } : {}) });
      setReactions(id, next);
    }
    // With several on their way, the last answer has them all: until then what is shown stays.
    reacting.set(id, (reacting.get(id) || 0) + 1);
    const last = () => { const left = reacting.get(id) - 1; if (left) reacting.set(id, left); else reacting.delete(id); return !left; };
    try {
      const got = await ask('react', id, emoji, { remove, image });
      if (last()) setReactions(id, got?.reactions);
    } catch (err) {
      last();
      if (e) setReactions(id, before);
      toast(err.message, () => react(id, emoji, { remove, image }));
    }
  }

  // ---------- pinned messages ----------
  // Pinning is for everyone in the chat. The bar at the top shows one at a time, the newest pin first:
  // a press goes to it, and the next press to the one before. With several, a list has them all.
  const pins = { list: [], at: 0, more: false, going: false, stale: false };
  function loadPins() {
    if (!refs.pinbar || pins.going) return;
    pins.going = true;
    pins.stale = false;
    ask('pins').then((got) => {
      pins.going = false;
      if (pins.stale) { loadPins(); return; }            // something was pinned or unpinned while it was read
      const now = pins.list[pins.at]?.id;
      pins.list = (got?.items || []).filter((e) => e?.id && e.pinned);
      pins.more = !!got?.older;
      pins.at = Math.max(0, pins.list.findIndex((x) => x.id === now));
      renderPins();
    }, () => { pins.going = false; });                                        // read again with the thread, when Silicon DM answers
  }
  // A message came, or changed: pinned, unpinned, or a pinned one with other words.
  function pinSeen(entry) {
    if (!refs.pinbar || !entry?.id) return;
    const had = pins.list.findIndex((x) => x.id === entry.id);
    if (had < 0 && !entry.pinned) return;
    pins.stale = true;                                   // a list on its way is older than this
    const now = pins.list[pins.at]?.id;
    if (had >= 0) pins.list.splice(had, 1);
    if (entry.pinned) pins.list.push(entry);
    pins.list.sort((a, b) => tsOf(b.pinned?.at) - tsOf(a.pinned?.at));
    pins.at = entry.pinned && had < 0 ? pins.list.indexOf(entry) : Math.max(0, pins.list.findIndex((x) => x.id === now));
    renderPins();
  }
  function renderPins() {
    if (!refs.pinbar) return;
    const n = pins.list.length;
    refs.pinbar.hidden = !n;
    if (!n) { refs.pinbar.replaceChildren(); return; }
    const e = pins.list[pins.at] || pins.list[0];
    const count = `${n}${pins.more ? '+' : ''}`;
    // One mark for each (four at most), the one on show filled: how many there are, and where you are.
    const marks = Math.min(n, 4);
    const lit = n <= 4 ? pins.at : Math.min(3, Math.floor((pins.at / n) * 4));
    const kept = refs.pinbar.contains(document.activeElement) ? document.activeElement.className : '';
    refs.pinbar.replaceChildren(
      el('button', { type: 'button', class: 'bt-pin', title: 'Go to this message', 'aria-label': `Pinned message ${pins.at + 1} of ${count}: ${snippetOf(e)}`, onclick: () => {
        pins.at = (pins.at + 1) % pins.list.length;
        renderPins();
        jumpTo(e.id);
      }, oncontextmenu: (ev) => {
        ev.preventDefault();
        openMenu(el('div', { class: 'bt-menu bt-ctx', role: 'menu', 'data-kind': 'pin' }, menuRows([['push-pin-slash', 'Unpin', counted('message.pin', () => setPin(e, false))], ['list-bullets', 'All pinned messages', () => lookIn('pins')]])), { x: ev.clientX, y: ev.clientY });
      } },
        el('span', { class: 'bt-pin-marks', 'aria-hidden': 'true' }, Array.from({ length: marks }, (_, i) => el('i', { class: i === lit ? 'on' : null }))),
        el('span', { class: 'bt-pin-words' }, el('b', {}, n > 1 ? `Pinned · ${pins.at + 1} of ${count}` : 'Pinned'), el('span', { dir: 'auto' }, snippetOf(e) || 'Message'))),
      n > 1 ? el('button', { type: 'button', class: 'bt-btn icon', title: 'All pinned messages', 'aria-label': 'All pinned messages', onclick: () => lookIn('pins') }, ic('list-bullets')) : '');
    if (kept) refs.pinbar.querySelector(`.${kept.split(' ')[0]}`)?.focus({ preventScroll: true });
  }
  // Shown at once; put back, with a way to try again, if Silicon DM could not.
  async function setPin(e, on) {
    const { id } = e;
    const before = e.pinned || null;
    const show = (pinned) => {
      const at = state.entries.findIndex((x) => x.id === id);
      const next = { ...(at >= 0 ? state.entries[at] : e), pinned };
      if (at >= 0) state.entries[at] = next;
      pinSeen(next);
      renderThread();
    };
    show(on ? { by: { id: state.me.id, name: state.me.name }, at: new Date().toISOString() } : null);
    try {
      const entry = await ask('pin', id, on);
      if (entry?.id !== id) return;
      if (entryById(id)) take(entry);
      pinSeen(entry);
      renderThread();
    } catch (err) {
      show(before);
      toast(err.message, () => setPin(entryById(id) || e, on));
    }
  }
  function setReactions(id, reactions) {
    const e = entryById(id);
    if (!e) return;
    if (reactions?.length) e.reactions = reactions; else delete e.reactions;
    sigs.delete(e);
    renderThread();
  }
  // "Reactions": who gave what, each with their face. One of the carbon's own is taken back with a click.
  function reactionsCard(e, at, from = null) {
    const rows = (e.reactions || []).flatMap((r) => (r.who?.length ? r.who : (r.names || []).map((name) => ({ id: '', name, me: name === 'You' }))).map((w) => {
      const mark = r.image && /^https:\/\//.test(r.image) ? el('img', { class: 'bt-react-img', src: r.image, alt: r.emoji }) : el('span', { class: 'bt-reactor-emoji' }, r.emoji);
      const who = el('span', { class: 'bt-reactor-name' }, w.me ? 'You' : w.name || w.id);
      const inside = [w.id ? face({ ...w, avatar: null }) : el('span', { class: 'bt-face', 'data-tone': 'gray' }, initials(w.name || '?')), who, w.me ? el('small', {}, 'Take back') : null, mark];
      return w.me ? el('button', { type: 'button', class: 'bt-reactor', onclick: () => { closeMenu(); react(e.id, r.emoji, { remove: true }); } }, inside) : el('div', { class: 'bt-reactor' }, inside);
    }));
    const card = el('div', { class: 'bt-menu bt-info bt-whos', role: 'dialog', 'aria-label': 'Reactions', tabindex: '-1' }, rows);
    if (from) { if (openSub(from, card)) card.focus({ preventScroll: true }); return; }
    openMenu(card, at);
    menu.focus({ preventScroll: true });
  }
  // "Info": when it was sent, and for one of your own whether it has arrived and been read.
  function infoCard(e, at, from = null) {
    const rows = [];
    const add = (k, v) => { if (v) rows.push(el('div', { class: 'bt-info-row' }, el('span', {}, k), el('b', {}, v))); };
    if (e.role !== 'user') add('From', whoName(e));
    add('Sent', exact(e.at));
    if (e.role === 'user') {
      add('Delivered', exact(e.delivered_at) || (e.status === 'read' || e.status === 'delivered' ? 'Yes' : 'Not yet'));
      add('Read', exact(e.read_at) || (e.status === 'read' ? 'Yes' : 'Not yet'));
    }
    if (e.edited) add('Edited', exact(e.edited_at) || 'Yes');
    const card = el('div', { class: 'bt-menu bt-info', role: 'dialog', 'aria-label': 'Message info', tabindex: '-1' }, rows);
    if (from) { if (openSub(from, card)) card.focus({ preventScroll: true }); return; }
    openMenu(card, at);
    menu.focus({ preventScroll: true });
  }

  // What an edited message said before, newest first: each with when it began to say so.
  // Beside the row of the menu it came from (`beside`), or under "Edited".
  async function editsCard(e, anchor, beside = false) {
    let versions;
    try { versions = await ask('edits', e.id); } catch (err) { toast(err.message); return; }
    if (!Array.isArray(versions) || versions.length < 2) { toast('Nothing earlier was kept.'); return; }
    const rows = versions.map((v, i) => el('div', { class: 'bt-edit-row' },
      el('small', {}, [i === versions.length - 1 ? 'Now' : i ? 'Then' : 'First', exact(v.at)].filter(Boolean).join(' · ')),
      el('div', { class: 'bt-edit-text' }, v.text || (v.attachments ? 'No words' : '')))).reverse();
    const card = el('div', { class: 'bt-menu bt-info bt-edits', role: 'dialog', 'aria-label': 'Edits', tabindex: '-1' }, rows);
    if (beside) { if (anchor.isConnected && openSub(anchor, card)) card.focus({ preventScroll: true }); return; }
    openMenu(card, anchor, { align: e.role === 'user' ? 'end' : 'start' });
    menu.focus({ preventScroll: true });
  }

  // ---------- picking several messages ----------
  const sel = new Set();                                 // entry ids
  const picked = () => state.entries.filter((e) => sel.has(e.id));
  function togglePick(id) {
    if (sel.has(id)) sel.delete(id); else sel.add(id);
    syncSel();
  }
  function endSelect() { if (sel.size) { sel.clear(); syncSel(); } }
  function syncSel() {
    if (!refs.selbar) return;                            // a silicon's own page draws its own thread
    for (const id of [...sel]) if (!selectable(entryById(id))) sel.delete(id);
    const on = sel.size > 0;
    refs.app.classList.toggle('bt-selecting', on);
    refs.selbar.hidden = !on;
    for (const row of refs.thread.querySelectorAll('.bt-msg[data-id]')) row.classList.toggle('picked', sel.has(row.dataset.id));
    if (!on) return;
    hideActs();
    closePop();
    const list = picked();
    refs.selCount.textContent = `${list.length} selected`;
    refs.selCopy.disabled = !list.some(copyable);
    refs.selForward.hidden = !features.forward;
    refs.selForward.disabled = !list.every(held);
    refs.selDelete.hidden = features.dm === false;
    refs.selDelete.disabled = !list.every((e) => held(e) && e.deletable);
  }

  // ---------- forward, delete, edit ----------
  // The chats to forward to are picked on Beetle's own page, which also says how it went.
  async function forward(ids) {
    try { if (await ask('forward', ids)) endSelect(); } catch (err) { toast(err.message, () => forward(ids)); }
  }
  // Out of the thread; a reply that quoted it says it is gone, as a thread read again would. New
  // objects, so they are drawn again.
  function dropEntry(id) {
    state.entries = state.entries.filter((x) => x.id !== id).map((x) => (x.reply?.id === id ? { ...x, reply: { ...x.reply, text: '', gone: true } } : x));
    if (state.reply?.id === id) cancelReply();
    if (editing?.id === id) endEdit();
    sel.delete(id);
  }
  // Beetle asks first, on its own page, and answers with the ones that went.
  // They leave the thread the moment the carbon says yes there ('delete.going'), and the ones that
  // could not be deleted come back where they were.
  let going = null;                                      // the thread as it was before they left
  function hideGoing(ids) {
    const set = new Set(ids);
    if (!state.entries.some((x) => set.has(x.id))) return;
    going = { was: state.entries, ids: set };
    state.entries = state.entries.filter((x) => !set.has(x.id));
    renderThread();
  }
  function backFrom(gone) {
    if (!going) return;
    const { was, ids } = going;
    going = null;
    const keep = new Set(state.entries.map((x) => x.id));
    const lost = new Set(gone);
    // What came or changed meanwhile stays as it is now; what did not go is put back in its place.
    const now = new Map(state.entries.map((x) => [x.id, x]));
    const out = was.filter((x) => (ids.has(x.id) ? !lost.has(x.id) : keep.has(x.id))).map((x) => now.get(x.id) || x);
    const had = new Set(out.map((x) => x.id));
    state.entries = [...out, ...state.entries.filter((x) => !had.has(x.id))];
  }
  async function removeMessages(ids) {
    try {
      const gone = await ask('deleteMessages', ids);
      backFrom(gone || []);
      if (!gone?.length) { renderThread(); return; }
      for (const id of gone) dropEntry(id);
      renderThread();
      syncSel();
      for (const id of gone) emit('message.gone', { id });
    } catch (err) { backFrom([]); renderThread(); toast(err.message, () => removeMessages(ids)); }
  }
  // Editing: the message's words go in the box, under a bar that says so, and Send saves them.
  // What was in the box comes back after.
  let editing = null;                                    // { id, was }
  function startEdit(e) {
    if (!refs.replybar || !held(e)) return;
    if (init.threadOnly) { ask('startEdit', e.id).catch(() => {}); return; }
    if (editing) endEdit();
    editing = { id: e.id, was: refs.input.value, reply: state.reply?.id || wantReply };
    cancelReply(true);
    refs.replyWho.textContent = 'Editing';
    refs.replyText.textContent = snippetOf(e);
    delete refs.replybar.dataset.tone;
    refs.replybar.hidden = false;
    refs.input.value = e.text;
    grow();
    renderSend();
    focusInput();
  }
  function endEdit() {
    if (!editing) return;
    const { was, reply, incoming } = editing;
    editing = null;
    refs.replybar.hidden = true;
    if (incoming !== undefined) { takeDraft(incoming, true); return; }
    refs.input.value = was;
    if (reply && !startReply(reply, true)) wantReply = reply;
    grow();
    renderSend();
  }
  async function saveEdit(text) {
    const { id } = editing;
    const e = entryById(id);
    if (!e) { endEdit(); return; }
    if (!text) { toast('Write something, or delete the message.'); return; }
    endEdit();
    focusInput();
    if (text === String(e.text || '').trim()) return;
    sendEdit(id, text);
  }
  async function sendEdit(id, text) {
    const e = entryById(id);
    if (!e) return;
    // Shown at once, and put back if it did not go.
    const before = { text: e.text, edited: e.edited };
    const show = (now) => { const at = entryById(id); if (at) { Object.assign(at, now); sigs.delete(at); renderThread(); } };
    show({ text, edited: true });
    try {
      const entry = await ask('edit', id, text);
      if (entry?.id === id) { take(entry); renderThread(); tellThread({ type: 'message', entry }); }
    } catch (err) {
      show(before);
      toast(err.message, () => sendEdit(id, text));
    }
  }

  // ---------- what opens above the composer: emoji, GIFs ----------
  let pop = null;
  function openPop(kind, node) {
    closePop();
    refs.pop.dataset.kind = kind;
    refs.pop.replaceChildren(node);
    // Over the field and under the header, never on either: a picker at the field's right end, over its button, and the
    // lists of what is typed at its left. Too tall for that, it scrolls.
    pop = { kind, held: float(refs.pop, refs.dock, { side: 'above', align: kind === 'suggest' ? 'start' : 'end', gap: 8, clear: true, inside: refs.main }) };
    document.addEventListener('pointerdown', popOutside, true);
  }
  function closePop() {
    if (!pop) return;
    pop.held.stop();
    pop = null;
    sug = null;
    for (const a of ['aria-controls', 'aria-activedescendant']) refs.input?.removeAttribute(a);
    refs.pop.remove();
    refs.pop.replaceChildren();
    document.removeEventListener('pointerdown', popOutside, true);
  }
  function popOutside(e) { if (pop && !refs.pop.contains(e.target) && !e.target.closest?.('[data-pop]') && !(pop.kind === 'suggest' && e.target === refs.input)) closePop(); }
  window.addEventListener('blur', () => { if (menu) closeMenu(); closePop(); });

  function insert(text, from = refs.input.selectionStart, to = refs.input.selectionEnd) {
    refs.input.setRangeText(text, from, to, 'end');
    typed();
  }
  function typed() {
    grow();
    keepDraft();
    typingPing();
    renderSend();
  }

  // The whole emoji list, read once: for the picker, and to turn :smile: into the emoji.
  let emojiAll = null;
  function loadEmoji() {
    emojiAll ||= ask('emojiAll').then((all) => {
      const exact = new Map();
      for (const [e, names] of all.items) for (const n of names) if (!exact.has(n)) exact.set(n, e);
      return { ...all, exact };
    }).catch((e) => { emojiAll = null; throw e; });
    return emojiAll;
  }

  // Typing ":hap" shows the emoji that fit in a row, by name and by meaning; "@" lists the people to
  // mention; "/" first in the box the commands of this chat. One list at a time, in the same pop.
  let sug = null;                                        // { type, q, start, end, items, at }
  let sugOff = '';                                       // the list closed with Esc: its kind and where it began
  let sugSeq = 0;
  const offOf = (w) => `${w.type}:${w.start}`;
  function colonWord() {
    const c = refs.input.selectionStart;
    if (c !== refs.input.selectionEnd) return null;
    // A few words too (":ship it"): Beetle's page says whether they may still be a phrase.
    const m = /(^|[\s(])(:([a-z0-9_+-]{2,32}(?: [a-z0-9_+-]+){0,3}))$/i.exec(refs.input.value.slice(0, c));
    return m ? { type: 'emoji', q: m[3], start: c - m[2].length, end: c } : null;
  }
  // "@ana" at the start, or after a space or "(": someone to mention.
  function atWord() {
    const c = refs.input.selectionStart;
    if (c !== refs.input.selectionEnd) return null;
    const m = /(^|[\s(])@([\p{L}\p{N}_.:-]{0,40})$/u.exec(refs.input.value.slice(0, c));
    return m ? { type: 'mention', q: m[2].toLowerCase(), start: c - m[2].length - 1, end: c } : null;
  }
  // "/gif cats", alone on one line: a command of this chat, and the words after it. A "/" that
  // names none is the start of a message like any other.
  function slashWord() {
    const v = refs.input.value;
    const c = refs.input.selectionStart;
    if (v[0] !== '/' || !c || c !== refs.input.selectionEnd || v.includes('\n')) return null;
    const [, name, rest] = /^\/(\S*)(\s.*)?$/s.exec(v);
    const w = { type: 'command', q: name.toLowerCase(), words: (rest || '').trim(), spaced: rest != null, start: 0, end: v.length };
    return commandsFor(w).length ? w : null;
  }
  const wordAt = () => slashWord() || atWord() || colonWord();
  async function suggest() {
    const w = wordAt();
    if (!w || offOf(w) === sugOff) { if (pop?.kind === 'suggest') closePop(); if (!w) sugOff = ''; return; }
    sugSeq += 1;
    const mine = sugSeq;
    if (w.type === 'command') { showSuggest(w, commandsFor(w)); return; }
    if (w.type === 'mention') { showSuggest(w, mentionsFor(w.q)); lookPeople(w, mine); return; }
    let items = [];
    try { items = await ask('emoji', w.q, 40, true); } catch { return; }
    const now = wordAt();
    if (mine !== sugSeq || now?.type !== 'emoji' || now.q !== w.q) return;
    showSuggest(now, items);
  }
  const LIST_LABEL = { emoji: 'Emoji', mention: 'People', command: 'Commands' };
  const keyOf = (it) => it.id || it.emoji || it.name;
  function showSuggest(w, items) {
    if (offOf(w) === sugOff) return;                     // closed with Esc while these were on their way
    if (!items.length) { if (pop?.kind === 'suggest') closePop(); return; }
    // The same list drawn again (more people found, say) keeps its place. A "/" with nothing after it
    // picks no row: Enter sends it as typed (a "?" missing its Shift) rather than call or start over.
    let at = w.type === 'command' && !w.q ? -1 : 0;
    if (sug && sug.type === w.type && sug.q === w.q && sug.at >= 0) {
      const i = items.findIndex((it) => keyOf(it) === keyOf(sug.items[sug.at]));
      at = i >= 0 ? i : Math.min(sug.at, items.length - 1);
    }
    const list = el('div', { class: 'bt-suggest', id: 'bt-suggest', role: 'listbox', 'aria-label': LIST_LABEL[w.type], 'data-of': w.type },
      items.map((it, i) => el('button', { type: 'button', role: 'option', id: `bt-suggest-${i}`, tabindex: '-1', class: 'bt-suggest-item', 'aria-selected': String(i === at), title: it.tip || (w.type === 'emoji' ? `:${it.name}:` : w.type === 'mention' && it.name ? `${it.name} · ${it.id}` : null), 'aria-label': w.type === 'emoji' ? it.name.replace(/_/g, ' ') : null, onpointerdown: (e) => e.preventDefault(), onclick: () => pick(i) },
        rowOf(w.type, it))));
    // One highlight for the list (glide.js): it rests on the row Enter picks, and the pointer's row becomes that row.
    globalThis.beetleGlide?.(list, { items: '.bt-suggest-item', axis: w.type === 'emoji' ? 'x' : 'y', follow: '.bt-suggest-item[aria-selected="true"]', onPick: (row) => { if (list.isConnected) chooseSuggest([...list.children].indexOf(row)); } });
    const shown = w.type === 'emoji' ? [list, el('div', { class: 'bt-suggest-of', 'aria-hidden': 'true' })] : [list];
    if (pop?.kind !== 'suggest') openPop('suggest', shown[0]);
    refs.pop.replaceChildren(...shown);
    sug = { ...w, items, at };
    nameSuggest();
    pop.held.place();
    if (at > 0) list.children[at].scrollIntoView({ block: 'nearest', inline: 'nearest' });
    // The field names the row Enter picks, so a screen reader follows the arrows without the focus leaving it.
    refs.input.setAttribute('aria-autocomplete', 'list');
    refs.input.setAttribute('aria-controls', 'bt-suggest');
    if (at >= 0) refs.input.setAttribute('aria-activedescendant', `bt-suggest-${at}`); else refs.input.removeAttribute('aria-activedescendant');
  }
  function rowOf(type, it) {
    if (type === 'emoji') return it.emoji;
    if (type === 'command') return [el('span', { class: 'bt-suggest-icon' }, ic(it.icon)), el('span', { class: 'bt-suggest-label' }, `/${it.name}`), el('span', { class: 'bt-suggest-hint' }, it.hint)];
    const pic = face(it);
    pic.setAttribute('aria-hidden', 'true');
    pic.removeAttribute('title');
    return [pic, el('span', { class: 'bt-suggest-label' }, it.name || it.id), el('span', { class: 'bt-suggest-name' }, it.id)];
  }
  // The emoji stand in one row, without names: that of the one Enter picks is written under it.
  function nameSuggest() {
    const line = refs.pop.querySelector('.bt-suggest-of');
    if (line) line.textContent = `:${sug.items[sug.at].name}:`;
  }
  function moveSuggest(by) {
    const count = sug.items.length;
    sug.at = sug.at < 0 ? (by > 0 ? 0 : count - 1) : (sug.at + by + count) % count;
    [...refs.pop.querySelectorAll('.bt-suggest-item')].forEach((n, i) => { n.setAttribute('aria-selected', String(i === sug.at)); if (i === sug.at) n.scrollIntoView({ block: 'nearest', inline: 'nearest' }); });
    refs.input.setAttribute('aria-activedescendant', `bt-suggest-${sug.at}`);
    nameSuggest();
  }
  // The row under the pointer becomes the row Enter picks (what is lit is what is picked), without
  // scrolling the list under the pointer.
  function chooseSuggest(i) {
    if (!sug || i < 0 || i >= sug.items.length || i === sug.at) return;
    sug.at = i;
    [...refs.pop.querySelectorAll('.bt-suggest-item')].forEach((n, k) => n.setAttribute('aria-selected', String(k === i)));
    refs.input.setAttribute('aria-activedescendant', `bt-suggest-${i}`);
    nameSuggest();
  }
  // Whether the words a list was made for are still where they were. Changed under it (by another
  // window), nothing is picked into them, and no command empties them.
  function stillThere(w) {
    const v = refs.input.value;
    if (w.type !== 'command') return v.slice(w.start, w.end).toLowerCase() === `${w.type === 'emoji' ? ':' : '@'}${w.q}`.toLowerCase();
    const m = /^\/(\S*)(\s.*)?$/s.exec(v);
    return !!m && v.length === w.end && m[1].toLowerCase() === w.q && (m[2] || '').trim() === w.words;
  }
  function pick(i) {
    const it = sug?.items[i];
    if (!it) return;
    const { type, start, words } = sug;
    let { end } = sug;
    const there = stillThere(sug);
    closePop();
    if (!there) return;
    if (type === 'command') { runCommand(it, words); return; }
    // Picked in the middle of a name: the rest of it goes too. A space already after it isn't doubled;
    // the caret goes past it, as past the one put in.
    const v = refs.input.value;
    if (type === 'mention') end += /^[\p{L}\p{N}_.:-]*/u.exec(v.slice(end))[0].length;
    const spaced = /^[^\S\r\n]/.test(v.slice(end));
    insert(`${type === 'mention' ? `@${it.id}` : it.emoji}${spaced ? '' : ' '}`, start, end);
    if (spaced) refs.input.setSelectionRange(refs.input.selectionEnd + 1, refs.input.selectionEnd + 1);
    focusInput();
  }
  // ":smile:" typed in full becomes the emoji.
  async function exactEmoji() {
    const c = refs.input.selectionStart;
    const m = /(^|[\s(])(:([a-z0-9_+-]{1,40}):)$/i.exec(refs.input.value.slice(0, c));
    if (!m) return;
    let all;
    try { all = await loadEmoji(); } catch { return; }
    const e = all.exact.get(m[3].toLowerCase());
    const start = c - m[2].length;
    if (!e || refs.input.value.slice(start, c) !== m[2]) return;
    closePop();
    insert(e, start, c);
  }
  function onInput(e) {
    typed();
    if (e.data === ':' || /:$/.test(refs.input.value.slice(0, refs.input.selectionStart))) { loadEmoji().catch(() => {}); exactEmoji(); }
    suggest();
  }
  // Esc: closes the one thing of this chat that is on top, and says whether there was one. Beetle closes what comes after:
  // what is open beside the chat, and the chat (app.js).
  function escape() {
    const over = document.querySelector('.bt-lightbox') || [...document.querySelectorAll('sx-dialog[open], dialog[open]')].at(-1);
    if (over) { if (over.close) over.close(); else over.querySelector('button:last-child').click(); } else if (voice) parkVoice();
    else if (sub) closeSub(true);                          // only the second level; the menu it came from stays
    else if (menu) closeMenu();
    else if (pop) { closePop(); focusInput(); } else if (sel.size) endSelect();
    else if (editing) endEdit();
    else if (state.reply) cancelReply();
    else if (tray.length) takeOut();
    else return false;
    return true;
  }
  // The files about to be sent, all at once, and the way back.
  function takeOut() {
    const out = [...tray];
    for (const item of out) drop(item, true);
    keepDraft();
    toast(out.length === 1 ? `${out[0].name} is taken out.` : `${out.length} files are taken out.`, () => {
      for (const item of out) { if (item.attachment) addKept(item.attachment); else if (item.file) addFiles([item.file]); else addKept({ ...item, local: item.ref }); }
      renderTray();
      keepDraft();
    }, 'Undo');
  }
  // The Enter that accepts a word of an input method (Japanese, Chinese) is not a send. Safari
  // ends the composition first, so that Enter arrives with keyCode 229 instead of isComposing.
  const composing = (e) => e.isComposing || e.keyCode === 229;
  function onKey(e) {
    if (composing(e)) return;                            // nor its arrows, Tab and Esc: they pick and cancel its words
    if (pop?.kind === 'suggest' && sug) {
      const along = sug.type === 'emoji' && !e.shiftKey && !e.altKey && !e.metaKey && !e.ctrlKey ? { ArrowRight: 1, ArrowLeft: -1 } : {};
      const by = { ArrowDown: 1, ArrowUp: -1, ...along }[e.key];
      if (by) { e.preventDefault(); moveSuggest(by); return; }
      // Shift+Tab leaves the field, as does Tab with no row picked: the list goes, and nothing is put in.
      if (e.key === 'Tab' && (e.shiftKey || sug.at < 0)) { closePop(); return; }
      if ((e.key === 'Enter' && !e.shiftKey && sug.at >= 0) || e.key === 'Tab') { e.preventDefault(); pick(sug.at); return; }
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); sugOff = offOf(sug); closePop(); return; }
    }
    if (e.key === 'Enter' && (look.enter === false ? e.metaKey || e.ctrlKey : !e.shiftKey)) { e.preventDefault(); submit(e); }
    // Up, with nothing written: the last message of yours that has words, to change.
    else if (e.key === 'ArrowUp' && !e.shiftKey && !e.altKey && !e.metaKey && !e.ctrlKey && !refs.input.value && !editing && !sel.size && !menu) {
      const last = state.entries.findLast((x) => x.role === 'user' && held(x) && x.text);
      if (last && refs.replybar) { e.preventDefault(); startEdit(last); }
    }
  }

  // ---------- who to mention: "@" ----------
  // Known here without asking: the chat's members but you, whoever spoke last first (in a silicon's
  // own chat the silicon itself), then everyone else in the carbon's contacts and chat list. Someone
  // fits when their name or id, or a word of either, begins with what was typed, accents aside.
  const plainOf = (s) => String(s || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const fits = (p, q) => [plainOf(p.name), plainOf(p.id)].some((s) => s.startsWith(q) || s.split(/[\s:._-]+/).some((part) => part.startsWith(q)));
  function mentionsFor(q) {
    const said = new Map();                              // id -> where their last message is
    state.entries.forEach((e, i) => { if (e.from?.id) said.set(e.from.id, i); });
    const here = chatMode ? state.members.filter((m) => m.id) : [state.silicon];
    const ids = new Set([state.me.id]);
    const want = plainOf(q);
    return [...here.sort((a, b) => (said.get(b.id) ?? -1) - (said.get(a.id) ?? -1)), ...folk.values()]
      .filter((p) => p.id && !ids.has(p.id) && ids.add(p.id) && fits(p, want)).slice(0, MOST);
  }
  const MOST = 60;                                       // rows in the list: it scrolls
  // From the second letter on, anyone else on Silicon DM comes after them, once each.
  const looked = new Map();                              // what was typed after "@" -> the people Beetle found for it
  let lookTimer = 0;
  function lookPeople(w, mine) {
    clearTimeout(lookTimer);
    if (w.q.length < 2 || !features.people) return;
    const show = (found) => {
      const now = wordAt();
      if (mine !== sugSeq || now?.type !== 'mention' || now.q !== w.q) return;
      const have = mentionsFor(now.q);
      const ids = new Set([state.me.id, ...have.map((p) => p.id)]);
      showSuggest(now, [...have, ...found.filter((p) => p?.id && !ids.has(p.id) && ids.add(p.id))].slice(0, MOST));
    };
    if (looked.has(w.q)) { looked.get(w.q).then(show, () => {}); return; }
    lookTimer = setTimeout(() => {
      const asked = ask('people', w.q).then((r) => (Array.isArray(r) ? r : []));
      looked.set(w.q, asked);
      if (looked.size > 40) looked.delete(looked.keys().next().value);
      asked.then(show, () => looked.delete(w.q));
    }, 150);
  }

  // ---------- commands: "/" first in the box ----------
  // Each is listed only where it works, and does what its button does. Hiding a button (`part`)
  // hides its command too. /new-session has no button left: a silicon that hid "fresh" hid that.
  // `words`: it takes what follows it, and stays listed while that could be it (a GIF search that fits
  // the search box, the start of a model's name). Sent with the list closed (Enter, the send button),
  // it runs with words only when `sure` of them: there a sentence that just begins so is a message.
  const COMMANDS = [
    { name: 'new-session', icon: 'note-pencil', hint: 'Start fresh, keep messages', tip: 'It starts over with a clear head. The messages stay here.', when: () => !chatMode && !guest, run: () => beetle.fresh().catch((e) => toast(e.message)) },
    { name: 'call', icon: 'phone', hint: 'Start a call', part: 'call', when: () => true, run: () => beetle.call().catch((e) => toast(e.message)) },
    { name: 'video', icon: 'video-camera', hint: 'Start a video call', part: 'call', when: () => !!state.video, run: () => beetle.call('video').catch((e) => toast(e.message)) },
    { name: 'stop', icon: 'stop', hint: 'Stop the reply', when: () => !chatMode && !!state.live, run: () => (state.live ? beetle.stop().catch((e) => toast(e.message)) : toast('Nothing to stop.')) },
    { name: 'model', icon: 'brain', hint: 'Change the model', words: (w) => !w || modelsBegun(w).length > 0, sure: (w) => !!modelNamed(w), when: picksModel, run: (words, done) => pickModel(words, done) },
    { name: 'sticker', icon: 'sticker', hint: 'Send a sticker', part: 'gif', when: () => !!features.stickers && canTalk(), run: () => stickerPicker() },
    { name: 'gif', icon: 'gif', hint: 'Add a GIF', part: 'gif', words: (w) => w.length <= 50, when: () => features.gifs !== false && canTalk(), run: (words, done) => gifPicker(words, done) },
    { name: 'emoji', icon: 'smiley', hint: 'Pick an emoji', part: 'emoji', when: () => true, run: () => emojiPicker() },
    { name: 'attach', icon: 'paperclip', hint: 'Attach files', part: 'attach', when: canTalk, run: () => refs.file.click() },
    { name: 'camera', icon: 'camera', hint: 'Take a photo or video', part: 'attach', when: canTalk, run: () => openCamera() },
    // A file chosen in Briefcase (beside the chat) goes in as its link, which the chat shows as a card.
    { name: 'briefcase', icon: 'briefcase', hint: 'Attach from Briefcase', part: 'attach', when: () => canTalk() && !guest && features.briefcase !== false, run: () => pickBriefcase() },
    { name: 'voice', icon: 'microphone', hint: 'Record a voice note', part: 'voice', when: canTalk, run: () => startVoice() },
    { name: 'search', icon: 'magnifying-glass', hint: 'Search this chat', when: () => !!features.search, run: () => lookIn('search') },
    { name: 'files', icon: 'images', hint: 'Files, links and audio', when: () => !!features.shared, run: () => lookIn('shared') },
    { name: 'pinned', icon: 'push-pin', hint: 'Pinned messages', when: () => !!features.pins, run: () => lookIn('pins') },
    { name: 'mute', icon: 'bell-slash', hint: 'Mute this chat', when: () => !state.muted && !state.request, run: () => setMute(true) },
    { name: 'unmute', icon: 'bell', hint: 'Unmute this chat', when: () => state.muted, run: () => setMute(false) },
    { name: 'settings', icon: 'gear-six', hint: 'Open settings', part: 'settings', when: () => !chatMode && !guest, run: () => beetle.openSettings().catch((e) => toast(e.message)) },
    { name: 'share', icon: 'users', hint: 'Share this silicon', part: 'share', when: () => !chatMode && !guest && !!features.share, run: () => beetle.share().catch((e) => toast(e.message)) },
    { name: 'info', icon: 'info', hint: 'About this chat', when: () => chatMode && !!features.chatInfo, run: () => ask('chatInfo').catch(() => {}) },
  ];
  const commands = () => COMMANDS.filter((c) => c.when() && !(c.part && hiddenPart(c.part)));
  // While its name is typed: the commands it begins, then those with a word it begins ("/ses" finds
  // /new-session). After a space: the one it names, if what follows can be its words (or none follow).
  function commandsFor(w) {
    const all = commands();
    if (w.spaced) return all.filter((c) => c.name === w.q && (c.words ? c.words(w.words) : !w.words));
    const first = all.filter((c) => c.name.startsWith(w.q));
    return [...first, ...all.filter((c) => !first.includes(c) && c.name.split('-').some((p) => p.startsWith(w.q)))];
  }
  // Its text leaves the box, then it runs. Words typed after it stay until it has done its job (`done`:
  // a GIF sent, a model picked), so one closed without it (Esc) loses nothing, nor does a refresh meanwhile.
  function runCommand(cmd, words = '') {
    sugOff = '';
    const text = refs.input.value;
    const done = () => { if (refs.input.value !== text) return; refs.input.value = ''; typed(); };
    if (!words) done();
    cmd.run(words, done);
  }
  // A whole command sent with the list closed (Enter, the send button) runs too, with words only when it
  // is sure of them, and only if Esc didn't close its list: that said the line is a message. "/stop" is
  // never a message: typed as the reply ends, it would start another.
  function command(text) {
    const off = sugOff;
    sugOff = '';                                         // a send ends the word a list was closed for: the next one may list again
    const m = /^\/(\S+)(?:[^\S\n]+([^\n]*))?$/.exec(text);
    if (!m) return false;
    const [, name, words = ''] = m;
    const cmd = commandsFor({ q: name.toLowerCase(), words, spaced: true })[0]
      || (!chatMode && !words && name.toLowerCase() === 'stop' ? COMMANDS.find((c) => c.name === 'stop') : null);
    if (!cmd || (words && (!cmd.sure?.(words) || off === offOf({ type: 'command', start: 0 })))) return false;
    closePop();
    runCommand(cmd, words);
    return true;
  }
  // "/model sonnet" switches to that model, or to the one model whose name begins so. "/model" alone,
  // or a name it can't use, opens the menu; a pick there gives the keyboard back to the box, and is done.
  const modelsBegun = (q) => (state.models.names || []).filter((n) => n.toLowerCase().startsWith(q.toLowerCase()));
  function modelNamed(words) {
    const q = words.toLowerCase();
    const begun = modelsBegun(q);
    return q ? (state.models.names || []).find((n) => n.toLowerCase() === q) || (begun.length === 1 ? begun[0] : null) : null;
  }
  function pickModel(words, done = () => {}) {
    const name = modelNamed(words);
    if (name && (!state.models.usable?.length || state.models.usable.includes(name))) { beetle.setModel(name); done(); return; }
    closeMenu();
    modelMenu(refs.more?.isConnected ? refs.more : refs.attach);
    const m = menu;
    const back = (picked) => setTimeout(() => { if (m.isConnected) return; if (picked) done(); focusInput(); });
    m?.addEventListener('click', () => back(true));
    m?.addEventListener('keydown', (e) => { if (e.key === 'Escape') back(false); });
  }

  // The three that share one picker, as far as Beetle has them and this silicon's page shows them.
  const kindsNow = () => [
    hiddenPart('emoji') ? null : ['emoji', 'Emoji', () => emojiPicker()],
    hiddenPart('gif') || features.gifs === false ? null : ['gif', 'GIFs', () => gifPicker()],
    hiddenPart('gif') || !features.stickers ? null : ['sticker', 'Stickers', () => stickerPicker()],
  ].filter(Boolean);
  let kindLast = 'emoji';                                // where the picker was left
  function openPicker() {
    const all = kindsNow();
    (all.find(([k]) => k === kindLast) || all[0])?.[2]();
  }
  function kindTabs(now) {
    kindLast = now;
    const all = kindsNow();
    return all.length < 2 ? null : el('div', { class: 'bt-kinds', role: 'tablist', 'aria-label': 'Add to your message' },
      all.map(([kind, label, open]) => el('button', { type: 'button', role: 'tab', class: 'bt-kind', 'aria-selected': String(kind === now), onclick: () => { if (kind !== now) open(); } }, label)));
  }

  // `onPick(emoji, image)`: what a pick does, in place of writing it into the message (a reaction).
  // With `custom`, the carbon's own emoji on Silicon DM come first; one of them is ":name:" and its picture.
  async function emojiPicker({ onPick = null, custom = !!features.dm, beside = null } = {}) {
    const search = el('input', { type: 'search', placeholder: 'Search emoji', 'aria-label': 'Search emoji' });
    const grid = el('div', { class: 'bt-emoji-grid' }, el('div', { class: 'bt-picker-note' }, 'Loading emoji…'));
    const picker = el('div', { class: 'bt-picker' }, onPick ? null : kindTabs('emoji'), el('div', { class: 'bt-picker-top' }, ic('magnifying-glass'), search), grid);
    // From a menu's "+" (`beside`): its second level, beside the menu. Else over the composer.
    const holder = beside ? el('div', { class: 'bt-menu bt-sub-picker', role: 'dialog', 'aria-label': 'Emoji' }, picker) : null;
    const live = () => (holder ? sub?.node === holder : pop?.kind === 'emoji');
    if (holder) { if (!openSub(beside, holder)) return; } else openPop('emoji', picker);
    search.focus();
    const pick = (e, image) => (onPick ? onPick(e, image) : insert(image ? `${e} ` : e));
    const key = (e, names) => el('button', { type: 'button', class: 'bt-emoji', title: `:${names[0]}:`, 'aria-label': names[0].replace(/_/g, ' '), onclick: () => pick(e) }, e);
    const ownKey = (x) => el('button', { type: 'button', class: 'bt-emoji', title: x.emoji, 'aria-label': x.name.replace(/_/g, ' '), onclick: () => pick(x.emoji, x.image) }, el('img', { class: 'bt-cemoji', src: x.image, alt: x.emoji, loading: 'lazy' }));
    let all;
    let own = [];
    try { [all, own] = await Promise.all([loadEmoji(), custom ? ask('customEmoji').catch(() => []) : []]); } catch { grid.replaceChildren(el('div', { class: 'bt-picker-note' }, 'The emoji could not be loaded. Close this and try again.')); return; }
    if (!live()) return;
    own =(Array.isArray(own) ? own : []).filter((x) => x?.name && /^https:\/\//.test(x.image || ''));
    const everything = () => grid.replaceChildren(
      ...(own.length ? [el('div', { class: 'bt-emoji-cat' }, 'Yours'), el('div', { class: 'bt-emoji-row' }, own.map(ownKey))] : []),
      ...all.categories.flatMap((name, c) => [el('div', { class: 'bt-emoji-cat' }, name), el('div', { class: 'bt-emoji-row' }, all.items.filter((it) => it[2] === c).map(([e, names]) => key(e, names)))]));
    let n = 0;
    let timer = null;
    const run = async () => {
      const q = search.value.trim();
      n += 1;
      const mine = n;
      if (!q) { everything(); grid.scrollTop = 0; return; }
      let items = [];
      try { items = await ask('emoji', q, 64); } catch { /* shown as nothing found */ }
      if (mine !== n) return;
      const mineToo = own.filter((x) => x.name.includes(q.toLowerCase().replace(/[^a-z0-9_]/g, '_')));
      grid.replaceChildren(items.length || mineToo.length ? el('div', { class: 'bt-emoji-row' }, mineToo.map(ownKey), items.map((it) => key(it.emoji, [it.name]))) : el('div', { class: 'bt-picker-note' }, `No emoji for “${q}”.`));
      grid.scrollTop = 0;
    };
    search.addEventListener('input', () => run());
    search.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); grid.querySelector('.bt-emoji')?.click(); } });
    everything();
  }

  // The carbon's sticker packs, one at a time. A press sends the sticker: it goes by itself, and what
  // is written or attached stays for the next message.
  let stickerPack = '';                                  // the pack last looked at
  async function stickerPicker() {
    const top = el('div', { class: 'bt-picker-top bt-packs', role: 'tablist', 'aria-label': 'Sticker packs' });
    const grid = el('div', { class: 'bt-sticker-grid' });
    const note = (text, again = null) => grid.replaceChildren(el('div', { class: 'bt-picker-note' }, text, again ? el('button', { type: 'button', class: 'bt-btn', onclick: again }, 'Try again') : null));
    const box = el('div', { class: 'bt-picker' }, kindTabs('sticker'), top, grid);
    openPop('sticker', box);
    const picture = (s) => {
      const img = el('img', { alt: s.emoji || 'Sticker', referrerpolicy: 'no-referrer', decoding: 'async', loading: 'lazy' });
      const none = () => img.replaceWith(el('span', {}, s.emoji || '?'));      // its art can't be had: what it stands for
      img.addEventListener('error', none, { once: true });
      mediaUrl(s.url).then((url) => { img.src = url; }, none);
      return img;
    };
    // Making one, and a pack's page, are Beetle's own dialogs. What they change is shown here after.
    const after = (asked) => asked.then((got) => { if (got?.pack) stickerPack = got.pack.id; if (got?.changed && canTalk()) stickerPicker(); }, (e) => toast(e.message));
    const more = (icon, label, run) => el('button', { type: 'button', class: 'bt-sticker bt-sticker-do', onclick: run }, ic(icon), el('small', {}, label));
    const fresh = () => (features.stickerPacks ? more('plus', 'New', () => after(ask('stickerNew'))) : null);
    const load = async () => {
      top.hidden = true;
      note('Loading…');
      let packs;
      try { packs = await ask('stickers'); } catch (e) { note(e.message, load); return; }
      if (!box.isConnected) return;
      if (!packs?.length) { note('No stickers yet.'); if (features.stickerPacks) grid.append(fresh()); return; }
      const show = (pack) => {
        stickerPack = pack.id;
        top.replaceChildren(...packs.map((p) => el('button', { type: 'button', role: 'tab', class: 'bt-pack', 'aria-selected': String(p === pack), title: p.name, 'aria-label': p.name, onclick: () => { show(p); top.querySelector('[aria-selected="true"]')?.focus(); } }, picture(p.stickers[0]))));
        grid.replaceChildren(...pack.stickers.map((s) => el('button', { type: 'button', class: 'bt-sticker', 'aria-label': s.emoji ? `Send sticker ${s.emoji}` : 'Send sticker', onclick: () => {
          closePop();
          deliver('', [{ sticker: { id: s.id, url: s.url, emoji: s.emoji } }], { replyTo: takeReply() }).catch((e) => toast(e.message));
          focusInput();
        } }, picture(s))), ...(features.stickerPacks ? [fresh(), more(pack.mine ? 'pencil-simple' : 'info', pack.mine ? 'Edit pack' : 'This pack', () => after(ask('stickerPack', pack.id)))] : []));
        grid.scrollTop = 0;
      };
      top.hidden = false;
      show(packs.find((p) => p.id === stickerPack) || packs[0]);
      grid.querySelector('button')?.focus({ preventScroll: true });
    };
    load();
  }
  // `words`: searched for at once ("/gif cats"). `done`: told when a GIF is sent.
  function gifPicker(words = '', done = () => {}) {
    const search = el('input', { type: 'search', placeholder: 'Search GIFs', 'aria-label': 'Search GIFs', maxlength: '50', value: words.slice(0, 50) || null });
    const grid = el('div', { class: 'bt-gif-grid' });
    const foot = el('div', { class: 'bt-picker-foot' }, 'Powered by GIPHY');
    openPop('gif', el('div', { class: 'bt-picker' }, kindTabs('gif'), el('div', { class: 'bt-picker-top' }, ic('magnifying-glass'), search), grid, foot));
    search.focus();
    search.setSelectionRange(search.value.length, search.value.length); // "/gif cats": typing goes on after "cats"
    let n = 0;
    let timer = null;
    const note = (text) => grid.replaceChildren(el('div', { class: 'bt-picker-note' }, text));
    const run = async () => {
      const q = search.value.trim();
      n += 1;
      const mine = n;
      note('Loading…');
      let items;
      try { items = await ask('gifs', q); } catch (e) { if (mine === n) { note(e.message); foot.hidden = true; } return; }
      if (mine !== n || pop?.kind !== 'gif') return;
      if (!items.length) { note(q ? `No GIFs for “${q}”.` : 'No GIFs right now.'); return; }
      // Each GIF whole, at its own shape, in two columns. One goes under the shorter column, so the
      // two end near each other however tall their GIFs are, and nothing already shown ever moves.
      // They go in the order they were found: with their shape known beforehand at once, else as
      // each loads, a slow one giving way to those after it rather than holding them up.
      const cols = [el('div', { class: 'bt-gif-col' }), el('div', { class: 'bt-gif-col' })];
      const tall = [0, 0];                                 // each column's height so far, in column widths
      const shape = items.map((g) => (g.width > 0 && g.height > 0 ? g.height / g.width : 0));
      const placed = items.map(() => false);
      const dead = items.map(() => false);
      let late = 0;
      const tiles = items.map((g, i) => {
        const img = el('img', { alt: g.title || 'GIF', referrerpolicy: 'no-referrer', decoding: 'async' });
        const tile = el('button', { type: 'button', class: 'bt-gif', title: g.title || 'GIF', onclick: () => {
          closePop();
          done();
          focusInput();
          if (tray.some((t) => t.attachment?.gif)) { toast('Send one GIF at a time.'); return; }
          if (tray.length >= 100) { toast('Up to 100 files in one message.'); return; }
          addKept({ ...shownAs({ gif: g }), gif: g });
          renderTray();
          keepDraft();
        } }, img);
        img.addEventListener('load', () => {
          if (img.naturalWidth && img.naturalHeight) shapes.set(g.url, [img.naturalWidth, img.naturalHeight]);   // the bubble it is sent in keeps its place too
          if (!shape[i]) { shape[i] = (img.naturalHeight || 1) / (img.naturalWidth || 1); settle(); }
        }, { once: true });
        img.addEventListener('error', () => { dead[i] = true; tile.remove(); settle(); }, { once: true });
        img.src = g.preview_url || g.url;
        return tile;
      });
      const place = (i) => {
        const c = tall[1] < tall[0] ? 1 : 0;
        placed[i] = true;
        tiles[i].style.aspectRatio = `1 / ${shape[i]}`;
        tall[c] += shape[i] + 0.04;                        // and the gap under it
        cols[c].append(tiles[i]);
      };
      const rest = () => { late = 0; if (mine === n) shape.forEach((r, i) => { if (r && !placed[i] && !dead[i]) place(i); }); };
      function settle() {
        if (mine !== n || pop?.kind !== 'gif') return;
        let k = 0;
        while (k < items.length && (placed[k] || dead[k] || shape[k])) { if (shape[k] && !placed[k] && !dead[k]) place(k); k += 1; }
        if (!late && shape.some((r, i) => r && !placed[i] && !dead[i])) late = setTimeout(rest, 450);
        if (dead.every(Boolean)) note('The GIFs could not be loaded.');
      }
      grid.replaceChildren(...cols);
      grid.scrollTop = 0;
      settle();
    };
    search.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(run, 320); });
    run();
  }

  // ---------- files waiting to be sent ----------
  const tray = [];                                       // { key, file, name, size, thumb, status, attachment }
  let trayKey = 0;
  function uploadItem(item) {
    Object.assign(item, { status: 'uploading', sent: 0, began: Date.now(), refused: false });
    item.done = ask('upload', item.file, { name: item.name, ref: item.ref, mime: item.mime, voice: item.voice, duration: item.duration });
    item.done.then((a) => {
      item.status = 'ready';
      item.attachment = a;
      if (item.pic && !item.thumb) mediaUrl(a.url).then((url) => { item.thumb = url; renderTray(); }, () => { item.pic = false; renderTray(); });
    }, (e) => {
      item.status = 'failed';
      // Refused (its Briefcase is full, say), it would be again: why, and a way to try once that is put
      // right. Anything else is a connection that comes back, and it goes on by itself.
      item.refused = e.status >= 400 && e.status < 500 && e.status !== 408 && e.status !== 429;
      if (!tray.includes(item) || e.quiet) return;
      if (item.refused) toast(e.message, () => { if (tray.includes(item)) { uploadItem(item); renderTray(); } });
      else if (item.file) toast('Upload paused. Beetle will retry.');
    }).finally(() => { if (tray.includes(item)) { renderTray(); keepDraft(); } });
  }
  function retryTray(alone = false) {
    for (const t of tray) if (t.status === 'failed' && !(alone && t.refused)) uploadItem(t);
    renderTray();
  }
  function addFiles(list) {
    if (!canTalk()) return;
    for (const file of [...(list || [])]) {
      if (tray.length >= 100) { toast('Up to 100 files in one message.'); break; }
      if (features.maxBytes && file.size > features.maxBytes) { toast(`${file.name} is too big. Files can be up to ${sizeOf(features.maxBytes)}.`); continue; }
      if (!file.size) { toast(`${file.name || 'That file'} is empty.`); continue; }
      const item = { key: ++trayKey, ref: nonceOf(), file, name: file.name || 'file', size: file.size, mime: file.type,
        thumb: /^image\//.test(file.type) ? URL.createObjectURL(file) : '', attachment: null };
      tray.push(item);
      uploadItem(item);
    }
    renderTray();
    keepDraft();
    focusInput();
  }
  // A file uploaded before this chat was drawn (kept with the draft): no file here, so its picture comes from Beetle.
  function addKept(a) {
    if (tray.length >= 100 || !a || typeof a !== 'object') return;
    trayKey += 1;
    const pic = a.kind === 'image' || a.kind === 'gif';
    if (a.local) {
      const item = { key: trayKey, ref: a.local, name: a.name, size: a.size, mime: a.mime, voice: a.voice, duration: a.duration, file: null, status: 'failed', attachment: null, thumb: '' };
      tray.push(item);
      if (navigator.onLine) uploadItem(item);
      return;
    }
    const item = { key: trayKey, file: null, name: a.name || 'file', size: a.size || 0, thumb: '', pic, status: 'ready', attachment: a };
    tray.push(item);
    if (pic) mediaUrl(a.url).then((u) => { if (tray.includes(item)) { item.thumb = u; renderTray(); } }, () => { item.pic = false; renderTray(); });
  }
  function drop(item, quiet = false) {
    const at = tray.indexOf(item);
    if (at >= 0) tray.splice(at, 1);
    if (item.status === 'uploading' && item.ref) ask('uploadStop', item.ref).catch(() => {});   // no use sending the rest
    if (item.thumb && item.file) URL.revokeObjectURL(item.thumb);   // a kept file's picture is the thread's too
    renderTray();
    if (!quiet) keepDraft();
  }
  // How an upload stands, in words: "2.1 of 8.4 MB · 25%", with the time left once that is worth
  // saying, and "Finishing…" between the last byte going and Beetle having put the file away.
  function uploadWords(t) {
    if (!t.sent) return 'Starting…';
    if (t.sent >= t.size) return 'Finishing…';
    const unit = t.size < 1e6 ? 1000 : 1e6;
    const n = (v) => (unit === 1000 ? String(Math.round(v / 1000)) : (v / 1e6).toFixed(t.size < 1e7 ? 1 : 0));
    const took = (Date.now() - t.began) / 1000;
    const left = took > 1.5 ? Math.round((t.size - t.sent) / (t.sent / took)) : 0;
    const time = left >= 60 ? ` · ${Math.ceil(left / 60)} min left` : left >= 5 ? ` · ${left} s left` : '';
    return `${n(t.sent)} of ${n(t.size)} ${unit === 1000 ? 'KB' : 'MB'} · ${Math.floor((t.sent / t.size) * 100)}%${time}`;
  }
  // One upload's chip, brought up to date in place: the bar, the words, the ring over a picture.
  function paintUpload(t) {
    if (!t.ui || t.status !== 'uploading') return;
    const part = t.size ? Math.min(1, t.sent / t.size) : 0;
    const words = uploadWords(t);
    if (t.ui.words) t.ui.words.textContent = words;
    if (t.ui.bar) t.ui.bar.style.width = `${(part * 100).toFixed(1)}%`;
    if (t.ui.ring) { t.ui.ring.style.setProperty('--part', String(part)); t.ui.ring.classList.toggle('done', part >= 1); t.ui.ring.firstChild.textContent = part >= 1 ? '' : `${Math.floor(part * 100)}%`; }
    t.ui.chip.title = `${t.name} · ${words}`;
    t.ui.chip.setAttribute('aria-label', `${t.name}, uploading: ${words}`);
  }
  function renderTray() {
    refs.tray.hidden = !tray.length;
    refs.tray.replaceChildren(...tray.map((t) => {
      const up = t.status === 'uploading';
      const pic = !!(t.thumb || t.pic);
      const words = el('div', { class: 'bt-chip-size' }, t.status === 'failed' ? (t.refused ? 'Not uploaded' : 'Upload paused') : up ? '' : sizeOf(t.size));
      const bar = up && !pic ? el('i', {}) : null;
      const ring = up && t.thumb ? el('span', { class: 'bt-chip-ring', role: 'progressbar' }, el('b', {})) : null;
      const chip = el('div', { class: `bt-chip ${t.status}${t.refused ? ' refused' : ''}${pic ? ' pic' : ''}`, title: t.name },
        t.thumb ? el('img', { src: t.thumb, alt: '', onload: ({ target }) => {
          if (target.naturalWidth && target.naturalHeight) t.shape = [target.naturalWidth, target.naturalHeight];
        } }) : t.pic ? null : el('span', { class: 'bt-chip-icon' }, ic('file')),
        pic ? null : el('div', { class: 'bt-chip-text' }, el('div', { class: 'bt-chip-name' }, t.name), words),
        ring,
        t.pic && !t.thumb ? el('span', { class: 'bt-spin' }) : null,
        t.status === 'failed' ? el('button', { type: 'button', class: 'bt-chip-x bt-chip-again', title: 'Try again', 'aria-label': `Upload ${t.name} again`, onclick: () => { uploadItem(t); renderTray(); } }, ic('arrow-clockwise')) : null,
        bar ? el('span', { class: 'bt-chip-bar' }, bar) : null,
        el('button', { type: 'button', class: 'bt-chip-x', title: up ? 'Stop and remove' : 'Remove', 'aria-label': `${up ? 'Stop uploading' : 'Remove'} ${t.name}`, onclick: () => drop(t) }, ic('x')));
      t.ui = up ? { chip, words: pic ? null : words, bar, ring } : null;
      paintUpload(t);
      return chip;
    }));
    renderSend();
  }

  // ---------- the draft, kept ----------
  // Beetle keeps what is typed here in the browser, so a refresh, a crash or a closed window never loses
  // it: the words, the message they answer, and the files already uploaded. It is told on every change,
  // at once (a frame on its way out may get no later turn), and only when something changed.
  let posted = '';                                       // the draft Beetle was last told of
  // A local id, never a file path or object URL, points to the copy in the parent's IndexedDB.
  const pendingFile = (t) => ({ local: t.ref, name: t.name, size: t.size, mime: t.mime,
    kind: t.voice ? 'audio' : t.mime?.startsWith('image/') ? 'image' : 'file', voice: t.voice, duration: t.duration });
  const draftOf = () => ({
    text: refs.input?.value || '',
    reply: state.reply?.id || wantReply || null,
    files: tray.map((t) => t.attachment || pendingFile(t)),
  });
  const NO_DRAFT = JSON.stringify({ text: '', reply: null, files: [] });
  function keepDraft() {
    if (!refs.input || editing) return;
    const d = draftOf();
    const sig = JSON.stringify(d);
    if (sig === posted) return;
    posted = sig;
    ask('draft', d).catch(() => {});
  }
  function sentDraft(nonce) {
    posted = NO_DRAFT;
    ask('draft', { nonce }, true).catch(() => {});
  }
  // A draft put in the composer: kept from before this chat was drawn, or changed in another window. The
  // caret goes to the end. Files this window is still uploading stay.
  function setDraft(d) {
    const text = String(d?.text || '');
    if (refs.input.value !== text) {
      refs.input.value = text;
      refs.input.setSelectionRange(text.length, text.length);
      // A list open over the old words (@, : or /) was for them: it goes, and the next word may list again.
      if (pop?.kind === 'suggest') closePop();
      sugOff = '';
    }
    const reply = d?.reply ? String(d.reply) : null;
    if (!reply) { if (state.reply || wantReply) cancelReply(true); } else if (state.reply?.id !== reply && !startReply(reply, true)) {
      cancelReply(true);
      wantReply = reply;                                 // its message isn't in the thread yet
    }
    const files = Array.isArray(d?.files) ? d.files : [];
    refs.conflict.hidden = !d?.other;
    if (d?.other) {
      const count = d.other.files?.length;
      refs.alternate.textContent = ['Other draft', d.other.text, count && `${count} file${count > 1 ? 's' : ''}`, d.other.reply && 'Reply'].filter(Boolean).join(' · ');
      refs.alternate.title = refs.alternate.textContent;
    }
    const refOf = (a) => String(a?.local || a?.ref || a?.url || '');
    const want = new Set(files.map(refOf));
    for (const t of tray.filter((x) => !want.has(refOf(x.attachment) || x.ref))) drop(t, true);
    const have = new Set(tray.map((t) => refOf(t.attachment) || t.ref));
    for (const a of files) if (refOf(a) && !have.has(refOf(a))) addKept(a);
    grow();
    refs.input.scrollTop = refs.input.scrollHeight;
    renderTray();
  }
  function restoreDraft() {
    setDraft(init.draft || {});
    posted = JSON.stringify(draftOf());
  }
  // Changed in another window, or typed in the chat this one replaced (`mine`): shown here too, unless
  // the carbon is typing in this one.
  function takeDraft(d, mine) {
    if (!refs.input || (!mine && document.hasFocus() && document.activeElement === refs.input)) return;
    if (editing) { editing.incoming = d || null; return; }
    setDraft(d || {});
    posted = JSON.stringify(draftOf());
  }

  // ---------- a message whose files are still uploading ----------
  // Send does not wait for them: the bubble is in the thread at once, each picture shown from this
  // device, and the message goes as soon as the last file is up. A file that fails leaves it not
  // delivered; Retry uploads that file again (the files are still here).
  const waits = new Map();                               // local id -> { text, items, replyTo, model }
  const localUrl = (t) => `local:${t.ref}`;
  const kindOf = (t) => (/^image\/gif$/.test(t.file?.type || '') ? 'gif' : /^image\//.test(t.file?.type || '') && t.thumb ? 'image' : 'file');
  const shownFile = (t) => t.attachment || { kind: kindOf(t), url: localUrl(t), name: t.name, size: t.size, mime: t.file?.type || '', waiting: true };
  function showFrom(t, url) {
    if (!t.thumb || !url) return;
    kept.set(url, Promise.resolve(t.thumb));
    painted.set(url, t.thumb);
    if (t.shape) shapes.set(url, t.shape);
  }
  function waitWords(id) {
    const items = waits.get(id)?.items || [];
    const size = items.reduce((n, t) => n + t.size, 0);
    const sent = items.reduce((n, t) => n + (t.attachment ? t.size : Math.min(t.size, t.sent || 0)), 0);
    return size && sent < size ? `Sending… ${Math.floor((sent / size) * 100)}%` : 'Sending…';
  }
  function deliverFiles(text, items, replyTo) {
    const nonce = nonceOf();
    const id = `local-${nonce}`;
    const target = replyTo ? entryById(replyTo) : null;
    for (const t of items) showFrom(t, t.attachment?.url || localUrl(t));
    const local = { id, role: 'user', text, at: new Date().toISOString(), steps: [], nonce, pending: 'sending', attachments: items.map(shownFile) };
    if (replyTo) local.reply = target ? quoteOf(target) : { id: replyTo, text: '', from: null, gone: false };
    box(id, { nonce, text, model: state.model, attachments: items.map((t) => t.attachment || pendingFile(t)), replyTo, at: local.at, after: state.entries.findLast((x) => !isLocal(x))?.id || null });
    sentDraft(nonce);
    waits.set(id, { text, items, replyTo, model: state.model });
    state.entries.push(local);
    quiet.delete(id);
    stick = true;
    renderThread();
    toBottom(false);
    awaitFiles(id);
  }
  async function awaitFiles(id) {
    const job = waits.get(id);
    if (!job) return;
    let atts;
    try { atts = await Promise.all(job.items.map((t) => t.attachment || t.done)); } catch (e) {
      const failed = entryById(id);
      if (!failed || !waits.has(id) || failed.pending === 'failed') return;
      failed.pending = 'failed';
      failed.problem = e.message;
      sigs.delete(failed);
      renderThread();
      if (!e.quiet) toast(e.message);
      return;
    }
    const local = entryById(id);
    if (!local || waits.get(id) !== job) return;
    waits.delete(id);
    job.items.forEach((t, i) => showFrom(t, atts[i]?.url));
    local.attachments = atts.map(shownAs);
    box(id, { nonce: local.nonce, text: job.text, model: job.model, attachments: atts, replyTo: job.replyTo, at: local.at, after: state.entries.findLast((x) => !isLocal(x))?.id || null });
    sigs.delete(local);
    renderThread();
    attempt(id).catch((e) => toast(e.message));
  }
  function retryFiles(id) {
    const job = waits.get(id);
    const local = entryById(id);
    if (!job || !local || local.pending !== 'failed') return;
    for (const t of job.items) if (!t.attachment && t.status !== 'uploading') uploadItem(t);
    local.pending = 'sending';
    delete local.problem;
    sigs.delete(local);
    renderThread();
    awaitFiles(id);
  }
  // How far along its files are, said in place beside "Sending…".
  function paintWait(ref) {
    for (const [id, job] of waits) {
      const t = job.items.find((x) => x.ref === ref);
      if (!t) continue;
      const at = refs.thread?.querySelector(`[data-up="${id}"]`);
      if (at) at.textContent = waitWords(id);
      return t;
    }
    return null;
  }

  // ---------- a voice note ----------
  let voice = null;                                      // { began, tick, busy, unsent }
  let micAsking = false;
  async function startVoice() {
    if (voice || micAsking || !canTalk()) return;
    closePop();
    micAsking = true;
    try { await ask('voice', 'start'); } catch (e) { if (!e.quiet) toast(e.message); return; } finally { micAsking = false; }
    voice = { began: Date.now(), busy: false, wave: [], tick: setInterval(() => { refs.recTime.textContent = mmss((Date.now() - voice.began) / 1000); }, 250) };
    refs.recTime.textContent = '0:00';
    refs.recMeter.replaceChildren(...Array.from({ length: 36 }, () => el('span', {})));
    refs.form.classList.add('recording');
    refs.rec.hidden = false;
    refs.recSend.disabled = false;
    refs.recSend.focus();
  }
  function endVoice() {
    clearInterval(voice?.tick);
    voice = null;
    refs.form.classList.remove('recording');
    refs.rec.classList.remove('unsent');
    refs.rec.hidden = true;
    focusInput();
  }
  function parkVoice() {
    if (!voice || voice.busy) return;
    ask('voice', 'save').catch((e) => toast(e.message));
    endVoice();
  }
  async function stopVoice(send) {
    if (!voice || voice.busy) return;
    if (!send) { ask('voice', 'cancel').catch(() => {}); endVoice(); return; }
    if (!voice.unsent && Date.now() - voice.began < 700) { parkVoice(); toast('That was too short to send.'); return; }
    // Sent: the recorder closes and the note is in the thread at once, while Beetle uploads it and
    // finds its words (voiceNote). One kept from a chat drawn before goes the old way, below.
    if (!voice.unsent && refs.thread) { const note = voice; endVoice(); voiceNote(note); return; }
    const v = voice;
    v.busy = true;
    clearInterval(v.tick);
    refs.rec.classList.remove('unsent');
    refs.recSend.disabled = true;
    refs.recTime.textContent = 'Sending…';
    let note;
    try { note = await ask('voice', v.unsent ? 'resend' : 'stop'); } catch (e) {
      // Beetle keeps a recording that did not upload: it stays here, to be sent again or thrown away.
      if (voice === v) {
        v.busy = false;
        v.unsent = true;
        refs.rec.classList.add('unsent');
        refs.recTime.textContent = NOT_YET;
        refs.recSend.disabled = false;
        if (document.hasFocus()) refs.recSend.focus();
      }
      if (!e.quiet) toast(e.message);
      return;
    }
    endVoice();
    deliver('', [note], { replyTo: takeReply() }).catch((e) => toast(e.message));
  }
  const NOT_YET = 'Not sent yet. It’s still here.';
  function voiceLevel(level) {
    if (!voice || voice.busy || voice.unsent) return;
    const bar = refs.recMeter.firstChild;
    if (!bar) return;
    voice.wave?.push(Number(level) || 0);                  // the shape of what was said, for its bubble
    bar.style.height = `${Math.round(12 + level * 88)}%`;
    refs.recMeter.append(bar);                             // the oldest bar becomes the newest
  }

  // ---------- a voice note on its way ----------
  // Its bubble is in the thread the moment Send is pressed: how long it is, the shape of what was
  // said, and "Transcribing…" while Beetle uploads it and finds its words. Then it is sent like any
  // other message. If the upload fails it stays, not delivered, and Retry uploads the same
  // recording again: Beetle's own page keeps it, under `ref`, until it is sent or deleted, and hands
  // it to a chat drawn again meanwhile (`kept`).
  const notes = new Map();                               // local id -> { ref, replyTo }
  function waveOf(levels, n = 30) {
    const out = [];
    const all = levels?.length ? levels : [0];
    for (let i = 0; i < n; i += 1) {
      const from = Math.floor((i * all.length) / n);
      const to = Math.max(from + 1, Math.floor(((i + 1) * all.length) / n));
      out.push(Math.round(Math.min(1, Math.max(0, ...all.slice(from, to))) * 100) / 100);
    }
    return out;
  }
  function voiceNote(v, kept = null) {
    const nonce = kept ? String(kept.ref) : nonceOf();
    const id = `local-${nonce}`;
    if (entryById(id) || notes.has(id)) return;
    const replyTo = kept ? kept.replyTo || null : takeReply();
    const target = replyTo ? entryById(replyTo) : null;
    const a = { kind: 'audio', voice: true, url: '', name: 'Voice note', duration: kept ? Number(kept.ms) || 0 : Date.now() - v.began, wave: kept ? (Array.isArray(kept.wave) ? kept.wave.slice(0, 60).map(Number) : []) : waveOf(v.wave), waiting: true };
    const local = { id, role: 'user', text: '', at: kept?.at || new Date().toISOString(), steps: [], nonce, pending: kept && !kept.sending && !kept.attachment ? 'failed' : 'sending', attachments: [a] };
    if (replyTo) local.reply = target ? quoteOf(target) : { id: replyTo, text: '', from: null, gone: false };
    notes.set(id, { ref: nonce, replyTo });
    state.entries.push(local);
    quiet.delete(id);
    if (kept) { if (kept.attachment) noteReady(id, kept.attachment); return; }
    stick = true;
    renderThread();
    toBottom(false);
    uploadNote(id, 'stop', { wave: a.wave, replyTo, at: local.at, model: state.model, after: state.entries.findLast((x) => !isLocal(x))?.id });
  }
  async function uploadNote(id, what, meta) {
    const job = notes.get(id);
    if (!job) return;
    let note;
    try { note = await ask('voice', what, job.ref, meta); } catch (e) {
      // Nothing was recorded, or the recording was ended elsewhere: there is nothing to keep (Beetle says why).
      if (what === 'stop' && e.quiet) { notes.delete(id); state.entries = state.entries.filter((x) => x.id !== id); renderThread(); return; }
      noteFailed(id, e.message, e.quiet);
      return;
    }
    noteReady(id, note);
  }
  function noteFailed(id, problem, quietly = false) {
    const local = entryById(id);
    if (!local || !notes.has(id)) return;
    local.pending = 'failed';
    local.problem = String(problem || '');
    sigs.delete(local);
    renderThread();
    if (!quietly && problem) toast(problem);
  }
  // Uploaded, and its words found: from here on a message like any other, sent under the same nonce.
  function noteReady(id, note) {
    const job = notes.get(id);
    const local = entryById(id);
    if (!job || !local || !note) return;
    notes.delete(id);
    local.attachments = [shownAs(note)];
    local.pending = 'sending';
    delete local.problem;
    box(id, { nonce: local.nonce, text: '', model: state.model, attachments: [note], replyTo: job.replyTo, at: local.at, after: state.entries.findLast((x) => !isLocal(x))?.id || null });
    ask('voice', 'drop', job.ref).catch(() => {});
    sigs.delete(local);
    renderThread();
    attempt(id).catch((e) => toast(e.message));
  }
  function retryNote(id) {
    const local = entryById(id);
    if (!local || local.pending !== 'failed') return;
    local.pending = 'sending';
    delete local.problem;
    sigs.delete(local);
    renderThread();
    uploadNote(id, 'resend');
  }

  // ---------- pictures, sound and files in a message ----------
  // Files this host keeps are fetched by Beetle and handed over; anything else is loaded as it is.
  const kept = new Map();
  // Pictures already drawn here, by their address: shown again at once, with no grey box first.
  const painted = new Map();                             // attachment url -> what its picture was drawn from
  const shapes = new Map();                              // dimensions already known from the picker, tray or message
  // And those that couldn't be: a message drawn again shows their tags at once.
  const unshowable = new Map();                          // attachment url -> when it last couldn't be
  function mediaUrl(url) {
    if (String(url).startsWith('local:')) return kept.get(url) || Promise.reject(new Error('That file is still uploading.'));   // shown from this device (deliverFiles)
    if (!String(url).startsWith('/api/media?')) return Promise.resolve(url);
    if (!kept.has(url)) {
      const p = ask('media', url).then((blob) => URL.createObjectURL(blob));
      p.catch(() => kept.delete(url));
      kept.set(url, p);
    }
    return kept.get(url);
  }
  const ours = (a) => String(a.url).startsWith('/api/media?');
  // A file sent as a link to Briefcase's website is shown through Beetle but opened where it lives,
  // which still works when Beetle can't show it (a file nobody turned "anyone with the link" on for).
  const linkOf = (a) => (/^https:\/\//.test(String(a.link || '')) ? a.link : '');
  const downloads = (a) => ours(a) && !linkOf(a);
  // Where something Beetle can't download opens, if anywhere: only ever an http(s) address.
  const opensAt = (a) => (downloads(a) ? null : webUrl(linkOf(a) || String(a.url || '')));
  const save = (a) => (downloads(a) ? ask('download', a.url, a.name || '').catch((e) => toast(e.message)) : opensAt(a) && window.open(opensAt(a).href, '_blank', 'noopener'));
  // What a file is, by its name or else its type: the icon its card shows, and its word when the
  // name has no extension to show.
  const FILE_TYPES = [
    ['file-pdf', 'PDF', /^pdf$/, /^application\/pdf$/],
    ['file-zip', 'Archive', /^(zip|rar|7z|tar|gz|tgz|bz2|xz)$/, /(zip|compressed|x-tar|gzip)/],
    ['file-doc', 'Document', /^(docx?|odt|rtf|pages)$/, /(msword|wordprocessingml|opendocument\.text|rtf)/],
    ['file-csv', 'CSV', /^(csv|tsv)$/, /^text\/(csv|tab-separated-values)$/],
    ['file-xls', 'Spreadsheet', /^(xlsx?|ods|numbers)$/, /(ms-excel|spreadsheetml|opendocument\.spreadsheet)/],
    ['file-ppt', 'Slides', /^(pptx?|odp|key)$/, /(ms-powerpoint|presentationml|opendocument\.presentation)/],
    ['file-md', 'Markdown', /^(md|markdown|mdx)$/, /^text\/markdown$/],
    ['file-code', 'Code', /^(js|mjs|cjs|jsx|ts|tsx|json|py|rb|go|rs|java|kt|swift|c|h|cc|cpp|cs|php|sh|zsh|yaml|yml|toml|xml|html?|css|scss|sql|ipynb|silicon)$/, /(json|javascript|typescript|x-python|x-sh|xml|html|css|yaml|toml|sql)/],
    ['file-txt', 'Text', /^(txt|log)$/, /^text\//],
    ['file-audio', 'Audio', /^(mp3|m4a|wav|ogg|oga|opus|flac|aac|weba)$/, /^audio\//],
    ['file-video', 'Video', /^(mp4|m4v|mov|webm|mkv|avi)$/, /^video\//],
    ['file-image', 'Image', /^(png|jpe?g|gif|webp|avif|heic|svg|bmp|tiff?)$/, /^image\//],
  ];
  function typeOf(a) {
    const ext = (/\.([a-z0-9]{1,8})$/i.exec(String(a.name || '')) || [])[1]?.toLowerCase() || '';
    const mime = String(a.mime || '').toLowerCase();
    const hit = (ext && FILE_TYPES.find((t) => t[2].test(ext))) || (mime && FILE_TYPES.find((t) => t[3].test(mime))) || null;
    return { icon: hit ? hit[0] : 'file', word: ext && ext.length <= 5 ? ext.toUpperCase() : hit ? hit[1] : 'File' };
  }
  // Beside a sound or a video: download it, or else open it where it lives.
  function getButton(a, cls) {
    const dl = downloads(a);
    if (!dl && !opensAt(a)) return null;
    const what = dl ? 'Download' : 'Open';
    return el('button', { type: 'button', class: cls, title: what, 'aria-label': `${what} ${a.name || ''}`.trim(), onclick: (e) => { e.stopPropagation(); save(a); } }, ic(dl ? 'download-simple' : 'arrow-square-out'));
  }
  const nodeOf = (html) => { const t = document.createElement('template'); t.innerHTML = html; return t.content.firstElementChild; };
  // Pictures load once they come within 700px of the thread's view. The thread is the root: in a
  // frame like this one, margins around the window itself are ignored.
  let near = null;
  function nearer() {
    if (near || !refs.messages || !('IntersectionObserver' in window)) return near;
    near = new IntersectionObserver((list) => {
      for (const it of list) if (it.isIntersecting) { near.unobserve(it.target); it.target.beetleLoad?.(); }
    }, { root: refs.messages, rootMargin: '700px 0px' });
    return near;
  }
  const playing = new Set();

  function lightbox(src, a) {
    const close = () => { box.remove(); document.removeEventListener('keydown', onEsc, true); };
    const onEsc = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
    const box = el('div', { class: 'bt-lightbox', role: 'dialog', 'aria-label': a.name || 'Picture', onclick: (e) => { if (e.target === box) close(); } },
      el('img', { src, alt: a.name || '' }),
      el('div', { class: 'bt-lightbox-bar' },
        el('button', { type: 'button', class: 'bt-btn', onclick: () => save(a) }, ic(downloads(a) ? 'download-simple' : 'arrow-square-out'), downloads(a) ? 'Download' : 'Open'),
        el('button', { type: 'button', class: 'bt-btn', onclick: close }, ic('x'), 'Close')));
    document.addEventListener('keydown', onEsc, true);
    document.body.append(box);
    box.querySelector('button:last-child').focus();
  }

  // Choose the frame before fetching. Learning a photo's size on load must not change the
  // frame, even if a reaction or edit redraws this message later.
  function sizeMedia(box, a) {
    if (a.width > 0 && a.height > 0) shapes.set(a.url, [a.width, a.height]);
    const known = shapes.get(a.url);
    if (!known) return;
    const [w, h] = known;
    const fit = Math.min(1, 280 / w, 320 / h);
    const width = Math.max(a.kind === 'video' ? 140 : 1, Math.round(w * fit));
    const height = Math.max(a.kind === 'video' ? 100 : 1, Math.round(h * fit));
    box.style.width = `${width}px`;
    box.style.aspectRatio = `${width} / ${height}`;
  }

  // Why a file can't be opened, as Beetle says it (server/latecomers.js): it was sent before they joined and its sender
  // is away, it was deleted, it isn't shared any more. That stands where the file would be, and a press looks again.
  const REFUSED = new Set(['file_gone', 'file_closed', 'sender_away', 'share_pending', 'not_in_chat', 'file_busy']);
  const cant = new Map();                                // attachment url -> { code, text }
  const refused = (a, e) => {
    if (REFUSED.has(e?.code)) cant.set(a.url, { code: e.code, text: e.message }); else cant.delete(a.url);
    return cant.has(a.url);
  };
  function shutNode(a, again) {
    const { code, text } = cant.get(a.url);
    const over = code === 'file_gone';
    return el(over ? 'div' : 'button', { class: 'bt-shut', type: over ? null : 'button', title: over ? null : 'Try again', onclick: over ? null : again },
      el('span', { class: 'bt-shut-ic' }, ic(over ? 'file-x' : 'lock-simple')), el('span', { class: 'bt-shut-text' }, a.name && !a.voice ? el('b', {}, a.name) : null, text));
  }
  // Keep the gallery cell even on failure. The download or link stays usable in the same
  // place, and a successful retry can replace it without shifting its neighbours.
  function missingPicture(a, many) {
    const box = el('div', { class: 'bt-att-img unshown' }, cant.has(a.url) ? shutNode(a, () => { unshowable.delete(a.url); cant.delete(a.url); swapPicture(box, imageNode(a, many)); }) : fileNode(a));
    if (!many) sizeMedia(box, a);
    return box;
  }
  function swapPicture(from, to) {
    const focused = from.contains(document.activeElement);
    from.replaceWith(to);
    if (!focused) return;
    const target = to.matches('button') ? to : to.firstElementChild;
    if (!target.matches('a[href], button, [tabindex]')) target.tabIndex = -1;
    target.focus({ preventScroll: true });
  }
  // A sticker opens the pack it came from, to add it or take it off.
  const packOf = (a) => (features.stickerPacks && a?.sticker?.pack) || '';
  const openPack = (a) => ask('stickerPack', packOf(a)).catch((e) => toast(e.message));
  // A picture opens full-size. Two or more pictures share a grid of squares.
  function imageNode(a, many) {
    const what = a.name || (a.kind === 'gif' ? 'GIF' : 'Picture');
    const had = painted.get(a.url);
    const img = el('img', { alt: '', referrerpolicy: 'no-referrer', decoding: 'async' });
    const box = el('button', { type: 'button', class: `bt-att-img${a.kind === 'gif' ? ' gif' : ''}${a.sticker ? ' sticker' : ''}${had ? '' : ' loading'}`, title: a.name || null, 'aria-label': what, onclick: () => { if (packOf(a)) openPack(a); else if (img.src) lightbox(img.src, a); } }, img);
    if (!many && !a.sticker) sizeMedia(box, a);
    const unshown = (e) => {
      refused(a, e);
      unshowable.set(a.url, Date.now());
      painted.delete(a.url);
      swapPicture(box, missingPicture(a, many));
    };
    img.addEventListener('load', () => {
      box.classList.remove('loading');
      painted.set(a.url, img.src);
      unshowable.delete(a.url);
    }, { once: true });
    img.addEventListener('error', unshown, { once: true });
    if (had) { img.src = had; return box; }
    box.beetleLoad = () => mediaUrl(a.url).then((u) => { img.src = u; }, unshown);
    const io = nearer();
    if (io) io.observe(box); else box.beetleLoad();
    return box;
  }
  // A redrawn message keeps the link until the picture is usable. Retry only near the
  // viewport, with a pause after a failure (the file may since have become accessible).
  function lookAgain(a, many) {
    const box = missingPicture(a, many);
    const watch = () => { const io = nearer(); if (io) io.observe(box); else box.beetleLoad(); };
    box.beetleLoad = () => {
      const wait = (unshowable.get(a.url) ?? 0) + 5000 - Date.now();
      if (wait > 0) { setTimeout(() => { if (box.isConnected) watch(); }, wait); return; }
      mediaUrl(a.url).then((u) => new Promise((ok, no) => { const i = new Image(); i.referrerPolicy = 'no-referrer'; i.onload = () => ok(u); i.onerror = no; i.src = u; })).then((u) => {
        unshowable.delete(a.url);
        cant.delete(a.url);
        if (!painted.has(a.url)) painted.set(a.url, u);
        if (box.isConnected) swapPicture(box, imageNode(a, many));
      }, () => { if (unshowable.has(a.url)) unshowable.set(a.url, Date.now()); });
    };
    watch();
    return box;
  }
  // A voice note is a bubble of its own: play, how far along, and how long.
  let playbackCue;
  function audioNode(a) {
    let audio = null;
    let loading = false;
    const total = () => (a.duration ? a.duration / 1000 : audio && Number.isFinite(audio.duration) ? audio.duration : 0);
    const btn = el('button', { type: 'button', class: 'bt-audio-play', 'aria-label': 'Play' }, ic('play', true));
    const fill = el('div', { class: 'bt-audio-fill' });
    // One on its way (no address yet) shows the shape of what was said instead of how far along it is.
    const wave = !a.url && a.wave?.length ? el('div', { class: 'bt-audio-wave', 'aria-hidden': 'true' }, a.wave.map((v) => { const i = el('i', {}); i.style.height = `${Math.round(14 + Math.min(1, Math.max(0, v)) * 86)}%`; return i; })) : null;
    const bar = wave || el('div', { class: 'bt-audio-bar' }, fill);
    if (!a.url) btn.disabled = true;
    const time = el('span', { class: 'bt-audio-time' }, a.duration ? mmss(a.duration / 1000) : '');
    const no = el('div', { class: 'bt-audio-no', role: 'status' });       // why it can't be played
    const paint = () => {
      const t = total();
      const cur = audio ? audio.currentTime : 0;
      const on = !!audio && !audio.paused;
      fill.style.width = t ? `${Math.min(100, (cur / t) * 100)}%` : '0';
      time.textContent = on || cur > 0 ? mmss(cur) : t ? mmss(t) : '';
      btn.replaceChildren(ic(on ? 'pause' : 'play', true));
      btn.setAttribute('aria-label', on ? 'Pause' : 'Play');
    };
    btn.addEventListener('click', async () => {
      if (loading) return;
      if (!audio) {
        loading = true;
        btn.classList.add('busy');
        try {
          audio = new Audio(await mediaUrl(a.url));
          for (const n of ['timeupdate', 'pause', 'play', 'loadedmetadata']) audio.addEventListener(n, paint);
          audio.addEventListener('ended', () => {
            audio.currentTime = 0;
            playing.delete(audio);
            paint();
            if (a.voice) voiceTone(playbackCue, false);
          });
          no.remove();
        } catch (e) {
          audio = null;
          if (refused(a, e)) { no.textContent = e.message; btn.closest('.bt-audio')?.append(no); } else toast(e.message);
          return;
        } finally { loading = false; btn.classList.remove('busy'); }
      }
      if (audio.paused) {
        if (a.voice) {
          try {
            playbackCue ||= new (window.AudioContext || window.webkitAudioContext)();
            playbackCue.resume().catch(() => {});
          } catch { /* optional feedback */ }
        }
        for (const other of playing) if (other !== audio) other.pause();
        playing.add(audio);
        audio.play().catch(() => toast(downloads(a) ? 'That could not be played here. Download it instead.' : 'That could not be played here.'));
      } else audio.pause();
    });
    bar.addEventListener('click', (e) => {
      const t = total();
      if (!audio || !t) return;
      const r = bar.getBoundingClientRect();
      audio.currentTime = Math.max(0, Math.min(t, ((e.clientX - r.left) / r.width) * t));
      paint();
    });
    const label = a.voice ? null : a.spoken ? 'Spoken reply' : a.name || 'Audio';
    return el('div', { class: `bt-bubble bt-audio${a.voice ? ' voice' : ''}` },
      el('div', { class: 'bt-audio-row' }, btn,
        el('div', { class: 'bt-audio-mid' }, label ? el('div', { class: 'bt-audio-label' }, label) : null, bar),
        time,
        a.voice || a.spoken ? null : getButton(a, 'bt-audio-save')),
      // Its words are being found: said so, quietly, where they will be.
      a.waiting && features.transcripts ? el('div', { class: 'bt-audio-said bt-audio-wait' }, el('span', { class: 'bt-audio-dots', 'aria-hidden': 'true' }, el('i', {}), el('i', {}), el('i', {})), 'Transcribing…') : null,
      // What was said: one line, opened whole with a click (and shut again).
      a.transcript ? el('div', { class: 'bt-audio-said', role: 'button', tabindex: '0', 'aria-expanded': 'false', title: 'Show all of it',
        onclick: (e) => { const open = e.currentTarget.classList.toggle('open'); e.currentTarget.setAttribute('aria-expanded', String(open)); e.currentTarget.title = open ? '' : 'Show all of it'; },
        onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.currentTarget.click(); } } }, a.transcript) : null);
  }
  // A video: a tile with a play button, its name and how long or big it is. It plays right there.
  function videoNode(a) {
    const what = a.name || 'Video';
    const go = el('button', { type: 'button', class: 'bt-att-video-go', title: `Play ${what}`, 'aria-label': `Play ${what}` }, el('span', { class: 'bt-att-video-play' }, ic('play', true)));
    const about = el('span', { class: 'bt-att-video-about' }, el('span', { class: 'bt-chip-name' }, what),
      el('span', { class: 'bt-chip-size' }, [a.duration ? mmss(a.duration / 1000) : '', sizeOf(a.size)].filter(Boolean).join(' · ') || 'Video'));
    const box = el('div', { class: 'bt-att-video' }, go, about, downloads(a) ? getButton(a, 'bt-att-get') : null);
    sizeMedia(box, a);
    go.addEventListener('click', async () => {
      go.disabled = true;
      try {
        // A download goes through Beetle's own button, and only for what Beetle keeps: not the player's menu.
        const v = el('video', { src: await mediaUrl(a.url), controls: true, controlslist: 'nodownload', autoplay: true, playsinline: true, class: 'bt-video' });
        v.addEventListener('error', () => box.replaceChildren(fileNode(a)), { once: true });
        box.classList.add('playing');
        about.remove();
        go.replaceWith(v);
      } catch (e) {
        go.disabled = false;
        if (!refused(a, e)) { toast(e.message); return; }
        box.classList.add('shut');
        box.replaceChildren(shutNode(a, () => { const next = videoNode(a); box.replaceWith(next); next.querySelector('button').click(); }));
      }
    });
    return box;
  }
  // A file Beetle can download: what it is, its name, how big, and the button that downloads it.
  // Anything else that came as a file is a link, and is drawn as one.
  function fileNode(a) {
    // Still uploading (deliverFiles): its row, with nothing to open yet.
    if (a.waiting) return el('div', { class: 'bt-file' }, el('span', { class: 'bt-chip-icon' }, ic(typeOf(a).icon)), el('span', { class: 'bt-chip-text' }, el('span', { class: 'bt-chip-name' }, a.name || 'File'), el('span', { class: 'bt-chip-size' }, [typeOf(a).word, sizeOf(a.size)].filter(Boolean).join(' · '))));
    if (!downloads(a)) return linkNode(a);
    const t = typeOf(a);
    // A press opens it inside Beetle (the viewer, beside the chat); its arrow downloads it, and so
    // does the press when Beetle has nowhere to show it.
    const opened = (e) => (e.target.closest?.('.bt-file-get') ? save(a) : ask('open', { media: a.url, name: a.name || '', mime: a.mime || '', size: a.size || 0 }).then((ok) => { if (!ok) save(a); }, () => save(a)));
    return el('button', { type: 'button', class: 'bt-file', title: `Open ${a.name || 'this file'}`, onclick: opened },
      el('span', { class: 'bt-chip-icon' }, ic(t.icon)),
      el('span', { class: 'bt-chip-text' }, el('span', { class: 'bt-chip-name' }, a.name || 'File'), el('span', { class: 'bt-chip-size' }, [t.word, sizeOf(a.size)].filter(Boolean).join(' · '))),
      el('span', { class: 'bt-file-get', title: 'Download' }, ic('download-simple')));
  }
  // What Beetle shows itself, told from the address alone: Briefcase, Write, Calc, a chat on
  // Silicon DM, or a file by its ending. The shell has the last word (it answers false).
  const opensHere = (href) => /^https:\/\/(?:briefcase|write|calc|dm)\.teamofsilicons\.com\/./i.test(href)
    || (/^https?:\/\/[^/]+\/[^?#]*\.[a-z0-9]{1,8}(?:[?#]|$)/i.test(href) && !/\.(?:html?|php|aspx?|jsp|cgi)(?:[?#]|$)/i.test(href));
  // A link's tag that Beetle can open becomes its card once the shell says what it is: its name,
  // its kind and size and whose it is. Until then, and if nothing is known, it stays the tag. `node` is one tag, or a box of them.
  const cards = new Map();                               // address -> what the shell said of it
  const cardOf = (href) => { if (!cards.has(href)) { const p = ask('card', href); p.catch(() => cards.delete(href)); cards.set(href, p); } return cards.get(href); };
  // A document or a sheet linked in the middle of a sentence says its name, not its address.
  function titled(node) {
    for (const a of node.querySelectorAll('a.bt-link:not(.big, .named)')) {
      if (!/^https:\/\/(?:write\.teamofsilicons\.com\/d|calc\.teamofsilicons\.com\/s)\/./i.test(a.href)) continue;
      cardOf(a.href).then((c) => { if (c?.title && c.how !== 'web' && !c.missing && !c.needs && !c.access) { a.classList.add('named'); a.querySelector('.bt-link-text').replaceChildren(el('span', { class: 'bt-link-label' }, printable(String(c.title)).slice(0, 80))); } }, () => {});
    }
    return node;
  }
  function carded(node) {
    for (const a of node.matches?.('a.bt-link.big') ? [node] : node.querySelectorAll('a.bt-link.big')) {
      if (!opensHere(a.href)) continue;
      cardOf(a.href).then((c) => {
        if (!c || c.how === 'web' || !c.title) return;
        a.classList.add('bt-card');
        a.replaceChildren(el('span', { class: 'bt-card-row' },
          el('span', { class: 'bt-chip-icon' }, ic(/^[a-z0-9-]{1,40}$/.test(c.icon || '') ? c.icon : 'link')),
          el('span', { class: 'bt-chip-text' }, el('span', { class: 'bt-chip-name' }, printable(String(c.title)).slice(0, 160)), el('span', { class: 'bt-chip-size' }, printable(String(c.sub || '')).slice(0, 120))),
          c.download && c.file ? cardGet(a) : null));
        if (c.kind === 'briefcase' && c.file) nearby?.observe(a);
        if (['write', 'calc'].includes(c.kind) || (c.kind === 'briefcase' && c.file)) {      // a mouse resting on it: the shell starts to load it
          let rest = 0;
          a.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') rest = setTimeout(() => ask('warm', a.href).catch(() => {}), 120); });
          a.addEventListener('pointerleave', () => clearTimeout(rest));
        }
      }, () => {});
    }
    return node;
  }
  // A file's card: its small picture where the icon is, made by the shell once the card nears the
  // screen (`preview`), and a button that downloads the file (`saveLink`) and shows how that went.
  const peeks = new Map();                               // address -> its small picture, once made
  const nearby = 'IntersectionObserver' in window ? new IntersectionObserver((list) => {
    for (const it of list) {
      if (!it.isIntersecting) continue;
      const a = it.target;
      nearby.unobserve(a);
      if (!peeks.has(a.href)) peeks.set(a.href, ask('preview', a.href).then((b) => (b instanceof Blob ? URL.createObjectURL(b) : ''), () => ''));
      peeks.get(a.href).then((src) => { const chip = a.querySelector('.bt-chip-icon'); if (src && chip) chip.replaceWith(el('img', { class: 'bt-card-peek', alt: '', src })); });
    }
  }, { rootMargin: '300px 0px' }) : null;
  function cardGet(a) {
    const b = el('span', { class: 'bt-file-get bt-card-get', role: 'button', tabindex: '0', title: 'Download', 'aria-label': 'Download' }, ic('download-simple'));
    const run = (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (b.classList.contains('busy')) return;
      b.classList.add('busy');
      const done = (icon, said) => { b.classList.remove('busy'); b.replaceChildren(ic(icon)); if (said) toast(said); setTimeout(() => b.replaceChildren(ic('download-simple')), 2200); };
      ask('saveLink', a.href).then(() => done('check'), (err) => done('warning', err?.message || 'That didn’t download.'));
    };
    b.addEventListener('click', run);
    b.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') run(e); });
    return b;
  }
  // What can't be downloaded (a page somewhere else, a Briefcase file that opens where it lives, a
  // picture whose link didn't load) is its link: the same tag as a link on its own. Its name goes
  // first when the address doesn't already end in it, and when it isn't an address of its own.
  function linkNode(a) {
    const u = opensAt(a);
    const name = String(a.name || '');
    if (!u) {
      const t = typeOf(a);
      return el('div', { class: 'bt-file dead', title: name || null }, el('span', { class: 'bt-chip-icon' }, ic(t.icon)),
        el('span', { class: 'bt-chip-text' }, el('span', { class: 'bt-chip-name' }, name || 'File'), el('span', { class: 'bt-chip-size' }, t.word)));
    }
    const end = readable(u.pathname).split('/').filter(Boolean).pop() || '';
    return carded(nodeOf(linkHtml(u, { label: name && name !== 'file' && name !== end && !isAddress(name, u) ? esc(printable(name)) : '', big: true })));
  }
  // Pictures and GIFs are shown as they are, without a bubble around them; two or more sent together
  // share a grid, including any that only show a link. Then sound and video, and
  // files: a card for what Beetle can download, a link's tag for the rest.
  // `again`: the message was drawn before (it changed since, or it is the copy of one sent from here).
  function attachmentsNode(list, again = false) {
    const pics = list.filter((a) => a.kind === 'image' || a.kind === 'gif');
    const box = part(el('div', { class: 'bt-atts', 'data-part': 'attachments' }));
    // A picture that couldn't be shown when this message was drawn before is its tag from the start,
    // with no grey box first (it tries again out of sight, see lookAgain). A new message tries again
    // at once: the link may have been turned on since, or the connection is back. Until that try
    // fails too, a message drawn again meanwhile waits for it.
    if (!again) for (const a of pics) unshowable.delete(a.url);
    const gone = (a) => again && unshowable.has(a.url) && !painted.has(a.url);
    const many = pics.length > 1;
    if (pics.length) box.append(el('div', { class: `bt-gallery${many ? ' many' : ''}` },
      pics.map((a) => (gone(a) ? lookAgain(a, many) : imageNode(a, many)))));
    for (const a of list) {
      // The viewer streams from Beetle with Range. The sandboxed chat needs a whole Blob.
      if ((a.kind === 'audio' || a.kind === 'video') && a.size > features.maxInline && downloads(a)) box.append(fileNode(a));
      else if (a.kind === 'audio') box.append(audioNode(a));
      else if (a.kind === 'video') box.append(videoNode(a));
      else if (a.kind !== 'image' && a.kind !== 'gif') box.append(fileNode(a));
    }
    return box;
  }

  // ---------- messages ----------
  function stepLine(s, cls) {
    const brief = briefOf(s);
    return el('span', { class: cls }, el('span', { class: 'bt-step-tool' }, toolOf(s)), brief ? el('span', { class: 'bt-step-dot' }, '•') : null, brief ? el('code', { class: 'bt-step-what' }, brief) : null);
  }
  function stepItem(s, active) {
    return el('li', { class: `bt-step ${s.kind || ''}${active ? ' active' : ''}${s.status === 'failed' ? ' failed' : ''}`, title: s.label || null },
      stepIcon(s),
      el('div', { class: 'bt-step-body' }, stepLine(s, 'bt-step-line'), WORDY.has(s.kind) && s.detail ? el('div', { class: 'bt-step-detail' }, s.detail) : null));
  }
  // What a silicon did in a turn, or in several: one quiet line, "Worked 12s · 5 steps", that opens to the
  // steps, or to the turns, each a line of its own that opens to its steps. Which are open is kept, so a line
  // that grows or is drawn again stays as it was left.
  const openWork = new Set();                            // ids of turns: a line is open while one of its turns is in here
  function workCard(turns, { inner = false } = {}) {
    const words = el('span', { class: 'bt-work-now' });
    const list = el(turns.length > 1 ? 'div' : 'ul', { class: 'bt-steps' });
    const head = el('button', { class: 'bt-work-head', type: 'button' }, words, el('span', { class: 'bt-chev' }, ic('caret-right')));
    const card = el('div', { class: 'bt-work', 'data-part': 'activity' }, head, list);
    const key = (e) => (inner ? `in:${e.id}` : e.id);
    const isOpen = () => turns.some((e) => openWork.has(key(e)));
    const inside = new Map();                            // turn id -> its line
    const show = () => {
      const open = isOpen();
      const many = turns.length > 1;
      words.textContent = workedWords(turns);
      card.setAttribute('open-state', open ? 'open' : 'closed');
      head.setAttribute('aria-expanded', String(open));
      card.classList.toggle('bt-run', many);
      if (!open) return;                                  // drawn the first time it is opened
      if (!many) { if (!list.firstChild) list.replaceChildren(...turns[0].steps.map((s) => stepItem(s, false))); return; }
      for (const e of turns) if (!inside.has(e.id)) inside.set(e.id, workCard([e], { inner: true }));
      reconcile(list, turns.map((e) => inside.get(e.id)));
    };
    head.addEventListener('click', () => {
      if (isOpen()) for (const e of turns) openWork.delete(key(e));
      else openWork.add(key(turns[0]));
      show();
      // At the bottom it opens upwards, as far as the line itself stays in sight: then it is read on from there.
      const sc = refs.messages;
      if (!stick || !sc || !isOpen() || !head.isConnected) return;
      const from = head.getBoundingClientRect().top;
      if (refs.thread.getBoundingClientRect().bottom - from <= sc.clientHeight - 12) return;
      stick = false;
      sc.scrollTop += from - sc.getBoundingClientRect().top - 12;
    });
    // More turns joined it. One that was open to its steps is open to its turns, and that one to its steps.
    card.bt_grow = (next) => {
      if (turns.length === 1 && next.length > 1) { if (isOpen()) openWork.add(`in:${turns[0].id}`); list.replaceChildren(); }
      turns = next;
      show();
    };
    show();
    return part(card);
  }

  // The words of a message: a silicon's are Markdown, a person's are shown as typed, and a few
  // emoji alone are large and bare. So are links alone, as their tags.
  // The sender's custom emoji (Silicon DM's), each shown as its picture where the words name it ":name:".
  function withEmoji(node, emojis) {
    const pics = new Map((emojis || []).filter((x) => /^https:\/\//.test(x?.image || '')).map((x) => [String(x.name).toLowerCase(), x.image]));
    if (!node || !pics.size) return node;
    const walk = document.createTreeWalker(node, NodeFilter.SHOW_TEXT, { acceptNode: (t) => (t.parentElement?.closest('code, pre, a') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) });
    const texts = [];
    while (walk.nextNode()) texts.push(walk.currentNode);
    for (const t of texts) {
      const parts = t.nodeValue.split(/(:[A-Za-z0-9_]{2,32}:)/);
      if (parts.length < 2 || !parts.some((p, i) => i % 2 && pics.has(p.slice(1, -1).toLowerCase()))) continue;
      t.replaceWith(...parts.map((p, i) => (i % 2 && pics.has(p.slice(1, -1).toLowerCase()) ? el('img', { class: 'bt-cemoji', src: pics.get(p.slice(1, -1).toLowerCase()), alt: p, title: p, loading: 'lazy' }) : document.createTextNode(p))));
    }
    return node;
  }
  function wordsNode(e) { return withEmoji(wordsOf(e), e.emojis); }
  function wordsOf(e) {
    if (!e.text) return null;
    if (e.emojis?.length && /^\s*(:[A-Za-z0-9_]{2,32}:\s*){1,3}$/.test(e.text)) return el('div', { class: 'bt-jumbo' }, e.text.trim());
    if (jumbo(e.text)) return el('div', { class: 'bt-jumbo' }, e.text.trim());
    const lone = e.attachments?.length ? null : loneLinks(e.text, marked(e));
    if (lone) return carded(el('div', { class: 'bt-lone', html: lone }));
    if (marked(e)) {
      const html = md(e.text);
      return titled(el('div', { class: `bt-bubble bt-prose${/<(pre|table)\b/.test(html) ? ' wide' : ''}`, dir: 'auto', html }));
    }
    return titled(el('div', { class: 'bt-bubble', dir: 'auto', html: plain(e.text) }));
  }
  // Attachments, then the words. The first and the last piece learn whether they are bubbles, for
  // the corners that join a run and for the tail.
  function bodyNode(e) {
    // A message is built before it is put in `drawn`; `quiet` holds the copy of one sent from here.
    const atts = e.attachments?.length ? attachmentsNode(e.attachments, drawn.has(e.id) || quiet.has(e.id)) : null;
    const words = wordsNode(e);
    if (!atts && !words) return null;
    const body = el('div', { class: 'bt-content' }, atts, words);
    const pieces = [...(atts ? atts.children : []), ...(words ? [words] : [])];
    if (pieces[0]?.classList.contains('bt-bubble')) pieces[0].classList.add('bt-top');
    const end = pieces[pieces.length - 1];
    if (end?.classList.contains('bt-bubble')) end.classList.add('bt-end');
    return body;
  }
  function metaNode(e) {
    const bits = [];
    if (e.pinned) bits.push(el('span', { class: 'bt-pinned', title: 'Pinned' }, ic('push-pin', true), el('span', { class: 'bt-sr' }, 'Pinned')));
    // "Edited" opens what it said before, where Silicon DM holds the message.
    if (e.edited) bits.push(held(e) ? el('button', { type: 'button', class: 'bt-edited', title: 'See what it said before', onclick: (ev) => { ev.stopPropagation(); editsCard(e, ev.currentTarget); } }, 'Edited') : el('span', {}, 'Edited'));
    if (e.stopReason === 'cancelled') bits.push(el('span', {}, 'Stopped'));
    if (e.pending === 'sending') bits.push(el('span', waits.has(e.id) ? { 'data-up': e.id } : {}, waits.has(e.id) ? waitWords(e.id) : 'Sending…'));
    if (e.pending === 'failed') {
      bits.push(el('span', { class: 'bt-failed', title: ['This hasn’t gone out yet. It’s safe here.', e.problem].filter(Boolean).join(' ') }, 'Not sent yet'), el('span', { class: 'bt-failed', 'aria-hidden': 'true' }, '·'),
        el('button', { type: 'button', class: 'bt-retry', onclick: () => retry(e.id) }, 'Try again'));
    }
    return bits.length ? el('div', { class: 'bt-meta' }, bits) : null;
  }
  // The reactions a message was given, under it: each emoji once, with how many gave it. The
  // carbon's own is marked, and a click gives the same one or takes theirs back.
  function reactionsNode(e) {
    if (!e.reactions?.length) return null;
    // Who gave it shows on hovering; a right-click (or "Reactions" in the message's menu) lists them with their faces.
    return el('div', { class: 'bt-reacts' }, e.reactions.map((r) => el('button', { type: 'button', class: `bt-react${r.mine ? ' mine' : ''}`, 'aria-pressed': String(!!r.mine), title: `${(r.names || []).join(', ')}${r.image ? ` · ${r.emoji}` : ''}` || null,
      oncontextmenu: (ev) => { ev.preventDefault(); ev.stopPropagation(); reactionsCard(e, { x: ev.clientX, y: ev.clientY }); },
      'aria-label': `${r.emoji}, ${r.count}. ${(r.names || []).join(', ')}. ${r.mine ? 'Take yours back' : 'Give it too'}`, onclick: () => react(e.id, r.emoji, { remove: !!r.mine, image: r.image || '' }) },
      // A custom emoji of Silicon DM's comes with its picture; its name stands in until that loads.
      r.image && /^https:\/\//.test(r.image) ? el('img', { class: 'bt-react-img', src: r.image, alt: r.emoji, loading: 'lazy' }) : el('span', {}, r.emoji), r.count > 1 ? el('b', {}, String(r.count)) : null)));
  }
  // What a reply answers, small and quiet over its bubble. A click goes to the original.
  function quoteNode(q) {
    const self = !!q.from?.id && q.from.id === state.me.id;
    const who = self ? 'You' : q.from?.name || memberOf(q.from?.id)?.name || q.from?.id || '';
    // Named in their colour: a person's tone, or in a silicon's own chat, the silicon's colour.
    const itself = !chatMode && !self && q.from?.kind === 'silicon';
    return el('button', { type: 'button', class: `bt-quote${q.gone ? ' gone' : ''}`, title: q.gone ? 'That message was deleted' : 'Show the message this answers', onclick: () => jumpTo(q.id, q.gone) },
      who ? el('span', { class: `bt-quote-who${itself ? ' si' : ''}`, 'data-tone': self || itself ? null : toneOf(toneKey(q.from || {})) }, who) : null,
      el('span', { class: 'bt-quote-text' }, q.gone ? 'Deleted message' : mentionWords(q.text) || '…'));
  }
  function buildMessage(e, work, group) {
    const side = e.role === 'user' ? 'user' : e.role === 'other' ? 'other' : 'silicon';
    const si = side !== 'user' && bySilicon(e);
    const row = el('div', { class: `bt-msg ${side}${si ? ' si' : ''}`, 'data-id': e.id });
    if (side === 'other') {
      row.dataset.tone = toneOf(toneKey(e.from || {}));
      // A silicon whose own colours Beetle handed over is tinted with them, like in its own chat.
      const own = si ? ownColor(e.from) : null;
      if (own) { row.classList.add('av'); row.style.setProperty('--si', own); }
      if (group) row.append(el('div', { class: 'bt-from' }, whoName(e)));
    }
    if (e.pending) row.dataset.pending = e.pending;
    const stack = el('div', { class: 'bt-stack' });
    if (e.forwarded) stack.append(el('div', { class: 'bt-fwd' }, ic('arrow-bend-up-right'), 'Forwarded'));
    if (e.reply) stack.append(quoteNode(e.reply));
    const steps = work ? work.steps : e.steps;
    if (side === 'silicon' && steps?.length) stack.append(workCard([work || e]));
    const body = bodyNode(e);
    if (body) stack.append(body);
    if (body?.querySelector('.wide')) row.classList.add('wide');
    if (e.error) stack.append(errorNode(e));
    row.append(el('div', { class: 'bt-line' }, side === 'other' && group ? el('div', { class: 'bt-gutter' }) : null, stack));
    const reacts = reactionsNode(e);
    if (reacts) row.append(reacts);
    const meta = metaNode(e);
    if (meta) row.append(meta);
    return row;
  }

  // An answer that failed, and where Beetle knows why: the same question once more (for the newest one: tab.css), and what
  // was said about it where it happened.
  function errorNode(e) {
    const asked = e.cause && state.entries[state.entries.findLastIndex((x, i) => x.role === 'user' && !isLocal(x) && i < state.entries.findIndex((y) => y.id === e.id))];
    return el('div', { class: 'bt-error' }, ic('warning'), el('span', { class: 'bt-error-text' }, e.error,
      e.detail ? el('details', { class: 'bt-error-more' }, el('summary', {}, 'What happened'), el('p', {}, e.detail)) : null),
    asked?.text && !asked.attachments?.length ? el('button', { type: 'button', class: 'bt-error-go bt-error-again', onclick: (ev) => { ev.currentTarget.disabled = true; beetle.send(asked.text, { replyTo: asked.reply?.id || null }); } }, 'Ask again') : null);
  }

  // A message keeps its node for as long as it reads the same, so a voice note or a video that is
  // playing is not cut off when the next message arrives, and 2,000 messages cost one pass.
  const drawn = new Map();                               // entry id -> { key, node }
  const stamps = new Map();                              // entry id -> the time shown over it
  const sigs = new WeakMap();                            // entry -> what it reads, as a string
  const quiet = new Set();                               // ids drawn without the arrival motion
  let drawnOnce = false;
  function sigOf(e) {
    let s = sigs.get(e);
    if (s === undefined) {
      s = JSON.stringify([e.role, e.text, e.attachments || 0, e.steps?.length || 0, e.ms || 0, e.error || '', e.cause || '', e.detail || '', e.stopReason || '', !!e.edited, e.at,
        e.reply ? [e.reply.id, e.reply.text, !!e.reply.gone, e.reply.from?.id, e.reply.from?.name] : 0, e.pending || '', e.problem || '',
        e.from ? [e.from.id, e.from.name, e.from.pfp, e.from.kind] : 0, e.forwarded ? (e.forwarded.silicon ? 2 : 1) : 0,
        e.reactions?.length ? e.reactions.map((r) => [r.emoji, r.count, !!r.mine, (r.names || []).join(','), r.image || '', (r.who || []).map((w) => w.pfp || w.seed || '').join(',')]) : 0,
        e.emojis?.length ? e.emojis.map((x) => [x.name, x.image]) : 0, e.pinned ? 1 : 0, /@(c|si):/.test(`${e.text || ''} ${e.reply?.text || ''}`) ? namesRev : 0]);
      sigs.set(e, s);
    }
    return s;
  }
  function messageNode(e, work, group) {
    const own = e.role === 'other' && bySilicon(e) ? ownColor(e.from) || '' : '';
    const key = `${sigOf(e)}|${work ? `${work.id}:${work.steps?.length}:${work.ms}` : ''}|${group ? 1 : 0}|${own}`;
    const had = drawn.get(e.id);
    if (had && had.key === key) return had.node;
    const node = buildMessage(e, work, group);
    if (drawnOnce && !had && !quiet.has(e.id) && !reduced()) {
      node.classList.add('bt-in');
      node.addEventListener('animationend', () => node.classList.remove('bt-in'), { once: true });
    }
    quiet.delete(e.id);
    drawn.set(e.id, { key, node });
    return node;
  }
  // The row of turns that only worked. It is the same row while more of them join it.
  function runNode(turns) {
    const { id } = turns[0];
    const key = turns.map((e) => `${e.id}:${e.steps.length}:${e.ms || 0}`).join('|');
    const had = drawn.get(id);
    if (had?.card) {
      if (had.key !== key) { had.card.bt_grow(turns); had.key = key; }
      return had.node;
    }
    const card = workCard(turns);
    const node = el('div', { class: 'bt-msg silicon si', 'data-id': id }, el('div', { class: 'bt-line' }, el('div', { class: 'bt-stack' }, card)));
    quiet.delete(id);
    drawn.set(id, { key, node, card });
    return node;
  }
  // Where a message sits in its run: the first carries the name in a group, the last the face and
  // the tail. Only the attributes change, so the node is kept.
  function setPos(node, r, group) {
    node.toggleAttribute('data-first', r.first);
    node.toggleAttribute('data-last', r.last);
    if (!group || r.e.role !== 'other') return;
    const gutter = node.bt_gutter || (node.bt_gutter = node.querySelector('.bt-gutter'));
    if (!gutter) return;
    const who = r.e.from || {};
    const m = memberOf(who.id) || {};
    const key = r.last ? `${who.id}|${who.pfp || m.pfp || ''}|${who.avatar || m.avatar ? 1 : 0}|${ownColor(who) || ''}|${who.name || m.name || ''}` : '';
    if (gutter.bt_key === key) return;
    gutter.bt_key = key;
    gutter.replaceChildren(...(r.last ? [face(who)] : []));
  }
  function stampNode(id, [day, rest]) {
    let n = stamps.get(id);
    if (!n) { n = el('div', { class: 'bt-time' }, el('b', {}, day), ` ${rest}`); stamps.set(id, n); return n; }
    if (n.firstChild.textContent !== day) n.firstChild.textContent = day;
    if (n.lastChild.textContent !== ` ${rest}`) n.lastChild.textContent = ` ${rest}`;
    return n;
  }
  function dividerNode(e) {
    const had = drawn.get(e.id);
    if (had && had.key === e.text) return had.node;
    const node = el('div', { class: 'bt-divider' }, el('span', {}, e.text || 'New session'));
    drawn.set(e.id, { key: e.text, node });
    return node;
  }
  // Where a chat begins: who it is. With a silicon also what that is, for everybody who starts talking to one (docs/trust.md,
  // "That it is an AI"); it stays over the first message.
  const aSilicon = () => (chatMode ? !isGroup() && state.members.some((m) => m.kind === 'silicon' && m.id !== state.me.id) : true);
  function startNode(alone) {
    if (!refs.empty) {
      refs.emptyName = el('h2', {});
      refs.emptyIs = el('p', { class: 'bt-empty-is' });
      const about = !chatMode && state.silicon.description;
      refs.empty = el('div', { class: 'bt-empty' }, picture('bt-empty-art', { 'aria-hidden': 'true' }), refs.emptyName, about ? el('p', {}, about) : null, refs.emptyIs);
    }
    const name = nameOf();
    refs.empty.classList.toggle('alone', alone);
    refs.emptyName.textContent = name;
    refs.emptyIs.hidden = !aSilicon();
    refs.emptyIs.textContent = `${name} is a silicon: an AI with a memory and work of its own. Ask it something, or give it something to do. It can make mistakes.`;
    return refs.empty;
  }

  // runs:begin
  // Turns of one silicon that only worked, with nothing said between them, are one line. A message, a call
  // and a turn that failed or was stopped keep them apart. (The same rule in every app.)
  const onlyWorked = (e) => e.role === 'silicon' && !e.text && !e.attachments?.length && !e.error && e.stopReason !== 'cancelled' && e.steps?.length > 0;
  // A list of messages as runs: one message each, or the turns that go together, oldest first.
  function runsOf(list) {
    const runs = [];
    for (const e of list) {
      const last = runs[runs.length - 1];
      if (last && onlyWorked(e) && onlyWorked(last[0]) && (e.from?.id || '') === (last[0].from?.id || '')) last.push(e);
      else runs.push([e]);
    }
    return runs;
  }
  // "Worked 6 min · 24 steps": the time and the steps of all of them.
  function workedWords(turns) {
    const s = Math.round(turns.reduce((sum, e) => sum + (e.ms || 0), 0) / 1000);
    const m = Math.round(s / 60);
    const time = !turns.some((e) => e.ms) ? '' : s < 60 ? ` ${Math.max(1, s)}s` : m < 60 ? ` ${m} min` : ` ${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`;
    const n = turns.reduce((sum, e) => sum + (e.steps?.length || 0), 0);
    return `Worked${time} · ${n} step${n === 1 ? '' : 's'}`;
  }
  // runs:end

  // Over DM a silicon's reply is a message of its own, and what it did to write it comes after,
  // when the turn ends. That record goes above the reply it was for: the silicon's messages sent
  // since the turn began.
  function workHosts(list) {
    const work = new Map();                              // reply id -> the work it took
    const skip = new Set();                              // work drawn with its reply instead of on its own
    for (let i = 0; i < list.length; i += 1) {
      const w = list[i];
      if (!workOnly(w)) continue;
      const began = tsOf(w.startedAt || w.at) - 2000;
      let host = null;
      for (let k = i - 1; k >= 0; k -= 1) {
        const e = list[k];
        if (e.role !== 'silicon' || !bubbly(e) || tsOf(e.at) < began) break;
        host = e;
      }
      if (host && !work.has(host.id)) { work.set(host.id, w); skip.add(w.id); }
    }
    return { work, skip };
  }
  // The thread as rows: a time over a stretch that begins after a quiet half hour, and runs of one
  // sender's messages, each knowing whether it begins or ends its run.
  function layout(stuck) {
    const list = refs.view ? state.entries.filter(isLocal) : state.entries;
    const { work, skip } = workHosts(list);
    const rows = [];
    const quietWork = hiddenPart('activity');
    let lastT = 0;
    let prev = null;
    let owed = false;                                     // a quiet half hour inside a run of work: the next row says the time
    // Out of sight, so not between anything: work drawn with its reply, and a turn that failed for the reason said at the thread's end.
    for (const turns of runsOf((calls && !refs.view ? calls.among(list, state.older) : list).filter((e) => !skip.has(e.id) && !stuck?.has(e.id)))) {
      const e = turns[0];
      if (quietWork && onlyWorked(e)) continue;
      if (e.role === 'divider') { rows.push({ type: 'divider', e }); prev = null; continue; }
      const t = tsOf(e.at);
      const stamp = t && (!lastT || owed || t - lastT >= QUIET) ? stampOf(t) : null;
      if (stamp) owed = false;
      if (t) lastT = Math.max(lastT, t);
      for (const x of turns.slice(1)) { const at = tsOf(x.at); if (!at) continue; if (at - lastT >= QUIET) owed = true; lastT = Math.max(lastT, at); }
      if (e.role === 'call') { rows.push({ type: 'call', e, stamp }); prev = null; continue; }
      const who = e.role === 'user' ? 'me' : e.role === 'silicon' ? 'si' : `o:${e.from?.id || e.from?.name || ''}`;
      const joins = !!prev && !stamp && bubbly(e) && prev.bubbly && prev.who === who && Math.abs(t - prev.t) < RUN;
      if (joins) prev.last = false;
      const row = { type: 'msg', e, turns: onlyWorked(e) ? turns : null, work: work.get(e.id) || null, who, t, bubbly: bubbly(e), first: !joins, last: true, stamp };
      rows.push(row);
      prev = row;
    }
    return rows;
  }
  // Puts `kids` in `parent` in order, moving only what moved: nodes that stay are not touched.
  function reconcile(parent, kids) {
    const want = new Set(kids);
    let cur = parent.firstChild;
    for (const k of kids) {
      while (cur && !want.has(cur)) { const next = cur.nextSibling; cur.remove(); cur = next; }
      if (k === cur) { cur = cur.nextSibling; continue; }
      parent.insertBefore(k, cur);
    }
    while (cur) { const next = cur.nextSibling; cur.remove(); cur = next; }
  }
  function prune() {
    const ids = new Set(state.entries.map((e) => e.id));
    for (const id of drawn.keys()) if (!ids.has(id)) drawn.delete(id);
    for (const id of stamps.keys()) if (!ids.has(id)) stamps.delete(id);
    for (const k of openWork) if (!ids.has(k.replace(/^in:/, ''))) openWork.delete(k);
  }
  // In a group, what somebody they blocked writes is one line for as many as follow each other. Pressed, it opens those.
  const unfolded = new Set();
  const folds = new Map();                               // the first message's id -> its line
  const folded = (e) => e.role === 'other' && !!memberOf(e.from?.id)?.blocked && !unfolded.has(e.id);
  function foldOf(e, kids) {
    const last = kids.at(-1);
    if (last?.bt_fold?.who === e.from.id) { last.bt_fold.ids.push(e.id); return; }
    let n = folds.get(e.id);
    if (!n) {
      n = el('button', { type: 'button', class: 'bt-fold', 'aria-expanded': 'false', onclick: () => { for (const id of n.bt_fold.ids) unfolded.add(id); renderThread(); refs.thread.querySelector(`[data-id="${CSS.escape(e.id)}"]`)?.scrollIntoView({ block: 'nearest' }); } }, ic('prohibit'), el('span', {}), ic('caret-down'));
      folds.set(e.id, n);
    }
    n.bt_fold = { who: e.from.id, ids: [e.id] };
    n.children[1].textContent = whoName(e);
    kids.push(n);
  }
  // They blocked whoever the chat is with: it is folded, and Unblock stands where one writes.
  function renderShut() {
    const root = refs.app || document.querySelector('.bt');
    const wrap = document.querySelector('.bt-compose-wrap');
    if (!root || !wrap) return;
    root.classList.toggle('bt-blocked', !!state.shut);
    if (!state.shut) { refs.shut?.remove(); refs.shut = null; root.classList.remove('bt-blocked-open'); return; }
    const open = el('button', { type: 'button', 'aria-expanded': String(root.classList.contains('bt-blocked-open')), onclick: () => { const on = root.classList.toggle('bt-blocked-open'); open.setAttribute('aria-expanded', String(on)); open.textContent = on ? 'Hide messages' : 'Show messages'; if (on) toBottom(false); } }, root.classList.contains('bt-blocked-open') ? 'Hide messages' : 'Show messages');
    const next = el('div', { class: 'bt-blocked-bar', role: 'group' }, el('span', {}, state.shut.text), open, el('button', { type: 'button', onclick: () => ask('unblock').catch(say) }, state.shut.button));
    if (refs.shut?.isConnected) refs.shut.replaceWith(next); else wrap.append(next);
    refs.shut = next;
  }
  function renderThread() {
    const unseen = !refs.thread || hiddenPart('messages');
    if (unseen) stuckOutside();
    if (!refs.thread) return;
    syncScroll();
    hideActs();
    const group = isGroup();
    const kids = [];
    const stuck = stuckOver();
    for (const r of layout(stuck)) {
      if (r.stamp) kids.push(stampNode(r.e.id, r.stamp));
      if (r.type === 'divider') { kids.push(dividerNode(r.e)); continue; }
      if (r.type === 'call') { kids.push(calls.node(r.e)); continue; }
      if (group && folded(r.e)) { foldOf(r.e, kids); continue; }
      const node = r.turns ? runNode(r.turns) : messageNode(r.e, r.work, group);
      setPos(node, r, group);
      kids.push(node);
    }
    if (drawn.size > state.entries.length + 60 || stamps.size > state.entries.length + 60) prune();
    if (refs.view) {
      refs.messages.parentElement.hidden = !kids.length;
    } else {
      if (state.live) kids.push(liveRow());
      else if (stuck && !unseen) kids.push(stuckRow());
      const typing = typingRow();
      if (typing) kids.push(typing);
      if (state.older) kids.unshift(olderRow());          // more of the chat before this: its place at the top
      else if (!kids.length || aSilicon()) kids.unshift(startNode(!kids.length));
    }
    reconcile(refs.thread, kids);
    repin();
    renderReceipt();
    renderNudge();
    drawnOnce = true;
    if (sel.size) syncSel();
    keepPosition();
  }

  // ---------- receipts: under your last message ----------
  const RANK = { sent: 1, delivered: 2, read: 3 };
  // Receipts for a message that is not here yet: the feed can be quicker than the send's answer.
  const early = new Map();                               // entry id -> { status, at }
  // A receipt only moves forward.
  function bump(e, status, at) {
    if ((RANK[status] || 0) > (RANK[e.status] || 0)) e.status = status;
    if (status === 'delivered' || status === 'read') e.delivered_at ||= at;
    if (status === 'read') e.read_at ||= at;
  }
  function receiptOf() {
    const list = state.entries;
    let i = list.length - 1;
    while (i >= 0 && list[i].role !== 'user') i -= 1;
    const e = list[i];
    if (!e || e.pending) return null;
    const got = early.get(e.id);
    if (got) { early.delete(e.id); bump(e, got.status, got.at); }
    // Someone who answered has read it, when there is only one someone.
    const answered = !isGroup() && list.slice(i + 1).some((x) => (x.role === 'silicon' || x.role === 'other') && bubbly(x));
    const readAt = tsOf(e.read_at);
    let text = '';
    if (e.status === 'read' || readAt) text = readAt ? `Read ${readWhen(readAt)}` : 'Read';
    else if (answered) text = 'Read';
    else if (e.status === 'delivered' || e.delivered_at) text = 'Delivered';
    else if (e.status === 'sent') text = 'Sent';
    return text ? { e, text } : null;
  }
  function renderReceipt() {
    if (!refs.receipt) return;
    const got = receiptOf();
    const node = got && drawn.get(got.e.id)?.node;
    if (!got || !node?.isConnected) { refs.receipt.remove(); return; }
    if (refs.receipt.textContent !== got.text) refs.receipt.textContent = got.text;
    if (refs.receipt.parentNode !== node) node.append(refs.receipt);
  }

  // ---------- a silicon at work, and people typing ----------
  // While it works: three dots, and under them a quiet line saying what it is doing, which opens
  // to the steps. Once it writes, the words stream into the bubble and the steps fold above it.
  // The row is kept and changed in place, so an open list stays open.
  let liveView = null;
  function liveRow() {
    if (!liveView || liveView.id !== state.live.id) { liveView = makeLive(state.live.id); slowly(false); }
    updateLive(liveView, state.live);
    return liveView.node;
  }
  function makeLive(id) {
    const v = { id, open: false, text: null };
    v.now = el('span', { class: 'bt-work-now' });
    v.list = el('ul', { class: 'bt-steps' });
    const head = el('button', { class: 'bt-work-head', type: 'button', 'aria-expanded': 'false' }, v.now, el('span', { class: 'bt-chev' }, ic('caret-right')));
    v.card = part(el('div', { class: 'bt-work live', 'data-part': 'activity', 'open-state': 'closed', hidden: true }, head, v.list));
    head.addEventListener('click', () => {
      v.open = !v.open;
      v.card.setAttribute('open-state', v.open ? 'open' : 'closed');
      head.setAttribute('aria-expanded', String(v.open));
      if (!v.open) v.list.replaceChildren();
      if (state.live?.id === v.id) updateLive(v, state.live);
    });
    v.dots = el('div', { class: 'bt-bubble bt-typing bt-top bt-end' }, el('span', { class: 'bt-dots' }, el('i'), el('i'), el('i')));
    v.bubble = el('div', { class: 'bt-bubble bt-prose bt-top bt-end', dir: 'auto', hidden: true });
    v.slow = el('p', { class: 'bt-slow', role: 'status', hidden: true }, 'Still on it. This one is taking longer.');
    v.node = el('div', { class: 'bt-msg silicon si live', 'data-id': id, 'data-first': '', 'data-last': '', 'aria-busy': 'true' },
      el('div', { class: 'bt-line' }, el('div', { class: 'bt-stack' }, v.card, el('div', { class: 'bt-content' }, v.dots, v.bubble), v.slow)));
    return v;
  }
  // Nothing new was seen here for three minutes while it works: once in an answer it says that it is still on it, until there
  // is something new.
  const LONG = 180000;
  let slow = { id: null, at: 0, on: false, told: false, timer: 0 };
  function slowly(fresh) {
    clearTimeout(slow.timer);
    const t = state.live;
    if (!t) return;
    // A chat opened in the middle of an answer: nothing new since its last step.
    if (slow.id !== t.id) slow = { id: t.id, at: fresh ? Date.now() : Math.min(Date.now(), Date.parse(t.steps?.at(-1)?.at || t.startedAt) || Date.now()), on: false, told: false, timer: 0 };
    else if (fresh) { slow.at = Date.now(); if (slow.on) { slow.on = false; renderLive(); } }
    if (!slow.told) slow.timer = setTimeout(() => { if (state.live?.id === slow.id) { slow.on = slow.told = true; renderLive(); } }, Math.max(0, slow.at + LONG - Date.now()));
  }
  function updateLive(v, t) {
    v.slow.hidden = !(slow.on && slow.id === t.id);
    const writing = !!t.text;
    v.node.classList.toggle('writing', writing);
    v.dots.hidden = writing;
    v.bubble.hidden = !writing;
    if (writing && v.text !== t.text) {
      v.text = t.text;
      const html = md(t.text);
      v.bubble.innerHTML = html;
      v.node.classList.toggle('wide', /<(pre|table)\b/.test(html));
    }
    const steps = t.steps || [];
    const show = steps.length > 0 && !hiddenPart('activity');
    if (v.card.hidden === show) v.card.hidden = !show;
    if (!steps.length) return;
    const active = steps[steps.length - 1];
    const label = writing ? `Working · ${steps.length} step${steps.length === 1 ? '' : 's'}` : `${nowLabel(active)}…`;
    if (v.now.textContent !== label) v.now.textContent = label;
    if (v.open) v.list.replaceChildren(...steps.map((s) => stepItem(s, !writing && s === active)));
  }
  let liveFrame = 0;
  function renderLive() {
    if (refs.view) return;
    if (liveFrame) return;
    liveFrame = requestAnimationFrame(() => {
      liveFrame = 0;
      if (!refs.thread) return;
      if (!state.live || !liveView || liveView.id !== state.live.id || !liveView.node.isConnected) { renderThread(); return; }
      syncScroll();
      updateLive(liveView, state.live);
      keepBottom();
    });
  }

  // ---------- a silicon that can't think ----------
  // Its provider is signed out, or has reached its limit (state.blocked, as Beetle says it). Where
  // "Thinking…" would be, the chat then says so, for as long as something the person wrote is
  // unanswered: nothing on opening a chat that is all answered, and gone by itself once Beetle says
  // the silicon can think again. Answers the turns that failed since that message (their own error
  // lines give way to this one), or null when there is nothing to say.
  function stuckOver() {
    if (chatMode || !state.blocked || state.live) return null;
    const failed = new Set();
    for (let i = state.entries.length - 1; i >= 0; i -= 1) {
      const e = state.entries[i];
      if (e.role === 'silicon' && !bubbly(e)) { if (e.error) failed.add(e.id); continue; }
      return e.role === 'user' && !e.pending ? failed : null;
    }
    return null;
  }
  const listed = (words) => (words.length < 3 ? words.join(' and ') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`);
  function stuckWords(b) {
    const who = b.providers?.length ? listed(b.providers) : 'its provider';
    const many = b.providers?.length > 1;
    const said = `${state.silicon.name} can’t answer right now: `;
    const accounts = `${b.providers?.length ? `${listed(b.providers)} ` : 'AI '}account${many ? 's' : ''}`;
    if (b.reason !== 'limit') {
      return said + (b.canFix ? `${b.providers?.length ? who : 'its AI account'} want${many ? '' : 's'} you to sign in again. Once you have, write to ${state.silicon.name} again.`
        : `its ${accounts} need${many ? '' : 's'} a new sign-in.${b.custodian ? ` ${b.custodian} can do that.` : ''}`);
    }
    const t = tsOf(b.resets);
    const back = !t ? '' : daysAgo(t) === 0 ? ` ${many ? 'They’re' : 'It’s'} back at ${clock(t)}.` : ` ${many ? 'They’re' : 'It’s'} back on ${new Date(t).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })} at ${clock(t)}.`;
    return `${said}${b.canFix && !state.silicon.org ? 'your' : 'its'} ${accounts} ${many ? 'have reached their limits' : 'has reached its limit'}.${back}`;
  }
  let stuckView = null;
  function stuckRow() {
    const b = state.blocked;
    const key = JSON.stringify(b);
    if (stuckView?.key === key) return stuckView.node;
    const go = b.canFix ? el('button', { type: 'button', class: 'bt-error-go', onclick: () => ask('home').catch(() => {}) }, b.reason === 'limit' ? 'Use another account' : 'Sign in') : null;
    const node = el('div', { class: 'bt-msg silicon si stuck', 'data-first': '', 'data-last': '', role: 'status' },
      el('div', { class: 'bt-line' }, el('div', { class: 'bt-stack' }, el('div', { class: 'bt-error' }, ic('warning'), el('span', { class: 'bt-error-text' }, stuckWords(b)), go))));
    stuckView = { key, node };
    return node;
  }
  // Where Beetle's thread isn't shown (the silicon hid it, or the page is all its own), the same
  // line sits just above the composer, or at the foot of the silicon's page.
  let stuckOut = null;
  function stuckOutside() {
    const row = stuckOver() ? stuckRow() : null;
    if (stuckOut && stuckOut !== row) { stuckOut.remove(); stuckOut = null; }
    if (!row || row.isConnected) return;
    row.classList.add('bt-stuck-out');
    const wrap = document.querySelector('.bt-compose-wrap');
    if (wrap) wrap.prepend(row); else document.body.append(row);
    stuckOut = row;
  }

  // Someone typing: the same three dots, on their side, for as long as they type (ten seconds at
  // most without a word from Beetle).
  let typingView = null;
  function typingRow() {
    // In a chat with a silicon of your own, only it can be typing, and while it works its own row shows the dots.
    const typers = state.live && !chatMode ? [] : [...state.typers.values()].map((t) => t.who);
    const names = typers.map((w) => firstName(w.name || memberOf(w.id)?.name || w.id));
    const said = !names.length ? '' : names.length === 1 ? `${names[0]} is typing` : names.length === 2 ? `${names[0]} and ${names[1]} are typing` : 'Several people are typing';
    if (refs.sr && refs.sr.textContent !== said) refs.sr.textContent = said;
    if (!typers.length) return null;
    const who = typers[0];
    const key = `${who.id}|${who.name || ''}|${isGroup()}`;
    if (typingView?.key !== key) typingView = { key, node: makeTyping(who) };
    return typingView.node;
  }
  function makeTyping(who) {
    const itself = !chatMode;
    const si = itself || who.kind === 'silicon' || memberOf(who.id)?.kind === 'silicon' || /^si:/.test(who.id || '');
    const own = si && !itself ? ownColor(who) : null;
    const group = isGroup();
    return el('div', { class: `bt-msg ${itself ? 'silicon' : 'other'} typing${si ? ' si' : ''}${own ? ' av' : ''}`, style: own ? `--si: ${own}` : null, 'data-first': '', 'data-last': '', 'data-tone': itself ? null : toneOf(toneKey(who)), 'aria-hidden': 'true' },
      el('div', { class: 'bt-line' }, group && !itself ? el('div', { class: 'bt-gutter' }, face(who)) : null,
        el('div', { class: 'bt-stack' }, el('div', { class: 'bt-content' }, el('div', { class: 'bt-bubble bt-typing bt-top bt-end' }, el('span', { class: 'bt-dots' }, el('i'), el('i'), el('i')))))));
  }
  function setTyping(who, on) {
    const id = who?.id || who?.name;
    if (!id || id === state.me.id) return;
    clearTimeout(state.typers.get(id)?.timer);
    if (on) state.typers.set(id, { who, timer: setTimeout(() => { state.typers.delete(id); renderThread(); }, 10000) });
    else if (!state.typers.delete(id)) return;
    renderThread();
  }
  // A message from someone ends their typing.
  function stoppedTyping(entry) {
    for (const [id, t] of state.typers) {
      const theirs = chatMode ? id === entry.from?.id : entry.role === 'silicon';
      if (theirs) { clearTimeout(t.timer); state.typers.delete(id); }
    }
  }

  // ---------- following the newest message ----------
  let stick = true;                                      // at the bottom: what arrives stays in view
  let unseen = 0;                                        // messages that arrived while reading back
  let glideUntil = 0;
  let glideTo = 0;                                       // where the jump-to-latest glide is headed
  let lastTop = 0;
  let lastGap = 0;
  let keptAt = 0;                                        // where the thread last was at its bottom
  function gapOf() { const sc = refs.messages; return sc.scrollHeight - sc.scrollTop - sc.clientHeight; }
  // A wheel or touch move can change the offset before the browser delivers its scroll event.
  // Pick up that move while the rows still have their old positions.
  function syncScroll() {
    if (refs.messages && refs.messages.scrollTop !== lastTop) onScroll();
  }
  function onScroll() {
    const top = refs.messages.scrollTop;
    const gap = gapOf();
    // A move down brings the bottom closer. A shorter page can also move the view up onto its end.
    const up = top < lastTop;
    const down = top > lastTop + 0.5 && gap < lastGap - 0.5;
    lastTop = top;
    lastGap = gap;
    if (Date.now() < glideUntil && gap > STICK && !up) return;   // on its way down; a move up is yours
    glideUntil = 0;
    // Any move up leaves the bottom, however small; coming back down near it follows again. A thread
    // that got shorter is still at its bottom when it was following it (read back, it stays read back),
    // and so is one still where it was kept: what grew below since is followed next. Where it was kept
    // is where it last was at its bottom, by keepBottom or by hand; left, nowhere, so coming back by
    // hand is measured from where you came.
    stick = (gap < 2 && (stick || !up)) || (down && gap < STICK) || (stick && top >= keptAt);
    keptAt = stick ? top : Infinity;
    if (stick) unseen = 0;
    rememberPosition();
    showPills(gap);
    if (state.older && top < OLDER_NEAR) loadOlder();
  }

  // ---------- older messages: a page at a time, as the thread is read back to its top ----------
  // While the chat has more before what is shown (state.older), a row at the top of the thread keeps
  // the place of a small spinner. Near the top, the page before is read (one read at a time) and put
  // above what is shown, with the message under the reader's eye kept where it is.
  const OLDER_NEAR = 600;                                // this near the top, the page before is read
  let olderBusy = false;
  let olderRetry = 0;
  function olderRow() {
    refs.older ||= el('div', { class: 'bt-older', role: 'status' }, el('i', { 'aria-hidden': 'true' }));
    refs.older.classList.toggle('busy', olderBusy);
    refs.older.setAttribute('aria-label', olderBusy ? 'Loading earlier messages' : 'Earlier messages');
    return refs.older;
  }
  // Answers whether a page was added. Asked while a page is being read, it answers for that read.
  let olderGoing = null;
  function loadOlder() {
    if (olderBusy) return olderGoing;
    if (!state.older || !refs.messages || refs.view) return Promise.resolve(false);
    olderGoing = readOlder();
    return olderGoing;
  }
  async function readOlder() {
    const cursor = state.older;
    olderBusy = true;
    clearTimeout(olderRetry);
    olderRow();
    let got = null;
    try { got = await ask('older', cursor); } catch { got = null; }
    olderBusy = false;
    if (state.older !== cursor) { if (state.older) olderRow(); fillOlder(); return false; }   // the thread was read again meanwhile
    if (!got) {                                          // not read: tried again in a while, if still up here
      olderRow();
      olderRetry = setTimeout(() => { if (refs.messages.scrollTop < OLDER_NEAR) loadOlder(); }, 4000);
      return false;
    }
    const have = new Set(state.entries.map((x) => x.id));
    const page = (got.entries || []).filter((x) => x?.id && !have.has(x.id));
    for (const x of page) quiet.add(x.id);
    state.entries = [...page, ...state.entries];
    state.older = got.older || null;
    renderThread();
    fillOlder();
    return true;
  }
  // A thread still shorter than its window, or left near its top, reads on.
  function fillOlder() {
    const sc = refs.messages;
    if (sc && state.older && !olderBusy && (sc.scrollHeight <= sc.clientHeight + OLDER_NEAR || sc.scrollTop < OLDER_NEAR / 2)) loadOlder();
  }
  // Keep the first visible message and a spare in case it is deleted. Search by position so a
  // scroll doesn't walk the whole thread. A new page can change the name or padding above the
  // first bubble, so measure down to the line that holds it.
  let reading = [];
  const lineTop = (row) => row.getBoundingClientRect().top + (row.querySelector(':scope > .bt-line')?.offsetTop || 0);
  function rememberPosition() {
    reading = [];
    if (stick) return;
    const rows = refs.thread.children;
    const edge = refs.messages.getBoundingClientRect().top;
    let lo = 0;
    let hi = rows.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      // Scrolling to a row rounds to a device pixel and can leave a sliver of its predecessor.
      if (rows[mid].getBoundingClientRect().bottom <= edge + 1) lo = mid + 1;
      else hi = mid;
    }
    for (let i = lo; i < rows.length && reading.length < 2; i += 1) {
      const row = rows[i];
      if (row.dataset.id) reading.push({ row, y: lineTop(row) - edge });
    }
  }
  // Both DOM updates and late resizes come here before paint. Do the anchoring ourselves on
  // every browser so native anchoring can't apply the same adjustment a second time.
  function keepPosition() {
    const sc = refs.messages;
    if (!sc || !sc.clientHeight) return;
    if (stick) { keepBottom(); return; }
    for (const { row, y } of reading) {
      const now = row.isConnected ? row : drawn.get(row.dataset.id)?.node;
      if (!now?.isConnected) continue;
      const moved = lineTop(now) - sc.getBoundingClientRect().top - y;
      if (Math.abs(moved) >= 0.5) sc.scrollTop += moved;
      break;
    }
    lastTop = sc.scrollTop;
    lastGap = gapOf();
    rememberPosition();
    showPills(lastGap);
  }
  function showPills(gap = gapOf()) {
    const pill = !stick && unseen > 0;
    if (refs.newPill.hidden === pill) refs.newPill.hidden = !pill;
    if (pill) refs.newPill.lastChild.textContent = unseen === 1 ? 'New message' : `${unseen} new messages`;
    const far = !stick && !pill && gap > refs.messages.clientHeight * 1.5;
    if (refs.jump.hidden === far) refs.jump.hidden = !far;
  }
  function toBottom(smooth) {
    if (!refs.messages) return;
    stick = true;
    reading = [];
    unseen = 0;
    refs.newPill.hidden = true;
    refs.jump.hidden = true;
    const sc = refs.messages;
    if (smooth && !reduced()) { glideUntil = Date.now() + 900; glideTo = sc.scrollHeight - sc.clientHeight; sc.scrollTo({ top: glideTo, behavior: 'smooth' }); } else keepBottom();
  }
  // Its own scroll event comes later, and is read against where it went: a move up that lands
  // before that event is still a move up. On the glide down, what grew meanwhile moves where it
  // lands instead: a jump would cut the glide short.
  function keepBottom() {
    const sc = refs.messages;
    if (!stick || !sc) return;
    reading = [];
    if (Date.now() < glideUntil) {
      const to = sc.scrollHeight - sc.clientHeight;
      if (Math.abs(to - glideTo) > 1) { glideTo = to; glideUntil = Date.now() + 900; sc.scrollTo({ top: to, behavior: 'smooth' }); }
      return;
    }
    sc.scrollTop = sc.scrollHeight;
    lastTop = keptAt = sc.scrollTop;
    lastGap = gapOf();
  }
  // A turn that only worked is over: its row at the end goes, and its time and steps are in the line above
  // (or a line of their own). At the bottom, what stays glides down to its place instead of being there.
  function settled(draw) {
    const last = stick && !reduced() && refs.thread ? [...refs.thread.children].reverse().find((n) => n.dataset.id && !n.matches('.live, .typing')) : null;
    const was = last?.getBoundingClientRect().bottom;
    draw();
    const by = last?.isConnected && stick ? was - last.getBoundingClientRect().bottom : 0;
    if (Math.abs(by) > 1 && Math.abs(by) < 400) refs.thread.animate?.([{ transform: `translateY(${by}px)` }, { transform: 'none' }], { duration: 220, easing: 'cubic-bezier(.22, 1, .36, 1)' });
  }
  // A message from someone else while you read back: counted on the pill instead of moving you.
  function arrived(entry) {
    if (!refs.messages || stick || entry.role === 'user' || entry.role === 'divider') return;
    unseen += 1;
    showPills();
  }

  // ---------- what a message offers: reply, copy ----------
  let actsRow = null;
  const entryById = (id) => (id ? state.entries.find((x) => x.id === id) : null);
  const actsEntry = () => entryById(actsRow?.dataset.id);
  function hideActs(force = false) {
    if (!refs.acts || refs.acts.hidden) return;
    if (pin?.btn && force !== true) return;                // a menu opened from it is open: it stays where it is (also the listener of pointerleave)
    refs.acts.hidden = true;
    actsRow = null;
  }
  // Beside the message, out of the thread so nothing in it moves. It scrolls with its message, so it lies in what scrolls:
  // whole in what of that is to be seen, over the message's edge where there is no room beside it.
  function placeActs(row) {
    const body = row.querySelector(':scope > .bt-line .bt-content');
    if (!body) return false;
    const sc = refs.messages;
    const r = body.getBoundingClientRect();
    const box = sc.getBoundingClientRect();
    const tall = r.height > 64;
    const at = { left: r.left, right: r.right, top: tall ? r.top + 20 : r.top + r.height / 2 };
    const room = { left: box.left + 4, top: box.top + 4, right: box.left + sc.clientWidth - 4, bottom: box.top + sc.clientHeight - 4 };
    const to = float.spot({ w: refs.acts.offsetWidth, h: refs.acts.offsetHeight }, { ...at, bottom: at.top }, room, { side: row.classList.contains('user') ? 'left' : 'right', align: 'center' });
    // Where neither side has room, still at its height.
    const top = Math.min(Math.max(at.top - to.h / 2, room.top), Math.max(room.top, room.bottom - to.h));
    refs.acts.style.top = `${Math.round(top - box.top + sc.scrollTop)}px`;
    refs.acts.style.left = `${Math.round(to.left - box.left)}px`;
    return true;
  }
  // The pointer over a message: a small pill beside it, out of the thread so nothing in it moves.
  // Followed on every move (cheap: nothing happens until it is over another message), so the pill
  // comes back after a redraw without the pointer having to leave and come back.
  function onHover(e) {
    if (e.pointerType === 'touch' || refs.acts.contains(e.target) || pin) return;   // (a menu about a message is open: nothing moves)
    const row = e.target.closest?.('.bt-msg[data-id]:not(.live):not(.typing)');
    if (row === actsRow) return;
    const entry = row && entryById(row.dataset.id);
    if (!entry || sel.size || !messageItems(entry).length) { hideActs(); return; }
    actsRow = row;
    refs.actReply.hidden = !replyable(entry);
    refs.actReact.hidden = !reactable(entry);
    refs.acts.hidden = false;
    if (!placeActs(row)) hideActs();
  }
  function onContext(e) {
    const row = e.target.closest?.('.bt-msg[data-id]:not(.live):not(.typing)');
    if (!row || sel.size || e.target.closest('a, video, audio, input, textarea')) return;
    if (String(getSelection?.() || '').trim() && row.contains(getSelection().anchorNode)) return;   // copying a selection: the browser's own menu
    if (Date.now() - pressedAt < 700) { e.preventDefault(); return; }                                  // a long press already opened it
    clearTimeout(press?.timer);
    press = null;
    if (messageMenu(row, { x: e.clientX, y: e.clientY })) e.preventDefault();
  }
  // On a touch screen a long press opens the same menu.
  let press = null;
  let pressedAt = 0;
  function onPress(e) {
    if (e.pointerType !== 'touch' || sel.size) return;
    const row = e.target.closest?.('.bt-msg[data-id]:not(.live):not(.typing)');
    if (!row) return;
    const x = e.clientX;
    const y = e.clientY;
    clearTimeout(press?.timer);
    press = { x, y, timer: setTimeout(() => { press = null; if (messageMenu(row, { x, y })) { pressedAt = Date.now(); navigator.vibrate?.(8); } }, 480) };
  }
  function onPressMove(e) {
    if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 10) endPress();
  }
  function endPress() { clearTimeout(press?.timer); press = null; }
  // Copying words picked out of the thread: a link gives its whole address, not the short form its
  // chip shows (its own words and then the address, when it has words), and no line breaks around
  // it. What is between the links is copied as the browser copies it.
  function onCopy(e) {
    const sel = document.getSelection();
    if (!e.clipboardData || !sel || sel.rangeCount !== 1 || sel.isCollapsed) return;
    const range = sel.getRangeAt(0);
    const at = range.commonAncestorContainer;
    const picked = (a) => {
      const r = range.cloneRange();
      if (r.comparePoint(a, 0) >= 0) r.setStart(a, 0);
      if (r.comparePoint(a, a.childNodes.length) <= 0) r.setEnd(a, a.childNodes.length);
      return !!r.toString().trim();
    };
    const one = (at.nodeType === 1 ? at : at.parentElement)?.closest('a.bt-link');
    const links = one ? [one] : [...refs.thread.querySelectorAll('a.bt-link')].filter((a) => range.intersectsNode(a) && a.checkVisibility?.() !== false && picked(a));
    if (!links.length) return;
    const { anchorNode, anchorOffset, focusNode, focusOffset } = sel;
    const words = (r) => { sel.removeAllRanges(); sel.addRange(r); return sel.toString(); };
    let text = '';
    try {
      const left = range.cloneRange();
      links.forEach((a, i) => {
        const before = left.cloneRange();
        before.setEndBefore(a);
        const w = words(before);
        if (text || w.trim()) text += w;                   // not the line break after pictures picked first
        if (links[i - 1]?.nextElementSibling === a && !/\s$/.test(text)) text += '\n';     // tags one under another
        const label = a.querySelector('.bt-link-label')?.textContent.trim();
        text += label ? `${label} (${a.href})` : a.href;
        left.setStartAfter(a);
      });
      text += words(left);
    } finally {
      sel.setBaseAndExtent(anchorNode, anchorOffset, focusNode, focusOffset);
    }
    e.clipboardData.setData('text/plain', text);
    e.preventDefault();
  }
  // Copies from in here when the browser lets a sandboxed frame do it, else asks Beetle to.
  async function copy(text) {
    if (!text) return;
    let done = await navigator.clipboard?.writeText(text).then(() => true, () => false);
    if (!done) done = copyOld(text);
    if (!done) done = await ask('copy', text).then(() => true, () => false);
    toast(done ? 'Copied' : 'That could not be copied here.');
  }
  function copyOld(text) {
    const t = el('textarea', { class: 'bt-sr', 'aria-hidden': 'true' });
    t.value = text;
    document.body.append(t);
    t.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    t.remove();
    return ok;
  }
  // A message far back: the pages before are read until it is there. Said only once it takes a moment,
  // and it can be stopped.
  let seeking = null;
  let seekLater = 0;
  function seek(id) {
    seeking = id;
    clearTimeout(seekLater);
    if (!id) { refs.seek.hidden = true; return; }
    if (refs.seek.hidden) seekLater = setTimeout(() => { refs.seek.hidden = false; }, 250);
  }
  // The original of a quote, a pinned message, one that was found: scrolled to and lit for a moment.
  function jumpTo(id, gone, pages = 0) {
    const node = refs.thread && [...refs.thread.children].find((n) => n.dataset?.id === id && !n.classList.contains('live'));
    // One from further back than what is shown: the pages before are read until it is there (sixty at most).
    if (!node && !gone && state.older && !refs.view && pages < 60) {
      if (!pages) seek(id);
      loadOlder().then((ok) => {
        if (seeking !== id) return;                      // stopped, or another one is looked for
        if (ok) { jumpTo(id, gone, pages + 1); return; }
        seek(null);
        toast('That message couldn’t be loaded.', () => jumpTo(id, gone));
      });
      return;
    }
    seek(null);
    if (!node) { toast(gone || !state.older ? 'That message isn’t here any more.' : 'That message is too far back to show here.'); return; }
    // Going up to it leaves the bottom, even if another message arrives during the jump.
    const sc = refs.messages;
    const r = node.getBoundingClientRect();
    const box = sc.getBoundingClientRect();
    if (sc.scrollTop > 0 && r.top + r.height / 2 < box.top + box.height / 2) { stick = false; glideUntil = 0; }
    const far = Math.abs(r.top - box.top) > box.height * 3;                 // a long way is gone at once, not flown over
    node.scrollIntoView({ block: 'center', behavior: far || reduced() ? 'auto' : 'smooth' });
    node.classList.remove('bt-flash');
    void node.offsetWidth;
    node.classList.add('bt-flash');
    clearTimeout(node.bt_flash);
    node.bt_flash = setTimeout(() => node.classList.remove('bt-flash'), 1100);
  }

  // ---------- replying ----------
  // What is answered goes with the draft Beetle keeps. `quiet`: shown as it was kept, nothing to tell.
  let wantReply = null;                                  // answered by a kept draft, its message not in the thread yet
  function startReply(entryOrId, quiet = false) {
    const id = entryOrId && typeof entryOrId === 'object' ? entryOrId.id : entryOrId;
    const e = entryById(id);
    if (!replyable(e) || !refs.replybar) return false;
    if (init.threadOnly) { ask('reply', id).catch(() => {}); return true; }
    if (editing) endEdit();
    state.reply = e;
    wantReply = null;
    refs.replyWho.textContent = `Replying to ${e.role === 'user' ? 'yourself' : whoName(e)}`;
    refs.replyText.textContent = snippetOf(e);
    if (e.role === 'other') refs.replybar.dataset.tone = toneOf(toneKey(e.from || {})); else delete refs.replybar.dataset.tone;
    refs.replybar.hidden = false;
    if (quiet) return true;
    focusInput();
    keepDraft();
    return true;
  }
  function cancelReply(quiet = false) {
    state.reply = null;
    wantReply = null;
    if (refs.replybar) refs.replybar.hidden = true;
    if (!quiet) keepDraft();
  }
  // The message the next send answers, taken once.
  function takeReply(quiet = false) {
    const id = state.reply?.id || wantReply || null;
    cancelReply(quiet);
    return id;
  }

  // ---------- sending ----------
  // A message shows the moment it is sent, faded and "Sending…", and Beetle's own copy takes its
  // place when it comes back: by the nonce they share, else by its words and time. It never shows twice.
  const outbox = new Map();                              // local id -> what to send again on Retry
  // Beetle keeps each one too, in this browser, until it is sent or let go: a refresh or a crash never
  // loses a message on its way (see restoreOutbox). Not for a silicon's own page: nothing there shows it
  // again, and its code hears of a failed send from beetle.send.
  function box(id, job) { outbox.set(id, job); if (custom.page == null) ask('outbox', 'keep', job).catch(() => {}); }
  function unbox(id) { const job = outbox.get(id); if (outbox.delete(id) && job?.nonce) ask('outbox', 'drop', job.nonce).catch(() => {}); }
  const swapped = new Map();                             // local id -> the entry that took its place
  // When each recent message came, so a thread read again that was already on its way then does
  // not take it back off (see takeHistory).
  const cameAt = new Map();                              // entry id -> Date.now()
  function came(entry) {
    cameAt.delete(entry.id);
    cameAt.set(entry.id, Date.now());
    if (cameAt.size > 200) cameAt.delete(cameAt.keys().next().value);
  }
  // An attachment as the waiting bubble shows it.
  const shownAs = (a) => (a?.sticker ? { kind: 'gif', url: a.sticker.url, preview: a.sticker.url, name: a.sticker.emoji ? `Sticker ${a.sticker.emoji}` : 'Sticker', sticker: a.sticker } : a?.gif ? { kind: 'gif', url: a.gif.url, preview: a.gif.preview_url || a.gif.url, name: a.gif.title || 'GIF', ...(a.gif.width > 0 && a.gif.height > 0 ? { width: a.gif.width, height: a.gif.height } : {}) } : a);
  function deliver(text, attachments = [], { model = state.model, replyTo = null, composer = false } = {}) {
    const nonce = nonceOf();
    const target = replyTo ? entryById(replyTo) : null;
    const local = { id: `local-${nonce}`, role: 'user', text, at: new Date().toISOString(), steps: [], nonce, pending: 'sending' };
    if (attachments.length) local.attachments = attachments.map(shownAs);
    if (replyTo) local.reply = target ? quoteOf(target) : { id: replyTo, text: '', from: null, gone: false };
    // `after`: the message it followed. Only one after that can be its copy (see restoreOutbox).
    box(local.id, { nonce, text, model, attachments, replyTo, at: local.at, after: state.entries.findLast((x) => !isLocal(x))?.id || null });
    if (composer) sentDraft(nonce);
    state.entries.push(local);
    quiet.delete(local.id);
    stick = true;
    renderThread();
    toBottom(false);
    return attempt(local.id);
  }
  async function attempt(id) {
    const job = outbox.get(id);
    const local = entryById(id);
    if (!job || !local) return swapped.get(id) || null;
    try {
      const entry = await ask('send', job.text, job.model, job.attachments, job.replyTo, local.nonce);
      if (state.request) { state.request = false; renderRequest(); }           // writing in it keeps the chat
      outbox.delete(id);
      settle(id, entry);
      return entry;
    } catch (err) {
      const still = entryById(id);
      if (!still) { outbox.delete(id); return swapped.get(id) || null; }       // its copy arrived anyway
      still.pending = 'failed';
      still.problem = err.message;
      sigs.delete(still);
      renderThread();
      throw err;
    }
  }
  function settle(id, entry) {
    const at = state.entries.findIndex((x) => x.id === id);
    if (!entry?.id || !entry.role || String(entry.id).startsWith('dm-sent-')) {
      // Sent, but Beetle could not read it back: the feed brings the real one.
      if (at >= 0) { const local = state.entries[at]; delete local.pending; local.status ||= 'sent'; sigs.delete(local); renderThread(); }
      return;
    }
    tellThread({ type: 'message', entry });
    const dup = state.entries.findIndex((x) => x.id === entry.id);
    if (at >= 0 && dup < 0) {
      came(entry);
      carry(state.entries[at], entry);
      swapped.set(id, entry);
      quiet.add(entry.id);
      state.entries[at] = entry;
      emit('message', entry);
    } else if (at >= 0) {
      state.entries.splice(at, 1);                       // the feed was quicker: its copy is already in
      swapped.set(id, state.entries[dup > at ? dup - 1 : dup]);
    } else if (take(entry) === 'fresh') emit('message', entry);
    renderThread();
  }
  // Where a message from Beetle goes: in place of the one it changes, in place of the bubble shown
  // while it was on its way, or at the end.
  function take(entry) {
    const at = state.entries.findIndex((x) => x.id === entry.id);
    if (at >= 0) { state.entries[at] = merge(state.entries[at], entry); return 'changed'; }
    came(entry);
    if (entry.role === 'user') {
      const mine = waitingFor(entry);
      if (mine >= 0) {
        const was = state.entries[mine];
        carry(was, entry);
        unbox(was.id);
        swapped.set(was.id, entry);
        quiet.add(entry.id);
        state.entries[mine] = entry;
        return 'fresh';
      }
    }
    state.entries.push(entry);
    if (wantReply === entry.id) startReply(entry, true);   // what a kept draft answers, here at last
    return 'fresh';
  }
  // Whether a message from Beetle is the copy of one this page sent: the same nonce when it carries
  // one (a different nonce is a send from somewhere else), else the same words and attachments
  // within a few minutes.
  function sameSend(local, entry) {
    if (entry.nonce) return local.nonce === entry.nonce;
    const t = tsOf(entry.at) || Date.now();
    return String(local.text || '').trim() === String(entry.text || '').trim()
      && (local.attachments || []).length === (entry.attachments || []).length
      && Math.abs((tsOf(local.at) || t) - t) < 5 * MIN;
  }
  // The waiting bubble a message of yours is the copy of (one on its way before one that failed).
  function waitingFor(entry) {
    const list = state.entries;
    const like = (x) => isLocal(x) && sameSend(x, entry);
    const sending = list.findIndex((x) => like(x) && x.pending !== 'failed');
    return sending >= 0 ? sending : list.findIndex(like);
  }
  // A receipt only moves forward, even when an older copy of the message arrives later.
  function merge(old, entry) {
    if (reacting.has(entry.id)) entry = { ...entry, reactions: old.reactions };
    if (old.role !== 'user' || !((RANK[old.status] || 0) > (RANK[entry.status] || 0))) return entry;
    return { ...entry, status: old.status, delivered_at: entry.delivered_at || old.delivered_at, read_at: entry.read_at || old.read_at };
  }
  // A picture shown from this device while it was sent stays shown from there: no second load.
  function carry(local, entry) {
    const a = local.attachments || [];
    const b = entry.attachments || [];
    for (let i = 0; i < Math.min(a.length, b.length); i += 1) {
      if (!a[i]?.url || !b[i]?.url || a[i].kind !== b[i].kind) continue;
      if (kept.has(a[i].url) && !kept.has(b[i].url)) kept.set(b[i].url, kept.get(a[i].url));
      if (painted.has(a[i].url) && !painted.has(b[i].url)) painted.set(b[i].url, painted.get(a[i].url));
      if (shapes.has(a[i].url) && !shapes.has(b[i].url)) shapes.set(b[i].url, shapes.get(a[i].url));
    }
  }
  function retry(id) {
    const local = entryById(id);
    if (notes.has(id)) { retryNote(id); return; }                            // a voice note that did not upload
    if (waits.has(id)) { retryFiles(id); return; }                           // files that did not upload
    if (!local || !outbox.has(id) || local.pending !== 'failed') return;     // one try at a time
    local.pending = 'sending';
    delete local.problem;
    sigs.delete(local);
    renderThread();
    attempt(id).catch((err) => toast(err.message));
  }
  // A message that never went, taken off this page. It was never in Beetle, so nothing else changes.
  async function discard(id) {
    if (!await ask('deleteUnsent').catch(() => false)) return;
    const local = entryById(id);
    if (!local || local.pending !== 'failed') return;
    if (notes.has(id)) { ask('voice', 'drop', notes.get(id).ref).catch(() => {}); notes.delete(id); }
    for (const t of waits.get(id)?.items || []) if (t.status === 'uploading' && t.ref) ask('uploadStop', t.ref).catch(() => {});
    waits.delete(id);
    unbox(id);
    state.entries = state.entries.filter((x) => x.id !== id);
    renderThread();
  }
  // When the chat is drawn: messages sent from this browser before (a refresh, a crash) that Beetle
  // never confirmed. One the thread has went after all, and is let go; any other shows again as not
  // delivered, to be sent again with the same nonce, so it can never arrive twice. `list`: those sent
  // from the chat this one replaced while it was drawn. One still on its way there shows as sending.
  function restoreOutbox(list = init.outbox) {
    const used = new Set();                              // each message in the thread is the copy of one at most
    for (const job of Array.isArray(list) ? list : []) {
      const id = `local-${job?.nonce}`;
      if (!job?.nonce || outbox.has(id) || entryById(id)) continue;
      const local = { id, role: 'user', text: String(job.text || ''), at: job.at || new Date().toISOString(), steps: [], nonce: job.nonce, pending: job.sending ? 'sending' : 'failed' };
      const atts = Array.isArray(job.attachments) ? job.attachments : [];
      if (atts.length) local.attachments = atts.map(shownAs);
      // Only a message after the one it followed: the same words said before are another message.
      const from = job.after ? state.entries.findIndex((x) => x.id === job.after) : -1;
      const copy = state.entries.find((y, i) => i > from && y.role === 'user' && !isLocal(y) && !used.has(y) && sameSend(local, y));
      if (copy) { used.add(copy); ask('outbox', 'drop', job.nonce).catch(() => {}); continue; }
      if (job.replyTo) { const t = entryById(job.replyTo); local.reply = t ? quoteOf(t) : { id: job.replyTo, text: '', from: null, gone: false }; }
      outbox.set(id, { ...job, attachments: atts });
      const t = tsOf(local.at);
      let i = state.entries.length;
      while (i > 0 && tsOf(state.entries[i - 1].at) > t) i -= 1;
      state.entries.splice(i, 0, local);
    }
  }
  function submit(ev) {
    ev?.preventDefault?.();
    const text = refs.input.value.trim();
    if (editing) { saveEdit(text); return; }
    if (command(text)) return;                           // "/call", "/gif cats": done here, not sent
    tally('composer.send');
    // Files still uploading go with it: the message shows in the thread now, and is sent once they are up.
    if (text.length > 40000) { toast('That message is too long (40,000 characters at most).'); return; }
    if (tray.some((t) => !t.attachment) && refs.thread && canTalk()) {
      retryTray();
      const items = tray.splice(0);
      closePop();
      refs.input.value = '';
      grow();
      renderTray();
      typingStop();
      deliverFiles(text, items, takeReply(true));
      renderSend();
      focusInput();
      return;
    }
    const files = tray.filter((t) => t.status === 'ready');
    // Only the stop button stops a reply. Enter in an empty box does nothing, so it can't cut one off by accident.
    if (!text && !files.length) { if (state.live && !chatMode && ev?.type !== 'keydown') beetle.stop().catch((e) => toast(e.message)); return; }
    if (!canTalk()) return;
    closePop();
    // Pictures being sent show at once, from this device: the field has already drawn them.
    for (const t of files) if (t.thumb && t.attachment?.url) { kept.set(t.attachment.url, Promise.resolve(t.thumb)); painted.set(t.attachment.url, t.thumb); }
    refs.input.value = '';
    tray.length = 0;
    grow();
    renderTray();
    typingStop();
    deliver(text, files.map((t) => t.attachment), { replyTo: takeReply(true), composer: true }).catch((err) => toast(err.message));
    renderSend();
    focusInput();
  }

  // While you type, the other side may see dots too: Beetle is told at most every three seconds,
  // and told you stopped when you send, clear the box, leave it, or pause for a while.
  let typingOn = false;
  let typingSent = 0;
  let typingIdle = null;
  let typingGone = false;                                // this Beetle can't pass it on
  function typingPing() {
    if (typingGone) return;
    if (!refs.input.value.trim()) { typingStop(); return; }
    clearTimeout(typingIdle);
    typingIdle = setTimeout(typingStop, 6000);
    if (typingOn && Date.now() - typingSent < 3000) return;
    typingOn = true;
    typingSent = Date.now();
    ask('typing', true).catch((e) => { if (/has no "typing"/.test(e.message)) typingGone = true; });
  }
  function typingStop() {
    clearTimeout(typingIdle);
    if (!typingOn) return;
    typingOn = false;
    typingSent = 0;
    ask('typing', false).catch(() => {});
  }

  // After a good while of talking, one hint that the silicon can restyle this chat. It goes for
  // good once it is used or closed, and never shows for a chat that was already restyled.
  function renderNudge() {
    if (!refs.nudge) return;
    let asked = 0;
    let answered = 0;
    for (const e of state.entries) { if (e.role === 'user') asked += 1; else if (e.role === 'silicon' && e.text) answered += 1; }
    const show = state.nudge && !chatMode && !guest && !hiddenPart('nudge') && !(custom.version > 0) && Math.min(asked, answered) >= 12 && !state.live;
    if (show === !refs.nudge.hidden) return;
    refs.nudge.hidden = !show;
    if (!show) return;
    refs.nudge.replaceChildren(
      ic('paint-brush'),
      el('div', { class: 'bt-nudge-text' }, el('strong', {}, 'Ask your silicon to customize this chat'), el('span', {}, 'It can change the colours, the layout, and add things that fit what you talk about.')),
      el('button', { type: 'button', class: 'bt-nudge-go', onclick: () => {
        state.nudge = false;
        ask('nudge', 'used').catch(() => {});
        refs.nudge.hidden = true;
        refs.input.value = NUDGE_TEXT;
        typed();
        focusInput();
      } }, 'Write it for me'),
      el('button', { type: 'button', class: 'bt-tool', title: 'Don’t show this again', 'aria-label': 'Don’t show this again', onclick: () => { state.nudge = false; ask('nudge', 'closed').catch(() => {}); refs.nudge.hidden = true; } }, ic('x')));
  }

  // A chat from another person who uses this Beetle listed itself: until the carbon keeps it or
  // removes it (or writes in it, which keeps it), a quiet bar above the composer asks which.
  let requestBusy = false;
  function renderRequest() {
    if (!refs.request) return;
    const show = state.request && chatMode && !isGroup();
    refs.request.hidden = !show;
    if (!show) { refs.request.replaceChildren(); return; }
    const name = state.title || 'This person';
    const act = (what) => async () => {
      if (requestBusy) return;
      requestBusy = true;
      // Kept at once: the bar goes, and comes back only if Beetle could not keep the chat.
      if (what === 'keep') { state.request = false; renderRequest(); } else refs.request.classList.add('busy');
      try {
        await ask('request', what);
      } catch (err) {
        if (what === 'keep') { state.request = true; requestBusy = false; renderRequest(); }
        toast(err?.message || 'That didn’t work. Try again.');
      } finally {
        requestBusy = false;
        refs.request.classList.remove('busy');
      }
    };
    refs.request.setAttribute('aria-label', `${name} isn’t in your contacts`);
    refs.request.replaceChildren(
      el('div', { class: 'bt-request-text' }, el('strong', {}, name), el('span', {}, 'isn’t in your contacts')),
      el('button', { type: 'button', class: 'bt-request-no', onclick: () => ask('block').catch((e) => toast(e.message)) }, 'Block'),
      el('button', { type: 'button', class: 'bt-request-no', onclick: act('remove') }, 'Decline'),
      el('button', { type: 'button', class: 'bt-request-yes', onclick: act('keep') }, 'Accept'));
  }

  let toastTimer = null;
  // `again`: what failed can be tried again from the note itself.
  function toast(text, again = null, label = 'Try again') {
    document.querySelector('.bt-toast')?.remove();
    const retryable = typeof again === 'function';
    const t = el('div', { class: `bt-toast${retryable ? ' act' : ''}`, role: retryable ? 'alert' : 'status' }, el('span', {}, String(text)),
      retryable ? el('button', { type: 'button', onclick: () => { t.remove(); again(); } }, label) : null);
    // Under the banners of calls coming in, while any shows.
    float(t, null, { side: 'top', edge: 14, from: () => { const low = parseFloat(document.documentElement.style.getPropertyValue('--ringings-bottom')); return low ? low + 8 : 14; } });
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.remove(), retryable ? 8000 : 4200);
  }

  function renderAll() { renderStatus(); renderModel(); renderThread(); renderSend(); }
  // Muted (in the list, or in Chat info): the bell in the header says so, and a press on it unmutes.
  // Shown at once; put back if Beetle could not keep it.
  function renderMute() { if (refs.mute) refs.mute.hidden = !state.muted; }
  function setMute(on) {
    const was = state.muted;
    state.muted = !!on;
    renderMute();
    ask('mute', !!on).catch((e) => { state.muted = was; renderMute(); toast(e.message, () => setMute(on)); });
  }

  // ---------- what Beetle tells the chat ----------
  function onEvent(ev) {
    calls?.told(ev);
    switch (ev.type) {
      case 'model':
        state.model = ev.name;
        renderModel();
        emit('model', ev.name);
        break;
      case 'status':
        state.status = ev.status;
        if (ev.models) { state.models = ev.models; if (!state.models.names.includes(state.model)) state.model = state.models.default; }
        renderStatus(); renderModel(); emit('status', ev.status);
        break;
      case 'doing': state.status = { ...state.status, doing: ev.doing || null }; renderStatus(); emit('status', state.status); break;
      case 'message': {
        const { changed, ...entry } = ev.entry;
        pinSeen(entry);
        // An old message handed over again (someone reacted to it) that is not among those read here: not a new one.
        if (changed && !state.entries.some((x) => x.id === entry.id)) break;
        stoppedTyping(entry);
        const how = take(entry);
        if (entry.role === 'divider') state.live = null;
        if (how === 'fresh') slowly(true);
        renderThread();
        if (how === 'fresh') arrived(entry);
        if (how === 'fresh' || changed) emit('message', entry);
        break;
      }
      case 'message.gone':
        if (pins.list.some((x) => x.id === ev.id)) pinSeen({ id: ev.id, pinned: null });
        if (!state.entries.some((x) => x.id === ev.id || (x.reply?.id === ev.id && !x.reply.gone))) break;      // deleted from here: already out
        dropEntry(ev.id);
        renderThread(); syncSel(); emit('message.gone', { id: ev.id });
        break;
      case 'history':
        takeHistory(ev.entries, ev.older);
        setTimeout(fillOlder);
        loadPins();                                      // pinned or unpinned while the thread was away
        // Beetle hands the thread over only after a read that worked: what kept the chat from talking is over.
        if (state.problem) { state.problem = ''; renderStatus(); }
        // A silicon's thread read again also says whether it is still working on a reply.
        if (!chatMode && 'live' in ev) { state.live = ev.live || null; liveView = null; slowly(false); renderStatus(); }
        if ('blocked' in ev) state.blocked = ev.blocked || null;
        renderThread();
        emit('history', { entries: state.entries.slice() });
        break;
      case 'blocked':                                    // whether the silicon can think: null when it can
        state.blocked = ev.blocked || null;
        renderThread();
        break;
      case 'reaction':
        if (!reacting.has(ev.id)) setReactions(ev.id, ev.reactions);
        break;
      case 'jump':                                       // a message picked in a search, a pin, what was shared
        if (!refs.view && refs.thread) jumpTo(String(ev.id || ''));
        break;
      case 'people':                                     // someone was saved or renamed: mentions are named again
        loadFolk();
        break;
      case 'receipt': {
        const e = entryById(ev.id);
        if (e && e.role === 'user') {
          bump(e, ev.status, ev.at);
          renderReceipt();
        } else if (!e && (RANK[ev.status] || 0) > (RANK[early.get(ev.id)?.status] || 0)) {
          early.set(ev.id, { status: ev.status, at: ev.at });
          if (early.size > 50) early.delete(early.keys().next().value);
        }
        emit('receipt', { id: ev.id, status: ev.status, at: ev.at });
        break;
      }
      case 'typing':
        setTyping(ev.who, !!ev.on);
        emit('typing', { who: ev.who, on: !!ev.on });
        break;
      case 'request':
        state.request = !!ev.on;
        renderRequest();
        break;
      case 'members':
        if (Array.isArray(ev.members)) state.members = ev.members.slice();
        if (ev.title) {
          state.title = ev.title;
          if (!custom.title && refs.name) {
            refs.name.textContent = ev.title;
            refs.input.placeholder = `Message ${ev.title}`;
            refs.input.setAttribute('aria-label', `Message ${ev.title}`);
            if (state.request) renderRequest();
          }
        }
        refs.app?.classList.toggle('bt-group', isGroup());
        if (refs.id && init.chat?.kind === 'group') refs.id.title = whoIsIn() || '';
        renderThread();
        emit('members', { members: state.members.slice(), title: state.title });
        break;
      // Esc, pressed outside this frame.
      case 'escape':
        if (escape()) ask('escape', true).catch(() => {});
        else if (refs.view) tellThread({ type: 'escape' });
        else ask('escape', false).catch(() => {});
        break;
      case 'focus':
        // Beetle gave this chat the keyboard: the message box takes it, unless something in here has it.
        if (!document.activeElement || document.activeElement === document.body) focusInput({ preventScroll: true });
        break;
      case 'shown':
        // The tab was kept in the background and is on screen again.
        requestAnimationFrame(() => { grow(); if (stick) toBottom(false); else if (refs.messages) showPills(); });
        emit('shown', {});
        break;
      case 'unavailable':
        state.problem = ev.message || 'This chat is not available right now.';
        renderStatus();
        break;
      case 'turn.start':
        state.live = { id: ev.turn.id, startedAt: ev.turn.startedAt, steps: [], text: '' };
        slowly(true);
        renderStatus(); renderLive(); emit('turn', { state: 'start', id: ev.turn.id });
        break;
      case 'turn.step': {
        if (!state.live) state.live = { id: ev.turnId, startedAt: new Date().toISOString(), steps: [], text: '' };
        const at = state.live.steps.findIndex((x) => x.id === ev.step.id);
        if (at >= 0) state.live.steps[at] = ev.step; else state.live.steps.push(ev.step);
        slowly(true);
        renderLive(); emit('turn', { state: 'step', step: ev.step });
        break;
      }
      case 'turn.text':
        if (!state.live) state.live = { id: ev.turnId, startedAt: new Date().toISOString(), steps: [], text: '' };
        state.live.text += ev.delta;
        slowly(true);
        renderLive(); emit('turn', { state: 'text', delta: ev.delta, text: state.live.text });
        break;
      case 'turn.end': {
        state.live = null;
        liveView = null;
        if (!chatMode) stoppedTyping({ role: 'silicon' });
        const how = ev.entry ? take(ev.entry) : null;
        renderStatus();
        if (!ev.entry || onlyWorked(ev.entry)) settled(renderThread); else renderThread();
        if (how === 'fresh' && bubbly(ev.entry)) arrived(ev.entry);
        emit('turn', { state: 'end', entry: ev.entry || null });
        if (ev.entry) emit('message', ev.entry);
        break;
      }
      case 'standard': if (std) { std.update(ev.standard, ev.version); placeStandard(); } break;
      case 'storage':
        if (ev.value == null) delete state.storage[ev.key]; else state.storage[ev.key] = ev.value;
        std?.changed(ev.key);
        emit('storage', { key: ev.key, value: ev.value });
        break;
      case 'toast':
        toast(ev.text);
        break;
      case 'voice.level':
        voiceLevel(ev.level);
        break;
      case 'voice.cancelled':
        // Leaving the chat, or recording in another one, ended this voice note.
        if (voice) endVoice();
        break;
      case 'upload.progress': {
        const t = tray.find((x) => x.ref === ev.ref && x.status === 'uploading');
        if (!t) {                                          // one of a message already in the thread
          for (const job of waits.values()) { const w = job.items.find((x) => x.ref === ev.ref); if (w) w.sent = Math.max(w.sent || 0, Math.min(w.size, Number(ev.sent) || 0)); }
          paintWait(ev.ref);
          break;
        }
        t.sent = Math.max(t.sent, Math.min(t.size, Number(ev.sent) || 0));
        paintUpload(t);
        break;
      }
      // A voice note shown in the thread, asked for by the chat this one replaced: how its upload went.
      case 'voice.done':
        noteReady(`local-${ev.ref}`, ev.attachment);
        break;
      case 'voice.failed':
        noteFailed(`local-${ev.ref}`, ev.problem, true);
        break;
      // Messages the carbon just agreed to delete: out of the thread while Beetle deletes them.
      case 'delete.going':
        if (Array.isArray(ev.ids)) hideGoing(ev.ids.map(String));
        break;
      // There is somebody here who can be called with video.
      case 'video':
        state.video = !!ev.on;
        if (refs.video && !hiddenPart('call')) refs.video.hidden = !state.video;
        break;
      // Muted or not, as the list has it.
      case 'shut':
        state.shut = ev.shut || null;
        renderShut();
        break;
      case 'muted':
        state.muted = !!ev.on;
        renderMute();
        break;
      case 'voice.kept':
        // A voice note not sent yet, from before this chat was drawn again: still uploading, or to be
        // sent again or thrown away. Not over one being recorded here.
        if (voice && !voice.unsent) break;
        if (!refs.rec) { toast('Your voice note didn’t go out, and we couldn’t keep it. We’re sorry.'); ask('voice', 'cancel').catch(() => {}); break; }
        clearInterval(voice?.tick);
        voice = { began: 0, tick: 0, busy: !!ev.sending, unsent: true };
        refs.form.classList.add('recording');
        refs.rec.hidden = false;
        refs.rec.classList.toggle('unsent', !ev.sending);
        refs.recMeter.replaceChildren();
        refs.recTime.textContent = ev.sending ? 'Sending…' : NOT_YET;
        refs.recSend.disabled = !!ev.sending;
        break;
      case 'attach.files':
        if (!refs.input || !canTalk() || state.request) toast('This chat can’t accept files right now.');
        else if (editing || voice) toast('Finish editing or recording before attaching files.');
        else addFiles(ev.files);
        break;
      case 'draft.status':
        if (refs.draftStatus) refs.draftStatus.hidden = !ev.failed;
        break;
      case 'draft.retry':
        if (navigator.onLine && tray.some((t) => t.status === 'failed' && !t.refused)) retryTray(true);
        break;
      case 'draft':
        // This chat's draft, changed in another window, or typed in the chat this one replaced.
        takeDraft(ev.draft, !!ev.mine);
        break;
      case 'outbox.gone': {
        // Sent or deleted in another window: not offered here again.
        const id = `local-${ev.nonce}`;
        if (entryById(id)?.pending !== 'failed') break;
        outbox.delete(id);
        state.entries = state.entries.filter((x) => x.id !== id);
        renderThread();
        break;
      }
      case 'outbox.kept':
        // Sent from the chat this one replaced while it was being drawn: shown here too.
        if (!refs.thread) break;
        restoreOutbox(ev.jobs);
        renderThread();
        break;
      case 'outbox.sent': {
        // A send asked by the chat this one replaced went: the message takes its bubble's place.
        const id = `local-${ev.nonce}`;
        if (!entryById(id)) break;
        outbox.delete(id);
        settle(id, ev.entry);
        break;
      }
      case 'outbox.failed': {
        // ...or did not: not delivered, to be sent again.
        const local = entryById(`local-${ev.nonce}`);
        if (local?.pending !== 'sending') break;
        local.pending = 'failed';
        local.problem = String(ev.problem || '');
        sigs.delete(local);
        renderThread();
        break;
      }
      case 'layout':
        if (refs.back) refs.back.hidden = !ev.back;
        break;
      case 'look':
        setLook(ev);
        break;
      case 'inset':
        setInset(ev.top);
        float.again();
        break;
      case 'card.again':                                         // it has a new name
        if (cards.delete(ev.link)) for (const a of refs.thread?.querySelectorAll('a.bt-link') || []) if (a.href === ev.link) { a.classList.remove('named'); (a.classList.contains('big') ? carded : titled)(a.parentNode); }
        break;
      default:
        emit(ev.type, ev);
    }
  }
  // The thread read again (after a dropped connection): what is waiting to be sent, the record of a
  // silicon's work that only this page saw, and what the feed brought meanwhile are kept; receipts
  // already seen stay.
  function takeHistory(list, older) {
    const old = new Map(state.entries.map((x) => [x.id, x]));
    const fresh = (list || []).map((x) => (old.has(x.id) ? merge(old.get(x.id), x) : x));
    const ids = new Set(fresh.map((x) => x.id));
    // A refresh only covers the newest page. Keep earlier pages and their cursor when the
    // histories overlap, but let a replacement history or a deletion in the new page win.
    const cut = older ? state.entries.findIndex((x) => ids.has(x.id)) : -1;
    const head = cut > 0 ? state.entries.slice(0, cut).filter((x) => !isLocal(x) && tsOf(x.at) <= tsOf(fresh[0].at)) : [];
    if (head.length) {
      for (const x of head) ids.add(x.id);
      fresh.unshift(...head);
    } else state.older = older || null;
    // A message newer than all of it that came in the last minute came while it was being read: it
    // stays too. Anything older that it lacks was deleted meanwhile.
    const newest = fresh.reduce((m, y) => Math.max(m, tsOf(y.at)), 0);
    const meanwhile = (x) => tsOf(x.at) > newest && Date.now() - (cameAt.get(x.id) || 0) < MIN;
    const extra = state.entries.filter((x) => !ids.has(x.id) && (isLocal(x) || workOnly(x) || meanwhile(x)));
    state.entries = fresh;
    const used = new Set();                              // each copy stands for one waiting bubble
    for (const x of extra) {
      if (isLocal(x)) {
        const copyAt = fresh.findIndex((y, i) => y.role === 'user' && !used.has(i) && !old.has(y.id) && sameSend(x, y));
        if (copyAt >= 0) { used.add(copyAt); carry(x, fresh[copyAt]); unbox(x.id); swapped.set(x.id, fresh[copyAt]); quiet.add(fresh[copyAt].id); continue; }
      }
      const t = tsOf(x.at);
      let i = state.entries.length;
      while (i > 0 && tsOf(state.entries[i - 1].at) > t) i -= 1;
      state.entries.splice(i, 0, x);
    }
    if (wantReply) startReply(wantReply, true);          // what a kept draft answers, if it is here now
  }

  if (custom.page == null) {
    mount();
    mountBlocks();
    if (init.open) { if (std && !init.threadOnly) std.act(init.open, '', true); document.getElementById(init.open)?.show?.(); }   // a picture of what a button opens (server/interface-shot.js)
    window.addEventListener('resize', grow);
  } else { root.classList.add('bt-own'); renderThread(); }   // the silicon's own page scrolls like any page; Beetle still says when it can't think
  // Safari on a phone shows a press (:active) only where something listens for touches.
  document.addEventListener('touchstart', () => {}, { passive: true });
  // A press on a mention says who it is.
  const whoIs = (e) => {
    const n = e.target.closest?.('.bt-mention[data-who]');
    if (!n || e.defaultPrevented || (e.type === 'keydown' && e.key !== 'Enter' && e.key !== ' ')) return;
    e.preventDefault();
    ask('who', n.dataset.who).catch((err) => toast(err.message));
  };
  document.addEventListener('click', whoIs);
  document.addEventListener('keydown', whoIs);
  // Links open outside the chat, except what Beetle shows itself (opensHere): beside the chat, or as
  // a window. If Beetle can't after all, the link opens in a tab as any other.
  document.addEventListener('click', (e) => {
    const a = e.target.closest?.('a[href]');
    if (!a || !/^https?:/.test(a.getAttribute('href'))) return;
    if (!a.target) a.target = '_blank';
    if (e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || !opensHere(a.href)) return;
    e.preventDefault();
    const tab = () => window.open(a.href, '_blank', 'noopener,noreferrer');
    ask('open', a.href).then((ok) => { if (!ok) tab(); }, tab);
  });
  Promise.race([dressed, new Promise((done) => { setTimeout(done, 700); })]).then(() => {
    root.classList.add('bt-on');
    parent.postMessage({ beetle: 1, ready: true }, '*');
    renderRequest();
    renderShut();
    if (refs.input) { grow(); focusInput({ preventScroll: true }); toBottom(false); fillOlder(); }
  });
})();
