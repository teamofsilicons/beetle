// What has to be settled before Beetle opens: when somebody was born, and the terms. And the page of somebody who was turned
// away, or whose account is paused, closed or leaving. Each fills the window, and nothing of Beetle is under it. The words come
// from the server with each answer (docs/trust.md), and none are written here. Nothing of the birth date goes anywhere but
// in the one request that says it: it isn't kept here, counted or logged.
import { api, h, icon, oops, spinner, toast } from './ui.js';
import { failed } from './org-parts.js';
import { copyPart, dataPage } from './my-data.js';
import { actWhy, objectPart } from './trust-acts.js';
import { linked, longDay } from './trust-parts.js';

const ME = '/api/trust';
// `foot()`: whose page it is, with the way to another account. `done(said)`: Beetle can open. `out()`: signing out. `gone()`: the
// server signed them out already. Answers how to take it away.
export function trustPage({ root, foot, done, out, gone }) {
  let node = null;
  let over = false;
  let told = '';                                             // what is on screen, to notice when it is another thing
  const shut = () => { over = true; clearInterval(timer); document.removeEventListener('visibilitychange', seen); node?.remove(); node = null; };
  const actions = { take, done: (said) => { shut(); done(said); }, out, gone: () => { shut(); gone(); }, page, show, again: () => ask() };

  function page({ name, title, back = null }) {
    const heading = h('h1', { id: 'begin-title', tabindex: '-1' }, title);
    const box = h('div', { class: 'begin-in' });
    const next = h('div', { class: 'begin on trust', 'data-page': name, 'aria-labelledby': 'begin-title' },
      h('header', { class: 'begin-top' }, back ? h('button', { class: 'btn ghost sm', type: 'button', onclick: back }, icon('caret-left'), 'Back') : null),
      h('main', { class: 'begin-body' }, h('div', { class: 'begin-col' }, heading, box)), foot());
    if (node) node.replaceWith(next); else root.replaceChildren(next);
    node = next;
    document.title = `${title} · Beetle`;
    heading.focus({ preventScroll: true });
    return box;
  }
  function take(t) {
    if (over) return;
    told = tellingOf(t);
    if (!t.must) { actions.done(); return; }
    show(t);
  }
  function show(t) {
    const draw = t.state !== 'ok' ? STATES[t.state] : t.next === 'age' ? birth : t.next === 'terms' ? terms : null;
    if (draw) draw(t, actions);
    else page({ name: 'trust', title: 'Beetle' }).append(failed(new Error('This page is older than Beetle is now.'), () => location.reload()));
  }
  async function ask(quietly = false) {
    let t;
    try { t = await whole(await api(ME)); } catch (e) {
      if (!over && !quietly) page({ name: 'trust', title: 'Beetle' }).append(failed(e, () => ask()));
      return;
    }
    if (!over && !(quietly && tellingOf(t) === told)) take(t);
  }
  // Settled elsewhere, in another tab or by our team: looked at when somebody comes back to it, and now and then.
  const seen = () => { if (!document.hidden && told) ask(true); };
  const timer = setInterval(seen, 60000);
  document.addEventListener('visibilitychange', seen);
  root.replaceChildren(h('div', { class: 'signin' }, spinner('Opening Beetle…')));
  ask();
  return { shut, ask };
}
// The decision comes as its id: what it says is in the list of them.
async function whole(t) {
  if (typeof t.act !== 'string') return t;
  return { ...t, act: (await api(`${ME}/acts`)).items.find((a) => a.id === t.act) || null };
}
// Apart from `keep`, which is sealed anew each time.
const tellingOf = ({ keep, ...t }) => JSON.stringify(t);

// A press that asks the server: one at a time, and what went wrong is said.
async function busy(b, fn) {
  if (b.getAttribute('aria-busy') === 'true') return;
  b.setAttribute('aria-busy', 'true');
  try { await fn(); } catch (e) { oops(e); } finally { b.removeAttribute('aria-busy'); }
}
const button = (text, run, kind = '') => (text ? h('button', { class: `btn lg ${kind}`.trim(), type: 'button', onclick: (e) => busy(e.currentTarget, run) }, text) : null);
const acts = (...all) => h('div', { class: 'begin-acts' }, all);

// ---------- when somebody was born ----------

