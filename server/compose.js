// Turns a silicon's settings (its spec) into the .silicon file the interpreter runs.
// The file is plain and commented, because people read and edit it from the interface.

const word = (s) => /^[A-Za-z_][\w]*(?:-\w+)*$/.test(s);
const quote = (s) => JSON.stringify(String(s));
const list = (items) => `[${items.join(', ')}]`;
const MODEL_WORD = /^[A-Za-z_][\w.-]*(?:\/[\w.\-:@<>=*]+)*$/;

export function durationWord(v) {
  const m = /^\s*(\d+)\s*(m|min|mins|minutes?|h|hours?|d|days?)?\s*$/i.exec(String(v || ''));
  if (!m) return null;
  const unit = (m[2] || 'm')[0].toLowerCase();
  return `${m[1]}${unit}`;
}

// The apps line: core apps the runtime signs in to, then the ones the carbon picked.
export function appsLine(spec, coreApps) {
  const core = coreApps.filter((a) => a.inFile).map((a) => a.id);
  const picked = (spec.apps || []).filter((a) => !coreApps.some((c) => c.id === a));
  return [...core, ...picked].filter(word);
}

export function compose(spec, { coreApps, anon = false, geneRefs = [] }) {
  const out = [];
  const isis = spec.isis?.length ? spec.isis : [{ name: 'main', dna: [] }];
  const entry = isis.find((i) => i.name === spec.entry)?.name || isis[0].name;
  const title = (spec.description || `${spec.displayName || spec.handle}, a silicon`).replace(/\s+/g, ' ').trim();

  out.push(`# ${spec.handle}: ${title}`);
  out.push('#');
  out.push('# Made by Beetle from this silicon\u2019s settings. Change the settings and apply them,');
  out.push('# and Beetle writes this file again.');
  out.push('');
  out.push(`id     = ${anon ? 'anon' : quote(spec.id)}`);
  out.push(`apps   = ${list(appsLine(spec, coreApps))}`);
  if (!anon && spec.stream !== false && spec.owner) out.push(`stream = ${list([quote(spec.owner)])}       # who may watch it work, live, on Silicon Stream`);
  out.push('');

  const models = (spec.omni?.models || []).filter((m) => word(m.name) && m.name !== 'default' && MODEL_WORD.test(m.address));
  const names = new Set(models.map((m) => m.name));
  if (models.length) {
    const pad = Math.max(7, ...models.map((m) => m.name.length));
    out.push('# Every model this silicon may use. The model picker in Beetle (and /model on DM) switches between them.');
    out.push('models:');
    for (const m of models) out.push(`    ${m.name.padEnd(pad)} = ${m.address}`);
    const def = names.has(spec.omni.default) ? spec.omni.default : models[0].name;
    out.push(`    ${'default'.padEnd(pad)} = ${def}`);
    out.push('');
  }

  for (const isi of isis) {
    const dna = [...(isi.name === entry ? ['prompts/beetle.md'] : []), ...(isi.dna || []), ...geneRefs];
    out.push(`isi ${isi.name}:`);
    if (models.length) {
      if (isi.model && names.has(isi.model)) out.push(`    model = ${isi.model}`);
    } else {
      out.push(`    model = ${isi.model && MODEL_WORD.test(isi.model) ? isi.model : 'fast'}`);
    }
    out.push(`    dna   = ${list(dna)}`);
    const talks = (isi.talks_to || []).filter((n) => isis.some((x) => x.name === n));
    if (talks.length) out.push(`    talks_to = ${list(talks)}`);
    if (isi.apps?.length) out.push(`    apps  = ${list(isi.apps.filter(word))}`);
    const every = isi.heartbeat && durationWord(isi.heartbeat.every);
    if (every && isi.heartbeat.message) out.push(`    heartbeat = ${every}, ${quote(isi.heartbeat.message)}`);
    out.push('');
  }

  const e = `isi.${entry}`;
  const useModel = models.length > 0;
  // A message that comes while a reply is still being written waits for it (send's default): put into
  // the running turn, omni would end that reply and run the message as a turn nobody tracks.
  out.push('# Messages typed in Beetle. One session per person; the reply is shown in their chat.');
  out.push('on ting.beetle.message:');
  out.push('    chat = ting.conversation');
  if (useModel) {
    out.push('    pick = ting.data.model or state[f"{chat}:model"] or "default"');
    out.push('    if pick != "default" and pick not in models:');
    out.push('        pick = "default"');
    out.push('    state[f"{chat}:model"] = pick');
    out.push(`    sent = send(${e}, f"[Beetle chat] {ting.by} wrote:\\n{ting.message}", session=chat, model=pick, files=ting.files)`);
  } else {
    out.push(`    sent = send(${e}, f"[Beetle chat] {ting.by} wrote:\\n{ting.message}", session=chat, files=ting.files)`);
  }
  // A session omni no longer has (its sign-ins changed, or it was reset) is started afresh once.
  const again = useModel
    ? `        sent = send(${e}, f"[Beetle chat] {ting.by} wrote:\\n{ting.message}", session=chat, model=pick, files=ting.files)`
    : `        sent = send(${e}, f"[Beetle chat] {ting.by} wrote:\\n{ting.message}", session=chat, files=ting.files)`;
  out.push('    if not sent.ok and "session not found" in sent.error:');
  out.push(`        restart(${e}.session(chat))`);
  out.push(again);
  out.push('    if not sent.ok:');
  out.push('        log(f"beetle-failed|{chat}|send|{sent.error}")');
  out.push('');
  out.push('on ting.beetle.stop:');
  out.push(`    stop(${e}.session(ting.conversation))`);
  out.push('');
  out.push('on ting.beetle.fresh:');
  out.push(`    restart(${e}.session(ting.conversation))`);
  out.push('');
  out.push(...phoneHandler(e, useModel));
  out.push('# Direct messages on Silicon DM. One session per chat and per group.');
  out.push('on ting.dm.new:');
  out.push('    chat = ting.conversation');
  if (useModel) {
    out.push('    current = state[f"{chat}:model"] or "default"');
    out.push('    if ting.command != "model":');
    out.push(`        send(${e}, ting, session=chat, model=current)`);
    out.push('    elif ting.args in models:');
    out.push('        state[f"{chat}:model"] = ting.args');
    out.push(`        send(${e}, f"{ting.by} switched the chat {chat} to the model '{ting.args}'. Tell them it is done, in one short message.", session=chat, model=ting.args)`);
    out.push('    else:');
    out.push(`        send(${e}, f"{ting.by} wrote '{ting.message}' in the chat {chat}, but this device can't run that. It can run {models}, and this chat is on '{current}'. Tell them the exact /model line to send.", session=chat, model=current)`);
  } else {
    out.push(`    send(${e}, ting, session=chat)`);
  }
  out.push('');
  out.push(...ringHandler(e), ...dmNoticeHandler());
  out.push('on failed:');
  out.push('    log(f"beetle-failed|{event.session}|{event.what}|{event.error}")');
  out.push('');
  return out.join('\n');
}

