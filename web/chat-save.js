// A chat saved as a file: every message of it, oldest first, as text to read or as JSON for another
// program. It is read a page at a time, the way the chat itself reads back, and marks nothing read.
// Nothing is drawn here (test/settings-find.test.js).

const enc = encodeURIComponent;
export const WORD = { image: 'Photo', gif: 'GIF', video: 'Video', audio: 'Audio', link: 'Link' };
const partOf = (a) => (a.voice ? 'Voice note' : a.sticker ? 'Sticker' : WORD[a.kind] || 'File');

export const baseOf = (it) => (it.handle ? `/api/silicons/${enc(it.handle)}/chat` : `/api/chats/${enc(it.cid)}/chat`);

// `get(address)` asks Beetle; `so(n)` hears how many there are so far; `still()` says whether anyone still waits for it.
export async function readAll(it, { get, so = () => {}, still = () => true }) {
  const pages = [];
  let before = '';
  let n = 0;
  for (;;) {
    const got = await get(`${baseOf(it)}?peek=1${before ? `&before=${enc(before)}` : ''}`);
    if (!still()) return null;
    if (got.problem) throw new Error(got.problem);
    pages.unshift(got.entries || []);
    n += got.entries?.length || 0;
    so(n);
    if (!got.older || got.older === before) return pages.flat();
    before = got.older;
  }
}

const line = (e, me) => ({ at: e.at, from: { id: e.from?.id || '', name: e.role === 'user' ? me : e.from?.name || e.from?.id || '' }, text: e.text || '',
  ...(e.attachments?.length ? { attachments: e.attachments.map((a) => ({ what: partOf(a), name: a.name || '', ...(a.transcript ? { transcript: a.transcript } : {}) })) } : {}),
  ...(e.reply?.text ? { reply_to: { from: e.reply.from?.name || e.reply.name || '', text: e.reply.text } } : {}), ...(e.edited ? { edited: true } : {}) });

export function asJson(entries, { title, me, now = new Date() }) {
  return `${JSON.stringify({ chat: title, saved_at: now.toISOString(), messages: entries.map((e) => line(e, me)) }, null, 2)}\n`;
}
export function asText(entries, { title, me, now = new Date(), locale }) {
  const day = (d) => d.toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const out = [title, `Saved from Beetle on ${day(now)}. ${entries.length.toLocaleString(locale)} message${entries.length === 1 ? '' : 's'}.`];
  let last = '';
  for (const e of entries.map((x) => line(x, me))) {
    const d = new Date(e.at);
    if (day(d) !== last) { last = day(d); out.push('', `--- ${last} ---`); }
    out.push('', `${e.from.name} · ${d.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' })}`);
    if (e.reply_to) out.push(`> ${e.reply_to.from ? `${e.reply_to.from}: ` : ''}${e.reply_to.text.replace(/\s+/g, ' ').slice(0, 200)}`);
    if (e.text) out.push(e.text);
    for (const a of e.attachments || []) out.push(`[${a.what}${a.name ? `: ${a.name}` : ''}]${a.transcript ? ` ${a.transcript}` : ''}`);
  }
  return `${out.join('\n')}\n`;
}

// A file's name from a chat's: nothing a file system minds.
export const fileName = (title, ext, now = new Date()) => `${String(title || 'Chat').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Chat'} ${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}.${ext}`;

export function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