// The three parts stand as their language writes a date. None is filled in, and no year is named as an example.
const orderOf = () => new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'long', year: 'numeric' }).formatToParts(new Date()).map((p) => p.type).filter((t) => ['day', 'month', 'year'].includes(t));
const two = (n) => String(n).padStart(2, '0');
// A day there was, up to today. How old that makes somebody is for the server alone.
function dayOf({ day, month, year }) {
  if (![day, year].every((x) => /^\d+$/.test(x)) || year.length !== 4) return null;
  const text = `${year}-${two(month)}-${two(day)}`;
  const at = new Date(`${text}T00:00:00Z`);
  return Number.isNaN(at.getTime()) || at.toISOString().slice(0, 10) !== text || at > Date.now() + 864e5 ? null : text;
}
function birth(t, does, had = { day: '', month: '', year: '' }, problem = '') {
  const w = t.words;
  const box = does.page({ name: 'birth', title: w.title });
  const digits = (key, long) => h('input', { class: 'input', id: `birth-${key}`, inputmode: 'numeric', autocomplete: `bday-${key}`, maxlength: String(long), value: had[key], oninput: (e) => { const only = e.target.value.replace(/\D/g, ''); if (only !== e.target.value) e.target.value = only; } });
  const inputs = {
    day: digits('day', 2), year: digits('year', 4),
    month: h('select', { class: 'select', id: 'birth-month', autocomplete: 'bday-month' }, h('option', { value: '' }),
      Array.from({ length: 12 }, (_, i) => h('option', { value: String(i + 1), selected: had.month === String(i + 1) }, new Date(Date.UTC(2000, i, 15)).toLocaleDateString(undefined, { month: 'long', timeZone: 'UTC' })))),
  };
  const say = h('p', { class: 'trust-say', id: 'birth-say', role: 'alert' }, problem);
  for (const [key, input] of Object.entries(inputs)) {
    input.setAttribute('aria-label', w.says[key]);
    input.setAttribute('aria-describedby', 'birth-say');
    input.addEventListener('input', () => { input.removeAttribute('aria-invalid'); });
  }
  const order = orderOf();
  const told = (text, wrong) => {
    say.textContent = text;
    for (const key of order) inputs[key].toggleAttribute('aria-invalid', false);
    for (const key of wrong) inputs[key].setAttribute('aria-invalid', 'true');
    inputs[wrong[0]]?.focus();
  };
  const why = h('p', { class: 'trust-why', id: 'birth-why', hidden: true }, w.why.text);
  const ask = h('button', { class: 'link', type: 'button', 'aria-expanded': 'false', 'aria-controls': 'birth-why', onclick: () => { why.hidden = !why.hidden; ask.setAttribute('aria-expanded', String(!why.hidden)); } }, w.why.link);
  box.append(h('p', { class: 'lead' }, w.text),
    h('form', { novalidate: true, autocomplete: 'on', onsubmit: (e) => {
      e.preventDefault();
      const given = Object.fromEntries(order.map((key) => [key, inputs[key].value.trim()]));
      const open = order.filter((key) => !given[key]);
      if (open.length) { told(w.missing, open); return; }
      const day = dayOf(given);
      if (!day) { told(w.wrong, order); return; }
      confirmBirth(t, does, given, day);
    } },
    h('div', { class: 'birth-fields', role: 'group', 'aria-labelledby': 'begin-title' }, order.map((key) => h('div', { class: `field birth-${key}` }, h('label', { class: 'field-label', for: `birth-${key}` }, w.fields[key]), inputs[key]))),
    say, h('div', { class: 'begin-acts' }, h('button', { class: 'btn lg primary', type: 'submit' }, w.button))),
    h('div', { class: 'trust-ask' }, ask, why));
  if (problem) told(problem, order);
}
// Everybody is shown what they gave, whatever it was.
function confirmBirth(t, does, given, day) {
  const w = t.words.confirm;
  const back = (problem = '') => birth(t, does, given, problem);
  const box = does.page({ name: 'birth-confirm', title: w.title.replace('{date}', longDay(day)) });
  box.append(h('p', { class: 'lead' }, w.text), acts(
    button(w.yes, async () => {
      let next;
      try { next = await api(`${ME}/age`, { method: 'POST', body: { birth: day } }); } catch (e) {
        if (e.code === 'bad_date') { back(t.words.wrong); return; }
        if (e.code === 'too_many') { const at = e.details?.again_at; back(at ? t.words.tries.replace('{time}', new Date(at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })) : e.message); return; }
        throw e;
      }
      does.take(next);
    }, 'primary'),
    button(w.no, () => back())));
}

