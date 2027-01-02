// The foot of the chat list: two buttons.
//
//   left    who you are. It opens a menu: the accounts on this device (accounts-here.js), Settings, Sign out
//   right   your Home: what is left of the AI accounts your silicons think with, each as its company's logo inside
//           rings (the shorter limit inside, the longer outside). Resting the mouse on one says whose it is and when
//           it starts over. Pressing it opens Home. When something is wrong with Home, it says so here in a few words.
//           Somebody without a Home of their own (a guest) has only the left one.
import { h, icon, avatar, hoverTip, dropTip, menu } from './ui.js';
import { accountsHere } from './accounts-here.js';
import { tightest, usageRings, usageTip, usageWords } from './home.js';
import { nearest, trouble } from './foot-say.js';

// `closed`: called when the menu is gone (the foot is not drawn again under an open one).
export function footPanel({ me, member, home, homeFailed, go, signOut, closed }) {
  dropTip();
  return h('div', { class: 'foot-two' }, you({ me, go, signOut, closed }), member ? yourHome({ home, homeFailed, go }) : null);
}

function you({ me, go, signOut, closed }) {
  const name = me.display_name || me.id;
  const open = (at) => menu(at, [
    ...accountsHere({ me, go }).map((a) => ({ label: a.name, face: avatar(a.face, 'xs'), on: !!a.current, run: a.pick })),
    'sep',
    { label: 'Settings', icon: 'gear-six', run: () => go('#/settings/') },
    signOut ? 'sep' : null,
    signOut ? { label: 'Sign out', icon: 'sign-out', opens: true, run: signOut } : null,
  ], { side: 'above', label: 'Your account', onClose: closed });
  return h('button', { class: 'foot-row foot-me', type: 'button', 'data-key': 'me', 'aria-label': `${name}. Accounts and settings`, 'aria-haspopup': 'menu', 'aria-expanded': 'false', onclick: (e) => open(e.currentTarget) },
    avatar({ id: me.id, uuid: me.uuid, displayName: name, pfp: me.pfp_url }, 'sm'), h('b', { class: 'grow' }, name));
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
