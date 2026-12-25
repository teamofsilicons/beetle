// Whom a model change is for. A change in one silicon's settings reaches that silicon alone, which
// people don't expect, so this asks: only this one, or every silicon that lets the Home pick. It shows
// who those are and who has a choice of their own, and makes the Home's change right here.
import { api, h, avatar, modal, spinner, toast, oops } from './ui.js';
import { KINDS, optionSummary } from './model-options.js';

const kindWord = (cat) => KINDS[cat.id] || cat.label;

// `kind`: the Home's list the mind goes by. `model`: the one picked, or null when only its thinking or
// speed changed; `options`: what those are now. Answers 'one', 'all' (the Home is changed already), or
// nothing when it was closed.
export async function askScope({ s, kind, model, options }) {
  let ready = null;
  const one = h('input', { type: 'radio', name: 'scope', checked: true, value: 'one' });
  const all = h('input', { type: 'radio', name: 'scope', value: 'all', disabled: true });
  const who = h('div', { class: 'scope-who' }, spinner('Seeing who this reaches…'));
  const title = h('b', {}, 'Every silicon in your Home');
  const faces = (list) => h('ul', { class: 'scope-faces' }, list.map((x) => h('li', {}, avatar({ ...x, id: x.id }, 'xs'), x.displayName)));

  (async () => {
    try {
      const [{ silicons }, { categories }] = await Promise.all([api('/api/home/followers'), api('/api/home/routing')]);
      const cat = categories.find((c) => c.id === kind);
      if (!cat) throw new Error('Your Home has no list for this kind of work.');
      const uses = silicons.map((x) => ({ ...x, minds: x.minds.filter((m) => m.kind === kind) })).filter((x) => x.minds.length || x.handle === s.handle);
      const follow = uses.filter((x) => x.handle === s.handle || x.minds.some((m) => m.follows));
      const own = uses.filter((x) => !follow.includes(x));
      ready = cat;
      all.disabled = false;
      who.replaceChildren(...[
        h('p', { class: 'field-hint' }, `Changes your Home’s “${kindWord(cat)}” list, which ${follow.length === 1 ? 'only this one follows now' : 'these follow'}. New silicons will too.`),
        faces(follow),
        own.length ? h('p', { class: 'field-hint' }, `${own.length === 1 ? 'Keeps its' : 'Keep their'} own choice:`) : null,
        own.length ? faces(own) : null,
      ].filter(Boolean));
    } catch (e) { who.replaceChildren(h('p', { class: 'field-hint bad' }, e.message)); }
  })();

  const what = [model?.label || model?.name, optionSummary({ effort: options.effort, fast: options.fastMode }, model)].filter(Boolean).join(' · ');
  const choice = (input, name, ...kids) => h('label', { class: 'scope' }, input, h('span', { class: 'grow' }, name, ...kids));
  return modal({
    title: model ? `Use ${model.label || model.name} for…` : 'Change this for…',
    body: h('div', { class: 'stack', role: 'radiogroup', 'aria-label': 'Whom this is for', onkeydown: (e) => {
      if (e.key === 'Enter') e.currentTarget.closest('.modal').querySelector('footer .btn.primary').click();
    } },
      choice(one, h('b', {}, `Only ${s.displayName}`), h('p', { class: 'field-hint' }, s.stage === 'deployed' ? 'The others stay as they are. It changes when it restarts.' : 'The others stay as they are.')),
      choice(all, title, who)),
    actions: [{ label: 'Cancel' }, { label: 'Change', kind: 'primary', run: async () => {
      if (!all.checked) return 'one';
      await changeHome(ready, { model, options, what });
      return 'all';
    } }],
  });
}

// The model goes first in the Home's list and the rest stay behind it, for when it runs out.
async function changeHome(cat, { model, options, what }) {
  const models = model ? [model.address, ...cat.models.filter((x) => x !== model.address)] : cat.models;
  const next = { ...cat.options, ...options };
  const put = (revision, m, o) => api('/api/home/routing', { method: 'PUT', body: { lists: { [cat.id]: { revision, models: m, options: o } } } });
  const { categories: [saved] } = await put(cat.revision, models, next);
  toast(`Your Home now uses ${what || 'this'} for “${kindWord(cat)}” work, from each silicon’s next message.`, 'good', {
    action: { label: 'Undo', run: () => put(saved.revision, cat.models, cat.options || {}).then(() => toast('Your Home is as it was.'), oops) },
  });
}
