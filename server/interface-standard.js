// The standard description of a chat: buttons, panels and colours a silicon adds to it, which every
// Beetle app draws with its own controls. docs/standard-interface.md is the page the apps are written
// from; this checks and tidies what a silicon sends, so an app only ever reads what that page says.
//
//   { theme, hidden, actions, panels }
import { bad, webLink } from './util.js';
import { clip, colour, icon, layoutOf, progressOf, walk } from './widgets.js';

export const THEME = ['accent', 'bg', 'bubble', 'reply'];
export const HIDE = ['avatar', 'status', 'model', 'call', 'settings', 'share', 'activity', 'attach', 'emoji', 'gif', 'voice', 'nudge'];
export const ACTION_PLACES = ['header', 'composer', 'message'];
export const PANEL_PLACES = ['sheet', 'sidebar', 'banner'];
export const ON = ['desktop', 'mobile'];
export const MAX = { actions: 12, panels: 12, bytes: 64000, options: 30, tabs: 6, rows: 200, row: 300, value: 2000 };
const ID = /^[a-z0-9][a-z0-9_-]{0,39}$/;
const KEY = /^[\w.:-]{1,80}$/;
const INPUTS = ['text', 'number', 'date', 'time'];
const MORE = ['input', 'toggle', 'select', 'tabs', 'list'];

export const empty = () => ({ theme: {}, hidden: [], actions: [], panels: [] });
export const isEmpty = (s) => !s || (!Object.keys(s.theme || {}).length && !s.hidden?.length && !s.actions?.length && !s.panels?.length);

// ---------- saying what is wrong ----------

const list = (words) => words.join(', ');
function near(word, words) {
  const w = String(word).toLowerCase();
  const steps = (a, b) => {                              // how many letters apart
    let row = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i += 1) {
      const next = [i];
      for (let j = 1; j <= b.length; j += 1) next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      row = next;
    }
    return row[b.length];
  };
  const best = words.map((x) => [steps(w, x.toLowerCase()), x]).sort((a, b) => a[0] - b[0])[0];
  return best && best[0] <= Math.max(2, Math.floor(w.length / 3)) ? best[1] : null;
}
function only(raw, fields, what) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw bad(`${what} is written as { … }.`);
  const odd = Object.keys(raw).find((k) => !fields.includes(k));
  if (odd === undefined) return;
  const meant = near(odd, fields);
  throw bad(`${what} has no “${odd}”.${meant ? ` Did you mean “${meant}”?` : ''}`, `It takes: ${list(fields)}.`);
}
function pick(v, words, what, fallback) {
  if (v === undefined || v === null || v === '') return fallback;
  const s = String(v).trim().toLowerCase();
  if (words.includes(s)) return s;
  const meant = near(s, words);
  throw bad(`“${v}” is not a ${what}.${meant ? ` Did you mean “${meant}”?` : ''}`, `One of: ${list(words)}.`);
}
const onOf = (v, what) => (v === 'both' ? undefined : pick(v, ON, `place for ${what} to show (on)`, undefined));
const drop = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== '' && v !== false));
const flag = (v, what, at) => { if (v !== undefined && v !== null && typeof v !== 'boolean') throw bad(`${what} is true or false (${at}).`); return v === true; };
const words = (v, max, what, at) => {
  const s = typeof v === 'number' ? String(v) : typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '';
  if (s.length > max) throw bad(`${what} is ${max} characters at most (${at}).`);
  return s;
};
const idOf = (v, what) => {
  const s = String(v ?? '').trim().toLowerCase();
  if (!ID.test(s)) throw bad(v === undefined || v === '' ? `${what} needs an id.` : `“${v}” is not an id for ${what}.`, 'Lowercase letters, digits, - and _, like "trip" or "leaving-now".');
  return s;
};
const keyOf = (v, fallback, at) => {
  const s = v === undefined || v === null || v === '' ? fallback : String(v);
  if (s && (!KEY.test(s) || s === '__proto__')) throw bad(`“${v}” is not a storage key (${at}).`, 'Up to 80 letters, digits, dots, colons, - or _.');
  return s || undefined;
};

// ---------- what a tap does ----------
// opens a panel, sends words as the person, opens a link, or tells the silicon: one of them.