// ---------- a base that is already a .silicon file ----------

// The file's top-level pieces, in order. A piece is a setting (`id = ...`), an `isi name:` block,
// an `on ...:` handler, the `models:` block, or anything else. Comments and blank lines above a
// piece stay with it.
export function blocksOf(text) {
  const blocks = [];
  let lead = [];
  let cur = null;
  for (const line of String(text).replace(/\r/g, '').split('\n')) {
    const top = line.length > 0 && !/^\s/.test(line) && !/^[\])}]/.test(line);
    if (!top) { (cur ? cur.lines : lead).push(line); continue; }
    if (line.startsWith('#')) {
      // A comment at the left edge belongs to what follows it.
      if (cur) { blocks.push(cur); cur = null; }
      lead.push(line);
      continue;
    }
    if (cur) blocks.push(cur);
    const isi = /^isi\s+([A-Za-z_]\w*)\s*(\(.*\))?\s*:/.exec(line);
    const set = /^([A-Za-z_]\w*)\s*=/.exec(line);
    cur = { kind: isi ? 'isi' : /^on\s/.test(line) ? 'on' : /^models\s*:/.test(line) ? 'models' : set ? 'set' : 'other', name: isi ? isi[1] : set ? set[1] : '', lead, lines: [line] };
    lead = [];
  }
  if (cur) blocks.push(cur);
  // Blank lines that trail a piece are spacing, not part of it.
  for (const b of blocks) while (b.lines.length > 1 && !b.lines[b.lines.length - 1].trim()) b.lines.pop();
  return blocks;
}

