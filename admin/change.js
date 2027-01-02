// Before something is changed for somebody: whom it is about, what it does, what it would interrupt, and why it is done.
// Nothing happens without all of that. The server asks for the same again, and writes it in the log.
import { tell } from './ask.js';
import { form } from './fields.js';
import { button, el, face, ic, iconButton, say, swap, toast } from './ui.js';

let may = false;
export const mayChange = (yes) => { if (yes != null) may = yes; return may; };

// Who does several things for one person gives the same reason for each.
const reasons = new Map();
// What was being written when somebody closed the question, kept until this page is left.
const drafts = new Map();

// The button for a change, or nothing for somebody who may only look.
export const changes = (label, what, { icon, kind = 'sm', key, ...props } = {}) => may && button(label, { icon, kind, key: key || `do-${what.action}-${what.target || ''}`, ...props, on: { click: () => ask(what) } });

const sizes = (most) => { const top = parseInt(most, 10) || 1280; return [...new Set([256, 512, 768, 1024, 1536, 2048, 3072, 4096, 6144, 8192, 12288, 16384].filter((n) => n < top).concat(top))]; };
const shares = (most) => { const top = parseInt(most, 10) || 100; return [...new Set([25, 50, 75, 100, 150, 200, 300, 400, 600, 800].filter((n) => n < top).concat(top))]; };
const megabytes = (v) => { const m = /^(\d+)([MG])$/.exec(v || ''); return m ? Number(m[1]) * (m[2] === 'G' ? 1024 : 1) : null; };
const inWords = (mb) => (mb >= 1024 ? `${Number((mb / 1024).toFixed(2))} GB` : `${mb} MB`);

