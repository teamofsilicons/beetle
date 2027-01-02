// Asking for a silicon, in an organization, for who can't make one: a name and what it should do. Its owners and admins see it
// among their Requests, with Create, Change first and Decline (silicon-requests.js). Shown in the place of "New silicon".
import { api, h, avatar, orgAvatar } from './ui.js';
import { newAvatarSeed } from './create.js';
import { onSwitch } from './whose.js';
import { failed } from './org-parts.js';
import * as wishes from './silicon-requests.js';

let form = null;                                           // what is typed, until it was sent
onSwitch(() => { form = null; });

export function askPage(ctx, main) {
  const { org } = ctx.me;
  document.title = 'Ask for a silicon · Beetle';
  form ||= { name: '', about: '', seed: newAvatarSeed() };
  const name = h('input', { class: 'input', value: form.name, maxlength: '60', placeholder: 'Scribe', autocomplete: 'off', autofocus: true });
  const about = h('textarea', { class: 'textarea', rows: '4', maxlength: '400', placeholder: 'Writes down what customers ask, every evening.' });
  about.value = form.about;
  const say = h('div', { 'aria-live': 'polite' });
  const go = h('button', { class: 'btn primary lg', type: 'submit' }, 'Ask');
  const face = h('div', { class: 'create-photo' });
  const settle = () => { form.name = name.value; form.about = about.value; go.disabled = !(name.value.trim().length >= 2 && about.value.trim()); };
  for (const n of [name, about]) n.addEventListener('input', settle);
  face.append(avatar({ id: 'si:new', displayName: '', seed: form.seed }, 'xl'));
  const send = async (e) => {
    e.preventDefault();
    if (go.disabled) return;
    go.disabled = true;
    say.replaceChildren();
    try {
      await api('/api/org/silicon-requests', { method: 'POST', body: { name: form.name.trim(), about: form.about.trim(), pfpSeed: form.seed } });
      const asked = form.name.trim();
      form = null;
      wishes.load();
      sent(ctx, main, asked);
    } catch (err) { say.replaceChildren(failed(err)); go.disabled = false; }
  };
  main.replaceChildren(h('div', { class: 'page create-page' }, h('form', { class: 'page-in narrow', onsubmit: send },
    h('div', { class: 'page-head' }, h('h1', {}, 'Ask for a silicon'), h('p', {}, `${org.name}’s owners and admins make it, or say why not.`)),
    h('div', { class: 'create-form' }, h('div', { class: 'create-top' }, face, h('div', { class: 'stack grow' }, h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Name'), name))),
      h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'What should it do?'), about)),
    say, h('div', { class: 'create-foot' }, h('span', {}), go))));
  settle();
}
// They were asked: from here on it is in the list of silicons, until somebody answers.
export function sent(ctx, main, name) {
  const { org } = ctx.me;
  document.title = 'Asked · Beetle';
  main.replaceChildren(h('div', { class: 'welcome' }, h('div', { class: 'welcome-in', role: 'status' }, orgAvatar(org, 'xl'), h('h1', {}, `You asked for ${name}`), h('p', {}, `We’ve asked ${org.name}’s owners and admins. You’ll hear here, and when it’s made it’s in your list.`),
    h('div', { class: 'row wrap' }, h('button', { class: 'btn primary', type: 'button', onclick: () => ctx.go('#/org/silicons') }, 'See what you asked for'), h('button', { class: 'btn', type: 'button', onclick: () => ctx.go('#/') }, 'Back to chats')))));
}
