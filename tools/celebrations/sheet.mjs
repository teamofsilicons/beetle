// A page with pictures side by side, on a light and on a dark ground, to look at while drawing:
//   node tools/celebrations/sheet.mjs <out.html> [look …]
import fs from 'node:fs';
import path from 'node:path';
import { LOOKS } from './looks.mjs';

const [, , out, ...wanted] = process.argv;
const mark = `data:image/webp;base64,${fs.readFileSync(new URL('../../web/beetle-192.webp', import.meta.url)).toString('base64')}`;
const looks = await LOOKS(wanted);
const img = (svg) => `<img src="data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}">`;
const one = (l, dark) => `<section style="background:${l.wash[dark ? 'dark' : 'light']};color:${dark ? '#f2f2f2' : '#181818'}"><div class="top"><i>${img(l.pieces.garland)}</i><b><img class="m" src="${mark}">${img(l.pieces.charm)}</b><span>Beetle</span></div><em>${l.id}</em><div class="scene">${img(l.pieces.scene)}</div></section>`;
fs.writeFileSync(path.resolve(out), `<!doctype html><style>body{margin:0;display:grid;grid-template-columns:repeat(auto-fill,320px);gap:10px;padding:10px;font:500 16px -apple-system;background:#bbb}section{position:relative;width:320px;height:262px;overflow:hidden;border-radius:12px}
.top{position:relative;height:56px}.top i{position:absolute;left:0;top:0;line-height:0}.top b{position:absolute;left:8px;top:8px;width:40px;height:40px}.top b img{position:absolute;inset:0}.top b .m{left:6px;top:6px;width:28px}.top span{position:absolute;left:51px;top:18px;letter-spacing:-.02em}em{position:absolute;right:8px;bottom:4px;font:400 11px -apple-system;opacity:.6}.scene{margin-top:14px;line-height:0}</style>${looks.map((l) => one(l, false) + one(l, true)).join('')}`);
console.log(`${looks.length} looks`);
