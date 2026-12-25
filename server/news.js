// How news from a carbon's phone or computer is put to their silicon: a rule that fired, an answer, a command
// that ended. supervisor.js keeps it until the silicon has it; phone.js knows whom it may still be told to, and
// in which chat. News that waited together is one message, so a silicon that was paused for a week does not
// take one turn after another for it.
//
// One of them: { key, at, moment, news: { carbon, message, data } }, `data.source` the device it is from.
import crypto from 'node:crypto';

// A thing's own name, the same each time it is told: an event the app sends again is heard once.
export const keyFor = (...parts) => crypto.createHash('sha256').update(parts.join('|')).digest('hex').slice(0, 24);

const LATE = 60000;
const ROOM = 20000;                        // characters of news in one message
const late = (one) => Date.now() - Date.parse(one.at) > LATE;

// What one that comes late says of it. `moment`: it was only worth something then.
export function lateWords(one) {
  if (!late(one)) return '';
  return one.moment
    ? `(This was at ${one.at}, while you were stopped or starting. It says how things were then, not now: look again before you act on it.)`
    : `(This was at ${one.at}. It reaches you late because you were stopped or starting meanwhile.)`;
}

const from = ({ source }) => (source ? ` from ${source.kind} ${source.id}` : '');
const toUse = (carbon, { source }) => `beetle-interface ${source && ['Mac', 'Windows PC'].includes(source.kind) ? 'computer' : 'phone'} --carbon ${carbon}${source ? ` --device ${source.id}` : ''}`;

function together(carbon, ones) {
  const list = ones.map((one, i) => `${i + 1}. ${one.at}${from(one.news.data)}${one.moment && late(one) ? ' (then)' : ''}: ${one.news.message}`);
  const then = ones.some((one) => one.moment && late(one)) ? ' “(then)” says how things were at that time, not now: look again before you act on it.' : '';
  return `${carbon}. ${ones.length} things came from their devices while you were stopped or starting, oldest first. Take them together, in one go.${then}\n\n${list.join('\n\n')}\n`;
}

// `ones`, all of one carbon's, as the messages to give it. `how`: how it answers them.
export function worded(carbon, ones, { conversation, how }) {
  const messages = [];
  let size = 0;
  for (const one of ones) {
    if (!messages.length || size + one.news.message.length > ROOM) { messages.push([]); size = 0; }
    messages.at(-1).push(one);
    size += one.news.message.length;
  }
  return messages.map((list) => {
    const use = `Use ${[...new Set(list.map((one) => toUse(carbon, one.news.data)))].join(' or ')} for this account. ${how}`;
    const [one] = list;
    const message = list.length > 1 ? `${together(carbon, list)}\n${use}` : [`${carbon}${from(one.news.data)}. ${one.news.message}`, use, lateWords(one)].filter(Boolean).join('\n');
    return { keys: list.map((x) => x.key), carbon, conversation, message, data: list.length > 1 ? { kind: 'several', carbon, items: list.map((x) => x.news.data) } : { ...one.news.data, carbon } };
  });
}