const DOES = ['opens', 'sends', 'link', 'tells'];
function doesOf(raw, at, { link = false, silent = false } = {}) {
  const given = DOES.filter((k) => raw[k] !== undefined && raw[k] !== null && raw[k] !== '' && raw[k] !== false && (k !== 'link' || link));
  if (given.length > 1) throw bad(`A tap does one thing, not ${given.join(' and ')} (${at}).`, 'opens: a panel’s id. sends: words, as the person’s own message. tells: true, so you hear of it.');
  if (!given.length) {
    if (silent) return {};
    throw bad(`What does a tap on it do (${at})?`, 'Give one of: "opens": "<a panel’s id>", "sends": "<words>", or "tells": true.');
  }
  if (given[0] === 'opens') return { opens: idOf(raw.opens, 'the panel it opens') };
  if (given[0] === 'sends') return { sends: words(raw.sends, 400, 'What it sends', at) };
  if (given[0] === 'link') return { link: linkOf(raw.link, at) };
  return { tells: flag(raw.tells, 'tells', at) || undefined };
}
function linkOf(v, at) {
  const l = clip(v, 500);
  if (!webLink(l)) throw bad(`A link must start with https:// (${at}).`);
  return l;
}

// ---------- the parts of a layout that are a chat's own ----------

// The fields each part takes, so a misspelt one is said rather than dropped without a word.
const LOOKS = ['size', 'weight', 'color', 'colour', 'tone', 'align'];
const BOX = ['type', 'children', 'items', 'gap', 'pad', 'padding', 'bg', 'background', 'radius', 'align', 'spread', 'grow', 'width', 'height', 'tap', 'id', 'says', 'label', 'link'];
const FIELDS = {
  col: BOX, row: BOX, stack: BOX,
  grid: ['type', 'columns', 'cols', 'children', 'items', 'gap'],
  pages: ['type', 'id', 'children', 'items', 'dots', 'every'],
  text: ['type', 'text', 'lines', 'strike', 'mono', 'key', ...LOOKS],
  countdown: ['type', 'to', 'until', 'done', ...LOOKS],
  icon: ['type', 'icon', 'name', 'size', 'color', 'colour', 'tone'],
  image: ['type', 'url', 'src', 'width', 'height', 'radius', 'fit', 'grow'],
  progress: ['type', 'value', 'progress', 'style', 'color', 'colour', 'tone', 'size', 'label', 'grow', 'key'],
  chart: ['type', 'kind', 'values', 'labels', 'color', 'colour', 'tone', 'height', 'max', 'grow', 'key'],
  check: ['type', 'id', 'key', 'text', 'label', 'detail', 'checked', 'check', 'color', 'colour', 'tone', 'tells'],
  button: ['type', 'id', 'label', 'text', 'icon', 'color', 'colour', 'tone', 'style', 'grow', 'closes', ...DOES],
  spacer: ['type', 'size'],
  divider: ['type', 'color', 'colour'],
  input: ['type', 'id', 'key', 'label', 'placeholder', 'kind', 'lines', 'button', 'tells'],
  toggle: ['type', 'id', 'key', 'text', 'label', 'detail', 'checked', 'color', 'colour', 'tone', 'tells'],
  select: ['type', 'id', 'key', 'label', 'options', 'value', 'tells'],
  tabs: ['type', 'id', 'labels', 'children', 'items'],
  list: ['type', 'id', 'key', 'check', 'add', 'remove', 'empty', 'color', 'colour', 'tone', 'tells'],
};