// `what`: { action, home, target, report, done } with home the id of whose it is and report the one it is done for; `done`
// is called after it went well. `limits` (home.limit only): what the Home has now and the most it can have.
export async function ask(what) {
  const { action, home, target, report, limits, done } = what;
  const draft = [action, home, target, report].join('|');
  let asked = null;                        // the fields the server wants filled in
  let value = limits ? { memory: limits.memory, cpu: limits.cpu } : undefined;
  let first = null;                        // what the server says it would do
  let busy = false;
  const body = el('div', { class: 'ask-body' });
  const title = el('h2', { id: 'ask-title' }, 'One moment');
  const dialog = el('dialog', { class: 'ask', 'aria-labelledby': 'ask-title' }, el('form', { method: 'dialog', novalidate: true },
    el('header', {}, title, iconButton('Close', 'x', { on: { click: () => close() } })), body));
  const back = document.activeElement?.dataset?.key;
  const close = () => {
    if (busy) return;
    if (asked) drafts.set(draft, asked.typed());
    dialog.close();
    dialog.remove();
    if (back) [...document.querySelectorAll('[data-key]')].find((x) => x.dataset.key === back)?.focus({ preventScroll: true });
  };
  dialog.addEventListener('cancel', (e) => { e.preventDefault(); close(); });
  dialog.addEventListener('mousedown', (e) => { if (e.target === dialog) close(); });
  document.body.append(dialog);
  swap(body, el('p', { class: 'dim' }, 'Looking at what this would do…'));
  dialog.showModal();

  const look = async () => { first = await tell('check', { action, home, target, report, value }); };
  try { await look(); } catch (e) {
    title.textContent = 'That can’t be done';
    swap(body, problem(e), el('footer', {}, button('Close', { on: { click: close } })));
    say(e.message);
    return;
  }
  if (!dialog.isConnected) return;
  const { person, subject } = first;
  const confirm = first.confirm || person.id;
  title.textContent = first.title;

  const says = el('p', { class: 'ask-says' }, first.says);
  const reason = el('textarea', { class: 'textarea', id: 'ask-reason', rows: 2, maxlength: 500, 'aria-describedby': 'ask-reason-hint', value: reasons.get(home) || '', on: { input: () => ready(), keydown: (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); go(); } } } });
  const typed = first.typed && el('input', { class: 'input mono', id: 'ask-typed', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', on: { input: () => ready() } });
  const despite = el('input', { type: 'checkbox', id: 'ask-despite', on: { change: () => ready() } });
  const warning = el('div', { class: 'ask-warn', hidden: true });
  const trouble = el('div', { class: 'ask-trouble' });
  const act = button(first.title, { kind: `primary${first.light ? '' : ' strong'}`, disabled: true, on: { click: () => go() } });
  const cancel = button('Cancel', { on: { click: () => close() } });
  const warn = (list) => {
    warning.hidden = !list.length;
    if (!list.length) { despite.checked = true; return; }
    despite.checked = false;
    swap(warning, el('div', { class: 'ask-warn-says' }, ic('warning', { solid: true }), el('div', {}, list.map((w) => el('p', {}, w)))), el('label', { class: 'ask-check' }, despite, 'Do it all the same'));
  };
  warn(first.warnings);

  const ready = () => { act.disabled = busy || (!first.kept && reason.value.trim().length < 3) || (asked && !asked.whole()) || (typed && typed.value.trim() !== person.id) || (!warning.hidden && !despite.checked); };

  const fields = [];
  if (first.fields?.length) {
    asked = form(first.fields, { reads: first.reads, had: drafts.get(draft), changed: () => ready() });
    fields.push(...asked.nodes);
  }
  if (limits) {
    const choose = (label, name, usual, options, current, word) => el('div', { class: 'field' }, el('label', { class: 'field-label', for: `ask-${name}` }, label),
      el('select', { class: 'select', id: `ask-${name}`, on: { change: async (e) => {
        value = { ...value, [name]: e.target.value || null };
        try { await look(); says.textContent = first.says; swap(trouble); } catch (x) { swap(trouble, problem(x)); }
      } } }, el('option', { value: '', ...(current ? {} : { selected: true }) }, `The usual (${word(usual)})`), options.map((v) => el('option', { value: v, ...(current === v ? { selected: true } : {}) }, word(v)))));
    fields.push(el('div', { class: 'ask-two' },
      choose('Memory', 'memory', limits.usual.memory, sizes(megabytes(limits.usual.memoryMost)).map((n) => `${n}M`), limits.memory, (v) => inWords(megabytes(v))),
      choose('Processor', 'cpu', limits.usual.cpu, shares(limits.usual.cpuMost).map((n) => `${n}%`), limits.cpu, (v) => `${v} of a core`)));
  }

  swap(body,
    person ? el('div', { class: 'ask-who' }, face(person), el('div', {}, el('b', {}, person.name || person.id), el('span', { class: 'mono' }, person.id)))
      : el('div', { class: 'ask-who' }, el('span', { class: 'thing-icon' }, ic(subject.icon || 'flag')), el('div', {}, el('b', {}, subject.label), subject.no ? el('span', { class: 'mono' }, subject.no) : el('span', { class: 'dim' }, subject.note))),
    says, ...fields, warning,
    first.kept ? el('p', { class: 'field-hint' }, KEPT[first.kept])
      : el('div', { class: 'field' }, el('label', { class: 'field-label', for: 'ask-reason' }, 'Why'), reason, el('span', { class: 'field-hint', id: 'ask-reason-hint' }, 'It goes in the log with your name. Everyone on the team can read it.')),
    typed && el('div', { class: 'field' }, el('label', { class: 'field-label', for: 'ask-typed' }, 'Type ', el('span', { class: 'mono' }, person.id), ' to confirm'), typed),
    trouble, el('footer', {}, cancel, act));
  ready();
  (limits ? body.querySelector('select') : asked?.first || (first.kept ? act.disabled ? cancel : act : reason)).focus();

  async function go() {
    ready();
    if (act.disabled) return;
    busy = true;
    if (!first.kept && home) reasons.set(home, reason.value.trim());
    const fixed = [...body.querySelectorAll('input, select, textarea'), cancel];
    for (const x of fixed) x.disabled = true;
    act.disabled = true;
    act.setAttribute('aria-busy', 'true');
    act.replaceChildren(ic('circle-notch', { cls: 'turning' }), 'Working on it');
    swap(trouble);
    try {
      const r = await tell('do', { action, home, target, report, value: asked ? asked.value() : value, reason: reason.value.trim(), confirm, despite: !warning.hidden && despite.checked });
      busy = false;
      asked = null;
      drafts.delete(draft);
      close();
      toast(person ? `${r.title}, for ${person.name || person.id}: ${r.how}` : `${r.title}: ${r.how}`);
      done?.();
    } catch (e) {
      busy = false;
      for (const x of fixed) x.disabled = false;
      act.removeAttribute('aria-busy');
      act.replaceChildren(first.title);
      if (e.code === 'in_the_middle') warn(e.details.warnings || [e.message]);
      else { swap(trouble, problem(e)); say(e.message); done?.(); }
      ready();
    }
  }
}
// Where the reason goes when it isn't for the log.
const KEPT = {
  decision: 'The log says who decided it, for whom and when. Why stays with the decision.',
  report: 'The log says who did it and when. What you write stays with the report.',
  hold: 'The log says who did it and when. Who asked for it stays with it.',
};
const problem = (e) => el('div', { class: 'ask-problem', role: 'alert' }, ic('warning-circle', { solid: true }), el('div', {}, el('p', {}, e.message), e.hint && el('p', { class: 'dim' }, e.hint)));