// ---------- the terms ----------

// A tick is never set for somebody, and the button always answers: it says what is still open.
function terms(t, does) {
  const w = t.words;
  const box = does.page({ name: 'terms', title: w.title });
  const say = h('p', { class: 'trust-say', role: 'alert' });
  const ticks = w.ticks.map((tick) => {
    const input = h('input', { type: 'checkbox', id: `tick-${tick.id}`, 'aria-describedby': tick.small ? `tick-${tick.id}-more` : null });
    input.addEventListener('change', () => { input.removeAttribute('aria-invalid'); if (ticks.every((x) => x.input.checked)) say.textContent = ''; });
    return { id: tick.id, input, node: h('div', { class: 'tick' }, input, h('div', {}, h('label', { for: `tick-${tick.id}` }, linked(tick.text, w.links)), tick.small ? h('small', { id: `tick-${tick.id}-more` }, tick.small) : null)) };
  });
  const open = (ids) => {
    say.textContent = w.open;
    for (const x of ticks) if (ids.includes(x.id)) x.input.setAttribute('aria-invalid', 'true');
    ticks.find((x) => ids.includes(x.id))?.input.focus();
  };
  box.append(h('p', { class: 'lead' }, w.text),
    ...(w.changes?.length ? [h('ul', { class: 'trust-list' }, w.changes.map((x) => h('li', {}, x)))] : []),
    h('div', { class: 'ticks' }, ticks.map((x) => x.node)),
    h('p', { class: 'trust-more' }, linked(w.more, w.links)), say,
    acts(button(w.button, async () => {
      const left = ticks.filter((x) => !x.input.checked).map((x) => x.id);
      if (left.length) { open(left); return; }
      try { does.take(await api(`${ME}/agree`, { method: 'POST', body: { version: t.version, ticks: ticks.map((x) => x.id) } })); } catch (e) {
        if (e.code === 'not_ticked') open(e.details?.ticks || []);
        else if (['newer_terms', 'age_first'].includes(e.code)) { await does.again(); toast(e.message); } else throw e;
      }
    }, 'primary')),
    h('div', { class: 'trust-other' },
      h('button', { class: 'link', type: 'button', onclick: () => {
        const at = does.page({ name: 'data', title: w.data, back: () => terms(t, does) });
        dataPage(at, { titled: (text) => { const top = at.parentElement.querySelector('h1'); top.textContent = text; document.title = `${text} · Beetle`; }, left: () => does.again(), still: () => at.isConnected });
      } }, w.data),
      h('button', { class: 'link', type: 'button', onclick: () => does.out() }, w.out)));
}

// ---------- turned away, paused, closed, leaving ----------

// Getting the copy opens it on the same page, and begins one where there is none.
function copyButton(text, place) {
  if (!text) return null;
  const b = button(text, async () => { const node = await copyPart({ start: true }); place.replaceChildren(node); b.hidden = true; node.focus(); });
  return b;
}
function away(t, does) {
  const w = t.words;
  const box = does.page({ name: 'away', title: w.title });
  const place = h('div', {});
  box.append(h('p', { class: 'lead' }, w.text), h('p', { class: 'trust-more' }, linked(w.slip, w.links)), place,
    acts(copyButton(w.copy, place), w.out ? button(w.out, () => does.out()) : button(w.button, () => does.gone(), 'primary')));
}
function stopped(t, does) {
  const w = t.words;
  const box = does.page({ name: t.state, title: w.title });
  const place = h('div', {});
  box.append(h('p', { class: 'lead' }, w.text),
    ...(t.act ? [actWhy(t.act, w.why), objectPart(t.act, { label: w.object, changed: () => does.again() })] : []),
    place, acts(copyButton(w.copy, place), button(w.out, () => does.out())));
}
function leaving(t, does) {
  const w = t.words;
  const box = does.page({ name: 'leaving', title: w.title });
  const place = h('div', {});
  const keep = t.why === 'asked' ? w.keep : null;
  box.append(h('p', { class: 'lead' }, w.text), ...(keep && w.mind ? [h('p', { class: 'trust-more' }, w.mind)] : []), place,
    acts(button(keep, async () => { const got = await api('/api/my-data/leave', { method: 'DELETE' }); does.done(got?.said); }, 'primary'), copyButton(w.copy, place), button(w.out, () => does.out())));
}
const STATES = { away, paused: stopped, closed: stopped, leaving };