const extra = {
  kinds: MORE,
  part(type, raw, { at, kids, named, ctx }) {
    const lines = (v) => {
      if (v === undefined || v === null) return undefined;
      const n = Number(v);
      if (!Number.isInteger(n) || n < 1 || n > 8) throw bad(`lines is a whole number from 1 to 8 (${at}).`);
      return n > 1 ? n : undefined;
    };
    const tint = () => colour(raw.color ?? raw.colour ?? raw.tone, at);
    switch (type) {
      case 'input': {
        const label = words(raw.label, 60, 'A label', at);
        const id = named(raw.id ?? raw.key ?? (label || raw.placeholder), 'input');
        const button = words(raw.button, 24, 'A button', at);
        const key = keyOf(raw.key, button ? '' : id, at);     // with a button and no key, it is handed over and not kept
        ctx.taps.set(id, label || raw.placeholder || id);
        return drop({ type, id, key, label, placeholder: words(raw.placeholder, 80, 'A placeholder', at), kind: pick(raw.kind, INPUTS, `kind of input (${at})`, 'text'), lines: lines(raw.lines), button, tells: flag(raw.tells, 'tells', at) });
      }
      case 'toggle': {
        const text = words(raw.text ?? raw.label, 80, 'A toggle’s words', at);
        if (!text) throw bad(`A toggle needs its words (${at}).`, '"text": "Remind me"');
        const id = named(raw.id ?? raw.key ?? text, 'toggle');
        return { ...drop({ type, id, key: keyOf(raw.key, id, at), text, detail: words(raw.detail, 120, 'Its detail', at), color: tint(), tells: flag(raw.tells, 'tells', at) }), checked: flag(raw.checked, 'checked', at) };
      }
      case 'select': {
        const label = words(raw.label, 60, 'A label', at);
        const id = named(raw.id ?? raw.key ?? label, 'select');
        if (!Array.isArray(raw.options) || raw.options.length < 2 || raw.options.length > MAX.options) throw bad(`A select has 2 to ${MAX.options} options (${at}).`, '"options": [{ "value": "10", "label": "10 km" }, "15 km"]');
        const options = raw.options.map((o, i) => {
          const one = typeof o === 'string' || typeof o === 'number' ? { value: String(o), label: String(o) } : o;
          only(one, ['value', 'label', 'icon'], `Option ${i + 1} (${at})`);
          const value = words(one.value ?? one.label, 80, 'A value', at);
          const say = words(one.label ?? one.value, 40, 'A label', at);
          if (!value || !say) throw bad(`Option ${i + 1} needs a value and a label (${at}).`);
          return drop({ value, label: say, icon: icon(one.icon, at) });
        });
        if (new Set(options.map((o) => o.value)).size !== options.length) throw bad(`Two options have the same value (${at}).`);
        const value = raw.value === undefined || raw.value === null ? undefined : String(raw.value);
        if (value !== undefined && !options.some((o) => o.value === value)) throw bad(`“${value}” is not one of its options (${at}).`, `Its values: ${list(options.map((o) => o.value))}.`);
        return drop({ type, id, key: keyOf(raw.key, id, at), label, options, value, tells: flag(raw.tells, 'tells', at) });
      }
      case 'tabs': {
        const labels = Array.isArray(raw.labels) ? raw.labels.map((l) => words(l, 20, 'A tab’s label', at)) : [];
        if (labels.length < 2 || labels.length > MAX.tabs || labels.some((l) => !l)) throw bad(`Tabs have 2 to ${MAX.tabs} labels (${at}).`, '"labels": ["Today", "Later"], "children": [ …, … ]');
        const children = kids(2, MAX.tabs);
        if (children.length !== labels.length) throw bad(`Tabs have one part in children for each label: ${labels.length} labels, ${children.length} parts (${at}).`);
        return { type, id: named(raw.id ?? 'tabs', 'tabs'), labels, children };
      }
      default: {
        const id = named(raw.id ?? raw.key ?? 'list', 'list');
        return drop({ type: 'list', id, key: keyOf(raw.key, id, at), check: flag(raw.check, 'check', at), add: words(raw.add === true ? 'Add' : raw.add, 60, 'add', at), remove: flag(raw.remove, 'remove', at), empty: words(raw.empty, 80, 'empty', at), color: tint(), tells: flag(raw.tells, 'tells', at) });
      }
    }
  },
  // What a chat adds to a widget's parts: a key to read, and what a tap does.
  after(node, raw, where) {
    if (!raw || typeof raw !== 'object') return node;
    const at = `${where} › ${node.type}`;
    if (FIELDS[node.type]) only(raw, FIELDS[node.type], `A ${node.type} (${where})`);
    if (['text', 'progress', 'chart'].includes(node.type)) { const key = keyOf(raw.key, '', at); return key ? { ...node, key } : node; }
    if (node.type === 'check') return { ...node, key: keyOf(raw.key, node.id, at), ...(flag(raw.tells, 'tells', at) ? { tells: true } : {}) };
    if (node.type === 'button') {
      const does = doesOf(raw, at, { link: true, silent: true });
      const closes = flag(raw.closes, 'closes', at);
      // Nothing said: its silicon hears of the tap. One that only closes its panel is fine too.
      return { ...node, ...(Object.keys(does).length || closes ? does : { tells: true }), ...(closes ? { closes: true } : {}) };
    }
    return node;
  },
};

