// Silicon UI's parts for what a silicon puts in a chat, as elements it writes in its HTML:
//
//   <sx-card heading="Trip"><sx-button icon="car" sends="Leaving now">Leaving now</sx-button></sx-card>
//
// Each looks as it does in Silicon UI (web/vendor/silicon-ui/styles.js, from its npm package) and takes the
// chat's own colours, so a theme recolours them too. `beetle-interface components` lists them with an
// example of each (server/interface-components.js). What a person sets fires `change`, with the value
// in event.detail, and with store="key" it is kept in the interface's shared storage by itself.
//
// The standard part of an interface is drawn with them as well (standard.js). A chat that uses neither
// loads none of this.
(() => {
  if (window.sx) return;
  const STYLES = window.SX_STYLES || {};
  const sheets = new Map();
  const sheet = (css) => { if (!sheets.has(css)) { const s = new CSSStyleSheet(); s.replaceSync(css); sheets.set(css, s); } return sheets.get(css); };

  // Silicon UI's names for the chat's colours, so both follow one theme.
  const BASE = sheet(`:host {
    --background: var(--bg); --surface: var(--bg); --surface-raised: var(--bg); --surface-muted: var(--panel-2);
    --foreground: var(--text); --text-secondary: var(--muted); --text-muted: var(--faint);
    --border: var(--line); --border-strong: var(--line-strong); --border-subtle: color-mix(in oklab, var(--line) 60%, var(--bg));
    --surface-pressed: color-mix(in oklab, var(--foreground) 7%, var(--surface-muted)); --primary-foreground: var(--accent-text);
    --control-on: var(--accent); --control-on-subtle: var(--accent-subtle); --control-fill: var(--accent); --control-glyph: var(--accent-foreground);
    ${STYLES.tokens || ''}
    /* Beetle's own rules: the chat's typeface, and faces as squircles like everyone's in the chat. */
    --font-body: var(--font); --font-display: var(--font); --avatar-radius: 50%; --avatar-corner-shape: var(--corner-shape);
    display: block; min-width: 0; color: var(--foreground); font-size: var(--text-sm); line-height: var(--leading-body);
  }
  :host([hidden]) { display: none !important; }
  *, ::before, ::after { box-sizing: border-box; corner-shape: var(--corner-shape); font-variation-settings: inherit !important; } /* \`font:\` would reset how round Allo is */
  [hidden] { display: none !important; }
  button, input, select, textarea { font: inherit; margin: 0; }
  /* The parts leave the keyboard's ring to this, as Silicon UI does: hence !important. A field shows it with its border. */
  :focus-visible:not(input:not([type="range"]), textarea, dialog) { outline: 2px solid color-mix(in oklab, var(--accent) 60%, transparent) !important; outline-offset: var(--focus-outline-offset, 2px) !important; }
  .sx-i { flex: none; font: normal 18px/1 Phosphor; } .sx-i.fill { font-family: Phosphor-Fill; }`);

  // One under another, they keep apart by themselves; in a flex or grid of the silicon's own, its gap does it.
  const STACKED = ':where(sx-button, sx-card, sx-list, sx-input, sx-textarea, sx-select, sx-segmented, sx-switch, sx-checkbox, sx-slider, sx-tabs, sx-alert, sx-progress, sx-metric, sx-empty)';
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet(`:where(.bt-block, sx-card, sx-tab, sx-dialog) > ${STACKED} + ${STACKED}:not(sx-button + sx-button) { margin-top: 12px; }`)];

  // Tabs and a few choices in a row: Silicon UI frames all of them and then the chosen one in it, a box in a
  // box, and inside a card a third. Here only the chosen one has a ground. It is mixed from the words' colour,
  // so it shows on white, on a tint and in a dark theme.
  const ONE_BOX = `.root, .listShell { border: 0; background: none; } .list, .track { padding: 0; } .trigger, .button { border-radius: var(--radius-control); }
    .selection { border: 0; background: color-mix(in oklab, var(--foreground) 8%, transparent); box-shadow: none; }`;

  // ---------- icons ----------
  // Phosphor's, from the font Beetle hands the chat (tab.js): the letter for a name is read off its class.
  const letters = new Map();
  const waiting = new Set();
  let dressed = false;
  function letter(node) {
    if (!dressed) { waiting.add(node); return; }
    const { name, fill } = node.dataset;
    if (!letters.has(name)) {
      const probe = document.createElement('i');
      probe.className = `ph ph-${name}`;
      probe.style.display = 'none';
      document.documentElement.append(probe);
      const said = getComputedStyle(probe, '::before').content;
      probe.remove();
      letters.set(name, /^".+"$/.test(said) ? said.slice(1, -1) : '');
    }
    node.textContent = letters.get(name);
    node.classList.toggle('fill', fill === '1');
    node.hidden = !letters.get(name);
  }
  const nameOf = (v) => String(v || '').toLowerCase().replace(/^ph-/, '').replace(/[^a-z0-9-]/g, '');
  const icon = (name, { size, fill } = {}) => {
    const n = el('span', { class: 'sx-i', 'aria-hidden': 'true', 'data-name': nameOf(name), 'data-fill': fill ? '1' : '0' });
    if (size) n.style.fontSize = `${size}px`;
    letter(n);
    return n;
  };

  function el(tag, attrs = {}, ...kids) {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k.startsWith('on')) n.addEventListener(k.slice(2), v); else n.setAttribute(k, v === true ? '' : v);
    }
    n.append(...kids.flat().filter((x) => x != null && x !== false));
    return n;
  }

  // ---------- what they share ----------

  class Part extends HTMLElement {
    constructor() {
      super();
      this.attachShadow({ mode: 'open', delegatesFocus: true });
      this.shadowRoot.adoptedStyleSheets = [BASE, ...(this.constructor.css || []).map((n) => sheet(STYLES[n] || '')), sheet(this.constructor.own || '')];
      this.refs = {};
    }
    connectedCallback() {
      if (!this.made) { this.made = true; this.make(this.shadowRoot); }
      this.draw();
    }
    attributeChangedCallback() { if (this.made) this.draw(); }
    make() {}
    draw() {}
    attr(name, fallback = '') { return this.getAttribute(name) ?? fallback; }
    put(...kids) { this.shadowRoot.replaceChildren(...kids); }
  }
  // Words that are there or not: the line shows only when there are some.
  const say = (node, text) => { node.textContent = text || ''; node.hidden = !text; };

  // One that holds a value: from its attribute, or from the storage it is bound to (store="key").
  // It takes part in a <form> under its name, as an input does.
  class Field extends Part {
    static formAssociated = true;
    constructor() { super(); this.internals = this.attachInternals?.() || null; }
    connectedCallback() {
      super.connectedCallback();
      const key = this.getAttribute('store');
      const store = window.beetle?.storage;
      if (!key || !store || this.off) return;
      const kept = store.get(key);
      if (kept !== undefined) this.take(kept);
      this.off = window.beetle.on('storage', (ev) => { if (ev?.key === key) this.take(ev.value); });
    }
    disconnectedCallback() { this.off?.(); this.off = null; }
    // From outside: storage, or a script.
    take(v) { this.current = v ?? undefined; if (this.made) this.draw(); }
    // By the person.
    set(v) {
      this.current = v;
      this.draw();
      const key = this.getAttribute('store');
      if (key) window.beetle?.storage.set(key, v).catch?.((e) => window.beetle.toast(e.message));
      this.dispatchEvent(new CustomEvent('change', { detail: v, bubbles: true, composed: true }));
    }
    form(v) { this.internals?.setFormValue(v == null || v === false ? null : String(v)); }
    get value() { return this.current ?? this.attr('value'); }
    set value(v) { this.take(v); }
  }
  class Tick extends Field {
    get checked() { return this.current === undefined ? this.hasAttribute('checked') : this.current === true; }
    set checked(v) { this.take(!!v); }
    get value() { return this.checked; }
    set value(v) { this.take(!!v); }
  }
  const ON = ['disabled', 'value'];

  // The choices of one that has some: <option value="10">10 km</option>, icon="…" too.
  const optionsOf = (host) => [...host.querySelectorAll('option')].map((o) => ({ value: o.getAttribute('value') ?? o.textContent.trim(), label: o.textContent.trim(), icon: o.getAttribute('icon') }));
  function onOptions(host) {
    if (host.watching) return;
    host.watching = new MutationObserver(() => host.draw());
    host.watching.observe(host, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['value'] });
  }

  // ---------- the parts ----------

  const PARTS = {
    'sx-icon': class extends Part {
      static observedAttributes = ['name', 'size', 'fill'];
      static own = ':host { display: inline-flex; vertical-align: -.2em; color: inherit; }';
      draw() { this.put(icon(this.attr('name'), { size: Number(this.attr('size')) || 18, fill: this.hasAttribute('fill') })); }
    },

    'sx-button': class extends Part {
      static css = ['button'];
      static own = `:host { display: inline-block; } .button { width: 100%; transition-property: color, background, border-color, opacity, box-shadow, transform; }
        .button:active:not(:disabled) { transform: scale(.98); } .only { padding-inline: 0; aspect-ratio: 1; } .words { min-width: 0; overflow: hidden; text-overflow: ellipsis; }`;
      static observedAttributes = ['kind', 'size', 'icon', 'disabled', 'loading', 'aria-label'];
      make(root) {
        const r = this.refs;
        r.icon = el('span', { style: 'display: contents' });
        r.words = el('span', { class: 'words' }, el('slot'));
        r.button = el('button', { type: 'button', onclick: (e) => this.press(e) }, r.icon, r.words);
        r.words.firstChild.addEventListener('slotchange', () => this.draw());
        root.append(r.button);
      }
      press() {
        if (this.attr('type') === 'submit') this.closest('form')?.requestSubmit();
        if (this.hasAttribute('sends')) window.beetle?.send(this.attr('sends')).catch((e) => window.beetle.toast(e.message));
        if (this.hasAttribute('opens')) document.getElementById(this.attr('opens'))?.show?.();
      }
      draw() {
        const { button, icon: at, words } = this.refs;
        const kind = ['primary', 'secondary', 'soft', 'ghost', 'danger'].includes(this.attr('kind')) ? this.attr('kind') : 'primary';
        const bare = !this.textContent.trim();
        button.className = `button ${kind} ${['sm', 'lg'].includes(this.attr('size')) ? this.attr('size') : 'md'}${bare ? ' only' : ''}`;
        const busy = this.hasAttribute('loading');
        button.disabled = this.hasAttribute('disabled') || busy;
        button.setAttribute('aria-busy', String(busy));
        if (this.hasAttribute('aria-label')) button.setAttribute('aria-label', this.attr('aria-label'));
        words.hidden = bare;
        const spin = el('span', { class: 'spinner' });
        spin.style.cssText = 'width: 16px; height: 16px';
        at.replaceChildren(...(busy ? [spin] : this.attr('icon') ? [icon(this.attr('icon'))] : []));
      }
    },

    'sx-card': class extends Part {
      static css = ['card'];
      static own = '.head { display: flex; align-items: flex-start; gap: var(--space-group); } .head > div { flex: 1; min-width: 0; } .title { font-size: var(--text-base); } .description { max-width: none; margin-top: 2px; } .body { margin-top: var(--space-group); } .head[hidden] + .body { margin-top: 0; }';
      static observedAttributes = ['heading', 'text'];
      make(root) {
        const r = this.refs;
        r.title = el('h3', { class: 'title' });
        r.text = el('p', { class: 'description' });
        r.head = el('div', { class: 'head' }, el('div', {}, r.title, r.text), el('slot', { name: 'end' }));
        root.append(el('article', { class: 'card' }, el('slot', { name: 'media' }), el('div', { class: 'content', style: 'padding: var(--space-inset)' }, r.head, el('div', { class: 'body' }, el('slot')))));
      }
      draw() { const r = this.refs; say(r.title, this.attr('heading')); say(r.text, this.attr('text')); r.head.hidden = !this.attr('heading') && !this.attr('text') && !this.querySelector('[slot="end"]'); }
    },

    'sx-list': class extends Part {
      static own = `.list { overflow: hidden; border: 1px solid var(--border); border-radius: var(--radius-container); background: var(--surface); }
        :host([plain]) .list { border: 0; border-radius: 0; background: none; } ::slotted(:not(:first-child)) { border-top: 1px solid var(--border-subtle, var(--border)); }`;
      make(root) { this.setAttribute('role', 'list'); root.append(el('div', { class: 'list' }, el('slot'))); }
    },
    'sx-row': class extends Part {
      static observedAttributes = ['heading', 'text', 'icon', 'press', 'done'];
      static own = `.row { display: flex; width: 100%; min-height: var(--control-height-md); align-items: center; gap: var(--space-group); padding: var(--space-related) var(--space-inset); }
        :host([press]) .row { cursor: pointer; } @media (hover: hover) { :host([press]) .row:hover { background: var(--surface-muted); } }
        .copy { flex: 1; min-width: 0; overflow-wrap: anywhere; } .text { color: var(--text-muted); font-size: var(--text-xs); } .sx-i { color: var(--text-secondary); } :host([done]) .title { color: var(--text-muted); text-decoration: line-through; }
        .end { display: flex; flex: none; align-items: center; gap: var(--space-related); }`;
      make(root) {
        const r = this.refs;
        this.setAttribute('role', 'listitem');
        r.icon = el('span', { style: 'display: contents' });
        r.title = el('span');
        r.text = el('div', { class: 'text' });
        r.row = el('div', { class: 'row', onkeydown: (e) => { if (this.hasAttribute('press') && e.target === r.row && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); this.click(); } } },
          el('slot', { name: 'start' }), r.icon, el('div', { class: 'copy' }, el('div', { class: 'title' }, r.title, el('slot')), r.text), el('div', { class: 'end' }, el('slot', { name: 'end' })));
        root.append(r.row);
      }
      draw() {
        const r = this.refs;
        say(r.title, this.attr('heading'));
        say(r.text, this.attr('text'));
        r.icon.replaceChildren(...(this.attr('icon') ? [icon(this.attr('icon'))] : []));
        if (this.hasAttribute('press')) { r.row.tabIndex = 0; r.row.setAttribute('role', 'button'); }
      }
    },

    'sx-input': class extends Field {
      static css = ['input'];
      static tag = 'input';
      static observedAttributes = [...ON, 'label', 'placeholder', 'type', 'hint', 'error', 'min', 'max', 'step', 'maxlength'];
      make(root) {
        const r = this.refs;
        r.label = el('label', { class: 'label', for: 'f' });
        r.box = el(this.constructor.tag, { id: 'f', class: this.constructor.tag === 'input' ? 'input' : 'control', oninput: () => { this.current = r.box.value; this.form(r.box.value); }, onchange: () => this.set(r.box.value) });
        // Enter in a form sends it, as in a plain input.
        if (this.constructor.tag === 'input') r.box.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { r.box.blur(); r.box.focus(); this.closest('form')?.requestSubmit(); } });
        r.hint = el('span', { class: 'description hint' });
        r.error = el('span', { class: 'error', role: 'alert' });
        root.append(el('div', { class: 'field' }, r.label, r.box, r.hint, r.error));
      }
      draw() {
        const r = this.refs;
        say(r.label, this.attr('label'));
        say(r.error, this.attr('error'));
        say(r.hint, this.attr('error') ? '' : this.attr('hint'));
        for (const n of ['placeholder', 'min', 'max', 'step', 'maxlength', 'rows']) if (this.hasAttribute(n)) r.box.setAttribute(n, this.attr(n)); else r.box.removeAttribute(n);
        if (this.constructor.tag === 'input') r.box.type = ['number', 'date', 'time', 'email', 'tel', 'url', 'search', 'password'].includes(this.attr('type')) ? this.attr('type') : 'text';
        r.box.disabled = this.hasAttribute('disabled');
        r.box.setAttribute('aria-invalid', String(!!this.attr('error')));
        if (!this.attr('label')) r.box.setAttribute('aria-label', this.attr('aria-label') || this.attr('placeholder') || 'Value');
        // What the person is typing right now is left alone.
        if (this.shadowRoot.activeElement !== r.box && r.box.value !== String(this.value ?? '')) r.box.value = this.value ?? '';
        this.form(r.box.value);
      }
    },

    'sx-select': class extends Field {
      static css = ['select'];
      static observedAttributes = [...ON, 'label', 'hint'];
      static own = '.wrap { position: relative; } .trigger { appearance: none; padding-right: 36px; } .wrap .sx-i { position: absolute; right: 11px; top: 50%; translate: 0 -50%; color: var(--text-muted); font-size: 14px; pointer-events: none; }';
      make(root) {
        const r = this.refs;
        r.label = el('label', { for: 'f' });
        r.box = el('select', { id: 'f', class: 'trigger', onchange: () => this.set(r.box.value) });
        r.hint = el('span', { class: 'hint' });
        root.append(el('div', { class: 'field' }, r.label, el('div', { class: 'wrap' }, r.box, icon('caret-down')), r.hint));
        onOptions(this);
      }
      draw() {
        const r = this.refs;
        const all = optionsOf(this);
        say(r.label, this.attr('label'));
        say(r.hint, this.attr('hint'));
        if (!this.attr('label')) r.box.setAttribute('aria-label', this.attr('aria-label') || 'Choose');
        r.box.replaceChildren(...all.map((o) => el('option', { value: o.value }, o.label)));
        r.box.disabled = this.hasAttribute('disabled');
        const v = String(this.value || all[0]?.value || '');
        r.box.value = v;
        this.form(v);
      }
    },

    'sx-segmented': class extends Field {
      static css = ['segmented-control'];
      static observedAttributes = [...ON, 'aria-label'];
      static own = `:host { display: flex; } ${ONE_BOX} :host([wide]) .root, :host([wide]) .track { width: 100%; } :host([wide]) .button { flex: 1 1 0; }`;
      make(root) { this.refs.track = el('div', { class: 'track', role: 'group' }); root.append(el('div', { class: 'root' }, this.refs.track)); onOptions(this); }
      draw() {
        const { track } = this.refs;
        const all = optionsOf(this);
        const v = String(this.value || all[0]?.value || '');
        const was = track.querySelector('.selection')?.getBoundingClientRect();
        const had = this.shadowRoot.activeElement?.dataset?.value;
        track.setAttribute('aria-label', this.attr('aria-label') || 'Choose');
        track.replaceChildren(...all.map((o) => el('button', { type: 'button', class: 'button', 'data-value': o.value, 'aria-pressed': String(o.value === v), disabled: this.hasAttribute('disabled'), onclick: () => { if (o.value !== v) this.set(o.value); } },
          o.value === v ? el('span', { class: 'selection' }) : null, el('span', { class: 'label' }, o.icon ? icon(o.icon, { size: 16 }) : null, o.label))));
        glide(track.querySelector('.selection'), was);
        if (had !== undefined) track.querySelector(`[data-value="${CSS.escape(had)}"]`)?.focus({ preventScroll: true });
        this.form(v);
      }
    },

    'sx-switch': class extends Tick {
      static css = ['switch'];
      static observedAttributes = ['disabled', 'checked', 'text'];
      static own = `.switch { width: 100%; text-align: left; } .copy { flex: 1; min-width: 0; } .text { color: var(--text-muted); font-size: var(--text-xs); }
        .thumb { transition: transform var(--duration-spring) var(--ease-spring); } .switch[data-state="checked"] .thumb { transform: translateX(16px); }`;
      make(root) {
        const r = this.refs;
        r.text = el('div', { class: 'text' });
        r.box = el('button', { type: 'button', class: 'switch', role: 'switch', onclick: () => this.set(!this.checked) }, el('span', { class: 'copy' }, el('span', { class: 'label' }, el('slot')), r.text), el('span', { class: 'track' }, el('span', { class: 'thumb' })));
        root.append(r.box);
      }
      draw() { tick(this); }
    },
    'sx-checkbox': class extends Tick {
      static css = ['checkbox'];
      static observedAttributes = ['disabled', 'checked', 'text', 'done'];
      static own = `.field { width: 100%; } .box { width: 32px; margin-left: -7px; } .copy { flex: 1; } .box[data-state="unchecked"] :is(.fill, .mark) { opacity: 0; } .fill { transition: opacity var(--duration-fast); }
        .mark path { fill: none; stroke: currentColor; stroke-width: 1.75; stroke-linecap: round; stroke-linejoin: round; stroke-dasharray: 14; stroke-dashoffset: 14; transition: stroke-dashoffset var(--duration-standard) var(--ease-enter); } .box[data-state="checked"] .mark path { stroke-dashoffset: 0; }
        :host([strike]) .box[data-state="checked"] + .copy label { color: var(--text-muted); text-decoration: line-through; } .copy label { overflow-wrap: anywhere; font-weight: 400; }`;
      make(root) {
        const r = this.refs;
        r.text = el('span');
        const mark = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        mark.setAttribute('viewBox', '0 0 18 18');
        mark.setAttribute('class', 'mark');
        const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        path.setAttribute('d', 'M5 9.4 7.8 12 13 6.4');
        mark.append(path);
        r.box = el('button', { type: 'button', id: 'f', class: 'box', role: 'checkbox', onclick: () => this.set(!this.checked) }, el('span', { class: 'visual' }, el('span', { class: 'fill' }), mark));
        root.append(el('div', { class: 'field' }, r.box, el('div', { class: 'copy' }, el('label', { for: 'f' }, el('slot')), r.text)));
      }
      draw() { tick(this); }
    },

    'sx-slider': class extends Field {
      static css = ['slider'];
      static observedAttributes = [...ON, 'label', 'min', 'max', 'step', 'unit'];
      static own = '.control input { position: absolute; inset: 0; z-index: 1; width: 100%; height: 100%; opacity: 0; cursor: pointer; } .control:has(:focus-visible) .thumb { outline: 2px solid color-mix(in oklab, var(--accent) 60%, transparent); outline-offset: 2px; }';
      make(root) {
        const r = this.refs;
        r.label = el('span', { class: 'label' });
        r.said = el('span', { class: 'readout' });
        r.box = el('input', { type: 'range', oninput: () => { this.current = Number(r.box.value); this.draw(); }, onchange: () => this.set(Number(r.box.value)) });
        r.fill = el('span', { class: 'fill' });
        r.layer = el('span', { class: 'thumbLayer' }, el('span', { class: 'thumb' }));
        root.append(el('div', { class: 'root' }, el('div', { class: 'header' }, r.label, r.said), el('div', { class: 'body' }, el('div', { class: 'control' }, el('span', { class: 'track' }, r.fill), el('span', { class: 'thumbs' }, r.layer), r.box))));
      }
      draw() {
        const r = this.refs;
        const [min, max] = [Number(this.attr('min', '0')), Number(this.attr('max', '100'))];
        Object.assign(r.box, { min, max, step: this.attr('step', '1') });
        r.box.disabled = this.hasAttribute('disabled');
        r.box.value = this.value === '' ? min : this.value;
        const at = max > min ? ((Number(r.box.value) - min) / (max - min)) * 100 : 0;
        r.fill.style.clipPath = `inset(0 ${100 - at}% 0 0 round 999px)`;
        r.layer.style.transform = `translateX(${at - 100}%)`;
        r.label.textContent = this.attr('label');
        r.box.setAttribute('aria-label', this.attr('label') || 'Value');
        r.said.textContent = `${r.box.value}${this.attr('unit') ? ` ${this.attr('unit')}` : ''}`;
        this.form(r.box.value);
      }
    },

    'sx-tabs': class extends Field {
      static css = ['tabs'];
      static observedAttributes = ['value'];
      static own = `${ONE_BOX} .trigger { min-width: 0; padding-inline: 12px; } .viewport { overflow-x: auto; } .listShell { max-width: 100%; }`;
      make(root) {
        this.refs.list = el('div', { class: 'list', role: 'tablist' });
        root.append(el('div', { class: 'root' }, el('div', { class: 'listShell' }, el('div', { class: 'viewport' }, this.refs.list)), el('div', { class: 'content' }, el('slot'))));
        new MutationObserver(() => this.draw()).observe(this, { childList: true });
      }
      get tabs() { return [...this.children].filter((x) => x.localName === 'sx-tab'); }
      draw() {
        const { list } = this.refs;
        const tabs = this.tabs;
        const labels = tabs.map((t) => t.getAttribute('label') || '');
        const v = labels.includes(this.value) ? this.value : labels[0];
        const was = list.querySelector('.selection')?.getBoundingClientRect();
        const had = !!this.shadowRoot.activeElement;
        list.replaceChildren(...labels.map((l, i) => el('button', { type: 'button', class: 'trigger', role: 'tab', 'aria-selected': String(l === v), tabindex: l === v ? '0' : '-1', 'data-state': l === v ? 'active' : 'inactive',
          onclick: () => { if (l !== v) this.set(l); },
          onkeydown: (e) => { const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (step) { e.preventDefault(); this.set(labels[(i + step + labels.length) % labels.length]); } } },
          l === v ? el('span', { class: 'selection' }) : null, el('span', { class: 'triggerLabel' }, l))));
        glide(list.querySelector('.selection'), was);
        if (had) list.querySelector('[data-state="active"]')?.focus({ preventScroll: true });
        tabs.forEach((t, i) => { t.hidden = labels[i] !== v; });
      }
    },
    'sx-tab': class extends Part {
      make(root) { this.setAttribute('role', 'tabpanel'); root.append(el('slot')); }
    },

    // Opens over the chat: el.show(), el.close(), or <sx-button opens="its-id">. On a narrow screen it
    // comes up from the bottom edge.
    'sx-dialog': class extends Part {
      static css = ['dialog'];
      static observedAttributes = ['heading', 'text', 'open'];
      static own = `:host { display: contents; } .content { padding: 0; width: min(calc(100vw - var(--space-block)), var(--sx-dialog-width, 440px)); } .content:not([open]) { display: none; } .content::backdrop { background: var(--scrim, oklch(10% 0 0 / .3)); }
        .content[open] { animation: content-fade-in var(--duration-fast) var(--ease-enter) both, content-rise-in var(--duration-spring) var(--ease-spring) both; } .content[open]::backdrop { animation: overlay-in var(--duration-standard) var(--ease-enter) both; }
        .header { padding: var(--space-inset) var(--space-inset) var(--space-inset) var(--space-comfort); } .title { font-size: var(--text-base); } .body { padding: var(--space-comfort); } .footer { display: flex; justify-content: flex-end; gap: var(--space-related); padding: 0 var(--space-comfort) var(--space-comfort); } .footer:not(.on) { display: none; }
        @media (max-width: 560px) { .content { width: 100%; max-width: none; inset: auto 0 0; margin: 0; border-width: 1px 0 0; border-radius: var(--radius-overlay) var(--radius-overlay) 0 0; padding-bottom: env(safe-area-inset-bottom); } .content[open] { animation: sheet-in var(--duration-considered) var(--ease-enter) both; } }
        @keyframes sheet-in { from { transform: translateY(100%); } } @media (prefers-reduced-motion: reduce) { .content[open], .content[open]::backdrop { animation: none; } }`;
      make(root) {
        const r = this.refs;
        r.title = el('h2', { class: 'title', id: 't' });
        r.text = el('p', { class: 'description' });
        const foot = el('slot', { name: 'footer', onslotchange: () => r.foot.classList.toggle('on', !!foot.assignedNodes().length) });
        r.foot = el('div', { class: 'footer' }, foot);
        r.box = el('dialog', { class: 'content', 'aria-labelledby': 't', onclose: () => { this.removeAttribute('open'); this.dispatchEvent(new Event('close')); }, onclick: (e) => { if (e.target === r.box) { const b = r.box.getBoundingClientRect(); if (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom) this.close(); } } },
          el('div', { class: 'header' }, el('div', { style: 'min-width: 0' }, r.title, r.text), el('button', { type: 'button', class: 'close', 'aria-label': 'Close', onclick: () => this.close() }, icon('x', { size: 16 }))), el('div', { class: 'body' }, el('slot')), r.foot);
        root.append(r.box);
      }
      draw() {
        const r = this.refs;
        say(r.title, this.attr('heading'));
        say(r.text, this.attr('text'));
        if (this.hasAttribute('open')) { if (!r.box.open && this.isConnected) { r.box.showModal(); this.hold(); } } else if (r.box.open) r.box.close();
      }
      // In the middle, or a sheet at the foot of a narrow window; always whole in it (float.js).
      hold() { this.held = globalThis.beetleFloat?.(this.refs.box, null, { get side() { return innerWidth <= 560 ? 'bottom' : 'center'; }, get edge() { return innerWidth <= 560 ? 0 : 10; } }); }
      show() { this.setAttribute('open', ''); }
      close() { this.refs.box?.close(); }
    },

    'sx-badge': class extends Part {
      static css = ['badge'];
      static observedAttributes = ['tone', 'icon', 'size'];
      // Silicon UI's four states, in the chat's own colours, so a theme and a dark page recolour them.
      static own = `:host { display: inline-flex; vertical-align: middle;
          --tone-neutral: color-mix(in oklab, var(--foreground) 65%, var(--surface)); --tone-neutral-ink: color-mix(in oklab, var(--foreground) 87%, var(--surface)); --tone-neutral-tint: color-mix(in oklab, var(--foreground) 8%, transparent);
          ${Object.entries({ green: 'success', blue: 'accent', amber: 'warning', coral: 'danger' }).map(([tone, from]) => `--tone-${tone}: var(--${from}); --tone-${tone}-ink: color-mix(in oklab, var(--${from}) 85%, var(--foreground)); --tone-${tone}-tint: color-mix(in oklab, var(--${from}) 13%, transparent);`).join('\n          ')} }
        .icon .sx-i { font-size: var(--i); }`;
      make(root) { const r = this.refs; r.icon = el('span', { class: 'icon' }); r.box = el('span', {}, el('span', { class: 'content' }, r.icon, el('span', { class: 'text' }, el('slot')))); root.append(r.box); }
      draw() {
        const r = this.refs;
        r.box.className = `badge ${this.attr('size') === 'sm' ? 'sm' : 'md'}`;
        r.box.dataset.tone = ['success', 'info', 'warning', 'danger'].includes(this.attr('tone')) ? this.attr('tone') : 'neutral';
        r.box.toggleAttribute('data-icon', !!this.attr('icon'));
        r.icon.hidden = !this.attr('icon');
        r.icon.replaceChildren(...(this.attr('icon') ? [icon(this.attr('icon'))] : []));
      }
    },

    'sx-alert': class extends Part {
      static css = ['alert'];
      static observedAttributes = ['tone', 'heading', 'dismiss'];
      static own = '.alert { padding: var(--space-group) var(--space-inset); }';
      make(root) { const r = this.refs; r.icon = el('span', { class: 'icon' }); r.title = el('strong', { class: 'title' }); r.off = el('button', { type: 'button', class: 'dismiss', 'aria-label': 'Dismiss', onclick: () => { this.dispatchEvent(new Event('dismiss')); this.remove(); } }, icon('x', { size: 14 })); r.box = el('div', { role: 'status' }, r.icon, el('div', { class: 'copy' }, r.title, el('div', { class: 'description', style: 'margin: 0' }, el('slot'))), r.off); root.append(r.box); }
      draw() {
        const r = this.refs;
        const tone = ['success', 'warning', 'danger'].includes(this.attr('tone')) ? this.attr('tone') : 'info';
        r.box.className = `alert ${tone}`;
        r.icon.replaceChildren(icon({ info: 'info', success: 'check-circle', warning: 'warning', danger: 'warning-circle' }[tone], { fill: true }));
        say(r.title, this.attr('heading'));
        r.off.hidden = !this.hasAttribute('dismiss');
      }
    },

    'sx-progress': class extends Field {
      static css = ['progress'];
      static observedAttributes = ['value', 'max', 'label', 'show-value'];
      static own = '.fill { transform-origin: left; transition: transform var(--duration-considered) var(--ease-standard), background-color var(--duration-standard); }';
      make(root) { const r = this.refs; r.label = el('span', { class: 'label' }); r.said = el('span', { class: 'value' }); r.meta = el('div', { class: 'meta' }, r.label, r.said); r.fill = el('span', { class: 'fill' }); r.box = el('div', { class: 'progress', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100' }, r.meta, el('div', { class: 'track' }, r.fill)); root.append(r.box); }
      draw() {
        const r = this.refs;
        const at = Math.min(100, Math.max(0, Math.round(((Number(this.value) || 0) / (Number(this.attr('max')) || 100)) * 100)));
        r.fill.style.transform = `translateX(${at - 100}%)`;
        r.label.textContent = this.attr('label');
        r.said.textContent = this.hasAttribute('show-value') ? `${at}%` : '';
        r.meta.hidden = !this.attr('label') && !this.hasAttribute('show-value');
        r.box.toggleAttribute('data-complete', at >= 100);
        r.box.setAttribute('aria-valuenow', String(at));
        r.box.setAttribute('aria-label', this.attr('label') || 'Progress');
      }
    },

    'sx-metric': class extends Part {
      static css = ['metric-card'];
      static observedAttributes = ['label', 'value', 'change', 'text'];
      static own = '.card { padding: var(--space-inset); } .top { margin-bottom: var(--space-related); } .card strong { display: block; font-size: var(--text-2xl); font-weight: 500; letter-spacing: var(--tracking-display); line-height: 1.15; font-variant-numeric: tabular-nums; } .card p { margin-top: var(--space-tight); }';
      make(root) { const r = this.refs; r.label = el('span'); r.change = el('span'); r.small = el('small', {}, r.change); r.value = el('strong'); r.text = el('p'); root.append(el('div', { class: 'card' }, el('div', { class: 'top' }, r.label, r.small), r.value, r.text)); }
      draw() {
        const r = this.refs;
        const change = this.attr('change').trim();
        r.label.textContent = this.attr('label');
        r.value.textContent = this.attr('value');
        r.change.textContent = change;
        r.small.hidden = !change;
        if (/^[+-−]/.test(change)) r.small.dataset.trend = change.startsWith('+') ? 'up' : 'down'; else delete r.small.dataset.trend;
        say(r.text, this.attr('text'));
      }
    },

    'sx-avatar': class extends Part {
      static css = ['avatar'];
      static observedAttributes = ['name', 'src', 'size', 'status'];
      static own = ':host { display: inline-flex; vertical-align: middle; } img { width: 100%; height: 100%; }';
      make(root) { this.refs.box = el('span', {}); root.append(this.refs.box); }
      draw() {
        const name = this.attr('name');
        const { box } = this.refs;
        box.className = `avatar ${['sm', 'lg', 'xl'].includes(this.attr('size')) ? this.attr('size') : 'md'}`;
        box.title = name;
        const words = el('span', { class: 'fallback' }, name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => [...w][0].toUpperCase()).join('') || '?');
        const img = /^(https:|data:|blob:)/.test(this.attr('src')) ? el('img', { src: this.attr('src'), alt: '', referrerpolicy: 'no-referrer', onerror: () => img.replaceWith(words) }) : null;
        box.replaceChildren(...[img || words, ['online', 'offline'].includes(this.attr('status')) ? el('span', { class: `status ${this.attr('status')}` }) : null].filter(Boolean));
      }
    },

    'sx-empty': class extends Part {
      static css = ['empty-state'];
      static observedAttributes = ['icon', 'heading', 'text'];
      static own = '.root { padding: var(--space-section) var(--space-inset); } .root h3 { margin-top: var(--space-group); } .action:not(.on) { display: none; }';
      make(root) {
        const r = this.refs;
        r.icon = el('span', { class: 'icon' });
        r.title = el('h3');
        r.text = el('p');
        const slot = el('slot', { onslotchange: () => r.action.classList.toggle('on', slot.assignedNodes().some((n) => n.nodeType === 1 || n.textContent.trim())) });
        r.action = el('div', { class: 'action' }, slot);
        root.append(el('div', { class: 'root' }, r.icon, r.title, r.text, r.action));
      }
      draw() { const r = this.refs; r.icon.hidden = !this.attr('icon'); r.icon.replaceChildren(...(this.attr('icon') ? [icon(this.attr('icon'), { size: 22 })] : [])); say(r.title, this.attr('heading')); say(r.text, this.attr('text')); }
    },
  };
  PARTS['sx-textarea'] = class extends PARTS['sx-input'] {
    static css = ['textarea'];
    static tag = 'textarea';
    static observedAttributes = [...ON, 'label', 'placeholder', 'hint', 'error', 'maxlength', 'rows'];
    static own = '.control { min-height: 76px; field-sizing: content; }';
  };

  function tick(host) {
    const { box, text } = host.refs;
    const on = host.checked;
    box.dataset.state = on ? 'checked' : 'unchecked';
    box.setAttribute('aria-checked', String(on));
    box.disabled = host.hasAttribute('disabled');
    say(text, host.attr('text'));
    if (host.hasAttribute('aria-label')) box.setAttribute('aria-label', host.attr('aria-label'));
    host.form(on ? 'on' : null);
  }
  // The highlight goes from the choice it was on to the one it is on.
  function glide(node, was) {
    if (!node || !was || !was.width || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const to = node.getBoundingClientRect();
    if (!to.width || (was.left === to.left && was.width === to.width)) return;
    node.animate([{ transform: `translateX(${was.left - to.left + (was.width - to.width) / 2}px) scaleX(${was.width / to.width})` }, { transform: 'none' }], { duration: 160, easing: 'cubic-bezier(.22, 1, .36, 1)' });
  }

  for (const [name, part] of Object.entries(PARTS)) if (!customElements.get(name)) customElements.define(name, part);
  window.sx = {
    parts: Object.keys(PARTS),
    icon,
    // The icons are in (tab.js says so once Beetle handed them over).
    dressed() { dressed = true; for (const n of waiting) letter(n); waiting.clear(); },
  };
})();
