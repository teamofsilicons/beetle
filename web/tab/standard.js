// Draws the standard part of an interface (docs/standard-interface.md): buttons in the chat, and
// panels as dialogs, a column beside the messages, or a strip along the top. It runs none of a
// silicon's code: the description was checked by Beetle, and every word of it is set as text.
//
// tab.js makes one with what the chat it is in can do (`host`), and places what it gives back.
window.beetleStandard = (host) => {
  let { standard: std, version } = host;
  const { el, ic } = host;
  const TONES = { blue: ['#0562ef', '#074db7', '#e1ecfd'], violet: ['#7747ff', '#5528ce', '#ede7ff'], green: ['#0db879', '#087c54', '#def6ee'], amber: ['#f3ad20', '#9c6300', '#fdf2db'], orange: ['#f48120', '#aa4700', '#feefe2'], coral: ['#f15f55', '#b92c27', '#fde9e7'], rose: ['#ed4e9d', '#ae2570', '#fde6f1'], gray: ['#737373', '#353535', '#f3f3f3'] };
  const INKS = { ink: 'var(--text)', muted: 'var(--muted)', faint: 'var(--fainter)', white: '#fff', black: '#181818' };
  // A colour as words are written in it, and as a ground or a fill.
  const ink = (c) => (TONES[c] ? TONES[c][1] : INKS[c] || c || '');
  const fill = (c) => (TONES[c] ? TONES[c][0] : c === 'muted' ? 'var(--panel-2)' : INKS[c] || c || '');
  const px = (n) => (n == null ? '' : `${n}px`);
  const newId = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`);

  // ---------- values ----------

  const drawn = new Map();                                // storage key -> what draws a part again when it changes
  const stored = (key) => (key ? host.get(key) : undefined);
  const onKey = (key, fn) => { if (key) { if (!drawn.has(key)) drawn.set(key, new Set()); drawn.get(key).add(fn); } };
  // Parts of a panel that was closed or drawn again are let go.
  const redraw = (key) => { for (const fn of [...(drawn.get(key) || [])]) if (fn() === false) drawn.get(key).delete(fn); };
  const live = (node, fn) => () => { if (!node.isConnected && node.dataset.was) return false; if (node.isConnected) node.dataset.was = '1'; fn(); return true; };

  // It is starting: Beetle keeps the tap till it is up.
  const later = (r) => `${host.nameOf(r.by) || 'The silicon'} is starting. It will hear this.`;

  // Shown at once, then sent; put back when Beetle could not keep it.
  async function put(panel, part, key, next, body) {
    const was = stored(key);
    if (key) { host.set(key, next); redraw(key); }
    try {
      const r = await host.tap({ id: newId(), version, panel: panel.id, part: part.id, ...body });
      if (r?.why) host.toast(r.why);
      else if (r?.later) host.toast(later(r));
      return r;
    } catch (e) {
      if (key) { host.set(key, was); redraw(key); }
      host.toast(e.message);
      return null;
    }
  }
  async function press(body, button) {
    button?.setAttribute('loading', '');
    try {
      const r = await host.tap({ id: newId(), version, ...body });
      host.toast(r?.why || (r?.later ? later(r) : `Sent to ${host.nameOf(r?.by) || 'the silicon'}`));
      return true;
    } catch (e) { host.toast(e.message); return false; } finally { button?.removeAttribute('loading'); }
  }

  // ---------- the parts of a panel ----------

  const ALIGN = { start: 'flex-start', center: 'center', end: 'flex-end', stretch: 'stretch' };
  function dress(node, p) {
    const s = node.style;
    if (p.color) s.color = ink(p.color);
    if (p.size) s.fontSize = px(p.size);
    if (p.weight) s.fontWeight = { regular: 400, medium: 500, bold: 600 }[p.weight];
    if (p.align) s.textAlign = p.align;
    return node;
  }
  // The colour a control is drawn in, with words that read on it.
  function tint(node, c) {
    if (!c) return node;
    const at = fill(c);
    for (const n of ['--accent', '--primary']) node.style.setProperty(n, at);
    const on = host.inkOn(at);
    if (on) for (const n of ['--accent-text', '--accent-foreground']) node.style.setProperty(n, on);
    return node;
  }
  const kids = (panel, p) => (p.children || []).map((c) => part(panel, c)).filter(Boolean);
  function box(panel, p) {
    const n = el('div', { class: `bt-p ${p.type}` }, kids(panel, p));
    const s = n.style;
    if (p.gap != null) s.gap = px(p.gap);
    if (p.pad) s.padding = px(p.pad);
    if (p.radius != null) s.borderRadius = px(p.radius);
    if (p.width) s.width = px(p.width);
    if (p.height) s.height = px(p.height);
    if (p.bg) {
      s.background = fill(p.bg);
      const on = host.inkOn(fill(p.bg));
      if (on) { s.color = on; s.setProperty('--text', on); }
    }
    if (p.type === 'grid') s.gridTemplateColumns = `repeat(${p.columns || 2}, minmax(0, 1fr))`;
    if (p.align) s.alignItems = ALIGN[p.align];
    if (p.spread) s.justifyContent = 'space-between';
    if (p.tap || p.link) {
      n.classList.add('tap');
      n.tabIndex = 0;
      n.setAttribute('role', p.link ? 'link' : 'button');
      const go = () => (p.link ? host.open(p.link) : press({ panel: panel.id, part: p.tap }));
      n.addEventListener('click', (e) => { if (!e.target.closest('sx-button, sx-checkbox, sx-switch, sx-input, sx-select, .bt-p.tap') || e.target.closest('.bt-p.tap') === n) go(); });
      n.addEventListener('keydown', (e) => { if (e.target === n && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); go(); } });
    }
    return n;
  }
  const left = (to) => {
    const s = Math.max(0, Math.round((Date.parse(to) - Date.now()) / 1000));
    const [d, h, m] = [Math.floor(s / 86400), Math.floor((s % 86400) / 3600), Math.floor((s % 3600) / 60)];
    return d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : m ? `${m}:${String(s % 60).padStart(2, '0')}` : `${s}s`;
  };
  const svg = (tag, attrs) => { const n = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); return n; };

  const DRAW = {
    text(panel, p) {
      const n = dress(el('div', { class: `bt-p text${p.mono ? ' mono' : ''}${p.strike ? ' strike' : ''}` }), p);
      if (p.lines) { n.classList.add('clamp'); n.style.webkitLineClamp = p.lines; }
      const show = () => { const v = stored(p.key); n.textContent = ['string', 'number'].includes(typeof v) ? String(v) : p.text; };
      show();
      onKey(p.key, live(n, show));
      return n;
    },
    countdown(panel, p) {
      const n = dress(el('div', { class: 'bt-p text num' }), p);
      const show = () => { const over = Date.parse(p.to) <= Date.now(); n.textContent = over ? p.done || 'Now' : left(p.to); return over; };
      if (!show()) { const t = setInterval(() => { if ((!n.isConnected && n.dataset.was) || show()) clearInterval(t); else if (n.isConnected) n.dataset.was = '1'; }, 1000); }
      return n;
    },
    icon(panel, p) { const n = el('sx-icon', { name: p.icon, size: p.size || 20, class: 'bt-p' }); n.style.color = ink(p.color) || 'var(--muted)'; return n; },
    image(panel, p) {
      const n = el('img', { class: 'bt-p image', src: p.url, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' });
      Object.assign(n.style, { width: px(p.width) || '100%', height: px(p.height), borderRadius: px(p.radius), objectFit: p.fit || 'cover' });
      n.addEventListener('error', () => n.remove(), { once: true });
      return n;
    },
    progress(panel, p) {
      const at = () => { const v = stored(p.key); return Math.min(1, Math.max(0, typeof v === 'number' ? v : p.value ?? 0)); };
      if (p.style === 'ring') {
        const size = p.size || 56;
        const w = Math.max(3, size / 10);
        const r = (size - w) / 2;
        const n = el('div', { class: 'bt-p ring', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-label': p.label || 'Progress' });
        n.style.cssText = `width: ${size}px; height: ${size}px`;
        const s = svg('svg', { viewBox: `0 0 ${size} ${size}` });
        const ring = { cx: size / 2, cy: size / 2, r, fill: 'none', 'stroke-width': w };
        const arc = svg('circle', { ...ring, pathLength: 100, 'stroke-linecap': 'round', transform: `rotate(-90 ${size / 2} ${size / 2})` });
        arc.style.stroke = fill(p.color) || 'var(--accent)';
        s.append(svg('circle', { ...ring, class: 'track' }), arc);
        const words = el('span', {});
        n.append(s, words);
        const show = () => { const v = Math.round(at() * 100); arc.setAttribute('stroke-dasharray', `${v} 100`); arc.style.opacity = v ? 1 : 0; words.textContent = p.label || `${v}%`; n.setAttribute('aria-valuenow', v); };
        show();
        onKey(p.key, live(n, show));
        return n;
      }
      const n = tint(el('sx-progress', { class: 'bt-p', max: '1', value: String(at()), label: p.label || null, 'show-value': !!p.label }), p.color);
      onKey(p.key, live(n, () => n.setAttribute('value', String(at()))));
      return n;
    },
    chart(panel, p) {
      const n = el('div', { class: 'bt-p chart', role: 'img', 'aria-label': 'Chart' });
      const h = p.height || 80;
      const show = () => {
        const v = stored(p.key);
        const values = (Array.isArray(v) && v.length && v.every((x) => Number.isFinite(x)) ? v.slice(0, 60) : p.values || []).map(Number);
        const most = p.max || Math.max(...values, 0) || 1;
        const c = fill(p.color) || 'var(--accent)';
        n.replaceChildren();
        if (p.kind === 'line') {
          const low = Math.min(...values, 0);
          const y = (x) => 96 - ((x - low) / ((most - low) || 1)) * 92;
          const s = svg('svg', { viewBox: '0 0 100 100', preserveAspectRatio: 'none' });
          s.style.height = px(h);
          const line = svg('polyline', { points: values.map((x, i) => `${values.length > 1 ? (i / (values.length - 1)) * 100 : 50},${y(x)}`).join(' '), fill: 'none', 'stroke-width': 2, 'vector-effect': 'non-scaling-stroke', 'stroke-linejoin': 'round', 'stroke-linecap': 'round' });
          line.style.stroke = c;
          s.append(line);
          n.append(s);
        } else {
          n.append(el('div', { class: 'bars', style: `height: ${h}px` }, values.map((x) => { const bar = el('i', { title: String(x) }); bar.style.height = `${Math.max(x > 0 ? 3 : 0, Math.min(100, (x / most) * 100))}%`; bar.style.background = c; return el('span', {}, bar); })));
        }
        if (p.labels) n.append(el('div', { class: 'labels' }, values.map((_, i) => el('span', {}, p.labels[i] || ''))));
        n.setAttribute('aria-label', `Chart: ${values.join(', ')}`);
      };
      show();
      onKey(p.key, live(n, show));
      return n;
    },
    check: (panel, p) => tick('sx-checkbox', panel, p),
    toggle: (panel, p) => tick('sx-switch', panel, p),
    button(panel, p) {
      const n = tint(el('sx-button', { class: 'bt-p', kind: { fill: 'primary', plain: 'ghost' }[p.style] || 'soft', icon: p.icon || null, 'aria-label': p.label || p.icon }, p.label || ''), p.color);
      if (p.color && p.style !== 'fill') n.style.setProperty('--text', ink(p.color));
      n.addEventListener('click', async () => {
        if (n.hasAttribute('loading')) return;
        const box = n.closest('sx-dialog');
        if (p.opens) { if (p.closes) box?.close(); openPanel(p.opens); return; }
        if (p.link) host.open(p.link);
        if (p.sends && !(await host.send(p.sends))) return;
        if (p.tells && !(await press({ panel: panel.id, part: p.id }, n))) return;
        if (p.closes) box?.close();
      });
      return n;
    },
    spacer(panel, p) { const n = el('div', { class: 'bt-p spacer' }); if (p.size) n.style.flex = `0 0 ${p.size}px`; return n; },
    divider(panel, p) { const n = el('hr', { class: 'bt-p' }); if (p.color) n.style.background = fill(p.color); return n; },
    pages(panel, p) {
      const pages = kids(panel, p);
      let at = 0;
      const dots = pages.map((_, i) => el('button', { type: 'button', 'aria-label': `Page ${i + 1}`, onclick: () => go(i) }));
      const go = (i) => { at = i; pages.forEach((x, k) => { x.hidden = k !== at; }); dots.forEach((d, k) => d.setAttribute('aria-current', String(k === at))); };
      go(0);
      return el('div', { class: 'bt-p pages' }, pages, p.dots === false ? null : el('div', { class: 'dots' }, dots));
    },
    tabs: (panel, p) => el('sx-tabs', { class: 'bt-p' }, (p.children || []).map((c, i) => el('sx-tab', { label: p.labels[i] }, part(panel, c)))),
    select(panel, p) {
      const now = () => { const v = stored(p.key); return p.options.some((o) => o.value === v) ? v : p.value ?? ''; };
      // A few short choices are all in sight; more are a menu.
      const few = p.options.length <= 4 && p.options.reduce((n, o) => n + o.label.length, 0) <= 26;
      const pick = el(few ? 'sx-segmented' : 'sx-select', { value: now(), wide: few, 'aria-label': p.label || 'Choose', label: few ? null : p.label }, !few && !now() ? el('option', { value: '' }, 'Choose') : null, p.options.map((o) => el('option', { value: o.value, icon: o.icon }, o.label)));
      if (few && !now()) pick.setAttribute('value', ' ');
      pick.addEventListener('change', (e) => { e.stopPropagation(); if (e.detail) put(panel, p, p.key, e.detail, { value: e.detail }); });
      const n = few && p.label ? el('div', { class: 'bt-p field' }, el('span', { class: 'bt-p-label' }, p.label), pick) : pick;
      if (n === pick) n.classList.add('bt-p');
      onKey(p.key, live(pick, () => { pick.value = now() || ' '; }));
      return n;
    },
    input(panel, p) {
      const kept = () => { const v = stored(p.key); return ['string', 'number'].includes(typeof v) ? String(v) : ''; };
      const tag = p.lines > 1 ? 'sx-textarea' : 'sx-input';
      const field = el(tag, { label: p.label, placeholder: p.placeholder, type: p.kind, rows: p.lines > 1 ? p.lines : null, value: kept(), 'aria-label': p.label || p.placeholder });
      let handing = false;
      const hand = async () => {
        const v = String(field.value || '').trim();
        if (!v || handing) return;
        handing = true;
        send.setAttribute('loading', '');
        const r = await put(panel, p, p.key, undefined, { value: v, submit: true });
        send.removeAttribute('loading');
        handing = false;
        if (r) { field.value = ''; if (r.told && !r.later) host.toast(`Sent to ${host.nameOf(r.by) || 'the silicon'}`); }
      };
      const send = p.button ? el('sx-button', { kind: 'secondary', onclick: hand }, p.button) : null;
      field.addEventListener('change', (e) => { e.stopPropagation(); if (p.key && !handing) put(panel, p, p.key, e.detail || undefined, { value: e.detail }); });
      if (send && tag === 'sx-input') field.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) hand(); });
      onKey(p.key, live(field, () => { if (!handing) field.value = kept(); }));
      if (!send) { field.classList.add('bt-p'); return field; }
      return el('div', { class: `bt-p field hand${tag === 'sx-input' ? ' line' : ''}` }, field, send);
    },
    list(panel, p) {
      const n = tint(el('div', { class: 'bt-p list' }), p.color);
      const rowsEl = el('sx-list', {});
      const rows = () => (Array.isArray(stored(p.key)) ? stored(p.key) : []).map((r) => (typeof r === 'string' ? { text: r } : r)).filter((r) => r && typeof r === 'object' && String(r.text || '').trim()).map((r, i) => ({ ...r, id: r.id || `r${i + 1}` }));
      const by = (r) => (host.group && r.by ? host.nameOf(r.by) : '');
      const show = () => {
        const all = rows();
        rowsEl.hidden = !all.length;
        none.hidden = !!all.length || !p.empty;
        rowsEl.replaceChildren(...all.map((r) => {
          const detail = [r.detail, by(r)].filter(Boolean).join(' · ');
          const row = el('sx-row', { text: p.check ? null : detail || null, done: false });
          if (p.check) {
            const box = el('sx-checkbox', { text: detail || null, strike: true, checked: !!r.checked, class: 'fill' }, String(r.text));
            box.addEventListener('change', (e) => { e.stopPropagation(); put(panel, p, p.key, rows().map((x) => (x.id === r.id ? { ...x, checked: e.detail } : x)), { do: 'check', item: r.id, value: e.detail }); });
            row.append(box);
          } else row.append(String(r.text));
          if (p.remove) row.append(el('button', { type: 'button', slot: 'end', class: 'bt-p-x', title: 'Remove', 'aria-label': `Remove ${r.text}`, onclick: () => put(panel, p, p.key, rows().filter((x) => x.id !== r.id), { do: 'remove', item: r.id }) }, ic('x')));
          return row;
        }));
      };
      const none = el('div', { class: 'bt-p-none', hidden: true }, p.empty || '');
      n.append(rowsEl, none);
      if (p.add) {
        const field = el('input', { class: 'bt-p-add', type: 'text', maxlength: '300', placeholder: p.add, 'aria-label': p.add });
        const add = () => {
          const text = field.value.replace(/\s+/g, ' ').trim();
          if (!text) return;
          field.value = '';
          const item = newId().replace(/-/g, '').slice(0, 20);
          put(panel, p, p.key, [...rows(), { id: item, text, ...(p.check ? { checked: false } : {}), by: host.me }], { do: 'add', item, text }).then((r) => { if (!r && !field.value) field.value = text; });
        };
        field.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); add(); } });
        n.append(el('div', { class: 'bt-p-adder' }, ic('plus'), field));
      }
      show();
      onKey(p.key, live(n, show));
      return n;
    },
  };
  function tick(tag, panel, p) {
    const now = () => { const v = stored(p.key); return typeof v === 'boolean' ? v : !!p.checked; };
    const n = tint(el(tag, { class: 'bt-p', text: p.detail, checked: now() }, p.text || ''), p.color);
    n.addEventListener('change', (e) => { e.stopPropagation(); put(panel, p, p.key, e.detail, { value: e.detail }); });
    onKey(p.key, live(n, () => { n.checked = now(); }));
    return n;
  }
  function part(panel, p) {
    if (!p || typeof p !== 'object') return null;
    const draw = DRAW[p.type];
    // A part this Beetle doesn't know yet shows what is inside it.
    const n = draw ? draw(panel, p) : ['col', 'row', 'stack', 'grid'].includes(p.type) || p.children ? box(panel, p) : null;
    if (n && p.grow) n.classList.add('grow');
    return n;
  }

  // ---------- panels ----------

  const panelOf = (id) => std.panels.find((p) => p.id === id);
  const maker = (p) => (host.group && p.by ? host.nameOf(p.by) : '');
  const opened = new Map();                               // the panels open now, over the chat
  // `show`: it is to be seen. Without it a second press puts the column beside the messages away again.
  function openPanel(id, show = true) {
    const p = panelOf(id);
    if (!p || (p.place === 'sidebar' && host.beside?.(id, show))) return;
    if (opened.has(id)) { opened.get(id).show(); return; }
    const box = el('sx-dialog', { heading: p.title, text: maker(p) ? `By ${maker(p)}` : null, 'data-panel': id }, el('div', { class: 'bt-panel' }, part(p, p.layout)));
    box.addEventListener('close', () => { opened.delete(id); setTimeout(() => box.remove(), 50); });
    opened.set(id, box);
    document.body.append(box);
    box.show();
  }
  const still = (p) => el('section', { class: `bt-panel ${p.place}`, 'data-panel': p.id, 'aria-label': p.title },
    p.place === 'sidebar' ? el('header', {}, p.icon ? ic(p.icon) : null, el('h3', {}, p.title), maker(p) ? el('small', {}, maker(p)) : null) : null, part(p, p.layout));

  // ---------- buttons ----------

  async function perform(a, message = '', show = false) {
    if (a.opens) openPanel(a.opens, show);
    else if (a.sends) await host.send(a.sends);
    else await press({ action: a.id, ...(message ? { message } : {}) });
  }
  const act = (id, message, show) => { const a = std.actions.find((x) => x.id === id); if (a) return perform(a, message, show); if (panelOf(id)) openPanel(id, show); return null; };
  const face = (a) => { const c = a.color ? ink(a.color) : ''; return { title: a.label, 'aria-label': a.label, style: c ? `color: ${c}` : null }; };
  const SHOWN = 4;                                        // the rest are behind "More"
  const buttons = (place, run) => {
    const all = std.actions.filter((a) => (a.place || 'header') === place);
    // A column no button opens still has a way in when the window is too narrow for it.
    const lone = place === 'header' ? std.panels.filter((p) => p.place === 'sidebar' && !std.actions.some((a) => a.opens === p.id)).map((p) => ({ id: p.id, label: p.title, icon: p.icon || 'squares-four', narrow: true })) : [];
    const cls = place === 'header' ? 'bt-btn' : 'bt-tool';
    const one = (a) => el('button', { type: 'button', class: `${cls}${a.icon ? ' icon' : ' words'}${a.narrow ? ' bt-std-narrow' : ''} bt-std`, 'data-action': a.id, ...face(a), onclick: () => run(a.id) }, a.icon ? ic(a.icon) : el('span', {}, a.label));
    const out = all.slice(0, all.length > SHOWN ? SHOWN - 1 : SHOWN).map(one);
    const rest = all.slice(out.length);
    if (rest.length) out.push(el('button', { type: 'button', class: `${cls} icon bt-std`, title: 'More', 'aria-label': 'More', 'aria-haspopup': 'menu', onclick: (e) => host.menu(e.currentTarget, rest.map((a) => [a.icon || 'circle', a.label, () => run(a.id)])) }, ic('dots-three-vertical')));
    return [...out, ...lone.map(one)];
  };

  return {
    act,
    buttons,
    // [icon, label, run] for a message's own menu.
    forMessage: (message, run) => std.actions.filter((a) => a.place === 'message').map((a) => [a.icon || 'circle', a.label, () => run(a.id, message)]),
    banners: () => std.panels.filter((p) => p.place === 'banner').map(still),
    columns: () => std.panels.filter((p) => p.place === 'sidebar').map(still),
    sides: () => std.panels.filter((p) => p.place === 'sidebar'),      // as they are described
    changed: redraw,
    // A new version, with the chat left as it is: an open panel stays open, and one that did not
    // change keeps what is being typed in it. The buttons and the rest are asked for again.
    update(next, v) {
      const before = new Map([...opened.keys()].map((id) => [id, JSON.stringify(panelOf(id))]));
      [std, version] = [next, v];
      for (const [id, dialog] of [...opened]) {
        const p = panelOf(id);
        if (!p) dialog.close();
        else if (JSON.stringify(p) !== before.get(id)) {
          dialog.setAttribute('heading', p.title);
          if (maker(p)) dialog.setAttribute('text', `By ${maker(p)}`);
          dialog.querySelector('.bt-panel').replaceChildren(part(p, p.layout) || '');
        }
      }
    },
  };
};