// A time a countdown counts to: "+2h", or a full date with its offset.
function moment(text) {
  const m = /^\+\s*(\d{1,4})\s*(m|min|h|d)$/i.exec(text.trim());
  if (m) return Date.now() + Number(m[1]) * { m: 6e4, min: 6e4, h: 36e5, d: 864e5 }[m[2].toLowerCase()];
  return Date.parse(text);
}

// ---------- the four things in it ----------

export function themeOf(raw) {
  only(raw ?? {}, THEME, 'The theme');
  return Object.fromEntries(Object.entries(raw || {}).map(([k, v]) => [k, colour(v, `theme ${k}`)]).filter(([, v]) => v));
}

export function hiddenOf(raw) {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) throw bad('hidden is a list of parts.', `Parts: ${list(HIDE)}.`);
  return [...new Set(raw.map((x) => pick(x, HIDE, 'part every app can hide', undefined)).filter(Boolean))];
}

const ACTION = ['id', 'label', 'icon', 'place', 'color', 'on', 'by', 'opens', 'sends', 'tells'];
export function actionOf(raw, given) {
  only(raw, ACTION, 'An action');
  const label = words(raw.label, 24, 'An action’s label', given ?? raw.id ?? 'action');
  const id = idOf(given ?? raw.id ?? label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''), 'an action');
  if (!label) throw bad(`The action “${id}” needs a label.`, 'Two words at most read best: "label": "Log a run".');
  const at = `action ${id}`;
  return drop({ id, label, icon: icon(raw.icon, at), place: pick(raw.place, ACTION_PLACES, `place for an action (${at})`, 'header'), color: colour(raw.color, at), on: onOf(raw.on, 'an action'), ...doesOf(raw, at) });
}

const PANEL = ['id', 'title', 'icon', 'place', 'layout', 'on', 'by', 'resize', 'toggle'];
export function panelOf(raw, given) {
  only(raw, PANEL, 'A panel');
  const id = idOf(given ?? raw.id, 'a panel');
  const at = `panel ${id}`;
  const title = words(raw.title, 40, 'A panel’s title', at);
  const place = pick(raw.place, PANEL_PLACES, `place for a panel (${at})`, 'sheet');
  if (!title) throw bad(`The panel “${id}” needs a title.`);
  if (raw.layout === undefined || raw.layout === null) throw bad(`The panel “${id}” has nothing in it.`, 'Give it a layout: { "type": "col", "children": [ … ] }.');
  const { tree } = layoutOf(raw.layout, { extra, moment }, at);
  return { ...drop({ id, title, icon: icon(raw.icon, at), place, on: onOf(raw.on, 'a panel'), layout: tree }), ...sideOf(raw, place === 'sidebar', at) };
}
// A column beside the messages can be made wider and put away, unless whoever made it says no. Only a no is kept.
export const sideOf = (raw, beside, at) => Object.fromEntries(['resize', 'toggle'].filter((k) => {
  flag(raw[k], k, at);
  return beside && raw[k] === false;
}).map((k) => [k, false]));

// Everything that opens a panel opens one that is there.
export function check(std) {
  const panels = new Set(std.panels.map((p) => p.id));
  const need = (id, who) => {
    if (!id || panels.has(id)) return;
    throw bad(`${who} opens the panel “${id}”, and there is none.`, panels.size ? `Panels: ${list([...panels])}. Add the panel first, then what opens it.` : 'Add the panel first, then what opens it.');
  };
  for (const a of std.actions) need(a.opens, `The action “${a.id}”`);
  for (const p of std.panels) for (const n of walk(p.layout)) need(n.opens, `The button “${n.id}” in the panel “${p.id}”`);
  if (std.actions.length > MAX.actions) throw bad(`A chat has ${MAX.actions} actions at most.`);
  if (std.panels.length > MAX.panels) throw bad(`A chat has ${MAX.panels} panels at most.`);
  if (Buffer.byteLength(JSON.stringify(std)) > MAX.bytes) throw bad('That is too much for one chat (64 KB at most).', 'Fewer parts, or shorter words.');
  return std;
}

