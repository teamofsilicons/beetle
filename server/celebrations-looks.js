// What each celebration looks like: pictures, a colour for the ground, and how it opens. Drawn by tools/celebrations/draw.mjs,
// which writes celebrations-looks.json; the pictures are in web/celebrate. Every picture is there as SVG and as PNG, three
// times its size, on a clear ground, and good on light and dark alike.
import fs from 'node:fs';

const DRAWN = JSON.parse(fs.readFileSync(new URL('./celebrations-looks.json', import.meta.url), 'utf8'));
// In points. The garland hangs from the top edge and is cut off where the list ends; the beetle is 28 wide in the middle of
// the charm; `pressed` is the scene after a press.
const SIZES = { garland: [640, 24], charm: [40, 40], scene: [320, 180], pressed: [320, 180] };
const pictureOf = (id, piece, v) => (v ? { svg: `/celebrate/${id}-${piece}.svg?v=${v}`, png: `/celebrate/${id}-${piece}.png?v=${v}`, width: SIZES[piece][0], height: SIZES[piece][1] } : null);

const made = new Map(Object.entries(DRAWN).map(([id, { pieces, ...rest }]) => [id, { ...rest, ...Object.fromEntries(Object.keys(SIZES).map((piece) => [piece, pictureOf(id, piece, pieces[piece])])) }]));
export const lookOf = (id) => made.get(id) || null;
export const LOOKS = [...made.keys()];
