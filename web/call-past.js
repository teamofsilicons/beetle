// A call that is over, opened from its card in a chat: who was on it and when they came and left, its recording, what
// was said, and a voicemail (GET /api/calls/:ringid/past). Each only as far as Silicon Ring lets this person have it.
import { api, h, icon, avatar, modal, spinner, toast, oops, debounce } from './ui.js';
import { marked, player, quiet } from './chat-finds.js';

const enc = encodeURIComponent;
// Silicon Ring keeps a recording as Opus in MP4, and makes a WAV for who can't play that.
let opus;
const q = () => { opus ??= new Audio().canPlayType('audio/mp4; codecs="opus"') ? '1' : ''; return opus ? 'opus=1' : 'opus='; };
const day = (iso) => new Date(iso).toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long', ...(new Date(iso).getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }) });
const clock = (iso) => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const mmss = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); const m = Math.floor(s / 60); return m < 60 ? `${m}:${String(s % 60).padStart(2, '0')}` : `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; };
const face = (p) => avatar(p.kind === 'silicon' ? { ...p, displayName: p.name } : p, 'sm');
const nameOf = (p) => (p.me ? 'You' : p.name);

// What is copied: what the call was, and each line with who said it and when.
export const asText = (past) => `${past.call.text}\n${[`${day(past.call.at)}, ${clock(past.call.at)}`, past.call.note].filter(Boolean).join(' · ')}\n\n${past.lines.map((l) => `[${mmss(l.ms)}] ${l.from.name}: ${l.text}`).join('\n')}\n`;
// "21:50 – 22:15", and again where they came back.
const stays = (p) => (p.stays.length ? p.stays.map((s) => (s.to ? (clock(s.from) === clock(s.to) ? clock(s.from) : `${clock(s.from)} – ${clock(s.to)}`) : `since ${clock(s.from)}`)).join(', ') : p.note || '');

const open = new Map();                    // ringid -> reads it again: its recording is back from the archive
export function restored(ringid) { open.get(ringid)?.(); }

// `callBack(video)`: calls the chat this was in. `title`: what that chat is called.
export function openPast(ringid, { callBack = null, title = '' } = {}) {
  const area = h('div', { class: 'past' }, spinner());
  const foot = h('footer', { class: 'past-foot' });
  let poll = 0;
  let close = () => {};
  const at = `/api/calls/${enc(ringid)}`;
  const gone = () => !area.isConnected || !!area.closest('.modal-back.closing');
  const audioOf = (what, name) => `${at}/${what}?${q()}&name=${enc(name)}`;
  const box = modal({ title: 'Call', body: (done) => { close = done; return area; } });
  area.closest('.modal')?.append(foot);
  box.then(() => { clearTimeout(poll); open.delete(ringid); quiet(); });

  const problem = (e, retry) => h('div', { class: 'finds-problem', role: 'alert' }, h('span', {}, e?.hint ? `${e.message} ${e.hint}` : e?.message || String(e)), h('button', { class: 'btn sm', type: 'button', onclick: retry }, 'Try again'));
  const sound = (label, what, ms, name) => {
    const p = player(audioOf(what, name), (ms || 0) / 1000);
    return { p, node: h('div', { class: 'past-sound' }, p.play, h('div', { class: 'past-track' }, h('b', {}, label), h('div', { class: 'finds-track' }, p.line, p.time)),
      h('a', { class: 'btn sm icon ghost', href: `${audioOf(what, name)}&download=1`, download: '', title: `Save the ${label.toLowerCase()}`, 'aria-label': `Save the ${label.toLowerCase()}` }, icon('download-simple'))) };
  };

  // The recording, as it is now: made in a moment, in Ring's archive, on its way back, or there.
  let heard = null;                        // the recording's player
  function recorded(place, past, r) {
    clearTimeout(poll);
    const name = `${title ? `Call with ${title}` : 'Call'} ${new Date(past.call.at).toISOString().slice(0, 10)}`;
    const line = (words, act = null) => place.replaceChildren(h('div', { class: 'past-note' }, icon('microphone'), h('span', {}, words), act));
    const look = () => { poll = setTimeout(() => { if (!gone()) api(`${at}/recording?${q()}`).then((x) => recorded(place, past, x.recording), look); }, 4000); };
    if (!r) place.replaceChildren();
    else if (r.state === 'ready') {
      const s = sound('Recording', 'audio', r.ms || past.call.ms, name);
      heard = s.p;
      place.replaceChildren(s.node);
    } else if (r.state === 'making') { line('The recording is being made. It is here in a moment.'); look(); }
    else if (r.state === 'restoring') line(`The recording is on its way from Silicon Ring’s archive.${r.ready_by ? ` It is here by ${new Date(r.ready_by).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}.` : ''}`);
    else if (r.state === 'archived') {
      const back = h('button', { class: 'btn sm', type: 'button', onclick: async () => {
        back.disabled = true;
        try { recorded(place, past, (await api(`${at}/recording/restore?${q()}`, { method: 'POST' })).recording); } catch (e) { back.disabled = false; oops(e); }
      } }, 'Get it back');
      line('The recording is in Silicon Ring’s archive. Getting it back takes up to 12 hours.', back);
    } else line('This call could not be recorded.');
  }

  function said(past) {
    const list = h('div', { class: 'past-lines' });
    const find = h('input', { class: 'input', type: 'search', placeholder: 'Search what was said', 'aria-label': 'Search what was said' });
    const count = h('span', { class: 'past-count', role: 'status' });
    const draw = () => {
      const words = find.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
      const hits = words.length ? past.lines.filter((l) => { const t = `${nameOf(l.from)} ${l.from.name} ${l.text}`.toLowerCase(); return words.every((w) => t.includes(w)); }) : past.lines;
      count.textContent = words.length ? (hits.length ? `${hits.length} found` : 'Nothing found') : '';
      let was = null;
      list.replaceChildren(...hits.map((l) => {
        const first = was !== (l.from.uuid || l.from.id) || words.length > 0;
        was = l.from.uuid || l.from.id;
        return h('div', { class: `past-line${first ? ' first' : ''}` }, h('span', { class: 'past-face' }, first ? face(l.from) : null),
          h('div', { class: 'past-said' }, first ? h('b', {}, nameOf(l.from)) : null, h('p', { dir: 'auto' }, words.length ? whole(l.text, find.value) : l.text)),
          heard ? h('button', { class: 'past-time', type: 'button', title: 'Play from here', 'aria-label': `Play from ${mmss(l.ms)}`, onclick: () => heard.from(l.ms / 1000) }, mmss(l.ms)) : h('span', { class: 'past-time' }, mmss(l.ms)));
      }));
    };
    find.addEventListener('input', debounce(draw, 120));
    draw();
    return [h('div', { class: 'past-find' }, find, count), list];
  }

  function draw(past) {
    const { call, people, voicemail, lines } = past;
    const head = area.closest('.modal')?.querySelector('header h2');
    if (head) head.textContent = call.text;
    const record = h('div', { class: 'past-part' });
    recorded(record, past, past.recording);
    const vm = voicemail && h('div', { class: 'past-part' }, voicemail.ready ? sound(voicemail.mine ? 'Your voicemail' : 'Voicemail', 'voicemail', voicemail.ms, `Voicemail from ${voicemail.from.name}`).node : null,
      voicemail.text ? h('p', { class: 'past-vm', dir: 'auto' }, voicemail.text) : voicemail.waiting ? h('p', { class: 'past-vm faint' }, 'Its words are being written down.') : null);
    area.replaceChildren(
      h('p', { class: 'past-when' }, [`${day(call.at)}, ${clock(call.at)}`, call.note].filter(Boolean).join(' · ')),
      vm || '', record,
      h('section', { class: 'past-part' }, h('h3', { class: 'finds-head' }, 'People'), people.map((p) => h('div', { class: 'past-person' }, face(p), h('span', {}, nameOf(p)), h('small', {}, [p.placed ? 'Called' : '', stays(p), p.removed ? 'Removed' : ''].filter(Boolean).join(' · '))))),
      lines.length ? h('section', { class: 'past-part' }, h('h3', { class: 'finds-head' }, 'What was said'), said(past)) : '');
    foot.replaceChildren(...[
      lines.length ? h('button', { class: 'btn', type: 'button', onclick: () => navigator.clipboard.writeText(asText(past)).then(() => toast('Transcript copied.', 'good'), oops) }, icon('copy'), 'Copy transcript') : null,
      lines.length && navigator.share ? h('button', { class: 'btn', type: 'button', onclick: () => navigator.share({ title: call.text, text: asText(past) }).catch(() => {}) }, icon('share-network'), 'Share') : null,
      callBack && call.back ? h('button', { class: 'btn primary', type: 'button', onclick: () => { close(); callBack(call.video); } }, icon(call.video ? 'video-camera' : 'phone', 'fill'), call.back) : null,
    ].filter(Boolean));
  }
  const read = () => api(`${at}/past?${q()}`).then((past) => { if (!gone()) draw(past); }, (e) => { if (!gone()) area.replaceChildren(problem(e, () => { area.replaceChildren(spinner()); read(); })); });
  open.set(ringid, read);
  read();
  return box;
}
// All of a line, with what was looked for marked in it.
function whole(text, words) {
  const out = [];
  for (let i = 0; i < text.length; i += 200) out.push(...marked(text.slice(i, i + 200), words));
  return out;
}
