// The standard description of an interface: what the checker takes, and what it says about the rest.
//   node --test test/interface-standard.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as standard from '../server/interface-standard.js';

const page = fs.readFileSync(new URL('../docs/standard-interface.md', import.meta.url), 'utf8');
const examples = [...page.slice(page.indexOf('## Three examples')).matchAll(/```json\n([\s\S]*?)```/g)].map((m) => JSON.parse(m[1])).filter((x) => x.panels || x.actions);
const panel = (layout, more = {}) => ({ panels: [{ id: 'p', title: 'P', layout, ...more }] });
const says = (raw, words, hint) => assert.throws(() => standard.standardOf(raw, { by: 'si:scout' }), (e) => {
  assert.equal(e.status, 400);
  assert.match(e.message, words);
  if (hint) assert.match(e.hint || '', hint);
  return true;
});

test('the three examples in docs/standard-interface.md are taken as they are written', () => {
  assert.equal(examples.length, 3);
  for (const raw of examples) {
    const made = standard.standardOf(raw, { by: 'si:scout' });
    assert.deepEqual(Object.keys(made).sort(), ['actions', 'hidden', 'panels', 'theme']);
    assert.equal(made.panels.length, (raw.panels || []).length);
    assert.equal(made.actions.length, (raw.actions || []).length);
    for (const x of [...made.panels, ...made.actions]) assert.match(x.by, /^si:/);
    // What was checked once is taken again as it is.
    assert.deepEqual(standard.standardOf(made, { by: 'si:scout', was: made }), made);
  }
});

test('what is wrong is named, with where it is and what to write instead', () => {
  says({ panel: [] }, /panel/);
  says({ theme: { accent: 'violett' } }, /“violett” is not a colour \(theme accent\)/, /violet/);
  says({ theme: { accnt: 'violet' } }, /accnt/);
  says({ hidden: ['messages'] }, /“messages”/, /avatar, status/);
  says({ actions: [{ id: 'a', label: 'A' }] }, /What does a tap on it do/, /opens/);
  says({ actions: [{ id: 'a', label: 'A', tells: true, sends: 'Hi' }] }, /one/i);
  says({ actions: [{ id: 'a', label: 'A label that goes on and on', tells: true }] }, /24 characters/);
  says({ actions: [{ id: 'a', label: 'A', opens: 'nowhere' }] }, /opens the panel “nowhere”, and there is none/, /Add the panel first/);
  says({ actions: [{ id: 'a', label: 'A', tells: true }, { id: 'a', label: 'B', tells: true }] }, /Two actions have the id “a”/);
  says(panel({ type: 'buton', label: 'x' }), /“buton” is not a part/, /button/);
  says(panel(null), /nothing in it/);
  says(panel({ type: 'select', id: 's', key: 's', options: [{ value: 'a', label: 'A' }] }), /2/);
  says({ actions: Array.from({ length: 13 }, (_, i) => ({ id: `a${i}`, label: 'A', tells: true })) }, /12 actions at most/);
});

test('nothing in it can be code, or a link that runs', () => {
  for (const link of ['javascript:alert(1)', 'data:text/html,x', 'file:///etc/passwd']) says(panel({ type: 'button', id: 'b', label: 'B', link }), /link/i);
  const made = standard.standardOf(panel({ type: 'text', text: '<img src=x onerror=alert(1)>' }));
  assert.equal(made.panels[0].layout.text, '<img src=x onerror=alert(1)>');       // words, which every app draws as words
});

test('a phone and a desktop each read only what is for them', () => {
  const layout = { type: 'text', text: 'Hi' };
  const std = standard.standardOf({ panels: [{ id: 'big', title: 'Big', on: 'desktop', layout }, { id: 'all', title: 'All', layout }], actions: [{ id: 'one', label: 'One', opens: 'big' }, { id: 'two', label: 'Two', opens: 'all' }, { id: 'three', label: 'Three', on: 'mobile', tells: true }] });
  const ids = (on) => { const s = standard.shownOn(std, on); return [s.panels.map((p) => p.id), s.actions.map((a) => a.id)]; };
  assert.deepEqual(ids('desktop'), [['big', 'all'], ['one', 'two']]);
  assert.deepEqual(ids('mobile'), [['all'], ['two', 'three']]);                 // a button whose panel isn't there goes with it
  assert.deepEqual(ids(undefined), [['big', 'all'], ['one', 'two', 'three']]);
});

test('whoever made a button or panel stays its maker when another silicon changes it', () => {
  const first = standard.standardOf({ actions: [{ id: 'a', label: 'A', tells: true }] }, { by: 'si:scout' });
  const next = standard.standardOf({ actions: [{ id: 'a', label: 'Better', tells: true, by: 'si:evil' }, { id: 'b', label: 'B', tells: true }] }, { by: 'si:nova', was: first });
  assert.deepEqual(next.actions.map((a) => [a.label, a.by]), [['Better', 'si:scout'], ['B', 'si:nova']]);
});

test('two people changing one list at once both count', () => {
  const part = { type: 'list', id: 'l', key: 'l', check: true, add: 'Add', remove: true };
  let rows = standard.changeRows(part, null, { do: 'add', item: 'one', text: ' Book  the hall ' }, 'c:ana', 't1').rows;
  rows = standard.changeRows(part, rows, { do: 'add', item: 'two', text: 'Buy cups' }, 'c:bo', 't2').rows;
  assert.deepEqual(rows.map((r) => [r.text, r.by]), [['Book the hall', 'c:ana'], ['Buy cups', 'c:bo']]);
  assert.equal(standard.changeRows(part, rows, { do: 'add', item: 'two', text: 'Buy cups' }, 'c:bo', 't3').rows.length, 2);        // the same tap sent again
  rows = standard.changeRows(part, rows, { do: 'check', item: 'one', value: true }, 'c:bo', 't4').rows;
  assert.equal(rows[0].checked, true);
  rows = standard.changeRows(part, rows, { do: 'remove', item: 'one' }, 'c:ana', 't5').rows;
  assert.deepEqual(rows.map((r) => r.id), ['two']);
  assert.equal(standard.changeRows(part, rows, { do: 'check', item: 'one', value: true }, 'c:bo', 't6').same, true);              // gone meanwhile
  assert.throws(() => standard.changeRows({ ...part, add: undefined }, rows, { do: 'add', item: 'x', text: 'x' }, 'c:bo', 't'), /Nobody can add/);
});

test('a sidebar can be made wider and put away, unless it says no', () => {
  const layout = { type: 'text', text: 'x' };
  const made = (more) => standard.standardOf(panel(layout, more), { by: 'si:scout' }).panels[0];
  const kept = ({ resize, toggle }) => [resize, toggle];
  assert.deepEqual(Object.keys(made({ place: 'sidebar' })).filter((k) => ['resize', 'toggle'].includes(k)), [], 'nothing is written for what is always so');
  assert.deepEqual(kept(made({ place: 'sidebar', resize: false })), [false, undefined]);
  assert.deepEqual(kept(made({ place: 'sidebar', toggle: false })), [undefined, false]);
  assert.deepEqual(kept(made({ place: 'sidebar', resize: true, toggle: null })), [undefined, undefined]);
  // A sheet and a banner have neither, and a panel that becomes one needs no other change.
  assert.deepEqual(kept(made({ place: 'sheet', resize: false, toggle: false })), [undefined, undefined]);
  says(panel(layout, { place: 'sidebar', resize: 'no' }), /resize is true or false \(panel p\)/);
  const once = made({ place: 'sidebar', resize: false, toggle: false });
  assert.deepEqual(made(once), once);
});
