// Gathers what index.html shows: the default DNA as it is in this folder now, to edit in a browser and take out as a zip.
import fs from 'node:fs';
import path from 'node:path';
const root = path.resolve(import.meta.dirname, '../../..');
const { beetlePrompt } = await import(path.join(root, 'server/compose.js'));
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const list = (dir) => fs.readdirSync(path.join(root, dir)).filter((f) => /\.(md|txt|sh|silicon)$/.test(f)).sort().map((f) => `${dir}/${f}`);
const ABOUT = {
  'bases/classic/prompts/silicon.md': ['Who it is', 'All three minds read this first.'],
  'bases/classic/prompts/intuit.md': ['How it talks with people', 'Intuit: reads every message and answers.'],
  'bases/classic/prompts/advisor.md': ['How it thinks things through', 'Advisor: hard questions and plans.'],
  'bases/classic/prompts/worker.md': ['How it does the work', 'Worker: tasks from start to end.'],
  'bases/classic/prompts/tools.md': ['Its tools', 'Its apps and when to use them. All three minds read this.'],
  'bases/classic/prompts/how-to-use-beetle.md': ['How to use Beetle', 'What Beetle is for, and how to show it to people. Intuit reads this.'],
  'beetle/beetle.md': ['Beetle’s own part', 'Beetle writes this for every silicon and fills in the words in {braces}. Keep those as they are.'],
  'genes/guide.md': ['Guide', 'On for every new silicon. The lines between --- at the top are its title and settings.'],
  'genes/careful.md': ['Careful', 'A gene people can turn on.'], 'genes/memory.md': ['Memory', 'A gene people can turn on.'], 'genes/plain-words.md': ['Plain words', 'A gene people can turn on.'],
  'bases/classic/memories/surface.md': ['What it always remembers', 'New silicons start with this, then write in it themselves.'],
  'bases/classic/memories/worker_skills.md': ['What its worker can do', 'New silicons start with this, then write in it themselves.'],
  'bases/classic/memories/creativity-algo.md': ['How to be creative', 'New silicons start with this.'],
  'bases/classic/memories/diary.md': ['Its diary', 'Empty at the start. New silicons write in it themselves.'],
  'bases/classic/classic.silicon': ['How the minds fit together', 'Which mind reads which files, their models and heartbeats. A mistake here can stop new silicons from starting: I check it before it is used.'],
};
const texts = { 'beetle/beetle.md': beetlePrompt({ id: 'si:{id}', handle: '{id}', displayName: '{name}', owner: 'c:{custodian}', description: '{what it is for}' }, { cli: '{path}' }) };
const order = ['silicon', 'intuit', 'advisor', 'worker', 'tools', 'how-to-use-beetle'].map((f) => `bases/classic/prompts/${f}.md`);
const groups = [
  ['Prompts', order],
  ['For every silicon', ['beetle/beetle.md', 'genes/guide.md']],
  ['Optional genes', list('genes').filter((f) => !f.endsWith('/guide.md'))],
  ['First memories', list('bases/classic/memories')],
  ['Advanced', ['bases/classic/classic.silicon']],
];
const all = new Set([...list('bases/classic/prompts'), ...list('bases/classic/memories'), ...list('genes'), 'bases/classic/classic.silicon']);
for (const f of groups.flatMap(([, g]) => g)) { all.delete(f); texts[f] ??= read(f); }
if (all.size) throw new Error(`left out: ${[...all]}`);
const data = { groups: groups.map(([name, files]) => ({ name, files: files.map((p) => ({ path: p, title: ABOUT[p]?.[0] || path.basename(p), about: ABOUT[p]?.[1] || '' })) })), texts };
const zipLib = read(fs.readdirSync(path.join(root, 'web/vendor/fflate')).filter((f) => f.endsWith('.js')).map((f) => `web/vendor/fflate/${f}`)[0]);
fs.writeFileSync(path.join(import.meta.dirname, 'fflate.js'), zipLib);
fs.writeFileSync(path.join(import.meta.dirname, 'data.json'), JSON.stringify(data));
fs.copyFileSync(path.join(root, 'web/fonts/allo/AlloVariable.woff2'), path.join(import.meta.dirname, 'AlloVariable.woff2'));
console.log(Object.entries(texts).map(([p, t]) => `${p} ${t.length}`).join('\n'));
