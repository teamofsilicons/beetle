// A stand-in, so that this branch runs alone: thread 10's file of this name takes its place whole.
import { api, h, icon } from './ui.js';
import { card, row, label } from './hub-parts.js';

const NAMES = { macos: 'Mac', windows: 'Windows', ios: 'iPhone and iPad', android: 'Android' };
export function notice() { return null; }
export function page() {
  const box = h('div', { class: 'hub-stack' });
  api('/api/me').then(({ download: d }) => {
    if (!d) { box.replaceChildren(card(row({ title: 'Beetle is a page here', about: 'There is no app of it to get from this Beetle yet.' }))); return; }
    box.replaceChildren(label('Beetle for your devices'), card(
      ...['macos', 'windows'].filter((p) => d[p]?.url).map((p) => row({ title: NAMES[p], about: `Beetle ${d[p].version || ''}`.trim(), end: h('a', { class: 'btn sm', href: d[p].url }, icon('download-simple'), 'Download') })),
      row({ title: 'Phones and tablets', about: 'Scan this with its camera.', end: d.qr ? h('img', { src: d.qr, width: 96, height: 96, alt: 'QR code for Beetle’s app' }) : h('a', { class: 'btn sm', href: d.url || '/get', target: '_blank', rel: 'noopener' }, 'Get it') })));
  }, () => {});
  return box;
}
