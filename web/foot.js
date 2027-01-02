// The foot of the chat list: two buttons.
//
//   left    who you are, and in which organization. It opens a menu (accounts-here.js): the accounts on this device, Settings,
//           Sign out. A dot on the photo says that something is unread in another account
//   right   your Home: what is left of the AI accounts your silicons think with, each as its company's logo inside
//           rings (the shorter limit inside, the longer outside). Resting the mouse on one says whose it is and when
//           it starts over. Pressing it opens Home. When something is wrong with Home, it says so here in a few words.
//           Somebody without a Home of their own (a guest) has only the left one.
import { h, icon, avatar, hoverTip, dropTip, menu } from './ui.js';
import * as accounts from './accounts-here.js';
import { tightest, usageRings, usageTip, usageWords } from './home.js';
import { nearest, trouble } from './foot-say.js';

// `me` is the answer of /api/me, `sees` whether the Home is theirs to look at. `closed`: called when the menu is gone (the
// foot is not drawn again under an open one).
export function footPanel({ me, sees, home, homeFailed, go, signOut, closed }) {
  dropTip();
  return h('div', { class: 'foot-two' }, you({ me, go, signOut, closed }), sees ? yourHome({ home, homeFailed, go }) : null);
}

function you({ me, go, signOut, closed }) {
  const name = me.account.display_name || me.account.id;
  const where = me.org ? me.org.name : accounts.several() ? 'Individual' : '';
  const more = accounts.elsewhere();
  const open = (at) => menu(at, accounts.menuRows({ me, go, signOut }), { side: 'above', label: 'Your accounts', onClose: closed });
  return h('button', { 'data-count': 'account.menu', class: 'foot-row foot-me', type: 'button', 'data-key': 'me', 'aria-label': [`${name}${where ? `, ${where}` : ''}`, more ? `${more} unread in other accounts` : '', 'Accounts and settings'].filter(Boolean).join('. '), 'aria-haspopup': 'menu', 'aria-expanded': 'false', onclick: (e) => open(e.currentTarget) },
    h('span', { class: 'foot-face' }, avatar({ id: me.account.id, uuid: me.account.uuid, displayName: name, pfp: me.account.pfp_url }, 'sm'), more ? h('i', { class: 'foot-dot' }) : null),
    h('span', { class: 'foot-name grow' }, h('b', {}, name), where ? h('small', {}, where) : null));
}

function yourHome({ home, homeFailed, go }) {
  const bad = trouble({ member: true, home, homeFailed });
  const shown = bad ? [] : nearest(home?.connected || [], (a) => tightest(a)?.left ?? 101);
  const busy = !homeFailed && (!home || home.refreshing);
  return h('button', { class: `foot-row foot-home${bad ? ' warn' : ''}`, type: 'button', 'data-key': 'home', title: shown.length ? null : 'Home',
    'aria-label': ['Home', bad, ...shown.map(usageWords)].filter(Boolean).join('. '), 'aria-haspopup': 'dialog', onclick: () => go('#/settings/home') },
  busy ? h('span', { class: 'spin', 'aria-label': 'Checking Home' }) : null,
  bad ? [icon('warning-circle'), h('span', { class: 'foot-bad' }, bad)] : null,
  shown.length ? h('span', { class: 'foot-logos' }, shown.map((a) => hoverTip(usageRings(a), () => usageTip(a)))) : null,
  bad || shown.length || busy ? null : icon('house-simple'));
}
