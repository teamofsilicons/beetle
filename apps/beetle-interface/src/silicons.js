// Asking a carbon for a new silicon: `beetle-interface silicon …`. What may be asked for, of whom, and how
// often is Beetle's to say (server/silicon-requests.js); this puts it together and says what came back.
const fs = require('node:fs');
const path = require('node:path');

const HELP = `
New silicons (you ask, a carbon decides: nothing is made without their yes. Whoever says yes is its custodian
and runs it in their own Home)
  beetle-interface silicon request --name NAME --about TEXT [--carbon c:ID]   ask your custodian, or any carbon on this Beetle
                    [--id ID]                  the id you would like for it (from its name when you give none)
                    [--why TEXT]               why you ask, in a sentence: they read it first
                    [--instructions FILE|-]    what it is told: every one of its minds reads it
                    [--file PATH=FILE]...      its other files, in prompts/ or memories/
                    [--app APP]... [--without-app APP]...   apps besides the usual ones, or without one
                    [--model MIND=MODEL]...    what intuit, advisor or worker thinks with: fast, code, claude/opus…
                    [--gene GENE]...           its habits, in place of the usual ones
                    [--colours NAME] [--shape NAME] | [--picture FILE]      how it looks
                    [--from FILE]              all of it as JSON (what "silicon start --json" shows, and "minds")
  beetle-interface silicon requests            what you asked for, and what became of it
  beetle-interface silicon change ID …         change one that waits (the same options; what you leave out stays)
  beetle-interface silicon cancel ID           take one back
  beetle-interface silicon start               what a new silicon starts with, and what you can choose
  Their answer comes to you as a message starting with [Beetle interface].
`;

// The flags that take a value, and those given again and again.
const VALUES = ['name', 'about', 'id', 'why', 'instructions', 'file', 'app', 'without-app', 'model', 'gene', 'colours', 'colors', 'shape', 'picture', 'from'];
const MANY = ['file', 'app', 'without-app', 'model', 'gene'];
const TYPES = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif' };

const STATES = { waiting: 'waiting for their answer', making: 'they said yes; it is being made', made: 'made', declined: 'declined' };
const line = (r) => `${r.id}  ${r.name} (${r.silicon}) for ${r.carbon}: ${STATES[r.state] || r.state}${r.made ? ` as ${r.made}${r.changes?.length ? `; they changed ${r.changes.join(', ')}` : ''}` : ''}${r.reason ? `: “${r.reason}”` : ''}`;

// What the flags say, as Beetle takes it. Only what was given is in it, so a change leaves the rest.
function read(flags, fail) {
  const file = (name, what) => {
    try { return fs.readFileSync(name === '-' ? 0 : name); } catch (e) { return fail(`Can't read ${what} ${name}: ${e.code || e.message}`); }
  };
  let body = {};
  if (flags.from !== undefined) {
    try { body = JSON.parse(file(flags.from, 'the file').toString('utf8')); } catch (e) { fail(`${flags.from} is not JSON: ${e.message}`); }
    if (!body || typeof body !== 'object' || Array.isArray(body)) fail(`${flags.from} should hold one object: { "name": …, "about": … }.`);
  }
  for (const k of ['name', 'about', 'id', 'why', 'shape']) if (flags[k] !== undefined) body[k] = flags[k];
  const colours = flags.colours ?? flags.colors;
  if (colours !== undefined) body.colours = colours;
  if (flags.instructions !== undefined) body.instructions = file(flags.instructions, 'its instructions').toString('utf8');
  const all = (k) => flags.list.filter(([key]) => key === k).map(([, v]) => v);
  const pair = (v, like) => { const at = v.indexOf('='); if (at < 1) fail(`“${v}” needs a name and a value.`, `Like ${like}`); return [v.slice(0, at), v.slice(at + 1)]; };
  for (const v of all('file')) { const [name, from] = pair(v, '--file prompts/tone.md=./tone.md'); (body.files ||= {})[name] = file(from, 'the file').toString('utf8'); }
  for (const v of all('model')) { const [mind, model] = pair(v, '--model worker=code'); ((body.minds ||= {})[mind] ||= {}).model = model; }
  if (all('app').length) body.add_apps = all('app');
  if (all('without-app').length) body.without_apps = all('without-app');
  if (all('gene').length) body.genes = all('gene');
  if (flags.picture !== undefined) {
    const type = TYPES[path.extname(flags.picture).toLowerCase()];
    if (!type) fail('A picture is a PNG, JPEG, WebP or GIF.');
    body.picture = { type, data: file(flags.picture, 'the picture').toString('base64') };
  }
  return body;
}

async function run({ what, args, flags, call, done, fail }) {
  if (flags.group) fail('A group can’t make a silicon.', 'Say which carbon with --carbon c:ID.');
  const one = () => args[0] || fail('Which one? Give its id.', 'See yours: beetle-interface silicon requests');
  if (what === 'request') {
    const d = await call('POST', '/silicon-requests', read(flags, fail));
    return done(d, `Asked: ${line(d.request)}\n${d.note}`);
  }
  if (!what || what === 'requests') {
    const d = await call('GET', '/silicon-requests');
    return done(d, d.items.map(line).join('\n') || 'You have asked for no silicons. Ask for one: beetle-interface silicon request --name … --about …');
  }
  if (what === 'change') {
    const id = one();
    const body = read(flags, fail);
    if (!Object.keys(body).length) fail('What should change? Give --name, --about, --instructions…');
    const d = await call('PUT', `/silicon-requests/${encodeURIComponent(id)}`, body);
    return done(d, `Changed: ${line(d.request)}\n${d.note}`);
  }
  if (what === 'cancel') {
    const d = await call('DELETE', `/silicon-requests/${encodeURIComponent(one())}`);
    return done(d, `Taken back. ${d.note}`);
  }
  if (what === 'start') {
    const d = await call('GET', '/silicon-requests/start');
    return done(d, [
      'A new silicon starts from Classic, with three minds:', ...d.minds.map((m) => `  ${m.name.padEnd(8)} thinks with ${m.model}; reads ${m.dna.filter((x) => /^(prompts|memories)\//.test(x)).join(', ')}`),
      `Models: ${d.models.map((m) => m.id).join(', ')}, or a model’s address like claude/opus.`,
      `Apps it gets: ${d.apps.usual.join(', ')} (always: ${d.apps.always.join(', ')}).`,
      'Genes:', ...d.genes.map((g) => `  ${g.id.padEnd(20)} ${g.title}${g.default ? ' (usual)' : ''}: ${g.description}`),
      `Colours: ${d.colours.join(', ')}. Shapes: ${d.shapes.join(', ')}.`,
      'The text of its files is in --json.',
    ].join('\n'));
  }
  return fail(`There is no "silicon ${what}".`, 'Say request, requests, change, cancel or start.');
}

module.exports = { HELP, VALUES, MANY, run };
