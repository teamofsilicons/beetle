// Every look there is, from art/: { id, wash, opening, alt, pressedAlt, pieces: { garland, charm, scene, pressed } }.
import fs from 'node:fs';

const SINGLE = fs.readdirSync(new URL('./art/', import.meta.url)).map((f) => f.replace('.mjs', '')).filter((f) => !['pen', 'things'].includes(f));
export async function LOOKS(wanted = []) {
  const made = [];
  for (const file of SINGLE) { const m = await import(`./art/${file}.mjs`); if (m.all) made.push(...m.all); else made.push({ id: file, ...m }); }
  return made.filter((l) => !wanted.length || wanted.includes(l.id) || wanted.some((w) => w.endsWith('*') && l.id.startsWith(w.slice(0, -1))));
}
