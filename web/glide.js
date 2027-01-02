// The sliding hover for the host page: every list that is hovered through gets one highlight that
// glides between its rows (the code, and what it does, is web/tab/glide.js; the chat frame is handed
// the same file). The lists are named here once; each is given its glide as soon as it is in the
// page, so nothing that draws a list needs to know. Their look is in web/basics.css.
import './tab/glide.js';

export const glide = globalThis.beetleGlide;

glide.auto([
  // The chats, and the selected one's blue box, which glides to the chat opened next.
  { list: '.side-scroll', items: '.chat-row', active: '.chat-row[aria-current="true"]', skip: '.side-label', reach: 28 },
  { list: '.side-foot', items: '.foot-row', axis: 'xy' },   // what waits for an update, and the two buttons side by side under it
  // What menu() opens (web/ui.js).
  { list: '.menu', items: '.menu > button[role^="menuitem"]', skip: '.menu > :not(button, hr)' },   // not over its heading
  // A silicon's settings: its sections, and the one that is open.
  { list: '.settings-nav', items: '.nav-item', active: '.nav-item[aria-current="page"]', skip: '.who', reach: 28, axis: 'xy' },   // a column, or a row when the page is narrow
  { list: '.hub-list', items: '.nav-item', active: '.nav-item[aria-current="page"]', skip: '.hub-group' },   // Settings
  // Pickers and suggestions: Forward's chats, people and chats found by a search, the apps to add.
  { list: '.pick-list', items: '.pick-row' },
  { list: '.found-list', items: 'button.found', skip: '.found-head' },
  { list: '.app-pick-list', items: '.app-pick-row' },
]);