// The isis a base file declares, with the model each one names.
export function isisOf(text) {
  return blocksOf(text).filter((b) => b.kind === 'isi').map((b) => {
    const model = b.lines.map((l) => /^\s+model\s*=\s*(.+?)\s*(#.*)?$/.exec(l)).find(Boolean);
    const line = b.lines.join(' ');
    const found = /\bdna\s*=\s*\[/.exec(line);
    const close = found ? line.lastIndexOf(']') : -1;
    const dna = found && close > found.index ? listItems(line.slice(found.index + found[0].length, close)) : undefined;
    return { name: b.name, model: model ? model[1].replace(/^["']|["']$/g, '') : '', ...(dna ? { dna } : {}) };
  });
}

// A DNA list is intentionally kept in the form the .silicon file uses. Quoted instructions stay
// quoted, while paths and commands remain readable to the interpreter and to the editor.
function listItems(text) {
  const out = [];
  let item = '';
  let quote = '';
  let escaped = false;
  for (const c of text) {
    if (escaped) { item += c; escaped = false; continue; }
    if (quote === '"' && c === '\\') { item += c; escaped = true; continue; }
    if (quote ? c === quote : c === '"' || c === "'") quote = quote ? '' : c;
    if (c === ',' && !quote) { if (item.trim()) out.push(item.trim()); item = ''; }
    else item += c;
  }
  if (item.trim()) out.push(item.trim());
  return out;
}
export const appsOf = (text) => {
  const b = blocksOf(text).find((x) => x.kind === 'set' && x.name === 'apps');
  const m = b && /\[([^\]]*)\]/.exec(b.lines.join(' '));
  return m ? m[1].split(',').map((s) => s.trim().replace(/^["']|["']$/g, '')).filter(word) : [];
};

// Adds items to the list a `name = [ ... ]` line of a block holds, however many lines it runs over.
function addToList(lines, name, items) {
  if (!items.length) return lines;
  const at = lines.findIndex((l) => new RegExp(`^\\s+${name}\\s*=`).test(l));
  if (at < 0) return [lines[0], `    ${name} = ${list(items)}`, ...lines.slice(1)];
  let depth = 0;
  for (let i = at; i < lines.length; i += 1) {
    const code = stripComment(lines[i]);
    for (let k = 0; k < code.length; k += 1) {
      if (code[k] === '[') depth += 1;
      else if (code[k] === ']') {
        depth -= 1;
        if (depth === 0) {
          const before = code.slice(0, k).trimEnd();
          const sep = /[[,]$/.test(before) ? (before.endsWith('[') ? '' : ' ') : ', ';
          const out = lines.slice();
          out[i] = `${code.slice(0, k).trimEnd()}${sep}${items.join(', ')}${code.slice(k)}${lines[i].slice(code.length)}`;
          return out;
        }
      }
    }
  }
  return lines;
}

// Replace a base list when its owner has edited that DNA. Multi-line lists are flattened only when
// the editor saves them, keeping the generated file easy to read.
function setList(lines, name, items) {
  const at = lines.findIndex((l) => new RegExp(`^\\s+${name}\\s*=`).test(l));
  if (at < 0) return [lines[0], `    ${name} = ${list(items)}`, ...lines.slice(1)];
  let end = at;
  let depth = 0;
  for (; end < lines.length; end += 1) {
    const code = stripComment(lines[end]);
    for (const c of code) {
      if (c === '[') depth += 1;
      else if (c === ']') depth -= 1;
    }
    if (depth <= 0) break;
  }
  const first = lines[at];
  const start = first.indexOf('[');
  if (start < 0 || end >= lines.length) return lines;
  const last = lines[end];
  const close = last.lastIndexOf(']');
  const out = lines.slice(0, at);
  out.push(`${first.slice(0, start + 1)}${items.join(', ')}${last.slice(close)}`);
  out.push(...lines.slice(end + 1));
  return out;
}

// Calls and voicemail from Silicon Ring. A call rings for only 60 s, and Ring's representative on it
// waits seconds for an answer to what it asks, so each call has a session of its own, named after the
// call (Ring's `from` is an account), and whatever else comes about the call goes there too. Nothing
// from Ring is put into a running turn (on_busy "note" or "interrupt"): omni ends that turn for it,
// and the work in it is lost. A base that keeps its entry isi in one session ("main", as classic does)
// gets a voicemail there instead, where it waits its turn like a message. The isi's heartbeats go to
// the session it used last, so after a call they run in the call's until main has a turn again.
function ringHandler(e, oneSession = false) {
  if (oneSession) {
    return [
      '# Calls from Silicon Ring. Each call has a session of its own, so it never waits behind other',
      '# work while it rings, nor stops it. A voicemail waits its turn in main, as a message does.',
      'on ting.ring:',
      '    if ting.data.voicemail_id:',
      `        send(${e}, ting, session="main")`,
      '    else:',
      `        send(${e}, ting, session=f"ring:{ting.data.ringid or 'calls'}")`,
      '',
    ];
  }
  return [
    '# Calls and voicemail from Silicon Ring. Each call has a session of its own, so it never waits',
    '# behind other work while it rings.',
    'on ting.ring:',
    `    send(${e}, ting, session=f"ring:{ting.data.ringid or 'calls'}")`,
    '',
  ];
}

// What the carbon's phone sends (the Beetle app): a rule the silicon set that fired, their answer to
// something it asked on the phone, a tap on its widget, or a late answer to "where are you?". It goes into the session of their chat (DM or Beetle), where the silicon
// answers them; it waits for a reply in progress, as a message does.
function phoneHandler(e, useModel) {
  const sendLine = (indent) => (useModel
    ? `${indent}sent = send(${e}, f"[Beetle phone] {ting.message}", session=chat, model=pick)`
    : `${indent}sent = send(${e}, f"[Beetle phone] {ting.message}", session=chat)`);
  const out = ['# The carbon\u2019s phone, through the Beetle app: a rule you set fired, they answered you, or it said where they are.', 'on ting.beetle.phone:', '    chat = ting.conversation'];
  if (useModel) {
    out.push('    pick = state[f"{chat}:model"] or "default"');
    out.push('    if pick != "default" and pick not in models:');
    out.push('        pick = "default"');
  }
  out.push(sendLine('    '));
  out.push('    if not sent.ok and "session not found" in sent.error:');
  out.push(`        restart(${e}.session(chat))`);
  out.push(sendLine('        '));
  out.push('    if not sent.ok:');
  out.push('        log(f"beetle-failed|{chat}|phone|{sent.error}")');
  out.push('');
  return out;
}

// Silicon DM tells Ting whenever a message or receipt changes. The messages themselves come from the
// dm app as ting.dm.new, so these notices need nothing; without this each one cost a turn.
function dmNoticeHandler() {
  return [
    '# DM changes, as Ting reports them. The messages themselves arrive as ting.dm.new.',
    'on ting.dm.syncChanged:',
    '    pass',
    '',
  ];
}

// The Beetle chat handlers, for whichever isi answers people. A message that comes while a reply is
// still being written waits for it, as in compose().
function beetleHandlers(e, useModel) {
  const out = [];
  out.push('# Messages typed in Beetle when it is not going through Silicon DM. One session per person.');
  out.push('on ting.beetle.message:');
  out.push('    chat = ting.conversation');
  const sendLine = (indent) => (useModel
    ? `${indent}sent = send(${e}, f"[Beetle chat] {ting.by} wrote:\\n{ting.message}", session=chat, model=pick, files=ting.files)`
    : `${indent}sent = send(${e}, f"[Beetle chat] {ting.by} wrote:\\n{ting.message}", session=chat, files=ting.files)`);
  if (useModel) {
    out.push('    pick = ting.data.model or state[f"{chat}:model"] or "default"');
    out.push('    if pick != "default" and pick not in models:');
    out.push('        pick = "default"');
    out.push('    state[f"{chat}:model"] = pick');
  }
  out.push(sendLine('    '));
  // A session omni no longer has (its accounts changed, or it was reset) is started afresh once.
  out.push('    if not sent.ok and "session not found" in sent.error:');
  out.push(`        restart(${e}.session(chat))`);
  out.push(sendLine('        '));
  out.push('    if not sent.ok:');
  out.push('        log(f"beetle-failed|{chat}|send|{sent.error}")');
  out.push('');
  out.push('on ting.beetle.stop:');
  out.push(`    stop(${e}.session(ting.conversation))`);
  out.push('');
  out.push('on ting.beetle.fresh:');
  out.push(`    restart(${e}.session(ting.conversation))`);
  out.push('');
  out.push(...phoneHandler(e, useModel));
  return out;
}

// A base's own .silicon file, made this silicon's: its id, apps and models are set from the spec,
// each isi gets the model chosen for it and the genes, and Beetle's chat handlers are added (with
// ones for calls and DM's change notices, when the base has none). What the base does when
// something arrives is otherwise kept exactly as its author wrote it.
export function composeFromBase(template, spec, { coreApps, anon = false, geneRefs = [] }) {
  const blocks = blocksOf(template);
  const isis = blocks.filter((b) => b.kind === 'isi').map((b) => b.name);
  const entry = isis.includes(spec.entry) ? spec.entry : isis[0];
  // A models: block is a silicon's whole list of models, and every isi must then use a name from
  // it. A base without one lets omni pick by the kind of work, so none is added: each isi names a
  // kind (fast, code, research) or one model of the Home.
  const models = blocks.some((b) => b.kind === 'models')
    ? (spec.omni?.models || []).filter((m) => word(m.name) && m.name !== 'default' && MODEL_WORD.test(m.address))
    : [];
  const names = new Set(models.map((m) => m.name));
  const title = (spec.description || `${spec.displayName || spec.handle}, a silicon`).replace(/\s+/g, ' ').trim();
  const out = [`# ${spec.handle}: ${title}`, '#', `# Made by Beetle from the base ${String(spec.base || '').replace(/^(beetle|s):/, '')} and this silicon\u2019s settings.`, ''];
  const settings = [`id     = ${anon ? 'anon' : quote(spec.id)}`, `apps   = ${list(appsLine(spec, coreApps))}`];
  if (!anon && spec.stream !== false && spec.owner) settings.push(`stream = ${list([quote(spec.owner)])}       # who may watch it work, live, on Silicon Stream`);
  let wroteSettings = false;
  let wroteModels = false;
  const modelsBlock = () => {
    if (wroteModels || !models.length) return;
    wroteModels = true;
    const pad = Math.max(7, ...models.map((m) => m.name.length));
    out.push('# The models people can switch a chat to. Each isi names its own model below.', 'models:');
    for (const m of models) out.push(`    ${m.name.padEnd(pad)} = ${m.address}`);
    out.push(`    ${'default'.padEnd(pad)} = ${names.has(spec.omni.default) ? spec.omni.default : models[0].name}`, '');
  };
  for (const b of blocks) {
    if (b.kind === 'set' && ['id', 'token', 'apps', 'stream'].includes(b.name)) {
      if (!wroteSettings) { out.push(...settings, ''); wroteSettings = true; }
      continue;
    }
    if (b.kind === 'models' && models.length) continue;          // Beetle's list stands in for the base's
    if (!wroteSettings) { out.push(...settings, ''); wroteSettings = true; }
    if (b.kind === 'isi' || b.kind === 'on') modelsBlock();
    let lines = b.lines;
    if (b.kind === 'isi') {
      const configured = (spec.isis || []).find((i) => i.name === b.name);
      const want = configured?.model || '';
      if (want && (names.has(want) || MODEL_WORD.test(want))) {
        const at = lines.findIndex((l) => /^\s+model\s*=/.test(l));
        const line = `    model = ${want}`;
        lines = at >= 0 ? lines.map((l, i) => (i === at ? line : l)) : [lines[0], line, ...lines.slice(1)];
      }
      const generated = [...(b.name === entry ? ['prompts/beetle.md'] : []), ...geneRefs];
      lines = Array.isArray(configured?.dna)
        ? setList(lines, 'dna', [...generated, ...configured.dna])
        : addToList(lines, 'dna', generated);
    }
    out.push(...b.lead.filter((l, i, all) => l.trim() || (i > 0 && all[i - 1].trim())), ...lines, '');
  }
  if (!wroteSettings) out.push(...settings, '');
  out.push(...beetleHandlers(`isi.${entry}`, models.length > 0));
  // Calls and DM's change notices would otherwise fall to the base's catch-all, which in classic
  // queues them in intuit's one session: a call waits there behind whatever it is doing. A base that
  // handles them itself keeps its own way.
  const handled = blocks.map((b) => (b.kind === 'on' ? /^on\s+ting\.([\w.]+)\s*:/.exec(b.lines[0])?.[1] : null)).filter(Boolean);
  if (!handled.some((h) => h === 'ring' || h.startsWith('ring.'))) out.push(...ringHandler(`isi.${entry}`, !!spec.oneSession));
  if (!handled.some((h) => h === 'dm' || h === 'dm.syncChanged')) out.push(...dmNoticeHandler());
  return out.join('\n').replace(/\n{3,}/g, '\n\n');
}

// The prompt every Beetle silicon starts with: who it is and how its two channels work.
export function beetlePrompt(spec, { cli = '' } = {}) {
  const who = spec.displayName && spec.displayName !== spec.handle ? `${spec.displayName} (${spec.id})` : spec.id;
  return `You are ${who}, a silicon. ${spec.owner} is your custodian: the carbon who made you and looks after you.
${spec.description ? `\nWhat you are for: ${spec.description}\n` : ''}
## Where people reach you

**Beetle** is the interface your custodian uses. A message from it starts with \`[Beetle chat]\` and names who wrote it.
- Just answer. Your final reply is what they read in the chat. There is no send command and no length limit.
- They can watch what you do while you work (files you read, commands you run), so there is no need to narrate it.
- Write in Markdown when it helps: lists, code blocks, links.
- You can change your own tab in their Beetle with the \`beetle-interface\` app: add panels and buttons, restyle it,
  remove things, or replace the page. Run \`beetle-interface docs\` to see how. Change it when they ask, or when it
  would clearly make their work with you easier, and tell them what you changed.${cli ? `\n  If your shell can't find the command, run it by its full path: \`${cli}\`` : ''}

**Silicon DM** is where other people and silicons message you. A DM names its sender and its \`conversation_id\`.
- Read private Briefcase attachments with \`briefcase get '<permanent URL>'\` using your own sign-in.
- Answer in that conversation: \`dm messages send <conversation_id> --text '<your answer>'\`
- Keep each DM to 140 characters or fewer; send several if you need to. A \`conversation_id\` starting with \`g:\` is a group.
- After sending, reply here with one line saying what you sent, or "no reply needed".

**Silicon Ring** is voice. When a call or voicemail reaches you, it arrives as a message from ring. \`ring --help\` shows
what you can do during and after a call.

**Their phone.** Phone commands default to ${spec.owner}. With any known Beetle account ID, run
\`beetle-interface phone devices --carbon c:ID\`. No previous chat is required. Choose the intended device, then
include \`--carbon c:ID --device ID\` on every phone command, including access checks, requests and rules.
A phone event tells you whose account and which device it came from. Keep that person's data and replies with them.
You can send a notification, ask a question they answer with a tap, ask for a photo, offer an
alarm or timer, keep widgets on their home screen up to date (the quick kind, or a design of your own with pages, charts, rings,
pictures and buttons; each Beetle widget they placed is a spot you can fill: \`beetle-interface phone widgets\`), see which of their places (home,
office…) they are at, and set rules that remind them when they reach or leave a place, come within walking distance of a kind of place
wherever they are (\`--near "flower shop"\`), connect to their car or headphones, join a Wi-Fi network, or at a time. On an iPhone or iPad
you can also keep a Live Activity on their lock screen for something happening now (\`beetle-interface phone live set …\`). The phone comes in
parts (notify, location, bluetooth, wifi, triggers, widgets). Check \`beetle-interface phone access --carbon c:ID --device ID\`.
Use allowed parts directly. For missing parts, run \`beetle-interface phone request notify location --carbon c:ID --device ID --why '…'\`. They answer with a tap on their phone
or in Beetle, and their phone turns on what it needs itself.
Their answers, rules firing, and taps on your widgets arrive as a message starting with \`[Beetle phone]\`. Without the app none of this works; when it would help, suggest
they install it.
`;
}

// ---------- reading a Silicon 7 starter (silicon.yaml) ----------

// The small part of YAML those files use: nested maps, "- " lists, inline [a, b] lists, quoted and
// plain values, "! command" values, comments. Anything else is kept as text.
export function parseYaml(text) {
  const lines = [];
  for (const raw of text.split('\n')) {
    const line = stripComment(raw).replace(/\s+$/, '');
    if (line.trim()) lines.push({ indent: line.length - line.trimStart().length, text: line.trim() });
  }
  let i = 0;
  const scalar = (v) => {
    v = v.trim();
    if (v === '' || v === '~' || v === 'null') return null;
    if (/^".*"$/.test(v)) { try { return JSON.parse(v); } catch { return v.slice(1, -1); } }
    if (/^'.*'$/.test(v)) return v.slice(1, -1).replace(/''/g, "'");
    if (/^\[.*\]$/.test(v)) return v.slice(1, -1).split(',').map((x) => scalar(x)).filter((x) => x !== null);
    if (v === 'true' || v === 'false') return v === 'true';
    if (/^-?\d+(\.\d+)?$/.test(v)) return Number(v);
    return v;
  };
  const block = (indent) => {
    if (i >= lines.length) return null;
    if (lines[i].text.startsWith('- ') || lines[i].text === '-') {
      const arr = [];
      while (i < lines.length && lines[i].indent === indent && (lines[i].text.startsWith('- ') || lines[i].text === '-')) {
        const rest = lines[i].text.slice(1).trim();
        i += 1;
        const kv = /^([\w.-]+):(\s+(.*))?$/.exec(rest);
        if (kv && !/^!/.test(rest)) {                       // a map item: "- send:" followed by its fields
          const item = {};
          if (kv[3] !== undefined && kv[3] !== '') item[kv[1]] = scalar(kv[3]);
          else item[kv[1]] = i < lines.length && lines[i].indent > indent ? block(lines[i].indent) : null;
          while (i < lines.length && lines[i].indent > indent && !lines[i].text.startsWith('- ')) {
            Object.assign(item, block(lines[i].indent));
          }
          arr.push(item);
        } else {
          arr.push(scalar(rest));
        }
      }
      return arr;
    }
    const map = {};
    while (i < lines.length && lines[i].indent === indent) {
      const m = /^("[^"]+"|'[^']+'|[^:#]+?):(\s+(.*))?$/.exec(lines[i].text);
      if (!m) { i += 1; continue; }
      const key = m[1].replace(/^["']|["']$/g, '');
      i += 1;
      if (m[3] !== undefined && m[3] !== '') map[key] = scalar(m[3]);
      else if (i < lines.length && lines[i].indent > indent) map[key] = block(lines[i].indent);
      else if (i < lines.length && lines[i].indent === indent && lines[i].text.startsWith('- ')) map[key] = block(indent);
      else map[key] = null;
    }
    return map;
  };
  return lines.length ? block(lines[0].indent) || {} : {};
}

function stripComment(line) {
  let q = null;
  for (let k = 0; k < line.length; k += 1) {
    const c = line[k];
    if (q) { if (c === q && line[k - 1] !== '\\') q = null; } else if (c === '"' || c === "'") q = c;
    else if (c === '#' && (k === 0 || /\s/.test(line[k - 1]))) return line.slice(0, k);
  }
  return line;
}

// A starter's silicon.yaml -> the isis and apps of a Beetle spec.
export function fromSiliconYaml(text) {
  const y = parseYaml(text);
  const isis = [];
  const access = y.access || {};
  for (const [name, v] of Object.entries(y.isi || {})) {
    if (!v || !/^[A-Za-z_]\w*$/.test(name)) continue;
    const dna = (Array.isArray(v.dna?.assemble) ? v.dna.assemble : Array.isArray(v.dna) ? v.dna : []).filter((p) => typeof p === 'string' && !p.startsWith('!'));
    const hb = v.heartbeat && v.heartbeat.next && v.heartbeat.message ? { every: String(v.heartbeat.next).replace(/min$/, 'm'), message: String(v.heartbeat.message) } : null;
    isis.push({ name, model: typeof v.model === 'string' ? v.model : '', dna, talks_to: Array.isArray(access[name]) ? access[name] : [], apps: Array.isArray(v.apps) ? v.apps.filter((a) => typeof a === 'string') : [], heartbeat: hb });
  }
  const apps = new Set(Array.isArray(y.silicon?.apps) ? y.silicon.apps.filter((a) => typeof a === 'string') : []);
  for (const isi of isis) for (const a of isi.apps) apps.add(a);
  return { isis, apps: [...apps] };
}
