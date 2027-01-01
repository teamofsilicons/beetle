// The panel at the foot of the chat list: who you are, and what is left of the AI accounts your silicons think
// with, each as its company's logo inside rings (the shorter limit inside, the longer outside). Resting the mouse
// on one says whose it is and when it starts over. Pressing the panel opens Settings; when something is wrong with
// Home it says so in a line under the name, and opens Settings there.
import { h, icon, avatar, hoverTip, dropTip } from './ui.js';
import { tightest, usageRings, usageTip, usageWords } from './home.js';
import { nearest, trouble } from './foot-say.js';

export function footPanel({ me, member, home, homeFailed, open, go }) {
  const name = me.display_name || me.id;
  const bad = trouble({ member, home, homeFailed });
  const shown = member && !bad ? nearest(home?.connected || [], (a) => tightest(a)?.left ?? 101) : [];
  const busy = member && !homeFailed && (!home || home.refreshing);
  dropTip();
  return h('button', {
    class: `foot-row foot-me${bad ? ' warn' : ''}`, type: 'button', 'data-key': 'me', title: null,
    'aria-label': [`${name}. Settings`, bad, ...shown.map(usageWords)].filter(Boolean).join('. '), 'aria-haspopup': 'dialog', 'aria-expanded': String(!!open),
    onclick: () => go(bad ? '#/settings/home' : '#/settings/'),
  }, avatar({ id: me.id, uuid: me.uuid, displayName: name, pfp: me.pfp_url }, 'sm'),
  h('span', { class: 'grow' }, h('b', {}, name), bad ? h('small', {}, icon('warning-circle'), bad) : null),
  busy ? h('span', { class: 'spin', 'aria-label': 'Checking Home' }) : null,
  shown.length ? h('span', { class: 'foot-logos' }, shown.map((a) => hoverTip(usageRings(a), () => usageTip(a)))) : null,
  shown.length || busy ? null : icon('gear-six', 'tail'));
}
