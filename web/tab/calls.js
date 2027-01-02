// The calls of a chat, between its messages: a small card for each, where it happened. Beetle's server says what each
// was, in words (server/calllog.js). Runs in the chat's frame before tab.js, as glide.js does: no import, no export.
//
//   const calls = window.beetleCalls({ el, ic, ask, changed, join })
//   calls.among(entries, older)   the messages with the calls between them, each as { id, role: 'call', at, call }. It asks
//                                 for the ones it hasn't yet, by itself: the messages never wait for them
//   calls.node(entry)             its card
//   calls.told(event)             what Beetle told the chat: 'call.log', or its thread read again
window.beetleCalls = ({ el, ic, ask, changed, join = false }) => {
  const list = new Map();                  // ringid -> the call
  const nodes = new Map();                 // ringid -> { key, node }
  let sorted = null;                       // by time
  let have = Infinity;                     // the calls placed from here on are in `list`
  let asking = false;
  let again = 0;                           // the next try, after one that failed
  let waited = 0;
  const when = (iso) => Date.parse(iso) || 0;
  const iso = (ms) => (ms > 0 && Number.isFinite(ms) ? new Date(ms).toISOString() : '');

  function put(call) {
    const was = list.get(call?.ringid);
    if (!call?.ringid || (was && JSON.stringify(was) === JSON.stringify(call))) return false;
    list.set(call.ringid, call);
    sorted = null;
    return true;
  }
  // The calls placed from `from` on, up to the ones here. A Ring that is away is asked again, less and less often.
  async function read(from, fresh = false) {
    if (asking || (again && !fresh)) return;
    asking = true;
    clearTimeout(again);
    again = 0;
    let got = null;
    try { got = await ask('calls', iso(from), fresh ? '' : iso(have)); } catch { /* asked again below */ }
    asking = false;
    if (!Array.isArray(got)) {
      waited = Math.min(60000, waited * 2 || 4000);
      again = setTimeout(() => { again = 0; changed(); }, waited);
      return;
    }
    waited = 0;
    const more = got.filter(put).length;
    have = Math.min(have, from);
    if (more) changed();
  }

  function among(entries, older) {
    const first = older ? entries.find((e) => when(e.at) && !e.pending) : null;
    if (older && !first) return entries;
    const from = first ? when(first.at) : 0;
    if (from < have) read(from);
    sorted ||= [...list.values()].sort((a, b) => when(a.at) - when(b.at));
    const calls = sorted.filter((c) => when(c.at) >= from);
    if (!calls.length) return entries;
    const out = [];
    let i = 0;
    for (const e of entries) {
      const t = when(e.at);
      while (t && i < calls.length && when(calls[i].at) <= t) { out.push(entryOf(calls[i])); i += 1; }
      out.push(e);
    }
    while (i < calls.length) { out.push(entryOf(calls[i])); i += 1; }
    return out;
  }
  const entryOf = (call) => ({ id: `call:${call.ringid}`, role: 'call', at: call.at, call });

  const ICON = (c) => (c.how === 'missed' || c.how === 'declined' ? 'phone-x' : c.video ? 'video-camera' : c.mine ? 'phone-outgoing' : 'phone-incoming');
  const press = (what, call) => () => ask('callPast', what, call.ringid, !!call.video).catch(() => {});      // Beetle says what went wrong, on its own page
  function node({ call }) {
    const joins = join && call.how === 'going' && call.join;
    const back = ['missed', 'declined', 'unanswered'].includes(call.how) && call.back;
    const key = JSON.stringify([call, joins]);
    const had = nodes.get(call.ringid);
    if (had?.key === key) return had.node;
    const words = [call.text, call.note].filter(Boolean).join(', ');
    const made = el('div', { class: `bt-call ${call.how}` }, el('div', { class: 'bt-call-card' },
      el('button', { type: 'button', class: 'bt-call-open', 'aria-label': `${words}. Open the call`, onclick: press('open', call) },
        el('span', { class: 'bt-call-ic' }, ic(ICON(call), call.how === 'going')),
        el('span', { class: 'bt-call-words' }, el('b', {}, call.text), call.note ? el('small', {}, call.note) : null)),
      joins ? el('button', { type: 'button', class: 'bt-call-act join', onclick: press('call', call) }, 'Join')
        : back ? el('button', { type: 'button', class: 'bt-call-act', onclick: press('call', call) }, back) : null));
    nodes.set(call.ringid, { key, node: made });
    return made;
  }
  function told(ev) {
    if (ev.type === 'call.log' && put(ev.call)) changed();
    // The thread was read again: something may have gone unheard meanwhile.
    else if (ev.type === 'history' && have !== Infinity) read(have, true);
  }
  return { among, node, told };
};
