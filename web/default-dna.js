// "Default DNA": what every new silicon starts with, for this Beetle's owners (server/default-dna.js).
// The editor of minds.js on a draft the host keeps, so a half-written prompt survives a closed page and
// reaches no silicon until it is saved. Silicons that are here already get the new text only by a
// button of its own.
// The shell calls defaultDnaPage(ctx, main) with ctx = { onLeave }.
import { api, h, icon, oops, toast, spinner, confirmBox, when } from './ui.js';
import { hostStore, mindsEditor } from './minds.js';
import { KINDS } from './model-options.js';

const AT = '/api/defaults';
const silicons = (n) => `${n} ${n === 1 ? 'silicon' : 'silicons'}`;

export async function defaultDnaPage(ctx, main) {
  document.title = 'Default DNA · Beetle';
  const bar = h('div', { class: 'apply-wrap' });
  const here = h('div', { 'aria-live': 'polite' });
  const box = h('div', { class: 'stack' }, spinner('Reading it…'));
  main.replaceChildren(h('div', { class: 'page default-dna' }, bar, h('div', { class: 'page-in' },
    h('div', { class: 'page-head' }, h('h1', {}, 'Default DNA'), h('p', { class: 'lead' }, 'Every new silicon starts with this.')), here, box)));
  let editor = null;
  let asked = 0;

  // The kind of work each mind is for. Which model that is, each Home decides.
  function role(mind) {
    const v = store.view();
    const { model, ships } = v.minds.find((m) => m.name === mind.name);
    const pick = h('select', { class: 'select', onchange: async () => { if (!await store.edit({ models: { [mind.name]: pick.value } })) pick.value = model; } },
      [...new Set([...v.kinds, model])].map((k) => h('option', { value: k, selected: k === model }, `${KINDS[k] || k}${k === ships ? ' (what ships)' : ''}`)));
    return h('label', { class: 'mind-role' }, h('span', {}, 'Thinks with'), pick);
  }
  const store = hostStore(AT, {
    running: false, role, took: (v) => drawBar(v), clash: (patch) => editor.clash(patch),
    words: { reset: 'Back to what ships', resetList: 'Back to the list that ships', back: 'back to what ships', same: 'The same as what ships.' },
  });

  function drawBar(v) {
    if (!v.unsaved) {
      if (bar.childElementCount) { bar.replaceChildren(); look(); }
      return;
    }
    here.replaceChildren();                                // what it says is about the text that is saved
    if (bar.childElementCount) return;                     // and a button being pressed is not drawn away
    const drop = h('button', { class: 'btn sm ghost', type: 'button', onclick: async () => {
      if (await confirmBox({ title: 'Drop your changes?', text: 'What was last saved stays the default.', action: 'Drop them', danger: true })) finish(true);
    } }, 'Drop');
    const save = h('button', { class: 'btn sm primary', type: 'button', onclick: () => finish(false) }, 'Save');
    const finish = async (dropped) => {
      save.disabled = drop.disabled = true;
      if (dropped) editor.forget();
      else if (!await editor.flush()) {                    // what was refused said why
        if (editor.undecided()) toast('Another window changed a text you are editing. Choose which one to keep.', 'bad');
        save.disabled = drop.disabled = false;
        return;
      }
      try {
        const v2 = await api(`${AT}/save`, { method: 'POST', body: { revision: store.view().revision, ...(dropped ? { drop: true } : {}) } });
        store.take(v2);
        editor.draw();
        toast(dropped ? 'Your changes were dropped.' : 'Saved. Every new silicon starts with it.');
      } catch (e) {
        if (e.code === 'changed') { await store.load().catch(() => {}); editor.draw(); }
        oops(e);
      }
      save.disabled = drop.disabled = false;
    };
    bar.replaceChildren(h('div', { class: 'apply-bar' }, h('span', {}, icon('info'), 'Not in use until you save.'), h('span', {}, drop, save)));
  }

  // ---------- the silicons that are here already ----------

  async function look() {
    const mine = asked += 1;
    try {
      const got = await api(`${AT}/silicons`);
      if (mine === asked && !store.view().unsaved) drawHere(got);
    } catch { /* only a count: the next save or visit asks again */ }
  }
  function drawHere({ behind, own, unread, update }) {
    const act = (label, url, said) => {
      const b = h('button', { class: 'btn sm', type: 'button', onclick: async () => {
        b.disabled = true;
        b.replaceChildren(h('span', { class: 'spin' }), label);
        asked += 1;
        try { const r = await api(url, { method: 'POST', body: {} }); toast(said(r)); drawHere(r); } catch (e) { oops(e); look(); }
      } }, label);
      return b;
    };
    const kids = [];
    if (behind) {
      kids.push(h('div', { class: 'row wrap' }, h('b', { class: 'grow' }, `${silicons(behind)} still ${behind === 1 ? 'has' : 'have'} the former text`),
        act('Update them too', `${AT}/silicons`, (r) => `${silicons(r.updated)} updated.`)));
    } else if (update) {
      kids.push(h('div', { class: 'row wrap' }, h('b', { class: 'grow' }, `Updated ${silicons(update.count)} · ${when(update.at)}`),
        act('Put the former text back', `${AT}/silicons/undo`, (r) => `${silicons(r.restored)} ${r.restored === 1 ? 'has' : 'have'} the former text again.`)));
    }
    if (kids.length) {
      kids.push(h('p', { class: 'field-hint' }, [
        behind ? 'Only what nobody has changed.' : null,
        own ? `Own changes in ${silicons(own)} are left as they are.` : null,
        'New text is read when a silicon next begins a conversation. Parts added or removed take hold when it restarts.',
      ].filter(Boolean).join(' ')));
    }
    if (unread) kids.push(h('p', { class: 'field-hint bad' }, `${silicons(unread)} couldn’t be reached just now.`));
    here.replaceChildren(...(kids.length ? [h('section', { class: 'default-here' }, kids)] : []));
  }

  ctx.onLeave(() => editor?.flush());
  await store.load();
  if (!box.isConnected) return;
  editor = mindsEditor(store);
  box.replaceChildren(editor.node);
  look();
}
