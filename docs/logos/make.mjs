// Five directions for Beetle's logo, each as an SVG of its own, and the sheet that compares them (sheet.html).
//   node docs/logos/make.mjs
import fs from 'node:fs';
const here = new URL('.', import.meta.url);
const C = { sun: '#ff7a1f', gold: '#ffc22e', leaf: '#12a05a', deep: '#0a4a38', ink: '#141a17' };
// Each takes its inks, so the same drawing makes the coloured, the one-colour and the white one.
const bars = [[34, 57], [56, 57], [70, 56], [78, 56], [70, 56], [56, 57], [34, 57]];
export const MARKS = [
  { id: 'carrier', name: 'The carrier', idea: 'Two arms and a sun. A scarab holding up the morning, or a person with their arms in the air. It is both, which is what Beetle is.', good: 'Says the story by itself', risk: 'Closest to an emblem',
    icon: '#fff', draw: (a, b) => `<circle cx="50" cy="31" r="17" fill="${b}"/><g fill="none" stroke="${a}" stroke-width="8.500" stroke-linecap="round"><path d="M35 67C13 62 9 33 24 15"/><path d="M65 67C87 62 91 33 76 15"/></g><path fill="${a}" d="M48 55.500V93C35 92 28 83 28 71.500C28 62 35 56 48 55.500ZM52 55.500V93C65 92 72 83 72 71.500C72 62 65 56 52 55.500Z"/>` , inks: [C.deep, C.sun] },
  { id: 'two-bs', name: 'Two Bs', idea: 'Put a B back to back with its own reflection and a beetle appears: shoulders, wing cases, the seam down the middle. You see the bug first and the letter forever after.', good: 'A letter, a beetle and a secret', risk: 'The B takes a second look',
    icon: '#fff', draw: (a, b) => `<path fill="${b}" d="M48 11H42A16.500 16.500 0 0 0 32 40.700A24.500 24.500 0 0 0 41 89H48Z"/><path fill="${a}" fill-rule="evenodd" d="M52 11H58A16.500 16.500 0 0 1 68 40.700A24.500 24.500 0 0 1 59 89H52ZM61 21.500V33.500A6 6 0 0 0 61 21.500ZM61 49V78A14.500 14.500 0 0 0 61 49Z"/>`, inks: [C.deep, C.leaf] },
  { id: 'horizon', name: 'The horizon', idea: 'Lay a B on its back. The small bowl is a beetle, the big one is the sun, and the stem is the ground. A capital letter that turns out to be six in the morning.', good: 'A whole scene in three shapes', risk: 'You find the B after the picture',
    icon: C.gold, draw: (a, b) => `<g transform="translate(0 -11)"><path fill="${b}" d="M37 69A29 29 0 0 1 95 69Z"/><path fill="${a}" d="M21 69V52.300A17.500 17.500 0 0 1 36.200 57.500A33 33 0 0 0 33 69ZM17.500 52.800V69H4C4 60 9.500 54.200 17.500 52.800Z"/><path d="M9.500 50C8.500 45 5.500 42.500 2.500 42" fill="none" stroke="${a}" stroke-width="3.600" stroke-linecap="round"/><rect x="4" y="73" width="91" height="8.500" rx="1.500" fill="${a}"/></g>`, inks: [C.ink, C.sun], iconInks: [C.ink, '#fff'] },
  { id: 'half', name: 'Half and half', idea: 'One side is drawn by hand, the other is built from squares. Team of Silicons already draws people as dots and silicons as squares. Here they are two wings of the same animal.', good: 'Belongs to the family at once', risk: 'The steps soften below 20 px',
    icon: C.ink, draw: (a, b) => `<path fill="${b}" d="M48 26A34 34 0 0 0 48 94ZM48 5.500A17 17 0 0 0 31 22.500H48Z"/><path fill="${a}" d="M52 26H69V34.500H77.500V43H86V77H77.500V85.500H69V94H52ZM52 5.500H60.500V14H69V22.500H52Z"/>`, inks: [C.leaf, C.sun] },
  { id: 'voice', name: 'The voice', idea: 'The gold stripes on its back, standing up. Still, it is a beetle. Moving, it is someone talking: the bars rise when it speaks to you, and ripple while it works.', good: 'A logo that can be alive', risk: 'Audio apps live nearby',
    icon: C.deep, draw: (a, b) => bars.map(([h, y], i) => `<rect x="${10.500 + i * 11.500}" y="${y - h / 2 + 4}" width="7.500" height="${h}" rx="3.750" fill="${i % 2 ? b : a}"/>`).join('') + `<rect x="33.500" y="6" width="7.500" height="11" rx="3.750" fill="${a}" transform="rotate(-24 37 11)"/><rect x="56.500" y="6" width="7.500" height="11" rx="3.750" fill="${a}" transform="rotate(24 60 11)"/>`, inks: [C.leaf, C.gold] },
];
const svg = (m, inks = m.inks) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" role="img" aria-label="${m.name}">${m.draw(...inks)}</svg>`;
const onIcon = (m) => m.iconInks || (m.icon === '#fff' ? m.inks : m.id === 'half' ? ['#38d58a', '#ff8a3a'] : ['#7fe3a5', C.gold]);
const tile = (m, px) => `<span class="tile" style="width:${px}px;height:${px}px;background:${m.icon};border-radius:${px * .235}px">${svg(m, onIcon(m))}</span>`;
for (const m of MARKS) fs.writeFileSync(new URL(`${m.id}.svg`, here), svg(m));
fs.writeFileSync(new URL('sheet.html', here), `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Beetle: five logo directions</title>
<style>
@font-face { font-family: Allo; src: url("../../web/fonts/allo/AlloVariable.woff2"), url("/fonts/allo/AlloVariable.woff2"); font-weight: 100 900; }
* { box-sizing: border-box; margin: 0; } body { padding: 56px 56px 48px; background: #fff; color: #1b1b1b; font: 15px/1.45 Allo, system-ui; -webkit-font-smoothing: antialiased; }
h1 { font-size: 44px; font-weight: 500; letter-spacing: -.045em; line-height: 1; margin-bottom: 44px; }
main { display: grid; grid-template-columns: repeat(5, 1fr); border-top: 1px solid #ddd; } section { padding: 28px 24px 0; border-left: 1px solid #ebebeb; display: flex; flex-direction: column; } section:first-child { border: 0; padding-left: 0; } section:last-child { padding-right: 0; }
.big { height: 220px; display: grid; place-items: center; } .big svg { width: 196px; height: 196px; }
.word { display: flex; align-items: center; gap: 10px; margin: 30px 0 28px; font-size: 33px; font-weight: 550; letter-spacing: -.045em; } .word svg { width: 40px; height: 40px; }
.icons { display: flex; align-items: end; gap: 12px; height: 96px; } .tile { display: grid; place-items: center; corner-shape: squircle; box-shadow: inset 0 0 0 1px #0000001a; } .tile svg { width: 70%; height: 70%; }
.one { display: flex; gap: 0; margin: 18px 0 26px; } .one span { width: 64px; height: 64px; display: grid; place-items: center; border: 1px solid #e4e4e4; } .one span + span { background: #101513; border-color: #101513; } .one svg { width: 42px; height: 42px; } .one svg.fav { width: 16px; height: 16px; }
h2 { font-size: 21px; font-weight: 600; letter-spacing: -.03em; margin-bottom: 8px; } p { color: #555; } .more { margin-top: 14px; color: #1b1b1b; } .more + .more { margin-top: 3px; color: #737373; }
@media (max-width: 1000px) { body { padding: 24px; } main { grid-template-columns: 1fr; } section { border: 0; border-top: 1px solid #ebebeb; padding: 28px 0; } }
</style><h1>Beetle: five logo directions</h1><main>${MARKS.map((m, i) => `<section><div class="big">${svg(m)}</div><div class="word">${svg(m)}Beetle</div><div class="icons">${[96, 56, 32, 20].map((px) => tile(m, px)).join('')}</div><div class="one"><span>${svg(m, [C.ink, C.ink])}</span><span>${svg(m, ['#fff', '#fff'])}</span><span style="background:#fff;border-color:#e4e4e4">${svg(m).replace('<svg', '<svg class="fav"')}</span></div><h2>${i + 1}. ${m.name}</h2><p>${m.idea}</p><p class="more">${m.good}</p><p class="more">Watch out: ${m.risk[0].toLowerCase()}${m.risk.slice(1)}</p></section>`).join('')}</main></html>`);