// The whole description. `by` stays with each item whose id was there before.
export function standardOf(raw, { by, was = empty() } = {}) {
  only(raw, ['theme', 'hidden', 'actions', 'panels'], 'The standard description');
  const each = (items, make, what, before) => {
    if (items === undefined || items === null) return [];
    if (!Array.isArray(items)) throw bad(`${what} is a list.`);
    const made = items.map((x) => withBy(make(x), by, before));
    const twice = made.find((x, i) => made.findIndex((y) => y.id === x.id) !== i);
    if (twice) throw bad(`Two ${what} have the id “${twice.id}”.`);
    return made;
  };
  return check({
    theme: themeOf(raw.theme), hidden: hiddenOf(raw.hidden),
    actions: each(raw.actions, (x) => actionOf(x), 'actions', was.actions), panels: each(raw.panels, (x) => panelOf(x), 'panels', was.panels),
  });
}
// Who made it hears its taps, whoever changes its words later.
export function withBy(item, by, before = []) {
  const had = before.find((x) => x.id === item.id)?.by;
  return had || by ? { ...item, by: had || by } : item;
}

// What one kind of app reads: nothing that is only for the other.
export function shownOn(std, on) {
  const s = { ...empty(), ...(std || {}) };
  if (!ON.includes(on)) return s;
  const here = (x) => !x.on || x.on === on;
  const panels = s.panels.filter(here);
  const there = new Set(panels.map((p) => p.id));
  return { ...s, actions: s.actions.filter((a) => here(a) && (!a.opens || there.has(a.opens))), panels };
}

// ---------- finding a part, and what a person did with it ----------

export function partIn(panel, id) {
  for (const n of walk(panel?.layout)) {
    if (n.id === id && n.type !== 'pages' && n.type !== 'tabs') return n;
    if (n.tap === id) return { type: 'tap', id, label: n.says || id, tells: true };
  }
  return null;
}

// A value of `part` as it is kept, or null when it is taken away. Refuses what the part can not hold.
export function valueOf(part, v) {
  if (part.type === 'check' || part.type === 'toggle') {
    if (typeof v !== 'boolean') throw bad('That is true or false.');
    return v;
  }
  if (part.type === 'select') {
    const s = String(v ?? '');
    if (!part.options.some((o) => o.value === s)) throw bad('That is not one of its options.');
    return s;
  }
  const s = String(v ?? '').replace(/\r\n?/g, '\n').slice(0, MAX.value).trim();
  if (part.kind === 'number' && s && !Number.isFinite(Number(s))) throw bad('That is not a number.');
  return s || null;
}

const ROW = /^[\w-]{1,40}$/;
export const rowsOf = (v) => (Array.isArray(v) ? v : [])
  .map((r) => (typeof r === 'string' ? { text: r } : r))
  .filter((r) => r && typeof r === 'object' && typeof r.text === 'string' && r.text.trim())
  .map((r, i) => ({ ...r, id: ROW.test(String(r.id ?? '')) ? String(r.id) : `r${i + 1}` }))
  .slice(0, MAX.rows);

// One change of a shared list, made on the rows as they are now, so two people never undo each other.
export function changeRows(part, value, { do: what, item, text, value: checked }, by, at) {
  const rows = rowsOf(value);
  const i = rows.findIndex((r) => r.id === item);
  if (what === 'add') {
    if (!part.add) throw bad('Nobody can add to that list.');
    const said = String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX.row);
    if (!said) throw bad('Write something first.');
    if (!ROW.test(String(item || ''))) throw bad('A new row needs an id: letters, digits, - or _.');
    if (i >= 0) return { rows, row: rows[i], same: true };
    if (rows.length >= MAX.rows) throw bad(`A list holds ${MAX.rows} rows.`, 'Remove some first.');
    const row = { id: String(item), text: said, ...(part.check ? { checked: false } : {}), by, at };
    return { rows: [...rows, row], row };
  }
  if (i < 0) return { rows, row: null, same: true };           // someone removed it meanwhile
  if (what === 'remove') {
    if (!part.remove) throw bad('Rows of that list can not be removed.');
    return { rows: rows.filter((_, k) => k !== i), row: rows[i] };
  }
  if (what === 'check') {
    if (!part.check) throw bad('That list has no tick boxes.');
    if (typeof checked !== 'boolean') throw bad('A tick is true or false.');
    if (!!rows[i].checked === checked) return { rows, row: rows[i], same: true };
    const row = { ...rows[i], checked, ...(checked ? { done_by: by, done_at: at } : { done_by: undefined, done_at: undefined }) };
    return { rows: rows.map((r, k) => (k === i ? row : r)), row };
  }
  throw bad('What about that row?', 'do is one of: add, check, remove.');
}

export { progressOf };
